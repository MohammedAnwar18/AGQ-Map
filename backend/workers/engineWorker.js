#!/usr/bin/env node
/* ============================================================================
   PalNovaa Engine — عاملُ البناء في الخلفيّة (يعمل على data.palnovaa.com)
   ----------------------------------------------------------------------------
   يسحب مهامّ البناء من engine_jobs (قاعدة المحرّك نفسها التي يستعملها Vercel)، ويبنيها
   بنفس خطّ الإنتاج runBuildPipeline، ويكتب كلَّ تقدّمٍ حدثاً تتابعه الواجهة.

   • بلا مهلة 300ث، والبناء يكمل لو أغلق المستخدم صفحته.
   • التزامن: ENGINE_WORKER_CONCURRENCY (افتراضيّاً 8) — البناء انتظارٌ لمزوّد الذكاء
     (شبكة لا معالج)، فالذاكرة لكلّ بناءٍ بضعة ميغابايت فقط.
   • نبضٌ كلّ 5ث للعامل وللمهامّ؛ Vercel يرى العامل «حيّاً» فيرسل له المهامّ، وإن توقّف
     النبض يعود المحرّك تلقائيّاً للبناء المباشر.
   • إيقافٌ نظيف (SIGTERM من systemd): يتوقّف عن سحب الجديد وينتظر الجاري حتى 4 دقائق.

   التشغيل:  node backend/workers/engineWorker.js
   البيئة:  DATABASE_URL (قاعدة المحرّك — نفسُ قيمة Vercel) + مفاتيح الموديل PALNOVAA_* نفسها.
   ============================================================================ */
const path = require('path');
const os = require('os');
require(path.join(__dirname, '..', 'node_modules', 'dotenv')).config({ path: process.env.ENGINE_WORKER_ENV || path.join(__dirname, '..', '.env') });

const jobs = require('../services/engineJobs');
const engine = require('../routes/engine');
const { runBuildPipeline, getAccount, ensureTable, creditGate, balanceOf } = engine._build;

const CONCURRENCY = Math.max(1, parseInt(process.env.ENGINE_WORKER_CONCURRENCY, 10) || 8);
const WORKER_ID = process.env.ENGINE_WORKER_ID || `${os.hostname()}-${process.pid}`;
const VERSION = 'engine-worker/1';
const running = new Map();             // jobId → { startedAt }
let stopping = false;

const log = (...a) => console.log(new Date().toISOString(), ...a);

/* ---------- تنفيذ مهمّة ---------- */
async function runJob(job) {
    running.set(job.id, { startedAt: Date.now() });
    const buf = [];
    let flushing = null, cancelled = false;
    // تجميعُ الأحداث: دفعةٌ كلّ ~300ms (أجزاءُ الكود الصغيرة تُدمج في حدث delta واحد)
    const flush = async () => {
        if (!buf.length) return;
        const batch = buf.splice(0, buf.length);
        const merged = [];
        for (const ev of batch) {
            const last = merged[merged.length - 1];
            if (ev.type === 'delta' && last && last.type === 'delta') last.text += ev.text || '';
            else merged.push(ev.type === 'delta' ? { type: 'delta', text: ev.text || '' } : ev);
        }
        await jobs.appendEvents(job.id, merged).catch((e) => log('append failed', job.id, e.message));
    };
    const timer = setInterval(() => { flushing = flush(); }, 300);
    const beat = setInterval(async () => {
        jobs.beatJob(job.id).catch(() => {});
        const st = await jobs.statusOf(job.id).catch(() => 'running');
        if (st === 'cancelled') cancelled = true;
    }, 5000);
    let doneEv = null, errEv = null;
    const send = (ev) => {
        if (cancelled) return;
        if (ev.type === 'start') return;
        if (ev.type === 'done') doneEv = ev;
        if (ev.type === 'error') errEv = ev;
        buf.push(ev);
    };
    try {
        await ensureTable().catch(() => {});
        const metered = job.metered;
        const acct = metered ? await getAccount(job.ident).catch(() => null) : null;
        const gate = metered ? creditGate(acct, job.ident, job.payload || {}) : null;
        if (gate) {
            send({ type: 'error', reason: 'limit_reached', need: gate.need, plan: acct.plan, balance: balanceOf(acct) });
        } else {
            await runBuildPipeline(job.payload || {}, { ident: job.ident, metered, acct }, send);
        }
    } catch (e) {
        send({ type: 'error', reason: String(e.message || e).slice(0, 300) });
    } finally {
        clearInterval(timer); clearInterval(beat);
        await flushing; await flush();
        if (!cancelled) {
            if (doneEv) {
                const { type, ...result } = doneEv;
                await jobs.finish(job.id, true, result, null).catch(() => {});
            } else {
                await jobs.finish(job.id, false, null, errEv ? (errEv.message || errEv.reason) : 'no_result').catch(() => {});
            }
        }
        running.delete(job.id);
        log(doneEv ? 'done' : (cancelled ? 'cancelled' : 'failed'), job.id, `${Math.round((Date.now() - (job._t0 || Date.now())) / 1000)}s`);
    }
}

/* ---------- الحلقة ---------- */
async function loop() {
    while (!stopping) {
        try {
            while (!stopping && running.size < CONCURRENCY) {
                const job = await jobs.claim(WORKER_ID);
                if (!job) break;
                job._t0 = Date.now();
                log('claim', job.id, `(running ${running.size + 1}/${CONCURRENCY})`);
                runJob(job);
            }
        } catch (e) { log('claim error', e.message); }
        await new Promise((r) => setTimeout(r, running.size >= CONCURRENCY ? 1500 : 700));
    }
}

async function heartbeat() {
    try { await jobs.heartbeatWorker({ id: WORKER_ID, host: os.hostname(), concurrency: stopping ? 0 : CONCURRENCY, running: running.size, version: VERSION }); }
    catch (e) { log('heartbeat error', e.message); }
}

async function main() {
    await jobs.ensure();
    log(`PalNovaa engine worker ${WORKER_ID} — concurrency ${CONCURRENCY}`);
    await heartbeat();
    setInterval(heartbeat, 5000).unref();
    setInterval(() => jobs.cleanup(), 3600e3).unref();
    loop();
}

async function shutdown(sig) {
    if (stopping) return;
    stopping = true;
    log(`${sig}: stopping — waiting for ${running.size} running build(s)`);
    await heartbeat();                                  // concurrency=0 ⇒ لا مهامّ جديدة
    const t = Date.now();
    while (running.size && Date.now() - t < 240000) await new Promise((r) => setTimeout(r, 1000));
    log('bye'); process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('message', (m) => { if (m === 'shutdown') shutdown('IPC'); });   // إيقافٌ نظيف عبر IPC (مدير عمليّات / اختبارات Windows)
process.on('unhandledRejection', (e) => log('unhandledRejection', e && e.message));

main().catch((e) => { log('fatal', e.stack || e); process.exit(1); });
