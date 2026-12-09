/* ============================================================================
   «وضع المنتج»: يحوّل الطلب إلى موقعٍ كامل (صفحات + حسابات + إدارة + بيانات حقيقيّة)
   ----------------------------------------------------------------------------
   ① detect: هل الطلب موقع/نظام/خدمة أم أداةُ خريطةٍ بسيطة؟ (أداةٌ بسيطة تبقى بسيطة)
   ② blueprint: نداءٌ واحد سريع يخرج «وصف التطبيق» JSON، ويُنظَّف ثمّ يُدمَج حتميّاً في index.html
   ③ RULES: كيف يبني كاتبُ الكود فوق مكتبة pn-app (تُضاف آخرَ الطلب — لا تمسّ البادئة المُخزَّنة)
   ============================================================================ */
const kit = require('./engine-app');

const PRODUCT_RE = /موقع\s+(?!على|المستخدم|الجغراف|المدارس|المستشف)|موقعاً|متجر|سوق\s|منص[ّ]?[ةه]|بو[ّ]?اب[ةه]|نظام\s+(?!الإسناد|إحداث|معلومات جغراف)|إدار[ةه]|حجز|حجوز|طلبات|توصيل|زبائن|عملاء|عيادة|مطعم|مقهى|فندق|شرك[ةه]|مؤس[ّ]?س[ةه]|جمعي[ّ]?[ةه]|صالون|تأجير|عقارات|وظائف|إعلانات|شكاوى|بلاغات|تسجيل\s*(ال)?دخول|حسابات?|مستخدمين|أدمن|ادمن|مدير|صفحات|booking|store|shop|admin|login|sign\s?up|dashboard|portal|marketplace|delivery|website/i;
const isProduct = (text) => PRODUCT_RE.test(String(text || ''));
const manifestOf = (b) => kit.extractManifest(String((b.files && b.files['index.html']) || b.currentHtml || ''));
const hasManifest = (b) => { const m = manifestOf(b); return !!m && !kit.geoOnly(m); };

const BLUEPRINT_SYS = `أنت مهندسُ منتجاتٍ رقميّة. حوّل الطلب إلى «وصف تطبيق» كاملٍ قابلٍ للنشر التجاريّ. أعِد JSON واحداً فقط بلا أيّ نصٍّ آخر:
{"simple":false,"name":"اسم التطبيق","tagline":"سطرٌ واحد","accounts":true,"signup":true,"navigation":true,
"pages":[{"path":"/","title":"الرئيسيّة","purpose":"أقسامُ الصفحة ووظيفتها في جملتين"},{"path":"/services/:id","title":"…","purpose":"…"},{"path":"/my-orders","title":"طلباتي","purpose":"…","auth":true}],
"collections":[{"name":"latin_snake","label":"جمعٌ عربيّ","one":"مفردٌ عربيّ","titleField":"name","notify":true,"unique":["date","time"],"access":{"read":"public|user|owner|admin","create":"public|user|admin","update":"owner|admin","delete":"owner|admin"},"fields":[{"name":"latin_snake","label":"عربيّ","type":"text|textarea|number|money|select|multiselect|boolean|date|time|datetime|image|location|phone|email|url|ref","required":true,"options":[{"value":"latin","label":"عربيّ"}],"default":"…","private":true,"adminOnly":true,"ref":"collection"}],"seed":[{}]}],
"roles":[{"id":"latin","label":"عربيّ"}],
"settings":[{"name":"phone","label":"هاتف التواصل","type":"phone"}]}

قواعد:
- إن كان الطلبُ أداةَ خريطةٍ أو تحليلٍ واحدة في صفحةٍ واحدة بلا مستخدمين ولا محتوىً يُدار (عرضُ طبقات، قياس) فأعِد {"simple":true} فقط. أمّا إن ذُكرت صفحاتٌ متعدّدة في الطلب أو في أجوبة المستخدم، أو كان «بوّابة/منصّة/موقعاً» فليس simple: ابنِ صفحاته حتّى لو بلا حسابات (accounts:false، collections:[]).
- pages: ما يحتاجه الطلبُ فعلاً (3–8 عادةً): رئيسيّةٌ تُعرّف بالخدمة وتقود للإجراء الأهمّ، وصفحاتُ القوائم والتفاصيل، وصفحةُ الإجراء (حجز/طلب/إضافة)، وصفحاتُ المستخدم (auth:true)، و«عن» و«تواصل» حين يكون موقعَ جهة. لا تكتب /login /signup /account /admin — جاهزةٌ آليّاً.
- collections: كلُّ ما يُضاف أو يُدار (خدمات، منتجات، فروع، حجوزات، طلبات، رسائل تواصل…) 2–7 مجموعات. المحتوى العامّ: read public وcreate/update/delete admin. ما يُنشئه العميل (طلب/حجز): create user (أو public إن لا يلزم حساب)، read owner، update/delete admin. رسائلُ التواصل: create public، read admin. حالةُ الطلب select بحقل adminOnly وdefault. بياناتُ الاتّصال الشخصيّة private:true. كلُّ مجموعةٍ لها مكانٌ جغرافيّ تأخذ حقلاً type location. المواعيد: unique على التاريخ والوقت. notify:true للطلبات والرسائل.
- seed: فقط ما ذكره صاحبُ الطلب صراحةً أو ما لا خلاف فيه (تصنيفات، أنواع خدماتٍ عامّة بلا أسعار، أسئلةٌ شائعة عن آليّة استعمال الموقع). ممنوعٌ اختراعُ أشخاصٍ أو أطبّاء أو عملاء أو أسعارٍ أو أرقام هواتف أو عناوين أو تقييماتٍ أو أرقام إنجاز. لا تعرف؟ اترك المجموعة بلا seed ليملأها المدير.
- settings: ما يخصّ الجهة ويملؤه المدير (phone، whatsapp، email، address، hours، about…) — لا تضع default إلّا نصّاً تعريفيّاً صادقاً مشتقّاً من الطلب، أو قيمةً ذكرها صاحبُ الطلب حرفيّاً (هاتفه، عنوانه).
- roles: أدوارٌ إضافيّة فقط إن اقتضاها الطلب (سائق، موظّف…)؛ admin وuser موجودان دائماً. دورٌ له صلاحيّة يُكتب اسمُه في access داخل مصفوفة: ["driver"].
- accounts:false فقط إن قال صاحبُ الطلب «بلا تسجيل دخول». navigation:true حين توجد أماكنُ يُقصد الوصولُ إليها.
- قاعدةُ البيانات: كلُّ صفحةٍ يجب أن يكون لها مصدر: طبقةٌ من «البيانات المكانيّة المتوفّرة» إن ذُكرت، أو مجموعةٌ يملؤها المدير/العميل، أو نصٌّ تعريفيّ. صفحةٌ طلبها المستخدم بلا بياناتٍ متوفّرة ⇒ اجعل لها مجموعةً يملؤها المدير (إن كانت accounts) أو ادمجها في أقرب صفحة؛ ولا تخترع لها محتوى. ما ذُكر أنّه «فُحص ولا معالم له» لا صفحةَ له.
- بوّابةٌ أو تطبيقُ خريطةٍ لمكان: صفحتُه "/" هي الخريطة الكاملة (purpose: «الخريطة بلوحتها»)، وبقيّةُ الصفحات من طبقاته. لا تجعل طبقاتِ الخريطة الجاهزة collections.
- مختصرٌ ودقيق: لا تتجاوز 12 حقلاً للمجموعة.`;

