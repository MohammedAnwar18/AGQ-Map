/* PalNovaa Static Maps — محرّكُ التحليل التخطيطيّ
   حسابٌ حتميّ بحت: الوكيلُ يختار الأداةَ ومعطياتها، وهذا الملفُّ يحسب. لا رقمَ يُخمَّن.
   المسافاتُ مستقيمةٌ بالأمتار على مستوىً محلّيّ (دقّتُه أفضل من 0.2% على نطاق بلدةٍ أو محافظة). */
import { contours } from 'd3-contour';
import intersect from '@turf/intersect';
import difference from '@turf/difference';
import area from '@turf/area';

const FAR = 1e8;
const feat = (geometry, properties = {}) => ({ type: 'Feature', properties, geometry });
const FC = (features) => ({ type: 'FeatureCollection', features });

/* ---------- نصوصُ الأرقام ---------- */
const group = (n) => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
export const fmtM = (m) => (m >= 1000 ? `${+(m / 1000).toFixed(m % 1000 ? 1 : 0)} كم` : `${Math.round(m)} م`);
export const fmtDunum = (m2) => { const d = m2 / 1000; return `${d >= 100 ? group(d) : +d.toFixed(1)} دونم`; };
export const fmtPct = (x) => {
  if (x > 0 && x < 0.1) return '<0.1%';
  if (x < 100 && x > 99.9) return '>99.9%';
  return `${+x.toFixed(x < 10 || x > 99 ? 1 : 0)}%`;
};

/* ---------- الإطارُ الشبكيّ ---------- */
export function makeFrame(aoi, maxN = 240) {
  let w = 180, s = 90, e = -180, n = -90;
  const walk = (c) => { if (typeof c[0] === 'number') { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]); } else c.forEach(walk); };
  walk(aoi.geometry.coordinates);
  const lat0 = (s + n) / 2, f = (lat0 * Math.PI) / 180;
  const ky = 111132.92 - 559.82 * Math.cos(2 * f) + 1.175 * Math.cos(4 * f);
  const kx = 111412.84 * Math.cos(f) - 93.5 * Math.cos(3 * f);
  const W = (e - w) * kx, H = (n - s) * ky;
  const cell = Math.max(W, H, 10) / maxN, pad = 3;
  const nx = Math.ceil(W / cell) + 2 * pad, ny = Math.ceil(H / cell) + 2 * pad;
  const fr = { w, s, kx, ky, cell, pad, nx, ny, N: nx * ny };
  fr.X = (lng) => (lng - w) * kx; fr.Y = (lat) => (lat - s) * ky;
  fr.gx = (i) => (i - pad + 0.5) * cell; fr.gy = (j) => (j - pad + 0.5) * cell;
  fr.lnglat = (x, y) => [w + x / kx, s + y / ky];
  return fr;
}
const polysOf = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : g.type === 'GeometryCollection' ? g.geometries.flatMap(polysOf) : []);
const linesOf = (g) => (!g ? [] : g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : g.type === 'GeometryCollection' ? g.geometries.flatMap(linesOf) : []);
const pointsOf = (g) => (!g ? [] : g.type === 'Point' ? [g.coordinates] : g.type === 'MultiPoint' ? g.coordinates : g.type === 'GeometryCollection' ? g.geometries.flatMap(pointsOf) : []);

/* قناعُ المضلّعات على الشبكة (مسحٌ خطّيّ، زوجيّ-فرديّ لكلّ مضلّع) */
function rasterize(fr, geoms, out = new Uint8Array(fr.N), val = 1) {
  for (const g of geoms) for (const poly of polysOf(g)) {
    const rings = poly.map((r) => r.map((c) => [fr.X(c[0]), fr.Y(c[1])]));
    let y0 = Infinity, y1 = -Infinity;
    for (const p of rings[0] || []) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const j0 = Math.max(0, Math.floor(y0 / fr.cell + fr.pad - 0.5)), j1 = Math.min(fr.ny - 1, Math.ceil(y1 / fr.cell + fr.pad));
    for (let j = j0; j <= j1; j++) {
      const y = fr.gy(j), xs = [];
      for (const r of rings) for (let k = 0, m = r.length - 1; k < r.length; m = k++) {
        const a = r[m], b = r[k];
        if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil(xs[k] / fr.cell + fr.pad - 0.5)), i1 = Math.min(fr.nx - 1, Math.floor(xs[k + 1] / fr.cell + fr.pad - 0.5));
        for (let i = i0; i <= i1; i++) out[j * fr.nx + i] = val;
      }
    }
  }
  return out;
}

