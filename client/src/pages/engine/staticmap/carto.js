/* =====================================================================
   PalNovaa Static Maps — نواةُ الكارتوغرافيا
   كلُّ القياسات بالمليمتر على الورق؛ والرسمُ على Canvas بمقياس (px لكلّ mm).
   نفسُ الدالّة ترسم المعاينة والتصدير ⇒ ما تراه هو ما يُطبع.
   ===================================================================== */

/* ---------- الورق: سلسلتا ISO 216 (A و B)، بالمليمتر عموديّاً ---------- */
import { hasBrand, brandHeight, drawBrand, approvalHeight, drawApproval, hasInsights, insightsHeight, drawInsights } from './sheetExtras';

export const PAPER = {
  A: { A0: [841, 1189], A1: [594, 841], A2: [420, 594], A3: [297, 420], A4: [210, 297], A5: [148, 210] },
  B: { B0: [1000, 1414], B1: [707, 1000], B2: [500, 707], B3: [353, 500], B4: [250, 353], B5: [176, 250] },
};
export const paperMM = (p) => {
  const [w, h] = (PAPER[p.series] || PAPER.A)[p.size] || PAPER.A.A3;
  return p.orientation === 'landscape' ? [h, w] : [w, h];
};

export const MM_PER_PT = 25.4 / 72;
export const CSS_PX_PER_MM = 96 / 25.4;          // حاويةُ الخريطة تُقاس بـ 96dpi ⇒ أحجامُ النصوص على الخريطة اسميّة
const EARTH_C = 40075016.686;                     // محيطُ الأرض عند خطّ الاستواء (م)

/* ---------- الخطوط ---------- */
export const FONTS = [
  { id: 'Cairo', label: 'Cairo', ar: true },
  { id: 'Tajawal', label: 'Tajawal', ar: true },
  { id: 'IBM Plex Sans Arabic', label: 'IBM Plex Arabic', ar: true },
  { id: 'Noto Kufi Arabic', label: 'Noto Kufi', ar: true },
  { id: 'Noto Naskh Arabic', label: 'Noto Naskh', ar: true },
  { id: 'Amiri', label: 'Amiri (أميري)', ar: true },
  { id: 'Almarai', label: 'Almarai', ar: true },
  { id: 'Readex Pro', label: 'Readex Pro', ar: true },
  { id: 'Inter', label: 'Inter', ar: false },
  { id: 'Montserrat', label: 'Montserrat', ar: false },
  { id: 'Roboto Condensed', label: 'Roboto Condensed', ar: false },
  { id: 'Playfair Display', label: 'Playfair Display', ar: false },
  { id: 'Source Serif 4', label: 'Source Serif', ar: false },
];
let fontsLink = null;
export async function ensureFonts(families) {
  if (!fontsLink) {
    const q = FONTS.map((f) => `family=${f.id.replace(/ /g, '+')}:wght@400;500;700;800`).join('&');
    fontsLink = document.createElement('link');
    fontsLink.rel = 'stylesheet';
    fontsLink.href = `https://fonts.googleapis.com/css2?${q}&display=swap`;
    document.head.appendChild(fontsLink);
  }
  const want = [...new Set(families.filter(Boolean))];
  await Promise.all(want.flatMap((f) => [400, 700, 800].map((w) =>
    document.fonts.load(`${w} 24px "${f}"`, 'مرحباAa1').catch(() => null))));
}

/* ---------- المقياس ---------- */
// أمتارٌ على الأرض لكلّ CSS px عند خطّ عرضٍ وزوم (MapLibre: العالم = 512·2^z)
export const metersPerCssPx = (lat, zoom) => (EARTH_C * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);
// مقامُ المقياس الرسميّ 1:N عند المركز (الحاوية بـ 96dpi ⇒ 1mm = 3.7795 px)
export const scaleDenominator = (lat, zoom) => metersPerCssPx(lat, zoom) * CSS_PX_PER_MM * 1000;
export const zoomForScale = (lat, N) => Math.log2((EARTH_C * Math.cos((lat * Math.PI) / 180)) / (512 * (N / 1000 / CSS_PX_PER_MM)));
export const STD_SCALES = [500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 75000, 100000, 150000, 200000, 250000, 500000, 750000, 1000000, 2000000, 5000000];

const NICE = [1, 2, 2.5, 5];
function niceBelow(x) {
  const e = 10 ** Math.floor(Math.log10(x));
  let best = e;
  for (const n of NICE) if (n * e <= x) best = n * e;
  return best;
}

/* ---------- تنسيق الأرقام والإحداثيات ---------- */
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
export const digits = (s, lang, arDigits) => (lang === 'ar' && arDigits ? String(s).replace(/\d/g, (d) => AR_DIGITS[d]) : String(s));
export const groupNum = (n) => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export function dms(v, isLat, step) {
  const hemi = isLat ? (v >= 0 ? 'N' : 'S') : (v >= 0 ? 'E' : 'W');
  let a = Math.abs(v);
  let d = Math.floor(a); a = (a - d) * 60;
  let m = Math.floor(a + 1e-9); let s = Math.round((a - m) * 60);
  if (s === 60) { s = 0; m += 1; }
  if (m === 60) { m = 0; d += 1; }
  const p2 = (x) => String(x).padStart(2, '0');
  if (step >= 1) return `${d}°${hemi}`;
  if (step >= 1 / 60) return `${d}°${p2(m)}′${hemi}`;
  return `${d}°${p2(m)}′${p2(s)}″${hemi}`;
}

const DEG_STEPS = [1 / 3600, 2 / 3600, 5 / 3600, 10 / 3600, 15 / 3600, 30 / 3600, 1 / 60, 2 / 60, 5 / 60, 10 / 60, 15 / 60, 30 / 60, 1, 2, 5, 10, 15, 30];
const M_STEPS = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000, 200000];
const pickStep = (span, steps, target = 5) => steps.find((s) => span / s <= target) || steps[steps.length - 1];

/* =====================================================================
   التخطيط — يحسب مواضع كلّ عنصرٍ بالمليمتر
   ===================================================================== */
