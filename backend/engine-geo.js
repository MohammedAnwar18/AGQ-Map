/* ============================================================================
   «العقد المكانيّ» — ما تعرضه خريطةُ التطبيق يُحسَم هنا ويُتحقَّق منه قبل كتابة سطر كود
   ----------------------------------------------------------------------------
   كان النموذجُ يُعطى روابطَ ونصائح («استعمل القصّ»، «لا تعرض ما هو خارج المنطقة») وقد يتجاهلها:
   فتظهر أماكنُ بلداتٍ أخرى، وطبقاتٌ فارغة «0»، وخريطةٌ بلا حدود. الآن:
   ① كلُّ طبقةٍ تُجلَب فعلاً داخل النطاق قبل البناء: الفارغةُ تُستبعد، ويُعرف عددُها وحقلُ اسمها.
   ② بياناتُها الحقيقيّة (GeoJSON مقصوصٌ بالحدّ) تُخبَز في التطبيق وقت البناء — لا جلبَ بعد النشر.
   ③ النموذجُ لا يرى البيانات (توفيرُ توكِنز): يرى الوصفَ، ويكتب الواجهةَ بحرّية، والمحرّكُ يحقن البياناتِ آخراً.
   ============================================================================ */
const sem = require('./dataengine/semantics');
const govs = require('./dataengine/govs');
const dataviz = require('./engine-dataviz');
const carto = require('./engine-carto');
const { DATA_API, PLACES_API } = require('./dataengine/library');

const COLORS = ['#e4572e', '#2e86de', '#16a085', '#8e44ad', '#f39c12', '#d6336c', '#0b7285', '#5f3dc4', '#c0392b', '#2b8a3e', '#e67700', '#364fc7', '#a61e4d', '#087f5b'];
const SKIP = /^(objectid|globalid|shape|se_anno|created_|last_edited_|editor|layername|link$|_name$|.*_image_name|ref_c_|fid$|id$|x$|y$|gid$)/i;
const MAX_LAYERS = 18;
/* «كلّ البيانات»: من GeoMOLG المباشر ما يفيد بلدةً فعلاً (لا مئةٌ وثلاثون طبقةً وطنيّة) */
const LIVE_ALL = /^(buildings_02_0|roads_03_0|urbanmasterplans_approved_03_4|stateland_02_1|geographicnames_03_0|settlements_02_[39]|parcelsregistered_11_0|contourlines_02_2|quartersregistered_0)$/;
/* سقفُ البيانات المخبوزة (بايت). Vercel يرفض أيّ طلبٍ فوق 4.5MB، والمشروعُ متعدّدُ الملفّات يُحفظ
   مرّتين (html + files) — ففوق هذا لا يُحفظ التطبيق. ما تجاوزه يبقى رابطاً احتياطيّاً. */
const INLINE_MAX = 1700000;
/* ستُّ منازل ≈ 11سم: أدقّ من مصدر البيانات وأصغرُ حجماً */
const round6 = (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1e6) / 1e6 : v);
/* حقولٌ تُحذف من المعالم المخبوزة: كبيرةٌ أو لا تُعرض */
const DROP_PROP = /^(shape|se_anno|globalid|created_|last_edited_|editor|objectid|fid|gid)$|_image_name|^se_|^st_/i;
/* «جيب كلّ الداتا» وبوّاباتُ المكان ⇒ كلُّ ما في المكتبة ممّا يقع داخل المكان فعلاً */
const ALL_RE = /(?:كل|جميع|كافة|كامل)\s*(?:ال)?(?:داتا|بيانات|معلومات|طبقات|معالم)|بو[ّ]?ابة\s*(?:مكاني|جغرافي|خرائط)|جيو\s*بو?رتال|geo-?\s?portal|all\s+(?:the\s+)?(?:data|layers)/i;
const wantsAll = (t) => ALL_RE.test(String(t || ''));

