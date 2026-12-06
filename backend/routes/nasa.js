/* ============================================================================
   PalNovaa NASA API — وسيطٌ لبيانات ناسا المفتوحة لتطبيقات المحرّك
   ----------------------------------------------------------------------------
   /api/nasa/firms   حرائقُ نشطة من الأقمار (FIRMS · VIIRS/MODIS) ← GeoJSON نقاط
   /api/nasa/power   مناخٌ وطاقةٌ شمسيّة لنقطة (NASA POWER) ← سلاسلُ زمنيّة نظيفة
   /api/nasa/events  أحداثٌ طبيعيّة جارية (EONET) ← GeoJSON
   /api/nasa/gibs    قائمةٌ منتقاة من طبقات صور الأقمار اليوميّة (GIBS) بقوالب تبليط
   /api/nasa/status  هل المفاتيح مضبوطة

   لماذا وسيط؟
   ١) مفتاح FIRMS (FIRMS_MAP_KEY) يبقى هنا. التطبيقاتُ المولَّدةُ عامّةٌ ومنشورة —
      مفتاحٌ داخلها مكشوفٌ لكلّ زائر ويُستنزف حدُّه (5000 طلب / 10 دقائق).
   ٢) خبأٌ: الحرائقُ تتحدّث كلّ ساعات، والمناخُ يوميّ — طلبٌ واحدٌ يخدم الجميع.
   ٣) تشكيلُ الجواب: FIRMS تُعيد CSV بأعمدةٍ تختلف بين VIIRS وMODIS، وPOWER
      تُعيد -999 للقيم المفقودة. نوحّدها هنا فلا يتعثّر الموديلُ في تفاصيلها.
   CORS `*`: البياناتُ عامّةٌ، وتطبيقاتٌ على دوميناتٍ خاصّة تجلب منها أيضاً.
   ============================================================================ */
const express = require('express');

const router = express.Router();
const FIRMS_KEY = () => process.env.FIRMS_MAP_KEY || '';
const PALESTINE = [34.2, 29.4, 35.9, 33.4];   // w,s,e,n — الافتراضيُّ لكلّ الطلبات المكانيّة
const UA = 'PalNovaa-NASA-Proxy/1.0';

router.use((req, res, next) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET,OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    return next();
});

/* ـــ خبأٌ صغير بالذاكرة (LRU تقريبيّ) + دمجُ الطلبات المتزامنة على المفتاح نفسه ـــ */
const cache = new Map();
const inflight = new Map();
const MAX_ENTRIES = 300;
async function cached(key, ttlMs, fn) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.data;
    if (inflight.has(key)) return inflight.get(key);
    const p = (async () => {
        try {
            const data = await fn();
            cache.set(key, { at: Date.now(), data });
            if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
            return data;
        } finally { inflight.delete(key); }
    })();
    inflight.set(key, p);
    return p;
}

/* ـــ تقنينٌ بالعنوان: 240 طلباً / 10 دقائق (المخبوءُ لا يكلّف المصدر شيئاً) ـــ */
const hits = new Map();
router.use((req, res, next) => {
    const ip = req.ip || 'x', now = Date.now();
    const h = hits.get(ip) || { n: 0, t: now };
    if (now - h.t > 600000) { h.n = 0; h.t = now; }
    h.n += 1; hits.set(ip, h);
    if (hits.size > 5000) hits.clear();
    if (h.n > 240) return res.status(429).json({ ok: false, reason: 'تجاوزتَ حدّ الطلبات مؤقّتاً — حاول بعد دقائق' });
    return next();
});

async function getText(url, timeout = 30000) {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(timeout) });
    const t = await r.text();
    if (!r.ok) throw Object.assign(new Error(`المصدر ردّ بـ${r.status}`), { upstream: r.status, body: t.slice(0, 200) });
    return t;
}

function parseBbox(v) {
    if (!v) return PALESTINE;
    const b = String(v).split(',').map(Number);
    if (b.length !== 4 || b.some((x) => !Number.isFinite(x))) throw new Error('bbox بصيغة غرب,جنوب,شرق,شمال بالدرجات');
    const [w, s, e, n] = b;
    if (w < -180 || e > 180 || s < -90 || n > 90 || w >= e || s >= n) throw new Error('bbox خارج النطاق أو مقلوب');
    if (e - w > 40 || n - s > 40) throw new Error('bbox أكبر من اللازم — الحدّ 40° في كلّ اتّجاه');
    return b.map((x) => Math.round(x * 1e4) / 1e4);
}
const fail = (res, e, code = 400) => res.status(e.upstream ? 502 : code).json({ ok: false, reason: e.message || String(e) });

