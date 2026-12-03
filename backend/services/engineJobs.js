/* ============================================================================
   مهامُّ البناء في الخلفيّة — PalNovaa Engine
   ----------------------------------------------------------------------------
   بدل أن يعيش البناءُ داخل طلب HTTP (يموت إن أُغلقت الصفحة ومحدودٌ بـ300ث على Vercel):
     1) Vercel يسجّل «مهمّة» (engine_jobs) ويعيد معرّفها فوراً.
     2) عاملٌ دائم على data.palnovaa.com يسحب المهامّ بعدلٍ ويبنيها بنفس خطّ الإنتاج.
     3) كلّ تقدّمٍ يُكتب «حدثاً» مرقَّماً (engine_job_events)؛ والواجهة تتابعه وتستأنف من آخر رقم
        إن انقطع اتّصالها — والنتيجةُ تبقى محفوظةً لو أُغلقت الصفحة.

   العدالة نفسها كطابور البناء: حدٌّ لكلّ مستخدم (مجّانيّ 1، Pro 3، الأدمن بلا حدّ) ويتخطّى
   السحبُ من بلغ حدّه. والسحبُ ذرّيٌّ بقفلٍ استشاريّ — عدّة عمّالٍ أو نسخٍ لا يأخذون مهمّةً مرّتين.

   متانة: مهمّةٌ توقّف نبضها 90ث (سقط العامل) تُعاد للطابور مرّةً واحدة، ثمّ تُعلَن خطأً.
   «العامل حيّ؟» = نبضٌ في engine_workers خلال 30ث؛ وإلّا يعود المحرّك للبناء المباشر تلقائيّاً.
   ============================================================================ */
const crypto = require('crypto');
const pool = require('../config/database');

const PER_USER = { free: 1, pro: 3 };
const ALIVE_S = 30;
const STALE_S = 90;
const LOCK = 74120932;

let ensured = null;
function ensure() {
    if (ensured) return ensured;
    ensured = pool.query(`
        CREATE TABLE IF NOT EXISTS engine_jobs (
            id TEXT PRIMARY KEY,
            ident TEXT NOT NULL,
            cap INTEGER NOT NULL DEFAULT 1,
            metered BOOLEAN NOT NULL DEFAULT true,
            payload JSONB NOT NULL,
            title TEXT,
            status TEXT NOT NULL DEFAULT 'queued',          -- queued | running | done | error | cancelled
            attempts INTEGER NOT NULL DEFAULT 0,
            worker TEXT,
            result JSONB,
            error TEXT,
            seen BOOLEAN NOT NULL DEFAULT false,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            started_at TIMESTAMPTZ,
            beat_at TIMESTAMPTZ,
            finished_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS engine_jobs_status ON engine_jobs(status, created_at);
        CREATE INDEX IF NOT EXISTS engine_jobs_ident ON engine_jobs(ident, created_at DESC);
        CREATE TABLE IF NOT EXISTS engine_job_events (
            job_id TEXT NOT NULL,
            seq INTEGER NOT NULL,
            ev JSONB NOT NULL,
            at TIMESTAMPTZ NOT NULL DEFAULT now(),
            PRIMARY KEY (job_id, seq)
        );
        CREATE TABLE IF NOT EXISTS engine_workers (
            id TEXT PRIMARY KEY,
            host TEXT,
            concurrency INTEGER,
            running INTEGER DEFAULT 0,
            version TEXT,
            beat_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );`).catch((e) => { ensured = null; throw e; });
    return ensured;
}

/* ---------- من جهة Vercel ---------- */
async function workerAlive() {
    await ensure();
    const r = await pool.query(`SELECT COALESCE(SUM(concurrency),0)::int AS cap, COUNT(*)::int AS n FROM engine_workers WHERE concurrency > 0 AND beat_at > now() - ($1 || ' seconds')::interval`, [String(ALIVE_S)]);
    return r.rows[0].n > 0 ? { alive: true, capacity: r.rows[0].cap } : { alive: false };
}

