/* ============================================================================
   GeoMOLG — مصدرٌ حيٌّ للمكتبة: فهرسٌ لكلّ طبقات خادم وزارة الحكم المحلّي،
   وجلبٌ تلقائيٌّ عند البناء لما ليس عندنا (بلا رجوعٍ للمستخدم).

   • الفهرس: زحفٌ مهذّب (طلبٌ واحد كلّ ~0.8s، إعادةُ محاولةٍ بتمهّلٍ متزايد —
     الخادم يقطع الاتّصال عند الطلبات المتوازية، مُجرَّب) على كلّ خدمات MapServer،
     يُحفَظ في geomolg_index ويُحدَّث أسبوعيّاً. الخدماتُ التي فشلت تُعاد في الدورة التالية،
     ولا يُمحى ما عُرف عنها سابقاً.
   • الجلب: slug الطبقة = اسمُ الخدمة بأحرفٍ صغيرة + «_» + رقمُ الطبقة — العُرفُ نفسُه
     لطبقات المكتبة المستوردة سابقاً (Schools_02/0 ⇒ schools_02_0). الصغيرةُ تُجلب كاملةً
     للضفّة (تفيد كلَّ بناءٍ لاحق)، والكبيرةُ (قطع، مبانٍ، كنتور…) مقصوصةً بحدود المكان
     ‎(slug_in<id>)‎ — بمحرّك الترحيل نفسِه (معاملةٌ ذرّيّة، قصٌّ دقيق في PostGIS).
   يعمل على خادم البيانات وحده (عمليّةٌ طويلة) لا في دوالّ Vercel.
   ============================================================================ */
const pool = require('../config/database');
const { getJSON, countWhere } = require('./arcgis');
const { ensureJobs, runJob } = require('./migrate');

const BASE = (process.env.PALNOVAA_GEOMOLG_URL || 'https://orthophotos.geomolg.ps/adaptor/rest/services').replace(/\/+$/, '');
const LICENSE = 'GeoMOLG — وزارة الحكم المحلّي الفلسطينيّة';
const WHOLE_MAX = 30000;        // ≤ هذا ⇒ الطبقةُ كاملةً للضفّة؛ أكبر ⇒ مقصوصةً بالمكان
const CLIP_MAX = 60000;         // سقفُ المعالم داخل مكانٍ واحد
const WAIT_MS = 50000;          // ما ينتظره طلبُ البناء؛ بعده يكمل الجلبُ في الخلفيّة
const STALE_MS = 7 * 24 * 3600e3;
/* ما ليس بياناتٍ متّجهة مفيدة: صورٌ جوّيّة/خرائط ممسوحة (طبقاتها Boundary/Footprint فقط)،
   اختبارات، تعليقات، طلباتٌ داخليّة */
const SKIP_SVC = /^(orthophotos_|palestineexplorationfund|mandatoryplans_|nationalspatialplan_hardcopy|interimagreementhebron|geographicnames_before1948|blocks_nonregistered_hardcopies|parcels_registered_hardcopies)|(^x$|test|^map1$|nsp_comments|^profile$|^agenda$|^amendment$|^objections?$|protectionremovalrequest|hpcrc_requests)/i;
const SKIP_LAYER = /^(boundary|footprint)$/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slugOf = (svc, id) => `${String(svc).toLowerCase().replace(/[^a-z0-9_]/g, '_')}_${id}`;
/* «Schools | المدارس» ⇒ {ar, en} */
function splitName(n) {
    const parts = String(n || '').split('|').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const ar = parts.find((p) => /[؀-ۿ]/.test(p)) || '';
    const en = parts.find((p) => !/[؀-ۿ]/.test(p)) || '';
    return { ar, en: en || (ar ? '' : String(n || '').trim()) };
}

let ready = null;
function ensureTable() {
    if (!ready) {
        ready = pool.query(`
            CREATE TABLE IF NOT EXISTS geomolg_index (
                slug        TEXT PRIMARY KEY,
                svc         TEXT NOT NULL,
                layer_id    INTEGER NOT NULL,
                name_ar     TEXT,
                name_en     TEXT,
                geometry    TEXT,
                fields      JSONB DEFAULT '[]'::jsonb,
                feature_count INTEGER,
                url         TEXT NOT NULL,
                updated_at  TIMESTAMPTZ DEFAULT now()
            )`).catch((e) => { ready = null; throw e; });
    }
    return ready;
}