export function computeLayout(spec) {
  const [W, H] = paperMM(spec.paper);
  const k = Math.sqrt((W * H) / (297 * 420));                // A3 = 1
  const m = spec.paper.margin ?? Math.max(6, Math.round(10 * k));
  const rtl = spec.lang === 'ar';
  const gridOuter = spec.grid.crs !== 'none' && spec.grid.labels !== false ? 6.5 * Math.max(0.8, k) : 2.5 * k;
  const gap = 4 * k;
  const content = { x: m, y: m, w: W - 2 * m, h: H - 2 * m };
  const L = { W, H, k, m, rtl, content, gridOuter };
  const side = spec.layout.panel === 'side' || (spec.layout.panel === 'auto' && W > H);
  L.side = side;
  if (side) {
    const pw = Math.min(Math.max(content.w * 0.24, 62 * Math.min(k, 1.2)), 170 * k);
    // العربيّة تُقرأ من اليمين ⇒ اللوحةُ يميناً افتراضيّاً (قابلٌ للتبديل)
    const panelRight = spec.layout.panelSide === 'auto' ? rtl : spec.layout.panelSide === 'right';
    L.panel = { x: panelRight ? content.x + content.w - pw : content.x, y: content.y, w: pw, h: content.h };
    const mx = panelRight ? content.x : content.x + pw + gap;
    L.mapBox = { x: mx, y: content.y, w: content.w - pw - gap, h: content.h };
    L.panelRight = panelRight;
  } else {
    const th = Math.max(brandHeight(spec, L) + 2 * k, 16 * k, (spec.title.size || 24 * k) * MM_PER_PT * 2.4 + (spec.title.subtitle ? 6 * k : 0));
    const ins = hasInsights(spec);
    const ph = Math.min(Math.max(content.h * (ins ? 0.26 : 0.2), (ins ? 62 : 46) * k), (ins ? 150 : 120) * k);
    L.titleBand = { x: content.x, y: content.y, w: content.w, h: th };
    L.panel = { x: content.x, y: content.y + content.h - ph, w: content.w, h: ph };
    L.mapBox = { x: content.x, y: content.y + th + gap * 0.5, w: content.w, h: content.h - th - ph - gap * 1.5 };
  }
  // إطارُ الخريطة داخل صندوقها، مع هامشٍ لتسميات الشبكة
  const g = gridOuter;
  L.map = { x: L.mapBox.x + g, y: L.mapBox.y + g, w: L.mapBox.w - 2 * g, h: L.mapBox.h - 2 * g };
  return L;
}

/* =====================================================================
   رسمُ الورقة كاملةً
   ctx: سياق Canvas · s: px لكلّ mm · ctxMap: { project(lng,lat)->[x,y] mm على الورقة,
   unproject(x,y mm)->[lng,lat], bounds, center, zoom, bearing } · opts.mapImage للتصدير
   ===================================================================== */
export function drawSheet(ctx, spec, L, s, view, opts = {}) {
  const { W, H } = L;
  ctx.save();
  ctx.scale(s, s);                                           // نرسم بالمليمتر
  ctx.textBaseline = 'alphabetic';
  // الورقة — بثقبٍ مكانَ الخريطة في المعاينة (الخريطةُ الحيّة تحت اللوحة)
  ctx.fillStyle = spec.style.paper || '#ffffff';
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  if (!opts.mapImage) ctx.rect(L.map.x + L.map.w, L.map.y, -L.map.w, L.map.h);  // عكسُ الاتجاه ⇒ ثقب
  ctx.fill('evenodd');
  if (opts.mapImage) ctx.drawImage(opts.mapImage, L.map.x, L.map.y, L.map.w, L.map.h);

  if (view) drawGrid(ctx, spec, L, view);
  drawFrames(ctx, spec, L);
  if (view) {
    drawTitle(ctx, spec, L);
    drawPanel(ctx, spec, L, view, opts);
  }
  ctx.restore();
}

/* ---------- الإطارات ---------- */
function drawFrames(ctx, spec, L) {
  const { k } = L;
  const ink = spec.style.ink || '#1b1f24';
  // إطارُ الخريطة (neatline)
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.35 * Math.max(0.8, k);
  ctx.strokeRect(L.map.x, L.map.y, L.map.w, L.map.h);
  // الإطارُ الخارجيّ للورقة
  const c = L.content;
  if (spec.style.frame === 'double') {
    ctx.lineWidth = 0.9 * Math.max(0.8, k);
    ctx.strokeRect(c.x - 2.2 * k, c.y - 2.2 * k, c.w + 4.4 * k, c.h + 4.4 * k);
    ctx.lineWidth = 0.25 * Math.max(0.8, k);
    ctx.strokeRect(c.x - 0.8 * k, c.y - 0.8 * k, c.w + 1.6 * k, c.h + 1.6 * k);
  } else if (spec.style.frame === 'single') {
    ctx.lineWidth = 0.5 * Math.max(0.8, k);
    ctx.strokeRect(c.x - 1.5 * k, c.y - 1.5 * k, c.w + 3 * k, c.h + 3 * k);
  }
  // فاصلُ اللوحة
  if (L.side) {
    ctx.lineWidth = 0.25 * k;
    const x = L.panelRight ? L.panel.x - 2 * k : L.panel.x + L.panel.w + 2 * k;
    ctx.beginPath(); ctx.moveTo(x, L.content.y); ctx.lineTo(x, L.content.y + L.content.h); ctx.stroke();
  } else {
    ctx.lineWidth = 0.25 * k;
    ctx.beginPath();
    ctx.moveTo(L.content.x, L.panel.y - 2 * k); ctx.lineTo(L.content.x + L.content.w, L.panel.y - 2 * k);
    ctx.stroke();
  }
}

/* ---------- النصوص ---------- */
export const font = (w, sizeMM, fam) => `${w} ${sizeMM}px "${fam}", "Cairo", "Noto Sans", sans-serif`;
export function setText(ctx, spec, align) {
  const rtl = spec.lang === 'ar';
  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.textAlign = align || (rtl ? 'right' : 'left');
}
export function wrapLines(ctx, text, maxW) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = '';
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
    }
    out.push(line);
  }
  return out;
}

function drawTitle(ctx, spec, L) {
  const t = spec.title;
  if (!t.text && !t.subtitle) return;
  const k = L.k;
  const tSize = (t.size || 24 * k) * MM_PER_PT;
  const sSize = (t.subSize || Math.max(11, (t.size || 24 * k) * 0.5)) * MM_PER_PT;
  let box;
  if (L.side) {
    box = { x: L.panel.x + 3 * k, y: L.panel.y + 2 * k, w: L.panel.w - 6 * k };
    if (hasBrand(spec)) {
      const bh = brandHeight(spec, L);
      drawBrand(ctx, spec, { ...box, h: bh }, k);
      ctx.fillStyle = spec.style.accent || '#E07B39'; ctx.fillRect(box.x, box.y + bh + 1 * k, box.w, 0.3 * k);
      box.y += bh + 3 * k;
    }
  } else {
    box = { x: L.titleBand.x, y: L.titleBand.y, w: L.titleBand.w };
    if (hasBrand(spec)) {
      const bw = box.w * 0.24, al = t.align || 'center';
      drawBrand(ctx, spec, { x: spec.lang === 'ar' ? box.x + box.w - bw : box.x, y: box.y, w: bw, h: L.titleBand.h - 2 * k }, k);
      if (al === 'center') { box.x += bw + 2 * k; box.w -= 2 * (bw + 2 * k); } else { if (spec.lang !== 'ar') box.x += bw + 2 * k; box.w -= bw + 2 * k; }
    }
  }
  const align = L.side ? (spec.lang === 'ar' ? 'right' : 'left') : (t.align || 'center');
  const ax = align === 'center' ? box.x + box.w / 2 : (align === 'right' ? box.x + box.w : box.x);
  setText(ctx, spec, align);
  ctx.fillStyle = t.color || spec.style.ink || '#111';
  ctx.font = font(t.weight || 800, tSize, t.font);
  const lines = wrapLines(ctx, t.text, box.w);
  let y = box.y + tSize * 1.05;
  for (const ln of lines) { ctx.fillText(ln, ax, y); y += tSize * 1.18; }
  if (t.subtitle) {
    ctx.font = font(500, sSize, t.font);
    ctx.fillStyle = t.subColor || '#4b5563';
    y += sSize * 0.2;
    for (const ln of wrapLines(ctx, t.subtitle, box.w)) { ctx.fillText(ln, ax, y); y += sSize * 1.3; }
  }
  // خطٌّ زخرفيّ تحت العنوان
  if (L.side) {
    ctx.fillStyle = spec.style.accent || '#E07B39';
    const lw = Math.min(box.w * 0.25, 22 * k);
    ctx.fillRect(align === 'right' ? box.x + box.w - lw : box.x, y + 0.5 * k, lw, 0.8 * k);
    L._titleBottom = y + 4 * k;
  } else {
    L._titleBottom = L.titleBand.y + L.titleBand.h;
  }
}

