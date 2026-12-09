const pool = require('../config/database');
const { uploadToCloud, uploadToSupabase } = require('../utils/storage');
const { expandQuery, sqlNormalize } = require('../utils/searchTerms');
const vocab = require('../services/placeVocab');

/* ============================================================================
   أماكنُ الخريطة كـGeoJSON — للمحرّك وللتطبيقات المولَّدة
   ----------------------------------------------------------------------------
   شكلُ الجواب مطابقٌ عمداً لمكتبة البيانات ({ ok, count, features }) حتّى لا
   يتعلّم النموذجُ واجهةً ثانية. عامّةٌ بلا توكِن، وتحترم is_hidden كما يفعل
   /map/all، فلا تُكشَف أماكنُ لم تكن مكشوفةً أصلاً.
   ============================================================================ */
const PLACES_SQL = `
    SELECT id, name, category, profile_picture AS image, latitude, longitude, 'shop' AS kind
      FROM shops
     WHERE is_hidden = FALSE AND latitude IS NOT NULL AND longitude IS NOT NULL
    UNION ALL
    SELECT id, name, category, icon AS image, latitude, longitude, 'facility' AS kind
      FROM university_facilities
     WHERE latitude IS NOT NULL AND longitude IS NOT NULL`;

const PLACES_SQL_FALLBACK = `
    SELECT id, name, category, profile_picture AS image, latitude, longitude, 'shop' AS kind
      FROM shops
     WHERE is_hidden = FALSE AND latitude IS NOT NULL AND longitude IS NOT NULL`;

// GET /api/shops/geojson?category=وزارة,بلدية | &concept=government | &q=…&bbox=…&limit=
/* حدُّ منطقةٍ من مكتبة البيانات (يُحفظ ساعة) — لقصّ الأماكن به */
const areaCache = new Map();
async function areaOf(id) {
    if (!/^\d{1,12}$/.test(id)) return null;
    const c = areaCache.get(id);
    if (c && Date.now() - c.at < 3600e3) return c.v;
    const base = (process.env.PALNOVAA_DATA_API || 'https://data.palnovaa.com/api').replace(/\/+$/, '');
    const r = await fetch(`${base}/data/area?in=${id}`, { signal: AbortSignal.timeout(8000) });
    const j = r.ok ? await r.json() : null, g = j && j.geometry;
    const polys = g && (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : null);
    const v = polys && Array.isArray(j.bbox) ? { bbox: j.bbox.map(Number), rings: polys } : null;
    if (areaCache.size > 300) areaCache.clear();
    if (v) areaCache.set(id, { v, at: Date.now() });
    return v;
}
const inRing = (x, y, r) => { let k = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) k = !k; return k; };
const inArea = (x, y, polys) => polys.some((p) => inRing(x, y, p[0]) && !p.slice(1).some((h) => inRing(x, y, h)));

const getPlacesGeoJSON = async (req, res) => {
    try {
        const q = String(req.query.q || '').trim();
        const limit = Math.min(5000, Math.max(1, parseInt(req.query.limit, 10) || 2000));

        const cats = new Set(
            String(req.query.category || '').split(',').map((s) => s.trim()).filter(Boolean),
        );
        // concept=government يُترجَم إلى التصنيفات الموجودة فعلاً تحته
        const conceptIds = String(req.query.concept || '').split(',').map((s) => s.trim()).filter(Boolean);
        if (conceptIds.length) {
            const all = await vocab.loadCategories(pool);
            for (const row of all) {
                if (vocab.conceptsOf(row.category).some((c) => conceptIds.includes(c.id))) cats.add(row.category);
            }
        }

        let bbox = null;
        if (req.query.bbox) {
            const p = String(req.query.bbox).split(',').map(Number);
            if (p.length === 4 && p.every(Number.isFinite)) bbox = p;   // minLon,minLat,maxLon,maxLat
        }

        /* in=<معرّف الحدّ>: داخل المضلّع الرسميّ نفسه (لا مستطيلٌ محيط يضمّ الجيران) */
        let area = null;
        if (req.query.in) {
            area = await areaOf(String(req.query.in));
            if (!area) return res.json({ ok: true, scoped: true, count: 0, features: [], note: 'منطقةٌ غير معروفة' });
            bbox = area.bbox;
        }
        const where = [];
        const args = [];
        if (cats.size) { args.push([...cats]); where.push(`p.category = ANY($${args.length})`); }
        if (q) { args.push(`%${q}%`); where.push(`p.name ILIKE $${args.length}`); }
        if (bbox) {
            args.push(bbox[0], bbox[1], bbox[2], bbox[3]);
            const n = args.length;
            where.push(`p.longitude BETWEEN $${n - 3} AND $${n - 1} AND p.latitude BETWEEN $${n - 2} AND $${n}`);
        }
        args.push(limit);

        const build = (base) => `SELECT * FROM (${base}) p`
            + (where.length ? ` WHERE ${where.join(' AND ')}` : '')
            + ` ORDER BY p.name LIMIT $${args.length}`;

        let rows;
        try { rows = (await pool.query(build(PLACES_SQL), args)).rows; }
        catch { rows = (await pool.query(build(PLACES_SQL_FALLBACK), args)).rows; }

        if (area) rows = rows.filter((r) => inArea(Number(r.longitude), Number(r.latitude), area.rings));
        return res.json({
            ok: true,
            ...(area ? { scoped: true } : {}),
            count: rows.length,
            source: 'أماكن خريطة بالنوفا (إسهامُ المستخدمين)',
            features: rows.map((r) => ({
                type: 'Feature',
                geometry: { type: 'Point', coordinates: [Number(r.longitude), Number(r.latitude)] },
                properties: {
                    id: r.id, name: r.name, category: r.category, kind: r.kind, image: r.image || null,
                },
            })),
        });
    } catch (e) {
        console.error('getPlacesGeoJSON error:', e);
        return res.status(500).json({ ok: false, reason: 'تعذّر جلبُ الأماكن' });
    }
};

// GET /api/shops/vocab — التصنيفاتُ الحيّةُ ومفاهيمُها (للتشخيص ولواجهة الأدمن)
const getPlacesVocab = async (_req, res) => {
    try {
        const cats = await vocab.loadCategories(pool);
        return res.json({
            ok: true,
            total: cats.reduce((s, r) => s + (r.count || 0), 0),
            categories: cats.map((r) => ({
                category: r.category, count: r.count,
                concepts: vocab.conceptsOf(r.category).map((c) => c.id),
            })),
            concepts: vocab.CONCEPTS.map((c) => ({ id: c.id, label: c.label })),
        });
    } catch (e) {
        return res.status(500).json({ ok: false, reason: String(e.message || e) });
    }
};

// --- 1. Search Shops ---
const searchShops = async (req, res) => {
    try {
        const { query } = req.query;
        if (!query || !query.trim()) {
            const result = await pool.query(`
                SELECT s.id, s.name, s.category, s.profile_picture, s.latitude, s.longitude, s.parent_shop_id,
                       p.name as parent_shop_name, 'shop' as type
                FROM shops s
                LEFT JOIN shops p ON s.parent_shop_id = p.id
                WHERE s.is_hidden = FALSE
                ORDER BY s.name ASC
                LIMIT 100
            `);
            return res.json({ shops: result.rows });
        }

        const searchPattern = `%${query.trim()}%`;
        const result = await pool.query(`
            SELECT s.id, s.name, s.category, s.profile_picture, s.latitude, s.longitude, s.parent_shop_id,
                   p.name as parent_shop_name, 'shop' as type
            FROM shops s
            LEFT JOIN shops p ON s.parent_shop_id = p.id
            WHERE (s.name ILIKE $1 OR s.category ILIKE $1) AND s.is_hidden = FALSE
            ORDER BY s.name ASC
            LIMIT 50
        `, [searchPattern]);

        res.json({ shops: result.rows });
    } catch (error) {
        console.error('Search shops error:', error);
        res.status(500).json({ error: 'Failed to search shops' });
    }
};

// --- 2. Follow Shop ---
const followShop = async (req, res) => {
    try {
        const userId = req.user.userId;
        const shopId = req.params.id;

        await pool.query(`
            INSERT INTO shop_followers (user_id, shop_id)
            VALUES ($1, $2)
            ON CONFLICT (user_id, shop_id) DO NOTHING
        `, [userId, shopId]);

        res.json({ message: 'Shop followed successfully' });
    } catch (error) {
        console.error('Follow shop error:', error);
        res.status(500).json({ error: 'Failed to follow shop' });
    }
};

// --- 3. Unfollow Shop ---
const unfollowShop = async (req, res) => {
    try {
        const userId = req.user.userId;
        const shopId = req.params.id;

        await pool.query(`
            DELETE FROM shop_followers 
            WHERE user_id = $1 AND shop_id = $2
        `, [userId, shopId]);

        res.json({ message: 'Shop unfollowed' });
    } catch (error) {
        console.error('Unfollow shop error:', error);
        res.status(500).json({ error: 'Failed to unfollow shop' });
    }
};

// --- 4. Get Followed Shops ---
const getFollowedShops = async (req, res) => {
    try {
        const userId = req.user.userId;

        const result = await pool.query(`
            SELECT s.*,
            (
                SELECT json_agg(json_build_object(
                    'id', u.id,
                    'username', u.username,
                    'full_name', u.full_name,
                    'latitude', u.last_latitude,
                    'longitude', u.last_longitude,
                    'profile_picture', u.profile_picture,
                    'car_type', sd.car_type,
                    'plate_number', sd.plate_number,
                    'passengers_capacity', sd.passengers_capacity
                ))
                FROM shop_drivers sd
                JOIN users u ON sd.user_id = u.id
                WHERE sd.shop_id = s.id AND sd.is_active = TRUE AND u.last_latitude IS NOT NULL
            ) as active_drivers
            FROM shops s
            JOIN shop_followers sf ON s.id = sf.shop_id
            WHERE sf.user_id = $1
            ORDER BY s.name
        `, [userId]);

        res.json({ shops: result.rows });
    } catch (error) {
        console.error('Get followed shops error:', error);
        res.status(500).json({ error: 'Failed to get followed shops' });
    }
};

// --- 5. Create Shop (Admin) ---
const createShop = async (req, res) => {
    try {
        const { name, latitude, longitude, category } = req.body;
        const result = await pool.query(`
            INSERT INTO shops (name, latitude, longitude, category)
            VALUES ($1, $2, $3, $4)
            RETURNING *
        `, [name, latitude, longitude, category]);
        res.json(result.rows[0]);
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Create fail' });
    }
};

// هل عمود خيارات المنتج (الأحجام والإضافات) موجود؟ نفحص مرة واحدة.
const SCHEMA_RECHECK_MS = 60000;

// نخزّن الوجود إلى الأبد، والغياب لدقيقة فقط: النسخة التي أقلعت قبل
// انتهاء الترحيل تلتقط العمود من تلقاء نفسها بدل أن تبقى معطّلة.
const makeColumnProbe = (table, column) => {
    let known = false;
    let checkedAt = 0;

    return async () => {
        if (known) return true;
        if (Date.now() - checkedAt < SCHEMA_RECHECK_MS) return false;
        checkedAt = Date.now();
        try {
            const result = await pool.query(`
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2
            `, [table, column]);
            known = result.rows.length > 0;
        } catch {
            known = false;
        }
        return known;
    };
};

const hasProductOptions = makeColumnProbe('shop_products', 'options');
// صورة الطبق مفرغة الخلفية، تُستخدم في معاينة الطاولة
const hasTableImage = makeColumnProbe('shop_products', 'table_image_url');

// هل عمود صورة القسم موجود؟ نفحص مرة واحدة ونخزّن النتيجة، حتى لا
// تنكسر صفحة المحل في بيئة لم يُنفَّذ فيها الترحيل بعد.
const hasCategoryImage = makeColumnProbe('shop_product_categories', 'image_url');

