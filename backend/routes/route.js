/* ============================================================================
   PalNovaa Routing API — واجهةُ التوجيه والتحليل الشبكيّ
   ----------------------------------------------------------------------------
   وسيطٌ أمام Valhalla التي تعمل على الجهاز نفسِه (127.0.0.1:8002، لا تُعرَض
   للعالم أبداً). وجودُ الوسيط ليس ترفاً:

   ١) حدودٌ صارمة: الخادمُ نواتان. مصفوفةُ 500×500 تُجمّد الجهازَ كلَّه،
      ونطاقُ وصولٍ بثلاث ساعاتٍ يلتهم الذاكرة. هنا تُرفَض قبل أن تصل.
   ٢) تقنينٌ بالعنوان: التطبيقاتُ المولَّدة عامّةٌ بلا مفاتيح، فالكبحُ ضرورة.
   ٣) تشكيلُ الجواب: Valhalla تُعيد المسارَ polyline6 مُرمَّزاً — وهو أكثرُ ما
      يُخطئ فيه الموديلُ (يظنّها precision 5). نفكّها هنا ونُعيد GeoJSON جاهزاً
      لـL.geoJSON مباشرةً. هذا وحده يُسقِط صنفاً كاملاً من أعطال التوليد.
   ٤) خبأٌ قصير: نطاقاتُ الوصول غاليةٌ ومتكرّرة.

   الرسمُ البيانيُّ مبنيٌّ من مقتطَف OSM لفلسطين وما حولها، فالطلباتُ خارج
   النطاق تُردُّ برسالةٍ مفهومةٍ بدل خطأٍ غامضٍ من المحرّك.
   ============================================================================ */
const express = require('express');
const crypto = require('crypto');

const router = express.Router();

const UPSTREAM = (process.env.VALHALLA_URL || 'http://127.0.0.1:8002').replace(/\/+$/, '');
const TIMEOUT_MS = parseInt(process.env.VALHALLA_TIMEOUT_MS, 10) || 25000;

/* نطاقُ الرسم البيانيّ المبنيّ (فلسطين وما جاورها) مع هامش */
const BBOX = { minLon: 33.9, minLat: 29.2, maxLon: 36.1, maxLat: 33.6 };

/* سقوفٌ مشتقّةٌ من عتادِ الخادم (نواتان، 3GB) — لا تُرفَع دون قياس */
const LIM = {
    routePoints: 10,
    optimizePoints: 20,
    matrixCells: 625,          // 25×25
    matrixSide: 50,
    isoContours: 4,
    isoMaxMinutes: 60,
    isoMaxKm: 40,
    bodyBytes: 262144,         // 256KB — الجسمُ العامّ 96MB لأجل GeoJSON المرفوع، ولا شأن له هنا
};

const COSTING = new Set(['auto', 'truck', 'bicycle', 'pedestrian', 'motorcycle', 'motor_scooter', 'bus', 'taxi']);

const bad = (res, code, reason) => res.status(code).json({ ok: false, reason });

/* ───────────────────────── فكُّ polyline6 ─────────────────────────
   Valhalla تستعمل دقّةَ ٦ خاناتٍ لا ٥. الخوارزميّةُ نفسُها، المقسومُ مختلف. */
function decodePolyline6(str) {
    const out = [];
    let i = 0, lat = 0, lon = 0;
    while (i < str.length) {
        let shift = 0, result = 0, byte;
        do { byte = str.charCodeAt(i++) - 63; result |= (byte & 0x1f) << shift; shift += 5; } while (byte >= 0x20);
        lat += (result & 1) ? ~(result >> 1) : (result >> 1);
        shift = 0; result = 0;
        do { byte = str.charCodeAt(i++) - 63; result |= (byte & 0x1f) << shift; shift += 5; } while (byte >= 0x20);
        lon += (result & 1) ? ~(result >> 1) : (result >> 1);
        out.push([lon / 1e6, lat / 1e6]);   // GeoJSON: [lon, lat]
    }
    return out;
}

/* ─────────────────── تعليماتُ المناورة بالعربيّة ───────────────────
   محليّةُ Valhalla العربيّةُ مكسورةٌ في المنبع: تُخرِج «Turn اليمين onto …»
   و«تحملاليمين» بلا مسافة. فنطلب الإنجليزيّةَ (أكملُ محليّةٍ عندهم) ونُولّد
   العربيّةَ نحن من الحقل البنيويّ maneuver.type — فيخرج نصٌّ نظيفٌ مضبوط. */
