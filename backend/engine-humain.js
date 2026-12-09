/* ============================================================================
   HUMAIN في PalNovaa Engine — مديرُ الفنّ (Art Director) للتطبيقات المولَّدة.

   دورُه التصميم وحده، في موضعين من خطّ الإنتاج:
     ١) «المفهوم الإبداعيّ» قبل الكود (بالتوازي مع جلب البيانات — لا يُطيل البناء):
        تكوينُ الشاشة، اللحظةُ المميّزة، الحركاتُ الدقيقة، نمطُ الجوّال كتطبيقٍ أصيل،
        ونصوصُ الحالات — فوق «عقد التصميم» الحتميّ لا بديلاً عنه (الألوانُ والخطوط
        والرموز تبقى حتميّةً بتباينٍ مضمون؛ HUMAIN يضيف الإبداع في التكوين والحركة).
     ٢) «تمريرةُ التصميم» بعد الكود وقبل مراجِع Claude: يقرأ التطبيقَ ويُخرج تعديلاتٍ
        بصريّةً جراحيّة (SEARCH/REPLACE) على CSS والوسوم العرضيّة فقط — لا يلمس منطقَ
        JavaScript. صمّامُ أمانٍ صارم يتراجع عن أيّ تمريرةٍ تُسيء.

   الرصيدُ محدود: قاطعُ دائرة (circuit breaker) يُوقف HUMAIN تلقائيّاً عند نفاد الرصيد
   أو رفض المفتاح (6 ساعات ثمّ محاولةٌ واحدة)، وعند الازدحام دقيقتين. أيُّ فشلٍ ⇒ المحرّكُ
   يمضي كما كان تماماً، بلا أن يشعر المستخدم. لا شيء هنا يرمي استثناءً للخارج.

   البيئة: PALNOVAA_HUMAIN_KEY (sk-hn-…) · PALNOVAA_HUMAIN_MODEL (humain-m3-preview)
           PALNOVAA_HUMAIN_URL · PALNOVAA_HUMAIN=on|off|concept|pass
   ============================================================================ */
const https = require('https');

const KEY = (process.env.PALNOVAA_HUMAIN_KEY || '').trim();
const MODEL = (process.env.PALNOVAA_HUMAIN_MODEL || 'humain-m3-preview').trim();
const URL_ = (process.env.PALNOVAA_HUMAIN_URL || 'https://api.node.humain.com/v1/chat/completions').trim();
const MODE = (process.env.PALNOVAA_HUMAIN || 'on').trim().toLowerCase();
const PRICE = { in: 0.3, out: 1.2 };   // $ لكلّ مليون توكِن — للسجلّ فقط

/* ---------------------------- قاطعُ الدائرة ---------------------------- */
const state = { offUntil: 0, reason: '', calls: 0, fails: 0, usd: 0 };
const DEPLETED_MS = 6 * 3600 * 1000, BUSY_MS = 2 * 60 * 1000;
const isDepleted = (status, msg) => status === 401 || status === 402 || status === 403
    || /insufficient|balance|credit|quota|billing|payment|exceeded your|out of funds|no funds|limit reached/i.test(msg || '');
const isBusy = (status, msg) => status === 429 || status >= 500 || /timeout|overload|unavailable|ECONNRESET|socket hang|ETIMEDOUT/i.test(msg || '');

function enabled(role) {
    if (!/^sk-hn-/i.test(KEY) || MODE === 'off') return false;
    if (role && MODE !== 'on' && MODE !== role) return false;
    return Date.now() >= state.offUntil;
}
function status() {
    return { configured: /^sk-hn-/i.test(KEY), mode: MODE, model: MODEL, available: enabled(),
        offFor: Math.max(0, Math.round((state.offUntil - Date.now()) / 1000)), reason: state.reason,
        calls: state.calls, fails: state.fails, usd: Math.round(state.usd * 10000) / 10000 };
}

