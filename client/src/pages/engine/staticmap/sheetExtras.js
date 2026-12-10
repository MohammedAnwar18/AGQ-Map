/* ما تحتاجه خرائطُ البلديّات فوق الورقة: ترويسةُ الجهة، لوحةُ المؤشّرات، وخاناتُ الاعتماد
   + طوابعُ التصميم. كلُّها تُرسم بالمليمتر بنفس الدالّة في المعاينة والتصدير. */
import { MM_PER_PT, font, setText, wrapLines, isDarkColor } from './carto';

const alpha = (hex, a) => (/^#[0-9a-f]{6}$/i.test(hex || '') ? hex + Math.round(a * 255).toString(16).padStart(2, '0') : hex);
const rr = (ctx, x, y, w, h, r) => { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); };
const isRtl = (spec) => spec.lang === 'ar';

/* ---------- الشعار ---------- */
const logos = new Map();
export function ensureLogo(spec) {
  const src = spec?.brand?.logo;
  if (!src) return Promise.resolve(null);
  if (!logos.has(src)) logos.set(src, new Promise((ok) => { const i = new Image(); i.onload = () => { i.__ok = true; logos.set(src + '#', i); ok(i); }; i.onerror = () => ok(null); i.src = src; }));
  return logos.get(src);
}
const logoOf = (spec) => logos.get((spec.brand?.logo || '') + '#') || null;

/* ---------- ترويسةُ الجهة ---------- */
export const hasBrand = (spec) => !!(spec.brand && (spec.brand.org || spec.brand.logo));
export const brandHeight = (spec, L) => (hasBrand(spec) ? 15 * L.k : 0);
export function drawBrand(ctx, spec, box, k) {
  const b = spec.brand, rtl = isRtl(spec), img = logoOf(spec), body = spec.style.bodyFont || 'Cairo', h = box.h;
  let used = 0;
  if (img) {
    const s = Math.min(h / img.height, (box.w * 0.34) / img.width), w = img.width * s, hh = img.height * s;
    ctx.drawImage(img, rtl ? box.x + box.w - w : box.x, box.y + (h - hh) / 2, w, hh);
    used = w + 2.5 * k;
  }
  setText(ctx, spec);
  const ax = rtl ? box.x + box.w - used : box.x + used, w = box.w - used;
  let fs = 10.5 * MM_PER_PT * Math.max(0.85, k);
  ctx.font = font(800, fs, body);
  let lines = wrapLines(ctx, b.org || '', w).slice(0, 2);
  if (lines.length > 1) { fs *= 0.86; ctx.font = font(800, fs, body); lines = wrapLines(ctx, b.org, w).slice(0, 2); }
  const sub = (b.dept || '').slice(0, 80), sf = fs * 0.68, total = lines.length * fs * 1.25 + (sub ? sf * 1.35 : 0);
  let y = box.y + (h - total) / 2 + fs;
  ctx.fillStyle = spec.style.ink || '#111';
  for (const ln of lines) { ctx.fillText(ln, ax, y, w); y += fs * 1.25; }
  if (sub) { ctx.font = font(500, sf, body); ctx.fillStyle = spec.style.ink2 || '#374151'; ctx.fillText(sub, ax, y - fs * 0.15, w); }
}

/* ---------- خاناتُ الاعتماد ---------- */
export const approvalHeight = (spec, L) => (spec.brand?.approval?.length ? 13 * L.k : 0);
export function drawApproval(ctx, spec, box, k) {
  const R = spec.brand.approval.slice(0, 4), w = box.w / R.length, rtl = isRtl(spec), body = spec.style.bodyFont || 'Cairo', ink = spec.style.ink || '#111';
  const fs = 6 * MM_PER_PT * Math.max(0.85, k);
  ctx.save();
  ctx.strokeStyle = alpha(ink, 0.55); ctx.lineWidth = 0.18 * k; ctx.textAlign = 'center'; ctx.direction = rtl ? 'rtl' : 'ltr';
  R.forEach((role, i) => {
    const x = rtl ? box.x + box.w - (i + 1) * w : box.x + i * w;
    ctx.strokeRect(x, box.y, w, box.h);
    ctx.fillStyle = alpha(ink, 0.07); ctx.fillRect(x, box.y, w, fs * 1.7);
    ctx.fillStyle = ink; ctx.font = font(700, fs, body); ctx.fillText(role, x + w / 2, box.y + fs * 1.2, w - 1.5 * k);
  });
  ctx.restore();
}