/* عيّناتُ المعالم بالأمتار: النقاطُ كما هي، والخطوطُ والحدودُ مكثّفة */
function sample(fr, fc, step) {
  const xs = [], ys = [];
  const push = (x, y) => { xs.push(x); ys.push(y); };
  for (const f of fc.features) {
    for (const c of pointsOf(f.geometry)) push(fr.X(c[0]), fr.Y(c[1]));
    for (const ln of [...linesOf(f.geometry), ...polysOf(f.geometry).flat()]) for (let i = 0; i < ln.length; i++) {
      const x = fr.X(ln[i][0]), y = fr.Y(ln[i][1]);
      push(x, y);
      if (i + 1 < ln.length) {
        const X = fr.X(ln[i + 1][0]), Y = fr.Y(ln[i + 1][1]), n = Math.min(400, Math.floor(Math.hypot(X - x, Y - y) / step));
        for (let k = 1; k < n; k++) push(x + ((X - x) * k) / n, y + ((Y - y) * k) / n);
      }
    }
  }
  return { xs: Float64Array.from(xs), ys: Float64Array.from(ys), n: xs.length };
}

/* أقربُ مسافة — دلاءٌ مكانيّة (بحثٌ دقيق لا تقريب) */
function nearest(S) {
  if (!S.n) return () => FAR;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < S.n; i++) { x0 = Math.min(x0, S.xs[i]); x1 = Math.max(x1, S.xs[i]); y0 = Math.min(y0, S.ys[i]); y1 = Math.max(y1, S.ys[i]); }
  const side = Math.max(x1 - x0, y1 - y0, 1), b = side / Math.max(1, Math.min(300, Math.ceil(Math.sqrt(S.n / 2))));
  const nx = Math.floor((x1 - x0) / b) + 1, ny = Math.floor((y1 - y0) / b) + 1;
  const head = new Int32Array(nx * ny).fill(-1), next = new Int32Array(S.n);
  for (let i = 0; i < S.n; i++) { const k = Math.floor((S.ys[i] - y0) / b) * nx + Math.floor((S.xs[i] - x0) / b); next[i] = head[k]; head[k] = i; }
  return (x, y) => {
    const ci = Math.floor((x - x0) / b), cj = Math.floor((y - y0) / b);
    let best = Infinity;
    const start = Math.max(0, -ci, ci - (nx - 1), -cj, cj - (ny - 1)), last = Math.max(Math.abs(ci), Math.abs(nx - 1 - ci), Math.abs(cj), Math.abs(ny - 1 - cj));
    for (let r = start; r <= last; r++) {
      if (best < Infinity && Math.sqrt(best) <= (r - 1) * b) break;
      for (let j = Math.max(0, cj - r); j <= Math.min(ny - 1, cj + r); j++) {
        const edge = Math.abs(j - cj) === r, st = edge || r === 0 ? 1 : 2 * r;
        for (let i = ci - r; i <= ci + r; i += st) {
          if (i < 0 || i >= nx) continue;
          for (let k = head[j * nx + i]; k >= 0; k = next[k]) { const dx = S.xs[k] - x, dy = S.ys[k] - y, d = dx * dx + dy * dy; if (d < best) best = d; }
        }
      }
    }
    return Math.sqrt(best);
  };
}
/* مسافةُ كلّ خليّةٍ إلى أقرب معلم (صفرٌ داخل المضلّعات) */
function distTo(fr, fc) {
  const near = nearest(sample(fr, fc, fr.cell / 2)), mask = rasterize(fr, fc.features.map((f) => f.geometry));
  const D = new Float64Array(fr.N);
  for (let j = 0; j < fr.ny; j++) for (let i = 0; i < fr.nx; i++) { const k = j * fr.nx + i; D[k] = mask[k] ? 0 : near(fr.gx(i), fr.gy(j)); }
  return { D, near, mask };
}

