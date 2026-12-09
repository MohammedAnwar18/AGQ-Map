/* ============================================================================
   «العقد المكانيّ» — ما تعرضه خريطةُ التطبيق يُحسَم هنا ويُتحقَّق منه قبل كتابة سطر كود
   ----------------------------------------------------------------------------
   كان النموذجُ يُعطى روابطَ ونصائح («استعمل القصّ»، «لا تعرض ما هو خارج المنطقة») وقد يتجاهلها:
   فتظهر أماكنُ بلداتٍ أخرى، وطبقاتٌ فارغة «0»، وخريطةٌ بلا حدود. الآن:
   ① كلُّ طبقةٍ تُجلَب فعلاً داخل النطاق قبل البناء: الفارغةُ تُستبعد، ويُعرف عددُها وحقلُ اسمها.
   ② النتيجةُ عقدٌ (geo) يُضمَّن في التطبيق، وترسمه مكتبةُ pn-geo.js حتميّاً (PN.map).
   ③ النطاقُ يُفرض في المتصفّح (كلُّ طلبٍ يُقصّ) وعلى الخادم (in=) — لا بالتوصية.
   ============================================================================ */
const sem = require('./dataengine/semantics');
const govs = require('./dataengine/govs');
const { DATA_API, PLACES_API } = require('./dataengine/library');

