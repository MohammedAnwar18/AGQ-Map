/* ============================================================================
   خادمُ الخرائط — واجهةُ البيانات المتّجهة الضخمة  (data.palnovaa.com/api/v/<slug>)
   كلُّ مجموعة بيانات = جدولٌ في PostGIS المحلّيّ  ud."d_<slug>"  (انظر vector/processor.js)

     GET  /:slug/features   ?bbox=w,s,e,n &filter=JSON &fields=a,b &limit &offset &orderBy &desc &geometry=0|1
     GET  /:slug/identify   ?lat &lng &tol(متر) | &z (مستوى التكبير ⇒ تسامحٌ بالبكسل)
     GET  /:slug/stats      ?field &filter &bbox &groupBy &breaks=n
     GET  /:slug/ogc/...    OGC API - Features (QGIS / ArcGIS Pro / أيّ عميلٍ قياسيّ)

   filter = [[field, op, value], ...]  ops: = != > >= < <= like ilike in nin between null notnull
   أسماءُ الحقول تُتحقَّق من مخطّط الجدول، والقيمُ مُمرَّرةٌ معاملاتٍ — لا SQL خام أبداً.
   ============================================================================ */
const express = require('express');
const fs = require('fs');
const path = require('path');
const pool = require('../config/database');

const router = express.Router();
const SCHEMA = 'ud';
const META_ROOT = process.env.VECTOR_DIR || '/var/lib/palnovaa-vectors';
const MAX_LIMIT = 5000;
const qi = (s) => '"' + String(s).replace(/"/g, '""') + '"';
const okSlug = (s) => /^[a-z0-9]{5,12}$/i.test(String(s || ''));

router.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
});

/* مخطّط الجدول (مُخزَّن 5 دقائق) */
const schemaCache = new Map();
async function tableInfo(slug) {
    const c = schemaCache.get(slug);
    if (c && Date.now() - c.at < 300000) return c.info;
    const table = `d_${slug.toLowerCase()}`;
    const r = await pool.query(`SELECT column_name n, data_type t FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2 ORDER BY ordinal_position`, [SCHEMA, table]);
    let info = null;
    if (r.rows.length) {
        const cols = r.rows.filter((x) => x.n !== 'geom').map((x) => ({ name: x.n, type: x.t, num: /int|numeric|double|real|float|decimal/.test(x.t) }));
        info = { table: `${SCHEMA}.${qi(table)}`, cols, byName: new Map(cols.map((x) => [x.name, x])) };
    }
    if (schemaCache.size > 500) schemaCache.clear();
    schemaCache.set(slug, { info, at: Date.now() });
    return info;
}
function readMeta(slug) {
    try { return JSON.parse(fs.readFileSync(path.join(META_ROOT, slug, 'meta.json'), 'utf8')); } catch { return null; }
}

/* بناءُ WHERE آمن */
function buildWhere(info, q, params) {
    const parts = [];
    const p = (v) => { params.push(v); return `$${params.length}`; };
    if (q.bbox) {
        const b = String(q.bbox).split(',').map(Number);
        if (b.length !== 4 || !b.every(Number.isFinite)) throw Object.assign(new Error('bbox غير صالح (w,s,e,n)'), { code: 400 });
        parts.push(`geom && ST_MakeEnvelope(${p(b[0])},${p(b[1])},${p(b[2])},${p(b[3])},4326)`);
    }
    let filter = q.filter;
    if (typeof filter === 'string' && filter.trim()) { try { filter = JSON.parse(filter); } catch { throw Object.assign(new Error('filter يجب أن يكون JSON: [[field,op,value],...]'), { code: 400 }); } }
    if (Array.isArray(filter)) {
        if (filter.length && !Array.isArray(filter[0])) filter = [filter];
        for (const f of filter.slice(0, 20)) {
            const [field, op0, val] = f;
            const col = field === 'fid' ? { name: 'fid', num: true } : info.byName.get(field);
            if (!col) throw Object.assign(new Error(`حقلٌ غير موجود: ${field}`), { code: 400 });
            const c = qi(col.name), op = String(op0 || '=').toLowerCase();
            const cast = (v) => (col.num ? Number(v) : String(v));
            if (['=', '!=', '>', '>=', '<', '<='].includes(op)) parts.push(`${c} ${op === '!=' ? '<>' : op} ${p(cast(val))}`);
            else if (op === 'like' || op === 'ilike') parts.push(`${c}::text ${op === 'like' ? 'LIKE' : 'ILIKE'} ${p(String(val).includes('%') ? String(val) : `%${val}%`)}`);
            else if (op === 'in' || op === 'nin') { const arr = (Array.isArray(val) ? val : [val]).slice(0, 500).map(cast); parts.push(`${op === 'nin' ? 'NOT ' : ''}${c} = ANY(${p(arr)})`); }
            else if (op === 'between') { const [a, b] = Array.isArray(val) ? val : []; parts.push(`${c} BETWEEN ${p(cast(a))} AND ${p(cast(b))}`); }
            else if (op === 'null') parts.push(`${c} IS NULL`);
            else if (op === 'notnull') parts.push(`${c} IS NOT NULL`);
            else throw Object.assign(new Error(`عمليّةٌ غير مدعومة: ${op}`), { code: 400 });
        }
    }
    return parts.length ? 'WHERE ' + parts.join(' AND ') : '';
}

