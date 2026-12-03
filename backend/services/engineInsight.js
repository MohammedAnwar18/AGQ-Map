/* ============================================================================
   عينا المحرّك — سجلُّ نتائج البناء وأخطاء التشغيل

   المشكلة التي يحلّها: كلُّ تطبيقٍ يولّده المحرّك يُبلّغ عن أخطائه إلى الواجهة
   ثمّ تموت الرسالةُ هناك. فلا نعرف أيُّ البرومتات نجح وأيُّها انهار، ولا ما
   الخطأُ المتكرّر، ولا أيُّ نموذجٍ أضعف. وبلا هذا يكون كلُّ تحسينٍ تخميناً.

   قاعدتان لا تُخرَقان:
   ١. التسجيلُ لا يُسقِط بناءً أبداً. كلُّ شيءٍ هنا مغلَّفٌ بـtry/catch، وأيُّ
      فشلٍ يُبتلَع بصمت. سجلٌّ ضائعٌ أهونُ من بناءٍ ضائع.
   ٢. لا نُخزّن هويّةً ولا نصَّ برومت. الهويّةُ تُهشَّم (والهويّةُ قد تكون
      عنوانَ IP)، فيبقى سؤال «أهو مستخدمٌ واحدٌ تعثّر خمسين مرّة أم خمسون
      مستخدماً مرّةً؟» قابلاً للإجابة دون معرفة مَن. والسياقُ الكاملُ يُستعاد
      من slug المشروع عند الحاجة.
   ============================================================================ */

const crypto = require('crypto');
const pool = require('../config/database');

const ON = String(process.env.ENGINE_INSIGHT || '1') !== '0';

let ready = null;
function ensure() {
    if (!ready) {
        ready = (async () => {
            await pool.query(`
                CREATE TABLE IF NOT EXISTS engine_events (
                    id          BIGSERIAL PRIMARY KEY,
                    kind        TEXT NOT NULL,                 -- build | runtime
                    ok          BOOLEAN NOT NULL DEFAULT false,
                    slug        TEXT,
                    ident_hash  TEXT,
                    model       TEXT,
                    mode        TEXT,                          -- single | files | files-diff | files-noop
                    expanded    BOOLEAN DEFAULT false,
                    is_edit     BOOLEAN DEFAULT false,
                    geoportal   BOOLEAN DEFAULT false,
                    streamed    BOOLEAN DEFAULT false,
                    elapsed_ms  INTEGER,
                    tok_in      INTEGER,
                    tok_out     INTEGER,
                    issues      INTEGER DEFAULT 0,
                    message     TEXT,
                    sig         TEXT,
                    created_at  TIMESTAMPTZ DEFAULT now()
                );`);
            await pool.query('ALTER TABLE engine_events ADD COLUMN IF NOT EXISTS total_ms INTEGER;');    // مدّة البناء كاملةً (لا مرحلة الكود وحدها)
            await pool.query('ALTER TABLE engine_events ADD COLUMN IF NOT EXISTS out_chars INTEGER;');   // حجم الناتج — لتقدير التقدّم أثناء الكتابة
            await pool.query('CREATE INDEX IF NOT EXISTS idx_engine_events_at ON engine_events(created_at DESC);');
            await pool.query('CREATE INDEX IF NOT EXISTS idx_engine_events_sig ON engine_events(kind, ok, sig);');
        })().catch((e) => {
            /* لا نُبقي وعداً مرفوضاً محفوظاً: لو تعذّر إنشاءُ الجدول مرّةً
               (انقطاعُ قاعدةٍ مثلاً) نريد محاولةً جديدةً لاحقاً لا فشلاً أبديّاً. */
            ready = null;
            throw e;
        });
    }
    return ready;
}

/* توقيعٌ مُطبَّعٌ يُجمّع الأخطاءَ المتشابهة في صفٍّ واحد. بدونه يصير كلُّ خطأٍ
   فريداً بسبب رقم سطرٍ أو اسم متغيّر، فلا تظهر الأنماطُ أبداً. */
