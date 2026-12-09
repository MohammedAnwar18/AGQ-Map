/* ============================================================================
   «الكارتوغراف» — عقلُ الترميز الخرائطيّ الحتميّ (بلا نموذج، بلا توكِنز)
   ----------------------------------------------------------------------------
   يقرأ معالمَ كلّ طبقةٍ ويقرّر كخبير GIS: كيف تُرمَّز (بسيط/فئويّ/متدرّج)، بأيّ حقل،
   بأيّ تدرّجٍ لونيّ، وبأيّ فواصل — ثمّ يُخرِج «مفتاحاً» (legend) مطابقاً حرفيّاً لما يُرسَم.
   القاعدة: ما على الخريطة = ما في المفتاح. التناسق مضمونٌ لأنّ المصدر واحد.

   منطقُ الخبير:
   • حدود/قطع/أحواض (هويّات لا قياس) ⇒ بسيط: خطٌّ واضح، تعبئةٌ خفيفة، مفتاحٌ بندٌ واحد.
   • حقلٌ تصنيفيّ (استعمال أرض، نوع طريق، فئة) بـ2..9 قيم ⇒ فئويّ: لونٌ لكلّ قيمة.
   • حقلٌ كمّيّ متمايز (مساحة، طول، قيمة، سنة) ⇒ متدرّج: فواصلُ مئينيّة (choropleth).
   • نقاطٌ بلا حقلٍ مميّز ⇒ بسيط؛ وبحقلٍ تصنيفيّ ⇒ ألوانٌ فئويّة.
   ============================================================================ */

/* لوحةٌ فئويّةٌ آمنةٌ لعمى الألوان (Okabe-Ito موسَّعة) */
const CAT = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#b07aa1', '#76b7b2', '#edc948', '#9c755f', '#af7aa1', '#ff9da7'];
const hex2rgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '')); const n = m ? parseInt(m[1], 16) : 0x888888; return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const rgb2hex = (c) => '#' + c.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
/* تدرّجٌ متتابعٌ من فاتحٍ إلى غامقٍ مشتقٌّ من لون الطبقة — فيبقى لكلّ طبقةٍ هُويّتها اللونيّة */
function ramp(base, n) {
    const c = hex2rgb(base), lo = mix(c, [255, 255, 255], 0.74), hi = mix(c, [0, 0, 0], 0.32);
    if (n <= 1) return [rgb2hex(c)];
    return Array.from({ length: n }, (_, i) => rgb2hex(mix(lo, hi, i / (n - 1))));
}

const isNum = (v) => v != null && v !== '' && !isNaN(Number(String(v).replace(/,/g, ''))) && /\d/.test(String(v));
const num = (v) => Number(String(v).replace(/,/g, ''));
const CAT_NAME = /type|categor|class|use|status|kind|نوع|فئ|تصنيف|استعمال|استخدام|حالة|صنف/i;
const QNT_NAME = /area|مساح|length|طول|value|قيم|count|عدد|pop|سكان|سنة|year|دونم|height|ارتفاع|rate|نسب/i;
const ID_NAME = /id$|_no$|number|رقم|code|كود|objectid|parcel|block|قطعة|حوض/i;

/* إحصاءُ حقلٍ على المعالم: التمايز، النصّيّة/الرقميّة، التغطية */
function profile(features, field) {
    const vals = [], set = new Set(); let nn = 0, nums = 0;
    for (const f of features) {
        const v = f.properties ? f.properties[field] : null;
        if (v == null || v === '' || typeof v === 'object') continue;
        nn++; if (set.size < 200) set.add(String(v).trim());
        if (isNum(v)) { nums++; vals.push(num(v)); }
    }
    return { field, nonNull: nn, distinct: set.size, values: [...set], numericShare: nn ? nums / nn : 0, nums: vals };
}

/* فواصلُ مئينيّة (كلّ فئةٍ عددٌ متقارب) — متينةٌ للتوزيعات المائلة */
function quantiles(nums, k) {
    const a = [...nums].sort((x, y) => x - y); if (!a.length) return [];
    const br = [];
    for (let i = 1; i <= k; i++) { const q = a[Math.min(a.length - 1, Math.floor(a.length * i / k))]; if (!br.length || q > br[br.length - 1]) br.push(q); }
    if (br[br.length - 1] < a[a.length - 1]) br[br.length - 1] = a[a.length - 1];
    return br;
}
const fmt = (n) => { const a = Math.abs(n); return a >= 1000 ? Math.round(n).toLocaleString('en') : a >= 1 ? Number(n.toFixed(1)).toLocaleString('en') : Number(n.toFixed(2)).toLocaleString('en'); };

