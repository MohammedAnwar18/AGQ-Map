'use strict';
/* ============================ نظامُ التصميم الحتميّ ============================
   لماذا: كان «موجزُ التصميم» نصّاً حرّاً يكتبه نموذجٌ سريع (~110 كلمات)، فتخرج الألوانُ
   بتباينٍ غير مضمون والخطوطُ عامّة والحركةُ عشوائيّة، وتتشابه التطبيقات. هنا نولّد
   نظامَ تصميمٍ كاملاً بلا أيّ توكِنز: اتّجاهٌ فنّيّ يناسب موضوع التطبيق، ولوحةُ ألوانٍ
   مشتقّةٌ رياضيّاً بتباين WCAG مضمون، وخطوطٌ عربيّة احترافيّة مُتحقَّقٌ من روابطها،
   وسُلّمُ مسافاتٍ وحركةٍ وظلال — ثمّ «عقدُ تصميم» يُحقن في طلب البناء.
   قراراتُ صاحب التطبيق (الطابع اللونيّ/الخريطة الأساس) والهويّةُ المستوردة تتغلّب دائماً.
   أسماءُ المتغيّرات عقدٌ ثابت: كسوةُ الخريطة المحقونة (MAP_CHROME) والاستوديو يعتمدان عليها. */

const HEX = /^#[0-9a-f]{6}$/i;

