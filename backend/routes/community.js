/* ============================================================================
   PalNovaa Community — /palnovaa-community
   ----------------------------------------------------------------------------
   شبكةٌ مفتوحةٌ للقراءة: أيُّ زائرٍ يتصفّح، والنشرُ والتعليقُ بحساب المنصّة
   نفسِه. بلا ملفّاتٍ شخصيّة ولا صداقاتٍ ولا إعجابات — منشوراتٌ وتعليقاتٌ فقط.

   أنواعُ النشر: نصّ وصور، رابط، يوتيوب، مستودع GitHub، ملفّ (أيّ نوع)، سيرة
   ذاتيّة (+ LinkedIn)، مشروع، واجهة أماميّة (HTML/CSS/JS)، خريطة، بوستر.

   الملفّاتُ تُرفع من المتصفّح إلى R2 مباشرةً برابطٍ موقَّع (حدُّ جسم الطلب على
   Vercel ‎4.5MB)، ثمّ يتحقّق الخادمُ من حجمها ومالكها قبل قبول المنشور.

   «الإشعارات» محلّيّة: الصفحةُ المفتوحة تسأل /updates دوريّاً — لا بريدَ ولا
   دفع. والإدارةُ للأدمن: حذفُ المحتوى، وإيقافٌ مؤقّت، وحظرٌ دائم — كلُّها
   داخل المجتمع وحده، لا تمسّ حساب المستخدم في بقيّة المنصّة.
   ============================================================================ */
