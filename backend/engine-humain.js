/* ============================================================================
   HUMAIN في PalNovaa Engine — عقلُ «المساعد الصوتيّ» (engine-voice.js).

   أُخرج من خطّ البناء (المفهوم والصقل) بقرار المستخدم: لا يلمس تصميمَ أيّ تطبيق.
   دورُه الآن: محادثةٌ صوتيّة بالعربيّة تفهم ما يريد المستخدم بناءه وتقترح، ثمّ تكتب
   الوصفَ في صندوق المُحرِّر — والمستخدمُ هو من يضغط «بناء».

   الرصيدُ محدود: قاطعُ دائرة يُوقفه عند نفاد الرصيد أو رفض المفتاح/المنطقة (6 ساعات)،
   وعند الازدحام (دقيقتان)؛ والمساعدُ يكمل حينها بعقلٍ بديل (OpenAI) بلا أن يشعر المستخدم.
   لا شيء هنا يرمي استثناءً للخارج.

   البيئة: PALNOVAA_HUMAIN_KEY (sk-hn-…) · PALNOVAA_HUMAIN_MODEL (humain-m3-preview)
           PALNOVAA_HUMAIN_URL · PALNOVAA_HUMAIN=on|off
   ============================================================================ */
const https = require('https');

const KEY = (process.env.PALNOVAA_HUMAIN_KEY || '').trim();
const MODEL = (process.env.PALNOVAA_HUMAIN_MODEL || 'humain-m3-preview').trim();
const URL_ = (process.env.PALNOVAA_HUMAIN_URL || 'https://api.node.humain.com/v1/chat/completions').trim();
const MODE = (process.env.PALNOVAA_HUMAIN || 'on').trim().toLowerCase();
const PRICE = { in: 0.3, out: 1.2 };   // $ لكلّ مليون توكِن — للسجلّ فقط

/* ---------------------------- قاطعُ الدائرة ---------------------------- */
const state = { offUntil: 0, reason: '', calls: 0, fails: 0, usd: 0, slow: 0 };
const DEPLETED_MS = 6 * 3600 * 1000, BUSY_MS = 2 * 60 * 1000;
const isDepleted = (status, msg) => status === 401 || status === 402 || status === 403
    || /insufficient|balance|credit|quota|billing|payment|exceeded your|out of funds|no funds|limit reached/i.test(msg || '');
const isBusy = (status, msg) => status === 429 || status >= 500 || /timeout|overload|unavailable|ECONNRESET|socket hang|ETIMEDOUT/i.test(msg || '');

function enabled() {
    if (!/^sk-hn-/i.test(KEY) || MODE === 'off') return false;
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
        else if (/timeout/i.test(r.msg) && ++state.slow < 3) { /* بطءٌ عابر: لا نُوقفه قبل ثلاث مرّاتٍ متتالية */ }
        else if (isBusy(r.status, r.msg)) { state.slow = 0; state.offUntil = Date.now() + BUSY_MS; state.reason = 'busy: ' + (r.msg || r.status).toString().slice(0, 120); }
        console.warn('engine: humain failed', r.status, r.msg.slice(0, 200));
        return null;
    }
    state.slow = 0;
    const u = r.json.usage || {};
    const usage = { input: u.prompt_tokens || 0, output: u.completion_tokens || 0 };
    state.usd += (usage.input * PRICE.in + usage.output * PRICE.out) / 1e6;
    let text = String(r.json?.choices?.[0]?.message?.content || '');
    text = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();   // نماذج التفكير قد تُدرج تفكيرها في النصّ
    if (!text) console.warn('engine: humain empty', r.json?.choices?.[0]?.finish_reason, JSON.stringify(usage));
    if (state.reason && !state.reason.startsWith('ok')) state.reason = 'ok';
    return text ? { text, usage } : null;
}

module.exports = { enabled, status, complete };
