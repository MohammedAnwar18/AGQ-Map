/* ============================================================================
   محافظاتُ الضفّة الغربيّة — مصدرٌ واحدٌ مُلزِم: طبقة governarates_1 (Governarates_1).
   كلُّ رسمٍ/قصٍّ/فصلٍ/استعلامٍ/استخراجٍ لحدود محافظةٍ يمرّ من هنا.
   لماذا: كان في المكتبة ثلاثُ نسخ، والمفضَّلةُ منها (westbank_gover_featurestojso) إحداثيّاتُها
   بالمتر مخزّنةٌ على أنّها درجات ⇒ تقع خارج العالم فلا تظهر على الخريطة.
   ثابتٌ بلا شبكة ولا قاعدة — يستعمله خادمُ البيانات والمحرّك معاً.
   ============================================================================ */
const GOV_SLUG = 'governarates_1';
/* نسخٌ أخرى من الطبقة نفسها: أيُّ تطبيقٍ قديمٍ يطلبها تُخدَم له المعتمدة */
const ALIAS = { westbank_gover_featurestojso: GOV_SLUG, governarates_17: GOV_SLUG };
const canon = (slug) => ALIAS[slug] || slug;
/* لا تظهر في الكتالوج بجانب المعتمدة */
const isDuplicate = (slug) => !!ALIAS[slug] || /^governorateslandboundary/.test(String(slug || ''));

const GOVS = [
    { en: 'Ramallah & Al Bireh', ar: 'رام الله والبيرة', re: 'رام الله(?: و ?ال?بيره)?|البيره' },
    { en: 'Bethlehem', ar: 'بيت لحم', re: 'بيت لحم' },
    { en: 'Hebron', ar: 'الخليل', re: 'ال?خليل' },
    { en: 'Jerusalem', ar: 'القدس', re: 'ال?قدس(?: الشريف)?' },
    { en: 'Nablus', ar: 'نابلس', re: 'نابلس' },
    { en: 'Jenin', ar: 'جنين', re: 'جنين' },
    { en: 'Tulkarm', ar: 'طولكرم', re: 'طول ?كرم' },
    { en: 'Qalqiliya', ar: 'قلقيلية', re: 'قلقيليه' },
    { en: 'Salfit', ar: 'سلفيت', re: 'سلفيت' },
    { en: 'Tubas', ar: 'طوباس', re: 'طوباس(?: و ?ال?اغوار(?: الشماليه)?)?' },
    { en: 'Jericho', ar: 'أريحا', re: 'اريحا(?: و ?ال?اغوار)?' },
];
const EN_ALT = { 'Ramallah & Al Bireh': 'ramallah(?:\\s*(?:&|and)?\\s*al[- ]?bireh)?', Qalqiliya: 'qalqil(?:iya|ya|iyah|yah)', Tulkarm: 'tulkar[ei]?m' };
const AR_OF = Object.fromEntries(GOVS.map((g) => [g.en, g.ar]));
const norm = (x) => String(x || '').normalize('NFKC').replace(/[ً-ْـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/[^؀-ۿa-z0-9&\s]/gi, ' ').replace(/،/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

/* أسماءٌ متتاليةٌ من أوّل النصّ: «نابلس وجنين وطولكرم في …» ⇒ ثلاث */
function run(text) {
    const out = [];
    let s = text;
    for (;;) {
        s = s.replace(/^(?:\s|و(?=\s)|محافظ\S*\s|لمحافظ\S*\s|ومحافظ\S*\s|and\s)+/, '');
        const g = GOVS.find((x) => new RegExp(`^و?(?:${x.re})(?=\\s|$)`).test(s))
            || GOVS.find((x) => new RegExp(`^(?:${EN_ALT[x.en] || x.en.toLowerCase()})(?=\\s|$)`).test(s));
        if (!g) return out;
        if (!out.includes(g)) out.push(g);
        s = s.replace(new RegExp(`^(?:و?(?:${g.re})|${EN_ALT[g.en] || g.en.toLowerCase()})(?=\\s|$)`), '');
    }
}
/* المحافظاتُ المذكورةُ صراحةً في نصٍّ حرّ (يلزم لفظُ «محافظة» — «نابلس» وحدها مدينة) */
function fromText(text) {
    const t = norm(text), out = [];
    const add = (L) => L.forEach((g) => { if (!out.includes(g)) out.push(g); });
    for (const m of t.matchAll(/(?:^|\s)(?:[ولبفك]{0,2})(?:ال|ل)?محافظ(?:ه|ات|تي|تا|تين|تان)\s+/g)) add(run(t.slice(m.index + m[0].length)));
    for (const g of GOVS) if (new RegExp(`(?:^|\\s)(?:${EN_ALT[g.en] || g.en.toLowerCase()})(?:\\s+and\\s+\\w+)?\\s+governorates?`).test(t)) add([g]);
    for (const m of t.matchAll(/governorates?\s+of\s+/g)) add(run(t.slice(m.index + m[0].length)));
    return out;
}
/* قيمةُ بارامترٍ/حقلٍ بعينها: «نابلس» أو «محافظة نابلس» أو Nablus، وقائمةٌ بفواصل */
const fromName = (v) => [...new Set(String(v || '').split(/[,،;|]/).flatMap((x) => run(norm(x))))];
/* طبقةُ المحافظات كلّها مطلوبة؟ «محافظات الضفة»، «حدود المحافظات»، «لكلّ محافظة» */
const wantsAll = (text) => /(?:^|\s)\S{0,3}محافظات(?:\s|$)|كل محافظه|حسب المحافظه|governorates/.test(norm(text));
const isWestBank = (text) => /^(?:كل |جميع |كامل )?(?:محافظات |حدود )*(?:ال)?ضفه(?: الغربيه)?(?: فلسطين)?$|^west bank$/.test(norm(text));
const label = (L) => (L.length === 1 ? `محافظة ${L[0].ar}` : L.length === 2 ? `محافظتا ${L[0].ar} و${L[1].ar}` : `محافظات ${L.map((g) => g.ar).join(' و')}`);

module.exports = { GOV_SLUG, ALIAS, canon, isDuplicate, GOVS, AR_OF, fromText, fromName, wantsAll, isWestBank, label };