const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const pool = require('../config/database');
const { authenticateToken, optionalAuth, isAdmin } = require('../middleware/auth');
const { PutObjectCommand, DeleteObjectCommand, HeadObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { r2Client } = require('../config/r2');
const { httpGetFollow } = require('./engine').safeFetch;

const bad = (res, code, reason) => res.status(code).json({ ok: false, reason });
const uid = (req) => Number(req.user?.userId || req.user?.id || 0) || null;
const isAdm = (req) => req.user?.role === 'admin';

/* ---- R2 ---- */
const R2_BUCKET = process.env.R2_BUCKET_NAME || process.env.R2_GIS_BUCKET_NAME || '';
const R2_PUBLIC_RAW = (process.env.R2_PUBLIC_URL || process.env.R2_GIS_PUBLIC_URL || '').trim();
const R2_ON = !!(R2_BUCKET && process.env.R2_ACCESS_KEY_ID && process.env.R2_ENDPOINT);
const r2Base = R2_PUBLIC_RAW
    ? (R2_PUBLIC_RAW.startsWith('http') ? R2_PUBLIC_RAW : `https://${R2_PUBLIC_RAW}`).replace(/\/+$/, '')
    : '';

const LIMITS = {
    fileMB: parseInt(process.env.PNC_MAX_FILE_MB, 10) || 25,
    files: 6,
    postsPerDay: 30,
    commentsPerDay: 200,
    title: 140,
    body: 8000,
    comment: 2000,
    code: 60000,
};
const KINDS = ['post', 'link', 'youtube', 'github', 'file', 'cv', 'project', 'frontend', 'map', 'poster'];

/* ───────────── الجداول ───────────── */
let ensured = null;
function ensure() {
    if (ensured) return ensured;
    ensured = (async () => {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS pnc_posts (
                id          SERIAL PRIMARY KEY,
                user_id     INTEGER NOT NULL,
                kind        TEXT NOT NULL,
                title       TEXT,
                body        TEXT,
                url         TEXT,
                meta        JSONB NOT NULL DEFAULT '{}'::jsonb,
                files       JSONB NOT NULL DEFAULT '[]'::jsonb,
                status      TEXT NOT NULL DEFAULT 'pub',
                comments    INTEGER NOT NULL DEFAULT 0,
                created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
                updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
            )`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_pnc_posts_feed ON pnc_posts(status, id DESC)`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_pnc_posts_user ON pnc_posts(user_id)`);
        await pool.query(`
            CREATE TABLE IF NOT EXISTS pnc_comments (
                id          SERIAL PRIMARY KEY,
                post_id     INTEGER NOT NULL REFERENCES pnc_posts(id) ON DELETE CASCADE,
                user_id     INTEGER NOT NULL,
                body        TEXT NOT NULL,
                status      TEXT NOT NULL DEFAULT 'pub',
                created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
            )`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_pnc_comments_post ON pnc_comments(post_id, id)`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_pnc_comments_time ON pnc_comments(created_at)`);
        await pool.query(`
            CREATE TABLE IF NOT EXISTS pnc_bans (
                user_id     INTEGER PRIMARY KEY,
                kind        TEXT NOT NULL,             -- ban | suspend
                until       TIMESTAMPTZ,               -- NULL للحظر الدائم
                reason      TEXT,
                created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
            )`);
    })().catch((e) => { ensured = null; throw e; });
    return ensured;
}

/* حالةُ المستخدم في المجتمع: null = حرّ، وإلّا {kind, until, reason}.
   الإيقافُ المنتهي يُعامَل كأن لم يكن (ويُحذف صفُّه كسولاً). */
async function banOf(userId) {
    if (!userId) return null;
    const r = await pool.query('SELECT kind, until, reason FROM pnc_bans WHERE user_id = $1', [userId]);
    const b = r.rows[0];
    if (!b) return null;
    if (b.kind === 'suspend' && b.until && new Date(b.until) <= new Date()) {
        pool.query('DELETE FROM pnc_bans WHERE user_id = $1', [userId]).catch(() => {});
        return null;
    }
    return b;
}
const banMsg = (b) => b.kind === 'ban'
    ? 'حسابُك موقوفٌ عن النشر في المجتمع.'
    : `حسابُك موقوفٌ مؤقّتاً عن النشر حتى ${new Date(b.until).toLocaleDateString('ar-u-nu-latn')}.`;

async function canWrite(req, res) {
    await ensure();
    const b = await banOf(uid(req));
    if (b) { bad(res, 403, banMsg(b)); return false; }
    return true;
}

/* ───────────── أدوات الروابط ───────────── */
const clip = (s, n) => String(s ?? '').trim().slice(0, n);
function cleanUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    try {
        const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
        if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
        return u.toString().slice(0, 600);
    } catch { return ''; }
}
function youtubeId(url) {
    try {
        const u = new URL(url);
        const h = u.hostname.replace(/^www\.|^m\./, '');
        if (h === 'youtu.be') return u.pathname.slice(1, 12) || null;
        if (h === 'youtube.com' || h === 'youtube-nocookie.com') {
            if (u.searchParams.get('v')) return u.searchParams.get('v').slice(0, 11);
            const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/);
            if (m) return m[1];
        }
    } catch { /* */ }
    return null;
}
function githubRef(url) {
    try {
        const u = new URL(url);
        if (u.hostname.replace(/^www\./, '') !== 'github.com') return null;
        const [owner, repo] = u.pathname.split('/').filter(Boolean);
        if (!owner) return null;
        return { owner: owner.slice(0, 60), repo: repo ? repo.replace(/\.git$/, '').slice(0, 100) : null };
    } catch { return null; }
}
const isLinkedIn = (url) => { try { return /(^|\.)linkedin\.com$/i.test(new URL(url).hostname); } catch { return false; } };

const decodeEnt = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));

async function getJSON(url) {
    const r = await httpGetFollow(url, { timeoutMs: 8000, maxBytes: 400_000 });
    if (r.status !== 200) return null;
    try { return JSON.parse(r.body); } catch { return null; }
}

/* بطاقةُ معاينة الرابط: GitHub عبر واجهته، ويوتيوب عبر oEmbed، والباقي من
   وسوم og في رأس الصفحة. كلُّ جلبٍ يمرّ بحماية SSRF في httpGetFollow. */
async function unfurl(url) {
    const yt = youtubeId(url);
    if (yt) {
        const o = await getJSON(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${yt}`)}`).catch(() => null);
        return { kind: 'youtube', meta: { youtubeId: yt, title: clip(o?.title, 200), channel: clip(o?.author_name, 100) } };
    }
    const gh = githubRef(url);
    if (gh) {
        if (gh.repo) {
            const j = await getJSON(`https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}`).catch(() => null);
            return { kind: 'github', meta: { github: {
                owner: gh.owner, repo: gh.repo,
                fullName: clip(j?.full_name || `${gh.owner}/${gh.repo}`, 160),
                description: clip(j?.description, 300),
                language: clip(j?.language, 40),
                stars: Number(j?.stargazers_count) || 0,
                forks: Number(j?.forks_count) || 0,
                topics: Array.isArray(j?.topics) ? j.topics.slice(0, 6).map((t) => clip(t, 30)) : [],
                avatar: j?.owner?.avatar_url ? clip(j.owner.avatar_url, 300) : '',
            } } };
        }
        const j = await getJSON(`https://api.github.com/users/${encodeURIComponent(gh.owner)}`).catch(() => null);
        return { kind: 'github', meta: { github: {
            owner: gh.owner, repo: null, fullName: gh.owner,
            description: clip(j?.bio, 300), repos: Number(j?.public_repos) || 0,
            avatar: j?.avatar_url ? clip(j.avatar_url, 300) : '',
        } } };
    }
    let og = {};
    try {
        const r = await httpGetFollow(url, { timeoutMs: 8000, maxBytes: 600_000 });
        const head = String(r.body || '').slice(0, 300_000);
        const meta = (prop) => {
            const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i');
            const tag = head.match(re)?.[0];
            return tag ? decodeEnt(tag.match(/content=["']([^"']*)["']/i)?.[1] || '') : '';
        };
        const title = meta('og:title') || meta('twitter:title') || decodeEnt(head.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || '');
        let image = meta('og:image') || meta('twitter:image');
        if (image) { try { image = new URL(image, r.finalUrl || url).toString(); } catch { image = ''; } }
        og = { title: clip(title, 200), description: clip(meta('og:description') || meta('description'), 300),
               image: /^https:\/\//.test(image) ? clip(image, 600) : '', site: clip(meta('og:site_name'), 80) };
    } catch { /* الصفحةُ لم تُجلب — يكفي الرابطُ واسمُ نطاقه */ }
    return { kind: 'link', meta: { og } };
}

