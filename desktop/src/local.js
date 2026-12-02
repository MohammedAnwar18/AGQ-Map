/* ═══════════════════════════════════════════════════════════════════════════
   المعالجةُ المحلّيّة — DuckDB + الامتداد المكانيّ (وفي داخله GDAL / PROJ / GEOS)
   ─────────────────────────────────────────────────────────────────────────────
   تقرأ الملفّاتِ من القرص مباشرةً — Shapefile, GeoPackage, File Geodatabase, KML,
   GeoJSON, FlatGeobuf, GML, CSV بإحداثيّات، Parquet — بلا رفعٍ وبلا حدٍّ لذاكرة المتصفّح،
   وتعالجها على معالج المستخدم: إسقاطٌ إلى WGS84، ترشيحٌ بالحقول أو بالنطاق، تبسيط،
   اختيارُ حقول، ثمّ تصديرٌ إلى ملفٍّ أو إرجاعُ GeoJSON ليُضاف إلى المشروع.

   الأمان: هذه الوحدةُ لا تقبل مساراً ولا SQL من صفحة الويب. الملفّاتُ تُختار بحوار النظام
   في العمليّة الرئيسيّة وتُشار إليها بمعرّف، والمرشّحاتُ بنيةٌ (حقل/عامل/قيمة) تُبنى منها
   الاستعلاماتُ بمعرّفاتٍ مُقتبَسة وقيمٍ مربوطة. فحتى صفحةٌ مخترَقة لا تستطيع قراءةَ ملفٍّ
   لم يختره المستخدم أو الكتابةَ في مكانٍ لم يحدّده.
   ═══════════════════════════════════════════════════════════════════════════ */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { DuckDBInstance } = require('@duckdb/node-api');

const GDAL_EXT = new Set(['shp', 'zip', 'gpkg', 'gdb', 'kml', 'kmz', 'geojson', 'json', 'fgb', 'gml', 'tab', 'mif', 'dxf', 'sqlite', 'gpx', 'csv', 'parquet', 'geoparquet']);
const OPS = new Set(['=', '!=', '>', '<', '>=', '<=', 'contains', 'starts', 'in', 'notnull', 'null']);
const EXPORT = {
    geojson: { driver: 'GeoJSON', ext: 'geojson', opts: ['RFC7946=YES', 'WRITE_BBOX=YES'] },
    gpkg: { driver: 'GPKG', ext: 'gpkg' },
    fgb: { driver: 'FlatGeobuf', ext: 'fgb' },
    shp: { driver: 'ESRI Shapefile', ext: 'shp', opts: ['ENCODING=UTF-8'] },
    kml: { driver: 'KML', ext: 'kml' },
    csv: { driver: 'CSV', ext: 'csv', opts: ['GEOMETRY=AS_WKT'] },
    parquet: { parquet: true, ext: 'parquet' },
};
const MAX_PROJECT_BYTES = 40 * 1024 * 1024;   // حدُّ الخادم لطبقة GeoJSON المرفوعة

