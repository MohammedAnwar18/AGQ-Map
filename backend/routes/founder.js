/* ============================================================================
   صفحة المؤسِّس — /founder
   ----------------------------------------------------------------------------
   صفحةٌ شخصيّةٌ ومدوّنةٌ تعيشان في الموقع نفسِه لا في ملفٍّ منفصل: المحتوى في
   القاعدة، والصورُ على R2، والتحكّمُ من لوحة الإدارة.

   القراءةُ عامّةٌ بلا حساب (وتُخفي المسودّات)، والكتابةُ للأدمن وحده.
   ============================================================================ */
const express = require('express');
const router = express.Router();
const pool = require('../config/database');
const { authenticateToken, optionalAuth, isAdmin } = require('../middleware/auth');
const upload = require('../middleware/upload');
const { uploadToCloud } = require('../utils/storage');

const bad = (res, code, reason) => res.status(code).json({ ok: false, reason });

/* ───────────────── الجداول: تُنشَأ عند أوّل استعمالٍ ─────────────────
   كما في بقيّة المشروع — لا خطوةَ هجرةٍ يدويّةٌ تُنسى عند النشر.
   الوعدُ يُصفَّر عند الفشل فلا يبقى معطوباً بعد انقطاعٍ عابرٍ للقاعدة. */
let ensured = null;
function ensure() {
    if (ensured) return ensured;
    ensured = (async () => {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS founder_posts (
                id          SERIAL PRIMARY KEY,
                slug        TEXT UNIQUE NOT NULL,
                title       TEXT NOT NULL,
                category    TEXT,
                status      TEXT NOT NULL DEFAULT 'pub',
                excerpt     TEXT,
                body        TEXT NOT NULL,
                cover_url   TEXT,
                seed        INTEGER DEFAULT 1,
                created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
                updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
            )`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_founder_posts_created ON founder_posts(created_at DESC)`);
        await pool.query(`
            CREATE TABLE IF NOT EXISTS founder_profile (
                id           INTEGER PRIMARY KEY DEFAULT 1,
                data         JSONB NOT NULL DEFAULT '{}'::jsonb,
                updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
                CONSTRAINT founder_profile_single CHECK (id = 1)
            )`);

        /* بذرةٌ تُزرَع مرّةً واحدةً في العمر: وجودُ صفّ الملفّ الشخصيّ هو
           العلامة. لو زرعناها بشرط «الجدولُ فارغ» لعادت المقالاتُ المحذوفةُ
           من القبر عند أوّل إقلاعٍ بعد حذفِ آخرِها. */
        const seeded = await pool.query('SELECT 1 FROM founder_profile WHERE id = 1');
        if (!seeded.rows.length) {
            await pool.query(
                `INSERT INTO founder_profile (id, data) VALUES (1, '{}'::jsonb) ON CONFLICT (id) DO NOTHING`);
            for (const s of SEED_POSTS) {
                await pool.query(
                    `INSERT INTO founder_posts (slug, title, category, status, excerpt, body, seed, created_at, updated_at)
                     VALUES ($1,$2,$3,'pub',$4,$5,$6,$7,$7) ON CONFLICT (slug) DO NOTHING`,
                    [slugify(s.title), s.title, s.cat, s.excerpt, s.body, s.seed, new Date(s.at)]);
            }
        }
    })().catch((e) => { ensured = null; throw e; });
    return ensured;
}

/* المقالاتُ الثلاثةُ التي جاءت مع تصميم الصفحة — تُزرَع مرّةً، ثمّ هي ملكُ
   صاحبها: يُعدّلها أو يحذفها من لوحة الإدارة ولن تعود. */