/* تنفيذٌ بمهلة (لا يحجز الاتّصال استعلامٌ ثقيل) */
async function q(sql, params, ms = 15000) {
    const c = await pool.connect();
    try {
        await c.query(`SET statement_timeout = ${ms | 0}`);
        return await c.query(sql, params);
    } finally {
        try { await c.query('RESET statement_timeout'); } catch { /* */ }
        c.release();
    }
}

function fail(res, e) {
    const code = e.code === 400 ? 400 : e.code === '57014' ? 504 : 500;
    res.status(code).json({ ok: false, reason: code === 504 ? 'الاستعلام أثقل من المسموح — ضيّق النطاق أو أضِف فلتراً.' : String(e.message || 'error').slice(0, 200) });
}

const withInfo = (h) => async (req, res) => {
    try {
        if (!okSlug(req.params.slug)) return res.status(400).json({ ok: false, reason: 'معرّف غير صالح' });
        const info = await tableInfo(req.params.slug);
        if (!info) return res.status(404).json({ ok: false, reason: 'البيانات غير موجودة أو ما زالت قيد التجهيز' });
        await h(req, res, info);
    } catch (e) { fail(res, e); }
};

function selectCols(info, fieldsParam) {
    const want = fieldsParam ? String(fieldsParam).split(',').map((s) => s.trim()).filter(Boolean) : null;
    const cols = (want ? want.map((n) => info.byName.get(n)).filter(Boolean) : info.cols.filter((c) => c.name !== 'fid')).slice(0, 80);
    return cols.filter((c) => c.name !== 'fid');
}
function toFC(rows, cols, withGeom) {
    return rows.map((r) => {
        const props = { _fid: +r.fid };
        for (const c of cols) props[c.name] = r[c.name];
        return { type: 'Feature', id: +r.fid, properties: props, geometry: withGeom ? r.__g : null };
    });
}
function geomExpr(q0) {
    const simp = Number(q0.simplify);
    const gj = Number.isFinite(simp) && simp > 0 ? `ST_AsGeoJSON(ST_SimplifyPreserveTopology(geom, ${Math.min(0.1, simp)}), 7)::json` : 'ST_AsGeoJSON(geom, 7)::json';
    // هندسةٌ فارغة (POINT EMPTY من المصدر) ← null وفق GeoJSON؛ وإلّا خرجت coordinates:[] فأسقطت Leaflet
    return `CASE WHEN geom IS NULL OR ST_IsEmpty(geom) THEN NULL ELSE ${gj} END`;
}

/* ---------- العناصر ---------- */
router.get('/:slug/features', withInfo(async (req, res, info) => {
    const params = [];
    const where = buildWhere(info, req.query, params);
    const cols = selectCols(info, req.query.fields);
    const limit = Math.max(1, Math.min(MAX_LIMIT, parseInt(req.query.limit, 10) || 1000));
    const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
    const withGeom = String(req.query.geometry || '1') !== '0';
    let order = 'fid';
    if (req.query.orderBy && info.byName.get(String(req.query.orderBy))) order = `${qi(req.query.orderBy)} ${String(req.query.desc || '') === '1' ? 'DESC' : 'ASC'} NULLS LAST, fid`;
    const sql = `SELECT fid${cols.length ? ', ' + cols.map((c) => qi(c.name)).join(', ') : ''}${withGeom ? `, ${geomExpr(req.query)} AS __g` : ''}
                 FROM ${info.table} ${where} ORDER BY ${order} LIMIT ${limit + 1} OFFSET ${offset}`;
    const r = await q(sql, params);
    const more = r.rows.length > limit;
    const rows = more ? r.rows.slice(0, limit) : r.rows;
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.type('application/geo+json').json({ type: 'FeatureCollection', features: toFC(rows, cols, withGeom), numberReturned: rows.length, offset, hasMore: more });
}));

