/* ============================================================================
   راوتر النماذج — PalNovaa Engine
   ----------------------------------------------------------------------------
   فوق مفاتيحنا المباشرة (Claude · Gemini · OpenAI) بلا وسيط. ستُّ وظائف:
     ① لكلّ مهمّةٍ سُلّمٌ من النماذج: الأوفر الكافي أوّلاً، والبديلُ خلفه.
     ② الصعوبةُ تُقاس حتميّاً (بلا نداء نموذج) فتختار الدرجةَ ومستوى التفكير.
     ③ صحّةُ المفاتيح: ازدحام / نفاد رصيد / مفتاح مرفوض — لكلٍّ مدّةُ ركنٍ مختلفة.
     ④ العدّاد: كلُّ نداءٍ في البناء (تخطيط، كود، مراجعة…) يُحسب بسعر نموذجه هو.
     ⑤ الميزانيّة: قرب السقف تُحذف المراحلُ الاختياريّة، ولا يُقطع بناءٌ بدأ.
     ⑥ وضعُ التوفير: مشروعٌ تجاوز سقفَه التراكميّ يُكمل على النماذج الرخيصة.
   للضبط بالبيئة: PALNOVAA_ROUTE_<TASK>=sonnet:medium,flash · PALNOVAA_BUILD_CAP_USD
   ============================================================================ */
const { AsyncLocalStorage } = require('async_hooks');

/* الأسعار بالدولار لكلّ مليون توكِن (دخل، خرج، قراءة مخزَّن، كتابة مخزَّن).
   Claude من القائمة الرسميّة؛ Gemini وOpenAI تقديريّة — تُراجَع عند تغيّر أسعارهما. */
const PRICES = [
    [/claude-opus-5-5/, [4, 20, 0.2, 5]],
    [/claude-(sonnet)/, [2, 10, 0.1, 2.5]],
    [/claude-haiku-5/, [0.1, 0.5, 0.01, 0.125]],
    [/claude/, [4, 20, 0.2, 5]],
    [/gemini.*lite/, [0.3, 2.5, 0.03, 0]],
    [/gemini.*pro/, [2, 12, 0.2, 0]],
    // السعرُ الرسميّ يتضاعف من 1/1/2027
    [/gemini/, [0.75, 3.75, 0.075, 0], Date.UTC(2027, 0, 1), [1.5, 7.5, 0.15, 0]],
    [/gpt-5\.4-mini/, [0.75, 4.5, 0.075, 0]],
    [/gpt/, [2.5, 15, 0.25, 0]],
];
const priceOf = (model) => {
    const r = PRICES.find(([re]) => re.test(String(model || '')));
    return !r ? [2, 10, 0.1, 2.5] : r[2] && Date.now() >= r[2] ? r[3] : r[1];
};
// خرجُ Gemini المفوتَر يشمل التفكير، وهو في عدّادٍ منفصل
const geminiOut = (u) => (u?.candidatesTokenCount || 0) + (u?.thoughtsTokenCount || 0);

/* سعرُ صرف الدولار بالشيكل — يُحدَّث كلّ 12 ساعة؛ إن تعذّر فآخرُ سعرٍ معروف */
let fx = { rate: parseFloat(process.env.PALNOVAA_USD_ILS) || 3.28, at: 0 };
async function usdIls() {
    if (Date.now() - fx.at < 12 * 3600000) return fx.rate;
    fx.at = Date.now() - 11 * 3600000;                 // فشلَ ⇒ إعادةُ المحاولة بعد ساعة
    try {
        const j = await (await fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(2500) })).json();
        const v = Number(j?.rates?.ILS);
        if (v > 1 && v < 10) fx = { rate: v, at: Date.now() };
    } catch { /* نُبقي السابق */ }
    return fx.rate;
}
// دولار/مليون توكِن = ميكرودولار/توكِن
function costOf(model, u) {
    if (!u) return 0;
    const p = priceOf(model);
    // Haiku 5.5 يتضاعف سعرُه خمساً فوق 100 ألف توكِن دخل
    const k = /haiku-5/.test(model) && ((u.input || 0) + (u.cacheRead || 0) + (u.cacheWrite || 0)) > 100000 ? 5 : 1;
    return Math.round(k * ((u.input || 0) * p[0] + (u.output || 0) * p[1] + (u.cacheRead || 0) * p[2] + (u.cacheWrite || 0) * p[3]));
}

/* النماذج بأسمائها الداخليّة */
const MODELS = {
    opus: { provider: 'claude', model: 'claude-opus-5-5' },
    sonnet: { provider: 'claude', model: 'claude-sonnet-5-5' },
    haiku: { provider: 'claude', model: 'claude-haiku-5-5' },
    flash: { provider: 'gemini', model: 'gemini-flash-latest' },
    lite: { provider: 'gemini', model: 'gemini-flash-lite-latest' },
    mini: { provider: 'openai', model: null },          // OPENAI_MODEL من البيئة
};