/* ================================ FIRMS ================================ */
const FIRMS_SOURCES = {
    'viirs': ['VIIRS_SNPP_NRT', 'VIIRS_NOAA20_NRT', 'VIIRS_NOAA21_NRT'],   // الثلاثةُ معاً — أفضلُ تغطية
    'viirs-snpp': ['VIIRS_SNPP_NRT'],
    'viirs-noaa20': ['VIIRS_NOAA20_NRT'],
    'viirs-noaa21': ['VIIRS_NOAA21_NRT'],
    'modis': ['MODIS_NRT'],
};
const SAT = { N: 'Suomi NPP', N20: 'NOAA-20', N21: 'NOAA-21', T: 'Terra', A: 'Aqua', Terra: 'Terra', Aqua: 'Aqua' };

function firmsCsvToFeatures(csv) {
    const lines = csv.trim().split(/\r?\n/);
    if (lines.length < 2 || !/latitude/i.test(lines[0])) {
        if (/invalid|error/i.test(csv)) throw Object.assign(new Error('FIRMS رفض الطلب: ' + csv.slice(0, 120)), { upstream: 400 });
        return [];
    }
    const cols = lines[0].split(',');
    const ix = (n) => cols.indexOf(n);
    const I = { lat: ix('latitude'), lon: ix('longitude'), b4: ix('bright_ti4'), b: ix('brightness'), date: ix('acq_date'), time: ix('acq_time'),
        sat: ix('satellite'), inst: ix('instrument'), conf: ix('confidence'), frp: ix('frp'), dn: ix('daynight') };
    const out = [];
    for (let k = 1; k < lines.length; k++) {
        const c = lines[k].split(',');
        const lat = Number(c[I.lat]), lon = Number(c[I.lon]);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const rawConf = c[I.conf];
        // VIIRS: l/n/h — MODIS: 0..100. نوحّدها لثلاث درجاتٍ مفهومة
        const conf = /^[lnh]$/i.test(rawConf) ? { l: 'low', n: 'nominal', h: 'high' }[rawConf.toLowerCase()]
            : (Number(rawConf) >= 80 ? 'high' : Number(rawConf) >= 30 ? 'nominal' : 'low');
        const t = String(c[I.time] || '').padStart(4, '0');
        out.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [lon, lat] },
            properties: {
                date: c[I.date], time_utc: `${t.slice(0, 2)}:${t.slice(2)}`,
                datetime: `${c[I.date]}T${t.slice(0, 2)}:${t.slice(2)}:00Z`,
                satellite: SAT[c[I.sat]] || c[I.sat], instrument: c[I.inst],
                confidence: conf, frp_mw: Number(c[I.frp]) || 0,
                brightness_k: Number(c[I.b4 >= 0 ? I.b4 : I.b]) || null,
                daynight: c[I.dn] === 'D' ? 'day' : 'night',
            },
        });
    }
    return out;
}

// GET /api/nasa/firms?days=1..10&source=viirs|modis|…&bbox=w,s,e,n&confidence=low|nominal|high
router.get('/firms', async (req, res) => {
    try {
        if (!FIRMS_KEY()) return res.status(503).json({ ok: false, reason: 'بيانات الحرائق غير مفعّلة على الخادم بعد' });
        const days = Math.max(1, Math.min(10, parseInt(req.query.days, 10) || 1));
        const srcKey = String(req.query.source || 'viirs').toLowerCase();
        const sources = FIRMS_SOURCES[srcKey];
        if (!sources) return res.status(400).json({ ok: false, reason: `source غير معروف — المتاح: ${Object.keys(FIRMS_SOURCES).join(' | ')}` });
        const bbox = parseBbox(req.query.bbox);
        const minConf = { low: 0, nominal: 1, high: 2 }[String(req.query.confidence || 'low').toLowerCase()] ?? 0;
        const key = `firms:${srcKey}:${days}:${bbox.join(',')}`;
        const feats = await cached(key, 15 * 60000, async () => {
            const parts = await Promise.all(sources.map((s) =>
                getText(`https://firms.modaps.eosdis.nasa.gov/api/area/csv/${FIRMS_KEY()}/${s}/${bbox.join(',')}/${days}`, 45000)
                    .then(firmsCsvToFeatures)));
            return parts.flat().sort((a, b) => (a.properties.datetime < b.properties.datetime ? 1 : -1));
        });
        const rank = { low: 0, nominal: 1, high: 2 };
        const features = minConf ? feats.filter((f) => rank[f.properties.confidence] >= minConf) : feats;
        res.set('Cache-Control', 'public, max-age=600');
        return res.json({
            type: 'FeatureCollection', ok: true, features,
            meta: { source: srcKey, satellites: sources, days, bbox, count: features.length,
                attribution: 'NASA FIRMS (LANCE)', note: 'FRP = القدرة الإشعاعيّة للحريق بالميغاواط' },
        });
    } catch (e) { return fail(res, e); }
});