const TURN = {
    1: 'ابدأ', 2: 'ابدأ', 3: 'ابدأ',
    4: 'وصلتَ إلى الوجهة', 5: 'الوجهةُ على يمينك', 6: 'الوجهةُ على يسارك',
    7: 'تابع', 8: 'تابع مستقيماً',
    9: 'انعطف يميناً قليلاً', 10: 'انعطف يميناً', 11: 'انعطف يميناً بحدّة',
    12: 'در دورةً كاملةً إلى اليمين', 13: 'در دورةً كاملةً إلى اليسار',
    14: 'انعطف يساراً بحدّة', 15: 'انعطف يساراً', 16: 'انعطف يساراً قليلاً',
    17: 'اسلك المنحدر مستقيماً', 18: 'اسلك المنحدر يميناً', 19: 'اسلك المنحدر يساراً',
    20: 'اخرج يميناً', 21: 'اخرج يساراً',
    22: 'ابقَ مستقيماً', 23: 'ابقَ يميناً', 24: 'ابقَ يساراً',
    25: 'اندمج', 37: 'اندمج يميناً', 38: 'اندمج يساراً',
    26: 'ادخل الدوّار', 27: 'اخرج من الدوّار',
    28: 'اركب العبّارة', 29: 'انزل من العبّارة',
    39: 'ادخل المصعد', 40: 'اصعد الدرج', 41: 'اسلك السلّم الكهربائيّ',
    42: 'ادخل المبنى', 43: 'اخرج من المبنى',
};

function arabicManeuver(m) {
    const t = Number(m.type);
    const street = (m.street_names || [])[0] || null;
    const base = TURN[t];
    if (!base) return m.instruction || '';
    if (t >= 1 && t <= 3) return street ? `ابدأ بالسير على ${street}` : 'ابدأ بالسير';
    if (t >= 4 && t <= 6) return base;
    if (t === 26) {
        return m.roundabout_exit_count
            ? `ادخل الدوّار واخرج عند المخرج ${m.roundabout_exit_count}`
            : 'ادخل الدوّار';
    }
    if (t === 27) return street ? `اخرج من الدوّار إلى ${street}` : base;
    if (t === 7 || t === 8) return street ? `تابع على ${street}` : base;
    return street ? `${base} إلى ${street}` : base;
}