/* ---------------- رياضيّاتُ اللون ---------------- */
const norm = (h) => { h = String(h || '').trim().toLowerCase(); if (/^#[0-9a-f]{3}$/.test(h)) h = '#' + h.slice(1).split('').map((c) => c + c).join(''); return HEX.test(h) ? h : null; };
const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hex = (a) => '#' + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => { const A = rgb(a), B = rgb(b); return hex(A.map((v, i) => v + (B[i] - v) * t)); };
const lum = (h) => { const c = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/* يدفع اللونَ نحو الأسود/الأبيض (حسب الخلفيّة) حتى يبلغ التباينَ المطلوب — مع بقاء صبغته */
function ensure(fg, bgs, min) {
    const list = Array.isArray(bgs) ? bgs : [bgs];
    const towards = lum(list[0]) > 0.35 ? '#000000' : '#ffffff';
    let c = fg;
    for (let i = 0; i < 24 && list.some((b) => contrast(c, b) < min); i++) c = mix(c, towards, 0.1);
    return c;
}
const alpha = (h, a) => h + Math.round(a * 255).toString(16).padStart(2, '0');

/* ---------------- الخطوط (كلّ رابطٍ مُتحقَّقٌ منه: يعيد 200) ---------------- */
const FONTS = {
    'IBM Plex Sans Arabic': 'IBM+Plex+Sans+Arabic:wght@400;500;600;700',
    'Readex Pro': 'Readex+Pro:wght@300..700',
    'Noto Kufi Arabic': 'Noto+Kufi+Arabic:wght@400..800',
    'Alexandria': 'Alexandria:wght@400..800',
    'Noto Sans Arabic': 'Noto+Sans+Arabic:wght@400..700',
    'Tajawal': 'Tajawal:wght@400;500;700;800',
    'Changa': 'Changa:wght@400..800',
    'El Messiri': 'El+Messiri:wght@400..700',
    'Baloo Bhaijaan 2': 'Baloo+Bhaijaan+2:wght@400..800',
    'Vazirmatn': 'Vazirmatn:wght@400..800',
};
const fontHref = (head, body) => 'https://fonts.googleapis.com/css2?' + [...new Set([head, body])].filter((f) => FONTS[f]).map((f) => 'family=' + FONTS[f]).join('&') + '&display=swap';

/* ---------------- الخرائط الأساس (بلا مفاتيح) ----------------
   Esri وحدها: CARTO صار يطلب مفتاحاً ويطبع «API KEY REQUIRED» على البلاطات (اختبار 2026-12-09).
   الرماديّتان بلا أسماء + طبقةُ أسماءٍ شفّافة فوقها (مسموحة: سياسةُ «لا أسماء فوق الأساس» للقمر الصناعيّ وحده).
   البلاطاتُ الأصليّة حتى 16 ⇒ maxNativeZoom:16 يكبّرها بعده بدل «لا بيانات». */
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
const esriT = (p, z = 16) => `L.tileLayer('${ESRI}${p}/MapServer/tile/{z}/{y}/{x}',{maxNativeZoom:${z},maxZoom:20,attribution:'Esri'})`;
const BASEMAPS = {
    light: { name: 'خريطة فاتحة', code: `L.layerGroup([${esriT('Canvas/World_Light_Gray_Base')},${esriT('Canvas/World_Light_Gray_Reference')}])` },
    dark: { name: 'خريطة داكنة', code: `L.layerGroup([${esriT('Canvas/World_Dark_Gray_Base')},${esriT('Canvas/World_Dark_Gray_Reference')}])` },
    voyager: { name: 'خريطة شوارع', code: esriT('World_Street_Map', 19) },
    topo: { name: 'طبوغرافيّة', code: esriT('World_Topo_Map', 19) },
    sat: { name: 'أقمار صناعيّة', code: null },   // الأساسُ القياسيّ نفسه (sat) — لا سطرَ إضافيّاً
};

/* ---------------- الحركة والكثافة ---------------- */
const MOTION = {
    calm: { d: [160, 240, 380], ease: 'cubic-bezier(.25,.8,.25,1)', stagger: 50, note: 'هادئةٌ ناعمة، بلا ارتداد' },
    brisk: { d: [110, 180, 280], ease: 'cubic-bezier(.2,.9,.3,1)', stagger: 35, note: 'سريعةٌ حاسمة كأدوات المحترفين' },
    lively: { d: [180, 280, 440], ease: 'cubic-bezier(.22,1,.36,1)', stagger: 60, note: 'حيويّةٌ ودودة، ارتدادٌ خفيف للعناصر الصغيرة فقط' },
};
const DENSITY = {
    compact: { ctl: 34, md: 14, side: 'clamp(300px,23vw,380px)', gap: 12 },
    comfortable: { ctl: 40, md: 15, side: 'clamp(330px,26vw,420px)', gap: 16 },
};

/* ---------------- الاتّجاهات الفنّيّة — مختارةٌ بموضوع التطبيق ----------------
   كلٌّ منها نظامٌ متكامل (لون/خطّ/حواف/كثافة/حركة/أساس/توقيع) لا قائمةُ ألوان. */
const DIRECTIONS = [
    { id: 'emergency', name: 'غرفة طوارئ', test: /طوارئ|كوارث|حرائق|حريق|فيضان|زلزال|إسعاف|دفاع مدني|مخاطر|أزمات|أزمة|حوادث|إخلاء|firms|انهيار/i,
      bg: '#0e0f13', surface: '#16181e', accent: '#f59e0b', head: 'Changa', body: 'Readex Pro', radius: 8, density: 'compact', motion: 'brisk', basemap: 'dark',
      mood: 'غرفةُ عمليّات: لونُ التمييز للتنبيه والفعل وحدهما، ومعلوماتٌ تُقرأ في ثانية', tone: 'سوادٌ هادئ وكهرمانيّ',
      signature: 'شريطُ حالةٍ حيّ أعلى اللوحة (آخر تحديث + عدد الأحداث) بنقطةٍ نابضة، وأحداثٌ مرتّبة بالخطورة بشارةٍ لونيّة' },
    { id: 'record', name: 'توثيقيّ صحفيّ', test: /استيطان|مستوطن|بؤر|جدار|حواجز|حاجز|احتلال|هدم|انتهاك|مصادرة|اعتداء|شهداء|أسرى|توثيق/i,
      bg: '#f3f3f1', surface: '#ffffff', accent: '#b4232a', head: 'Noto Kufi Arabic', body: 'Noto Sans Arabic', radius: 4, density: 'compact', motion: 'calm', basemap: 'light',
      mood: 'صحافةُ بياناتٍ رصينة: حيادٌ، ولونُ تمييزٍ واحد للتوثيق، وعناوينُ كوفيّة قويّة، ومصادرُ ظاهرة', tone: 'رماديٌّ محايد وأحمرُ توثيق',
      signature: 'عنوانٌ رئيسيّ كبير بخطٍّ كوفيّ مع رقمٍ إجماليّ ضخم، وسطرُ «المصدر» تحت كلّ رقمٍ ومخطّط' },
    { id: 'heritage', name: 'تراثيّ سرديّ', test: /تراث|تاريخ|آثار|أثري|ثقاف|متحف|مهجّر|مهجر|نكبة|ذاكرة|حكاية|قصص|رواية|مقامات|بلدة قديمة/i,
      bg: '#efefec', surface: '#fbfbf9', accent: '#7a2e3a', head: 'El Messiri', body: 'Noto Sans Arabic', radius: 6, density: 'comfortable', motion: 'calm', basemap: 'light',
      mood: 'سردٌ هادئ بطابع الأرشيف وعناوينُ رشيقة', tone: 'حجريٌّ محايد وعنّابيٌّ عميق',
      signature: 'بطاقةُ تفاصيل سرديّة (عنوان + سطرٌ تعريفيّ + معلوماتٌ مرتّبة) تنزلق عند اختيار موقع، مع انتقال flyTo ناعم إليه' },
    { id: 'nature', name: 'بيئيّ طبيعيّ', test: /بيئ|زراع|نبات|ndvi|مياه جوفية|ينابيع|ينبوع|غابات|محمي|مناخ|أمطار|تربة|زيتون|طبيعة|مسارات|مسار مشي|trail|جيولوج|تضاريس/i,
      bg: '#f1f3ee', surface: '#fbfcf8', accent: '#3f7d4e', head: 'Alexandria', body: 'Noto Sans Arabic', radius: 12, density: 'comfortable', motion: 'calm', basemap: 'topo',
      mood: 'عضويٌّ متنفّس، مساحاتٌ سخيّة وحوافٌّ ليّنة', tone: 'ألوانُ الأرض',
      signature: 'مفتاحٌ بتدرّج --seq متّصل وإحصاءاتٌ بأشرطةٍ أفقيّة رفيعة بنفس التدرّج' },
    { id: 'services', name: 'خدميّ نظيف', test: /صحّ|صح[ةي]|مستشف|عياد|صيدل|مدارس|مدرسة|تعليم|جامع|طلاب|خدمات|وصول|أقرب|بلدي|مواطن/i,
      bg: '#f2f6f7', surface: '#ffffff', accent: '#0e7490', head: 'Readex Pro', body: 'IBM Plex Sans Arabic', radius: 12, density: 'comfortable', motion: 'calm', basemap: 'light',
      mood: 'واضحٌ مطمئن للمواطن، وأزرارٌ كبيرةٌ صريحة', tone: 'أبيضُ نظيف وفيروزيٌّ هادئ',
      signature: 'بحثٌ بارزٌ أعلى اللوحة مع رقاقات تصفيةٍ سريعة، وقائمةُ نتائج ببطاقاتٍ تُبرز المسافة/الحالة' },
    { id: 'urban', name: 'حضريّ عصريّ', test: /سياح|مطاعم|مطعم|فنادق|فندق|مقاه|مقهى|دليل|تسوّق|تسوق|عقار|شقق|إيجار|مدينة ذكية|نقل|مواصلات|باص|مواقف|فعاليات/i,
      bg: '#f5f5f4', surface: '#ffffff', accent: '#4338ca', head: 'Noto Kufi Arabic', body: 'Noto Sans Arabic', radius: 14, density: 'comfortable', motion: 'lively', basemap: 'voyager',
      mood: 'منتجٌ استهلاكيّ حيويّ: بطاقاتٌ لطيفة الحواف وحركةٌ مرحة منضبطة', tone: 'نيليٌّ واثق',
      signature: 'رقاقاتُ فئاتٍ بأيقونات أعلى الخريطة، وبطاقةُ معاينةٍ عائمة أسفل الخريطة عند اختيار مكان' },
    { id: 'analyst', name: 'تحليليّ داكن', test: /تحليل|مؤشّر|مؤشر|لوحة|داشبورد|dashboard|إحصاء|احصاء|رصد|مراقبة|تقارير|تقرير|kpi|مقارنة/i,
      bg: '#0b1017', surface: '#121a24', accent: '#22b8cf', head: 'Readex Pro', body: 'IBM Plex Sans Arabic', radius: 10, density: 'compact', motion: 'brisk', basemap: 'dark',
      mood: 'غرفةُ تحليلٍ هادئة: الخريطةُ والأرقامُ بطلان، والواجهةُ تتراجع، وفواصلُ 1px دقيقة', tone: 'داكنٌ وسماويّ',
      signature: 'رقمٌ رئيسيٌّ واحد ضخم بعدٍّ تصاعديّ تتبعه مؤشّراتٌ أصغر، ومخطّطاتٌ بلا شبكاتٍ ثقيلة' },
    { id: 'civic', name: 'مؤسّسيّ رسميّ', test: /حكوم|وزار|هيئة|محافظ|مخطّط|مخطط|تنظيم|أراض|قسائم|قطع|ترخيص|بنية تحتية|مياه|كهرباء|صرف|طرق|شوارع|مباني|سجلّ|إدارة/i,
      bg: '#f4f6f9', surface: '#ffffff', accent: '#1d4ed8', head: 'IBM Plex Sans Arabic', body: 'IBM Plex Sans Arabic', radius: 8, density: 'compact', motion: 'calm', basemap: 'light',
      mood: 'موثوقٌ رسميّ: كثيفُ المعلومات بلا ازدحام، وأرقامٌ جدوليّة دقيقة', tone: 'كحليٌّ واثق',
      signature: 'ترويسةٌ رسميّة بشعارٍ بسيط واسم الجهة، وجدولُ سماتٍ نظيف في لوحة التفاصيل مع تصدير' },
];
const DEFAULT_DIR = { id: 'modern', name: 'عصريّ نظيف', bg: '#f4f6f8', surface: '#ffffff', accent: '#0f766e', head: 'Readex Pro', body: 'IBM Plex Sans Arabic', radius: 10, density: 'comfortable', motion: 'calm', basemap: 'light',
    mood: 'منتجٌ حديثٌ هادئ: لونُ تمييزٍ واحد وتسلسلٌ واضح', tone: 'محايدٌ نظيف',
    signature: 'لوحةٌ جانبيّة مرتّبة بأقسامٍ واضحة العناوين، وتفاصيلُ تنزلق عند الاختيار مع flyTo ناعم' };

/* ---------------- اللوحة الكاملة من 3 ألوان ---------------- */
function buildPalette(bg, surface, accent) {
    const dark = lum(bg) < 0.2;
    const base = [surface, bg];
    const text = ensure(dark ? mix('#f5f7fa', accent, 0.04) : mix('#101828', accent, 0.06), base, 12);
    const text2 = ensure(mix(text, surface, 0.34), base, 6);
    const text3 = ensure(mix(text, surface, 0.5), base, 4.5);
    const accentUi = ensure(accent, surface, 3);                 // أيقوناتٌ وحدود وعناصر
    const accentText = ensure(accent, base, 4.5);                // نصٌّ بلون التمييز
    const onAccent = contrast('#ffffff', accentUi) >= contrast('#0b0f19', accentUi) ? '#ffffff' : '#0b0f19';
    const sem = dark
        ? { success: '#34d399', warning: '#fbbf24', danger: '#f87171', info: '#60a5fa' }
        : { success: '#15803d', warning: '#b45309', danger: '#c62828', info: '#1d4ed8' };
    for (const k of Object.keys(sem)) sem[k] = ensure(sem[k], surface, 3.2);
    const deep = dark ? mix(accentUi, '#ffffff', 0.3) : mix(accentUi, '#000000', 0.28);
    const low = dark ? mix(surface, accentUi, 0.22) : mix('#ffffff', accentUi, 0.12);
    return {
        dark,
        bg, surface,
        'surface-2': mix(surface, text, dark ? 0.06 : 0.035),
        'surface-3': dark ? mix(surface, '#ffffff', 0.06) : '#ffffff',
        line: mix(surface, text, dark ? 0.13 : 0.1),
        'line-strong': mix(surface, text, dark ? 0.24 : 0.2),
        text, 'text-2': text2, 'text-3': text3,
        accent: accentUi,
        'accent-hover': dark ? mix(accentUi, '#ffffff', 0.12) : mix(accentUi, '#000000', 0.12),
        'accent-soft': mix(surface, accentUi, dark ? 0.18 : 0.1),
        'accent-text': accentText,
        'on-accent': onAccent,
        focus: alpha(accentUi, 0.45),
        ...sem,
        // بياناتٌ على الخريطة: فئاتٌ آمنةٌ لعمى الألوان (Okabe–Ito مُكيَّفة)، وتدرّجٌ متسلسل من التمييز، وتباعديّ
        cat: dark ? ['#4fa3e0', '#f2b84b', '#2ec4a0', '#f07a3a', '#e39bc6', '#86cdf2', '#d9c54a', '#a3a3a3']
                  : ['#0072b2', '#e69f00', '#009e73', '#d55e00', '#cc79a7', '#56b4e9', '#a08000', '#6b7280'],
        seq: [0.0, 0.25, 0.5, 0.75, 1].map((t) => mix(low, deep, t)),
        div: dark ? ['#4393c3', '#92c5de', '#3a3f47', '#f4a582', '#d6604d'] : ['#2166ac', '#67a9cf', '#f2f2f2', '#ef8a62', '#b2182b'],
        shadow: dark
            ? ['0 1px 2px rgba(0,0,0,.4)', '0 6px 16px -4px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.04)', '0 20px 40px -12px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.05)']
            : ['0 1px 2px rgba(16,24,40,.06)', '0 4px 12px -2px rgba(16,24,40,.08),0 2px 4px -2px rgba(16,24,40,.05)', '0 18px 36px -10px rgba(16,24,40,.2),0 4px 8px -4px rgba(16,24,40,.08)'],
        scrim: dark ? 'rgba(0,0,0,.55)' : 'rgba(15,23,42,.36)',
    };
}

/* ---------------- قراءةُ القرارات ---------------- */
function readDecisions(decisions) {
    const list = Array.isArray(decisions) ? decisions.filter((x) => x && typeof x === 'object') : [];
    const out = { colors: null, theme: null, basemap: null, layout: null, display: null, popup: null };
    for (const d of list) {
        const q = String(d.q || ''), a = String(d.a || '');
        const cols = (Array.isArray(d.colors) ? d.colors : []).map(norm).filter(Boolean);
        if (cols.length >= 2 && !out.colors) out.colors = cols;
        const isTheme = /طابع|لون|ألوان|الوان|ثيم/.test(q);
        const isBase = /خريطة الأساس|الخريطة الأساس|أساس|basemap|خلفيّة الخريطة|خلفية الخريطة/.test(q);
        if (isBase) {
            if (/فضائ|أقمار|قمر|satellite/i.test(a)) out.basemap = 'sat';
            else if (/طبوغراف|تضاريس/.test(a)) out.basemap = 'topo';
            else if (/داكن|ليلي/.test(a)) out.basemap = 'dark';
            else if (/ملوّن|ملون|شوارع/.test(a)) out.basemap = 'voyager';
            else if (/فاتح|بسيط/.test(a)) out.basemap = 'light';
        } else if (isTheme) {
            if (/داكن|ليلي|dark/i.test(a)) out.theme = 'dark';
            else if (/فاتح|أبيض|light/i.test(a)) out.theme = 'light';
        }
        if (/تخطيط|ترتيب الشاشة|شكل الشاشة/.test(q)) out.layout = a.replace(/\s*\(اقتراح الوكيل\)$/, '');
        if (/عرض البيانات|طريقة عرض|تُعرض|تعرض/.test(q)) out.display = a.replace(/\s*\(اقتراح الوكيل\)$/, '');
        if (/النقر|نافذة|التفاصيل/.test(q)) out.popup = a.replace(/\s*\(اقتراح الوكيل\)$/, '');
    }
    return out;
}

/* ---------------- النظامُ كاملاً ---------------- */
function designSystem({ prompt = '', decisions = null, brand = null } = {}) {
    const p = String(prompt || '');
    const dir = { ...(DIRECTIONS.find((d) => d.test.test(p)) || DEFAULT_DIR) };
    const dec = readDecisions(decisions);
    let { bg, surface, accent } = dir;
    let source = 'direction';
    // ترتيبُ الغلبة: الهويّةُ المستوردة ← ألوانُ القرار ← سمةُ القرار (فاتح/داكن) ← الاتّجاه
    const bc = brand && brand.useColors !== false && Array.isArray(brand.colors) ? brand.colors.map((c) => norm(c && c.hex)).filter(Boolean) : [];
    if (bc.length) {
        accent = bc[0];
        const bb = norm(brand.background);
        if (bb) { bg = bb; surface = lum(bb) < 0.2 ? mix(bb, '#ffffff', 0.05) : (lum(bb) > 0.9 ? '#ffffff' : mix(bb, '#ffffff', 0.6)); }
        source = 'brand';
    } else if (dec.colors) {
        [bg, surface, accent] = dec.colors.length >= 3 ? dec.colors : [dec.colors[0], dec.colors[0], dec.colors[1]];
        // خيارٌ يكرّر الخلفيّة سطحاً ⇒ نشتقّ سطحاً مرئيّاً
        if (bg === surface) surface = lum(bg) < 0.2 ? mix(bg, '#ffffff', 0.06) : (lum(bg) > 0.92 ? mix(bg, '#000000', 0.03) : '#ffffff');
        source = 'decision';
    }
    if (source !== 'brand' && dec.theme) {
        const isDark = lum(bg) < 0.2;
        if (dec.theme === 'dark' && !isDark) { bg = mix('#0b0f15', accent, 0.06); surface = mix('#141a22', accent, 0.06); }
        if (dec.theme === 'light' && isDark) { bg = mix('#f5f6f8', accent, 0.03); surface = '#ffffff'; }
    }
    // التمييزُ يجب أن يُرى على السطح — وإلّا (أبيضُ على أبيض) نشتقّ تمييزاً من الاتّجاه
    if (contrast(accent, surface) < 1.6) accent = dir.accent;
    const pal = buildPalette(bg, surface, accent);
    let basemap = dec.basemap || dir.basemap;
    if (!dec.basemap) { if (pal.dark && basemap === 'light') basemap = 'dark'; if (!pal.dark && basemap === 'dark') basemap = 'light'; }
    return { dir, pal, dec, basemap, motion: MOTION[dir.motion], density: DENSITY[dir.density], fonts: { head: dir.head, body: dir.body }, source };
}

function tokensCss(ds) {
    const { pal, dir, motion: mo, density: dn, fonts } = ds;
    const r = dir.radius;
    const v = [
        `color-scheme:${pal.dark ? 'dark' : 'light'}`,
        ...['bg', 'surface', 'surface-2', 'surface-3', 'line', 'line-strong', 'text', 'text-2', 'text-3', 'accent', 'accent-hover', 'accent-soft', 'accent-text', 'on-accent', 'focus', 'success', 'warning', 'danger', 'info'].map((k) => `--${k}:${pal[k]}`),
        ...pal.cat.map((c, i) => `--cat-${i + 1}:${c}`),
        ...pal.seq.map((c, i) => `--seq-${i + 1}:${c}`),
        ...pal.div.map((c, i) => `--div-${i + 1}:${c}`),
        `--font-head:"${fonts.head}",system-ui,sans-serif`, `--font-body:"${fonts.body}",system-ui,sans-serif`,
        `--fs-xs:12px`, `--fs-sm:13px`, `--fs-md:${dn.md}px`, `--fs-lg:17px`, `--fs-xl:20px`, `--fs-2xl:26px`, `--fs-3xl:34px`,
        ...[4, 8, 12, 16, 20, 24, 32, 48].map((px, i) => `--sp-${i + 1}:${px}px`),
        `--radius-sm:${Math.max(3, r - 4)}px`, `--radius:${r}px`, `--radius-lg:${r + 6}px`,
        ...pal.shadow.map((s, i) => `--shadow-${i + 1}:${s}`),
        `--ctl-h:${dn.ctl}px`, `--head-h:56px`, `--side-w:${dn.side}`, `--gap:${dn.gap}px`,
        `--dur-1:${mo.d[0]}ms`, `--dur-2:${mo.d[1]}ms`, `--dur-3:${mo.d[2]}ms`, `--ease:${mo.ease}`, `--ease-spring:cubic-bezier(.34,1.56,.64,1)`, `--stagger:${mo.stagger}ms`,
        `--scrim:${pal.scrim}`,
    ];
    return `:root{${v.join(';')}}`;
}

/* ---------------- عقدُ التصميم: يُحقن في طلب البناء الجديد ---------------- */
function designContract(opts = {}) {
    const ds = designSystem(opts);
    const { dir, pal, dec, basemap, motion: mo, fonts } = ds;
    const href = fontHref(fonts.head, fonts.body);
    const bm = BASEMAPS[basemap] || BASEMAPS.light;
    const L = [];
    L.push('[عقدُ التصميم — نظامٌ مُولَّدٌ لهذا التطبيق، مُلزِمٌ حرفيّاً]');
    L.push(`• الاتّجاه الفنّيّ: «${dir.name}» — ${dir.mood}${ds.source === 'direction' && dir.tone ? '، بطابع ' + dir.tone : ''}. السمة: ${pal.dark ? 'داكنة' : 'فاتحة'}${ds.source === 'decision' ? ' (من اختيار صاحب التطبيق)' : ds.source === 'brand' ? ' (من الهويّة المستوردة)' : ''}.`);
    L.push(`• التوقيع البصريّ (العنصر المميّز الوحيد — اصرف عليه جرأتك وأبقِ ما حوله هادئاً): ${dir.signature}.`);
    L.push(`• الخطوط: في <head> قبل <style>: <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${href}"> — العناوين var(--font-head) بوزن 600–700، والنصّ var(--font-body) 400/500.`);
    L.push('• الرموز: الصق هذه الكتلة حرفيّاً كأوّل قاعدةٍ في <style>، ولا تغيّر أسماءها ولا قيمها، وابنِ كلّ قاعدةٍ عليها (لا لون hex خارجها):');
    L.push(tokensCss(ds));
    L.push('• ألوانُ البيانات على الخريطة والمخطّطات من الرموز نفسها: const tok=n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim(); — فئات: tok("--cat-1")…tok("--cat-8") بالترتيب؛ كمّيّ متدرّج: --seq-1…--seq-5 (5 فئات، كسورٌ طبيعيّة/كمّيّات)؛ انحرافٌ عن متوسّط: --div-1…--div-5. (خصائص Leaflet وChart.js لا تفهم var() — مرّر القيمة المحلولة).');
    if (bm.code) L.push(`• الخريطة الأساس الافتراضيّة: «${bm.name}» تناسب السمة — أضِفها في الأساس القياسيّ حرفيّاً (لا تستعمل CARTO/cartocdn: يطلب مفتاحاً): const base=${bm.code}; واجعلها المُفعَّلة (base.addTo(map) بدل sat.addTo(map)) وأوّلَ خيارٍ في مبدّل الأساسات باسم '${bm.name}'، ويبقى sat وstreets خيارين بعدها.`);
    else L.push('• الخريطة الأساس الافتراضيّة: الأقمار الصناعيّة (sat) كما في الأساس القياسيّ — والواجهةُ فوقها بأسطحٍ معتمة واضحة (لا شفافيّة تُضيّع النصّ).');
    L.push(`• الحركة (${mo.note}): بالمدد --dur-1/2/3 والمنحنى --ease فقط. افتتاحيّةٌ واحدة عند التحميل: الترويسة ثمّ أقسامُ اللوحة بتتابع --stagger (fade + translateY 8px)، والأرقامُ الرئيسة تعدّ تصاعديّاً (≈700ms)، وflyTo عند اختيار عنصر (duration .8). كلُّ ما بعدها استجابةٌ لفعل المستخدم.`);
    if (dec.layout) L.push(`• تخطيط الشاشة (قرار صاحب التطبيق): ${dec.layout}.`);
    if (dec.display) L.push(`• عرض البيانات (قرار صاحب التطبيق): ${dec.display}.`);
    if (dec.popup) L.push(`• التفاصيل عند النقر (قرار صاحب التطبيق): ${dec.popup}.`);
    return { text: '\n\n' + L.join('\n'), summary: `${dir.name} · ${pal.dark ? 'داكن' : 'فاتح'} · تمييز ${pal.accent} · ${fonts.head}/${fonts.body} · أساس ${bm.name}`, system: ds };
}

/* ---------------- كسوةُ الخريطة (تُحقن حتميّاً) ----------------
   تُوضع مباشرةً بعد leaflet.css: تتغلّب على أنماطه الافتراضيّة بالترتيب، وتتغلّب عليها أنماطُ التطبيق
   (التي تأتي بعدها) — فهي أرضيّةٌ احترافيّة لا قيد. تقرأ رموزَ العقد بقيمٍ احتياطيّة محايدة. */
const MAP_CHROME_VER = '1';
const MAP_CHROME = `<style data-pn="map-chrome" data-v="${MAP_CHROME_VER}">`
 + '.leaflet-container{font-family:var(--font-body,inherit);background:var(--surface-2,#e9ecef)}'
 + '.leaflet-popup-content-wrapper{background:var(--surface-3,#fff);color:var(--text,#111827);border-radius:var(--radius-lg,14px);box-shadow:var(--shadow-3,0 18px 36px -10px rgba(16,24,40,.22));border:1px solid var(--line,rgba(16,24,40,.08))}'
 + '.leaflet-popup-content{margin:14px 16px;font-size:var(--fs-sm,13px);line-height:1.65;min-width:180px}'
 + '.leaflet-popup-tip{background:var(--surface-3,#fff);box-shadow:none;border:1px solid var(--line,rgba(16,24,40,.08))}'
 + '.leaflet-container a.leaflet-popup-close-button{color:var(--text-3,#6b7280);width:28px;height:28px;font:400 20px/26px system-ui;inset-inline-end:6px;top:6px;border-radius:8px}'
 + '.leaflet-container a.leaflet-popup-close-button:hover{background:var(--surface-2,#f1f3f5);color:var(--text,#111827)}'
 + '.leaflet-tooltip{background:var(--surface-3,#fff);color:var(--text,#111827);border:1px solid var(--line,rgba(16,24,40,.1));border-radius:8px;box-shadow:var(--shadow-2,0 4px 12px rgba(16,24,40,.12));padding:4px 10px;font:500 12px/1.5 var(--font-body,inherit)}'
 + '.leaflet-tooltip-top:before{border-top-color:var(--surface-3,#fff)}.leaflet-tooltip-bottom:before{border-bottom-color:var(--surface-3,#fff)}.leaflet-tooltip-left:before{border-left-color:var(--surface-3,#fff)}.leaflet-tooltip-right:before{border-right-color:var(--surface-3,#fff)}'
 + '.leaflet-bar,.leaflet-touch .leaflet-bar,.leaflet-touch .leaflet-control-layers{border:1px solid var(--line,rgba(16,24,40,.12));border-radius:var(--radius,10px);box-shadow:var(--shadow-2,0 4px 12px rgba(16,24,40,.12));overflow:hidden;background-clip:padding-box}'
 + '.leaflet-bar a,.leaflet-touch .leaflet-bar a{background:var(--surface-3,#fff);color:var(--text,#111827);border-bottom:1px solid var(--line,rgba(16,24,40,.1));width:34px;height:34px;line-height:34px;transition:background-color .15s}'
 + '.leaflet-bar a:hover,.leaflet-bar a:focus-visible{background:var(--surface-2,#f1f3f5);color:var(--accent-text,var(--text,#111827))}'
 + '.leaflet-bar a.leaflet-disabled{background:var(--surface-2,#f4f4f5);color:var(--text-3,#9ca3af)}'
 + '.leaflet-control-layers{background:var(--surface-3,#fff);color:var(--text,#111827)}'
 + '.leaflet-control-layers-expanded{padding:10px 12px;font-size:var(--fs-sm,13px);line-height:1.9}'
 + '.leaflet-control-layers-separator{border-top-color:var(--line,rgba(16,24,40,.1))}'
 + '.leaflet-control-layers input{accent-color:var(--accent,#2563eb)}'
 + '.leaflet-control-scale-line{background:transparent;border-color:var(--text-2,#4b5563);color:var(--text-2,#4b5563);text-shadow:0 0 2px var(--surface,#fff)}'
 + '.leaflet-container .leaflet-control-attribution{background:color-mix(in srgb,var(--surface,#fff) 82%,transparent);color:var(--text-3,#6b7280);font-size:10px;border-radius:6px 0 0 0;padding:1px 6px}'
 + '.leaflet-container .leaflet-control-attribution a{color:var(--text-2,#4b5563)}'
 + '.leaflet-interactive{transition:fill-opacity .15s,stroke-width .15s}'
 + '@media (prefers-reduced-motion:reduce){.leaflet-interactive,.leaflet-bar a{transition:none}}'
 + '</style>';

/* CARTO صار يطبع «API KEY REQUIRED» على بلاطاته ⇒ أيُّ رابطٍ له (في المولَّد أو في تطبيقٍ قديم) يُحوَّل
   لمقابله من Esri بلا مفتاح. ترتيبُ الإحداثيّات يختلف: CARTO {z}/{x}/{y} وEsri {z}/{y}/{x}. */
const CARTO_RE = /https?:\/\/(?:\{s\}|[a-d])\.basemaps\.cartocdn\.com\/(?:rastertiles\/)?([a-z_]+)\/\{z\}\/\{x\}\/\{y\}(?:\{r\}|@2x)?\.png/gi;
function fixCarto(text) {
    if (!/cartocdn/i.test(text || '')) return text;
    return text.replace(CARTO_RE, (m, style) => {
        const s = style.toLowerCase();
        const p = /dark/.test(s) ? 'Canvas/World_Dark_Gray_Base' : /voyager/.test(s) ? 'World_Street_Map' : 'Canvas/World_Light_Gray_Base';
        return `${ESRI}${p}/MapServer/tile/{z}/{y}/{x}`;
    });
}

/* أيقوناتُ Lucide تُرسم من <i data-lucide> — والتطبيقُ يولّد عناصرَ بعد التحميل فينسى استدعاءَ
   createIcons ⇒ أيقوناتٌ فارغة. حارسٌ يرسم كلَّ أيقونةٍ جديدة تلقائيّاً (يتجاهل الـsvg المرسوم فلا حلقة). */
const ICONS_AUTO = '<script data-pn="icons-auto">(function(){var t;function r(){try{if(window.lucide&&lucide.createIcons)lucide.createIcons()}catch(e){}}'
 + 'function q(){clearTimeout(t);t=setTimeout(r,40)}function w(n){return n&&n.nodeType===1&&n.tagName.toLowerCase()!=="svg"&&(n.hasAttribute("data-lucide")||(n.querySelector&&n.querySelector("[data-lucide]:not(svg)")))}'
 + 'function s(){r();try{new MutationObserver(function(m){for(var i=0;i<m.length;i++){var a=m[i].addedNodes;for(var j=0;j<a.length;j++)if(w(a[j])){q();return}}}).observe(document.body,{childList:true,subtree:true})}catch(e){}}'
 + 'if(document.readyState==="complete")s();else addEventListener("load",s)})();</script>';

/* أيقونةُ تبويبٍ من لون التمييز حين لا يضع التطبيقُ واحدة — المنتجُ لا يظهر بأيقونةٍ فارغة */
function faviconTag(html) {
    const m = /--accent\s*:\s*(#[0-9a-f]{6}|#[0-9a-f]{3})\b/i.exec(html || '');
    const c = norm(m && m[1]) || '#0f766e';
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='${c}'/><path d='M16 7a7 7 0 0 0-7 7c0 5.2 7 11 7 11s7-5.8 7-11a7 7 0 0 0-7-7zm0 9.6a2.6 2.6 0 1 1 0-5.2 2.6 2.6 0 0 1 0 5.2z' fill='${contrast('#ffffff', c) >= 3 ? '#ffffff' : '#0b0f19'}'/></svg>`;
    return `<link rel="icon" data-pn="favicon" href="data:image/svg+xml,${encodeURIComponent(svg)}">`;
}

/* فحوصٌ تصميميّة حتميّة (بلا توكِنز) — تذهب للمراجِع كتحذيراتٍ قابلة للإصلاح */
function designWarnings(html, js) {
    const h = String(html || ''), code = String(js || '');
    const w = [];
    const markup = h.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '').replace(/<style\b[\s\S]*?<\/style\s*>/gi, '');
    const css = (h.match(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi) || []).join('\n');
    const arabic = /[؀-ۿ]/.test(markup);
    if (/\bL\.marker\s*\(/.test(code) && !/divIcon|L\.icon\s*\(|\bicon\s*:/.test(code))
        w.push('تصميم: علاماتُ Leaflet الزرقاء الافتراضيّة مستعملة — استبدلها بـL.circleMarker أو L.divIcon بألوان الرموز (--cat-*/--accent) وحالةِ تحديدٍ واضحة.');
    if (/(^|[^\w.$])(alert|confirm)\s*\(|window\.prompt\s*\(/.test(code))
        w.push('تصميم: alert/confirm نوافذُ متصفّحٍ خام تكسر تجربة المنتج — استعمل toast للإشعار وحواراً (dialog) مُصمَّماً للتأكيد.');
    const emo = (markup + code).match(/[\u{1F300}-\u{1FAFF}]/gu) || [];
    if (emo.length > 4) w.push(`تصميم: ${emo.length} رمزاً تعبيريّاً (إيموجي) يُستعمل أيقونات — استبدلها بأيقونات SVG خطّيّة موحّدة (Lucide).`);
    if (arabic && /letter-spacing\s*:\s*(?!0[;\s}]|0px|normal|-|0\.0)[\d.]+/i.test(css))
        w.push('تصميم: letter-spacing موجبٌ يقطّع وصلَ الحروف العربيّة — احذفه عن النصوص العربيّة.');
    if (!/:root\s*\{[^}]*--/.test(css)) w.push('تصميم: لا رموز تصميم في :root — عرّف الألوان والمسافات والخطوط متغيّراتٍ واستعملها.');
    if (/(transition|animation)\s*:/.test(css) && !/prefers-reduced-motion/.test(h))
        w.push('تصميم: حركةٌ بلا احترام prefers-reduced-motion — أضِف @media (prefers-reduced-motion:reduce) يوقفها.');
    if (arabic && !/fonts\.googleapis\.com|@font-face/.test(h))
        w.push('تصميم: لا خطّ عربيّ مُحمَّل — النصّ يسقط على خطّ النظام. حمّل خطّاً عربيّاً احترافيّاً (IBM Plex Sans Arabic / Readex Pro).');
    return w;
}

module.exports = { fixCarto, designSystem, designContract, tokensCss, buildPalette, readDecisions, contrast, MAP_CHROME, MAP_CHROME_VER, ICONS_AUTO, faviconTag, designWarnings, FONTS, BASEMAPS, DIRECTIONS };