/* سطحٌ ← مضلّعُ «القيمة ≥ العتبة» مقصوصاً بالحدود */
const safe = (fn) => { try { const r = fn(); return r && r.geometry ? feat(r.geometry) : null; } catch { return null; } };
function polygonAt(fr, values, thr, aoi) {
  const c = contours().size([fr.nx, fr.ny]).smooth(true).contour(values, thr);
  if (!c.coordinates.length) return null;
  const coordinates = c.coordinates.map((poly) => poly.map((ring) => ring.map(([x, y]) => fr.lnglat((x - fr.pad) * fr.cell, (y - fr.pad) * fr.cell))));
  return safe(() => intersect(feat({ type: 'MultiPolygon', coordinates }), aoi));
}
const A = (f) => (f ? area(f) : 0);
/* قصُّ المضلّعات يخطئ أحياناً عند الحدود المتلاصقة (قطعٌ متداخلة) ⇒ نتحقّق من المساحة المتوقّعة ونعيد بتقريبٍ أخشن */
const snap = (f, e) => { const w = (c) => (typeof c[0] === 'number' ? [Math.round(c[0] / e) * e, Math.round(c[1] / e) * e] : c.map(w)); return feat({ type: f.geometry.type, coordinates: w(f.geometry.coordinates) }); };
/* أ ناقص ب، وب داخل أ: المساحةُ من الفرق مباشرةً (لا تعتمد على القصّ) */
function minus(a, b) {
  if (!a) return null;
  const want = Math.max(0, A(a) - A(b));
  if (!b) { const r = feat(a.geometry); r.m2 = want; return r; }
  if (want < 1) return null;
  let best = null, err = Infinity;
  for (const e of [0, 1e-7, 1e-6, 3e-6, 1e-5]) {
    const r = safe(() => (e ? difference(snap(a, e), snap(b, e)) : difference(a, b)));
    if (!r) continue;
    const d = Math.abs(A(r) - want) / want;
    if (d < err) { best = r; err = d; }
    if (d < 0.002) break;
  }
  if (best) best.m2 = want;
  return best;
}

/* نقطةٌ ممثّلة لكلّ معلم بالأمتار */
function anchor(fr, f) {
  const p = pointsOf(f.geometry)[0];
  if (p) return [fr.X(p[0]), fr.Y(p[1])];
  const polys = polysOf(f.geometry);
  const c = polys.length ? polys.slice().sort((a, b) => b[0].length - a[0].length)[0][0] : linesOf(f.geometry)[0];
  if (!c || !c.length) return null;
  if (!polys.length) { const m = c[Math.floor(c.length / 2)]; return [fr.X(m[0]), fr.Y(m[1])]; }
  let a = 0, x = 0, y = 0; const ox = fr.X(c[0][0]), oy = fr.Y(c[0][1]);
  for (let i = 0; i + 1 < c.length; i++) { const x1 = fr.X(c[i][0]) - ox, y1 = fr.Y(c[i][1]) - oy, x2 = fr.X(c[i + 1][0]) - ox, y2 = fr.Y(c[i + 1][1]) - oy, k = x1 * y2 - x2 * y1; a += k; x += (x1 + x2) * k; y += (y1 + y2) * k; }
  return Math.abs(a) < 1e-6 ? [ox, oy] : [ox + x / (3 * a), oy + y / (3 * a)];
}
const need = (fc, name) => { if (!fc || !fc.features || !fc.features.length) throw new Error(`لا توجد معالم في «${name || 'الطبقة'}» داخل المنطقة`); return fc; };
const bar = (label, v, color, text) => ({ label, pct: Math.max(0, Math.min(100, v)), text: text || fmtPct(v), color });

/* 1) تغطيةُ الخدمات: من يصله المرفق ومن لا يصله */
function coverage({ aoi, inputs, p }) {
  const src = need(inputs.layer, p.layerName), fr = makeFrame(aoi);
  const radii = p.radii.slice().sort((a, b) => a - b), { D, near } = distTo(fr, src), neg = Float64Array.from(D, (d) => -d);
  const total = A(aoi), feats = [], bars = [], shades = p.colors || ['#1a7f5a', '#7cc49a', '#cfe6b8'];
  const zoneOf = (i) => (i ? `من ${fmtM(radii[i - 1])} إلى ${fmtM(radii[i])}` : `ضمن ${fmtM(radii[0])}`);
  let prev = null, reached = 0;
  radii.forEach((r, i) => {
    const poly = polygonAt(fr, neg, -r, aoi), ring = minus(poly, prev), color = shades[i % shades.length];
    reached = (A(poly) / total) * 100;
    if (ring) { ring.properties = { zone: zoneOf(i), area: fmtDunum(ring.m2) }; feats.push(ring); bars.push(bar(zoneOf(i), (ring.m2 / total) * 100, color)); }
    prev = poly || prev;
  });
  const last = radii[radii.length - 1], gap = minus(aoi, prev), gapA = gap ? gap.m2 : 0, out = `أبعد من ${fmtM(last)}`;
  if (gap && gapA > 1) { gap.properties = { zone: out, area: fmtDunum(gapA) }; feats.push(gap); bars.push(bar(out, (gapA / total) * 100, '#d64545')); }
  const kpis = [{ label: `المساحة المخدومة ضمن ${fmtM(last)}`, value: fmtPct(reached) }, { label: 'مساحةٌ خارج الخدمة', value: fmtDunum(gapA) }];
  const inside = rasterize(fr, [aoi.geometry]); let mx = 0;
  for (let k = 0; k < fr.N; k++) if (inside[k] && D[k] < FAR && D[k] > mx) mx = D[k];
  kpis.push({ label: 'أبعد نقطةٍ عن أقرب مرفق', value: fmtM(Math.round(mx / 10) * 10) });
  let demand = null;
  if (inputs.demand?.features?.length) {
    let n = 0, miss = 0;
    for (const f of inputs.demand.features) { const a = anchor(fr, f); if (!a) continue; n++; if (near(a[0], a[1]) > last) miss++; }
    if (n) { demand = { n, miss }; kpis.unshift({ label: `خارج الخدمة من «${p.demandName}»`, value: `${group(miss)} من ${group(n)}` }); }
  }
  const cls = [...radii.map((r, i) => ({ value: zoneOf(i), color: shades[i % shades.length] })), { value: out, color: '#d64545' }]
    .filter((c) => feats.some((f) => f.properties.zone === c.value)).map((c) => ({ ...c, label: c.value }));
  return {
    layers: [{ key: 'zones', name: p.title || `نطاق خدمة ${p.layerName}`, kind: 'polygon', fc: FC(feats), style: { opacity: 0.42, strokeWidth: 0 }, classify: { field: 'zone', classes: cls } }],
    kpis, bars,
    text: `${fmtPct(reached)} من المساحة تقع ضمن ${fmtM(last)} من ${p.layerName}، ويبقى ${fmtDunum(gapA)} خارج الخدمة.${demand ? ` و${group(demand.miss)} من ${group(demand.n)} في «${p.demandName}» خارج النطاق.` : ''}`,
    method: `مسافةٌ مستقيمة من ${group(src.features.length)} معلماً (يشمل القريبَ خارج الحدود)؛ خليّةُ الحساب ${Math.round(fr.cell)} م.`,
  };
}

