/* ============================================================================
   جسرُ المحرّك ← مكتبة البيانات
   قبل التوليد نسأل المكتبة: أيُّ طبقاتٍ تناسب هذا الطلب، وأيُّ منطقةٍ ذُكرت؟
   ثمّ نحقن في البرومت **وصفاً وروابطَ جلبٍ جاهزة** — لا بيانات. فيبني النموذج
   تطبيقاً يجلب الحقيقيَّ بنفسه، وتبقى التوكِنز ثابتةً مهما كبرت الطبقات.
   كلّ شيءٍ هنا اختياريّ: أيُّ فشلٍ يُتجاهَل بصمتٍ ولا يُعطّل البناء.
   ============================================================================ */

const govs = require('./govs');
const DATA_API = (process.env.PALNOVAA_DATA_API || 'https://data.palnovaa.com/api').replace(/\/+$/, '');
const ENABLED = String(process.env.PALNOVAA_LIBRARY || '1') !== '0';
const TIMEOUT = parseInt(process.env.PALNOVAA_LIBRARY_TIMEOUT_MS, 10) || 6000;

/* المصدرُ الثاني: أماكنُ خريطة بالنوفا (shops + مرافقُ الجامعات).
   تعيش في قاعدة التطبيق الرئيس — وهي القاعدةُ نفسُها التي يعمل عليها المحرّك،
   فالاستعلامُ محلّيٌّ لا شبكيّ. وصاحبُ الخريطة يُحدّثها باستمرار، فتُقرأ حيّةً. */
const PLACES_API = (process.env.PALNOVAA_PLACES_API || 'https://palnovaa.com/api/shops').replace(/\/+$/, '');

async function resolveMapPlaces(text, bbox) {
    try {
        const pool = require('../config/database');
        const vocab = require('../services/placeVocab');
        return await vocab.resolvePlaces(pool, text, bbox);
    } catch { return null; }      // لا شيءَ هنا يُعطّل البناء
}

/* استعلامُ السياق. مهلةٌ قصيرة: المكتبة مُساعِدةٌ لا شرطٌ للبناء.
   الطبقاتُ أوّلاً لأنّها تُعطي حدودَ المنطقة المذكورة، ثمّ تُسأل الأماكنُ
   داخل تلك الحدود — فنعرف كم منها يقع فعلاً في المنطقة المطلوبة.
   استعلامُ الأماكن محلّيٌّ بميلي‌ثانية، فالتسلسلُ لا يكلّف شيئاً. */
async function resolveLibrary(text) {
    if (!ENABLED || !text) return null;

    let g = null;
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), TIMEOUT);
    try {
        const r = await fetch(`${DATA_API}/data/resolve?max=8&text=${encodeURIComponent(String(text).slice(0, 1000))}`,
            { signal: ac.signal, headers: { Accept: 'application/json' } });
        clearTimeout(t);
        if (r.ok) {
            const j = await r.json();
            if (j && j.ok && ((j.layers || []).length || j.place)) g = j;
        }
    } catch { clearTimeout(t); }

    const bbox = g && g.place && Array.isArray(g.place.bbox) ? g.place.bbox.map(Number) : null;
    const places = await resolveMapPlaces(text, bbox);
    if (!g && !places) return null;
    return { ...(g || { layers: [], place: null }), places };
}

/* رابطُ الجلب. تمييزٌ مهمّ:
   — طبقةٌ عاديّة + منطقةٌ مذكورة ⇒ &place=… فتُقصّ داخل حدود المنطقة.
   — طبقةُ الحدود نفسها ⇒ قصُّها بنفسها يُرجع المنطقةَ وكلَّ ما يلامسها،
     فنُرشّحها بحقل الاسم لنُخرج حدود تلك المنطقة وحدها. */
const qUrl = (l, place) => {
    const base = `${DATA_API}/data/query?layer=${encodeURIComponent(l.slug)}`;
    if (!place) return base + '&limit=5000';
    if (l.slug === govs.GOV_SLUG && place.level !== 'governorate') return base + '&limit=100';   // المحافظاتُ لا تُقصّ ببلدة
    if (l.slug === govs.GOV_SLUG && place.id) return `${base}&in=${encodeURIComponent(place.id)}`;   // حدُّ المحافظة نفسها بلا جيران
    if (l.is_boundary && l.name_field && (l.selfBoundary || !place.id)) {
        const v = place.level === 'governorate' && place.en ? place.en : String(place.name).replace(/^محافظة\s+/, '');
        const f = encodeURIComponent(JSON.stringify({ [l.name_field]: v }));
        return `${base}&filter=${f}&limit=1000`;
    }
    if (place.id) return `${base}&in=${encodeURIComponent(place.id)}&limit=5000`;   // قصٌّ بمعرّف الحدّ نفسه — بلا تخمين اسم
    return `${base}&place=${encodeURIComponent(place.name)}&limit=5000`;
};

