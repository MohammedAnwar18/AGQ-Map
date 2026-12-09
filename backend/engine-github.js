/* ============================================================================
   GitHub للتطبيقات المولَّدة — مستودعٌ حقيقيّ لكود التطبيق، والاستضافةُ تبقى عندنا.

   • الربط: إذنٌ منفصل عن «الدخول بـGitHub» (scope: repo + admin:repo_hook) بنافذةٍ منبثقة.
     تطبيقُ OAuth نفسُه؛ redirect_uri = …/api/auth/github/callback/repo (GitHub يقبل مساراً
     فرعيّاً من رابط الاستدعاء المسجَّل). الحماية: state موقَّع (HMAC، 10 دقائق) + nonce في
     كعكةٍ httpOnly — فلا يربط رابطٌ خارجيّ حسابَ GitHub لأحدٍ بحساب غيره.
     مفتاحُ الوصول مشفَّرٌ في القاعدة (AES‑256‑GCM)، لا يصل للمتصفّح أبداً.
   • التصدير: مستودعٌ جديد (خاصّ افتراضيّاً) فيه كلُّ ملفّات التطبيق + README + palnovaa.json،
     وwebhook على push.
   • التعديل من الخارج: commit على الفرع ⇒ الـwebhook (توقيع HMAC لكلّ مستودع) ⇒ نسحب الشجرة
     ⇒ نحدّث المشروع (مع لقطةٍ قبلها) ⇒ نعيد النشر على رابطنا ودوميناته.
   • التعديل من المحرّك: كلُّ حفظٍ يغيّر الكود يُدفَع commitاً للمستودع؛ ونحفظ sha‑ه فيتجاهله
     الـwebhook حين يعود (لا حلقة).
   ============================================================================ */
const crypto = require('crypto');

const API = 'https://api.github.com';
const CLIENT_ID = () => process.env.GITHUB_CLIENT_ID || '';
const CLIENT_SECRET = () => process.env.GITHUB_CLIENT_SECRET || '';
const CALLBACK = () => (process.env.GITHUB_CALLBACK_URL || 'https://palnovaa.com/api/auth/github/callback').replace(/\/+$/, '') + '/repo';
const SITE = () => (process.env.GITHUB_RETURN_URL || 'https://palnovaa.com').replace(/\/+$/, '');
const WEBHOOK_URL = () => (process.env.PALNOVAA_GH_WEBHOOK_URL || `${SITE()}/api/engine/github/webhook`);
const COOKIE = 'pn_gh_repo';
const SCOPE = 'repo admin:repo_hook';
const enabled = () => !!(CLIENT_ID() && CLIENT_SECRET());

