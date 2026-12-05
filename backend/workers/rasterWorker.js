#!/usr/bin/env node
/* ============================================================================
   PalNovaa — عاملُ الراستر (data.palnovaa.com)
   يسحب صور GeoTIFF المرفوعة من engine_datasets ويحوّلها عبر raster/processor.js
   إلى COG + بلاطات XYZ تُخدَم من /rasters/<slug>/ (Caddy file_server).

   • حالة المعالجة في meta.proc لكلّ مجموعة بيانات: queued → running → ready | error
   • الصور القديمة (بلا proc) تُعالَج تلقائيّاً كذلك.
   • واحدةٌ في كلّ مرّة (GDAL يستعمل المعالجات كلّها)، ومحاولتان عند الفشل.
   • تنظيفٌ كلّ ساعة: مجلّدات صورٍ حُذفت من المكتبة تُزال من القرص.
   ============================================================================ */
const path = require('path');
const fs = require('fs');
require(path.join(__dirname, '..', 'node_modules', 'dotenv')).config({ path: process.env.ENGINE_WORKER_ENV || path.join(__dirname, '..', '.env') });

const pool = require('../config/database');
const { processRaster, removeRaster, OUT_ROOT, PUBLIC_BASE } = require('../raster/processor');

const POLL_MS = parseInt(process.env.RASTER_POLL_MS, 10) || 3000;
const STALE_MIN = 45;
const MAX_ATTEMPTS = 2;
let stopping = false, busy = false;
const log = (...a) => console.log(new Date().toISOString(), ...a);

const setProc = (id, proc) => pool.query(
    `UPDATE engine_datasets SET meta = jsonb_set(COALESCE(meta,'{}'::jsonb), '{proc}', $2::jsonb) WHERE id=$1`,
    [id, JSON.stringify(proc)]
);

/* يحجز مهمّةً واحدة ذرّيّاً */
async function claim() {
    const r = await pool.query(
        `UPDATE engine_datasets d SET meta = jsonb_set(COALESCE(d.meta,'{}'::jsonb), '{proc}',
                jsonb_build_object('status','running','at',now(),'attempts', COALESCE((d.meta->'proc'->>'attempts')::int,0)+1))
          WHERE d.id = (
            SELECT id FROM engine_datasets
             WHERE kind='geotiff' AND url IS NOT NULL AND (
                   meta->'proc' IS NULL
                OR meta->'proc'->>'status' = 'queued'
                OR (meta->'proc'->>'status' = 'running' AND (meta->'proc'->>'at')::timestamptz < now() - interval '${STALE_MIN} minutes')
                OR (meta->'proc'->>'status' = 'error' AND COALESCE((meta->'proc'->>'attempts')::int,0) < ${MAX_ATTEMPTS}
                    AND (meta->'proc'->>'at')::timestamptz < now() - interval '2 minutes'))
             ORDER BY (meta->'proc' IS NULL), created_at DESC   -- الجديدُ المرفوع الآن قبل القديم
             LIMIT 1 FOR UPDATE SKIP LOCKED)
         RETURNING d.id, d.slug, d.name, d.url, d.meta`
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
        log('processing', job.slug, job.name, 'attempt', attempts);
        try {
            const m = await processRaster({ slug: job.slug, url: job.url, name: job.name, log: (s) => log(' ', s) });
            await setProc(job.id, {
                status: 'ready', at: new Date().toISOString(), attempts,
                meta: `${PUBLIC_BASE}/${job.slug}/meta.json`, tiles: m.tiles, cog: m.cog,
                minzoom: m.minzoom, maxzoom: m.maxzoom, bounds: m.bounds, kind: m.kind, ms: m.processedMs,
            });
        } catch (e) {
            log('failed', job.slug, e.message);
            await setProc(job.id, { status: 'error', at: new Date().toISOString(), attempts, error: String(e.message || e).slice(0, 300) }).catch(() => {});
        }
    } catch (e) {
        log('tick error', e.message);
    } finally {
        busy = false;
    }
}

/* مجلّداتُ صورٍ لم تعد في المكتبة */
async function cleanup() {
    try {
        const dirs = fs.existsSync(OUT_ROOT) ? fs.readdirSync(OUT_ROOT).filter((d) => /^[a-z0-9]{5,12}$/i.test(d)) : [];
        if (!dirs.length) return;
        const r = await pool.query(`SELECT slug FROM engine_datasets WHERE kind='geotiff' AND slug = ANY($1)`, [dirs]);
        const keep = new Set(r.rows.map((x) => x.slug));
        for (const d of dirs) if (!keep.has(d)) { await removeRaster(d); log('removed orphan', d); }
    } catch (e) { log('cleanup error', e.message); }
}

log(`raster worker up — out=${OUT_ROOT} public=${PUBLIC_BASE}`);
// عاملٌ واحد: ما تركه تشغيلٌ سابق «قيد المعالجة» يعود للطابور فوراً
pool.query(`UPDATE engine_datasets SET meta = jsonb_set(meta, '{proc,status}', '"queued"')
             WHERE kind='geotiff' AND meta->'proc'->>'status' = 'running'`).catch((e) => log('requeue error', e.message));
const t1 = setInterval(tick, POLL_MS);
const t2 = setInterval(cleanup, 60 * 60 * 1000);
setTimeout(cleanup, 30 * 1000);
tick();

// الإيقاف فوريّ: المهمّة الجارية تعود للطابور عند الإقلاع التالي (أعلاه)
const stop = () => { stopping = true; clearInterval(t1); clearInterval(t2); process.exit(0); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