/* ───────────── الملفّات ───────────── */
/* أنواعٌ قد تُنفَّذ في المتصفّح تُخدَم كتنزيلٍ خام: لا HTML ولا SVG يعمل من نطاق التخزين. */
const RISKY = /(html?|xhtml|svg|xml|javascript|ecmascript|x-sh|php)/i;
function safeName(n) {
    const s = String(n || 'file').normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/\s+/g, ' ').trim();
    return (s || 'file').slice(0, 120);
}
async function verifyFiles(list, userId) {
    if (!Array.isArray(list) || !list.length) return [];
    if (list.length > LIMITS.files) throw new Error(`الحدُّ ${LIMITS.files} ملفّات في المنشور.`);
    const out = [];
    for (const f of list) {
        const key = String(f?.key || '');
        if (!key.startsWith(`pnc/${userId}/`) || key.includes('..')) throw new Error('ملفٌّ غير صالح.');
        let head;
        try { head = await r2Client.send(new HeadObjectCommand({ Bucket: R2_BUCKET, Key: key })); }
        catch { throw new Error('لم يكتمل رفعُ أحد الملفّات — أعد المحاولة.'); }
        const size = Number(head.ContentLength) || 0;
        if (size > LIMITS.fileMB * 1048576) {
            r2Client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key })).catch(() => {});
            throw new Error(`حجمُ الملفّ يتجاوز ${LIMITS.fileMB}MB.`);
        }
        out.push({ key, url: `${r2Base}/${key.split('/').map(encodeURIComponent).join('/')}`, name: safeName(f.name), size, type: clip(head.ContentType || f.type, 100) });
    }
    return out;
}
const dropFiles = (files) => {
    if (!R2_ON) return;
    for (const f of files || []) if (f?.key) r2Client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: f.key })).catch(() => {});
};

/* ───────────── تشكيل الردود ───────────── */
const AUTHOR = `u.username AS a_username, u.full_name AS a_name, u.profile_picture AS a_pic`;
function author(r) { return { id: r.user_id, name: r.a_name || r.a_username || 'مستخدم', username: r.a_username || '', pic: r.a_pic || '' }; }
function shapePost(r, req) {
    const me = uid(req);
    return {
        id: r.id, kind: r.kind, title: r.title || '', body: r.body || '', url: r.url || '',
        meta: r.meta || {}, files: (r.files || []).map(({ key, ...f }) => f),
        comments: r.comments, createdAt: r.created_at, updatedAt: r.updated_at,
        author: author(r), mine: !!me && me === r.user_id,
    };
}
function shapeComment(r, req) {
    const me = uid(req);
    return { id: r.id, postId: r.post_id, body: r.body, createdAt: r.created_at, author: author(r), mine: !!me && me === r.user_id };
}

/* ───────────── القراءة (عامّة) ───────────── */

