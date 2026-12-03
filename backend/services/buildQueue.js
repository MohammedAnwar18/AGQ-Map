/* ============================================================================
   طابورُ البناء العادل — PalNovaa Engine
   ----------------------------------------------------------------------------
   يمنع «الكلّ يبني في اللحظة نفسها»: لكلّ بناءٍ مقعد. حدٌّ كلّيّ للمقاعد المتزامنة
   (PALNOVAA_MAX_CONCURRENT، افتراضيّاً 10) وحدٌّ لكلّ مستخدم (مجّانيّ 1، Pro 3،
   الأدمن بلا حدّ). من لا يجد مقعداً ينتظر دوره بالترتيب (FIFO عادل) ويرى ترتيبه.

   متينٌ ضدّ الانقطاع: كلّ مقعدٍ له «نبض» (heartbeat) كلّ 10 ثوانٍ؛ مقعدٌ توقّف نبضُه
   أكثر من 45 ثانية (انقطع الاتّصال أو سقطت الدالّة) يُحرَّر تلقائيّاً — فلا يعلق الطابور.

   يعمل فوق Postgres نفسها (بلا Redis ولا مزوّدٍ خارجيّ)، وكلّ القرارات داخل معاملةٍ
   بقفلٍ استشاريّ (pg_advisory_xact_lock) فلا يأخذ اثنان المقعد الأخير معاً حتى عبر
   عشرات نسخ الدالّة المتوازية على Vercel.

   ملاحظةٌ صادقة: على Vercel الانتظارُ يستهلك من مهلة الدالّة (300ث)، لذا نحدّ الانتظار
   (PALNOVAA_QUEUE_WAIT_MS، افتراضيّاً 90ث) ثمّ نعتذر بلطف بدل أن ينقطع البناءُ في منتصفه.
   الانتظارُ غير المحدود والبناءُ في الخلفيّة بعد إغلاق الصفحة = المرحلة التالية (عاملٌ على
   data.palnovaa.com يستهلك الطابور نفسه).
   ============================================================================ */
const pool = require('../config/database');

const MAX_GLOBAL = Math.max(1, parseInt(process.env.PALNOVAA_MAX_CONCURRENT, 10) || 10);
const PER_USER = { free: 1, pro: 3 };
const WAIT_MS = Math.max(5000, parseInt(process.env.PALNOVAA_QUEUE_WAIT_MS, 10) || 90000);
const STALE_S = 45;
const BEAT_MS = 10000;
const POLL_MS = 1500;
const LOCK_KEY = 74120931;            // مفتاحُ القفل الاستشاريّ للطابور

let ensured = null;
function ensure() {
    if (ensured) return ensured;
    ensured = pool.query(`
        CREATE TABLE IF NOT EXISTS engine_build_slots (
            id BIGSERIAL PRIMARY KEY,
            ident TEXT NOT NULL,
            cap INTEGER NOT NULL DEFAULT 1,
            status TEXT NOT NULL DEFAULT 'waiting',      -- waiting | running
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            started_at TIMESTAMPTZ,
            beat_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS engine_build_slots_status ON engine_build_slots(status, created_at);`)
        .catch((e) => { ensured = null; throw e; });
    return ensured;
}

