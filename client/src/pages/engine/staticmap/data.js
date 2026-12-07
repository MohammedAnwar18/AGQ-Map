/* PalNovaa Static Maps — البيانات والنمط
   كلُّ المصادر مفتوحةٌ وبلا مفاتيح: OpenFreeMap (خرائط متّجهة OSM)، Esri World Imagery،
   Overpass (طبقات OSM حسب الطلب)، Nominatim (البحث عن المكان وحدوده). */

export const OFM = 'https://tiles.openfreemap.org';
export const ESRI_SAT = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const RTL_PLUGIN = 'https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.3.0/dist/mapbox-gl-rtl-text.js';
const OSM2GEOJSON = 'https://cdn.jsdelivr.net/npm/osmtogeojson@3.0.0-beta.5/osmtogeojson.js';

/* ---------- كتالوجُ طبقات OSM الجاهزة بترميزٍ كارتوغرافيّ معياريّ ---------- */
// q: محدِّدات Overpass · kind: point|line|polygon · asPoint: تحويل المضلّعات إلى نقاط مركزيّة
export const PRESETS = {
  places:      { ar: 'المدن والبلدات', en: 'Cities & towns', kind: 'point', q: ['node["place"~"^(city|town|village)$"]'], style: { color: '#111827', radius: 3.5 }, label: 'name', labelSize: 12, omt: { layer: 'place', f: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village']]] } },
  schools:     { ar: 'المدارس', en: 'Schools', kind: 'point', asPoint: true, q: ['nwr["amenity"="school"]'], style: { color: '#2563eb', radius: 4 }, omt: { layer: 'poi', f: ['==', ['get', 'class'], 'school'] } },
  universities:{ ar: 'الجامعات والكلّيّات', en: 'Universities', kind: 'point', asPoint: true, q: ['nwr["amenity"~"^(university|college)$"]'], style: { color: '#7c3aed', radius: 5 }, omt: { layer: 'poi', f: ['==', ['get', 'class'], 'college'] } },
  hospitals:   { ar: 'المستشفيات', en: 'Hospitals', kind: 'point', asPoint: true, q: ['nwr["amenity"="hospital"]'], style: { color: '#dc2626', radius: 5 }, omt: { layer: 'poi', f: ['all', ['==', ['get', 'class'], 'hospital'], ['==', ['get', 'subclass'], 'hospital']] } },
  clinics:     { ar: 'العيادات والمراكز الصحّيّة', en: 'Clinics', kind: 'point', asPoint: true, q: ['nwr["amenity"~"^(clinic|doctors)$"]', 'nwr["healthcare"="centre"]'], style: { color: '#f43f5e', radius: 3.6 }, omt: { layer: 'poi', f: ['all', ['==', ['get', 'class'], 'hospital'], ['!=', ['get', 'subclass'], 'hospital']] } },
  pharmacies:  { ar: 'الصيدليّات', en: 'Pharmacies', kind: 'point', asPoint: true, q: ['nwr["amenity"="pharmacy"]'], style: { color: '#10b981', radius: 3.2 }, omt: { layer: 'poi', f: ['==', ['get', 'class'], 'pharmacy'] } },
  mosques:     { ar: 'المساجد', en: 'Mosques', kind: 'point', asPoint: true, q: ['nwr["amenity"="place_of_worship"]["religion"="muslim"]'], style: { color: '#059669', radius: 3.8 }, omt: { layer: 'poi', f: ['==', ['get', 'class'], 'place_of_worship'] } },
  churches:    { ar: 'الكنائس', en: 'Churches', kind: 'point', asPoint: true, q: ['nwr["amenity"="place_of_worship"]["religion"="christian"]'], style: { color: '#9333ea', radius: 3.8 }, omt: { layer: 'poi', f: ['==', ['get', 'class'], 'place_of_worship'] } },
  government:  { ar: 'المباني الحكوميّة والبلديّات', en: 'Government', kind: 'point', asPoint: true, q: ['nwr["office"="government"]', 'nwr["amenity"="townhall"]'], style: { color: '#0f766e', radius: 4 }, omt: { layer: 'poi', f: ['==', ['get', 'class'], 'town_hall'] } },
  police:      { ar: 'الشرطة والدفاع المدنيّ', en: 'Police & fire', kind: 'point', asPoint: true, q: ['nwr["amenity"~"^(police|fire_station)$"]'], style: { color: '#1e3a8a', radius: 4 }, omt: { layer: 'poi', f: ['in', ['get', 'class'], ['literal', ['police', 'fire_station']]] } },
  fuel:        { ar: 'محطّات الوقود', en: 'Fuel stations', kind: 'point', asPoint: true, q: ['nwr["amenity"="fuel"]'], style: { color: '#ea580c', radius: 3.6 }, omt: { layer: 'poi', f: ['==', ['get', 'class'], 'fuel'] } },
  hotels:      { ar: 'الفنادق', en: 'Hotels', kind: 'point', asPoint: true, q: ['nwr["tourism"~"^(hotel|guest_house|hostel)$"]'], style: { color: '#db2777', radius: 3.8 }, omt: { layer: 'poi', f: ['==', ['get', 'class'], 'lodging'] } },
  heritage:    { ar: 'المواقع الأثريّة والتاريخيّة', en: 'Heritage sites', kind: 'point', asPoint: true, q: ['nwr["historic"~"^(archaeological_site|monument|castle|ruins|memorial)$"]'], style: { color: '#92400e', radius: 4 }, omt: { layer: 'poi', f: ['in', ['get', 'class'], ['literal', ['monument', 'castle', 'archaeological_site', 'memorial', 'ruins']]] } },
  tourism:     { ar: 'المعالم السياحيّة', en: 'Attractions', kind: 'point', asPoint: true, q: ['nwr["tourism"~"^(attraction|museum|viewpoint)$"]'], style: { color: '#c026d3', radius: 4 }, omt: { layer: 'poi', f: ['in', ['get', 'class'], ['literal', ['attraction', 'museum', 'viewpoint']]] } },
  shops:       { ar: 'المحالّ التجاريّة', en: 'Shops', kind: 'point', asPoint: true, q: ['node["shop"]'], style: { color: '#f59e0b', radius: 2.6 }, omt: { layer: 'poi', f: ['==', ['get', 'class'], 'shop'] } },
  restaurants: { ar: 'المطاعم والمقاهي', en: 'Restaurants & cafés', kind: 'point', asPoint: true, q: ['nwr["amenity"~"^(restaurant|cafe|fast_food)$"]'], style: { color: '#e11d48', radius: 3 }, omt: { layer: 'poi', f: ['in', ['get', 'class'], ['literal', ['restaurant', 'cafe', 'fast_food']]] } },
  bus:         { ar: 'مواقف المواصلات', en: 'Bus stops & stations', kind: 'point', asPoint: true, q: ['node["highway"="bus_stop"]', 'nwr["amenity"="bus_station"]'], style: { color: '#0891b2', radius: 3 }, omt: { layer: 'poi', f: ['==', ['get', 'class'], 'bus'] } },
  roads_major: { ar: 'الطرق الرئيسيّة', en: 'Major roads', kind: 'line', q: ['way["highway"~"^(motorway|trunk|primary|secondary)$"]'], style: { color: '#c2410c', width: 2.6, casing: '#ffffff' }, label: 'name', omt: { layer: 'transportation', f: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary']]] } },
  roads:       { ar: 'شبكة الطرق', en: 'Road network', kind: 'line', q: ['way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)$"]'], style: { color: '#6b7280', width: 1.2 }, omt: { layer: 'transportation', f: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor']]] } },
  rivers:      { ar: 'الأودية والمجاري المائيّة', en: 'Streams & wadis', kind: 'line', q: ['way["waterway"~"^(river|stream|wadi|canal)$"]'], style: { color: '#0284c7', width: 1.4 }, omt: { layer: 'waterway', f: ['in', ['get', 'class'], ['literal', ['river', 'stream', 'canal']]] } },
  water:       { ar: 'المسطّحات المائيّة', en: 'Water bodies', kind: 'polygon', q: ['nwr["natural"="water"]', 'nwr["landuse"="reservoir"]'], style: { color: '#60a5fa', opacity: 0.75, stroke: '#2563eb' }, omt: { layer: 'water', f: true } },
  parks:       { ar: 'الحدائق والمتنزّهات', en: 'Parks', kind: 'polygon', q: ['nwr["leisure"~"^(park|garden|playground)$"]'], style: { color: '#4ade80', opacity: 0.6, stroke: '#16a34a' }, omt: { layer: 'park', f: true } },
  forest:      { ar: 'الأحراش والغابات', en: 'Forest & woodland', kind: 'polygon', q: ['nwr["landuse"="forest"]', 'nwr["natural"="wood"]'], style: { color: '#15803d', opacity: 0.5, stroke: '#166534' }, omt: { layer: 'landcover', f: ['==', ['get', 'class'], 'wood'] } },
  orchards:    { ar: 'البساتين وكروم الزيتون', en: 'Orchards & olive groves', kind: 'polygon', q: ['nwr["landuse"~"^(orchard|vineyard)$"]'], style: { color: '#84cc16', opacity: 0.45, stroke: '#4d7c0f' }, omt: { layer: 'landcover', f: ['in', ['get', 'subclass'], ['literal', ['orchard', 'vineyard']]] } },
  farmland:    { ar: 'الأراضي الزراعيّة', en: 'Farmland', kind: 'polygon', q: ['nwr["landuse"~"^(farmland|farmyard|greenhouse_horticulture)$"]'], style: { color: '#fde68a', opacity: 0.55, stroke: '#ca8a04' }, omt: { layer: 'landcover', f: ['==', ['get', 'class'], 'farmland'] } },
  residential: { ar: 'المناطق السكنيّة', en: 'Residential areas', kind: 'polygon', q: ['nwr["landuse"="residential"]'], style: { color: '#fca5a5', opacity: 0.4, stroke: '#ef4444' }, omt: { layer: 'landuse', f: ['==', ['get', 'class'], 'residential'] } },
  industrial:  { ar: 'المناطق الصناعيّة', en: 'Industrial areas', kind: 'polygon', q: ['nwr["landuse"="industrial"]'], style: { color: '#c4b5fd', opacity: 0.5, stroke: '#7c3aed' }, omt: { layer: 'landuse', f: ['==', ['get', 'class'], 'industrial'] } },
  buildings:   { ar: 'المباني', en: 'Buildings', kind: 'polygon', q: ['way["building"]'], style: { color: '#9ca3af', opacity: 0.85, stroke: '#6b7280', strokeWidth: 0.4 }, heavy: true, omt: { layer: 'building', f: true } },
  cemeteries:  { ar: 'المقابر', en: 'Cemeteries', kind: 'polygon', q: ['nwr["landuse"="cemetery"]', 'nwr["amenity"="grave_yard"]'], style: { color: '#a8a29e', opacity: 0.55, stroke: '#57534e' }, omt: { layer: 'landuse', f: ['==', ['get', 'class'], 'cemetery'] } },
};

/* ---------- محمّلات ---------- */
const scripts = {};
export const loadScript = (url) => (scripts[url] ||= new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = url; s.async = true; s.onload = ok; s.onerror = () => { delete scripts[url]; no(new Error('load ' + url)); };
  document.head.appendChild(s);
}));

let mlPromise = null;
export function loadMapLibre() {
  return (mlPromise ||= (async () => {
    const [{ default: maplibregl }] = await Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl.css')]);
    try {
      if (maplibregl.getRTLTextPluginStatus?.() === 'unavailable') maplibregl.setRTLTextPlugin(RTL_PLUGIN, true);
    } catch { /* مرّةً واحدة */ }
    return maplibregl;
  })());
}
export async function loadProj4() {
  if (!window.proj4) { const m = await import('proj4'); window.proj4 = m.default || m; }
  if (!window.proj4.defs('EPSG:28191')) {
    window.proj4.defs('EPSG:28191', '+proj=cass +lat_0=31.73409694444445 +lon_0=35.21208055555556 +x_0=170251.555 +y_0=126867.909 +ellps=clrk80 +towgs84=-275.722,94.7824,340.894,-8.001,-4.42,-11.821,1 +units=m +no_defs');
  }
  return window.proj4;
}

/* ---------- البحث عن المكان (Nominatim) ---------- */
// ترتيبٌ ذكيّ: الحدودُ والأماكنُ المأهولة أوّلاً (لا الشوارع والمحالّ التي تحمل الاسم نفسه)
const nomCache = new Map();
const PS_RE = /[،,]\s*(فلسطين|Palestine|State of Palestine)\s*$/i;
async function nominatim(q, lang, extra = '') {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&polygon_geojson=1&polygon_threshold=0.0005&accept-language=${lang}${extra}&q=${encodeURIComponent(q)}`;
  const r = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('geocode ' + r.status);
  return r.json();
}
// المحافظاتُ الفلسطينيّة: الأسماءُ العربيّة القصيرة لا تطابق أسماء OSM الرسميّة، والإنجليزيّة تطابق
const GOV = [[/شمال غز/, 'North Gaza'], [/دير البلح/, 'Deir al-Balah'], [/خان ?يونس/, 'Khan Yunis'], [/رفح/, 'Rafah'], [/غز/, 'Gaza'],
  [/جنين/, 'Jenin'], [/طوباس/, 'Tubas'], [/طولكرم/, 'Tulkarm'], [/نابلس/, 'Nablus'], [/قلقيل/, 'Qalqilya'], [/سلفيت/, 'Salfit'],
  [/رام الله|البيرة/, 'Ramallah and al-Bireh'], [/أريحا|اريحا/, 'Jericho'], [/بيت لحم/, 'Bethlehem'], [/الخليل/, 'Hebron']];
export async function geocode(q, lang = 'ar') {
  const key = `${lang}|${q}`;
  if (nomCache.has(key)) return nomCache.get(key);
  const raw = [];
  if (/محافظ|governorate/i.test(q)) {
    const g = GOV.find(([re]) => re.test(q));
    if (g) raw.push(...await nominatim(`${g[1]} Governorate`, lang, '&countrycodes=ps').catch(() => []));
  }
  const stripped = q.replace(PS_RE, '').trim();
  if (stripped !== q && !raw.some((x) => /boundary/.test(x.category || x.class))) raw.push(...await nominatim(stripped, lang, '&countrycodes=ps').catch(() => []));
  if (raw.filter((x) => /boundary|place/.test(x.category || x.class)).length === 0) raw.push(...await nominatim(q, lang).catch(() => []));
  const seen = new Set();
  const list = raw.map((x) => {
    const cls = x.category || x.class;
    const poly = x.geojson && /Polygon/.test(x.geojson.type);
    const score = (poly ? 2 : 0) + (/boundary|place/.test(cls) ? 3 : 0) + (+x.importance || 0) * 3 - (/highway|shop|amenity|building|office|tourism/.test(cls) ? 4 : 0);
    return {
      name: x.display_name, short: x.name || x.display_name.split(',')[0],
      bbox: [+x.boundingbox[2], +x.boundingbox[0], +x.boundingbox[3], +x.boundingbox[1]],
      center: [+x.lon, +x.lat], geojson: poly ? x.geojson : null, type: x.type, cls, score, id: x.osm_type + x.osm_id,
    };
  }).filter((x) => (seen.has(x.id) ? false : seen.add(x.id))).sort((a, b) => b.score - a.score);
  nomCache.set(key, list);
  return list;
}

/* ---------- الخريطةُ الدالّة: حدود الدول من Natural Earth (1:50m) ---------- */
let worldP = null;
async function loadWorld() {
  return (worldP ||= (async () => {
    await loadScript('https://cdn.jsdelivr.net/npm/topojson-client@3.1.0/dist/topojson-client.min.js');
    const topo = await fetch('https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json').then((r) => r.json());
    const fc = window.topojson.feature(topo, topo.objects.countries);
    return fc.features.map((f) => {
      const polys = f.geometry ? (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) : [];
      let w = 180, s = 90, e = -180, n = -90;
      for (const p of polys) for (const [x, y] of p[0]) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
      return { name: f.properties?.name, polys, bbox: [w, s, e, n] };
    });
  })());
}
const pip = (pt, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c; } return c; };
export async function countryOutline(lng, lat) {
  const world = await loadWorld();
  const focus = world.find((c) => c.polys.some((p) => pip([lng, lat], p[0]))) || null;
  let bb;
  if (focus) {
    const [w, s, e, n] = focus.bbox;
    const span = Math.max(e - w, n - s);
    const pad = Math.max(span * 0.35, 0.6);                 // الدول الصغيرة تُرى مع جيرانها
    bb = [w - pad, s - pad, e + pad, n + pad];
  } else bb = [lng - 4, lat - 3, lng + 4, lat + 3];
  const inter = (b) => !(b[0] > bb[2] || b[2] < bb[0] || b[1] > bb[3] || b[3] < bb[1]);
  const rings = [], focusRings = [];
  for (const c of world) {
    if (!inter(c.bbox)) continue;
    for (const p of c.polys) (c === focus ? focusRings : rings).push(p[0]);
  }
  return { bbox: bb, rings, focusRings, name: focus?.name || '' };
}

/* ---------- Overpass ---------- */
// طابورٌ واحد لطلبات Overpass (الخوادمُ العامّة تحظر الطلبات المتوازية بـ 429)
let osmQueue = Promise.resolve();
let osmDownUntil = 0;   // إن فشلت كلُّ الخوادم: لا ننتظرها مجدّداً دقيقتين (البديلُ بلاطاتٌ فوريّة)
export function fetchOSM(presetOrTags, bbox, signal) {
  const run = osmQueue.then(() => fetchOSMNow(presetOrTags, bbox, signal));
  osmQueue = run.catch(() => {});
  return run;
}
async function fetchOSMNow(presetOrTags, bbox, signal) {
  if (signal?.aborted) throw new Error('aborted');
  const pr = typeof presetOrTags === 'string' ? PRESETS[presetOrTags] : null;
  const sels = pr ? pr.q : (presetOrTags.q || []);
  const [w, s, e, n] = bbox;
  const bb = `(${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)})`;
  const body = `[out:json][timeout:50];(${sels.map((x) => x + bb + ';').join('')});out geom;`;
  const kind = pr?.kind || presetOrTags.kind, asPoint = pr?.asPoint ?? presetOrTags.asPoint;
  const cached = await cacheGet(body);
  if (cached) return normalizeFC(cached, kind, asPoint);
  if (Date.now() < osmDownUntil) throw new Error('overpass down');
  await loadScript(OSM2GEOJSON);
  // سباقٌ متدرّج: نبدأ بخادم، وبعد 5 ثوانٍ نضيف التالي… أوّلُ JSON سليمٍ يفوز
  const ctrls = [];
  const kill = () => ctrls.forEach((c) => c.abort());
  signal?.addEventListener('abort', kill);
  try {
    const j = await new Promise((resolve, reject) => {
      let pending = OVERPASS.length, done = false;
      OVERPASS.forEach((ep, i) => {
        setTimeout(async () => {
          if (done) return;
          const ac = new AbortController(); ctrls.push(ac);
          const t = setTimeout(() => ac.abort(), 22000);
          try {
            const r = await fetch(ep, { method: 'POST', body: 'data=' + encodeURIComponent(body), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ac.signal });
            if (!r.ok) throw new Error('overpass ' + r.status);
            const txt = await r.text();
            if (txt[0] !== '{') throw new Error('overpass html');
            const data = JSON.parse(txt);
            if (data.remark && /runtime error|timed out/i.test(data.remark) && !(data.elements || []).length) throw new Error('overpass remark');
            if (!done) { done = true; resolve(data); }
          } catch (er) { if (--pending === 0 && !done) { osmDownUntil = Date.now() + 120000; reject(er); } } finally { clearTimeout(t); }
        }, i * 4000);
      });
    });
    kill();
    const fc = window.osmtogeojson(j, { flatProperties: true });
    cacheSet(body, fc);
    return normalizeFC(fc, kind, asPoint);
  } finally { signal?.removeEventListener('abort', kill); }
}

/* ---------- ذاكرةُ تخزينٍ محلّيّة (IndexedDB) لنتائج OSM — 3 أيّام ---------- */
const IDB = 'pn-staticmap', STORE = 'osm', TTL = 3 * 86400e3;
let dbP = null;
// الذاكرةُ تحسينٌ فقط: أيُّ تعليقٍ أو خطأ فيها يُتجاوز خلال ثانية ونصف ولا يوقف الجلب أبداً
const within = (p, ms, fb) => Promise.race([p, new Promise((ok) => setTimeout(() => ok(fb), ms))]);
const db = () => (dbP ||= within(new Promise((ok) => {
  try {
    const rq = indexedDB.open(IDB, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
    rq.onsuccess = () => ok(rq.result); rq.onerror = () => ok(null); rq.onblocked = () => ok(null);
  } catch { ok(null); }
}), 1500, null));
async function cacheGet(k) {
  const d = await db(); if (!d) return null;
  return within(new Promise((ok) => {
    try { const rq = d.transaction(STORE).objectStore(STORE).get(k); rq.onsuccess = () => { const v = rq.result; ok(v && Date.now() - v.t < TTL ? v.fc : null); }; rq.onerror = () => ok(null); } catch { ok(null); }
  }), 1500, null);
}
async function cacheSet(k, fc) {
  const d = await db(); if (!d) return;
  try { d.transaction(STORE, 'readwrite').objectStore(STORE).put({ t: Date.now(), fc }, k); } catch { /* الحصّة ممتلئة */ }
}

// تنظيف: نوعٌ هندسيٌّ واحدٌ لكلّ طبقة، والمضلّعات ⇒ نقاطٌ مركزيّة عند الطلب
function normalizeFC(fc, kind, asPoint) {
  const feats = [];
  for (const f of fc.features || []) {
    const g = f.geometry; if (!g) continue;
    const t = g.type;
    if (kind === 'point') {
      if (t === 'Point') feats.push(f);
      else if (asPoint && /Polygon|LineString/.test(t)) feats.push({ ...f, geometry: { type: 'Point', coordinates: centroid(g) } });
    } else if (kind === 'line') { if (/LineString/.test(t)) feats.push(f); }
    else if (/Polygon/.test(t)) feats.push(f);
  }
  return { type: 'FeatureCollection', features: feats };
}
function centroid(g) {
  const pts = [];
  const walk = (c) => (typeof c[0] === 'number' ? pts.push(c) : c.forEach(walk));
  walk(g.coordinates);
  let x = 0, y = 0; for (const p of pts) { x += p[0]; y += p[1]; }
  return [x / pts.length, y / pts.length];
}

/* ---------- بديلُ النقاط: فكُّ بلاطات z14 المتّجهة (فيها كلُّ الـ POI) ضمن المنطقة ---------- */
// MapLibre لا يسمح إلا بـ tileSize=512 للمصادر المتّجهة، وطبقة poi لا تكتمل إلا في z14 —
// فنجلب بلاطات z14 للمنطقة ونفكّها بأنفسنا ثمّ نرشّحها بمرشّح الطبقة (حتى 420 بلاطة).
const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => Math.floor(((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z);
function evalF(f, p) {
  if (f === true) return true;
  const [op, a, b] = f;
  const get = (e) => (Array.isArray(e) && e[0] === 'get' ? p[e[1]] : e);
  if (op === 'all') return f.slice(1).every((x) => evalF(x, p));
  if (op === 'any') return f.slice(1).some((x) => evalF(x, p));
  if (op === '==') return get(a) === get(b);
  if (op === '!=') return get(a) !== get(b);
  if (op === 'in') return (b[0] === 'literal' ? b[1] : b).includes(get(a));
  return false;
}
let vtLibs = null;
export async function fetchOMTPoints(presetId, bbox) {
  const pr = PRESETS[presetId];
  if (!pr?.omt || pr.omt.layer !== 'poi') throw new Error('no-omt');
  const z = 14;
  const x0 = lon2x(bbox[0], z), x1 = lon2x(bbox[2], z), y0 = lat2y(bbox[3], z), y1 = lat2y(bbox[1], z);
  const n = (x1 - x0 + 1) * (y1 - y0 + 1);
  if (n > 420) throw new Error('area-too-big');
  vtLibs ||= Promise.all([import(/* @vite-ignore */ 'https://cdn.jsdelivr.net/npm/@mapbox/vector-tile@2.0.3/+esm'), import(/* @vite-ignore */ 'https://cdn.jsdelivr.net/npm/pbf@4.0.1/+esm')]);
  const [{ VectorTile }, pbfMod] = await vtLibs;
  const Pbf = pbfMod.default || pbfMod.Pbf;
  const tj = await (tileJSON ||= fetch(`${OFM}/planet`).then((r) => r.json()));
  const tpl = tj.tiles[0];
  const jobs = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push([x, y]);
  const feats = [], seen = new Set();
  let i = 0;
  const worker = async () => {
    while (i < jobs.length) {
      const [x, y] = jobs[i++];
      try {
        const buf = await fetch(tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y)).then((r) => (r.ok ? r.arrayBuffer() : null));
        if (!buf) continue;
        const L = new VectorTile(new Pbf(buf)).layers.poi;
        if (!L) continue;
        for (let k = 0; k < L.length; k++) {
          const f = L.feature(k);
          if (!evalF(pr.omt.f, f.properties)) continue;
          const g = f.toGeoJSON(x, y, z);
          const c = g.geometry.coordinates;
          const key = `${f.properties.name || ''}|${c[0].toFixed(5)},${c[1].toFixed(5)}`;
          if (seen.has(key)) continue; seen.add(key);
          feats.push({ type: 'Feature', properties: f.properties, geometry: { type: 'Point', coordinates: c } });
        }
      } catch { /* بلاطةٌ واحدة لا تُفشل الكلّ */ }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return { type: 'FeatureCollection', features: feats };
}

/* ---------- بياناتُ PalNovaa الرسميّة (data.palnovaa.com) ----------
   حدودُ البلدات الرسميّة، ومناطقُ أوسلو، ونسخُ الطبقات المنقّحة لكلّ بلدة — كلّها مقصوصةٌ على الخادم. */
const DATA_BASE = String(import.meta.env.VITE_DATA_API || '');
export const PN_DATA = (/^https?:\/\//.test(DATA_BASE) ? DATA_BASE.replace(/\/+$/, '') : 'https://data.palnovaa.com/api') + '/data';
export const ZONE_AR = { A: 'منطقة أ', B: 'منطقة ب', C: 'منطقة ج', H1: 'منطقة H1', H2: 'منطقة H2' };
export async function fetchPNArea({ id, place, zone }, signal) {
  const q = new URLSearchParams();
  if (id) q.set('in', id); else if (place) q.set('place', place);
  if (zone) q.set('zone', zone);
  const r = await fetch(`${PN_DATA}/area?${q}`, { signal });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.reason || j.error || 'area ' + r.status);
  return j;
}
// كتالوجُ المكتبة لمنطقةٍ بعينها: نسخُ البلدة بدل العامّة، ولا نسخَ لبلداتٍ أخرى (نفس منطق الخادم)
let catP = null;
export async function fetchPNCatalog(placeId) {
  catP ||= fetch(`${PN_DATA}/layers`).then((r) => r.json()).then((j) => (Array.isArray(j) ? j : (j.layers || []))).catch((e) => { catP = null; throw e; });
  const rows = (await catP).filter((l) => l && l.slug && Number(l.feature_count) > 0 && !l.is_boundary);
  const id = placeId ? String(placeId) : null;
  const variants = new Set(rows.filter((l) => id && l.slug.endsWith(`_in${id}`)).map((l) => l.slug.replace(/_in\d+$/, '')));
  return rows.filter((l) => { const m = l.slug.match(/_in(\d+)$/); return m ? id && m[1] === id : !variants.has(l.slug); })
    .map((l) => ({ slug: l.slug, name: String(l.name_ar || l.slug).split('|').pop().replace(/\s*—\s*[^—]+$/, '').trim() || l.slug,
      kind: /Point/i.test(l.geometry_type) ? 'point' : /Line/i.test(l.geometry_type) ? 'line' : 'polygon', count: l.feature_count, town: !!l.slug.match(/_in\d+$/) }));
}
// البحث عن منطقة دراسة في حدود المكتبة الرسميّة فقط (لا Nominatim/OSM)
export async function searchPNPlaces(q) {
  const r = await fetch(`${PN_DATA}/places?limit=10&q=${encodeURIComponent(String(q).slice(0, 120))}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.reason || j.error || 'places ' + r.status);
  return (j.places || []).map((p) => ({ id: String(p.id), short: p.name, name: String(p.layer_name || '').split('|').pop().trim() + (p.area_km2 ? ` · ${p.area_km2} كم²` : '') }));
}
export async function fetchPNLayer(slug, aoi, bbox, signal) {
  const q = new URLSearchParams({ layer: slug, limit: '20000' });
  if (aoi?.id) { q.set('in', aoi.id); if (aoi.zone) q.set('zone', aoi.zone); }
  else if (bbox) q.set('bbox', bbox.map((x) => x.toFixed(5)).join(','));
  const r = await fetch(`${PN_DATA}/query?${q}`, { signal });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.reason || j.error || 'pn ' + r.status);
  return { type: 'FeatureCollection', features: (j.features || []).filter((f) => f.geometry) };
}

/* ---------- مجموعاتُ بيانات المستخدم ---------- */
export async function fetchDataset(apiBase, slug) {
  const r = await fetch(`${apiBase}/engine/datasets/${slug}/data`);
  if (!r.ok) throw new Error('dataset ' + r.status);
  const ct = r.headers.get('content-type') || '';
  if (/csv|text\/plain/.test(ct)) return csvToFC(await r.text());
  return r.json();
}
function csvToFC(txt) {
  const rows = txt.trim().split(/\r?\n/); const head = rows.shift().split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  const li = head.findIndex((h) => /^(lat|latitude|y|خط_العرض)$/i.test(h)); const lo = head.findIndex((h) => /^(lon|lng|long|longitude|x|خط_الطول)$/i.test(h));
  const features = [];
  for (const r of rows) {
    const c = r.split(','); const lat = +c[li], lon = +c[lo];
    if (!isFinite(lat) || !isFinite(lon)) continue;
    const p = {}; head.forEach((h, i) => { p[h] = c[i]; });
    features.push({ type: 'Feature', properties: p, geometry: { type: 'Point', coordinates: [lon, lat] } });
  }
  return { type: 'FeatureCollection', features };
}
export function geomKind(fc) {
  const c = { point: 0, line: 0, polygon: 0 };
  for (const f of fc.features || []) { const t = f.geometry?.type || ''; if (/Point/.test(t)) c.point++; else if (/Line/.test(t)) c.line++; else if (/Polygon/.test(t)) c.polygon++; }
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0][0];
}
export function fcBBox(fc) {
  let w = 180, s = 90, e = -180, n = -90, any = false;
  const walk = (c) => { if (typeof c[0] === 'number') { any = true; w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]); } else c.forEach(walk); };
  for (const f of fc.features || []) if (f.geometry) walk(f.geometry.coordinates);
  return any ? [w, s, e, n] : null;
}
export const propKeys = (fc) => { const s = new Set(); (fc.features || []).slice(0, 200).forEach((f) => Object.keys(f.properties || {}).forEach((k) => s.add(k))); return [...s]; };
export function distinctValues(fc, field, max = 12) {
  const m = new Map();
  for (const f of fc.features || []) { const v = f.properties?.[field]; if (v == null || v === '') continue; m.set(String(v), (m.get(String(v)) || 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([v]) => v);
}
// لوحةٌ نوعيّة مميّزة ومتّسقة للتصنيف (ColorBrewer Set2/Dark2 ممزوجة)
export const QUAL = ['#1b9e77', '#d95f02', '#7570b3', '#e7298a', '#66a61e', '#e6ab02', '#a6761d', '#1f78b4', '#b2df8a', '#fb9a99', '#cab2d6', '#666666'];

/* =====================================================================
   بناءُ نمط MapLibre
   ===================================================================== */
const styleCache = {};
let tileJSON = null;
async function baseStyle(name) {
  if (!styleCache[name]) styleCache[name] = fetch(`${OFM}/styles/${name}`).then((r) => r.json());
  return JSON.parse(JSON.stringify(await styleCache[name]));
}
const labelExpr = (lang) => (lang === 'en'
  ? ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']]
  : ['coalesce', ['get', 'name:ar'], ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']]);   // بلا عبريّة حين يغيب الاسم العربيّ
function relabel(layers, spec) {
  for (const l of layers) {
    if (l.type !== 'symbol' || !l.layout) continue;
    const tf = l.layout['text-field'];
    if (tf && JSON.stringify(tf).includes('name')) l.layout['text-field'] = labelExpr(spec.lang);
    if (!spec.basemap.labels) { l.layout.visibility = 'none'; }
    if (spec.basemap.labelScale && spec.basemap.labelScale !== 1 && l.layout['text-size'] != null) {
      const ts = l.layout['text-size'];
      l.layout['text-size'] = typeof ts === 'number' ? ts * spec.basemap.labelScale : ['*', ts, spec.basemap.labelScale];
    }
    // الأيقوناتُ النقطيّة للأساس تزحم الخرائط المطبوعة
    if (spec.basemap.poi === false && /poi/.test(l.id)) l.layout.visibility = 'none';
  }
  return layers;
}

export async function buildStyle(spec, layerData, aoiFC) {
  const bk = spec.basemap.kind;
  let style;
  if (bk === 'vector' || bk === 'light') {
    style = await baseStyle(bk === 'light' ? 'positron' : 'liberty');
    relabel(style.layers, spec);
  } else {
    style = { version: 8, glyphs: `${OFM}/fonts/{fontstack}/{range}.pbf`, sources: {}, layers: [] };
    style.layers.push({ id: 'bg', type: 'background', paint: { 'background-color': bk === 'plain' ? (spec.basemap.color || '#ffffff') : '#0b0d10' } });
    if (bk === 'satellite' || bk === 'hybrid') {
      style.sources.sat = { type: 'raster', tiles: [ESRI_SAT], tileSize: 256, maxzoom: 19, attribution: 'Esri World Imagery' };
      style.layers.push({ id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-saturation': spec.basemap.satSaturation ?? 0, 'raster-brightness-max': spec.basemap.satBrightness ?? 1 } });
    }
    if (bk === 'hybrid' && spec.basemap.labels) {
      const lib = await baseStyle('liberty');
      style.sources.openmaptiles = lib.sources.openmaptiles;
      style.sprite = lib.sprite;
      const keep = lib.layers.filter((l) => l.type === 'symbol' && !/poi|highway-shield|road_shield|oneway/.test(l.id));
      for (const l of relabel(keep, spec)) {
        l.paint = { ...(l.paint || {}), 'text-color': '#ffffff', 'text-halo-color': 'rgba(0,0,0,.85)', 'text-halo-width': 1.4 };
        style.layers.push(l);
      }
    }
  }
  const glyphFont = (bold) => [bold ? 'Noto Sans Bold' : 'Noto Sans Regular'];

  // قناعُ ما خارج منطقة الدراسة + حدودُها
  if (aoiFC && spec.aoi) {
    style.sources.aoi = { type: 'geojson', data: aoiFC };
    if (spec.aoi.mask) {
      const world = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
      const holes = [];
      for (const f of aoiFC.features) {
        const g = f.geometry;
        const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
        for (const p of polys) holes.push(p[0]);
      }
      style.sources.aoimask = { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [world, ...holes] } } };
      style.layers.push({ id: 'aoi-mask', type: 'fill', source: 'aoimask', paint: { 'fill-color': spec.aoi.maskColor || '#ffffff', 'fill-opacity': spec.aoi.maskOpacity ?? 0.6 } });
    }
  }
  // طبقاتُ البيانات (المضلّعات ← الخطوط ← النقاط ← التسميات)
  const order = { polygon: 0, line: 1, point: 2 };
  // طبقاتٌ تعذّر جلبُها من Overpass تُرسم مباشرةً من بلاطات OpenFreeMap المتّجهة (نفس الترميز)
  const tileLayers = spec.layers.filter((l) => l.visible && l.tileMode && PRESETS[l.source?.preset]?.omt);
  if (tileLayers.length && !style.sources.openmaptiles) style.sources.openmaptiles = { type: 'vector', url: `${OFM}/planet` };
  const vis = spec.layers.filter((l) => l.visible && (layerData[l.id] || tileLayers.includes(l))).sort((a, b) => order[a.kind] - order[b.kind]);
  const labelLayers = [];
  for (const ly of vis) {
    const sid = 'd_' + ly.id;
    const tm = tileLayers.includes(ly) && !layerData[ly.id];
    const src = tm ? { source: 'openmaptiles', 'source-layer': PRESETS[ly.source.preset].omt.layer, ...(PRESETS[ly.source.preset].omt.f === true ? {} : { filter: PRESETS[ly.source.preset].omt.f }) } : { source: sid };
    if (!tm) style.sources[sid] = { type: 'geojson', data: layerData[ly.id] };
    const st = ly.style || {};
    const color = ly.classify?.field && ly.classify.classes?.length
      ? ['match', ['to-string', ['get', ly.classify.field]], ...ly.classify.classes.flatMap((c) => [String(c.value), c.color]), st.color || '#888']
      : (st.color || '#2563eb');
    if (ly.kind === 'polygon') {
      style.layers.push({ id: sid + '-f', type: 'fill', ...src, paint: { 'fill-color': color, 'fill-opacity': st.opacity ?? 0.55 } });
      style.layers.push({ id: sid + '-o', type: 'line', ...src, paint: { 'line-color': st.stroke || color, 'line-width': st.strokeWidth ?? 0.8, 'line-opacity': 0.95 } });
    } else if (ly.kind === 'line') {
      if (st.casing) style.layers.push({ id: sid + '-c', type: 'line', ...src, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': st.casing, 'line-width': (st.width || 2) + 1.6 } });
      style.layers.push({ id: sid + '-l', type: 'line', ...src, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': color, 'line-width': st.width || 2, ...(st.dash ? { 'line-dasharray': st.dash } : {}) } });
    } else {
      style.layers.push({ id: sid + '-p', type: 'circle', ...src, paint: { 'circle-color': color, 'circle-radius': st.radius || 4, 'circle-stroke-color': st.stroke || '#ffffff', 'circle-stroke-width': st.strokeWidth ?? 1.1, 'circle-opacity': st.opacity ?? 1 } });
    }
    if (ly.label?.on && ly.label.field) {
      labelLayers.push({
        id: sid + '-t', type: 'symbol', ...src,
        layout: {
          'text-field': ly.label.field === 'name' ? ['coalesce', ['get', spec.lang === 'en' ? 'name:en' : 'name:ar'], ['get', 'name'], ['get', '_name']] : ['to-string', ['get', ly.label.field]],
          'text-font': glyphFont(ly.label.bold !== false), 'text-size': ly.label.size || 11,
          ...(ly.kind === 'line' ? { 'symbol-placement': 'line', 'text-max-angle': 30 } : { 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': ly.kind === 'point' ? 0.75 : 0, 'text-justify': 'auto' }),
          'text-padding': 3, 'text-max-width': 9,
        },
        paint: { 'text-color': ly.label.color || '#111827', 'text-halo-color': ly.label.halo || 'rgba(255,255,255,.95)', 'text-halo-width': 1.5 },
      });
    }
  }
  // طبقاتُ البلاطات الاحتياطيّة لا تُقصّ ⇒ على الخلفيّة السادة نغطّي ما خارج المنطقة بلونها (لا شيء خارج الحدود)
  if (aoiFC && bk === 'plain' && vis.some((l) => tileLayers.includes(l) && !layerData[l.id])) {
    const world = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
    const holes = [];
    for (const f of aoiFC.features) { const g = f.geometry; for (const pl of (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [])) holes.push(pl[0]); }
    style.sources.aoicut = { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [world, ...holes] } } };
    style.layers.push({ id: 'aoi-cut', type: 'fill', source: 'aoicut', paint: { 'fill-color': spec.basemap.color || '#ffffff', 'fill-opacity': 1 } });
  }
  if (aoiFC && spec.aoi?.outline) {
    style.layers.push({ id: 'aoi-casing', type: 'line', source: 'aoi', paint: { 'line-color': '#ffffff', 'line-width': (spec.aoi.width || 2) + 2, 'line-opacity': 0.8 } });
    style.layers.push({ id: 'aoi-line', type: 'line', source: 'aoi', paint: { 'line-color': spec.aoi.color || '#111827', 'line-width': spec.aoi.width || 2, 'line-dasharray': [3, 1.6] } });
  }
  style.layers.push(...labelLayers);
  return style;
}