/* المصدرُ يعيد أحياناً معلماً بإحداثيّاتٍ فارغة؛ واحدٌ منه كان يُسقط خريطةً كاملة */
const okCoords = (c) => Array.isArray(c) && c.length > 0 && (typeof c[0] === 'number' ? c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]) : c.every(okCoords));
const okGeom = (g) => !!g && (g.type === 'GeometryCollection' ? (g.geometries || []).length > 0 && g.geometries.every(okGeom) : okCoords(g.coordinates));
const shortName = (n) => String(n || '').split(/\s*[—(|]/)[0].replace(/\s+/g, ' ').trim().slice(0, 48) || String(n || '').slice(0, 48);
const geomOf = (g) => (/point/i.test(g || '') ? 'point' : /line/i.test(g || '') ? 'line' : /polygon/i.test(g || '') ? 'polygon' : '');

async function getJSON(url, ms = 9000) {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
    try { const r = await fetch(url, { signal: ac.signal, headers: { Accept: 'application/json' } }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); } finally { clearTimeout(t); }
}
/* حقلُ الاسم الأصلح: عربيٌّ متمايزُ القيم، لا اسمُ الطبقة ولا المحافظة */
function titleField(fs) {
    const ks = new Map();
    for (const f of fs.slice(0, 60)) for (const [k, v] of Object.entries(f.properties || {})) {
        if (SKIP.test(k) || v == null || typeof v === 'object') continue;
        const s = String(v).trim(); if (!s) continue;
        const o = ks.get(k) || { n: 0, set: new Set(), ar: 0 }; o.n++; o.set.add(s); if (/[\u0600-\u06FF]/.test(s)) o.ar++; ks.set(k, o);
    }
    let best = null, bs = 0; const N = Math.min(60, fs.length) || 1;
    for (const [k, o] of ks) {
        let s = 0;
        if (/name.*arab|name_ar|اسم/i.test(k)) s += 5; else if (/^name$|commercial_name|^title$/i.test(k)) s += 4; else if (/name/i.test(k)) s += 2; else continue;
        if (/governor|communit|local|english|_en$/i.test(k)) s -= 3;
        s += 3 * (o.set.size / Math.max(1, o.n)) + 2 * (o.n / N) + (o.ar ? 1 : 0);
        if (s > bs) { bs = s; best = k; }
    }
    return best;
}
function fieldList(fs, title) {
    const ks = new Map();
    for (const f of fs.slice(0, 60)) for (const [k, v] of Object.entries(f.properties || {})) {
        if (k === title || SKIP.test(k) || v == null || typeof v === 'object' || !/^[\w\u0600-\u06FF .-]{1,60}$/.test(k)) continue;
        const s = String(v).trim(); if (!s || s.length > 120) continue;
        const o = ks.get(k) || { n: 0, set: new Set() }; o.n++; if (o.set.size < 4) o.set.add(s.slice(0, 40)); ks.set(k, o);
    }
    const score = (k, o) => o.n + (/arab|_ar$|[\u0600-\u06FF]/i.test(k) ? 30 : 0) + (/type|categor|area|status|class|no$|number/i.test(k) ? 12 : 0) - (/engl|_en$|code|date/i.test(k) ? 20 : 0);
    return [...ks].sort((a, b) => score(b[0], b[1]) - score(a[0], a[1])).slice(0, 10).map(([name, o]) => ({ name, sample: [...o.set] }));
}

/* lib: ناتجُ libraryFromPlan / resolveLibrary.  catalog: كلُّ الطبقات المتاحة لهذا المكان (لطلبات «كلّ البيانات») */
async function build(lib, { prompt = '', catalog = [] } = {}) {
    if (!lib || !(lib.layers || []).length && !lib.place) return null;
    const place = lib.place && lib.place.id ? lib.place : null;
    let bbox = place && place.bbox, boundary = null, boundaryGeom = null;
    if (place) {
        try { const a = await getJSON(`${DATA_API}/data/area?in=${encodeURIComponent(place.id)}`); if (Array.isArray(a.bbox)) bbox = a.bbox; if (a.geometry) boundaryGeom = a.geometry; if (a.layer || place.layer) boundary = `${DATA_API}/data/query?layer=${encodeURIComponent(a.layer || place.layer)}&in=${encodeURIComponent(place.id)}`; } catch { /* */ }
        if (!boundary) { const b = (lib.layers || []).find((l) => l.selfBoundary) || (place.layer ? { slug: place.layer } : null); if (b) boundary = `${DATA_API}/data/query?layer=${encodeURIComponent(b.slug)}&in=${encodeURIComponent(place.id)}`; }
    }
    // حدودُ الجيران (طبقاتُ حدودٍ أخرى) ليست معالمَ داخل المكان
    const isBoundary = (l) => l.selfBoundary || (place && !l.live && (l.is_boundary || (sem.senseOf(l.slug) || {}).role === 'boundary'));
    const chosen = (lib.layers || []).filter((l) => !isBoundary(l)).map((l) => ({ ...l, picked: true }));
    const all = place && place.level !== 'governorate' && wantsAll(prompt);
    if (all) for (const c of sem.dedupe(catalog)) if (!isBoundary(c) && (!c.live || LIVE_ALL.test(c.slug)) && !chosen.some((l) => l.slug.replace(/_in\d+$/, '') === c.slug.replace(/_in\d+$/, ''))) chosen.push({ ...c, picked: false });

    const test = async (l) => {
        const base = `${DATA_API}/data/query?layer=${encodeURIComponent(l.slug)}`;
        const cap = l.live ? 5000 : 8000, url = place ? `${base}&in=${encodeURIComponent(place.id)}&limit=${cap}` : `${base}&limit=${cap}`;
        const heavy = !place && Number(l.count) > 3000;
        let fs = null, n = null, cut = false, pending = !!l.pending;
        try { const j = await getJSON(heavy ? `${base}&limit=60` : url, l.live ? 60000 : 9000); fs = (j.features || []).filter((f) => f && okGeom(f.geometry)); n = heavy ? Number(l.count) : fs.length; cut = !!(l.live && j.truncated); }
        catch { if (!l.picked) return null; pending = true; }       // اختارها المستخدم وتعذّر فحصُها ⇒ تبقى
        // مضلّعاتٌ كلُّها باسم بلدةٍ أخرى ⇒ أطرافُ الجيران لا معالمُ المكان
        if (fs && fs.length && place && place.level !== 'governorate' && fs.every((f) => /Polygon/.test(f.geometry.type) && f.properties && f.properties.CommunityName_Arabic && !String(f.properties.CommunityName_Arabic).includes(place.name))) fs = [];
        if (fs && !fs.length && !l.pending) return { slug: l.slug, name: l.name, empty: true, picked: l.picked };
        const s = sem.senseOf(l.slug), title = fs ? titleField(fs) : l.name_field || null, fl = fs ? fieldList(fs, title) : [];
        const names = fl.map((f) => f.name);
        return { id: l.slug, url, name: shortName(s && !l.live ? s.topic : l.name).replace(place ? /\s+(?:في\s+)?الضفة الغربي[ةه]$/ : /$^/, ''), geom: geomOf((fs && fs[0] && fs[0].geometry.type) || l.geometry), count: n, title, fields: fl, picked: l.picked, pending, live: !!l.live, cut, names: title && fs ? [...new Set(fs.map((f) => String(f.properties[title] || '').trim()).filter(Boolean))].slice(0, 4) : [],
            features: (fs && !heavy) ? fs.map((f) => ({ type: 'Feature', geometry: f.geometry, properties: pickProps(f.properties, title, names) })) : null };
    };
    const out = [], empty = [];
    for (let i = 0; i < chosen.length; i += 8) for (const r of await Promise.all(chosen.slice(i, i + 8).map((l) => test(l).catch(() => null)))) if (r) (r.empty ? empty : out).push(r);

    // أماكنُ خريطة بالنوفا: فقط ما يقع داخل المكان فعلاً (القصُّ على الخادم)
    if (place && lib.places && (lib.places.categories || []).length) {
        const url = `${PLACES_API}/geojson?category=${encodeURIComponent(lib.places.categories.map((c) => c.category).join(','))}&in=${encodeURIComponent(place.id)}`;
        try { const j = await getJSON(url); if (j.scoped === true && (j.features || []).length) out.push({ id: 'pn_places', url, name: 'خدمات ومؤسّسات', geom: 'point', count: j.features.length, title: 'name', fields: [{ name: 'category', sample: [...new Set(j.features.map((f) => f.properties.category))].slice(0, 4) }], picked: true, names: j.features.slice(0, 4).map((f) => f.properties.name), features: j.features.map((f) => ({ type: 'Feature', geometry: f.geometry, properties: pickProps(f.properties, 'name', ['category']) })) }); } catch { /* */ }
    }
    if (!out.length && !boundary) return null;
    const order = { point: 0, line: 1, polygon: 2, '': 3 };
    out.sort((a, b) => (b.picked - a.picked) || (order[a.geom] - order[b.geom]) || (a.count || 0) - (b.count || 0));
    const layers = out.slice(0, MAX_LAYERS).map((l, i) => ({ ...l, color: COLORS[i % COLORS.length], on: l.picked || (l.geom === 'point' && !l.live) }));

    // ② الخبز: البياناتُ الحقيقيّة تُدمَج في التطبيق. الحدُّ أوّلاً ثمّ الطبقاتُ الظاهرةُ فالباقي، حتّى السقف.
    const data = { boundary: null, layers: {} };
    if (boundaryGeom) data.boundary = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: boundaryGeom }] };
    else if (boundary) { try { const bj = await getJSON(boundary, 12000); const bf = (bj.features || []).filter((f) => f && f.geometry); if (bf.length) data.boundary = { type: 'FeatureCollection', features: bf.map((f) => ({ type: 'Feature', properties: {}, geometry: f.geometry })) }; } catch { /* */ } }
    let size = data.boundary ? JSON.stringify(data.boundary).length : 0;
    const baked = [];
    for (const l of [...layers].sort((a, b) => (b.on - a.on) || ((a.features ? a.features.length : 1e9) - (b.features ? b.features.length : 1e9)))) {
        if (!l.features || !l.features.length) continue;
        const fc = JSON.stringify({ type: 'FeatureCollection', features: l.features }, round6), bytes = Buffer.byteLength(fc);
        if (size + bytes > INLINE_MAX) continue;   // تجاوز السقف ⇒ يبقى رابطاً احتياطيّاً يُحمَّل عند الحاجة
        data.layers[l.id] = JSON.parse(fc); size += bytes; baked.push(l.id);
    }
    // ③ الكارتوغراف: ترميزٌ موضوعاتيّ ومفتاحٌ مطابقٌ لكلّ طبقةٍ ذات معالم (من البيانات نفسها)
    for (const l of layers) { try { l.style = (l.features && l.features.length) ? carto.styleLayer(l, l.features, { role: (sem.senseOf(l.id) || {}).role }) : null; } catch { l.style = null; } }
    let viz = ''; try { viz = dataviz.textFor(layers); } catch { /* */ }   // الرسومُ من الأرقام الفعليّة قبل أن تُنزع
    for (const l of layers) delete l.features;   // لا تُسرّب للعميل أو للنموذج
    const hasData = !!(data.boundary || Object.keys(data.layers).length);

    const geo = {
        ...(place ? { place: { id: String(place.id), name: place.name, level: place.level === 'governorate' ? 'governorate' : 'lgu', ...(bbox ? { bbox: bbox.map(Number) } : {}) } } : {}),
        ...(boundary ? { boundary } : {}),
        layers: layers.map((l) => ({ id: l.id, name: l.name, url: l.url, geom: l.geom, color: l.color, on: l.on, ...(l.count != null ? { count: l.count } : {}), ...(l.title ? { title: l.title } : {}), fields: l.fields.map((f) => f.name), ...(l.style ? { style: l.style } : {}) })),
    };
    return { geo, layers, data: hasData ? data : null, baked, empty: empty.filter((e) => e.picked).map((e) => shortName((sem.senseOf(e.slug) || {}).topic || e.name)), text: textOf(geo, layers, empty.filter((e) => e.picked)) + viz };
}
/* خصائصُ المعلم المخبوزة: حقلُ الاسم + الحقولُ المعروضة فقط — لتصغير الحجم */
function pickProps(p, title, names) {
    const o = {};
    if (title && p[title] != null && p[title] !== '') o[title] = p[title];
    for (const k of names || []) if (k !== title && p[k] != null && p[k] !== '' && !DROP_PROP.test(k)) o[k] = p[k];
    return o;
}
/* حقنُ البيانات المخبوزة في المستند — آخرَ خطوةٍ قبل التسليم (لا تصل النموذج).
   يدمج مع المخبوز القائم إن وُجد (للتعديلات التي تضيف طبقات). */
