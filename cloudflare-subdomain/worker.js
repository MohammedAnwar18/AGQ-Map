/* ============================================================================
   PalNovaa Engine — Subdomain Publisher + Edge Backend (Cloudflare Worker)
   ----------------------------------------------------------------------------
   يخدم كلّ تطبيقٍ منشورٍ على نطاقٍ فرعيٍّ خاصٍّ به:
       https://<slug>.palnovaa.com
   ويقدّم:
     • استضافةً متعدّدة الملفّات: أيّ مسار داخل R2 ‹apps/<slug>/…› (HTML/JS/CSS/أصول)
       مع تراجعٍ لـ index.html للمسارات بلا امتداد (توجيه من جهة العميل).
       — متوافقٌ رجعيّاً تماماً: تطبيقات الملفّ الواحد (index.html) تبقى تعمل كما هي.
     • خلفيّةً معزولةً لكلّ تطبيق على الحافّة عبر D1 تحت المسار ‹/__pn/data/…›،
       كلّ صفٍّ موسومٌ بالـslug فلا يصل تطبيقٌ لبيانات آخر إطلاقاً.
     • «PalNovaa Auth»: تسجيلُ دخول زوّار التطبيق بحساب PalNovaa. يتحقّق هذا الـWorker
       من مفتاح الدخول (JWT ES256، aud=app:<slug>) بالمفتاح العامّ من palnovaa.com/api/appauth/jwks،
       ويطبّق الصلاحيّات:
         /__pn/auth/me          ← المستخدم الحاليّ
         /__pn/user/<col>[/id]  ← بياناتٌ خاصّة بكلّ مستخدم (لا يراها غيره إطلاقاً)
         /__pn/data/<col>[/id]  ← مشتركة كما كانت؛ وما يُنشئه مستخدمٌ مسجَّل يُوسَم بمالكه
                                  فلا يعدّله أو يحذفه غيرُه (متوافقٌ رجعيّاً مع العناصر القديمة).

   أيّ نطاقٍ فرعيٍّ محجوز/غير صالح يُحوَّل للموقع الرئيسيّ. الجذر palnovaa.com
   لا يمرّ عبر هذا الـWorker. كلّ شيءٍ هنا إضافيّ ولا يمسّ تطبيق React/Vercel.
   ============================================================================ */

const RESERVED = new Set([
  'www', 'api', 'app', 'mail', 'cdn', 'ftp', 'blog', 'admin', 'status',
  'dashboard', 'foresight', 'assets', 'static', 'img', 'images', 'media',
  'docs', 'help', 'support', 'pe', 'apps', 'mx', 'ns', 'dev', 'staging',
]);

const SLUG_RE = /^[a-z0-9]{5,12}$/;
const API_PREFIX = '/__pn/';                 // مسارٌ محجوزٌ لخدمات المنصّة (لا يصطدم بملفّات التطبيق)
const NAME_RE = /^[A-Za-z0-9_-]{1,40}$/;     // اسم المجموعة (collection)
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;       // معرّف العنصر
const MAX_BODY = 100_000;                     // 100KB لكلّ عنصر
const MAX_LIMIT = 1000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();
    const base = (env.APPS_BASE || 'palnovaa.com').toLowerCase();
    const home = `https://${base}${url.pathname}${url.search}`;

    // استخرج الـslug (أوّل مقطعٍ قبل نطاق الأساس)
    let slug = '';
    if (host.endsWith(`.${base}`)) slug = host.slice(0, host.length - base.length - 1).split('.').pop();
    slug = (slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '');

    // ليس تطبيقاً (محجوز أو نمطٌ غير صالح) → حوّل للموقع الرئيسيّ
    if (!slug || RESERVED.has(slug) || !SLUG_RE.test(slug)) return Response.redirect(home, 302);

    // ===== خلفيّة التطبيق (API) =====
    if (url.pathname === '/__pn/health') {
      return json({ ok: true, slug, db: !!env.APP_DB });
    }
    if (url.pathname === API_PREFIX + 'data' || url.pathname.startsWith(API_PREFIX + 'data/')) {
      return handleData(request, env, slug, url, 'data');
    }
    if (url.pathname === API_PREFIX + 'user' || url.pathname.startsWith(API_PREFIX + 'user/')) {
      return handleData(request, env, slug, url, 'user');
    }
    if (url.pathname === API_PREFIX + 'auth/me') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      const who = await authUser(request, env, slug);
      if (!who) return json({ ok: false, reason: 'unauthenticated' }, 401, true);
      return json({ ok: true, user: { id: who.sub, name: who.name, username: who.username || null, picture: who.picture || null }, expires: who.exp * 1000 }, 200, true);
    }

    // ===== دوالّ الخادم (PalNovaa Functions) — تُنفَّذ معزولةً على خادم الدوالّ =====
    if (url.pathname.startsWith(API_PREFIX + 'fn/')) return proxyFn(request, env, slug, url);
    // كودُ الخادم (server/*.js) لا يُخدَم أبداً كملفٍّ ثابت — يبقى سرّاً على الخادم
    if (url.pathname === '/server' || url.pathname.startsWith('/server/')) return notFound('غير موجود.');

    // ===== استضافة الملفّات الثابتة (GET/HEAD فقط) =====
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405 });
    }
    return serveStatic(request, env, slug, url);
  },
};

