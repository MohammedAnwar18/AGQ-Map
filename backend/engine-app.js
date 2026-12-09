/* ============================================================================
   «وصفُ التطبيق» (manifest) — قلبُ التطبيقات الكاملة التي يبنيها المحرّك
   ----------------------------------------------------------------------------
   <script type="application/json" id="pn-app">{…}</script> داخل index.html يصف:
   الصفحات، ومجموعات البيانات بحقولها وصلاحيّاتها، والأدوار، وإعدادات الموقع.
   يُقرأ منه شيئان: واجهةُ الإدارة (pn-app.js في المتصفّح)، وقواعدُ الحماية على الخادم
   (routes/appdb.js) — فالخادمُ لا يثق إلّا بنسخته المحفوظة هنا بعد التنظيف.
   ============================================================================ */
const pool = require('./config/database');

const NAME_RE = /^[a-z][a-z0-9_]{1,30}$/;
const ROLE_RE = /^[a-z][a-z0-9_-]{1,19}$/;
const TYPES = ['text', 'textarea', 'number', 'money', 'select', 'multiselect', 'boolean', 'date', 'time', 'datetime', 'image', 'location', 'phone', 'email', 'url', 'color', 'ref'];
const OPS = ['read', 'create', 'update', 'delete'];
const SAFE = { read: 'owner', create: 'user', update: 'owner', delete: 'owner' };
const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, n);

/* قاعدةُ صلاحيّة: public | user | owner | admin | قائمةُ أدوار. ما لا نفهمه ⇒ admin (الأضيق) */
function cleanRule(v, op) {
    if (v == null) return SAFE[op];
    if (Array.isArray(v)) { const l = v.map(String).filter((x) => ROLE_RE.test(x) && !['public', 'user', 'owner'].includes(x)).slice(0, 6); return l.length ? l : 'admin'; }
    const s = String(v);
    // التعديلُ والحذفُ العامّ ممنوعان: زائرٌ مجهولٌ لا يمسّ بيانات غيره مهما قال الوصف
    if ((op === 'update' || op === 'delete') && (s === 'public' || s === 'user')) return 'owner';
    if (op === 'create' && s === 'owner') return 'user';
    return ['public', 'user', 'owner', 'admin'].includes(s) ? s : (ROLE_RE.test(s) ? [s] : 'admin');
}
function cleanField(f) {
    if (!f || !NAME_RE.test(String(f.name || '')) || ['id', 'created', 'updated'].includes(f.name)) return null;
    const o = { name: f.name, label: str(f.label || f.name, 60), type: TYPES.includes(f.type) ? f.type : 'text' };
    if (f.required) o.required = true;
    if (f.private) o.private = true;       // لا يراه إلّا صاحبُ العنصر والمدير
    if (f.adminOnly) o.adminOnly = true;   // لا يكتبه إلّا المدير (حالةُ الطلب مثلاً)
    if (f.hint) o.hint = str(f.hint, 120);
    if (Array.isArray(f.options)) o.options = f.options.slice(0, 40).map((x) => (x && typeof x === 'object' ? { value: str(x.value, 60), label: str(x.label || x.value, 60) } : { value: str(x, 60), label: str(x, 60) })).filter((x) => x.value);
    if (['string', 'number', 'boolean'].includes(typeof f.default)) o.default = typeof f.default === 'string' ? str(f.default, 120) : f.default;
    if (f.type === 'ref' && NAME_RE.test(String(f.ref || ''))) o.ref = f.ref;
    return o;
}
function cleanManifest(m) {
    if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
    const out = { v: 1, name: str(m.name, 60), tagline: str(m.tagline, 120), accounts: m.accounts !== false, signup: m.signup !== false, pages: [], collections: [], roles: [], settings: [] };
    for (const p of (Array.isArray(m.pages) ? m.pages : []).slice(0, 24)) {
        const path = str(p && p.path, 80);
        if (!/^\/[\w:/-]*$/.test(path) || /^\/(admin|login|signup|forgot|invite|account)(\/|$)/.test(path)) continue;
        out.pages.push({ path, title: str(p.title, 60), purpose: str(p.purpose, 300), ...(p.auth ? { auth: true } : {}) });
    }
    const seen = new Set();
    for (const c of (Array.isArray(m.collections) ? m.collections : []).slice(0, 16)) {
        const name = String((c && c.name) || '');
        if (!NAME_RE.test(name) || seen.has(name)) continue;
        seen.add(name);
        const a = c.access || {};
        const col = { name, label: str(c.label || name, 60), one: str(c.one || '', 40), fields: (Array.isArray(c.fields) ? c.fields : []).slice(0, 24).map(cleanField).filter(Boolean), access: {} };
        for (const op of OPS) col.access[op] = cleanRule(a[op], op);
        if (c.titleField && col.fields.some((f) => f.name === c.titleField)) col.titleField = c.titleField;
        if (Array.isArray(c.unique)) { const u = c.unique.map(String).filter((n) => col.fields.some((f) => f.name === n)).slice(0, 4); if (u.length) col.unique = u; }
        if (c.notify) col.notify = true;
        if (Array.isArray(c.seed)) {
            const s = c.seed.filter((x) => x && typeof x === 'object' && !Array.isArray(x)).slice(0, 60).map((x) => pickFields(x, col));
            if (s.length && JSON.stringify(s).length < 60000) col.seed = s;
        }
        out.collections.push(col);
    }
    out.roles = (Array.isArray(m.roles) ? m.roles : []).slice(0, 6).map((r) => (typeof r === 'string' ? { id: r, label: r } : { id: String((r && r.id) || ''), label: str(r && r.label, 40) })).filter((r) => ROLE_RE.test(r.id) && !['admin', 'user', 'public', 'owner'].includes(r.id));
    out.settings = (Array.isArray(m.settings) ? m.settings : []).slice(0, 24).map(cleanField).filter(Boolean).map((f) => { delete f.private; delete f.adminOnly; return f; });
    const geo = require('./engine-geo').cleanGeo(m.geo);
    if (geo) out.geo = geo;
    return out;
}
/* وصفٌ مكانيٌّ فقط (أداةُ خريطةٍ بلا صفحاتٍ ولا حسابات) — لا قاعدةَ بياناتٍ ولا مكتبةَ موقع */
const geoOnly = (m) => !!(m && m.geo && !m.pages.length && !m.collections.length);
/* لا يُحفظ إلّا ما عُرّف من حقول، وبحجمٍ معقول */
function pickFields(x, col) {
    const o = {};
    for (const f of col.fields) if (x[f.name] !== undefined) o[f.name] = x[f.name];
    return o;
}