// --- 6. Get Shop Profile (Info + Posts + Products) ---
const getShopProfile = async (req, res) => {
    try {
        const shopId = req.params.id;
        // المسار عام (optionalAuth): الزائر بلا حساب لا يملك req.user
        const currentUserId = req.user ? (req.user.userId || req.user.id || null) : null;

        // 1. Get Shop Details
        const shopResult = await pool.query(`
            SELECT s.*, 
                   u.username as owner_name, -- Fetch owner name
                   (SELECT COUNT(*)::int FROM shop_followers WHERE shop_id = s.id) as followers_count,
                   EXISTS(SELECT 1 FROM shop_followers WHERE shop_id = s.id AND user_id = $2) as is_followed
            FROM shops s
            LEFT JOIN users u ON s.owner_id = u.id -- Join with users
            WHERE s.id = $1
        `, [shopId, currentUserId]);

        if (shopResult.rows.length === 0) {
            return res.status(404).json({ error: 'Shop not found' });
        }

        const shop = shopResult.rows[0];
        const isOwner = Boolean(currentUserId) && shop.owner_id === currentUserId;

        // 2. Get Shop Posts
        const postsResult = await pool.query(`
            SELECT p.*,
                   (SELECT COUNT(*)::int FROM likes WHERE post_id = p.id) as likes_count,
                   (SELECT COUNT(*)::int FROM comments WHERE post_id = p.id) as comments_count,
                   EXISTS(SELECT 1 FROM likes WHERE post_id = p.id AND user_id = $2) as is_liked
            FROM posts p
            WHERE p.shop_id = $1
            ORDER BY p.created_at DESC
        `, [shopId, currentUserId]);

        // 3. Get Shop Products (مع اسم القسم)
        const productsResult = await pool.query(`
            SELECT p.*, c.name AS category_name
            FROM shop_products p
            LEFT JOIN shop_product_categories c ON c.id = p.category_id
            WHERE p.shop_id = $1
            ORDER BY p.sort_order ASC, p.created_at DESC
        `, [shopId]);

        // 4. Get Product Categories
        const imageCol = (await hasCategoryImage()) ? 'image_url' : 'NULL::text AS image_url';
        const categoriesResult = await pool.query(`
            SELECT id, name, sort_order, ${imageCol}
            FROM shop_product_categories
            WHERE shop_id = $1
            ORDER BY sort_order ASC, id ASC
        `, [shopId]);

        res.json({
            shop: { ...shop, is_owner: isOwner },
            posts: postsResult.rows,
            products: productsResult.rows.map(normalizeProduct),
            categories: categoriesResult.rows
        });
    } catch (error) {
        console.error('Get shop profile error:', error);
        res.status(500).json({ error: 'Failed to get shop profile' });
    }
};

// --- 7. Update Shop Profile (Text) ---
const updateShopProfile = async (req, res) => {
    try {
        const shopId = req.params.id;
        const { bio, opening_hours, contact_info, name, latitude, longitude, category,
                contact_phone, contact_email, contact_website, social_links } = req.body;
        const userId = req.user.userId;

        // Fetch fresh user role
        const userRes = await pool.query('SELECT role FROM users WHERE id = $1', [userId]);
        const userRole = userRes.rows[0]?.role;

        // Check Permissions
        const shopCheck = await pool.query('SELECT owner_id FROM shops WHERE id = $1', [shopId]);
        if (shopCheck.rows.length === 0) return res.status(404).json({ error: 'Shop not found' });

        const ownerId = shopCheck.rows[0].owner_id;

        if (userRole !== 'admin' && ownerId !== userId) {
            return res.status(403).json({ error: 'Not authorized' });
        }

        // Dynamic Query Construction
        let queryParts = [];
        let values = [];
        let index = 1;

        if (name !== undefined) {
            queryParts.push(`name = $${index++}`);
            values.push(name);
        }
        if (bio !== undefined) {
            queryParts.push(`bio = $${index++}`);
            values.push(bio);
        }
        if (opening_hours !== undefined) {
            queryParts.push(`opening_hours = $${index++}`);
            values.push(opening_hours);
        }
        if (contact_info !== undefined) {
            queryParts.push(`contact_info = $${index++}`);
            values.push(contact_info);
        }
        if (category !== undefined) {
            queryParts.push(`category = $${index++}`);
            values.push(category);
        }
        // بيانات التواصل المعروضة في قسم "حول" داخل صفحة المحل
        if (contact_phone !== undefined) {
            queryParts.push(`contact_phone = $${index++}`);
            values.push(contact_phone || null);
        }
        if (contact_email !== undefined) {
            queryParts.push(`contact_email = $${index++}`);
            values.push(contact_email || null);
        }
        if (contact_website !== undefined) {
            queryParts.push(`contact_website = $${index++}`);
            values.push(contact_website || null);
        }
        // روابط صفحات المحل على مواقع التواصل: { facebook, instagram, tiktok, whatsapp }
        if (social_links !== undefined) {
            const links = typeof social_links === 'string'
                ? social_links
                : JSON.stringify(social_links || {});
            queryParts.push(`social_links = $${index++}::jsonb`);
            values.push(links);
        }
        if (req.body.enable_proximity_notifications !== undefined) {
            queryParts.push(`enable_proximity_notifications = $${index++}`);
            values.push(req.body.enable_proximity_notifications);
        }

        // Handle Coordinates
        let latVal = parseFloat(latitude);
        let lonVal = parseFloat(longitude);
        if (!isNaN(latVal) && !isNaN(lonVal)) {
            // Use separate parameters for columns and point to avoid type deduction ambiguity in Postgres
            queryParts.push(`latitude = $${index++}`);
            values.push(latVal);

            queryParts.push(`longitude = $${index++}`);
            values.push(lonVal);

            // ST_MakePoint(longitude, latitude) -> (x, y)
            queryParts.push(`location = ST_SetSRID(ST_MakePoint($${index++}, $${index++}), 4326)::geography`);
            values.push(lonVal); // For ST_MakePoint first arg
            values.push(latVal); // For ST_MakePoint second arg
        }

        if (queryParts.length === 0) {
            return res.json({ message: 'No changes provided' });
        }

        values.push(shopId);
        const queryStr = `UPDATE shops SET ${queryParts.join(', ')} WHERE id = $${index}`;

        await pool.query(queryStr, values);

        res.json({ message: 'Shop updated successfully' });
    } catch (error) {
        console.error('Update shop error:', error);
        res.status(500).json({ error: 'Failed', details: error.message });
    }
};

// --- 7.5 Update Shop Images (Profile/Cover) ---
const updateShopImages = async (req, res) => {
    try {
        const shopId = req.params.id;
        const userId = req.user.userId;
        const userRole = req.user.role;

        // Check Permissions
        const shopCheck = await pool.query('SELECT owner_id FROM shops WHERE id = $1', [shopId]);
        if (shopCheck.rows.length === 0) return res.status(404).json({ error: 'Shop not found' });

        const ownerId = shopCheck.rows[0].owner_id;
        if (userRole !== 'admin' && ownerId !== userId) {
            return res.status(403).json({ error: 'Not authorized' });
        }

        let updateQueryPart = [];
        let params = [];
        let index = 1;

        if (req.files && req.files['profile_picture']) {
            const file = req.files['profile_picture'][0];
            const url = file.buffer ? await uploadToCloud(file.buffer, file.originalname, file.mimetype) : `/uploads/${file.filename}`;
            updateQueryPart.push(`profile_picture = $${index++}`);
            params.push(url);
        }

        if (req.files && req.files['cover_picture']) {
            const file = req.files['cover_picture'][0];
            const url = file.buffer ? await uploadToCloud(file.buffer, file.originalname, file.mimetype) : `/uploads/${file.filename}`;
            updateQueryPart.push(`cover_picture = $${index++}`);
            params.push(url);
        }

        if (updateQueryPart.length === 0) {
            return res.status(400).json({ error: 'No images uploaded' });
        }

        params.push(shopId);
        const query = `UPDATE shops SET ${updateQueryPart.join(', ')} WHERE id = $${index}
                       RETURNING id, profile_picture, cover_picture`;

        const updated = await pool.query(query, params);
        res.json({ message: 'Shop updated successfully', shop: updated.rows[0] });

    } catch (e) {
        console.error('Update shop images error:', e);
        res.status(500).json({ error: 'Failed to update images' });
    }
};

// --- 8. Create Shop Post ---
const createShopPost = async (req, res) => {
    try {
        const shopId = req.params.id;
        const { content } = req.body;
        const userId = req.user.userId;
        const userRole = req.user.role;

        // Check Permissions
        const shopCheck = await pool.query('SELECT owner_id FROM shops WHERE id = $1', [shopId]);
        if (shopCheck.rows.length === 0) return res.status(404).json({ error: 'Shop not found' });

        const ownerId = shopCheck.rows[0].owner_id;
        if (userRole !== 'admin' && ownerId !== userId) {
            return res.status(403).json({ error: 'Not authorized' });
        }

        // Handle images
        let media_urls = [];
        let image_url = null;
        let media_type = 'text';

        // 1. Get Shop Location
        const shopRes = await pool.query('SELECT latitude, longitude FROM shops WHERE id = $1', [shopId]);
        const { latitude, longitude } = shopRes.rows[0];

        if (req.files && req.files.length > 0) {
            media_urls = await Promise.all(req.files.map(file => 
                file.buffer ? uploadToCloud(file.buffer, file.originalname, file.mimetype) : Promise.resolve(`/uploads/${file.filename}`)
            ));
            image_url = media_urls[0];
            media_type = req.files[0].mimetype.startsWith('video/') ? 'video' : 'image';
        }

        const result = await pool.query(`
            INSERT INTO posts (
                shop_id, content, image_url, media_urls, media_type,
                location, address, created_at
            )
            VALUES (
                $1, $2, $3, $4, $5, 
                ST_SetSRID(ST_MakePoint($6, $7), 4326)::geography, 
                'Shop Location', 
                NOW()
            )
            RETURNING *, ST_X(location::geometry) as longitude, ST_Y(location::geometry) as latitude
        `, [shopId, content, image_url, media_urls, media_type, longitude, latitude]);

        res.json({
            ...result.rows[0],
            location: { latitude, longitude }
        });
    } catch (error) {
        console.error('Create shop post error:', error);
        res.status(500).json({ error: 'Failed to create post' });
    }
};

// --- 8.5 Add Product ---
// ── أدوات مساعدة للمنتجات ────────────────────────────────────────────
// يوحّد شكل المنتج: images دائماً مصفوفة، والسعر رقم أو null
const normalizeProduct = (row) => {
    if (!row) return row;
    let images = [];
    if (Array.isArray(row.images)) {
        images = row.images.filter(Boolean);
    } else if (typeof row.images === 'string') {
        try { images = (JSON.parse(row.images) || []).filter(Boolean); } catch { images = []; }
    }
    if (images.length === 0 && row.image_url) images = [row.image_url];

    return {
        ...row,
        images,
        image_url: row.image_url || images[0] || null,
        price: row.price === null || row.price === undefined || row.price === '' ? null : row.price,
        options: normalizeOptions(row.options)
    };
};

/**
 * خيارات المنتج:
 *   { ingredients: ['خبز', 'لحم'], sizes: [{label, price}], extras: [{label, price}] }
 * نقبلها ككائن أو نص JSON، ونُسقط أي مدخل بلا اسم.
 */
const normalizeOptions = (value) => {
    let parsed = value;
    if (typeof value === 'string') {
        try { parsed = JSON.parse(value); } catch { parsed = null; }
    }
    if (!parsed || typeof parsed !== 'object') return { sizes: [], extras: [] };

    const clean = (list) => (Array.isArray(list) ? list : [])
        .map(item => ({
            label: String(item?.label || '').trim(),
            price: item?.price === null || item?.price === undefined || item?.price === ''
                ? null
                : (Number.isNaN(parseFloat(item.price)) ? null : parseFloat(item.price))
        }))
        .filter(item => item.label)
        .slice(0, 12);

    // المكوّنات نصوص مفردة تُعرض كوسوم في صفحة المعاينة — بلا تكرار
    const ingredients = [...new Set(
        (Array.isArray(parsed.ingredients) ? parsed.ingredients : [])
            .map(item => String(item || '').trim())
            .filter(Boolean)
    )].slice(0, 24);

    return { ingredients, sizes: clean(parsed.sizes), extras: clean(parsed.extras) };
};

// يتحقق أن المستخدم يملك المحل أو أنه أدمن النظام
const assertShopAccess = async (shopId, req, res) => {
    const shopCheck = await pool.query('SELECT owner_id FROM shops WHERE id = $1', [shopId]);
    if (!shopCheck.rows.length) {
        res.status(404).json({ error: 'Shop not found' });
        return false;
    }
    if (req.user.role !== 'admin' && shopCheck.rows[0].owner_id !== req.user.userId) {
        res.status(403).json({ error: 'Unauthorized' });
        return false;
    }
    return true;
};

// يرفع كل الصور المرسلة إلى التخزين السحابي (Cloudflare R2)
const uploadOne = async (file) => {
    if (!file) return null;
    return file.buffer
        ? await uploadToCloud(file.buffer, file.originalname, file.mimetype)
        : `/uploads/${file.filename}`;
};

// صورة الطبق مفرغة الخلفية (PNG/WebP) لمعاينة الطاولة
const uploadTableImage = async (req) => uploadOne(req.files?.table_image?.[0]);

const uploadProductImages = async (req) => {
    // upload.fields يعطي كائناً بحقول، وupload.array يعطي مصفوفة — ندعم الاثنين
    const files = Array.isArray(req.files)
        ? req.files
        : (req.files?.images || (req.file ? [req.file] : []));
    const urls = [];
    for (const file of files) {
        const url = file.buffer
            ? await uploadToCloud(file.buffer, file.originalname, file.mimetype)
            : `/uploads/${file.filename}`;
        if (url) urls.push(url);
    }
    return urls;
};

