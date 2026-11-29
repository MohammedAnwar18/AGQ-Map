/* ============================================================================
   مفرداتُ أماكن خريطة بالنوفا
   ----------------------------------------------------------------------------
   حقلُ shops.category نصٌّ حرٌّ يكتبه المستخدمون، فجاء مبعثراً: «جامعة»
   و«University» و«كلية جامعية» شيءٌ واحد، و«وزارة» و«بلدية» و«مكتب حكومي»
   و«نقابة» كلُّها جهاتٌ رسميّة. فلو طابقنا الطلبَ بالنصّ الخام لفات المستخدمَ
   أكثرُ ممّا وجد.

   الحلُّ طبقةُ مفاهيمَ بين كلام المستخدم وقيم القاعدة. وهي لا تحمل قائمةَ
   تصنيفاتٍ مكتوبةً بيدٍ — تلك تَبلى كلّما أضاف صاحبُ الخريطة تصنيفاً جديداً.
   بل تقرأ التصنيفاتِ الموجودةَ فعلاً من القاعدة وتُسنِدها إلى المفاهيم
   بأنماطِ جذور. فالتصنيفُ الجديد «مركز صحّي» يقع تحت «صحّة» وحده.
   ============================================================================ */

/* تطبيعٌ عربيٌّ خفيف: الهمزات والألف المقصورة والتاء المربوطة والتشكيل.
   بدونه لا يطابق «الوزارات» قيمةَ «وزارة». */
const norm = (s) => String(s || '')
    .replace(/[ً-ْٰـ]/g, '')     // تشكيل وتطويل
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/* ── مطابقةٌ على بداية الكلمة لا في وسطها ──
   الجذرُ القصير يُوقِع في فخّ: «طب» موجودةٌ داخل «تطبيق»، فكان طلبُ «ابنِ
   تطبيقاً…» يجلب المستشفياتِ والعيادات. فنُلزِم الجذرَ أن يبدأ كلمةً، مع
   السماح بالسوابق العربيّة الملتصقة (ال، و، ب، ل، بال، وال…). */
const SEP = '(?:^|[\\s\\u060C\\u061B.,;:!؟?()\\[\\]{}«»"\'/\\\\|+\\-–—_])';
const PRE = '(?:ال|و|ف|ب|ك|ل|لل|بال|وال|فال|كال|والل)?';
const atWordStart = (stems) => new RegExp(SEP + PRE + '(?:' + stems.join('|') + ')', 'i');
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* المفاهيم. `ask` جذورٌ تُطابَق على كلام المستخدم، و`cat` جذورٌ تُطابَق على
   قيمة التصنيف في القاعدة. جذورٌ لا كلماتٌ كاملة، فيطابق المفردُ والجمعُ
   والمعرّف. الترتيب مقصود: الأخصُّ أوّلاً («مكتبة» ثقافةٌ لا مكتبَ أعمال). */