/* 2) أفضلُ المواقع الجديدة: أيُّ نقطةٍ تخدم أكبرَ قدرٍ ممّا لا يُخدم اليوم */
function sites({ aoi, inputs, p }) {
  const src = inputs.layer || FC([]), fr = makeFrame(aoi, 220), R = p.radius, inside = rasterize(fr, [aoi.geometry]);
  const { D, near } = distTo(fr, src);
  const W = new Float64Array(fr.N); let total = 0, covered = 0; const byDemand = !!inputs.demand?.features?.length;
  if (byDemand) for (const f of inputs.demand.features) {
    const a = anchor(fr, f); if (!a) continue;
    const i = Math.floor(a[0] / fr.cell + fr.pad), j = Math.floor(a[1] / fr.cell + fr.pad), k = j * fr.nx + i;
    if (i < 0 || j < 0 || i >= fr.nx || j >= fr.ny) continue;
    total++; if (near(a[0], a[1]) <= R) covered++; else W[k]++;
  } else for (let k = 0; k < fr.N; k++) if (inside[k]) { total++; if (D[k] <= R) covered++; else W[k] = 1; }
  if (!total) throw new Error('لا يوجد ما يُخدم داخل المنطقة');
  const ok = inside.slice();
  for (const a of inputs.avoid || []) { if (!a.fc?.features?.length) continue; const d = distTo(fr, a.fc).D; for (let k = 0; k < fr.N; k++) if (d[k] <= Math.max(a.distance, 0)) ok[k] = 0; }
  if (inputs.within?.features?.length) { const m = rasterize(fr, inputs.within.features.map((f) => f.geometry)); for (let k = 0; k < fr.N; k++) if (!m[k]) ok[k] = 0; }
  const rc = R / fr.cell, span = []; for (let dj = -Math.floor(rc); dj <= Math.floor(rc); dj++) span.push([dj, Math.floor(Math.sqrt(rc * rc - dj * dj))]);
  const picks = [], base = (covered / total) * 100, w1 = fr.nx + 1; let acc = covered;
  for (let t = 0; t < p.count; t++) {
    const pre = new Float64Array(w1 * fr.ny);
    for (let j = 0; j < fr.ny; j++) for (let i = 0; i < fr.nx; i++) pre[j * w1 + i + 1] = pre[j * w1 + i] + W[j * fr.nx + i];
    let best = 0, bi = -1;
    for (let k = 0; k < fr.N; k++) {
      if (!ok[k]) continue;
      const i = k % fr.nx, j = (k - i) / fr.nx; let s = 0;
      for (const [dj, h] of span) { const y = j + dj; if (y < 0 || y >= fr.ny) continue; const q = y * w1; s += pre[q + Math.min(fr.nx, i + h + 1)] - pre[q + Math.max(0, i - h)]; }
      if (s > best) { best = s; bi = k; }
    }
    if (bi < 0 || best <= 0) break;
    const i = bi % fr.nx, j = (bi - i) / fr.nx;
    for (const [dj, h] of span) { const y = j + dj; if (y < 0 || y >= fr.ny) continue; for (let x = Math.max(0, i - h); x <= Math.min(fr.nx - 1, i + h); x++) W[y * fr.nx + x] = 0; }
    acc += best;
    picks.push({ ll: fr.lnglat(fr.gx(i), fr.gy(j)), x: fr.gx(i), y: fr.gy(j), pct: (acc / total) * 100 });
  }
  if (!picks.length) throw new Error('كلّ المنطقة مخدومةٌ ضمن هذه المسافة، أو لا أرضَ متاحة بعد الاستثناءات');
  const col = p.colors?.[0] || '#c2185b';
  const pts = FC(picks.map((s, i) => feat({ type: 'Point', coordinates: s.ll }, { name: `موقع ${i + 1}`, rank: i + 1, lng: +s.ll[0].toFixed(6), lat: +s.ll[1].toFixed(6) })));
  const circ = FC(picks.map((s) => {
    const r = []; for (let a = 0; a <= 96; a++) r.push(fr.lnglat(s.x + R * Math.cos((a / 48) * Math.PI), s.y + R * Math.sin((a / 48) * Math.PI)));
    r[96] = r[0];
    const c = feat({ type: 'Polygon', coordinates: [r] });
    return safe(() => intersect(c, aoi)) || c;
  }));
  const end = picks[picks.length - 1].pct, what = byDemand ? `«${p.demandName}»` : 'المساحة';
  return {
    layers: [
      { key: 'reach', name: `نطاق الموقع المقترح (${fmtM(R)})`, kind: 'polygon', fc: circ, style: { color: col, opacity: 0.16, stroke: col, strokeWidth: 1 } },
      { key: 'sites', name: 'مواقع مقترحة', kind: 'point', fc: pts, style: { color: col, radius: 7.5, stroke: '#ffffff', strokeWidth: 2 }, label: { on: true, field: 'name', size: 12, bold: true } },
    ],
    kpis: [{ label: `المخدوم اليوم من ${what}`, value: fmtPct(base) }, { label: picks.length === 1 ? 'بعد موقعٍ واحد' : picks.length === 2 ? 'بعد موقعين' : `بعد ${picks.length} مواقع`, value: fmtPct(end) }],
    bars: [bar('اليوم', base, '#9aa3ad'), ...picks.map((s, i) => bar(`+ موقع ${i + 1}`, s.pct, col))],
    text: `${picks.length === 1 ? 'موقعٌ واحدٌ مقترح يرفع' : picks.length === 2 ? 'موقعان مقترحان يرفعان' : `${picks.length} مواقع مقترحة ترفع`} المخدوم من ${what} من ${fmtPct(base)} إلى ${fmtPct(end)} ضمن ${fmtM(R)}.`,
    method: `اختيارُ أقصى تغطيةٍ على شبكة ${Math.round(fr.cell)} م بمسافاتٍ مستقيمة؛ المواقعُ ترشيحٌ أوّليّ يحتاج معاينةً ميدانيّة.`,
  };
}