/* حدودُ المحافظات: قاعدةٌ مُلزِمة — مصدرٌ واحد، وظهورٌ مضمون */
function govRules(place) {
    const u = `${DATA_API}/data/query?layer=${govs.GOV_SLUG}`;
    return [
        `- حدودُ محافظات الضفة الغربية (إلزاميّ): مصدرُها الوحيد طبقةُ ${govs.GOV_SLUG} الرسميّة (11 محافظة). ممنوعٌ أخذُها من OpenStreetMap/Nominatim/geoBoundaries/GADM أو رسمُها بإحداثيّاتٍ من عندك أو تقريبُها أو تبسيطُها.`,
        place && place.level === 'governorate'
            ? `  الحدُّ المطلوب «${place.name}» بعينه: ${u}&in=${encodeURIComponent(place.id)}`
            : `  كلُّ المحافظات: ${u}&limit=100`,
        `  محافظةٌ أو أكثر بالاسم: ${u}&gov=نابلس,جنين (رمّزها encodeURIComponent). وقصُّ أيّ طبقةٍ أخرى داخل محافظة: &gov=نابلس بدل place= (لأنّ place=نابلس تعني المدينة).`,
        '  الخصائص: Name_AR (الاسم العربيّ: نابلس، الخليل، رام الله والبيرة…) وName (الإنجليزيّ) وAREA_1 (المساحة كم²). اعرض «محافظة » + Name_AR.',
        '  الظهور: ارسمها مضلّعاتٍ بخطٍّ واضح (سُمكٌ 2–3 ولونٌ يباين الخلفيّة) وتعبئةٍ خفيفة (0.05–0.15) تحت بقيّة الطبقات، مع اسم المحافظة في مركزها، وfitBounds عليها فور وصولها. لا تُخفِها خلف طبقةٍ ولا تربط ظهورها بمستوى تكبير.',
        '  «القصّ/الفصل/الاستخراج بمحافظة» يعني هندسةَ هذا المضلّع نفسه: على الخادم بـgov= أو in=، أو في المتصفّح بـturf على مضلّعه — لا مستطيلاً محيطاً.',
    ];
}

/* بناءُ كتلة الحقن. مكتوبةٌ لتكون قابلةً للتنفيذ حرفيّاً: روابطُ جاهزةٌ
   وشكلُ الاستجابة وسطرُ الرسم — فلا يخمّن النموذج شيئاً. */