const RAW = [
    {
        id: 'government', label: 'جهاتٌ حكوميّةٌ ورسميّة',
        ask: ['وزار', 'حكوم', 'رسمي', 'دائر', 'دوائر', 'بلدي', 'نقاب', 'سلطه', 'مجلس', 'ministr', 'governm', 'municipal'],
        cat: ['وزار', 'حكوم', 'بلدي', 'نقاب', 'سلطه', 'مجلس', 'ministr', 'governm', 'municipal'],
    },
    {
        id: 'health', label: 'صحّةٌ وطوارئ',
        ask: ['صح', 'مستشف', 'عياد', 'طب', 'صيدل', 'اسعاف', 'مختبر', 'clinic', 'hospital', 'pharmac', 'health', 'medic'],
        cat: ['مستشف', 'عياد', 'طب', 'صيدل', 'صح', 'مختبر', 'clinic', 'hospital', 'pharmac', 'health', 'medic'],
    },
    {
        id: 'education', label: 'تعليم',
        ask: ['جامع', 'كلي', 'مدرس', 'مدارس', 'تعليم', 'طلاب', 'تربي', 'روضه', 'university', 'school', 'college', 'campus'],
        cat: ['جامع', 'كلي', 'مدرس', 'تعليم', 'تربي', 'روضه', 'اكاديم', 'university', 'school', 'college'],
    },
    {
        id: 'culture', label: 'ثقافةٌ وتراث',
        ask: ['ثقاف', 'متحف', 'متاحف', 'مكتب(?:ه|ات)', 'تراث', 'اثار', 'museum', 'librar', 'herit'],
        cat: ['ثقاف', 'متحف', 'مكتب(?:ه|ات)', 'تراث', 'اثار', 'museum', 'librar'],
    },
    {
        id: 'recreation', label: 'ترفيهٌ ورياضة',
        ask: ['حديق', 'حدائق', 'ملعب', 'ملاعب', 'رياض', 'منتزه', 'ترفيه', 'نادي', 'park', 'stadium', 'sport'],
        cat: ['حديق', 'ملعب', 'رياض', 'منتزه', 'ترفيه', 'نادي', 'park', 'stadium', 'sport'],
    },
    {
        id: 'finance', label: 'بنوكٌ وماليّة',
        ask: ['بنك', 'بنوك', 'مصرف', 'صراف', 'مالي', 'تمويل', 'bank', 'financ'],
        cat: ['بنك', 'مصرف', 'صراف', 'مالي', 'bank', 'financ'],
    },
    {
        id: 'fuel', label: 'محطّاتُ وقود',
        ask: ['وقود', 'بنزين', 'محروقات', 'سولار', 'fuel', 'petrol'],
        cat: ['وقود', 'بنزين', 'محروقات', 'سولار', 'fuel', 'petrol'],
    },
    {
        id: 'hospitality', label: 'ضيافةٌ ومطاعم',
        ask: ['فندق', 'فنادق', 'مطعم', 'مطاعم', 'مقهي', 'قهوه', 'كافيه', 'استراح', 'hotel', 'restaurant', 'cafe', 'coffee'],
        cat: ['فندق', 'مطعم', 'مقهي', 'قهوه', 'كافيه', 'استراح', 'hotel', 'restaurant', 'cafe', 'coffee'],
    },
    {
        id: 'shopping', label: 'تسوّقٌ وتجارة',
        ask: ['تسوق', 'تجار', 'محل', 'محلات', 'سوق', 'اسواق', 'مول', 'متجر', 'بقال', 'سوبرماركت', 'ملابس', 'احذي', 'shop', 'mall', 'store', 'market'],
        cat: ['تسوق', 'تجار', 'محل', 'سوق', 'مول', 'متجر', 'بقال', 'سوبرماركت', 'ملابس', 'احذي', 'shop', 'mall', 'store', 'market'],
    },
    {
        id: 'business', label: 'شركاتٌ وأعمال',
        ask: ['شرك', 'مصنع', 'مصانع', 'اعمال', 'company', 'factory', 'busines'],
        cat: ['شرك', 'مصنع', 'company', 'factory', 'busines'],
    },
    {
        id: 'transport', label: 'نقلٌ ومرور',
        ask: ['مواصلات', 'نقل', 'حافل', 'باص', 'موقف', 'مواقف', 'مرور', 'اشار', 'مطار', 'transport', 'bus', 'parking', 'traffic'],
        cat: ['مواصلات', 'نقل', 'حافل', 'باص', 'موقف', 'مرور', 'اشار', 'مطار', 'transport', 'bus', 'parking', 'traffic'],
    },
];

const CONCEPTS = RAW.map((c) => ({
    id: c.id, label: c.label, ask: atWordStart(c.ask), cat: atWordStart(c.cat),
}));

/* التصنيفاتُ الحيّةُ من القاعدة — صاحبُ الخريطة يُحدّثها باستمرار، فنقرأها
   كلَّ دقيقةٍ بدل تجميدها. خبأٌ قصيرٌ لئلّا نستعلم مع كلّ توليد. */
let CACHE = { at: 0, rows: null };
const TTL = 60000;

async function loadCategories(pool) {
    if (CACHE.rows && Date.now() - CACHE.at < TTL) return CACHE.rows;
    const sql = `
        SELECT category, SUM(n)::int AS count FROM (
            SELECT category, count(*) AS n FROM shops
             WHERE is_hidden = FALSE AND latitude IS NOT NULL AND longitude IS NOT NULL
             GROUP BY category
            UNION ALL
            SELECT category, count(*) AS n FROM university_facilities
             WHERE latitude IS NOT NULL AND longitude IS NOT NULL
             GROUP BY category
        ) t
        WHERE category IS NOT NULL AND btrim(category) <> ''
        GROUP BY category ORDER BY 2 DESC`;
    let rows;
    try {
        rows = (await pool.query(sql)).rows;
    } catch {
        // قد لا يوجد جدولُ المرافق في كلّ بيئة — نكتفي بالمحلّات
        try {
            rows = (await pool.query(`
                SELECT category, count(*)::int AS count FROM shops
                 WHERE is_hidden = FALSE AND latitude IS NOT NULL AND longitude IS NOT NULL
                   AND category IS NOT NULL AND btrim(category) <> ''
                 GROUP BY category ORDER BY 2 DESC`)).rows;
        } catch { return []; }
    }
    CACHE = { at: Date.now(), rows };
    return rows;
}

