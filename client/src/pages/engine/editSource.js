/* ============================================================================
   التعديلُ المباشر — بلا ذكاءٍ اصطناعيّ ولا رصيد
   ----------------------------------------------------------------------------
   ١) الإطار (PICKER في kit.jsx) يُظهر العنصرَ تحت المؤشّر، وعند النقر يصفه للصفحة:
      مُحدِّدٌ فريد، نصُّه، صورتُه، رابطُه، وأنماطُه المحسوبة. وصفٌ فقط — لا طلبات.
   ٢) الصفحةُ تطبّق التغيير على المصدر نفسه:
      - النصّ/الصورة/الرابط: استبدالٌ نصّيّ للقيمة القديمة في المصدر حين تكون فريدة،
        أو بترتيبها إن طابق عددُ تكرارها في المصدر عددَه في الصفحة. غير ذلك ⇒ نرفض بأمان.
      - الأنماط: كتلةٌ واحدة <style id="pn-edits"> بمحدِّداتٍ وقيمٍ !important، تحمل حالتها
        في تعليق pn-edits:{json} فتُقرأ وتُعدَّل وتُعاد كتابتها.
   ============================================================================ */
export const EDITS_RE = /<style\b[^>]*\bid=["']pn-edits["'][^>]*>([\s\S]*?)<\/style\s*>/i;
const STATE_RE = /\/\*pn-edits:([\s\S]*?)\*\//;
export const PROPS = ['color', 'background-color', 'font-size', 'font-weight', 'text-align', 'border-radius', 'display'];

export function readEdits(html) {
  const m = EDITS_RE.exec(String(html || ''));
  if (!m) return {};
  const s = STATE_RE.exec(m[1]);
  try { const j = JSON.parse(s ? s[1] : '{}'); return j && typeof j === 'object' ? j : {}; } catch { return {}; }
}
const safeVal = (p, v) => {
  v = String(v == null ? '' : v).trim();
  if (!v) return '';
  if (/[;{}<>\\]|\/\*/.test(v) || v.length > 60) return '';
  if (p === 'display') return v === 'none' ? 'none' : '';
  return v;
};
const safeSel = (s) => (typeof s === 'string' && s.length < 400 && !/[{}<;]|\/\*|\*\//.test(s) ? s : '');
export function cssOf(state) {
  return Object.entries(state || {}).map(([sel, props]) => {
    const s = safeSel(sel); if (!s) return '';
    const decl = Object.entries(props || {}).filter(([p]) => PROPS.includes(p)).map(([p, v]) => [p, safeVal(p, v)]).filter(([, v]) => v).map(([p, v]) => `${p}:${v} !important`).join(';');
    return decl ? `${s}{${decl}}` : '';
  }).filter(Boolean).join('\n');
}
/* يكتب الكتلة (أو يحذفها إن فرغت) — في آخر <head> كي تأتي بعد أنماط التطبيق و#pn-style */
export function writeEdits(html, state) {
  const clean = Object.fromEntries(Object.entries(state || {}).map(([k, v]) => [k, Object.fromEntries(Object.entries(v || {}).filter(([p, x]) => PROPS.includes(p) && safeVal(p, x)))]).filter(([k, v]) => safeSel(k) && Object.keys(v).length));
  let h = String(html || '').replace(EDITS_RE, '');
  if (!Object.keys(clean).length) return h;
  const tag = `<style id="pn-edits">/*pn-edits:${JSON.stringify(clean).replace(/\*\//g, '* /')}*/\n${cssOf(clean)}</style>`;
  if (/<\/head>/i.test(h)) return h.replace(/<\/head>/i, () => tag + '</head>');
  if (/<body[^>]*>/i.test(h)) return h.replace(/<body[^>]*>/i, (m) => m + tag);
  return tag + h;
}

/* ---------- الاستبدالُ في المصدر ---------- */
const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escJs = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '\\"').replace(/`/g, '\\`').replace(/\$\{/g, '\\${').replace(/\r?\n/g, '\\n');
const PROTECT = /<script\b[^>]*\bid=["']pn-design["'][\s\S]*?<\/script\s*>|<style\b[^>]*\bid=["']pn-(?:edits|style)["'][\s\S]*?<\/style\s*>/gi;
/* مواقعُ needle في نصٍّ، مع تجاهل الكتل المحميّة */
/* النصُّ في الصفحة مطويُّ المسافات؛ في المصدر قد يمتدّ على أسطر ⇒ أيُّ فراغٍ يطابق أيَّ فراغ */
function spots(text, needle) {
  const out = []; if (!needle) return out;
  const guard = []; for (const m of text.matchAll(PROTECT)) guard.push([m.index, m.index + m[0].length]);
  const re = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'g');
  for (const m of text.matchAll(re)) if (!guard.some(([a, b]) => m.index >= a && m.index < b)) out.push({ i: m.index, len: m[0].length });
  return out;
}
/* هل الموضع داخل سكربت (ملفّ .js أو <script>)؟ ⇒ يُهرَّب النصُّ الجديد لـJS */
function inScript(text, i, isJs) {
  if (isJs) return true;
  const open = text.lastIndexOf('<script', i), close = text.lastIndexOf('</script', i);
  return open > close;
}
/* sources: { name: text } — يعيد { sources } جديدة أو { error } */
export function replaceIn(sources, olds, value, { idx = 0, n = 1, attr = null } = {}) {
  const names = Object.keys(sources).filter((k) => typeof sources[k] === 'string' && /(^|\.)(html?|m?js|css)$|^index$/i.test(k));
  for (const old of olds.filter(Boolean)) {
    const needle = attr ? null : old;
    const all = [];
    for (const k of names) {
      const t = sources[k];
      if (attr) {
        const re = new RegExp(`\\b${attr}\\s*=\\s*(["'])${old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`, 'g');
        for (const m of t.matchAll(re)) all.push({ k, i: m.index + m[0].indexOf(old), len: old.length });
      } else for (const x of spots(t, needle)) all.push({ k, ...x });
    }
    if (!all.length) continue;
    /* نصٌّ قصير يطابق أجزاءَ كلمات ⇒ نفضّل ما يملأ عقدةً نصّيّةً كاملة (>…<) */
    if (!attr && all.length > 1) {
      const whole = all.filter(({ k, i, len }) => /(^|>)\s*$/.test(sources[k].slice(Math.max(0, i - 40), i)) && /^\s*(<|$)/.test(sources[k].slice(i + len, i + len + 40)));
      if (whole.length) { all.length = 0; all.push(...whole); }
    }
    let pick = null;
    if (all.length === 1) pick = all[0];
    else if (all.length === n && idx < n) pick = all[idx];   // ترتيبُ المصدر = ترتيبُ الصفحة (محتوى ثابت)
    if (!pick) return { error: 'repeat' };
    const t = sources[pick.k], js = inScript(t, pick.i, /\.m?js$/i.test(pick.k));
    const v = attr ? String(value).replace(/"/g, '%22').replace(/'/g, '%27') : js ? escJs(value) : escHtml(value);
    return { sources: { ...sources, [pick.k]: t.slice(0, pick.i) + v + t.slice(pick.i + pick.len) } };
  }
  return { error: 'missing' };
}

/* ---------- ألوانٌ وقيم ---------- */
export function toHex(c) {
  const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/i.exec(String(c || ''));
  if (!m) return /^#[0-9a-f]{6}$/i.test(c) ? c : '';
  if (m[4] != null && +m[4] === 0) return '';
  return '#' + [m[1], m[2], m[3]].map((x) => (+x).toString(16).padStart(2, '0')).join('');
}
/* ألوانُ التطبيق نفسه من :root — كي يبقى التعديلُ ضمن هويّته */
export function appColors(html) {
  const out = [], seen = new Set();
  const root = /:root(?::root)?\s*\{([^}]*)\}/gi;
  const NAMES = { accent: 'التمييز', primary: 'الأساسيّ', brand: 'الهويّة', 'accent-2': 'تمييزٌ ثانٍ', secondary: 'ثانويّ', text: 'النصّ', 'text-2': 'نصٌّ ثانويّ', muted: 'باهت', bg: 'الخلفيّة', surface: 'السطح', 'surface-2': 'سطحٌ ثانٍ', 'accent-soft': 'تمييزٌ خفيف', line: 'الحدود', success: 'نجاح', danger: 'خطأ', warning: 'تحذير' };
  const found = {};
  for (const m of String(html || '').matchAll(root)) for (const v of m[1].matchAll(/--([\w-]+)\s*:\s*(#[0-9a-f]{6}|#[0-9a-f]{3})\b/gi)) {
    if (!(v[1] in found)) found[v[1]] = v[2].length === 4 ? '#' + v[2].slice(1).split('').map((c) => c + c).join('') : v[2].toLowerCase();
  }
  /* بترتيب الأهمّيّة، ومن غير ألوانٍ متقاربةٍ لا تُميَّز بالعين */
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const near = (a, b) => { const x = rgb(a), y = rgb(b); return Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]) < 40; };
  for (const k of Object.keys(NAMES)) {
    const hex = found[k];
    if (!hex || out.length >= 9 || [...seen].some((s) => near(s, hex))) continue;
    seen.add(hex); out.push({ name: NAMES[k], v: `var(--${k})`, hex });
  }
  return out;
}