/* يختار حقلَ الترميز الأنسب ويُخرِج الطيف. role: feature|boundary|zone */
function styleLayer(layer, features, opts = {}) {
    const base = layer.color || CAT[0];
    const geom = layer.geom || (features[0] && /Point/.test(features[0].geometry.type) ? 'point' : /Line/.test(features[0] && features[0].geometry.type) ? 'line' : 'polygon');
    const role = opts.role || 'feature';
    const title = layer.name || 'طبقة';
    const simple = () => ({ mode: 'simple', weight: geom === 'line' ? 3.2 : 1.4, fillOpacity: geom === 'polygon' ? (role === 'boundary' ? 0 : 0.18) : 0.9, radius: 6,
        legend: { title, shape: geom, kind: 'single', items: [{ color: base, label: title }] } });
    if (!features || features.length < 3 || role === 'boundary') return simple();

    const names = (layer.fields || []).map((f) => (f && f.name) || f).filter((n) => n && n !== layer.title);
    const profs = names.map((n) => profile(features, n)).filter((p) => p.nonNull >= features.length * 0.5);

    const GEOMFIELD = /shape_?area|shape_?len|st_area|st_len|المساح|الطول/i;
    // ① حقلٌ تصنيفيّ: 2..9 قيمٍ متكرّرة (لا اسمٌ فريد ولا هويّة ولا ميتاداتا)، وعلى عددٍ كافٍ من المعالم
    const NAMEF = /name|اسم|title|عنوان/i;
    const META = /year|سنة|date|تاريخ|captur|تصوير|source|مصدر|version|اصدار|إصدار|molg|(^|_)ref|code|كود|objectid|globalid|_id$|^id$/i;
    const cats = profs.filter((p) => p.nonNull >= 6 && p.distinct >= 2 && p.distinct <= 9 && p.distinct <= p.nonNull * 0.7 && !NAMEF.test(p.field) && !META.test(p.field) && !(ID_NAME.test(p.field) && p.numericShare > 0.6))
        .sort((a, b) => (CAT_NAME.test(b.field) - CAT_NAME.test(a.field)) || (a.distinct - b.distinct));
    // ② حقلٌ كمّيّ دلاليّ (لا هندسةٌ مشتقّة ولا هويّة): سكّان، قيمة، سنة… ⇒ choropleth
    const qnts = profs.filter((p) => p.nonNull >= 6 && p.numericShare > 0.85 && p.distinct > 8 && !ID_NAME.test(p.field) && QNT_NAME.test(p.field) && !GEOMFIELD.test(p.field)).sort((a, b) => b.distinct - a.distinct);
    // الخبير: حقلُ «النوع/الاستعمال/الفئة» أدلُّ من الكمّ ⇒ فئويٌّ أوّلاً، ثمّ الكمّ الدلاليّ، ثمّ أيّ تصنيف
    const strongCat = cats.find((p) => CAT_NAME.test(p.field));
    const measure = qnts[0];

    if (!strongCat && (geom === 'polygon' || geom === 'point') && measure) {
        const p = measure, k = Math.min(5, Math.max(3, Math.round(p.distinct / 3))), br = quantiles(p.nums, k);
        if (br.length >= 2) {
            const cols = ramp(base, br.length); let lo = Math.min(...p.nums);
            const items = br.map((b, i) => { const label = `${fmt(i ? br[i - 1] : lo)} – ${fmt(b)}`; return { color: cols[i], label }; });
            return { mode: 'graduated', field: p.field, breaks: br, colors: cols, weight: geom === 'line' ? 3 : 1.1, fillOpacity: geom === 'polygon' ? 0.62 : 0.9, radius: 6,
                legend: { title: `${title} — حسب ${p.field}`, shape: geom, kind: 'grad', items } };
        }
    }
    if (strongCat || cats.length) {
        const p = strongCat || cats[0], vals = p.values.slice(0, 9), cols = vals.map((_, i) => CAT[i % CAT.length]);
        return { mode: 'categorical', field: p.field, values: vals, colors: cols, weight: geom === 'line' ? 3.4 : 1.3, fillOpacity: geom === 'polygon' ? 0.55 : 0.92, radius: 6,
            legend: { title, shape: geom, kind: 'cat', items: vals.map((v, i) => ({ color: cols[i], label: v })) } };
    }
    return simple();
}

/* تنقيةُ الطيف قبل تخزينه في العقد (يمرّ عبر cleanGeo) */
function cleanStyle(s) {
    if (!s || typeof s !== 'object') return null;
    const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : null), str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').slice(0, n);
    const mode = ['simple', 'categorical', 'graduated'].includes(s.mode) ? s.mode : 'simple';
    const o = { mode, weight: Number(s.weight) || 1.4, fillOpacity: Math.max(0, Math.min(1, Number(s.fillOpacity) || 0)), radius: Math.max(2, Math.min(16, Number(s.radius) || 6)) };
    if (mode === 'categorical') { o.field = str(s.field, 60); o.values = (s.values || []).slice(0, 12).map((v) => str(v, 60)); o.colors = (s.colors || []).slice(0, 12).map(hex).filter(Boolean); }
    if (mode === 'graduated') { o.field = str(s.field, 60); o.breaks = (s.breaks || []).slice(0, 9).map(Number).filter(Number.isFinite); o.colors = (s.colors || []).slice(0, 9).map(hex).filter(Boolean); }
    if (s.legend && typeof s.legend === 'object') {
        o.legend = { title: str(s.legend.title, 80), shape: ['point', 'line', 'polygon'].includes(s.legend.shape) ? s.legend.shape : 'polygon', kind: ['single', 'cat', 'grad'].includes(s.legend.kind) ? s.legend.kind : 'single',
            items: (Array.isArray(s.legend.items) ? s.legend.items : []).slice(0, 12).map((it) => ({ color: hex(it && it.color) || '#888888', label: str(it && it.label, 80) })).filter((it) => it.label) };
    }
    return o;
}

module.exports = { styleLayer, cleanStyle, ramp, quantiles, profile, CAT };