/* أيُّ مفهومٍ ينتمي إليه تصنيفٌ خام؟ (قد ينتمي لأكثرَ من واحد) */
const conceptsOf = (category) => {
    const c = norm(category);
    return CONCEPTS.filter((k) => k.cat.test(c));
};

/* أيُّ المفاهيم ذكرها المستخدم؟ */
const detectConcepts = (text) => {
    const t = norm(text);
    return CONCEPTS.filter((k) => k.ask.test(t));
};

/**
 * حلُّ الطلب إلى تصنيفاتٍ حقيقيّةٍ موجودةٍ في القاعدة.
 * يُعيد null إن لم يُذكَر شيءٌ — فلا نحقن ضجيجاً في البرومبت.
 */
const PLACES_UNION = `
    SELECT category, latitude, longitude FROM shops
     WHERE is_hidden = FALSE AND latitude IS NOT NULL AND longitude IS NOT NULL
    UNION ALL
    SELECT category, latitude, longitude FROM university_facilities
     WHERE latitude IS NOT NULL AND longitude IS NOT NULL`;

async function resolvePlaces(pool, text, bbox) {
    if (!pool || !text) return null;
    const cats = await loadCategories(pool);
    if (!cats.length) return null;

    const t = norm(text);
    const picked = new Map();        // category -> { category, count, via, direct }

    /* ١) سمّى التصنيفَ صراحةً. نُقارن بالجذوع لا بالنصّ الحرفيّ، وإلّا لم
       تُطابِق «الوزارات» قيمةَ «وزارة». الشرط: كلُّ جذوع التصنيف تظهر في
       الطلب على بداية كلمة. */
    for (const row of cats) {
        const stems = norm(row.category).split(' ').filter(Boolean)
            .map((w) => w.replace(/(?:ات|يه|ه|ين|ون)$/, ''))
            .filter((w) => w.length >= 3)
            .slice(0, 3);
        if (stems.length && stems.every((s) => atWordStart([escapeRe(s)]).test(t))) {
            picked.set(row.category, { ...row, via: 'سمّاه الطلبُ صراحةً', direct: true });
        }
    }

    // ٢) عبر المفاهيم («المؤسّسات الحكوميّة» ⇒ وزارة + بلدية + مكتب حكومي + نقابة)
    const concepts = detectConcepts(t);
    for (const con of concepts) {
        for (const row of cats) {
            if (con.cat.test(norm(row.category)) && !picked.has(row.category)) {
                picked.set(row.category, { ...row, via: con.label, direct: false });
            }
        }
    }

    if (!picked.size) return null;

    /* كم من هذه المواقع يقع داخل المنطقة التي ذكرها الطلب؟
       أغلبُ أماكن الخريطة اليوم في رام الله، فطلبُ «وزارات نابلس» كان
       سيُظهِر دبابيسَ رام الله منسوبةً إلى نابلس. نحسب العددَ الصادقَ هنا
       ليقوله النموذجُ بدل أن يُخطئ به. */
    let inPlace = null;
    if (bbox && bbox.length === 4 && bbox.every(Number.isFinite)) {
        try {
            const r = await pool.query(
                `SELECT count(*)::int n FROM (${PLACES_UNION}) p
                  WHERE p.category = ANY($1)
                    AND p.longitude BETWEEN $2 AND $4 AND p.latitude BETWEEN $3 AND $5`,
                [[...picked.keys()], bbox[0], bbox[1], bbox[2], bbox[3]]);
            inPlace = r.rows[0].n;
        } catch { inPlace = null; }
    }
    // الصريحُ أوّلاً ثمّ الأكثرُ عدداً — فيرى النموذجُ ما طُلب بالضبط في الصدارة
    const list = [...picked.values()].sort((a, b) =>
        (b.direct ? 1 : 0) - (a.direct ? 1 : 0) || (b.count || 0) - (a.count || 0));
    return {
        categories: list,
        total: list.reduce((s, r) => s + (r.count || 0), 0),
        hasDirect: list.some((r) => r.direct),
        inPlace,
        bbox: inPlace === null ? null : bbox,
        concepts: concepts.map((c) => ({ id: c.id, label: c.label })),
    };
}

module.exports = { CONCEPTS, norm, loadCategories, conceptsOf, detectConcepts, resolvePlaces };
