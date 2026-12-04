/* PalNovaa Topology — محرّك القواعد (يعمل داخل Web Worker، وقابلٌ للاختبار في Node)
   ---------------------------------------------------------------------------------
   • كلّ الحسابات بالأمتار في إسقاطٍ محلّيّ (Transverse Mercator متمركزٌ على البيانات) ثمّ تعود WGS84.
   • الهندسة بـ JSTS (منفذ JTS: DE-9IM، تراكب، توحيد متتالٍ، فهرسة STRtree).
   • لا شيء يُحفظ: الحالة في ذاكرة العامل فقط وتزول بإغلاق الصفحة.
   الحالة: layers (معالمُ بمعرّفٍ ثابت fid) · errors (آخر تحقّق) · exceptions (توقيعات) · undo (لقطات). */
import 'jsts/org/locationtech/jts/monkey.js';
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import Coordinate from 'jsts/org/locationtech/jts/geom/Coordinate.js';
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js';
import STRtree from 'jsts/org/locationtech/jts/index/strtree/STRtree.js';
import LineMerger from 'jsts/org/locationtech/jts/operation/linemerge/LineMerger.js';
import DistanceOp from 'jsts/org/locationtech/jts/operation/distance/DistanceOp.js';
import Polygonizer from 'jsts/org/locationtech/jts/operation/polygonize/Polygonizer.js';
import GeometrySnapper from 'jsts/org/locationtech/jts/operation/overlay/snap/GeometrySnapper.js';
import proj4 from 'proj4';
import { RULE } from './rules.js';

const F = new GeometryFactory();
const R = new GeoJSONReader(F);
const W = new GeoJSONWriter();
const EMPTY = () => F.createGeometryCollection([]);

/* ============================== الإسقاط المحلّيّ ============================== */
let P = null;   // proj4 converter WGS84 ↔ محلّيّ
function setProjection(lon, lat) {
  P = proj4('EPSG:4326', `+proj=tmerc +lat_0=${lat} +lon_0=${lon} +k=1 +x_0=0 +y_0=0 +ellps=WGS84 +units=m +no_defs`);
}
const mapCoords = (c, fn) => (typeof c[0] === 'number' ? fn(c) : c.map((x) => mapCoords(x, fn)));
const r9 = (v) => Math.round(v * 1e9) / 1e9;
function toLocal(gj) {
  return R.read({ type: gj.type, coordinates: mapCoords(gj.coordinates, (c) => P.forward([c[0], c[1]])) });
}
function toWgs(g) {
  if (!g || g.isEmpty()) return null;
  const gj = W.write(g);
  if (gj.type === 'GeometryCollection') {
    return { type: 'GeometryCollection', geometries: gj.geometries.map((x) => ({ type: x.type, coordinates: mapCoords(x.coordinates, (c) => { const o = P.inverse(c); return [r9(o[0]), r9(o[1])]; }) })) };
  }
  return { type: gj.type, coordinates: mapCoords(gj.coordinates, (c) => { const o = P.inverse(c); return [r9(o[0]), r9(o[1])]; }) };
}

/* ============================== أدواتٌ هندسيّة ============================== */
const famOf = (t) => (/Polygon/.test(t) ? 'polygon' : /LineString/.test(t) ? 'line' : /Point/.test(t) ? 'point' : null);
function parts(g, want) {   // تفكيكٌ تكراريّ إلى مكوّناتٍ بسيطة من النوع المطلوب
  const out = [];
  const walk = (x) => {
    if (!x || x.isEmpty()) return;
    const t = x.getGeometryType();
    if (t === 'GeometryCollection' || t.startsWith('Multi')) { for (let i = 0; i < x.getNumGeometries(); i++) walk(x.getGeometryN(i)); return; }
    if (t === want || (want === 'LineString' && t === 'LinearRing')) out.push(t === 'LinearRing' ? F.createLineString(x.getCoordinates()) : x);
  };
  walk(g);
  return out;
}
const polys = (g, minA = 0) => parts(g, 'Polygon').filter((p) => p.getArea() > minA);
const lines = (g, minL = 0) => parts(g, 'LineString').filter((l) => l.getLength() > minL);
const pts = (g) => parts(g, 'Point');
const mkPoly = (a) => (a.length === 0 ? EMPTY() : a.length === 1 ? a[0] : F.createMultiPolygon(a));
const mkLine = (a) => (a.length === 0 ? EMPTY() : a.length === 1 ? a[0] : F.createMultiLineString(a));
const mkPoint = (c) => F.createPoint(new Coordinate(c.x, c.y));
const unionAll = (arr) => (arr.length === 0 ? EMPTY() : arr.length === 1 ? arr[0] : F.createGeometryCollection(arr).union());
function safe(fn, fallback = EMPTY()) { try { return fn(); } catch { return fallback; } }
// عملياتُ التراكب على المضلّعات: نُلصق الشكلين ببعضهما ضمن التسامح أوّلاً (GeometrySnapper)
// كي لا تُنتج الحوافّ شبه المتطابقة شرائح وأشواكاً رقميّة، ثمّ محاولةٌ ثانية بعد buffer(0) عند استثناء طوبولوجيّ
function ov(a, b, op) {
  let A = a, B = b;
  try { const s = GeometrySnapper.snap(a, b, ctx.tol); A = s[0]; B = s[1]; } catch { /* بلا إلصاق */ }
  try { return A[op](B); } catch {
    try { return A.buffer(0)[op](B.buffer(0)); } catch { try { return a[op](b); } catch { return null; } }
  }
}
// تنظيفُ مضلّعٍ بعد الإصلاح: رؤوسٌ مكرّرة، وأشواكٌ أرفع من التسامح (الحلقة تخرج وتعود على نفسها)، وشرائح صغيرة
function cleanRing(cs) {
  let r = cs.slice(0, -1); let changed = true;
  while (changed && r.length > 3) {
    changed = false;
    for (let k = 0; k < r.length; k++) {
      const a = r[(k - 1 + r.length) % r.length], b = r[k], c = r[(k + 1) % r.length];
      if (dist(a, b) <= 1e-9) { r.splice(k, 1); changed = true; break; }
      const ab = dist(a, b), bc = dist(b, c);
      const dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
      const cross = Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x));
      // ارتدادٌ حادّ: الاتّجاه ينعكس والعرض العموديّ أقلّ من التسامح ⇒ شوكة
      if (dot < 0 && cross / Math.max(ab, bc, 1e-12) <= ctx.tol) { r.splice(k, 1); changed = true; break; }
      // رأسٌ على استقامةٍ تامّة تقريباً (انحرافٌ أقلّ من جزءٍ من التسامح) لا يُضيف شيئاً
      if (dot > 0 && cross / Math.max(dist(a, c), 1e-12) <= ctx.tol * 1e-3) { r.splice(k, 1); changed = true; break; }
    }
  }
  if (r.length < 3) return null;
  return [...r, r[0]];
}
function cleanPoly(g) {
  const out = [];
  for (const p of polys(g)) {
    const sh = cleanRing(p.getExteriorRing().getCoordinates()); if (!sh) continue;
    const holes = [];
    for (let i = 0; i < p.getNumInteriorRing(); i++) { const h = cleanRing(p.getInteriorRingN(i).getCoordinates()); if (h) holes.push(F.createLinearRing(h)); }
    try { out.push(F.createPolygon(F.createLinearRing(sh), holes)); } catch { out.push(p); }
  }
  let r = mkPoly(out.filter((p) => { const A = p.getArea(); return A > 0 && (2 * A) / Math.max(p.getLength(), 1e-12) > ctx.tol; }));
  if (!r.isEmpty() && !safe(() => r.isValid(), false)) r = makeValid(r);
  return r;
}
const boundaryLines = (g) => mkLine(polys(g).flatMap((p) => lines(p.getBoundary())));

