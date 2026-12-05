#!/usr/bin/env node
/* ============================================================================
   PalNovaa — عاملُ معالجة البيانات الجغرافيّة (data.palnovaa.com)
   (اسم الملفّ والخدمة palnovaa-raster تاريخيّ — يعالج اليوم النوعين)

   • geotiff → raster/processor.js : COG + بلاطات XYZ ملوّنة  ⇒ /rasters/<slug>/
   • vector  → vector/processor.js : جدول PostGIS + بلاطات MVT ⇒ /vectors/<slug>/ + /api/v/<slug>

   • حالة المعالجة في meta.proc: queued → running → ready | error (محاولتان).
   • مهمّةٌ واحدة في كلّ مرّة (GDAL/tippecanoe يستعملان المعالجات كلّها).
   • تنظيفٌ كلّ ساعة: ما حُذف من المكتبة يُزال من القرص ومن PostGIS.
   ============================================================================ */
const path = require('path');
const fs = require('fs');
require(path.join(__dirname, '..', 'node_modules', 'dotenv')).config({ path: process.env.ENGINE_WORKER_ENV || path.join(__dirname, '..', '.env') });

const pool = require('../config/database');
const raster = require('../raster/processor');
const vector = require('../vector/processor');

const POLL_MS = parseInt(process.env.RASTER_POLL_MS, 10) || 3000;
const STALE_MIN = 180;          // ملفٌّ متّجهٌ بعدّة GB قد يستغرق وقتاً
const MAX_ATTEMPTS = 2;
const KINDS = ['geotiff', 'vector'];
let stopping = false, busy = false;
const log = (...a) => console.log(new Date().toISOString(), ...a);

const setProc = (id, proc, extra = {}, featureCount = null) => pool.query(
    `UPDATE engine_datasets
        SET meta = (COALESCE(meta,'{}'::jsonb) || $3::jsonb) || jsonb_build_object('proc', $2::jsonb),
            feature_count = COALESCE($4, feature_count)
      WHERE id=$1`,
    [id, JSON.stringify(proc), JSON.stringify(extra), featureCount]
);

/* يحجز مهمّةً واحدة ذرّيّاً */
async function claim() {
    const r = await pool.query(
        `UPDATE engine_datasets d SET meta = jsonb_set(COALESCE(d.meta,'{}'::jsonb), '{proc}',
                jsonb_build_object('status','running','at',now(),'attempts', COALESCE((d.meta->'proc'->>'attempts')::int,0)+1))
          WHERE d.id = (
            SELECT id FROM engine_datasets
             WHERE kind = ANY($1) AND url IS NOT NULL AND (
                   meta->'proc' IS NULL
                OR meta->'proc'->>'status' = 'queued'
                OR (meta->'proc'->>'status' = 'running' AND (meta->'proc'->>'at')::timestamptz < now() - interval '${STALE_MIN} minutes')
                OR (meta->'proc'->>'status' = 'error' AND COALESCE((meta->'proc'->>'attempts')::int,0) < ${MAX_ATTEMPTS}
                    AND (meta->'proc'->>'at')::timestamptz < now() - interval '2 minutes'))
             ORDER BY (meta->'proc' IS NULL), created_at DESC   -- الجديدُ المرفوع الآن قبل القديم
             LIMIT 1 FOR UPDATE SKIP LOCKED)
         RETURNING d.id, d.slug, d.name, d.kind, d.url, d.meta`,
        [KINDS]
    );
    return r.rows[0] || null;
}

