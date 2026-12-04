/* ============================================================================
   تسجيل الدخول بحساب GitHub — تدفّق OAuth (Authorization Code)
   ----------------------------------------------------------------------------
   GET /api/auth/github?from=/path      ← يحوّل الزائر إلى GitHub للموافقة
   GET /api/auth/github/callback        ← يعود من GitHub: نستبدل الرمز بهويّته، نربط/ننشئ الحساب،
                                          ثمّ نعيده إلى /login#gh_token=… (في الـfragment فلا يصل لأيّ خادمٍ أو سجلّ)

   الحماية من تزوير الدخول (login CSRF): «state» موقّعٌ بـ HMAC ومؤقّت (10 دقائق) ويحمل nonce
   يطابق كعكةً httpOnly في متصفّح الزائر نفسه — فلا يمكن لرابطٍ من موقعٍ آخر إدخالُك بحساب غيرك.
   الربط بحسابٍ موجود يتمّ فقط بالبريد **الموثّق والأساسيّ** في GitHub.

   البيئة: GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET (من GitHub → Settings → Developer settings → OAuth Apps)
           GITHUB_CALLBACK_URL (افتراضيّاً https://palnovaa.com/api/auth/github/callback)
           GITHUB_RETURN_URL   (افتراضيّاً https://palnovaa.com)
   ============================================================================ */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../config/database');

const CLIENT_ID = () => process.env.GITHUB_CLIENT_ID || '';
const CLIENT_SECRET = () => process.env.GITHUB_CLIENT_SECRET || '';
const CALLBACK = () => process.env.GITHUB_CALLBACK_URL || 'https://palnovaa.com/api/auth/github/callback';
const RETURN = () => (process.env.GITHUB_RETURN_URL || 'https://palnovaa.com').replace(/\/+$/, '');
const SECRET = () => process.env.JWT_SECRET || 'spatial_social_network_secret_key_2024_change_in_production';
const COOKIE = 'pn_gh_oauth';
const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// «من أين أتى» — مسارٌ داخليّ فقط (لا تحويلَ مفتوحاً لموقعٍ خارجيّ)
const safeFrom = (f) => (typeof f === 'string' && /^\/(?!\/)[\w\-./?=&%#]*$/.test(f) && f.length < 300 ? f : '');

function signState(payload) {
    const body = b64u(JSON.stringify(payload));
    const sig = b64u(crypto.createHmac('sha256', SECRET()).update('gh-state:' + body).digest());
    return `${body}.${sig}`;
}
function readState(state) {
    const [body, sig] = String(state || '').split('.');
    if (!body || !sig) return null;
    const want = b64u(crypto.createHmac('sha256', SECRET()).update('gh-state:' + body).digest());
    if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
    try {
        const p = JSON.parse(Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
        if (!p.exp || p.exp < Date.now()) return null;
        return p;
    } catch { return null; }
}
const cookieOf = (req, name) => {
    const m = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(name + '='));
    return m ? decodeURIComponent(m.slice(name.length + 1)) : '';
};
const back = (res, hash) => res.redirect(302, `${RETURN()}/login#${new URLSearchParams(hash).toString()}`);

async function ghJson(url, token) {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'PalNovaa-Login', 'X-GitHub-Api-Version': '2022-11-28' } });
    if (!r.ok) throw new Error(`github ${r.status}`);
    return r.json();
}