const DATA_RE = /[ \t]*<script\b[^>]*id=["']pn-geo-data["'][^>]*>([\s\S]*?)<\/script>\s*/i;
function embedGeoData(html, data) {
    let h = String(html || ''); if (!h || !data) return h;
    const prev = DATA_RE.exec(h);
    let merged = data;
    if (prev) { try { const old = JSON.parse(prev[1]); merged = { boundary: data.boundary || old.boundary || null, layers: { ...(old.layers || {}), ...(data.layers || {}) } }; } catch { /* نبني من جديد */ } }
    h = h.replace(DATA_RE, '');
    const json = JSON.stringify(merged).replace(/</g, '\\u003c');
    const tag = `<script type="application/json" id="pn-geo-data">${json}</script>`;
    // في <head> قبل أيّ سكربت: تُحلَّل الكتلةُ قبل تشغيل كود الخريطة، فتُقرأ البياناتُ محلّيّاً بلا شبكة
    if (/<head\b[^>]*>/i.test(h)) return h.replace(/<head\b[^>]*>/i, (s) => s + '\n' + tag);
    if (/<\/head>/i.test(h)) return h.replace(/<\/head>/i, tag + '\n</head>');
    return /<\/body>/i.test(h) ? h.replace(/<\/body>/i, tag + '\n</body>') : h + '\n' + tag;
}

/* قبل أيّ تعديل: البياناتُ المخبوزة تُنزَع من الكود جانباً. بقاؤها كان يستهلك حدّ الـ160 ألف حرف كلَّه
   فيصل للنموذج GeoJSON مقطوعٌ بلا التطبيق نفسه. تُعاد بـembedGeoData آخرَ الخطّ. */
const mergeData = (a, b) => (!a ? b || null : !b ? a : { boundary: b.boundary || a.boundary || null, layers: { ...(a.layers || {}), ...(b.layers || {}) } });
function splitGeoData(b) {
    let data = b && b.geoVault && typeof b.geoVault === 'object' ? b.geoVault : null;
    const strip = (s) => {
        if (typeof s !== 'string') return s;
        const m = DATA_RE.exec(s); if (!m) return s;
        let d; try { d = JSON.parse(m[1]); } catch { return s; }
        data = mergeData(data, d);
        return s.replace(DATA_RE, '');
    };
    const out = { ...(b || {}), currentHtml: strip(b && b.currentHtml) };
    delete out.geoVault;
    if (out.files && typeof out.files === 'object' && !Array.isArray(out.files)) out.files = Object.fromEntries(Object.entries(out.files).map(([p, c]) => [p, /\.html?$/i.test(p) ? strip(c) : c]));
    return { b: out, data };
}
function bakeInto(out, data) {
    if (!out || !data || !out.html) return out;
    out.html = embedGeoData(out.html, data);
    if (out.files && typeof out.files['index.html'] === 'string') out.files['index.html'] = embedGeoData(out.files['index.html'], data);
    return out;
}

/* ما يدخل من العقد إلى التطبيق (يمرّ من cleanManifest): روابطُ مصادرنا وحدها */
const URL_OK = /^https:\/\/(?:data\.palnovaa\.com\/api\/|(?:www\.)?palnovaa\.com\/api\/(?:shops|engine)\/)[^\s"'<>]*$/;
function cleanGeo(g) {
    if (!g || typeof g !== 'object' || Array.isArray(g)) return null;
    const s = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n), o = {};
    if (g.place && /^\d{1,12}$/.test(String(g.place.id))) { o.place = { id: String(g.place.id), name: s(g.place.name, 80), level: g.place.level === 'governorate' ? 'governorate' : 'lgu' }; if (Array.isArray(g.place.bbox) && g.place.bbox.length === 4 && g.place.bbox.map(Number).every(Number.isFinite)) o.place.bbox = g.place.bbox.map(Number); }
    if (URL_OK.test(String(g.boundary || ''))) o.boundary = String(g.boundary);
    if (g.live === true) o.live = true;
    o.layers = (Array.isArray(g.layers) ? g.layers : []).slice(0, 24).filter((l) => l && URL_OK.test(String(l.url || '')) && /^[\w-]{1,80}$/.test(String(l.id || '')))
        .map((l) => ({ id: String(l.id), name: s(l.name, 60), url: String(l.url), geom: ['point', 'line', 'polygon'].includes(l.geom) ? l.geom : '', color: /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : COLORS[0], on: l.on !== false, ...(Number.isFinite(l.count) ? { count: l.count } : {}), ...(l.title ? { title: s(l.title, 60) } : {}), fields: (Array.isArray(l.fields) ? l.fields : []).slice(0, 12).map((f) => s(f && f.name ? f.name : f, 60)).filter(Boolean), ...(carto.cleanStyle(l.style) ? { style: carto.cleanStyle(l.style) } : {}) }));
    return o.layers.length || o.boundary ? o : null;
}

const GEOM_AR = { point: 'نقاط', line: 'خطوط', polygon: 'مضلّعات', '': '' };
function textOf(geo, layers, empty) {
    const L = ['\n\n[العقد المكانيّ — محسومٌ ومُتحقَّقٌ منه، وهو البياناتُ الوحيدة المسموحة للخريطة:]'];
    if (geo.place) L.push(`• النطاق: «${geo.place.name}» وحدها. حدُّها الرسميّ وكلُّ الطبقات أدناه مقصوصةٌ به ومُحمَّلةٌ آليّاً — لا تضف معالمَ من خارجه.`);
    L.push('• الطبقات (بياناتُها الحقيقيّة مخبوزةٌ في التطبيق — العددُ مُقاسٌ الآن، وحقولُ كلّ معلمٍ متاحةٌ لك):');
    layers.forEach((l) => L.push(`  - id="${l.id}" · ${l.name} · ${GEOM_AR[l.geom]}${l.count != null ? ` · ${l.cut ? 'أوّل ' : ''}${l.count}` : ''}${l.title ? ` · حقل الاسم: ${l.title}` : ''}${l.names && l.names.length ? ` (مثل: ${l.names.join('، ')})` : ''}${l.fields.length ? ` · حقول: ${l.fields.slice(0, 7).map((f) => `${f.name}=${f.sample[0]}`).join('؛ ')}` : ''}`));
    if (!layers.length) L.push('  (لا طبقات — الحدُّ فقط)');
    if (empty.length) L.push(`• فُحصت ولا معالمَ لها داخل النطاق — لا تذكرها في الواجهة ولا تبنِ لها صفحةً أو مفتاحاً: ${empty.map((e) => shortName((sem.senseOf(e.slug) || {}).topic || e.name)).join('، ')}.`);
    return L.join('\n') + RULES;
}
const RULES = `

[قواعد الخريطة — إلزاميّة، وتعلو على أيّ توجيهٍ يخالفها:]
البياناتُ أعلاه مخبوزةٌ في التطبيق ومُحمَّلةٌ محلّيّاً (لا شبكةَ بعد النشر). مكتبة pn-geo مُحمَّلةٌ آليّاً (لا تحمّلها، ولا تكتب <script id="pn-app">، ولا تكتب أيّ fetch لبيانات الخريطة). دورُها محصورٌ في ضمان صحّة الخريطة؛ وأمّا الواجهةُ والتصميمُ فأنت تكتبهما بدقّةٍ حسب الوصف — لا قالبَ جاهزاً.
• نواةُ الخريطة المضمونة: const g = await PN.map(mapEl, { labels:{ FIELD:'الاسم' }, colors:{ 'layer_id':'#hex' }, popup(feature, layerDef){ return htmlOrEl } }); تعود بعد أن يُرسَم الحدّ ويُكبَّر عليه وتظهر الطبقاتُ المخبوزةُ بألوانها. تضمن للخريطة ارتفاعاً دائماً. mapEl أيُّ عنصرٍ تصمّمه؛ إن لم تعطِه ارتفاعاً فالمكتبةُ تضبطه. ممنوع L.map وL.tileLayer ورسمُ الحدّ بنفسك (g.map هي خريطة Leaflet المُهيّأة لإضافاتك).
• أنت تملك الواجهة كاملةً: صمّم التخطيطَ والترويسةَ ولوحةَ الجانب والبحثَ والفلاتر والمفتاحَ (legend) والبطاقاتِ والنوافذَ (popup) والإحصاءاتِ بما يناسب موضوعَ الطلب تحديداً — لا تكتفِ بنمطٍ واحدٍ لكلّ تطبيق، ولا تستدعِ g.panel() كحلٍّ جاهزٍ إلّا إن كان بسيطاً يكفي. ابنِ عناصرَك من هذه الواجهة البرمجيّة:
  g.layers [{id,name,color,geom,count,on}] للمفاتيح والأعداد · g.toggle(id,on) · g.items({q,layer}) → [{id,name,layer,layerName,color,rows:[[عنوان,قيمة]],latlng,props}] للبحث والقوائم · g.focus(item) · g.on('select'|'ready'|'change'|'measure', fn) · g.measure('distance'|'area'|null) · g.locate() · g.fit() · g.map (Leaflet لأيّ تصوّرٍ خاصّ: حرارة، تجميع، تلوينٌ بقيمة حقل…).
• الترميزُ والمفتاح (كارتوغرافيا): المحرّكُ رمّز كلّ طبقةٍ موضوعاتيّاً (بسيط/فئويّ حسب حقل/متدرّج choropleth) ويرسم مفتاحاً مطابقاً تلقائيّاً للخرائط الموضوعاتيّة — فلا تكتب ألواناً تخالفها ولا تبنِ مفتاحاً يدويّاً برموزٍ مختلفة. أظهِر المفتاحَ الجاهزَ بـ g.legend(el) في المكان الذي تصمّمه (أو اتركه يظهر تلقائيّاً أسفل اليمين). لونُ كلّ معلمٍ على الخريطة = لونُه في المفتاح، دائماً.
• التحليلُ والتربيطُ المكانيّ (استعملها، لا تخترع أرقاماً): g.stats(id) → {count, numeric:{حقل:{min,max,sum,mean}}, categories:{حقل:[{value,count}]}} · g.countBy(id,field) · g.within(latlng,meters,id?) و g.nearest(latlng,id?) للجوار · g.join(ptId, polyId, {as:'_count', label:'العدد'}) يعدّ نقاطَ طبقةٍ داخل مضلّعات أخرى (points-in-polygon) ويلوّنها choropleth تلقائيّاً ويعيد {total, perPolygon} · g.recolor(id, field) لتلوينٍ متدرّجٍ بحقلٍ رقميّ. بهذه تبني لوحاتِ تحليلٍ ومؤشّراتٍ حقيقيّةً تليق بالبلديّات والوزارات والمخطّطين.
• بياناتٌ للحساب والصفحات الأخرى: const fs = await PN.geo.load('layer_id') يعيد معالمَ GeoJSON الحقيقيّةَ فوراً (مخبوزة) · PN.geo.place. كلُّ رقمٍ أو إحصاءٍ يُحسَب منها (fs.length، مجاميعُ الحقول، التصنيفات) — ولا رقمَ يُكتب بيدك.
• التصدير إن لزم: PN.exportCSV(g.items(),'الاسم') و PN.exportPDF(el,{title}) — لا html2canvas/jsPDF مباشرةً.
• الصدق: ما لا طبقةَ له أعلاه (قطع، أحواض، مساحات، سكّان، نِسب…) لا يظهر إطلاقاً — لا صفحةَ ولا جدولَ ولا رقماً مقدَّراً ولا مصفوفةً في الكود. إن طُلبت صفحةٌ لا بيانات لها فابنِها من أقرب طبقةٍ موجودة أو أسقِطها واذكر ذلك في ردّك النصّيّ.`;

/* تعديلٌ على تطبيقٍ قائم: الطبقاتُ الجديدة التي فهمها الوكيل تُفحص وتدخل عقدَه (وصفَ pn-app) حتميّاً */
async function extend(cur, lib, prompt) {
    if (!cur || !lib || !(lib.layers || []).length) return null;
    const have = new Set((cur.layers || []).map((l) => l.id));
    const fresh = lib.layers.filter((l) => !l.selfBoundary && !l.is_boundary && !have.has(l.slug));
    if (!fresh.length) return null;
    const r = await build({ place: cur.place || null, layers: fresh }, {});
    if (!r) return null;
    const add = r.geo.layers.filter((l) => !have.has(l.id)).slice(0, 24 - have.size);
    const used = new Set((cur.layers || []).map((l) => l.color)), free = COLORS.filter((c) => !used.has(c));
    add.forEach((l, i) => { l.on = true; if (free.length) l.color = free[i % free.length]; });
    const L = [];
    if (add.length) L.push('\n\n[أُضيفت هذه الطبقات إلى عقد التطبيق آليّاً، وتحمّلها PN.map وترسمها بنفسها — لا تكتب لها جلباً ولا g.addLayer ولا تعدّل وصف pn-app:]', ...r.layers.filter((l) => add.some((a) => a.id === l.id)).map((l) => `- ${l.id} · ${l.name}${l.count != null ? ' · ' + l.count : ''}`), 'المطلوبُ منك فقط: إن كانت الواجهة تعدّد الطبقات بأسماءٍ مكتوبةٍ في الكود (لا من g.layers) فأضفها هناك.');
    if (r.empty.length) L.push(`\nفُحصت ولا معالمَ لها داخل النطاق (قل ذلك في ردّك): ${r.empty.join('، ')}.`);
    const addIds = new Set(add.map((a) => a.id));
    const data = r.data ? { boundary: null, layers: Object.fromEntries(Object.entries(r.data.layers || {}).filter(([k]) => addIds.has(k))) } : null;
    return { add, text: L.join('\n'), data: data && Object.keys(data.layers).length ? data : null };
}
const merge = (man, add) => ({ ...man, geo: { ...man.geo, layers: [...man.geo.layers, ...add.filter((a) => !man.geo.layers.some((l) => l.id === a.id))] } });

module.exports = { extend, merge, build, cleanGeo, embedGeoData, splitGeoData, mergeData, bakeInto, wantsAll, titleField, RULES };
