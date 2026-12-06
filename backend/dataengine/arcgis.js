/* ============================================================================
   مُستخرِج ArcGIS REST — اكتشافٌ وسحبٌ مُرقَّم
   يُستعمَل من عامل الترحيل (لا من دوالّ Vercel)، فقد يعمل دقائق.
   ============================================================================ */

const UA = 'PalNovaaDataEngine/1.0';

/* جلبُ JSON مع مهلةٍ وإعادةِ محاولة — خوادم الجهات الحكوميّة تتقطّع أحياناً.
   خطأٌ يُبلغ عنه ArcGIS نفسُه ({error:…}) يُعلَّم بـe.arcgis=true. ومع
   failFastOnServerError لا يُعاد طلبُه: هو حتميٌّ غالباً (هندسةٌ معطوبةٌ في
   المصدر)، وإعادتُه ثلاثاً تُهدر نحو عشر ثوانٍ بلا فائدة. أمّا أعطالُ الشبكة
   والمهلة فتُعاد كما كانت. */
async function getJSON(url, { timeoutMs = 90000, retries = 2, failFastOnServerError = false, form = null } = {}) {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), timeoutMs);
        try {
            /* form ⇒ POST: مضلّعُ تصفيةٍ مكانيّة (محافظةٌ مثلاً) أطولُ من أن يحمله رابط */
            const r = await fetch(url, form
                ? { method: 'POST', body: form, signal: ac.signal, headers: { 'User-Agent': UA, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' } }
                : { signal: ac.signal, headers: { 'User-Agent': UA, Accept: 'application/json' } });
            clearTimeout(timer);
            if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.transient = r.status >= 500 || r.status === 429; throw e; }
            /* بعضُ الخوادم (Web Adaptor/IIS) تُعيد تحت الضغط صفحةَ خطأ HTML بحالة 200 —
               كانت تظهر «Unexpected token '<'» وتُسقط مهمّةً عند 11,813 من 22,640.
               نُعلّمها عابرةً: تُعاد بتمهّلٍ أطول، وإن تكرّرت نصّف fetchFeatures الصفحة. */
            const txt = await r.text();
            let j;
            try { j = JSON.parse(txt); } catch {
                const e = new Error(`الخادم أعاد صفحة HTML بدل JSON (HTTP ${r.status}) — غالباً ضغطٌ مؤقّت على المصدر`);
                e.html = true; e.transient = true;
                throw e;
            }
            if (j && j.error) {
                const e = new Error(j.error.message || 'خطأ من خادم ArcGIS');
                e.arcgis = true;
                throw e;
            }
            return j;
        } catch (e) {
            clearTimeout(timer);
            lastErr = e;
            if (e.arcgis && failFastOnServerError) break;
            if (attempt < retries) await new Promise((s) => setTimeout(s, (e.transient ? 4000 : 1500) * (attempt + 1)));
        }
    }
    throw lastErr;
}