// تصحيحُ مضلّعٍ غير صالح بقاعدة زوجيّ-فرديّ (يحفظ نصفي «الفراشة» بدل buffer(0) الذي يُسقط أحدهما)
function pip(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x, yi = ring[i].y, xj = ring[j].x, yj = ring[j].y;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function makeValid(g) {
  if (safe(() => g.isValid(), false)) return g;
  try {
    const rings = polys(g).flatMap((p) => { const r = [p.getExteriorRing().getCoordinates()]; for (let i = 0; i < p.getNumInteriorRing(); i++) r.push(p.getInteriorRingN(i).getCoordinates()); return r; });
    const noded = unionAll(rings.map((r) => F.createLineString(r)));
    const pz = new Polygonizer(); pz.add(noded);
    const faces = pz.getPolygons().toArray().filter((face) => {
      const ip = face.getInteriorPoint().getCoordinate();
      let n = 0; for (const r of rings) if (pip(ip.x, ip.y, r)) n++;
      return n % 2 === 1;
    });
    const out = unionAll(faces);
    if (!out.isEmpty() && out.isValid()) return out;
  } catch { /* fallback */ }
  return safe(() => g.buffer(0), g);
}

// أقربُ موضعٍ على قطعةٍ مستقيمة (للقسمة والالتقاط)
function projSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
  let t = L2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  const x = a.x + t * dx, y = a.y + t * dy;
  return { t, x, y, d: Math.hypot(p.x - x, p.y - y) };
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// قسمةُ سلسلة إحداثيّات عند نقاط (كلّ مرورٍ قريبٍ من النقطة يُقسم — يصلح للتقاطع الذاتيّ)
const lenOf = (cs) => { let s = 0; for (let k = 1; k < cs.length; k++) s += dist(cs[k - 1], cs[k]); return s; };
function splitCoords(cs, points, tol) {
  const cuts = [];
  for (let i = 0; i < cs.length - 1; i++) {
    for (const p of points) {
      const pr = projSeg(p, cs[i], cs[i + 1]);
      if (pr.d <= tol) cuts.push({ i, t: pr.t, c: new Coordinate(pr.x, pr.y) });
    }
  }
  cuts.sort((a, b) => a.i - b.i || a.t - b.t);
  const pieces = [];
  let cur = [cs[0]], at = 0;
  for (const cut of cuts) {
    for (let k = at + 1; k <= cut.i; k++) cur.push(cs[k]);
    at = Math.max(at, cut.i);
    if (dist(cur[cur.length - 1], cut.c) > 1e-12) cur.push(cut.c);
    if (lenOf(cur) > tol) { pieces.push(cur); cur = [cut.c]; }
  }
  for (let k = at + 1; k < cs.length; k++) cur.push(cs[k]);
  if (lenOf(cur) > tol || !pieces.length) pieces.push(cur);
  else { const last = pieces[pieces.length - 1]; for (let k = 1; k < cur.length; k++) last.push(cur[k]); }
  return pieces.map((p) => p.filter((c, k) => k === 0 || dist(c, p[k - 1]) > 1e-12)).filter((p) => p.length >= 2);
}

// إدراجُ رأسٍ في خطٍّ عند أقرب موضع (بعد الالتقاط على منتصف خطٍّ آخر)
function insertVertex(g, c, tol) {
  const ls = lines(g);
  let best = null;
  ls.forEach((l, li) => {
    const cs = l.getCoordinates();
    for (let i = 0; i < cs.length - 1; i++) { const pr = projSeg(c, cs[i], cs[i + 1]); if (!best || pr.d < best.d) best = { li, i, d: pr.d }; }
  });
  if (!best || best.d > tol) return g;
  const out = ls.map((l, li) => {
    if (li !== best.li) return l;
    const cs = l.getCoordinates().slice();
    if (cs.some((x) => dist(x, c) < 1e-9)) return l;
    cs.splice(best.i + 1, 0, new Coordinate(c.x, c.y));
    return F.createLineString(cs);
  });
  return mkLine(out);
}

function mergeLines(gs) {
  const m = new LineMerger();
  gs.forEach((g) => lines(g).forEach((l) => m.add(l)));
  return mkLine(m.getMergedLineStrings().toArray());
}
const ends = (g) => lines(g).flatMap((l, part) => { const cs = l.getCoordinates(); return [{ c: cs[0], part, end: 's' }, { c: cs[cs.length - 1], part, end: 'e' }]; });

/* ============================== الحالة ============================== */
let layers = new Map();        // id → { id, name, geom, fields, feats: Map(fid → {fid, props, g}), nextFid }
let errors = [];               // آخر نتائج التحقّق (بهندسةٍ محلّيّة)
let lastRun = null;            // { rules, tol, fixDist }
const exceptions = new Set();  // توقيعاتُ الأخطاء المعلّمة استثناءً (تبقى عبر إعادة التحقّق)
const undoStack = [];
let layerSeq = 0;

const snapshot = () => new Map([...layers].map(([id, L]) => [id, { ...L, feats: new Map(L.feats) }]));
function pushUndo(label) { undoStack.push({ label, layers: snapshot() }); if (undoStack.length > 25) undoStack.shift(); }
const featOf = (lid, fid) => layers.get(lid)?.feats.get(fid);
function setGeom(lid, fid, g) {
  const L = layers.get(lid); const f = L?.feats.get(fid); if (!f) return;
  const clean = L.geom === 'polygon' ? cleanPoly(g) : L.geom === 'line' ? mkLine(lines(g, 1e-9)) : g;
  if (!clean || clean.isEmpty()) L.feats.delete(fid); else L.feats.set(fid, { ...f, g: clean });
}
function addFeat(lid, g, props) {
  const L = layers.get(lid); if (!L || !g || g.isEmpty()) return null;
  const fid = L.nextFid++;
  L.feats.set(fid, { fid, props: props || Object.fromEntries(L.fields.map((k) => [k, null])), g });
  return fid;
}

/* ============================== تحميل الطبقات ============================== */
export function addLayers({ name, fc }) {
  const feats = (fc.features || []).filter((f) => f && f.geometry);
  if (!feats.length) throw new Error('الملفّ لا يحتوي معالم بهندسة.');
  if (!P) {   // مركزُ الإسقاط من أوّل ملفّ
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const scan = (c) => { if (typeof c[0] === 'number') { x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); y0 = Math.min(y0, c[1]); y1 = Math.max(y1, c[1]); } else c.forEach(scan); };
    feats.forEach((f) => { const g = f.geometry; if (g.type === 'GeometryCollection') g.geometries.forEach((x) => scan(x.coordinates)); else scan(g.coordinates); });
    setProjection((x0 + x1) / 2, (y0 + y1) / 2);
  }
  // فصلٌ حسب العائلة: ملفٌّ مختلط يصبح عدّة طبقات
  const byFam = { polygon: [], line: [], point: [] };
  let dropped = 0;
  for (const f of feats) {
    const gs = f.geometry.type === 'GeometryCollection' ? f.geometry.geometries : [f.geometry];
    for (const gj of gs) {
      const fam = famOf(gj.type);
      if (!fam || !gj.coordinates) { dropped++; continue; }
      try { byFam[fam].push({ props: f.properties || {}, g: toLocal(gj) }); } catch { dropped++; }
    }
  }
  const fams = Object.keys(byFam).filter((k) => byFam[k].length);
  const out = [];
  for (const fam of fams) {
    const id = `L${++layerSeq}`;
    const fields = [...new Set(byFam[fam].flatMap((x) => Object.keys(x.props)))].slice(0, 200);
    const L = { id, name: fams.length > 1 ? `${name} (${({ polygon: 'مساحات', line: 'خطوط', point: 'نقاط' })[fam]})` : name, geom: fam, fields, feats: new Map(), nextFid: 1 };
    let fixed = 0;
    for (const x of byFam[fam]) {
      let g = x.g;
      if (fam === 'polygon') { if (!safe(() => g.isValid(), false)) { g = makeValid(g); fixed++; } g = mkPoly(polys(g, 0)); }
      if (fam === 'line') g = mkLine(lines(g, 0));
      if (!g || g.isEmpty()) { dropped++; continue; }
      L.feats.set(L.nextFid, { fid: L.nextFid, props: x.props, g }); L.nextFid++;
    }
    layers.set(id, L);
    out.push({ ...summary(L), fixedInvalid: fixed });
  }
  return { layers: out, dropped, fcs: Object.fromEntries(out.map((l) => [l.id, layerFC(l.id, true)])) };
}
const summary = (L) => ({ id: L.id, name: L.name, geom: L.geom, count: L.feats.size, fields: L.fields });
export function removeLayer({ id }) { layers.delete(id); errors = errors.filter((e) => e.la !== id && e.lb !== id); return true; }
export function renameLayer({ id, name }) { const L = layers.get(id); if (L) L.name = name; return true; }
export function layerFC(id, withFid = false) {
  const L = layers.get(id); if (!L) return null;
  return { type: 'FeatureCollection', features: [...L.feats.values()].map((f) => ({ type: 'Feature', id: withFid ? f.fid : undefined, properties: withFid ? { ...f.props, __fid: f.fid } : f.props, geometry: toWgs(f.g) })).filter((f) => f.geometry) };
}
export function reset() { layers = new Map(); errors = []; lastRun = null; exceptions.clear(); undoStack.length = 0; P = null; layerSeq = 0; return true; }