/* 3) ملاءمةُ الأرض: معاييرُ متعدّدة بأوزان ← خريطةُ درجات + أفضلُ البقع */
function suitability({ aoi, inputs, p }) {
  const fr = makeFrame(aoi, 220), inside = rasterize(fr, [aoi.geometry]), S = new Float64Array(fr.N), out = new Uint8Array(fr.N);
  let wSum = 0; const used = [], skipped = [];
  for (const c of inputs.criteria) {
    if (!c.fc?.features?.length) { skipped.push(c.name); continue; }
    const { D, mask } = distTo(fr, c.fc), d = Math.max(1, c.distance || 500);
    used.push(c);
    if (c.must) { for (let k = 0; k < fr.N; k++) { const bad = c.rule === 'near' ? D[k] > d : c.rule === 'far' ? D[k] < d : c.rule === 'inside' ? !mask[k] : mask[k]; if (bad) out[k] = 1; } continue; }
    wSum += c.weight;
    for (let k = 0; k < fr.N; k++) {
      const v = c.rule === 'near' ? Math.max(0, 1 - D[k] / d) : c.rule === 'far' ? Math.min(1, D[k] / d) : c.rule === 'inside' ? (mask[k] ? 1 : 0) : (mask[k] ? 0 : 1);
      S[k] += v * c.weight;
    }
  }
  if (!used.length) throw new Error('لا بياناتَ لأيّ معيارٍ داخل المنطقة');
  for (let k = 0; k < fr.N; k++) S[k] = wSum ? (S[k] / wSum) * 100 : 100;
  let mx = 0, n = 0, nOut = 0;
  for (let k = 0; k < fr.N; k++) if (inside[k]) { n++; if (out[k]) nOut++; else mx = Math.max(mx, S[k]); }
  if (nOut === n) throw new Error('لا أرضَ تحقّق كلّ الشروط الإلزاميّة معاً داخل المنطقة');
  const CL = [['ممتازة (80–100)', 80, '#1a7f37'], ['جيّدة (60–80)', 60, '#7bbf4a'], ['متوسّطة (40–60)', 40, '#f2d74e'], ['ضعيفة (20–40)', 20, '#f2a04e'], ['غير ملائمة (أقلّ من 20)', 0, '#d64545']], EX = 'مستبعدة بالشروط';
  const total = A(aoi), feats = [], bars = []; let prev = null, goodA = 0;
  // المستبعَدُ يُطرح من المنطقة أوّلاً، ثمّ تُقسَّم الدرجاتُ داخل ما بقي ⇒ لا حوافَّ زائفة حوله
  const ban = nOut ? polygonAt(fr, Float64Array.from(out), 0.5, aoi) : null, open = ban ? minus(aoi, ban) || aoi : aoi, banA = ban ? A(ban) : 0;
  for (const [zone, thr, color] of CL) {
    const poly = thr ? polygonAt(fr, S, thr, open) : open, ring = minus(poly, prev);
    if (ring && ring.m2 > 1) { ring.properties = { zone }; feats.push(ring); bars.push(bar(zone, (ring.m2 / total) * 100, color, fmtDunum(ring.m2))); if (thr >= 60) goodA += ring.m2; }
    prev = poly || prev;
  }
  if (ban && banA > total * 0.0005) { ban.properties = { zone: EX }; feats.push(ban); bars.push(bar(EX, (banA / total) * 100, '#b8bec6', fmtDunum(banA))); }
  // أفضلُ البقع: قممٌ متباعدة على سطحٍ منعَّم
  const sm = new Float64Array(fr.N), q = 2;
  for (let j = 0; j < fr.ny; j++) for (let i = 0; i < fr.nx; i++) { let s = 0, c = 0; for (let y = Math.max(0, j - q); y <= Math.min(fr.ny - 1, j + q); y++) for (let x = Math.max(0, i - q); x <= Math.min(fr.nx - 1, i + q); x++) { s += inside[y * fr.nx + x] && !out[y * fr.nx + x] ? S[y * fr.nx + x] : -20; c++; } sm[j * fr.nx + i] = s / c; }
  const idx = []; for (let k = 0; k < fr.N; k++) if (inside[k] && !out[k]) idx.push(k);
  idx.sort((a, b) => sm[b] - sm[a]);
  const gap = Math.max(fr.nx, fr.ny) * 0.14, best = [];
  for (const k of idx) { if (best.length >= p.count) break; const i = k % fr.nx, j = (k - i) / fr.nx; if (best.every((b) => Math.hypot(b.i - i, b.j - j) >= gap)) best.push({ i, j, v: S[k] }); }
  const label = { near: (c) => `قربٌ من ${c.name} (حتى ${fmtM(c.distance)})`, far: (c) => `بُعدٌ عن ${c.name} (${fmtM(c.distance)})`, inside: (c) => `داخل ${c.name}`, outside: (c) => `خارج ${c.name}` };
  const classes = [...CL.map(([v, , color]) => ({ value: v, label: v, color })), { value: EX, label: EX, color: '#b8bec6' }].filter((c) => feats.some((f) => f.properties.zone === c.value));
  return {
    layers: [
      { key: 'suit', name: p.title || 'درجة الملاءمة', kind: 'polygon', fc: FC(feats), style: { opacity: 0.62, strokeWidth: 0 }, classify: { field: 'zone', classes } },
      ...(best.length ? [{ key: 'best', name: 'أفضل المواقع (الترتيب · الدرجة)', kind: 'point', fc: FC(best.map((b, i) => feat({ type: 'Point', coordinates: fr.lnglat(fr.gx(b.i), fr.gy(b.j)) }, { name: `${i + 1} · ${Math.round(b.v)}`, rank: i + 1 }))), style: { color: '#111827', radius: 6.5, stroke: '#ffffff', strokeWidth: 2 }, label: { on: true, field: 'name', size: 11, bold: true } }] : []),
    ],
    kpis: [{ label: 'أرضٌ ممتازة وجيّدة', value: fmtDunum(goodA) }, { label: 'أعلى درجة', value: `${Math.round(mx)}/100` }],
    bars, text: `${fmtDunum(goodA)} (${fmtPct((goodA / total) * 100)} من المنطقة) ملائمةٌ بدرجةٍ جيّدة فأعلى، حسب ${used.length} من المعايير.${skipped.length ? ` تُخطّي لعدم وجود بيانات: ${skipped.join('، ')}.` : ''}`,
    method: `المعايير: ${used.map((c) => label[c.rule](c) + (c.must ? ' — شرط' : ` — وزن ${Math.round((c.weight / (wSum || 1)) * 100)}%`)).join('؛ ')}. مسافاتٌ مستقيمة، خليّة ${Math.round(fr.cell)} م.`,
  };
}