/* طلبٌ مهذّب: إعادةُ محاولةٍ بتمهّلٍ متزايد (الخادم يرفض الاتّصال مؤقّتاً تحت الضغط) */
async function politeJSON(url) {
    let last;
    for (const wait of [0, 2500, 6000, 12000]) {
        if (wait) await sleep(wait);
        try { return await getJSON(url, { timeoutMs: 25000, retries: 0 }); } catch (e) { last = e; if (e.arcgis) break; }
    }
    throw last;
}

let crawling = null;
/* زحفٌ كامل ⇒ upsert في geomolg_index. يُعيد {services, layers, failed} */
function buildIndex({ log = () => {} } = {}) {
    if (crawling) return crawling;
    crawling = (async () => {
        await ensureTable();
        const root = await politeJSON(`${BASE}?f=json`);
        const svcs = (root.services || []).filter((s) => /MapServer|FeatureServer/.test(s.type) && !SKIP_SVC.test(s.name));
        const seen = new Set(); let layers = 0; const failed = [];
        for (const s of svcs) {
            const key = `${s.name}/${s.type}`;
            if (seen.has(key)) continue; seen.add(key);
            await sleep(800);
            try {
                const j = await politeJSON(`${BASE}/${s.name}/${s.type}/layers?f=json`);
                for (const l of j.layers || []) {
                    if (l.type !== 'Feature Layer' || SKIP_LAYER.test(String(l.name || '').trim()) || !l.geometryType) continue;
                    const { ar, en } = splitName(l.name);
                    const fields = (l.fields || []).filter((f) => f && f.name && !/^(shape|objectid|globalid|se_anno)/i.test(f.name))
                        .slice(0, 40).map((f) => ({ name: f.name, alias: f.alias && f.alias !== f.name ? f.alias : undefined, type: String(f.type || '').replace('esriFieldType', '') }));
                    await pool.query(
                        `INSERT INTO geomolg_index (slug, svc, layer_id, name_ar, name_en, geometry, fields, url, updated_at)
                         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8, now())
                         ON CONFLICT (slug) DO UPDATE SET name_ar=EXCLUDED.name_ar, name_en=EXCLUDED.name_en, geometry=EXCLUDED.geometry,
                           fields=EXCLUDED.fields, url=EXCLUDED.url, updated_at=now()`,
                        [slugOf(s.name, l.id), s.name, l.id, ar || null, en || null, String(l.geometryType).replace('esriGeometry', ''), JSON.stringify(fields), `${BASE}/${s.name}/${s.type}`]);
                    layers++;
                }
            } catch (e) { failed.push(s.name); log(`geomolg: ${s.name} — ${e.message}`); }
        }
        log(`geomolg: فهرسٌ — ${svcs.length} خدمة، ${layers} طبقة، فشل ${failed.length}`);
        return { services: svcs.length, layers, failed };
    })().finally(() => { crawling = null; });
    return crawling;
}

/* يُحدِّث الفهرس إن كان فارغاً أو قديماً — يُستدعى عند إقلاع خادم البيانات ثمّ يوميّاً */
async function refreshIfStale(log = console.log) {
    try {
        await ensureTable();
        const r = await pool.query('SELECT count(*)::int n, max(updated_at) t FROM geomolg_index');
        const { n, t } = r.rows[0];
        if (n > 0 && t && Date.now() - new Date(t).getTime() < STALE_MS) return null;
        return await buildIndex({ log });
    } catch (e) { log('geomolg: refresh — ' + e.message); return null; }
}

/* الفهرسُ للمحرّك: كلُّ طبقة + هل هي في المكتبة (كاملةً أو نسخةً لمكان) */
async function listIndex() {
    await ensureTable();
    const r = await pool.query(`
        SELECT g.slug, g.name_ar, g.name_en, g.geometry, g.feature_count,
               EXISTS (SELECT 1 FROM geo_layers l WHERE l.slug = g.slug AND l.status = 'ready' AND l.feature_count > 0) AS in_library
        FROM geomolg_index g ORDER BY g.svc, g.layer_id`);
    return r.rows;
}

