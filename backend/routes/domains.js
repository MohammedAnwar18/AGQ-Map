/* ============================================================================
   دومينات PalNovaa Engine — /api/engine/domains

   الفكرة: المستخدم يبحث عن دومين عندنا، يشتريه من مسجّلٍ معروف (Porkbun —
   من أرخص الأسعار وقائمةُ أسعاره عامّة)، ثمّ يربطه بتطبيقه. الدومين ملكُه
   بالكامل، والتطبيق يبقى مستضافاً عندنا. لا نلمس أيَّ مالٍ ولا تجديد.

   • البحث: التوفّر من RDAP (السجلّ الرسميّ للدومينات: 404 = غير مسجّل)،
     والأسعار من واجهة Porkbun العامّة (مخزّنة 12 ساعة).
   • الربط: المستخدم يضيف 3 سجلّات DNS (A للجذر، CNAME لـwww، TXT للتحقّق من
     الملكيّة). سجلّ TXT ضروريّ: بدونه يستطيع أيُّ أحدٍ أن «يحجز» دومين غيره
     في جدولنا قبل صاحبه، فيظهر تطبيقُه حين يوجّه الصاحبُ DNS إلينا.
   • الخدمة: بوّابة الدومينات على data.palnovaa.com (deploy/domain-gateway)
     تُصدر شهادة HTTPS تلقائيّاً لكلّ دومينٍ مُتحقَّق فقط، وتعرض التطبيق.
   ============================================================================ */
const express = require('express');
const https = require('https');
const dns = require('dns').promises;
const crypto = require('crypto');
const pool = require('../config/database');
const { optionalAuth, authenticateToken } = require('../middleware/auth');

const router = express.Router();

const TARGET_HOST = (process.env.DOMAIN_TARGET_HOST || 'data.palnovaa.com').trim();
const TARGET_IP = (process.env.DOMAIN_TARGET_IP || '2.31.223.108').trim();
const BUY_URL = (process.env.DOMAIN_BUY_URL || 'https://porkbun.com/checkout/search?q={domain}').trim();
const PER_USER = parseInt(process.env.PALNOVAA_DOMAINS_PER_USER, 10) || 5;
const TLDS = ['com', 'net', 'org', 'app', 'dev', 'io', 'co', 'online', 'site', 'tech', 'store', 'me'];

const ownerOf = (req) => (req.user && (req.user.userId || req.user.id)) || null;

/* -------------------------------- الجدول -------------------------------- */
let ready = null;
function ensure() {
    if (!ready) ready = pool.query(`
        CREATE TABLE IF NOT EXISTS engine_domains (
            domain TEXT PRIMARY KEY,
            slug TEXT NOT NULL,
            owner_id INTEGER NOT NULL,
            token TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            verified_at TIMESTAMPTZ,
            checked_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS idx_engine_domains_slug ON engine_domains(slug);
        CREATE INDEX IF NOT EXISTS idx_engine_domains_owner ON engine_domains(owner_id);
    `).catch((e) => { ready = null; throw e; });
    return ready;
}

/* ------------------------------ أدوات عامّة ------------------------------ */
const DOMAIN_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
function normDomain(raw) {
    let d = String(raw || '').trim().toLowerCase();
    d = d.replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/\.$/, '');
    if (d.startsWith('www.')) d = d.slice(4);
    try { d = new URL('http://' + d).hostname; } catch { return null; }   // يحوّل الأحرف الدوليّة إلى punycode
    if (!DOMAIN_RE.test(d)) return null;
    if (d === 'palnovaa.com' || d.endsWith('.palnovaa.com')) return null;  // نطاقنا نحن
    return d;
}
// جزءُ البحث: «متجر نابلس» ← «mtjr-nablus»؟ لا نخمّن العربيّة — نقبل اللاتينيّة والأرقام والشرطة فقط
function normLabel(raw) {
    const s = String(raw || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '');
    const label = s.split('.')[0].replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '').slice(0, 63);
    const tld = s.includes('.') ? s.split('.').slice(1).join('.') : '';
    return { label, tld };
}

