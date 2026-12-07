/* ============================================================================
   استيراد هويّةٍ بصريّة من موقع (Brand import) — محرّك بالنوفا
   يجلب صفحة موقعٍ عامّ ويستخرج: الاسم، لوحة الألوان، الشعار، الخطوط.
   - آمن ضدّ SSRF: http(s) فقط، منفذا 80/443، كلّ قفزة تحويلٍ يُعاد فحصها، والاتّصال
     مُثبَّت على العنوان الذي فُحص (لا إعادة حلٍّ للاسم بعد الفحص ⇒ لا DNS rebinding).
   - حدودٌ صارمة للحجم والوقت؛ لا تُنفَّذ أيّ سكربتات من الصفحة (تحليلٌ نصّيّ فقط).
   - ألوان الشعار تُقرأ من بكسلاته (sharp) — أدقّ مصدرٍ للهويّة الحقيقيّة.
   ============================================================================ */
const http = require('http');
const https = require('https');
const net = require('net');
const dns = require('dns').promises;
let sharp = null; try { sharp = require('sharp'); } catch { /* اختياريّ */ }

const UA = 'Mozilla/5.0 (compatible; PalNovaa-Brand/1.0; +https://palnovaa.com/palnovaa-engine)';
const HTML_MAX = 2_500_000, CSS_MAX = 900_000, IMG_MAX = 2_000_000;

/* ---------------------------- الشبكة الآمنة ---------------------------- */
function isPrivateIp(ip) {
    if (net.isIPv4(ip)) {
        const p = ip.split('.').map(Number);
        if (p[0] === 10 || p[0] === 127 || p[0] === 0 || p[0] >= 224) return true;
        if (p[0] === 169 && p[1] === 254) return true;
        if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
        if (p[0] === 192 && p[1] === 168) return true;
        if (p[0] === 192 && p[1] === 0 && p[2] === 0) return true;
        if (p[0] === 198 && (p[1] === 18 || p[1] === 19)) return true;
        if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return true;
        return false;
    }
    const low = String(ip || '').toLowerCase();
    if (low === '::1' || low === '::') return true;
    if (low.startsWith('fe80') || low.startsWith('fc') || low.startsWith('fd') || low.startsWith('ff')) return true;
    if (low.startsWith('::ffff:')) return isPrivateIp(low.slice(7));
    return false;
}
const bad = (msg, code = 'bad_url') => Object.assign(new Error(msg), { code });

/** يفحص الرابط ويعيد عنواناً عامّاً مُثبَّتاً للاتّصال به */
async function resolvePublic(raw) {
    let u; try { u = new URL(raw); } catch { throw bad('رابطٌ غير صالح'); }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw bad('يُسمح بروابط http و https فقط');
    if (u.username || u.password) throw bad('رابطٌ غير صالح');
    if (u.port && !['80', '443'].includes(u.port)) throw bad('منفذٌ غير مسموح');
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(host)) throw bad('عنوانٌ محلّيّ غير مسموح');
    if (net.isIP(host)) { if (isPrivateIp(host)) throw bad('عنوانٌ داخليّ غير مسموح'); return { u, ip: host, family: net.isIP(host) }; }
    let addrs; try { addrs = await dns.lookup(host, { all: true }); } catch { throw bad('تعذّر الوصول إلى هذا النطاق — تأكّد من الرابط', 'dns'); }
    if (!addrs.length) throw bad('تعذّر الوصول إلى هذا النطاق', 'dns');
    for (const a of addrs) if (isPrivateIp(a.address)) throw bad('عنوانٌ داخليّ غير مسموح');
    return { u, ip: addrs[0].address, family: addrs[0].family };
}

function rawGet({ u, ip, family }, { timeoutMs, maxBytes, accept }) {
    return new Promise((resolve, reject) => {
        const mod = u.protocol === 'http:' ? http : https;
        const req = mod.request({
            method: 'GET', hostname: u.hostname, port: u.port || undefined, path: (u.pathname || '/') + u.search,
            servername: net.isIP(u.hostname) ? undefined : u.hostname,
            lookup: (_h, o, cb) => (o && o.all ? cb(null, [{ address: ip, family }]) : cb(null, ip, family)),            // ← مُثبَّت على العنوان المفحوص
            headers: { 'User-Agent': UA, Accept: accept || '*/*', 'Accept-Language': 'ar,en;q=0.8', 'Accept-Encoding': 'identity' },
        }, (res) => {
            const chunks = []; let n = 0;
            res.on('data', (c) => { n += c.length; if (n > maxBytes) { req.destroy(bad('المحتوى كبيرٌ جداً', 'too_big')); return; } chunks.push(c); });
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, buf: Buffer.concat(chunks) }));
            res.on('error', reject);
        });
        req.on('error', reject);
        req.setTimeout(timeoutMs, () => req.destroy(bad('انتهت مهلة الاتّصال بالموقع', 'timeout')));
        req.end();
    });
}