// GET /api/auth/github
const githubStart = (req, res) => {
    if (!CLIENT_ID() || !CLIENT_SECRET()) return back(res, { gh_error: 'الدخول عبر GitHub غير مفعّل بعد على الخادم.' });
    const nonce = b64u(crypto.randomBytes(18));
    const state = signState({ n: nonce, from: safeFrom(req.query.from), exp: Date.now() + 10 * 60 * 1000 });
    res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(nonce)}; Path=/api/auth/github; Max-Age=600; HttpOnly; Secure; SameSite=Lax`);
    const u = new URL('https://github.com/login/oauth/authorize');
    u.searchParams.set('client_id', CLIENT_ID());
    u.searchParams.set('redirect_uri', CALLBACK());
    u.searchParams.set('scope', 'read:user user:email');
    u.searchParams.set('state', state);
    u.searchParams.set('allow_signup', 'true');
    return res.redirect(302, u.toString());
};

// GET /api/auth/github/callback
const githubCallback = async (req, res) => {
    const clearCookie = `${COOKIE}=; Path=/api/auth/github; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
    res.setHeader('Set-Cookie', clearCookie);
    try {
        if (req.query.error) return back(res, { gh_error: req.query.error === 'access_denied' ? 'أُلغي الدخول عبر GitHub.' : 'تعذّر الدخول عبر GitHub.' });
        const st = readState(req.query.state);
        const nonce = cookieOf(req, COOKIE);
        if (!st || !nonce || st.n !== nonce) return back(res, { gh_error: 'انتهت صلاحيّة طلب الدخول — حاول مجدّداً.' });
        const code = String(req.query.code || '');
        if (!code) return back(res, { gh_error: 'تعذّر الدخول عبر GitHub.' });

        // استبدالُ الرمز بمفتاح وصولٍ (على الخادم فقط — السرّ لا يغادره)
        const tr = await fetch('https://github.com/login/oauth/access_token', {
            method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify({ client_id: CLIENT_ID(), client_secret: CLIENT_SECRET(), code, redirect_uri: CALLBACK() }),
        });
        const tj = await tr.json().catch(() => ({}));
        if (!tj.access_token) return back(res, { gh_error: 'تعذّر التحقّق من GitHub — حاول مجدّداً.' });

        const [gu, emails] = await Promise.all([ghJson('https://api.github.com/user', tj.access_token), ghJson('https://api.github.com/user/emails', tj.access_token).catch(() => [])]);
        const primary = (Array.isArray(emails) ? emails : []).find((e) => e.primary && e.verified) || (Array.isArray(emails) ? emails : []).find((e) => e.verified);
        const email = primary ? String(primary.email).toLowerCase() : null;
        const githubId = String(gu.id);
        if (!email) return back(res, { gh_error: 'حسابك على GitHub بلا بريدٍ موثّق — وثّق بريدك في GitHub ثمّ حاول مجدّداً.' });

        await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS github_id VARCHAR(64)').catch(() => {});
        // أوّلاً بمعرّف GitHub (ثابتٌ ولو تغيّر البريد)، ثمّ بالبريد الموثّق
        let user = (await pool.query('SELECT * FROM users WHERE github_id = $1 LIMIT 1', [githubId])).rows[0];
        if (!user) user = (await pool.query('SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1', [email])).rows[0];

        if (!user) {
            let base = String(gu.login || email.split('@')[0]).replace(/[^a-zA-Z0-9_]/g, '').slice(0, 24);
            if (base.length < 3) base = `user_${Date.now().toString().slice(-4)}`;
            let username = base;
            if ((await pool.query('SELECT 1 FROM users WHERE username = $1', [username])).rows.length) username = `${base}_${Math.floor(Math.random() * 10000)}`;
            const password_hash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);   // لن تُستعمل — الدخول عبر GitHub
            user = (await pool.query(
                `INSERT INTO users (username, email, password_hash, full_name, profile_picture, github_id, is_online, role)
                 VALUES ($1,$2,$3,$4,$5,$6,TRUE,'user') RETURNING id, username, email, full_name, profile_picture, role`,
                [username, email, password_hash, gu.name || gu.login || username, gu.avatar_url || null, githubId])).rows[0];
        } else {
            await pool.query('UPDATE users SET github_id = COALESCE(github_id, $1), profile_picture = COALESCE(profile_picture, $2), is_online = TRUE WHERE id = $3',
                [githubId, gu.avatar_url || null, user.id]);
        }

        const token = jwt.sign({ userId: user.id, username: user.username, role: user.role || 'user' }, SECRET(), { expiresIn: '30d' });
        return back(res, { gh_token: token, ...(st.from ? { from: st.from } : {}) });
    } catch (e) {
        console.error('GitHub login error:', e.message);
        return back(res, { gh_error: 'تعذّر الدخول عبر GitHub — حاول مجدّداً.' });
    }
};

// GET /api/auth/github/enabled — هل الدخول عبر GitHub مضبوطٌ على الخادم؟ (يظهر الزرّ فقط حينها)
const githubEnabled = (req, res) => { res.setHeader('Cache-Control', 'public, max-age=300'); res.json({ enabled: !!(CLIENT_ID() && CLIENT_SECRET()) }); };

module.exports = { githubStart, githubCallback, githubEnabled, _internal: { signState, readState, safeFrom } };