function getJSON(url, { method = 'GET', body = null, timeout = 7000 } = {}) {
    return new Promise((resolve) => {
        const u = new URL(url);
        const payload = body ? JSON.stringify(body) : null;
        const req = https.request({ method, hostname: u.hostname, path: u.pathname + u.search, timeout,
            headers: { Accept: 'application/rdap+json, application/json', 'User-Agent': 'PalNovaa-Engine/1.0',
                ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}) } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                res.resume();
                return resolve(getJSON(new URL(res.headers.location, url).toString(), { method, body, timeout }));
            }
            let s = ''; res.setEncoding('utf8');
            res.on('data', (c) => { if (s.length < 1.2e7) s += c; });   // قائمةُ أسعار Porkbun وحدها ~4MB
            res.on('end', () => { let j = null; try { j = JSON.parse(s); } catch { /* */ } resolve({ status: res.statusCode, json: j }); });
        });
        req.on('timeout', () => req.destroy(new Error('timeout')));
        req.on('error', () => resolve({ status: 0, json: null }));
        if (payload) req.write(payload);
        req.end();
    });
}

/* أسعار Porkbun وخريطة RDAP من IANA — كلاهما يُخزَّن 12 ساعة */
const TTL = 12 * 3600 * 1000;
let priceCache = { at: 0, data: null }, rdapCache = { at: 0, data: null };
async function prices() {
    if (priceCache.data && Date.now() - priceCache.at < TTL) return priceCache.data;
    const r = await getJSON('https://api.porkbun.com/api/json/v3/pricing/get', { method: 'POST', body: {}, timeout: 9000 });
    if (r.json && r.json.status === 'SUCCESS' && r.json.pricing) priceCache = { at: Date.now(), data: r.json.pricing };
    return priceCache.data || {};
}
async function rdapMap() {
    if (rdapCache.data && Date.now() - rdapCache.at < TTL) return rdapCache.data;
    const r = await getJSON('https://data.iana.org/rdap/dns.json', { timeout: 9000 });
    if (r.json && Array.isArray(r.json.services)) {
        const m = {};
        for (const [tlds, urls] of r.json.services) for (const t of tlds) m[t] = (urls.find((u) => u.startsWith('https://')) || urls[0]).replace(/\/?$/, '/');
        rdapCache = { at: Date.now(), data: m };
    }
    return rdapCache.data || {};
}

/* التوفّر: RDAP أوّلاً (404 = غير مسجّل). للامتدادات بلا RDAP نسأل DNS:
   وجودُ خوادم أسماء ⇒ محجوز، وغيابُها ⇒ «على الأرجح متاح» (يُحسم عند الشراء). */
async function availability(domain, map) {
    const tld = domain.split('.').slice(1).join('.');
    const base = map[tld] || map[domain.split('.').pop()];
    if (base) {
        const r = await getJSON(`${base}domain/${encodeURIComponent(domain)}`);
        if (r.status === 404) return 'available';
        if (r.status === 200) return 'taken';
    }
    try { const ns = await dns.resolveNs(domain); return ns && ns.length ? 'taken' : 'likely'; }
    catch (e) { return e && (e.code === 'ENOTFOUND' || e.code === 'ENODATA') ? 'likely' : 'unknown'; }
}

const buyUrl = (d) => BUY_URL.replace('{domain}', encodeURIComponent(d));
const money = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? Math.round(n * 100) / 100 : null; };

/* ================================ البحث ================================ */
// GET /search?q=myshop  أو  ?q=myshop.app  → قائمةٌ بالامتدادات الشائعة مع التوفّر والسعر
const searchHits = new Map();   // حدٌّ بسيطٌ للمعدّل لكلّ عنوان
router.get('/search', optionalAuth, async (req, res) => {
    const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
    const now = Date.now(), h = (searchHits.get(ip) || []).filter((t) => now - t < 60000);
    if (h.length >= 20) return res.status(429).json({ ok: false, reason: 'كثرت عمليّات البحث — انتظر دقيقة.' });
    h.push(now); searchHits.set(ip, h);

    const { label, tld } = normLabel(req.query.q);
    if (!label || label.length < 2) return res.json({ ok: false, reason: 'اكتب اسماً بالأحرف اللاتينيّة أو الأرقام (حرفان على الأقلّ).' });
    try {
        const [p, map] = await Promise.all([prices(), rdapMap()]);
        const order = tld && p[tld] ? [tld, ...TLDS.filter((t) => t !== tld)] : TLDS;
        const list = order.filter((t) => p[t]).slice(0, 12);
        const results = await Promise.all(list.map(async (t) => {
            const domain = `${label}.${t}`;
            const st = await availability(domain, map);
            const pr = p[t] || {};
            return { domain, tld: t, status: st, price: money(pr.registration), renewal: money(pr.renewal), currency: 'USD', buyUrl: buyUrl(domain) };
        }));
        res.json({ ok: true, label, registrar: 'Porkbun', results });
    } catch (e) {
        res.json({ ok: false, reason: 'تعذّر البحث الآن — أعد المحاولة بعد قليل.' });
    }
});