/* ------------------------- تمرير دوالّ الخادم ------------------------- */
// /__pn/fn/<name>[/<sub>]  →  https://data.palnovaa.com/fn/<slug>/<name>[/<sub>]
// نمرّر الطريقة والجسم وترويسة الدخول (يتحقّق منها خادم الدوالّ بنفسه) وعنوان الزائر لحدّ المعدّل.
async function proxyFn(request, env, slug, url) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const rest = url.pathname.slice((API_PREFIX + 'fn/').length);
  if (!/^[A-Za-z0-9][\w-]{0,39}(\/[\w\-./]*)?$/.test(rest)) return json({ ok: false, reason: 'bad_function' }, 400, true);
  const target = `${env.FN_ORIGIN || 'https://data.palnovaa.com'}/fn/${slug}/${rest}${url.search}`;
  const h = new Headers();
  for (const k of ['authorization', 'content-type', 'accept', 'accept-language']) { const v = request.headers.get(k); if (v) h.set(k, v); }
  h.set('x-pn-client-ip', request.headers.get('cf-connecting-ip') || '');
  let r;
  try {
    let body;
    if (!['GET', 'HEAD'].includes(request.method)) {
      body = await request.arrayBuffer();
      if (body.byteLength > 1_000_000) return json({ ok: false, reason: 'too_large' }, 413, true);
    }
    r = await fetch(target, { method: request.method, headers: h, body, redirect: 'manual' });
  } catch (e) {
    return json({ ok: false, reason: 'fn_unavailable', hint: 'خادم الدوالّ غير متاح الآن' }, 502, true);
  }
  const out = new Headers();
  for (const k of ['content-type', 'cache-control', 'x-pn-fn-ms']) { const v = r.headers.get(k); if (v) out.set(k, v); }
  r.headers.forEach((v, k) => { if (/^x-(?!pn-fn-logs)[a-z0-9-]+$/.test(k)) out.set(k, v); });
  for (const [k, v] of Object.entries(CORS)) out.set(k, v);
  return new Response(r.body, { status: r.status, headers: out });
}

/* ------------------------- استضافة الملفّات ------------------------- */
async function serveStatic(request, env, slug, url) {
  // طبّع المسار: فكّ الترميز، امنع اجتياز المسار، وافتراضيّاً index.html
  let path;
  try { path = decodeURIComponent(url.pathname); } catch { path = url.pathname; }
  path = path.replace(/^\/+/, '');
  if (path === '' || path.endsWith('/')) path += 'index.html';
  const parts = path.split('/').filter((s) => s && s !== '.');
  if (parts.some((s) => s === '..')) return notFound('مسارٌ غير صالح.');
  path = parts.join('/');

  const key = `apps/${slug}/${path}`;
  let obj = null;
  try { obj = await env.APPS_BUCKET.get(key); } catch { return notFound('تعذّر الوصول للتخزين.'); }

  // تراجع توجيه العميل: مسارٌ بلا امتداد غير موجود → قدّم index.html (SPA/صفحات افتراضيّة)
  if (!obj) {
    const hasExt = /\.[a-z0-9]{1,8}$/i.test(path);
    if (!hasExt) {
      try { obj = await env.APPS_BUCKET.get(`apps/${slug}/index.html`); } catch { /* */ }
      if (obj) path = 'index.html';
    }
  }
  if (!obj) return notFound('هذا الملفّ غير موجود أو لم يُنشَر بعد.');

  const headers = new Headers();
  headers.set('content-type', mimeFor(path));
  headers.set('cache-control', cacheFor(path));
  headers.set('x-content-type-options', 'nosniff');
  headers.set('referrer-policy', 'no-referrer');
  if (obj.httpEtag) headers.set('etag', obj.httpEtag);
  // إن طابق الـETag رجّع 304
  const inm = request.headers.get('if-none-match');
  if (inm && obj.httpEtag && inm === obj.httpEtag) return new Response(null, { status: 304, headers });
  return new Response(request.method === 'HEAD' ? null : obj.body, { headers });
}