/* السُّلَّم: «نموذج:مستوى التفكير». _hard للصعب، و_pro لمن دفع. الأوّلُ الجاهز يُستعمل. */
const LADDER = {
    code: ['flash', 'sonnet:low'],
    code_hard: ['flash', 'sonnet:medium'],
    code_hard_pro: ['sonnet:medium', 'flash'],
    edit: ['haiku:medium', 'flash', 'sonnet:low'],
    edit_hard: ['flash', 'sonnet:low'],
    edit_hard_pro: ['sonnet:medium', 'flash'],
    heal: ['sonnet:low', 'flash'],
    escalate: ['sonnet:medium', 'flash'],               // فشل الأوّل ⇒ الأقوى
    spec: ['sonnet:low', 'flash'],                      // وصفُ موقعٍ كامل
    look: ['haiku:low', 'flash'],                       // عينٌ ترى لقطةَ الشاشة
};
function ladderFor(task, { hard = false, pro = false, eco = false } = {}) {
    const keys = [hard && pro && `${task}_hard_pro`, hard && `${task}_hard`, pro && `${task}_pro`, task].filter(Boolean);
    const name = keys.find((k) => LADDER[k]) || 'code';
    const env = (process.env['PALNOVAA_ROUTE_' + name.toUpperCase()] || '').split(',').map((x) => x.trim()).filter((x) => MODELS[x.split(':')[0]]);
    let list = env.length ? env : LADDER[name];
    if (eco) list = [...list.filter((x) => !/^(sonnet|opus)/.test(x)), ...list.filter((x) => /^(sonnet|opus)/.test(x))];
    return list.map((x) => { const [id, effort] = x.split(':'); return { id, effort: effort || null, ...MODELS[id] }; });
}

/* ---- الصعوبة ---- */
const BIG = /نظام|منصّ?[ةه]|بو[ّ]?اب|لوح[ةه]\s*(?:تحكم|إدار|معلوم|بيانات)|متعدّ?د|صفحات|تحليل|مقارن|داشبورد|dashboard|portal|workflow|تسجيل\s*دخول|حسابات|قاعد[ةه]\s*بيانات|محاكا|خوارزم|تقارير/i;
const SWEEP = /(?:كل|جميع|كامل|كافة)\s|إعاد[ةه]\s*(?:تصميم|بناء|هيكل)|أعد\s|غيّ?ر\s*(?:التصميم|الشكل|الواجه)|من\s*جديد|redesign|rewrite|ترجم|صفح[ةه]\s*جديد/i;
const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
function difficulty({ prompt, isEdit, isHeal, files, refDesign, datasets, product, layers }) {
    let s = 0; const w = words(prompt);
    if (isHeal) return { score: 1, hard: false };
    if (w > 25) s++; if (w > 60) s++; if (w > 120) s++;
    if (BIG.test(prompt)) s += isEdit ? 2 : 1;
    if (SWEEP.test(prompt)) s += isEdit ? 3 : 0;
    if (refDesign) s += 2;
    if (product) s += 2;
    if (datasets) s++;
    if (layers > 3) s++;
    if (isEdit && files > 6) s++;
    return { score: s, hard: s >= 3 };
}

/* ---- صحّة المفاتيح ---- */
const BUSY = /high demand|overload|unavailable|try again|temporar|\b503\b|\b502\b|\b529\b|\b429\b|rate.?limit|resource.?exhausted/i;
const CREDIT = /spend(?:ing)? cap|credit balance|insufficient[_ ](?:quota|funds|credit)|exceeded your current quota|billing|payment required|\b402\b|spend(?:ing)? limit|usage limit/i;
const AUTH = /invalid x-api-key|authentication_error|invalid.*api.?key|api.?key.*(?:invalid|expired|not valid)|\b401\b|permission.?denied|suspended/i;
function classify(err) {
    const m = String((err && err.message) || err || '');
    if (CREDIT.test(m)) return { kind: 'credit', ms: 30 * 60000 };   // يُعاد الفحص كلّ نصف ساعة: قد تشحن
    if (AUTH.test(m)) return { kind: 'auth', ms: 6 * 3600000 };
    if (BUSY.test(m) || /quota|exhausted/i.test(m)) return { kind: 'busy', ms: 60000 };
    if (/ECONNRESET|ETIMEDOUT|socket hang|EAI_AGAIN|ENETUNREACH|^timeout$/i.test(m)) return { kind: 'net', ms: 15000 };
    if (/not.?found|does not exist|\b404\b|is not supported for this model/i.test(m)) return { kind: 'model', ms: 0 };
    return null;                                                       // خطأٌ منّا لا من المزوّد
}