/* ============================== الفهارس ============================== */
function treeOf(lid) {
  const t = new STRtree(); const L = layers.get(lid);
  for (const f of L.feats.values()) t.insert(f.g.getEnvelopeInternal(), f);
  return t;
}
function near(tree, g, d = 0) { const e = g.getEnvelopeInternal().copy(); if (d) e.expandBy(d); const r = tree.query(e); return Array.isArray(r) ? r : r.toArray(); }

/* ============================== القواعد ============================== */
// كلّ دالّة تُرجع أخطاءً: { kind, msg, g (محلّيّ), a:[fids], b:[fids], fixes:[...], data }
const V = {};
const ctx = { tol: 0.001, fixDist: 1 };
const minA = () => Math.max(ctx.tol * ctx.tol, 1e-6);
const minL = () => Math.max(ctx.tol, 1e-6);
const ovMin = () => Math.max(ctx.tol * 50, 1e-3);   // أقصرُ تراكبٍ خطّيّ يُعدّ خطأً (أقصرُ منه = تقاطعٌ بزاوية حادّة ضمن التسامح)
// مضلّعٌ «حقيقيّ»: مساحته فوق التسامح² وعرضه التقريبيّ (2A/P) أكبر من التسامح — الشرائح الأرفع ضجيجٌ رقميّ
const sigPolys = (g) => polys(g).filter((p) => { const A = p.getArea(); return A > minA() && (2 * A) / Math.max(p.getLength(), 1e-12) > ctx.tol; });
// الجزء من g1 الواقع ضمن التسامح من g2 (تراكبٌ خطّيّ متسامح مع الضجيج الرقميّ)
function lineOverlap(g1, g2) {
  if (!safe(() => g1.distance(g2) <= ctx.tol, false)) return null;
  const x = safe(() => g1.intersection(g2.buffer(ctx.tol, 4)), null);
  const ls = x ? lines(x).filter((l) => l.getLength() > ovMin()) : [];
  return ls.length ? mkLine(ls) : null;
}

V.pg_no_overlap = ({ a }) => {
  const L = layers.get(a), t = treeOf(a), out = [];
  for (const f of L.feats.values()) {
    for (const h of near(t, f.g)) {
      if (h.fid <= f.fid) continue;
      if (!safe(() => f.g.relate(h.g, '2********'), false)) continue;
      const x = ov(f.g, h.g, 'intersection'); const ps = x ? sigPolys(x) : [];
      if (!ps.length) continue;
      out.push({ kind: 'تراكب', msg: `المضلّعان #${f.fid} و#${h.fid} يتشاركان مساحة`, g: mkPoly(ps), a: [f.fid, h.fid], b: [], fixes: ['merge_larger', 'merge_smaller', 'subtract_both'] });
    }
  }
  return out;
};

V.pg_no_gaps = ({ a }) => {
  const L = layers.get(a); const U0 = unionAll([...L.feats.values()].map((f) => f.g)); const out = [];
  // إغلاقٌ مورفولوجيّ بقدر التسامح: يسدّ الشقوق الرقميّة بين حدودٍ متلاصقة فتظهر الفراغات الحقيقيّة ثقوباً
  const U = safe(() => U0.buffer(ctx.tol).buffer(-ctx.tol), U0);
  for (const p of polys(U)) {
    for (let i = 0; i < p.getNumInteriorRing(); i++) {
      const gap = F.createPolygon(F.createLinearRing(p.getInteriorRingN(i).getCoordinates()));
      if (!sigPolys(gap).length) continue;
      out.push({ kind: 'فراغ', msg: `فراغٌ بمساحة ${fmtA(gap.getArea())} بين المضلّعات`, g: gap, a: [], b: [], fixes: ['fill_gap', 'create_feature'], data: { target: a } });
    }
  }
  return out;
};

V.pg_no_overlap_with = ({ a, b }) => {
  const tb = treeOf(b), out = [];
  for (const f of layers.get(a).feats.values()) {
    for (const h of near(tb, f.g)) {
      if (!safe(() => f.g.relate(h.g, '2********'), false)) continue;
      const x = ov(f.g, h.g, 'intersection'); const ps = x ? sigPolys(x) : [];
      if (!ps.length) continue;
      out.push({ kind: 'تراكب بين طبقتين', msg: `#${f.fid} يتراكب مع #${h.fid} من الطبقة الثانية`, g: mkPoly(ps), a: [f.fid], b: [h.fid], fixes: ['subtract_a', 'subtract_b'] });
    }
  }
  return out;
};

V.pg_covered_by = ({ a, b }) => {
  const tb = treeOf(b), out = [];
  for (const f of layers.get(a).feats.values()) {
    const cands = near(tb, f.g, ctx.tol);
    if (cands.some((h) => safe(() => h.g.buffer(ctx.tol).covers(f.g), false))) continue;
    let best = null, bestA = 0;
    for (const h of cands) { const x = ov(f.g, h.g, 'intersection'); const ar = x ? x.getArea() : 0; if (ar > bestA) { bestA = ar; best = h; } }
    const diff = best ? ov(f.g, best.g, 'difference') : f.g;
    const ps = diff ? sigPolys(diff) : [];
    if (!ps.length) continue;
    out.push({ kind: best ? 'خارج الغطاء' : 'بلا غطاء', msg: best ? `#${f.fid} لا يقع بالكامل داخل مضلّعٍ واحد (أقربُها #${best.fid})` : `#${f.fid} لا يقع داخل أيّ مضلّع من الطبقة الثانية`, g: mkPoly(ps), a: [f.fid], b: best ? [best.fid] : [], fixes: best ? ['clip_to_cover'] : ['delete_feature'], data: { best: best?.fid, del: { layer: a, fid: f.fid } } });
  }
  return out;
};

function coverOf(lid) { return unionAll([...layers.get(lid).feats.values()].map((f) => f.g)); }
V.pg_covered_by_class = ({ a, b, key }) => {
  const U = coverOf(b), Ub = safe(() => U.buffer(ctx.tol), U), out = [];
  cache[key] = { cover: U };
  for (const f of layers.get(a).feats.values()) {
    if (safe(() => Ub.covers(f.g), false)) continue;
    const diff = ov(f.g, U, 'difference'); const ps = diff ? sigPolys(diff) : [];
    if (!ps.length) continue;
    out.push({ kind: 'خارج الغطاء', msg: `جزءٌ من #${f.fid} غير مغطّى بالطبقة الثانية (${fmtA(mkPoly(ps).getArea())})`, g: mkPoly(ps), a: [f.fid], b: [], fixes: ['clip_to_cover', 'delete_feature'], data: { del: { layer: a, fid: f.fid } } });
  }
  return out;
};