/* ------------------------------ تشفير المفاتيح ------------------------------ */
const KEY = () => crypto.createHash('sha256').update('pn-gh-token:' + (process.env.PALNOVAA_GH_KEY || process.env.JWT_SECRET || '')).digest();
function seal(text) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', KEY(), iv);
    const body = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
    return [iv, c.getAuthTag(), body].map((b) => b.toString('base64')).join('.');
}
function open(sealed) {
    const [iv, tag, body] = String(sealed || '').split('.').map((s) => Buffer.from(s, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', KEY(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(body), d.final()]).toString('utf8');
}

/* ------------------------------ القاعدة ------------------------------ */
let ready = null;
function ensureTables(pool) {
    if (!ready) {
        ready = (async () => {
            await pool.query(`CREATE TABLE IF NOT EXISTS engine_github_accounts (
                user_id INTEGER PRIMARY KEY, login TEXT, token_enc TEXT NOT NULL, scopes TEXT, updated_at TIMESTAMPTZ DEFAULT now())`);
            await pool.query(`CREATE TABLE IF NOT EXISTS engine_github_repos (
                slug TEXT PRIMARY KEY, user_id INTEGER NOT NULL, owner TEXT NOT NULL, repo TEXT NOT NULL, branch TEXT NOT NULL DEFAULT 'main',
                private BOOLEAN DEFAULT TRUE, hook_id BIGINT, hook_secret_enc TEXT, last_sha TEXT, last_sync_at TIMESTAMPTZ, last_error TEXT,
                created_at TIMESTAMPTZ DEFAULT now())`);
            await pool.query(`CREATE INDEX IF NOT EXISTS engine_github_repos_full ON engine_github_repos (lower(owner), lower(repo))`);
        })().catch((e) => { ready = null; throw e; });
    }
    return ready;
}

/* ------------------------------ GitHub API ------------------------------ */
async function gh(token, method, path, body) {
    const r = await fetch(path.startsWith('http') ? path : API + path, {
        method, headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'PalNovaa-Engine', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status === 204) return null;
    const j = await r.json().catch(() => null);
    if (!r.ok) { const e = new Error((j && j.message) || `github ${r.status}`); e.status = r.status; e.gh = j; throw e; }
    return j;
}
async function tokenOf(pool, userId) {
    await ensureTables(pool);
    const r = await pool.query('SELECT login, token_enc FROM engine_github_accounts WHERE user_id = $1', [userId]);
    if (!r.rows.length) return null;
    try { return { login: r.rows[0].login, token: open(r.rows[0].token_enc) }; } catch { return null; }
}

/* ------------------------------ الربط (OAuth) ------------------------------ */
const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const STATE_KEY = () => process.env.JWT_SECRET || 'secret';
function signState(p) {
    const body = b64u(JSON.stringify(p));
    return `${body}.${b64u(crypto.createHmac('sha256', STATE_KEY()).update('gh-repo:' + body).digest())}`;
}
function readState(s) {
    const [body, sig] = String(s || '').split('.');
    if (!body || !sig) return null;
    const want = b64u(crypto.createHmac('sha256', STATE_KEY()).update('gh-repo:' + body).digest());
    if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
    try { const p = JSON.parse(Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString()); return p.exp > Date.now() ? p : null; } catch { return null; }
}
/* يُعيد رابطَ الموافقة ويضع كعكةَ الـnonce (المسارُ مسارُ الاستدعاء) */
function connectStart(res, userId) {
    const nonce = b64u(crypto.randomBytes(18));
    const state = signState({ n: nonce, u: String(userId), exp: Date.now() + 10 * 60e3 });
    res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(nonce)}; Path=/api/auth/github; Max-Age=600; HttpOnly; Secure; SameSite=Lax`);
    const u = new URL('https://github.com/login/oauth/authorize');
    u.searchParams.set('client_id', CLIENT_ID());
    u.searchParams.set('redirect_uri', CALLBACK());
    u.searchParams.set('scope', SCOPE);
    u.searchParams.set('state', state);
    u.searchParams.set('allow_signup', 'true');
    return u.toString();
}
/* صفحةٌ صغيرة تُبلغ النافذةَ الأمّ ثمّ تُغلق نفسها */
function popupDone(res, ok, msg) {
    const payload = JSON.stringify({ source: 'pn-github', ok, msg: msg || '' }).replace(/</g, '\\u003c');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>GitHub</title>
<body style="font-family:system-ui,sans-serif;background:#0f1012;color:#e8e6e1;display:grid;place-items:center;height:100vh;margin:0">
<p>${ok ? 'تمّ ربط GitHub — يمكنك إغلاق هذه النافذة.' : 'تعذّر ربط GitHub — أغلق النافذة وحاول مجدّداً.'}</p>
<script>try{window.opener&&window.opener.postMessage(${payload},${JSON.stringify(SITE())});}catch(e){}setTimeout(function(){window.close()},600);</script></body></html>`);
}
async function connectCallback(req, res, pool) {
    res.setHeader('Set-Cookie', `${COOKIE}=; Path=/api/auth/github; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
    try {
        if (req.query.error) return popupDone(res, false, req.query.error === 'access_denied' ? 'أُلغي الربط.' : 'تعذّر الربط.');
        const st = readState(req.query.state);
        const m = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(COOKIE + '='));
        const nonce = m ? decodeURIComponent(m.slice(COOKIE.length + 1)) : '';
        if (!st || !nonce || st.n !== nonce) return popupDone(res, false, 'انتهت صلاحيّة الطلب — حاول مجدّداً.');
        const tr = await fetch('https://github.com/login/oauth/access_token', {
            method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify({ client_id: CLIENT_ID(), client_secret: CLIENT_SECRET(), code: String(req.query.code || ''), redirect_uri: CALLBACK() }),
        });
        const tj = await tr.json().catch(() => ({}));
        if (!tj.access_token) return popupDone(res, false, 'تعذّر التحقّق من GitHub.');
        const u = await gh(tj.access_token, 'GET', '/user');
        await ensureTables(pool);
        await pool.query(`INSERT INTO engine_github_accounts (user_id, login, token_enc, scopes, updated_at) VALUES ($1,$2,$3,$4, now())
            ON CONFLICT (user_id) DO UPDATE SET login=EXCLUDED.login, token_enc=EXCLUDED.token_enc, scopes=EXCLUDED.scopes, updated_at=now()`,
            [Number(st.u), u.login, seal(tj.access_token), String(tj.scope || '')]);
        return popupDone(res, true);
    } catch (e) {
        console.warn('engine: github connect', e.message);
        return popupDone(res, false);
    }
}

/* ------------------------------ الملفّات ------------------------------ */
const TEXT_EXT = /\.(html?|css|m?js|json|geojson|svg|txt|csv|xml|webmanifest|map)$/i;
const RESERVED = /^(readme\.md|palnovaa\.json|license(\.md)?|\.gitignore|\.github\/.*)$/i;
function projectFiles(p) {
    const strip = (h) => String(h || '');
    if (p.files && typeof p.files === 'object' && Object.keys(p.files).length) {
        const out = {};
        for (const [k, v] of Object.entries(p.files)) { const path = String(k).replace(/^\/+/, ''); if (path && !path.includes('..') && typeof v === 'string') out[path] = v; }
        if (!out['index.html'] && p.html) out['index.html'] = strip(p.html);
        return out;
    }
    return { 'index.html': strip(p.html) };
}
function readme(p, url, owner, repo) {
    return `# ${p.title || 'تطبيق PalNovaa'}

${p.summary ? p.summary + '\n\n' : ''}🌐 **الرابط المباشر:** ${url}

بُني هذا التطبيق بـ [PalNovaa Engine](${SITE()}/palnovaa-engine) ويُستضاف هناك.

## التعديل
- عدّل الملفّات هنا مباشرةً (أو محلّيّاً ثمّ \`git push\`) على الفرع **main** — يُنشر التعديلُ تلقائيّاً على الرابط أعلاه خلال ثوانٍ.
- التعديلاتُ من داخل المحرّك تصل إلى هذا المستودع كـ commits أيضاً.
- \`index.html\` هو مدخلُ التطبيق. ملفّاتُ \`server/\` (إن وُجدت) دوالُّ خادمٍ تعمل في بيئة PalNovaa المعزولة ولا تُنشر للعامّة.

---

# ${p.title || 'PalNovaa app'} (English)

Live: ${url} — built with PalNovaa Engine and hosted by PalNovaa.
Push to \`main\` to deploy; edits made in the engine are committed here too.
`;
}

/* دفعُ ملفّاتٍ كـcommit واحد فوق رأس الفرع (base_tree: ما أضافه صاحبُ المستودع يبقى) */
async function pushFiles(token, owner, repo, branch, files, message, removed = []) {
    const ref = await gh(token, 'GET', `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`);
    const head = ref.object.sha;
    const base = await gh(token, 'GET', `/repos/${owner}/${repo}/git/commits/${head}`);
    const entries = Object.entries(files);
    const tree = [];
    for (let i = 0; i < entries.length; i += 6) {   // ستّة بالتوازي — لطيفٌ على حدود GitHub
        const part = await Promise.all(entries.slice(i, i + 6).map(async ([path, content]) => {
            const b = await gh(token, 'POST', `/repos/${owner}/${repo}/git/blobs`, { content: Buffer.from(String(content), 'utf8').toString('base64'), encoding: 'base64' });
            return { path, mode: '100644', type: 'blob', sha: b.sha };
        }));
        tree.push(...part);
    }
    for (const path of removed) tree.push({ path, mode: '100644', type: 'blob', sha: null });
    const t = await gh(token, 'POST', `/repos/${owner}/${repo}/git/trees`, { base_tree: base.tree.sha, tree });
    if (t.sha === base.tree.sha) return head;   // لا تغيير فعليّ
    const c = await gh(token, 'POST', `/repos/${owner}/${repo}/git/commits`, { message, tree: t.sha, parents: [head] });
    await gh(token, 'PATCH', `/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, { sha: c.sha });
    return c.sha;
}

/* سحبُ ملفّات التطبيق من commit (نصوصٌ فقط، ≤300 ملف، ≤2MB للملف، ≤8MB إجمالاً) */
async function pullFiles(token, owner, repo, sha) {
    const t = await gh(token, 'GET', `/repos/${owner}/${repo}/git/trees/${sha}?recursive=1`);
    const blobs = (t.tree || []).filter((x) => x.type === 'blob' && TEXT_EXT.test(x.path) && !RESERVED.test(x.path) && (x.size || 0) <= 2_000_000).slice(0, 300);
    const out = {}; let total = 0;
    for (let i = 0; i < blobs.length; i += 6) {
        const got = await Promise.all(blobs.slice(i, i + 6).map(async (x) => [x.path, await gh(token, 'GET', `/repos/${owner}/${repo}/git/blobs/${x.sha}`)]));
        for (const [path, b] of got) {
            const txt = Buffer.from(b.content || '', b.encoding === 'base64' ? 'base64' : 'utf8').toString('utf8');
            total += txt.length; if (total > 8_000_000) throw new Error('المستودع أكبر من الحدّ المسموح (8MB نصوص)');
            out[path] = txt;
        }
    }
    if (!out['index.html']) throw new Error('لا يوجد index.html في جذر المستودع');
    return out;
}

/* ------------------------------ التصدير ------------------------------ */
const repoNameOf = (s) => { const n = String(s || '').trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90); return /[A-Za-z]/.test(n) ? n : ''; };   // GitHub: لاتينيّةٌ فقط — اسمٌ عربيّ ⇒ الاسم الافتراضيّ
async function exportProject(pool, { userId, project, name, isPrivate, url }) {
    const acct = await tokenOf(pool, userId);
    if (!acct) return { ok: false, reason: 'not_connected' };
    const repoName = repoNameOf(name) || `palnovaa-${project.slug}`;
    let repo;
    try {
        repo = await gh(acct.token, 'POST', '/user/repos', { name: repoName, private: isPrivate !== false, auto_init: true,
            description: String(project.title || 'PalNovaa app').slice(0, 300), homepage: url || undefined, has_wiki: false });
    } catch (e) {
        if (e.status === 422) return { ok: false, reason: 'name_taken' };
        if (e.status === 401) return { ok: false, reason: 'reconnect' };
        throw e;
    }
    const owner = repo.owner.login, rname = repo.name, branch = repo.default_branch || 'main';
    const files = { ...projectFiles(project), 'README.md': readme(project, url, owner, rname),
        'palnovaa.json': JSON.stringify({ engine: 'PalNovaa Engine', slug: project.slug, url, deploy: 'push to ' + branch }, null, 2) + '\n' };
    // auto_init يُنشئ الفرع بعد لحظة — ننتظره قليلاً إن لزم
    let sha = null;
    for (let i = 0; i < 4 && !sha; i++) {
        try { sha = await pushFiles(acct.token, owner, rname, branch, files, 'PalNovaa Engine: كود التطبيق'); }
        catch (e) { if (e.status !== 404 && e.status !== 409) throw e; await new Promise((r) => setTimeout(r, 1200)); }
    }
    if (!sha) throw new Error('تعذّر الدفع إلى المستودع الجديد');
    const secret = b64u(crypto.randomBytes(24));
    let hookId = null;
    try {
        const h = await gh(acct.token, 'POST', `/repos/${owner}/${rname}/hooks`, { name: 'web', active: true, events: ['push'], config: { url: WEBHOOK_URL(), content_type: 'json', secret, insecure_ssl: '0' } });
        hookId = h.id;
    } catch (e) { console.warn('engine: github hook', e.message); }
    await ensureTables(pool);
    await pool.query(`INSERT INTO engine_github_repos (slug, user_id, owner, repo, branch, private, hook_id, hook_secret_enc, last_sha, last_sync_at, last_error)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, now(), NULL)
        ON CONFLICT (slug) DO UPDATE SET user_id=EXCLUDED.user_id, owner=EXCLUDED.owner, repo=EXCLUDED.repo, branch=EXCLUDED.branch, private=EXCLUDED.private,
          hook_id=EXCLUDED.hook_id, hook_secret_enc=EXCLUDED.hook_secret_enc, last_sha=EXCLUDED.last_sha, last_sync_at=now(), last_error=NULL`,
        [project.slug, userId, owner, rname, branch, isPrivate !== false, hookId, seal(secret), sha]);
    return { ok: true, repo: { owner, name: rname, url: repo.html_url, branch, private: isPrivate !== false, hook: !!hookId } };
}

async function linkOf(pool, slug) {
    await ensureTables(pool);
    const r = await pool.query('SELECT * FROM engine_github_repos WHERE slug = $1', [slug]);
    return r.rows[0] || null;
}

/* المحرّك ⇒ GitHub: بعد كلّ حفظٍ يغيّر الكود */
async function pushProject(pool, project, message) {
    const link = await linkOf(pool, project.slug);
    if (!link) return null;
    const acct = await tokenOf(pool, link.user_id);
    if (!acct) return null;
    try {
        const files = projectFiles(project);
        const sha = await pushFiles(acct.token, link.owner, link.repo, link.branch, files, message || 'PalNovaa Engine: تحديث');
        await pool.query('UPDATE engine_github_repos SET last_sha=$2, last_sync_at=now(), last_error=NULL WHERE slug=$1', [project.slug, sha]);
        return sha;
    } catch (e) {
        await pool.query('UPDATE engine_github_repos SET last_error=$2 WHERE slug=$1', [project.slug, String(e.message).slice(0, 300)]).catch(() => {});
        console.warn('engine: github push', project.slug, e.message);
        return null;
    }
}

/* GitHub ⇒ المحرّك: يسحب رأس الفرع ويطبّقه (apply(slug, files, sha)) */
async function pullProject(pool, link, sha, apply) {
    const acct = await tokenOf(pool, link.user_id);
    if (!acct) throw new Error('حساب GitHub غير مربوط');
    if (!sha) sha = (await gh(acct.token, 'GET', `/repos/${link.owner}/${link.repo}/git/ref/heads/${encodeURIComponent(link.branch)}`)).object.sha;
    if (sha === link.last_sha) return { ok: true, unchanged: true, sha };
    const files = await pullFiles(acct.token, link.owner, link.repo, sha);
    await apply(link.slug, files, sha);
    await pool.query('UPDATE engine_github_repos SET last_sha=$2, last_sync_at=now(), last_error=NULL WHERE slug=$1', [link.slug, sha]);
    return { ok: true, sha, files: Object.keys(files).length };
}

/* الـwebhook: توقيعُ HMAC بسرّ المستودع نفسه، وpush على الفرع المربوط وحده */
async function handleWebhook(req, pool, apply) {
    const ev = String(req.headers['x-github-event'] || '');
    const body = req.body || {};
    const full = String(body.repository && body.repository.full_name || '');
    const [owner, repo] = full.split('/');
    if (!owner || !repo) return { status: 400, body: { ok: false } };
    await ensureTables(pool);
    const r = await pool.query('SELECT * FROM engine_github_repos WHERE lower(owner)=lower($1) AND lower(repo)=lower($2)', [owner, repo]);
    if (!r.rows.length) return { status: 404, body: { ok: false } };
    const link = r.rows[0];
    let secret; try { secret = open(link.hook_secret_enc); } catch { return { status: 401, body: { ok: false } }; }
    const raw = req.rawBody || Buffer.from(JSON.stringify(body));
    const want = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
    const got = String(req.headers['x-hub-signature-256'] || '');
    if (got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) return { status: 401, body: { ok: false, reason: 'bad_signature' } };
    if (ev === 'ping') return { status: 200, body: { ok: true, pong: true } };
    if (ev !== 'push') return { status: 200, body: { ok: true, ignored: ev } };
    if (body.ref !== `refs/heads/${link.branch}` || !body.after || /^0+$/.test(body.after)) return { status: 200, body: { ok: true, ignored: 'branch' } };
    if (body.after === link.last_sha) return { status: 200, body: { ok: true, ignored: 'own_push' } };
    try {
        const out = await pullProject(pool, link, body.after, apply);
        return { status: 200, body: out };
    } catch (e) {
        await pool.query('UPDATE engine_github_repos SET last_error=$2 WHERE slug=$1', [link.slug, String(e.message).slice(0, 300)]).catch(() => {});
        return { status: 200, body: { ok: false, reason: String(e.message).slice(0, 200) } };
    }
}

async function unlink(pool, slug) {
    const link = await linkOf(pool, slug);
    if (!link) return;
    const acct = await tokenOf(pool, link.user_id);
    if (acct && link.hook_id) await gh(acct.token, 'DELETE', `/repos/${link.owner}/${link.repo}/hooks/${link.hook_id}`).catch(() => {});
    await pool.query('DELETE FROM engine_github_repos WHERE slug=$1', [slug]);
}
async function disconnect(pool, userId) {
    await ensureTables(pool);
    await pool.query('DELETE FROM engine_github_accounts WHERE user_id=$1', [userId]);
}

module.exports = { enabled, ensureTables, tokenOf, connectStart, connectCallback, exportProject, linkOf, pushProject, pullProject, handleWebhook, unlink, disconnect, repoNameOf, projectFiles };