// يحوّل category_id / category (اسم) إلى معرّف قسم فعلي، وينشئه إن لزم
const resolveCategoryId = async (shopId, body) => {
    if (body.category_id !== undefined && body.category_id !== '' && body.category_id !== 'null') {
        const parsed = parseInt(body.category_id, 10);
        return Number.isNaN(parsed) ? null : parsed;
    }
    const name = (body.category || '').trim();
    if (!name) return null;

    const existing = await pool.query(
        'SELECT id FROM shop_product_categories WHERE shop_id = $1 AND name = $2',
        [shopId, name]
    );
    if (existing.rows.length) return existing.rows[0].id;

    const created = await pool.query(
        'INSERT INTO shop_product_categories (shop_id, name) VALUES ($1, $2) RETURNING id',
        [shopId, name]
    );
    return created.rows[0].id;
};

const parsePrice = (value) => {
    if (value === undefined || value === null || String(value).trim() === '') return null;
    const num = parseFloat(value);
    return Number.isNaN(num) ? null : num;
};

// --- 8.5 Add Product ---
const addProduct = async (req, res) => {
    try {
        const shopId = req.params.id;
        if (!(await assertShopAccess(shopId, req, res))) return;

        const { name, description } = req.body;
        if (!name || !String(name).trim()) {
            return res.status(400).json({ error: 'اسم المنتج مطلوب' });
        }

        const images = await uploadProductImages(req);
        const categoryId = await resolveCategoryId(shopId, req.body);
        const withOptions = await hasProductOptions();
        const withTable = await hasTableImage();
        const tableImage = withTable ? await uploadTableImage(req) : null;

        const result = await pool.query(`
            INSERT INTO shop_products
                (shop_id, name, price, description, image_url, old_price, category_id, images, sort_order, is_available
                 ${withOptions ? ', options' : ''}${withTable ? ', table_image_url' : ''})
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10${
                withOptions ? `, $${11}::jsonb` : ''}${
                withTable ? `, $${withOptions ? 12 : 11}` : ''})
            RETURNING *
        `, [
            shopId,
            String(name).trim(),
            parsePrice(req.body.price),
            description || null,
            images[0] || null,
            parsePrice(req.body.old_price),
            categoryId,
            JSON.stringify(images),
            parseInt(req.body.sort_order, 10) || 0,
            req.body.is_available === 'false' ? false : true,
            ...(withOptions ? [JSON.stringify(normalizeOptions(req.body.options))] : []),
            ...(withTable ? [tableImage] : [])
        ]);

        res.json(normalizeProduct(result.rows[0]));
    } catch (e) {
        console.error('Add product error:', e);
        res.status(500).json({ error: 'Failed to add product' });
    }
};

// --- 8.6 Update Product ---
const updateProduct = async (req, res) => {
    try {
        const { id, productId } = req.params; // id is shopId
        if (!(await assertShopAccess(id, req, res))) return;

        const queryParts = [];
        const values = [];
        let index = 1;

        if (req.body.name !== undefined) { queryParts.push(`name = $${index++}`); values.push(String(req.body.name).trim()); }
        if (req.body.price !== undefined) { queryParts.push(`price = $${index++}`); values.push(parsePrice(req.body.price)); }
        if (req.body.description !== undefined) { queryParts.push(`description = $${index++}`); values.push(req.body.description || null); }
        if (req.body.old_price !== undefined) { queryParts.push(`old_price = $${index++}`); values.push(parsePrice(req.body.old_price)); }
        if (req.body.sort_order !== undefined) { queryParts.push(`sort_order = $${index++}`); values.push(parseInt(req.body.sort_order, 10) || 0); }
        if (req.body.is_available !== undefined) { queryParts.push(`is_available = $${index++}`); values.push(req.body.is_available === 'false' ? false : true); }

        if (req.body.category_id !== undefined || req.body.category !== undefined) {
            const categoryId = await resolveCategoryId(id, req.body);
            queryParts.push(`category_id = $${index++}`);
            values.push(categoryId);
        }

        if (req.body.options !== undefined && await hasProductOptions()) {
            queryParts.push(`options = $${index++}::jsonb`);
            values.push(JSON.stringify(normalizeOptions(req.body.options)));
        }

        if (await hasTableImage()) {
            const tableImage = await uploadTableImage(req);
            if (tableImage) {
                queryParts.push(`table_image_url = $${index++}`);
                values.push(tableImage);
            } else if (req.body.remove_table_image === 'true' || req.body.remove_table_image === true) {
                queryParts.push('table_image_url = NULL');
            }
        }

        // صور جديدة تستبدل القديمة، وإلا نحترم قائمة الصور المُبقاة
        const uploaded = await uploadProductImages(req);
        if (uploaded.length > 0) {
            let kept = [];
            if (req.body.existing_images) {
                try { kept = (JSON.parse(req.body.existing_images) || []).filter(Boolean); } catch { kept = []; }
            }
            const finalImages = [...kept, ...uploaded];
            queryParts.push(`images = $${index++}::jsonb`);
            values.push(JSON.stringify(finalImages));
            queryParts.push(`image_url = $${index++}`);
            values.push(finalImages[0] || null);
        } else if (req.body.existing_images !== undefined) {
            let kept = [];
            try { kept = (JSON.parse(req.body.existing_images) || []).filter(Boolean); } catch { kept = []; }
            queryParts.push(`images = $${index++}::jsonb`);
            values.push(JSON.stringify(kept));
            queryParts.push(`image_url = $${index++}`);
            values.push(kept[0] || null);
        }

        if (queryParts.length === 0) return res.json({ message: 'No changes provided' });

        values.push(productId);
        values.push(id);

        const queryStr = `UPDATE shop_products SET ${queryParts.join(', ')} WHERE id = $${index++} AND shop_id = $${index} RETURNING *`;
        const result = await pool.query(queryStr, values);

        if (result.rows.length === 0) return res.status(404).json({ error: 'Product not found' });

        res.json(normalizeProduct(result.rows[0]));
    } catch (e) {
        console.error('Update product error:', e);
        res.status(500).json({ error: 'Failed to update product' });
    }
};

// --- 8.7 Delete Product ---
const deleteProduct = async (req, res) => {
    try {
        const { id, productId } = req.params; // id is shopId
        if (!(await assertShopAccess(id, req, res))) return;

        await pool.query('DELETE FROM shop_products WHERE id = $1 AND shop_id = $2', [productId, id]);
        res.json({ message: 'Product deleted' });
    } catch (e) {
        console.error('Delete product error:', e);
        res.status(500).json({ error: 'Failed to delete product' });
    }
};