function mimeFor(path) {
  const ext = (path.split('.').pop() || '').toLowerCase();
  const M = {
    html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8',
    js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
    css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8',
    geojson: 'application/geo+json; charset=utf-8', csv: 'text/csv; charset=utf-8',
    svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon',
    woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
    txt: 'text/plain; charset=utf-8', xml: 'application/xml; charset=utf-8',
    webmanifest: 'application/manifest+json', map: 'application/json',
    pdf: 'application/pdf', mp4: 'video/mp4', webm: 'video/webm', wasm: 'application/wasm',
  };
  return M[ext] || 'application/octet-stream';
}
function cacheFor(path) {
  if (/\.(html?|json|geojson|csv)$/i.test(path)) return 'public, max-age=60';           // محتوى متغيّر
  if (/\.(js|mjs|css|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|mp4|webm|wasm)$/i.test(path)) return 'public, max-age=3600';
  return 'public, max-age=300';
}


/* ------------------------- التحقّق من مفتاح الدخول (ES256) ------------------------- */
const JWKS_URL = 'https://palnovaa.com/api/appauth/jwks';
let _jwks = null, _jwksAt = 0;
async function jwksKeys(force) {
  if (!force && _jwks && Date.now() - _jwksAt < 3600e3) return _jwks;
  const r = await fetch(JWKS_URL, { cf: { cacheTtl: 3600, cacheEverything: true } });
  const j = await r.json();
  const out = {};
  for (const k of j.keys || []) {
    try { out[k.kid] = await crypto.subtle.importKey('jwk', { kty: k.kty, crv: k.crv, x: k.x, y: k.y }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']); } catch { /* */ }
  }
  _jwks = out; _jwksAt = Date.now();
  return out;
}
const b64uDec = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
async function authUser(request, env, slug) {
  const h = request.headers.get('authorization') || '';
  const m = /^Bearer\s+([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(h);
  if (!m) return null;
  try {
    const head = JSON.parse(new TextDecoder().decode(b64uDec(m[1])));
    if (head.alg !== 'ES256') return null;
    let ks = await jwksKeys(false);
    if (!ks[head.kid]) ks = await jwksKeys(true);            // مفتاحٌ جديد بعد تدوير
    const key = ks[head.kid];
    if (!key) return null;
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64uDec(m[3]), new TextEncoder().encode(`${m[1]}.${m[2]}`));
    if (!ok) return null;
    const p = JSON.parse(new TextDecoder().decode(b64uDec(m[2])));
    if (p.aud !== `app:${slug}`) return null;                 // مفتاحُ تطبيقٍ آخر لا يصلح هنا
    if (p.iss !== 'https://palnovaa.com') return null;
    if (!p.exp || p.exp * 1000 < Date.now()) return null;
    if (!/^u_[a-f0-9]{24}$/.test(p.sub || '')) return null;
    return p;
  } catch { return null; }
}

/* ------------------------- خلفيّة البيانات (D1) ------------------------- */
let _schemaReady = false;
async function ensureSchema(db) {
  if (_schemaReady) return;
  await db.exec('CREATE TABLE IF NOT EXISTS items (app TEXT NOT NULL, collection TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (app, collection, id));');
  // مالكُ العنصر (معرّف المستخدم الزوجيّ) — عمودٌ إضافيّ متوافقٌ رجعيّاً (NULL = عنصرٌ مفتوح قديم)
  try { await db.exec('ALTER TABLE items ADD COLUMN owner TEXT;'); } catch { /* موجود */ }
  _schemaReady = true;
}
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'access-control-allow-headers': 'content-type, authorization',
  'access-control-max-age': '86400',
};
const rowToItem = (r, who) => { let d = {}; try { d = JSON.parse(r.data); } catch { /* */ } return { ...d, id: r.id, created: r.created, updated: r.updated, _owner: r.owner || null, _mine: !!(who && r.owner && r.owner === who.sub) }; };

async function handleData(request, env, slug, url, mode) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (!env.APP_DB) return json({ ok: false, reason: 'db_unavailable', hint: 'اربط قاعدة D1 باسم APP_DB في إعدادات الـWorker.' }, 503, true);

  const db = env.APP_DB;
  const prefix = API_PREFIX + mode;
  const rest = url.pathname.slice(prefix.length).replace(/^\/+/, ''); // "" | "col" | "col/id"
  const seg = rest ? rest.split('/') : [];
  const col = seg[0] || '';
  const id = seg[1] || '';
  const who = await authUser(request, env, slug);

  // الخاصّة: تتطلّب دخولاً، وتُخزَّن في مجموعةٍ داخليّة لا يصل إليها إلا صاحبها
  if (mode === 'user' && !who) return json({ ok: false, reason: 'unauthenticated', hint: 'سجّل الدخول عبر PN.auth.login()' }, 401, true);
  const store = mode === 'user' ? `~${who.sub}~${col}` : col;

  try {
    await ensureSchema(db);

    // GET /__pn/<mode> → قائمة المجموعات وأعدادها
    if (!col) {
      if (request.method !== 'GET') return json({ ok: false, reason: 'method' }, 405, true);
      const rs = mode === 'user'
        ? await db.prepare("SELECT collection, COUNT(*) AS n FROM items WHERE app=? AND collection LIKE ? GROUP BY collection ORDER BY collection").bind(slug, `~${who.sub}~%`).all()
        : await db.prepare("SELECT collection, COUNT(*) AS n FROM items WHERE app=? AND collection NOT LIKE '~%' GROUP BY collection ORDER BY collection").bind(slug).all();
      const collections = (rs.results || []).map((r) => ({ name: mode === 'user' ? r.collection.split('~').pop() : r.collection, count: r.n }));
      return json({ ok: true, collections }, 200, true);
    }
    if (!NAME_RE.test(col)) return json({ ok: false, reason: 'bad_collection' }, 400, true);

    // مستوى المجموعة
    if (!id) {
      if (request.method === 'GET') {
        const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(url.searchParams.get('limit') || '100', 10) || 100));
        const offset = Math.max(0, parseInt(url.searchParams.get('offset') || '0', 10) || 0);
        const mine = mode === 'data' && url.searchParams.get('mine') === '1';
        if (mine && !who) return json({ ok: false, reason: 'unauthenticated' }, 401, true);
        const rs = mine
          ? await db.prepare('SELECT id,data,created,updated,owner FROM items WHERE app=? AND collection=? AND owner=? ORDER BY created DESC LIMIT ? OFFSET ?').bind(slug, store, who.sub, limit, offset).all()
          : await db.prepare('SELECT id,data,created,updated,owner FROM items WHERE app=? AND collection=? ORDER BY created DESC LIMIT ? OFFSET ?').bind(slug, store, limit, offset).all();
        const items = (rs.results || []).map((r) => rowToItem(r, who));
        return json({ ok: true, items, limit, offset }, 200, true);
      }
      if (request.method === 'POST') {
        const body = await readJson(request); if (body.__err) return json({ ok: false, reason: body.__err }, 400, true);
        const docId = (typeof body.id === 'string' && ID_RE.test(body.id)) ? body.id : genId();
        const exists = await db.prepare('SELECT owner FROM items WHERE app=? AND collection=? AND id=?').bind(slug, store, docId).first();
        if (exists && !canWrite(exists.owner, who)) return json({ ok: false, reason: 'forbidden' }, 403, true);
        const item = await upsert(db, slug, store, docId, body, false, ownerFor(mode, who, exists));
        return json({ ok: true, item: decorate(item, who) }, 201, true);
      }
      if (request.method === 'DELETE' && url.searchParams.get('all') === '1') {
        // المسح الجماعيّ لا يطال إلا ما يحقّ للطالب: الخاصّة كلّها لصاحبها، والمشتركة = المفتوحة + ما يملكه
        if (mode === 'user') await db.prepare('DELETE FROM items WHERE app=? AND collection=?').bind(slug, store).run();
        else if (who) await db.prepare('DELETE FROM items WHERE app=? AND collection=? AND (owner IS NULL OR owner=?)').bind(slug, store, who.sub).run();
        else await db.prepare('DELETE FROM items WHERE app=? AND collection=? AND owner IS NULL').bind(slug, store).run();
        return json({ ok: true, cleared: true }, 200, true);
      }
      return json({ ok: false, reason: 'method' }, 405, true);
    }

    // مستوى العنصر
    if (!ID_RE.test(id)) return json({ ok: false, reason: 'bad_id' }, 400, true);
    const cur = await db.prepare('SELECT id,data,created,updated,owner FROM items WHERE app=? AND collection=? AND id=?').bind(slug, store, id).first();
    if (request.method === 'GET') {
      if (!cur) return json({ ok: false, reason: 'not_found' }, 404, true);
      return json({ ok: true, item: rowToItem(cur, who) }, 200, true);
    }
    if (request.method === 'PUT' || request.method === 'PATCH') {
      if (cur && !canWrite(cur.owner, who)) return json({ ok: false, reason: 'forbidden', hint: 'هذا العنصر يملكه مستخدمٌ آخر' }, 403, true);
      const body = await readJson(request); if (body.__err) return json({ ok: false, reason: body.__err }, 400, true);
      const item = await upsert(db, slug, store, id, body, request.method === 'PATCH', ownerFor(mode, who, cur));
      return json({ ok: true, item: decorate(item, who) }, 200, true);
    }
    if (request.method === 'DELETE') {
      if (cur && !canWrite(cur.owner, who)) return json({ ok: false, reason: 'forbidden', hint: 'هذا العنصر يملكه مستخدمٌ آخر' }, 403, true);
      await db.prepare('DELETE FROM items WHERE app=? AND collection=? AND id=?').bind(slug, store, id).run();
      return json({ ok: true }, 200, true);
    }
    return json({ ok: false, reason: 'method' }, 405, true);
  } catch (e) {
    return json({ ok: false, reason: 'server', detail: String(e && e.message || e).slice(0, 200) }, 500, true);
  }
}
// الصلاحيّة: العنصرُ المفتوح (بلا مالك) يكتبه أيّ أحد كما كان؛ المملوكُ يكتبه مالكُه فقط
const canWrite = (owner, who) => !owner || (who && owner === who.sub);
// المالك عند الإنشاء: المسجَّل يُوسَم عنصرُه؛ والتعديلُ لا يغيّر المالك أبداً
const ownerFor = (mode, who, existing) => (existing ? existing.owner || null : (who ? who.sub : null));
const decorate = (item, who) => ({ ...item, _mine: !!(who && item._owner === who.sub) });