/* ============================ الربط والتحقّق ============================ */
const recordsFor = (d, token) => ([
    { type: 'A', name: '@', host: d, value: TARGET_IP, note: 'يوجّه الدومين الأساسيّ إلى خوادم PalNovaa' },
    { type: 'CNAME', name: 'www', host: 'www.' + d, value: TARGET_HOST, note: 'يجعل www يعمل أيضاً' },
    { type: 'TXT', name: '_palnovaa', host: '_palnovaa.' + d, value: `palnovaa-verify=${token}`, note: 'يثبت أنّك مالك الدومين' },
]);
const shape = (r) => ({ domain: r.domain, slug: r.slug, status: r.status, verifiedAt: r.verified_at, records: recordsFor(r.domain, r.token), url: `https://${r.domain}` });

async function canEditSlug(slug, uid) {
    const r = await pool.query('SELECT owner_id FROM engine_projects WHERE slug=$1', [slug]);
    if (!r.rows.length) return { ok: false, code: 404, reason: 'المشروع غير موجود — انشره أوّلاً.' };
    if (String(r.rows[0].owner_id || '') !== String(uid)) return { ok: false, code: 403, reason: 'هذا المشروع ليس لحسابك.' };
    return { ok: true };
}

// GET /?slug=xxxx → دومينات المشروع
router.get('/', authenticateToken, async (req, res) => {
    try {
        await ensure();
        const slug = String(req.query.slug || '');
        const r = await pool.query('SELECT * FROM engine_domains WHERE owner_id=$1 AND ($2 = \'\' OR slug=$2) ORDER BY created_at DESC', [ownerOf(req), slug]);
        res.json({ ok: true, domains: r.rows.map(shape), target: { host: TARGET_HOST, ip: TARGET_IP } });
    } catch (e) { res.json({ ok: false, reason: 'تعذّر جلب الدومينات.' }); }
});

// POST /  { slug, domain } → يسجّل الربط (بانتظار DNS) ويُعيد السجلّات المطلوبة
router.post('/', authenticateToken, async (req, res) => {
    try {
        await ensure();
        const uid = ownerOf(req);
        const domain = normDomain(req.body?.domain);
        const slug = String(req.body?.slug || '').trim();
        if (!domain) return res.json({ ok: false, reason: 'اكتب دوميناً صحيحاً مثل myshop.com' });
        if (!/^[a-z0-9]{5,12}$/.test(slug)) return res.json({ ok: false, reason: 'انشر المشروع أوّلاً ليصبح له رابط.' });
        const own = await canEditSlug(slug, uid);
        if (!own.ok) return res.status(own.code).json({ ok: false, reason: own.reason });

        const cur = await pool.query('SELECT * FROM engine_domains WHERE domain=$1', [domain]);
        if (cur.rows.length) {
            const row = cur.rows[0];
            if (String(row.owner_id) !== String(uid)) {
                // دومينٌ لم يُتحقَّق منه لا يحجب صاحبَه الحقيقيّ: من يُثبت الملكيّة أوّلاً يأخذه
                if (row.status === 'active') return res.json({ ok: false, reason: 'هذا الدومين مربوطٌ بحسابٍ آخر.' });
                const token = crypto.randomBytes(12).toString('hex');
                const up = await pool.query('UPDATE engine_domains SET slug=$2, owner_id=$3, token=$4, status=\'pending\', verified_at=NULL, created_at=now() WHERE domain=$1 RETURNING *', [domain, slug, uid, token]);
                return res.json({ ok: true, domain: shape(up.rows[0]) });
            }
            const up = await pool.query('UPDATE engine_domains SET slug=$2 WHERE domain=$1 RETURNING *', [domain, slug]);   // نقلُه لمشروعٍ آخر للمالك نفسه
            return res.json({ ok: true, domain: shape(up.rows[0]) });
        }
        const n = await pool.query('SELECT count(*)::int AS n FROM engine_domains WHERE owner_id=$1', [uid]);
        if (n.rows[0].n >= PER_USER) return res.json({ ok: false, reason: `وصلت للحدّ الأقصى (${PER_USER} دومينات). احذف دوميناً لتضيف غيره.` });
        const token = crypto.randomBytes(12).toString('hex');
        const ins = await pool.query('INSERT INTO engine_domains (domain, slug, owner_id, token) VALUES ($1,$2,$3,$4) RETURNING *', [domain, slug, uid, token]);
        res.json({ ok: true, domain: shape(ins.rows[0]) });
    } catch (e) { res.json({ ok: false, reason: 'تعذّر ربط الدومين.' }); }
});

