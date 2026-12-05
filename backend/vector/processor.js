/* ============================================================================
   معالجُ البيانات المتّجهة الضخمة — خادم خرائط PalNovaa (data.palnovaa.com)

   ملفٌّ مرفوع (Shapefile مضغوط · GeoPackage · GeoJSON · KML/KMZ · FlatGeobuf ·
   CSV بإحداثيّات · DXF · File Geodatabase مضغوطة) حتى عدّة GB يتحوّل مرّةً واحدة إلى:

     ① جدولٍ مكانيّ في PostGIS المحلّيّ  ud."d_<slug>"  (فهرسٌ مكانيّ GIST)
        للاستعلام والفلترة والتعريف بالنقر والإحصاءات و OGC API - Features
     ② بلاطات متّجهة جاهزة (MVT) عبر tippecanoe — تعميمٌ ذكيّ لكلّ مستوى تكبير
        فيعرض المتصفّح ملايين العناصر بسلاسة
     ③ meta.json — الحقول وإحصاءاتها وقيمها الشائعة، النطاق، نوع الهندسة، الروابط

   مثالٌ مقيس: 976,044 مضلّع (80MB مضغوط) ⇐ ~3 دقائق، واستعلامُ نطاقٍ ≈ 3ms.
   ============================================================================ */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { Pool } = require(path.join(__dirname, '..', 'node_modules', 'pg'));

const OUT_ROOT = process.env.VECTOR_DIR || '/var/lib/palnovaa-vectors';
const PUBLIC_BASE = (process.env.VECTOR_PUBLIC || 'https://data.palnovaa.com/vectors').replace(/\/+$/, '');
const API_BASE = (process.env.VECTOR_API || 'https://data.palnovaa.com/api/v').replace(/\/+$/, '');
const MAX_BYTES = parseInt(process.env.VECTOR_MAX_BYTES, 10) || 2 * 1024 * 1024 * 1024;
const THREADS = String(Math.max(1, Math.min(4, os.cpus().length)));
const SCHEMA = 'ud';

/* قاعدةُ PostGIS المحلّيّة (غير قاعدة المحرّك على Supabase) */
function geoUrl() {
    if (process.env.GEO_DATABASE_URL) return process.env.GEO_DATABASE_URL;
    try {
        const env = require(path.join(__dirname, '..', 'node_modules', 'dotenv')).parse(fs.readFileSync(path.join(__dirname, '..', '.env')));
        if (env.DATABASE_URL && /localhost|127\.0\.0\.1/.test(env.DATABASE_URL)) return env.DATABASE_URL;
    } catch { /* */ }
    throw new Error('GEO_DATABASE_URL غير مضبوط');
}
let _pool = null;
const geoPool = () => (_pool || (_pool = new Pool({ connectionString: geoUrl(), max: 3, idleTimeoutMillis: 30000 })));

const tableOf = (slug) => `d_${slug.toLowerCase()}`;
const qi = (s) => '"' + String(s).replace(/"/g, '""') + '"';

function run(cmd, args, { timeout = 60 * 60 * 1000, cwd, stdoutFile } = {}) {
    return new Promise((resolve, reject) => {
        const env = { ...process.env, PG_USE_COPY: 'YES', OGR_PG_ENABLE_METADATA: 'NO', CPL_LOG_ERRORS: 'OFF', GDAL_CACHEMAX: '256', OGR_GEOJSON_MAX_OBJ_SIZE: '0' };
        const child = execFile(cmd, args, { timeout, cwd, env, maxBuffer: stdoutFile ? 1024 * 1024 : 256 * 1024 * 1024 }, (err, stdout, stderr) => {
            if (err) {
                const tail = (stderr || err.message || '').toString().split('\n').filter((l) => l && !/^Warning 1: (User lacks|layer names ignored)/.test(l)).slice(-3).join(' | ');
                err.message = `${path.basename(cmd)}: ${tail}`.slice(0, 400);
                return reject(err);
            }
            resolve(stdoutFile ? '' : stdout.toString());
        });
        if (stdoutFile) child.stdout.pipe(fs.createWriteStream(stdoutFile));
    });
}

async function writeJSON(file, obj) {
    const tmp = file + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(obj));
    await fsp.rename(tmp, file);
}

