/* ============================================================================
   محرّك الترحيل — يسحب طبقةً من مصدرٍ خارجيّ ويخزّنها في PostGIS
   مصمَّمٌ ليعمل في عمليّةٍ طويلة (جهازك الآن، ثمّ Hetzner) لا في دالّة Vercel.
   التقدّم يُكتَب في geo_jobs فتقرأه لوحة Data Hub لحظةً بلحظة.
   ============================================================================ */
const pool = require('../config/database');
const { describeLayer, fetchFeatures, countWhere } = require('./arcgis');
const { resolveClip, prepareClip, keepInside } = require('./clip');

let schemaReady = null;
function ensureJobs() {
    if (!schemaReady) {
        schemaReady = (async () => {
            await pool.query(`
                CREATE TABLE IF NOT EXISTS geo_jobs (
                    id          BIGSERIAL PRIMARY KEY,
                    layer_slug  TEXT NOT NULL,
                    source      JSONB NOT NULL DEFAULT '{}'::jsonb,
                    status      TEXT NOT NULL DEFAULT 'queued',   -- queued|running|done|error|canceled
                    total       INTEGER,
                    done        INTEGER DEFAULT 0,
                    message     TEXT,
                    created_by  INTEGER,
                    created_at  TIMESTAMPTZ DEFAULT now(),
                    started_at  TIMESTAMPTZ,
                    finished_at TIMESTAMPTZ
                )`);
            await pool.query(`CREATE INDEX IF NOT EXISTS geo_jobs_status_idx ON geo_jobs (status, id)`);
        })().catch((e) => { schemaReady = null; throw e; });
    }
    return schemaReady;
}

/* إدراجٌ دفعيّ بـunnest — أسرع بمراتب من صفٍّ صفّ. cut ⇒ قصٌّ عند الحدود المؤقّتة
   (_clip_w من prepareClip) — يُبنى في النصّ شرطيّاً: الجدولُ المؤقّت لا يوجد خارج مهمّة قصّ.
   الهندسة غير الصالحة لا تُسقِط الدفعة كلّها: نتجاهلها بـON CONFLICT-free filter. */
async function insertBatch(client, layerId, nameField, features, { cut = false } = {}) {
    const names = [], props = [], geoms = [];
    for (const f of features) {
        if (!f || !f.geometry) continue;
        const p = f.properties || {};
        names.push(nameField && p[nameField] != null ? String(p[nameField]) : null);
        props.push(JSON.stringify(p));
        geoms.push(JSON.stringify(f.geometry));
    }
    if (!geoms.length) return 0;

    const r = await client.query(
        `INSERT INTO geo_features (layer_id, name, props, geom)
         SELECT $1, s.n, s.p::jsonb, s.g FROM (
             SELECT t.n, t.p, ${cut ? 'pg_temp.pn_cut(x.g, (SELECT g FROM _clip_w))' : 'x.g'} AS g
             FROM unnest($2::text[], $3::text[], $4::text[]) AS t(n, p, gj)
             CROSS JOIN LATERAL (SELECT ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON(t.gj), 4326)) AS g) x
             WHERE t.gj IS NOT NULL) s
         WHERE s.g IS NOT NULL AND NOT ST_IsEmpty(s.g)`,
        [layerId, names, props, geoms]);
    return r.rowCount || 0;
}