/* أوّلُ درجةٍ في السُّلّم لها مفتاحٌ جاهز. pools: {claude:[], gemini:[], openai:[]} */
function choose(task, opts, { pools, ready, tried = [], openaiModel }) {
    const list = ladderFor(task, opts).flatMap((c) => (pools[c.provider] || []).map((key) => ({ ...c, key, model: c.model || openaiModel, task })))
        .filter((c) => !tried.includes(c.key + '|' + c.model));
    return list.find((c) => ready(c.key)) || null;
}
const idOf = (r) => r.key + '|' + r.model;

/* معاملاتُ التفكير لـClaude. القصيرُ بلا تفكيرٍ (سقفُه صغير فيأكله التفكير ويخرج الردُّ فارغاً). */
function claudeThinking(model, { quick, effort } = {}) {
    if (quick) {
        if (/sonnet-5-5/.test(model)) return { thinking: { type: 'between_tools' } };
        if (/haiku-5-5/.test(model)) return { thinking: { type: 'disabled' } };
        return { output_config: { effort: 'low' } };
    }
    return effort && /-5/.test(model) ? { output_config: { effort } } : {};
}

/* ---- العدّاد والميزانيّة (سياقٌ لكلّ بناء، لا يختلط بناءان متوازيان) ---- */
const als = new AsyncLocalStorage();
const usd = (n, d) => { const v = parseFloat(process.env[n]); return Math.round((v > 0 ? v : d) * 1e6); };
const meter = (fn) => als.run({ micro: 0, calls: [], cap: 0 }, fn);
const ctx = () => als.getStore() || null;
function spend(model, usage, stage) {
    const c = ctx(); const micro = costOf(model, usage);
    if (c) { c.micro += micro; c.calls.push({ stage: stage || c.stage || '', model: String(model || ''), micro, in: (usage.input || 0) + (usage.cacheRead || 0) + (usage.cacheWrite || 0), cached: usage.cacheRead || 0, out: usage.output || 0 }); }
    return micro;
}
const setCap = (isEdit) => { const c = ctx(); if (c) c.cap = isEdit ? usd('PALNOVAA_EDIT_CAP_USD', 0.35) : usd('PALNOVAA_BUILD_CAP_USD', 0.9); };
/* هل يتّسع الباقي لمرحلةٍ اختياريّة؟ */
const allow = (share = 0.75) => { const c = ctx(); return !c || !c.cap || c.micro < c.cap * share; };
const total = () => (ctx() ? ctx().micro : 0);
function report() {
    const c = ctx(); if (!c || !c.calls.length) return '';
    const by = {};
    for (const x of c.calls) { const k = x.model.replace(/^(claude|gemini)-/, '').replace(/-latest$/, ''); by[k] = by[k] || { n: 0, m: 0 }; by[k].n++; by[k].m += x.micro; }
    return `$${(c.micro / 1e6).toFixed(4)} ` + Object.entries(by).map(([k, v]) => `${k}×${v.n}`).join('+');
}

/* ---- سجلُّ كلفة المشروع التراكميّة ---- */
let ready = null;
const ensure = (pool) => ready || (ready = pool.query('CREATE TABLE IF NOT EXISTS engine_spend (slug TEXT PRIMARY KEY, micro BIGINT NOT NULL DEFAULT 0, builds INTEGER NOT NULL DEFAULT 0, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());').catch((e) => { ready = null; throw e; }));
async function addProject(pool, slug, micro) {
    if (!slug || !(micro > 0)) return;
    await ensure(pool);
    await pool.query('INSERT INTO engine_spend (slug, micro, builds) VALUES ($1,$2,1) ON CONFLICT (slug) DO UPDATE SET micro = engine_spend.micro + EXCLUDED.micro, builds = engine_spend.builds + 1, updated_at = now()', [String(slug).slice(0, 40), Math.round(micro)]);
}
async function isEco(pool, slug) {
    if (!slug) return false;
    await ensure(pool);
    const r = await pool.query('SELECT micro FROM engine_spend WHERE slug = $1', [String(slug).slice(0, 40)]);
    return !!r.rows[0] && Number(r.rows[0].micro) > usd('PALNOVAA_PROJECT_CAP_USD', 5);
}

module.exports = { geminiOut, usdIls, costOf, priceOf, ladderFor, difficulty, classify, choose, idOf, claudeThinking, meter, spend, setCap, allow, total, report, addProject, isEco, SWEEP };