function signature(msg) {
    return String(msg || '')
        .toLowerCase()
        .replace(/https?:\/\/\S+/g, '«رابط»')
        .replace(/['"`][^'"`\n]{0,80}['"`]/g, '«نصّ»')
        .replace(/\b0x[0-9a-f]+\b/gi, '«hex»')
        .replace(/\b\d+\b/g, '#')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 180) || null;
}

const hashIdent = (ident) => (ident
    ? crypto.createHash('sha256').update(String(ident)).digest('hex').slice(0, 16)
    : null);

const intOr = (v, d = null) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);

/* يُنتظَر (await) عمداً رغم قِصره: على Vercel تُقتَل المهامُّ المعلّقةُ بعد
   انتهاء الطلب، فالإطلاقُ بلا انتظارٍ يعني سجلّاً يضيع نصفَ الوقت. إدراجٌ
   واحدٌ كلفتُه أجزاءٌ من الألف أمام توليدٍ يستغرق عشراتِ الثواني. */
async function record(ev) {
    if (!ON || !ev || !ev.kind) return;
    try {
        await ensure();
        const msg = ev.message ? String(ev.message).slice(0, 1000) : null;
        await pool.query(
            `INSERT INTO engine_events
               (kind, ok, slug, ident_hash, model, mode, expanded, is_edit, geoportal,
                streamed, elapsed_ms, tok_in, tok_out, issues, message, sig, total_ms, out_chars)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
            [String(ev.kind).slice(0, 20), !!ev.ok,
             ev.slug ? String(ev.slug).slice(0, 80) : null,
             hashIdent(ev.ident),
             ev.model ? String(ev.model).slice(0, 80) : null,
             ev.mode ? String(ev.mode).slice(0, 40) : null,
             !!ev.expanded, !!ev.isEdit, !!ev.geoportal, !!ev.streamed,
             intOr(ev.elapsedMs), intOr(ev.tokIn), intOr(ev.tokOut), intOr(ev.issues, 0),
             msg, signature(msg), intOr(ev.totalMs), intOr(ev.outChars)]);
    } catch (e) {
        console.warn('engineInsight: record failed:', e.message);
    }
}

/* ما يُجاب عنه من هذا السجلّ: ما نسبةُ الفشل؟ وما أكثرُ الأخطاء تكراراً؟
   وأيُّ نموذجٍ أضعف؟ وهل المشاريعُ الموسّعةُ أهشُّ من الأحاديّة؟ */