/* ---------- لوحةُ المؤشّرات ---------- */
export const hasInsights = (spec) => !!(spec.insights?.on && (spec.insights.kpis?.length || spec.insights.bars?.length || spec.insights.note));
function plan(ctx, spec, w, k, s) {
  const I = spec.insights, body = spec.style.bodyFont || 'Cairo', u = MM_PER_PT * Math.max(0.85, k) * s;
  const f = { title: 11 * u, val: 15 * u, lab: 6.6 * u, bar: 7 * u, note: 7.2 * u };
  const kp = (I.kpis || []).slice(0, 4), bars = (I.bars || []).slice(0, 8), gap = 1.6 * k * s, cols = kp.length === 1 || w < 34 * k ? 1 : 2, tw = (w - gap * (cols - 1)) / cols, pad = 1.6 * k * s;
  ctx.font = font(600, f.lab, body);
  const labs = kp.map((x) => wrapLines(ctx, x.label, tw - 2 * pad).slice(0, 3));
  const rowsH = []; for (let i = 0; i < kp.length; i += cols) rowsH.push(Math.max(...labs.slice(i, i + cols).map((l) => pad * 2 + f.val * 1.15 + l.length * f.lab * 1.4)));
  ctx.font = font(500, f.note, body);
  const note = I.note ? wrapLines(ctx, I.note, w).slice(0, 6) : [], barH = f.bar * 2.35;
  const h = f.title * 1.7 + rowsH.reduce((a, b) => a + b + gap, 0) + (bars.length ? bars.length * barH + gap : 0) + (note.length ? note.length * f.note * 1.5 + gap : 0);
  return { f, kp, bars, gap, cols, tw, pad, labs, rowsH, note, barH, h, body };
}
export function insightsHeight(ctx, spec, w, k) { return hasInsights(spec) ? plan(ctx, spec, w, k, 1).h : 0; }
export function drawInsights(ctx, spec, box, k) {
  if (!hasInsights(spec) || box.h < 8 * k) return box.y;
  let s = 1, P = plan(ctx, spec, box.w, k, s);
  while (P.h > box.h && s > 0.62) { s -= 0.06; P = plan(ctx, spec, box.w, k, s); }
  if (P.h > box.h) { P.note = []; P.bars = P.bars.slice(0, Math.max(0, Math.floor((box.h - P.f.title * 1.7 - P.rowsH.reduce((a, b) => a + b + P.gap, 0)) / P.barH))); }
  const rtl = isRtl(spec), ink = spec.style.ink || '#111', ink2 = spec.style.ink2 || '#374151', accent = spec.style.accent || '#E07B39', dark = isDarkColor(spec.style.paper || '#ffffff');
  const { f, gap, cols, tw, pad, body } = P, ax = rtl ? box.x + box.w : box.x;
  ctx.save();
  setText(ctx, spec);
  let y = box.y + f.title;
  ctx.font = font(800, f.title, body); ctx.fillStyle = ink; ctx.fillText(spec.insights.title || (rtl ? 'نتائج التحليل' : 'Findings'), ax, y, box.w);
  y = box.y + f.title * 1.7;
  P.kp.forEach((x, i) => {
    const c = i % cols, r = Math.floor(i / cols), h = P.rowsH[r], ty = y + P.rowsH.slice(0, r).reduce((a, b) => a + b + gap, 0);
    const lone = cols === 2 && i === P.kp.length - 1 && c === 0, w = lone ? box.w : tw, tx = rtl ? box.x + box.w - w - c * (tw + gap) : box.x + c * (tw + gap);
    rr(ctx, tx, ty, w, h, 1.2 * k); ctx.fillStyle = dark ? 'rgba(255,255,255,.07)' : alpha(accent, 0.09); ctx.fill();
    ctx.fillStyle = accent; ctx.fillRect(rtl ? tx + w - 0.7 * k : tx, ty, 0.7 * k, h);
    const px = rtl ? tx + w - pad - 0.5 * k : tx + pad + 0.5 * k;
    ctx.font = font(800, f.val, body); ctx.fillStyle = ink; ctx.fillText(x.value, px, ty + pad + f.val * 0.85, w - 2 * pad);
    ctx.font = font(600, f.lab, body); ctx.fillStyle = ink2;
    P.labs[i].forEach((ln, j) => ctx.fillText(ln, px, ty + pad + f.val * 1.15 + f.lab * (1 + j * 1.4)));
  });
  y += P.rowsH.reduce((a, b) => a + b + gap, 0);
  for (const b of P.bars) {
    ctx.font = font(600, f.bar, body); setText(ctx, spec);
    ctx.fillStyle = ink2; ctx.fillText(b.label, ax, y + f.bar, box.w * 0.6);
    ctx.textAlign = rtl ? 'left' : 'right'; ctx.font = font(800, f.bar, body); ctx.fillStyle = ink; ctx.fillText(b.text, rtl ? box.x : box.x + box.w, y + f.bar, box.w * 0.4);
    const by = y + f.bar * 1.35, bh = f.bar * 0.48, bw = (box.w * Math.max(0.8, b.pct)) / 100;
    rr(ctx, box.x, by, box.w, bh, bh / 2); ctx.fillStyle = alpha(ink, 0.1); ctx.fill();
    if (b.pct > 0) { rr(ctx, rtl ? box.x + box.w - bw : box.x, by, bw, bh, bh / 2); ctx.fillStyle = b.color || accent; ctx.fill(); }
    y += P.barH;
  }
  if (P.bars.length) y += gap;
  ctx.font = font(500, f.note, body); ctx.fillStyle = ink2; setText(ctx, spec);
  for (const ln of P.note) { ctx.fillText(ln, ax, y + f.note); y += f.note * 1.5; }
  ctx.restore();
  return y;
}