/* ================================ POWER ================================ */
const POWER_PARAMS = {
    T2M: 'متوسّط الحرارة على ارتفاع 2م (°C)', T2M_MAX: 'الحرارة العظمى (°C)', T2M_MIN: 'الحرارة الصغرى (°C)',
    PRECTOTCORR: 'الهطول (ملم/يوم)', RH2M: 'الرطوبة النسبيّة (%)', WS2M: 'سرعة الرياح على 2م (م/ث)', WS10M: 'سرعة الرياح على 10م (م/ث)',
    ALLSKY_SFC_SW_DWN: 'الإشعاع الشمسيّ على السطح (kWh/m²/يوم)', CLRSKY_SFC_SW_DWN: 'الإشعاع الشمسيّ بسماءٍ صافية (kWh/m²/يوم)',
    ALLSKY_KT: 'مؤشّر صفاء السماء (0–1)', T2MDEW: 'نقطة الندى (°C)', PS: 'الضغط السطحيّ (kPa)',
};
// GET /api/nasa/power?lat&lon&params=T2M,ALLSKY_SFC_SW_DWN&temporal=daily|monthly|climatology&start=YYYYMMDD|YYYY&end=…
router.get('/power', async (req, res) => {
    try {
        const lat = Number(req.query.lat), lon = Number(req.query.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error('lat و lon مطلوبان بالدرجات');
        const params = String(req.query.params || 'T2M,PRECTOTCORR,ALLSKY_SFC_SW_DWN').toUpperCase().split(',').map((s) => s.trim()).filter(Boolean);
        const bad = params.filter((p) => !POWER_PARAMS[p]);
        if (bad.length || !params.length || params.length > 8) throw new Error(`params غير صالحة: ${bad.join(',') || '—'} — المتاح: ${Object.keys(POWER_PARAMS).join(',')}`);
        const temporal = String(req.query.temporal || 'monthly').toLowerCase();
        if (!['daily', 'monthly', 'climatology'].includes(temporal)) throw new Error('temporal: daily | monthly | climatology');
        const y = new Date().getUTCFullYear();
        let start = String(req.query.start || ''), end = String(req.query.end || '');
        if (temporal === 'daily') {
            const d = (off) => new Date(Date.now() - off * 86400000).toISOString().slice(0, 10).replace(/-/g, '');
            start = /^\d{8}$/.test(start) ? start : d(37); end = /^\d{8}$/.test(end) ? end : d(7);   // POWER يتأخّر أيّاماً
            const span = (Date.parse(`${end.slice(0, 4)}-${end.slice(4, 6)}-${end.slice(6)}`) - Date.parse(`${start.slice(0, 4)}-${start.slice(4, 6)}-${start.slice(6)}`)) / 86400000;
            if (!(span >= 0) || span > 366 * 2) throw new Error('المدى اليوميّ حتّى سنتين');
        } else if (temporal === 'monthly') {
            start = /^\d{4}$/.test(start) ? start : String(y - 2); end = /^\d{4}$/.test(end) ? end : String(y - 1);
            if (+end - +start > 20 || +end < +start) throw new Error('المدى الشهريّ حتّى 20 سنة');
        }
        const r4 = (v) => Math.round(v * 1e3) / 1e3;
        const q = new URLSearchParams({ parameters: params.join(','), community: 'RE', longitude: r4(lon), latitude: r4(lat), format: 'JSON' });
        if (temporal !== 'climatology') { q.set('start', start); q.set('end', end); }
        const key = `power:${q}`;
        const data = await cached(key, 12 * 3600000, async () => {
            const j = JSON.parse(await getText(`https://power.larc.nasa.gov/api/temporal/${temporal}/point?${q}`, 45000));
            const raw = (j.properties && j.properties.parameter) || {};
            const series = {};
            for (const p of params) {
                const vals = {};
                for (const [k, v] of Object.entries(raw[p] || {})) {
                    if (v === -999 || v == null) continue;
                    if (temporal === 'monthly' && /13$/.test(k)) continue;          // الشهر «13» = المعدّل السنويّ
                    const key2 = temporal === 'daily' ? `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6)}`
                        : temporal === 'monthly' ? `${k.slice(0, 4)}-${k.slice(4, 6)}` : k;
                    vals[key2] = v;
                }
                series[p] = { label: POWER_PARAMS[p], unit: (j.parameters && j.parameters[p] && j.parameters[p].units) || '', values: vals };
            }
            return series;
        });
        res.set('Cache-Control', 'public, max-age=3600');
        return res.json({ ok: true, lat, lon, temporal, start: temporal === 'climatology' ? null : start, end: temporal === 'climatology' ? null : end,
            series: data, attribution: 'NASA POWER (LaRC)' });
    } catch (e) { return fail(res, e); }
});

/* ================================ EONET ================================ */
const EONET_CATS = ['wildfires', 'severeStorms', 'floods', 'dustHaze', 'volcanoes', 'drought', 'earthquakes', 'landslides', 'seaLakeIce', 'snow', 'tempExtremes', 'waterColor', 'manmade'];
// GET /api/nasa/events?category=wildfires&days=30&bbox=w,s,e,n&status=open|closed|all
router.get('/events', async (req, res) => {
    try {
        const days = Math.max(1, Math.min(365, parseInt(req.query.days, 10) || 30));
        const cat = req.query.category ? String(req.query.category) : '';
        if (cat && !cat.split(',').every((c) => EONET_CATS.includes(c))) throw new Error(`category غير معروفة — المتاح: ${EONET_CATS.join(',')}`);
        const status = ['open', 'closed', 'all'].includes(String(req.query.status)) ? String(req.query.status) : 'all';
        const bbox = req.query.bbox ? parseBbox(req.query.bbox) : [25, 20, 50, 40];   // الشرق الأوسط افتراضاً
        const [w, s, e, n] = bbox;
        const q = new URLSearchParams({ days: String(days), status, bbox: `${w},${n},${e},${s}`, limit: '500' });   // EONET: غرب,شمال,شرق,جنوب
        if (cat) q.set('category', cat);
        const key = `eonet:${q}`;
        const features = await cached(key, 30 * 60000, async () => {
            const j = JSON.parse(await getText(`https://eonet.gsfc.nasa.gov/api/v3/events?${q}`, 30000));
            const out = [];
            for (const ev of j.events || []) {
                const g = (ev.geometry || [])[ev.geometry.length - 1];   // آخرُ موضعٍ معروف
                if (!g || !g.coordinates) continue;
                out.push({
                    type: 'Feature',
                    geometry: { type: g.type, coordinates: g.coordinates },
                    properties: {
                        id: ev.id, title: ev.title, category: (ev.categories[0] || {}).id, category_title: (ev.categories[0] || {}).title,
                        date: g.date, closed: ev.closed || null, open: !ev.closed,
                        magnitude: g.magnitudeValue ?? null, magnitude_unit: g.magnitudeUnit || null,
                        source: (ev.sources[0] || {}).url || ev.link, track_points: (ev.geometry || []).length,
                    },
                });
            }
            return out;
        });
        res.set('Cache-Control', 'public, max-age=900');
        return res.json({ type: 'FeatureCollection', ok: true, features, meta: { days, status, bbox, category: cat || 'all', count: features.length, attribution: 'NASA EONET' } });
    } catch (e) { return fail(res, e); }
});

/* ================================ GIBS ================================ */
/* لكلّ طبقةٍ بدائلُ من أقمارٍ مختلفة: آخرُ تاريخٍ متاحٍ يتفاوت (قمرٌ يتوقّف أسابيع)،
   فنقرأ وثيقة القدرات الرسميّة (مخبوءةً 6 ساعات) ونختار البديلَ الأحدث، ونعيد
   رابطاً جاهزاً بتاريخه — لا تاريخَ «أمس» مخمَّناً يعطي 404. */
const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best';
const GIBS_LAYERS = [
    { key: 'truecolor', title: 'صورة الأرض بالألوان الحقيقيّة', kind: 'imagery',
      ids: ['VIIRS_NOAA20_CorrectedReflectance_TrueColor', 'MODIS_Aqua_CorrectedReflectance_TrueColor', 'VIIRS_NOAA21_CorrectedReflectance_TrueColor', 'MODIS_Terra_CorrectedReflectance_TrueColor', 'VIIRS_SNPP_CorrectedReflectance_TrueColor'] },
    { key: 'falsecolor', title: 'ألوانٌ كاذبة (7-2-1) تُبرز الحروق والمياه والنبات', kind: 'imagery',
      ids: ['MODIS_Aqua_CorrectedReflectance_Bands721', 'MODIS_Terra_CorrectedReflectance_Bands721', 'VIIRS_NOAA20_CorrectedReflectance_BandsM11-I2-I1', 'VIIRS_SNPP_CorrectedReflectance_BandsM11-I2-I1'] },
    { key: 'ndvi', title: 'الغطاء النباتيّ NDVI', kind: 'overlay',
      ids: ['MODIS_Terra_NDVI_8Day', 'VIIRS_NOAA20_NDVI_8Day', 'VIIRS_NOAA21_NDVI_8Day', 'MODIS_Terra_L3_NDVI_16Day', 'MODIS_Aqua_L3_NDVI_16Day'] },
    { key: 'lst', title: 'حرارة سطح الأرض نهاراً', kind: 'overlay',
      ids: ['MODIS_Aqua_Land_Surface_Temp_Day', 'MODIS_Terra_Land_Surface_Temp_Day', 'MODIS_Terra_L3_Land_Surface_Temp_8Day_Day'] },
    { key: 'nightlights', title: 'أضواء المدن ليلاً', kind: 'overlay',
      ids: ['VIIRS_NOAA20_DayNightBand_At_Sensor_Radiance', 'VIIRS_NOAA21_DayNightBand_At_Sensor_Radiance', 'VIIRS_SNPP_DayNightBand_At_Sensor_Radiance', 'VIIRS_SNPP_DayNightBand'] },
    { key: 'aerosol', title: 'الغبار والهباء الجوّيّ (AOD)', kind: 'overlay',
      ids: ['MODIS_Combined_Value_Added_AOD', 'MODIS_Aqua_Aerosol', 'MODIS_Terra_Aerosol'] },
    { key: 'precipitation', title: 'شدّة الهطول (IMERG)', kind: 'overlay', ids: ['IMERG_Precipitation_Rate'] },
    { key: 'snow', title: 'الغطاء الثلجيّ', kind: 'overlay', ids: ['MODIS_Aqua_NDSI_Snow_Cover', 'MODIS_Terra_NDSI_Snow_Cover', 'VIIRS_NOAA20_Snow_Cover'] },
];
function gibsInfo(xml, id) {
    const i = xml.indexOf(`<ows:Identifier>${id}</ows:Identifier>`);
    if (i < 0) return null;
    const blk = xml.slice(xml.lastIndexOf('<Layer>', i), xml.indexOf('</Layer>', i));
    const time = (/<ows:Identifier>Time<\/ows:Identifier>[\s\S]*?<Default>([^<]+)<\/Default>/.exec(blk) || [])[1] || null;
    const lvl = (/<TileMatrixSet>GoogleMapsCompatible_Level(\d+)<\/TileMatrixSet>/.exec(blk) || [])[1];
    const fmt = (/<Format>image\/(jpeg|png)<\/Format>/.exec(blk) || [])[1];
    if (!lvl || !fmt) return null;   // طبقاتٌ متّجهة (mvt) أو بلا شبكة 3857 — لا تصلح لـL.tileLayer
    return { id, time, z: Number(lvl), ext: fmt === 'jpeg' ? 'jpg' : 'png' };
}
async function gibsCatalog() {
    return cached('gibs:caps', 6 * 3600000, async () => {
        const xml = await getText(`${GIBS}/1.0.0/WMTSCapabilities.xml`, 90000);
        return GIBS_LAYERS.map((L) => {
            const cands = L.ids.map((id) => gibsInfo(xml, id)).filter(Boolean)
                .sort((a, b) => String(b.time || '').localeCompare(String(a.time || '')));
            const c = cands[0];
            if (!c) return null;
            const template = `${GIBS}/${c.id}/default/{time}/GoogleMapsCompatible_Level${c.z}/{z}/{y}/{x}.${c.ext}`;
            // «اليوم» مُعلَنٌ قبل أن تمرّ الأقمار فوق منطقتنا — اليومُ الجاري لا يُعتمد، فنأخذ أمس
            const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
            const time = c.time && c.time > yesterday ? yesterday : c.time;
            return { key: L.key, id: c.id, title: L.title, kind: L.kind, latest: time, maxNativeZoom: c.z,
                template, url: template.replace('{time}', time || 'default') };
        }).filter(Boolean);
    });
}
// GET /api/nasa/gibs — url جاهزٌ بأحدث تاريخٍ متاح؛ template لمنتقي تاريخ ({time}=YYYY-MM-DD ≤ latest)
router.get('/gibs', async (req, res) => {
    try {
        const layers = await gibsCatalog();
        res.set('Cache-Control', 'public, max-age=3600');
        return res.json({ ok: true, attribution: 'NASA EOSDIS GIBS', layers });
    } catch (e) { return fail(res, e, 502); }
});

router.get('/status', (req, res) => res.json({ ok: true, firms: !!FIRMS_KEY(), power: true, events: true, gibs: true }));

module.exports = router;
