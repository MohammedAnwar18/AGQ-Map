/* ============================================================================
   معاني طبقات المكتبة — ما تعنيه الطبقة فعلاً، لا ما يوحي به اسمُها التقنيّ.
   سببُه حقيقيّ: طبقاتٌ كثيرة slug‑ها «settlements_02_*» وهي في الواقع حواجزُ وجدارٌ
   وبؤرٌ وأوامرُ هدم، و«محطات التحويل الإسرائيليّة» تشبه «مستوطنات» لفظيّاً — فكانت
   المطابقةُ بالكلمات تقترح لطلبٍ عن المستوطنات طبقةَ كهرباء. هنا يُعرَّف لكلّ طبقة:
     topic   موضوعُها بالعربيّة الواضحة
     owner   pal | isr | neutral   (جهةُ المعالم: فلسطينيّة/إسرائيليّة/محايدة)
     role    feature | boundary | zone
     level   westbank | governorate | lgu   (لطبقات الحدود فقط)
     note    تمييزٌ يمنع الخلط
   ثابتٌ، بلا ذكاءٍ ولا شبكة. والطبقاتُ الجديدة غيرُ المعرّفة تُوصَف من اسمها كما هي.
   ============================================================================ */

const RULES = [
    [/^westbank_borde/, { topic: 'حدود الضفة الغربية (الإطار الخارجيّ)', owner: 'neutral', role: 'boundary', level: 'westbank' }],
    [/^(westbank_gover|governarates_17|governarates_1$|governorateslandboundary)/, { topic: 'حدود المحافظات الفلسطينيّة (11 محافظة في الضفة)', owner: 'pal', role: 'boundary', level: 'governorate', note: 'حدُّ المحافظة كاملةً بكلّ بلداتها — ليس حدَّ المدينة. هي المصدرُ الوحيد لحدود المحافظات. الاسمُ العربيّ في Name_AR (نابلس، الخليل…) والإنجليزيّ في Name' }],
    [/^boundaries_/, { topic: 'حدود أراضي البلدات والقرى والمدن (الهيئات المحليّة الفلسطينيّة)', owner: 'pal', role: 'boundary', level: 'lgu', note: 'حدُّ المدينة/البلدة/القرية نفسها (مضلّعٌ لكلّ هيئة محليّة) — هذا «حدود البلدة/المدينة»' }],
    [/^abc_areas/, { topic: 'تقسيم أوسلو: مناطق أ/ب/ج (حدود الصلاحيات)', owner: 'neutral', role: 'zone', note: 'تصنيفٌ إداريّ‑أمنيّ للأرض — ليس حدودَ بلدةٍ ولا محافظة. لا يُستعمل إلّا إن ذُكرت مناطق أ/ب/ج أو «الصلاحيات» صراحةً' }],
    [/^communities_06_0/, { topic: 'مواقع التعديل التنظيميّ والتخطيط التفصيليّ', owner: 'pal', role: 'feature', note: 'مشاريعُ مخطّطاتٍ هيكليّة، لا نقاطُ التجمّعات' }],
    [/^communities_/, { topic: 'التجمّعات السكّانيّة الفلسطينيّة (نقطةٌ لكلّ بلدة/قرية/تجمّع)', owner: 'pal', role: 'feature', note: 'فلسطينيّة فقط — لا تضمّ مستوطنات' }],
    [/^settlements_02_4/, { topic: 'البؤر الاستيطانيّة الإسرائيليّة (Outposts)', owner: 'isr', role: 'feature', note: 'بؤرٌ فقط — المستوطنات نفسها في طبقة «المستوطنات الإسرائيليّة — مساحاتها المبنيّة» (settlements_02_2)' }],
    [/^settlements_02_2$/, { topic: 'المستوطنات الإسرائيليّة — مساحاتُها المبنيّة (2016)', owner: 'isr', role: 'feature', note: 'مضلّعُ المساحة المبنيّة لكلّ مستوطنة — هذه هي «المستوطنات» حين تُطلب (من GeoMOLG)' }],
    [/^settlements_02_3$/, { topic: 'سياج المستوطنات الإسرائيليّة', owner: 'isr', role: 'feature' }],
    [/^settlements_02_5$/, { topic: 'مواقع خدماتيّة للمستوطنات', owner: 'isr', role: 'feature' }],
    [/^settlements_02_6$/, { topic: 'مواقع سياحيّة للاحتلال', owner: 'isr', role: 'feature' }],
    [/^settlements_02_7$/, { topic: 'المناطق الصناعيّة الإسرائيليّة (2016)', owner: 'isr', role: 'feature' }],
    [/^settlements_02_8$/, { topic: 'المواقع العسكريّة الإسرائيليّة', owner: 'isr', role: 'feature' }],
    [/^settlements_02_9$/, { topic: 'أوامر وضع اليد الإسرائيليّة', owner: 'isr', role: 'zone', note: 'أراضٍ فلسطينيّة صدرت بحقّها أوامر وضع يد' }],
    [/^settlements_02_11$/, { topic: 'الأراضي المعزولة كلّيّاً بالجدار', owner: 'isr', role: 'zone', note: 'الأرض فلسطينيّة عزلها الجدار' }],
    [/^settlements_02_12$/, { topic: 'الأراضي التي ستُعزل بالجدار حال اكتماله', owner: 'isr', role: 'zone', note: 'الأرض فلسطينيّة' }],
    [/^settlements_02_1$/, { topic: 'الحواجز العسكريّة الإسرائيليّة', owner: 'isr', role: 'feature' }],
    [/^settlements_02_10/, { topic: 'جدار الفصل العنصريّ (2016)', owner: 'isr', role: 'feature' }],
    [/^settlements_02_13/, { topic: 'أوامر الهدم الإسرائيليّة لمنشآتٍ فلسطينيّة (2017)', owner: 'isr', role: 'feature', note: 'المنشآت فلسطينيّة، والأوامر صادرةٌ عن الاحتلال' }],
    [/^settlements_02_0$/, { topic: 'بوّابات الجدار والمعابر (OCHA)', owner: 'isr', role: 'feature' }],
    [/^thepalestinianelectricitytransmission_02_1/, { topic: 'محطات تحويل الكهرباء الإسرائيليّة', owner: 'isr', role: 'feature', note: 'بنيةٌ تحتيّة كهربائيّة — لا علاقة لها بالمستوطنات' }],
    [/^thepalestinianelectricitytransmission_02_0/, { topic: 'محطات تحويل الكهرباء الفلسطينيّة', owner: 'pal', role: 'feature' }],
    [/^thepalestinianelectricitytransmission_02_2/, { topic: 'أبراج الضغط العالي (161 ك.ف)', owner: 'neutral', role: 'feature' }],
    [/^thepalestinianelectricitytransmission_02_3/, { topic: 'خطوط الضغط العالي (161 ك.ف)', owner: 'neutral', role: 'feature' }],
    [/^parcels_/, { topic: 'قطع الأراضي المسجّلة', owner: 'pal', role: 'feature' }],
    [/^blocks_/, { topic: 'أحواض التسوية (مجموعات القطع)', owner: 'pal', role: 'feature' }],
    [/^facilities_/, { topic: 'مرافق عامّة متنوّعة (مستشفيات، عيادات، صيدليّات، مدارس، دوائر…) — النوع في حقل LayerName_Arabic', owner: 'neutral', role: 'feature', note: 'صفِّها بحقل النوع لأيّ مرفقٍ بعينه' }],
    [/^schools_/, { topic: 'مدارس الضفة الغربية', owner: 'pal', role: 'feature' }],
    [/^mosques_/, { topic: 'المساجد', owner: 'pal', role: 'feature' }],
    [/^archaeologicalsites_/, { topic: 'المواقع الأثريّة والتراثيّة', owner: 'neutral', role: 'feature' }],
    [/^water_02_1/, { topic: 'الأودية ومجاري المياه', owner: 'neutral', role: 'feature' }],
    [/^water_02_0/, { topic: 'آبار المياه', owner: 'pal', role: 'feature' }],
    [/^springs_/, { topic: 'الينابيع', owner: 'neutral', role: 'feature' }],
    [/^land_use_/, { topic: 'استخدامات الأراضي', owner: 'neutral', role: 'feature' }],
    [/^slope_/, { topic: 'ميل الأرض (الانحدار)', owner: 'neutral', role: 'feature' }],
    [/^soil_/, { topic: 'أنواع التربة', owner: 'neutral', role: 'feature' }],
    [/^natural-reserv/, { topic: 'المحميّات الطبيعيّة', owner: 'neutral', role: 'feature' }],
    [/^dumping_/, { topic: 'مكبّات النفايات', owner: 'neutral', role: 'feature' }],
    [/^airstrips_/, { topic: 'مهابط الطائرات', owner: 'neutral', role: 'feature' }],
    [/^industrialcities/, { topic: 'المدن الصناعيّة', owner: 'pal', role: 'feature' }],
    [/^basins_/, { topic: 'الأحواض المائيّة الجوفيّة', owner: 'neutral', role: 'feature' }],
];
/* ما ليس في المكتبة ويُطلب كثيراً — ليُقال بصدقٍ لا أن يُستبدل بطبقةٍ أخرى */
const GAPS = [];   // المستوطناتُ الكبرى صارت متاحةً من GeoMOLG (settlements_02_2)
const OWNER_AR = { pal: 'فلسطينيّ', isr: 'إسرائيليّ', neutral: '' };
const ROLE_AR = { boundary: 'حدود', zone: 'تقسيم مناطق', feature: '' };