// ── 8.8 أقسام المنتجات ───────────────────────────────────────────────
const getProductCategories = async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT c.id, c.name, c.sort_order, ${(await hasCategoryImage()) ? 'c.image_url' : 'NULL::text AS image_url'},
                   (SELECT COUNT(*)::int FROM shop_products p WHERE p.category_id = c.id) AS products_count
            FROM shop_product_categories c
            WHERE c.shop_id = $1
            ORDER BY c.sort_order ASC, c.id ASC
        `, [req.params.id]);
        res.json({ categories: result.rows });
    } catch (e) {
        console.error('Get product categories error:', e);
        res.status(500).json({ error: 'Failed to get categories' });
    }
};

// يرفع صورة القسم إن أُرفقت، ويعيد رابطها أو null
const uploadCategoryImage = async (req) => {
    const file = req.file || (Array.isArray(req.files) ? req.files[0] : null);
    if (!file) return null;
    if (!(await hasCategoryImage())) return null;
    return file.buffer
        ? await uploadToCloud(file.buffer, file.originalname, file.mimetype)
        : `/uploads/${file.filename}`;
};

const addProductCategory = async (req, res) => {
    try {
        const shopId = req.params.id;
        if (!(await assertShopAccess(shopId, req, res))) return;

        const name = (req.body.name || '').trim();
        if (!name) return res.status(400).json({ error: 'اسم القسم مطلوب' });

        const imageUrl = await uploadCategoryImage(req);

        const existing = await pool.query(
            'SELECT * FROM shop_product_categories WHERE shop_id = $1 AND name = $2',
            [shopId, name]
        );
        // القسم موجود مسبقاً: نكتفي بتحديث صورته إن أُرسلت واحدة
        if (existing.rows.length) {
            if (!imageUrl) return res.json(existing.rows[0]);
            const updated = await pool.query(
                'UPDATE shop_product_categories SET image_url = $1 WHERE id = $2 RETURNING *',
                [imageUrl, existing.rows[0].id]
            );
            return res.json(updated.rows[0]);
        }

        const orderResult = await pool.query(
            'SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM shop_product_categories WHERE shop_id = $1',
            [shopId]
        );

        const result = await pool.query(
            `INSERT INTO shop_product_categories (shop_id, name, sort_order, image_url)
             VALUES ($1, $2, $3, $4) RETURNING *`,
            [shopId, name, orderResult.rows[0].next, imageUrl]
        );
        res.json(result.rows[0]);
    } catch (e) {
        console.error('Add product category error:', e);
        res.status(500).json({ error: 'Failed to add category' });
    }
};

const updateProductCategory = async (req, res) => {
    try {
        const { id, categoryId } = req.params;
        if (!(await assertShopAccess(id, req, res))) return;

        const queryParts = [];
        const values = [];
        let index = 1;

        if (req.body.name !== undefined) {
            const name = (req.body.name || '').trim();
            if (!name) return res.status(400).json({ error: 'اسم القسم مطلوب' });
            queryParts.push(`name = $${index++}`);
            values.push(name);
        }
        if (req.body.sort_order !== undefined) {
            queryParts.push(`sort_order = $${index++}`);
            values.push(parseInt(req.body.sort_order, 10) || 0);
        }

        const imageUrl = await uploadCategoryImage(req);
        if (imageUrl) {
            queryParts.push(`image_url = $${index++}`);
            values.push(imageUrl);
        } else if (req.body.remove_image === 'true' || req.body.remove_image === true) {
            queryParts.push(`image_url = NULL`);
        }

        if (queryParts.length === 0) return res.json({ message: 'No changes provided' });

        values.push(categoryId);
        values.push(id);

        const result = await pool.query(
            `UPDATE shop_product_categories SET ${queryParts.join(', ')} WHERE id = $${index++} AND shop_id = $${index} RETURNING *`,
            values
        );
        if (!result.rows.length) return res.status(404).json({ error: 'Category not found' });
        res.json(result.rows[0]);
    } catch (e) {
        console.error('Update product category error:', e);
        res.status(500).json({ error: 'Failed to update category' });
    }
};

const deleteProductCategory = async (req, res) => {
    try {
        const { id, categoryId } = req.params;
        if (!(await assertShopAccess(id, req, res))) return;

        // المنتجات لا تُحذف — تعود بلا قسم (ON DELETE SET NULL)
        await pool.query('DELETE FROM shop_product_categories WHERE id = $1 AND shop_id = $2', [categoryId, id]);
        res.json({ message: 'Category deleted' });
    } catch (e) {
        console.error('Delete product category error:', e);
        res.status(500).json({ error: 'Failed to delete category' });
    }
};

// ============================================================
//  الباركود — كتالوج المنتجات المرتبطة برموزها
// ============================================================

const normalizeBarcode = (value) => String(value || '').trim().replace(/\s+/g, '').slice(0, 64);

const normalizeBarcodeRow = (row) => row && ({
    ...row,
    price: row.price === null || row.price === undefined ? null : parseFloat(row.price)
});

const getShopBarcodes = async (req, res) => {
    try {
        const shopId = req.params.id;
        if (!(await assertShopAccess(shopId, req, res))) return;

        const result = await pool.query(
            'SELECT * FROM shop_barcodes WHERE shop_id = $1 ORDER BY updated_at DESC',
            [shopId]
        );
        res.json({ barcodes: result.rows.map(normalizeBarcodeRow) });
    } catch (e) {
        console.error('Get barcodes error:', e);
        res.status(500).json({ error: 'Failed to get barcodes' });
    }
};

/** بحث برمز واحد — يستخدمه وضع «الاستخدام» عند كل مسحة */
const lookupShopBarcode = async (req, res) => {
    try {
        const shopId = req.params.id;
        if (!(await assertShopAccess(shopId, req, res))) return;

        const code = normalizeBarcode(req.params.code);
        if (!code) return res.status(400).json({ error: 'رمز غير صالح' });

        const result = await pool.query(
            'SELECT * FROM shop_barcodes WHERE shop_id = $1 AND code = $2',
            [shopId, code]
        );

        if (!result.rows.length) return res.status(404).json({ error: 'not found', code });
        res.json(normalizeBarcodeRow(result.rows[0]));
    } catch (e) {
        console.error('Lookup barcode error:', e);
        res.status(500).json({ error: 'Failed to look up barcode' });
    }
};

/** تسجيل رمز أو تحديثه — الرمز نفسه لا يتكرّر داخل المحل */
const saveShopBarcode = async (req, res) => {
    try {
        const shopId = req.params.id;
        if (!(await assertShopAccess(shopId, req, res))) return;

        const code = normalizeBarcode(req.body.code);
        const name = String(req.body.name || '').trim().slice(0, 200);
        if (!code) return res.status(400).json({ error: 'الرمز مطلوب' });
        if (!name) return res.status(400).json({ error: 'اسم المنتج مطلوب' });

        const rawPrice = req.body.price;
        const parsed = parseFloat(rawPrice);
        const price = (rawPrice === '' || rawPrice === null || rawPrice === undefined || Number.isNaN(parsed))
            ? null
            : Math.max(0, parsed);

        const productId = parseInt(req.body.product_id, 10);

        const result = await pool.query(`
            INSERT INTO shop_barcodes (shop_id, code, name, price, product_id)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (shop_id, code) DO UPDATE
                SET name = EXCLUDED.name,
                    price = EXCLUDED.price,
                    product_id = EXCLUDED.product_id,
                    updated_at = CURRENT_TIMESTAMP
            RETURNING *
        `, [shopId, code, name, price, Number.isNaN(productId) ? null : productId]);

        res.json(normalizeBarcodeRow(result.rows[0]));
    } catch (e) {
        console.error('Save barcode error:', e);
        res.status(500).json({ error: 'Failed to save barcode' });
    }
};

const deleteShopBarcode = async (req, res) => {
    try {
        const shopId = req.params.id;
        if (!(await assertShopAccess(shopId, req, res))) return;

        const result = await pool.query(
            'DELETE FROM shop_barcodes WHERE shop_id = $1 AND code = $2 RETURNING id',
            [shopId, normalizeBarcode(req.params.code)]
        );
        if (!result.rows.length) return res.status(404).json({ error: 'Barcode not found' });

        res.json({ message: 'Barcode deleted' });
    } catch (e) {
        console.error('Delete barcode error:', e);
        res.status(500).json({ error: 'Failed to delete barcode' });
    }
};

// ============================================================
//  الفواتير — إصدارها وحفظها في سجل المحل
// ============================================================

/**
 * بنود الفاتورة: [{ product_id, name, image_url, quantity, price }]
 * نحسب مجموع كل بند والمجموع الكلي على الخادم ولا نثق بما يرسله العميل.
 */
const normalizeInvoiceItems = (raw) => {
    let parsed = raw;
    if (typeof raw === 'string') {
        try { parsed = JSON.parse(raw); } catch { parsed = []; }
    }
    if (!Array.isArray(parsed)) return { items: [], total: 0 };

    const items = parsed
        .map(item => {
            const name = String(item?.name || '').trim();
            if (!name) return null;

            const quantity = Math.max(0, parseFloat(item?.quantity) || 0);
            const price = Math.max(0, parseFloat(item?.price) || 0);
            const productId = parseInt(item?.product_id, 10);

            return {
                product_id: Number.isNaN(productId) ? null : productId,
                name: name.slice(0, 200),
                image_url: item?.image_url || null,
                quantity: Math.round(quantity * 1000) / 1000,
                price: Math.round(price * 100) / 100,
                line_total: Math.round(quantity * price * 100) / 100
            };
        })
        .filter(Boolean)
        .slice(0, 200);

    const total = Math.round(items.reduce((sum, item) => sum + item.line_total, 0) * 100) / 100;
    return { items, total };
};

const normalizeInvoice = (row) => {
    if (!row) return row;
    let items = row.items;
    if (typeof items === 'string') {
        try { items = JSON.parse(items); } catch { items = []; }
    }
    return { ...row, items: Array.isArray(items) ? items : [], total: parseFloat(row.total) || 0 };
};

const getShopInvoices = async (req, res) => {
    try {
        const shopId = req.params.id;
        if (!(await assertShopAccess(shopId, req, res))) return;

        const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
        const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

        const [rows, count] = await Promise.all([
            pool.query(`
                SELECT i.*, u.username AS created_by_name
                FROM shop_invoices i
                LEFT JOIN users u ON u.id = i.created_by
                WHERE i.shop_id = $1
                ORDER BY i.created_at DESC
                LIMIT $2 OFFSET $3
            `, [shopId, limit, offset]),
            pool.query('SELECT COUNT(*)::int AS n FROM shop_invoices WHERE shop_id = $1', [shopId])
        ]);

        res.json({ invoices: rows.rows.map(normalizeInvoice), total: count.rows[0].n });
    } catch (e) {
        console.error('Get invoices error:', e);
        res.status(500).json({ error: 'Failed to get invoices' });
    }
};

const createShopInvoice = async (req, res) => {
    try {
        const shopId = req.params.id;
        if (!(await assertShopAccess(shopId, req, res))) return;

        const { items, total } = normalizeInvoiceItems(req.body.items);
        if (!items.length) return res.status(400).json({ error: 'الفاتورة تحتاج بنداً واحداً على الأقل' });

        const userId = req.user.userId || req.user.id || null;
        const customer = String(req.body.customer_name || '').trim().slice(0, 160) || null;
        const notes = String(req.body.notes || '').trim().slice(0, 2000) || null;

        // رقم متسلسل لكل محل؛ نعيد المحاولة إن سبقنا طلب آخر إلى الرقم نفسه
        for (let attempt = 0; attempt < 4; attempt++) {
            const next = await pool.query(
                'SELECT COALESCE(MAX(invoice_number), 0) + 1 AS n FROM shop_invoices WHERE shop_id = $1',
                [shopId]
            );
            try {
                const result = await pool.query(`
                    INSERT INTO shop_invoices (shop_id, invoice_number, customer_name, notes, items, total, created_by)
                    VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
                    RETURNING *
                `, [shopId, next.rows[0].n, customer, notes, JSON.stringify(items), total, userId]);

                return res.json(normalizeInvoice(result.rows[0]));
            } catch (err) {
                if (err.code !== '23505') throw err; // ليس تعارض ترقيم
            }
        }

        res.status(409).json({ error: 'تعذّر توليد رقم الفاتورة، حاول مجدداً' });
    } catch (e) {
        console.error('Create invoice error:', e);
        res.status(500).json({ error: 'Failed to create invoice' });
    }
};

const updateShopInvoice = async (req, res) => {
    try {
        const { id: shopId, invoiceId } = req.params;
        if (!(await assertShopAccess(shopId, req, res))) return;

        const queryParts = [];
        const values = [];
        let index = 1;

        if (req.body.items !== undefined) {
            const { items, total } = normalizeInvoiceItems(req.body.items);
            if (!items.length) return res.status(400).json({ error: 'الفاتورة تحتاج بنداً واحداً على الأقل' });
            queryParts.push(`items = $${index++}::jsonb`);
            values.push(JSON.stringify(items));
            queryParts.push(`total = $${index++}`);
            values.push(total);
        }
        if (req.body.customer_name !== undefined) {
            queryParts.push(`customer_name = $${index++}`);
            values.push(String(req.body.customer_name || '').trim().slice(0, 160) || null);
        }
        if (req.body.notes !== undefined) {
            queryParts.push(`notes = $${index++}`);
            values.push(String(req.body.notes || '').trim().slice(0, 2000) || null);
        }

        if (!queryParts.length) return res.json({ message: 'No changes provided' });
        queryParts.push('updated_at = CURRENT_TIMESTAMP');

        values.push(invoiceId, shopId);
        const result = await pool.query(
            `UPDATE shop_invoices SET ${queryParts.join(', ')}
             WHERE id = $${index++} AND shop_id = $${index} RETURNING *`,
            values
        );

        if (!result.rows.length) return res.status(404).json({ error: 'Invoice not found' });
        res.json(normalizeInvoice(result.rows[0]));
    } catch (e) {
        console.error('Update invoice error:', e);
        res.status(500).json({ error: 'Failed to update invoice' });
    }
};

const deleteShopInvoice = async (req, res) => {
    try {
        const { id: shopId, invoiceId } = req.params;
        if (!(await assertShopAccess(shopId, req, res))) return;

        const result = await pool.query(
            'DELETE FROM shop_invoices WHERE id = $1 AND shop_id = $2 RETURNING id',
            [invoiceId, shopId]
        );
        if (!result.rows.length) return res.status(404).json({ error: 'Invoice not found' });

        res.json({ message: 'Invoice deleted' });
    } catch (e) {
        console.error('Delete invoice error:', e);
        res.status(500).json({ error: 'Failed to delete invoice' });
    }
};

// --- 9. Assign Shop Owner (Admin Only) ---
const assignShopOwner = async (req, res) => {
    try {
        if (req.user.role !== 'admin') {
            return res.status(403).json({ error: 'Only admins can assign owners' });
        }
        const shopId = req.params.id;
        const { username, userId } = req.body; // بالمعرّف أو باسم المستخدم

        // 1. نحدّد المستخدم — المعرّف أدقّ، واسم المستخدم يبقى مدعوماً
        const userRes = userId
            ? await pool.query('SELECT id, username, full_name, profile_picture FROM users WHERE id = $1', [userId])
            : await pool.query('SELECT id, username, full_name, profile_picture FROM users WHERE username = $1', [username]);

        if (userRes.rows.length === 0) {
            return res.status(404).json({ error: 'User not found' });
        }
        const owner = userRes.rows[0];

        // 2. نسند ملكية المحل — صلاحياته محصورة بهذا المحل وحده
        await pool.query('UPDATE shops SET owner_id = $1 WHERE id = $2', [owner.id, shopId]);

        res.json({ message: `Shop ownership assigned to ${owner.username}`, owner });
    } catch (error) {
        console.error('Assign owner error:', error);
        res.status(500).json({ error: 'Failed to assign owner' });
    }
};

// --- 9.5 Remove Shop Owner (Admin Only) ---
const removeShopOwner = async (req, res) => {
    try {
        if (req.user.role !== 'admin') {
            return res.status(403).json({ error: 'Only admins can remove owners' });
        }
        const shopId = req.params.id;

        await pool.query('UPDATE shops SET owner_id = NULL WHERE id = $1', [shopId]);

        res.json({ message: 'Shop owner removed successfully' });
    } catch (error) {
        console.error('Remove owner error:', error);
        res.status(500).json({ error: 'Failed to remove owner' });
    }
};

// --- 10. Get My Managed Shops ---
const getManagedShops = async (req, res) => {
    try {
        const userId = req.user.userId;
        const result = await pool.query('SELECT * FROM shops WHERE owner_id = $1', [userId]);
        res.json({ shops: result.rows });
    } catch (error) {
        console.error('Get managed shops error:', error);
        res.status(500).json({ error: 'Failed' });
    }
};

// --- 11. Send Notification to Followers ---
const sendNotificationToFollowers = async (req, res) => {
    try {
        const shopId = req.params.id;
        const { message } = req.body;
        const userId = req.user.userId;
        const userRole = req.user.role;

        if (!message) return res.status(400).json({ error: 'Message is required' });

        // 1. Verify Ownership & Get Shop Details
        const shopRes = await pool.query('SELECT owner_id, name, latitude, longitude, profile_picture FROM shops WHERE id = $1', [shopId]);
        if (shopRes.rows.length === 0) return res.status(404).json({ error: 'Shop not found' });

        const shop = shopRes.rows[0];
        if (userRole !== 'admin' && shop.owner_id !== userId) {
            return res.status(403).json({ error: 'Not authorized' });
        }

        // 2. Prepare Payload (JSON)
        // We store JSON in the text message field to handle the structured data
        const payload = JSON.stringify({
            shopId: shopId,
            shopName: shop.name,
            shopImage: shop.profile_picture, // Store current image
            text: message,
            location: { latitude: shop.latitude, longitude: shop.longitude }
        });

        // 3. Insert Notifications for all followers
        // Sender ID is the current user (Owner)
        await pool.query(`
            INSERT INTO notifications (user_id, sender_id, type, message)
            SELECT user_id, $1, 'shop_alert', $2
            FROM shop_followers
            WHERE shop_id = $3
        `, [userId, payload, shopId]);

        res.json({ message: 'Notification sent successfully' });
    } catch (error) {
        console.error('Send notification error:', error);
        res.status(500).json({ error: 'Failed to send notification' });
    }
};

// --- 12. Add Shop Driver ---
const addShopDriver = async (req, res) => {
    try {
        const { id } = req.params; // Shop ID
        const { username, car_type, plate_number, passengers } = req.body;
        const userId = req.user.userId;

        // Check Permissions (Admin or Owner)
        const shopRes = await pool.query('SELECT owner_id FROM shops WHERE id = $1', [id]);
        if (shopRes.rows.length === 0) return res.status(404).json({ error: 'Shop not found' });
        if (req.user.role !== 'admin' && shopRes.rows[0].owner_id !== userId) return res.status(403).json({ error: 'Not authorized' });

        // Find User
        const userRes = await pool.query('SELECT id FROM users WHERE username = $1', [username]);
        if (userRes.rows.length === 0) return res.status(404).json({ error: 'User not found' });
        const driverId = userRes.rows[0].id;

        // Add Driver with details
        await pool.query(`
            INSERT INTO shop_drivers (shop_id, user_id, car_type, plate_number, passengers_capacity) 
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (shop_id, user_id) DO UPDATE SET 
                is_active = TRUE, 
                car_type = $3, 
                plate_number = $4, 
                passengers_capacity = $5
        `, [id, driverId, car_type, plate_number, passengers || 4]);

        res.json({ message: 'Driver added successfully' });
    } catch (error) {
        console.error('Add driver error:', error);
        res.status(500).json({ error: 'Failed to add driver' });
    }
};

// --- 13. Get Shop Drivers ---
const getShopDrivers = async (req, res) => {
    try {
        const { id } = req.params;
        // Fetch drivers including their last known location and car details
        const result = await pool.query(`
            SELECT u.id, u.username, u.full_name, u.profile_picture, 
                   u.last_latitude as latitude, u.last_longitude as longitude,
                   sd.car_type, sd.plate_number, sd.passengers_capacity
            FROM shop_drivers sd
            JOIN users u ON sd.user_id = u.id
            WHERE sd.shop_id = $1 AND sd.is_active = TRUE
        `, [id]);
        res.json({ drivers: result.rows });
    } catch (error) {
        console.error('Get drivers error:', error);
        res.status(500).json({ error: 'Failed to get drivers' });
    }
};

// --- 14. Remove Shop Driver ---
const removeShopDriver = async (req, res) => {
    try {
        const { id, driverId } = req.params;
        const userId = req.user.userId;

        // Check Permissions
        const shopRes = await pool.query('SELECT owner_id FROM shops WHERE id = $1', [id]);
        if (shopRes.rows.length === 0) return res.status(404).json({ error: 'Shop not found' });
        if (req.user.role !== 'admin' && shopRes.rows[0].owner_id !== userId) return res.status(403).json({ error: 'Not authorized' });

        await pool.query('DELETE FROM shop_drivers WHERE shop_id = $1 AND user_id = $2', [id, driverId]);
        res.json({ message: 'Driver removed successfully' });
    } catch (error) {
        console.error('Remove driver error:', error);
        res.status(500).json({ error: 'Failed to remove driver' });
    }
};

// --- 15. Request Taxi ---
const requestTaxi = async (req, res) => {
    try {
        const { id } = req.params; // shopId
        const userId = req.user.userId;
        const { latitude, longitude, address } = req.body;

        // Check active request
        const activeCheck = await pool.query(
            "SELECT id FROM taxi_requests WHERE user_id = $1 AND status IN ('pending', 'accepted', 'arrived')",
            [userId]
        );
        if (activeCheck.rows.length > 0) {
            return res.status(400).json({ error: 'لديك طلب حالي بالفعل' });
        }

        const result = await pool.query(`
            INSERT INTO taxi_requests (user_id, shop_id, pickup_location, pickup_address)
            VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography, $5)
            RETURNING *
        `, [userId, id, longitude, latitude, address || 'موقع محدد']);

        // Notify Shop Owner
        const shopOwnerRes = await pool.query('SELECT owner_id FROM shops WHERE id = $1', [id]);
        if (shopOwnerRes.rows.length > 0) {
            const ownerId = shopOwnerRes.rows[0].owner_id;
            await pool.query(`
                INSERT INTO notifications (user_id, sender_id, type, message)
                VALUES ($1, $2, 'taxi_request', 'لديك طلب تاكسي جديد!')
            `, [ownerId, userId]);
        }

        res.json(result.rows[0]);
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Failed to request taxi' });
    }
};

// --- 16. Get Shop REQUESTS (For Admin/Owner) ---
const getShopRequests = async (req, res) => {
    try {
        const { id } = req.params; // shopId
        const userId = req.user.userId;

        const shopRes = await pool.query('SELECT owner_id FROM shops WHERE id = $1', [id]);
        if (shopRes.rows.length === 0) return res.status(404).json({ error: 'Shop not found' });
        if (req.user.role !== 'admin' && shopRes.rows[0].owner_id !== userId) return res.status(403).json({ error: 'Unauthorized' });

        const result = await pool.query(`
            SELECT tr.*, u.username, u.full_name, u.profile_picture, u.phone_number,
                   ST_X(tr.pickup_location::geometry) as longitude,
                   ST_Y(tr.pickup_location::geometry) as latitude
            FROM taxi_requests tr
            JOIN users u ON tr.user_id = u.id
            WHERE tr.shop_id = $1 AND tr.status IN ('pending', 'accepted', 'arrived')
            ORDER BY tr.created_at DESC
        `, [id]);

        res.json({ requests: result.rows });
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Failed' });
    }
};

// --- 17. Update Request Status ---
const updateRequestStatus = async (req, res) => {
    try {
        const { requestId } = req.params;
        const { status, driverId } = req.body;
        const userId = req.user.userId;

        let updateQuery = `UPDATE taxi_requests SET status = $1`;
        let params = [status];
        let idx = 2;

        if (driverId) {
            updateQuery += `, driver_id = $${idx++}`;
            params.push(driverId);
        }

        updateQuery += ` WHERE id = $${idx++} RETURNING *`;
        params.push(requestId);

        const result = await pool.query(updateQuery, params);
        if (result.rows.length === 0) return res.status(404).json({ error: 'Request not found' });
        const request = result.rows[0];

        // Notify User
        let msg = '';
        let type = 'info';
        if (status === 'accepted') { msg = 'تم قبول طلبك! السائق في الطريق.'; type = 'taxi_accepted'; }
        else if (status === 'arrived') { msg = 'وصل السائق إلى موقعك! 🚖'; type = 'taxi_arrived'; }
        else if (status === 'completed') { msg = 'تم إكمال الرحلة. شكراً لك!'; type = 'taxi_completed'; }
        else if (status === 'cancelled') { msg = 'تم إلغاء طلبك.'; type = 'taxi_cancelled'; }

        if (msg) {
            await pool.query(`
                INSERT INTO notifications (user_id, sender_id, type, message)
                VALUES ($1, $2, $3, $4)
            `, [request.user_id, userId, type, msg]);
        }

        res.json(result.rows[0]);
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Failed' });
    }
};

const deleteShop = async (req, res) => {
    try {
        const shopId = req.params.id;
        const result = await pool.query('DELETE FROM shops WHERE id = $1 RETURNING id', [shopId]);
        if (result.rowCount === 0) return res.status(404).json({ error: 'Shop not found' });
        res.json({ message: 'Shop deleted successfully' });
    } catch (e) {
        console.error('Delete shop error:', e);
        res.status(500).json({ error: 'Failed to delete shop' });
    }
};

const deleteShopPost = async (req, res) => {
    try {
        const { id, postId } = req.params;
        const userId = req.user.userId;
        const { deleteFileFromCloud } = require('../utils/storage');

        const shopRes = await pool.query('SELECT owner_id FROM shops WHERE id = $1', [id]);
        if (shopRes.rows.length === 0) return res.status(404).json({ error: 'Shop not found' });
        if (req.user.role !== 'admin' && shopRes.rows[0].owner_id !== userId) return res.status(403).json({ error: 'Unauthorized' });

        const postRes = await pool.query('SELECT image_url FROM posts WHERE id = $1 AND shop_id = $2', [postId, id]);
        if (postRes.rows.length === 0) return res.status(404).json({ error: 'Post not found' });

        await pool.query('DELETE FROM posts WHERE id = $1', [postId]);
        if (postRes.rows[0].image_url) try { deleteFileFromCloud(postRes.rows[0].image_url); } catch (e) { }

        res.json({ message: 'Post deleted' });
    } catch (e) {
        res.status(500).json({ error: 'Failed' });
    }
};

const togglePostLike = async (req, res) => {
    try {
        const { postId } = req.params;
        const userId = req.user.userId;
        const check = await pool.query('SELECT 1 FROM likes WHERE user_id = $1 AND post_id = $2', [userId, postId]);
        if (check.rows.length > 0) {
            await pool.query('DELETE FROM likes WHERE user_id = $1 AND post_id = $2', [userId, postId]);
            res.json({ liked: false });
        } else {
            await pool.query('INSERT INTO likes (user_id, post_id) VALUES ($1, $2)', [userId, postId]);
            res.json({ liked: true });
        }
    } catch (e) {
        res.status(500).json({ error: 'Failed' });
    }
};

const addPostComment = async (req, res) => {
    try {
        const { postId } = req.params;
        const { content } = req.body;
        const result = await pool.query(`INSERT INTO comments (user_id, post_id, content) VALUES ($1, $2, $3) RETURNING *, (SELECT username FROM users WHERE id = $1), (SELECT profile_picture FROM users WHERE id = $1)`, [req.user.userId, postId, content]);
        res.status(201).json(result.rows[0]);
    } catch (e) {
        res.status(500).json({ error: 'Failed' });
    }
};

const getPostComments = async (req, res) => {
    try {
        const result = await pool.query(`SELECT c.*, u.username, u.profile_picture FROM comments c JOIN users u ON c.user_id = u.id WHERE c.post_id = $1 ORDER BY c.created_at ASC`, [req.params.postId]);
        res.json(result.rows);
    } catch (e) {
        res.status(500).json({ error: 'Failed' });
    }
};

const addUniversityFacility = async (req, res) => {
    try {
        const { id } = req.params;
        const { name, category, icon, latitude, longitude, description } = req.body;
        const shopRes = await pool.query('SELECT owner_id, category FROM shops WHERE id = $1', [id]);
        if (shopRes.rows[0].category !== 'University') return res.status(400).json({ error: 'Not a University' });
        if (req.user.role !== 'admin' && shopRes.rows[0].owner_id !== req.user.userId) return res.status(403).json({ error: 'Unauthorized' });

        const result = await pool.query(`INSERT INTO university_facilities (university_id, name, category, icon, latitude, longitude, description) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`, [id, name, category, icon || '📍', latitude, longitude, description || '']);
        res.status(201).json(result.rows[0]);
    } catch (e) {
        res.status(500).json({ error: 'Failed' });
    }
};

const getUniversityFacilities = async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM university_facilities WHERE university_id = $1 ORDER BY category, name', [req.params.id]);
        const grouped = {};
        result.rows.forEach(f => { (grouped[f.category] = grouped[f.category] || []).push(f); });
        res.json({ facilities: grouped, list: result.rows });
    } catch (e) {
        res.status(500).json({ error: 'Failed' });
    }
};

const getFacilityProfile = async (req, res) => {
    try {
        const { facilityId } = req.params;
        const facilityRes = await pool.query(`SELECT f.*, s.name as university_name, s.owner_id as uni_owner_id FROM university_facilities f JOIN shops s ON f.university_id = s.id WHERE f.id = $1`, [facilityId]);
        if (facilityRes.rows.length === 0) return res.status(404).json({ error: 'Not found' });

        const postsRes = await pool.query(`SELECT fp.*, u.username, u.profile_picture as user_avatar FROM facility_posts fp LEFT JOIN users u ON fp.user_id = u.id WHERE fp.facility_id = $1 ORDER BY fp.created_at DESC`, [facilityId]);

        let specialties = [];
        if (facilityRes.rows[0].category === 'الكليات') {
            const specRes = await pool.query('SELECT * FROM university_specialties WHERE facility_id = $1 ORDER BY name', [facilityId]);
            specialties = specRes.rows;
        }

        const userId = req.user?.userId || req.user?.id;
        const is_admin = req.user && (req.user.role === 'admin' || (userId && String(facilityRes.rows[0].uni_owner_id) === String(userId)));
        res.json({ facility: facilityRes.rows[0], posts: postsRes.rows, specialties, is_admin });
    } catch (e) {
        console.error('getFacilityProfile error:', e);
        res.status(500).json({ error: 'Failed' });
    }
};

const addFacilityPost = async (req, res) => {
    try {
        const { facilityId } = req.params;
        const { title, content, post_type, event_date } = req.body;
        const checkRes = await pool.query(`SELECT s.owner_id FROM university_facilities f JOIN shops s ON f.university_id = s.id WHERE f.id = $1`, [facilityId]);
        const isAuthorized = req.user.role === 'admin' || String(checkRes.rows[0].owner_id) === String(req.user.userId);
        if (!isAuthorized) return res.status(403).json({ error: 'Unauthorized' });

        const { uploadToSupabase } = require('../utils/storage');
        let urls = [];
        if (req.files) urls = await Promise.all(req.files.map(f => uploadToSupabase(f.buffer, f.originalname, f.mimetype)));

        const result = await pool.query(`INSERT INTO facility_posts (facility_id, user_id, title, content, post_type, event_date, media_urls, media_type) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`, [facilityId, req.user.userId, title, content, post_type || 'news', event_date || null, urls, urls.length > 0 ? 'image' : 'text']);
        res.status(201).json(result.rows[0]);
    } catch (e) {
        res.status(500).json({ error: 'Failed' });
    }
};

const addCollegeSpecialty = async (req, res) => {
    try {
        const { facilityId } = req.params;
        const { name, description, degree_level } = req.body;
        const checkRes = await pool.query(`SELECT s.owner_id, f.category FROM university_facilities f JOIN shops s ON f.university_id = s.id WHERE f.id = $1`, [facilityId]);
        if (checkRes.rows[0].category !== 'الكليات') return res.status(400).json({ error: 'Not a College' });

        const isAuthorized = req.user.role === 'admin' || String(checkRes.rows[0].owner_id) === String(req.user.userId);
        if (!isAuthorized) return res.status(403).json({ error: 'Unauthorized' });

        const result = await pool.query(`INSERT INTO university_specialties (facility_id, name, description, degree_level) VALUES ($1, $2, $3, $4) RETURNING *`, [facilityId, name, description, degree_level]);
        res.status(201).json(result.rows[0]);
    } catch (e) {
        res.status(500).json({ error: 'Failed' });
    }
};

const deleteUniversityFacility = async (req, res) => {
    try {
        const { facilityId } = req.params;
        const checkRes = await pool.query(`SELECT s.owner_id FROM university_facilities f JOIN shops s ON f.university_id = s.id WHERE f.id = $1`, [facilityId]);
        const isAuthorized = req.user.role === 'admin' || String(checkRes.rows[0].owner_id) === String(req.user.userId);
        if (!isAuthorized) return res.status(403).json({ error: 'Unauthorized' });

        await pool.query('DELETE FROM facility_posts WHERE facility_id = $1', [facilityId]);
        await pool.query('DELETE FROM university_specialties WHERE facility_id = $1', [facilityId]);
        await pool.query('DELETE FROM university_facilities WHERE id = $1', [facilityId]);
        res.json({ message: 'Deleted' });
    } catch (e) {
        res.status(500).json({ error: 'Failed' });
    }
};

const updateUniversityFacility = async (req, res) => {
    try {
        const { facilityId } = req.params;
        const { name, description, icon } = req.body;
        const userId = req.user.userId || req.user.id;
        const userRole = req.user.role;

        const checkRes = await pool.query(`
            SELECT f.*, s.owner_id
            FROM university_facilities f
            JOIN shops s ON f.university_id = s.id
            WHERE f.id = $1
        `, [facilityId]);

        if (checkRes.rows.length === 0) return res.status(404).json({ error: 'Facility not found' });

        const isAuthorized = userRole === 'admin' || String(checkRes.rows[0].owner_id) === String(userId);
        if (!isAuthorized) {
            console.warn(`Unauthorized update attempt by user ${userId} for facility ${facilityId}`);
            return res.status(403).json({ error: 'Unauthorized' });
        }

        const buildAndRunQuery = async (includeCustomFields) => {
            let queryParts = [];
            let vals = [];
            let idx = 1;

            if (name !== undefined) { queryParts.push(`name = $${idx++}`); vals.push(name); }
            if (description !== undefined) { queryParts.push(`description = $${idx++}`); vals.push(description); }

            const { uploadToCloud } = require('../utils/storage');
            let finalIcon = icon;

            if (req.files && req.files.icon_file) {
                finalIcon = await uploadToCloud(req.files.icon_file[0].buffer, req.files.icon_file[0].originalname, req.files.icon_file[0].mimetype);
            }

            if (finalIcon !== undefined) {
                queryParts.push(`icon = $${idx++}`);
                vals.push(finalIcon);
            }

            if (req.files && req.files.cover_file) {
                const url = await uploadToCloud(req.files.cover_file[0].buffer, req.files.cover_file[0].originalname, req.files.cover_file[0].mimetype);
                queryParts.push(`cover_background = $${idx++}`);
                vals.push(url);
            }

            if (includeCustomFields) {
                const fields = ['icon_size', 'text_size', 'min_zoom', 'text_min_zoom'];
                fields.forEach(field => {
                    if (req.body[field] !== undefined) {
                        queryParts.push(`${field} = $${idx++}`);
                        let val = req.body[field];
                        if (val === '') {
                            val = null;
                        } else if (['icon_size', 'text_size'].includes(field)) {
                            val = (val === null || isNaN(parseInt(val))) ? null : parseInt(val);
                        } else if (['min_zoom', 'text_min_zoom'].includes(field)) {
                            val = (val === null || isNaN(parseFloat(val))) ? null : parseFloat(val);
                        }
                        vals.push(val);
                    }
                });
            }

            if (queryParts.length === 0) return { noChanges: true };

            vals.push(facilityId);
            const result = await pool.query(`UPDATE university_facilities SET ${queryParts.join(', ')} WHERE id = $${idx} RETURNING *`, vals);
            return result.rows[0];
        };

        let updatedFacility;
        try {
            updatedFacility = await buildAndRunQuery(true);
        } catch (dbErr) {
            console.warn("Failed to update facility with custom size/zoom settings, retrying with standard fields:", dbErr.message);
            updatedFacility = await buildAndRunQuery(false);
        }

        if (updatedFacility && updatedFacility.noChanges) {
            return res.json(checkRes.rows[0]);
        }

        res.json(updatedFacility);
    } catch (e) {
        console.error('Update facility error:', e);
        res.status(500).json({ error: 'Failed to update facility' });
    }
};

const getFollowedUniversitiesFacilities = async (req, res) => {
    try {
        const userId = req.user.id || req.user.userId;
        const result = await pool.query(`SELECT f.*, s.name as university_name FROM university_facilities f JOIN shops s ON f.university_id = s.id JOIN shop_followers sf ON s.id = sf.shop_id WHERE sf.user_id = $1 AND s.is_hidden = FALSE ORDER BY f.category, f.name`, [userId]);
        res.json({ facilities: result.rows });
    } catch (e) {
        res.status(500).json({ error: 'Failed' });
    }
};

/* ============================================================
   استيراد محلّات من ملفّ GeoJSON
   ============================================================ */

/* سقف الدفعة. الاستيراد يُراجَع بالعين قبل النشر، ومن يراجع ثلاث مئة
   معلم في شاشة واحدة لا يراجع — فالسقف حدٌّ عمليّ لا تقنيّ فقط */
const MAX_IMPORT = 300;

/* ‎is_hidden‎ أُضيف خارج الترحيلات، فوجوده غير مضمون في كل نشر.
   والعمود هو ما يُظهر المحلّ على الخريطة، فلا نفترضه: نفحصه */
const hasHiddenFlag = makeColumnProbe('shops', 'is_hidden');

/**
 * ينشئ محلّات دفعةً واحدة.
 *
 * للأدمن العام وحده: إضافة مئة معلم بضغطة أثرٌ واسع لا يُمنح لصاحب
 * محلّ.
 *
 * والدفعة لا تسقط كلّها لأنّ معلماً واحداً فاسد الإحداثيات: كل عنصر
 * له نتيجته، وما صحّ يُحفظ. ومن راجع ثلاثين معلماً ثمّ خسرها جميعاً
 * بسبب واحد لن يُراجع ثانيةً.
 */
const bulkCreateShops = async (req, res) => {
    const client = await pool.connect();

    try {
        if (req.user?.role !== 'admin') {
            return res.status(403).json({ error: 'الاستيراد الجماعي للأدمن العام' });
        }

        let items;
        try {
            items = JSON.parse(req.body.items || '[]');
        } catch {
            return res.status(400).json({ error: 'قائمة المعالم غير مقروءة' });
        }

        if (!Array.isArray(items) || !items.length) {
            return res.status(400).json({ error: 'لا معالم في الطلب' });
        }
        if (items.length > MAX_IMPORT) {
            return res.status(400).json({ error: `الحدّ ${MAX_IMPORT} معلماً في الدفعة` });
        }

        /* الصور تأتي بأسماء حقول تحمل ترتيب صاحبها: ‎img_<index>‎.
           فلا بيانٌ موازٍ قد يختلّ ترتيبه عن ترتيب الملفّات */
        const shots = new Map();
        for (const file of (Array.isArray(req.files) ? req.files : [])) {
            const match = /^img_(\d{1,3})$/.exec(file.fieldname || '');
            if (match && file.buffer?.length) shots.set(parseInt(match[1], 10), file);
        }

        const withHidden = await hasHiddenFlag();

        const made = [];
        const skipped = [];

        await client.query('BEGIN');

        for (let i = 0; i < items.length; i++) {
            const item = items[i] || {};

            const name = String(item.name || '').trim();
            const lat = parseFloat(item.latitude);
            const lng = parseFloat(item.longitude);

            if (!name) { skipped.push({ index: i, why: 'بلا اسم' }); continue; }
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
                skipped.push({ index: i, name, why: 'إحداثيات غير صالحة' });
                continue;
            }
            if (Math.abs(lat) > 90 || Math.abs(lng) > 180) {
                skipped.push({ index: i, name, why: 'إحداثيات خارج نطاق الأرض' });
                continue;
            }

            // الصورة تُرفع هنا لا قبل الحلقة: معلمٌ يُتجاوَز لا تُرفع صورته
            let picture = null;
            const shot = shots.get(i);
            if (shot) {
                try {
                    picture = await uploadToCloud(shot.buffer, shot.originalname, shot.mimetype);
                } catch (shotErr) {
                    // صورةٌ تفشل لا تُسقط المعلم: يُنشأ بلا صورة ويُقال
                    console.error('Bulk import image error:', shotErr.message);
                    skipped.push({ index: i, name, why: 'تعذّر رفع الصورة — أُنشئ بلا صورة', soft: true });
                }
            }

            const columns = ['name', 'latitude', 'longitude', 'category', 'profile_picture'];
            const values = [
                name.slice(0, 200),
                lat,
                lng,
                String(item.category || 'General').slice(0, 80),
                picture
            ];

            if (withHidden) { columns.push('is_hidden'); values.push(false); }

            const marks = values.map((_, at) => `$${at + 1}`).join(', ');
            const inserted = await client.query(
                `INSERT INTO shops (${columns.join(', ')}) VALUES (${marks})
                 RETURNING id, name, category, latitude, longitude, profile_picture`,
                values
            );

            made.push({ index: i, ...inserted.rows[0] });
        }

        await client.query('COMMIT');

        const hard = skipped.filter(entry => !entry.soft).length;
        res.json({
            success: true,
            created: made.length,
            shops: made,
            skipped,
            message: made.length
                ? `أُضيف ${made.length} معلماً${hard ? ` · ${hard} تُجاوز` : ''}`
                : 'لم يُضَف شيء — راجع الأسباب'
        });
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        console.error('Bulk create shops error:', error);
        res.status(500).json({ error: 'تعذّر الاستيراد' });
    } finally {
        client.release();
    }
};

/* ============================================================
   مشاركة المنشورات مع المحلّات
   ============================================================ */

/**
 * أقرب المحلّات إلى موضع الصورة.
 *
 * من يصوّر أمام محلّ يريد ذلك المحلّ في أعلى القائمة لا أن يبحث
 * عنه بالاسم. فالترتيب بالمسافة من موضع الصورة نفسها لا من موضع
 * الهاتف الآن — قد تُنشر صورة بعد أن يبتعد صاحبها.
 */
const getNearbyShops = async (req, res) => {
    try {
        const lat = parseFloat(req.query.latitude);
        const lng = parseFloat(req.query.longitude);

        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
            return res.status(400).json({ error: 'الموضع مطلوب' });
        }

        const radius = Math.min(20000, Math.max(50, parseInt(req.query.radius, 10) || 1500));
        const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));

        const result = await pool.query(`
            SELECT id, name, category, profile_picture,
                   latitude, longitude,
                   ST_Distance(
                       ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography,
                       ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
                   ) AS distance
            FROM shops
            WHERE is_hidden = FALSE
              AND latitude IS NOT NULL AND longitude IS NOT NULL
              AND ST_DWithin(
                      ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography,
                      ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
                      $3
                  )
            ORDER BY distance ASC
            LIMIT $4
        `, [lng, lat, radius, limit]);

        res.json({
            shops: result.rows.map(row => ({ ...row, distance: Math.round(Number(row.distance)) }))
        });
    } catch (error) {
        console.error('Nearby shops error:', error);
        res.status(500).json({ error: 'تعذّر تحميل المحلّات القريبة' });
    }
};

/**
 * المشاركات الواردة إلى محلّ.
 *
 * صاحب المحلّ يرى المعلّق والمقبول، وغيره لا يرى إلّا المقبول:
 * منشورٌ رُفض أو لم يُنظر فيه بعد ليس من محتوى الصفحة.
 *
 * والمنتهي يُعرض هنا ولو اختفى عن الخريطة: المشاركة المقبولة صارت
 * من محتوى المحلّ، ولا معنى لأن تذوي بعد يوم.
 */
const getShopShares = async (req, res) => {
    try {
        const shopId = parseInt(req.params.id, 10);
        if (Number.isNaN(shopId)) return res.status(400).json({ error: 'معرّف غير صالح' });

        const shopRow = await pool.query('SELECT owner_id FROM shops WHERE id = $1', [shopId]);
        if (!shopRow.rows.length) return res.status(404).json({ error: 'المحل غير موجود' });

        const userId = req.user?.userId || null;
        const manages = Boolean(userId)
            && (req.user.role === 'admin' || shopRow.rows[0].owner_id === userId);

        const result = await pool.query(`
            SELECT
                t.id, t.status, t.created_at AS shared_at, t.decided_at,
                p.id AS post_id, p.content, p.image_url, p.media_urls, p.media_type,
                ST_X(p.location::geometry) AS longitude,
                ST_Y(p.location::geometry) AS latitude,
                p.address, p.created_at,
                u.id AS user_id, u.username, u.full_name, u.profile_picture
            FROM post_shop_tags t
            JOIN posts p ON p.id = t.post_id
            JOIN users u ON u.id = p.user_id
            WHERE t.shop_id = $1
              AND ($2::boolean OR t.status = 'approved')
            ORDER BY
                CASE WHEN t.status = 'pending' THEN 0 ELSE 1 END,
                t.created_at DESC
            LIMIT 120
        `, [shopId, manages]);

        res.json({
            manages,
            pending_count: result.rows.filter(r => r.status === 'pending').length,
            shares: result.rows
        });
    } catch (error) {
        console.error('Get shop shares error:', error);
        res.status(500).json({ error: 'تعذّر تحميل المشاركات' });
    }
};

/** قبول مشاركة أو رفضها — لصاحب المحلّ أو الأدمن العام */
const decideShare = async (req, res) => {
    try {
        const shopId = parseInt(req.params.id, 10);
        const tagId = parseInt(req.params.tagId, 10);
        if (Number.isNaN(shopId) || Number.isNaN(tagId)) {
            return res.status(400).json({ error: 'معرّف غير صالح' });
        }

        if (!(await assertShopAccess(shopId, req, res))) return;

        const status = String(req.body.status || '').trim();
        if (!['approved', 'rejected'].includes(status)) {
            return res.status(400).json({ error: 'القرار إمّا قبول أو رفض' });
        }

        /* الشرط على ‎shop_id‎ كذلك لا على المعرّف وحده: وإلّا قرّر
           صاحبُ محلٍّ في مشاركةِ محلٍّ آخر بتمرير معرّف ليس له */
        const result = await pool.query(`
            UPDATE post_shop_tags
            SET status = $1, decided_by = $2, decided_at = NOW()
            WHERE id = $3 AND shop_id = $4
            RETURNING id, status, post_id
        `, [status, req.user.userId, tagId, shopId]);

        if (!result.rows.length) return res.status(404).json({ error: 'المشاركة غير موجودة' });

        res.json({
            success: true,
            ...result.rows[0],
            message: status === 'approved' ? 'نُشرت المشاركة في صفحة المحل' : 'رُفضت المشاركة'
        });
    } catch (error) {
        console.error('Decide share error:', error);
        res.status(500).json({ error: 'تعذّر تنفيذ القرار' });
    }
};

const getAllShopsMap = async (req, res) => {
    try {
        let shopsRes;
        try {
            shopsRes = await pool.query("SELECT id, name, category, profile_picture, cover_picture, custom_design, hidden_sections, latitude, longitude, floor, parent_shop_id, is_locked, icon_size, text_size, min_zoom, text_min_zoom, 'shop' as type FROM shops WHERE is_hidden = FALSE");
        } catch (dbErr) {
            console.warn("Database error querying custom shop sizes/zooms, falling back to standard columns:", dbErr.message);
            const rawShopsRes = await pool.query("SELECT id, name, category, profile_picture, cover_picture, custom_design, hidden_sections, latitude, longitude, floor, parent_shop_id, is_locked, 'shop' as type FROM shops WHERE is_hidden = FALSE");
            shopsRes = {
                rows: rawShopsRes.rows.map(row => ({
                    ...row,
                    icon_size: null,
                    text_size: null,
                    min_zoom: null,
                    text_min_zoom: null
                }))
            };
        }

        let facilitiesRes;
        try {
            facilitiesRes = await pool.query("SELECT id, name, category, icon, latitude, longitude, university_id as parent_shop_id, FALSE as is_locked, icon_size, text_size, min_zoom, text_min_zoom, 'facility' as type FROM university_facilities");
        } catch (dbErr) {
            console.warn("Database error querying facility custom sizes/zooms, falling back to standard columns:", dbErr.message);
            const rawFacilitiesRes = await pool.query("SELECT id, name, category, icon, latitude, longitude, university_id as parent_shop_id, FALSE as is_locked, 'facility' as type FROM university_facilities");
            facilitiesRes = {
                rows: rawFacilitiesRes.rows.map(row => ({
                    ...row,
                    icon_size: null,
                    text_size: null,
                    min_zoom: null,
                    text_min_zoom: null
                }))
            };
        }

        res.json({
            shops: shopsRes.rows,
            facilities: facilitiesRes.rows,
            all: [...shopsRes.rows, ...facilitiesRes.rows]
        });
    } catch (e) {
        console.error('getAllShopsMap error:', e);
        res.status(500).json({ error: 'Failed' });
    }
};

const getMunicipalityItems = async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM municipality_items WHERE municipality_id = $1 AND is_active = TRUE ORDER BY section, created_at DESC', [req.params.id]);
        const grouped = {};
        const sections = ['live_streams', 'public_squares', 'public_parks', 'services', 'tourism', 'culture'];
        sections.forEach(s => grouped[s] = []);
        result.rows.forEach(item => { if (grouped[item.section]) grouped[item.section].push(item); });
        res.json({ items: result.rows, grouped });
    } catch (e) {
        res.status(500).json({ error: 'Failed' });
    }
};

const addMunicipalityItem = async (req, res) => {
    try {
        if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
        const { name, section, latitude, longitude, description } = req.body;
        let image_url = null;
        if (req.file) {
            const { uploadToCloud } = require('../utils/storage');
            image_url = await uploadToCloud(req.file.buffer, req.file.originalname, req.file.mimetype);
        }
        const result = await pool.query(`INSERT INTO municipality_items (municipality_id, name, section, latitude, longitude, image_url, description, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`, [req.params.id, name, section, latitude, longitude, image_url, description, req.user.userId]);
        res.json(result.rows[0]);
    } catch (e) {
        res.status(500).json({ error: 'Failed' });
    }
};

const deleteMunicipalityItem = async (req, res) => {
    try {
        if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
        await pool.query('DELETE FROM municipality_items WHERE id = $1', [req.params.itemId]);
        res.json({ message: 'Deleted' });
    } catch (e) {
        res.status(500).json({ error: 'Failed' });
    }
};

const getShopPanoramas = async (req, res) => {
    try {
        const { id } = req.params;
        const result = await pool.query('SELECT * FROM university_panoramas WHERE shop_id = $1 ORDER BY order_index ASC, created_at ASC', [id]);
        const panoramas = result.rows;

        if (panoramas.length > 0) {
            const ids = panoramas.map(p => p.id);
            const hsRes = await pool.query('SELECT * FROM panorama_hotspots WHERE panorama_id = ANY($1) ORDER BY id ASC', [ids]);
            const hotspotsByPanorama = {};
            for (const hs of hsRes.rows) {
                if (!hotspotsByPanorama[hs.panorama_id]) hotspotsByPanorama[hs.panorama_id] = [];
                hotspotsByPanorama[hs.panorama_id].push(hs);
            }
            for (const pano of panoramas) {
                pano.hotspots = hotspotsByPanorama[pano.id] || [];
            }
        }

        res.json({ panoramas });
    } catch (e) {
        console.error('getShopPanoramas error:', e);
        res.status(500).json({ error: 'Failed to get panoramas' });
    }
};

const addShopPanorama = async (req, res) => {
    try {
        const { id } = req.params;
        const { title, thumbnail_url, equirect_url } = req.body;
        const { uploadToCloud } = require('../utils/storage');

        const shopRes = await pool.query('SELECT owner_id FROM shops WHERE id = $1', [id]);
        if (shopRes.rows.length === 0) return res.status(404).json({ error: 'Shop not found' });

        let finalThumbnailUrl = thumbnail_url;
        let finalEquirectUrl = equirect_url;

        if (req.files) {
            if (req.files.thumbnail_file) {
                const file = req.files.thumbnail_file[0];
                finalThumbnailUrl = await uploadToCloud(file.buffer, file.originalname, file.mimetype);
            }
            if (req.files.equirect_file) {
                const file = req.files.equirect_file[0];
                finalEquirectUrl = await uploadToCloud(file.buffer, file.originalname, file.mimetype);
            }
        }

        if (!finalEquirectUrl) {
            return res.status(400).json({ error: 'Equirectangular image/URL is required' });
        }

        if (!finalThumbnailUrl) finalThumbnailUrl = finalEquirectUrl;

        const orderRes = await pool.query('SELECT COALESCE(MAX(order_index), -1) + 1 AS next_order FROM university_panoramas WHERE shop_id = $1', [id]);
        const nextOrder = orderRes.rows[0].next_order;

        const result = await pool.query(
            `INSERT INTO university_panoramas (shop_id, title, thumbnail_url, equirect_url, order_index)
             VALUES ($1, $2, $3, $4, $5) RETURNING *`,
            [id, title, finalThumbnailUrl, finalEquirectUrl, nextOrder]
        );
        res.status(201).json({ ...result.rows[0], hotspots: [] });
    } catch (e) {
        console.error('addShopPanorama error:', e);
        res.status(500).json({ error: 'Failed to add panorama' });
    }
};

const deleteShopPanorama = async (req, res) => {
    try {
        const { panoramaId } = req.params;

        const panoRes = await pool.query('SELECT shop_id FROM university_panoramas WHERE id = $1', [panoramaId]);
        if (panoRes.rows.length === 0) return res.status(404).json({ error: 'Panorama not found' });

        await pool.query('DELETE FROM university_panoramas WHERE id = $1', [panoramaId]);
        res.json({ message: 'Panorama deleted successfully' });
    } catch (e) {
        console.error('deleteShopPanorama error:', e);
        res.status(500).json({ error: 'Failed to delete panorama' });
    }
};

const reorderShopPanoramas = async (req, res) => {
    try {
        const { orderedIds } = req.body; // array of panorama ids in desired order
        if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
            return res.status(400).json({ error: 'orderedIds array is required' });
        }

        await Promise.all(orderedIds.map((panoramaId, index) =>
            pool.query('UPDATE university_panoramas SET order_index = $1 WHERE id = $2', [index, panoramaId])
        ));

        res.json({ message: 'Order updated' });
    } catch (e) {
        console.error('reorderShopPanoramas error:', e);
        res.status(500).json({ error: 'Failed to reorder panoramas' });
    }
};

const addPanoramaHotspot = async (req, res) => {
    try {
        const { panoramaId } = req.params;
        const { type, pos_x, pos_y, label, value, target_panorama_id, image_url } = req.body;
        const { uploadToCloud } = require('../utils/storage');

        const panoRes = await pool.query('SELECT id FROM university_panoramas WHERE id = $1', [panoramaId]);
        if (panoRes.rows.length === 0) return res.status(404).json({ error: 'Panorama not found' });

        if (pos_x === undefined || pos_y === undefined) {
            return res.status(400).json({ error: 'pos_x and pos_y are required' });
        }

        let imageUrl = image_url || null;
        if (req.file) {
            imageUrl = await uploadToCloud(req.file.buffer, req.file.originalname, req.file.mimetype);
        }

        const result = await pool.query(
            `INSERT INTO panorama_hotspots (panorama_id, type, pos_x, pos_y, label, value, image_url, target_panorama_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
            [panoramaId, type || 'info', pos_x, pos_y, label || null, value || null, imageUrl, target_panorama_id || null]
        );
        res.status(201).json(result.rows[0]);
    } catch (e) {
        console.error('addPanoramaHotspot error:', e);
        res.status(500).json({ error: 'Failed to add hotspot' });
    }
};