const clean = (u) => String(u || '').trim().replace(/[?#].*$/, '').replace(/\/+$/, '');

/* استعلام /query: GET كما كان، وPOST حين يحمل مضلّعاً أو يطول الرابط */
const spatialParams = (geometry) => (geometry
    ? { geometry, geometryType: 'esriGeometryPolygon', inSR: '4326', spatialRel: 'esriSpatialRelIntersects' } : {});
function query(base, params, opts) {
    const qs = new URLSearchParams(params).toString();
    if (params.geometry || qs.length > 1800) return getJSON(`${base}/query`, { ...(opts || {}), form: qs });
    return getJSON(`${base}/query?${qs}`, opts);
}

/* ---- اكتشاف: دليلُ خدماتٍ أو خدمةٌ مفردة ---- */
async function discover(rawUrl) {
    const url = clean(rawUrl);
    if (!/\/rest\/services/i.test(url)) throw new Error('الرابط يجب أن يكون ArcGIS REST (يحوي /rest/services)');
    const j = await getJSON(url + '?f=json');

    if (Array.isArray(j.layers) || j.mapName || j.serviceDataType) {
        const m = url.match(/\/(MapServer|FeatureServer|ImageServer)$/i);
        return {
            kind: 'service', url, serviceType: m ? m[1] : 'MapServer',
            name: j.mapName || url.split('/services/').pop(),
            description: (j.serviceDescription || j.description || '').slice(0, 400),
            layers: (j.layers || []).map((l) => ({ id: l.id, name: l.name, geometryType: l.geometryType || null })),
        };
    }
    if (Array.isArray(j.services) || Array.isArray(j.folders)) {
        return {
            kind: 'directory', url,
            folders: (j.folders || []).map((f) => ({ name: f, url: `${url}/${f}` })),
            services: (j.services || []).map((s) => {
                // من الجذر يُعيد ArcGIS الاسم «مجلّد/خدمة»؛ فقصُّ المجلّد يبني
                // رابطاً لا وجود له. نبني من جذر services بالاسم كاملاً.
                const full = String(s.name);
                const root = url.replace(/(\/rest\/services).*$/i, '$1');
                return { name: full.split('/').pop(), type: s.type, url: `${root}/${full}/${s.type}` };
            }),
        };
    }
    throw new Error('استجابةٌ غير معروفة من الخادم');
}

/* ---- وصفُ طبقة: الحقول والهندسة والعدد ---- */
async function describeLayer(serviceUrl, layerId) {
    const sv = clean(serviceUrl);
    if (!/\/(MapServer|FeatureServer|ImageServer)$/i.test(sv)) {
        throw new Error(`رابطُ خدمةٍ غير صالح: «${sv}» — يجب أن ينتهي بـMapServer أو FeatureServer`);
    }
    const base = `${sv}/${String(layerId).replace(/\D/g, '')}`;
    let j;
    try { j = await getJSON(base + '?f=json'); }
    catch (e) { throw new Error(`${e.message} — عند قراءة ${base}`); }
    const fields = (j.fields || [])
        .filter((f) => f && f.name && !/^(shape|st_area|st_length|shape_)/i.test(f.name))
        .map((f) => ({ name: f.name, alias: f.alias || f.name, type: String(f.type || '').replace('esriFieldType', '') }));

    let count = null;
    try {
        const c = await getJSON(`${base}/query?where=1%3D1&returnCountOnly=true&f=json`, { timeoutMs: 60000 });
        count = c.count != null ? c.count : (c.properties && c.properties.count);
    } catch { /* بعض الخوادم لا تدعمه */ }

    return {
        url: base, name: j.name || `layer ${layerId}`,
        geometryType: String(j.geometryType || '').replace('esriGeometry', '') || null,
        objectIdField: j.objectIdField || 'OBJECTID',
        maxRecordCount: j.maxRecordCount || 1000,
        fields, count,
    };
}

/* ---- السحب المُرقَّم: يُسلّم دفعاتٍ عبر onBatch بدل تجميع كلّ شيءٍ في الذاكرة ----
   نرقّم بـresultOffset ما أمكن؛ وإن لم يدعمه الخادم نرقّم بمعرّفات الكائنات. */
async function* fetchFeatures(layerUrl, { where = '1=1', pageSize = 2000, maxFeatures = Infinity, outFields = null, onSkip = null, geometry = null } = {}) {
    const base = clean(layerUrl);
    const sp = spatialParams(geometry);   // تصفيةٌ مكانيّة بحدودٍ من المكتبة (إن وُجدت)
    /* حقولٌ منتقاةٌ تُقلّل حجمَ النقل كثيراً على الطبقات الضخمة. نُبقي معرّف
       الكائن دائماً وإلّا اضطرب الترقيم بين الصفحات. و* حين لا يُحدَّد شيء. */
    const of = Array.isArray(outFields) && outFields.length ? [...new Set(outFields)].join(',') : '*';
    const pageQuery = (offset, count, opts) => query(base, { where: where || '1=1', outFields: of, outSR: '4326', f: 'geojson',
        returnGeometry: 'true', returnZ: 'false', returnM: 'false', resultOffset: String(offset), resultRecordCount: String(count), ...sp }, opts);

    /* معلمٌ واحدٌ بهندسةٍ معطوبةٍ في المصدر يجعل ArcGIS يرفض الصفحةَ كلَّها
       بـ«Failed to execute query.» — فيسقط الترحيلُ بأكمله لأجل قطعةٍ واحدة.
       (قِيس على Parcels_04/البيرة: OBJECTID 258811 عند الإزاحة 1977 يُسقِط أيَّ
       صفحةٍ تحويه، ومن دون هندسةٍ تمرّ الألفان سليمة.)
       فعند رفض الخادم نُنصّف المدى ونُعيد كلَّ نصف، نزولاً حتّى معلمٍ مفرد؛
       فإن رُفض وحدَه تخطّيناه وسجّلنا معرّفَه. الطبقةُ السليمة لا تدفع شيئاً —
       المسارُ السعيدُ طلبٌ واحدٌ لكلّ صفحةٍ كما كان. وأعطالُ الشبكة لا تُنصَّف:
       تُعاد ثمّ تُرمى، لأنّ التنصيف لا يُصلحها.
       يُعيد: feats المجلوبة، وskipped، وconsumed (كم إزاحةً استُهلكت — المتخطّى
       يشغل إزاحتَه أيضاً)، وend حين بلغنا آخرَ البيانات. */
    async function getRange(offset, count) {
        let j;
        try {
            j = await pageQuery(offset, count, { failFastOnServerError: true, retries: 4 });
        } catch (e) {
            /* صفحةٌ ثقيلةٌ يختنق بها الخادم (HTML/5xx بعد كلّ المحاولات) ← نُنصّفها أيضاً؛
               لا نتخطّى معلماً بسببها، فالعطلُ في الحمل لا في المعلم. */
            const choke = e.transient && count > 50;
            if (!e.arcgis && !choke) throw e;
            if (count <= 1) {
                let oid = null;
                try {
                    const a = await query(base, { where: where || '1=1', outFields: '*', returnGeometry: 'false',
                        resultOffset: String(offset), resultRecordCount: '1', f: 'json', ...sp }, { retries: 1 });
                    const attrs = a.features && a.features[0] && a.features[0].attributes;
                    if (attrs) oid = attrs.OBJECTID ?? attrs.objectid ?? attrs.FID ?? null;
                } catch { /* المعرّفُ ترفٌ للتقرير */ }
                const s = { offset, objectId: oid, reason: String(e.message || e) };
                if (onSkip) { try { onSkip(s); } catch { /* */ } }
                return { feats: [], skipped: [s], consumed: 1, end: false };
            }
            const h = Math.floor(count / 2);
            const a = await getRange(offset, h);
            if (a.end) return a;
            const b = await getRange(offset + a.consumed, count - a.consumed);
            return {
                feats: a.feats.concat(b.feats), skipped: a.skipped.concat(b.skipped),
                consumed: a.consumed + b.consumed, end: b.end,
            };
        }
        const feats = Array.isArray(j.features) ? j.features : [];
        const more = j.exceededTransferLimit || (j.properties && j.properties.exceededTransferLimit);
        if (!feats.length) return { feats, skipped: [], consumed: 0, end: true };
        if (feats.length < count && more) {
            // الخادمُ قصّ الصفحةَ عند سقفه: نُكمل ما تبقّى من المدى نفسِه
            const rest = await getRange(offset + feats.length, count - feats.length);
            return {
                feats: feats.concat(rest.feats), skipped: rest.skipped,
                consumed: feats.length + rest.consumed, end: rest.end,
            };
        }
        return { feats, skipped: [], consumed: feats.length, end: feats.length < count && !more };
    }

    let offset = 0, yielded = 0, guard = 0;
    while (guard++ < 5000 && yielded < maxFeatures) {
        const r = await getRange(offset, pageSize);
        if (r.feats.length) yield r.feats;
        yielded += r.feats.length;
        offset += r.consumed;
        if (r.end || r.consumed === 0) return;
    }
}

/* قيمُ حقلٍ مع أعدادها — ليختار المستخدمَ منها بدل كتابة SQL.
   ثلاثُ محاولاتٍ متدرّجة، لأنّ خوادم ArcGIS تختلف في ما تدعمه:
     ١) إحصاءٌ مجمّع (groupBy + count) — الأفضل: قيمةٌ وعددُها.
     ٢) returnDistinctValues — قيمٌ بلا أعداد.
     ٣) مسحُ صفحةٍ وتفريدٌ محلّيّ — تقريبيٌّ، ويُعلَّم بذلك صراحةً. */
async function fieldValues(layerUrl, field, { limit = 500, sample = 4000 } = {}) {
    const u = clean(layerUrl).replace(/\/query.*$/i, '');
    const f = String(field || '').trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(f)) throw new Error('اسمُ حقلٍ غير صالح');
    const q = (p) => `${u}/query?${p}&f=json`;
    const oops = (j) => { if (j && j.error) throw new Error(j.error.message || 'خطأٌ من الخادم'); return j; };

    // ١) مجمّعٌ بالعدد
    try {
        const stats = encodeURIComponent(JSON.stringify([
            { statisticType: 'count', onStatisticField: f, outStatisticFieldName: 'n' }]));
        const j = oops(await getJSON(q(
            `where=1%3D1&groupByFieldsForStatistics=${encodeURIComponent(f)}&outStatistics=${stats}`
            + `&orderByFields=n%20DESC&returnGeometry=false&resultRecordCount=${limit}`), { timeoutMs: 90000 }));
        const rows = (j.features || []).map((x) => x.attributes || {});
        const vals = rows.map((a) => ({ value: a[f], count: Number(a.n) || 0 }))
            .filter((v) => v.value != null && String(v.value).trim() !== '');
        if (vals.length) return { field: f, values: vals, method: 'count', exact: true };
    } catch { /* نُجرّب التالي */ }

    // ٢) قيمٌ مميّزةٌ بلا أعداد
    try {
        const j = oops(await getJSON(q(
            `where=1%3D1&outFields=${encodeURIComponent(f)}&returnDistinctValues=true`
            + `&returnGeometry=false&orderByFields=${encodeURIComponent(f)}&resultRecordCount=${limit}`),
            { timeoutMs: 90000 }));
        const seen = new Set();
        (j.features || []).forEach((x) => {
            const v = (x.attributes || {})[f];
            if (v != null && String(v).trim() !== '') seen.add(v);
        });
        if (seen.size) {
            return { field: f, values: [...seen].map((value) => ({ value, count: null })),
                method: 'distinct', exact: true };
        }
    } catch { /* نُجرّب التالي */ }

    // ٣) عيّنةٌ وتفريدٌ محلّيّ — تقريبيّ
    const j = oops(await getJSON(q(
        `where=1%3D1&outFields=${encodeURIComponent(f)}&returnGeometry=false&resultRecordCount=${sample}`),
        { timeoutMs: 120000 }));
    const m = new Map();
    (j.features || []).forEach((x) => {
        const v = (x.attributes || {})[f];
        if (v == null || String(v).trim() === '') return;
        m.set(v, (m.get(v) || 0) + 1);
    });
    const values = [...m.entries()].map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.count - a.count).slice(0, limit);
    return { field: f, values, method: 'sample', exact: false, sampled: (j.features || []).length };
}

/* عددُ المعالم المطابقة لفلترٍ — ليرى المستخدمُ كم سيُرحَّل قبل أن يبدأ */
async function countWhere(layerUrl, where, geometry = null) {
    const u = clean(layerUrl).replace(/\/query.*$/i, '');
    const j = await query(u, { where: where || '1=1', returnCountOnly: 'true', f: 'json', ...spatialParams(geometry) }, { timeoutMs: 90000 });
    if (j && j.error) throw new Error(j.error.message || 'خطأٌ من الخادم');
    const c = j.count != null ? j.count : (j.properties && j.properties.count);
    if (c == null) throw new Error('الخادمُ لا يدعم عدَّ النتائج');
    return Number(c);
}

module.exports = { discover, describeLayer, fetchFeatures, fieldValues, countWhere, getJSON };
