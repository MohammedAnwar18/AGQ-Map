/* ============================================================================
   PalNovaa Data Engine — مكتبة البيانات الجغرافيّة المركزيّة
   ----------------------------------------------------------------------------
   الفكرة: البيانات تُرحَّل مرّةً واحدةً إلى PostGIS، ثمّ تُخدَم لحظيّاً.
   ونموذج الذكاء الاصطناعيّ لا يرى البيانات إطلاقاً — يرى **وصف** الطبقات
   وروابط الاستعلام فقط، فينخفض استهلاك التوكِنز ويتسارع البناء.

   الاسترجاع الذكيّ (جوهر النظام): «مساجد قرية بيتا» تُنفَّذ هكذا —
     ١. نجد «بيتا» في طبقةٍ موسومةٍ كحدود (is_boundary)
     ٢. نقصّ طبقة المساجد بحدودها عبر ST_Intersects على فهرس GiST
     ٣. نُعيد ما بداخلها فقط — لا الطبقة كاملة

   قياساتٌ أُجريت على 500 ألف مضلّع قبل كتابة هذا الملفّ:
     بلاطة z15 = 22ms · z13 = 260ms · z11 = 940ms · z8 = 14.9s (لذلك minzoom)
     بحثٌ بالخصائص = 24ms
   الدرس الحاسم: الفهرس GiST لا يُستخدَم إن حوّلنا هندسة الصفوف داخل الشرط،
   فنحوّل غلاف البلاطة إلى 4326 بدل تحويل كلّ صفّ (540ms ثابتة ← 22ms).
   ============================================================================ */
const express = require('express');
const router = express.Router();
const pool = require('../config/database');
const govs = require('../dataengine/govs');
const geomolgLive = require('../dataengine/geomolg-live');
const { authenticateToken } = require('../middleware/auth');
const { isAdmin } = require('../middleware/adminAuth');

/* ---------------- تهيئة المخطّط (كسولة، مرّةً واحدة) ---------------- */
let ready = null;
function ensureSchema() {
    if (!ready) {
        ready = (async () => {
            await pool.query('CREATE EXTENSION IF NOT EXISTS postgis');
            await pool.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');

            await pool.query(`
                CREATE TABLE IF NOT EXISTS geo_layers (
                    id            BIGSERIAL PRIMARY KEY,
                    slug          TEXT UNIQUE NOT NULL,
                    name_ar       TEXT NOT NULL,
                    name_en       TEXT,
                    description   TEXT,
                    category      TEXT,
                    keywords      TEXT[] DEFAULT '{}',
                    geometry_type TEXT,
                    feature_count INTEGER DEFAULT 0,
                    extent        JSONB,
                    fields        JSONB DEFAULT '[]'::jsonb,
                    source        JSONB DEFAULT '{}'::jsonb,
                    license       TEXT,
                    is_boundary   BOOLEAN DEFAULT FALSE,
                    name_field    TEXT,
                    minzoom       INTEGER DEFAULT 10,
                    status        TEXT DEFAULT 'ready',
                    created_at    TIMESTAMPTZ DEFAULT now(),
                    updated_at    TIMESTAMPTZ DEFAULT now()
                )`);

            await pool.query(`
                CREATE TABLE IF NOT EXISTS geo_features (
                    id       BIGSERIAL PRIMARY KEY,
                    layer_id BIGINT NOT NULL REFERENCES geo_layers(id) ON DELETE CASCADE,
                    name     TEXT,
                    props    JSONB NOT NULL DEFAULT '{}'::jsonb,
                    geom     geometry(Geometry, 4326) NOT NULL
                )`);

            /* فهرسةُ المناطق: أيُّ منطقةٍ إداريّةٍ يقع فيها كلُّ معلم.
               تُحسَب مرّةً واحدةً عند الترحيل بدل تقاطعٍ هندسيٍّ في كلّ استعلام —
               سؤالُ «قطعُ أراضي محافظة رام الله» يصير مساواةً على فهرسٍ لا
               ST_Intersects على نصف مليون مضلّع. */
            await pool.query(`ALTER TABLE geo_features ADD COLUMN IF NOT EXISTS area_id BIGINT`);
            await pool.query(`ALTER TABLE geo_features ADD COLUMN IF NOT EXISTS area_name TEXT`);
            await pool.query(`ALTER TABLE geo_layers   ADD COLUMN IF NOT EXISTS area_layer TEXT`);
            await pool.query(`ALTER TABLE geo_layers   ADD COLUMN IF NOT EXISTS area_indexed_at TIMESTAMPTZ`);
            await pool.query(`CREATE INDEX IF NOT EXISTS geo_features_area_idx ON geo_features (layer_id, area_name)`);

            // الفهارس: المكانيّ أوّلاً، ثمّ الطبقة، ثمّ الخصائص، ثمّ الاسم (بحثٌ تقريبيّ)
            await pool.query(`CREATE INDEX IF NOT EXISTS geo_features_geom_gix ON geo_features USING GIST (geom)`);
            await pool.query(`CREATE INDEX IF NOT EXISTS geo_features_layer_idx ON geo_features (layer_id)`);
            /* للترحيل بالدمج: حذفُ نسخ صفحةٍ قديمةٍ بمعرّف الكائن قبل إدراجها.
               فهرسُ GIN على props لا يخدم «= ANY(…)»، فبدونه يُمسَح الطبقةُ كلُّها
               مع كلّ صفحة. المفتاحُ حرفيٌّ في الاستعلام ليُطابِق هذا التعبير. */
            await pool.query(`CREATE INDEX IF NOT EXISTS geo_features_oid_idx ON geo_features (layer_id, (props->>'OBJECTID'))`);
            await pool.query(`CREATE INDEX IF NOT EXISTS geo_features_props_gin ON geo_features USING GIN (props jsonb_path_ops)`);
            await pool.query(`CREATE INDEX IF NOT EXISTS geo_features_name_trgm ON geo_features USING GIN (name gin_trgm_ops)`);
            await pool.query(`CREATE INDEX IF NOT EXISTS geo_layers_kw_gin ON geo_layers USING GIN (keywords)`);
            /* حدودُ المحافظات: المعتمدةُ وحدها طبقةُ حدود (المكرّرةُ تُخدَم منها) */
            await pool.query(`UPDATE geo_layers SET is_boundary = TRUE, name_field = 'Name', minzoom = 0, name_ar = 'حدود محافظات الضفة الغربية' WHERE slug = $1
                AND (is_boundary IS DISTINCT FROM TRUE OR minzoom IS DISTINCT FROM 0 OR name_field IS DISTINCT FROM 'Name' OR name_ar <> 'حدود محافظات الضفة الغربية')`, [govs.GOV_SLUG]);
            await pool.query(`UPDATE geo_layers SET is_boundary = FALSE WHERE slug = ANY($1) AND is_boundary`, [Object.keys(govs.ALIAS)]);
            console.log('✅ PalNovaa Data Engine: جداول PostGIS جاهزة');
        })().catch((e) => { ready = null; throw e; });
    }
    return ready;
}

/* معالمُ المحافظات من الطبقة المعتمدة (11 صفّاً — تُخزَّن 10 دقائق) */
let govCache = { at: 0, rows: null };
async function govRows() {
    if (govCache.rows && Date.now() - govCache.at < 10 * 60e3) return govCache.rows;
    const r = await pool.query(
        `SELECT f.id, f.name, ST_Area(f.geom::geography) / 1e6 AS km2,
                ARRAY[ST_XMin(f.geom), ST_YMin(f.geom), ST_XMax(f.geom), ST_YMax(f.geom)] AS bbox
         FROM geo_features f JOIN geo_layers l ON l.id = f.layer_id WHERE l.slug = $1 ORDER BY f.id`, [govs.GOV_SLUG]);
    if (r.rows.length) govCache = { at: Date.now(), rows: r.rows };
    return r.rows;
}
/* محافظاتٌ ⇒ «مكانٌ» واحد؛ وإن تعدّدت فالمعرّفُ قائمةٌ بفواصل (in=1,2,3) والقصُّ باتّحادها */
async function govPlace(list, name) {
    if (!list || !list.length) return null;
    const rows = await govRows();
    const hit = list.map((g) => rows.find((x) => x.name === g.en)).filter(Boolean);
    if (!hit.length) return null;
    const B = hit.map((x) => x.bbox.map(Number));
    return { id: hit.map((x) => x.id).join(','), name: name || govs.label(list), layer: govs.GOV_SLUG, level: 'governorate',
        ...(hit.length === 1 ? { en: hit[0].name } : {}),
        bbox: [Math.min(...B.map((b) => b[0])), Math.min(...B.map((b) => b[1])), Math.max(...B.map((b) => b[2])), Math.max(...B.map((b) => b[3]))],
        area_km2: Math.round(hit.reduce((s, x) => s + Number(x.km2), 0)) };
}
/* اسمُ مكانٍ في بارامتر: محافظةٌ صريحة، أو الضفّة كلّها، أو (لطبقة المحافظات نفسها) الاسمُ وحده */
const govByName = (v, loose) => govs.isWestBank(v) ? govPlace(govs.GOVS, 'الضفة الغربية')
    : govPlace((() => { const L = govs.fromText(v); return L.length || !loose ? L : govs.fromName(v); })());
const idList = (v) => String(v || '').split(',').map((x) => parseInt(x, 10)).filter((n) => n > 0).slice(0, 20);

const bad = (res, code, reason) => res.status(code).json({ ok: false, reason });
const num = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };

/* ============================ ١) الكتالوج ============================
   ما يراه نموذج الذكاء الاصطناعيّ: أسماءٌ ووصفٌ وحقولٌ وأعداد — لا بيانات. */