/* تشغيل مهمّةٍ واحدة حتى نهايتها */
async function runJob(jobId, { onProgress } = {}) {
    await ensureJobs();
    const jr = await pool.query('SELECT * FROM geo_jobs WHERE id = $1', [jobId]);
    if (!jr.rows.length) throw new Error('المهمّة غير موجودة');
    const job = jr.rows[0];
    if (job.status === 'running') throw new Error('المهمّة قيد التنفيذ بالفعل');

    const src = job.source || {};
    const mark = (patch) => {
        const keys = Object.keys(patch);
        return pool.query(
            `UPDATE geo_jobs SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`,
            [jobId, ...keys.map((k) => patch[k])]);
    };

    await mark({ status: 'running', started_at: new Date(), message: 'جارٍ قراءة وصف الطبقة…', done: 0 });

    const client = await pool.connect();
    try {
        if (src.kind !== 'arcgis') throw new Error(`مصدرٌ غير مدعوم: ${src.kind}`);
        const desc = await describeLayer(src.serviceUrl, src.layerId);

        /* المجموعُ المعروضُ في شريط التقدّم يجب أن يكون ما سيُرحَّل فعلاً.
           كان يأخذ عددَ الطبقة كلِّها، فتظهر مهمّةٌ مفلترةٌ «2,000 من 474,148»
           وكأنّها تعطّلت. نسأل الخادمَ بالفلتر نفسِه، وإن أبى نعود للكلّ. */
        const hasWhere = src.where && src.where.trim() && src.where.trim() !== '1=1';
        /* قصٌّ بحدودٍ من المكتبة: مضلّعٌ يُرسَل للمصدر + حكمٌ دقيقٌ في PostGIS */
        let clip = null;
        if (src.clip && src.clip.layer) {
            await mark({ message: 'جارٍ تجهيز حدود القصّ من المكتبة…' });
            clip = await resolveClip(src.clip);
        }
        let planned = desc.count ?? null;
        if (hasWhere || clip) {
            try { planned = await countWhere(`${src.serviceUrl}/${src.layerId}`, src.where || '1=1', clip && clip.esri); }
            catch (e) { /* العدُّ ترفٌ لا شرط: نمضي بعدد الطبقة كلِّها */ }
        }
        if (Number.isFinite(src.maxFeatures) && planned != null) planned = Math.min(planned, src.maxFeatures);
        await mark({ total: planned, message: `السحب من «${desc.name}»…` });

        /* نمطُ الكتابة:
           • بمرشّح (مجتمعٌ، منطقةٌ…) ⇒ دمجٌ بمعرّف الكائن: تُستبدَل معالمُ هذا
             المرشّح وحدها وتبقى البقيّة. هكذا تتراكم «رام الله» ثمّ «البيرة» في
             الطبقة نفسِها، وإعادةُ ترحيل البيرة لا تمسّ رام الله.
             (كان كلُّ ترحيلٍ يمسح الطبقةَ كلَّها — فترحيلُ البيرة كان سيُزيل
             رام الله حتّى لو نجح.)
           • بلا مرشّح ⇒ مزامنةٌ كاملة: استبدالُ المحتوى كلِّه كما كان.
           ‎src.replace=true‎ يفرض الاستبدالَ ولو وُجد مرشّح. */
        const filterKey = [hasWhere ? src.where.trim() : null,
            clip ? `حدود ${clip.layerName}: ${clip.names.join('، ')}` : null].filter(Boolean).join(' ∩ ');
        const merge = !!filterKey && !src.replace;
        const oidKey = String(desc.objectIdField || 'OBJECTID').replace(/[^A-Za-z0-9_]/g, '') || 'OBJECTID';

        /* معاملةٌ واحدةٌ للترحيل كلِّه. من دونها كان الحذفُ يُودَع فوراً، فإن
           فشل السحبُ بعده بقيت الطبقةُ فارغة: هكذا ضاعت قطعُ رام الله الـ4,070
           حين فشلت مهمّةُ البيرة عند صفحتها الأولى. الآن الفشلُ أو الإلغاءُ
           يعيدان الطبقةَ كما كانت تماماً، والقرّاءُ يرون القديمَ طوال الترحيل
           ثمّ الجديدَ دفعةً واحدةً عند الإيداع — بلا لحظةٍ تكون فيها فارغة. */
        await client.query('BEGIN');

        const prevSrc = (await client.query('SELECT source FROM geo_layers WHERE slug = $1', [job.layer_slug])).rows[0]?.source || {};
        const wheres = merge
            ? [...new Set([...(Array.isArray(prevSrc.wheres) ? prevSrc.wheres : []), filterKey])]
            : (filterKey ? [filterKey] : []);
        if (clip) await prepareClip(client, clip.ids);

        // الطبقة في الكتالوج: تُنشأ أو تُحدَّث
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
            [job.layer_slug, src.name_ar || desc.name, desc.name, src.category || null,
             desc.geometryType, JSON.stringify(desc.fields), JSON.stringify({ ...src, resolvedUrl: desc.url, wheres,
                 ...(clip ? { clip: { layer: clip.layerSlug, ids: clip.ids, names: clip.names, cut: !!src.clip.cut } } : {}) }),
             src.license || null, !!src.is_boundary, src.name_field || null,
             Number.isFinite(src.minzoom) ? src.minzoom : 10]);
        const layerId = lr.rows[0].id;

        // استبدالٌ كامل (بلا مرشّح) — داخل المعاملة، فلا يُودَع إلّا بنجاح الترحيل
        if (!merge) await client.query('DELETE FROM geo_features WHERE layer_id = $1', [layerId]);

        let done = 0, batches = 0, fetched = 0;
        /* معالمُ رفض الخادمُ تسليمَها (هندسةٌ معطوبةٌ في المصدر) — تُتخطّى
           ويُذكر عددُها ومعرّفاتُها في رسالة الختام، فلا يختفي شيءٌ بصمت. */
        const skipped = [];
        for await (const page of fetchFeatures(desc.url, {
            onSkip: (s) => {
                skipped.push(s);
                console.warn(`⚠️  مهمّة #${jobId}: تُخطّي معلمٌ رفضه المصدر (OBJECTID ${s.objectId ?? '؟'}): ${s.reason}`);
            },
            where: src.where || '1=1',
            pageSize: Math.min(desc.maxRecordCount || 2000, 2000),
            maxFeatures: src.maxFeatures || Infinity,
            geometry: clip ? clip.esri : null,
            /* نضمّ معرّفَ الكائن وحقلَ الاسم قسراً: بدون الأوّل يضطرب الترقيم،
               وبدون الثاني تُرحَّل الطبقةُ بلا أسماءٍ فينكسر البحثُ والفهرسة. */
            outFields: src.outFields
                ? [...new Set([desc.objectIdField, src.name_field, ...src.outFields].filter(Boolean))]
                : null,
        })) {
            fetched += page.length;
            /* المصدرُ أرسل ما يقاطع مضلّعاً موسَّعاً — نُبقي ما داخل الحدود الدقيقة فقط،
               قبل حذف الدمج: معلمٌ لجارٍ على الحافّة يجب ألّا يُحذف ثمّ لا يُعاد. */
            if (clip) page = await keepInside(client, page);
            if (!page.length) {
                const st0 = await pool.query('SELECT status FROM geo_jobs WHERE id = $1', [jobId]);
                if (st0.rows[0]?.status === 'canceled') throw new Error('أُلغيت المهمّة');
                continue;
            }
            if (merge) {
                /* اسمُ الحقل حرفيٌّ لا وسيط: بوسيطٍ (props->>$2) لا يستطيع Postgres
                   استعمالَ فهرس geo_features_oid_idx. وoidKey مُنقّى أعلاه. */
                const ids = page.map((f) => f && f.properties && f.properties[oidKey])
                    .filter((v) => v != null).map(String);
                if (ids.length) {
                    await client.query(
                        `DELETE FROM geo_features WHERE layer_id = $1 AND props->>'${oidKey}' = ANY($2::text[])`,
                        [layerId, ids]);
                }
            }
            done += await insertBatch(client, layerId, src.name_field, page, { cut: !!(clip && src.clip.cut) });
            batches++;
            if (batches % 3 === 0 || done === page.length) {
                await mark({ done, message: clip
                    ? `أُدرِج ${done.toLocaleString('en')} معلماً داخل الحدود (من ${fetched.toLocaleString('en')} مجلوب)…`
                    : `أُدرِج ${done.toLocaleString('en')} معلماً…` });
                if (onProgress) onProgress({ done, total: planned });
            }
            /* فحصُ إلغاء — عمداً عبر pool لا عبر client.
               العميلُ داخل معاملةٍ مفتوحة، فلن يرى تعديلَ «ألغِ» الذي كتبته
               وأودعته اتّصالٌ آخر. اتّصالٌ منفصلٌ وحده يراه. لا تُحوّلْه إلى
               client.query: الإلغاءُ سيتوقّف عن العمل بصمت.
               ولهذا تحتاج بِركةُ العامل اتّصالَين فأكثر. */
            const st = await pool.query('SELECT status FROM geo_jobs WHERE id = $1', [jobId]);
            if (st.rows[0]?.status === 'canceled') throw new Error('أُلغيت المهمّة');
        }

        // إحصاءاتٌ من الواقع + تفعيل الطبقة
        await client.query(
            `UPDATE geo_layers SET
               feature_count = (SELECT count(*) FROM geo_features WHERE layer_id = $1),
               extent = (SELECT ST_AsGeoJSON(ST_Envelope(ST_Extent(geom)))::jsonb FROM geo_features WHERE layer_id = $1),
               status = 'ready', updated_at = now()
             WHERE id = $1`, [layerId]);
        const fc = (await client.query('SELECT feature_count FROM geo_layers WHERE id = $1', [layerId])).rows[0].feature_count;
        await client.query('COMMIT');
        await client.query('ANALYZE geo_features').catch(() => {});

        let msg = merge
            ? `اكتمل: أُضيف ${done.toLocaleString('en')} · مجموعُ الطبقة ${Number(fc).toLocaleString('en')} معلم`
            : `اكتمل: ${Number(fc).toLocaleString('en')} معلم`;
        if (clip) msg += ` · داخل ${clip.names.length > 3 ? clip.names.length + ' مناطق' : clip.names.join('، ')} (${clip.layerName})${src.clip.cut ? ' مع قصّ الهندسة عند الحدّ' : ''}`;
        if (skipped.length) {
            const ids = skipped.map((x) => x.objectId).filter((x) => x != null);
            msg += ` · تُخطّي ${skipped.length} معلماً هندستُه معطوبةٌ في المصدر`
                + (ids.length ? ` (OBJECTID: ${ids.slice(0, 12).join(', ')}${ids.length > 12 ? '…' : ''})` : '');
        }
        // done = ما أدرجته *هذه* المهمّة؛ في الدمج مجموعُ الطبقة أكبرُ من مجموع المهمّة فيتجاوز الشريطُ 100%
        await mark({ status: 'done', done: merge ? done : fc, finished_at: new Date(), message: msg.slice(0, 500) });
        return { ok: true, layerId, count: fc };
    } catch (e) {
        /* التراجعُ يُعيد الطبقةَ ومعالمَها وحالتَها كما كانت قبل المهمّة.
           لذا لا نَسِم الطبقةَ بـerror بعد الآن — كان ذلك يُخفي بياناتٍ سليمة.
           المهمّةُ وحدها تُعلَّم بالفشل. (لو فشل شيءٌ قبل BEGIN فالتراجعُ لا يضرّ.) */
        await client.query('ROLLBACK').catch(() => {});
        await mark({ status: 'error', finished_at: new Date(),
            message: (String(e.message || e) + ' — الطبقةُ لم تتغيّر').slice(0, 500) });
        throw e;
    } finally { client.release(); }
}

/* التقاطُ أقدم مهمّةٍ منتظرة وتشغيلها — يستعمله العامل الدائم */
async function runNextQueued() {
    await ensureJobs();
    const r = await pool.query(`SELECT id FROM geo_jobs WHERE status='queued' ORDER BY id LIMIT 1`);
    if (!r.rows.length) return null;
    const id = r.rows[0].id;
    try { return await runJob(id); } catch (e) { return { ok: false, id, reason: e.message }; }
}

module.exports = { ensureJobs, runJob, runNextQueued, insertBatch };