const updatePanoramaHotspot = async (req, res) => {
    try {
        const { hotspotId } = req.params;
        const { type, pos_x, pos_y, label, value, target_panorama_id, image_url } = req.body;
        const { uploadToCloud } = require('../utils/storage');

        const existingRes = await pool.query('SELECT * FROM panorama_hotspots WHERE id = $1', [hotspotId]);
        if (existingRes.rows.length === 0) return res.status(404).json({ error: 'Hotspot not found' });
        const existing = existingRes.rows[0];

        let imageUrl = image_url !== undefined ? (image_url || null) : existing.image_url;
        if (req.file) {
            imageUrl = await uploadToCloud(req.file.buffer, req.file.originalname, req.file.mimetype);
        }

        const targetId = target_panorama_id === '' ? null : (target_panorama_id ?? existing.target_panorama_id);

        const result = await pool.query(
            `UPDATE panorama_hotspots
             SET type = $1, pos_x = $2, pos_y = $3, label = $4, value = $5, image_url = $6, target_panorama_id = $7
             WHERE id = $8 RETURNING *`,
            [
                type ?? existing.type,
                pos_x ?? existing.pos_x,
                pos_y ?? existing.pos_y,
                label ?? existing.label,
                value ?? existing.value,
                imageUrl,
                targetId,
                hotspotId
            ]
        );
        res.json(result.rows[0]);
    } catch (e) {
        console.error('updatePanoramaHotspot error:', e);
        res.status(500).json({ error: 'Failed to update hotspot' });
    }
};

