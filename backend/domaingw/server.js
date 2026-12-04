/* ============================================================================
   بوّابة الدومينات — تخدم تطبيقات المحرّك على دومينات المستخدمين الخاصّة.
   تعمل على data.palnovaa.com خلف Caddy (127.0.0.1:8092):

     myshop.com ──DNS A──▶ Caddy (شهادة HTTPS تلقائيّة عند الطلب)
                            └─▶ هذه البوّابة: myshop.com ← slug ← يجلب https://<slug>.palnovaa.com

   • GET /ask?domain=x  — يسأله Caddy قبل إصدار أيّ شهادة: 200 فقط لدومينٍ
     مُتحقَّقٍ منه (status='active'). بدونه يستطيع أيُّ أحدٍ توجيهَ آلاف
     الدومينات إلينا واستنزافَ حدود Let's Encrypt.
   • كلُّ ما عداه: يجد المشروع من اسم المضيف ويعرض نسخته المنشورة كما هي
     (عاملُ Cloudflare يخدم الملفّ الواحد والمشاريع متعدّدة الملفّات معاً).
   • www.<domain> يُحوَّل دائماً إلى الجذر (رابطٌ واحدٌ معتمد).
   ============================================================================ */
const http = require('http');
const https = require('https');
const pool = require('../config/database');

const PORT = parseInt(process.env.DGW_PORT, 10) || 8092;
const HOST = process.env.DGW_HOST || '127.0.0.1';
const APPS_BASE = (process.env.APPS_BASE || 'palnovaa.com').trim();
const TTL = 60 * 1000;

const cache = new Map();   // apex → { slug, at }
const clean = (h) => String(h || '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
async function slugFor(apex) {
    const c = cache.get(apex);
    if (c && Date.now() - c.at < TTL) return c.slug;
    let slug = null;
    try {
        const r = await pool.query("SELECT slug FROM engine_domains WHERE domain=$1 AND status='active'", [apex]);
        slug = r.rows[0] ? r.rows[0].slug : null;
    } catch { slug = c ? c.slug : null; }   // عطلٌ مؤقّت في القاعدة لا يُسقط موقعاً يعمل
    if (cache.size > 5000) cache.clear();
    cache.set(apex, { slug, at: Date.now() });
    return slug;
}

const PASS_REQ = ['accept', 'accept-language', 'accept-encoding', 'if-none-match', 'if-modified-since', 'range', 'user-agent'];
const PASS_RES = ['content-type', 'content-length', 'content-encoding', 'cache-control', 'etag', 'last-modified', 'content-range', 'accept-ranges', 'vary', 'location'];

const page = (title, msg) => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0E0C0A;color:#F4EDE4;font:16px/1.7 system-ui,"Segoe UI",Tahoma,sans-serif;text-align:center;padding:24px}
b{display:block;font-size:22px;margin-bottom:6px}a{color:#E07B39}</style></head><body><div><b>${title}</b>${msg}<br><br><a href="https://${APPS_BASE}/palnovaa-engine">PalNovaa Engine</a></div></body></html>`;

function send(res, code, html) {
    res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html);
}

const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, 'http://x');
        if (url.pathname === '/ask' && !req.headers['x-forwarded-for']) {          // من Caddy محلّيّاً فقط
            const d = clean(url.searchParams.get('domain'));
            const apex = d.startsWith('www.') ? d.slice(4) : d;
            const ok = apex && (await slugFor(apex));
            res.writeHead(ok ? 200 : 404); return res.end();
        }
        if (url.pathname === '/__health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }

        const host = clean(req.headers.host);
        if (host.startsWith('www.')) {
            res.writeHead(301, { Location: `https://${host.slice(4)}${req.url}` }); return res.end();
        }
        const slug = await slugFor(host);
        if (!slug) return send(res, 404, page('هذا الدومين غير مربوطٍ بعد', 'إن كنتَ صاحبه، أكمل الربط من نافذة «دومين خاص» في المحرّك.'));
        if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }

        const headers = { host: `${slug}.${APPS_BASE}` };
        for (const k of PASS_REQ) if (req.headers[k]) headers[k] = req.headers[k];
        const up = https.request({ method: req.method, hostname: `${slug}.${APPS_BASE}`, path: req.url, headers, timeout: 20000 }, (ur) => {
            const out = {};
            for (const k of PASS_RES) if (ur.headers[k]) out[k] = ur.headers[k];
            // تحويلٌ داخل عامل التطبيقات يجب أن يبقى على دومين المستخدم
            if (out.location) out.location = String(out.location).replace(new RegExp(`^https?://${slug}\\.${APPS_BASE.replace(/\./g, '\\.')}`, 'i'), `https://${host}`);
            out['x-content-type-options'] = 'nosniff';
            res.writeHead(ur.statusCode || 502, out);
            ur.pipe(res);
        });
        up.on('timeout', () => up.destroy(new Error('timeout')));
        up.on('error', () => { if (!res.headersSent) send(res, 502, page('تعذّر تحميل التطبيق', 'حاول مرّةً أخرى بعد لحظات.')); else res.end(); });
        up.end();
    } catch (e) {
        if (!res.headersSent) send(res, 500, page('حدث خطأ', 'حاول مرّةً أخرى.'));
    }
});

server.listen(PORT, HOST, () => console.log(`PalNovaa domain gateway on ${HOST}:${PORT}`));
const stop = () => server.close(() => process.exit(0));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