const SEED_POSTS = [
    {
        title: 'لماذا يجب أن يكون بناء تطبيق خرائط بسهولة كتابة جملة؟',
        cat: 'PalNovaa Engine', seed: 11, at: '2026-11-26T19:40:00',
        excerpt: 'عن الفكرة التي بدأ منها PalNovaa Engine، والفجوة بين من يملك البيانات المكانية ومن يستطيع تحويلها إلى تطبيق.',
        body: 'كل بلدية ومؤسسة وباحث يملك اليوم بيانات مكانية: طرق، مبانٍ، مدارس، شبكات مياه. لكن تحويل هذه البيانات إلى تطبيق خرائط يستخدمه الناس ما زال يحتاج فريقًا من المطورين ووقتًا طويلًا.\n\n## الفجوة\nالمشكلة ليست في البيانات ولا في الأدوات، بل في المسافة بين الفكرة والتطبيق. من يعرف السؤال المكاني غالبًا لا يكتب الكود، ومن يكتب الكود لا يعرف السؤال.\n\n> الهدف أن تصف ما تريده بلغتك، والمحرك يتكفّل بالباقي.\n\n## كيف يعمل المحرك\n- تكتب وصفًا بلغة طبيعية\n- يختار المحرك الطبقات والتحليل المناسب\n- يبني الواجهة والخريطة ويجهّزها للنشر\n\nفي المقالات القادمة سأكتب عن التفاصيل التقنية خلف كل خطوة.',
    },
    {
        title: 'التحليل المكاني ببساطة: ما هو الـ Buffer ومتى نستخدمه؟',
        cat: 'نظم المعلومات الجغرافية', seed: 42, at: '2026-11-20T09:05:00',
        excerpt: 'شرح مبسّط لأحد أكثر أدوات التحليل المكاني استخدامًا، مع أمثلة من مدننا.',
        body: 'الـ Buffer أو النطاق هو مساحة تُرسم حول عنصر جغرافي على مسافة محددة. قد يكون العنصر نقطة مثل مدرسة، أو خطًا مثل طريق، أو مضلعًا مثل حديقة.\n\n## أمثلة عملية\n- ما المنازل الواقعة ضمن 300 متر من محطة حافلات؟\n- ما المدارس القريبة من طرق سريعة؟\n- ما المساحات الزراعية المتأثرة بتوسعة شارع؟\n\nالفكرة بسيطة، لكن دمجها مع أدوات أخرى مثل التقاطع والتجميع يفتح أسئلة أعمق بكثير.',
    },
    {
        title: 'ملاحظات من بناء واجهة خرائط سريعة على الويب',
        cat: 'تطوير الويب', seed: 78, at: '2026-11-12T21:30:00',
        excerpt: 'دروس تعلمتها أثناء بناء واجهات تعرض آلاف العناصر على الخريطة دون أن يتباطأ المتصفح.',
        body: 'عندما تعرض الخريطة عشرات العناصر يبدو كل شيء سهلًا. المشكلة تبدأ عند الآلاف.\n\n## ما الذي ساعدني\n- تجميع النقاط المتقاربة عند التصغير\n- تبسيط الأشكال الهندسية حسب مستوى التكبير\n- تحميل البيانات حسب الحاجة بدل تحميلها كلها مرة واحدة\n\nالأداء جزء من تجربة المستخدم، وليس تفصيلًا تقنيًا يمكن تأجيله.',
    },
];

const DEFAULT_PROFILE = {
    name: 'محمد أنور حوشية',
    nameEn: 'Mohammed Anwar Hoshiyeh',
    initials: 'MH',
    tagline: 'مؤسس PalNovaa Engine · جامعة بيرزيت',
    email: '',
    linkedin: '',
    github: 'https://github.com/MohammedAnwar18',
    website: 'palnovaa.com',
    photo: '',
    uniLogo: '',
    uniName: 'جامعة بيرزيت',
    uniText: 'أدرس حاليًا في جامعة بيرزيت، فلسطين.',
    available: true,
    availableText: 'متاح للتعاون والمشاريع',
    intro: 'أبني أدوات تجعل الخرائط والتحليل المكاني في متناول الجميع، وأكتب هنا عن نظم المعلومات الجغرافية والذكاء الاصطناعي وتطوير الويب.',
    bio: 'مطوّر مهتم بنظم المعلومات الجغرافية والتحليل المكاني. أعمل على تحويل الأفكار إلى منتجات حقيقية، وأؤمن أن بناء تطبيق خرائط يجب أن يكون بسهولة كتابة جملة.',
    roles: ['مؤسس PalNovaa Engine', 'مطوّر نظم معلومات جغرافية', 'طالب في جامعة بيرزيت', 'مهتم بالذكاء الاصطناعي والخرائط'],
    skills: ['نظم المعلومات الجغرافية', 'Spatial Analysis', 'الذكاء الاصطناعي', 'Web Development', 'خرائط تفاعلية', 'PalNovaa Engine', 'GeoJSON', 'تحليل مكاني'],
    facts: [
        { k: 'GIS', v: 'تحليل مكاني وخرائط' },
        { k: 'AI', v: 'بناء بالذكاء الاصطناعي' },
        { k: 'Web', v: 'تطبيقات ويب تفاعلية' },
    ],
    projectTitle: 'PalNovaa Engine',
    projectDesc: 'منصة تبني تطبيقات نظم المعلومات الجغرافية وتطبيقات الويب بالذكاء الاصطناعي: تصف ما تريده بلغتك، فيبني المحرك التطبيق والخريطة جاهزين للنشر.',
    projectUrl: 'https://palnovaa.com',
    showProject: true,
};