function senseOf(slug) {
    const base = String(slug || '').replace(/_in\d+$/, '');
    const hit = RULES.find(([re]) => re.test(base));
    return hit ? hit[1] : null;
}

/* الطبقاتُ المكرّرة (3 نسخٍ من حدود المحافظات) تُطوى في واحدة، والفارغةُ تُحذف */
const govs = require('./govs');
const PREFER_GOV = govs.GOV_SLUG;   // Governarates_1 — المصدرُ الوحيد لحدود المحافظات
function dedupe(cat) {
    const hasGov = cat.some((l) => l.slug === PREFER_GOV);
    return cat.filter((l) => (l.live || Number(l.count) > 0) && !(hasGov && govs.isDuplicate(l.slug)));
}

/* سطرٌ لكلّ طبقة: slug · الموضوع · الجهة · النوع · العدد · الهندسة · ملاحظة · حقول */
function senseLine(l, withFields = true) {
    const s = senseOf(l.slug);
    const geo = /point/i.test(l.geometry || '') ? 'نقاط' : /line/i.test(l.geometry || '') ? 'خطوط' : /polygon/i.test(l.geometry || '') ? 'مضلّعات' : '';
    const topic = s && !l.live ? s.topic : l.name;   // الحيّةُ باسمها الرسميّ: قاعدةُ العائلة (boundaries_*) تُسمّي المختلفاتِ اسماً واحداً
    const town = /_in\d+$/.test(l.slug) ? ' (نسخةٌ مُنقّحة لهذه البلدة)' : '';
    const tags = [s && OWNER_AR[s.owner], s && ROLE_AR[s.role]].filter(Boolean).join('، ');
    return `• ${l.slug} — ${topic}${town}${tags ? ` [${tags}]` : ''} — ${l.live ? 'GeoMOLG مباشر ·' : Number(l.count || 0).toLocaleString('en')} ${geo}`
        + (s && s.note ? ` — ${s.note}` : '')
        + (withFields && (l.fields || []).length ? ` — حقول: ${l.fields.slice(0, 8).join(', ')}` : '');
}
function semanticCatalog(cat, withFields = true) {
    const rows = dedupe(cat);
    return rows.map((l) => senseLine(l, withFields)).join('\n')
        + (GAPS.length ? '\n\nغيرُ متوفّر في المكتبة:\n' + GAPS.map((g) => '• ' + g).join('\n') : '');
}

