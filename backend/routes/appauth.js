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
            CREATE INDEX IF NOT EXISTS app_users_slug ON app_users(slug);
            CREATE TABLE IF NOT EXISTS app_accounts (
                id SERIAL PRIMARY KEY, slug TEXT NOT NULL, email TEXT NOT NULL, pass_hash TEXT NOT NULL,
                name TEXT, profile JSONB DEFAULT '{}'::jsonb, role TEXT DEFAULT 'user',
                created_at TIMESTAMPTZ DEFAULT now(), last_at TIMESTAMPTZ, logins INTEGER DEFAULT 0, disabled BOOLEAN DEFAULT false,
                reset_hash TEXT, reset_exp TIMESTAMPTZ, reset_tries INTEGER DEFAULT 0,
                UNIQUE (slug, email)
            );
            CREATE INDEX IF NOT EXISTS app_accounts_slug ON app_accounts(slug);
            ALTER TABLE app_accounts ADD COLUMN IF NOT EXISTS is_owner BOOLEAN DEFAULT false;
            CREATE TABLE IF NOT EXISTS app_invites (
                token_hash TEXT PRIMARY KEY, slug TEXT NOT NULL, email TEXT NOT NULL, role TEXT NOT NULL,
                expires_at TIMESTAMPTZ NOT NULL, used BOOLEAN DEFAULT false, created_at TIMESTAMPTZ DEFAULT now()
            );`);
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
    if (/^https:\/\/[a-z0-9.-]{4,190}$/.test(o)) {   // نطاقُ التطبيق أو دومينُه الخاصّ — والتحقّقُ الفعليّ في localGate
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

/* ============================================================================
   حساباتٌ خاصّة بالتطبيق (بلا أيّ أثرٍ لـ PalNovaa أمام الزائر)
   ----------------------------------------------------------------------------
   التطبيقُ يرسم شاشة الدخول/التسجيل بنفسه (اسمُه وشعارُه وألوانُه وحقولُه)، ويستدعي
   PN.auth.signUp/signIn — فتُحفَظ الحسابات هنا مشفّرةً (bcrypt) لكلّ تطبيقٍ على حدة،
   ويصدر نفسُ مفتاح الدخول ES256 (aud=app:<slug>) فتعمل صلاحيّات البيانات في الـWorker كما هي.
   المعرّف u_<24hex> مشتقٌّ من (التطبيق، الحساب) — بنفس صيغة الحسابات الأخرى فلا يلزم تحديث الـWorker.
   أوّلُ حسابٍ في التطبيق «admin» (صاحبه عادةً)، ويستطيع إدارة أدوار البقيّة.
   ============================================================================ */
const bcrypt = require('bcryptjs');
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
const ROLE_RE = /^[a-z][a-z0-9_-]{1,19}$/;
const localSub = (slug, id) => 'u_' + crypto.createHmac('sha256', keys().pairSecret).update(`local:${slug}:${id}`).digest('hex').slice(0, 24);
const RL = new Map();   // كبحُ المحاولات (لكلّ نسخة) — key → { t, n }
function limited(key, max, windowMs) {
    const now = Date.now(), r = RL.get(key);
    if (!r || now - r.t > windowMs) { RL.set(key, { t: now, n: 1 }); if (RL.size > 50000) RL.clear(); return false; }
    r.n++; return r.n > max;
}
const ipOf = (req) => String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
function cleanProfile(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return {};
    const out = {};
    for (const [k, v] of Object.entries(p).slice(0, 15)) {
        if (!/^[\w\u0600-\u06FF-]{1,40}$/.test(k) || ['password', 'pass', 'email', 'role'].includes(k.toLowerCase())) continue;
        if (v == null) continue;
        out[k] = typeof v === 'number' || typeof v === 'boolean' ? v : String(v).slice(0, 300);
    }
    return out;
}
function localUser(slug, a) {
    return { id: localSub(slug, a.id), name: a.name || String(a.email).split('@')[0], username: null, picture: null,
        email: a.email, role: a.role || 'user', owner: !!a.is_owner, profile: a.profile || {}, provider: 'local' };
}
function issueLocal(slug, a) {
    const now = Math.floor(Date.now() / 1000);
    const user = localUser(slug, a);
    const token = signJWT({ iss: ISSUER, aud: `app:${slug}`, sub: user.id, name: user.name, username: null, picture: null,
        email: user.email, role: user.role, prv: 'local', aid: a.id, iat: now, exp: now + TOKEN_TTL_S });
    return { ok: true, token, user, expires: (now + TOKEN_TTL_S) * 1000 };
}
function verifyJWT(tok, slug) {
    try {
        const m = /^([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(String(tok || ''));
        if (!m) return null;
        const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: keys().jwk.x, y: keys().jwk.y }, format: 'jwk' });
        const ok = crypto.verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(m[3], 'base64url'));
        if (!ok) return null;
        const pl = JSON.parse(Buffer.from(m[2], 'base64url').toString('utf8'));
        if (pl.aud !== `app:${slug}` || pl.iss !== ISSUER || !(pl.exp * 1000 > Date.now())) return null;
        return pl;
    } catch { return null; }
}
/* دومينٌ خاصّ مربوطٌ بهذا التطبيق بعينه (engine_domains) — ويُحفَظ الجوابُ دقيقةً */
const domCache = new Map();
async function customOrigin(slug, origin) {
    const m = /^https:\/\/(?:www\.)?([a-z0-9.-]+\.[a-z]{2,24})$/.exec(origin || '');
    if (!m) return false;
    const c = domCache.get(m[1]);
    if (c && Date.now() - c.at < 60e3) return c.slug === slug;
    let owner = null;
    try { owner = (await pool.query("SELECT slug FROM engine_domains WHERE domain=$1 AND status='active'", [m[1]])).rows[0]?.slug || null; } catch { return false; }
    if (domCache.size > 2000) domCache.clear();
    domCache.set(m[1], { slug: owner, at: Date.now() });
    return owner === slug;
}
/* تطبيقٌ له وصفٌ إداريّ: مديرُه يعيّنه صاحبُ المشروع من المحرّك — لا «أوّل من يسجّل» */
async function managed(slug) {
    try { return (await pool.query('SELECT manifest FROM app_configs WHERE slug=$1', [slug])).rows[0]?.manifest || null; } catch { return null; }
}
/* بوّابةٌ مشتركة: التطبيقُ موجود، والطلبُ من نطاقه هو */
async function localGate(req, res) {
    const origin = appCors(req, res);
    await ensure();
    const slug = String(req.body?.app || req.query?.app || '').toLowerCase();
    if (!SLUG_RE.test(slug)) { bad(res, 400, 'bad_app'); return null; }
    if (origin !== appOrigin(slug) && !(await customOrigin(slug, origin))) { bad(res, 403, 'origin_mismatch'); return null; }
    const app = await appInfo(slug);
    if (!app) { bad(res, 404, 'not_found'); return null; }
    return { slug, app };
}
async function accountFromBearer(req, slug) {
    const pl = verifyJWT(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''), slug);
    if (!pl || pl.prv !== 'local') return null;
    if (Number.isInteger(pl.aid)) {
        const a = (await pool.query('SELECT * FROM app_accounts WHERE id=$1 AND slug=$2 AND disabled=false', [pl.aid, slug])).rows[0];
        return a && localSub(slug, a.id) === pl.sub ? a : null;
    }
    const r = await pool.query('SELECT * FROM app_accounts WHERE slug=$1 AND disabled=false', [slug]);   // مفاتيحُ أقدم بلا aid
    return r.rows.find((a) => localSub(slug, a.id) === pl.sub) || null;
}
for (const path of ['/local/signup', '/local/signin', '/local/reset/request', '/local/reset/confirm', '/local/profile', '/local/users', '/local/role', '/local/me', '/local/transfer', '/local/invite', '/local/invite/accept']) {
    router.options(path, (req, res) => { appCors(req, res); res.status(204).end(); });
}

router.post('/local/signup', async (req, res) => {
    try {
        const g = await localGate(req, res); if (!g) return;
        const email = String(req.body?.email || '').trim().toLowerCase();
        const password = String(req.body?.password || '');
        const name = String(req.body?.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
        if (!EMAIL_RE.test(email)) return bad(res, 400, 'invalid_email');
        if (password.length < 8 || password.length > 200) return bad(res, 400, 'weak_password');
        if (limited(`su:${ipOf(req)}`, 12, 3600e3)) return bad(res, 429, 'rate_limited');
        const conf = await managed(g.slug);
        if (conf && conf.signup === false) return bad(res, 403, 'signup_closed');
        const hash = await bcrypt.hash(password, 10);
        const first = !conf && (await pool.query('SELECT 1 FROM app_accounts WHERE slug=$1 LIMIT 1', [g.slug])).rows.length === 0;
        let a;
        try {
            a = (await pool.query(`INSERT INTO app_accounts (slug, email, pass_hash, name, profile, role, last_at, logins)
                                   VALUES ($1,$2,$3,$4,$5,$6, now(), 1) RETURNING *`,
                [g.slug, email, hash, name || null, JSON.stringify(cleanProfile(req.body?.profile)), first ? 'admin' : 'user'])).rows[0];
        } catch (e) { if (e.code === '23505') return bad(res, 409, 'email_taken'); throw e; }
        return res.json(issueLocal(g.slug, a));
    } catch (e) { return bad(res, 500, 'server'); }
});

router.post('/local/signin', async (req, res) => {
    try {
        const g = await localGate(req, res); if (!g) return;
        const email = String(req.body?.email || '').trim().toLowerCase();
        const password = String(req.body?.password || '');
        if (!EMAIL_RE.test(email) || !password) return bad(res, 400, 'bad_credentials');
        if (limited(`si:${g.slug}:${email}:${ipOf(req)}`, 8, 600e3)) return bad(res, 429, 'rate_limited');
        const a = (await pool.query('SELECT * FROM app_accounts WHERE slug=$1 AND email=$2', [g.slug, email])).rows[0];
        const ok = a && !a.disabled && await bcrypt.compare(password, a.pass_hash);
        if (!ok) return bad(res, 401, 'bad_credentials');
        pool.query('UPDATE app_accounts SET last_at=now(), logins=logins+1 WHERE id=$1', [a.id]).catch(() => {});
        return res.json(issueLocal(g.slug, a));
    } catch (e) { return bad(res, 500, 'server'); }
});

/* استعادةُ كلمة المرور: رمزٌ من 6 أرقام (15 دقيقة، 5 محاولات) يصل البريدَ باسم التطبيق نفسه */
router.post('/local/reset/request', async (req, res) => {
    try {
        const g = await localGate(req, res); if (!g) return;
        const email = String(req.body?.email || '').trim().toLowerCase();
        if (!EMAIL_RE.test(email)) return bad(res, 400, 'invalid_email');
        if (limited(`rr:${g.slug}:${email}`, 3, 900e3) || limited(`rri:${ipOf(req)}`, 10, 3600e3)) return bad(res, 429, 'rate_limited');
        const a = (await pool.query('SELECT id FROM app_accounts WHERE slug=$1 AND email=$2 AND disabled=false', [g.slug, email])).rows[0];
        if (a) {
            const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
            await pool.query("UPDATE app_accounts SET reset_hash=$2, reset_exp=now() + interval '15 minutes', reset_tries=0 WHERE id=$1", [a.id, sha(`${g.slug}:${code}`)]);
            const title = String(g.app.title || 'التطبيق').replace(/[<>"]/g, '').slice(0, 60);
            try {
                await require('../utils/emailService').sendEmail({
                    to: email, fromName: title, subject: `رمز استعادة كلمة المرور — ${title}`,
                    text: `رمز استعادة كلمة المرور في ${title}: ${code}\nصالحٌ 15 دقيقة. إن لم تطلبه فتجاهل هذه الرسالة.`,
                    html: `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;max-width:460px;margin:auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px">
                        <h2 style="margin:0 0 8px;font-size:18px;color:#111">${title}</h2>
                        <p style="margin:0 0 16px;color:#444">رمز استعادة كلمة المرور:</p>
                        <div style="font:700 30px/1 monospace;letter-spacing:8px;text-align:center;padding:14px;background:#f5f5f5;border-radius:10px;color:#111" dir="ltr">${code}</div>
                        <p style="margin:16px 0 0;color:#777;font-size:13px">صالحٌ 15 دقيقة. إن لم تطلبه فتجاهل هذه الرسالة.</p></div>`,
                });
            } catch { /* البريد تحسينٌ — الجواب واحدٌ دائماً */ }
        }
        return res.json({ ok: true });   // الجوابُ نفسُه سواءٌ وُجد الحساب أم لا (لا كشف للحسابات)
    } catch (e) { return bad(res, 500, 'server'); }
});

router.post('/local/reset/confirm', async (req, res) => {
    try {
        const g = await localGate(req, res); if (!g) return;
        const email = String(req.body?.email || '').trim().toLowerCase();
        const code = String(req.body?.code || '').replace(/\D/g, '');
        const password = String(req.body?.password || '');
        if (password.length < 8 || password.length > 200) return bad(res, 400, 'weak_password');
        const a = (await pool.query('SELECT * FROM app_accounts WHERE slug=$1 AND email=$2 AND disabled=false', [g.slug, email])).rows[0];
        if (!a || !a.reset_hash || !(new Date(a.reset_exp) > new Date()) || a.reset_tries >= 5) return bad(res, 400, 'invalid_code');
        if (sha(`${g.slug}:${code}`) !== a.reset_hash) {
            await pool.query('UPDATE app_accounts SET reset_tries=reset_tries+1 WHERE id=$1', [a.id]);
            return bad(res, 400, 'invalid_code');
        }
        const hash = await bcrypt.hash(password, 10);
        const u = (await pool.query('UPDATE app_accounts SET pass_hash=$2, reset_hash=NULL, reset_exp=NULL, reset_tries=0, last_at=now(), logins=logins+1 WHERE id=$1 RETURNING *', [a.id, hash])).rows[0];
        return res.json(issueLocal(g.slug, u));
    } catch (e) { return bad(res, 500, 'server'); }
});

/* الملفّ الشخصيّ: الاسم + حقولُ التسجيل الإضافيّة */
router.post('/local/profile', async (req, res) => {
    try {
        const g = await localGate(req, res); if (!g) return;
        const a = await accountFromBearer(req, g.slug);
        if (!a) return bad(res, 401, 'unauthenticated');
        const name = req.body?.name != null ? String(req.body.name).replace(/\s+/g, ' ').trim().slice(0, 80) : a.name;
        const profile = req.body?.profile ? { ...(a.profile || {}), ...cleanProfile(req.body.profile) } : a.profile;
        const u = (await pool.query('UPDATE app_accounts SET name=$2, profile=$3 WHERE id=$1 RETURNING *', [a.id, name || null, JSON.stringify(profile || {})])).rows[0];
        return res.json(issueLocal(g.slug, u));
    } catch (e) { return bad(res, 500, 'server'); }
});

/* لمدير التطبيق (role=admin): قائمةُ المستخدمين وتغييرُ أدوارهم */
router.post('/local/users', async (req, res) => {
    try {
        const g = await localGate(req, res); if (!g) return;
        const me = await accountFromBearer(req, g.slug);
        if (!me) return bad(res, 401, 'unauthenticated');
        if (me.role !== 'admin') return bad(res, 403, 'forbidden');
        const r = await pool.query('SELECT * FROM app_accounts WHERE slug=$1 ORDER BY created_at LIMIT 2000', [g.slug]);
        return res.json({ ok: true, users: r.rows.map((a) => ({ ...localUser(g.slug, a), created: a.created_at, last: a.last_at, disabled: a.disabled })) });
    } catch (e) { return bad(res, 500, 'server'); }
});
router.post('/local/role', async (req, res) => {
    try {
        const g = await localGate(req, res); if (!g) return;
        const me = await accountFromBearer(req, g.slug);
        if (!me) return bad(res, 401, 'unauthenticated');
        if (me.role !== 'admin') return bad(res, 403, 'forbidden');
        const target = String(req.body?.id || ''), role = String(req.body?.role || '').toLowerCase();
        const disabled = typeof req.body?.disabled === 'boolean' ? req.body.disabled : null;
        if (role && !ROLE_RE.test(role)) return bad(res, 400, 'bad_role');
        const rows = (await pool.query('SELECT id, is_owner FROM app_accounts WHERE slug=$1', [g.slug])).rows;
        const t = rows.find((a) => localSub(g.slug, a.id) === target);
        if (!t) return bad(res, 404, 'not_found');
        if (t.is_owner && t.id !== me.id) return bad(res, 403, 'owner_protected');   // المالكُ لا يعزله مديرٌ آخر — بل ينقل الملكيّة بنفسه
        if (t.id === me.id && (role && role !== 'admin' || disabled)) return bad(res, 400, 'cannot_demote_self');
        const u = (await pool.query('UPDATE app_accounts SET role=COALESCE($2, role), disabled=COALESCE($3, disabled) WHERE id=$1 RETURNING *', [t.id, role || null, disabled])).rows[0];
        return res.json({ ok: true, user: localUser(g.slug, u) });
    } catch (e) { return bad(res, 500, 'server'); }
});

/* تحديثُ الجلسة: الدورُ الحاليّ من القاعدة + مفتاحٌ جديد (جلسةٌ متجدّدة) */
router.post('/local/me', async (req, res) => {
    try {
        const g = await localGate(req, res); if (!g) return;
        const a = await accountFromBearer(req, g.slug);
        if (!a) return bad(res, 401, 'unauthenticated');
        return res.json(issueLocal(g.slug, a));
    } catch (e) { return bad(res, 500, 'server'); }
});

/* نقلُ الملكيّة: المالكُ وحده، ويبقى مديراً. معاملةٌ واحدة كي لا يبقى التطبيق بلا مالك */
router.post('/local/transfer', async (req, res) => {
    try {
        const g = await localGate(req, res); if (!g) return;
        const me = await accountFromBearer(req, g.slug);
        if (!me) return bad(res, 401, 'unauthenticated');
        if (!me.is_owner) return bad(res, 403, 'owner_only');
        if (limited(`tr:${g.slug}`, 8, 600e3)) return bad(res, 429, 'rate_limited');
        if (!(await bcrypt.compare(String(req.body?.password || ''), me.pass_hash))) return bad(res, 401, 'wrong_password');
        const rows = (await pool.query('SELECT id FROM app_accounts WHERE slug=$1 AND disabled=false', [g.slug])).rows;
        const t = rows.find((a) => localSub(g.slug, a.id) === String(req.body?.id || ''));
        if (!t || t.id === me.id) return bad(res, 404, 'not_found');
        await pool.query("UPDATE app_accounts SET is_owner = (id=$2), role='admin' WHERE slug=$1 AND id IN ($2,$3)", [g.slug, t.id, me.id]);
        return res.json(issueLocal(g.slug, { ...me, is_owner: false, role: 'admin' }));
    } catch (e) { return bad(res, 500, 'server'); }
});

/* دعوةٌ برابطٍ إلى بريدٍ بعينه (7 أيّام، مرّةً واحدة): الصلاحيّةُ تُمنح لمن يملك الرابط المرسَل لا لمن يكتب البريد */
router.post('/local/invite', async (req, res) => {
    try {
        const g = await localGate(req, res); if (!g) return;
        const me = await accountFromBearer(req, g.slug);
        if (!me) return bad(res, 401, 'unauthenticated');
        if (me.role !== 'admin') return bad(res, 403, 'forbidden');
        const email = String(req.body?.email || '').trim().toLowerCase(), role = String(req.body?.role || 'admin').toLowerCase();
        if (!EMAIL_RE.test(email)) return bad(res, 400, 'invalid_email');
        if (!ROLE_RE.test(role)) return bad(res, 400, 'bad_role');
        if ((await pool.query('SELECT 1 FROM app_accounts WHERE slug=$1 AND email=$2 AND is_owner', [g.slug, email])).rows.length) return bad(res, 403, 'owner_protected');
        if (limited(`iv:${g.slug}`, 20, 86400e3)) return bad(res, 429, 'rate_limited');
        const tok = b64u(crypto.randomBytes(24));
        await pool.query("INSERT INTO app_invites (token_hash, slug, email, role, expires_at) VALUES ($1,$2,$3,$4, now() + interval '7 days')", [sha(tok), g.slug, email, role]);
        const link = `${req.headers.origin}/invite?t=${tok}`;
        const title = String(g.app.title || 'التطبيق').replace(/[<>"&\r\n]/g, '').slice(0, 60);
        const sent = await require('../utils/emailService').sendEmail({ to: email, fromName: title, subject: `دعوةٌ للانضمام إلى ${title}`,
            text: `دُعيتَ إلى ${title}. افتح الرابط لتفعيل حسابك (صالحٌ 7 أيّام): ${link}`,
            html: `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;max-width:460px;margin:auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px"><h2 style="margin:0 0 8px;font-size:18px;color:#111">${title}</h2><p style="color:#444">دُعيتَ للانضمام إلى فريق ${title}. فعّل حسابك خلال 7 أيّام:</p><p><a href="${link}" style="display:inline-block;padding:12px 22px;background:#111;color:#fff;border-radius:10px;text-decoration:none">تفعيل الحساب</a></p></div>` }).catch(() => false);
        return res.json({ ok: true, link, sent: !!sent });
    } catch (e) { return bad(res, 500, 'server'); }
});
router.post('/local/invite/accept', async (req, res) => {
    try {
        const g = await localGate(req, res); if (!g) return;
        if (limited(`ia:${ipOf(req)}`, 20, 3600e3)) return bad(res, 429, 'rate_limited');
        const password = String(req.body?.password || ''), name = String(req.body?.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
        if (password.length < 8 || password.length > 200) return bad(res, 400, 'weak_password');
        const inv = (await pool.query('UPDATE app_invites SET used=true WHERE token_hash=$1 AND slug=$2 AND used=false AND expires_at > now() RETURNING email, role', [sha(String(req.body?.token || '')), g.slug])).rows[0];
        if (!inv) return bad(res, 400, 'invalid_invite');
        const hash = await bcrypt.hash(password, 10);
        const a = (await pool.query(`INSERT INTO app_accounts (slug, email, pass_hash, name, role, last_at, logins) VALUES ($1,$2,$3,$4,$5,now(),1)
            ON CONFLICT (slug, email) DO UPDATE SET pass_hash=$3, name=COALESCE(NULLIF($4,''), app_accounts.name), role=CASE WHEN app_accounts.is_owner THEN app_accounts.role ELSE $5 END, disabled=false, last_at=now() RETURNING *`,
            [g.slug, inv.email, hash, name, inv.role])).rows[0];
        return res.json(issueLocal(g.slug, a));
    } catch (e) { return bad(res, 500, 'server'); }
});

/* ---------- من المحرّك: صاحبُ المشروع يعيّن حساب الأدمن لتطبيقه ---------- */
async function ownerGate(req, res) {
    await ensure();
    const slug = String(req.params.slug || '').toLowerCase();
    if (!SLUG_RE.test(slug)) { bad(res, 400, 'bad_app'); return null; }
    const app = await appInfo(slug);
    if (!app) { bad(res, 404, 'not_found'); return null; }
    const uid = Number(req.user.userId || req.user.id);
    if (!uid || Number(app.owner_id) !== uid) { bad(res, 403, 'not_owner'); return null; }
    return { slug, app };
}
router.get('/owner/:slug', authenticateToken, async (req, res) => {
    try {
        const g = await ownerGate(req, res); if (!g) return;
        const r = await pool.query("SELECT email, name, is_owner, last_at FROM app_accounts WHERE slug=$1 AND role='admin' AND disabled=false ORDER BY is_owner DESC NULLS LAST, id", [g.slug]);
        return res.json({ ok: true, managed: !!(await managed(g.slug)), url: appOrigin(g.slug), admins: r.rows });
    } catch (e) { return bad(res, 500, 'server'); }
});
router.post('/owner/:slug', authenticateToken, async (req, res) => {
    try {
        const g = await ownerGate(req, res); if (!g) return;
        const email = String(req.body?.email || '').trim().toLowerCase(), password = String(req.body?.password || '');
        if (!EMAIL_RE.test(email)) return bad(res, 400, 'invalid_email');
        if (password.length < 8 || password.length > 200) return bad(res, 400, 'weak_password');
        if (limited(`ow:${g.slug}`, 10, 3600e3)) return bad(res, 429, 'rate_limited');
        const hash = await bcrypt.hash(password, 10);
        const had = (await pool.query('SELECT 1 FROM app_accounts WHERE slug=$1 AND is_owner AND disabled=false', [g.slug])).rows.length > 0;
        const a = (await pool.query(`INSERT INTO app_accounts (slug, email, pass_hash, name, role, is_owner) VALUES ($1,$2,$3,$4,'admin',$5)
            ON CONFLICT (slug, email) DO UPDATE SET pass_hash=$3, role='admin', disabled=false, is_owner = app_accounts.is_owner OR $5 RETURNING email, is_owner`,
            [g.slug, email, hash, String(req.body?.name || '').trim().slice(0, 80) || 'المدير', !had])).rows[0];
        return res.json({ ok: true, admin: a, url: appOrigin(g.slug) + '/admin' });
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
        const l = await pool.query(`SELECT COUNT(*)::int AS accounts, COUNT(*) FILTER (WHERE last_at > now() - interval '7 days')::int AS active7
                                    FROM app_accounts WHERE slug = $1 AND disabled = false`, [slug]).catch(() => ({ rows: [{ accounts: 0, active7: 0 }] }));
        return res.json({ ok: true, stats: { ...r.rows[0], localAccounts: l.rows[0].accounts, localActive7: l.rows[0].active7 } });
    } catch (e) { return bad(res, 500, 'server'); }
});

// للاختبار والتحقّق المتقاطع (لا يُصدّر أسراراً)
router._internal = { keys, signJWT, pairwise, validRedirect, verifyJWT, localSub, gate: localGate, customOrigin, accountFromBearer, limited, ipOf };
module.exports = router;