const qi = (s) => '"' + String(s).replace(/"/g, '""') + '"';                 // معرّفٌ مُقتبَس
const ql = (s) => "'" + String(s).replace(/'/g, "''") + "'";                  // نصٌّ حرفيّ (للمسارات التي يختارها النظام فقط)
const fwd = (p) => p.replace(/\\/g, '/');

class LocalEngine {
    constructor({ extensionPath, tempDir }) {
        this.extensionPath = extensionPath;
        this.tempDir = tempDir || path.join(os.tmpdir(), 'palnovaa-engine');
        this.files = new Map();        // id → { path, name, ext, size }
        this.infos = new Map();        // id → نتيجةُ inspect — تُحسب مرّةً واحدة لكلّ ملفّ
        this.db = null; this.ready = null;
    }

    async init() {
        if (!this.ready) {
            this.ready = (async () => {
                fs.mkdirSync(this.tempDir, { recursive: true });
                this.db = await DuckDBInstance.create(':memory:', {
                    temp_directory: fwd(path.join(this.tempDir, 'spill')),
                    threads: String(Math.max(2, os.cpus().length)),
                    memory_limit: Math.max(1, Math.floor(os.totalmem() / 1073741824 * 0.6)) + 'GB',
                });
                const c = await this.db.connect();
                if (fs.existsSync(this.extensionPath)) await c.run(`LOAD ${ql(fwd(this.extensionPath))}`);
                else await c.run('INSTALL spatial; LOAD spatial;');      // احتياطٌ في بيئة التطوير
                c.closeSync?.();
            })().catch((e) => { this.ready = null; throw e; });
        }
        return this.ready;
    }

    async conn() {
        await this.init();
        const c = await this.db.connect();
        await c.run(`LOAD ${fs.existsSync(this.extensionPath) ? ql(fwd(this.extensionPath)) : 'spatial'}`);
        return c;
    }

    /* يُسجَّل ملفٌّ اختاره المستخدم بحوار النظام ويعيد معرّفاً — لا يُعرَف المسارُ خارج العمليّة الرئيسيّة */
    register(filePath) {
        const st = fs.statSync(filePath);
        const ext = (path.extname(filePath).slice(1) || (st.isDirectory() ? 'gdb' : '')).toLowerCase();
        if (!GDAL_EXT.has(ext)) throw new Error(`صيغةٌ غير مدعومة: .${ext}`);
        const id = crypto.randomBytes(9).toString('hex');
        this.files.set(id, { path: filePath, name: path.basename(filePath), ext, size: st.isDirectory() ? dirSize(filePath) : st.size });
        return id;
    }
    fileOf(id) { const f = this.files.get(id); if (!f) throw new Error('الملفّ لم يعد متاحاً — اختره من جديد'); return f; }

    /* مصدرُ القراءة بحسب الصيغة. ZIP يُقرأ عبر نظام ملفّات GDAL الافتراضيّ /vsizip/ */
    source(f, layer) {
        if (f.ext === 'parquet' || f.ext === 'geoparquet') return `read_parquet(${ql(fwd(f.path))})`;
        const p = f.ext === 'zip' ? '/vsizip/' + fwd(f.path) : fwd(f.path);
        return layer ? `ST_Read(${ql(p)}, layer := ${ql(layer)})` : `ST_Read(${ql(p)})`;
    }

    /* وصفُ الملفّ: الطبقات، عددُ العناصر، الحقول، نوعُ الهندسة، نظامُ الإحداثيّات، والنطاق */
    async inspect(id) {
        const f = this.fileOf(id);
        if (this.infos.has(id)) return this.infos.get(id);
        const c = await this.conn();
        const t0 = Date.now();
        try {
            let layers = [];
            if (f.ext === 'parquet' || f.ext === 'geoparquet') {
                const cols = (await c.runAndReadAll(`DESCRIBE SELECT * FROM ${this.source(f)}`)).getRowObjects();
                const n = Number((await c.runAndReadAll(`SELECT count(*) n FROM ${this.source(f)}`)).getRowObjects()[0].n);
                layers = [{ name: path.basename(f.path, path.extname(f.path)), count: n, crs: null,
                    fields: cols.map((x) => ({ name: x.column_name, type: x.column_type })).filter((x) => !/GEOMETRY|BLOB/i.test(x.type)),
                    geomField: (cols.find((x) => /GEOMETRY|BLOB/i.test(x.column_type) || /^(geom|geometry)$/i.test(x.column_name)) || {}).column_name || null }];
            } else {
                const p = f.ext === 'zip' ? '/vsizip/' + fwd(f.path) : fwd(f.path);
                const meta = (await c.runAndReadAll(`SELECT layers FROM ST_Read_Meta(${ql(p)})`)).getRowObjectsJson()[0];
                const raw = typeof meta?.layers === 'string' ? JSON.parse(meta.layers) : (meta?.layers || []);
                layers = raw.map((L) => {
                    const g = (L.geometry_fields || [])[0] || {};
                    const crs = g.crs || {};
                    return {
                        name: L.name, count: L.feature_count != null ? Number(L.feature_count) : null,
                        geomType: g.type || null,
                        crs: crs.auth_name && crs.auth_code ? `${crs.auth_name}:${crs.auth_code}` : (crs.projjson || crs.wkt ? 'custom' : null),
                        crsWkt: crs.wkt || null,
                        fields: (L.fields || []).map((x) => ({ name: x.name, type: x.type })),
                    };
                });
            }
            const info = { id, name: f.name, ext: f.ext, size: f.size, layers, ms: Date.now() - t0 };
            this.infos.set(id, info);
            return info;
        } finally { c.closeSync?.(); }
    }

    /* نطاقُ طبقةٍ بإحداثيّات المصدر — عند الطلب فقط، لأنّه يقرأ الطبقة كاملة */
    async extent(id, layerName) {
        const f = this.fileOf(id);
        const info = await this.inspect(id);
        const L = (info.layers || []).find((x) => x.name === layerName) || info.layers[0];
        const c = await this.conn();
        try {
            const g = L.geomField ? qi(L.geomField) : 'geom';
            const r = (await c.runAndReadAll(
                `SELECT ST_XMin(e) x0, ST_YMin(e) y0, ST_XMax(e) x1, ST_YMax(e) y1 FROM (SELECT ST_Extent_Agg(${g}) e FROM ${this.source(f, L.geomField ? null : L.name)})`)).getRowObjects()[0];
            return r && r.x0 != null ? [r.x0, r.y0, r.x1, r.y1].map(Number) : null;
        } finally { c.closeSync?.(); }
    }

    /* يبني SELECT من خياراتٍ مُهيكلة — لا SQL حرّ */
    buildQuery(f, o, info) {
        const L = (info.layers || []).find((x) => x.name === o.layer) || info.layers[0];
        if (!L) throw new Error('لا طبقات في الملفّ');
        const fieldNames = new Set((L.fields || []).map((x) => x.name));
        const geomCol = L.geomField ? qi(L.geomField) : 'geom';
        let g = L.geomField && /BLOB/i.test(String((L.fields || []).find((x) => x.name === L.geomField)?.type || '')) ? `ST_GeomFromWKB(${geomCol})` : geomCol;

        // الإسقاطُ إلى WGS84 (ما يلزم الويب) — من نظام المصدر أو ممّا حدّده المستخدم
        const src = String(o.srcCrs || L.crs || '').trim();
        if (src && !/^(EPSG|OGC):(4326|CRS84)$/i.test(src)) {
            if (src === 'custom' && L.crsWkt) g = `ST_Transform(${g}, ${ql(L.crsWkt)}, 'EPSG:4326', always_xy := true)`;
            else if (/^[A-Z]+:\d+$/i.test(src)) g = `ST_Transform(${g}, ${ql(src.toUpperCase())}, 'EPSG:4326', always_xy := true)`;
            else throw new Error('نظام إحداثيّاتٍ غير مفهوم — اكتب مثل EPSG:2039');
        }
        const tol = Number(o.simplify) || 0;
        if (tol > 0) g = `ST_SimplifyPreserveTopology(${g}, ${Math.min(tol, 1)})`;
        if (o.makeValid) g = `ST_MakeValid(${g})`;

        const cols = (Array.isArray(o.fields) && o.fields.length ? o.fields.filter((x) => fieldNames.has(x)) : [...fieldNames])
            .filter((x) => x !== L.geomField).map(qi);
        const where = [], params = [];
        for (const w of (o.filters || []).slice(0, 12)) {
            if (!fieldNames.has(w.field) || !OPS.has(w.op)) throw new Error('مرشّحٌ غير صالح');
            const col = qi(w.field);
            if (w.op === 'null') { where.push(`${col} IS NULL`); continue; }
            if (w.op === 'notnull') { where.push(`${col} IS NOT NULL`); continue; }
            if (w.op === 'contains') { params.push('%' + String(w.value ?? '') + '%'); where.push(`CAST(${col} AS VARCHAR) ILIKE $${params.length}`); continue; }
            if (w.op === 'starts') { params.push(String(w.value ?? '') + '%'); where.push(`CAST(${col} AS VARCHAR) ILIKE $${params.length}`); continue; }
            if (w.op === 'in') {
                const vals = String(w.value ?? '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 500);
                if (!vals.length) continue;
                const ph = vals.map((v) => { params.push(v); return `$${params.length}`; });
                where.push(`CAST(${col} AS VARCHAR) IN (${ph.join(',')})`); continue;
            }
            const num = w.value !== '' && w.value != null && Number.isFinite(Number(w.value));
            params.push(num ? Number(w.value) : String(w.value ?? ''));
            where.push(num ? `TRY_CAST(${col} AS DOUBLE) ${w.op} $${params.length}` : `CAST(${col} AS VARCHAR) ${w.op} $${params.length}`);
        }
        // نطاقٌ بإحداثيّات WGS84 [غرب، جنوب، شرق، شمال] — يُطبَّق بعد الإسقاط
        let bboxClause = '';
        if (Array.isArray(o.bbox) && o.bbox.length === 4 && o.bbox.every((n) => Number.isFinite(Number(n)))) {
            const [w, s, e, n] = o.bbox.map(Number);
            bboxClause = ` WHERE ST_Intersects(geom, ST_MakeEnvelope(${w}, ${s}, ${e}, ${n}))`;
        }
        const limit = Number.isInteger(o.limit) && o.limit > 0 ? ` LIMIT ${Math.min(o.limit, 50_000_000)}` : '';
        const inner = `SELECT ${cols.length ? cols.join(', ') + ', ' : ''}${g} AS geom FROM ${this.source(f, L.geomField ? null : L.name)}${where.length ? ' WHERE ' + where.join(' AND ') : ''}`;
        return { sql: `SELECT * FROM (${inner})${bboxClause}${limit}`, params, layer: L };
    }

    async runCopy(c, q, outPath, fmt) {
        const spec = EXPORT[fmt]; if (!spec) throw new Error('صيغة تصديرٍ غير مدعومة');
        // COPY لا يقبل استعلاماً مُحضَّراً، فتُضمَّن القيمُ حرفيّاتٍ مُقتبَسة (انظر inlineParams)
        const inlined = inlineParams(q.sql, q.params);
        if (fs.existsSync(outPath)) fs.rmSync(outPath, { force: true });
        let res;
        if (spec.parquet) res = await c.run(`COPY (${inlined}) TO ${ql(fwd(outPath))} (FORMAT PARQUET)`);
        else {
            const lco = spec.opts ? `, LAYER_CREATION_OPTIONS (${spec.opts.map(ql).join(', ')})` : '';
            // الهندسةُ عندنا طول/عرض (always_xy). EPSG:4326 «الرسميّ» محورُه عرض/طول، فمشغّلا GeoJSON وKML
            // (اللذان يُلزمان طول/عرض) يقلبانه — فتنعكس الإحداثيّات. OGC:CRS84 هو النظامُ نفسُه بمحور طول/عرض.
            const srs = spec.driver === 'GeoJSON' || spec.driver === 'KML' ? 'OGC:CRS84' : 'EPSG:4326';
            res = await c.run(`COPY (${inlined}) TO ${ql(fwd(outPath))} WITH (FORMAT GDAL, DRIVER ${ql(spec.driver)}, SRS ${ql(srs)}${lco})`);
        }
        const changed = Number(res && res.rowsChanged);
        if (Number.isFinite(changed) && changed >= 0) return changed;
        return Number((await c.runAndReadAll(`SELECT count(*) n FROM (${inlined})`)).getRowObjects()[0].n);
    }

    /* معالجةٌ ثمّ تصديرٌ إلى مسارٍ اختاره المستخدم بحوار الحفظ */
    async exportTo(id, o, outPath) {
        const f = this.fileOf(id);
        const info = await this.inspect(id);
        const c = await this.conn();
        const t0 = Date.now();
        try {
            const q = this.buildQuery(f, o, info);
            const n = await this.runCopy(c, q, outPath, o.format);
            return { ok: true, count: n, path: outPath, bytes: fs.statSync(outPath).size, ms: Date.now() - t0 };
        } finally { c.closeSync?.(); }
    }

    /* معالجةٌ ثمّ GeoJSON في الذاكرة لإضافته إلى مشروع المحرّك */
    async toGeoJSON(id, o) {
        const f = this.fileOf(id);
        const info = await this.inspect(id);
        const c = await this.conn();
        const t0 = Date.now();
        const out = path.join(this.tempDir, `out-${crypto.randomBytes(6).toString('hex')}.geojson`);
        try {
            const q = this.buildQuery(f, o, info);
            const n = await this.runCopy(c, q, out, 'geojson');
            const bytes = fs.statSync(out).size;
            if (bytes > MAX_PROJECT_BYTES) {
                return { ok: false, tooBig: true, count: n, bytes, reason: `الناتج ${(bytes / 1048576).toFixed(1)}MB — أكبر من حدّ الطبقة في المشروع (40MB). رشّح أو بسّط أكثر، أو صدّره ملفّاً.` };
            }
            return { ok: true, count: n, bytes, content: fs.readFileSync(out, 'utf8'), name: (q.layer.name || path.basename(f.name, path.extname(f.name))), ms: Date.now() - t0 };
        } finally { c.closeSync?.(); fs.rmSync(out, { force: true }); }
    }

    /* عيّنةٌ من الصفوف لعرض الجدول قبل المعالجة */
    async sample(id, o, n = 50) {
        const f = this.fileOf(id);
        const info = await this.inspect(id);
        const c = await this.conn();
        try {
            const q = this.buildQuery(f, { ...o, limit: Math.min(n, 200) }, info);
            const r = await c.runAndReadAll(`SELECT * EXCLUDE (geom), ST_GeometryType(geom) AS geometry FROM (${inlineParams(q.sql, q.params)})`);
            const rows = r.getRowObjectsJson();
            const known = !(o.filters || []).length && !o.bbox && q.layer.count != null;
            const total = known ? q.layer.count : Number((await c.runAndReadAll(`SELECT count(*) n FROM (${inlineParams(this.buildQuery(f, { ...o, limit: 0 }, info).sql, q.params)})`)).getRowObjects()[0].n);
            return { ok: true, rows, total };
        } finally { c.closeSync?.(); }
    }
}

/* القيمُ تُضمَّن بعد تحويلها إلى حرفيّاتٍ مُقتبَسة (أرقامٌ محقَّقة، ونصوصٌ بمضاعفة ') —
   لأنّ COPY في DuckDB لا يقبل استعلاماً مُحضَّراً. المصدرُ دائماً بنيةُ buildQuery، لا نصّاً حرّاً. */
function inlineParams(sql, params) {
    return sql.replace(/\$(\d+)/g, (m, i) => {
        const v = params[Number(i) - 1];
        return typeof v === 'number' && Number.isFinite(v) ? String(v) : ql(String(v));
    });
}
function dirSize(d) {
    let n = 0;
    try { for (const e of fs.readdirSync(d, { withFileTypes: true })) n += e.isDirectory() ? dirSize(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size; } catch { /* */ }
    return n;
}

module.exports = { LocalEngine, EXPORT, MAX_PROJECT_BYTES };