/* ---------- التعريف بالنقر ---------- */
router.get('/:slug/identify', withInfo(async (req, res, info) => {
    const lat = Number(req.query.lat), lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return res.status(400).json({ ok: false, reason: 'lat/lng مطلوبة' });
    let tolM = Number(req.query.tol);
    if (!Number.isFinite(tolM) || tolM <= 0) { const z = Math.max(0, Math.min(22, Number(req.query.z) || 14)); tolM = (156543.03 * Math.cos((lat * Math.PI) / 180) / 2 ** z) * 6; }
    const deg = Math.min(1, tolM / 111320);
    const cols = selectCols(info, req.query.fields);
    const params = [lng, lat, deg];
    const sql = `SELECT fid${cols.length ? ', ' + cols.map((c) => qi(c.name)).join(', ') : ''}, ${geomExpr(req.query)} AS __g
                 FROM ${info.table}
                 WHERE geom && ST_Expand(ST_SetSRID(ST_MakePoint($1,$2),4326), $3) AND ST_DWithin(geom, ST_SetSRID(ST_MakePoint($1,$2),4326), $3)
                 ORDER BY ST_Distance(geom, ST_SetSRID(ST_MakePoint($1,$2),4326)) LIMIT ${Math.min(50, parseInt(req.query.limit, 10) || 10)}`;
    const r = await q(sql, params, 8000);
    res.type('application/geo+json').json({ type: 'FeatureCollection', features: toFC(r.rows, cols, true) });
}));

/* ---------- الإحصاءات ---------- */
router.get('/:slug/stats', withInfo(async (req, res, info) => {
    const params = [];
    const where = buildWhere(info, req.query, params);
    const out = { ok: true };
    const base = await q(`SELECT count(*)::bigint n, GeometryType(min(geom)) gt FROM ${info.table} ${where}`, params);
    out.count = +base.rows[0].n;
    // مساحةٌ/طولٌ متريّ: Mercator مصحَّحٌ بخطّ العرض (دقيقٌ لمعالمَ محلّيّة وأسرعُ من geography)
    if (out.count && out.count <= 2000000 && String(req.query.measure || '1') !== '0') {
        const gt = String(base.rows[0].gt || '');
        if (/POLYGON/i.test(gt)) {
            const a = await q(`SELECT sum(ST_Area(ST_Transform(geom,3857)) * cos(radians(ST_Y(ST_PointOnSurface(geom))))^2)/1e6 v FROM ${info.table} ${where}`, params, 25000).catch(() => null);
            if (a) out.area_km2 = +a.rows[0].v;
        } else if (/LINE/i.test(gt)) {
            const l = await q(`SELECT sum(ST_Length(ST_Transform(geom,3857)) * cos(radians(ST_Y(ST_Centroid(geom)))))/1000 v FROM ${info.table} ${where}`, params, 25000).catch(() => null);
            if (l) out.length_km = +l.rows[0].v;
        }
    }
    const field = req.query.field ? info.byName.get(String(req.query.field)) : null;
    if (req.query.field && !field) return res.status(400).json({ ok: false, reason: `حقلٌ غير موجود: ${req.query.field}` });
    if (field && field.num) {
        const s = await q(`SELECT min(${qi(field.name)})::float8 mn, max(${qi(field.name)})::float8 mx, avg(${qi(field.name)})::float8 av, sum(${qi(field.name)})::float8 sm, stddev(${qi(field.name)})::float8 sd FROM ${info.table} ${where}`, params);
        out.field = { name: field.name, min: s.rows[0].mn, max: s.rows[0].mx, mean: s.rows[0].av, sum: s.rows[0].sm, std: s.rows[0].sd };
        const n = Math.max(0, Math.min(10, parseInt(req.query.breaks, 10) || 0));
        if (n >= 2) {
            const qs = Array.from({ length: n - 1 }, (_, i) => (i + 1) / n);
            const b = await q(`SELECT percentile_cont($${params.length + 1}::float8[]) WITHIN GROUP (ORDER BY ${qi(field.name)}) v FROM ${info.table} ${where}`, [...params, qs], 25000);
            out.breaks = (b.rows[0].v || []).map(Number);
        }
    }
    const g = req.query.groupBy ? info.byName.get(String(req.query.groupBy)) : null;
    if (req.query.groupBy && !g) return res.status(400).json({ ok: false, reason: `حقلٌ غير موجود: ${req.query.groupBy}` });
    if (g) {
        const agg = field && field.num ? `, sum(${qi(field.name)})::float8 s, avg(${qi(field.name)})::float8 a` : '';
        const r = await q(`SELECT ${qi(g.name)}::text k, count(*)::bigint n${agg} FROM ${info.table} ${where} GROUP BY 1 ORDER BY 2 DESC LIMIT 100`, params, 25000);
        out.groups = r.rows.map((x) => ({ key: x.k, count: +x.n, ...(agg ? { sum: x.s, mean: x.a } : {}) }));
    }
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json(out);
}));

