/* ============================================================================
   إدارة السياق — يُرسَل للنموذج ما يحتاجه التعديلُ لا التطبيقُ كلُّه
   ----------------------------------------------------------------------------
   للتعديلات الصغيرة على تطبيقٍ كبير: مقتطفاتٌ حرفيّة حول ما يخصّ الطلب + فهرسٌ للباقي.
   الأمان: إن لم يكفِ المعروض يكتب النموذج NEED_FULL فيُعاد النداءُ بالكود كاملاً، وكذلك إن لم
   تُطابق كتلُه. وحين لا نثق بما وجدناه لا نقتطع أصلاً (focus تُعيد null).
   ============================================================================ */
const { SWEEP } = require('./engine-router');
const MIN = 30000, BUDGET = 22000, CTX = 16;

/* كلمةُ المستخدم ← ما يقابلها في الكود */
const HINTS = [
    [/لون|ألوان|خلفي/, ['--primary', '--accent', '--bg', 'background', ':root']],
    [/خريط/, ['L.map', 'PN.map', 'id="map"']], [/طبق/, ['layer', 'PN.map', 'طبق']],
    [/مفتاح|دليل/, ['legend']], [/جدول/, ['<table', 'table']], [/فلتر|تصفي/, ['filter']],
    [/بحث/, ['search']], [/طباع/, ['print']], [/قائم/, ['nav', 'menu']],
    [/جانبي|لوح/, ['sidebar', 'side', 'panel']], [/خطّ?\s|الخط/, ['font-family', 'font-size']],
    [/ترويس|هيدر|رأس/, ['<header', 'header']], [/تذييل|فوتر/, ['<footer', 'footer']],
    [/رسم|مخطط|بياني/, ['new Chart', 'canvas', 'chart']], [/نافذ|منبثق/, ['modal', 'popup', 'dialog']],
    [/شعار|لوغو/, ['logo', 'brand']], [/صور/, ['<img', 'background-image']],
];
const STOP = new Set('على في من إلى الى عن مع هذا هذه ذلك التي الذي كما لكن او أو ثم بدي اريد أريد ممكن اعمل أعمل غير غيّر خلي خلّي حط ضيف أضف اضف احذف شيل صلح أصلح لو كل بس هيك الان الآن التطبيق الموقع يكون يصير عند بدون تكون'.split(' '));
const strip = (w) => w.replace(/[ً-ْـ]/g, '').replace(/^(?:وال|بال|فال|كال|لل|ال)/, '');
function termsOf(prompt) {
    const p = String(prompt || ''), out = new Map();
    const add = (t, w) => { if (t && t.length >= 3) out.set(t, Math.max(out.get(t) || 0, w)); };
    for (const m of p.matchAll(/["«'`]([^"»'`\n]{3,80})["»'`]/g)) add(m[1].trim(), 5);
    for (const m of p.matchAll(/[A-Za-z_$][\w$-]{2,}/g)) add(m[0], 3);
    for (const raw of p.split(/[\s،,.؟?!:؛()[\]{}"«»'`]+/)) { const w = strip(raw); if (/[؀-ۿ]/.test(w) && w.length >= 3 && !STOP.has(raw) && !STOP.has(w)) add(w, 2); }
    for (const [re, ts] of HINTS) if (re.test(p)) for (const t of ts) add(t, 1);
    return out;
}