V.pg_cover_each_other = ({ a, b }) => {
  const UA = coverOf(a), UB = coverOf(b), out = [];
  const dA = ov(UA, UB, 'difference'), dB = ov(UB, UA, 'difference');
  const ta = treeOf(a), tb = treeOf(b);
  for (const p of dA ? sigPolys(dA) : []) {
    const owners = near(ta, p).filter((f) => safe(() => f.g.relate(p, '2********'), false)).map((f) => f.fid);
    out.push({ kind: 'غير مغطّى بالثانية', msg: `مساحةٌ في الطبقة الأولى لا تغطّيها الثانية (${fmtA(p.getArea())})`, g: p, a: owners, b: [], fixes: ['subtract_a', 'create_feature'], data: { side: 'a', target: b } });
  }
  for (const p of dB ? sigPolys(dB) : []) {
    const owners = near(tb, p).filter((f) => safe(() => f.g.relate(p, '2********'), false)).map((f) => f.fid);
    out.push({ kind: 'غير مغطّى بالأولى', msg: `مساحةٌ في الطبقة الثانية لا تغطّيها الأولى (${fmtA(p.getArea())})`, g: p, a: [], b: owners, fixes: ['subtract_b', 'create_feature'], data: { side: 'b', target: a } });
  }
  return out;
};

// حدودٌ غير مغطّاة: نوحّد كلّ الحدود أوّلاً (فالحدّ المشترك بين قطعتين خطأٌ واحد لا اثنان)
function uncoveredBoundary(a, coverLines) {
  const L = layers.get(a);
  const allB = unionAll([...L.feats.values()].map((f) => boundaryLines(f.g)).filter((g) => !g.isEmpty()));
  const cov = safe(() => coverLines.buffer(ctx.tol), EMPTY());
  const diff = cov.isEmpty() ? allB : ov(allB, cov, 'difference');
  const merged = diff ? lines(mergeLines([diff]), minL() * 2) : [];
  const ta = treeOf(a);
  return merged.map((l) => ({ l, owners: near(ta, l, ctx.tol).filter((f) => safe(() => f.g.distance(l) <= ctx.tol, false)).map((f) => f.fid) }));
}
V.pg_boundary_by_line = ({ a, b }) => {
  const cover = unionAll([...layers.get(b).feats.values()].map((f) => f.g));
  return uncoveredBoundary(a, cover).map(({ l, owners }) => ({ kind: 'حدّ بلا خطّ', msg: `حدٌّ بطول ${fmtL(l.getLength())} لا يغطّيه أيّ خطّ`, g: l, a: owners, b: [], fixes: ['create_line_b'], data: { target: b } }));
};
V.pg_boundary_by_boundary = ({ a, b }) => {
  const cover = unionAll([...layers.get(b).feats.values()].map((f) => boundaryLines(f.g)).filter((g) => !g.isEmpty()));
  return uncoveredBoundary(a, cover).map(({ l, owners }) => ({ kind: 'حدّ غير متطابق', msg: `حدٌّ بطول ${fmtL(l.getLength())} لا يقع على حدود الطبقة الثانية`, g: l, a: owners, b: [], fixes: [] }));
};

V.pg_contains_point = ({ a, b }) => {
  const tb = treeOf(b), out = [];
  for (const f of layers.get(a).feats.values()) {
    if (near(tb, f.g).some((p) => safe(() => f.g.contains(p.g), false))) continue;
    out.push({ kind: 'بلا نقطة', msg: `المضلّع #${f.fid} لا يحتوي أيّ نقطة`, g: f.g, a: [f.fid], b: [], fixes: ['create_point_b'], data: { target: b } });
  }
  return out;
};
V.pg_contains_one_point = ({ a, b }) => {
  const tb = treeOf(b), ta = treeOf(a), out = [];
  for (const f of layers.get(a).feats.values()) {
    const inside = near(tb, f.g).filter((p) => safe(() => f.g.contains(p.g), false));
    if (inside.length === 1) continue;
    if (!inside.length) out.push({ kind: 'بلا نقطة', msg: `المضلّع #${f.fid} لا يحتوي أيّ نقطة`, g: f.g, a: [f.fid], b: [], fixes: ['create_point_b'], data: { target: b } });
    else out.push({ kind: 'نقاطٌ متعدّدة', msg: `المضلّع #${f.fid} يحتوي ${inside.length} نقاط (المطلوب واحدة)`, g: f.g, a: [f.fid], b: inside.map((p) => p.fid), fixes: ['delete_extra_points'], data: { target: b } });
  }
  for (const p of layers.get(b).feats.values()) {
    const owners = near(ta, p.g).filter((f) => safe(() => f.g.contains(p.g), false));
    if (owners.length === 1) continue;
    if (!owners.length) out.push({ kind: 'نقطة خارج المضلّعات', msg: `النقطة #${p.fid} لا تقع داخل أيّ مضلّع`, g: p.g, a: [], b: [p.fid], fixes: ['delete_feature'], data: { del: { layer: b, fid: p.fid } } });
    else out.push({ kind: 'نقطة في عدّة مضلّعات', msg: `النقطة #${p.fid} داخل ${owners.length} مضلّعات متراكبة`, g: p.g, a: owners.map((f) => f.fid), b: [p.fid], fixes: [] });
  }
  return out;
};

/* ---------- الخطوط ---------- */
const pairOverlaps = (f, h) => lineOverlap(f.g, h.g);
V.ln_no_overlap = ({ a }) => {
  const L = layers.get(a), t = treeOf(a), out = [];
  for (const f of L.feats.values()) for (const h of near(t, f.g)) {
    if (h.fid <= f.fid) continue;
    const g = pairOverlaps(f, h); if (!g) continue;
    out.push({ kind: 'تراكب خطّين', msg: `الخطّان #${f.fid} و#${h.fid} يمشيان فوق بعض بطول ${fmtL(g.getLength())}`, g, a: [f.fid, h.fid], b: [], fixes: ['subtract_dup'] });
  }
  return out;
};
V.ln_no_overlap_with = ({ a, b }) => {
  const tb = treeOf(b), out = [];
  for (const f of layers.get(a).feats.values()) for (const h of near(tb, f.g)) {
    const g = pairOverlaps(f, h); if (!g) continue;
    out.push({ kind: 'تراكب بين طبقتين', msg: `#${f.fid} يسير فوق #${h.fid} من الطبقة الثانية بطول ${fmtL(g.getLength())}`, g, a: [f.fid], b: [h.fid], fixes: ['subtract_a', 'subtract_b'] });
  }
  return out;
};
const isEndOf = (c, g) => ends(g).some((e) => dist(e.c, c) <= ctx.tol);
// touchOk: 'T' = نهايةٌ على منتصف مسموحة · 'EE' = نهايةٌ بنهاية فقط
function pairIntersections(f, h, touchOk, out, la, lb, same) {
  if (!safe(() => f.g.distance(h.g) <= ctx.tol, false)) return;
  const ovl = lineOverlap(f.g, h.g);
  const zone = ovl ? safe(() => ovl.buffer(ctx.tol * 2), null) : null;
  const x = safe(() => f.g.intersection(h.g), EMPTY());
  const cand = pts(x).map((p) => p.getCoordinate());
  // نهايةٌ تقع ضمن التسامح من الخطّ الآخر = التقاء (حتّى لو لم يتقاطعا رقميّاً بدقّة)
  for (const [g1, g2] of [[f.g, h.g], [h.g, f.g]]) for (const e of ends(g1)) { if (safe(() => g2.distance(mkPoint(e.c)) <= ctx.tol, false)) cand.push(e.c); }
  const bad = [];
  for (const c of cand) {
    if (bad.some((u) => dist(u, c) <= ctx.tol)) continue;
    if (zone && safe(() => zone.contains(mkPoint(c)), false)) continue;   // داخل تراكبٍ يُبلَّغ عنه كخطٍّ مرّةً واحدة
    const ef = isEndOf(c, f.g), eh = isEndOf(c, h.g);
    const ok = touchOk === 'T' ? (ef || eh) : (ef && eh);
    if (!ok) bad.push(c);
  }
  const ls = ovl ? lines(ovl) : [];
  for (const c of bad) out.push({ kind: touchOk === 'T' ? 'تقاطع' : (isEndOf(c, f.g) || isEndOf(c, h.g) ? 'تلامس داخليّ' : 'تقاطع'), msg: `#${f.fid} و#${h.fid}${same ? '' : ' (الثانية)'} ${touchOk === 'T' ? 'يتقاطعان' : 'يلتقيان في غير نهايتيهما'}`, g: mkPoint(c), a: same ? [f.fid, h.fid] : [f.fid], b: same ? [] : [h.fid], fixes: ['split'], data: { pt: { x: c.x, y: c.y } } });
  if (ls.length) out.push({ kind: 'تراكب', msg: `#${f.fid} و#${h.fid}${same ? '' : ' (الثانية)'} يتراكبان بطول ${fmtL(mkLine(ls).getLength())}`, g: mkLine(ls), a: same ? [f.fid, h.fid] : [f.fid], b: same ? [] : [h.fid], fixes: [same ? 'subtract_dup' : 'subtract_a'] });
}
V.ln_no_intersect = ({ a }) => { const L = layers.get(a), t = treeOf(a), out = []; for (const f of L.feats.values()) for (const h of near(t, f.g)) if (h.fid > f.fid) pairIntersections(f, h, 'T', out, a, a, true); return out; };
V.ln_no_intersect_with = ({ a, b }) => { const tb = treeOf(b), out = []; for (const f of layers.get(a).feats.values()) for (const h of near(tb, f.g)) pairIntersections(f, h, 'T', out, a, b, false); return out; };
V.ln_no_intersect_touch = ({ a }) => { const L = layers.get(a), t = treeOf(a), out = []; for (const f of L.feats.values()) for (const h of near(t, f.g)) if (h.fid > f.fid) pairIntersections(f, h, 'EE', out, a, a, true); return out; };
V.ln_no_intersect_touch_with = ({ a, b }) => { const tb = treeOf(b), out = []; for (const f of layers.get(a).feats.values()) for (const h of near(tb, f.g)) pairIntersections(f, h, 'EE', out, a, b, false); return out; };