/* فحصُ DNS: الجذرُ يشير إلينا (A أو CNAME مسطّح)، وTXT يحمل رمزنا.
   نسأل خوادمَ عامّة (1.1.1.1/8.8.8.8) لا ذاكرةَ الخادم — فالتغييرُ يظهر أسرع. */
const resolver = new dns.Resolver({ timeout: 4000, tries: 2 });
resolver.setServers(['1.1.1.1', '8.8.8.8']);
async function checkDns(domain, token) {
    const out = { a: false, www: false, txt: false, seen: { a: [], txt: [] } };
    try { const a = await resolver.resolve4(domain); out.seen.a = a; out.a = a.includes(TARGET_IP); } catch { /* */ }
    try {
        const c = await resolver.resolveCname('www.' + domain).catch(() => []);
        if (c.some((x) => x.replace(/\.$/, '').toLowerCase() === TARGET_HOST)) out.www = true;
        else { const a = await resolver.resolve4('www.' + domain).catch(() => []); out.www = a.includes(TARGET_IP); }
    } catch { /* */ }
    try {
        const t = await resolver.resolveTxt('_palnovaa.' + domain);
        const flat = t.map((x) => x.join(''));
        out.seen.txt = flat.slice(0, 3);
        out.txt = flat.some((x) => x.trim() === `palnovaa-verify=${token}`);
    } catch { /* */ }
    return out;
}
function probeHttps(domain) {
    return new Promise((resolve) => {
        const req = https.request({ method: 'HEAD', hostname: domain, path: '/', timeout: 9000 }, (r) => { r.resume(); resolve(r.statusCode > 0 && r.statusCode < 500); });
        req.on('timeout', () => req.destroy());
        req.on('error', () => resolve(false));
        req.end();
    });
}

// POST /:domain/verify → يفحص DNS، ويفعّل الدومين متى اكتملت السجلّات
router.post('/:domain/verify', authenticateToken, async (req, res) => {
    try {
        await ensure();
        const domain = normDomain(req.params.domain);
        const r = await pool.query('SELECT * FROM engine_domains WHERE domain=$1 AND owner_id=$2', [domain, ownerOf(req)]);
        if (!r.rows.length) return res.status(404).json({ ok: false, reason: 'الدومين غير موجود في حسابك.' });
        let row = r.rows[0];
        const d = await checkDns(domain, row.token);
        const ok = d.a && d.txt;
        const status = ok ? 'active' : (row.status === 'active' && d.a ? 'active' : 'pending');   // المفعَّلُ يبقى فعّالاً ما دام يشير إلينا
        const up = await pool.query(`UPDATE engine_domains SET status=$2, checked_at=now(), verified_at = CASE WHEN $2='active' AND verified_at IS NULL THEN now() ELSE verified_at END WHERE domain=$1 RETURNING *`, [domain, status]);
        row = up.rows[0];
        const httpsOk = status === 'active' ? await probeHttps(domain) : false;   // أوّلُ طلبٍ يُصدر الشهادة
        res.json({ ok: true, domain: shape(row), dns: d, https: httpsOk });
    } catch (e) { res.json({ ok: false, reason: 'تعذّر الفحص الآن — أعد المحاولة.' }); }
});

// DELETE /:domain
router.delete('/:domain', authenticateToken, async (req, res) => {
    try {
        await ensure();
        const domain = normDomain(req.params.domain);
        const r = await pool.query('DELETE FROM engine_domains WHERE domain=$1 AND owner_id=$2', [domain, ownerOf(req)]);
        res.json({ ok: r.rowCount > 0 });
    } catch (e) { res.json({ ok: false }); }
});

module.exports = router;
module.exports._test = { normDomain, normLabel, availability, rdapMap, prices, checkDns };
