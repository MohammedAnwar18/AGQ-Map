/* ============================================================================
   /api/appdb — قاعدةُ بيانات التطبيقات الكاملة، بصلاحيّاتٍ يفرضها الخادم
   ----------------------------------------------------------------------------
   القواعدُ من وصف التطبيق المحفوظ (engine-app.js)، والدورُ يُقرأ من القاعدة في كلّ طلب
   (لا من المفتاح): سحبُ صلاحيّة المدير أو إيقافُ حسابٍ يسري فوراً.
   ============================================================================ */
const express = require('express');
const crypto = require('crypto');
const pool = require('../config/database');
const A = require('../engine-app');
const { gate, accountFromBearer, localSub, limited, ipOf } = require('./appauth')._internal;

const router = express.Router();
const bad = (res, code, reason) => res.status(code).json({ ok: false, reason });
const MAX_DOC = 60000, MAX_DOCS = 20000, MAX_MEDIA = 200 * 1024 * 1024;

const SETTINGS = { name: '_settings', fields: [], access: { read: 'public', create: 'admin', update: 'admin', delete: 'admin' } };
function colOf(m, name) {
    if (name === '_settings') return { ...SETTINGS, fields: m.settings || [] };
    const c = (m.collections || []).find((x) => x.name === name);
    if (c) return c;
    // مجموعةٌ لم توصف: قواعدُ آمنة (لصاحبها والمدير)
    return /^[a-z][a-z0-9_]{1,30}$/.test(name) ? { name, fields: null, access: { ...A.SAFE } } : null;
}
const isAdmin = (me) => !!me && me.role === 'admin';
/* true = مسموحٌ مطلقاً · 'own' = على عناصره فقط · false = ممنوع */
function allowed(rule, me) {
    if (isAdmin(me)) return true;
    if (rule === 'public') return true;
    if (!me) return false;
    if (rule === 'user') return true;
    if (rule === 'owner') return 'own';
    if (Array.isArray(rule)) return rule.includes(me.role);
    return false;
}
const uidOf = (slug, me) => (me ? localSub(slug, me.id) : null);
function shape(row, col, uid, admin) {
    const mine = !!uid && row.owner === uid;
    const d = { ...row.data };
    if (!admin && !mine && col.fields) for (const f of col.fields) if (f.private) delete d[f.name];
    return { ...d, id: row.id, created: row.created_at, updated: row.updated_at, _owner: row.owner, _mine: mine };
}
/* تنظيفُ المدخلات بحسب الحقول: الأنواع، والإلزاميّ، وما لا يكتبه إلّا المدير */
function clean(input, col, admin, isNew) {
    const x = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
    if (!col.fields) { const o = {}; for (const [k, v] of Object.entries(x).slice(0, 40)) if (/^[a-z]\w{0,39}$/i.test(k) && !['id', 'created', 'updated'].includes(k)) o[k] = v; return { data: o }; }
    const o = {};
    for (const f of col.fields) {
        let v = x[f.name];
        if (f.adminOnly && !admin) { if (isNew && f.default !== undefined) o[f.name] = f.default; continue; }
        if (v === undefined) { if (isNew && f.default !== undefined) o[f.name] = f.default; else if (isNew && f.required) return { error: f }; continue; }
        const empty = v === null || v === '' || (Array.isArray(v) && !v.length);
        if (empty) { if (f.required) return { error: f }; o[f.name] = null; continue; }
        if (f.type === 'number' || f.type === 'money') { v = Number(v); if (!Number.isFinite(v)) return { error: f }; }
        else if (f.type === 'boolean') v = v === true || v === 'true';
        else if (f.type === 'location') { const la = Number(v.lat), lo = Number(v.lon != null ? v.lon : v.lng); if (!(Math.abs(la) <= 90 && Math.abs(lo) <= 180)) return { error: f }; v = { lat: la, lon: lo, ...(v.name ? { name: String(v.name).slice(0, 160) } : {}) }; }
        else if (f.type === 'multiselect') v = (Array.isArray(v) ? v : [v]).slice(0, 40).map((s) => String(s).slice(0, 120));
        else if (f.type === 'image' || f.type === 'url') { v = String(v).slice(0, 2000); if (!/^(https?:\/\/|\/)/i.test(v)) return { error: f }; }
        else if (typeof v === 'object') v = Array.isArray(v) ? v.slice(0, 200) : v;
        else { v = String(v).slice(0, f.type === 'textarea' ? 20000 : 1000); if (f.type === 'select' && f.options && f.options.length && !f.options.some((p) => p.value === v)) return { error: f }; }
        o[f.name] = v;
    }
    return { data: o };
}
const ukeyOf = (d, col) => (col.unique && col.unique.every((k) => d[k] != null && d[k] !== '') ? crypto.createHash('sha1').update(JSON.stringify(col.unique.map((k) => d[k]))).digest('hex') : null);