// فحصٌ ذاتيّ على مستوى القطع المستقيمة (مع فهرس) — يكشف التقاطع والتراكب الذاتيّ
function selfIssues(g) {
  const res = { crosses: [], overlaps: [] };
  for (const l of lines(g)) {
    const cs = l.getCoordinates(); const n = cs.length - 1; if (n < 2) continue;
    const closed = dist(cs[0], cs[n]) <= 1e-9;
    const segs = []; const t = new STRtree();
    for (let i = 0; i < n; i++) { const s = F.createLineString([cs[i], cs[i + 1]]); segs.push(s); t.insert(s.getEnvelopeInternal(), i); }
    for (let i = 0; i < n; i++) {
      for (const j of near(t, segs[i])) {
        if (j <= i) continue;
        const adjacent = j === i + 1 || (closed && i === 0 && j === n - 1);
        if (safe(() => segs[i].distance(segs[j]), 1) > ctx.tol) continue;
        const xo = safe(() => segs[j].intersection(segs[i].buffer(ctx.tol, 2)), null);
        const ol = xo ? lines(xo).filter((q) => q.getLength() > ovMin()) : [];
        if (ol.length) { res.overlaps.push(...ol); continue; }
        if (adjacent) continue;
        const x = safe(() => segs[i].intersection(segs[j]), null); if (!x || x.isEmpty()) continue;
        for (const p of pts(x)) { const c = p.getCoordinate(); if (dist(c, cs[0]) <= ctx.tol || dist(c, cs[n]) <= ctx.tol) continue; res.crosses.push(c); }
      }
    }
  }
  return res;
}
V.ln_no_self_overlap = ({ a }) => {
  const out = [];
  for (const f of layers.get(a).feats.values()) {
    const { overlaps } = selfIssues(f.g); if (!overlaps.length) continue;
    const g = mergeLines([unionAll(overlaps)]);
    out.push({ kind: 'تراكب ذاتيّ', msg: `الخطّ #${f.fid} يعود ليمشي فوق جزءٍ من مساره`, g, a: [f.fid], b: [], fixes: ['simplify'] });
  }
  return out;
};
V.ln_no_self_intersect = ({ a }) => {
  const out = [];
  for (const f of layers.get(a).feats.values()) {
    const { crosses, overlaps } = selfIssues(f.g);
    const uniq = []; for (const c of crosses) if (!uniq.some((u) => dist(u, c) <= ctx.tol)) uniq.push(c);
    for (const c of uniq) out.push({ kind: 'تقاطع ذاتيّ', msg: `الخطّ #${f.fid} يقطع مساره`, g: mkPoint(c), a: [f.fid], b: [], fixes: ['split'], data: { pt: { x: c.x, y: c.y } } });
    if (overlaps.length) { const g = mergeLines([unionAll(overlaps)]); out.push({ kind: 'تراكب ذاتيّ', msg: `الخطّ #${f.fid} يتراكب مع جزءٍ من مساره`, g, a: [f.fid], b: [], fixes: ['simplify'] }); }
  }
  return out;
};

// النهايات المعلّقة + الإصلاحات الممكنة فعلاً لكلٍّ منها (ضمن مسافة الإصلاح)
function ownRest(g, part, end) {   // الخطّ نفسه بدون القطعة الملاصقة للنهاية
  const ls = lines(g); const out = [];
  ls.forEach((l, i) => {
    const cs = l.getCoordinates();
    if (i !== part) { out.push(l); return; }
    const rest = end === 's' ? cs.slice(1) : cs.slice(0, -1);
    if (rest.length >= 2) out.push(F.createLineString(rest));
  });
  return mkLine(out);
}
function dangleOptions(lid, f, e, t) {
  const opts = [];
  const p = mkPoint(e.c);
  const others = near(t, p, ctx.fixDist).filter((h) => h.fid !== f.fid);
  if (snapTarget(lid, f, e, t)) opts.push('snap');
  if (extendTarget(f, e, others)) opts.push('extend');
  if (trimTarget(f, e, others)) opts.push('trim');
  return opts;
}
V.ln_no_dangles = ({ a }) => {
  const L = layers.get(a), t = treeOf(a), out = [];
  for (const f of L.feats.values()) {
    for (const e of ends(f.g)) {
      const p = mkPoint(e.c);
      const touch = near(t, p, ctx.tol).some((h) => h.fid !== f.fid && safe(() => h.g.distance(p) <= ctx.tol, false));
      if (touch) continue;
      const rest = ownRest(f.g, e.part, e.end);
      if (!rest.isEmpty() && safe(() => rest.distance(p) <= ctx.tol, false)) continue;
      out.push({ kind: 'نهاية معلّقة', msg: `نهايةُ الخطّ #${f.fid} غير متّصلة بأيّ خطّ`, g: p, a: [f.fid], b: [], fixes: dangleOptions(a, f, e, t), data: { fid: f.fid, part: e.part, end: e.end } });
    }
  }
  return out;
};

V.ln_no_pseudo = ({ a }) => {
  const L = layers.get(a), t = treeOf(a), out = [];
  const q = Math.max(ctx.tol, 1e-6); const nodes = new Map();
  for (const f of L.feats.values()) for (const e of ends(f.g)) { const k = `${Math.round(e.c.x / q)},${Math.round(e.c.y / q)}`; if (!nodes.has(k)) nodes.set(k, []); nodes.get(k).push({ ...e, fid: f.fid }); }
  for (const list of nodes.values()) {
    if (list.length !== 2 || list[0].fid === list[1].fid) continue;
    const c = list[0].c; const p = mkPoint(c);
    const busy = near(t, p, ctx.tol).some((h) => h.fid !== list[0].fid && h.fid !== list[1].fid && safe(() => h.g.distance(p) <= ctx.tol, false));
    if (busy) continue;
    const single = [list[0].fid, list[1].fid].every((fid) => lines(L.feats.get(fid).g).length === 1);
    out.push({ kind: 'عقدة زائفة', msg: `الخطّان #${list[0].fid} و#${list[1].fid} يلتقيان نهايةً بنهاية بلا تفرّع`, g: p, a: [list[0].fid, list[1].fid], b: [], fixes: single ? ['merge_lines'] : [], data: { f1: list[0].fid, f2: list[1].fid } });
  }
  return out;
};

V.ln_single_part = ({ a }) => {
  const out = [];
  for (const f of layers.get(a).feats.values()) { const n = lines(f.g).length; if (n > 1) out.push({ kind: 'متعدّد الأجزاء', msg: `السجلّ #${f.fid} مكوّنٌ من ${n} أجزاء`, g: f.g, a: [f.fid], b: [], fixes: ['explode'] }); }
  return out;
};