/* =====================================================================
   الشبكة (العالميّة WGS84 والفلسطينيّة EPSG:28191)
   ===================================================================== */
function drawGrid(ctx, spec, L, view) {
  const g = spec.grid;
  if (g.crs === 'none') return;
  const k = L.k;
  ctx.save();
  // قصٌّ على إطار الخريطة للخطوط
  const clip = () => { ctx.beginPath(); ctx.rect(L.map.x, L.map.y, L.map.w, L.map.h); ctx.clip(); };
  const labelSize = (g.labelSize || 6.5) * MM_PER_PT * Math.max(0.85, k);
  const color = g.color || '#1b1f24';
  const dark = mapIsDark(spec);
  const inner = (c) => (dark && isDarkColor(c) ? '#f3f4f6' : c);   // الخطوط داخل الخريطة تُقرأ على الخلفيّات الداكنة والفضائيّة
  const sys = [];
  if (g.crs === 'wgs84' || g.crs === 'both') sys.push({ id: 'wgs', style: g.crs === 'both' ? 'ticks' : g.style, outer: true });
  if (g.crs === 'pal' || g.crs === 'both') sys.push({ id: 'pal', style: g.style, outer: g.crs !== 'both' });
  for (const S of sys) {
    const lines = S.id === 'wgs' ? wgsLines(view, L, g) : palLines(view, L, g);
    if (!lines) continue;
    // الخطوط
    ctx.save(); clip();
    ctx.strokeStyle = inner(S.id === 'pal' && g.crs === 'both' ? (g.color2 || '#2563eb') : color);
    ctx.globalAlpha = S.style === 'lines' ? (g.opacity ?? 0.55) : 0.9;
    ctx.lineWidth = (S.style === 'lines' ? 0.18 : 0.25) * Math.max(0.8, k);
    if (S.style === 'lines') {
      for (const ln of lines.all) { ctx.beginPath(); ln.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); }
    } else if (S.style === 'crosses') {
      const c = 1.6 * k;
      for (const [x, y] of lines.crossings) { ctx.beginPath(); ctx.moveTo(x - c, y); ctx.lineTo(x + c, y); ctx.moveTo(x, y - c); ctx.lineTo(x, y + c); ctx.stroke(); }
    }
    ctx.restore();
    // علاماتٌ على الإطار + التسميات
    ctx.strokeStyle = S.id === 'pal' && g.crs === 'both' ? (g.color2 || '#2563eb') : color;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = 0.25 * Math.max(0.8, k);
    const tick = (S.outer ? 1.8 : 1.4) * k;
    ctx.font = font(500, labelSize, spec.grid.font || 'Roboto Condensed');
    ctx.direction = 'ltr';
    for (const e of lines.edges) {
      const { x, y, side, text } = e;
      ctx.beginPath();
      const out = S.outer ? 1 : -1;
      if (side === 'top') { ctx.moveTo(x, y); ctx.lineTo(x, y - tick * out); }
      if (side === 'bottom') { ctx.moveTo(x, y); ctx.lineTo(x, y + tick * out); }
      if (side === 'left') { ctx.moveTo(x, y); ctx.lineTo(x - tick * out, y); }
      if (side === 'right') { ctx.moveTo(x, y); ctx.lineTo(x + tick * out, y); }
      ctx.stroke();
      if (g.labels === false) continue;
      ctx.save();
      if (S.outer) {
        if (side === 'top') { ctx.textAlign = 'center'; ctx.fillText(text, x, y - tick - 0.9 * k); }
        if (side === 'bottom') { ctx.textAlign = 'center'; ctx.fillText(text, x, y + tick + labelSize + 0.4 * k); }
        if (side === 'left' || side === 'right') {
          ctx.translate(x + (side === 'left' ? -tick - 1 * k : tick + 1 * k), y);
          ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center';
          ctx.fillText(text, 0, side === 'left' ? 0 : labelSize * 0.85);
        }
      } else {
        // تسمياتٌ داخل الإطار بهالةٍ بيضاء
        ctx.lineWidth = 0.9 * k; ctx.strokeStyle = dark ? 'rgba(0,0,0,.85)' : 'rgba(255,255,255,.92)'; ctx.lineJoin = 'round';
        ctx.fillStyle = inner(ctx.fillStyle);
        const draw = (t, px, py) => { ctx.strokeText(t, px, py); ctx.fillText(t, px, py); };
        if (side === 'top') { ctx.textAlign = 'center'; draw(text, x, y + tick + labelSize); }
        if (side === 'bottom') { ctx.textAlign = 'center'; draw(text, x, y - tick - 0.6 * k); }
        if (side === 'left') { ctx.textAlign = 'left'; draw(text, x + tick + 0.6 * k, y + labelSize * 0.35); }
        if (side === 'right') { ctx.textAlign = 'right'; draw(text, x - tick - 0.6 * k, y + labelSize * 0.35); }
      }
      ctx.restore();
    }
  }
  ctx.restore();
}

export function isDarkColor(c) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(c || '').trim()); if (!m) return false;
  const n = parseInt(m[1], 16), r = (n >> 16) & 255, g2 = (n >> 8) & 255, b = n & 255;
  return (0.2126 * r + 0.7152 * g2 + 0.0722 * b) / 255 < 0.45;
}
export const mapIsDark = (spec) => spec.basemap.kind === 'satellite' || spec.basemap.kind === 'hybrid' || (spec.basemap.kind === 'plain' && isDarkColor(spec.basemap.color));