function parse(txt) {
    const t = String(txt || '').replace(/^```[a-z]*\s*|\s*```$/gi, '').trim();
    try { return JSON.parse(t); } catch { /* */ }
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a >= 0 && b > a) try { return JSON.parse(t.slice(a, b + 1)); } catch { /* */ }
    return null;
}
/* complete(system, user) → نصّ. أيُّ فشلٍ ⇒ null ويكمل البناء كما كان */
const MULTI_RE = /صفحات|بو[ّ]?اب[ةه]|منص[ّ]?[ةه]|موقع\s+(?:إ?لكترون|ويب|كامل)|portal|multi-?page/i;
const ONE_RE = /صفح[ةه]\s+واحد/;
const PAGES_RE = /صفح|أقسام|تبويب/;
/* صفحاتٌ اختارها صاحبُ الطلب بنفسه («…الصفحات…؟ ← أ، ب») — آخرُ ملجأ حين لا يخرج وصفٌ من النموذج */
function skeleton(decisions, hasGeo) {
    const picked = [];
    for (const d of Array.isArray(decisions) ? decisions : []) {
        if (!d || !PAGES_RE.test(String(d.q || ''))) continue;
        for (const x of String(d.a || '').split(/[،,؛|\n]+/)) { const s = x.trim().slice(0, 50); if (s.length > 1 && !picked.includes(s)) picked.push(s); }
    }
    if (picked.length < 2) return null;
    const pages = picked.slice(0, 8).map((title, n) => ({ path: n ? '/p' + (n + 1) : '/', title, purpose: hasGeo ? 'صفحةٌ كاملةٌ من بيانات العقد المكانيّ وحدها' : '' }));
    return { name: '', accounts: false, signup: false, pages, collections: [] };
}
async function blueprint(complete, request, geoText, decisions) {
    const req = String(request);
    const usr = 'الطلب:\n' + req.slice(0, 6000) + (geoText ? '\n\nالبياناتُ المكانيّة المتوفّرة فعلاً (لا غيرها):\n' + String(geoText).slice(0, 5000) : '');
    const multi = MULTI_RE.test(req) && !ONE_RE.test(req);
    const good = (x) => { const m = x && x.simple !== true && kit.cleanManifest(x); return !!(m && m.pages.length); };
    let j = null, failed = null;
    try { j = parse(await complete(BLUEPRINT_SYS, usr)); } catch (e) { failed = e; }
    // «بسيط» حكمٌ صحيحٌ لأداةٍ بصفحة؛ أمّا من طلب صفحاتٍ أو بوّابةً فلا يُسلَّم بلا صفحات
    if (!good(j) && (multi || !j)) {
        try { j = parse(await complete(BLUEPRINT_SYS, usr + (multi ? '\n\nمهمّ: المطلوبُ متعدّدُ الصفحات حتماً — لا تُعِد simple. أعِد وصفاً مختصراً صحيحَ JSON فيه كلُّ الصفحات التي اختارها صاحبُ الطلب.' : ''))); }
        catch (e) { failed = e; }
    }
    if (!good(j)) j = multi ? skeleton(decisions, !!geoText) : null;
    if (!j) { if (failed) throw failed; return null; }
    const m = kit.cleanManifest(j);
    if (!m || !m.pages.length) return null;
    // هاتفٌ/عنوانٌ لم يذكره صاحبُ الطلب اختراعٌ مهما بدا معقولاً: يُترك للمدير يملؤه
    const said = String(request).replace(/[\s\-()+]/g, '');
    for (const f of m.settings) {
        if (f.default === undefined) continue;
        const contact = ['phone', 'email', 'url'].includes(f.type) || /phone|mobile|whats|mail|address|hour|facebook|instagram|location/i.test(f.name);
        if (contact && !said.includes(String(f.default).replace(/[\s\-()+]/g, ''))) delete f.default;
    }
    if (!m.pages.some((p) => p.path === '/')) m.pages.unshift({ path: '/', title: 'الرئيسيّة', purpose: '' });
    return { manifest: m, navigation: j.navigation === true };
}