const cache = {};
function lineCoverCheck(a, cover, key, kindMsg) {
  const Cb = safe(() => cover.buffer(ctx.tol), EMPTY()); cache[key] = { coverBuf: Cb }; const out = [];
  for (const f of layers.get(a).feats.values()) {
    if (!Cb.isEmpty() && safe(() => Cb.covers(f.g), false)) continue;
    const diff = Cb.isEmpty() ? f.g : safe(() => f.g.difference(Cb), null); const ls = diff ? lines(diff, minL()) : [];
    if (!ls.length) continue;
    out.push({ kind: kindMsg, msg: `جزءٌ من الخطّ #${f.fid} بطول ${fmtL(mkLine(ls).getLength())} ${kindMsg === 'خارج الشبكة' ? 'لا يقع على خطوط الطبقة الثانية' : 'لا يقع على حدود المضلّعات'}`, g: mkLine(ls), a: [f.fid], b: [], fixes: ['subtract_a'] });
  }
  return out;
}
V.ln_covered_by_class = ({ a, b, key }) => lineCoverCheck(a, unionAll([...layers.get(b).feats.values()].map((f) => f.g)), key, 'خارج الشبكة');
V.ln_covered_by_boundary = ({ a, b, key }) => lineCoverCheck(a, unionAll([...layers.get(b).feats.values()].map((f) => boundaryLines(f.g)).filter((g) => !g.isEmpty())), key, 'خارج الحدود');
V.ln_inside = ({ a, b, key }) => {
  const U = coverOf(b); cache[key] = { cover: U }; const out = [];
  for (const f of layers.get(a).feats.values()) {
    const diff = U.isEmpty() ? f.g : safe(() => f.g.difference(U), null); const ls = diff ? lines(diff, minL()) : [];
    if (!ls.length) continue;
    out.push({ kind: 'خارج المضلّعات', msg: `جزءٌ من الخطّ #${f.fid} بطول ${fmtL(mkLine(ls).getLength())} خارج مضلّعات الطبقة الثانية`, g: mkLine(ls), a: [f.fid], b: [], fixes: ['clip_to_cover', 'delete_feature'], data: { del: { layer: a, fid: f.fid } } });
  }
  return out;
};
V.ln_endpoint_by_point = ({ a, b }) => {
  const tb = treeOf(b), out = [];
  for (const f of layers.get(a).feats.values()) for (const e of ends(f.g)) {
    const p = mkPoint(e.c);
    if (near(tb, p, ctx.tol).some((h) => safe(() => h.g.distance(p) <= ctx.tol, false))) continue;
    out.push({ kind: 'نهاية بلا نقطة', msg: `نهايةُ الخطّ #${f.fid} لا تطابق أيّ نقطة`, g: p, a: [f.fid], b: [], fixes: ['create_point_b'], data: { target: b, pt: { x: e.c.x, y: e.c.y } } });
  }
  return out;
};

/* ============================== التحقّق ============================== */
const fmtA = (m2) => (m2 >= 10000 ? `${(m2 / 10000).toFixed(2)} هكتار` : m2 >= 1 ? `${m2.toFixed(1)} م²` : `${(m2 * 10000).toFixed(1)} سم²`);
const fmtL = (m) => (m >= 1000 ? `${(m / 1000).toFixed(2)} كم` : m >= 1 ? `${m.toFixed(2)} م` : `${(m * 100).toFixed(1)} سم`);
function sig(ruleKey, e) {
  const c = safe(() => e.g.getCentroid().getCoordinate(), null);
  return `${ruleKey}|${e.kind}|${[...e.a].sort().join(',')}|${[...e.b].sort().join(',')}|${c ? `${Math.round(c.x * 10)},${Math.round(c.y * 10)}` : ''}`;
}
export function validate({ rules, tol, fixDist }, progress = () => {}) {
  ctx.tol = Math.max(1e-6, Number(tol) || 0.001);
  ctx.fixDist = Math.max(ctx.tol, Number(fixDist) || 1);
  lastRun = { rules, tol: ctx.tol, fixDist: ctx.fixDist };
  errors = []; let seq = 0; const stats = {}; const t0 = Date.now();
  rules.forEach((r, i) => {
    const def = RULE[r.rule];
    progress({ pct: Math.round((i / rules.length) * 100), label: `${def?.en || r.rule}` });
    if (!def || !V[r.rule] || !layers.has(r.a) || (def.b && !layers.has(r.b))) { stats[r.key] = { count: 0, skipped: true }; return; }
    let found = [];
    try { found = V[r.rule]({ a: r.a, b: r.b, key: r.key }); } catch (e) { stats[r.key] = { count: 0, failed: String(e?.message || e) }; return; }
    for (const e of found) {
      const s = sig(r.key, e);
      errors.push({ ...e, id: `${r.key}:${++seq}`, ruleKey: r.key, rule: r.rule, la: r.a, lb: r.b || null, sig: s, exception: exceptions.has(s) });
    }
    stats[r.key] = { count: found.length };
  });
  progress({ pct: 100, label: 'اكتمل' });
  return { errors: errors.map(pubErr), stats, ms: Date.now() - t0 };
}
function pubErr(e) {
  let size = null;
  const d = e.g.getDimension();
  if (d === 2) size = fmtA(e.g.getArea()); else if (d === 1) size = fmtL(e.g.getLength());
  return { id: e.id, ruleKey: e.ruleKey, rule: e.rule, kind: e.kind, msg: e.msg, la: e.la, lb: e.lb, a: e.a, b: e.b, fixes: e.fixes, exception: e.exception, size, geom: toWgs(e.g), dim: d };
}
export function setException({ id, on }) {
  const e = errors.find((x) => x.id === id); if (!e) return false;
  e.exception = !!on; if (on) exceptions.add(e.sig); else exceptions.delete(e.sig);
  return true;
}

/* ============================== الإصلاحات ============================== */
function snapTarget(lid, f, e, t) {
  const p = mkPoint(e.c);
  const others = near(t, p, ctx.fixDist).filter((h) => h.fid !== f.fid);
  let best = null;
  for (const h of others) for (const he of ends(h.g)) { const d = dist(he.c, e.c); if (d <= ctx.fixDist && (!best || d < best.d)) best = { d, c: he.c, onLine: null }; }
  if (best) return best;
  for (const h of others) {
    const np = safe(() => DistanceOp.nearestPoints(p, h.g), null); if (!np) continue;
    const d = dist(np[1], e.c); if (d <= ctx.fixDist && (!best || d < best.d)) best = { d, c: np[1], onLine: h.fid };
  }
  const rest = ownRest(f.g, e.part, e.end);
  if (!best && !rest.isEmpty()) {
    const np = safe(() => DistanceOp.nearestPoints(p, rest), null);
    if (np && dist(np[1], e.c) <= ctx.fixDist && dist(np[1], e.c) > ctx.tol) best = { d: dist(np[1], e.c), c: np[1], onLine: f.fid };
  }
  return best;
}
function extendTarget(f, e, others) {
  const l = lines(f.g)[e.part]; const cs = l.getCoordinates();
  const a = e.end === 's' ? cs[1] : cs[cs.length - 2], b = e.end === 's' ? cs[0] : cs[cs.length - 1];
  const len = dist(a, b); if (!len) return null;
  const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
  const ray = F.createLineString([new Coordinate(b.x, b.y), new Coordinate(b.x + ux * ctx.fixDist, b.y + uy * ctx.fixDist)]);
  let best = null;
  const cands = [...others.map((h) => h.g), ownRest(f.g, e.part, e.end)];
  for (const g of cands) {
    if (g.isEmpty()) continue;
    const x = safe(() => ray.intersection(g), null); if (!x) continue;
    for (const c of x.getCoordinates()) { const d = dist(c, b); if (d > ctx.tol && d <= ctx.fixDist && (!best || d < best.d)) best = { d, c }; }
  }
  return best;
}
function trimTarget(f, e, others) {
  const l = lines(f.g)[e.part]; const cs = l.getCoordinates();
  const ordered = e.end === 's' ? cs : cs.slice().reverse();
  const xs = [];
  for (const h of others) { const x = safe(() => l.intersection(h.g), null); if (x) xs.push(...x.getCoordinates()); }
  if (!xs.length) return null;
  // المسافة على طول الخطّ من النهاية المعلّقة
  let best = null; let acc = 0;
  for (let i = 0; i < ordered.length - 1; i++) {
    for (const c of xs) { const pr = projSeg(c, ordered[i], ordered[i + 1]); if (pr.d <= ctx.tol) { const along = acc + pr.t * dist(ordered[i], ordered[i + 1]); if (along > ctx.tol && along <= ctx.fixDist && (!best || along < best.along)) best = { along, c }; } }
    acc += dist(ordered[i], ordered[i + 1]);
  }
  return best;
}
function replaceEnd(f, part, end, c, mode) {   // mode: 'move' | 'extend'
  const ls = lines(f.g).map((l, i) => {
    if (i !== part) return l;
    const cs = l.getCoordinates().slice(); const nc = new Coordinate(c.x, c.y);
    if (mode === 'extend') { if (end === 's') cs.unshift(nc); else cs.push(nc); } else if (end === 's') cs[0] = nc; else cs[cs.length - 1] = nc;
    return F.createLineString(cs);
  });
  return mkLine(ls);
}
function splitFeature(lid, fid, points) {
  const f = featOf(lid, fid); if (!f) return 0;
  const pieces = [];
  for (const l of lines(f.g)) for (const cs of splitCoords(l.getCoordinates(), points, ctx.tol)) pieces.push(F.createLineString(cs));
  if (pieces.length <= lines(f.g).length) return 0;
  setGeom(lid, fid, pieces[0]);
  for (const p of pieces.slice(1)) addFeat(lid, p, { ...f.props });
  return pieces.length - 1;
}