/* ───────────────────────── أدواتٌ صغيرة ───────────────────────── */

/* مُعرّفٌ من العنوان. نُبقي العربيَّ كما هو — المتصفّحاتُ تعرضه مقروءاً،
   ويبقى الرابطُ ذا معنًى بدل سلسلةِ أرقام. */
function slugify(title) {
    const s = String(title || '').trim()
        .replace(/[\s ]+/g, '-')
        .replace(/[^\p{L}\p{N}-]/gu, '')
        .replace(/-{2,}/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 80);
    return s || 'post';
}

async function uniqueSlug(base, excludeId) {
    let slug = base;
    for (let i = 0; i < 50; i++) {
        const r = await pool.query(
            'SELECT id FROM founder_posts WHERE slug = $1' + (excludeId ? ' AND id <> $2' : ''),
            excludeId ? [slug, excludeId] : [slug]);
        if (!r.rows.length) return slug;
        slug = `${base}-${i + 2}`;
    }
    return `${base}-${Date.now().toString(36)}`;
}

const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const statusOf = (v) => (v === 'draft' ? 'draft' : 'pub');
// نصُّ المقال بلا علامات التنسيق (## > - **) وبمسافاتٍ موحّدة
const plainOf = (body) => String(body || '')
    .replace(/^#{1,3}\s*/gm, '').replace(/^>\s*/gm, '').replace(/^-\s*/gm, '').replace(/\*\*/g, '')
    .replace(/\s+/g, ' ').trim();
const autoExcerpt = (body) => plainOf(body).slice(0, 200);

/* هل المقتطفُ مولَّدٌ آليّاً؟ المحرّرُ يملأ حقلَه بالمقتطف الحاليّ، فيُحفظ مع كلّ تعديلٍ كأنّه مكتوبٌ يدويّاً
   ويتجمّد على نصٍّ قديم. المولَّدُ مقطعٌ حرفيٌّ من المقال نفسِه؛ الملخّصُ المكتوب يدويّاً لا يكون كذلك عادةً.
   فإن وُجد المقتطفُ حرفيّاً في نصّ المقال (القديم أو الجديد) عددناه آليّاً وأعدنا توليده من النصّ الحاليّ. */
const isAutoExcerpt = (ex, ...bodies) => {
    const e = String(ex || '').replace(/\s+/g, ' ').trim();
    if (!e) return true;
    if (e.length < 60) return false;
    return bodies.some((b) => plainOf(b).includes(e.replace(/\*\*/g, '')));
};
const liveExcerpt = (ex, body) => (isAutoExcerpt(ex, body) ? autoExcerpt(body) : ex);

const shape = (r) => ({
    id: r.id, slug: r.slug, title: r.title, cat: r.category || '', status: r.status,
    excerpt: liveExcerpt(r.excerpt, r.body), body: r.body, img: r.cover_url || '', seed: r.seed || 1,
    created: new Date(r.created_at).getTime(), updated: new Date(r.updated_at).getTime(),
});

const isAdminReq = (req) => !!(req.user && req.user.role === 'admin');

/* ═══════════════════════════ القراءة (عامّة) ═══════════════════════════ */

// GET /api/founder/profile
router.get('/profile', async (_req, res) => {
    try {
        await ensure();
        const r = await pool.query('SELECT data FROM founder_profile WHERE id = 1');
        return res.json({ ok: true, profile: { ...DEFAULT_PROFILE, ...(r.rows[0]?.data || {}) } });
    } catch (e) {
        // الصفحةُ يجب أن تظهر ولو تعثّرت القاعدة
        return res.json({ ok: true, profile: DEFAULT_PROFILE, degraded: String(e.message || e) });
    }
});

// GET /api/founder/posts — المسودّاتُ لا تظهر إلّا للأدمن
router.get('/posts', optionalAuth, async (req, res) => {
    try {
        await ensure();
        const all = isAdminReq(req) && String(req.query.all || '') === '1';
        const r = await pool.query(
            `SELECT * FROM founder_posts ${all ? '' : "WHERE status = 'pub'"} ORDER BY created_at DESC LIMIT 500`);
        return res.json({ ok: true, count: r.rows.length, posts: r.rows.map(shape) });
    } catch (e) {
        return res.json({ ok: true, count: 0, posts: [], degraded: String(e.message || e) });
    }
});

// GET /api/founder/posts/:slug
router.get('/posts/:slug', optionalAuth, async (req, res) => {
    try {
        await ensure();
        const r = await pool.query('SELECT * FROM founder_posts WHERE slug = $1', [req.params.slug]);
        const row = r.rows[0];
        if (!row) return bad(res, 404, 'المقال غير موجود');
        if (row.status !== 'pub' && !isAdminReq(req)) return bad(res, 404, 'المقال غير موجود');
        return res.json({ ok: true, post: shape(row) });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

/* ═══════════════════════════ الكتابة (أدمن) ═══════════════════════════ */

// POST /api/founder/upload — صورةُ غلافٍ أو صورةٌ شخصيّة
router.post('/upload', authenticateToken, isAdmin, upload.single('image'), async (req, res) => {
    try {
        if (!req.file) return bad(res, 400, 'لا ملفَّ مرفق');
        if (!String(req.file.mimetype || '').startsWith('image/')) return bad(res, 400, 'الصورُ وحدها مقبولة');
        const name = `founder/${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const url = await uploadToCloud(req.file.buffer, name, req.file.mimetype);
        return res.json({ ok: true, url });
    } catch (e) { return bad(res, 500, 'تعذّر رفعُ الصورة: ' + String(e.message || e)); }
});

// PUT /api/founder/profile
router.put('/profile', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensure();
        const incoming = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) ? req.body : {};
        const cur = (await pool.query('SELECT data FROM founder_profile WHERE id = 1')).rows[0]?.data || {};
        // دمجٌ لا استبدال: حقلٌ لم يُرسَل يبقى كما هو
        const next = { ...cur, ...incoming };
        await pool.query(
            `INSERT INTO founder_profile (id, data, updated_at) VALUES (1, $1::jsonb, now())
             ON CONFLICT (id) DO UPDATE SET data = $1::jsonb, updated_at = now()`,
            [JSON.stringify(next).slice(0, 400000)]);
        return res.json({ ok: true, profile: { ...DEFAULT_PROFILE, ...next } });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

// POST /api/founder/posts
router.post('/posts', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensure();
        const b = req.body || {};
        const title = clean(b.title, 180);
        const body = typeof b.body === 'string' ? b.body.slice(0, 200000) : '';
        if (!title || !body.trim()) return bad(res, 400, 'العنوان والمحتوى مطلوبان');
        const slug = await uniqueSlug(slugify(title));
        const r = await pool.query(
            `INSERT INTO founder_posts (slug, title, category, status, excerpt, body, cover_url, seed)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
            [slug, title, clean(b.cat, 80), statusOf(b.status),
             clean(b.excerpt, 240) || autoExcerpt(body), body,
             clean(b.img, 1000) || null, Math.floor(Math.random() * 997) + 1]);
        return res.json({ ok: true, post: shape(r.rows[0]) });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

// PUT /api/founder/posts/:id
router.put('/posts/:id', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensure();
        const id = parseInt(req.params.id, 10);
        if (!Number.isFinite(id)) return bad(res, 400, 'معرّفٌ غير صالح');
        const cur = (await pool.query('SELECT * FROM founder_posts WHERE id = $1', [id])).rows[0];
        if (!cur) return bad(res, 404, 'المقال غير موجود');

        const b = req.body || {};
        const title = clean(b.title, 180) || cur.title;
        const body = typeof b.body === 'string' && b.body.trim() ? b.body.slice(0, 200000) : cur.body;
        // المُعرّفُ يتبع العنوان، لكنّه لا يتغيّر ما لم يتغيّر العنوان — فلا تنكسر الروابط المنشورة عبثاً
        const slug = title !== cur.title ? await uniqueSlug(slugify(title), id) : cur.slug;

        const r = await pool.query(
            `UPDATE founder_posts SET slug=$1, title=$2, category=$3, status=$4, excerpt=$5,
                    body=$6, cover_url=$7, updated_at=now()
             WHERE id=$8 RETURNING *`,
            [slug, title, b.cat !== undefined ? clean(b.cat, 80) : cur.category,
             b.status !== undefined ? statusOf(b.status) : cur.status,
             (() => {
                 const sent = b.excerpt !== undefined ? clean(b.excerpt, 240) : cur.excerpt;
                 return isAutoExcerpt(sent, cur.body, body) ? autoExcerpt(body) : sent;
             })(),
             body,
             b.img !== undefined ? (clean(b.img, 1000) || null) : cur.cover_url,
             id]);
        return res.json({ ok: true, post: shape(r.rows[0]) });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

// DELETE /api/founder/posts/:id
router.delete('/posts/:id', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensure();
        const id = parseInt(req.params.id, 10);
        if (!Number.isFinite(id)) return bad(res, 400, 'معرّفٌ غير صالح');
        const r = await pool.query('DELETE FROM founder_posts WHERE id = $1 RETURNING id', [id]);
        if (!r.rows.length) return bad(res, 404, 'المقال غير موجود');
        return res.json({ ok: true, deleted: id });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

module.exports = router;
