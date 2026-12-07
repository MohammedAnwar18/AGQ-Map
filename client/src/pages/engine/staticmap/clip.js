/* PalNovaa Static Maps — قصُّ البيانات بحدود منطقة الدراسة
   Overpass يُرجع كلَّ ما في المستطيل المحيط؛ الخريطةُ تعرض ما داخل الحدود فقط.
   النقاط: داخل/خارج. المضلّعات: تقاطعٌ هندسيّ حقيقيّ (ما كان داخلها كلّه يبقى كما هو).
   الخطوط: تُقسَم عند الحدّ ويبقى ما وسطُه داخل المنطقة. */
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import intersect from '@turf/intersect';
import lineSplit from '@turf/line-split';
import polygonToLine from '@turf/polygon-to-line';
import flatten from '@turf/flatten';

const bboxOf = (coords) => {
  let w = 180, s = 90, e = -180, n = -90;
  const walk = (c) => { if (typeof c[0] === 'number') { if (c[0] < w) w = c[0]; if (c[0] > e) e = c[0]; if (c[1] < s) s = c[1]; if (c[1] > n) n = c[1]; } else c.forEach(walk); };
  walk(coords);
  return [w, s, e, n];
};
const bbHit = (a, b) => !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);
const bbIn = (a, b) => a[0] >= b[0] && a[2] <= b[2] && a[1] >= b[1] && a[3] <= b[3];

// هل المضلّع كلُّه داخل المنطقة؟ (كلُّ رؤوس حلقته الخارجيّة داخلها — كافٍ للمباني والمضلّعات الصغيرة)
function allInside(geom, aoi) {
  const rings = geom.type === 'Polygon' ? [geom.coordinates[0]] : geom.coordinates.map((p) => p[0]);
  for (const r of rings) for (let i = 0; i < r.length; i += Math.max(1, Math.floor(r.length / 24))) if (!booleanPointInPolygon(r[i], aoi)) return false;
  return true;
}

export function aoiPolygon(aoiFC) {
  const f = aoiFC?.features?.[0];
  const t = f?.geometry?.type;
  if (t !== 'Polygon' && t !== 'MultiPolygon') return null;
  return { type: 'Feature', properties: {}, geometry: f.geometry };
}

export function clipToAOI(fc, aoi) {
  if (!aoi || !fc?.features) return fc;
  const ab = bboxOf(aoi.geometry.coordinates);
  const boundary = (() => {
    const l = polygonToLine(aoi);
    const out = [];
    for (const x of (l.type === 'FeatureCollection' ? l.features : [l])) out.push(...flatten(x).features);
    return out;
  })();
  const out = [];
  for (const f of fc.features) {
    const g = f.geometry;
    if (!g) continue;
    const fb = bboxOf(g.coordinates);
    if (!bbHit(fb, ab)) continue;
    try {
      if (g.type === 'Point') { if (booleanPointInPolygon(g.coordinates, aoi)) out.push(f); continue; }
      if (g.type === 'MultiPoint') {
        const pts = g.coordinates.filter((c) => booleanPointInPolygon(c, aoi));
        if (pts.length) out.push({ ...f, geometry: { type: 'MultiPoint', coordinates: pts } });
        continue;
      }
      if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
        if (bbIn(fb, ab) && allInside(g, aoi)) { out.push(f); continue; }
        const x = intersect({ type: 'Feature', properties: {}, geometry: g }, aoi);
        if (x?.geometry) out.push({ ...f, geometry: x.geometry });
        continue;
      }
      if (g.type === 'LineString' || g.type === 'MultiLineString') {
        const parts = [];
        for (const ln of flatten({ type: 'Feature', properties: {}, geometry: g }).features) {
          let pieces = [ln];
          for (const b of boundary) {
            const next = [];
            for (const p of pieces) { const sp = lineSplit(p, b); next.push(...(sp.features.length ? sp.features : [p])); }
            pieces = next;
          }
          for (const p of pieces) {
            const c = p.geometry.coordinates;
            const mid = c.length > 2 ? c[Math.floor(c.length / 2)] : [(c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2];
            if (booleanPointInPolygon(mid, aoi)) parts.push(c);
          }
        }
        if (parts.length) out.push({ ...f, geometry: parts.length === 1 ? { type: 'LineString', coordinates: parts[0] } : { type: 'MultiLineString', coordinates: parts } });
        continue;
      }
      out.push(f);
    } catch { if (bbIn(fb, ab)) out.push(f); }
  }
  return { ...fc, features: out };
}