/* ------------------------------ الجلب عند البناء ------------------------------ */
const inflight = new Map();
function guessNameField(fields) {
    const f = (fields || []).find((x) => x.type === 'String' && (/اسم/.test(x.alias || '') || /(^|_)(name|arabic_?name|name_?ar|ar_?name)(_|$)/i.test(x.name)));
    return f ? f.name : null;
}

/**
 * يضمن وجود طبقة GeoMOLG في المكتبة.
 * place: { id, layer } معلمٌ حدوديّ من المكتبة (بلدة أو محافظة) — يلزم للطبقات الكبيرة.
 * يُعيد { ok, slug, count?, pending?, scope:'whole'|'place' } أو { ok:false, reason }.
 */
async function ensureLayer(slug, place) {
    await ensureTable();
    const ir = await pool.query('SELECT * FROM geomolg_index WHERE slug = $1', [String(slug || '')]);
    if (!ir.rows.length) return { ok: false, reason: 'not_in_index' };
    const L = ir.rows[0];
    const ready = async (s) => (await pool.query(`SELECT feature_count FROM geo_layers WHERE slug=$1 AND status='ready' AND feature_count > 0`, [s])).rows[0];
    const whole = await ready(L.slug);
    if (whole) return { ok: true, slug: L.slug, count: whole.feature_count, scope: 'whole' };

    // العدد (يُحفظ في الفهرس فلا يُسأل الخادمُ ثانيةً)
    let count = L.feature_count;
    if (count == null) {
        try { count = await countWhere(`${L.url}/${L.layer_id}`, '1=1'); } catch { count = null; }
        if (Number.isFinite(count)) await pool.query('UPDATE geomolg_index SET feature_count=$2 WHERE slug=$1', [L.slug, count]).catch(() => {});
    }
    const placeOk = place && /^\d+$/.test(String(place.id || '')) && /^[a-z0-9_-]{2,80}$/i.test(String(place.layer || ''));
    const useWhole = count != null && count <= WHOLE_MAX;
    if (!useWhole && !placeOk) return { ok: false, reason: 'too_big_needs_place', count };
    const target = useWhole ? L.slug : `${L.slug}_in${place.id}`;
    if (!useWhole) { const p = await ready(target); if (p) return { ok: true, slug: target, count: p.feature_count, scope: 'place' }; }

    if (!inflight.has(target)) {
        const run = (async () => {
            await ensureJobs();
            const fields = L.fields || [];
            const source = {
                kind: 'arcgis', serviceUrl: L.url, layerId: L.layer_id, where: '1=1',
                name_ar: L.name_ar || L.name_en || L.slug, category: 'geomolg', name_field: guessNameField(fields),
                is_boundary: false, license: LICENSE, minzoom: useWhole ? 9 : 12,
                maxFeatures: useWhole ? WHOLE_MAX + 5000 : CLIP_MAX, auto: true,
                ...(useWhole ? {} : { clip: { layer: String(place.layer), ids: [Number(place.id)], cut: false } }),
            };
            if (!useWhole) {   // أسماءُ الحدود للرسالة كما يفعل مسارُ الترحيل اليدويّ
                const c = await require('./clip').resolveClip(source.clip);
                source.clip = { layer: c.layerSlug, ids: c.ids, names: c.names, cut: false };
            }
            const jr = await pool.query(`INSERT INTO geo_jobs (layer_slug, source, status, message) VALUES ($1,$2::jsonb,'manual','جلبٌ تلقائيّ من GeoMOLG للبناء') RETURNING id`, [target, JSON.stringify(source)]);
            return runJob(jr.rows[0].id);
        })().finally(() => setTimeout(() => inflight.delete(target), 1000));
        inflight.set(target, run);
    }
    const job = inflight.get(target);
    const out = await Promise.race([job.then((r) => ({ done: r }), (e) => ({ err: e })), sleep(WAIT_MS).then(() => ({ timeout: true }))]);
    if (out.err) return { ok: false, reason: 'fetch_failed', detail: String(out.err.message || out.err).slice(0, 200) };
    if (out.timeout) return { ok: true, slug: target, pending: true, scope: useWhole ? 'whole' : 'place' };
    return { ok: true, slug: target, count: out.done.count, scope: useWhole ? 'whole' : 'place' };
}

module.exports = { BASE, buildIndex, refreshIfStale, listIndex, ensureLayer, slugOf, splitName };