function applyFix(e, fix) {
  const A = e.la, B = e.lb;
  const fa = (i = 0) => featOf(A, e.a[i]);
  switch (fix) {
    case 'merge_larger': case 'merge_smaller': case 'subtract_both': {
      const f1 = fa(0), f2 = fa(1); if (!f1 || !f2) throw new Error('المعلم لم يعد موجوداً');
      const x = ov(f1.g, f2.g, 'intersection'); if (!x || !sigPolys(x).length) return 'لا تراكب الآن';
      const big = f1.g.getArea() >= f2.g.getArea() ? f1 : f2, small = big === f1 ? f2 : f1;
      if (fix === 'merge_larger' || fix === 'subtract_both') setGeom(A, small.fid, ov(small.g, x, 'difference') || small.g);
      if (fix === 'merge_smaller' || fix === 'subtract_both') setGeom(A, big.fid, ov(big.g, x, 'difference') || big.g);
      return 'تمّت معالجة التراكب';
    }
    case 'subtract_a': case 'subtract_b': {
      const side = fix === 'subtract_a' ? 'a' : 'b'; const lid = side === 'a' ? A : B;
      if (e.rule === 'pg_cover_each_other') {
        for (const fid of e[side]) { const f = featOf(lid, fid); if (f) setGeom(lid, fid, ov(f.g, e.g, 'difference') || f.g); }
        return 'طُرح الجزء غير المغطّى';
      }
      if (e.rule === 'ln_covered_by_class' || e.rule === 'ln_covered_by_boundary') {
        const f = fa(0); const cb = cache[e.ruleKey]?.coverBuf; if (!f || !cb) throw new Error('أعد التحقّق أوّلاً');
        setGeom(A, f.fid, safe(() => f.g.intersection(cb), f.g)); return 'أُزيل الجزء غير المغطّى';
      }
      if (e.rule === 'ln_no_intersect_touch_with' || e.rule === 'ln_no_intersect_with' || e.rule === 'ln_no_overlap_with' || e.rule === 'pg_no_overlap_with') {
        const f = featOf(A, e.a[0]), h = featOf(B, e.b[0]); if (!f || !h) throw new Error('المعلم لم يعد موجوداً');
        const [tl, tf, other] = side === 'a' ? [A, f, h] : [B, h, f];
        let ng;
        if (layers.get(tl).geom === 'polygon') ng = ov(tf.g, other.g, 'difference');
        else { const o = lineOverlap(tf.g, other.g); ng = o ? safe(() => tf.g.difference(o.buffer(ctx.tol / 2, 2)), null) : null; }
        if (ng) setGeom(tl, tf.fid, ng); return 'طُرح الجزء المخالف';
      }
      throw new Error('إصلاحٌ غير مدعوم لهذه القاعدة');
    }
    case 'subtract_dup': {
      const f1 = fa(0), f2 = fa(1); if (!f1 || !f2) throw new Error('المعلم لم يعد موجوداً');
      const [short, long] = f1.g.getLength() <= f2.g.getLength() ? [f1, f2] : [f2, f1];
      const o = lineOverlap(short.g, long.g); if (!o) return 'لا تراكب الآن';
      setGeom(A, short.fid, safe(() => short.g.difference(o.buffer(ctx.tol / 2, 2)), short.g)); return 'أُزيل الجزء المكرّر من الخطّ الأقصر';
    }
    case 'fill_gap': {
      const t = treeOf(A); const bnd = e.g.getBoundary(); let best = null, bestL = 0;
      for (const h of near(t, e.g, ctx.tol)) { const l = safe(() => h.g.buffer(ctx.tol * 2).intersection(bnd).getLength(), 0); if (l > bestL) { bestL = l; best = h; } }
      if (!best) throw new Error('لا مضلّع مجاور للفراغ');
      // الشكلُ الدقيق للفراغ: محيطه الموسّع ناقصَ المضلّعات المجاورة (يشمل الشقوق الرقميّة فلا تبقى شرائح)
      const fill = ov(e.g.buffer(ctx.tol * 2), unionAll(near(t, e.g, ctx.tol * 3).map((h) => h.g)), 'difference');
      setGeom(A, best.fid, ov(best.g, fill && !fill.isEmpty() ? fill : e.g, 'union') || best.g); return `ضُمّ الفراغ إلى #${best.fid}`;
    }
    case 'create_feature': {
      const target = e.data?.target || A; const fid = addFeat(target, e.g); return fid ? `أُنشئ المعلم #${fid}` : 'تعذّر الإنشاء';
    }
    case 'clip_to_cover': {
      const f = fa(0); if (!f) throw new Error('المعلم لم يعد موجوداً');
      let cover = null;
      if (e.rule === 'pg_covered_by') cover = featOf(B, e.data?.best)?.g;
      else cover = cache[e.ruleKey]?.cover;
      if (!cover) throw new Error('أعد التحقّق أوّلاً');
      const ng = layers.get(A).geom === 'polygon' ? ov(f.g, cover, 'intersection') : safe(() => f.g.intersection(cover), null);
      if (ng) setGeom(A, f.fid, ng); return 'قُصّ المعلم على غطائه';
    }
    case 'create_line_b': { const fid = addFeat(B, mkLine(lines(e.g))); return fid ? `أُضيف الخطّ #${fid}` : 'تعذّر الإضافة'; }
    case 'create_point_b': {
      const c = e.data?.pt ? e.data.pt : fa(0)?.g.getInteriorPoint().getCoordinate();
      if (!c) throw new Error('المعلم لم يعد موجوداً');
      const fid = addFeat(B, mkPoint(c)); return `أُضيفت النقطة #${fid}`;
    }
    case 'delete_extra_points': {
      const f = fa(0); if (!f) throw new Error('المعلم لم يعد موجوداً');
      const cen = f.g.getInteriorPoint();
      const ps = e.b.map((fid) => featOf(B, fid)).filter(Boolean).sort((p, q) => p.g.distance(cen) - q.g.distance(cen));
      ps.slice(1).forEach((p) => layers.get(B).feats.delete(p.fid)); return `حُذفت ${ps.length - 1} نقاط زائدة`;
    }
    case 'delete_feature': { const d = e.data?.del; if (!d) throw new Error('لا معلم للحذف'); layers.get(d.layer)?.feats.delete(d.fid); return `حُذف المعلم #${d.fid}`; }
    case 'split': {
      const pt = e.data?.pt; if (!pt) throw new Error('لا نقطة للقسمة');
      let n = 0;
      for (const fid of e.a) n += splitFeature(A, fid, [pt]);
      for (const fid of e.b) n += splitFeature(B, fid, [pt]);
      return n ? 'قُسمت الخطوط عند نقطة الالتقاء' : 'لا شيء للقسمة';
    }
    case 'simplify': {
      const f = fa(0); if (!f) throw new Error('المعلم لم يعد موجوداً');
      // إزالةُ رؤوس «الارتداد»: قطعتان متتاليتان متعاكستان تقريباً = الخطّ يعود فوق نفسه
      const ls = lines(f.g).map((l) => {
        let cs = l.getCoordinates().slice(); let changed = true;
        while (changed && cs.length > 2) {
          changed = false;
          for (let k = 1; k < cs.length - 1; k++) {
            const a = cs[k - 1], b = cs[k], c = cs[k + 1];
            const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
            const la = Math.hypot(ux, uy), lb = Math.hypot(vx, vy); if (!la || !lb) { cs.splice(k, 1); changed = true; break; }
            const cross = Math.abs(ux * vy - uy * vx) / (la * lb), dot = ux * vx + uy * vy;
            if (dot < 0 && cross * Math.min(la, lb) <= ctx.tol) { cs.splice(k, 1); changed = true; break; }
          }
        }
        return F.createLineString(cs);
      });
      let g = mkLine(ls);
      if (selfIssues(g).overlaps.length) g = mergeLines([safe(() => g.union(), g)]);
      setGeom(A, f.fid, g); return 'بُسّط الخطّ';
    }
    case 'explode': {
      const f = fa(0); if (!f) throw new Error('المعلم لم يعد موجوداً');
      const ls = lines(f.g); setGeom(A, f.fid, ls[0]); ls.slice(1).forEach((l) => addFeat(A, l, { ...f.props })); return `فُكّك إلى ${ls.length} سجلّات`;
    }
    case 'snap': case 'extend': case 'trim': {
      const d = e.data; const f = featOf(A, d.fid); if (!f) throw new Error('المعلم لم يعد موجوداً');
      const t = treeOf(A); const en = ends(f.g).find((x) => x.part === d.part && x.end === d.end); if (!en) throw new Error('تغيّر الخطّ — أعد التحقّق');
      const others = near(t, mkPoint(en.c), ctx.fixDist).filter((h) => h.fid !== f.fid);
      if (fix === 'snap') {
        const s = snapTarget(A, f, en, t); if (!s) throw new Error(`لا خطَّ ضمن ${ctx.fixDist} م`);
        setGeom(A, f.fid, replaceEnd(f, d.part, d.end, s.c, 'move'));
        if (s.onLine && s.onLine !== f.fid) { const h = featOf(A, s.onLine); if (h) setGeom(A, h.fid, insertVertex(h.g, s.c, ctx.tol)); }
        return 'التُقطت النهاية';
      }
      if (fix === 'extend') { const x = extendTarget(f, en, others); if (!x) throw new Error(`لا خطَّ في اتّجاه الامتداد ضمن ${ctx.fixDist} م`); setGeom(A, f.fid, replaceEnd(f, d.part, d.end, x.c, 'extend')); return `مُدّت النهاية ${fmtL(x.d)}`; }
      const tr = trimTarget(f, en, others); if (!tr) throw new Error(`لا تقاطع ضمن ${ctx.fixDist} م للقصّ`);
      const ls = lines(f.g).map((l, i) => {
        if (i !== d.part) return l;
        const pieces = splitCoords(l.getCoordinates(), [tr.c], ctx.tol);
        const keep = d.end === 's' ? pieces[pieces.length - 1] : pieces[0];
        return keep ? F.createLineString(keep) : l;
      });
      setGeom(A, f.fid, mkLine(ls)); return `قُصّ الزائد ${fmtL(tr.along)}`;
    }
    case 'merge_lines': {
      const f1 = featOf(A, e.data.f1), f2 = featOf(A, e.data.f2); if (!f1 || !f2) throw new Error('المعلم لم يعد موجوداً');
      const m = mergeLines([f1.g, f2.g]); if (lines(m).length !== 1) throw new Error('تعذّر الدمج');
      const [keep, drop] = f1.g.getLength() >= f2.g.getLength() ? [f1, f2] : [f2, f1];
      setGeom(A, keep.fid, m); layers.get(A).feats.delete(drop.fid); return `دُمج الخطّان في #${keep.fid}`;
    }
    default: throw new Error('إصلاحٌ غير معروف');
  }
}

