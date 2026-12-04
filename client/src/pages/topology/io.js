/* PalNovaa Topology — قراءة الملفّات وتصديرها (كلّه في المتصفّح، لا رفع لأيّ خادم)
   القراءة: GeoJSON · Shapefile (zip، أو shp+dbf+prj معاً) · KML/KMZ
   التصدير: GeoJSON · Shapefile (zip: shp/shx/dbf/prj/cpg) · KML — كلّها WGS84 */
import shp from 'shpjs';
import proj4 from 'proj4';
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';

/* ---------- أنظمة الإحداثيّات الشائعة في فلسطين (للكشف عن ملفّاتٍ بلا تعريف) ---------- */
const DEFS = {
  'EPSG:28191': '+proj=cass +lat_0=31.73409694444445 +lon_0=35.21208055555556 +x_0=170251.555 +y_0=126867.909 +a=6378300.789 +b=6356566.435 +towgs84=-275.722,94.7824,340.894,-8.001,-4.42,-11.821,1 +units=m +no_defs',
  'EPSG:28193': '+proj=cass +lat_0=31.73409694444445 +lon_0=35.21208055555556 +x_0=170251.555 +y_0=1126867.909 +a=6378300.789 +b=6356566.435 +towgs84=-275.722,94.7824,340.894,-8.001,-4.42,-11.821,1 +units=m +no_defs',
  'EPSG:2039': '+proj=tmerc +lat_0=31.73439361111111 +lon_0=35.20451694444445 +k=1.0000067 +x_0=219529.584 +y_0=626907.39 +ellps=GRS80 +towgs84=-24.0024,-17.1032,-17.8444,-0.33077,-1.85269,1.66969,5.4262 +units=m +no_defs',
  'EPSG:32636': '+proj=utm +zone=36 +datum=WGS84 +units=m +no_defs',
  'EPSG:32637': '+proj=utm +zone=37 +datum=WGS84 +units=m +no_defs',
};
for (const [k, v] of Object.entries(DEFS)) { try { if (!proj4.defs(k)) proj4.defs(k, v); } catch { /* */ } }
const CRS_NAMES = { 'EPSG:28191': 'فلسطين 1923 (Palestine Grid)', 'EPSG:28193': 'فلسطين 1923 (Israeli CS Grid)', 'EPSG:2039': 'ITM الإسرائيليّة', 'EPSG:32636': 'UTM 36N', 'EPSG:32637': 'UTM 37N', 'EPSG:3857': 'Web Mercator' };

const eachCoord = (g, fn) => {
  if (!g) return;
  if (g.type === 'GeometryCollection') { g.geometries.forEach((x) => eachCoord(x, fn)); return; }
  const walk = (c) => (typeof c[0] === 'number' ? fn(c) : c.forEach(walk));
  if (g.coordinates) walk(g.coordinates);
};
const mapGeom = (g, fn) => {
  if (!g) return g;
  if (g.type === 'GeometryCollection') return { ...g, geometries: g.geometries.map((x) => mapGeom(x, fn)) };
  const walk = (c) => (typeof c[0] === 'number' ? fn(c) : c.map(walk));
  return { ...g, coordinates: walk(g.coordinates) };
};
function bboxOf(fc) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  fc.features.forEach((f) => eachCoord(f.geometry, (c) => { if (c[0] < x0) x0 = c[0]; if (c[0] > x1) x1 = c[0]; if (c[1] < y0) y0 = c[1]; if (c[1] > y1) y1 = c[1]; }));
  return [x0, y0, x1, y1];
}
const isLonLat = (b) => b[0] >= -180.5 && b[2] <= 180.5 && b[1] >= -90.5 && b[3] <= 90.5;