/* ---------- طوابعُ التصميم ---------- */
export const THEMES = {
  municipal: { ar: 'بلديّ رسميّ', sw: ['#ffffff', '#12324a', '#1f6f8b'], paper: '#ffffff', ink: '#12324a', ink2: '#33506a', accent: '#1f6f8b', bg: '#ffffff', aoi: '#12324a', frame: 'single', font: 'Cairo', north: 'simple' },
  engineering: { ar: 'هندسيّ', sw: ['#ffffff', '#111111', '#c62828'], paper: '#ffffff', ink: '#111111', ink2: '#333333', accent: '#c62828', bg: '#ffffff', aoi: '#111111', frame: 'double', font: 'IBM Plex Sans Arabic', north: 'classic' },
  modern: { ar: 'عصريّ', sw: ['#f4f5f8', '#101828', '#e07b39'], paper: '#f4f5f8', ink: '#101828', ink2: '#475467', accent: '#e07b39', bg: '#ffffff', aoi: '#101828', frame: 'none', font: 'Readex Pro', north: 'simple' },
  nature: { ar: 'أخضر بيئيّ', sw: ['#f7faf3', '#1d3b2a', '#3f8f5b'], paper: '#f7faf3', ink: '#1d3b2a', ink2: '#466251', accent: '#3f8f5b', bg: '#fdfffa', aoi: '#1d3b2a', frame: 'single', font: 'Tajawal', north: 'simple' },
  atlas: { ar: 'أطلس كلاسيكيّ', sw: ['#fbf5e6', '#3b2f22', '#9c5b2e'], paper: '#fbf5e6', ink: '#3b2f22', ink2: '#6b5640', accent: '#9c5b2e', bg: '#fffaf0', aoi: '#3b2f22', frame: 'double', font: 'Amiri', north: 'compass' },
  night: { ar: 'عرضٌ ليليّ', sw: ['#0f1b2d', '#f1f5f9', '#f5b041'], paper: '#0f1b2d', ink: '#f1f5f9', ink2: '#cbd5e1', accent: '#f5b041', bg: '#16263d', aoi: '#f1f5f9', frame: 'none', font: 'Cairo', north: 'simple' },
};
/* d: اسمُ طابعٍ أو ألوانٌ حرّة من الوكيل {paper,ink,ink2,accent,bg,aoi,frame,font,north} */
export function applyDesign(s, d) {
  const t = typeof d === 'string' ? THEMES[d] : d;
  if (!t) return s;
  const hex = (v) => /^#[0-9a-f]{6}$/i.test(v || '');
  const lum = (h) => { const n = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * n[0] + 0.7152 * n[1] + 0.0722 * n[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const st = s.style;
  if (hex(t.paper)) st.paper = t.paper;
  if (hex(t.ink)) { st.ink = t.ink; st.ink2 = hex(t.ink2) ? t.ink2 : t.ink; }
  if (hex(t.accent)) st.accent = t.accent;
  // نصٌّ لا يُقرأ على ورقته لا يُطبع: التباينُ الأدنى 4.5
  const fb = lum(st.paper) > 0.35 ? ['#111827', '#374151'] : ['#f1f5f9', '#cbd5e1'];
  if (ratio(st.ink, st.paper) < 4.5) [st.ink] = fb;
  if (ratio(st.ink2, st.paper) < 4.5) [, st.ink2] = fb;
  if (ratio(st.accent, st.paper) < 1.8) st.accent = lum(st.paper) > 0.35 ? '#1f6f8b' : '#f5b041';
  s.title.color = st.ink; s.title.subColor = st.ink2; s.grid.color = st.ink2; s.grid.color2 = lum(st.paper) > 0.35 ? '#1d4ed8' : '#93c5fd';
  if (hex(t.bg) && s.basemap.kind === 'plain') s.basemap.color = t.bg;
  if (hex(t.aoi)) s.aoi.color = t.aoi;
  const bg = s.basemap.kind === 'plain' ? s.basemap.color : '#222222';
  if (ratio(s.aoi.color, bg) < 2) s.aoi.color = lum(bg) > 0.35 ? '#111827' : '#f1f5f9';
  if (['double', 'single', 'none'].includes(t.frame)) st.frame = t.frame;
  if (['classic', 'compass', 'simple', 'rose'].includes(t.north)) s.furniture.north.style = t.north;
  if (t.font && s.lang === 'ar') { s.title.font = t.font; st.bodyFont = t.font === 'Amiri' ? 'Noto Naskh Arabic' : t.font; }
  return s;
}