const COLORS = ['#e4572e', '#2e86de', '#16a085', '#8e44ad', '#f39c12', '#d6336c', '#0b7285', '#5f3dc4', '#c0392b', '#2b8a3e', '#e67700', '#364fc7', '#a61e4d', '#087f5b'];
const SKIP = /^(objectid|globalid|shape|se_anno|created_|last_edited_|editor|layername|link$|_name$|.*_image_name|ref_c_|fid$|id$|x$|y$|gid$)/i;
const MAX_LAYERS = 18;
/* «كلّ البيانات»: من GeoMOLG المباشر ما يفيد بلدةً فعلاً (لا مئةٌ وثلاثون طبقةً وطنيّة) */
const LIVE_ALL = /^(buildings_02_0|roads_03_0|urbanmasterplans_approved_03_4|stateland_02_1|geographicnames_03_0|settlements_02_[39]|parcelsregistered_11_0|contourlines_02_2|quartersregistered_0)$/;
/* خريطةٌ يُضاف إليها من GeoMOLG أثناء العمل (زرُّ «بيانات») — لبوّابات البيانات ومن ذكره */
const LIVE_UI = /جيو\s?م[وُ]?لج|geo\s?molg|طبق[ةه]|طبقات|بيانات|داتا|بو[ّ]?اب[ةه]|\bGIS\b/i;
/* «جيب كلّ الداتا» وبوّاباتُ المكان ⇒ كلُّ ما في المكتبة ممّا يقع داخل المكان فعلاً */
const ALL_RE = /(?:كل|جميع|كافة|كامل)\s*(?:ال)?(?:داتا|بيانات|معلومات|طبقات|معالم)|بو[ّ]?ابة\s*(?:مكاني|جغرافي|خرائط)|جيو\s*بو?رتال|geo-?\s?portal|all\s+(?:the\s+)?(?:data|layers)/i;
const wantsAll = (t) => ALL_RE.test(String(t || ''));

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
    let bbox = place && place.bbox, boundary = null;
    if (place) {
        try { const a = await getJSON(`${DATA_API}/data/area?in=${encodeURIComponent(place.id)}`); if (Array.isArray(a.bbox)) bbox = a.bbox; if (a.layer || place.layer) boundary = `${DATA_API}/data/query?layer=${encodeURIComponent(a.layer || place.layer)}&in=${encodeURIComponent(place.id)}`; } catch { /* */ }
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
        try { const j = await getJSON(heavy ? `${base}&limit=60` : url, l.live ? 60000 : 9000); fs = (j.features || []).filter((f) => f && f.geometry); n = heavy ? Number(l.count) : fs.length; cut = !!(l.live && j.truncated); }
        catch { if (!l.picked) return null; pending = true; }       // اختارها المستخدم وتعذّر فحصُها ⇒ تبقى
        // مضلّعاتٌ كلُّها باسم بلدةٍ أخرى ⇒ أطرافُ الجيران لا معالمُ المكان
        if (fs && fs.length && place && place.level !== 'governorate' && fs.every((f) => /Polygon/.test(f.geometry.type) && f.properties && f.properties.CommunityName_Arabic && !String(f.properties.CommunityName_Arabic).includes(place.name))) fs = [];
        if (fs && !fs.length && !l.pending) return { slug: l.slug, name: l.name, empty: true, picked: l.picked };
        const s = sem.senseOf(l.slug), title = fs ? titleField(fs) : l.name_field || null;
        return { id: l.slug, url, name: shortName(s && !l.live ? s.topic : l.name).replace(place ? /\s+(?:في\s+)?الضفة الغربي[ةه]$/ : /$^/, ''), geom: geomOf((fs && fs[0] && fs[0].geometry.type) || l.geometry), count: n, title, fields: fs ? fieldList(fs, title) : [], picked: l.picked, pending, live: !!l.live, cut, names: title && fs ? [...new Set(fs.map((f) => String(f.properties[title] || '').trim()).filter(Boolean))].slice(0, 4) : [] };
    };
    const out = [], empty = [];
    for (let i = 0; i < chosen.length; i += 8) for (const r of await Promise.all(chosen.slice(i, i + 8).map((l) => test(l).catch(() => null)))) if (r) (r.empty ? empty : out).push(r);

    // أماكنُ خريطة بالنوفا: فقط ما يقع داخل المكان فعلاً (القصُّ على الخادم)
    if (place && lib.places && (lib.places.categories || []).length) {
        const url = `${PLACES_API}/geojson?category=${encodeURIComponent(lib.places.categories.map((c) => c.category).join(','))}&in=${encodeURIComponent(place.id)}`;
        try { const j = await getJSON(url); if (j.scoped === true && (j.features || []).length) out.push({ id: 'pn_places', url, name: 'خدمات ومؤسّسات', geom: 'point', count: j.features.length, title: 'name', fields: [{ name: 'category', sample: [...new Set(j.features.map((f) => f.properties.category))].slice(0, 4) }], picked: true, names: j.features.slice(0, 4).map((f) => f.properties.name) }); } catch { /* */ }
    }
    if (!out.length && !boundary) return null;
    const order = { point: 0, line: 1, polygon: 2, '': 3 };
    out.sort((a, b) => (b.picked - a.picked) || (order[a.geom] - order[b.geom]) || (a.count || 0) - (b.count || 0));
    const layers = out.slice(0, MAX_LAYERS).map((l, i) => ({ ...l, color: COLORS[i % COLORS.length], on: l.picked || (l.geom === 'point' && !l.live) }));
    const geo = {
        ...(place ? { place: { id: String(place.id), name: place.name, level: place.level === 'governorate' ? 'governorate' : 'lgu', ...(bbox ? { bbox: bbox.map(Number) } : {}) } } : {}),
        ...(boundary ? { boundary } : {}),
        ...(LIVE_UI.test(prompt) ? { live: true } : {}),
        layers: layers.map((l) => ({ id: l.id, name: l.name, url: l.url, geom: l.geom, color: l.color, on: l.on, ...(l.count != null ? { count: l.count } : {}), ...(l.title ? { title: l.title } : {}), fields: l.fields.map((f) => f.name) })),
    };
    return { geo, layers, empty: empty.filter((e) => e.picked).map((e) => shortName((sem.senseOf(e.slug) || {}).topic || e.name)), text: textOf(geo, layers, empty.filter((e) => e.picked)) };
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
        .map((l) => ({ id: String(l.id), name: s(l.name, 60), url: String(l.url), geom: ['point', 'line', 'polygon'].includes(l.geom) ? l.geom : '', color: /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : COLORS[0], on: l.on !== false, ...(Number.isFinite(l.count) ? { count: l.count } : {}), ...(l.title ? { title: s(l.title, 60) } : {}), fields: (Array.isArray(l.fields) ? l.fields : []).slice(0, 12).map((f) => s(f && f.name ? f.name : f, 60)).filter(Boolean) }));
    return o.layers.length || o.boundary ? o : null;
}