async function safeGet(url, { timeoutMs = 12000, maxBytes = HTML_MAX, accept, maxRedirects = 5 } = {}) {
    let cur = url;
    for (let i = 0; i <= maxRedirects; i++) {
        const target = await resolvePublic(cur);
        const r = await rawGet(target, { timeoutMs, maxBytes, accept });
        if (r.status >= 300 && r.status < 400 && r.headers.location) { cur = new URL(r.headers.location, cur).toString(); continue; }
        return { ...r, finalUrl: cur };
    }
    throw bad('تحويلاتٌ كثيرة', 'redirects');
}

/* ------------------------------ أدوات نصّيّة ------------------------------ */
function decodeHtml(buf, ctype) {
    let cs = (/charset=([\w-]+)/i.exec(ctype || '') || [])[1];
    if (!cs) { const head = buf.subarray(0, 4096).toString('latin1'); cs = (/<meta[^>]+charset=["']?([\w-]+)/i.exec(head) || [])[1]; }
    cs = (cs || 'utf-8').toLowerCase();
    try { return new TextDecoder(cs).decode(buf); } catch { return buf.toString('utf8'); }
}
const ent = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/\s+/g, ' ').trim();
function attrs(tag) {
    const o = {}; const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g; let m;
    const inner = tag.replace(/^<\s*[\w:-]+/, '').replace(/\/?>$/, '');
    while ((m = re.exec(inner))) o[m[1].toLowerCase()] = ent(m[3] ?? m[4] ?? m[5] ?? '');
    return o;
}
const tags = (html, name) => html.match(new RegExp(`<${name}\\b[^>]*>`, 'gi')) || [];
const abs = (href, base) => { try { const u = new URL(href, base); return /^https?:$/.test(u.protocol) ? u.toString() : null; } catch { return null; } };

/* ------------------------------ الألوان ------------------------------ */
const NAMED = { white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', navy: '#000080', maroon: '#800000', teal: '#008080', purple: '#800080', orange: '#ffa500', gold: '#ffd700', darkgreen: '#006400', darkblue: '#00008b', darkred: '#8b0000', crimson: '#dc143c', royalblue: '#4169e1', steelblue: '#4682b4', forestgreen: '#228b22', seagreen: '#2e8b57' };
function toHex(c) {
    if (!c) return null; c = String(c).trim().toLowerCase();
    if (NAMED[c]) return NAMED[c];
    let m = /^#([0-9a-f]{3,8})$/.exec(c);
    if (m) {
        let h = m[1]; if (h.length === 3 || h.length === 4) h = h.slice(0, 3).split('').map((x) => x + x).join('');
        if (h.length === 8 && parseInt(h.slice(6, 8), 16) < 160) return null;   // شفّافٌ كثيراً
        return '#' + h.slice(0, 6);
    }
    m = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(c);
    if (m) {
        if (m[4] != null) { const a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]); if (a < 0.6) return null; }
        return '#' + [m[1], m[2], m[3]].map((v) => Math.min(255, +v).toString(16).padStart(2, '0')).join('');
    }
    return null;
}
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function hsl(hex) {
    const [r, g, b] = rgb(hex).map((v) => v / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); const l = (mx + mn) / 2;
    const d = mx - mn; const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    let h = 0; if (d) { h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
    return { h, s, l };
}
const lum = (hex) => { const [r, g, b] = rgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const dist = (a, b) => { const p = rgb(a), q = rgb(b); const rm = (p[0] + q[0]) / 2; return Math.sqrt((2 + rm / 256) * (p[0] - q[0]) ** 2 + 4 * (p[1] - q[1]) ** 2 + (2 + (255 - rm) / 256) * (p[2] - q[2]) ** 2); };
const isNeutral = (hex) => { const { s, l } = hsl(hex); return s < 0.22 || l > 0.84 || l < 0.07 || (l < 0.17 && s < 0.4); };

/** يضيف وزناً للون مع دمج الألوان المتقاربة */
function addColor(bucket, hex, w, src) {
    if (!hex) return;
    for (const c of bucket) if (dist(c.hex, hex) < 34) { c.w += w; c.src.add(src); if (w > c.top) { c.top = w; } return; }
    bucket.push({ hex, w, top: w, src: new Set([src]) });
}

const VAR_HINT = /(primary|brand|main|accent|theme|secondary|highlight|link|base-color|color-1|maincolor)/i;
function cssColors(css, bucket, srcTag) {
    const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
    // متغيّرات CSS ذات أسماءٍ دالّة — أقوى إشارة في CSS
    let m; const vre = /--([\w-]+)\s*:\s*([^;}{]+)/g;
    while ((m = vre.exec(text))) { const hex = toHex(m[2]); if (hex && !isNeutral(hex)) addColor(bucket, hex, VAR_HINT.test(m[1]) ? 14 : 2, srcTag + ':var'); }
    const pre = /(background(?:-color)?|(?<![-\w])color|border(?:-[a-z]+)?-color|border(?:-[a-z]+)?|fill|stroke|outline-color)\s*:\s*([^;}{]+)/gi;
    while ((m = pre.exec(text))) {
        const prop = m[1].toLowerCase();
        const vals = m[2].match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|\b(?:white|black|navy|maroon|teal|purple|orange|gold|crimson|royalblue|steelblue|forestgreen|seagreen|darkgreen|darkblue|darkred)\b/gi) || [];
        for (const v of vals) { const hex = toHex(v); if (hex) addColor(bucket, hex, prop.startsWith('background') ? 3 : 1, srcTag); }
    }
}

/* ألوان الشعار من بكسلاته: تكميمٌ بسيط على نسخةٍ مصغّرة، نتجاهل الشفّاف والأبيض/الرماديّ */
async function logoColors(buf) {
    if (!sharp) return [];
    try {
        const { data, info } = await sharp(buf, { density: 96 }).resize(64, 64, { fit: 'inside' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const bins = new Map();
        for (let i = 0; i < data.length; i += info.channels) {
            if (data[i + 3] < 200) continue;
            const q = [data[i] >> 4, data[i + 1] >> 4, data[i + 2] >> 4].join(',');
            bins.set(q, (bins.get(q) || 0) + 1);
        }
        const out = [];
        for (const [k, n] of [...bins.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24)) {
            const hex = '#' + k.split(',').map((v) => ((+v << 4) + 8).toString(16).padStart(2, '0')).join('');
            if (!isNeutral(hex)) out.push({ hex, n });
        }
        return out;
    } catch { return []; }
}

/* ------------------------------ الشعار ------------------------------ */
function sanitizeSvg(svg) {
    let s = String(svg);
    if (!/<svg[\s>]/i.test(s)) return null;
    s = s.replace(/<\?xml[\s\S]*?\?>/g, '').replace(/<!DOCTYPE[\s\S]*?>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
    s = s.replace(/<(script|foreignObject|iframe|object|embed|audio|video)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<(script|foreignObject|iframe|object|embed)\b[^>]*\/?>/gi, '');
    s = s.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    s = s.replace(/\s(?:xlink:)?href\s*=\s*("|')\s*(?!#|data:image\/(?:png|jpe?g|gif|webp);)[^"']*\1/gi, '');
    s = s.replace(/javascript:/gi, '');
    return s.trim();
}

function logoCandidates(html, base) {
    const out = [];
    const push = (url, score, kind) => { const a = url && abs(url, base); if (a && !out.some((c) => c.url === a)) out.push({ url: a, score, kind }); };
    const headerEnd = (() => { const i = html.search(/<\/header>|<\/nav>/i); return i > 0 ? i : Math.min(html.length, 40000); })();
    // <img> بإشارة «logo»
    const re = /<img\b[^>]*>/gi; let m;
    while ((m = re.exec(html))) {
        const a = attrs(m[0]); const src = a.src || a['data-src'] || a['data-lazy-src'] || (a.srcset || '').split(/[\s,]+/)[0];
        if (!src || /^data:/.test(src) && src.length < 200) continue;
        const hay = `${a.class || ''} ${a.id || ''} ${a.alt || ''} ${src}`.toLowerCase();
        let s = 0;
        if (/logo|شعار|brand/.test(hay)) s += 60;
        if (/\blogo\b|site-logo|navbar-brand|custom-logo/.test(hay)) s += 20;
        if (m.index < headerEnd) s += 25;
        if (/sprite|banner|slider|hero|icon-|avatar|flag|partner|sponsor|footer/.test(hay)) s -= 35;
        if (/\.svg(\?|$)/i.test(src)) s += 8;
        if (s >= 50) push(src, s, 'logo');
    }
    // روابط داخل عنصر logo (مثل <a class="logo"><img>)
    const lre = /<(?:a|div|span)\b[^>]*(?:class|id)=["'][^"']*logo[^"']*["'][^>]*>[\s\S]{0,600}?<img\b[^>]*>/gi;
    while ((m = lre.exec(html))) { const img = /<img\b[^>]*>/i.exec(m[0]); const a = img && attrs(img[0]); if (a && (a.src || a['data-src'])) push(a.src || a['data-src'], 85, 'logo'); }
    for (const t of tags(html, 'link')) {
        const a = attrs(t); const rel = (a.rel || '').toLowerCase();
        if (/apple-touch-icon/.test(rel)) push(a.href, 40, 'icon');
        else if (/\bicon\b/.test(rel)) { const sz = parseInt((a.sizes || '').split('x')[0], 10) || 0; push(a.href, /\.svg/i.test(a.href || '') ? 38 : (sz >= 96 ? 34 : 18), 'icon'); }
    }
    for (const t of tags(html, 'meta')) {
        const a = attrs(t); const p = (a.property || a.name || '').toLowerCase();
        if (p === 'og:logo' || p === 'logo') push(a.content, 70, 'logo');
        if (p === 'og:image' || p === 'twitter:image') push(a.content, 12, 'image');
    }
    // JSON-LD: Organization.logo
    const ld = html.match(/<script[^>]+application\/ld\+json[^>]*>[\s\S]*?<\/script>/gi) || [];
    for (const blk of ld.slice(0, 6)) {
        const lm = /"logo"\s*:\s*(?:"([^"]+)"|\{[^}]*"url"\s*:\s*"([^"]+)")/.exec(blk);
        if (lm) push((lm[1] || lm[2]).replace(/\\\//g, '/'), 78, 'logo');
    }
    return out.sort((a, b) => b.score - a.score);
}

/** svg مضمَّن في الرأس بإشارة logo */
function inlineSvgLogo(html) {
    const re = /<(?:a|div|span|header)\b[^>]*(?:class|id)=["'][^"']*logo[^"']*["'][^>]*>\s*(<svg\b[\s\S]*?<\/svg>)/i;
    const m = re.exec(html.slice(0, 200000));
    if (!m || m[1].length > 120000 || m[1].length < 300) return null;
    const open = /<svg\b[^>]*>/i.exec(m[1])[0];
    const vb = /viewBox=["']\s*[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(open);
    const w = parseFloat((/\swidth=["']?([\d.]+)/i.exec(open) || [])[1]) || (vb ? +vb[1] : 0);
    if (w && w <= 32 && (!vb || +vb[1] <= 32)) return null;   // أيقونةٌ صغيرة (قائمة/بحث) لا شعار
    return sanitizeSvg(m[1]);
}

/** يطبّع صورة شعار: SVG معقَّم، أو نقطيّة ← PNG مقصوص الحواف بحدٍّ أقصى 640×320 */
async function normalizeImage(buf, ct = '', hint = '') {
    if (!buf || !buf.length) return null;
    ct = String(ct || '').toLowerCase();
    const head = buf.subarray(0, 300).toString('utf8');
    if (/svg/.test(ct) || /<svg[\s>]/i.test(head) || /\.svg(\?|$)/i.test(hint)) {
        const svg = sanitizeSvg(buf.toString('utf8')); if (!svg) return null;
        return { kind: 'svg', buf: Buffer.from(svg, 'utf8'), mime: 'image/svg+xml', ext: 'svg' };
    }
    if (/icon|ico/.test(ct) || /\.ico(\?|$)/i.test(hint)) return null;   // sharp لا يقرأ ICO
    if (!sharp) return /^image\/(png|jpeg|webp)$/.test(ct) ? { kind: 'raster', buf, mime: ct, ext: ct.split('/')[1].replace('jpeg', 'jpg') } : null;
    try {
        const meta = await sharp(buf, { animated: false }).metadata();
        if (!meta.width || meta.width < 24 || meta.height < 16 || meta.width * meta.height > 40e6) return null;
        const out = await sharp(buf).trim({ threshold: 6 }).resize({ width: 640, height: 320, fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer();
        const m2 = await sharp(out).metadata();
        return { kind: 'raster', buf: out, mime: 'image/png', ext: 'png', w: m2.width, h: m2.height };
    } catch { return null; }
}

async function fetchImage(url) {
    const r = await safeGet(url, { timeoutMs: 10000, maxBytes: IMG_MAX, accept: 'image/svg+xml,image/webp,image/png,image/*;q=0.8' });
    if (r.status !== 200 || !r.buf.length) return null;
    const ct = String(r.headers['content-type'] || '').toLowerCase();
    if (!/svg/.test(ct) && !/^image\//.test(ct) && !/\.(png|jpe?g|webp|gif|avif|svg)(\?|$)/i.test(url)) return null;
    return normalizeImage(r.buf, ct, url);
}

/** شعارٌ يرفعه المستخدم يدويّاً (الوضع اليدويّ): data URL ← صورة مطبَّعة + ألوانها */
async function processUpload(dataUrl) {
    const m = /^data:(image\/[\w.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) throw bad('صيغة صورةٍ غير مدعومة', 'bad_image');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > IMG_MAX) throw bad('الصورة كبيرةٌ جداً (الحدّ 2MB)', 'too_big');
    const img = await normalizeImage(buf, m[1]);
    if (!img) throw bad('تعذّرت قراءة الصورة — استخدم PNG أو SVG أو JPG أو WebP', 'bad_image');
    const cols = await logoColors(img.buf);
    return { img, colors: cols.slice(0, 4).map((c) => c.hex) };
}

/* ------------------------------ الخطوط ------------------------------ */
const GENERIC_FONT = /^(inherit|initial|unset|serif|sans-serif|monospace|cursive|fantasy|system-ui|-apple-system|blinkmacsystemfont|segoe ui|roboto|helvetica|helvetica neue|arial|tahoma|verdana|times|times new roman|georgia|courier|courier new|ui-sans-serif|ui-serif|ui-monospace|emoji|apple color emoji|segoe ui emoji|noto color emoji|var\(.*)$/i;
const ICON_FONT = /(awesome|icon|glyph|material symbols|material icons|dashicons|eicons|fa-|fontello|icomoon|slick|swiper|revicons|elementor)/i;
function fontsFrom(html, cssAll) {
    const count = new Map();
    const add = (f, w) => { f = f.replace(/["']/g, '').trim(); if (!f || f.length > 40 || GENERIC_FONT.test(f) || ICON_FONT.test(f)) return; count.set(f, (count.get(f) || 0) + w); };
    for (const t of tags(html, 'link')) {
        const a = attrs(t); const h = a.href || '';
        if (/fonts\.googleapis\.com/.test(h)) { for (const fam of h.matchAll(/family=([^&:]+)/g)) add(decodeURIComponent(fam[1]).replace(/\+/g, ' '), 30); }
    }
    for (const m of cssAll.matchAll(/@import\s+url\(["']?([^"')]+fonts\.googleapis[^"')]+)/g)) for (const fam of m[1].matchAll(/family=([^&:]+)/g)) add(decodeURIComponent(fam[1]).replace(/\+/g, ' '), 30);
    for (const m of cssAll.matchAll(/font-family\s*:\s*([^;}{]+)/gi)) add(m[1].split(',')[0], 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([f]) => f);
}

/* ------------------------------ لوحة نهائيّة ------------------------------ */
function buildPalette(bucket, { themeColor, logoCols, htmlBg }) {
    const chroma = bucket.filter((c) => !isNeutral(c.hex));
    // وزن المصادر: لون الثيم الرسميّ والشعار يتقدّمان على CSS
    if (themeColor && !isNeutral(themeColor)) addColor(chroma, themeColor, 60, 'theme');
    logoCols.forEach((c, i) => addColor(chroma, c.hex, Math.max(10, 72 - i * 13) * Math.min(1, c.n / 40 + 0.4), 'logo'));
    chroma.sort((a, b) => b.w - a.w);
    const picks = [];
    for (const c of chroma) { if (picks.length >= 4) break; if (picks.every((p) => dist(p.hex, c.hex) > 70)) picks.push(c); }
    // الشعار هو الهويّة: إن طغت ألوان CSS على كلّ الخانات نُبقي لون الشعار الأبرز في اللوحة
    if (logoCols.length && !picks.some((p) => p.src.has('logo'))) {
        const lc = chroma.find((c) => c.src.has('logo') && picks.every((p) => p === picks[3] || dist(p.hex, c.hex) > 70));
        if (lc) { if (picks.length >= 4) picks[3] = lc; else picks.push(lc); }
    }
    const neutrals = bucket.filter((c) => isNeutral(c.hex)).sort((a, b) => b.w - a.w);
    const dark = neutrals.find((c) => hsl(c.hex).l < 0.3)?.hex || '#1f2933';
    let light = htmlBg && hsl(htmlBg).l > 0.85 ? htmlBg : (neutrals.find((c) => hsl(c.hex).l > 0.9)?.hex || '#ffffff');
    const roles = ['primary', 'secondary', 'accent', 'extra'];
    const colors = picks.map((p, i) => ({ hex: p.hex, role: roles[i], from: [...p.src].some((s) => s === 'logo') ? 'logo' : [...p.src].some((s) => s === 'theme') ? 'theme' : 'css' }));
    if (!colors.length && themeColor) colors.push({ hex: themeColor, role: 'primary', from: 'theme' });
    // نصّ مقروء على الأساسيّ
    const onPrimary = colors[0] ? (contrast(colors[0].hex, '#ffffff') >= 3.2 ? '#ffffff' : '#111111') : '#ffffff';
    return { colors, background: light, text: dark, onPrimary };
}

/* ============================== الدالّة الرئيسيّة ============================== */
function normalizeUrl(input) {
    let s = String(input || '').trim();
    if (!s) throw bad('أدخل رابط الموقع');
    if (s.length > 500) throw bad('الرابط طويلٌ جداً');
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
    return s;
}

async function extractBrand(input, { store } = {}) {
    const startUrl = normalizeUrl(input);
    let page;
    try { page = await safeGet(startUrl, { accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5' }); }
    catch (e) {
        if (e.code === 'bad_url' || e.code === 'dns') throw e;
        if (/^https:/i.test(startUrl) && e.code !== 'too_big') { page = await safeGet(startUrl.replace(/^https:/i, 'http:')).catch(() => null); }
        if (!page) {
            const silent = e.code === 'timeout' || /ECONNRESET|socket hang up|ETIMEDOUT/i.test(`${e.code} ${e.message}`);
            throw bad(silent ? 'هذا الموقع لا يسمح بالقراءة الآليّة أو لا يستجيب — ارفع الشعار واختر الألوان يدويّاً' : 'تعذّر فتح الموقع — تأكّد من الرابط', silent ? 'blocked' : 'fetch');
        }
    }
    if ([401, 403, 429, 503].includes(page.status)) throw bad('هذا الموقع يمنع القراءة الآليّة — ارفع الشعار واختر الألوان يدويّاً', 'blocked');
    if (page.status >= 400) throw bad(`الموقع ردّ بخطأ (${page.status})`, 'fetch');
    const ct = String(page.headers['content-type'] || '');
    if (ct && !/html|xml/i.test(ct)) throw bad('الرابط لا يشير إلى صفحة موقع', 'not_html');
    const html = decodeHtml(page.buf, ct);
    const base = (() => { const b = /<base\b[^>]*href=["']([^"']+)/i.exec(html); return (b && abs(b[1], page.finalUrl)) || page.finalUrl; })();
    const host = new URL(page.finalUrl).hostname.replace(/^www\./, '');

    // الاسم والوصف
    const meta = {}; for (const t of tags(html, 'meta')) { const a = attrs(t); const k = (a.property || a.name || '').toLowerCase(); if (k && a.content && !meta[k]) meta[k] = a.content; }
    const title = ent((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '');
    const name = (meta['og:site_name'] || meta['application-name'] || title.split(/\s[|–—\-•·:]\s/)[0] || host).slice(0, 80);
    const description = (meta['og:description'] || meta.description || '').slice(0, 220);
    const lang = ((/<html[^>]*\blang=["']?([\w-]+)/i.exec(html) || [])[1] || '').slice(0, 10);
    let themeColor = toHex(meta['theme-color'] || meta['msapplication-tilecolor'] || meta['msapplication-navbutton-color']);

    // manifest
    const manLink = tags(html, 'link').map(attrs).find((a) => /manifest/i.test(a.rel || ''));
    let manIcons = [];
    if (manLink?.href) {
        try {
            const mu = abs(manLink.href, base);
            const r = mu && await safeGet(mu, { timeoutMs: 6000, maxBytes: 200000, accept: 'application/manifest+json,application/json' });
            if (r && r.status === 200) {
                const mj = JSON.parse(r.buf.toString('utf8'));
                if (!themeColor) themeColor = toHex(mj.theme_color);
                manIcons = (mj.icons || []).map((i) => ({ url: abs(i.src, mu), size: parseInt(String(i.sizes || '').split('x')[0], 10) || 0 })).filter((i) => i.url).sort((a, b) => b.size - a.size);
            }
        } catch { /* */ }
    }

    // CSS: المضمَّن + أوّل الأوراق الخارجيّة (بالتوازي، بحدود)
    const bucket = [];
    const inline = (html.match(/<style\b[^>]*>[\s\S]*?<\/style>/gi) || []).join('\n');
    const styleAttrs = (html.match(/\sstyle=["'][^"']{0,400}["']/gi) || []).slice(0, 400).join(';');
    cssColors(inline, bucket, 'inline'); cssColors(styleAttrs.replace(/\sstyle=["']|["']$/g, ''), bucket, 'attr');
    const sheets = tags(html, 'link').map(attrs).filter((a) => /stylesheet/i.test(a.rel || '') && a.href && !/fonts\.googleapis|font-awesome|fontawesome|bootstrap(\.min)?\.css|jquery|swiper|slick|animate(\.min)?\.css|aos\.css/i.test(a.href)).map((a) => abs(a.href, base)).filter(Boolean).slice(0, 5);
    const cssTexts = await Promise.all(sheets.map((u) => safeGet(u, { timeoutMs: 8000, maxBytes: CSS_MAX, accept: 'text/css,*/*;q=0.5' }).then((r) => (r.status === 200 ? r.buf.toString('utf8') : '')).catch(() => '')));
    cssTexts.forEach((t, i) => cssColors(t, bucket, 'css' + i));
    const cssAll = inline + '\n' + cssTexts.join('\n');
    const htmlBg = toHex((/(?:^|[}\s])(?:body|html)\s*\{[^}]*background(?:-color)?\s*:\s*([^;}]+)/i.exec(cssAll) || [])[1]);

    // الشعار
    let logo = null; let logoSrc = null; let logoKind = null;
    const cands = logoCandidates(html, base);
    const svgInline = cands.some((c) => c.kind === 'logo' && c.score >= 70) ? null : inlineSvgLogo(html);
    if (svgInline) { logo = { kind: 'svg', buf: Buffer.from(svgInline, 'utf8'), mime: 'image/svg+xml', ext: 'svg' }; logoSrc = null; logoKind = 'logo'; }
    for (const ic of manIcons.slice(0, 1)) if (!cands.some((c) => c.url === ic.url)) cands.push({ url: ic.url, score: 36, kind: 'icon' });
    cands.sort((a, b) => b.score - a.score);
    let icon = null;
    for (const c of cands.slice(0, 6)) {
        if (logo && icon) break;
        if (logo && c.kind !== 'icon') continue;
        try {
            const img = await fetchImage(c.url);
            if (!img) continue;
            if (!logo && c.kind !== 'image') { logo = img; logoSrc = c.url; logoKind = c.kind; if (c.kind === 'icon') icon = img; }
            else if (!icon && c.kind === 'icon') icon = img;
        } catch { /* نجرّب التالي */ }
    }
    if (!logo) { const og = cands.find((c) => c.kind === 'image'); if (og) { try { const img = await fetchImage(og.url); if (img) { logo = img; logoSrc = og.url; logoKind = 'image'; } } catch { /* */ } } }

    const logoCols = logo ? await logoColors(logo.buf) : [];
    const palette = buildPalette(bucket, { themeColor, logoCols, htmlBg });
    const fonts = fontsFrom(html, cssAll);

    // حفظ الشعار (R2 أو data URL صغير) — رابطٌ ثابتٌ تستعمله التطبيقات المولَّدة
    let logoOut = null;
    if (logo) {
        let url = null;
        if (store) { try { url = await store(logo); } catch { url = null; } }
        if (!url && logo.kind === 'svg' && logo.buf.length <= 11000) url = `data:image/svg+xml;base64,${logo.buf.toString('base64')}`;
        if (!url && logoSrc) url = logoSrc;   // بلا تخزين: الرابط الأصليّ للصورة
        if (url) logoOut = { url, kind: logoKind, mime: logo.mime, w: logo.w || null, h: logo.h || null, source: logoSrc };
    }

    if (!logoOut && !palette.colors.length) throw bad('لم نجد هويّةً واضحة في هذا الموقع (قد يُحمَّل محتواه بالسكربتات) — جرّب رابطاً آخر', 'empty');
    return {
        site: { url: page.finalUrl, host, name: ent(name), description: ent(description), lang },
        logo: logoOut,
        colors: palette.colors, background: palette.background, text: palette.text, onPrimary: palette.onPrimary,
        fonts,
        at: new Date().toISOString(),
    };
}

/* ---- تعقيم «حزمة الهويّة» القادمة من المتصفّح قبل حقنها في البناء ---- */
const HEX = /^#[0-9a-f]{6}$/i;
function validBrand(b) {
    if (!b || typeof b !== 'object') return null;
    const clean = (s, n) => String(s || '').replace(/[<>`\u0000-\u001f]/g, '').trim().slice(0, n);
    const colors = (Array.isArray(b.colors) ? b.colors : []).map((c) => ({ hex: String(c && c.hex || '').toLowerCase(), role: clean(c && c.role, 12) })).filter((c) => HEX.test(c.hex)).slice(0, 5);
    let logo = null;
    const lu = String(b.logo && b.logo.url || '');
    if (/^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/.test(lu) && lu.length <= 16000) logo = lu;
    else { try { const u = new URL(lu); if (/^https?:$/.test(u.protocol) && lu.length <= 600) logo = u.toString().replace(/"/g, '%22'); } catch { /* */ } }
    const fonts = (Array.isArray(b.fonts) ? b.fonts : []).map((f) => clean(f, 40).replace(/[^\p{L}\p{N} \-]/gu, '')).filter(Boolean).slice(0, 2);
    const out = {
        name: clean(b.site && b.site.name, 80).replace(/"/g, ''), host: clean(b.site && b.site.host, 120),
        colors, background: HEX.test(b.background || '') ? b.background.toLowerCase() : null, text: HEX.test(b.text || '') ? b.text.toLowerCase() : null,
        onPrimary: HEX.test(b.onPrimary || '') ? b.onPrimary.toLowerCase() : null,
        logo, logoIsIcon: b.logo && b.logo.kind === 'icon', fonts,
        useLogo: b.useLogo !== false, useColors: b.useColors !== false, useFonts: b.useFonts !== false,
    };
    if (!out.colors.length && !out.logo) return null;
    return out;
}

const ROLE_AR = { primary: 'الأساسيّ', secondary: 'الثانويّ', accent: 'التمييز', extra: 'إضافيّ' };
function brandBlock(br, { editing } = {}) {
    const L = [];
    L.push(`[هويّةٌ بصريّة مستوردة${br.host ? ` من موقع ${br.host}` : ''} — ${editing ? 'طبِّقها على التطبيق الحاليّ دون المساس بوظائفه أو بياناته' : 'ابنِ التطبيق بهذه الهويّة'}:]`);
    if (br.name) L.push(`• اسم الجهة: ${br.name} (استعمله في رأس التطبيق والعنوان ما لم يطلب المستخدم غير ذلك).`);
    if (br.useColors && br.colors.length) {
        L.push(`• الألوان: ${br.colors.map((c) => `${ROLE_AR[c.role] || c.role} ${c.hex}`).join('، ')}${br.background ? `، الخلفيّة ${br.background}` : ''}${br.text ? `، النصّ ${br.text}` : ''}.`);
        L.push(`  عرّفها مرّةً واحدة كمتغيّرات CSS في :root (--brand-primary, --brand-secondary, --brand-accent${br.onPrimary ? `, --brand-on-primary:${br.onPrimary}` : ''}) واستعملها في الرأس والأزرار والروابط والعناصر النشطة ورموز الخريطة والرسوم البيانيّة. حافِظ على تباينٍ مقروء (WCAG AA) ولا تُغرِق الواجهة باللون الأساسيّ.`);
    }
    if (br.useLogo && br.logo) {
        const src = br.logo;
        L.push(`• الشعار: <img src="${src}" alt="${br.name || 'الشعار'}" class="brand-logo"> — ضعه في رأس التطبيق بارتفاع 32–44px وعرضٍ تلقائيّ (object-fit:contain)، واستعمله أيضاً favicon عبر <link rel="icon" href="${src}">. استخدم الرابط حرفيّاً، ولا تُعِد رسم الشعار ولا تغيّر ألوانه ولا تضعه على خلفيّةٍ تُخفيه${br.logoIsIcon ? ' (هو أيقونةٌ مربّعة: اعرضه بجانب اسم الجهة نصّاً)' : ''}.`);
    }
    if (br.useFonts && br.fonts.length) L.push(`• الخطّ: "${br.fonts[0]}" — حمّله من Google Fonts إن كان متاحاً هناك، وإلّا فأقرب بديلٍ مناسبٍ للعربيّة (IBM Plex Sans Arabic أو Tajawal أو Cairo).`);
    return L.join('\n');
}

module.exports = { extractBrand, processUpload, validBrand, brandBlock, _t: { toHex, sanitizeSvg, isPrivateIp, logoCandidates, resolvePublic } };