// قرارٌ واحد داخل معاملةٍ مقفلة: هل يحصل هذا الطلب على مقعدٍ الآن؟ وإن لا، ما ترتيبه؟
async function tryGrant(slotId) {
    const c = await pool.connect();
    try {
        await c.query('BEGIN');
        await c.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
        await c.query(`DELETE FROM engine_build_slots WHERE beat_at < now() - ($1 || ' seconds')::interval`, [String(STALE_S)]);
        const rows = (await c.query(`SELECT id, ident, cap, status FROM engine_build_slots ORDER BY created_at, id`)).rows;
        const me = rows.find((r) => String(r.id) === String(slotId));
        if (!me) { await c.query('COMMIT'); return { lost: true }; }        // حُرِّر (انقطاعٌ طويل)
        if (me.status === 'running') { await c.query('COMMIT'); return { granted: true }; }
        const running = rows.filter((r) => r.status === 'running');
        const runBy = new Map();
        for (const r of running) runBy.set(r.ident, (runBy.get(r.ident) || 0) + 1);
        let free = MAX_GLOBAL - running.length;
        // نمشي على المنتظرين بالترتيب؛ من بلغ حدّه الشخصيّ يُتخطّى (لا يحجز الدور عن غيره)
        let pos = 0;
        for (const r of rows) {
            if (r.status !== 'waiting') continue;
            const eligible = (runBy.get(r.ident) || 0) < r.cap;
            if (String(r.id) === String(slotId)) {
                if (eligible && free > 0) {
                    await c.query(`UPDATE engine_build_slots SET status='running', started_at=now(), beat_at=now() WHERE id=$1`, [slotId]);
                    await c.query('COMMIT');
                    return { granted: true };
                }
                await c.query(`UPDATE engine_build_slots SET beat_at=now() WHERE id=$1`, [slotId]);
                await c.query('COMMIT');
                return { granted: false, position: pos + 1, reason: eligible ? 'busy' : 'user_cap', running: running.length, max: MAX_GLOBAL };
            }
            if (eligible) {
                if (free > 0) { free--; runBy.set(r.ident, (runBy.get(r.ident) || 0) + 1); }   // سيأخذه هو قبلي
                pos++;
            }
        }
        await c.query('COMMIT');
        return { granted: false, position: pos + 1 };
    } catch (e) {
        try { await c.query('ROLLBACK'); } catch { /* */ }
        throw e;
    } finally { c.release(); }
}

/**
 * يحجز مقعد بناء (ينتظر دوره إن لزم).
 * @param {object} o  { ident, plan: 'free'|'pro', admin, onWait(info), signal }
 * @returns {Promise<{ok:true, release:Function} | {ok:false, reason, position}>}
 */
async function acquire(o) {
    const cap = o.admin ? 1000 : (PER_USER[o.plan] || PER_USER.free);
    try { await ensure(); } catch { return { ok: true, release: () => {}, degraded: true }; }   // الطابور تحسين: عطلُه لا يوقف البناء
    let slotId;
    try {
        slotId = (await pool.query(`INSERT INTO engine_build_slots (ident, cap) VALUES ($1, $2) RETURNING id`, [String(o.ident).slice(0, 120), cap])).rows[0].id;
    } catch { return { ok: true, release: () => {}, degraded: true }; }

    let beat = null, released = false;
    const release = async () => {
        if (released) return; released = true;
        if (beat) clearInterval(beat);
        await pool.query('DELETE FROM engine_build_slots WHERE id=$1', [slotId]).catch(() => {});
    };
    const t0 = Date.now();
    let lastPos = -1;
    try {
        while (true) {
            if (o.signal?.aborted) { await release(); return { ok: false, reason: 'aborted' }; }
            const g = await tryGrant(slotId);
            if (g.granted) break;
            if (g.lost) return { ok: true, release: () => {}, degraded: true };
            if (g.position !== lastPos) { lastPos = g.position; try { o.onWait?.({ position: g.position, reason: g.reason, running: g.running, max: g.max, waitedMs: Date.now() - t0 }); } catch { /* */ } }
            if (Date.now() - t0 > WAIT_MS) { await release(); return { ok: false, reason: 'queue_timeout', position: g.position }; }
            await new Promise((r) => setTimeout(r, POLL_MS));
        }
    } catch {
        await release();
        return { ok: true, release: () => {}, degraded: true };
    }
    // نبضٌ دوريّ طوال البناء
    beat = setInterval(() => { pool.query('UPDATE engine_build_slots SET beat_at=now() WHERE id=$1', [slotId]).catch(() => {}); }, BEAT_MS);
    if (beat.unref) beat.unref();
    return { ok: true, release, waitedMs: Date.now() - t0 };
}

// لوحة الحالة (للأدمن): المقاعد الآن
async function status() {
    await ensure();
    const r = await pool.query(`SELECT status, COUNT(*)::int AS n FROM engine_build_slots WHERE beat_at > now() - ($1 || ' seconds')::interval GROUP BY status`, [String(STALE_S)]);
    const o = { running: 0, waiting: 0, max: MAX_GLOBAL };
    for (const x of r.rows) o[x.status] = x.n;
    return o;
}

module.exports = { acquire, status, MAX_GLOBAL, PER_USER };