function buildLibraryInjection(ctx) {
    if (!ctx) return '';
    const { layers = [], place, places } = ctx;
    if (!layers.length && !place && !places) return '';

    const L = [];
    if (!layers.length && !place) return buildPlacesBlock(places, L).join('\n');
    L.push('\n\n[مكتبة بيانات PalNovaa — بياناتٌ جغرافيّةٌ حقيقيّةٌ جاهزة]');
    L.push('مهمّ: استعمل هذه الواجهة لجلب البيانات. لا تخترع بياناتٍ تجريبيّةً لِما هو متاحٌ هنا.');
    L.push('الواجهة مفتوحةٌ بلا مفاتيح وتدعم CORS، وتُعيد GeoJSON مباشرةً.');

    if (place) {
        L.push(`\nالمنطقة المذكورة في الطلب: «${place.name}»`
            + (place.area_km2 ? ` (نحو ${place.area_km2} كم²)` : '')
            + (place.id ? ' — الروابط أدناه مقصوصةٌ بحدودها مسبقاً (in=). استعملها كما هي ولا تستبدلها بـplace=.'
                : ' — مرّرها في البارامتر place فتُقصّ الطبقة داخل حدودها، ولا تُجلَب إلّا معالمُها.'));
    }

    if (layers.length) {
        L.push('\nالطبقات المناسبة لهذا الطلب:');
        layers.forEach((l, i) => {
            L.push(`${i + 1}) ${l.name} — slug: ${l.slug} — ${l.geometry || 'هندسة غير محدّدة'} — ${Number(l.count || 0).toLocaleString('en')} معلم`);
            if ((l.fields || []).length) L.push(`   الحقول: ${l.fields.join(', ')}`);
            L.push(`   رابطٌ جاهز: ${qUrl(l, place)}`);
            if ((l.count || 0) > 20000) {
                L.push(`   طبقةٌ ضخمة: للعرض الكامل استعمل البلاطات المتّجهة بدل الجلب الكامل —`);
                L.push(`   ${DATA_API}/data/tiles/${l.slug}/{z}/{x}/{y}.mvt  (أدنى تكبير ${l.minzoom ?? 10})`);
            }
        });
    }

    L.push('\nكيف تستعملها في الكود:');
    L.push("  const res = await fetch('<الرابط الجاهز أعلاه>');");
    L.push('  const data = await res.json();   // { ok, count, features: [ GeoJSON Feature ] }');
    L.push('  L.geoJSON({ type: "FeatureCollection", features: data.features }).addTo(map);');
    L.push('  // خصائصُ كلّ معلمٍ في feature.properties — استعملها في النوافذ والجداول والفلاتر.');

    L.push('\nبارامتراتٌ إضافيّةٌ اختياريّة على /query:');
    L.push('  &place=<اسم منطقة>            قصٌّ داخل حدود المنطقة (تقاطعٌ هندسيّ)');
    L.push('  &area=<اسم منطقة>             أسرعُ من place للطبقات المفهرسة بالمناطق — مساواةٌ على فهرس');
    L.push('  &bbox=minx,miny,maxx,maxy     قصٌّ بمستطيل');
    L.push('  &filter={"الحقل":"القيمة"}     تصفيةٌ بالخصائص (JSON مُرمَّز)');
    L.push('  &limit=20000                  سقف النتائج');

    L.push('\nقواعدُ إلزاميّة:');
    L.push('- استعمل الطبقات المدرجة أعلاه بأسمائها وروابطها حرفيّاً — هي نسخُ المنطقة المطلوبة حيث توفّرت. لا تستبدلها بطبقةٍ عامّة ولا تُضِف طبقاتٍ لم يطلبها المستخدم.');
    L.push('- place= يقصّ كلّ معلمٍ بحدود المنطقة فعلاً (ما خرج عنها يُحذف) — فلا حاجة لقصٍّ إضافيّ في المتصفّح.');
    L.push('- اجلب عند بدء التطبيق واعرض حالة تحميل، وعالِج فشل الشبكة برسالةٍ واضحةٍ وزرّ إعادة.');
    L.push('- كبّر الخريطة على نطاق البيانات المجلوبة (fitBounds) فتظهر فعلاً.');
    L.push('- لا تختلق بياناتٍ جغرافيّة. وإن لم تُغطِّ الطبقاتُ أعلاه ما طُلب، اذكر النقصَ في ردّك النصّيّ لا في واجهة التطبيق.');
    L.push('- ممنوع في الواجهة: لوحةُ «تنويه مصدر البيانات» أو «ملاحظة» أو أيُّ صندوقٍ يشرح من أين جاءت البيانات.');
    L.push('  مكانُ ذِكر المصدر هو سطرُ حقوق الخريطة (attribution) وحده، بسطرٍ قصير.');
    if (layers.some((l) => l.slug === govs.GOV_SLUG) || (place && place.level === 'governorate')) L.push(...govRules(place));
    L.push('- لا ترسم حدوداً ولا مساحاتٍ تقريبيّةً من إحداثيّات النقاط (لا دائرةً ولا مُغلَّفاً محدّباً).');
    L.push('  الحدُّ الحقيقيّ يُجلَب من طبقة الحدود أعلاه كمضلّع GeoJSON ويُرسَم كما هو حرفيّاً.');
    L.push('- bbox (إن عاد مع البيانات) للتكبير والتوسيط فقط — لا تَرسمه مستطيلاً على الخريطة.');
    const blocks = layers.filter((l) => /^blocks/i.test(l.slug) || /أحواض|احواض|حوض/.test(l.name || ''));
    if (blocks.length) {
        L.push('- الأحواض (إلزاميّ): ارسمها من طبقة الأحواض الرسميّة أعلاه (' + blocks.map((b) => b.slug).join('، ') + ') كمضلّعاتٍ كما هي.');
        L.push('  ممنوعٌ اشتقاقُها من القطع بمستطيلٍ محيط (turf.bbox/bboxPolygon) أو مُغلَّفٍ محدّب — تُنتج مربّعاتٍ متداخلةً خاطئة.');
        L.push('  الطبقة قد تحوي أطراف أحواض القرى المجاورة: رشّحها بحقل القرية (VILLAGE_A/VILLAGE_NO أو CommunityName_Arabic) على البلدة المطلوبة.');
        L.push('  اربطها بالقطع: رقم الحوض BLOCK_NO ↔ BlockNumber في القطع (قارن كنصّ String) لعدّ القطع وللبحث والتكبير.');
    }

    buildPlacesBlock(places, L, place);
    return L.join('\n');
}

/* كتلةُ أماكن الخريطة. مفصولةٌ عن الطبقات عمداً، لأنّ حُجّيّة المصدرَين
   مختلفة: طبقاتُ GeoMOLG رسميّة، وهذه من إسهام مستخدمي بالنوفا. يجب أن
   يعرف النموذجُ الفرق فلا يُقدّم محلّاً أضافه مستخدمٌ على أنّه مرجعٌ رسميّ. */