async function summary(days = 7, limit = 12) {
    await ensure();
    const d = Math.min(Math.max(intOr(days, 7), 1), 365);
    const n = Math.min(Math.max(intOr(limit, 12), 1), 50);
    const since = `now() - interval '${d} days'`;

    const totals = await pool.query(
        `SELECT kind,
                count(*)::int                                   AS total,
                count(*) FILTER (WHERE ok)::int                 AS ok,
                count(*) FILTER (WHERE NOT ok)::int             AS failed,
                count(DISTINCT ident_hash)::int                 AS people,
                round(avg(elapsed_ms) FILTER (WHERE ok))::int   AS avg_ms
         FROM engine_events WHERE created_at > ${since}
         GROUP BY kind ORDER BY kind`);

    const topErrors = await pool.query(
        `SELECT kind, sig,
                count(*)::int                     AS hits,
                count(DISTINCT ident_hash)::int   AS people,
                count(DISTINCT slug)::int         AS projects,
                max(created_at)                   AS last_seen,
                (array_agg(message ORDER BY created_at DESC))[1] AS sample,
                (array_agg(slug ORDER BY created_at DESC) FILTER (WHERE slug IS NOT NULL))[1] AS a_project
         FROM engine_events
         WHERE created_at > ${since} AND NOT ok AND sig IS NOT NULL
         GROUP BY kind, sig ORDER BY hits DESC LIMIT $1`, [n]);

    const byModel = await pool.query(
        `SELECT coalesce(model, '—') AS model,
                count(*)::int                       AS total,
                count(*) FILTER (WHERE NOT ok)::int AS failed,
                round(100.0 * count(*) FILTER (WHERE NOT ok) / nullif(count(*), 0))::int AS fail_pct
         FROM engine_events WHERE kind = 'build' AND created_at > ${since}
         GROUP BY 1 HAVING count(*) > 2 ORDER BY total DESC LIMIT 12`);

    const byShape = await pool.query(
        `SELECT CASE WHEN expanded THEN 'موسّع' ELSE 'ملفٌّ واحد' END AS shape,
                CASE WHEN is_edit THEN 'تعديل' ELSE 'بناءٌ جديد' END  AS stage,
                count(*)::int                       AS total,
                count(*) FILTER (WHERE NOT ok)::int AS failed,
                round(100.0 * count(*) FILTER (WHERE NOT ok) / nullif(count(*), 0))::int AS fail_pct
         FROM engine_events WHERE kind = 'build' AND created_at > ${since}
         GROUP BY 1, 2 ORDER BY total DESC`);

    const daily = await pool.query(
        `SELECT date_trunc('day', created_at)::date AS day,
                count(*) FILTER (WHERE kind = 'build')::int                AS builds,
                count(*) FILTER (WHERE kind = 'build' AND NOT ok)::int     AS build_fails,
                count(*) FILTER (WHERE kind = 'runtime')::int              AS runtime_errors
         FROM engine_events WHERE created_at > ${since}
         GROUP BY 1 ORDER BY 1`);

    return {
        days: d,
        totals: totals.rows,
        top_errors: topErrors.rows,
        by_model: byModel.rows,
        by_shape: byShape.rows,
        daily: daily.rows,
    };
}


/* ---- الوقتُ المتوقّع للبناء ----
   الوسيطُ (لا المتوسّط — لا تجرّه بناءاتٌ شاذّة) لبناءاتٍ ناجحةٍ مشابهة في آخر 30 يوماً:
   جديد/تعديل × ملفٌّ واحد/موسّع. مع حجم الناتج المتوقّع لتقدير التقدّم أثناء الكتابة.
   أقلّ من 3 عيّنات ⇒ قيمٌ افتراضيّة معقولة. ذاكرةٌ 5 دقائق لكلّ فئة. */
const ETA_DEFAULTS = { 'new:0': [55000, 9000], 'new:1': [80000, 15000], 'edit:0': [22000, 1800], 'edit:1': [32000, 3500] };
const etaCache = new Map();
async function estimate({ isEdit, expanded }) {
    const key = `${isEdit ? 'edit' : 'new'}:${expanded ? 1 : 0}`;
    const c = etaCache.get(key);
    if (c && Date.now() - c.at < 300000) return c.v;
    let v = { ms: ETA_DEFAULTS[key][0], chars: ETA_DEFAULTS[key][1], samples: 0, source: 'default' };
    try {
        await ensure();
        const r = await pool.query(`
            SELECT COUNT(*)::int AS n,
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY COALESCE(total_ms, elapsed_ms + 6000)) AS ms,
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY out_chars) FILTER (WHERE out_chars IS NOT NULL) AS chars
            FROM (SELECT total_ms, elapsed_ms, out_chars FROM engine_events
                  WHERE kind = 'build' AND ok AND is_edit = $1 AND expanded = $2
                    AND COALESCE(total_ms, elapsed_ms) BETWEEN 3000 AND 600000
                    AND created_at > now() - interval '30 days'
                  ORDER BY created_at DESC LIMIT 200) t`, [!!isEdit, !!expanded]);
        const row = r.rows[0];
        if (row && row.n >= 3 && row.ms) v = { ms: Math.round(row.ms), chars: Math.round(row.chars || v.chars), samples: row.n, source: 'history' };
    } catch { /* القيم الافتراضيّة */ }
    etaCache.set(key, { at: Date.now(), v });
    return v;
}

module.exports = { estimate, record, summary, signature };