// ملفٌّ بإحداثيّاتٍ مُسقطة: نقرأ crs إن وُجد، وإلّا نجرّب أنظمة المنطقة ونختار ما يقع داخل فلسطين
function ensureWgs(fc) {
  const b = bboxOf(fc);
  if (!Number.isFinite(b[0])) throw new Error('لا إحداثيّات في الملفّ');
  if (isLonLat(b)) return { fc, note: null };
  let code = null;
  const named = fc.crs?.properties?.name || '';
  const m = /EPSG:{1,2}(\d+)/i.exec(named);
  if (m && (proj4.defs(`EPSG:${m[1]}`))) code = `EPSG:${m[1]}`;
  if (!code) {
    const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    for (const k of ['EPSG:28191', 'EPSG:2039', 'EPSG:28193', 'EPSG:32636', 'EPSG:3857']) {
      try { const [lon, lat] = proj4(k, 'EPSG:4326', [cx, cy]); if (lon > 33.8 && lon < 36.8 && lat > 29 && lat < 33.8) { code = k; break; } } catch { /* */ }
    }
  }
  if (!code) throw new Error('الإحداثيّات ليست جغرافيّة ولم نتعرّف على نظامها — صدّر الملفّ بـ WGS84 أو أرفق ملفّ ‎.prj');
  const conv = proj4(code, 'EPSG:4326');
  const out = { type: 'FeatureCollection', features: fc.features.map((f) => ({ ...f, geometry: mapGeom(f.geometry, (c) => conv.forward([c[0], c[1]])) })) };
  return { fc: out, note: `حُوّلت الإحداثيّات من ${CRS_NAMES[code] || code} إلى WGS84` };
}

function normalizeGeoJSON(j) {
  if (!j) throw new Error('ملفٌّ فارغ');
  if (j.type === 'FeatureCollection') return { type: 'FeatureCollection', crs: j.crs, features: (j.features || []).filter((f) => f && f.geometry) };
  if (j.type === 'Feature') return { type: 'FeatureCollection', features: [j] };
  if (j.type && j.coordinates) return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: j }] };
  if (j.type === 'GeometryCollection') return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: j }] };
  throw new Error('ليس GeoJSON صالحاً');
}

/* ---------- KML ---------- */
function kmlCoords(txt) {
  return String(txt || '').trim().split(/\s+/).map((t) => t.split(',').map(Number)).filter((c) => c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1])).map((c) => [c[0], c[1]]);
}
function kmlGeom(el) {
  const tag = el.localName;
  if (tag === 'Point') { const c = kmlCoords(el.getElementsByTagName('coordinates')[0]?.textContent)[0]; return c ? { type: 'Point', coordinates: c } : null; }
  if (tag === 'LineString') { const c = kmlCoords(el.getElementsByTagName('coordinates')[0]?.textContent); return c.length >= 2 ? { type: 'LineString', coordinates: c } : null; }
  if (tag === 'Polygon') {
    const ring = (q) => { const r = el.getElementsByTagName(q)[0]; return r ? kmlCoords(r.getElementsByTagName('coordinates')[0]?.textContent) : null; };
    const outer = ring('outerBoundaryIs'); if (!outer || outer.length < 4) return null;
    const holes = [...el.getElementsByTagName('innerBoundaryIs')].map((r) => kmlCoords(r.getElementsByTagName('coordinates')[0]?.textContent)).filter((r) => r.length >= 4);
    return { type: 'Polygon', coordinates: [outer, ...holes] };
  }
  if (tag === 'MultiGeometry') {
    const gs = [...el.children].map(kmlGeom).filter(Boolean);
    return gs.length ? { type: 'GeometryCollection', geometries: gs } : null;
  }
  return null;
}
function parseKML(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('ملفّ KML غير صالح');
  const features = [];
  for (const pm of doc.getElementsByTagName('Placemark')) {
    const props = {};
    const nm = [...pm.children].find((c) => c.localName === 'name'); if (nm) props.name = nm.textContent.trim();
    const ds = [...pm.children].find((c) => c.localName === 'description'); if (ds) props.description = ds.textContent.trim();
    for (const d of pm.getElementsByTagName('Data')) props[d.getAttribute('name')] = d.getElementsByTagName('value')[0]?.textContent ?? '';
    for (const d of pm.getElementsByTagName('SimpleData')) props[d.getAttribute('name')] = d.textContent;
    const gEl = [...pm.children].find((c) => ['Point', 'LineString', 'Polygon', 'MultiGeometry'].includes(c.localName));
    const geometry = gEl ? kmlGeom(gEl) : null;
    if (geometry) features.push({ type: 'Feature', properties: props, geometry });
  }
  return { type: 'FeatureCollection', features };
}