/* ───────────────────────── تحقّقُ المدخلات ───────────────────────── */
function point(p, label) {
    if (!p || typeof p !== 'object') throw new Error(`${label}: نقطةٌ غير صالحة`);
    const lat = Number(p.lat ?? p.latitude);
    const lon = Number(p.lon ?? p.lng ?? p.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error(`${label}: lat/lon مفقودان أو ليسا رقمَين`);
    if (lat < BBOX.minLat || lat > BBOX.maxLat || lon < BBOX.minLon || lon > BBOX.maxLon) {
        throw new Error(`${label}: النقطة (${lat.toFixed(4)}, ${lon.toFixed(4)}) خارج التغطية. `
            + `الشبكةُ مبنيّةٌ لفلسطين وما جاورها: خطُّ العرض ${BBOX.minLat}–${BBOX.maxLat}، الطول ${BBOX.minLon}–${BBOX.maxLon}.`);
    }
    return { lat, lon };
}

function points(arr, label, max) {
    if (!Array.isArray(arr)) throw new Error(`${label}: يجب أن تكون مصفوفة`);
    if (arr.length < 1) throw new Error(`${label}: فارغة`);
    if (arr.length > max) throw new Error(`${label}: ${arr.length} نقطة — السقف ${max} على هذا الخادم`);
    return arr.map((p, i) => point(p, `${label}[${i}]`));
}

const costingOf = (v) => {
    const c = String(v || 'auto').trim();
    if (!COSTING.has(c)) throw new Error(`نمطُ التنقّل «${c}» غير مدعوم. المتاح: ${[...COSTING].join(', ')}`);
    return c;
};

/* ───────────────────────── تقنينٌ بالعنوان ─────────────────────────
   دلوُ رموزٍ بسيطٌ في الذاكرة. الكلفةُ بحسب ثقل العمليّة لا بعددها. */
const BUCKETS = new Map();
const BUDGET = 120;          // رمزاً في النافذة
const WINDOW_MS = 60000;

function spend(ip, cost) {
    const now = Date.now();
    let b = BUCKETS.get(ip);
    if (!b || now - b.start >= WINDOW_MS) { b = { start: now, used: 0 }; BUCKETS.set(ip, b); }
    if (b.used + cost > BUDGET) return Math.ceil((b.start + WINDOW_MS - now) / 1000);
    b.used += cost;
    return 0;
}
/* كنسٌ دوريٌّ حتّى لا تنمو الخريطةُ بلا حدّ */
setInterval(() => {
    const cut = Date.now() - WINDOW_MS;
    for (const [k, v] of BUCKETS) if (v.start < cut) BUCKETS.delete(k);
}, WINDOW_MS).unref();

/* ───────────────────────── خبأٌ قصيرُ العمر ───────────────────────── */
const CACHE = new Map();
const CACHE_MAX = 300;
const CACHE_TTL = 3600000;   // ساعة

const keyOf = (kind, body) => kind + ':' + crypto.createHash('sha1').update(JSON.stringify(body)).digest('hex');

function cacheGet(k) {
    const hit = CACHE.get(k);
    if (!hit) return null;
    if (Date.now() - hit.at > CACHE_TTL) { CACHE.delete(k); return null; }
    CACHE.delete(k); CACHE.set(k, hit);          // LRU: الأحدثُ استعمالاً إلى الآخر
    return hit.val;
}
function cacheSet(k, val) {
    CACHE.set(k, { at: Date.now(), val });
    while (CACHE.size > CACHE_MAX) CACHE.delete(CACHE.keys().next().value);
}

/* ───────────────────────── نداءُ Valhalla ───────────────────────── */
async function call(path, payload) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
        const r = await fetch(`${UPSTREAM}${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: ctl.signal,
        });
        const text = await r.text();
        let json = null;
        try { json = JSON.parse(text); } catch { /* ليس JSON */ }
        if (!r.ok) {
            const msg = json?.error || (text || '').slice(0, 300) || `HTTP ${r.status}`;
            const e = new Error(msg); e.status = r.status === 400 ? 400 : 502; throw e;
        }
        if (!json) { const e = new Error('جوابٌ غيرُ مفهومٍ من محرّك التوجيه'); e.status = 502; throw e; }
        return json;
    } catch (err) {
        if (err.name === 'AbortError') { const e = new Error(`تجاوزَ محرّكُ التوجيه ${TIMEOUT_MS / 1000} ثانية`); e.status = 504; throw e; }
        if (/ECONNREFUSED|fetch failed|ENOTFOUND/i.test(String(err.message))) {
            const e = new Error('محرّكُ التوجيه غيرُ متاحٍ حاليّاً (قد تكون البلاطاتُ قيد البناء)'); e.status = 503; throw e;
        }
        throw err;
    } finally { clearTimeout(timer); }
}

/* حارسٌ مشترك: حجمُ الجسم، التقنين، ثمّ المعالجة */
function guard(cost, handler) {
    return async (req, res) => {
        const len = parseInt(req.headers['content-length'] || '0', 10);
        if (len > LIM.bodyBytes) return bad(res, 413, `الطلبُ أكبرُ من ${LIM.bodyBytes / 1024}KB`);
        const ip = req.ip || req.socket?.remoteAddress || 'unknown';
        const dynamic = typeof cost === 'function' ? cost(req.body || {}) : cost;
        const wait = spend(ip, dynamic);
        if (wait) {
            res.set('Retry-After', String(wait));
            return bad(res, 429, `تجاوزتَ حدَّ الطلبات. أعِد المحاولة بعد ${wait} ثانية.`);
        }
        try {
            return await handler(req, res);
        } catch (err) {
            const status = err.status || (err instanceof Error && !err.status ? 400 : 500);
            return bad(res, status, String(err.message || err));
        }
    };
}

/* ═══════════════════════════ المسارات ═══════════════════════════ */

router.get('/health', async (_req, res) => {
    try {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 5000);
        const r = await fetch(`${UPSTREAM}/status`, { signal: ctl.signal }).finally(() => clearTimeout(t));
        const j = await r.json().catch(() => ({}));
        return res.json({
            ok: r.ok, engine: 'valhalla', version: j.version || null,
            tileset_last_modified: j.tileset_last_modified || null,
            bbox: BBOX, limits: LIM, costing: [...COSTING],
        });
    } catch (e) {
        return res.status(503).json({ ok: false, reason: 'محرّكُ التوجيه غيرُ متاح', detail: String(e.message || e) });
    }
});

/* مسارٌ بين نقطتين فأكثر ← GeoJSON LineString جاهزٌ للرسم */
router.post('/route', guard(1, async (req, res) => {
    const b = req.body || {};
    const locations = points(b.locations || b.points, 'locations', LIM.routePoints);
    if (locations.length < 2) throw new Error('المسار يحتاج نقطتين على الأقلّ');
    const costing = costingOf(b.costing);
    // نطلب الإنجليزيّةَ دوماً ونُعرّبُ نحن (انظر arabicManeuver)، إلّا أن يطلب المتّصلُ لغةً صراحةً
    const native = typeof b.language === 'string' && /^[a-z]{2}(-[A-Za-z]{2})?$/.test(b.language);

    const payload = {
        locations, costing, units: 'kilometers',
        directions_options: { language: native ? b.language : 'en-US' },
        ...(b.alternates ? { alternates: Math.min(2, Math.max(0, Number(b.alternates) || 0)) } : {}),
    };
    const key = keyOf('route', payload);
    const cached = cacheGet(key);
    if (cached) return res.json({ ...cached, cached: true });

    const j = await call('/route', payload);
    const shaped = shapeTrip(j.trip, native);
    if (Array.isArray(j.alternates) && j.alternates.length) {
        shaped.alternates = j.alternates.map((a) => shapeTrip(a.trip, native)).filter(Boolean);
    }
    const out = { ok: true, ...shaped };
    cacheSet(key, out);
    return res.json(out);
}));

function shapeTrip(trip, native) {
    if (!trip || !Array.isArray(trip.legs)) return null;
    const coords = [];
    const legs = [];
    const steps = [];
    for (const leg of trip.legs) {
        const pts = leg.shape ? decodePolyline6(leg.shape) : [];
        const base = Math.max(0, coords.length - 1);
        // لا نُكرّر نقطةَ الوصل بين الساقين
        for (let i = (coords.length && pts.length ? 1 : 0); i < pts.length; i++) coords.push(pts[i]);
        legs.push({
            distance_km: round(leg.summary?.length, 3),
            duration_min: round((leg.summary?.time || 0) / 60, 1),
        });
        for (const m of leg.maneuvers || []) {
            steps.push({
                instruction: native ? (m.instruction || '') : arabicManeuver(m),
                distance_km: round(m.length, 3),
                duration_min: round((m.time || 0) / 60, 1),
                street: (m.street_names || [])[0] || null,
                type: Number.isFinite(m.type) ? m.type : null,
                at: base + (m.begin_shape_index || 0),   // موضعُ المناورة في geometry — للملاحة خطوةً بخطوة
            });
        }
    }
    return {
        distance_km: round(trip.summary?.length, 3),
        duration_min: round((trip.summary?.time || 0) / 60, 1),
        geometry: { type: 'LineString', coordinates: coords },
        legs, steps,
    };
}
const round = (v, d) => (Number.isFinite(Number(v)) ? Number(Number(v).toFixed(d)) : null);

/* نطاقُ الوصول خلال ن دقيقة ← FeatureCollection من مضلّعات */
router.post('/isochrone', guard(5, async (req, res) => {
    const b = req.body || {};
    const loc = point(b.location || (Array.isArray(b.locations) ? b.locations[0] : null), 'location');
    const costing = costingOf(b.costing);

    const raw = b.contours ?? b.minutes ?? [10];
    const list = (Array.isArray(raw) ? raw : [raw]).map(Number).filter(Number.isFinite);
    if (!list.length) throw new Error('contours: أعطِ قائمةَ دقائق، مثل [5,10,15]');
    if (list.length > LIM.isoContours) throw new Error(`contours: ${list.length} حلقة — السقف ${LIM.isoContours}`);

    const byDistance = b.by === 'distance' || b.distance === true;
    const cap = byDistance ? LIM.isoMaxKm : LIM.isoMaxMinutes;
    const unit = byDistance ? 'km' : 'دقيقة';
    for (const v of list) {
        if (v <= 0) throw new Error('contours: القيم يجب أن تكون موجبة');
        if (v > cap) throw new Error(`contours: ${v} ${unit} يتجاوز السقف ${cap} ${unit} على هذا الخادم`);
    }

    const payload = {
        locations: [loc], costing,
        contours: list.sort((x, y) => x - y).map((v) => (byDistance ? { distance: v } : { time: v })),
        polygons: b.polygons !== false,
        denoise: Number.isFinite(Number(b.denoise)) ? Math.min(1, Math.max(0, Number(b.denoise))) : 0.2,
        generalize: Number.isFinite(Number(b.generalize)) ? Math.max(0, Number(b.generalize)) : 50,
        show_locations: false,
    };
    const key = keyOf('iso', payload);
    const cached = cacheGet(key);
    if (cached) return res.json({ ...cached, cached: true });

    const j = await call('/isochrone', payload);
    const features = (j.features || []).filter((f) => f?.geometry);
    for (const f of features) {
        f.properties = f.properties || {};
        if (f.properties.contour != null) {
            f.properties.value = Number(f.properties.contour);
            f.properties.unit = byDistance ? 'km' : 'min';
            f.properties.label = byDistance
                ? `${f.properties.value} كم`
                : `${f.properties.value} دقيقة`;
        }
    }
    const out = { ok: true, costing, by: byDistance ? 'distance' : 'time', type: 'FeatureCollection', features };
    cacheSet(key, out);
    return res.json(out);
}));

/* مصفوفةُ مسافاتٍ وأزمنة ← صفوفٌ مرتّبة + أقربُ هدفٍ لكلّ مصدر */
router.post('/matrix', guard((b) => {
    const s = Array.isArray(b.sources) ? b.sources.length : 1;
    const t = Array.isArray(b.targets) ? b.targets.length : 1;
    return Math.max(2, Math.ceil((s * t) / 25));
}, async (req, res) => {
    const b = req.body || {};
    const sources = points(b.sources || b.from, 'sources', LIM.matrixSide);
    const targets = points(b.targets || b.to || b.sources || b.from, 'targets', LIM.matrixSide);
    const cells = sources.length * targets.length;
    if (cells > LIM.matrixCells) {
        throw new Error(`المصفوفة ${sources.length}×${targets.length} = ${cells} خليّة — السقف ${LIM.matrixCells} على هذا الخادم. `
            + 'قسّمها إلى دفعاتٍ أصغر.');
    }
    const costing = costingOf(b.costing);
    const payload = { sources, targets, costing, units: 'kilometers' };

    const key = keyOf('matrix', payload);
    const cached = cacheGet(key);
    if (cached) return res.json({ ...cached, cached: true });

    const j = await call('/sources_to_targets', payload);
    const grid = j.sources_to_targets || [];
    const distances = grid.map((row) => row.map((c) => round(c?.distance, 3)));
    const durations = grid.map((row) => row.map((c) => round((c?.time ?? null) === null ? null : c.time / 60, 1)));

    // أقربُ هدفٍ لكلّ مصدر — أكثرُ ما يُطلَب فعلاً («أقربُ مدرسةٍ لكلّ حوض»)
    const nearest = distances.map((row, i) => {
        let best = -1, bestV = Infinity;
        row.forEach((v, k) => { if (v != null && v < bestV) { bestV = v; best = k; } });
        return best < 0 ? null : { source: i, target: best, distance_km: bestV, duration_min: durations[i][best] };
    });

    const out = { ok: true, costing, sources: sources.length, targets: targets.length, distances, durations, nearest };
    cacheSet(key, out);
    return res.json(out);
}));

/* ترتيبٌ أمثلُ لزيارة عدّة مواقع (بائعٌ متجوّل) */
router.post('/optimize', guard(3, async (req, res) => {
    const b = req.body || {};
    const locations = points(b.locations || b.points, 'locations', LIM.optimizePoints);
    if (locations.length < 3) throw new Error('الترتيبُ الأمثل يحتاج ثلاث نقاطٍ على الأقلّ');
    const costing = costingOf(b.costing);
    const payload = {
        locations, costing, units: 'kilometers',
        directions_options: { language: 'ar' },
    };
    const key = keyOf('opt', payload);
    const cached = cacheGet(key);
    if (cached) return res.json({ ...cached, cached: true });

    const j = await call('/optimized_route', payload);
    const shaped = shapeTrip(j.trip);
    const order = (j.trip?.locations || []).map((l, i) => (l.original_index != null ? l.original_index : i));
    const out = { ok: true, order, ...shaped };
    cacheSet(key, out);
    return res.json(out);
}));

module.exports = router;
