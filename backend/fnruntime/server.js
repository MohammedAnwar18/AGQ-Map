#!/usr/bin/env node
/* ============================================================================
   PalNovaa Functions — خادمُ دوالّ التطبيقات (يعمل على data.palnovaa.com)
   ----------------------------------------------------------------------------
   كلُّ تطبيقٍ يبنيه المحرّك يمكن أن يحوي ملفّاتٍ في ‹server/<name>.js›؛ كلٌّ منها «دالّةُ خادم»
   تُستدعى من التطبيق على  https://<slug>.palnovaa.com/__pn/fn/<name>
   (الـWorker يمرّرها إلى هنا:  /fn/<slug>/<name>) وتُنفَّذ في عازل QuickJS-WASM مستقلّ.

     • الهويّة: مفتاح PalNovaa Auth (ES256) يُتحقَّق منه هنا بالمفتاح العامّ ⇒ req.user
     • البيانات: pn.data.private/shared تمرّ عبر خادم التطبيقات «باسم المستخدم» نفسه —
       فالدالّة لا تتجاوز صلاحيّاته أبداً (لا رفعَ امتيازات).
     • الشبكة: pn.fetch محميٌّ من SSRF (لا عناوين داخليّة) بحدودٍ لكلّ استدعاء.
     • الحدود: معالجة 1.5ث، ذاكرة 32MB، مهلة 15ث، 50 عمليّة بيانات و10 طلبات fetch لكلّ استدعاء،
       تزامنٌ كلّيّ مسقوف، وحدُّ معدّلٍ لكلّ تطبيق ولكلّ زائر.
     • المعاينة: POST /fn-preview يشغّل كودَ المسوّدة مباشرةً (بياناتٌ مؤقّتة في الذاكرة) — لتجربة
       الدالّة داخل معاينة المحرّك قبل النشر.

   البيئة: DATABASE_URL (قاعدة المحرّك، لقراءة كود الدوالّ) — نفسُ ملفّ العامل
           FN_PORT (افتراضيّاً 8091، يستمع على 127.0.0.1 فقط؛ Caddy يمرّر /fn/* و/fn-preview)
   ============================================================================ */
const path = require('path');
require(path.join(__dirname, '..', 'node_modules', 'dotenv')).config({ path: process.env.ENGINE_WORKER_ENV || path.join(__dirname, '..', '.env') });
const http = require('http');
const crypto = require('crypto');
const pool = require('../config/database');
const sandbox = require('./sandbox');
const { safeFetch } = require('./safefetch');

const PORT = parseInt(process.env.FN_PORT, 10) || 8091;
const HOST = process.env.FN_HOST || '127.0.0.1';
const APPS_BASE = process.env.APPS_BASE || 'palnovaa.com';
const APPS_SCHEME = process.env.APPS_SCHEME || 'https';   // للاختبار المحلّيّ فقط
const JWKS_URL = process.env.APP_AUTH_JWKS || 'https://palnovaa.com/api/appauth/jwks';
const SLUG_RE = /^[a-z0-9]{5,12}$/;
const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/i;
const MAX_INFLIGHT = parseInt(process.env.FN_MAX_INFLIGHT, 10) || 16;
const MAX_QUEUE = 100;
const MAX_BODY = 1_000_000;
const PER_CALL = { data: 50, fetch: 10 };

const log = (...a) => console.log(new Date().toISOString(), ...a);

/* ---------- حدُّ المعدّل (دلوُ رموز) ---------- */
const buckets = new Map();
function allow(key, perMin) {
    const now = Date.now();
    let b = buckets.get(key);
    if (!b) { b = { t: perMin, at: now }; buckets.set(key, b); }
    b.t = Math.min(perMin, b.t + ((now - b.at) / 60000) * perMin); b.at = now;
    if (b.t < 1) return false;
    b.t -= 1; return true;
}
setInterval(() => { const cut = Date.now() - 600000; for (const [k, b] of buckets) if (b.at < cut) buckets.delete(k); }, 300000).unref();