// تقاطعُ خطٍّ مضلّعٍ مع حوافّ الإطار
function edgeHits(pts, R) {
  const hits = [];
  const edges = [
    ['top', (p) => p[1] - R.y], ['bottom', (p) => p[1] - (R.y + R.h)],
    ['left', (p) => p[0] - R.x], ['right', (p) => p[0] - (R.x + R.w)],
  ];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    for (const [side, f] of edges) {
      const fa = f(a), fb = f(b);
      if ((fa <= 0 && fb > 0) || (fa > 0 && fb <= 0)) {
        const t = fa / (fa - fb);
        const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
        const inX = x >= R.x - 0.01 && x <= R.x + R.w + 0.01, inY = y >= R.y - 0.01 && y <= R.y + R.h + 0.01;
        if ((side === 'top' || side === 'bottom') ? inX : inY) hits.push({ side, x, y });
      }
    }
  }
  return hits;
}

function wgsLines(view, L, g) {
  const b = view.bounds;                       // [w,s,e,n] لزوايا الإطار (مع الدوران)
  const spanX = b[2] - b[0], spanY = b[3] - b[1];
  const target = Math.max(3, Math.round((L.map.w / 60) * 4));
  const step = g.interval && g.interval > 0 && g.unit === 'deg' ? g.interval : pickStep(Math.max(spanX, spanY * (L.map.w / L.map.h)), DEG_STEPS, target);
  const all = [], edges = [], crossings = [];
  const lon0 = Math.ceil(b[0] / step) * step, lat0 = Math.ceil(b[1] / step) * step;
  const N = 24;
  // نمدّ الخطوط قليلاً خارج الإطار كي تُلتقط تقاطعاتُها مع الحوافّ الأربع بثبات
  const ey = spanY * 0.15, ex = spanX * 0.15;
  for (let lon = lon0; lon <= b[2] + 1e-12; lon += step) {
    const pts = []; for (let i = 0; i <= N; i++) pts.push(view.project(lon, b[1] - ey + ((spanY + 2 * ey) * i) / N));
    all.push({ pts }); edgeHits(pts, L.map).forEach((h) => (h.side === 'top' || h.side === 'bottom') && edges.push({ ...h, text: dms(lon, false, step) }));
  }
  for (let lat = lat0; lat <= b[3] + 1e-12; lat += step) {
    const pts = []; for (let i = 0; i <= N; i++) pts.push(view.project(b[0] - ex + ((spanX + 2 * ex) * i) / N, lat));
    all.push({ pts }); edgeHits(pts, L.map).forEach((h) => (h.side === 'left' || h.side === 'right') && edges.push({ ...h, text: dms(lat, true, step) }));
    for (let lon = lon0; lon <= b[2] + 1e-12; lon += step) {
      const p = view.project(lon, lat);
      if (p[0] > L.map.x && p[0] < L.map.x + L.map.w && p[1] > L.map.y && p[1] < L.map.y + L.map.h) crossings.push(p);
    }
  }
  return { all, edges, crossings, step };
}