// GET /api/pnc/meta — الحدود وحالةُ الزائر
router.get('/meta', optionalAuth, async (req, res) => {
    try {
        await ensure();
        const b = await banOf(uid(req));
        return res.json({ ok: true, limits: { fileMB: LIMITS.fileMB, files: LIMITS.files }, storage: R2_ON && !!r2Base,
            me: req.user ? { id: uid(req), admin: isAdm(req), ban: b ? { kind: b.kind, until: b.until, message: banMsg(b) } : null } : null });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

// GET /api/pnc/feed?kind=&q=&before=&limit=
/* ───── ترتيبُ «لك» ─────
   الدرجة = حداثةٌ متضائلة + تفاعل (التعليقات) + دفعةٌ للجديد جدّاً + لمسةُ تنوّعٍ للأنواع الغنيّة
   + عشوائيّةٌ ثابتةٌ لكلّ (seed، منشور) — فيختلف الترتيبُ بين الزوّار والزيارات ويثبت أثناء التمرير.
   ثمّ تمريرةُ تنويع: لا يتجاور منشوران لنفس الكاتب أو من نفس النوع ما أمكن. */
const RANK_POOL = 400;
const RICH = new Set(['frontend', 'github', 'project', 'map', 'poster', 'youtube']);
function seededRand(seed, id) {
    let h = 2166136261 >>> 0;
    const str = `${seed}:${id}`;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    h ^= h >>> 15; h = Math.imul(h, 2246822507) >>> 0; h ^= h >>> 13;
    return (h >>> 0) / 4294967296;
}
function rankFeed(rows, seed, me) {
    const now = Date.now();
    const scored = rows.map((r) => {
        const ageH = Math.max(0, (now - new Date(r.created_at).getTime()) / 3600000);
        const fresh = 1 / Math.pow(1 + ageH / 20, 1.25);
        const engage = Math.log1p(Number(r.comments) || 0) * 0.32;
        const newBoost = ageH < 3 ? 0.6 * (1 - ageH / 3) : 0;
        const rich = RICH.has(r.kind) ? 0.06 : 0;
        const mineNow = me && r.user_id === me && ageH < 0.5 ? 5 : 0;  // منشوري الذي نشرتُه للتوّ يبقى أعلى
        const jitter = seededRand(seed || String(now), r.id) * 0.55;
        return { r, score: fresh + engage + newBoost + rich + mineNow + jitter };
    }).sort((a, b) => b.score - a.score);
    const out = [];
    const rest = scored.map((x) => x.r);
    while (rest.length) {
        const prev = out[out.length - 1];
        let pick = 0;
        if (prev) {
            const ok = (x) => x.user_id !== prev.user_id && x.kind !== prev.kind;
            const ok2 = (x) => x.user_id !== prev.user_id;
            let i = rest.slice(0, 4).findIndex(ok);
            if (i < 0) i = rest.slice(0, 4).findIndex(ok2);
            if (i > 0) pick = i;
        }
        out.push(rest.splice(pick, 1)[0]);
    }
    return out;
}

router.get('/feed', optionalAuth, async (req, res) => {
    try {
        await ensure();
        const where = [`p.status = 'pub'`];
        const args = [];
        const kind = String(req.query.kind || '');
        if (kind === 'visual') where.push(`p.kind IN ('map','poster')`);
        else if (KINDS.includes(kind)) { args.push(kind); where.push(`p.kind = $${args.length}`); }
        const before = parseInt(req.query.before, 10);
        if (before > 0) { args.push(before); where.push(`p.id < $${args.length}`); }
        const q = clip(req.query.q, 80);
        if (q) {
            args.push(`%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
            const i = args.length;
            where.push(`(p.title ILIKE $${i} OR p.body ILIKE $${i} OR p.url ILIKE $${i} OR u.full_name ILIKE $${i} OR u.username ILIKE $${i})`);
        }
        const limit = Math.min(30, Math.max(1, parseInt(req.query.limit, 10) || 15));
        // «لك»: ترتيبٌ مخلوطٌ على نمط الشبكات — لكلّ زائرٍ ولكلّ زيارةٍ ترتيبُه (seed)، والترقيمُ بالإزاحة.
        if (req.query.sort === 'foryou' && !q && !(before > 0)) {
            const r = await pool.query(
                `SELECT p.*, ${AUTHOR} FROM pnc_posts p LEFT JOIN users u ON u.id = p.user_id
                 WHERE ${where.join(' AND ')} ORDER BY p.id DESC LIMIT ${RANK_POOL}`, args);
            const ranked = rankFeed(r.rows, String(req.query.seed || '').slice(0, 40), uid(req));
            const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
            const page = ranked.slice(offset, offset + limit);
            return res.json({ ok: true, posts: page.map((x) => shapePost(x, req)), more: offset + limit < ranked.length, offset: offset + page.length });
        }
        args.push(limit + 1);
        const r = await pool.query(
            `SELECT p.*, ${AUTHOR} FROM pnc_posts p LEFT JOIN users u ON u.id = p.user_id
             WHERE ${where.join(' AND ')} ORDER BY p.id DESC LIMIT $${args.length}`, args);
        const more = r.rows.length > limit;
        return res.json({ ok: true, posts: r.rows.slice(0, limit).map((x) => shapePost(x, req)), more });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

// GET /api/pnc/posts/:id — المنشورُ وتعليقاتُه
router.get('/posts/:id', optionalAuth, async (req, res) => {
    try {
        await ensure();
        const id = parseInt(req.params.id, 10);
        const r = await pool.query(`SELECT p.*, ${AUTHOR} FROM pnc_posts p LEFT JOIN users u ON u.id = p.user_id WHERE p.id = $1 AND p.status = 'pub'`, [id]);
        if (!r.rows.length) return bad(res, 404, 'المنشورُ غير موجود أو حُذف.');
        const c = await pool.query(`SELECT c.*, ${AUTHOR} FROM pnc_comments c LEFT JOIN users u ON u.id = c.user_id
                                    WHERE c.post_id = $1 AND c.status = 'pub' ORDER BY c.id ASC LIMIT 500`, [id]);
        return res.json({ ok: true, post: shapePost(r.rows[0], req), comments: c.rows.map((x) => shapeComment(x, req)) });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

// GET /api/pnc/posts/:id/comments
router.get('/posts/:id/comments', optionalAuth, async (req, res) => {
    try {
        await ensure();
        const c = await pool.query(`SELECT c.*, ${AUTHOR} FROM pnc_comments c LEFT JOIN users u ON u.id = c.user_id
                                    WHERE c.post_id = $1 AND c.status = 'pub' ORDER BY c.id ASC LIMIT 500`, [parseInt(req.params.id, 10)]);
        return res.json({ ok: true, comments: c.rows.map((x) => shapeComment(x, req)) });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

/* GET /api/pnc/updates?since=ISO — مصدرُ الإشعارات المحلّيّة.
   منشوراتٌ جديدة للجميع، وللمسجَّل: تعليقاتٌ جديدةٌ على منشوراته أو على
   منشوراتٍ علّق عليها. لا شيءَ من نشاط الزائر نفسِه. */
router.get('/updates', optionalAuth, async (req, res) => {
    try {
        await ensure();
        const now = new Date();
        let since = new Date(String(req.query.since || ''));
        if (isNaN(since) || since > now) since = new Date(now - 3600_000);
        if (now - since > 7 * 86400_000) since = new Date(now - 7 * 86400_000);
        const me = uid(req);
        const posts = await pool.query(
            `SELECT p.id, p.kind, p.title, p.body, p.created_at, p.user_id, ${AUTHOR}
             FROM pnc_posts p LEFT JOIN users u ON u.id = p.user_id
             WHERE p.status = 'pub' AND p.created_at > $1 AND ($2::int IS NULL OR p.user_id <> $2)
             ORDER BY p.id DESC LIMIT 20`, [since, me]);
        let comments = { rows: [] };
        if (me) {
            comments = await pool.query(
                `SELECT c.id, c.post_id, c.body, c.created_at, c.user_id, ${AUTHOR}, p.title AS p_title, p.kind AS p_kind, (p.user_id = $2) AS on_mine
                 FROM pnc_comments c JOIN pnc_posts p ON p.id = c.post_id AND p.status = 'pub'
                 LEFT JOIN users u ON u.id = c.user_id
                 WHERE c.status = 'pub' AND c.created_at > $1 AND c.user_id <> $2
                   AND (p.user_id = $2 OR EXISTS (SELECT 1 FROM pnc_comments m WHERE m.post_id = p.id AND m.user_id = $2 AND m.status = 'pub'))
                 ORDER BY c.id DESC LIMIT 20`, [since, me]);
        }
        return res.json({
            ok: true, now: now.toISOString(),
            posts: posts.rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title || clip(r.body, 80), createdAt: r.created_at, author: author(r) })),
            comments: comments.rows.map((r) => ({ id: r.id, postId: r.post_id, body: clip(r.body, 120), createdAt: r.created_at, author: author(r),
                postTitle: r.p_title || '', postKind: r.p_kind, onMine: !!r.on_mine })),
        });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

/* ───────────── الكتابة (بحساب) ───────────── */

// POST /api/pnc/unfurl {url} — معاينةُ الرابط في نافذة النشر
router.post('/unfurl', authenticateToken, async (req, res) => {
    try {
        const url = cleanUrl(req.body?.url);
        if (!url) return bad(res, 400, 'رابطٌ غير صالح.');
        return res.json({ ok: true, url, ...(await unfurl(url)) });
    } catch (e) { return bad(res, 400, String(e.message || e)); }
});

// POST /api/pnc/upload {filename, contentType, size} → رابطُ رفعٍ موقَّع
router.post('/upload', authenticateToken, async (req, res) => {
    try {
        if (!(await canWrite(req, res))) return;
        if (!R2_ON || !r2Base) return bad(res, 503, 'رفعُ الملفّات غير متاحٍ الآن.');
        const size = Number(req.body?.size) || 0;
        if (size <= 0) return bad(res, 400, 'الملفُّ فارغ.');
        if (size > LIMITS.fileMB * 1048576) return bad(res, 400, `الحدُّ الأقصى لحجم الملفّ ${LIMITS.fileMB}MB.`);
        const name = safeName(req.body?.filename);
        let contentType = clip(req.body?.contentType, 100) || 'application/octet-stream';
        if (!/^[\w.+-]+\/[\w.+-]+$/.test(contentType) || RISKY.test(contentType) || /\.(html?|xhtml|svg|xml|js|mjs)$/i.test(name)) contentType = 'application/octet-stream';
        const ext = (name.match(/\.[A-Za-z0-9]{1,10}$/) || [''])[0].toLowerCase();
        const key = `pnc/${uid(req)}/${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}${ext}`;
        const uploadUrl = await getSignedUrl(r2Client, new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, ContentType: contentType }), { expiresIn: 900 });
        return res.json({ ok: true, uploadUrl, key, contentType, name });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

/* يبني حقولَ المنشور من الطلب حسب نوعه. يرمي رسالةً عربيّةً عند الخطأ. */
async function buildPost(b, userId, files) {
    let kind = KINDS.includes(b.kind) ? b.kind : 'post';
    const title = clip(b.title, LIMITS.title);
    const body = clip(b.body, LIMITS.body);
    let url = cleanUrl(b.url);
    let meta = {};

    if (['link', 'youtube', 'github'].includes(kind)) {
        if (!url) throw new Error('ضع الرابط.');
        const u = await unfurl(url);
        kind = u.kind;            // رابطُ يوتيوب أو GitHub يأخذ شارتَه تلقائياً
        meta = u.meta;
    } else if (kind === 'project') {
        if (!title) throw new Error('اكتب اسم المشروع.');
        if (url) {
            const gh = githubRef(url);
            if (gh) meta = (await unfurl(url)).meta;
        }
        meta.stack = (Array.isArray(b.stack) ? b.stack : String(b.stack || '').split(/[,،]/))
            .map((s) => clip(s, 30)).filter(Boolean).slice(0, 8);
    } else if (kind === 'cv') {
        if (!files.length) throw new Error('أرفق ملفّ السيرة الذاتيّة.');
        const li = cleanUrl(b.linkedin);
        if (li && !isLinkedIn(li)) throw new Error('رابطُ LinkedIn غير صحيح.');
        meta.linkedin = li || '';
        meta.role = clip(b.role, 100);
        url = '';
    } else if (kind === 'file') {
        if (!files.length) throw new Error('أرفق ملفّاً.');
    } else if (kind === 'frontend') {
        const code = { html: String(b.code?.html || '').slice(0, LIMITS.code), css: String(b.code?.css || '').slice(0, LIMITS.code), js: String(b.code?.js || '').slice(0, LIMITS.code) };
        if (!code.html.trim() && !code.css.trim()) throw new Error('أضف كود HTML أو CSS.');
        if (!title) throw new Error('اكتب عنواناً للتصميم.');
        meta.code = code;
    } else if (kind === 'map' || kind === 'poster') {
        if (!files.length && !url) throw new Error(kind === 'map' ? 'أرفق صورة الخريطة أو ضع رابطها.' : 'أرفق صورة البوستر.');
        if (url) { try { const h = new URL(url); meta.engineMap = /(^|\.)palnovaa\.com$/i.test(h.hostname) && /^\/pe\/[\w-]+/.test(h.pathname); } catch { /* */ } }
    } else {
        kind = 'post';
        if (!body && !files.length && !title) throw new Error('اكتب شيئاً أو أرفق صورة.');
        if (url) meta = (await unfurl(url).catch(() => ({ meta: {} }))).meta;
    }
    return { kind, title, body, url, meta };
}

// POST /api/pnc/posts
router.post('/posts', authenticateToken, async (req, res) => {
    let files = [];
    try {
        if (!(await canWrite(req, res))) return;
        const me = uid(req);
        const n = await pool.query(`SELECT count(*)::int AS n FROM pnc_posts WHERE user_id = $1 AND created_at > now() - interval '1 day'`, [me]);
        if (n.rows[0].n >= LIMITS.postsPerDay && !isAdm(req)) return bad(res, 429, 'وصلتَ حدَّ النشر اليوميّ. عُد غداً.');
        files = R2_ON ? await verifyFiles(req.body?.files, me) : [];
        const p = await buildPost(req.body || {}, me, files);
        const r = await pool.query(
            `INSERT INTO pnc_posts (user_id, kind, title, body, url, meta, files) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
            [me, p.kind, p.title, p.body, p.url, JSON.stringify(p.meta), JSON.stringify(files)]);
        const full = await pool.query(`SELECT p.*, ${AUTHOR} FROM pnc_posts p LEFT JOIN users u ON u.id = p.user_id WHERE p.id = $1`, [r.rows[0].id]);
        return res.json({ ok: true, post: shapePost(full.rows[0], req) });
    } catch (e) {
        dropFiles(files);
        return bad(res, 400, String(e.message || e));
    }
});

// PATCH /api/pnc/posts/:id — صاحبُ المنشور يعدّل نصّه أو كوده
router.patch('/posts/:id', authenticateToken, async (req, res) => {
    try {
        if (!(await canWrite(req, res))) return;
        const id = parseInt(req.params.id, 10);
        const cur = await pool.query(`SELECT * FROM pnc_posts WHERE id = $1 AND status = 'pub'`, [id]);
        const p = cur.rows[0];
        if (!p) return bad(res, 404, 'المنشورُ غير موجود.');
        if (p.user_id !== uid(req)) return bad(res, 403, 'لا يمكنك تعديل هذا المنشور.');
        const b = req.body || {};
        const meta = { ...(p.meta || {}) };
        if (p.kind === 'frontend' && b.code) {
            meta.code = { html: String(b.code.html || '').slice(0, LIMITS.code), css: String(b.code.css || '').slice(0, LIMITS.code), js: String(b.code.js || '').slice(0, LIMITS.code) };
        }
        if (p.kind === 'cv' && b.linkedin !== undefined) {
            const li = cleanUrl(b.linkedin);
            if (li && !isLinkedIn(li)) return bad(res, 400, 'رابطُ LinkedIn غير صحيح.');
            meta.linkedin = li || '';
        }
        await pool.query(`UPDATE pnc_posts SET title = $2, body = $3, meta = $4, updated_at = now() WHERE id = $1`,
            [id, b.title !== undefined ? clip(b.title, LIMITS.title) : p.title, b.body !== undefined ? clip(b.body, LIMITS.body) : p.body, JSON.stringify(meta)]);
        const full = await pool.query(`SELECT p.*, ${AUTHOR} FROM pnc_posts p LEFT JOIN users u ON u.id = p.user_id WHERE p.id = $1`, [id]);
        return res.json({ ok: true, post: shapePost(full.rows[0], req) });
    } catch (e) { return bad(res, 400, String(e.message || e)); }
});

// DELETE /api/pnc/posts/:id — صاحبُه أو الأدمن
router.delete('/posts/:id', authenticateToken, async (req, res) => {
    try {
        await ensure();
        const id = parseInt(req.params.id, 10);
        const cur = await pool.query(`SELECT user_id, files FROM pnc_posts WHERE id = $1 AND status = 'pub'`, [id]);
        const p = cur.rows[0];
        if (!p) return bad(res, 404, 'المنشورُ غير موجود.');
        if (p.user_id !== uid(req) && !isAdm(req)) return bad(res, 403, 'لا يمكنك حذف هذا المنشور.');
        await pool.query(`UPDATE pnc_posts SET status = 'removed', files = '[]'::jsonb, updated_at = now() WHERE id = $1`, [id]);
        dropFiles(p.files);
        return res.json({ ok: true });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

// POST /api/pnc/posts/:id/comments {body}
router.post('/posts/:id/comments', authenticateToken, async (req, res) => {
    try {
        if (!(await canWrite(req, res))) return;
        const me = uid(req);
        const body = clip(req.body?.body, LIMITS.comment);
        if (!body) return bad(res, 400, 'اكتب تعليقاً.');
        const id = parseInt(req.params.id, 10);
        const p = await pool.query(`SELECT 1 FROM pnc_posts WHERE id = $1 AND status = 'pub'`, [id]);
        if (!p.rows.length) return bad(res, 404, 'المنشورُ غير موجود.');
        const n = await pool.query(`SELECT count(*)::int AS n FROM pnc_comments WHERE user_id = $1 AND created_at > now() - interval '1 day'`, [me]);
        if (n.rows[0].n >= LIMITS.commentsPerDay && !isAdm(req)) return bad(res, 429, 'وصلتَ حدَّ التعليقات اليوميّ.');
        const r = await pool.query(`INSERT INTO pnc_comments (post_id, user_id, body) VALUES ($1,$2,$3) RETURNING id`, [id, me, body]);
        await pool.query(`UPDATE pnc_posts SET comments = comments + 1 WHERE id = $1`, [id]);
        const full = await pool.query(`SELECT c.*, ${AUTHOR} FROM pnc_comments c LEFT JOIN users u ON u.id = c.user_id WHERE c.id = $1`, [r.rows[0].id]);
        return res.json({ ok: true, comment: shapeComment(full.rows[0], req) });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

// DELETE /api/pnc/comments/:id — صاحبُه أو صاحبُ المنشور أو الأدمن
router.delete('/comments/:id', authenticateToken, async (req, res) => {
    try {
        await ensure();
        const id = parseInt(req.params.id, 10);
        const r = await pool.query(`SELECT c.user_id, c.post_id, p.user_id AS owner FROM pnc_comments c JOIN pnc_posts p ON p.id = c.post_id WHERE c.id = $1 AND c.status = 'pub'`, [id]);
        const c = r.rows[0];
        if (!c) return bad(res, 404, 'التعليقُ غير موجود.');
        const me = uid(req);
        if (c.user_id !== me && c.owner !== me && !isAdm(req)) return bad(res, 403, 'لا يمكنك حذف هذا التعليق.');
        await pool.query(`UPDATE pnc_comments SET status = 'removed' WHERE id = $1`, [id]);
        await pool.query(`UPDATE pnc_posts SET comments = GREATEST(comments - 1, 0) WHERE id = $1`, [c.post_id]);
        return res.json({ ok: true });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

/* ───────────── الإدارة ───────────── */

// GET /api/pnc/admin/overview — الأرقام وكلُّ من نشر أو علّق
router.get('/admin/overview', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensure();
        const stats = await pool.query(`SELECT
            (SELECT count(*)::int FROM pnc_posts WHERE status = 'pub') AS posts,
            (SELECT count(*)::int FROM pnc_comments WHERE status = 'pub') AS comments,
            (SELECT count(*)::int FROM pnc_posts WHERE status = 'pub' AND created_at > now() - interval '1 day') AS posts_today,
            (SELECT COALESCE(sum((f->>'size')::bigint), 0)::bigint FROM pnc_posts, jsonb_array_elements(files) f WHERE status = 'pub') AS bytes,
            (SELECT count(*)::int FROM pnc_bans WHERE kind = 'ban' OR until > now()) AS banned`);
        const users = await pool.query(`
            WITH act AS (
                SELECT user_id, count(*) FILTER (WHERE status = 'pub') AS posts, 0 AS comments, max(created_at) AS last FROM pnc_posts GROUP BY user_id
                UNION ALL
                SELECT user_id, 0, count(*) FILTER (WHERE status = 'pub'), max(created_at) FROM pnc_comments GROUP BY user_id
            )
            SELECT a.user_id, sum(a.posts)::int AS posts, sum(a.comments)::int AS comments, max(a.last) AS last,
                   u.username, u.full_name, u.email, u.profile_picture,
                   b.kind AS ban_kind, b.until AS ban_until, b.reason AS ban_reason
            FROM act a LEFT JOIN users u ON u.id = a.user_id
            LEFT JOIN pnc_bans b ON b.user_id = a.user_id AND (b.kind = 'ban' OR b.until > now())
            GROUP BY a.user_id, u.username, u.full_name, u.email, u.profile_picture, b.kind, b.until, b.reason
            ORDER BY max(a.last) DESC LIMIT 500`);
        const s = stats.rows[0];
        return res.json({ ok: true,
            stats: { posts: s.posts, comments: s.comments, postsToday: s.posts_today, bytes: Number(s.bytes) || 0, banned: s.banned },
            users: users.rows.map((r) => ({ id: r.user_id, name: r.full_name || r.username || `#${r.user_id}`, username: r.username || '', email: r.email || '', pic: r.profile_picture || '',
                posts: r.posts, comments: r.comments, last: r.last, ban: r.ban_kind ? { kind: r.ban_kind, until: r.ban_until, reason: r.ban_reason || '' } : null })) });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

// GET /api/pnc/admin/users/:id — كلُّ ما نشره المستخدم وعلّق به
router.get('/admin/users/:id', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensure();
        const id = parseInt(req.params.id, 10);
        const posts = await pool.query(`SELECT p.*, ${AUTHOR} FROM pnc_posts p LEFT JOIN users u ON u.id = p.user_id WHERE p.user_id = $1 AND p.status = 'pub' ORDER BY p.id DESC LIMIT 200`, [id]);
        const comments = await pool.query(`SELECT c.*, ${AUTHOR}, p.title AS p_title FROM pnc_comments c LEFT JOIN users u ON u.id = c.user_id
                                           LEFT JOIN pnc_posts p ON p.id = c.post_id WHERE c.user_id = $1 AND c.status = 'pub' ORDER BY c.id DESC LIMIT 300`, [id]);
        return res.json({ ok: true, posts: posts.rows.map((x) => shapePost(x, req)),
            comments: comments.rows.map((x) => ({ ...shapeComment(x, req), postTitle: x.p_title || '' })) });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

/* يحذف كلَّ منشورات المستخدم وتعليقاته (وملفّاته من التخزين) ويُصلح العدّادات */
async function purgeUser(id) {
    const r = await pool.query(`UPDATE pnc_posts SET status = 'removed', updated_at = now() WHERE user_id = $1 AND status = 'pub' RETURNING files`, [id]);
    r.rows.forEach((x) => dropFiles(x.files));
    await pool.query(`UPDATE pnc_posts SET files = '[]'::jsonb WHERE user_id = $1 AND status = 'removed'`, [id]);
    const c = await pool.query(`UPDATE pnc_comments SET status = 'removed' WHERE user_id = $1 AND status = 'pub' RETURNING post_id`, [id]);
    await pool.query(`UPDATE pnc_posts p SET comments = (SELECT count(*) FROM pnc_comments c WHERE c.post_id = p.id AND c.status = 'pub')
                      WHERE p.id = ANY($1::int[])`, [[...new Set(c.rows.map((x) => x.post_id))]]);
    return r.rows.length + c.rows.length;
}

// POST /api/pnc/admin/users/:id/purge — حذفُ كلّ المحتوى دون إيقاف
router.post('/admin/users/:id/purge', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensure();
        return res.json({ ok: true, purged: await purgeUser(parseInt(req.params.id, 10)) });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

// POST /api/pnc/admin/users/:id/ban {kind:'ban'|'suspend', days, reason, purge}
router.post('/admin/users/:id/ban', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensure();
        const id = parseInt(req.params.id, 10);
        if (!id) return bad(res, 400, 'مستخدمٌ غير صالح.');
        if (id === uid(req)) return bad(res, 400, 'لا يمكنك إيقاف حسابك.');
        const kind = req.body?.kind === 'ban' ? 'ban' : 'suspend';
        const days = Math.min(365, Math.max(1, parseInt(req.body?.days, 10) || 7));
        const until = kind === 'ban' ? null : new Date(Date.now() + days * 86400_000);
        await pool.query(`INSERT INTO pnc_bans (user_id, kind, until, reason) VALUES ($1,$2,$3,$4)
                          ON CONFLICT (user_id) DO UPDATE SET kind = EXCLUDED.kind, until = EXCLUDED.until, reason = EXCLUDED.reason, created_at = now()`,
            [id, kind, until, clip(req.body?.reason, 300)]);
        const purged = req.body?.purge ? await purgeUser(id) : 0;
        return res.json({ ok: true, ban: { kind, until }, purged });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

// POST /api/pnc/admin/users/:id/unban
router.post('/admin/users/:id/unban', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensure();
        await pool.query('DELETE FROM pnc_bans WHERE user_id = $1', [parseInt(req.params.id, 10)]);
        return res.json({ ok: true });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

module.exports = router;