/* 4) التعارض: معالمُ طبقةٍ تقع داخل/قرب طبقةٍ أخرى (أو خارجها) */
function conflict({ aoi, inputs, p }) {
  const src = need(inputs.layer, p.layerName), other = need(inputs.with, p.withName), fr = makeFrame(aoi, 260);
  const near = nearest(sample(fr, other, Math.min(fr.cell / 2, 15)));
  const P = [];   // داخلَ المضلّعات: فحصٌ هندسيّ دقيق (لا شبكة)
  for (const f of other.features) for (const poly of polysOf(f.geometry)) {
    const r = poly.map((x) => x.map((c) => [fr.X(c[0]), fr.Y(c[1])])); let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const q of r[0]) { a = Math.min(a, q[0]); c = Math.max(c, q[0]); b = Math.min(b, q[1]); d = Math.max(d, q[1]); }
    P.push({ r, a, b, c, d });
  }
  const inPoly = (x, y) => {
    for (const g of P) {
      if (x < g.a || x > g.c || y < g.b || y > g.d) continue;
      let k = false;
      for (const r of g.r) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) k = !k;
      if (k) return true;
    }
    return false;
  };
  const dist = Math.max(0, p.distance || 0), hits = []; let n = 0;
  for (const f of src.features) {
    const a = anchor(fr, f); if (!a) continue; n++;
    let touch = inPoly(a[0], a[1]) || (dist > 0 && near(a[0], a[1]) <= dist);
    if (!touch && !pointsOf(f.geometry).length) { const S = sample(fr, FC([f]), Math.max(5, dist / 2 || 10)); for (let i = 0; i < S.n && !touch; i++) touch = inPoly(S.xs[i], S.ys[i]) || (dist > 0 && near(S.xs[i], S.ys[i]) <= dist); }
    if (p.mode === 'beyond' ? !touch : touch) hits.push(f);
  }
  const g0 = src.features[0].geometry, kind = pointsOf(g0).length ? 'point' : linesOf(g0).length ? 'line' : 'polygon';
  const pct = n ? (hits.length / n) * 100 : 0, m2 = kind === 'polygon' ? hits.reduce((s, f) => s + area(f), 0) : 0;
  const rel = p.mode === 'beyond' ? (dist ? `أبعد من ${fmtM(dist)} عن` : 'خارج') : dist ? `ضمن ${fmtM(dist)} من` : 'تتقاطع مع';
  const name = p.title || `${p.layerName} ${rel} ${p.withName}`;
  const kpis = [{ label: name, value: `${group(hits.length)} من ${group(n)}` }, { label: 'النسبة', value: fmtPct(pct) }];
  if (m2 > 0) kpis.push({ label: 'مساحتها الكلّيّة', value: fmtDunum(m2) });
  return {
    layers: hits.length ? [{ key: 'hits', name, kind, fc: FC(hits), style: { color: p.colors?.[0] || '#d50000', opacity: kind === 'polygon' ? 0.75 : 1, radius: 5.5, width: 3, stroke: kind === 'polygon' ? '#7f0000' : '#ffffff', strokeWidth: 1 } }] : [],
    kpis, bars: [bar(p.mode === 'beyond' ? 'خارج الشرط' : 'متعارضة', pct, '#d50000'), bar('الباقي', 100 - pct, '#9aa3ad')],
    text: hits.length ? `${group(hits.length)} من ${group(n)} (${fmtPct(pct)}) من ${p.layerName} ${rel} ${p.withName}.` : `لا شيءَ من ${p.layerName} ${rel} ${p.withName}.`,
    method: 'فحصٌ هندسيّ لكلّ معلم.',
  };
}