// GET /api/data/layers?q=&category=&boundary=1
router.get('/layers', async (req, res) => {
    try {
        await ensureSchema();
        const q = (req.query.q || '').toString().trim().slice(0, 120);
        const cat = (req.query.category || '').toString().trim().slice(0, 80);
        const onlyBoundary = req.query.boundary === '1';

        const where = [`status = 'ready'`];
        const vals = [];
        if (q) {
            vals.push(`%${q}%`);
            vals.push(q);
            where.push(`(name_ar ILIKE $${vals.length - 1} OR name_en ILIKE $${vals.length - 1}
                         OR description ILIKE $${vals.length - 1} OR $${vals.length} = ANY(keywords))`);
        }
        if (cat) { vals.push(cat); where.push(`category = $${vals.length}`); }
        if (onlyBoundary) where.push('is_boundary = TRUE');

        const r = await pool.query(
            `SELECT slug, name_ar, name_en, description, category, keywords, geometry_type,
                    feature_count, extent, fields, license, is_boundary, name_field, minzoom, updated_at
             FROM geo_layers WHERE ${where.join(' AND ')}
             ORDER BY is_boundary DESC, feature_count DESC LIMIT 200`, vals);

        for (const l of r.rows) if (l.slug === govs.GOV_SLUG) l.fields = [{ name: 'Name_AR', alias: 'اسم المحافظة بالعربيّة', type: 'string' }, ...(l.fields || []).filter((f) => f.name !== 'Name_AR')];
        return res.json({ ok: true, count: r.rows.length, layers: r.rows });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

// GET /api/data/layers/:slug  — تفاصيلُ طبقةٍ واحدة + قيمٌ شائعةٌ لكلّ حقلٍ نصّيّ
router.get('/layers/:slug', async (req, res) => {
    try {
        await ensureSchema();
        const r = await pool.query('SELECT * FROM geo_layers WHERE slug = $1', [govs.canon(req.params.slug)]);
        if (!r.rows.length) return bad(res, 404, 'الطبقة غير موجودة');
        const L = r.rows[0];
        // عيّنةٌ من القيم المميّزة تساعد الموديل على بناء فلاترَ صحيحة
        const facets = {};
        for (const f of (L.fields || []).filter((x) => /string|text/i.test(x.type || '')).slice(0, 6)) {
            try {
                const v = await pool.query(
                    `SELECT props->>$1 AS v, count(*)::int AS n FROM geo_features
                     WHERE layer_id = $2 AND props ? $1 GROUP BY 1 ORDER BY n DESC LIMIT 15`, [f.name, L.id]);
                if (v.rows.length) facets[f.name] = v.rows.filter((x) => x.v);
            } catch { /* */ }
        }
        delete L.id;
        return res.json({ ok: true, layer: L, facets });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

/* ======================= ٢) البحث عن منطقة (حدود) =======================
   «بيتا»، «نابلس» … نُرجع المعالم الحدوديّة المطابقة لتُستعمَل كقاطعٍ مكانيّ. */

// GET /api/data/places?q=بيتا&limit=10
router.get('/places', async (req, res) => {
    try {
        await ensureSchema();
        const q = (req.query.q || '').toString().trim().slice(0, 120);
        if (!q) return bad(res, 400, 'أدخِل اسم المنطقة (q)');
        const limit = Math.min(num(req.query.limit, 10), 50);

        const r = await pool.query(
            `SELECT f.id, f.name, l.slug AS layer, l.name_ar AS layer_name,
                    ST_AsGeoJSON(ST_Envelope(f.geom))::json AS bbox,
                    round(ST_Area(f.geom::geography) / 1000000.0)::int AS area_km2,
                    similarity(f.name, $1) AS score
             FROM geo_features f
             JOIN geo_layers l ON l.id = f.layer_id
             WHERE l.is_boundary = TRUE AND f.name IS NOT NULL AND f.name % $1
             ORDER BY score DESC, area_km2 ASC
             LIMIT $2`, [q, limit]);

        const gv = await govByName(q).catch(() => null);
        if (gv) r.rows = [{ id: gv.id, name: gv.name, layer: gv.layer, layer_name: 'حدود محافظات الضفة الغربية', level: 'governorate', bbox: null, area_km2: gv.area_km2, score: 1 }, ...r.rows].slice(0, limit);
        return res.json({ ok: true, count: r.rows.length, places: r.rows });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

/* ---------- مناطق أوسلو (أ/ب/ج) ----------
   zone=A|B|C مع in/place ⇒ منطقةُ القصّ = حدودُ البلدة ∩ مضلّعاتُ تلك المنطقة من طبقة التصنيف الرسميّة.
   تعبيرٌ غير مترابط ⇒ يحسبه Postgres مرّةً واحدة (InitPlan) لا لكلّ معلم. */
const ABC_SLUG = process.env.PALNOVAA_ABC_LAYER || 'abc_areas_jurisdictionborders_07_2';
const ZONES = { A: 'Area A', B: 'Area B', C: 'Area C', H1: 'Area H1', H2: 'Area H2' };
function parseZone(v) {
    const z = String(v || '').trim().toUpperCase().replace(/^AREA\s*/, '')
        .replace(/^(أ|ا)$/, 'A').replace(/^ب$/, 'B').replace(/^ج$/, 'C');
    return ZONES[z] ? z : null;
}
const areaSql = (ap, zp) => zp
    ? `(SELECT ST_CollectionExtract(ST_MakeValid(ST_Intersection(t.geom, ST_Union(z.geom))), 3)
          FROM (SELECT ST_Union(geom) AS geom FROM geo_features WHERE id = ANY($${ap}::bigint[])) t
          JOIN geo_layers zl ON zl.slug = '${ABC_SLUG}'
          JOIN geo_features z ON z.layer_id = zl.id AND ST_Intersects(z.geom, t.geom)
                              AND z.props->>'LandClassificationValue_English' = $${zp}
         GROUP BY t.geom)`
    : `(SELECT ST_Union(geom) FROM geo_features WHERE id = ANY($${ap}::bigint[]))`;

/* GET /api/data/places/match?text=نصٌّ حرّ
   أيُّ حدٍّ رسميّ يَرِد اسمُه داخل النصّ؟ «خريطة مستشفيات بيرزيت» ← بيرزيت، «المباني في سردا ابو قش» ← سردا ابو قش.
   تطبيعٌ عربيّ (همزات/تاء/ألف مقصورة/تشكيل، «و» داخل الاسم، سوابق و/ل/ب/في)، والأطولُ اسماً يفوز (الأدقّ)،
   ثمّ الأصغرُ مساحة. الأسماءُ تُخزَّن 10 دقائق — ~430 اسماً فقط. */
const arNorm = (x) => String(x || '').normalize('NFKC').replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\u0600-\u06FFa-z0-9\s]/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
let bnames = { at: 0, rows: null };
/* المحافظات مخزّنةٌ بأسماءٍ إنجليزيّة فقط (Hebron…) ⇒ «محافظة الخليل» لا تطابق نصّيّاً، وكانت «الخليل» تذهب لحدود
   البلديّة (الأصغر). نترجم الاسم ونأخذ مضلّع المحافظة من طبقة الحدود متى سبقته كلمةُ «محافظة». */
const governorateIn = (text) => govPlace(govs.fromText(text));
router.get('/places/match', async (req, res) => {
    try {
        await ensureSchema();
        res.set('Access-Control-Allow-Origin', '*');
        const text = arNorm((req.query.text || '').toString().slice(0, 1500));
        if (!text) return bad(res, 400, 'أرسِل text');
        const gov = await governorateIn((req.query.text || '').toString().slice(0, 1500)).catch(() => null);
        if (gov) return res.json({ ok: true, place: gov, candidates: [gov.name] });
        if (!bnames.rows || Date.now() - bnames.at > 10 * 60e3) {
            const r = await pool.query(
                `SELECT f.id, f.name, l.slug AS layer, ST_Area(f.geom::geography) AS area,
                        ARRAY[ST_XMin(f.geom), ST_YMin(f.geom), ST_XMax(f.geom), ST_YMax(f.geom)] AS bbox
                 FROM geo_features f JOIN geo_layers l ON l.id = f.layer_id
                 WHERE l.is_boundary = TRUE AND f.name IS NOT NULL AND length(f.name) >= 3`);
            bnames = { at: Date.now(), rows: r.rows.map((x) => {
                const n = arNorm(x.name);
                return { ...x, n, n2: n.replace(/\s+و(?=\S)/g, ' ') };
            }) };
        }
        const t2 = ' ' + text.replace(/\s+و(?=\S)/g, ' ') + ' ';
        const tx = ' ' + text + ' ';
        const esc = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const hits = [];
        for (const b of bnames.rows) {
            if (b.n.replace(/\s/g, '').length < 3) continue;
            for (const [src, name] of [[tx, b.n], [t2, b.n2]]) {
                const re = new RegExp(`\\s(?:و|ف|ل|ب|ك|في\\s|لبلده\\s|بلده\\s|قريه\\s|مدينه\\s)?(?:ال)?${esc(name)}(?=\\s)`);
                if (re.test(src)) { hits.push(b); break; }
            }
        }
        hits.sort((a, b) => b.n.length - a.n.length || Number(a.area) - Number(b.area));
        const top = hits[0];
        return res.json({ ok: true, place: top ? { id: String(top.id), name: top.name, layer: top.layer, level: top.layer === govs.GOV_SLUG ? 'governorate' : 'locality', bbox: top.bbox.map(Number),
            area_km2: Math.round(Number(top.area) / 1e6) } : null, candidates: hits.slice(0, 5).map((h) => h.name) });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

/* ===================== ٣) الاستعلام الذكيّ (القلب) =====================
   GET /api/data/query
     layer   = slug الطبقة المطلوبة          (إلزاميّ)
     in      = معرّف معلمٍ حدوديّ  → القصّ داخله
     place   = اسم منطقة          → يُبحَث عنه ثمّ يُقصّ داخله
     bbox    = minx,miny,maxx,maxy
     filter  = JSON لمطابقة الخصائص: {"type":"مسجد"}
     limit   = سقف النتائج (افتراضيّ 2000، أقصى 20000)
   يُعيد GeoJSON — وهذا ما يستهلكه التطبيق المولَّد، لا الموديل. */
router.get('/query', async (req, res) => {
    try {
        await ensureSchema();
        const slug = govs.canon((req.query.layer || '').toString().trim());
        if (!slug) return bad(res, 400, 'حدّد الطبقة (layer)');
        const isGov = slug === govs.GOV_SLUG;

        const lr = await pool.query('SELECT id, name_ar FROM geo_layers WHERE slug = $1', [slug]);
        const poly = geomolgLive.parsePoly(req.query.poly);
        /* ليست في المكتبة ⇒ تُسأل GeoMOLG مباشرةً داخل الحدود نفسها (بلا تنزيل) */
        if (!lr.rows.length || !(await pool.query('SELECT 1 FROM geo_features WHERE layer_id = $1 LIMIT 1', [lr.rows[0].id])).rows.length) {
            let ids = idList(req.query.in);
            if (!ids.length && (req.query.gov || req.query.place)) {
                const gv = await govPlace(govs.fromName(String(req.query.gov || req.query.place))).catch(() => null);
                if (gv) ids = idList(gv.id);
                else {
                    const p = await pool.query('SELECT f.id FROM geo_features f JOIN geo_layers l ON l.id = f.layer_id WHERE l.is_boundary = TRUE AND f.name % $1 ORDER BY similarity(f.name, $1) DESC, ST_Area(f.geom) ASC LIMIT 1', [String(req.query.place || '').slice(0, 120)]);
                    if (!p.rows.length) return bad(res, 404, 'لم أجد المنطقة المطلوبة');
                    ids = [p.rows[0].id];
                }
            }
            const bb = String(req.query.bbox || '').split(',').map(Number);
            let body;
            try { body = await geomolgLive.query(slug, { ids, bbox: bb.length === 4 && bb.every(Number.isFinite) ? bb : null, poly, limit: num(req.query.limit, 0) }); }
            catch (e) { res.set('Access-Control-Allow-Origin', '*'); return bad(res, e.code >= 400 && e.code < 600 ? e.code : 502, String(e.message || e)); }
            if (body == null && !lr.rows.length) return bad(res, 404, 'الطبقة غير موجودة');
            if (body != null) {
            res.set('Access-Control-Allow-Origin', '*'); res.set('Cache-Control', 'public, max-age=900');
            return res.type('application/json').send(body); }
        }
        const layerId = lr.rows[0].id;

        const vals = [layerId];
        const where = [`f.layer_id = $1`];
        let clippedBy = null;

        // القصّ داخل منطقة — إمّا بمعرّفٍ مباشر أو ببحثٍ بالاسم
        let areaIds = idList(req.query.in);
        if (!areaIds.length && (req.query.gov || req.query.place)) {
            const gv = req.query.gov ? await govPlace(govs.fromName(req.query.gov)) : await govByName(req.query.place.toString().slice(0, 120), isGov);
            if (gv) { areaIds = idList(gv.id); clippedBy = gv.name; }
            else if (req.query.gov) return bad(res, 404, `لا محافظةَ باسم «${req.query.gov}»`);
        }
        if (!areaIds.length && req.query.place) {
            const p = await pool.query(
                `SELECT f.id, f.name FROM geo_features f JOIN geo_layers l ON l.id = f.layer_id
                 WHERE l.is_boundary = TRUE AND f.name % $1
                 ORDER BY similarity(f.name, $1) DESC, ST_Area(f.geom) ASC LIMIT 1`,
                [req.query.place.toString().slice(0, 120)]);
            if (!p.rows.length) return bad(res, 404, `لم أجد منطقةً باسم «${req.query.place}»`);
            areaIds = [p.rows[0].id]; clippedBy = p.rows[0].name;
        }
        let areaParam = 0, zoneParam = 0;
        const zone = parseZone(req.query.zone);
        /* الحدُّ من الطبقة المطلوبة نفسها («حدود محافظة نابلس») ⇒ المعلمُ ذاته كما هو، بلا جيرانٍ يلامسونه */
        let selfArea = false;
        if (areaIds.length && !zone) {
            const own = await pool.query(`SELECT f.id, f.name, f.layer_id, l.slug FROM geo_features f JOIN geo_layers l ON l.id = f.layer_id WHERE f.id = ANY($1::bigint[])`, [areaIds]);
            if (!own.rows.length) return bad(res, 404, 'منطقةُ القصّ غير موجودة');
            if (!clippedBy) clippedBy = own.rows.map((x) => (govs.canon(x.slug) === govs.GOV_SLUG && govs.AR_OF[x.name] ? `محافظة ${govs.AR_OF[x.name]}` : x.name)).join('، ');
            if (own.rows.every((x) => x.layer_id === layerId)) { selfArea = true; vals.push(areaIds); where.push(`f.id = ANY($${vals.length}::bigint[])`); }
            else if (isGov && own.rows.every((x) => govs.canon(x.slug) === govs.GOV_SLUG)) { selfArea = true; vals.push(own.rows.map((x) => x.name)); where.push(`f.name = ANY($${vals.length}::text[])`); }
        }
        if (areaIds.length && !selfArea) {
            vals.push(areaIds); areaParam = vals.length;
            if (zone) { vals.push(ZONES[zone]); zoneParam = vals.length; }
            // ST_Intersects على الفهرس: الهندستان في 4326 فلا تحويل داخل الشرط
            where.push(`ST_Intersects(f.geom, ${areaSql(areaParam, zoneParam)})`);
            if (!clippedBy) {
                const nm = await pool.query('SELECT name FROM geo_features WHERE id = $1', [areaIds[0]]);
                clippedBy = nm.rows[0]?.name || null;
            }
        }

        /* &area=<اسم> — مساواةٌ على الفهرس، لا تقاطعٌ هندسيّ. يحتاج فهرسةً
           مسبقة؛ وإن لم تُفهرَس الطبقةُ بعد فالنتيجةُ فارغةٌ لا خاطئة، لذا
           نُخبر الطالبَ صراحةً بدل أن نُرجع صفراً صامتاً. */
        if (req.query.area) {
            const a = req.query.area.toString().slice(0, 160).trim();
            const ix = await pool.query('SELECT area_layer FROM geo_layers WHERE id = $1', [layerId]);
            if (!ix.rows[0] || !ix.rows[0].area_layer) {
                return bad(res, 409, 'هذه الطبقة غير مفهرسةٍ بالمناطق بعد — افهرسها من «الإعدادات المتقدّمة»، أو استعمل place= للقصّ الهندسيّ.');
            }
            vals.push(a);
            where.push(`f.area_name = $${vals.length}`);
            clippedBy = a;
        }

        if (req.query.bbox) {
            const b = req.query.bbox.toString().split(',').map(Number);
            if (b.length === 4 && b.every(Number.isFinite)) {
                vals.push(b[0], b[1], b[2], b[3]);
                where.push(`f.geom && ST_MakeEnvelope($${vals.length - 3},$${vals.length - 2},$${vals.length - 1},$${vals.length},4326)`);
            }
        }

        if (poly) { vals.push(JSON.stringify({ type: 'Polygon', coordinates: [poly] })); where.push(`ST_Intersects(f.geom, ${geomolgLive.polySql(vals.length)})`); }

        // فلتر الخصائص: JSON فقط — محصّنٌ من الحقن ويستفيد من فهرس GIN
        if (req.query.filter) {
            let obj = null;
            try { obj = JSON.parse(req.query.filter.toString()); } catch { return bad(res, 400, 'filter ليس JSON صالحاً'); }
            if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
                /* المحافظاتُ مخزّنةٌ بالإنجليزيّة: «نابلس» و«محافظة نابلس» و Nablus سواء */
                if (isGov) for (const k of Object.keys(obj)) if (/^(name|name_ar|_name|governorate)/i.test(k)) { const g = govs.fromName(obj[k])[0]; delete obj[k]; if (g) obj.Name = g.en; else obj.Name = '—'; }
                vals.push(JSON.stringify(obj));
                where.push(`f.props @> $${vals.length}::jsonb`);
            }
        }

        const limit = Math.min(num(req.query.limit, 2000), 20000);
        vals.push(limit);

        /* «داخل المنطقة» يعني داخلها فعلاً: ST_Intersects وحده يُرجع كلَّ معلمٍ يلامس الحدّ كاملاً —
           مضلّعُ «منطقة ج» الذي يغطّي نصف الضفّة، أو قطعةٌ أغلبُها في القرية المجاورة. فمع place/in
           نقصّ الهندسة بحدود المنطقة (ما كان داخلها كلّه يبقى كما هو بلا كلفة)، ونُسقط الشظايا:
           مضلّعٌ لا يقع داخل المنطقة منه إلّا < 2% وأقلّ من 2000 م² ليس من المنطقة. &clip=0 يعيد السلوك القديم. */
        const clip = areaIds.length > 0 && !selfArea && (!!zoneParam || String(req.query.clip ?? '1') !== '0');
        let geomSql = `CASE WHEN f.geom IS NULL OR ST_IsEmpty(f.geom) THEN NULL ELSE ST_AsGeoJSON(f.geom)::json END`;
        let fromSql = `geo_features f`;
        if (clip) {
            const ap = areaParam;   // رقم بارامتر المنطقة
            fromSql = `geo_features f CROSS JOIN LATERAL (SELECT ${areaSql(ap, zoneParam)} AS ag) a
                       CROSS JOIN LATERAL (SELECT CASE WHEN ST_CoveredBy(f.geom, a.ag) OR ST_Dimension(f.geom) = 0
                                                  THEN f.geom ELSE ST_CollectionExtract(ST_MakeValid(ST_Intersection(f.geom, a.ag)),
                                                       CASE WHEN ST_Dimension(f.geom) = 2 THEN 3 ELSE 2 END) END AS cg) c`;
            where.push(`NOT ST_IsEmpty(c.cg)`);
            where.push(`(ST_Dimension(f.geom) < 2 OR ST_CoveredBy(f.geom, a.ag)
                         OR ST_Area(c.cg::geography) >= LEAST(2000, 0.02 * ST_Area(f.geom::geography)))`);
            geomSql = `ST_AsGeoJSON(c.cg, 7)::json`;
        }

        const t0 = Date.now();
        const r = await pool.query(
            `SELECT f.id, f.name, f.props, ${geomSql} AS geometry
             FROM ${fromSql} WHERE ${where.join(' AND ')} LIMIT $${vals.length}`, vals);

        res.set('Access-Control-Allow-Origin', '*');
        return res.json({
            ok: true,
            type: 'FeatureCollection',
            layer: slug,
            clipped_by: clippedBy ? (zone ? `${clippedBy} ∩ ${ZONES[zone]}` : clippedBy) : null,
            count: r.rows.length,
            truncated: r.rows.length >= limit,
            elapsed_ms: Date.now() - t0,
            features: r.rows.map((x) => ({
                type: 'Feature', id: x.id,
                properties: { ...(x.props || {}), _name: x.name, ...(isGov && govs.AR_OF[x.name] ? { Name_AR: govs.AR_OF[x.name] } : {}) },
                geometry: x.geometry,
            })),
        });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

/* GET /api/data/area?place=اسم | in=معرّف [&zone=A|B|C]
   هندسةُ منطقة الدراسة نفسها: حدودُ البلدة الرسميّة، أو تقاطعُها مع منطقة أوسلو المطلوبة.
   تستهلكها «الخريطة الثابتة» حدّاً للخريطة ومنطقةَ قصٍّ لكلّ الطبقات. */
router.get('/area', async (req, res) => {
    try {
        await ensureSchema();
        res.set('Access-Control-Allow-Origin', '*');
        let ids = idList(req.query.in), gvName = null;
        if (!ids.length && req.query.place) {
            const gv = await govByName(req.query.place.toString().slice(0, 120));
            if (gv) { ids = idList(gv.id); gvName = gv.name; }
        }
        if (!ids.length && req.query.place) {
            const p = await pool.query(
                `SELECT f.id FROM geo_features f JOIN geo_layers l ON l.id = f.layer_id
                 WHERE l.is_boundary = TRUE AND f.name % $1
                 ORDER BY similarity(f.name, $1) DESC, ST_Area(f.geom) ASC LIMIT 1`,
                [req.query.place.toString().slice(0, 120)]);
            ids = p.rows[0] ? [p.rows[0].id] : [];
        }
        if (!ids.length) return bad(res, 404, 'لم أجد المنطقة');
        const zone = parseZone(req.query.zone);
        const vals = zone ? [ids, ZONES[zone]] : [ids];
        const r = await pool.query(
            `WITH g AS (SELECT ${areaSql(1, zone ? 2 : 0)} AS geom)
             SELECT f.name, l.slug AS layer,
                    CASE WHEN g.geom IS NULL OR ST_IsEmpty(g.geom) THEN NULL ELSE ST_AsGeoJSON(g.geom, 7)::json END AS geometry,
                    CASE WHEN g.geom IS NULL OR ST_IsEmpty(g.geom) THEN NULL ELSE ARRAY[ST_XMin(g.geom), ST_YMin(g.geom), ST_XMax(g.geom), ST_YMax(g.geom)] END AS bbox,
                    CASE WHEN g.geom IS NULL OR ST_IsEmpty(g.geom) THEN 0 ELSE round((ST_Area(g.geom::geography) / 1e6)::numeric, 3) END AS area_km2
             FROM g, geo_features f JOIN geo_layers l ON l.id = f.layer_id WHERE f.id = ANY($1::bigint[]) LIMIT 20`, vals);
        const x = r.rows[0];
        if (!x) return bad(res, 404, 'لم أجد المنطقة');
        if (!x.geometry) return bad(res, 404, zone ? `لا توجد «${ZONES[zone]}» داخل ${x.name}` : 'المنطقة بلا هندسة');
        if (!gvName && govs.canon(x.layer) === govs.GOV_SLUG) gvName = r.rows.length >= 11 ? 'الضفة الغربية' : govs.label(r.rows.map((y) => govs.GOVS.find((g) => g.en === y.name)).filter(Boolean));
        return res.json({ ok: true, id: ids.join(','), name: gvName || x.name, layer: x.layer, zone, zoneName: zone ? ZONES[zone] : null,
            area_km2: Number(x.area_km2), bbox: x.bbox.map(Number), geometry: x.geometry });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

/* ===================== ٤) بلاطات متّجهة (MVT) =====================
   للعرض السلس لملايين المعالم. بوّابة minzoom تمنع البلاطة الكارثيّة
   عند التكبير المنخفض (قِيست: 14.9 ثانية و12MB عند z8 لنصف مليون مضلّع). */
router.get('/tiles/:slug/:z/:x/:y.mvt', async (req, res) => {
    try {
        await ensureSchema();
        const z = num(req.params.z, -1), x = num(req.params.x, -1), y = num(req.params.y, -1);
        if (z < 0 || z > 22 || x < 0 || y < 0) return bad(res, 400, 'إحداثيّات بلاطةٍ غير صالحة');

        const lr = await pool.query('SELECT id, minzoom FROM geo_layers WHERE slug = $1', [govs.canon(req.params.slug)]);
        if (!lr.rows.length) return bad(res, 404, 'الطبقة غير موجودة');
        const { id: layerId, minzoom } = lr.rows[0];

        res.set('Access-Control-Allow-Origin', '*');
        res.set('Content-Type', 'application/vnd.mapbox-vector-tile');
        // أقلّ من minzoom → بلاطةٌ فارغة بدل إرهاق القاعدة
        if (z < (minzoom ?? 10)) { res.set('Cache-Control', 'public, max-age=86400'); return res.send(Buffer.alloc(0)); }

        const r = await pool.query(
            `WITH b AS (SELECT ST_TileEnvelope($1,$2,$3) AS env)
             SELECT ST_AsMVT(t, 'data', 4096, 'geom') AS mvt FROM (
               SELECT f.id, f.name, f.props,
                      ST_AsMVTGeom(ST_Transform(f.geom, 3857), b.env, 4096, 64, true) AS geom
               FROM geo_features f, b
               WHERE f.layer_id = $4 AND f.geom && ST_Transform(b.env, 4326)
             ) t WHERE t.geom IS NOT NULL`, [z, x, y, layerId]);

        res.set('Cache-Control', 'public, max-age=3600, s-maxage=86400');
        return res.send(r.rows[0]?.mvt || Buffer.alloc(0));
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

/* ===================== ٥) الإدارة: إنشاء وتعبئة الطبقات =====================
   الترحيل من GeoMOLG وغيره يمرّ من هنا — للأدمن وحده. */

// POST /api/data/layers   { slug, name_ar, ..., is_boundary, name_field, license, source }
router.post('/layers', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensureSchema();
        const b = req.body || {};
        const slug = String(b.slug || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
        if (!slug) return bad(res, 400, 'slug مطلوب (أحرفٌ لاتينيّةٌ وأرقام)');
        if (!b.name_ar) return bad(res, 400, 'name_ar مطلوب');

        const r = await pool.query(
            `INSERT INTO geo_layers (slug, name_ar, name_en, description, category, keywords,
                                     geometry_type, fields, source, license, is_boundary, name_field, minzoom)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11,$12,$13)
             ON CONFLICT (slug) DO UPDATE SET
               name_ar=EXCLUDED.name_ar, name_en=EXCLUDED.name_en, description=EXCLUDED.description,
               category=EXCLUDED.category, keywords=EXCLUDED.keywords, geometry_type=EXCLUDED.geometry_type,
               fields=EXCLUDED.fields, source=EXCLUDED.source, license=EXCLUDED.license,
               is_boundary=EXCLUDED.is_boundary, name_field=EXCLUDED.name_field,
               minzoom=EXCLUDED.minzoom, updated_at=now()
             RETURNING slug, name_ar, is_boundary`,
            [slug, b.name_ar, b.name_en || null, b.description || null, b.category || null,
             Array.isArray(b.keywords) ? b.keywords : [], b.geometry_type || null,
             JSON.stringify(b.fields || []), JSON.stringify(b.source || {}), b.license || null,
             !!b.is_boundary, b.name_field || null, num(b.minzoom, 10)]);

        return res.json({ ok: true, layer: r.rows[0] });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

// POST /api/data/layers/:slug/features  { features: [GeoJSON Feature], replace?:bool }
// إدراجٌ دفعيّ بمعاملةٍ واحدة — الترحيل يستدعيه على دفعاتٍ متتابعة.
router.post('/layers/:slug/features', authenticateToken, isAdmin, async (req, res) => {
    await ensureSchema();                      // قبل الحجز: يستعمل البِركة بنفسه
    const client = await pool.connect();
    try {
        const lr = await client.query('SELECT id, name_field FROM geo_layers WHERE slug = $1', [req.params.slug]);
        if (!lr.rows.length) return bad(res, 404, 'الطبقة غير موجودة');
        const { id: layerId, name_field } = lr.rows[0];

        const feats = Array.isArray(req.body?.features) ? req.body.features : null;
        if (!feats || !feats.length) return bad(res, 400, 'أرسِل features (مصفوفة GeoJSON)');
        if (feats.length > 20000) return bad(res, 413, 'الدفعة كبيرة — أرسِل 20000 معلمٍ كحدٍّ أقصى');

        await client.query('BEGIN');
        if (req.body.replace) await client.query('DELETE FROM geo_features WHERE layer_id = $1', [layerId]);

        let n = 0, skipped = 0;
        for (const f of feats) {
            if (!f || !f.geometry) { skipped++; continue; }
            const props = f.properties || {};
            const nm = name_field ? (props[name_field] != null ? String(props[name_field]) : null) : null;
            try {
                await client.query(
                    `INSERT INTO geo_features (layer_id, name, props, geom)
                     VALUES ($1, $2, $3::jsonb, ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON($4), 4326)))`,
                    [layerId, nm, JSON.stringify(props), JSON.stringify(f.geometry)]);
                n++;
            } catch { skipped++; }
        }

        // تحديث إحصاءات الطبقة من الواقع لا من الادّعاء
        await client.query(
            `UPDATE geo_layers SET
               feature_count = (SELECT count(*) FROM geo_features WHERE layer_id = $1),
               extent = (SELECT ST_AsGeoJSON(ST_Envelope(ST_Extent(geom)))::jsonb FROM geo_features WHERE layer_id = $1),
               geometry_type = COALESCE(geometry_type,
                 (SELECT replace(GeometryType(geom), 'MULTI', '') FROM geo_features WHERE layer_id = $1 LIMIT 1)),
               updated_at = now()
             WHERE id = $1`, [layerId]);
        await client.query('COMMIT');

        const c = await client.query('SELECT feature_count FROM geo_layers WHERE id = $1', [layerId]);
        return res.json({ ok: true, inserted: n, skipped, total: c.rows[0].feature_count });
    } catch (e) {
        try { await client.query('ROLLBACK'); } catch { /* */ }
        return bad(res, 500, String(e.message || e));
    } finally { client.release(); }
});

/* PATCH /api/data/layers/:slug — تصحيحُ وصف طبقةٍ مرحَّلةٍ بلا إعادة سحب.
   الأهمّ: تغييرُ name_field يُعيد اشتقاق عمود name لكلّ المعالم فوراً بأمرٍ
   واحد — وهذا ما يُصلح البحث المكانيّ حين يُختار الحقل الخطأ عند الترحيل
   (مثل LayerName_Arabic الذي يحمل القيمة نفسها لكلّ الصفوف). */
router.patch('/layers/:slug', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensureSchema();
        const lr = await pool.query('SELECT id, fields FROM geo_layers WHERE slug = $1', [req.params.slug]);
        if (!lr.rows.length) return bad(res, 404, 'الطبقة غير موجودة');
        const { id, fields } = lr.rows[0];
        const b = req.body || {};

        const sets = [], vals = [];
        const put = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
        if (b.name_ar !== undefined) put('name_ar', b.name_ar);
        if (b.category !== undefined) put('category', b.category || null);
        if (b.license !== undefined) put('license', b.license || null);
        if (b.is_boundary !== undefined) put('is_boundary', !!b.is_boundary);
        if (b.minzoom !== undefined) put('minzoom', num(b.minzoom, 10));
        if (Array.isArray(b.keywords)) put('keywords', b.keywords);

        let renamed = 0;
        if (b.name_field !== undefined) {
            const nf = b.name_field || null;
            // نقبل أسماء الحقول المعروفة فقط — لا نبني SQL من مدخلٍ حرّ
            if (nf && !(fields || []).some((f) => f.name === nf)) return bad(res, 400, 'حقلٌ غير موجود في هذه الطبقة');
            put('name_field', nf);
            const up = nf
                ? await pool.query('UPDATE geo_features SET name = props->>$2 WHERE layer_id = $1', [id, nf])
                : await pool.query('UPDATE geo_features SET name = NULL WHERE layer_id = $1', [id]);
            renamed = up.rowCount || 0;
        }

        if (!sets.length) return bad(res, 400, 'لا تغييرات');
        vals.push(id);
        const r = await pool.query(
            `UPDATE geo_layers SET ${sets.join(', ')}, updated_at = now() WHERE id = $${vals.length}
             RETURNING slug, name_ar, category, is_boundary, name_field, minzoom, feature_count`, vals);
        return res.json({ ok: true, layer: r.rows[0], renamed });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

/* GET /api/data/layers/:slug/field-stats — تمييزُ الحقول الصالحة للاسم:
   حقلٌ قيمتُه واحدةٌ لكلّ الصفوف لا يصلح، وحقلٌ قيمُه فريدةٌ غالباً يصلح. */
router.get('/layers/:slug/field-stats', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensureSchema();
        const lr = await pool.query('SELECT id, fields, feature_count FROM geo_layers WHERE slug = $1', [req.params.slug]);
        if (!lr.rows.length) return bad(res, 404, 'الطبقة غير موجودة');
        const { id, fields, feature_count } = lr.rows[0];
        const out = [];
        for (const f of (fields || []).filter((x) => /string|text/i.test(x.type || '')).slice(0, 40)) {
            try {
                const r = await pool.query(
                    `SELECT count(DISTINCT props->>$2)::int d, count(*)::int n FROM geo_features WHERE layer_id = $1`,
                    [id, f.name]);
                const { d, n } = r.rows[0];
                out.push({ name: f.name, distinct: d, total: n, ratio: n ? +(d / n).toFixed(3) : 0 });
            } catch { /* */ }
        }
        out.sort((a, b2) => b2.distinct - a.distinct);
        return res.json({ ok: true, total: feature_count, fields: out });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

// DELETE /api/data/layers/:slug
/* ===================== الفهرسةُ المكانيّة بالمناطق =====================
   أيُّ طبقةٍ (قطعُ أراضٍ، مدارس، آبار…) تُنسَب معالمُها إلى طبقةِ حدودٍ
   (محافظات، بلديّات، قرى) مرّةً واحدة. بعدها:
     /query?layer=parcels&area=رام الله      ← مساواةٌ على فهرس
     /layers/parcels/areas                   ← التوزيعُ بالأعداد
   نستعمل ST_PointOnSurface لا ST_Centroid: مركزُ المضلّع المقعّر قد يقع
   خارجه فيُنسَب للجار الخطأ، ونقطةُ السطح مضمونةٌ داخله. */

/* توزيعُ المعالم على المناطق */
router.get('/layers/:slug/areas', async (req, res) => {
    try {
        await ensureSchema();
        const lr = await pool.query('SELECT id, name_ar, area_layer, area_indexed_at FROM geo_layers WHERE slug = $1', [req.params.slug]);
        if (!lr.rows.length) return bad(res, 404, 'الطبقة غير موجودة');
        const L = lr.rows[0];
        res.set('Access-Control-Allow-Origin', '*');
        if (!L.area_layer) return res.json({ ok: true, indexed: false, areas: [] });
        const r = await pool.query(
            `SELECT area_name AS name, COUNT(*)::int AS count FROM geo_features
             WHERE layer_id = $1 AND area_name IS NOT NULL
             GROUP BY area_name ORDER BY count DESC`, [L.id]);
        const un = await pool.query(
            'SELECT COUNT(*)::int AS c FROM geo_features WHERE layer_id = $1 AND area_name IS NULL', [L.id]);
        return res.json({ ok: true, indexed: true, area_layer: L.area_layer,
            indexed_at: L.area_indexed_at, unassigned: un.rows[0].c, areas: r.rows });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

/* تشغيلُ الفهرسة — الأدمن وحده */
router.post('/layers/:slug/index-areas', authenticateToken, isAdmin, async (req, res) => {
    await ensureSchema();                      // قبل الحجز: يستعمل البِركة بنفسه
    const client = await pool.connect();
    try {
        const boundary = (req.body && req.body.boundary || '').toString().trim();
        if (!boundary) return bad(res, 400, 'حدّد طبقةَ الحدود (boundary)');

        const lr = await client.query('SELECT id, name_ar FROM geo_layers WHERE slug = $1', [req.params.slug]);
        if (!lr.rows.length) return bad(res, 404, 'الطبقة غير موجودة');
        const br = await client.query('SELECT id, name_ar, is_boundary FROM geo_layers WHERE slug = $1', [boundary]);
        if (!br.rows.length) return bad(res, 404, 'طبقةُ الحدود غير موجودة');
        if (lr.rows[0].id === br.rows[0].id) return bad(res, 400, 'لا تُفهرَس الطبقةُ بنفسها');
        if (!br.rows[0].is_boundary) return bad(res, 400, `«${br.rows[0].name_ar}» ليست مُعلَّمةً كطبقةِ حدود`);

        const bn = await client.query(
            'SELECT COUNT(*)::int AS c FROM geo_features WHERE layer_id = $1 AND name IS NOT NULL', [br.rows[0].id]);
        if (!bn.rows[0].c) return bad(res, 400, 'طبقةُ الحدود بلا أسماء — صحّح «حقل الاسم» أوّلاً');

        const t0 = Date.now();
        await client.query('BEGIN');
        /* تصفيرٌ أوّلاً: إعادةُ الفهرسة بطبقةِ حدودٍ أخرى يجب ألّا تُبقي
           نسبةً قديمةً لمعلمٍ لم يعد يقع في أيّ منطقة. */
        await client.query('UPDATE geo_features SET area_id = NULL, area_name = NULL WHERE layer_id = $1 AND area_id IS NOT NULL', [lr.rows[0].id]);
        /* نقطةُ السطح مرّةً واحدةً في CTE، ثمّ تقاطعٌ على فهرس GiST */
        const up = await client.query(
            `WITH rep AS (
                 SELECT id, ST_PointOnSurface(geom) AS p FROM geo_features WHERE layer_id = $1
             ), hit AS (
                 SELECT DISTINCT ON (r.id) r.id, b.id AS bid, b.name AS bname
                 FROM rep r JOIN geo_features b
                   ON b.layer_id = $2 AND b.geom && r.p AND ST_Intersects(b.geom, r.p)
                 ORDER BY r.id, ST_Area(b.geom) ASC
             )
             UPDATE geo_features f SET area_id = h.bid, area_name = h.bname
             FROM hit h WHERE f.id = h.id`,
            [lr.rows[0].id, br.rows[0].id]);

        await client.query(
            'UPDATE geo_layers SET area_layer = $1, area_indexed_at = now(), updated_at = now() WHERE id = $2',
            [boundary, lr.rows[0].id]);
        await client.query('COMMIT');

        const dist = await client.query(
            `SELECT area_name AS name, COUNT(*)::int AS count FROM geo_features
             WHERE layer_id = $1 AND area_name IS NOT NULL
             GROUP BY area_name ORDER BY count DESC LIMIT 40`, [lr.rows[0].id]);
        const un = await client.query(
            'SELECT COUNT(*)::int AS c FROM geo_features WHERE layer_id = $1 AND area_name IS NULL', [lr.rows[0].id]);

        return res.json({ ok: true, matched: up.rowCount, unassigned: un.rows[0].c,
            areas: dist.rows, area_layer: boundary, elapsed_ms: Date.now() - t0 });
    } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        return bad(res, 500, String(e.message || e));
    } finally { client.release(); }
});

router.delete('/layers/:slug', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensureSchema();
        const r = await pool.query('DELETE FROM geo_layers WHERE slug = $1 RETURNING slug', [req.params.slug]);
        if (!r.rows.length) return bad(res, 404, 'الطبقة غير موجودة');
        return res.json({ ok: true, deleted: r.rows[0].slug });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

/* ===================== ٥ب) الاسترجاع الذكيّ لنموذج الذكاء =====================
   نقطةٌ واحدة يستدعيها المحرّك قبل التوليد: يُرسل نصّ طلب المستخدم، فتُعيد
   سياقاً مضغوطاً — أيُّ طبقاتٍ تناسبه، وأيُّ منطقةٍ ذُكرت فيه — بلا أيّ
   بيانات. فيبني النموذج تطبيقاً يجلب الحقيقيَّ بنفسه، ولا نُحمّله توكِنزاً.
   ============================================================================ */

// كلماتٌ شائعةٌ لا تدلّ على مكانٍ ولا موضوع — تُستبعَد قبل المطابقة
const STOP = new Set(['أريد','اريد','ابن','ابنِ','بناء','تطبيق','موقع','خريطة','خارطة','صفحة','نظام','لوحة',
    'عرض','يعرض','يُظهر','اظهر','مع','في','على','من','الى','إلى','عن','كل','جميع','التي','الذي','هذه','هذا',
    'يكون','يمكن','أن','ان','ثم','و','أو','او','بحث','فلترة','تحليل','إحصاءات','احصاءات','بيانات','طبقة','طبقات',
    'map','app','build','want','with','the','and','for','all','show','data','layer','layers','gis']);

const tokens = (t) => String(t || '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !STOP.has(w) && !STOP.has(w.replace(/^(ال)/, '')));

// GET /api/data/resolve?text=...&max=4
router.get('/resolve', async (req, res) => {
    try {
        await ensureSchema();
        const text = (req.query.text || '').toString().slice(0, 1200);
        if (!text.trim()) return bad(res, 400, 'أرسِل text');
        const max = Math.min(num(req.query.max, 4), 8);
        const raw = tokens(text).slice(0, 24);
        // سوابق عربيّة ملتصقة («لبيرزيت»، «والأحواض»، «بالقطع») تمنع المطابقة — نضيف الجذع بجانب الكلمة
        const words = [...new Set(raw.flatMap((w) => {
            const v = [w];
            const a = w.replace(/^(و|ف)(?=..)/, '');
            const b = a.replace(/^(ل|ب|ك)(?=...)/, '');
            const c = b.replace(/^(ال|لل)(?=...)/, '');
            for (const x of [a, b, c]) if (x.length >= 3 && x !== w && !STOP.has(x)) v.push(x);
            return v;
        }))].slice(0, 40);
        res.set('Access-Control-Allow-Origin', '*');
        if (!words.length) return res.json({ ok: true, layers: [], place: null, words: [] });

        /* ١) الطبقات: نُطابق كلمات الطلب باسم الطبقة ووصفها وكلماتها المفتاحيّة.
              نستعمل أعلى تشابهٍ لأيّ كلمةٍ بدل جمعها، فلا تطغى الطبقاتُ طويلةُ الاسم. */
        /* المطابقة بـword_similarity لا similarity: الثانية تُقسَم على طول النصّ
           كلّه، فكلمةٌ قصيرة («حدود») داخل اسمٍ طويل تحصل على درجةٍ ضئيلة.
           وword_similarity مصمّمةٌ لمطابقة كلمةٍ داخل عبارة. والاحتواء الحرفيّ
           يأخذ الدرجة الكاملة. */
        const lr = await pool.query(
            `WITH m AS (
               SELECT l.*, GREATEST(
                   CASE WHEN l.name_ar ILIKE '%' || w || '%' THEN 1.0 ELSE 0 END,
                   CASE WHEN COALESCE(l.name_en,'') ILIKE '%' || w || '%' THEN 0.95 ELSE 0 END,
                   CASE WHEN l.keywords && ARRAY[w] THEN 1.0 ELSE 0 END,
                   CASE WHEN l.category = w THEN 0.9 ELSE 0 END,
                   word_similarity(w, l.name_ar),
                   word_similarity(w, COALESCE(l.name_en,'')) * 0.9,
                   word_similarity(w, COALESCE(l.description,'')) * 0.6
                 ) AS sc
               FROM geo_layers l, unnest($1::text[]) AS w
               WHERE l.status = 'ready'
             )
             SELECT slug, name_ar, name_en, description, category, geometry_type, feature_count,
                    fields, is_boundary, name_field, minzoom, MAX(sc) AS score
             FROM m
             GROUP BY slug, name_ar, name_en, description, category, geometry_type,
                      feature_count, fields, is_boundary, name_field, minzoom
             HAVING MAX(sc) >= 0.45
             ORDER BY score DESC, feature_count DESC
             LIMIT $2`, [words, max]);

        /* ٢) المكان: نجرّب كلمات الطلب على المعالم الحدوديّة ونأخذ أقواها.
              الأصغر مساحةً يفوز عند التعادل — «بيتا» أدقّ من «نابلس». */
        const pr = await pool.query(
            `SELECT f.id, f.name, l.slug AS layer, similarity(f.name, w) AS score,
                    round(ST_Area(f.geom::geography)/1000000.0)::int AS area_km2,
                    ARRAY[ST_XMin(f.geom), ST_YMin(f.geom), ST_XMax(f.geom), ST_YMax(f.geom)] AS bbox
             FROM geo_features f
             JOIN geo_layers l ON l.id = f.layer_id, unnest($1::text[]) AS w
             WHERE l.is_boundary = TRUE AND f.name IS NOT NULL AND similarity(f.name, w) > 0.55
             ORDER BY score DESC, area_km2 ASC
             LIMIT 1`, [words]);

        /* ٣) طبقاتٌ مرافِقة: الأحواض حدودٌ رسميّةٌ لمجموعات القطع. إن اختيرت طبقة قطعٍ ولم تُختر
              أحواضُ الاستيراد نفسه، نضمّها مهما كان max — وإلّا يقرّب النموذج الأحواض بمستطيلاتٍ حول
              القطع (حدث في تطبيق بيرزيت). */
        let rows = lr.rows.slice();
        const gov = await governorateIn(text).catch(() => null);
        if (gov) pr.rows = [gov];
        /* حدودُ المحافظات من طبقتها المعتمدة وحدها */
        const hadGov = rows.some((l) => l.slug === govs.GOV_SLUG || govs.isDuplicate(l.slug));
        rows = rows.filter((l) => !govs.isDuplicate(l.slug) && l.slug !== govs.GOV_SLUG);
        if (gov || hadGov || govs.wantsAll(text)) {
            const gl = await pool.query(`SELECT slug, name_ar, name_en, description, category, geometry_type, feature_count, fields, is_boundary, name_field, minzoom, 1 AS score
                                         FROM geo_layers WHERE slug = $1 AND status = 'ready'`, [govs.GOV_SLUG]);
            if (gl.rows[0]) rows.unshift(gl.rows[0]);
        }
        if (!gov && govs.wantsAll(text)) pr.rows = [];   // «محافظات الضفة» كلّها لا مكانٌ واحد

        /* ٢٫٥) نسخُ البلدة أوّلاً: الطبقاتُ المستوردة لبلدةٍ بعينها (slug ينتهي بـ _inNNN واسمُها «… — البلدة»)
              مقصوصةٌ ومُنقّحة لها. إن ذُكرت بلدة: نستبدل كلَّ طبقةٍ عامّةٍ بنسختها لتلك البلدة إن وُجدت،
              ونُسقط نسخَ البلدات الأخرى (كانت «مباني كوبر» تُقترَح لطلبٍ عن بيرزيت). */
        const place = pr.rows[0] || null;
        if (place && place.name) {
            const norm = (x) => String(x || '').replace(/\s+/g, '');
            const pn = norm(place.name);
            const townOf = (l) => { const m = String(l.name_ar || '').match(/—\s*([^—]+)$/); return /_in\d+$/.test(l.slug) && m ? norm(m[1]) : null; };
            rows = rows.filter((l) => { const t = townOf(l); return !t || t === pn; });
            const generic = rows.filter((l) => !/_in\d+$/.test(l.slug));
            if (generic.length) {
                try {
                    const tv = await pool.query(
                        `SELECT slug, name_ar, name_en, description, category, geometry_type, feature_count,
                                fields, is_boundary, name_field, minzoom, 0.6 AS score
                         FROM geo_layers WHERE status = 'ready' AND slug ~ '_in[0-9]+$'
                           AND regexp_replace(split_part(name_ar, '—', array_length(string_to_array(name_ar, '—'), 1)), '\\s', '', 'g') = $1`, [pn]);
                    const key = (l) => String(l.name_en || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim().split(' ').slice(0, 3).join(' ');
                    for (const g of generic) {
                        if (g.is_boundary) continue;                       // طبقةُ الحدود العامّة هي مصدرُ حدّ البلدة نفسه
                        const k = key(g); if (!k) continue;
                        const v = tv.rows.find((x) => { const xk = key(x); return xk && (xk.startsWith(k) || k.startsWith(xk)); });
                        if (v && !rows.some((x) => x.slug === v.slug)) rows[rows.indexOf(g)] = v;
                        else if (v) rows.splice(rows.indexOf(g), 1);
                    }
                } catch { /* مساعدٌ لا شرط */ }
            }
        }
        const isParcels = (l) => /^parcels/i.test(l.slug) || /قطع|parcel/i.test(`${l.name_ar} ${l.name_en || ''}`)
            || (l.fields || []).some((f) => /^(BlockNumber|PARCEL_NO|ParcelNumber)$/i.test(f.name || ''));
        const suffixes = [...new Set(rows.filter(isParcels).map((l) => (String(l.slug).match(/_in\d+$/) || [''])[0]).filter(Boolean))];
        if (suffixes.length) {
            try {
                const cr = await pool.query(
                    `SELECT slug, name_ar, name_en, description, category, geometry_type, feature_count,
                            fields, is_boundary, name_field, minzoom, 0.5 AS score
                     FROM geo_layers
                     WHERE status = 'ready' AND (slug ILIKE 'blocks%' OR name_ar ~ '(أحواض|احواض|حوض)')
                       AND slug ~ ('(' || array_to_string($1::text[], '|') || ')$')
                     ORDER BY (slug ILIKE 'blocks_02_0%') DESC, feature_count DESC LIMIT 3`, [suffixes]);
                for (const r of cr.rows) if (!rows.some((x) => x.slug === r.slug)) rows.push(r);
            } catch { /* مساعدٌ لا شرط */ }
        }

        return res.json({
            ok: true,
            words,
            place: pr.rows[0] ? { ...pr.rows[0], ...(pr.rows[0].layer === govs.GOV_SLUG ? { level: 'governorate' } : {}) } : null,
            layers: rows.map((l) => ({
                slug: l.slug, name: l.name_ar, name_en: l.name_en, category: l.category,
                geometry: l.geometry_type, count: l.feature_count,
                is_boundary: l.is_boundary, name_field: l.name_field, minzoom: l.minzoom,
                // الحقول المفيدة فقط: نستبعد حقول النظام والتحرير — تُضلّل
                // النموذج وتستهلك توكِنز بلا فائدة
                fields: (l.fields || [])
                    .filter((x) => /string|text|integer|double|small/i.test(x.type || ''))
                    .filter((x) => !/^(objectid|globalid|shape|se_anno|created_|last_edited_|editor|layername|.*_image_name|ref_c_)/i.test(x.name))
                    .slice(0, 12).map((x) => x.name),
                score: Number(l.score).toFixed(2),
            })),
        });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

/* ============== ٦) Data Hub: الاكتشاف والترحيل (أدمن) ==============
   الاكتشاف خفيفٌ فيبقى هنا؛ أمّا السحب فيُنفّذه العامل المستقلّ
   (backend/dataengine/worker.js) لأنّه قد يمتدّ دقائق — ودوالّ Vercel لا تصلح له. */
const arc = require('../dataengine/arcgis');
const clipper = require('../dataengine/clip');
const jobs = require('../dataengine/migrate');

// GET /api/data/discover?url=...  — تصفّح دليل خدماتٍ أو خدمةٍ مفردة
router.get('/discover', authenticateToken, isAdmin, async (req, res) => {
    try {
        const out = await arc.discover((req.query.url || '').toString());
        return res.json({ ok: true, ...out });
    } catch (e) { return bad(res, 400, String(e.message || e)); }
});

// GET /api/data/describe?url=<serviceUrl>&layer=<id>  — حقولٌ وعددٌ قبل الترحيل
router.get('/describe', authenticateToken, isAdmin, async (req, res) => {
    try {
        const d = await arc.describeLayer((req.query.url || '').toString(), req.query.layer);
        return res.json({ ok: true, layer: d });
    } catch (e) { return bad(res, 400, String(e.message || e)); }
});

/* POST /api/data/migrate — إضافةُ مهمّةِ ترحيلٍ إلى الطابور
   { slug, serviceUrl, layerId, name_ar?, category?, name_field?, is_boundary?,
     where?, license?, minzoom?, maxFeatures? }                                   */
/* كم معلماً سيُرحَّل بهذا الفلتر — يُحدَّث حيّاً مع كلّ اختيار */
router.get('/feature-count', authenticateToken, isAdmin, async (req, res) => {
    try {
        const url = (req.query.url || '').toString().trim();
        if (!url) return bad(res, 400, 'أرسِل url');
        /* مع حدودٍ من المكتبة: العدُّ داخل المضلّع (الموسَّع قليلاً — فهو حدٌّ أعلى دقيق تقريباً) */
        let clip = null;
        if (req.query.clipLayer) {
            await ensureSchema();
            clip = await clipper.resolveClip({ layer: String(req.query.clipLayer), ids: String(req.query.clipIds || '').split(',') });
        }
        const count = await arc.countWhere(url, (req.query.where || '1=1').toString(), clip && clip.esri);
        return res.json({ ok: true, count, clipped: !!clip, approx: !!clip });
    } catch (e) { return bad(res, 502, String(e.message || e)); }
});

/* معالمُ طبقةٍ من المكتبة بأسمائها — ليختار الأدمن منها حدودَ القصّ (محافظة/بلديّة…) */
router.get('/layers/:slug/names', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensureSchema();
        const lr = await pool.query('SELECT id, name_ar, geometry_type, name_field, feature_count FROM geo_layers WHERE slug = $1', [req.params.slug]);
        if (!lr.rows.length) return bad(res, 404, 'الطبقة غير موجودة');
        const L = lr.rows[0];
        if (!/polygon/i.test(L.geometry_type || '')) return bad(res, 400, `«${L.name_ar}» ليست طبقةَ مضلّعات`);
        const r = await pool.query(
            `SELECT id, COALESCE(NULLIF(name, ''), 'معلم #' || id) AS name,
                    round((ST_Area(geom::geography) / 1e6)::numeric, 1)::float AS km2
             FROM geo_features WHERE layer_id = $1 ORDER BY name NULLS LAST, id LIMIT 3000`, [L.id]);
        return res.json({ ok: true, layer: { slug: req.params.slug, name_ar: L.name_ar, name_field: L.name_field, count: L.feature_count },
            features: r.rows.map((x) => ({ id: Number(x.id), name: x.name, km2: x.km2 })) });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

/* قيمُ حقلٍ في خدمةٍ خارجيّة — ليبني المستخدمُ الفلترَ بالاختيار لا بالكتابة */
router.get('/field-values', authenticateToken, isAdmin, async (req, res) => {
    try {
        const url = (req.query.url || '').toString().trim();
        const field = (req.query.field || '').toString().trim();
        if (!url || !field) return bad(res, 400, 'أرسِل url وfield');
        const out = await arc.fieldValues(url, field, { limit: Math.min(num(req.query.limit, 500), 2000) });
        return res.json({ ok: true, ...out });
    } catch (e) { return bad(res, 502, String(e.message || e)); }
});

/* ===================== رفعُ GeoJSON مباشرةً =====================
   لا كلَّ البيانات تأتي من ArcGIS. ملفٌّ واحدٌ يصير طبقةً في المكتبة
   بالمسار نفسِه الذي يسلكه الترحيل، فتعمل عليها الفهرسةُ والبلاطاتُ
   والاستعلامُ بلا استثناء. */
router.post('/layers/geojson', authenticateToken, isAdmin, async (req, res) => {
    await ensureSchema();                      // قبل الحجز: يستعمل البِركة بنفسه
    const client = await pool.connect();
    try {
        const b = req.body || {};
        const slug = String(b.slug || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
        if (!slug) return bad(res, 400, 'slug مطلوب');

        const gj = b.geojson;
        const feats = gj && (Array.isArray(gj.features) ? gj.features
            : (gj.type === 'Feature' ? [gj] : null));
        if (!feats || !feats.length) return bad(res, 400, 'لم أجد معالمَ في الملفّ — المتوقّع FeatureCollection');

        const withGeom = feats.filter((f) => f && f.geometry && f.geometry.type);
        if (!withGeom.length) return bad(res, 400, 'كلُّ المعالم بلا هندسة');

        /* الحقول: اتّحادُ مفاتيح أوّل ألف معلمٍ — يكفي لتخمينٍ أمين */
        const keys = new Map();
        withGeom.slice(0, 1000).forEach((f) => {
            Object.entries(f.properties || {}).forEach(([k, v]) => {
                if (!keys.has(k)) keys.set(k, typeof v === 'number' ? 'Double' : 'String');
            });
        });
        const fields = [...keys.entries()].map(([name, type]) => ({ name, alias: name, type }));
        const nameField = b.name_field && keys.has(b.name_field) ? b.name_field : null;
        const gtype = withGeom[0].geometry.type.replace(/^Multi/, '');

        const exists = await client.query('SELECT id FROM geo_layers WHERE slug = $1', [slug]);
        if (exists.rows.length && !b.replace) {
            return bad(res, 409, 'طبقةٌ بهذا المعرّف موجودة — فعّل «استبدال» لتحلّ محلّها');
        }

        await client.query('BEGIN');
        const lr = await client.query(
            `INSERT INTO geo_layers (slug, name_ar, name_en, category, geometry_type, fields,
                                     source, license, is_boundary, name_field, minzoom, status)
             VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10,$11,'building')
             ON CONFLICT (slug) DO UPDATE SET
               name_ar=EXCLUDED.name_ar, category=EXCLUDED.category,
               geometry_type=EXCLUDED.geometry_type, fields=EXCLUDED.fields,
               source=EXCLUDED.source, license=EXCLUDED.license,
               is_boundary=EXCLUDED.is_boundary, name_field=EXCLUDED.name_field,
               minzoom=EXCLUDED.minzoom, status='building', updated_at=now()
             RETURNING id`,
            [slug, b.name_ar || slug, b.name_en || null, b.category || null, gtype,
             JSON.stringify(fields), JSON.stringify({ kind: 'geojson', filename: b.filename || null }),
             b.license || null, !!b.is_boundary, nameField,
             Number.isFinite(b.minzoom) ? b.minzoom : 10]);
        const layerId = lr.rows[0].id;
        await client.query('DELETE FROM geo_features WHERE layer_id = $1', [layerId]);

        let done = 0;
        for (let i = 0; i < withGeom.length; i += 1000) {
            done += await jobs.insertBatch(client, layerId, nameField, withGeom.slice(i, i + 1000));
        }

        const ext = await client.query(
            `SELECT ST_XMin(e) xmin, ST_YMin(e) ymin, ST_XMax(e) xmax, ST_YMax(e) ymax
             FROM (SELECT ST_Extent(geom) e FROM geo_features WHERE layer_id = $1) t`, [layerId]);
        await client.query(
            `UPDATE geo_layers SET feature_count = $2, extent = $3::jsonb, status = 'ready', updated_at = now()
             WHERE id = $1`,
            [layerId, done, JSON.stringify(ext.rows[0] || {})]);
        await client.query('COMMIT');

        return res.json({ ok: true, slug, inserted: done,
            skipped: feats.length - withGeom.length, fields: fields.map((f) => f.name),
            geometry_type: gtype, name_field: nameField });
    } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        return bad(res, 500, String(e.message || e));
    } finally { client.release(); }
});

/* ===================== GeoMOLG — مصدرٌ حيّ عند البناء =====================
   GET  /api/data/geomolg/index   — كلُّ طبقات GeoMOLG المفهرسة + هل هي في المكتبة (للمحرّك)
   POST /api/data/geomolg/ensure  — { slug, place:{id,layer} } يجلب الطبقة للمكتبة إن لم تكن (خدمة المحرّك/الأدمن)
   POST /api/data/geomolg/reindex — إعادةُ زحفٍ في الخلفيّة (أدمن)
   الجلبُ والزحفُ على خادم البيانات وحده: عمليّاتٌ طويلة لا تصلح لدوالّ Vercel. */
const onDataServer = () => process.env.PALNOVAA_DATA_SERVER === '1';
const serviceOrAdmin = (req, res, next) => (req.user && (req.user.role === 'admin' || (req.user.role === 'service' && req.user.svc === 'engine')) ? next() : bad(res, 403, 'غير مسموح'));
let gmIdxCache = { at: 0, rows: null };
router.get('/geomolg/index', async (req, res) => {
    try {
        res.set('Access-Control-Allow-Origin', '*');
        if (!onDataServer()) return bad(res, 404, 'متاحٌ على خادم البيانات فقط');
        if (!gmIdxCache.rows || Date.now() - gmIdxCache.at > 5 * 60e3) gmIdxCache = { at: Date.now(), rows: await require('../dataengine/geomolg').listIndex() };
        res.set('Cache-Control', 'public, max-age=300');
        return res.json({ ok: true, count: gmIdxCache.rows.length, layers: gmIdxCache.rows });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});
router.post('/geomolg/ensure', authenticateToken, serviceOrAdmin, async (req, res) => {
    try {
        if (!onDataServer()) return bad(res, 404, 'متاحٌ على خادم البيانات فقط');
        const b = req.body || {};
        const out = await require('../dataengine/geomolg').ensureLayer(String(b.slug || '').slice(0, 100), b.place && typeof b.place === 'object' ? { id: String(b.place.id || ''), layer: String(b.place.layer || '') } : null);
        if (out.ok) gmIdxCache.at = 0;
        return res.json(out);
    } catch (e) { return res.json({ ok: false, reason: 'error', detail: String(e.message || e).slice(0, 200) }); }
});
router.post('/geomolg/reindex', authenticateToken, isAdmin, async (req, res) => {
    if (!onDataServer()) return bad(res, 404, 'متاحٌ على خادم البيانات فقط');
    require('../dataengine/geomolg').buildIndex({ log: console.log }).then(() => { gmIdxCache.at = 0; }).catch((e) => console.warn('geomolg reindex', e.message));
    return res.json({ ok: true, note: 'بدأ الزحف في الخلفيّة (دقائق)' });
});

router.post('/migrate', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensureSchema();
        await jobs.ensureJobs();
        const b = req.body || {};
        const slug = String(b.slug || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
        if (!slug) return bad(res, 400, 'slug مطلوب');
        if (!b.serviceUrl || b.layerId == null) return bad(res, 400, 'serviceUrl و layerId مطلوبان');

        const dup = await pool.query(`SELECT id FROM geo_jobs WHERE layer_slug=$1 AND status IN ('queued','running')`, [slug]);
        if (dup.rows.length) return bad(res, 409, 'توجد مهمّةٌ جاريةٌ لهذه الطبقة');

        const source = {
            kind: 'arcgis', serviceUrl: String(b.serviceUrl), layerId: b.layerId,
            where: b.where || '1=1', name_ar: b.name_ar || null, category: b.category || null,
            name_field: b.name_field || null, is_boundary: !!b.is_boundary,
            license: b.license || null, minzoom: Number.isFinite(b.minzoom) ? b.minzoom : 10,
            maxFeatures: Number.isFinite(b.maxFeatures) ? b.maxFeatures : undefined,
            outFields: Array.isArray(b.outFields) && b.outFields.length ? b.outFields.slice(0, 80) : null,
        };
        /* قصٌّ بحدودٍ من المكتبة: نتحقّق الآن (طبقةٌ مضلّعة ومعالمُ موجودة) كي لا يفشل العاملُ لاحقاً */
        if (b.clip && b.clip.layer) {
            const c = await clipper.resolveClip(b.clip);
            source.clip = { layer: c.layerSlug, ids: c.ids, names: c.names, cut: b.clip.cut !== false };
        }
        const r = await pool.query(
            `INSERT INTO geo_jobs (layer_slug, source, created_by) VALUES ($1,$2::jsonb,$3)
             RETURNING id, layer_slug, status, created_at`,
            [slug, JSON.stringify(source), req.user?.id || null]);
        return res.json({ ok: true, job: r.rows[0], note: 'أُضيفت للطابور — يلتقطها العامل' });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

// GET /api/data/jobs  — حالةُ المهامّ لعرض التقدّم
router.get('/jobs', authenticateToken, isAdmin, async (req, res) => {
    try {
        await jobs.ensureJobs();
        const r = await pool.query(
            `SELECT id, layer_slug, status, total, done, message, created_at, started_at, finished_at,
                    source->>'serviceUrl' AS service_url, source->>'layerId' AS layer_id
             FROM geo_jobs ORDER BY id DESC LIMIT 50`);
        return res.json({ ok: true, jobs: r.rows });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

// POST /api/data/jobs/:id/cancel  — العامل يفحص الحالة بين الدفعات فيتوقّف
router.post('/jobs/:id/cancel', authenticateToken, isAdmin, async (req, res) => {
    try {
        await jobs.ensureJobs();
        const r = await pool.query(
            `UPDATE geo_jobs SET status='canceled', finished_at=now(), message='أُلغيت يدويّاً'
             WHERE id=$1 AND status IN ('queued','running') RETURNING id, status`, [req.params.id]);
        if (!r.rows.length) return bad(res, 404, 'لا توجد مهمّةٌ قابلةٌ للإلغاء بهذا الرقم');
        return res.json({ ok: true, job: r.rows[0] });
    } catch (e) { return bad(res, 500, String(e.message || e)); }
});

module.exports = router;