async function notifyOwner(g, col, data) {
    if (limited(`nt:${g.slug}`, 20, 86400e3)) return;
    const r = await pool.query(`SELECT email FROM app_accounts WHERE slug=$1 AND role='admin' AND disabled=false ORDER BY is_owner DESC NULLS LAST, id LIMIT 1`, [g.slug]);
    if (!r.rows[0]) return;
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const title = String(g.app.title || 'موقعك').replace(/[<>"\r\n]/g, '').slice(0, 60);
    const rows = (col.fields || []).filter((f) => data[f.name] != null && data[f.name] !== '' && typeof data[f.name] !== 'object').slice(0, 12)
        .map((f) => `<tr><td style="padding:6px 10px;color:#777">${esc(f.label)}</td><td style="padding:6px 10px;color:#111">${esc(String(data[f.name]).slice(0, 400))}</td></tr>`).join('');
    await require('../utils/emailService').sendEmail({ to: r.rows[0].email, fromName: title, subject: `${col.label}: عنصرٌ جديد — ${title}`, text: `وصل عنصرٌ جديد في ${col.label}.`,
        html: `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;max-width:520px;margin:auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px"><h2 style="margin:0 0 12px;font-size:18px;color:#111">${esc(col.label)}: عنصرٌ جديد</h2><table style="width:100%;font-size:14px">${rows}</table><p style="margin:18px 0 0"><a href="https://${g.slug}.palnovaa.com/admin" style="color:#1d4ed8">فتح لوحة الإدارة</a></p></div>` });
}

router.post('/q', async (req, res) => {
    try {
        const g = await gate(req, res); if (!g) return;
        const cfg = await A.getConfig(g.slug);
        if (!cfg) return bad(res, 404, 'no_config');
        const b = req.body || {}, op = String(b.op || ''), col = colOf(cfg.manifest, String(b.col || ''));
        const bearer = /^Bearer\s+\S/i.test(String(req.headers.authorization || ''));
        const me = bearer ? await accountFromBearer(req, g.slug) : null;
        const uid = uidOf(g.slug, me), admin = isAdmin(me);
        const deny = () => (me ? bad(res, 403, 'forbidden') : bad(res, 401, 'unauthenticated'));

        if (op === 'stats') {
            if (!admin) return deny();
            const [c, u, d] = await Promise.all([
                pool.query('SELECT col, count(*)::int AS n, count(*) FILTER (WHERE created_at > now() - interval \'7 days\')::int AS week FROM app_docs WHERE slug=$1 GROUP BY col', [g.slug]),
                pool.query('SELECT count(*)::int AS n, count(*) FILTER (WHERE created_at > now() - interval \'7 days\')::int AS week FROM app_accounts WHERE slug=$1', [g.slug]),
                pool.query(`SELECT to_char(created_at, 'YYYY-MM-DD') AS day, count(*)::int AS n FROM app_docs WHERE slug=$1 AND owner IS NOT NULL AND created_at > now() - interval '14 days' GROUP BY 1 ORDER BY 1`, [g.slug])]);
            return res.json({ ok: true, collections: c.rows, users: u.rows[0], days: d.rows });
        }
        if (!col) return bad(res, 400, 'bad_collection');
        const id = b.id != null ? String(b.id).slice(0, 80) : null;

        if (op === 'list' || op === 'get' || op === 'count') {
            const can = allowed(col.access.read, me);
            if (!can) return deny();
            const args = [g.slug, col.name], w = ['slug=$1', 'col=$2'];
            const add = (v) => { args.push(v); return `$${args.length}`; };
            if (can === 'own' || b.mine) { if (!uid) return deny(); w.push(`owner=${add(uid)}`); }
            if (op === 'get') w.push(`id=${add(id)}`);
            const priv = new Set(admin || can === 'own' || !col.fields ? [] : col.fields.filter((f) => f.private).map((f) => f.name));
            if (b.where && typeof b.where === 'object') for (const [k, v] of Object.entries(b.where).slice(0, 8)) {
                if (priv.has(k)) return bad(res, 403, 'forbidden');   // لا يُستدلّ على الحقل الخاصّ بالتصفية
                const vals = (Array.isArray(v) ? v : [v]).slice(0, 50).map(String);
                w.push(`data->>${add(String(k))} = ANY(${add(vals)}::text[])`);
            }
            const q = String(b.q || '').trim().slice(0, 80);
            // بحثُ غير المدير لا يمرّ بالحقول الخاصّة
            if (q) w.push(`(data${priv.size ? ` - ${add([...priv])}::text[]` : ''})::text ILIKE ${add('%' + q.replace(/[\\%_]/g, '\\$&') + '%')}`);
            if (op === 'get') {
                const r = await pool.query(`SELECT * FROM app_docs WHERE ${w.join(' AND ')}`, args);
                return r.rows[0] ? res.json({ ok: true, item: shape(r.rows[0], col, uid, admin) }) : bad(res, 404, 'not_found');
            }
            const total = (await pool.query(`SELECT count(*)::int AS n FROM app_docs WHERE ${w.join(' AND ')}`, args)).rows[0].n;
            if (op === 'count') return res.json({ ok: true, total });
            const desc = String(b.sort || '-created').startsWith('-'), sf = String(b.sort || '-created').replace(/^-/, '');
            const f = col.fields && col.fields.find((x) => x.name === sf);
            if (f && priv.has(f.name)) return bad(res, 403, 'forbidden');
            const ord = sf === 'updated' ? 'updated_at' : f ? (f.type === 'number' || f.type === 'money' ? `(CASE WHEN jsonb_typeof(data->${add(sf)})='number' THEN (data->>$${args.length})::numeric END)` : `data->>${add(sf)}`) : 'created_at';
            const limit = Math.min(Math.max(1, parseInt(b.limit, 10) || 100), 500), offset = Math.max(0, parseInt(b.offset, 10) || 0);
            const r = await pool.query(`SELECT * FROM app_docs WHERE ${w.join(' AND ')} ORDER BY ${ord} ${desc ? 'DESC' : 'ASC'} NULLS LAST, id LIMIT ${limit} OFFSET ${offset}`, args);
            return res.json({ ok: true, items: r.rows.map((x) => shape(x, col, uid, admin)), total });
        }

        if (op === 'add') {
            if (!allowed(col.access.create, me)) return deny();
            if (!admin && limited(`ad:${g.slug}:${uid || ipOf(req)}`, me ? 60 : 12, 600e3)) return bad(res, 429, 'rate_limited');
            const c = clean(b.data, col, admin, true);
            if (c.error) return res.status(400).json({ ok: false, reason: 'invalid_field', field: c.error.name, label: c.error.label });
            const json = JSON.stringify(c.data);
            if (json.length > MAX_DOC) return bad(res, 413, 'too_large');
            const n = (await pool.query('SELECT count(*)::int AS n FROM app_docs WHERE slug=$1', [g.slug])).rows[0].n;
            if (n >= MAX_DOCS) return bad(res, 409, 'quota');
            try {
                const r = await pool.query('INSERT INTO app_docs (slug, col, id, data, owner, ukey) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
                    [g.slug, col.name, A.newId(), json, uid, ukeyOf(c.data, col)]);
                // في بيئةٍ عديمة الحالة قد تُجمَّد الدالّة بعد الردّ — ننتظر البريد قليلاً
                if (col.notify && !admin) await Promise.race([notifyOwner(g, col, c.data).catch(() => {}), new Promise((ok) => setTimeout(ok, 3000))]);
                return res.json({ ok: true, item: shape(r.rows[0], col, uid, admin) });
            } catch (e) { if (e.code === '23505') return bad(res, 409, 'taken'); throw e; }
        }
        if (op === 'update' || op === 'remove') {
            const can = allowed(op === 'remove' ? col.access.delete : col.access.update, me);
            if (!can || !id) return deny();
            if (op === 'remove') {
                const r = await pool.query(`DELETE FROM app_docs WHERE slug=$1 AND col=$2 AND id=$3 ${can === 'own' ? 'AND owner=$4' : ''} RETURNING id`, can === 'own' ? [g.slug, col.name, id, uid] : [g.slug, col.name, id]);
                return r.rows.length ? res.json({ ok: true }) : bad(res, can === 'own' ? 403 : 404, can === 'own' ? 'forbidden' : 'not_found');
            }
            const cur = (await pool.query('SELECT * FROM app_docs WHERE slug=$1 AND col=$2 AND id=$3', [g.slug, col.name, id])).rows[0];
            if (!cur && !(col.name === '_settings' && admin && id === 'site')) return bad(res, 404, 'not_found');
            if (can === 'own' && cur.owner !== uid) return bad(res, 403, 'forbidden');
            const c = clean(b.data, col, admin, false);
            if (c.error) return res.status(400).json({ ok: false, reason: 'invalid_field', field: c.error.name, label: c.error.label });
            const next = { ...(cur ? cur.data : {}), ...c.data }, json = JSON.stringify(next);
            if (json.length > MAX_DOC) return bad(res, 413, 'too_large');
            try {
                const r = await pool.query(`INSERT INTO app_docs (slug, col, id, data, owner, ukey) VALUES ($1,$2,$3,$4,$5,$6)
                    ON CONFLICT (slug, col, id) DO UPDATE SET data=$4, ukey=$6, updated_at=now() RETURNING *`, [g.slug, col.name, id, json, cur ? cur.owner : uid, ukeyOf(next, col)]);
                return res.json({ ok: true, item: shape(r.rows[0], col, uid, admin) });
            } catch (e) { if (e.code === '23505') return bad(res, 409, 'taken'); throw e; }
        }
        return bad(res, 400, 'bad_op');
    } catch (e) { console.warn('appdb:', e.message); return bad(res, 500, 'server'); }
});

/* رفعُ صورة: تُصغَّر في المتصفّح ثمّ تُفحص بصمتُها هنا (لا نثق بالامتداد، ولا SVG) */
const MAGIC = [['jpg', 'image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff], ['png', 'image/png', (b) => b.readUInt32BE(0) === 0x89504e47],
    ['webp', 'image/webp', (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP']];
router.post('/upload', async (req, res) => {
    try {
        const g = await gate(req, res); if (!g) return;
        const me = await accountFromBearer(req, g.slug);
        if (!me) return bad(res, 401, 'unauthenticated');
        if (me.role !== 'admin' && limited(`up:${g.slug}:${me.id}`, 30, 3600e3)) return bad(res, 429, 'rate_limited');
        const cfg = await A.getConfig(g.slug);
        if (!cfg) return bad(res, 404, 'no_config');
        const buf = Buffer.from(String(req.body.data || '').replace(/^data:[^,]*,/, ''), 'base64');
        if (buf.length < 64 || buf.length > 3 * 1024 * 1024) return bad(res, 413, 'too_large');
        const t = MAGIC.find((m) => m[2](buf));
        if (!t) return bad(res, 415, 'bad_image');
        if (Number(cfg.media_bytes) + buf.length > MAX_MEDIA) return bad(res, 409, 'quota');
        const { putMedia } = require('./engine')._internal;
        const name = crypto.randomBytes(12).toString('hex') + '.' + t[0];
        if (!(await putMedia(g.slug, name, buf, t[1]))) return bad(res, 503, 'server');
        await pool.query('UPDATE app_configs SET media_bytes = media_bytes + $2 WHERE slug=$1', [g.slug, buf.length]);
        return res.json({ ok: true, url: `/media/${name}` });
    } catch (e) { console.warn('appdb upload:', e.message); return bad(res, 500, 'server'); }
});

router._internal = { allowed, clean, colOf, shape };
module.exports = router;
