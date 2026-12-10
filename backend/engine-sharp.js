/* ============================================================================
   «وضّح — فائق»: إعادةُ بناء رقعة صورةٍ جوّيّة بدقّةٍ أعلى مع إبقاء محتواها.
   العميلُ يرسل رقعةً مربّعة ≤512، ويُعيد الخادمُ JPEG 1024. تثبيتُ الألوان على
   الأصل ودمجُ الرقع عند العميل (sr/superRes.js).
   السقفُ اليوميّ يحمي الحساب: الرقعةُ ≈110 وحدة، والمجّانيّ 10,000 وحدة يوميّاً.
   ============================================================================ */
const pool = require('./config/database');
const { authenticateToken } = require('./middleware/auth');
const CAP_ALL = Number(process.env.SHARP_CAP_ALL) || 84, CAP_USER = Number(process.env.SHARP_CAP_USER) || 24;
/* مُجرَّبة: لا تُذكر فيها أشياءُ بعينها (سيّارات، شجيرات…) لأنّ ذكرَ الشيء يستدعيه */
const PROMPT = 'Upscale this exact satellite photo to ultra-high resolution, sharp and clean. Identical content, identical composition, identical colours and materials, straight-down view. Pale beige and grey areas are concrete rooftops. Remove blur and compression noise only; change nothing else; add nothing.';

let ready = null;
function ensure() {
    if (!ready) ready = pool.query('CREATE TABLE IF NOT EXISTS engine_sharp_quota (ident TEXT NOT NULL, day DATE NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (ident, day))').catch((e) => { ready = null; throw e; });
    return ready;
}
/* حجزٌ ذرّيّ: صفٌّ يعود ⇔ لم يُبلغ السقف */
async function take(ident, cap) {
    const r = await pool.query("INSERT INTO engine_sharp_quota AS q (ident, day, n) VALUES ($1, (now() at time zone 'utc')::date, 1) ON CONFLICT (ident, day) DO UPDATE SET n = q.n + 1 WHERE q.n < $2 RETURNING n", [ident, cap]);
    return r.rows.length > 0;
}
const give = (ident) => pool.query("UPDATE engine_sharp_quota SET n = GREATEST(n - 1, 0) WHERE ident = $1 AND day = (now() at time zone 'utc')::date", [ident]).catch(() => {});

async function generate(jpeg, seed) {
    const f = new FormData();
    f.append('prompt', PROMPT); f.append('width', '1024'); f.append('height', '1024'); f.append('seed', String(seed));
    f.append('input_image_0', new Blob([jpeg], { type: 'image/jpeg' }), 'in.jpg');
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.SHARP_ACCOUNT}/ai/run/@cf/black-forest-labs/flux-2-klein-4b`, { method: 'POST', headers: { Authorization: `Bearer ${process.env.SHARP_TOKEN}` }, body: f, signal: AbortSignal.timeout(60000) });
    const j = await r.json().catch(() => null), b64 = j && j.result && j.result.image;
    if (!b64) { const e = new Error(`sharp ${r.status} ${JSON.stringify((j && j.errors) || '').slice(0, 200)}`); e.status = r.status; e.daily = /\b4006\b|daily free allocation/.test(e.message); throw e; }
    return Buffer.from(b64, 'base64');
}

async function handle(req, res) {
    if (!process.env.SHARP_TOKEN || !process.env.SHARP_ACCOUNT) return res.status(503).json({ ok: false, reason: 'off' });
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String((req.body && req.body.image) || ''));
    const jpeg = m && Buffer.from(m[1], 'base64');
    if (!jpeg || jpeg.length < 1000 || jpeg.length > 700000 || jpeg[0] !== 0xFF || jpeg[1] !== 0xD8) return res.status(400).json({ ok: false, reason: 'bad_image' });
    const seed = Math.abs(parseInt(req.body.seed, 10)) % 1e6 || 7, who = 'u' + req.user.userId;
    const held = [];
    try {
        await ensure();
        if (!(await take(who, CAP_USER))) return res.status(429).json({ ok: false, reason: 'quota' });
        held.push(who);
        if (!(await take('all', CAP_ALL))) { await give(who); return res.status(429).json({ ok: false, reason: 'daily' }); }
        held.push('all');
        const out = await generate(jpeg, seed);
        res.set('Cache-Control', 'no-store').type('jpeg').send(out);
    } catch (e) {
        console.error('sharp:', e.message);
        // ما لم تُنفَّذ به عمليّةٌ يُردّ؛ والمهلةُ المنقضية تُحسب لأنّها قد تكون نُفّذت
        if (e.status) await Promise.all(held.map(give));
        res.status(e.daily || e.status === 429 ? 429 : 502).json({ ok: false, reason: e.daily ? 'daily' : e.status === 429 ? 'busy' : 'failed' });
    }
}
function mount(router) { router.post('/sharp', authenticateToken, handle); }
module.exports = { mount, generate, PROMPT };
