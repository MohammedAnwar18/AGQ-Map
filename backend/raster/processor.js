/* ============================================================================
   معالجُ الراستر — يحوّل GeoTIFF مرفوعاً إلى صيغتين سريعتين (مرّةً واحدة عند الرفع):

     ① cog.tif  — GeoTIFF مُحسَّن للسحابة (EPSG:3857، بلاطات 512، نسخٌ مصغّرة overviews)
                  للتحليل: المتصفّح يقرأ منه الجزءَ والدقّةَ اللذين يحتاجهما فقط.
     ② tiles/   — بلاطات XYZ ملوّنة جاهزة (WebP) للعرض: L.tileLayer عاديّ بلا أيّ حساب.
     ③ meta.json — النطاق، الإحصاءات، المئينات، التدرّج اللونيّ والأسطورة، والروابط.

   لماذا؟ الملفّات القادمة من ArcGIS/QGIS عادةً «شرائط» بلا overviews، فكان المتصفّح
   ينزّل ويفكّ الشبكة كاملةً بدقّتها لكلّ بلاطة على الشاشة ⇒ تعليقٌ ولاق.

   يعمل على data.palnovaa.com (يتطلّب gdal-bin + python3-gdal). يُستدعى من rasterWorker.
   ============================================================================ */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const OUT_ROOT = process.env.RASTER_DIR || '/var/lib/palnovaa-rasters';
const PUBLIC_BASE = (process.env.RASTER_PUBLIC || 'https://data.palnovaa.com/rasters').replace(/\/+$/, '');
const MAX_BYTES = parseInt(process.env.RASTER_MAX_BYTES, 10) || 700 * 1024 * 1024;
const THREADS = String(Math.max(1, Math.min(4, os.cpus().length)));
const MAX_TILES = parseInt(process.env.RASTER_MAX_TILES, 10) || 250000;

/* ---------- تدرّجات لونيّة (يطابقها pn-raster في المتصفّح) ---------- */
const RAMPS = {
    terrain: ['#1a6648', '#4f9a5a', '#a8c47a', '#e8d68c', '#c99a62', '#9a6a48', '#f4f1ec'],
    viridis: ['#440154', '#414487', '#2a788e', '#22a884', '#7ad151', '#fde725'],
    magma: ['#000004', '#3b0f70', '#8c2981', '#de4968', '#fe9f6d', '#fcfdbf'],
    ndvi: ['#a50026', '#f46d43', '#fee08b', '#d9ef8b', '#66bd63', '#006837'],
};
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

function run(cmd, args, { timeout = 30 * 60 * 1000, cwd } = {}) {
    return new Promise((resolve, reject) => {
        execFile(cmd, args, { timeout, cwd, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GDAL_CACHEMAX: '256', CPL_LOG_ERRORS: 'OFF' } }, (err, stdout, stderr) => {
            if (err) { err.message = `${cmd}: ${(stderr || err.message || '').toString().trim().split('\n').slice(-3).join(' | ')}`.slice(0, 400); return reject(err); }
            resolve(stdout.toString());
        });
    });
}
const gdalinfo = async (f, extra = []) => JSON.parse(await run('gdalinfo', ['-json', ...extra, f]));

/* مئينٌ من مدرّج gdalinfo -hist */
function percentile(hist, p) {
    if (!hist || !hist.buckets || !hist.buckets.length) return null;
    const total = hist.buckets.reduce((a, b) => a + b, 0);
    if (!total) return null;
    const step = (hist.max - hist.min) / hist.buckets.length;
    let acc = 0;
    for (let i = 0; i < hist.buckets.length; i++) {
        acc += hist.buckets[i];
        if (acc / total >= p) return hist.min + step * (i + 0.5);
    }
    return hist.max;
}

const isFloat = (t) => /^(Float32|Float64|CFloat)/.test(t || '');
const NODATA_FOR = { Int16: -32768, UInt16: 0, Int32: -2147483648, UInt32: 0, Int8: -128, Byte: 0 };