function post(body, timeoutMs) {
    return new Promise((resolve) => {
        const buf = Buffer.from(JSON.stringify(body), 'utf8');
        const u = new URL(URL_);
        const req = https.request({ method: 'POST', hostname: u.hostname, path: u.pathname + u.search,
            headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': buf.length, Accept: 'application/json', Authorization: `Bearer ${KEY}` } }, (res) => {
            let data = '';
            res.setEncoding('utf8');
            res.on('data', (c) => { data += c; if (data.length > 4_000_000) req.destroy(); });
            res.on('end', () => {
                let json = null; try { json = JSON.parse(data); } catch { /* */ }
                const msg = json?.error?.message || (typeof json?.error === 'string' ? json.error : '') || json?.detail || json?.message || (json ? '' : String(data).slice(0, 200));
                resolve({ status: res.statusCode || 0, json, msg: String(msg || '') });
            });
        });
        req.on('error', (e) => resolve({ status: 0, json: null, msg: String(e.message || e) }));
        req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
        req.write(buf); req.end();
    });
}

/* نداءٌ واحد. يُعيد { text, usage } أو null — لا يرمي أبداً. */
async function complete(system, user, { maxTokens = 4000, timeoutMs = 60000, temperature = 0.7, think = true } = {}) {
    if (!enabled()) return null;
    state.calls++;
    const body = { model: MODEL, max_tokens: maxTokens, temperature,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
    if (!think) body.thinking = { type: 'disabled' };   // مُجرَّب: يُلغي التفكير الداخليّ فيذهب السقفُ كلّه للإخراج
    const r = await post(body, timeoutMs);
    const ok = r.status >= 200 && r.status < 300 && r.json;
    if (!ok) {
        state.fails++;
        if (isDepleted(r.status, r.msg)) { state.offUntil = Date.now() + DEPLETED_MS; state.reason = 'depleted: ' + r.msg.slice(0, 120); }
        else if (isBusy(r.status, r.msg)) { state.offUntil = Date.now() + BUSY_MS; state.reason = 'busy: ' + (r.msg || r.status).toString().slice(0, 120); }
        console.warn('engine: humain failed', r.status, r.msg.slice(0, 200));
        return null;
    }
    const u = r.json.usage || {};
    const usage = { input: u.prompt_tokens || 0, output: u.completion_tokens || 0 };
    state.usd += (usage.input * PRICE.in + usage.output * PRICE.out) / 1e6;
    let text = String(r.json?.choices?.[0]?.message?.content || '');
    text = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();   // نماذج التفكير قد تُدرج تفكيرها في النصّ
    if (!text) console.warn('engine: humain empty', r.json?.choices?.[0]?.finish_reason, JSON.stringify(usage));
    if (state.reason && !state.reason.startsWith('ok')) state.reason = 'ok';
    return text ? { text, usage } : null;
}

/* ======================= ١) المفهوم الإبداعيّ (قبل الكود) ======================= */
const CONCEPT_SYS = `أنت مديرُ فنٍّ (Art Director) عالميّ المستوى، متخصّصٌ في منتجات الخرائط وGIS العربيّة — تصمّم منتجاتٍ تُباع لا نماذج.
مهمّتك: «مفهومٌ إبداعيّ» تنفيذيّ لتطبيق ويب واحد يكتبه مبرمجٌ آخر بعدك. لك حرّيّةُ الإبداع في التكوين والحركة والتجربة — لكنّ الألوانَ والخطوطَ ورموزَ CSS محسومةٌ في «عقد التصميم» فلا تقترح ألواناً ولا خطوطاً ولا قيم hex أبداً.
أخرِج بالعربيّة، نقاطاً مركّزة، بلا كود، بلا مقدّمات، ≤ 230 كلمة، بهذه العناوين بالضبط:
التكوين: ترتيبُ شاشة الحاسوب (1366–1920) — أين الخريطة، اللوحة الجانبيّة (عرضها)، الترويسة، وما الذي يراه المستخدم أوّلاً (نقطةُ تركيزٍ واحدة).
اللحظة المميّزة: عنصرٌ واحدٌ لا يُنسى يخصّ موضوع هذا التطبيق تحديداً (لا عامّ) — كيف يبدو وأين — ويعمل بالبيانات المتاحة وحدها.
المؤشّرات: 3–4 مؤشّراتٍ ذات معنى لهذا الموضوع (لا «عدد التصنيفات») وكيف تُعرَض — تُحسَب فقط ممّا يُستخرَج فعلاً من البيانات (عدد العناصر، توزيعها على الفئات، الأقرب/الأبعد، الكثافة حسب الحيّ، المساحة/الطول…). ممنوعٌ اختراعُ مقاييس لا مصدر لها (رضا، نِسب التحاق، تقييمات، أعداد طلاب) — التطبيقُ يعرض بياناتٍ حقيقيّة، والرقمُ المختلَق يهدم الثقة بالمنتج.
الخريطة: أسلوبُ الرموز لكلّ فئة (شكل/حجم/هالة)، حالةُ التحويم والاختيار، محتوى النافذة المنبثقة، ووسيلةُ الإيضاح.
الحركة: 3 حركاتٍ دقيقة محدّدة (دخولٌ متدرّج، انتقالُ الاختيار، تحديثُ الأرقام) مع المدّة.
الجوّال: كتطبيقٍ أصيل عالي الدقّة — ورقةٌ سفليّة (bottom sheet) بمقبضٍ وثلاث درجات ارتفاع، شريطُ أدواتٍ عائم، أهدافُ لمسٍ ≥44px، safe-area، و100dvh.
الحالات: نصُّ التحميل والفراغ والخطأ بلغةٍ إنسانيّة تخصّ الموضوع.`;

async function concept({ prompt, contractSummary, decisions, timeoutMs = 28000 }) {
    if (!enabled('concept')) return null;
    const dec = Array.isArray(decisions) && decisions.length
        ? '\n[قرارات المستخدم]\n' + decisions.slice(0, 12).map((d) => `- ${d.q || ''}: ${d.a || ''}`).join('\n') : '';
    const user = `[وصف التطبيق]\n${String(prompt || '').slice(0, 3000)}${dec}\n\n[عقد التصميم المحسوم — لا تخالفه]\n${contractSummary || '—'}`;
    const r = await complete(CONCEPT_SYS, user, { maxTokens: 3000, timeoutMs, temperature: 0.85 });
    if (!r) return null;
    const t = r.text.replace(/```[\s\S]*?```/g, '').replace(/#[0-9a-f]{3,8}\b/gi, '').trim();
    return t.length > 80 ? { text: t.slice(0, 2600), usage: r.usage } : null;
}

/* ======================= ٢) تمريرةُ التصميم (بعد الكود) =======================
   درسُ الاختبارات الحقيقيّة: تركُ النموذج يعدّل الملفّ بحرّيّة (SEARCH/REPLACE) أضاف بحثاً ميتاً،
   ونقل وسيلة الإيضاح فوق القائمة، وحذف العنوان الفرعيّ — وصمّامُ الأخطاء لا يرى تراجعاً بصريّاً.
   لذا صار آمناً بالبناء لا بالأمل:
     • النموذجُ يكتب CSS فقط، ونحن ندرجه كتلةً مستقلّة <style data-pn="art"> — لا يلمس الملفّ.
     • خارج استعلامات الجوّال: مُرشِّحٌ آليّ يحذف كلَّ خاصّيّةٍ تُحرّك التخطيط (position/size/display/
       grid/flex/margin/transform…) — يبقى الصقل وحده: الخطّ، الحشو، الحدود، الظلال، الحالات، الحركة.
     • داخل @media (max-width…): حرّيّةٌ كاملة لبناء تجربة الجوّال كتطبيقٍ أصيل.
     • لا تعريفَ لمتغيّرات (--x) ولا ألوانَ صريحة ⇒ رموزُ العقد و«المظهر» تبقى الحَكَم. */
const PASS_SYS = `أنت مديرُ فنٍّ ومصمّمُ واجهاتٍ (UI/UX) أوّل، خبيرٌ بالخرائط وGIS. أمامك تطبيقُ ويب كاملٌ كتبه مبرمج. مهمّتك: «طبقةُ صقلٍ» (CSS) تُدرَج بعد أنماطه — اللمساتُ الدقيقة التي تفصل المنتجَ الاحترافيّ عن النموذج — دون أن تحرّك أيّ صندوق أو تغيّر أيّ لون أساسيّ.

ما يُقبَل (وما سواه يُحذَف آليّاً، فلا تُهدر عليه):
• في أيّ قاعدة: border-radius، box-shadow (بـvar(--shadow-1/2/3) أو ظلالٍ طبقيّة ناعمة)، transition، animation، font-weight، font-variant-numeric:tabular-nums، cursor، backdrop-filter، text-wrap:balance|pretty، outline-offset.
• في قواعد الحالات فقط (:hover / :focus-visible / :active / :disabled): background، color، border-color، outline، opacity، box-shadow — بـvar(--…) من رموز :root فقط (مثل --surface-2، --accent-soft، --accent-text، --focus، --line-strong).
• داخل @media (max-width:768px): min-height/min-width ≥44px لأهداف اللمس، font-size:16px للحقول (input/select/textarea)، padding-bottom:env(safe-area-inset-bottom)، overscroll-behavior:contain.
• @keyframes للدخول (opacity + translateY صغير)، ومعها @media (prefers-reduced-motion: reduce){*,*::before,*::after{animation:none!important;transition:none!important}}.
• لا hex، لا تعريف متغيّرات، لا letter-spacing. استهدف محدِّداتٍ موجودةً فعلاً في الكود (انسخها منه حرفيّاً).

ما تصقله:
1) العمق: ظلالٌ طبقيّة متدرّجة للبطاقات واللوحات والنوافذ المنبثقة ووسيلة الإيضاح، ونصفُ قطرٍ متّسق (أصغر للعناصر الداخليّة من حاوياتها).
2) الأرقام: tabular-nums ووزن 700 لأرقام المؤشّرات والعدّادات والجداول.
3) الحالات: كلُّ عنصرٍ قابلٍ للنقر له :hover هادئ (--surface-2) و:active و:focus-visible بحلقة var(--focus) و:disabled، مع transition 150–220ms ease-out.
4) الحركة: دخولٌ متدرّج خفيف للبطاقات والقوائم (animation-delay صغيرة متزايدة إن أمكن بمحدِّدات :nth-child(1..6)).
5) الجوّال: أهدافُ لمسٍ ≥44px لكلّ الأزرار والتبويبات والرقاقات، وحقولٌ بخطّ 16px، وsafe-area.

صيغة الإخراج — بالضبط:
2–4 أسطرٍ تبدأ بـ «- » تصف ما صقلتَه بالعربيّة، ثمّ كتلةٌ واحدة:
\`\`\`css
…
\`\`\`
(≤ 7000 حرف). إن كان الصقلُ ممتازاً أصلاً، أجب بكلمة: ممتاز.`;

/* ---- مُرشِّحُ CSS بقائمةٍ بيضاء: ما يُصقِل ولا يكسر ----
   اختبارٌ حقيقيّ ثانٍ أثبت أنّ «قائمة المنع» لا تكفي: padding على .btn سحق أزرار الأيقونات،
   وcolor على شارةٍ خلفيّتُها نمطٌ مضمَّن (style=) أفسد التباين، وposition على ترويسة الجوّال
   غطّى زرّ التكبير. لذا لا يمرّ إلّا ما لا يُحرّك صندوقاً ولا يغيّر تبايناً:
   • دائماً: الحواف والظلال والحركة والوزن والأرقام الجدوليّة والمؤشّر وتأثيرات الزجاج.
   • في قواعد الحالات فقط (:hover/:focus-visible/:active/:disabled): الخلفيّة واللون والحدّ والشفافيّة —
     فهي عابرة ولا تتعارض مع ألوانٍ مضمَّنة دائمة.
   • في الجوّال: أهدافُ اللمس (min-height/min-width) وخطُّ الحقول وsafe-area. */
const ALLOW = /^(border-radius|border-(top|bottom)-(left|right)-radius|border-(start|end)-(start|end)-radius|box-shadow|transition(-\w+)?|animation(-\w+)?|font-weight|font-variant-numeric|font-feature-settings|cursor|backdrop-filter|-webkit-backdrop-filter|text-wrap|text-rendering|-webkit-font-smoothing|scroll-behavior|accent-color|caret-color|outline-offset)$/i;
const STATE_ALLOW = /^(background|background-color|color|border-color|outline|outline-color|opacity|text-decoration(-\w+)?|box-shadow)$/i;
const MOBILE_ALLOW = /^(min-height|min-width|font-size|padding-bottom|padding-top|scroll-padding(-\w+)?|overscroll-behavior(-\w+)?|-webkit-overflow-scrolling|touch-action)$/i;
const STATE_SEL = /:(hover|focus-visible|focus-within|active|disabled)\b|\[disabled\]|\[aria-disabled/i;
function cleanDecls(body, mobile, sel) {
    const state = STATE_SEL.test(sel || '');
    return body.split(';').map((d) => d.trim()).filter(Boolean).filter((d) => {
        const i = d.indexOf(':'); if (i < 1) return false;
        const prop = d.slice(0, i).trim(), val = d.slice(i + 1).trim();
        if (/expression\(|javascript:|@import|<\/?style|url\(/i.test(val)) return false;
        if (/#[0-9a-f]{3,8}\b/i.test(val) && !/shadow/i.test(prop)) return false;              // ألوانٌ صريحة ⇒ تخالف الرموز
        if (/^font-size$/i.test(prop) && mobile && !/(^|[\s,>+~])(input|select|textarea)\b/i.test(sel || '')) return false;   // خطُّ الحقول وحده (يمنع تكبير iOS)
        if (ALLOW.test(prop)) return !/^(transition|animation)/i.test(prop) || !/\b(width|height|top|left|right|bottom|margin|padding|inset)\b/i.test(val);
        if (state && STATE_ALLOW.test(prop)) return true;
        if (mobile && MOBILE_ALLOW.test(prop)) return true;
        return false;
    }).join(';');
}
/* محلّلٌ صغير للمستوى الأعلى: قواعد + @media + @keyframes + @supports */
function sanitizeCss(css, mobile = false, depth = 0) {
    const s = String(css || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@(import|charset|namespace)\b[^;{]*;/gi, '');
    let out = '', i = 0;
    while (i < s.length && depth < 3) {
        const ob = s.indexOf('{', i); if (ob < 0) break;
        const head = s.slice(i, ob).trim();
        let d = 1, j = ob + 1;
        for (; j < s.length && d; j++) { if (s[j] === '{') d++; else if (s[j] === '}') d--; }
        const body = s.slice(ob + 1, j - 1);
        i = j;
        if (!head || /[<>]/.test(head.replace(/\s>\s|>/g, ''))) continue;
        if (/^@media/i.test(head)) {
            const mob = mobile || /max-width\s*:\s*(\d+)/i.test(head) && +head.match(/max-width\s*:\s*(\d+)/i)[1] <= 1024 || /pointer\s*:\s*coarse/i.test(head);
            const inner = sanitizeCss(body, mob || /prefers-reduced-motion/i.test(head), depth + 1);
            if (inner) out += `${head}{${inner}}`;
        } else if (/^@supports/i.test(head)) {
            const inner = sanitizeCss(body, mobile, depth + 1); if (inner) out += `${head}{${inner}}`;
        } else if (/^@(-webkit-)?keyframes\s+[\w-]+$/i.test(head)) {
            out += `${head}{${body.replace(/[<>]/g, '')}}`;
        } else if (head.startsWith('@')) { continue; }
        else if (/(^|[\s,])(:root|html|body)\s*($|,|\{)/i.test(head) && !mobile) { continue; }   // لا نعيد تشكيل الصفحة كلّها على الحاسوب
        else { const decl = cleanDecls(body, mobile, head); if (decl) out += `${head}{${decl}}`; }
    }
    return out;
}

function insertArt(html, css) {
    const tag = `<style data-pn="art">${css}</style>`;
    let h = html.replace(/<style data-pn="art">[\s\S]*?<\/style>/g, '');
    const ps = h.search(/<style[^>]*\bid\s*=\s*["']pn-style["']/i);          // قبل «المظهر» ⇒ اختياراتُ المستخدم تبقى الغالبة
    if (ps >= 0) return h.slice(0, ps) + tag + h.slice(ps);
    const he = h.search(/<\/head\s*>/i);
    return he >= 0 ? h.slice(0, he) + tag + h.slice(he) : null;
}

/* opts: { html, prompt, contractSummary, conceptText, deadline, inspectHtml, auditHtml, designWarnings, htmlScriptsOk }
   ⇒ { html, applied(عدد القواعد), notes[], reverted, usage, skipped, error } */
async function designPass(opts) {
    const { prompt, contractSummary, deadline, inspectHtml, auditHtml, designWarnings } = opts;
    const html0 = String(opts.html || '');
    const res = { html: html0, applied: 0, notes: [], reverted: 0, usage: null, skipped: false, error: null };
    const left = (deadline || Date.now() + 120000) - Date.now();
    if (!enabled('pass') || html0.length < 1500 || html0.length > 220000 || left < 60000 || !/<\/head\s*>/i.test(html0)) { res.skipped = true; return res; }
    const user = [
        '[طلب المستخدم]', String(prompt || '').slice(0, 2000),
        contractSummary ? '\n[عقد التصميم المحسوم]\n' + contractSummary : '',
        '\n[الكود الكامل]\n' + html0,
    ].filter(Boolean).join('\n');
    const r = await complete(PASS_SYS, user, { maxTokens: 7000, timeoutMs: Math.min(90000, left - 40000), temperature: 0.4, think: false });
    if (!r) { res.error = state.reason || 'no_response'; return res; }
    res.usage = r.usage;
    const text = r.text;
    const m = text.match(/```(?:css)?\s*([\s\S]*?)```/i) || (/[{}]/.test(text) && !/SEARCH/.test(text) ? [null, text.replace(/^[-•].*$/gm, '')] : null);
    if (!m || /^ممتاز\.?$/.test(text.trim())) { res.notes = ['الصقلُ ممتازٌ كما هو']; return res; }
    const css = sanitizeCss(m[1].slice(0, 12000));
    const rules = (css.match(/\{[^{}]*\}/g) || []).length;
    if (rules < 2) return res;
    const next = insertArt(html0, css);
    if (!next) return res;
    /* صمّامٌ أخير: CSS لا يكسر سكربتاً، لكن نتحقّق كي لا يُفسد إدراجٌ المستند */
    const b0 = inspectHtml(html0, auditHtml), b1 = inspectHtml(next, auditHtml);
    if (b1.errors.length > b0.errors.length || (designWarnings && designWarnings(next).length > designWarnings(html0).length)) { res.reverted = 1; return res; }
    res.html = next; res.applied = rules;
    res.notes = text.split('\n').map((l) => l.trim()).filter((l) => /^[-•]\s+/.test(l)).map((l) => l.replace(/^[-•]\s+/, '').slice(0, 140)).slice(0, 5);
    return res;
}

module.exports = { enabled, status, complete, concept, designPass, sanitizeCss, CONCEPT_SYS, PASS_SYS };