async function create({ ident, plan, admin, payload }) {
    await ensure();
    const id = 'j_' + crypto.randomBytes(12).toString('hex');                // غير قابلٍ للتخمين
    const cap = admin ? 1000 : (PER_USER[plan] || PER_USER.free);
    const title = String(payload.prompt || '').trim().slice(0, 80);
    await pool.query(`INSERT INTO engine_jobs (id, ident, cap, metered, payload, title) VALUES ($1,$2,$3,$4,$5,$6)`,
        [id, String(ident).slice(0, 120), cap, !admin, JSON.stringify(payload), title]);
    await pool.query(`INSERT INTO engine_job_events (job_id, seq, ev) VALUES ($1, 1, $2)`, [id, JSON.stringify({ type: 'start', job: id })]);
    return id;
}

async function get(id, ident) {
    await ensure();
    const r = await pool.query(`SELECT id, ident, status, title, error, created_at, started_at, finished_at FROM engine_jobs WHERE id = $1`, [id]);
    const j = r.rows[0];
    if (!j || j.ident !== String(ident).slice(0, 120)) return null;               // مهمّةُ غيرك لا تُرى
    return j;
}

// ترتيبُ المهمّة في الطابور (بين المنتظرين المؤهَّلين قبلها)
async function position(id) {
    const r = await pool.query(`
        SELECT COUNT(*)::int AS ahead FROM engine_jobs q
        WHERE q.status = 'queued' AND q.created_at < (SELECT created_at FROM engine_jobs WHERE id = $1)`, [id]);
    return (r.rows[0]?.ahead || 0) + 1;
}

async function events(id, after, limit = 400) {
    const r = await pool.query(`SELECT seq, ev FROM engine_job_events WHERE job_id = $1 AND seq > $2 ORDER BY seq LIMIT $3`, [id, after | 0, limit]);
    return r.rows;
}

async function cancel(id, ident) {
    const j = await get(id, ident); if (!j) return false;
    await pool.query(`UPDATE engine_jobs SET status = 'cancelled', finished_at = now() WHERE id = $1 AND status IN ('queued','running')`, [id]);
    await appendEvents(id, [{ type: 'error', reason: 'cancelled', message: 'أُلغي البناء.' }]);
    return true;
}

async function pending(ident) {
    await ensure();
    const r = await pool.query(`
        SELECT id, title, status, created_at, finished_at FROM engine_jobs
        WHERE ident = $1 AND created_at > now() - interval '2 days'
          AND (status IN ('queued','running') OR (status = 'done' AND seen = false))
        ORDER BY created_at DESC LIMIT 5`, [String(ident).slice(0, 120)]);
    return r.rows;
}

async function result(id, ident) {
    const j = await get(id, ident); if (!j) return null;
    const r = await pool.query(`SELECT result FROM engine_jobs WHERE id = $1`, [id]);
    return r.rows[0]?.result || null;
}
const markSeen = (id, ident) => pool.query(`UPDATE engine_jobs SET seen = true WHERE id = $1 AND ident = $2`, [id, String(ident).slice(0, 120)]);

/* ---------- من جهة العامل ---------- */
async function heartbeatWorker(w) {
    await ensure();
    await pool.query(`INSERT INTO engine_workers (id, host, concurrency, running, version, beat_at) VALUES ($1,$2,$3,$4,$5,now())
                      ON CONFLICT (id) DO UPDATE SET running = excluded.running, concurrency = excluded.concurrency, version = excluded.version, beat_at = now()`,
        [w.id, w.host, w.concurrency, w.running, w.version]);
}