/* اختيارُ تدرّجٍ مناسب لنطاقٍ واحد */
function pickRamp(name, b) {
    const n = (name || '').toLowerCase();
    if (/ndvi|ndwi|evi|savi|vegetation|نبات/.test(n) || (b.min >= -1.01 && b.max <= 1.01 && b.min < 0)) return 'ndvi';
    if (/slope|انحدار|ميل/.test(n)) return 'magma';
    if (/dem|dtm|dsm|elev|height|srtm|alos|ارتفاع|تضاريس/.test(n)) return 'terrain';
    if (b.min > -500 && b.max < 9000 && b.max - b.min > 30 && isFloat(b.type)) return 'terrain';
    return 'viridis';
}

/* حدودُ التكبير: الأقصى من دقّة البكسل، والأدنى حين تصير الصورة بلاطةً تقريباً */
function zoomRange(resM, w, h) {
    const maxz = Math.max(0, Math.min(20, Math.round(Math.log2(156543.034 / resM))));
    const minz = Math.max(0, Math.min(maxz, maxz - Math.ceil(Math.log2(Math.max(w, h) / 256)) - 1));
    return { minz, maxz };
}
function tileCount(b, minz, maxz) {   // b = [w,s,e,n] بالدرجات
    const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
    const lat2y = (lat, z) => { const r = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z); };
    let n = 0;
    for (let z = minz; z <= maxz; z++) n += (lon2x(b[2], z) - lon2x(b[0], z) + 1) * (lat2y(b[1], z) - lat2y(b[3], z) + 1);
    return n;
}
function wgs84Bounds(info) {
    const ring = info.wgs84Extent && info.wgs84Extent.coordinates && info.wgs84Extent.coordinates[0];
    if (!ring) return null;
    const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((v) => +v.toFixed(7));
}

async function download(url, file) {
    await run('curl', ['-fsSL', '--retry', '2', '--max-time', '1200', '--max-filesize', String(MAX_BYTES), '-o', file, url], { timeout: 21 * 60 * 1000 });
    const st = await fsp.stat(file);
    if (st.size < 200) throw new Error('الملفّ فارغ أو تالف');
}

async function writeJSON(file, obj) {
    const tmp = file + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(obj));
    await fsp.rename(tmp, file);
}

/**
 * يعالج راستر واحداً. يعيد كائن meta (يُكتب أيضاً في OUT_ROOT/<slug>/meta.json).
 * @param {{slug:string,url:string,name?:string,log?:Function}} o
 */