/* 5) الكثافة (نواةٌ رباعيّة) */
function density({ aoi, inputs, p }) {
  const src = need(inputs.layer, p.layerName), fr = makeFrame(aoi, 200), R = p.radius, rc = Math.ceil(R / fr.cell), G = new Float64Array(fr.N); let n = 0;
  for (const f of src.features) {
    const a = anchor(fr, f); if (!a) continue; n++;
    const ci = Math.floor(a[0] / fr.cell + fr.pad), cj = Math.floor(a[1] / fr.cell + fr.pad);
    for (let j = Math.max(0, cj - rc); j <= Math.min(fr.ny - 1, cj + rc); j++) for (let i = Math.max(0, ci - rc); i <= Math.min(fr.nx - 1, ci + rc); i++) { const u = ((fr.gx(i) - a[0]) ** 2 + (fr.gy(j) - a[1]) ** 2) / (R * R); if (u < 1) G[j * fr.nx + i] += (3 / (Math.PI * R * R)) * (1 - u) ** 2 * 1e6; }
  }
  let mx = 0; for (const v of G) if (v > mx) mx = v;
  const lv = [0.1, 0.3, 0.5, 0.75], names = ['منخفضة', 'متوسّطة', 'عالية', 'الأعلى'], cols = ['#fee8c8', '#fdbb84', '#ef6548', '#990000'], total = A(aoi), feats = [], bars = []; let prev = null;
  for (let i = 3; i >= 0; i--) { const poly = polygonAt(fr, G, mx * lv[i], aoi), ring = minus(poly, prev); if (ring) { ring.properties = { zone: names[i] }; feats.push(ring); bars.push(bar(names[i], (ring.m2 / total) * 100, cols[i])); } prev = poly || prev; }
  return {
    layers: [{ key: 'dens', name: p.title || `كثافة ${p.layerName}`, kind: 'polygon', fc: FC(feats), style: { opacity: 0.6, strokeWidth: 0 }, classify: { field: 'zone', classes: names.map((v, i) => ({ value: v, label: v, color: cols[i] })).reverse().filter((c) => feats.some((f) => f.properties.zone === c.value)) } }],
    kpis: [{ label: `عدد ${p.layerName}`, value: group(n) }, { label: 'المتوسّط في كم²', value: String(+(n / (total / 1e6)).toFixed(1)) }, { label: 'أعلى كثافة في كم²', value: String(Math.round(mx)) }],
    bars, text: `${group(n)} معلماً؛ أعلى تركّزٍ نحو ${Math.round(mx)} في الكيلومتر المربّع.`, method: `كثافةٌ نوويّة بنصف قطر ${fmtM(R)}.`,
  };
}