/* ---------- OGC API - Features (القياس العالميّ) ---------- */
function ogcBase(req) { return `https://${req.get('host')}${req.baseUrl}/${req.params.slug}/ogc`; }
router.get('/:slug/ogc', withInfo(async (req, res) => {
    const b = ogcBase(req), m = readMeta(req.params.slug) || {};
    res.json({
        title: m.name || req.params.slug, description: 'PalNovaa Map Server — OGC API - Features',
        links: [
            { href: b, rel: 'self', type: 'application/json', title: 'this document' },
            { href: `${b}/conformance`, rel: 'conformance', type: 'application/json' },
            { href: `${b}/collections`, rel: 'data', type: 'application/json' },
        ],
    });
}));
router.get('/:slug/ogc/conformance', (req, res) => res.json({ conformsTo: [
    'http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/core',
    'http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/geojson',
] }));
function collectionDoc(req, info) {
    const b = ogcBase(req), m = readMeta(req.params.slug) || {};
    return {
        id: 'data', title: m.name || req.params.slug, itemType: 'feature',
        extent: { spatial: { bbox: [m.bounds || [-180, -90, 180, 90]], crs: 'http://www.opengis.net/def/crs/OGC/1.3/CRS84' } },
        crs: ['http://www.opengis.net/def/crs/OGC/1.3/CRS84'],
        links: [{ href: `${b}/collections/data/items`, rel: 'items', type: 'application/geo+json', title: 'features' },
            { href: `${b}/collections/data`, rel: 'self', type: 'application/json' }],
    };
}
router.get('/:slug/ogc/collections', withInfo(async (req, res, info) => {
    const b = ogcBase(req);
    res.json({ links: [{ href: `${b}/collections`, rel: 'self', type: 'application/json' }], collections: [collectionDoc(req, info)] });
}));
router.get('/:slug/ogc/collections/data', withInfo(async (req, res, info) => res.json(collectionDoc(req, info))));
router.get('/:slug/ogc/collections/data/items', withInfo(async (req, res, info) => {
    const params = [];
    const where = buildWhere(info, { bbox: req.query.bbox }, params);
    const limit = Math.max(1, Math.min(MAX_LIMIT, parseInt(req.query.limit, 10) || 1000));
    const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
    const cols = selectCols(info);
    const r = await q(`SELECT fid${cols.length ? ', ' + cols.map((c) => qi(c.name)).join(', ') : ''}, CASE WHEN geom IS NULL OR ST_IsEmpty(geom) THEN NULL ELSE ST_AsGeoJSON(geom, 7)::json END AS __g FROM ${info.table} ${where} ORDER BY fid LIMIT ${limit + 1} OFFSET ${offset}`, params);
    const more = r.rows.length > limit;
    const rows = more ? r.rows.slice(0, limit) : r.rows;
    const b = `${ogcBase(req)}/collections/data/items`;
    const qs = (o) => '?' + new URLSearchParams({ ...(req.query.bbox ? { bbox: req.query.bbox } : {}), limit: String(limit), offset: String(o) }).toString();
    const links = [{ href: b + qs(offset), rel: 'self', type: 'application/geo+json' }];
    if (more) links.push({ href: b + qs(offset + limit), rel: 'next', type: 'application/geo+json' });
    res.type('application/geo+json').json({ type: 'FeatureCollection', features: toFC(rows, cols, true), numberReturned: rows.length, timeStamp: new Date().toISOString(), links });
}));
router.get('/:slug/ogc/collections/data/items/:fid', withInfo(async (req, res, info) => {
    const fid = parseInt(req.params.fid, 10);
    if (!Number.isFinite(fid)) return res.status(400).json({ ok: false });
    const cols = selectCols(info);
    const r = await q(`SELECT fid${cols.length ? ', ' + cols.map((c) => qi(c.name)).join(', ') : ''}, CASE WHEN geom IS NULL OR ST_IsEmpty(geom) THEN NULL ELSE ST_AsGeoJSON(geom, 7)::json END AS __g FROM ${info.table} WHERE fid=$1`, [fid]);
    if (!r.rows.length) return res.status(404).json({ ok: false });
    res.type('application/geo+json').json(toFC(r.rows, cols, true)[0]);
}));

module.exports = router;