function palLines(view, L, g) {
  const P = window.proj4;
  if (!P) return null;
  const fwd = (lng, lat) => P('EPSG:4326', 'EPSG:28191', [lng, lat]);
  const inv = (x, y) => P('EPSG:28191', 'EPSG:4326', [x, y]);
  // امتدادُ الإطار في الشبكة الفلسطينيّة (عيّنةٌ على الحوافّ)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const R = L.map;
  for (let i = 0; i <= 16; i++) {
    for (const [mx, my] of [[R.x + (R.w * i) / 16, R.y], [R.x + (R.w * i) / 16, R.y + R.h], [R.x, R.y + (R.h * i) / 16], [R.x + R.w, R.y + (R.h * i) / 16]]) {
      const [lng, lat] = view.unproject(mx, my);
      const [x, y] = fwd(lng, lat);
      if (!isFinite(x) || !isFinite(y)) return null;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
  const target = Math.max(3, Math.round((L.map.w / 60) * 4));
  const step = g.interval && g.interval > 0 && g.unit === 'm' ? g.interval : pickStep(Math.max(maxX - minX, (maxY - minY) * (L.map.w / L.map.h)), M_STEPS, target);
  const fmt = (v) => (step >= 1000 && g.kmLabels !== false ? `${Math.round(v / 1000)}` : groupNum(v));
  const all = [], edges = [], crossings = [];
  const x0 = Math.ceil(minX / step) * step, y0 = Math.ceil(minY / step) * step;
  const N = 24;
  const eY = (maxY - minY) * 0.15, eX = (maxX - minX) * 0.15;
  for (let x = x0; x <= maxX; x += step) {
    const pts = []; for (let i = 0; i <= N; i++) { const [lng, lat] = inv(x, minY - eY + ((maxY - minY + 2 * eY) * i) / N); pts.push(view.project(lng, lat)); }
    all.push({ pts }); edgeHits(pts, R).forEach((h) => (h.side === 'top' || h.side === 'bottom') && edges.push({ ...h, text: fmt(x) }));
  }
  for (let y = y0; y <= maxY; y += step) {
    const pts = []; for (let i = 0; i <= N; i++) { const [lng, lat] = inv(minX - eX + ((maxX - minX + 2 * eX) * i) / N, y); pts.push(view.project(lng, lat)); }
    all.push({ pts }); edgeHits(pts, R).forEach((h) => (h.side === 'left' || h.side === 'right') && edges.push({ ...h, text: fmt(y) }));
    for (let x = x0; x <= maxX; x += step) {
      const [lng, lat] = inv(x, y); const p = view.project(lng, lat);
      if (p[0] > R.x && p[0] < R.x + R.w && p[1] > R.y && p[1] < R.y + R.h) crossings.push(p);
    }
  }
  return { all, edges, crossings, step };
}

/* =====================================================================
   اللوحة: مفتاح الخريطة · سهم الشمال · مقياس الرسم · الخريطة الدالّة · المصادر
   ===================================================================== */
const T = {
  ar: { legend: 'مفتاح الخريطة', scale: 'مقياس الرسم', km: 'كم', m: 'م', source: 'المصادر', author: 'إعداد', date: 'التاريخ',
    proj: 'الإسقاط', grid: 'الشبكة', locator: 'موقع منطقة الدراسة', aoi: 'حدود منطقة الدراسة', made: 'أُنتجت بواسطة PalNovaa Engine' },
  en: { legend: 'Legend', scale: 'Scale', km: 'km', m: 'm', source: 'Sources', author: 'Prepared by', date: 'Date',
    proj: 'Projection', grid: 'Grid', locator: 'Location of study area', aoi: 'Study area boundary', made: 'Produced with PalNovaa Engine' },
};
export const tr = (spec) => T[spec.lang] || T.ar;

function drawPanel(ctx, spec, L, view, opts) {
  const k = L.k, P = L.panel, t = tr(spec);
  const body = spec.style.bodyFont || spec.title.font || 'Cairo';
  const rtl = spec.lang === 'ar';
  const pad = 3 * k;
  if (L.side) {
    // عمودٌ واحد: العنوان (رُسم) → المفتاح → الشمال+المقياس → الخريطة الدالّة → المصادر
    let y = L._titleBottom || (P.y + 20 * k);
    const x = P.x + pad, w = P.w - 2 * pad;
    const bottom = P.y + P.h;
    const credH = creditsHeight(ctx, spec, L, w, body);
    const nsH = (spec.furniture.north.on || spec.furniture.scalebar.on) ? 26 * k : 0;
    const ins = hasInsights(spec), apH = approvalHeight(spec, L), foot = credH + (apH ? apH + 2.5 * k : 0);
    let insH = ins ? insightsHeight(ctx, spec, w, k) : 0;
    const room = bottom - foot - nsH - y - 8 * k;
    // المؤشّراتُ أَولى من الخريطة الدالّة حين تضيق اللوحة
    let minInset = spec.furniture.inset.on ? Math.min(w * 0.6, 50 * k) : 0;
    if (ins && insH + minInset > room * 0.72) minInset = insH + 26 * k > room * 0.72 ? 0 : 26 * k;
    insH = Math.min(insH, room * 0.6);
    const legendMaxH = room - minInset - insH;
    if (spec.furniture.legend.on) y = drawLegend(ctx, spec, L, { x, y: y + 2 * k, w, h: legendMaxH }, body) + 4 * k;
    if (ins) y = drawInsights(ctx, spec, { x, y, w, h: Math.min(insH, bottom - foot - nsH - minInset - y - 5 * k) }, k) + 3 * k;
    // الخريطةُ الدالّة تأخذ ما تبقّى من المساحة (بحدٍّ أعلى) فتتوازن اللوحة
    const free = bottom - foot - nsH - y - 8 * k;
    const insetH = minInset ? Math.max(Math.min(minInset, Math.max(free, 0)), Math.min(free, w * 1.05)) : 0;
    let yB = bottom - credH;
    drawCredits(ctx, spec, L, { x, y: yB, w }, body);
    if (apH) { yB -= apH + 2 * k; drawApproval(ctx, spec, { x, y: yB, w, h: apH }, k); yB -= 0.5 * k; }
    if (insetH) { yB -= insetH + 3 * k; drawInset(ctx, spec, L, { x, y: yB, w, h: insetH }, view, opts, body); }
    if (nsH) {
      yB -= nsH + 2 * k;
      const naW = spec.furniture.north.on ? 16 * k : 0;
      if (spec.furniture.north.on) drawNorth(ctx, spec, { x: rtl ? x + w - naW : x, y: yB, w: naW, h: nsH }, view.bearing, k);
      if (spec.furniture.scalebar.on) {
        const sx = rtl ? x : x + naW + 4 * k;
        drawScale(ctx, spec, L, { x: sx, y: yB + 3 * k, w: w - naW - 4 * k, h: nsH - 3 * k }, view, body);
      }
    }
  } else {
    // شريطٌ سفليّ بأعمدة: المفتاح | الشمال+المقياس | الخريطة الدالّة | المصادر
    const cols = [];
    const wAll = P.w;
    const ins = hasInsights(spec), insW = ins ? wAll * 0.28 : 0, apH = approvalHeight(spec, L);
    const legendW = wAll * (ins ? (spec.furniture.inset.on ? 0.24 : 0.32) : spec.furniture.inset.on ? 0.42 : 0.55);
    const nsW = wAll * (ins ? 0.15 : 0.2);
    const insetW = spec.furniture.inset.on ? wAll * (ins ? 0.12 : 0.16) : 0;
    const credW = wAll - legendW - nsW - insetW - insW;
    const order = [['legend', legendW], ['insights', insW], ['ns', nsW], ['inset', insetW], ['cred', credW]].filter(([, w]) => w > 0);
    if (rtl) { /* من اليمين */ }
    let cx = rtl ? P.x + P.w : P.x;
    for (const [id, w] of order) {
      const x = rtl ? cx - w : cx;
      cols.push({ id, x, w });
      cx = rtl ? cx - w : cx + w;
    }
    const y = P.y + 1.5 * k, h = P.h - 1.5 * k;
    for (const c of cols) {
      const bx = c.x + pad, bw = c.w - 2 * pad;
      if (c.id === 'legend' && spec.furniture.legend.on) drawLegend(ctx, spec, L, { x: bx, y, w: bw, h }, body);
      if (c.id === 'insights') drawInsights(ctx, spec, { x: bx, y: y + 1 * k, w: bw, h: h - 2 * k }, k);
      if (c.id === 'ns') {
        const naW = spec.furniture.north.on ? Math.min(16 * k, bw * 0.3) : 0;
        if (spec.furniture.north.on) drawNorth(ctx, spec, { x: bx + (bw - naW) / 2, y: y + 1 * k, w: naW, h: h * 0.45 }, view.bearing, k);
        if (spec.furniture.scalebar.on) drawScale(ctx, spec, L, { x: bx, y: y + h * 0.5, w: bw, h: h * 0.45 }, view, body, 'center');
      }
      if (c.id === 'inset' && spec.furniture.inset.on) drawInset(ctx, spec, L, { x: bx, y: y + 1 * k, w: bw, h: h - 2 * k }, view, opts, body);
      if (c.id === 'cred') drawCredits(ctx, spec, L, { x: bx, y: y + h - creditsHeight(ctx, spec, L, bw, body), w: bw }, body);
      if (c.id === 'cred' && apH && h - creditsHeight(ctx, spec, L, bw, body) > apH + 3 * k) drawApproval(ctx, spec, { x: bx, y: y + 1 * k, w: bw, h: apH }, k);
    }
  }
}

/* ---------- رموز المفتاح ---------- */
export function legendItems(spec) {
  const items = [];
  for (const ly of spec.layers) {
    if (!ly.visible || ly.legend === false) continue;
    if (ly.classify && ly.classify.field && ly.classify.classes?.length) {
      items.push({ header: ly.name });
      for (const c of ly.classify.classes) items.push({ kind: ly.kind, style: { ...ly.style, color: c.color }, label: c.label || String(c.value), sub: true });
    } else items.push({ kind: ly.kind, style: ly.style, label: ly.name });
  }
  if (spec.aoi?.outline && spec.aoi.geojson) items.push({ kind: 'aoi', style: { color: spec.aoi.color || '#111827' }, label: spec.aoi.legend || tr(spec).aoi });
  return items;
}

function drawSymbol(ctx, it, x, y, sw, sh, k) {
  const st = it.style || {};
  const col = st.color || '#2563eb';
  ctx.save();
  if (it.kind === 'point') {
    const r = Math.min(sh * 0.42, (st.radius || 4) * 0.42 * k + 0.6 * k);
    ctx.beginPath(); ctx.arc(x + sw / 2, y + sh / 2, r, 0, Math.PI * 2);
    ctx.fillStyle = col; ctx.fill();
    ctx.lineWidth = 0.35 * k; ctx.strokeStyle = st.stroke || '#ffffff'; ctx.stroke();
    ctx.lineWidth = 0.15 * k; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.arc(x + sw / 2, y + sh / 2, r + 0.25 * k, 0, Math.PI * 2); ctx.stroke();
  } else if (it.kind === 'line') {
    if (st.casing) { ctx.strokeStyle = st.casing; ctx.lineWidth = ((st.width || 2) + 1.6) * 0.26 * k; ctx.beginPath(); ctx.moveTo(x, y + sh / 2); ctx.lineTo(x + sw, y + sh / 2); ctx.stroke(); }
    ctx.strokeStyle = col; ctx.lineWidth = Math.max(0.25, (st.width || 2) * 0.26) * k; ctx.lineCap = 'round';
    if (st.dash) ctx.setLineDash(st.dash.map((d) => d * 0.3 * k));
    ctx.beginPath(); ctx.moveTo(x + 0.5 * k, y + sh / 2); ctx.lineTo(x + sw - 0.5 * k, y + sh / 2); ctx.stroke();
  } else if (it.kind === 'aoi') {
    ctx.strokeStyle = col; ctx.lineWidth = 0.5 * k; ctx.setLineDash([1.6 * k, 0.9 * k]);
    ctx.strokeRect(x + 0.4 * k, y + 0.4 * k, sw - 0.8 * k, sh - 0.8 * k);
  } else {
    ctx.globalAlpha = Math.max(0.35, st.opacity ?? 0.6);
    ctx.fillStyle = col; ctx.fillRect(x, y, sw, sh);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = st.stroke || col; ctx.lineWidth = Math.max(0.2, (st.strokeWidth || 1) * 0.26) * k;
    ctx.strokeRect(x, y, sw, sh);
  }
  ctx.restore();
}

function drawLegend(ctx, spec, L, box, body) {
  const k = L.k, t = tr(spec), rtl = spec.lang === 'ar';
  const items = legendItems(spec);
  if (!items.length) return box.y;
  const hSize = (spec.furniture.legend.titleSize || 11) * MM_PER_PT * Math.max(0.85, k);
  let fSize = (spec.furniture.legend.size || 8.5) * MM_PER_PT * Math.max(0.85, k);
  ctx.fillStyle = spec.style.ink || '#111';
  setText(ctx, spec);
  ctx.font = font(800, hSize, body);
  const ax = rtl ? box.x + box.w : box.x;
  let y = box.y + hSize;
  ctx.fillText(spec.furniture.legend.title || t.legend, ax, y);
  y += hSize * 0.55;
  // أعمدةٌ تلقائيّة إن طال المفتاح
  const row = () => fSize * 1.75;
  let cols = 1;
  const avail = box.y + box.h - y;
  while (cols < 4 && items.length * row() / cols > avail) cols++;
  if (items.length * row() / cols > avail) fSize *= Math.max(0.6, avail / (items.length * row() / cols));
  const colW = box.w / cols;
  const sw = 7 * k, sh = Math.min(fSize * 1.15, 4.2 * k);
  const per = Math.ceil(items.length / cols);
  let maxY = y;
  items.forEach((it, i) => {
    const c = Math.floor(i / per), r = i % per;
    const cx = rtl ? box.x + box.w - c * colW : box.x + c * colW;
    const yy = y + r * row() + row() * 0.5;
    if (it.header) {
      ctx.font = font(700, fSize, body); ctx.fillStyle = spec.style.ink || '#111';
      setText(ctx, spec); ctx.fillText(it.header, cx, yy + fSize * 0.35);
    } else {
      const indent = it.sub ? 2.5 * k : 0;
      const sx = rtl ? cx - indent - sw : cx + indent;
      drawSymbol(ctx, it, sx, yy - sh / 2, sw, sh, k);
      ctx.font = font(500, fSize, body); ctx.fillStyle = spec.style.ink2 || '#1f2937';
      setText(ctx, spec);
      const tx = rtl ? sx - 2.2 * k : sx + sw + 2.2 * k;
      ctx.fillText(it.label, tx, yy + fSize * 0.35, colW - sw - indent - 3 * k);
    }
    maxY = Math.max(maxY, yy + row() * 0.5);
  });
  return maxY;
}

/* ---------- سهم الشمال (أربعة أنماط) ---------- */
export const NORTH_STYLES = ['classic', 'compass', 'simple', 'rose'];
function drawNorth(ctx, spec, box, bearing, k) {
  const style = spec.furniture.north.style || 'classic';
  const ink = spec.style.ink || '#111';
  const label = spec.furniture.north.label || 'N';
  const cx = box.x + box.w / 2;
  const size = Math.min(box.w, box.h * 0.78);
  const cy = box.y + box.h * 0.55;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((-(bearing || 0) * Math.PI) / 180);
  ctx.lineWidth = 0.25 * k; ctx.strokeStyle = ink; ctx.fillStyle = ink;
  const R = size / 2;
  if (style === 'classic') {
    ctx.beginPath(); ctx.moveTo(0, -R); ctx.lineTo(R * 0.38, R * 0.55); ctx.lineTo(0, R * 0.28); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, -R); ctx.lineTo(-R * 0.38, R * 0.55); ctx.lineTo(0, R * 0.28); ctx.closePath();
    ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke();
  } else if (style === 'simple') {
    ctx.beginPath(); ctx.moveTo(0, -R); ctx.lineTo(R * 0.45, R * 0.6); ctx.lineTo(-R * 0.45, R * 0.6); ctx.closePath(); ctx.fill();
  } else if (style === 'compass') {
    for (let i = 0; i < 4; i++) {
      ctx.save(); ctx.rotate((i * Math.PI) / 2);
      const L2 = i === 0 ? R : R * 0.72;
      ctx.beginPath(); ctx.moveTo(0, -L2); ctx.lineTo(R * 0.17, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fillStyle = ink; ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, -L2); ctx.lineTo(-R * 0.17, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath(); ctx.arc(0, 0, R * 0.52, 0, Math.PI * 2); ctx.lineWidth = 0.2 * k; ctx.stroke();
  } else { // rose: ثمانيّة
    for (let i = 0; i < 8; i++) {
      ctx.save(); ctx.rotate((i * Math.PI) / 4);
      const L2 = i === 0 ? R : (i % 2 ? R * 0.5 : R * 0.78);
      ctx.beginPath(); ctx.moveTo(0, -L2); ctx.lineTo(R * 0.12, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fillStyle = i === 0 ? (spec.style.accent || '#E07B39') : ink; ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, -L2); ctx.lineTo(-R * 0.12, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath(); ctx.arc(0, 0, R * 0.62, 0, Math.PI * 2); ctx.lineWidth = 0.15 * k; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, R * 0.66, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
  // الحرف فوق السهم (لا يدور ليبقى مقروءاً)
  ctx.save();
  ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.direction = 'ltr';
  ctx.font = font(800, Math.max(2.4 * k, size * 0.24), spec.title.font || 'Cairo');
  ctx.fillText(label, cx, cy - R - size * 0.08);
  ctx.restore();
}

/* ---------- مقياس الرسم ---------- */
export function scaleInfo(view) {
  const N = scaleDenominator(view.center[1], view.zoom);
  return { N, mPerMM: N / 1000 };
}
function drawScale(ctx, spec, L, box, view, body, align) {
  const k = L.k, t = tr(spec), rtl = spec.lang === 'ar';
  const { N, mPerMM } = scaleInfo(view);
  const fs = 6.8 * MM_PER_PT * Math.max(0.85, k);
  const maxLen = Math.min(box.w * 0.92, 80 * k);
  const ground = niceBelow(maxLen * mPerMM);
  const useKm = ground >= 1000;
  const segs = [1, 2, 4, 5, 10].map((n) => n).find((n) => { const v = ground / n; return Math.abs(v - niceBelow(v)) < 1e-6 && n >= 4; }) || 4;
  const len = ground / mPerMM;
  const x0 = align === 'center' ? box.x + (box.w - len) / 2 : (rtl ? box.x + box.w - len : box.x);
  const y0 = box.y + fs * 1.6;
  const bh = 1.6 * k;
  const ink = spec.style.ink || '#111';
  const style = spec.furniture.scalebar.style || 'alternating';
  const pp = spec.style.paper || '#fff';
  ctx.save();
  ctx.lineWidth = 0.22 * k; ctx.strokeStyle = ink; ctx.fillStyle = ink;
  // الشريط يقرأ من اليسار إلى اليمين دائماً (0 يساراً) كما في المعايير الدوليّة
  if (style === 'alternating') {
    const sl = len / segs;
    for (let i = 0; i < segs; i++) {
      ctx.fillStyle = i % 2 ? pp : ink;
      ctx.fillRect(x0 + i * sl, y0, sl, bh);
    }
    ctx.strokeRect(x0, y0, len, bh);
    // تقسيمٌ أدقّ للقطعة الأولى (نمط ESRI)
    ctx.fillStyle = ink;
  } else if (style === 'double') {
    const sl = len / segs;
    for (let i = 0; i < segs; i++) {
      ctx.fillStyle = i % 2 ? pp : ink; ctx.fillRect(x0 + i * sl, y0, sl, bh / 2);
      ctx.fillStyle = i % 2 ? ink : pp; ctx.fillRect(x0 + i * sl, y0 + bh / 2, sl, bh / 2);
    }
    ctx.strokeRect(x0, y0, len, bh);
  } else { // ticks
    ctx.beginPath(); ctx.moveTo(x0, y0 + bh); ctx.lineTo(x0 + len, y0 + bh); ctx.stroke();
    for (let i = 0; i <= segs; i++) { const x = x0 + (len * i) / segs; ctx.beginPath(); ctx.moveTo(x, y0 + bh); ctx.lineTo(x, y0 + (i === 0 || i === segs ? -0.4 * k : bh * 0.35)); ctx.stroke(); }
  }
  ctx.fillStyle = ink;
  ctx.font = font(500, fs, body); ctx.textAlign = 'center'; ctx.direction = 'ltr';
  const lab = (v) => {
    const val = useKm ? v / 1000 : v;
    return String(+val.toFixed(useKm && val < 1 ? 2 : 1));
  };
  for (let i = 0; i <= segs; i += (segs > 5 ? 2 : 1)) ctx.fillText(lab((ground * i) / segs), x0 + (len * i) / segs, y0 - 0.9 * k);
  ctx.textAlign = 'left';
  ctx.fillText(` ${useKm ? t.km : t.m}`, x0 + len + 0.8 * k, y0 + bh);
  // المقياس الكسريّ
  if (spec.furniture.rf !== false) {
    ctx.font = font(700, fs * 1.05, body);
    ctx.textAlign = align === 'center' ? 'center' : (rtl ? 'right' : 'left');
    ctx.direction = rtl ? 'rtl' : 'ltr';
    const rf = `1 : ${groupNum(spec.view.scaleLock || roundRF(N))}`;
    const ax = align === 'center' ? box.x + box.w / 2 : (rtl ? box.x + box.w : box.x);
    ctx.fillText(rtl ? `${t.scale}  ${rf}` : `${t.scale}  ${rf}`, ax, y0 + bh + fs * 1.9);
  }
  ctx.restore();
}
// تقريبُ المقام لعرضٍ أنيق (3 أرقامٍ معنويّة)
export const roundRF = (N) => { const e = 10 ** Math.max(0, Math.floor(Math.log10(N)) - 2); return Math.round(N / e) * e; };

/* ---------- الخريطة الدالّة (موقع منطقة الدراسة) ---------- */
function drawInset(ctx, spec, L, box, view, opts, body) {
  const k = L.k, t = tr(spec), rtl = spec.lang === 'ar';
  const ref = opts.insetGeo;           // { bbox, rings: [[[lng,lat]...]] }
  const fs = 6.5 * MM_PER_PT * Math.max(0.85, k);
  ctx.save();
  ctx.fillStyle = spec.style.ink2 || '#374151';
  ctx.font = font(700, fs, body); setText(ctx, spec);
  ctx.fillText(t.locator, rtl ? box.x + box.w : box.x, box.y + fs);
  const fr = { x: box.x, y: box.y + fs * 1.5, w: box.w, h: box.h - fs * 1.5 };
  ctx.fillStyle = '#eef3f7'; ctx.fillRect(fr.x, fr.y, fr.w, fr.h);
  ctx.strokeStyle = spec.style.ink || '#111'; ctx.lineWidth = 0.25 * k; ctx.strokeRect(fr.x, fr.y, fr.w, fr.h);
  if (ref && (ref.rings?.length || ref.focusRings?.length)) {
    const [w, s, e, n] = ref.bbox;
    const my = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
    const scale = Math.min(fr.w / (e - w), fr.h / ((my(n) - my(s)) * 180 / Math.PI));
    const cx = fr.x + fr.w / 2, cy = fr.y + fr.h / 2;
    const mx0 = (w + e) / 2, my0 = (my(s) + my(n)) / 2;
    const P = (lng, lat) => [cx + (lng - mx0) * scale, cy - (my(lat) - my0) * (180 / Math.PI) * scale];
    ctx.save(); ctx.beginPath(); ctx.rect(fr.x, fr.y, fr.w, fr.h); ctx.clip();
    ctx.fillStyle = '#dbe7f1'; ctx.fillRect(fr.x, fr.y, fr.w, fr.h);             // البحر
    const poly = (ring) => { ctx.beginPath(); ring.forEach(([a, b], i) => { const p = P(a, b); i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }); ctx.closePath(); };
    ctx.lineWidth = 0.15 * k; ctx.strokeStyle = '#9aa3ad'; ctx.fillStyle = '#eceae4';
    for (const ring of ref.rings || []) { poly(ring); ctx.fill(); ctx.stroke(); }
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#374151'; ctx.lineWidth = 0.3 * k;
    for (const ring of ref.focusRings || []) { poly(ring); ctx.fill(); ctx.stroke(); }
    // مستطيلُ منطقة الخريطة
    const b = view.bounds;
    let p1 = P(b[0], b[3]), p2 = P(b[2], b[1]);
    let rw = p2[0] - p1[0], rh = p2[1] - p1[1];
    const accent = spec.style.accent || '#E07B39';
    ctx.strokeStyle = accent; ctx.lineWidth = 0.55 * k;
    if (rw < 2 * k || rh < 2 * k) {               // صغيرٌ جدّاً ⇒ دائرةُ موقع
      ctx.beginPath(); ctx.arc(p1[0] + rw / 2, p1[1] + rh / 2, 1.6 * k, 0, Math.PI * 2); ctx.fillStyle = accent; ctx.fill();
    } else { ctx.fillStyle = 'rgba(224,123,57,.18)'; ctx.fillRect(p1[0], p1[1], rw, rh); ctx.strokeRect(p1[0], p1[1], rw, rh); }
    ctx.restore();
  }
  ctx.strokeStyle = spec.style.ink || '#111'; ctx.lineWidth = 0.25 * k; ctx.strokeRect(fr.x, fr.y, fr.w, fr.h);
  ctx.restore();
}

/* ---------- المصادر والإسقاط ---------- */
const LRI = '⁦', PDI = '⁩';   // عزلُ النصّ اللاتينيّ داخل السطر العربيّ (يمنع انقلاب الترتيب)
const iso = (t, spec) => (spec.lang === 'ar' ? LRI + t + PDI : t);
function creditLines(spec) {
  const t = tr(spec), x = spec.texts || {};
  const L = [];
  if (x.notes) L.push({ text: x.notes, w: 500 });
  const src = x.source || defaultSource(spec);
  if (src) L.push({ text: `${t.source}: ${/[؀-ۿ]/.test(src) ? src : iso(src, spec)}`, w: 500 });
  L.push({ text: `${t.proj}: ${iso('Web Mercator (EPSG:3857)', spec)}`, w: 400, small: true });
  if (spec.grid.crs === 'pal' || spec.grid.crs === 'both') L.push({ text: `${t.grid}: ${iso('Palestine 1923 / Palestine Grid (EPSG:28191)', spec)}`, w: 400, small: true });
  if (spec.grid.crs === 'wgs84' || spec.grid.crs === 'both') L.push({ text: `${spec.lang === 'ar' ? 'الإحداثيّات الجغرافيّة' : 'Geographic'}: ${iso('WGS 84 (EPSG:4326)', spec)}`, w: 400, small: true });
  const meta = [];
  if (x.author) meta.push(`${t.author}: ${x.author}`);
  meta.push(`${t.date}: ${iso(x.date || new Date().toISOString().slice(0, 10), spec)}`);
  L.push({ text: meta.join('   ·   '), w: 500 });
  L.push({ text: spec.lang === 'ar' ? `أُنتجت بواسطة ${iso('PalNovaa Engine', spec)}` : t.made, w: 400, small: true, faint: true });
  return L;
}
export function defaultSource(spec) {
  // المصادرُ الفعليّة فقط: OSM حين تُستعمل طبقاتُه أو خريطةُ أساسه، وPalNovaa للبيانات والحدود الرسميّة
  const parts = [];
  // OpenStreetMap ملغى في الخرائط الثابتة: المكتبةُ وبياناتُ المستخدم (والصورة الفضائيّة خلفيّةً فقط)
  if (spec.aoi?.pn || spec.layers.some((l) => l.source?.type === 'pn')) parts.push(spec.lang === 'ar' ? 'بيانات PalNovaa الرسميّة' : 'PalNovaa official data');
  if (spec.basemap.kind === 'satellite' || spec.basemap.kind === 'hybrid') parts.push('Esri World Imagery');
  if (spec.layers.some((l) => l.source?.type === 'dataset')) parts.push(spec.lang === 'ar' ? 'بيانات المستخدم' : 'User data');
  return parts.join(', ');
}
function creditsHeight(ctx, spec, L, w, body) {
  const fs = 6.2 * MM_PER_PT * Math.max(0.85, L.k);
  let h = 0;
  for (const ln of creditLines(spec)) {
    ctx.font = font(ln.w, ln.small ? fs * 0.9 : fs, body);
    h += wrapLines(ctx, ln.text, w).length * fs * 1.45;
  }
  return h + fs * 0.4;
}
function drawCredits(ctx, spec, L, box, body) {
  const fs = 6.2 * MM_PER_PT * Math.max(0.85, L.k);
  setText(ctx, spec);
  const ax = spec.lang === 'ar' ? box.x + box.w : box.x;
  let y = box.y + fs;
  for (const ln of creditLines(spec)) {
    ctx.font = font(ln.w, ln.small ? fs * 0.9 : fs, body);
    ctx.fillStyle = ln.faint ? '#9ca3af' : (ln.small ? (isDarkColor(spec.style.paper || '#ffffff') ? '#9aa8ba' : '#6b7280') : (spec.style.ink2 || '#374151'));
    for (const t of wrapLines(ctx, ln.text, box.w)) { ctx.fillText(t, ax, y); y += fs * 1.45; }
  }
}

/* ---------- ترويسةُ DPI للملفّات (ليعرف الطابعُ المقاسَ الحقيقيّ) ---------- */
const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export async function pngWithDpi(blob, dpi) {
  const src = new Uint8Array(await blob.arrayBuffer());
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9); chunk.set([0x70, 0x48, 0x59, 0x73], 4);           // pHYs
  dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1;
  dv.setUint32(17, crc32(chunk.subarray(4, 17)));
  const at = 33;                                                       // بعد IHDR مباشرة
  const out = new Uint8Array(src.length + 21);
  out.set(src.subarray(0, at)); out.set(chunk, at); out.set(src.subarray(at), at + 21);
  return new Blob([out], { type: 'image/png' });
}
export async function jpegWithDpi(blob, dpi) {
  const b = new Uint8Array(await blob.arrayBuffer());
  // JFIF APP0: FF D8 FF E0 len 'JFIF\0' ver(2) units(1) Xd(2) Yd(2)
  if (b[2] === 0xff && b[3] === 0xe0 && b[6] === 0x4a && b[7] === 0x46) {
    b[13] = 1; b[14] = dpi >> 8; b[15] = dpi & 255; b[16] = dpi >> 8; b[17] = dpi & 255;
  }
  return new Blob([b], { type: 'image/jpeg' });
}