/* 6) الإحصاء */
const lenM = (f) => { let L = 0; for (const ln of linesOf(f.geometry)) for (let i = 1; i < ln.length; i++) { const k = Math.cos((ln[i][1] * Math.PI) / 180) * 111320; L += Math.hypot((ln[i][0] - ln[i - 1][0]) * k, (ln[i][1] - ln[i - 1][1]) * 110900); } return L; };
function stats({ inputs, p, aoi }) {
  const src = need(inputs.layer, p.layerName), m = new Map(); let total = 0;
  const g0 = src.features[0].geometry, unit = polysOf(g0).length ? 'a' : linesOf(g0).length ? 'l' : 'n';
  for (const f of src.features) { const v = unit === 'a' ? area(f) : unit === 'l' ? lenM(f) : 1, k = p.field ? String(f.properties?.[p.field] ?? '').trim() || 'غير محدّد' : ''; total += v; m.set(k, (m.get(k) || 0) + v); }
  const fmt = (v) => (unit === 'a' ? fmtDunum(v) : unit === 'l' ? fmtM(v) : group(v)), share = (v) => (v / (total || 1)) * 100;
  const rows = [...m.entries()].sort((a, b) => b[1] - a[1]), top = rows.slice(0, 7), rest = rows.slice(7).reduce((s, r) => s + r[1], 0);
  if (rest) top.push(['أخرى', rest]);
  const pal = ['#1f6f8b', '#e07b39', '#2e8b57', '#a23e48', '#6b5b95', '#c9a227', '#4a6fa5', '#9aa3ad'];
  const kpis = [{ label: `عدد ${p.layerName}`, value: group(src.features.length) }];
  if (unit !== 'n') kpis.push({ label: unit === 'a' ? 'المساحة الكلّيّة' : 'الطول الكلّيّ', value: fmt(total) });
  else kpis.push({ label: 'في كلّ كم²', value: String(+(src.features.length / (A(aoi) / 1e6)).toFixed(1)) });
  return {
    layers: [], kpis,
    bars: p.field ? top.map(([v, x], i) => bar(v, share(x), p.palette?.[v] || pal[i % pal.length], `${fmt(x)} · ${fmtPct(share(x))}`)) : [],
    text: `${group(src.features.length)} معلماً${unit === 'n' ? '' : ` بمجموع ${fmt(total)}`}${p.field && top[0] ? `؛ الأكثر: ${top[0][0]} (${fmtPct(share(top[0][1]))})` : ''}.`,
    method: 'قياسٌ مباشر داخل حدود المنطقة.',
  };
}

const TOOLS = { coverage, sites, suitability, conflict, density, stats };
export function analyze(job) {
  const t = TOOLS[job.tool]; if (!t) throw new Error('أداةٌ غير معروفة');
  return { ...t(job), tool: job.tool };
}