const deletePanoramaHotspot = async (req, res) => {
    try {
        const { hotspotId } = req.params;
        await pool.query('DELETE FROM panorama_hotspots WHERE id = $1', [hotspotId]);
        res.json({ message: 'Hotspot deleted successfully' });
    } catch (e) {
        console.error('deletePanoramaHotspot error:', e);
        res.status(500).json({ error: 'Failed to delete hotspot' });
    }
};

/**
 * فحص مخطّط قاعدة البيانات مرة واحدة وتخزين النتيجة.
 * بعض البيئات لا تملك كل الأعمدة (parent_shop_id / is_hidden / floor)
 * ولا جدول مرافق الجامعات، فنبني الاستعلام حسب المتاح بدل الفشل.
 */
let searchSchemaCache = null;

const getSearchSchema = async () => {
    if (searchSchemaCache) return searchSchemaCache;

    const [cols, tables] = await Promise.all([
        pool.query(`
            SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name IN ('shops', 'shop_products')
        `),
        pool.query(`
            SELECT table_name FROM information_schema.tables
            WHERE table_schema = 'public'
              AND table_name IN ('university_facilities', 'shop_product_categories', 'shop_followers')
        `)
    ]);

    const columnSet = new Set(cols.rows.map(r => r.column_name));
    const tableSet = new Set(tables.rows.map(r => r.table_name));

    searchSchemaCache = {
        hasParent: columnSet.has('parent_shop_id'),
        hasHidden: columnSet.has('is_hidden'),
        hasFloor: columnSet.has('floor'),
        hasBio: columnSet.has('bio'),
        hasProductImages: columnSet.has('images'),
        hasProductCategoryId: columnSet.has('category_id'),
        hasFacilities: tableSet.has('university_facilities'),
        hasProductCategories: tableSet.has('shop_product_categories'),
        hasFollowers: tableSet.has('shop_followers')
    };

    return searchSchemaCache;
};