function changedOut(lids) { return Object.fromEntries([...new Set(lids)].filter((id) => layers.has(id)).map((id) => [id, { fc: layerFC(id, true), count: layers.get(id).feats.size }])); }
function revalidate(progress) { return lastRun ? validate(lastRun, progress) : { errors: [], stats: {} }; }

export function fix({ id, fix: which }, progress) {
  const e = errors.find((x) => x.id === id); if (!e) throw new Error('الخطأ لم يعد موجوداً — أعد التحقّق');
  if (!e.fixes.includes(which)) throw new Error('هذا الإصلاح غير متاح لهذا الخطأ');
  pushUndo(which);
  let msg;
  try { msg = applyFix(e, which); } catch (err) { undoStack.pop(); throw err; }
  const touched = [e.la, e.lb, e.data?.target, e.data?.del?.layer].filter(Boolean);
  return { msg, layers: changedOut(touched), ...revalidate(progress) };
}

export function fixAll({ ruleKey, fix: which }, progress) {
  const list = errors.filter((e) => e.ruleKey === ruleKey && !e.exception && e.fixes.includes(which));
  if (!list.length) throw new Error('لا أخطاء قابلة لهذا الإصلاح');
  pushUndo(`fixAll:${which}`);
  let done = 0, failed = 0; const touched = new Set();
  if (which === 'split') {   // القسمة دفعةً واحدة لكلّ معلم: كلّ نقاطه معاً (وإلّا تتغيّر المعرّفات بعد أوّل قسمة)
    const jobs = new Map();
    for (const e of list) for (const [lid, fids] of [[e.la, e.a], [e.lb, e.b]]) for (const fid of fids || []) { const k = `${lid}|${fid}`; if (!jobs.has(k)) jobs.set(k, { lid, fid, pts: [] }); jobs.get(k).pts.push(e.data.pt); }
    for (const j of jobs.values()) { if (splitFeature(j.lid, j.fid, j.pts)) { done++; touched.add(j.lid); } }
  } else {
    list.forEach((e, i) => {
      if (i % 20 === 0) progress?.({ pct: Math.round((i / list.length) * 60), label: `إصلاح ${i + 1}/${list.length}` });
      try { applyFix(e, which); done++; [e.la, e.lb, e.data?.target, e.data?.del?.layer].filter(Boolean).forEach((x) => touched.add(x)); } catch { failed++; }
    });
  }
  return { msg: `أُصلح ${done}${failed ? ` · تعذّر ${failed}` : ''}`, layers: changedOut([...touched]), ...revalidate(progress) };
}

export function undo(progress) {
  const s = undoStack.pop(); if (!s) throw new Error('لا شيء للتراجع عنه');
  layers = s.layers;
  return { msg: 'تمّ التراجع', layers: changedOut([...layers.keys()]), ...revalidate(progress), canUndo: undoStack.length };
}
export const canUndo = () => undoStack.length;
export const ping = () => true;
export function exportLayer({ id }) { const L = layers.get(id); return { name: L?.name, geom: L?.geom, fields: L?.fields, fc: layerFC(id, false) }; }
export function errorReport() {
  return errors.map((e) => ({ id: e.id, rule: RULE[e.rule]?.en, kind: e.kind, msg: e.msg, layerA: layers.get(e.la)?.name, layerB: e.lb ? layers.get(e.lb)?.name : '', fidsA: e.a.join(' '), fidsB: e.b.join(' '), exception: e.exception ? 'yes' : '', geom: toWgs(e.g) }));
}
export const _test = { splitCoords, makeValid, toLocal, toWgs, layers: () => layers, errors: () => errors };
