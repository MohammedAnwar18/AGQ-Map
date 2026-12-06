/* ============================================================================
   «المظهر» — تخصيصُ مظهر التطبيق المولَّد ضمن ضوابط، بلا توكنز
   ----------------------------------------------------------------------------
   لا نعيد كتابة كود التطبيق: نضيف كتلةَ تجاوزٍ واحدة <style id="pn-style">
   في آخر <head> تعيد تعريف متغيّرات CSS التي بنى التطبيقُ عليها نفسه
   (طقم PalNovaa: --pn-accent/--pn-radius/--pn-font + data-theme، أو ما عرّفه
   التطبيقُ في :root). :root:root أقوى من :root و[data-theme] فتفوز دائماً.
   حالةُ المحرّر محفوظةٌ داخل الكتلة نفسها (تعليق JSON)، فتُستعاد عند العودة،
   و«استعادة الأصل» تحذف الكتلة فيعود التطبيق كما وُلد حرفيّاً.

   الضوابط: لوحةُ ألوانٍ منتقاة + منتقٍ حرّ، خطوطٌ عربيّةٌ منتقاة فقط، حوافّ
   ‎0–24px، حجمُ نصٍّ ‎90–115٪، ولونُ النصّ على التمييز يُحسب تلقائياً؛ ولا
   حفظَ إن نزل تباينُ النصّ على الخلفيّة عن WCAG AA (‏4.5:1).
   ============================================================================ */
import { useEffect, useMemo, useState } from 'react';

const ACCENTS = ['#0f766e', '#2563eb', '#7c3aed', '#db2777', '#dc2626', '#E07B39', '#ca8a04', '#16a34a', '#0891b2', '#334155'];
const FONTS = [
  { id: '', n: 'خطّ التطبيق الأصليّ' },
  { id: 'IBM Plex Sans Arabic', n: 'IBM Plex عربي', w: '400;500;600;700' },
  { id: 'Tajawal', n: 'تجوّل', w: '400;500;700;800' },
  { id: 'Cairo', n: 'القاهرة', w: '400;500;600;700' },
  { id: 'Almarai', n: 'المراعي', w: '400;700;800' },
  { id: 'Noto Kufi Arabic', n: 'نوتو كوفي', w: '400;500;600;700' },
  { id: 'Readex Pro', n: 'ريدكس', w: '400;500;600;700' },
  { id: 'Noto Naskh Arabic', n: 'نسخ (رسميّ)', w: '400;500;600;700' },
];
const FALLBACK = '"Segoe UI", Tahoma, system-ui, sans-serif';
const AI_CHIPS = ['ألوانٌ أهدأ وأكثر احترافيّة', 'مظهرٌ داكنٌ أنيق', 'خطٌّ أكبر وأوضح للقراءة', 'زوايا أنعم وظلالٌ خفيفة', 'هويّةٌ حكوميّةٌ رسميّة'];
const EMPTY = { accent: null, font: '', radius: null, scale: 1, theme: '', colors: {} };

/* ـــ ألوان ـــ */
function toRgb(c) {
  c = String(c || '').trim().toLowerCase();
  let m = /^#([0-9a-f]{3,8})$/.exec(c);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = h.split('').map((x) => x + x).join('');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(c);
  if (m) return [+m[1], +m[2], +m[3]].map((x) => Math.max(0, Math.min(255, Math.round(x))));
  m = /^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/.exec(c);
  if (m) return hslToRgb(+m[1], +m[2] / 100, +m[3] / 100);
  return null;
}
function hslToRgb(h, s, l) {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map((x) => Math.round(x * 255));
}
function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
const hex = (rgb) => '#' + rgb.map((x) => x.toString(16).padStart(2, '0')).join('');
const toHex = (c) => { const r = toRgb(c); return r ? hex(r) : null; };
function lum(rgb) {
  const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const x = toRgb(a), y = toRgb(b);
  if (!x || !y) return 21;
  const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}