const smartSearch = async (req, res) => {
    try {
        const { query, priceMin, priceMax, priceExact, productQuery, limit } = req.query;
        const userId = req.user ? (req.user.id || req.user.userId) : null;

        const rawQuery = (productQuery || query || '').trim();
        if (!rawQuery) return res.json({ results: [], terms: [] });

        // توسيع الاستعلام: تطبيع عربي + مرادفات عربية/إنجليزية
        const { normalized, terms } = expandQuery(rawQuery);
        if (!terms.length) return res.json({ results: [], terms: [] });

        const schema = await getSearchSchema();

        const patterns = terms.map(t => `%${t}%`);
        const maxRows = Math.min(parseInt(limit, 10) || 40, 60);

        const params = [patterns, normalized];
        let idx = 3;

        // فلاتر السعر (اختيارية)
        let priceCondition = '';
        if (priceExact !== undefined && priceExact !== '') {
            priceCondition = ` AND p.price = $${idx++}`;
            params.push(parseFloat(priceExact));
        } else {
            if (priceMin !== undefined && priceMin !== '') {
                priceCondition += ` AND p.price >= $${idx++}`;
                params.push(parseFloat(priceMin));
            }
            if (priceMax !== undefined && priceMax !== '') {
                priceCondition += ` AND p.price <= $${idx++}`;
                params.push(parseFloat(priceMax));
            }
        }

        let isFollowedShop = 'FALSE';
        let isFollowedUni = 'FALSE';
        if (userId && schema.hasFollowers) {
            const userIdx = idx++;
            params.push(parseInt(userId, 10));
            isFollowedShop = `EXISTS(SELECT 1 FROM shop_followers WHERE shop_id = s.id AND user_id = $${userIdx}::int)`;
            isFollowedUni = `EXISTS(SELECT 1 FROM shop_followers WHERE shop_id = f.university_id AND user_id = $${userIdx}::int)`;
        }

        // أعمدة قد لا تكون موجودة في كل البيئات
        const parentIdCol = schema.hasParent ? 's.parent_shop_id' : 'NULL::int';
        const parentNameCol = schema.hasParent ? 'parent.name' : 'NULL::text';
        const parentJoin = schema.hasParent ? 'LEFT JOIN shops parent ON s.parent_shop_id = parent.id' : '';
        const floorCol = schema.hasFloor ? 's.floor' : 'NULL::text';
        const visible = schema.hasHidden ? 's.is_hidden = FALSE' : 'TRUE';
        const productImagesCol = schema.hasProductImages ? 'p.images' : `'[]'::jsonb`;

        const prodCatJoin = schema.hasProductCategories && schema.hasProductCategoryId
            ? 'LEFT JOIN shop_product_categories pc ON pc.id = p.category_id' : '';
        const prodCatCol = prodCatJoin ? 'pc.name' : 'NULL::text';

        const nShopName = sqlNormalize('s.name');
        const nShopCat = sqlNormalize('s.category');
        const nShopBio = schema.hasBio ? sqlNormalize('s.bio') : `''`;
        const nProdName = sqlNormalize('p.name');
        const nProdDesc = sqlNormalize('p.description');
        const nProdCat = prodCatJoin ? sqlNormalize('pc.name') : `''`;

        // درجة الصلة: تطابق كامل > يبدأ بـ > يحتوي، والاسم أهم من الوصف
        const score = (nameExpr, catExpr, descExpr) => `
            (CASE WHEN ${nameExpr} = $2 THEN 100
                  WHEN ${nameExpr} LIKE $2 || '%' THEN 70
                  WHEN ${nameExpr} LIKE ANY($1::text[]) THEN 45
                  ELSE 0 END)
          + (CASE WHEN ${catExpr} LIKE ANY($1::text[]) THEN 20 ELSE 0 END)
          + (CASE WHEN ${descExpr} LIKE ANY($1::text[]) THEN 8 ELSE 0 END)`;

        const shopsCte = `
            SELECT s.id, s.name, s.category, s.profile_picture,
                   s.latitude, s.longitude, ${floorCol} AS floor, ${parentIdCol} AS parent_shop_id,
                   ${parentNameCol} AS parent_shop_name,
                   ${isFollowedShop} AS is_followed,
                   NULL::numeric AS product_price, NULL::text AS product_name,
                   NULL::text AS product_description, NULL::text AS product_image_url,
                   NULL::jsonb AS product_images, NULL::text AS product_category,
                   NULL::int AS product_id, 'shop' AS result_type,
                   ${score(nShopName, nShopCat, nShopBio)} AS relevance
            FROM shops s
            ${parentJoin}
            WHERE ${visible}
              AND (${nShopName} LIKE ANY($1::text[])
                OR ${nShopCat} LIKE ANY($1::text[])
                ${schema.hasBio ? `OR ${nShopBio} LIKE ANY($1::text[])` : ''})
            LIMIT 40`;

        const productsCte = `
            SELECT s.id, s.name, s.category, s.profile_picture,
                   s.latitude, s.longitude, ${floorCol} AS floor, ${parentIdCol} AS parent_shop_id,
                   ${parentNameCol} AS parent_shop_name,
                   ${isFollowedShop} AS is_followed,
                   p.price AS product_price, p.name AS product_name,
                   p.description AS product_description, p.image_url AS product_image_url,
                   ${productImagesCol} AS product_images, ${prodCatCol} AS product_category,
                   p.id AS product_id, 'product' AS result_type,
                   ${score(nProdName, nProdCat, nProdDesc)} AS relevance
            FROM shop_products p
            JOIN shops s ON p.shop_id = s.id
            ${parentJoin}
            ${prodCatJoin}
            WHERE ${visible}
              AND (${nProdName} LIKE ANY($1::text[])
                OR ${nProdDesc} LIKE ANY($1::text[])
                ${prodCatJoin ? `OR ${nProdCat} LIKE ANY($1::text[])` : ''})
              ${priceCondition}
            LIMIT 60`;

        const facilitiesCte = schema.hasFacilities ? `
            SELECT f.id, f.name, f.category, NULL::text AS profile_picture,
                   f.latitude, f.longitude, NULL::text AS floor,
                   f.university_id AS parent_shop_id,
                   s.name AS parent_shop_name,
                   ${isFollowedUni} AS is_followed,
                   NULL::numeric AS product_price, NULL::text AS product_name,
                   NULL::text AS product_description, NULL::text AS product_image_url,
                   NULL::jsonb AS product_images, NULL::text AS product_category,
                   NULL::int AS product_id, 'facility' AS result_type,
                   ${score(sqlNormalize('f.name'), sqlNormalize('f.category'), `''`)} AS relevance
            FROM university_facilities f
            JOIN shops s ON f.university_id = s.id
            WHERE ${visible}
              AND (${sqlNormalize('f.name')} LIKE ANY($1::text[])
                OR ${sqlNormalize('f.category')} LIKE ANY($1::text[]))
            LIMIT 20` : null;

        // كل فرع بين قوسين: Postgres لا يقبل LIMIT مباشرةً قبل UNION
        const unionParts = [shopsCte, productsCte].map(part => `(${part})`);
        if (facilitiesCte) unionParts.push(`(${facilitiesCte})`);

        const sql = `
            SELECT * FROM (
                ${unionParts.join('\n                UNION ALL\n')}
            ) merged
            WHERE relevance > 0
            ORDER BY relevance DESC, product_price ASC NULLS LAST
            LIMIT ${maxRows}
        `;

        const result = await pool.query(sql, params);

        const shopsMap = {};
        const facilities = [];

        for (const row of result.rows) {
            if (row.result_type === 'facility') {
                facilities.push({
                    id: row.id,
                    name: row.name,
                    category: row.category,
                    latitude: row.latitude,
                    longitude: row.longitude,
                    parent_shop_name: row.parent_shop_name,
                    is_followed: row.is_followed,
                    relevance: Number(row.relevance) || 0,
                    result_type: 'facility'
                });
                continue;
            }

            if (!shopsMap[row.id]) {
                shopsMap[row.id] = {
                    id: row.id,
                    name: row.name,
                    category: row.category,
                    profile_picture: row.profile_picture,
                    latitude: row.latitude,
                    longitude: row.longitude,
                    floor: row.floor,
                    parent_shop_id: row.parent_shop_id,
                    parent_shop_name: row.parent_shop_name,
                    is_followed: row.is_followed,
                    relevance: Number(row.relevance) || 0,
                    products: [],
                    result_type: 'shop'
                };
            }

            shopsMap[row.id].relevance = Math.max(
                shopsMap[row.id].relevance,
                Number(row.relevance) || 0
            );

            if (row.result_type === 'product' && row.product_id) {
                let images = [];
                if (Array.isArray(row.product_images)) {
                    images = row.product_images.filter(Boolean);
                } else if (typeof row.product_images === 'string') {
                    try { images = (JSON.parse(row.product_images) || []).filter(Boolean); } catch { images = []; }
                }
                if (!images.length && row.product_image_url) images = [row.product_image_url];

                shopsMap[row.id].products.push({
                    id: row.product_id,
                    name: row.product_name,
                    description: row.product_description,
                    price: row.product_price,
                    category: row.product_category,
                    image_url: row.product_image_url || images[0] || null,
                    images
                });
            }
        }

        // المحلات التي طابقت بمنتج تُعرض أولاً، ثم الأعلى صلة
        const mergedResults = [...Object.values(shopsMap), ...facilities]
            .sort((a, b) => {
                const aProducts = (a.products?.length || 0) > 0 ? 1 : 0;
                const bProducts = (b.products?.length || 0) > 0 ? 1 : 0;
                if (aProducts !== bProducts) return bProducts - aProducts;
                return (b.relevance || 0) - (a.relevance || 0);
            });

        res.json({ results: mergedResults, terms });
    } catch (error) {
        console.error('Smart search error:', error);
        res.status(500).json({ error: 'Smart search failed: ' + error.message });
    }
};

