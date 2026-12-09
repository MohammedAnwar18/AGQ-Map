/* ============================================================================
   GeoMOLG حيّ — استعلامٌ مباشر داخل حدودٍ معيّنة، بلا تنزيلٍ ولا تخزين في مكتبتنا
   ----------------------------------------------------------------------------
   /api/data/query?layer=<slug>&in=<معرّف المكان>[&bbox=][&poly=]
   حين لا تكون الطبقةُ في المكتبة لكنّها في فهرس GeoMOLG يُسأل خادمُ الوزارة الآن
   عمّا داخل الحدود وحدها، ثمّ يُقصّ الناتج بالحدّ الدقيق في PostGIS (قراءةٌ فقط).

   الأدب مع المصدر: طلبان متوازيان على الأكثر، والمتطابقُ يُدمَج، والجوابُ يبقى في
   الذاكرة وحدها (TTL) كي لا يُسأل الخادم عن الشيء نفسه مع كلّ زائر. لا قرصَ ولا قاعدة.
   ============================================================================ */
const pool = require('../config/database');
const { fetchFeatures } = require('./arcgis');
const { resolveClip } = require('./clip');

const MAX = 5000;                       // سقفُ المعالم في الجواب الواحد
const TTL = 2 * 3600e3, STALE = 24 * 3600e3;
const CACHE_BYTES = 100e6, ITEM_BYTES = 8e6;
const PARALLEL = 2, WAITING_MAX = 40, TIMEOUT = 55000;
const DROP = /^(shape|se_anno|globalid|created_|last_edited_)/i;

/* ذاكرةٌ محدودة (الأقدمُ استعمالاً يخرج) */
const cache = new Map(); let bytes = 0;
function put(k, body) {
    const n = Buffer.byteLength(body);
    if (n > ITEM_BYTES) return;
    const old = cache.get(k); if (old) { bytes -= old.n; cache.delete(k); }
    cache.set(k, { body, n, at: Date.now() }); bytes += n;
    for (const [x, v] of cache) { if (bytes <= CACHE_BYTES) break; cache.delete(x); bytes -= v.n; }
}

let running = 0; const waiting = [];
async function slot(fn) {
    if (running >= PARALLEL) {
        if (waiting.length >= WAITING_MAX) { const e = new Error('مصدرُ البيانات مزدحم، أعد المحاولة بعد لحظات'); e.code = 503; throw e; }
        await new Promise((ok) => waiting.push(ok));   // الموقظُ يسلّم خانته فلا تتغيّر running
    } else running++;
    try { return await fn(); } finally { const next = waiting.shift(); if (next) next(); else running--; }
}

const nums = (s, n) => { const a = String(s || '').split(',').map(Number); return a.length === n && a.every(Number.isFinite) ? a : null; };
/* «lon,lat;lon,lat;…» ⇒ حلقةٌ مغلقة، أو null */
function parsePoly(s) {
    const p = String(s || '').split(';').slice(0, 300).map((x) => nums(x, 2)).filter((x) => x && Math.abs(x[0]) <= 180 && Math.abs(x[1]) <= 90);
    if (p.length < 3) return null;
    const a = p[0], z = p[p.length - 1];
    if (a[0] !== z[0] || a[1] !== z[1]) p.push(a);
    return p;
}
const polySql = (i) => `ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($${i}), 4326))`;

async function layerOf(slug) {
    try { const r = await pool.query('SELECT * FROM geomolg_index WHERE slug = $1', [slug]); return r.rows[0] || null; } catch { return null; }
}

/* مضلّعُ الاستعلام: تقاطعُ كلّ الحدود المطلوبة. {esri, wkt} أو null (بلا حدود) */
async function areaOf({ ids, bbox, poly }) {
    const parts = [], vals = [];
    if (ids && ids.length) { vals.push(ids); parts.push(`(SELECT ST_Union(ST_CollectionExtract(ST_MakeValid(geom),3)) FROM geo_features WHERE id = ANY($${vals.length}::bigint[]))`); }
    if (bbox) { vals.push(...bbox); const n = vals.length; parts.push(`ST_MakeEnvelope($${n - 3}::float8,$${n - 2}::float8,$${n - 1}::float8,$${n}::float8,4326)`); }
    if (poly) { vals.push(JSON.stringify({ type: 'Polygon', coordinates: [poly] })); parts.push(polySql(vals.length)); }
    if (!parts.length) return null;
    const g = parts.reduce((a, b) => (a ? `ST_Intersection(${a}, ${b})` : b), '');
    const r = await pool.query(`WITH a AS (SELECT ST_CollectionExtract(${g}, 3) g)
        SELECT ST_IsEmpty(g) empty, ST_AsEWKT(g) wkt,
               ST_AsGeoJSON(ST_ForcePolygonCW(ST_Buffer(ST_SimplifyPreserveTopology(g, 0.0005), 0.0008, 'quad_segs=2')), 6) gj FROM a`, vals);
    const x = r.rows[0];
    if (!x || x.empty == null) { const e = new Error('منطقةُ القصّ غير موجودة'); e.code = 404; throw e; }
    if (x.empty) return { empty: true };
    let esri = null;
    if (ids && ids.length && !bbox && !poly) {   // حدٌّ رسميّ: التبسيطُ المتدرّج المُجرَّب في الترحيل
        const l = await pool.query('SELECT l.slug FROM geo_features f JOIN geo_layers l ON l.id = f.layer_id WHERE f.id = $1', [ids[0]]);
        if (l.rows[0]) esri = (await resolveClip({ layer: l.rows[0].slug, ids }).catch(() => ({}))).esri;
    }
    if (!esri) {
        const j = JSON.parse(x.gj), rings = j.type === 'Polygon' ? j.coordinates : [].concat(...j.coordinates);
        esri = JSON.stringify({ rings, spatialReference: { wkid: 4326 } });
    }
    return { esri, wkt: x.wkt };
}