const GEOM_AR = { point: 'نقاط', line: 'خطوط', polygon: 'مضلّعات', '': '' };
function textOf(geo, layers, empty) {
    const L = ['\n\n[العقد المكانيّ — محسومٌ ومُتحقَّقٌ منه، وهو البياناتُ الوحيدة المسموحة للخريطة:]'];
    if (geo.place) L.push(`• النطاق: «${geo.place.name}» وحدها. حدُّها الرسميّ وكلُّ الطبقات أدناه مقصوصةٌ به ومُحمَّلةٌ آليّاً — لا تضف معالمَ من خارجه.`);
    L.push('• الطبقات (العددُ حقيقيٌّ مُقاس الآن):');
    layers.forEach((l) => L.push(`  - id="${l.id}" · ${l.name} · ${GEOM_AR[l.geom]}${l.count != null ? ` · ${l.cut ? 'أوّل ' : ''}${l.count}` : ''}${l.live ? ' · مباشرةً من GeoMOLG' : ''}${l.title ? ` · حقل الاسم: ${l.title}` : ''}${l.names && l.names.length ? ` (مثل: ${l.names.join('، ')})` : ''}${l.fields.length ? ` · حقول: ${l.fields.slice(0, 7).map((f) => `${f.name}=${f.sample[0]}`).join('؛ ')}` : ''}`));
    if (!layers.length) L.push('  (لا طبقات — الحدُّ فقط)');
    if (empty.length) L.push(`• فُحصت ولا معالمَ لها داخل النطاق — لا تذكرها في الواجهة ولا تبنِ لها صفحةً أو مفتاحاً: ${empty.map((e) => shortName((sem.senseOf(e.slug) || {}).topic || e.name)).join('، ')}.`);
    return L.join('\n') + RULES;
}
const RULES = `

[قواعد الخريطة — إلزاميّة، وتعلو على أيّ توجيهٍ يخالفها:]
مكتبة pn-geo مُحمَّلةٌ آليّاً (لا تحمّلها، ولا تكتب <script id="pn-app">). تُنشئ الخريطةَ والحدَّ والطبقات بنفسها وتضمن حجمها:
• الهيكل الوحيد لصفحة الخريطة: <div class="pn-map-shell"><aside class="pn-map-side">…لوحتك: بحث، مفاتيح طبقات، قائمة معالم…</aside><div class="pn-map" id="map"></div></div> — المكتبةُ تضبط ارتفاعه (يملأ النافذة تحت الترويسة) وتمريرَ اللوحة؛ لا تكتب لهذه الأصناف الثلاثة width/height/overflow/display. لوّن لوحتك ونسّق محتواها بحرّيّة. خريطةٌ صغيرة داخل صفحةٍ عاديّة: <div id="m" style="height:420px"></div>.
• الإنشاء: const g = await PN.map(document.getElementById('map'), { labels:{ FIELD:'الاسم العربيّ' }, colors:{ 'layer_id':'#hex' } }); يعود بعد تحميل كلّ شيء: الحدّ مرسومٌ ومكبَّرٌ عليه، والطبقات ظاهرةٌ بنوافذها. ممنوع L.map وL.tileLayer وfetch لطبقات العقد ورسمُ الحدّ بنفسك. (g.map هي خريطة Leaflet للإضافات الخاصّة.)
• الواجهة تُبنى على g: g.layers (id,name,color,count,on) للمفاتيح والأعداد — أو g.panel(el) جاهزةً · g.toggle(id,on) · g.items({q,layer}) ← [{id,name,layer,layerName,color,rows:[[عنوان,قيمة]],latlng}] للبحث والقوائم · g.focus(item) عند نقر بطاقة · g.on('select',item=>…) · g.measure('distance'|'area'|null) · g.locate() · g.fit() · g.addLayer({id,name,url,color}) لطبقةٍ أرفقها المستخدم.
• بياناتٌ إضافيّة من GeoMOLG: زرُّ «بيانات GeoMOLG» تُظهره المكتبةُ على الخريطة بنفسها حين يلزم (بحثٌ عن طبقة، وجلبُها داخل الحدّ أو داخل منطقةٍ يرسمها الزائر) — لا تبنِ بديلاً له. وبرمجيّاً: g.geomolg(el) يرسم لوحتَه داخل عنصرٍ عندك، وawait g.addLive('slug') يضيف طبقةً بعينها.
• في الصفحات الأخرى (قوائم، جداول، إحصاءات): const fs = await PN.geo.load('layer_id') معالمُ حقيقيّة (GeoJSON) · PN.geo.place.name. كلُّ رقمٍ يُحسَب منها (fs.length ومجاميع الحقول) — لا رقمَ يُكتب بيدك.
• التصدير: PN.exportCSV(g.items(),'الاسم') و PN.exportPDF(el,{title:'…'}) — ممنوع html2canvas وjsPDF مباشرةً.
• ما لا بيانات له في العقد (أحواض، قطع، مساحات، سكّان، نِسب…) لا يظهر: لا صفحةَ ولا جدولَ ولا قيمةً مقدَّرة ولا مصفوفةً مكتوبةً في الكود. إن طلب المستخدم صفحةً لا بيانات لها فابنِها من أقرب طبقةٍ موجودةٍ فعلاً أو أسقِطها، ونبّهه في الردّ النصّيّ.`;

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
    return { add, text: L.join('\n') };
}
const merge = (man, add) => ({ ...man, geo: { ...man.geo, layers: [...man.geo.layers, ...add.filter((a) => !man.geo.layers.some((l) => l.id === a.id))] } });

module.exports = { extend, merge, build, cleanGeo, wantsAll, titleField, RULES };