const RULES = `

— منتجٌ كامل قابلٌ للنشر (إلزاميّ، ويعلو على أيّ توجيهٍ يخالفه) —
تُحمَّل مكتبة pn-app آليّاً في <head> وتعرّف window.PN. وصفُ التطبيق (<script type="application/json" id="pn-app">) يُدرَج آليّاً في بناءٍ جديد — لا تكتبه ولا تحمّل pn-auth.js/pn-app.js. (عند التعديل على تطبيقٍ قائم: لإضافة صفحةٍ أو مجموعةٍ أو حقلٍ أو إعدادٍ عدّل وصفَ pn-app في index.html أيضاً — فهو قواعدُ قاعدة البيانات.)
جاهزٌ آليّاً فلا تبنِه: /login /signup /forgot /account ولوحةُ الإدارة /admin (جداول كلّ مجموعةٍ وإضافةٌ وتعديلٌ وحذفٌ وتصدير، المستخدمون ومنحُ الإدارة ونقلُ الملكيّة، الإعدادات). اربط إليها فقط.
① الهيكل: index.html فيه <header> (شعارٌ نصّيّ باسم التطبيق href="/"، وnav بروابط الصفحات <a href="/services">، و<div data-pn-user></div> لزرّ الدخول/قائمة الحساب) ثمّ <main data-pn-view></main> ثمّ <footer> كامل (أقسامٌ وروابط وتواصل). الصفحاتُ في js/pages/*.js أو js/app.js.
② الصفحات: PN.page('/services/:id', { title:'…', auth:true?, role:'driver'?, async render(el, {params, query, user}) { el.innerHTML = '…'; /* ثمّ البيانات والأحداث */ return () => {/* تنظيف: map.remove() ومؤقّتات */} } }) لكلّ مسارٍ في الوصف، وفي آخر الكود PN.start(). الروابط <a href="/path"> عاديّة (تُلتقَط آليّاً)، وبرمجيّاً PN.go('/path'). الرابطُ النشط في nav يأخذ الصنف is-active (لا يُضاف إلى روابط الأزرار ذات الصنف btn/cta). لا hash ولا location.href ولا history.pushState ولا موجِّهَ من عندك ولا ملفّات html فرعيّة — موجِّهٌ ثانٍ يمنع فتح الصفحات. عند ضيق الشاشة nav في قائمةٍ منسدلة بزرّ.
③ البيانات: const c = PN.db('orders'); await c.list({where:{status:'new'}, mine:true, sort:'-created', q:'بحث', limit:50}) · c.get(id) · c.add(obj) · c.update(id,patch) · c.remove(id) · c.count({where}). العنصر: حقولُه + id, created, _mine. حقلُ location = {lat, lon}. لا localStorage لبياناتٍ دائمة، ولا مصفوفاتٍ ثابتة في الكود لمحتوىً له مجموعة. اعرض هيكلَ تحميلٍ ثمّ النتيجة، وعالج الخطأ برسالةٍ وزرّ إعادة.
④ النماذج: PN.form(el, 'orders', { fields:['service','date','notes'], hidden:{ service_id: id }, label:'تأكيد الحجز', done:'استلمنا طلبك، وسنتواصل معك لتأكيده.', onDone(item){…} }) — يرسم الحقول من الوصف بأنواعها (خريطةٌ للموقع، رفعُ صور) ويتحقّق ويطلب الدخول إن لزم. استعمله بدل كتابة النماذج يدويّاً.
⑤ إعداداتُ الجهة: <span data-pn-text="phone"></span> داخل عنصرٍ عليه data-pn-optional (يُخفى إن لم يملأه المدير بعد)؛ وبرمجيّاً const s = await PN.settings(). لا تكتب هاتفاً أو واتساباً أو عنواناً أو ساعاتِ عملٍ من عندك أبداً، ولا قيمةً احتياطيّة داخل الخانة (اتركها فارغة). ضع data-pn-optional على السطر كلّه (الأيقونة والعنوان والقيمة)، وكتلةُ «تواصل» كلُّها (بعنوانها) داخل عنصرٍ واحد عليه data-pn-optional.
⑥ الأماكن والملاحة: لكلّ مكانٍ زرّ «الاتّجاهات» ← PN.nav.open({ to:{ lat, lon, name } }) يفتح ملاحةً كاملةً على الشوارع خطوةً بخطوة (سيّارة/مشي/درّاجة، صوتٌ عربيّ، إعادةُ حساب). اختيارُ نقطة: const p = await PN.pick(). لا تبنِ توجيهاً بديلاً ولا تفتح خرائط Google.
⑦ مساعدات: PN.toast('…') · await PN.confirm('…',{danger:true}) · PN.auth.user {id,name,email,role} · PN.isAdmin() · await PN.upload(file) ← رابطُ صورة.
⑧ المحتوى حقيقيّ: ممنوعٌ lorem أو «تجريبيّ/مثال/Demo» أو أشخاصٌ وتقييماتٌ وشعاراتُ عملاء وأرقامُ إنجازٍ وأسعارٌ وهواتفُ مخترعة أو صورُ placeholder. لا شريطَ عدّاداتٍ («+500 عميل»، «100%»، «طلبات مكتملة») في الواجهة العامّة إطلاقاً، ولا قيمةً رقميّةً بديلة (مثل n || '24')؛ بدله نقاطُ ثقةٍ نصّيّة عن آليّة العمل. اكتب نصوصاً تسويقيّة وإرشاديّة محدّدةً لهذا النشاط مشتقّةً من الطلب (ما الخدمة، كيف تعمل خطوةً بخطوة، لمن، أسئلةٌ شائعة عن الآليّة). قائمةٌ لم يملأها المدير بعد ⇒ حالةٌ فارغةٌ أنيقة تشرح وتقترح إجراءً، وللمدير زرّ «أضِف الآن» href="/admin/c/<المجموعة>".
⑨ الاكتمال: كلُّ رابطٍ وزرٍّ يعمل، وكلُّ صفحةٍ في الوصف منفَّذةٌ بالكامل (لا «قريباً»). النصُّ من قاعدة البيانات يُدرَج بـtextContent أو بعد تهريبه (esc) دائماً. صفحةُ الخريطة الكاملة بهيكل pn-map-shell وحدَه (انظر قواعد الخريطة إن وُجدت) ولا تذييلَ فيها. بقيّةُ الصفحات: تخطيطُ الموقع صفحاتٌ بتمريرٍ طبيعيّ وعرضٍ أقصى ~1200px (لا خريطةٌ تملأ كلّ صفحة): الخريطةُ الكاملة لصفحة الخريطة فقط — وإن كانت الخريطةُ في صفحةٍ فهيّئها بعد إدراج el وأزِلها في التنظيف.`;

const promptOf = (bp) => `

[وصفُ التطبيق المعتمد — ابنِ كلّ صفحاته، واستعمل أسماء المجموعات والحقول حرفيّاً كما هي:]
${JSON.stringify({ name: bp.manifest.name, tagline: bp.manifest.tagline, accounts: bp.manifest.accounts, pages: bp.manifest.pages, collections: bp.manifest.collections.map((c) => ({ name: c.name, label: c.label, access: c.access, fields: c.fields, ...(c.unique ? { unique: c.unique } : {}), ...(c.seed ? { seeded: c.seed.length } : {}) })), roles: bp.manifest.roles, settings: bp.manifest.settings, navigation: bp.navigation })}`;

module.exports = { isProduct, hasManifest, manifestOf, blueprint, skeleton, promptOf, RULES, BLUEPRINT_SYS, PRODUCT_RE };