// سحبٌ ذرّيٌّ عادل لمهمّةٍ واحدة (أو null)
async function claim(workerId) {
    await ensure();
    const c = await pool.connect();
    try {
        await c.query('BEGIN');
        await c.query('SELECT pg_advisory_xact_lock($1)', [LOCK]);
        // إنعاشُ مهامّ عاملٍ سقط
        await c.query(`UPDATE engine_jobs SET status = 'queued', worker = NULL, attempts = attempts + 1
                       WHERE status = 'running' AND beat_at < now() - ($1 || ' seconds')::interval AND attempts < 1`, [String(STALE_S)]);
        const dead = await c.query(`UPDATE engine_jobs SET status = 'error', error = 'worker_lost', finished_at = now()
                       WHERE status = 'running' AND beat_at < now() - ($1 || ' seconds')::interval RETURNING id`, [String(STALE_S)]);
        const running = (await c.query(`SELECT ident, COUNT(*)::int AS n FROM engine_jobs WHERE status = 'running' GROUP BY ident`)).rows;
        const runBy = new Map(running.map((r) => [r.ident, r.n]));
        const queued = (await c.query(`SELECT id, ident, cap FROM engine_jobs WHERE status = 'queued' ORDER BY created_at LIMIT 200`)).rows;
        const pick = queued.find((q) => (runBy.get(q.ident) || 0) < q.cap);
        let job = null;
        if (pick) {
            job = (await c.query(`UPDATE engine_jobs SET status = 'running', worker = $2, started_at = COALESCE(started_at, now()), beat_at = now()
                                  WHERE id = $1 RETURNING id, ident, cap, metered, payload, attempts`, [pick.id, workerId])).rows[0];
        }
        await c.query('COMMIT');
        for (const d of dead.rows) appendEvents(d.id, [{ type: 'error', reason: 'worker_lost', message: 'توقّف خادم البناء أثناء العمل — أعد المحاولة.' }]).catch(() => {});
        return job;
    } catch (e) {
        try { await c.query('ROLLBACK'); } catch { /* */ }
        throw e;
    } finally { c.release(); }
}

// إلحاقُ أحداثٍ بترتيبٍ مضمون (seq متتالٍ لكلّ مهمّة)
async function appendEvents(id, evs) {
    if (!evs.length) return;
    const c = await pool.connect();
    try {
        await c.query('BEGIN');
        await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [id]);
        const last = (await c.query(`SELECT COALESCE(MAX(seq),0)::int AS s FROM engine_job_events WHERE job_id = $1`, [id])).rows[0].s;
        const vals = [], args = [];
        evs.forEach((ev, i) => { args.push(id, last + i + 1, JSON.stringify(ev)); vals.push(`($${args.length - 2},$${args.length - 1},$${args.length})`); });
        await c.query(`INSERT INTO engine_job_events (job_id, seq, ev) VALUES ${vals.join(',')}`, args);
        await c.query('COMMIT');
    } catch (e) {
        try { await c.query('ROLLBACK'); } catch { /* */ }
        throw e;
    } finally { c.release(); }
}
const beatJob = (id) => pool.query(`UPDATE engine_jobs SET beat_at = now() WHERE id = $1`, [id]);
const statusOf = async (id) => (await pool.query(`SELECT status FROM engine_jobs WHERE id = $1`, [id])).rows[0]?.status;
async function finish(id, ok, res, err) {
    await pool.query(`UPDATE engine_jobs SET status = $2, result = $3, error = $4, finished_at = now() WHERE id = $1 AND status = 'running'`,
        [id, ok ? 'done' : 'error', res ? JSON.stringify(res) : null, err || null]);
}
// تنظيفٌ دوريّ: أحداثُ المهامّ المنتهية منذ أكثر من يومين
const cleanup = () => pool.query(`DELETE FROM engine_job_events WHERE job_id IN (SELECT id FROM engine_jobs WHERE finished_at < now() - interval '2 days');
                                  DELETE FROM engine_jobs WHERE finished_at < now() - interval '7 days';`).catch(() => {});

module.exports = { ensure, workerAlive, create, get, position, events, cancel, pending, result, markSeen,
    heartbeatWorker, claim, appendEvents, beatJob, statusOf, finish, cleanup, PER_USER };