/* المواضعُ الأهمّ في ملفٍّ واحد */
function rank(lines, terms) {
    const low = lines.map((l) => (l.length > 4000 ? l.slice(0, 4000) : l).toLowerCase().replace(/[ً-ْـ]/g, ''));
    const score = new Float64Array(lines.length); let strong = 0;
    for (const [t, w] of terms) {
        const k = t.toLowerCase(), hit = [];
        for (let i = 0; i < low.length; i++) if (low[i].includes(k)) hit.push(i);
        if (!hit.length || hit.length > Math.max(30, lines.length * 0.12)) continue;   // شائعةٌ لا تدلّ
        if (w >= 2 && hit.length <= 12) strong++;
        for (const i of hit) score[i] += w / Math.sqrt(hit.length);
    }
    return { score, strong };
}
function excerpt(text, terms, budget) {
    const lines = text.split('\n'), { score, strong } = rank(lines, terms);
    const order = [...score.keys()].filter((i) => score[i] > 0).sort((a, b) => score[b] - score[a]);
    const keep = new Uint8Array(lines.length); let used = 0;
    const take = (a, b) => { for (let i = Math.max(0, a); i <= Math.min(lines.length - 1, b); i++) if (!keep[i]) { if (used + lines[i].length > budget) return false; keep[i] = 1; used += lines[i].length + 1; } return true; };
    for (const i of order) if (!take(i - CTX, i + CTX)) break;
    if (!used) return { text: '', used: 0, strong };
    let out = '', i = 0;
    while (i < lines.length) {
        let j = i; while (j < lines.length && keep[j] === keep[i]) j++;
        out += keep[i] ? lines.slice(i, j).join('\n') + '\n' : `⟦ … أسطرٌ مخفيّة ${i + 1}–${j} … ⟧\n`;
        i = j;
    }
    return { text: out, used, strong };
}
const outline = (text) => {
    const f = [...new Set([...text.matchAll(/(?:function\s+([\w$]+)|(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:function|\([^)]{0,80}\)\s*=>))/g)].map((m) => m[1] || m[2]))].slice(0, 60);
    const ids = [...new Set([...text.matchAll(/\bid=["']([\w-]+)["']/g)].map((m) => m[1]))].slice(0, 50);
    return (f.length ? `دوالّ: ${f.join(', ')}` : '') + (ids.length ? `\nمعرّفات: ${ids.join(', ')}` : '');
};

const NOTE = '\n\n[المعروض مقتطفاتٌ حرفيّة من الكود ممّا يخصّ الطلب، وبقيّتُه سليمةٌ مخفيّة عند علامات ⟦…⟧. انسخ SEARCH من الأسطر الظاهرة وحدها ولا تنسخ علامةَ الإخفاء. إن لم يكفِ الظاهرُ لتنفيذ الطلب تنفيذاً صحيحاً فأخرِج كلمةً واحدةً فقط: NEED_FULL]';

/* cur: نصُّ html أو {files}. تُعيد {focus:نصّ} أو null = أرسل الكلّ */
function focus(cur, prompt) {
    if (!cur || SWEEP.test(prompt)) return null;
    const files = typeof cur === 'string' ? { 'index.html': cur } : cur.files;
    if (!files) return null;
    const list = Object.entries(files).filter(([, c]) => typeof c === 'string');
    const size = list.reduce((s, [, c]) => s + c.length, 0);
    if (size < MIN) return null;
    const terms = termsOf(prompt); if (!terms.size) return null;
    let strong = 0, left = BUDGET, body = '';
    const scored = list.map(([p, c]) => { const r = rank(c.split('\n'), terms); let top = 0; for (const v of r.score) if (v > top) top = v; return { p, c, top: top + (prompt.includes(p.split('/').pop()) ? 10 : 0) }; }).sort((a, b) => b.top - a.top);
    const multi = typeof cur !== 'string';
    for (const { p, c, top } of scored) {
        const e = top > 0 && left > 1500 ? excerpt(c, terms, left) : { text: '', used: 0, strong: 0 };
        strong += e.strong; left -= e.used;
        body += `\n===${multi ? 'FILE: ' + p : 'index.html'}===\n${e.text || '⟦ … ملفٌّ مخفيّ … ⟧'}\n[فهرس ${p}] ${outline(c) || `${c.length} حرف`}\n`;
    }
    if (!strong || body.length > size * 0.6) return null;
    return { focus: 'الكودُ الحاليّ (مقتطفات):\n' + body + NOTE, multi, saved: size - body.length };
}
const needFull = (text) => /^\W*NEED_FULL\b/.test(String(text || '').trim());

module.exports = { focus, needFull, termsOf };