module.exports = {
    getShopBarcodes,
    lookupShopBarcode,
    saveShopBarcode,
    deleteShopBarcode,
    getShopInvoices,
    createShopInvoice,
    updateShopInvoice,
    deleteShopInvoice,
    searchShops,
    followShop,
    unfollowShop,
    getFollowedShops,
    createShop,
    getShopProfile,
    updateShopProfile,
    updateShopImages,
    createShopPost,
    addProduct,
    updateProduct,
    deleteProduct,
    getProductCategories,
    addProductCategory,
    updateProductCategory,
    deleteProductCategory,
    assignShopOwner,
    removeShopOwner,
    getManagedShops,
    sendNotificationToFollowers,
    addShopDriver,
    getShopDrivers,
    removeShopDriver,
    requestTaxi,
    getShopRequests,
    updateRequestStatus,
    getFollowedUniversitiesFacilities,
    deleteShop,
    deleteShopPost,
    togglePostLike,
    addPostComment,
    addUniversityFacility,
    addFacilityPost,
    addCollegeSpecialty,
    deleteUniversityFacility,
    updateUniversityFacility,
    addMunicipalityItem,
    deleteMunicipalityItem,
    addShopPanorama,
    deleteShopPanorama,
    reorderShopPanoramas,
    addPanoramaHotspot,
    updatePanoramaHotspot,
    deletePanoramaHotspot,
    smartSearch,
    getAllShopsMap,
    getNearbyShops,
    bulkCreateShops,
    getShopShares,
    decideShare,
    getUniversityFacilities,
    getFacilityProfile,
    getPostComments,
    getMunicipalityItems,
    getShopPanoramas,
    getPlacesGeoJSON,
    getPlacesVocab
};