/* القصُّ الدقيق: ما داخل الحدّ فعلاً، والمضلّعُ المجاور الذي لا يلامسه إلّا بشظيّةٍ يُسقَط */
async function clipTo(wkt, feats) {
    const out = [];
    for (let i = 0; i < feats.length; i += 1000) {
        const part = feats.slice(i, i + 1000);
        const r = await pool.query(`
            WITH a AS MATERIALIZED (SELECT ST_GeomFromEWKT($1) g),
                 f AS MATERIALIZED (SELECT t.i, ST_SetSRID(ST_GeomFromGeoJSON(t.gj), 4326) g FROM unnest($2::text[]) WITH ORDINALITY t(gj, i)),
                 v AS MATERIALIZED (SELECT i, CASE WHEN ST_IsValid(g) THEN g ELSE ST_MakeValid(g) END g FROM f),
                 c AS (SELECT v.i, v.g, CASE WHEN ST_Dimension(v.g) = 0 OR ST_CoveredBy(v.g, a.g) THEN v.g
                              ELSE ST_CollectionExtract(ST_Intersection(v.g, a.g), ST_Dimension(v.g) + 1) END cg
                       FROM v, a WHERE ST_Intersects(v.g, a.g))
            SELECT i::int, CASE WHEN cg = g THEN NULL ELSE ST_AsGeoJSON(cg, 7) END gj FROM c
            WHERE NOT ST_IsEmpty(cg) AND (ST_Dimension(g) < 2 OR ST_Area(cg) >= ST_Area(g) * 0.02 OR ST_Area(cg::geography) >= 2000)`,
            [wkt, part.map((f) => JSON.stringify(f.geometry))]);
        for (const x of r.rows) out.push({ ...part[x.i - 1], ...(x.gj ? { geometry: JSON.parse(x.gj) } : {}) });
    }
    return out;
}

async function fetchLive(L, area, limit) {
    const all = []; let skipped = 0;
    const base = `${L.url}/${L.layer_id}`;
    for await (const page of fetchFeatures(base, { pageSize: 1000, maxFeatures: limit + 1, geometry: area ? area.esri : null, onSkip: () => { skipped++; } })) {
        for (const f of page) if (f && f.geometry && f.geometry.type) all.push(f);
        if (all.length > limit) break;
    }
    const truncated = all.length > limit;
    const raw = all.slice(0, limit);
    const kept = area ? await clipTo(area.wkt, raw) : raw;
    return { truncated, skipped, features: kept.map((f) => {
        const p = {};
        // الطبقاتُ المربوطة (join) تُسبق حقولُها باسم الجدول: «A1_UMPs.CommunityName_Arabic»
        for (const [k0, v] of Object.entries(f.properties || {})) { const k = k0.split('.').pop(); if (v != null && v !== '' && !(k in p) && !DROP.test(k)) p[k] = v; }
        return { type: 'Feature', id: f.id != null ? f.id : p.OBJECTID, properties: p, geometry: f.geometry };
    }) };
}

const inflight = new Map();
const within = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => { const e = new Error('تأخّر خادم GeoMOLG في الردّ'); e.code = 504; no(e); }, ms); })]).finally(() => clearTimeout(t)); };

/* يُعيد نصَّ JSON جاهزاً، أو null إن لم تكن الطبقةُ في فهرس GeoMOLG أصلاً */
async function query(slug, { ids = [], bbox = null, poly = null, limit = 0 } = {}) {
    const L = await layerOf(slug);
    if (!L) return null;
    const lim = Math.min(limit > 0 ? limit : MAX, MAX);
    const key = JSON.stringify([slug, ids, bbox, poly, lim]);
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL) { cache.delete(key); cache.set(key, hit); return hit.body; }
    if (!inflight.has(key)) {
        const run = slot(async () => {
            const t0 = Date.now(), area = await areaOf({ ids, bbox, poly });
            const r = area && area.empty ? { features: [], truncated: false } : await fetchLive(L, area, lim);
            const body = JSON.stringify({ ok: true, type: 'FeatureCollection', layer: slug, live: 'GeoMOLG', name: L.name_ar || L.name_en || slug,
                count: r.features.length, truncated: r.truncated, elapsed_ms: Date.now() - t0, features: r.features });
            put(key, body);
            return body;
        }).finally(() => inflight.delete(key));
        run.catch(() => {});
        inflight.set(key, run);
    }
    try { return await within(inflight.get(key), TIMEOUT); }
    catch (e) { if (hit && Date.now() - hit.at < STALE) return hit.body; throw e; }   // المصدرُ متعطّل: آخرُ جوابٍ معروف
}

module.exports = { query, parsePoly, polySql, MAX };
