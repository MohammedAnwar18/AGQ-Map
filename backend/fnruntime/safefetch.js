/* PalNovaa Functions — fetch محميّ لدوالّ التطبيقات (SSRF-safe)
   • http(s) فقط، ولا مضيفات محلّيّة ولا عناوين داخليّة/خاصّة/محجوزة (IPv4/IPv6).
   • العنوانُ يُتحقَّق منه «لحظة الاتّصال» عبر lookup مخصّص ⇒ لا خداع DNS rebinding.
   • كلُّ تحويلٍ يُعاد فحصه، بحدّ 3 تحويلات. مهلة 8ث، وجسمٌ ≤ 2MB، وترويساتٌ مسموحة فقط. */
const dns = require('dns');
const net = require('net');
const http = require('http');
const https = require('https');

function isBlockedIp(ip) {
    if (net.isIPv4(ip)) {
        const [a, b] = ip.split('.').map(Number);
        return a === 0 || a === 10 || a === 127 || a >= 224 ||
            (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
            (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) ||
            (a === 198 && (b === 18 || b === 19)) || (a === 192 && b === 88);
    }
    const low = String(ip).toLowerCase();
    if (low.startsWith('::ffff:')) return isBlockedIp(low.slice(7));
    return low === '::' || low === '::1' || /^(fe[89ab]|fc|fd|ff)/.test(low) || low.startsWith('64:ff9b') || low.startsWith('2001:db8');
}
// lookup يرفض العناوين المحظورة لحظة الاتّصال
function guardedLookup(host, opts, cb) {
    dns.lookup(host, { all: true }, (err, addrs) => {
        if (err) return cb(err);
        const ok = (addrs || []).filter((a) => !isBlockedIp(a.address));
        if (!ok.length || ok.length !== addrs.length) return cb(new Error('عنوانٌ داخليّ غير مسموح'));
        if (opts && opts.all) return cb(null, ok);
        cb(null, ok[0].address, ok[0].family);
    });
}

const ALLOWED_REQ_HEADERS = /^(accept|accept-language|content-type|authorization|user-agent|x-[a-z0-9-]+)$/i;
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']);

function once(url, opts) {
    return new Promise((resolve, reject) => {
        let u;
        try { u = new URL(url); } catch { return reject(new Error('رابط غير صالح')); }
        if (u.protocol !== 'https:' && u.protocol !== 'http:') return reject(new Error('يُسمح بـ http(s) فقط'));
        if (/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(u.hostname)) return reject(new Error('مضيفٌ محلّيّ غير مسموح'));
        if (net.isIP(u.hostname) && isBlockedIp(u.hostname)) return reject(new Error('عنوانٌ داخليّ غير مسموح'));
        const method = String(opts.method || 'GET').toUpperCase();
        if (!METHODS.has(method)) return reject(new Error('طريقةٌ غير مسموحة'));
        const headers = { 'user-agent': 'PalNovaa-Functions/1' };
        for (const [k, v] of Object.entries(opts.headers || {})) if (ALLOWED_REQ_HEADERS.test(k)) headers[k.toLowerCase()] = String(v).slice(0, 2000);
        let body = null;
        if (opts.body !== undefined && method !== 'GET' && method !== 'HEAD') {
            body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
            if (typeof opts.body !== 'string' && !headers['content-type']) headers['content-type'] = 'application/json';
            if (body.length > 1_000_000) return reject(new Error('جسمُ الطلب أكبر من 1MB'));
            headers['content-length'] = Buffer.byteLength(body);
        }
        const mod = u.protocol === 'http:' ? http : https;
        const req = mod.request({ method, hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, headers, lookup: guardedLookup, timeout: 8000 }, (res) => {
            const chunks = []; let size = 0;
            res.on('data', (c) => { size += c.length; if (size > 2_000_000) { req.destroy(new Error('استجابةٌ أكبر من 2MB')); return; } chunks.push(c); });
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, buf: Buffer.concat(chunks), url: u.toString() }));
            res.on('error', reject);
        });
        req.on('timeout', () => req.destroy(new Error('انتهت مهلة الطلب (8ث)')));
        req.on('error', reject);
        if (body) req.write(body);
        req.end();
    });
}

async function safeFetch(url, opts = {}) {
    let cur = url, o = { ...opts };
    for (let hop = 0; hop <= 3; hop++) {
        const r = await once(cur, o);
        if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.location) {
            cur = new URL(r.headers.location, cur).toString();
            if (r.status === 303 || ((r.status === 301 || r.status === 302) && o.method && o.method !== 'GET')) o = { ...o, method: 'GET', body: undefined };
            continue;
        }
        const ct = String(r.headers['content-type'] || '');
        const text = r.buf.toString('utf8');
        const out = { status: r.status, ok: r.status >= 200 && r.status < 300, url: r.url, headers: { 'content-type': ct } };
        if (/json/i.test(ct)) { try { out.json = JSON.parse(text); } catch { out.text = text; } }
        else out.text = text;
        return out;
    }
    throw new Error('تحويلاتٌ كثيرة');
}

module.exports = { safeFetch, isBlockedIp };