/* ---------- تزامنٌ مسقوف ---------- */
let inflight = 0; const waiters = [];
async function slot() {
    if (inflight < MAX_INFLIGHT) { inflight++; return; }
    if (waiters.length >= MAX_QUEUE) throw Object.assign(new Error('الخادم مزدحم — أعد المحاولة'), { status: 503 });
    await new Promise((r) => waiters.push(r)); inflight++;
}
function unslot() { inflight--; const w = waiters.shift(); if (w) w(); }

/* ---------- التحقّق من مفتاح الدخول ---------- */
let jwks = null, jwksAt = 0;
async function keys(force) {
    if (!force && jwks && Date.now() - jwksAt < 3600e3) return jwks;
    const r = await fetch(JWKS_URL); const j = await r.json();
    jwks = Object.fromEntries((j.keys || []).map((k) => [k.kid, crypto.createPublicKey({ key: k, format: 'jwk' })]));
    jwksAt = Date.now(); return jwks;
}
async function verifyUser(authz, slug) {
    const m = /^Bearer\s+([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(authz || '');
    if (!m) return null;
    try {
        const head = JSON.parse(Buffer.from(m[1], 'base64url').toString());
        if (head.alg !== 'ES256') return null;
        let ks = await keys(false); if (!ks[head.kid]) ks = await keys(true);
        const key = ks[head.kid]; if (!key) return null;
        const ok = crypto.verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(m[3], 'base64url'));
        if (!ok) return null;
        const p = JSON.parse(Buffer.from(m[2], 'base64url').toString());
        if (p.aud !== `app:${slug}` || p.iss !== 'https://palnovaa.com' || !p.exp || p.exp * 1000 < Date.now()) return null;
        return { id: p.sub, name: p.name || null, username: p.username || null, picture: p.picture || null };
    } catch { return null; }
}

/* ---------- كودُ الدوالّ (من قاعدة المحرّك، مع ذاكرةٍ قصيرة) ---------- */
const codeCache = new Map();
async function loadCode(slug, name) {
    const k = `${slug}/${name}`;
    const c = codeCache.get(k);
    if (c && Date.now() - c.at < 15000) return c.src;
    const r = await pool.query(`SELECT files FROM engine_projects WHERE slug = $1`, [slug]);
    const files = r.rows[0]?.files || null;
    const src = files ? (files[`server/${name}.js`] || null) : null;
    codeCache.set(k, { src, at: Date.now() });
    if (codeCache.size > 2000) codeCache.delete(codeCache.keys().next().value);
    return src;
}

/* ---------- واجهةُ المضيف للدالّة ---------- */
function liveHost(slug, authz, counters) {
    const base = `${APPS_SCHEME}://${slug}.${APPS_BASE}/__pn/`;
    const call = async (method, p, body) => {
        const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(authz ? { authorization: authz } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
        const d = await r.json().catch(() => ({}));
        if (r.status === 404 && method === 'GET') return { __nf: true };
        if (r.status === 401) throw new Error('يلزم تسجيل الدخول لهذه العمليّة');
        if (r.status === 403) throw new Error('لا صلاحيّة: العنصر يملكه مستخدمٌ آخر');
        if (!r.ok || d.ok === false) throw new Error('خطأٌ في البيانات: ' + (d.reason || r.status));
        return d;
    };
    return {
        data: async (kind, col, op, a, b) => {
            if (++counters.data > PER_CALL.data) throw new Error(`تجاوزت الدالّة ${PER_CALL.data} عمليّة بيانات في الاستدعاء الواحد`);
            if (!/^[A-Za-z0-9_-]{1,40}$/.test(String(col))) throw new Error('اسم مجموعةٍ غير صالح');
            const p = `${kind === 'private' ? 'user' : 'data'}/${col}`;
            const id = (x) => encodeURIComponent(String(x));
            if (op === 'list') { const q = a || {}; const qs = new URLSearchParams(); if (q.limit) qs.set('limit', q.limit); if (q.offset) qs.set('offset', q.offset); if (q.mine) qs.set('mine', '1'); return (await call('GET', p + (qs.toString() ? '?' + qs : ''))).items || []; }
            if (op === 'get') { const d = await call('GET', `${p}/${id(a)}`); return d.__nf ? null : d.item; }
            if (op === 'add') return (await call('POST', p, a || {})).item;
            if (op === 'update') return (await call('PATCH', `${p}/${id(a)}`, b || {})).item;
            if (op === 'set') return (await call('PUT', `${p}/${id(a)}`, b || {})).item;
            if (op === 'remove') { await call('DELETE', `${p}/${id(a)}`); return true; }
            throw new Error('عمليّةٌ غير معروفة');
        },
        fetch: async (url, opts) => {
            if (++counters.fetch > PER_CALL.fetch) throw new Error(`تجاوزت الدالّة ${PER_CALL.fetch} طلبات fetch في الاستدعاء الواحد`);
            return safeFetch(String(url), opts || {});
        },
    };
}

// المعاينة: بياناتٌ مؤقّتة في الذاكرة لكلّ جلسة (30 دقيقة)
const previewDB = new Map();
setInterval(() => { const cut = Date.now() - 1800e3; for (const [k, v] of previewDB) if (v.at < cut) previewDB.delete(k); }, 120000).unref();
function previewHost(session, user, counters) {
    if (!previewDB.has(session)) { if (previewDB.size > 300) previewDB.delete(previewDB.keys().next().value); previewDB.set(session, { at: Date.now(), cols: {} }); }
    const S = previewDB.get(session); S.at = Date.now();
    const colOf = (kind, col) => (S.cols[`${kind}:${col}`] ||= []);
    const stamp = (x) => ({ ...x, _mine: x._owner === user.id });
    return {
        data: async (kind, col, op, a, b) => {
            if (++counters.data > PER_CALL.data) throw new Error(`تجاوزت الدالّة ${PER_CALL.data} عمليّة بيانات في الاستدعاء الواحد`);
            const arr = colOf(kind, col);
            if (op === 'list') return arr.filter((x) => !(a && a.mine) || x._owner === user.id).map(stamp);
            if (op === 'get') { const x = arr.find((i) => i.id === String(a)); return x ? stamp(x) : null; }
            if (op === 'add') { if (arr.length >= 500) throw new Error('حدّ المعاينة: 500 عنصر'); const it = { ...(a || {}), id: (a && a.id) || crypto.randomBytes(5).toString('hex'), created: Date.now(), updated: Date.now(), _owner: user.id }; arr.unshift(it); return stamp(it); }
            if (op === 'update' || op === 'set') { const i = arr.findIndex((x) => x.id === String(a)); if (i < 0) return null; arr[i] = op === 'set' ? { ...b, id: arr[i].id, created: arr[i].created, _owner: arr[i]._owner, updated: Date.now() } : { ...arr[i], ...b, updated: Date.now() }; return stamp(arr[i]); }
            if (op === 'remove') { const i = arr.findIndex((x) => x.id === String(a)); if (i >= 0) arr.splice(i, 1); return true; }
            throw new Error('عمليّةٌ غير معروفة');
        },
        fetch: async (url, opts) => {
            if (++counters.fetch > PER_CALL.fetch) throw new Error(`تجاوزت الدالّة ${PER_CALL.fetch} طلبات fetch في الاستدعاء الواحد`);
            return safeFetch(String(url), opts || {});
        },
    };
}

/* ---------- HTTP ---------- */
function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = []; let n = 0;
        req.on('data', (c) => { n += c.length; if (n > MAX_BODY) { reject(Object.assign(new Error('جسمُ الطلب أكبر من 1MB'), { status: 413 })); req.destroy(); return; } chunks.push(c); });
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', reject);
    });
}
const parseBody = (txt, ct) => { if (!txt) return null; if (/json/i.test(ct || '')) { try { return JSON.parse(txt); } catch { return txt; } } return txt; };
function send(res, status, headers, body, cors) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...(cors ? { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' } : {}), ...headers });
    res.end(body);
}
const jsonErr = (res, status, msg, cors) => send(res, status, {}, JSON.stringify({ ok: false, error: msg }), cors);
const clientIp = (req) => String(req.headers['x-pn-client-ip'] || req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const cors = true;
    try {
        if (req.method === 'OPTIONS') return send(res, 204, {}, '', cors);
        if (url.pathname === '/fn/health') return send(res, 200, {}, JSON.stringify({ ok: true, inflight, queued: waiters.length, max: MAX_INFLIGHT }), cors);

        // ـــ المعاينة ـــ
        if (url.pathname === '/fn-preview') {
            if (req.method !== 'POST') return jsonErr(res, 405, 'POST فقط', cors);
            if (!allow('pv:' + clientIp(req), 60)) return jsonErr(res, 429, 'طلباتٌ كثيرة — تمهّل قليلاً', cors);
            const b = parseBody(await readBody(req), 'json') || {};
            if (typeof b.source !== 'string' || b.source.length > 200_000) return jsonErr(res, 400, 'كودٌ غير صالح', cors);
            const session = /^[\w-]{8,64}$/.test(b.session || '') ? b.session : 'anon';
            const user = b.user === null ? null : { id: 'u_preview', name: 'مستخدم تجريبيّ', username: 'preview', picture: null };
            const r0 = b.req || {};
            const fnReq = { method: String(r0.method || 'POST').toUpperCase(), path: String(r0.path || ''), query: r0.query || {}, headers: {}, body: r0.body ?? null, user, app: 'preview' };
            const counters = { data: 0, fetch: 0 };
            await slot();
            let out; try { out = await sandbox.run({ source: b.source, req: fnReq, host: previewHost(session, user || { id: 'anon' }, counters) }); } finally { unslot(); }
            return send(res, out.status, { ...out.headers, 'x-pn-fn-ms': String(out.ms), 'x-pn-fn-logs': encodeURIComponent(JSON.stringify(out.logs || []).slice(0, 6000)), 'access-control-expose-headers': 'x-pn-fn-ms, x-pn-fn-logs' }, out.body, cors);
        }

        // ـــ الحيّ: /fn/<slug>/<name>[/<sub>] ـــ
        const m = /^\/fn\/([a-z0-9]{5,12})\/([A-Za-z0-9][\w-]{0,39})(\/.*)?$/.exec(url.pathname);
        if (!m) return jsonErr(res, 404, 'غير موجود', cors);
        const [, slug, name, sub] = m;
        if (!SLUG_RE.test(slug) || !NAME_RE.test(name)) return jsonErr(res, 400, 'مسارٌ غير صالح', cors);
        const ip = clientIp(req);
        if (!allow(`ip:${slug}:${ip}`, 120) || !allow(`app:${slug}`, 900)) return jsonErr(res, 429, 'طلباتٌ كثيرة — تمهّل قليلاً', cors);
        const src = await loadCode(slug, name);
        if (!src) return jsonErr(res, 404, `لا توجد دالّة باسم «${name}» في هذا التطبيق`, cors);
        const authz = req.headers.authorization || '';
        const [user, bodyTxt] = await Promise.all([verifyUser(authz, slug), ['GET', 'HEAD'].includes(req.method) ? '' : readBody(req)]);
        const fnReq = {
            method: req.method, path: sub || '', query: Object.fromEntries(url.searchParams),
            headers: { 'content-type': req.headers['content-type'] || '', 'accept-language': req.headers['accept-language'] || '' },
            body: parseBody(bodyTxt, req.headers['content-type']), user, app: slug,
        };
        const counters = { data: 0, fetch: 0 };
        await slot();
        let out;
        try { out = await sandbox.run({ source: src, req: fnReq, host: liveHost(slug, user ? authz : '', counters) }); } finally { unslot(); }
        log(slug, name, req.method, out.status, `${out.ms}ms`, out.error ? '· ' + out.error.slice(0, 80) : '');
        return send(res, out.status, { ...out.headers, 'x-pn-fn-ms': String(out.ms) }, out.body, cors);
    } catch (e) {
        // أخطاءٌ مقصودة (status) تُعرض كما هي؛ والداخليّة (قاعدة بيانات…) تُسجَّل ولا تُكشف للزائر
        if (e.status) return jsonErr(res, e.status, String(e.message || e).slice(0, 300), cors);
        log('internal error', req.method, url.pathname, String(e.message || e).slice(0, 300));
        return jsonErr(res, 500, 'خطأٌ داخليّ في خادم الدوالّ — أعد المحاولة بعد قليل', cors);
    }
});

server.listen(PORT, HOST, () => log(`PalNovaa Functions on ${HOST}:${PORT} (inflight ${MAX_INFLIGHT})`));
const stop = () => { log('stopping'); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 20000).unref(); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
process.on('message', (m) => { if (m === 'shutdown') stop(); });
module.exports = { server };
