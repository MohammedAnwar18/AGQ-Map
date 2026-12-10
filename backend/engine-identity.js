/* ============================================================================
   هويّةُ المحرّك أمام المستخدم: PalNovaa Engine 1.0 وحدها.
   أسماءُ المزوّدين ونصوصُ أخطائهم الخام تبقى في سجلّاتنا ولا تصل الواجهة.
   ============================================================================ */
const router_ = require('./engine-router');
const NAME = 'PalNovaa Engine 1.0';
const VENDOR = /\b(?:claude|anthropic|gemini|openai|chatgpt|gpt-\d|humain|minimax|groq|openrouter|nvidia nim|zhipu)[\w.:-]*|\bsk-(?:ant|proj|or|hn)-[\w-]*|\bgsk_\w*|generativelanguage[\w.]*/i;
const VENDORS = new RegExp(VENDOR.source, 'gi');
const clean = (s) => (typeof s === 'string' ? s.replace(VENDORS, NAME) : s);

const SAY = {
    busy: 'يوجد ضغطٌ كبير على المحرّك الآن. مشروعك محفوظ ولم يُخصم من رصيدك — أعد المحاولة بعد دقيقة.',
    net: 'استغرق المحرّك وقتاً أطول من المتوقّع. لم يُخصم من رصيدك — أعد المحاولة.',
    down: 'المحرّك غير متاحٍ مؤقّتاً. لم يُخصم من رصيدك — أعد المحاولة بعد قليل.',
    bad: 'تعذّر إكمال الطلب. لم يُخصم من رصيدك — أعد المحاولة أو بسّط الوصف قليلاً.',
};
const SAY_KIND = { busy: 'busy', net: 'net', credit: 'down', auth: 'down', model: 'down' };
/* خطأُ توليدٍ ⇒ جملةٌ يفهمها المستخدم. رسائلُنا العربيّة ورموزُنا (missing_key…) تمرّ كما هي */
function friendly(msg) {
    const m = String(msg || '');
    if (/^[a-z][a-z_]{2,30}$/.test(m)) return m === 'timeout' ? SAY.net : m === 'no_html' ? SAY.bad : m;
    if (/[\u0600-\u06FF]/.test(m) && !VENDOR.test(m)) return m;
    const c = router_.classify(m);
    return SAY[(c && SAY_KIND[c.kind]) || 'bad'];
}
/* أحداثُ البناء */
function event(ev) {
    if (!ev || typeof ev !== 'object') return ev;
    if (ev.type === 'error') return { ...ev, ...(ev.reason ? { reason: friendly(ev.reason) } : {}), ...(ev.message ? { message: friendly(ev.message) } : {}) };
    if (ev.type === 'think' && typeof ev.text === 'string' && VENDOR.test(ev.text)) return { ...ev, text: clean(ev.text) };
    return ev;
}
/* وسيطُ Express: ردٌّ فاشلٌ يحمل اسمَ مزوّدٍ ⇒ جملةٌ مفهومة. لوحاتُ الأدمن ترى الأصل */
function guard(req, res, next) {
    if (/^\/(admin|insights)\b/.test(req.path)) return next();
    const json = res.json.bind(res);
    res.json = (o) => {
        if (o && typeof o === 'object' && !Array.isArray(o) && (o.ok === false || o.error)) {
            const x = { ...o };
            for (const k of ['reason', 'message', 'detail', 'error']) if (typeof x[k] === 'string' && VENDOR.test(x[k])) x[k] = friendly(x[k]);
            return json(x);
        }
        return json(o);
    };
    next();
}
/* يُضاف لتعليمات من يحاور المستخدم */
const RULE = `\nهويّتك: أنت ${NAME}. إن سُئلت عن النموذج أو التقنية التي تعمل بها فقل إنّك ${NAME} من بالنوفا وإنّ التفاصيل التقنيّة الداخليّة لا تُنشر، ولا تذكر اسم أيّ شركةٍ أو نموذج، ولا تختلق معلومةً عن كيفيّة تدريبك.`;

module.exports = { NAME, friendly, clean, event, guard, RULE };
