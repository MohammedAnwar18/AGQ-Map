/* ============================================================================
   PalNovaa Auth للتطبيقات — /api/appauth
   ----------------------------------------------------------------------------
   يتيح لأيّ تطبيقٍ يبنيه المحرّك (https://<slug>.palnovaa.com) تسجيلَ دخول زوّاره
   بحساب PalNovaa، بينما يبقى نظامُ الدخول كلُّه عندنا وتحت تحكّمنا:

   1) التطبيق يحوّل الزائر إلى  palnovaa.com/app-login?app=<slug>&redirect=<url>&state=<s>
   2) نحن نسجّل دخوله (صفحتنا) ونسأله الموافقة، ثمّ نصدر «رمزاً لمرّةٍ واحدة» (دقيقتان)
      ونعيده إلى رابط التطبيق نفسه فقط (يُتحقّق أنّ المضيف = <slug>.palnovaa.com).
   3) التطبيق يستبدل الرمز بـ «مفتاح دخولٍ خاصٍّ بهذا التطبيق» (JWT موقّع ES256،
      aud=app:<slug>) — لا يصلح لأيّ تطبيقٍ آخر ولا للموقع الرئيسيّ.
   4) خادم التطبيقات (Cloudflare Worker) يتحقّق من التوقيع بالمفتاح العامّ (/jwks)
      ويطبّق صلاحيّات البيانات (كلُّ مستخدمٍ وبياناته).

   الخصوصيّة: المعرّفُ داخل التطبيق «زوجيّ» (pairwise) — مشتقٌّ من (المستخدم، التطبيق)،
   فلا يستطيع تطبيقان ربطَ مستخدمٍ واحد. لا يرى التطبيقُ البريدَ ولا كلمةَ المرور أبداً؛
   فقط الاسمَ والصورة.

   المفاتيح: زوجُ ES256 مشتقٌّ حتميّاً من APP_AUTH_SEED (أو JWT_SECRET) — بلا أسرارٍ جديدة،
   والمفتاحُ العامّ منشورٌ في /jwks. لتدوير المفاتيح: غيّر APP_AUTH_SEED.
   ============================================================================ */
const express = require('express');
const crypto = require('crypto');
const pool = require('../config/database');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();
const SLUG_RE = /^[a-z0-9]{5,12}$/;
const APPS_BASE = (process.env.APPS_BASE || 'palnovaa.com').toLowerCase();
const CODE_TTL_MS = 2 * 60 * 1000;
const TOKEN_TTL_S = 7 * 24 * 3600;
const ISSUER = 'https://palnovaa.com';

/* ---------- المفاتيح (ES256 حتميّ) ---------- */
const P256_N = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
let KEYS = null;
function keys() {
    if (KEYS) return KEYS;
    const seed = process.env.APP_AUTH_SEED || process.env.JWT_SECRET;
    if (!seed) throw new Error('APP_AUTH_SEED/JWT_SECRET missing');
    // d ∈ [1, n-1] من HMAC — مفتاحٌ خاصٌّ ثابتٌ عبر كلّ نسخ الدالّة
    let d = BigInt('0x' + crypto.createHmac('sha256', seed).update('palnovaa-app-auth-es256-v1').digest('hex')) % (P256_N - 1n) + 1n;
    const dBuf = Buffer.from(d.toString(16).padStart(64, '0'), 'hex');
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.setPrivateKey(dBuf);
    const pub = ecdh.getPublicKey();                       // 0x04 || X || Y
    const x = b64u(pub.subarray(1, 33)), y = b64u(pub.subarray(33, 65));
    const kid = crypto.createHash('sha256').update(pub).digest('hex').slice(0, 16);
    const privateKey = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: b64u(dBuf), x, y }, format: 'jwk' });
    const pairSecret = crypto.createHmac('sha256', seed).update('palnovaa-app-auth-pairwise-v1').digest();
    KEYS = { privateKey, jwk: { kty: 'EC', crv: 'P-256', x, y, kid, alg: 'ES256', use: 'sig' }, kid, pairSecret };
    return KEYS;
}
function signJWT(payload) {
    const k = keys();
    const head = b64u(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: k.kid }));
    const body = b64u(JSON.stringify(payload));
    const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key: k.privateKey, dsaEncoding: 'ieee-p1363' });
    return `${head}.${body}.${b64u(sig)}`;
}
const pairwise = (userId, slug) => 'u_' + crypto.createHmac('sha256', keys().pairSecret).update(`${slug}:${userId}`).digest('hex').slice(0, 24);
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