/* الاسمُ العربيّ الواضح للعرض (خيارات الأسئلة، رسائل الواجهة) */
function topicOf(l) { const s = senseOf(l.slug); return s ? s.topic : (l.name || l.slug); }

/* أسماءٌ تعني مدينةً ومحافظةً معاً — إن وردت بلا «محافظة/مدينة/بلدة» فالطلبُ ملتبس ويُسأل عنه */
const GOV_NAMES = [
    ['نابلس', 'Nablus'], ['الخليل', 'Hebron'], ['جنين', 'Jenin'], ['طولكرم', 'Tulkarm'], ['قلقيلية', 'Qalqiliya'],
    ['سلفيت', 'Salfit'], ['رام الله', 'Ramallah & Al Bireh'], ['بيت لحم', 'Bethlehem'], ['أريحا', 'Jericho'], ['طوباس', 'Tubas'], ['القدس', 'Jerusalem'],
];
const norm = (x) => String(x || '').replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
function govOrCity(text) {
    const words = norm(text).replace(/[^؀-ۿa-z0-9\s]/gi, ' ').split(/\s+/).filter(Boolean);
    const strip = (w) => w.replace(/^(و|ف)?(ب|ل|ك)?(ال)?/, '');
    for (const [ar, en] of GOV_NAMES) {
        const parts = norm(ar).split(' ').map(strip);
        for (let i = 0; i + parts.length <= words.length; i++) {
            if (!parts.every((p, k) => strip(words[i + k]) === p || words[i + k] === p)) continue;
            if (parts.length === 1 && strip(words[i]) !== parts[0]) continue;
            const prev = words.slice(Math.max(0, i - 2), i).join(' ');
            if (/محافظ/.test(prev)) return { name: ar, en, level: 'governorate', explicit: true };
            if (/مدينه|بلديه|بلده|قريه|مخيم/.test(prev)) return { name: ar, en, level: 'lgu', explicit: true };
            return { name: ar, en, level: null, explicit: false };
        }
    }
    return null;
}

/* بحثٌ لفظيٌّ بسيط عن طبقةٍ تحمل كلَّ كلمات العبارة (بعد نزع أل التعريف والجمع) */
const STOP = /^(طبق|بيان|داتا|خريط|معلوم|حدود|داخل|ضمن|بلد|قري|مدين|محافظ|غير|متوفر|جيومولج|مكتب|جميع|كافه)/;
const words = (t) => norm(t).replace(/[^؀-ۿ\s]/g, ' ').split(/\s+/).map((w) => w.replace(/^(و|ف)?(ب|ل|ك)?(ال|لل)/, '').replace(/(ات|ون|ين|يه|ه|ي)$/, '')).filter((w) => w.length >= 3 && !STOP.test(w));
function findByWords(text, cat) {
    const w = words(text);
    if (!w.length || w.length > 4) return null;
    const hits = cat.filter((l) => { const n = words(l.name); return w.every((x) => n.some((y) => y === x || (x.length > 3 && y.startsWith(x)))); });
    return hits.sort((a, b) => words(a.name).length - words(b.name).length)[0] || null;
}

module.exports = { words, findByWords, senseOf, semanticCatalog, senseLine, topicOf, dedupe, govOrCity, GOV_NAMES, GAPS, PREFER_GOV };