async function upsert(db, app, col, id, body, merge, owner) {
  const now = Date.now();
  const clean = { ...body };
  for (const k of ['id', 'created', 'updated', '_owner', '_mine']) delete clean[k];   // حقولٌ تديرها المنصّة فقط
  let data, created;
  const prev = await db.prepare('SELECT data,created FROM items WHERE app=? AND collection=? AND id=?').bind(app, col, id).first();
  created = prev ? prev.created : now;
  if (merge) {
    let base = {}; if (prev) { try { base = JSON.parse(prev.data); } catch { /* */ } }
    data = JSON.stringify({ ...base, ...clean });
  } else data = JSON.stringify(clean);
  await db.prepare('INSERT INTO items (app,collection,id,data,created,updated,owner) VALUES (?,?,?,?,?,?,?) ON CONFLICT(app,collection,id) DO UPDATE SET data=excluded.data, updated=excluded.updated').bind(app, col, id, data, created, now, owner || null).run();
  return { ...JSON.parse(data), id, created, updated: now, _owner: owner || null };
}

async function readJson(request) {
  const len = parseInt(request.headers.get('content-length') || '0', 10);
  if (len > MAX_BODY) return { __err: 'too_large' };
  let txt; try { txt = await request.text(); } catch { return { __err: 'read' }; }
  if (txt.length > MAX_BODY) return { __err: 'too_large' };
  if (!txt) return {};
  try { const o = JSON.parse(txt); return (o && typeof o === 'object' && !Array.isArray(o)) ? o : { __err: 'not_object' }; }
  catch { return { __err: 'bad_json' }; }
}

function genId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function json(obj, status = 200, cors = false) {
  const headers = { 'content-type': 'application/json; charset=utf-8' };
  if (cors) Object.assign(headers, CORS);
  return new Response(JSON.stringify(obj), { status, headers });
}

function notFound(msg) {
  return new Response(
    `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"><title>غير موجود</title></head>` +
    `<body style="font-family:system-ui,'Segoe UI',sans-serif;background:#0A0B0D;color:#C8CDD4;display:grid;place-items:center;min-height:100vh;margin:0">` +
    `<div style="text-align:center;padding:24px"><h1 style="color:#E07B39;font-size:46px;margin:0">٤٠٤</h1>` +
    `<p style="opacity:.8">${msg || 'الصفحة غير موجودة.'}</p>` +
    `<p><a href="https://palnovaa.com" style="color:#E07B39">العودة للموقع</a></p></div></body></html>`,
    { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } }
  );
}