const TAG_RE = /<script\b(?=[^>]*\bid=["']pn-app["'])[^>]*>([\s\S]*?)<\/script>/i;
function extractManifest(html) {
    const m = TAG_RE.exec(String(html || ''));
    if (!m) return null;
    try { return cleanManifest(JSON.parse(m[1])); } catch { return null; }
}
// سطرٌ لكلّ عنصر: تعديلاتُ المحرّك التفاضليّة تحتاج مقاطعَ قصيرة تطابقها
const tagOf = (m) => `<script type="application/json" id="pn-app">${JSON.stringify(m).replace(/</g, '\\u003c').replace(/\},\{"(name|path)":/g, '},\n{"$1":')}</script>`;
const SDK = '<script src="https://palnovaa.com/pn-auth.js"></script>\n<script src="https://palnovaa.com/pn-app.js"></script>';
/* يضمن وجود الوصف ومكتبته في المستند (حتميّاً، لا اعتماداً على ذاكرة النموذج) */
function embedManifest(html, manifest) {
    let h = String(html || '');
    if (!h) return h;
    // دالّةٌ في replace: النصُّ قد يحوي $& فلا يُفسَّر
    if (manifest) h = TAG_RE.test(h) ? h.replace(TAG_RE, () => tagOf(manifest)) : h.replace(/<head\b[^>]*>/i, (s) => `${s}\n${tagOf(manifest)}`);
    if (!TAG_RE.test(h)) return h;
    const man = manifest || extractManifest(h);
    h = h.replace(/[ \t]*<script\b[^>]*src=["']https:\/\/(?:www\.)?palnovaa\.com\/pn-(?:auth|app|geo)\.js["'][^>]*>\s*<\/script>\s*\n?/gi, '');
    const tags = [];
    if (man && man.geo && !/leaflet(?:\.min)?\.js/i.test(h)) tags.push('<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css">', '<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js" crossorigin="anonymous"></script>');
    if (!geoOnly(man)) tags.push(SDK);
    if (man && man.geo) tags.push('<script src="https://palnovaa.com/pn-geo.js"></script>');
    return h.replace(TAG_RE, (s) => `${s}\n${tags.join('\n')}`);
}
/* ينظّف ما قد يخترعه الكاتب رغم المنع — حتميّاً: قيمُ التواصل المكتوبة داخل خاناتِ الإعدادات
   التي لم يملأها صاحبُ الموقع بعد (data-pn-text)، وعدّاداتُ الإنجاز البديلة ${n || '24'} */
function scrubFakes(code, manifest) {
    const empty = new Set((manifest.settings || []).filter((f) => f.default === undefined).map((f) => f.name));
    return String(code || '')
        .replace(/(<(\w+)\b[^<>]*\bdata-pn-text=["'](\w+)["'][^<>]*>)[^<`]{1,240}(<\/\2>)/g, (s, open, tag, name, close) => (empty.has(name) ? open + close : s))
        // قيمةٌ بديلة في الشرط: x ? fmt(x) : "3,200"
        .replace(/(\?[^:;\n?]{1,90}:\s*)(["'])\d{1,3}(?:[,٬]\d{3})+\2/g, (s, a, q) => a + q + '—' + q)
        .replace(/(\$\{[^{}`]*?)(\|\||\?\?)\s*(['"])[+]?[1-9][\d,.]*\s*[%+]?\3\s*\}(?=\s*<\/)/g, (s, a) => a + '|| 0}');
}
/* عند النشر: اسمُ التطبيق (للدومينات الخاصّة) + base كي تعمل الروابطُ العميقة /services/5 */
function publishInject(slug, html) {
    const h = String(html || '');
    if (!/palnovaa\.com\/pn-(auth|app)\.js/.test(h)) return h;   // الوصفُ المكانيّ وحده لا يحتاجها
    const base = TAG_RE.test(h) ? "if(location.origin!=='null'&&location.pathname.indexOf('/apps/')!==0){var b=document.createElement('base');b.href='/';document.head.appendChild(b)}" : '';
    return h.replace(/<head\b[^>]*>/i, (s) => `${s}<script>window.__PN_APP=${JSON.stringify(slug)};${base}</script>`);
}

let ready = null;
function ensure() {
    if (!ready) ready = pool.query(`
        CREATE TABLE IF NOT EXISTS app_configs (slug TEXT PRIMARY KEY, manifest JSONB NOT NULL, seeded JSONB DEFAULT '[]'::jsonb, media_bytes BIGINT DEFAULT 0, updated_at TIMESTAMPTZ DEFAULT now());
        CREATE TABLE IF NOT EXISTS app_docs (
            slug TEXT NOT NULL, col TEXT NOT NULL, id TEXT NOT NULL, data JSONB NOT NULL DEFAULT '{}'::jsonb, owner TEXT, ukey TEXT,
            created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY (slug, col, id));
        CREATE UNIQUE INDEX IF NOT EXISTS app_docs_ukey ON app_docs(slug, col, ukey) WHERE ukey IS NOT NULL;
        CREATE INDEX IF NOT EXISTS app_docs_list ON app_docs(slug, col, created_at DESC);`)
        .catch((e) => { ready = null; throw e; });
    return ready;
}
const newId = () => Date.now().toString(36) + require('crypto').randomBytes(5).toString('hex');

/* يُستدعى عند كلّ حفظٍ/نشر: الوصفُ الجديد يصير قواعدَ الخادم، والبذورُ تُزرع مرّةً واحدة لكلّ مجموعة */
async function syncApp(slug, html) {
    const m = extractManifest(html);
    if (!m || geoOnly(m)) return null;
    await ensure();
    const r = await pool.query(`INSERT INTO app_configs (slug, manifest) VALUES ($1,$2)
        ON CONFLICT (slug) DO UPDATE SET manifest=$2, updated_at=now() RETURNING seeded`, [slug, JSON.stringify(m)]);
    const seeded = Array.isArray(r.rows[0] && r.rows[0].seeded) ? r.rows[0].seeded : [];
    for (const c of m.collections) {
        if (!c.seed || seeded.includes(c.name)) continue;
        // العلامةُ أولاً وبشرط: حفظان متزامنان لا يزرعان مرّتين
        const took = await pool.query(`UPDATE app_configs SET seeded = seeded || $2::jsonb WHERE slug=$1 AND NOT seeded @> $2::jsonb RETURNING 1`, [slug, JSON.stringify([c.name])]);
        if (!took.rows.length) continue;
        for (let i = 0; i < c.seed.length; i++) {
            await pool.query(`INSERT INTO app_docs (slug, col, id, data, created_at) VALUES ($1,$2,$3,$4, now() - ($5 || ' seconds')::interval) ON CONFLICT DO NOTHING`,
                [slug, c.name, newId() + i, JSON.stringify(c.seed[i]), String(i)]);
        }
    }
    return m;
}
async function getConfig(slug) {
    await ensure();
    const r = await pool.query('SELECT manifest, media_bytes FROM app_configs WHERE slug=$1', [slug]);
    return r.rows[0] || null;
}
function sitemap(slug, m) {
    const paths = (m.pages || []).filter((p) => !p.path.includes(':') && !p.auth).map((p) => p.path);
    if (!paths.includes('/')) paths.unshift('/');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((p) => `  <url><loc>https://${slug}.palnovaa.com${p}</loc></url>`).join('\n')}\n</urlset>\n`;
}

module.exports = { cleanManifest, extractManifest, embedManifest, geoOnly, scrubFakes, publishInject, syncApp, getConfig, ensure, newId, pickFields, sitemap, SAFE };