/* ---------- القراءة الموحّدة ---------- */
const ext = (n) => (n.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
const base = (n) => n.replace(/\.[^.]+$/, '');
export async function readFiles(fileList) {
  const files = [...fileList];
  const out = [];
  const groups = {};   // shp + dbf + prj + cpg بالاسم نفسه
  for (const f of files) {
    const e = ext(f.name);
    if (['shp', 'dbf', 'prj', 'cpg', 'shx'].includes(e)) { (groups[base(f.name).toLowerCase()] ||= { name: base(f.name) })[e] = f; continue; }
    try {
      if (e === 'geojson' || e === 'json') out.push({ name: base(f.name), ...ensureWgs(normalizeGeoJSON(JSON.parse(await f.text()))) });
      else if (e === 'kml') out.push({ name: base(f.name), ...ensureWgs(parseKML(await f.text())) });
      else if (e === 'kmz') {
        const z = unzipSync(new Uint8Array(await f.arrayBuffer()));
        const k = Object.keys(z).find((n) => n.toLowerCase().endsWith('.kml')); if (!k) throw new Error('KMZ بلا ملفّ KML');
        out.push({ name: base(f.name), ...ensureWgs(parseKML(strFromU8(z[k]))) });
      } else if (e === 'zip') {
        const res = await shp(await f.arrayBuffer());
        for (const fc of (Array.isArray(res) ? res : [res])) if (fc?.features?.length) out.push({ name: String(fc.fileName || base(f.name)).split('/').pop(), ...ensureWgs(normalizeGeoJSON(fc)) });
      } else out.push({ name: f.name, error: 'صيغةٌ غير مدعومة — استعمل GeoJSON أو Shapefile أو KML' });
    } catch (err) { out.push({ name: f.name, error: err?.message || 'تعذّرت القراءة' }); }
  }
  for (const g of Object.values(groups)) {
    if (!g.shp) { out.push({ name: g.name, error: 'ينقص ملفّ ‎.shp' }); continue; }
    try {
      const fc = await shp({ shp: await g.shp.arrayBuffer(), dbf: g.dbf ? await g.dbf.arrayBuffer() : undefined, prj: g.prj ? await g.prj.text() : undefined, cpg: g.cpg ? await g.cpg.text() : undefined });
      out.push({ name: g.name, ...ensureWgs(normalizeGeoJSON(fc)) });
    } catch (err) { out.push({ name: g.name, error: err?.message || 'تعذّرت قراءة Shapefile' }); }
  }
  return out;
}

/* ============================== التصدير ============================== */
export function download(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export const safeName = (s) => String(s || 'layer').replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 80) || 'layer';
export const toGeoJSON = (fc) => JSON.stringify(fc);

const esc = (s) => String(s ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);
function kmlOf(g) {
  const cs = (a) => a.map((c) => `${c[0]},${c[1]}`).join(' ');
  switch (g.type) {
    case 'Point': return `<Point><coordinates>${g.coordinates[0]},${g.coordinates[1]}</coordinates></Point>`;
    case 'LineString': return `<LineString><coordinates>${cs(g.coordinates)}</coordinates></LineString>`;
    case 'Polygon': return `<Polygon><outerBoundaryIs><LinearRing><coordinates>${cs(g.coordinates[0])}</coordinates></LinearRing></outerBoundaryIs>${g.coordinates.slice(1).map((r) => `<innerBoundaryIs><LinearRing><coordinates>${cs(r)}</coordinates></LinearRing></innerBoundaryIs>`).join('')}</Polygon>`;
    case 'MultiPoint': return `<MultiGeometry>${g.coordinates.map((c) => kmlOf({ type: 'Point', coordinates: c })).join('')}</MultiGeometry>`;
    case 'MultiLineString': return `<MultiGeometry>${g.coordinates.map((c) => kmlOf({ type: 'LineString', coordinates: c })).join('')}</MultiGeometry>`;
    case 'MultiPolygon': return `<MultiGeometry>${g.coordinates.map((c) => kmlOf({ type: 'Polygon', coordinates: c })).join('')}</MultiGeometry>`;
    default: return '';
  }
}
export function toKML(name, fc) {
  const pm = fc.features.map((f) => `<Placemark>${f.properties?.name != null ? `<name>${esc(f.properties.name)}</name>` : ''}<ExtendedData>${Object.entries(f.properties || {}).map(([k, v]) => `<Data name="${esc(k)}"><value>${esc(v)}</value></Data>`).join('')}</ExtendedData>${kmlOf(f.geometry)}</Placemark>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(name)}</name>\n${pm}\n</Document></kml>`;
}

/* ---------- Shapefile (كاتبٌ ذاتيّ: shp/shx/dbf/prj/cpg) ---------- */
const PRJ_WGS84 = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
const ringArea = (r) => { let s = 0; for (let i = 0; i < r.length - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return s / 2; };
function shpParts(g, kind) {
  // تُرجع أجزاءً (مصفوفات نقاط). المضلّعات: الحلقة الخارجيّة باتّجاه عقارب الساعة والثقوب عكسه (مواصفة ESRI)
  if (kind === 'line') return (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []).filter((p) => p.length >= 2);
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  const out = [];
  for (const p of polys) p.forEach((r, i) => { if (r.length < 4) return; const cw = ringArea(r) < 0; out.push(i === 0 ? (cw ? r : r.slice().reverse()) : (cw ? r.slice().reverse() : r)); });
  return out;
}
function dbfFields(features) {
  const keys = [...new Set(features.flatMap((f) => Object.keys(f.properties || {})))];
  const enc = new TextEncoder(); const used = new Set();
  return keys.map((k) => {
    const vals = features.map((f) => f.properties?.[k]).filter((v) => v !== null && v !== undefined && v !== '');
    let type = 'C', len = 1, dec = 0;
    if (vals.length && vals.every((v) => typeof v === 'number' && Number.isFinite(v))) {
      type = 'N';
      const ints = vals.every((v) => Number.isInteger(v));
      dec = ints ? 0 : 8; len = ints ? Math.min(18, Math.max(1, ...vals.map((v) => String(v).length))) : 24;
    } else if (vals.length && vals.every((v) => typeof v === 'boolean')) { type = 'L'; len = 1; }
    else len = Math.min(254, Math.max(1, ...vals.map((v) => enc.encode(typeof v === 'object' ? JSON.stringify(v) : String(v)).length)));
    // اسم الحقل: 10 بايت كحدٍّ أقصى دون قطع حرفٍ عربيٍّ في منتصفه، وبلا تكرار
    let nm = ''; for (const ch of k) { if (enc.encode(nm + ch).length > 10) break; nm += ch; }
    nm = nm || 'field'; let n = nm, i = 1; while (used.has(n.toLowerCase())) { const suf = String(i++); n = nm.slice(0, Math.max(1, 10 - suf.length)) + suf; } used.add(n.toLowerCase());
    return { key: k, name: n, type, len, dec };
  });
}
function writeDbf(features) {
  const fields = dbfFields(features); const enc = new TextEncoder();
  const recLen = 1 + fields.reduce((s, f) => s + f.len, 0); const hLen = 32 + fields.length * 32 + 1;
  const buf = new Uint8Array(hLen + recLen * features.length + 1); const dv = new DataView(buf.buffer);
  const d = new Date();
  buf[0] = 0x03; buf[1] = d.getFullYear() - 1900; buf[2] = d.getMonth() + 1; buf[3] = d.getDate();
  dv.setUint32(4, features.length, true); dv.setUint16(8, hLen, true); dv.setUint16(10, recLen, true); buf[29] = 0x00;
  fields.forEach((f, i) => { const o = 32 + i * 32; buf.set(enc.encode(f.name).slice(0, 10), o); buf[o + 11] = f.type.charCodeAt(0); buf[o + 16] = f.len; buf[o + 17] = f.dec; });
  buf[hLen - 1] = 0x0d;
  features.forEach((ft, r) => {
    let o = hLen + r * recLen; buf[o++] = 0x20;
    for (const f of fields) {
      const v = ft.properties?.[f.key];
      let bytes;
      if (f.type === 'N') { const s = v === null || v === undefined || v === '' ? '' : (f.dec ? Number(v).toFixed(f.dec) : String(Math.round(v))); bytes = enc.encode(s.slice(0, f.len).padStart(f.len, ' ')); }
      else if (f.type === 'L') bytes = enc.encode(v === true ? 'T' : v === false ? 'F' : '?');
      else {
        let s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
        let b = enc.encode(s); if (b.length > f.len) { while (enc.encode(s).length > f.len) s = s.slice(0, -1); b = enc.encode(s); }
        bytes = new Uint8Array(f.len).fill(0x20); bytes.set(b, 0);
      }
      buf.set(bytes, o); o += f.len;
    }
  });
  buf[buf.length - 1] = 0x1a;
  return buf;
}
export function toShapefileZip(name, fc, kind) {
  const feats = fc.features.filter((f) => f.geometry);
  const multiPt = kind === 'point' && feats.some((f) => f.geometry.type === 'MultiPoint');
  const type = kind === 'polygon' ? 5 : kind === 'line' ? 3 : multiPt ? 8 : 1;
  const recs = feats.map((f) => {
    const g = f.geometry;
    if (type === 1) { const c = g.coordinates; const b = new ArrayBuffer(20); const v = new DataView(b); v.setInt32(0, 1, true); v.setFloat64(4, c[0], true); v.setFloat64(12, c[1], true); return { b, box: [c[0], c[1], c[0], c[1]] }; }
    const parts = type === 8 ? [g.type === 'Point' ? [g.coordinates] : g.coordinates] : shpParts(g, kind);
    const ptsAll = parts.flat();
    const box = [Math.min(...ptsAll.map((c) => c[0])), Math.min(...ptsAll.map((c) => c[1])), Math.max(...ptsAll.map((c) => c[0])), Math.max(...ptsAll.map((c) => c[1]))];
    if (type === 8) {
      const b = new ArrayBuffer(40 + ptsAll.length * 16); const v = new DataView(b);
      v.setInt32(0, 8, true); box.forEach((x, i) => v.setFloat64(4 + i * 8, x, true)); v.setInt32(36, ptsAll.length, true);
      ptsAll.forEach((c, i) => { v.setFloat64(40 + i * 16, c[0], true); v.setFloat64(48 + i * 16, c[1], true); });
      return { b, box };
    }
    const b = new ArrayBuffer(44 + parts.length * 4 + ptsAll.length * 16); const v = new DataView(b);
    v.setInt32(0, type, true); box.forEach((x, i) => v.setFloat64(4 + i * 8, x, true));
    v.setInt32(36, parts.length, true); v.setInt32(40, ptsAll.length, true);
    let idx = 0; parts.forEach((p, i) => { v.setInt32(44 + i * 4, idx, true); idx += p.length; });
    const po = 44 + parts.length * 4; ptsAll.forEach((c, i) => { v.setFloat64(po + i * 16, c[0], true); v.setFloat64(po + 8 + i * 16, c[1], true); });
    return { b, box };
  }).filter((r) => r.b.byteLength);
  const tot = recs.reduce((s, r) => s + 8 + r.b.byteLength, 0);
  const shpB = new Uint8Array(100 + tot), shxB = new Uint8Array(100 + recs.length * 8);
  const bb = recs.length ? [Math.min(...recs.map((r) => r.box[0])), Math.min(...recs.map((r) => r.box[1])), Math.max(...recs.map((r) => r.box[2])), Math.max(...recs.map((r) => r.box[3]))] : [0, 0, 0, 0];
  const header = (u8, lenBytes) => { const v = new DataView(u8.buffer); v.setInt32(0, 9994, false); v.setInt32(24, lenBytes / 2, false); v.setInt32(28, 1000, true); v.setInt32(32, type, true); bb.forEach((x, i) => v.setFloat64(36 + i * 8, x, true)); };
  header(shpB, shpB.length); header(shxB, shxB.length);
  const sv = new DataView(shpB.buffer), xv = new DataView(shxB.buffer);
  let off = 100;
  recs.forEach((r, i) => {
    sv.setInt32(off, i + 1, false); sv.setInt32(off + 4, r.b.byteLength / 2, false); shpB.set(new Uint8Array(r.b), off + 8);
    xv.setInt32(100 + i * 8, off / 2, false); xv.setInt32(104 + i * 8, r.b.byteLength / 2, false);
    off += 8 + r.b.byteLength;
  });
  const n = safeName(name);
  return zipSync({ [`${n}.shp`]: shpB, [`${n}.shx`]: shxB, [`${n}.dbf`]: writeDbf(feats), [`${n}.prj`]: strToU8(PRJ_WGS84), [`${n}.cpg`]: strToU8('UTF-8') });
}
export function toCSV(rows) {
  if (!rows.length) return '';
  const keys = Object.keys(rows[0]);
  const q = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '﻿' + [keys.join(','), ...rows.map((r) => keys.map((k) => q(r[k])).join(','))].join('\n');
}