/* أيُّ مسارٍ يقرؤه GDAL؟ (ZIP قد يحوي shp أو gdb أو gpkg أو geojson…) */
async function resolveSource(file, ext) {
    const tryOpen = async (p) => { try { return JSON.parse(await run('ogrinfo', ['-json', '-so', '-ro', p], { timeout: 10 * 60 * 1000 })); } catch { return null; } };
    if (ext !== 'zip' && ext !== 'kmz') {
        const info = await tryOpen(file);
        if (info) return { src: file, info };
        throw new Error('تعذّر قراءة الملفّ — تأكّد من الصيغة وسلامته.');
    }
    if (ext === 'kmz') { const info = await tryOpen(file); if (info) return { src: file, info }; }
    const direct = `/vsizip/${file}`;
    let info = await tryOpen(direct);
    if (info && info.layers && info.layers.some((l) => (l.geometryFields || []).length)) return { src: direct, info };
    // داخل ZIP: جرّب كلَّ مرشّح (gdb أوّلاً لأنّه مجلّد)
    const list = (await run('unzip', ['-Z1', file], { timeout: 120000 })).split('\n').map((s) => s.trim()).filter(Boolean);
    const gdbs = [...new Set(list.map((p) => (/^(.*?\.gdb)\//i.exec(p) || [])[1]).filter(Boolean))];
    const files = list.filter((p) => /\.(shp|gpkg|geojson|json|kml|gml|fgb|csv|dxf|tab|sqlite)$/i.test(p) && !/__MACOSX/.test(p));
    for (const c of [...gdbs, ...files]) {
        const p = `/vsizip/${file}/${c}`;
        info = await tryOpen(p);
        if (info && info.layers && info.layers.some((l) => (l.geometryFields || []).length)) return { src: p, info };
    }
    throw new Error('لم أجد طبقةً مكانيّة داخل الملفّ المضغوط (shp مع dbf/shx/prj، أو gdb، أو gpkg…).');
}

const CSV_OO = ['-oo', 'X_POSSIBLE_NAMES=lon,lng,long,longitude,x,easting,خط_الطول,الطول', '-oo', 'Y_POSSIBLE_NAMES=lat,latitude,y,northing,خط_العرض,العرض',
    '-oo', 'GEOM_POSSIBLE_NAMES=wkt,geom,geometry,the_geom,shape', '-oo', 'KEEP_GEOM_COLUMNS=NO', '-oo', 'AUTODETECT_TYPE=YES'];

function kindOfType(t) {
    t = String(t || '').toLowerCase();
    if (/int|numeric|double|real|float|decimal/.test(t)) return 'number';
    if (/date|time/.test(t)) return 'date';
    if (/bool/.test(t)) return 'bool';
    return 'text';
}

/* إحصاءاتُ الحقول: أرقام (min/max/mean) ونصوص (أشيع القيم) — على عيّنةٍ للجداول الضخمة */
async function fieldStats(db, table, cols, count) {
    const sample = count > 300000 ? `(SELECT * FROM ${SCHEMA}.${qi(table)} TABLESAMPLE SYSTEM (${Math.max(1, Math.round((300000 / count) * 100))})) s` : `${SCHEMA}.${qi(table)} s`;
    const out = [];
    for (const c of cols.slice(0, 60)) {
        const f = { name: c.name, type: c.type, kind: kindOfType(c.type) };
        try {
            if (f.kind === 'number') {
                const r = await db.query(`SELECT min(${qi(c.name)})::float8 mn, max(${qi(c.name)})::float8 mx, avg(${qi(c.name)})::float8 av, count(${qi(c.name)}) n, count(DISTINCT ${qi(c.name)}) d FROM ${sample}`);
                Object.assign(f, { min: r.rows[0].mn, max: r.rows[0].mx, mean: r.rows[0].av, nonNull: +r.rows[0].n, distinct: +r.rows[0].d });
            }
            if (f.kind !== 'number' || (f.distinct != null && f.distinct <= 15)) {
                const r = await db.query(`SELECT ${qi(c.name)}::text v, count(*) n FROM ${sample} WHERE ${qi(c.name)} IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 16`);
                f.values = r.rows.map((x) => ({ v: x.v != null && x.v.length > 80 ? x.v.slice(0, 80) + '…' : x.v, n: +x.n }));
                if (f.distinct == null) { const d = await db.query(`SELECT count(DISTINCT ${qi(c.name)}) d FROM ${sample}`); f.distinct = +d.rows[0].d; }
            }
        } catch { /* حقلٌ غريب لا يُسقط المعالجة */ }
        out.push(f);
    }
    return out;
}

/**
 * @param {{slug:string,url:string,name?:string,format?:string,log?:Function}} o
 */
async function processVector({ slug, url, name, format, log = () => {} }) {
    if (!/^[a-z0-9]{5,12}$/i.test(slug)) throw new Error('bad slug');
    const ext = String(format || (/\.([a-z0-9]+)(\?|$)/i.exec(url) || [])[1] || '').toLowerCase();
    const dsDir = path.join(OUT_ROOT, slug);
    await fsp.mkdir(dsDir, { recursive: true });
    const metaFile = path.join(dsDir, 'meta.json');
    await writeJSON(metaFile, { v: 1, slug, status: 'processing', stage: 'download', at: new Date().toISOString() });
    const stage = (s) => writeJSON(metaFile, { v: 1, slug, status: 'processing', stage: s, at: new Date().toISOString() }).catch(() => {});

    const ver = 'v' + Date.now().toString(36);
    const outDir = path.join(dsDir, ver);
    const work = await fsp.mkdtemp(path.join(os.tmpdir(), `pnv-${slug}-`));
    const table = tableOf(slug);
    const db = geoPool();
    const t0 = Date.now();
    try {
        /* ① التنزيل من R2 */
        const file = path.join(work, `in.${ext || 'dat'}`);
        await run('curl', ['-fsSL', '--retry', '2', '--max-time', '3600', '--max-filesize', String(MAX_BYTES), '-o', file, url], { timeout: 61 * 60 * 1000 });
        const size = (await fsp.stat(file)).size;
        const free = await fsp.statfs(work).then((s) => s.bavail * s.bsize).catch(() => Infinity);
        if (free < size * 6) throw new Error('مساحة الخادم لا تكفي لمعالجة هذا الملفّ الآن — أعد المحاولة لاحقاً.');

        /* ② اختيار الطبقة */
        await stage('read');
        const { src, info } = await resolveSource(file, ext);
        const geoLayers = (info.layers || []).filter((l) => (l.geometryFields || []).length);
        if (!geoLayers.length) throw new Error('لا طبقات مكانيّة في الملفّ.');
        const layer = geoLayers.slice().sort((a, b) => (b.featureCount || 0) - (a.featureCount || 0))[0];
        const gf = layer.geometryFields[0] || {};
        const hasCrs = !!(gf.coordinateSystem && gf.coordinateSystem.wkt);
        const ext0 = gf.extent || layer.extent;
        const looksLL = Array.isArray(ext0) && ext0.length >= 4 && Math.abs(ext0[0]) <= 180 && Math.abs(ext0[2]) <= 180 && Math.abs(ext0[1]) <= 90 && Math.abs(ext0[3]) <= 90;
        if (!hasCrs && !looksLL && ext !== 'csv') throw new Error('الملفّ بلا نظام إحداثيّات (.prj مفقود) — أرفق ملفّ prj مع الشيب فايل أو صدّره بإسقاطٍ معروف.');
        log(`layer "${layer.name}" ${layer.featureCount} ${gf.type || ''} crs=${hasCrs ? 'yes' : 'assume4326'}`);

        /* ③ الاستيراد إلى PostGIS */
        await stage('import');
        await db.query(`CREATE SCHEMA IF NOT EXISTS ${SCHEMA}`);
        const imp = ['-f', 'PostgreSQL', geoUrl(), src, layer.name, '-nln', `${SCHEMA}.${table}`, '-overwrite',
            '-t_srs', 'EPSG:4326', '-nlt', 'PROMOTE_TO_MULTI', '-makevalid', '-dim', 'XY',
            '-lco', 'GEOMETRY_NAME=geom', '-lco', 'FID=fid', '-lco', 'SPATIAL_INDEX=GIST', '-lco', 'PRECISION=NO', '-lco', 'LAUNDER=NO',
            '-gt', '65536', '--config', 'PG_USE_COPY', 'YES', '--config', 'OGR_PG_ENABLE_METADATA', 'NO'];
        if (!hasCrs) imp.push('-s_srs', 'EPSG:4326');
        if (ext === 'csv') imp.push(...CSV_OO);
        try { await run('ogr2ogr', imp); }
        catch (e) {   // بياناتٌ فيها عناصر معطوبة: نتخطّاها بدل رفض الملفّ كاملاً
            log('import retry with -skipfailures: ' + e.message);
            await run('ogr2ogr', [...imp.filter((a) => a !== '-gt' && a !== '65536'), '-skipfailures']);
        }
        await db.query(`DELETE FROM ${SCHEMA}.${qi(table)} WHERE geom IS NULL OR ST_IsEmpty(geom)`);
        await db.query(`ANALYZE ${SCHEMA}.${qi(table)}`);

        const cnt = await db.query(`SELECT count(*)::bigint n, ST_XMin(ST_Extent(geom)) w, ST_YMin(ST_Extent(geom)) s, ST_XMax(ST_Extent(geom)) e2, ST_YMax(ST_Extent(geom)) n2 FROM ${SCHEMA}.${qi(table)}`);
        if (!cnt.rows.length || !+cnt.rows[0].n) throw new Error('لم يبقَ أيُّ عنصرٍ صالح بعد القراءة (هندسات فارغة؟).');
        const count = +cnt.rows[0].n;
        const bounds = [cnt.rows[0].w, cnt.rows[0].s, cnt.rows[0].e2, cnt.rows[0].n2].map((v) => +(+v).toFixed(7));
        const gt = await db.query(`SELECT replace(GeometryType(geom),'MULTI','') t, count(*) n FROM (SELECT geom FROM ${SCHEMA}.${qi(table)} LIMIT 200000) s GROUP BY 1 ORDER BY 2 DESC`);
        const geomTypes = gt.rows.map((r) => ({ type: r.t, n: +r.n }));
        const kinds = new Set(geomTypes.map((g) => (/POINT/.test(g.type) ? 'point' : /LINE/.test(g.type) ? 'line' : /POLYGON/.test(g.type) ? 'polygon' : 'other')));
        const geomKind = kinds.size === 1 ? [...kinds][0] : 'mixed';
        const colsR = await db.query(`SELECT column_name n, data_type t FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2 AND column_name NOT IN ('fid','geom') ORDER BY ordinal_position`, [SCHEMA, table]);
        const cols = colsR.rows.map((r) => ({ name: r.n, type: r.t }));
        log(`imported ${count} rows, ${cols.length} fields, ${geomKind} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

        /* ④ البلاطات المتّجهة */
        await stage('tiles');
        await fsp.mkdir(outDir, { recursive: true });
        const seq = path.join(work, 'f.geojsonl');
        const tileCols = cols.slice(0, 40).map((c) => qi(c.name)).join(', ');
        await run('ogr2ogr', ['-f', 'GeoJSONSeq', seq, geoUrl(), '-lco', 'RS=NO', '-lco', 'COORDINATE_PRECISION=7',
            '-sql', `SELECT fid AS _fid${tileCols ? ', ' + tileCols : ''}, geom FROM ${SCHEMA}.${qi(table)}`, '--config', 'OGR_PG_ENABLE_METADATA', 'NO']);
        const tiles = path.join(outDir, 'tiles');
        const tc = ['-q', '-P', '-e', tiles, '-l', 'data', '-zg', '--extend-zooms-if-still-dropping', '--no-tile-compression', '--force',
            '-t', work, '-n', String(name || slug).slice(0, 80), '--maximum-tile-bytes=750000'];
        // -zg قد يقف عند 14 فتتمدّد البلاطات عند التكبير وتصير ضبابيّة (VectorGrid يكبّر الصورة لا الهندسة)
        // ⇒ حدٌّ أدنى للتكبير الأقصى: 16 للمضلّعات والخطوط (مستوى المبنى)، 15 للنقاط
        tc.push(`--smallest-maximum-zoom-guess=${geomKind === 'point' ? 15 : 16}`);
        if (geomKind === 'point') tc.push('-r1', '--drop-densest-as-needed'); else if (geomKind === 'line') tc.push('--drop-smallest-as-needed', '--coalesce-smallest-as-needed'); else tc.push('--drop-densest-as-needed', '--coalesce-densest-as-needed');
        await run('tippecanoe', [...tc, seq], { timeout: 3 * 60 * 60 * 1000 });
        await fsp.unlink(seq).catch(() => {});
        let minzoom = 0, maxzoom = 14;
        try { const tm = JSON.parse(await fsp.readFile(path.join(tiles, 'metadata.json'), 'utf8')); minzoom = +tm.minzoom; maxzoom = +tm.maxzoom; } catch { /* */ }

        /* ⑤ إحصاءات الحقول والبيانات الوصفيّة */
        await stage('stats');
        const fields = await fieldStats(db, table, cols, count);
        const base = `${PUBLIC_BASE}/${slug}/${ver}/`;
        const api = `${API_BASE}/${slug}`;
        const meta = {
            v: 1, slug, status: 'ready', version: ver, name: name || null,
            tiles: base + 'tiles/{z}/{x}/{y}.pbf', layer: 'data', minzoom, maxzoom,
            api, ogc: api + '/ogc', bounds, count, geomKind, geomTypes, fields,
            tileFields: cols.slice(0, 40).map((c) => c.name),
            srcFormat: ext, srcLayer: layer.name, layers: geoLayers.map((l) => ({ name: l.name, count: l.featureCount })),
            bytes: size, processedMs: Date.now() - t0, at: new Date().toISOString(),
        };
        await writeJSON(metaFile, meta);
        for (const d of await fsp.readdir(dsDir)) if (/^v[a-z0-9]+$/.test(d) && d !== ver) await fsp.rm(path.join(dsDir, d), { recursive: true, force: true });
        log(`ready ${slug}: ${count} ${geomKind} z${minzoom}-${maxzoom} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
        return meta;
    } catch (e) {
        await fsp.rm(outDir, { recursive: true, force: true }).catch(() => {});
        await writeJSON(metaFile, { v: 1, slug, status: 'error', error: String(e.message || e).slice(0, 300), at: new Date().toISOString() }).catch(() => {});
        throw e;
    } finally {
        await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
    }
}

async function removeVector(slug) {
    if (!/^[a-z0-9]{5,12}$/i.test(slug)) return;
    await geoPool().query(`DROP TABLE IF EXISTS ${SCHEMA}.${qi(tableOf(slug))}`).catch(() => {});
    await fsp.rm(path.join(OUT_ROOT, slug), { recursive: true, force: true });
}
async function listVectorTables() {
    const r = await geoPool().query(`SELECT table_name t FROM information_schema.tables WHERE table_schema=$1 AND table_name LIKE 'd\\_%'`, [SCHEMA]).catch(() => ({ rows: [] }));
    return r.rows.map((x) => x.t.slice(2));
}

module.exports = { processVector, removeVector, listVectorTables, OUT_ROOT, PUBLIC_BASE, API_BASE, SCHEMA, tableOf, qi };
