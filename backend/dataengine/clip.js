/* ============================================================================
   القصُّ بحدودٍ من المكتبة — «رحّل هذه الطبقة داخل محافظة نابلس فقط»
   ----------------------------------------------------------------------------
   مرحلتان، كلٌّ لغرض:
   ١) مصدرُ ArcGIS: نُرسل مضلّعاً مبسّطاً موسَّعاً قليلاً (esriSpatialRelIntersects)
      فيُسلّم الخادمُ ما داخل الحدود فقط بدل الطبقة كلّها (631 ألفاً → بضعة آلاف).
      التبسيطُ يُبقي الطلبَ صغيراً، والتوسيعُ يجعله مجموعةً شاملة: لا يضيع معلمٌ
      على الحافّة بسبب التبسيط.
   ٢) PostGIS: الحكمُ النهائيّ بالحدود الأصليّة الدقيقة — نُسقط ما جاء به التوسيع
      زائداً، ونقصّ الهندسة عند الحدّ إن طُلب.
   ============================================================================ */
const pool = require('../config/database');

const MAX_VERTICES = 1200;   // سقفٌ آمنٌ لحجم مضلّع الاستعلام عند خوادم ArcGIS

/* { layer: slug, ids: [معرّفات معالم الحدود] } ⇒ { layerName, ids, names, esri, bbox } */
async function resolveClip(clip, db = pool) {
    const slug = String((clip && clip.layer) || '').trim();
    const ids = [...new Set((Array.isArray(clip && clip.ids) ? clip.ids : [])
        .map((x) => parseInt(x, 10)).filter((x) => Number.isFinite(x) && x > 0))].slice(0, 300);
    if (!slug || !ids.length) throw new Error('حدّد طبقةَ الحدود ومعلماً واحداً منها على الأقلّ');

    const lr = await db.query('SELECT id, name_ar, geometry_type FROM geo_layers WHERE slug = $1', [slug]);
    if (!lr.rows.length) throw new Error(`طبقةُ الحدود «${slug}» غير موجودة في المكتبة`);
    const L = lr.rows[0];
    if (!/polygon/i.test(L.geometry_type || '')) throw new Error(`«${L.name_ar}» ليست طبقةَ مضلّعات — القصُّ يحتاج حدوداً مساحيّة`);

    const fr = await db.query(
        `SELECT id, COALESCE(name, 'معلم #' || id) AS name FROM geo_features
         WHERE layer_id = $1 AND id = ANY($2::bigint[]) ORDER BY name`, [L.id, ids]);
    if (!fr.rows.length) throw new Error('المعالمُ المختارة غير موجودة في طبقة الحدود');
    const got = fr.rows.map((r) => Number(r.id));

    /* تبسيطٌ متدرّج حتّى يصغر المضلّع تحت السقف. الوحدة درجات (4326):
       0.0002° ≈ 20 م. التوسيعُ بمرّةٍ ونصف من مقدار التبسيط يضمن الشمول. */
    let row = null;
    for (const tol of [0.0002, 0.0005, 0.001, 0.002, 0.004, 0.008, 0.016]) {
        const r = await db.query(
            `SELECT ST_AsGeoJSON(ST_ForcePolygonCW(g), 6) AS gj, ST_NPoints(g) AS n,
                    ST_XMin(g) xmin, ST_YMin(g) ymin, ST_XMax(g) xmax, ST_YMax(g) ymax
             FROM (SELECT ST_Buffer(ST_SimplifyPreserveTopology(
                          ST_Union(ST_CollectionExtract(ST_MakeValid(geom), 3)), $2), $2 * 1.5, 'quad_segs=2') AS g
                   FROM geo_features WHERE id = ANY($1::bigint[])) t`, [got, tol]);
        row = r.rows[0];
        if (row && row.gj && Number(row.n) <= MAX_VERTICES) break;
    }
    if (!row || !row.gj) throw new Error('تعذّر بناءُ مضلّع الحدود');

    /* GeoJSON ← Esri JSON. ST_ForcePolygonCW يعطي الحلقةَ الخارجيّة مع عقارب
       الساعة والثقوبَ عكسها — وهو اصطلاحُ Esri نفسُه، فلا قلبَ يدويّ. */
    const g = JSON.parse(row.gj);
    const rings = g.type === 'Polygon' ? g.coordinates
        : g.type === 'MultiPolygon' ? [].concat(...g.coordinates) : [];
    if (!rings.length) throw new Error('مضلّع الحدود فارغ');
    const esri = JSON.stringify({ rings, spatialReference: { wkid: 4326 } });

    return {
        layerSlug: slug, layerName: L.name_ar, ids: got, names: fr.rows.map((r) => r.name),
        esri, vertices: Number(row.n), bbox: [row.xmin, row.ymin, row.xmax, row.ymax].map(Number),
    };
}

/* داخل معاملة الترحيل: نسخةٌ مؤقّتةٌ من الحدود الدقيقة (كاملةً + مقسّمةً مفهرَسة)
   ودالّةُ قصٍّ آمنة. ON COMMIT DROP: تزول مع الإيداع أو التراجع. */
async function prepareClip(client, ids) {
    await client.query(
        `CREATE TEMP TABLE _clip_w ON COMMIT DROP AS
         SELECT ST_Union(ST_CollectionExtract(ST_MakeValid(geom), 3)) AS g FROM geo_features WHERE id = ANY($1::bigint[])`, [ids]);
    await client.query(`CREATE TEMP TABLE _clip_p ON COMMIT DROP AS SELECT ST_Subdivide(g, 256) AS g FROM _clip_w`);
    await client.query('CREATE INDEX ON _clip_p USING gist (g)');
    /* قصٌّ لا يُسقط المعاملة: هندسةٌ مصدرٍ شاذّةٌ ترمي استثناءً طوبولوجيّاً
       فتعود كما هي بدل أن تُفشل ترحيلاً من آلاف المعالم. */
    await client.query(
        `CREATE OR REPLACE FUNCTION pg_temp.pn_cut(a geometry, b geometry) RETURNS geometry AS $f$
         BEGIN
           IF ST_CoveredBy(a, b) THEN RETURN a; END IF;
           RETURN ST_CollectionExtract(ST_Intersection(ST_MakeValid(a), b), ST_Dimension(a) + 1);
         EXCEPTION WHEN OTHERS THEN RETURN a;
         END $f$ LANGUAGE plpgsql`);
}

/* أيُّ معالم الصفحة تقع فعلاً داخل الحدود الدقيقة — ما عداها جاء به التوسيع */
async function keepInside(client, features) {
    const geoms = features.map((f) => (f && f.geometry ? JSON.stringify(f.geometry) : null));
    const r = await client.query(
        `SELECT t.i FROM unnest($1::text[]) WITH ORDINALITY AS t(gj, i)
         WHERE t.gj IS NOT NULL AND EXISTS (
             SELECT 1 FROM _clip_p c, LATERAL (SELECT ST_SetSRID(ST_GeomFromGeoJSON(t.gj), 4326) AS g) x
             WHERE c.g && x.g AND ST_Intersects(c.g, x.g))`, [geoms]);
    const keep = new Set(r.rows.map((x) => Number(x.i) - 1));
    return features.filter((_, i) => keep.has(i));
}

module.exports = { resolveClip, prepareClip, keepInside, MAX_VERTICES };