const onColor = (c) => (contrast(c, '#ffffff') >= contrast(c, '#0b1210') ? '#ffffff' : '#0b1210');
/* يحرّك الإضاءة خطوةً خطوة حتّى يبلغ التباينُ المطلوب مع لونٍ ثابت — أقلُّ تغييرٍ ممكن */
function nudge(color, against, target) {
  const rgb = toRgb(color); if (!rgb) return color;
  const [h, s, l0] = rgbToHsl(rgb);
  const dir = lum(toRgb(against) || [255, 255, 255]) > 0.4 ? -1 : 1;
  for (let i = 1; i <= 50; i++) {
    const c = hex(hslToRgb(h, s, Math.max(0, Math.min(1, l0 + dir * i * 0.02))));
    if (contrast(c, against) >= target) return c;
  }
  return dir < 0 ? '#111111' : '#f5f5f5';
}

/* ـــ قراءة التطبيق ـــ */
const STYLE_RE = /<style[^>]*\bid=["']pn-style["'][^>]*>[\s\S]*?<\/style>\s*/gi;
const FONT_RE = /<link[^>]*\bid=["']pn-style-font["'][^>]*>\s*/gi;
const ROLE = [
  [/accent|primary|brand|main|tint/, 'accent', 'لون التمييز'],
  [/muted|secondary|subtle|dim|soft-?text|text-?2/, 'muted', 'النصّ الثانويّ'],
  [/(^|-)(text|ink|fg|foreground|color-?text)(-|$)/, 'text', 'النصّ'],
  [/surface|card|panel|elev|raised|bg-?2|paper/, 'surface', 'الأسطح والبطاقات'],
  [/(^|-)(bg|background|base|canvas|page)(-|$)/, 'bg', 'الخلفيّة'],
  [/border|line|stroke|divider|outline/, 'line', 'الحدود'],
];

export function readStyle(html) {
  const src = String(html || '');
  const kit = /pn-ui-1\.0\.css/.test(src);
  let saved = null;
  const sm = /<style[^>]*\bid=["']pn-style["'][^>]*>\s*\/\*pn-style:([\s\S]*?)\*\//i.exec(src);
  if (sm) { try { saved = JSON.parse(sm[1]); } catch { saved = null; } }
  const clean = src.replace(STYLE_RE, '');
  const tag = /<html\b[^>]*>/i.exec(clean)?.[0] || '';
  const curTheme = /\bdata-theme=["']?([\w-]+)/i.exec(tag)?.[1] || '';

  const vars = new Map();
  let radiusNow = kit ? 10 : null, accentNow = kit ? '#0f766e' : null;
  for (const blk of clean.matchAll(/:root\s*(?:,[^{}]*)?\{([^{}]*)\}/g)) {
    for (const d of blk[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) {
      const name = d[1].trim(), val = d[2].trim();
      // ما اختاره التطبيقُ نفسُه لمتغيّرات الطقم هو «الحاليّ» المعروض (لا افتراضيُّ الطقم)
      if (kit && name === '--pn-accent' && toHex(val)) accentNow = toHex(val);
      if (kit && name === '--pn-radius' && Number.isFinite(parseFloat(val))) radiusNow = parseFloat(val);
      if (name.startsWith('--pn-') || vars.has(name)) continue;
      vars.set(name, val);
    }
  }
  const colorVars = [], accentVars = [], fontVars = [], radiusVars = [];
  for (const [name, val] of vars) {
    const low = name.slice(2).toLowerCase();
    if (/font|family|typeface/.test(low) && !/size|weight|-sz/.test(low) && /[a-z"']/i.test(val) && !/^\d/.test(val)) { fontVars.push(name); continue; }
    if (/radius|rounded|corner/.test(low)) { const px = parseFloat(val); if (Number.isFinite(px) && /px|^\d/.test(val)) { radiusVars.push(name); if (radiusNow == null) radiusNow = px; } continue; }
    const h = toHex(val); if (!h) continue;
    const r = ROLE.find(([re]) => re.test(low));
    if (r && r[1] === 'accent') { if (!/soft|light|dim|bg|hover|weak|alpha|2$/.test(low)) { accentVars.push(name); if (!accentNow) accentNow = h; } continue; }
    if (colorVars.length < 8) colorVars.push({ name, value: h, role: r ? r[1] : 'other', label: r ? r[2] : name.slice(2) });
  }
  // كلُّ دورٍ مرّةً واحدة باسمه، والتكرارُ يحمل اسمَ متغيّره (لا «الخلفيّة» مرّتين)
  const seen = new Set();
  colorVars.forEach((c) => { if (c.role === 'other' || seen.has(c.role)) c.label = c.name.slice(2); else seen.add(c.role); });
  const darkable = kit || /\[data-theme=["']?dark/i.test(clean);
  return {
    kit, saved, colorVars, accentVars, fontVars, radiusVars, darkable,
    accentNow: accentNow || '#E07B39', radiusNow: radiusNow ?? 10,
    origTheme: saved && typeof saved.origTheme === 'string' ? saved.origTheme : curTheme,
    supported: kit || accentVars.length + fontVars.length + radiusVars.length + colorVars.length > 0,
  };
}

const fontHref = (id) => {
  const f = FONTS.find((x) => x.id === id);
  return f && f.id ? `https://fonts.googleapis.com/css2?family=${encodeURIComponent(f.id).replace(/%20/g, '+')}:wght@${f.w}&display=swap` : '';
};
const isEmpty = (st) => !st.accent && !st.font && st.radius == null && (st.scale || 1) === 1 && !st.theme && !Object.keys(st.colors || {}).length;

export function buildCss(st, meta) {
  const decl = [];
  if (st.accent) {
    const a = st.accent;
    if (meta.kit) decl.push(`--pn-accent:${a}`, `--pn-on-accent:${onColor(a)}`, `--pn-accent-soft:color-mix(in srgb, ${a} 18%, var(--pn-surface, #fff))`);
    meta.accentVars.forEach((v) => decl.push(`${v}:${a}`));
  }
  const fam = st.font ? `"${st.font}", ${FALLBACK}` : '';
  if (fam) { if (meta.kit) decl.push(`--pn-font:${fam}`); meta.fontVars.forEach((v) => decl.push(`${v}:${fam}`)); }
  if (st.radius != null) { if (meta.kit) decl.push(`--pn-radius:${st.radius}px`); meta.radiusVars.forEach((v) => decl.push(`${v}:${st.radius}px`)); }
  for (const [k, v] of Object.entries(st.colors || {})) if (meta.colorVars.some((c) => c.name === k) && toHex(v)) decl.push(`${k}:${toHex(v)}`);
  const json = JSON.stringify({ ...st, origTheme: meta.origTheme }).replace(/\*\//g, '* /');
  let css = `/*pn-style:${json}*/\n`;
  if (decl.length) css += `:root:root{${decl.join(';')}}\n`;
  if (fam) css += `body,body button,body input,body select,body textarea{font-family:${fam}}\n`;
  const sc = st.scale || 1;
  if (sc !== 1) css += `html{font-size:${Math.round(sc * 100)}%}\n` + (meta.kit ? `.pn-app{font-size:${(14 * sc).toFixed(1)}px}\n` : '');
  return css;
}
const effTheme = (st, meta) => st.theme || meta.origTheme || '';

function setThemeAttr(h, theme) {
  return h.replace(/<html\b[^>]*>/i, (tag) => {
    const t = tag.replace(/\s+data-theme=(["'])[^"']*\1|\s+data-theme=[\w-]+/i, '');
    return theme ? t.replace(/<html\b/i, `<html data-theme="${theme}"`) : t;
  });
}

/* يكتب التخصيص في المستند (أو يزيله كليّاً إن عاد كلُّ شيءٍ للأصل) */
export function applyStyle(html, st, meta) {
  let h = String(html || '').replace(STYLE_RE, '').replace(FONT_RE, '');
  if (meta.darkable) h = setThemeAttr(h, effTheme(st, meta));
  if (isEmpty(st)) return h;
  const href = fontHref(st.font);
  const block = (href ? `<link id="pn-style-font" rel="stylesheet" href="${href}">\n` : '') + `<style id="pn-style">\n${buildCss(st, meta)}</style>\n`;
  if (/<\/head>/i.test(h)) return h.replace(/<\/head>/i, block + '</head>');
  if (/<body[^>]*>/i.test(h)) return h.replace(/<body[^>]*>/i, (b) => block + b);
  return block + h;
}

/* ـــ الواجهة ـــ */
export default function StyleStudio({ html, readOnly, busy, onPreview, onSave, onAi, onClose }) {
  const meta = useMemo(() => readStyle(html), [html]);
  const initial = useMemo(() => ({ ...EMPTY, ...(meta.saved || {}), colors: { ...((meta.saved && meta.saved.colors) || {}) } }), [meta]);
  const [st, setSt] = useState(initial);
  const [mode, setMode] = useState(meta.supported ? 'manual' : 'ai');
  const [ask, setAsk] = useState('');
  useEffect(() => { setSt(initial); }, [initial]);
  // بطاقاتُ الخطوط تُعرض بخطوطها الحقيقيّة — طلبٌ واحدٌ صغير لحروف العيّنة فقط (text=)
  useEffect(() => {
    if (document.getElementById('pn-sty-fonts')) return;
    const fam = FONTS.filter((f) => f.id).map((f) => 'family=' + encodeURIComponent(f.id).replace(/%20/g, '+')).join('&');
    const l = document.createElement('link');
    l.id = 'pn-sty-fonts'; l.rel = 'stylesheet';
    l.href = `https://fonts.googleapis.com/css2?${fam}&text=${encodeURIComponent('أبجد هوز')}&display=swap`;
    document.head.appendChild(l);
  }, []);

  const set = (patch) => setSt((s) => ({ ...s, ...patch }));
  const setColor = (k, v) => setSt((s) => ({ ...s, colors: { ...s.colors, [k]: v } }));

  // معاينةٌ حيّة بلا إعادة تحميل: الإطار يستبدل كتلة التجاوز فقط
  useEffect(() => {
    onPreview && onPreview({ css: buildCss(st, meta), font: fontHref(st.font), theme: meta.darkable ? effTheme(st, meta) : null });
  }, [st, meta]); // eslint-disable-line react-hooks/exhaustive-deps

  const accent = st.accent || meta.accentNow;
  const colorOf = (c) => st.colors[c.name] || c.value;
  const bg = meta.colorVars.find((c) => c.role === 'bg') || meta.colorVars.find((c) => c.role === 'surface');
  const txt = meta.colorVars.find((c) => c.role === 'text');
  const ratio = bg && txt ? contrast(colorOf(txt), colorOf(bg)) : null;
  const badText = ratio != null && ratio < 4.5;
  const accentWeak = !meta.kit && st.accent && contrast(st.accent, '#ffffff') < 3;
  const changed = JSON.stringify(st) !== JSON.stringify(initial);

  const fixText = () => setColor(txt.name, nudge(colorOf(txt), colorOf(bg), 4.6));

  return (
    <aside className="sty" dir="rtl" aria-label="تخصيص المظهر">
      <header className="sty-head">
        <div><b>المظهر</b><span>غيّر الألوان والخطّ دون المساس بوظائف التطبيق</span></div>
        <button className="icon-btn" title="إغلاق" onClick={onClose}>✕</button>
      </header>
      <div className="sty-modes" role="tablist">
        <button className={mode === 'manual' ? 'on' : ''} onClick={() => setMode('manual')}>يدويّ · فوريّ</button>
        <button className={mode === 'ai' ? 'on' : ''} onClick={() => setMode('ai')}>بالذكاء الاصطناعيّ</button>
      </div>

      {readOnly && <div className="sty-note">العرضُ الإداريّ للقراءة فقط — جرّب الألوان، لكن لا يُحفظ شيء.</div>}

      {mode === 'manual' && (
        <div className="sty-body">
          {!meta.supported && <div className="sty-note">هذا التطبيق لم يعرّف متغيّرات ألوان يمكن ضبطها بأمان. الخطّ وحجم النصّ يعملان؛ ولتغيير الألوان استعمل وضع «بالذكاء الاصطناعيّ».</div>}

          {(meta.kit || meta.accentVars.length > 0) && (
            <section>
              <h4>لون التمييز <small>الأزرار والروابط والعناصر النشطة</small></h4>
              <div className="sty-sw">
                {ACCENTS.map((c) => (
                  <button key={c} className={accent.toLowerCase() === c.toLowerCase() ? 'on' : ''} style={{ background: c }} title={c} onClick={() => set({ accent: c })} />
                ))}
                <label className={`sty-pick ${ACCENTS.some((c) => c.toLowerCase() === accent.toLowerCase()) ? '' : 'on'}`} title={`لونٌ مخصّص — ${accent}`}>
                  <input type="color" value={toHex(accent) || '#000000'} onChange={(e) => set({ accent: e.target.value })} />
                  <span>+</span>
                </label>
              </div>
              {accentWeak && (
                <div className="sty-warn">النصّ الأبيض على هذا اللون ضعيف القراءة.
                  <button onClick={() => set({ accent: nudge(st.accent, '#ffffff', 3.2) })}>اضبط الدرجة</button></div>
              )}
            </section>
          )}

          {meta.darkable && (
            <section>
              <h4>الوضع</h4>
              <div className="sty-seg">
                {[['', 'الأصليّ'], ['light', 'فاتح'], ['dark', 'داكن']].map(([v, n]) => (
                  <button key={v || 'o'} className={st.theme === v ? 'on' : ''} onClick={() => set({ theme: v })}>{n}</button>
                ))}
              </div>
            </section>
          )}

          <section>
            <h4>الخطّ</h4>
            <div className="sty-fonts">
              {FONTS.map((f) => (
                <button key={f.id || 'orig'} className={st.font === f.id ? 'on' : ''} onClick={() => set({ font: f.id })}
                  style={f.id ? { fontFamily: `"${f.id}", ${FALLBACK}` } : undefined}>
                  <span>{f.n}</span><i>أبجد هوز</i>
                </button>
              ))}
            </div>
          </section>

          <section>
            <h4>حجم النصّ <small>{Math.round((st.scale || 1) * 100)}٪</small></h4>
            <input className="sty-range" type="range" min="0.9" max="1.15" step="0.05" value={st.scale || 1} onChange={(e) => set({ scale: Number(e.target.value) })} />
          </section>

          {(meta.kit || meta.radiusVars.length > 0) && (
            <section>
              <h4>استدارة الحوافّ <small>{st.radius ?? meta.radiusNow}px</small></h4>
              <input className="sty-range" type="range" min="0" max="24" step="1" value={st.radius ?? meta.radiusNow} onChange={(e) => set({ radius: Number(e.target.value) })} />
            </section>
          )}

          {!meta.kit && meta.colorVars.length > 0 && (
            <section>
              <h4>ألوان الواجهة</h4>
              <div className="sty-colors">
                {meta.colorVars.map((c) => (
                  <label key={c.name} className="sty-color">
                    <input type="color" value={colorOf(c)} onChange={(e) => setColor(c.name, e.target.value)} />
                    <span>{c.label}</span><code>{colorOf(c)}</code>
                  </label>
                ))}
              </div>
              {ratio != null && (
                <div className={`sty-contrast ${badText ? 'bad' : ''}`}>
                  تباينُ النصّ على الخلفيّة: <b>{ratio.toFixed(1)}:1</b> {badText ? '— أقلّ من الحدّ المقروء (4.5:1)' : '✓ مقروء'}
                  {badText && <button onClick={fixText}>أصلح التباين</button>}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {mode === 'ai' && (
        <div className="sty-body">
          <section>
            <h4>صِف المظهر الذي تريده</h4>
            <textarea className="sty-ask" rows={4} value={ask} onChange={(e) => setAsk(e.target.value)}
              placeholder="مثلاً: اجعل الألوان زرقاء رسميّة، والعناوين أعرض، والبطاقات بظلٍّ خفيف" />
            <div className="sty-chips">
              {AI_CHIPS.map((c) => <button key={c} onClick={() => setAsk(c)}>{c}</button>)}
            </div>
            <p className="sty-hint">يغيّر الذكاءُ المظهرَ فقط (ألوان، خطوط، مسافات، حوافّ، ظلال) ولا يلمس الوظائف أو البيانات. يُحتسب من رصيد البناء كأيّ تعديل.</p>
          </section>
        </div>
      )}

      <footer className="sty-foot">
        {mode === 'manual' ? (<>
          <button className="btn" disabled={readOnly || busy || isEmpty(st) && !meta.saved} onClick={() => setSt({ ...EMPTY, colors: {} })} title="إزالة كلّ تخصيصٍ يدويّ">استعادة الأصل</button>
          <button className="btn primary" disabled={readOnly || busy || !changed || badText} onClick={() => onSave(applyStyle(html, st, meta))}
            title={badText ? 'أصلح التباين أوّلاً' : ''}>حفظ ونشر</button>
        </>) : (
          <button className="btn primary" disabled={readOnly || busy || !ask.trim()} onClick={() => onAi(ask.trim())}>طبّق بالذكاء الاصطناعيّ</button>
        )}
      </footer>
    </aside>
  );
}