/* ---------- الجداول (تُنشأ عند أوّل استعمال) ---------- */
let ensured = null;
function ensure() {
    if (ensured) return ensured;
    ensured = (async () => {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS app_auth_codes (
                code_hash TEXT PRIMARY KEY, slug TEXT NOT NULL, user_id INTEGER NOT NULL,
                redirect TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL, used BOOLEAN DEFAULT false,
                created_at TIMESTAMPTZ DEFAULT now()
            );
            CREATE TABLE IF NOT EXISTS app_users (
                slug TEXT NOT NULL, user_id INTEGER NOT NULL, sub TEXT NOT NULL,
                first_at TIMESTAMPTZ DEFAULT now(), last_at TIMESTAMPTZ DEFAULT now(), logins INTEGER DEFAULT 1,
                revoked BOOLEAN DEFAULT false,
                PRIMARY KEY (slug, user_id)
            );
            CREATE INDEX IF NOT EXISTS app_users_slug ON app_users(slug);`);
    })().catch((e) => { ensured = null; throw e; });
    return ensured;
}

/* ---------- أدوات ---------- */
const appOrigin = (slug) => `https://${slug}.${APPS_BASE}`;
function validRedirect(slug, redirect) {
    try {
        const u = new URL(redirect);
        return u.protocol === 'https:' && u.hostname === `${slug}.${APPS_BASE}` && !u.username && !u.password;
    } catch { return false; }
}
async function appInfo(slug) {
    const r = await pool.query('SELECT slug, title, owner_id FROM engine_projects WHERE slug = $1', [slug]);
    return r.rows[0] || null;
}
const absPic = (p) => (p && /^https:\/\//.test(p) ? p : null);
// CORS للتطبيقات فقط (*.palnovaa.com) — نقطة استبدال الرمز تُستدعى من نطاق التطبيق
function appCors(req, res) {
    const o = req.headers.origin || '';
    if (/^https:\/\/[a-z0-9]{5,12}\.palnovaa\.com$/.test(o)) {
        res.setHeader('Access-Control-Allow-Origin', o);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.setHeader('Access-Control-Max-Age', '86400');
    }
    return o;
}
const bad = (res, code, reason) => res.status(code).json({ ok: false, reason });

/* ---------- المفتاح العامّ ---------- */
router.get('/jwks', (req, res) => {
    try {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        return res.json({ keys: [keys().jwk] });
    } catch (e) { return bad(res, 500, 'keys'); }
});

/* ---------- معلومات التطبيق لشاشة الموافقة ---------- */
router.get('/app/:slug', async (req, res) => {
    try {
        const slug = String(req.params.slug || '').toLowerCase();
        if (!SLUG_RE.test(slug)) return bad(res, 400, 'bad_app');
        const a = await appInfo(slug);
        if (!a) return bad(res, 404, 'not_found');
        return res.json({ ok: true, app: { slug: a.slug, title: a.title, origin: appOrigin(slug) } });
    } catch (e) { return bad(res, 500, 'server'); }
});

/* ---------- هل وافق هذا المستخدمُ على التطبيق سابقاً؟ ---------- */
router.get('/consent/:slug', authenticateToken, async (req, res) => {
    try {
        await ensure();
        const slug = String(req.params.slug || '').toLowerCase();
        const uid = Number(req.user.userId || req.user.id);
        const r = await pool.query('SELECT revoked FROM app_users WHERE slug=$1 AND user_id=$2', [slug, uid]);
        return res.json({ ok: true, granted: !!(r.rows[0] && !r.rows[0].revoked) });
    } catch (e) { return bad(res, 500, 'server'); }
});

/* ---------- الموافقة ⇒ رمزٌ لمرّةٍ واحدة ---------- */
router.post('/authorize', authenticateToken, async (req, res) => {
    try {
        await ensure();
        const slug = String(req.body?.app || '').toLowerCase();
        const redirect = String(req.body?.redirect || '');
        const state = String(req.body?.state || '').slice(0, 200);
        if (!SLUG_RE.test(slug)) return bad(res, 400, 'bad_app');
        if (!validRedirect(slug, redirect)) return bad(res, 400, 'bad_redirect');
        if (!(await appInfo(slug))) return bad(res, 404, 'not_found');
        const uid = Number(req.user.userId || req.user.id);
        if (!uid) return bad(res, 401, 'no_user');
        const code = b64u(crypto.randomBytes(32));
        await pool.query('INSERT INTO app_auth_codes (code_hash, slug, user_id, redirect, expires_at) VALUES ($1,$2,$3,$4,$5)',
            [sha(code), slug, uid, redirect, new Date(Date.now() + CODE_TTL_MS)]);
        await pool.query(`INSERT INTO app_users (slug, user_id, sub) VALUES ($1,$2,$3)
                          ON CONFLICT (slug, user_id) DO UPDATE SET last_at = now(), logins = app_users.logins + 1, revoked = false`,
            [slug, uid, pairwise(uid, slug)]);
        // تنظيفٌ خفيف للرموز المنتهية
        pool.query("DELETE FROM app_auth_codes WHERE expires_at < now() - interval '1 hour'").catch(() => {});
        const u = new URL(redirect);
        const hash = new URLSearchParams({ pn_code: code, ...(state ? { pn_state: state } : {}) });
        u.hash = hash.toString();
        return res.json({ ok: true, redirect: u.toString() });
    } catch (e) { return bad(res, 500, 'server'); }
});

/* ---------- استبدالُ الرمز بمفتاح دخول التطبيق ---------- */
router.options('/token', (req, res) => { appCors(req, res); res.status(204).end(); });
router.post('/token', async (req, res) => {
    const origin = appCors(req, res);
    try {
        await ensure();
        const slug = String(req.body?.app || '').toLowerCase();
        const code = String(req.body?.code || '');
        if (!SLUG_RE.test(slug) || !code) return bad(res, 400, 'bad_request');
        if (origin && origin !== appOrigin(slug)) return bad(res, 403, 'origin_mismatch');
        // استهلاكٌ ذرّيّ: الرمز يصلح مرّةً واحدة
        const r = await pool.query(`UPDATE app_auth_codes SET used = true
                                    WHERE code_hash = $1 AND slug = $2 AND used = false AND expires_at > now()
                                    RETURNING user_id`, [sha(code), slug]);
        if (!r.rows.length) return bad(res, 400, 'invalid_code');
        const uid = r.rows[0].user_id;
        const u = (await pool.query('SELECT id, username, full_name, profile_picture FROM users WHERE id = $1', [uid])).rows[0];
        if (!u) return bad(res, 404, 'no_user');
        const now = Math.floor(Date.now() / 1000);
        const sub = pairwise(uid, slug);
        const user = { id: sub, name: u.full_name || u.username || 'مستخدم', username: u.username || null, picture: absPic(u.profile_picture) };
        const token = signJWT({ iss: ISSUER, aud: `app:${slug}`, sub, name: user.name, username: user.username, picture: user.picture, iat: now, exp: now + TOKEN_TTL_S });
        return res.json({ ok: true, token, user, expires: (now + TOKEN_TTL_S) * 1000 });
    } catch (e) { return bad(res, 500, 'server'); }
});

/* ---------- لصاحب التطبيق: عددُ مستخدميه فقط (لا هويّات) ---------- */
router.get('/stats/:slug', authenticateToken, async (req, res) => {
    try {
        await ensure();
        const slug = String(req.params.slug || '').toLowerCase();
        const a = await appInfo(slug);
        if (!a) return bad(res, 404, 'not_found');
        const uid = Number(req.user.userId || req.user.id);
        if (a.owner_id !== uid && req.user.role !== 'admin') return bad(res, 403, 'not_owner');
        const r = await pool.query(`SELECT COUNT(*)::int AS users, COALESCE(SUM(logins),0)::int AS logins,
                                    COUNT(*) FILTER (WHERE last_at > now() - interval '7 days')::int AS active7
                                    FROM app_users WHERE slug = $1 AND revoked = false`, [slug]);
        return res.json({ ok: true, stats: r.rows[0] });
    } catch (e) { return bad(res, 500, 'server'); }
});

// للاختبار والتحقّق المتقاطع (لا يُصدّر أسراراً)
router._internal = { keys, signJWT, pairwise, validRedirect };
module.exports = router;