function buildPlacesBlock(places, L = [], place = null) {
    if (!places || !places.categories || !places.categories.length) return L;
    // لا شيءَ منها داخل المنطقة ⇒ لا تُذكر أصلاً: التحذيرُ وحده لم يمنع عرضَ أماكن بلداتٍ أخرى
    if (places.inPlace === 0) return L;

    L.push('\n\n[أماكنُ خريطة بالنوفا — مواقعُ حقيقيّةٌ من إسهام المستخدمين]');
    L.push('هذه مواقعُ نقطيّةٌ يضيفها مستخدمو بالنوفا على الخريطة الرئيسة، ويُحدَّثون باستمرار.');
    L.push('مصدرٌ مختلفٌ عن الطبقات الرسميّة أعلاه — استعمله لِما يناسبه ولا تخلط بينهما في الوصف.');

    L.push(`\nالتصنيفاتُ المطابقةُ لهذا الطلب (${places.total} موقعاً):`);
    places.categories.forEach((c) => {
        L.push(`• ${c.category} — ${c.count} موقعاً   [${c.via}]`);
    });
    if (places.hasDirect && places.categories.some((c) => !c.direct)) {
        L.push('  الأوّلُ ما سمّاه الطلبُ صراحةً، وما بعده قريبٌ منه — خذ ما يخدم الطلبَ ودعْ ما لا يخدمه.');
    }

    /* الصدقُ الجغرافيّ: أغلبُ أماكن الخريطة اليوم في رام الله. فإن ذُكرت
       منطقةٌ أخرى وجب أن يعرف النموذجُ أنّ لا شيءَ فيها، فلا ينسب دبابيسَ
       مدينةٍ إلى مدينةٍ أخرى. */
    const bq = place && place.id ? `&in=${encodeURIComponent(place.id)}` : places.bbox ? `&bbox=${places.bbox.map((n) => Number(n).toFixed(5)).join(',')}` : '';
    if (places.inPlace === 0) {
        L.push('\n⚠ لا شيءَ من هذه المواقع يقع داخل المنطقة المذكورة في الطلب — كلُّها خارجها.');
        L.push('  فلا تعرضها على أنّها مواقعُ تلك المنطقة. إمّا أن تبني على الطبقات الرسميّة أعلاه،');
        L.push('  وإمّا أن تذكر في ردّك النصّيّ (لا في الواجهة) أنّ خريطةَ بالنوفا لا تغطّي هذه المنطقة بعد.');
    } else if (places.inPlace > 0 && places.inPlace < places.total) {
        L.push(`\nداخل المنطقة المذكورة منها ${places.inPlace} فقط من ${places.total}. استعمل bbox أدناه لتقتصر عليها.`);
    }

    const cats = places.categories.map((c) => c.category).join(',');
    L.push('\nرابطٌ جاهزٌ يجلبها كلَّها:');
    L.push(`  ${PLACES_API}/geojson?category=${encodeURIComponent(cats)}${bq}`);
    L.push('  الجواب: { ok, count, features: [ Feature نقطيّ ] } — الشكلُ نفسُه الذي تعرفه من المكتبة.');
    L.push('  خصائصُ كلّ معلم: id, name, category, kind (shop|facility), image');

    if (places.concepts && places.concepts.length) {
        L.push('\nأو بالمفهوم بدل تعداد التصنيفات:');
        places.concepts.forEach((c) => L.push(`  ${PLACES_API}/geojson?concept=${c.id}${bq}        (${c.label})`));
    }
    L.push('بارامتراتٌ أخرى: &q=<بحثٌ بالاسم>  &in=<معرّف المنطقة>  &bbox=minLon,minLat,maxLon,maxLat  &limit=2000');

    L.push('\nقواعدُ هذا المصدر:');
    L.push('- لا تَعِدْ بتغطيةٍ شاملة: هذه ما أضافه المستخدمون، لا سجلٌّ رسميٌّ كامل. لا تكتب «كلُّ وزارات فلسطين».');
    L.push('- إن كان العددُ صغيراً فاعرضه كما هو ولا تُكمِله ببياناتٍ مختلقة.');
    L.push('- نقاطٌ بإحداثيّات، فتعمل مباشرةً مع واجهة التوجيه: نطاقُ وصولٍ حول كلّ موقع، أو أقربُ موقعٍ لنقطةٍ ما.');
    return L;
}

module.exports = { govRules, resolveMapPlaces, resolveLibrary, buildLibraryInjection, buildPlacesBlock, DATA_API, PLACES_API };