async function processRaster({ slug, url, name, log = () => {} }) {
    if (!/^[a-z0-9]{5,12}$/i.test(slug)) throw new Error('bad slug');
    const dsDir = path.join(OUT_ROOT, slug);
    await fsp.mkdir(dsDir, { recursive: true });
    const metaFile = path.join(dsDir, 'meta.json');
    await writeJSON(metaFile, { v: 1, slug, status: 'processing', at: new Date().toISOString() });

    const ver = 'v' + Date.now().toString(36);
    const outDir = path.join(dsDir, ver);
    const work = await fsp.mkdtemp(path.join(os.tmpdir(), `pnr-${slug}-`));
    const t0 = Date.now();
    try {
        const src = path.join(work, 'in.tif');
        await download(url, src);
        const info0 = await gdalinfo(src);
        const wkt = info0.coordinateSystem && info0.coordinateSystem.wkt;
        if (!wkt) throw new Error('الصورة بلا إسنادٍ مكانيّ (CRS) — صدّرها من برنامج GIS كـGeoTIFF مُسنَد.');
        const b0 = info0.bands || [];
        if (!b0.length) throw new Error('لا نطاقات في الصورة');
        const type = b0[0].type;
        const palette = b0[0].colorInterpretation === 'Palette';
        const srcNodata = b0[0].noDataValue;
        const lastAlpha = b0[b0.length - 1].colorInterpretation === 'Alpha';
        const dataBands = b0.length - (lastAlpha ? 1 : 0);
        let srcEpsg = null; try { const m = /ID\["EPSG",(\d+)\]\]\s*$/.exec(wkt.trim()); srcEpsg = m ? +m[1] : null; } catch { /* */ }
        log(`in: ${info0.size.join('x')} ${dataBands}b ${type}${palette ? ' palette' : ''} nodata=${srcNodata} alpha=${lastAlpha}`);

        /* ① COG بإسقاط الويب — أساسُ العرض والتحليل */
        await fsp.mkdir(outDir, { recursive: true });
        const cog = path.join(outDir, 'cog.tif');
        const warp = ['-q', '-overwrite', '-t_srs', 'EPSG:3857', '-r', palette ? 'near' : 'bilinear', '-of', 'COG',
            '-co', 'BLOCKSIZE=512', '-co', 'OVERVIEWS=AUTO', '-co', `NUM_THREADS=${THREADS}`, '-co', 'BIGTIFF=IF_SAFER',
            '-co', 'COMPRESS=DEFLATE', '-co', `PREDICTOR=${palette ? 'NO' : 'YES'}`,
            '-co', `OVERVIEW_RESAMPLING=${palette ? 'NEAREST' : 'AVERAGE'}`,
            '-wo', `NUM_THREADS=${THREADS}`, '-multi', '-wm', '256'];
        let nodata = srcNodata;
        if (lastAlpha) { /* قناة الشفافيّة تُنقل تلقائيّاً */ }
        else if (srcNodata != null) warp.push('-dstnodata', String(srcNodata));
        else if (isFloat(type)) { warp.push('-dstnodata', 'nan'); nodata = 'nan'; }
        else if (type === 'Byte' && dataBands >= 3) warp.push('-dstalpha');
        else if (NODATA_FOR[type] != null) { warp.push('-dstnodata', String(NODATA_FOR[type])); nodata = NODATA_FOR[type]; }
        await run('gdalwarp', [...warp, src, cog]);
        await fsp.unlink(src).catch(() => {});

        const info = await gdalinfo(cog, ['-approx_stats', '-hist']);
        const bands = (info.bands || []).filter((b) => b.colorInterpretation !== 'Alpha').map((b, i) => {
            const hist = b.histogram;
            return {
                n: i + 1, type: b.type, desc: b.description || null,
                min: b.minimum ?? b.computedMin ?? null, max: b.maximum ?? b.computedMax ?? null,
                mean: b.mean ?? null, std: b.stdDev ?? null,
                p2: percentile(hist, 0.02), p98: percentile(hist, 0.98),
                hist: hist ? { min: hist.min, max: hist.max, buckets: hist.buckets } : null,
            };
        });
        const alphaBand = (info.bands || []).findIndex((b) => b.colorInterpretation === 'Alpha');
        const gt = info.geoTransform;
        const resM = Math.abs(gt[1]);
        const [W, H] = info.size;
        const bounds = wgs84Bounds(info);
        const bbox3857 = [gt[0], gt[3] + gt[5] * H, gt[0] + gt[1] * W, gt[3]];
        let { minz, maxz } = zoomRange(resM, W, H);
        while (maxz > minz && bounds && tileCount(bounds, minz, maxz) > MAX_TILES) maxz--;

        /* ② صورةُ العرض الملوّنة (RGBA) */
        const kind = palette ? 'palette' : (dataBands >= 3 ? 'rgb' : 'gray');
        let disp, ramp = null, legend = null, stretch = null;
        if (kind === 'palette') {
            disp = path.join(work, 'disp.vrt');
            await run('gdal_translate', ['-q', '-of', 'VRT', '-expand', 'rgba', cog, disp]);
        } else if (kind === 'rgb') {
            const a = path.join(work, 'a.vrt');
            await run('gdalwarp', ['-q', '-of', 'VRT', '-dstalpha', cog, a]);
            disp = path.join(work, 'disp.vrt');
            const args = ['-q', '-of', 'VRT', '-ot', 'Byte', '-b', '1', '-b', '2', '-b', '3', '-b', String(dataBands + 1)];
            if (type !== 'Byte') {
                stretch = [0, 1, 2].map((i) => [bands[i].p2 ?? bands[i].min, bands[i].p98 ?? bands[i].max]);
                stretch.forEach(([lo, hi], i) => args.push(`-scale_${i + 1}`, String(lo), String(hi > lo ? hi : lo + 1), '0', '255'));
                args.push('-scale_4', '0', type === 'UInt16' ? '65535' : '255', '0', '255');
            }
            await run('gdal_translate', [...args, a, disp]);
        } else {
            const b = bands[0];
            ramp = pickRamp(name, b);
            const lo = b.p2 ?? b.min, hi = (b.p98 ?? b.max) > lo ? (b.p98 ?? b.max) : lo + 1;
            const cols = RAMPS[ramp];
            legend = cols.map((c, i) => ({ v: +(lo + ((hi - lo) * i) / (cols.length - 1)).toPrecision(6), c }));
            const lines = legend.map((s) => `${s.v} ${hex(s.c).join(' ')} 255`);
            lines.unshift('nv 0 0 0 0');
            const rampFile = path.join(work, 'ramp.txt');
            await fsp.writeFile(rampFile, lines.join('\n') + '\n');
            disp = path.join(work, 'disp.tif');
            await run('gdaldem', ['color-relief', '-q', '-alpha', '-b', '1', cog, rampFile, disp, '-co', 'TILED=YES', '-co', 'COMPRESS=LZW']);
            stretch = [[lo, hi]];
        }

        /* ③ البلاطات */
        const tiles = path.join(outDir, 'tiles');
        await run('gdal2tiles', ['--xyz', '-q', '-w', 'none', '-z', `${minz}-${maxz}`, '-r', palette ? 'near' : 'bilinear',
            `--processes=${THREADS}`, '--tiledriver=WEBP', '--webp-quality=85', disp, tiles], { timeout: 60 * 60 * 1000 });

        const base = `${PUBLIC_BASE}/${slug}/${ver}/`;
        const meta = {
            v: 1, slug, status: 'ready', version: ver,
            base, cog: base + 'cog.tif', tiles: base + 'tiles/{z}/{x}/{y}.webp',
            minzoom: minz, maxzoom: maxz, bounds, bbox3857,
            width: W, height: H, resolution: +resM.toFixed(4), srcEpsg, srcSize: info0.size,
            kind, ramp, legend, stretch, nodata, alphaBand: alphaBand >= 0 ? alphaBand + 1 : null,
            bands, processedMs: Date.now() - t0, at: new Date().toISOString(),
        };
        await writeJSON(metaFile, meta);
        // نسخٌ سابقة لهذا الملفّ (إعادة معالجة) لم تعد مرجعاً
        for (const d of await fsp.readdir(dsDir)) if (/^v[a-z0-9]+$/.test(d) && d !== ver) await fsp.rm(path.join(dsDir, d), { recursive: true, force: true });
        log(`ready ${slug} ${W}x${H} z${minz}-${maxz} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
        return meta;
    } catch (e) {
        await fsp.rm(outDir, { recursive: true, force: true }).catch(() => {});
        await writeJSON(metaFile, { v: 1, slug, status: 'error', error: String(e.message || e).slice(0, 300), at: new Date().toISOString() }).catch(() => {});
        throw e;
    } finally {
        await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
    }
}

async function removeRaster(slug) {
    if (!/^[a-z0-9]{5,12}$/i.test(slug)) return;
    await fsp.rm(path.join(OUT_ROOT, slug), { recursive: true, force: true });
}

module.exports = { processRaster, removeRaster, OUT_ROOT, PUBLIC_BASE, RAMPS, _t: { percentile, zoomRange, tileCount, pickRamp } };