async function tick() {
    if (busy || stopping) return;
    busy = true;
    try {
        const job = await claim();
        if (!job) return;
        const attempts = (job.meta && job.meta.proc && job.meta.proc.attempts) || 1;
        log('processing', job.kind, job.slug, job.name, 'attempt', attempts);
        const at = () => new Date().toISOString();
        try {
            if (job.kind === 'vector') {
                const m = await vector.processVector({ slug: job.slug, url: job.url, name: job.name, format: job.meta && job.meta.format, log: (s) => log(' ', s) });
                // ملخّصٌ خفيف في قاعدة المحرّك (القائمة والبرومبت) — التفاصيل في meta.json
                const fields = m.fields.slice(0, 40).map((f) => ({ name: f.name, kind: f.kind, ...(f.min != null ? { min: f.min, max: f.max } : {}), ...(f.values ? { values: f.values.slice(0, 8).map((x) => x.v) } : {}) }));
                await setProc(job.id, {
                    status: 'ready', at: at(), attempts, meta: `${vector.PUBLIC_BASE}/${job.slug}/meta.json`,
                    tiles: m.tiles, api: m.api, ogc: m.ogc, minzoom: m.minzoom, maxzoom: m.maxzoom, ms: m.processedMs,
                }, { bbox: m.bounds, geomKind: m.geomKind, fields, srcLayer: m.srcLayer, layers: m.layers }, m.count);
            } else {
                const m = await raster.processRaster({ slug: job.slug, url: job.url, name: job.name, log: (s) => log(' ', s) });
                await setProc(job.id, {
                    status: 'ready', at: at(), attempts, meta: `${raster.PUBLIC_BASE}/${job.slug}/meta.json`, tiles: m.tiles, cog: m.cog,
                    minzoom: m.minzoom, maxzoom: m.maxzoom, bounds: m.bounds, kind: m.kind, ms: m.processedMs,
                });
            }
        } catch (e) {
            log('failed', job.slug, e.message);
            await setProc(job.id, { status: 'error', at: at(), attempts, error: String(e.message || e).slice(0, 300) }).catch(() => {});
        }
    } catch (e) {
        log('tick error', e.message);
    } finally {
        busy = false;
    }
}

/* ما حُذف من المكتبة: مجلّداتٌ وجداول يتيمة */
async function cleanup() {
    try {
        const live = async (kind, slugs) => {
            if (!slugs.length) return new Set();
            const r = await pool.query(`SELECT slug FROM engine_datasets WHERE kind=$1 AND slug = ANY($2)`, [kind, slugs]);
            return new Set(r.rows.map((x) => x.slug.toLowerCase()));
        };
        const dirsOf = (root) => (fs.existsSync(root) ? fs.readdirSync(root).filter((d) => /^[a-z0-9]{5,12}$/i.test(d)) : []);
        const rd = dirsOf(raster.OUT_ROOT), keepR = await live('geotiff', rd);
        for (const d of rd) if (!keepR.has(d.toLowerCase())) { await raster.removeRaster(d); log('removed orphan raster', d); }
        // جداول PostGIS أسماؤها بحروفٍ صغيرة ⇒ نقارن بلا حساسيّة
        const vd = [...new Set([...dirsOf(vector.OUT_ROOT), ...(await vector.listVectorTables())])];
        if (vd.length) {
            const r = await pool.query(`SELECT lower(slug) s, slug FROM engine_datasets WHERE kind='vector' AND lower(slug) = ANY($1)`, [vd.map((x) => x.toLowerCase())]);
            const keep = new Set(r.rows.map((x) => x.s));
            for (const d of vd) if (!keep.has(d.toLowerCase())) { await vector.removeVector(d); log('removed orphan vector', d); }
        }
    } catch (e) { log('cleanup error', e.message); }
}

log(`geo worker up — rasters=${raster.OUT_ROOT} vectors=${vector.OUT_ROOT}`);
// عاملٌ واحد: ما تركه تشغيلٌ سابق «قيد المعالجة» يعود للطابور فوراً
pool.query(`UPDATE engine_datasets SET meta = jsonb_set(meta, '{proc,status}', '"queued"')
             WHERE kind = ANY($1) AND meta->'proc'->>'status' = 'running'`, [KINDS]).catch((e) => log('requeue error', e.message));
const t1 = setInterval(tick, POLL_MS);
const t2 = setInterval(cleanup, 60 * 60 * 1000);
setTimeout(cleanup, 30 * 1000);
tick();

// الإيقاف فوريّ: المهمّة الجارية تعود للطابور عند الإقلاع التالي (أعلاه)
const stop = () => { stopping = true; clearInterval(t1); clearInterval(t2); process.exit(0); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
