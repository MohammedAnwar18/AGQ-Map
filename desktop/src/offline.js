/* ═══════════════════════════════════════════════════════════════════════════
   العملُ دون اتّصال — ذاكرةٌ محلّيّة لكلّ ما تطلبه التطبيقاتُ المحلّيّة
   ─────────────────────────────────────────────────────────────────────────────
   التطبيقاتُ المحفوظة تعمل في جلسةٍ منفصلة (persist:pne-apps). كلُّ طلبٍ تُصدره — مكتبات
   CDN، ملفّاتُ طقم PalNovaa، بياناتُ الطبقات، بلاطاتُ الخريطة — يمرّ من هنا:
       • متّصل:   من الشبكة أوّلاً، وتُحفظ نسخةٌ على القرص.
       • منقطع:   من النسخة المحفوظة.
   فيكفي أن يُفتح التطبيقُ مرّةً وأنت متّصل ليعمل لاحقاً بلا إنترنت.

   «تجهيزٌ للعمل دون اتّصال»: يفتح التطبيقَ في نافذةٍ مخفيّة حتى يُحمَّل كلُّ ما يلزمه، ثمّ
   يُنزّل بلاطاتِ الخريطة لمنطقة العرض نفسِها ولبضعة مستوياتِ تقريبٍ أعمق.
   حدودٌ مقصودة: سقفُ بلاطاتٍ لكلّ تجهيز، تقريبٌ أقصاه 17، أربعةُ طلباتٍ متوازية، ولا تنزيلَ
   مسبقٍ من خوادم OpenStreetMap (سياستُها تمنع التنزيل الجماعيّ — ما يُعرض منها يُحفظ فقط).
   ═══════════════════════════════════════════════════════════════════════════ */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KEEP_HEADERS = ['content-type', 'access-control-allow-origin', 'content-language', 'last-modified', 'etag'];
const MAX_ENTRY = 30 * 1024 * 1024;
const CACHE_CAP = 3 * 1024 ** 3, CACHE_TRIM_TO = 2.5 * 1024 ** 3;
const NET_TIMEOUT = 12000;
const TILE_CAP = 3000, TILE_MAX_Z = 17;
const NO_PREFETCH_HOSTS = /(^|\.)openstreetmap\.org$/i;

class OfflineCache {
    constructor({ dir, net, userAgent }) {
        this.dir = dir; this.net = net; this.ua = userAgent;
        fs.mkdirSync(dir, { recursive: true });
        this.observing = null;                 // { appId, tiles: Map<template, Map<z, Set<"x/y">>> }
    }

    keyOf(url) { return crypto.createHash('sha256').update(url).digest('hex'); }
    pathsOf(url) { const k = this.keyOf(url); const d = path.join(this.dir, k.slice(0, 2)); return { d, body: path.join(d, k + '.bin'), meta: path.join(d, k + '.json') }; }

    read(url) {
        const p = this.pathsOf(url);
        try {
            const meta = JSON.parse(fs.readFileSync(p.meta, 'utf8'));
            const body = fs.readFileSync(p.body);
            try { const now = new Date(); fs.utimesSync(p.body, now, now); } catch { /* */ }
            return { meta, body };
        } catch { return null; }
    }
    has(url) { return fs.existsSync(this.pathsOf(url).body); }

    write(url, status, headers, body) {
        if (status !== 200 || !body || body.length > MAX_ENTRY) return;
        const p = this.pathsOf(url);
        try {
            fs.mkdirSync(p.d, { recursive: true });
            const h = {}; for (const k of KEEP_HEADERS) { const v = headers.get ? headers.get(k) : headers[k]; if (v) h[k] = v; }
            fs.writeFileSync(p.body, body);
            fs.writeFileSync(p.meta, JSON.stringify({ url, status, headers: h, at: Date.now() }));
        } catch { /* امتلاءُ القرص لا يُسقط التطبيق */ }
    }

    /* معالجُ https/http لجلسة التطبيقات */
    async handle(request) {
        const url = request.url;
        if (request.method !== 'GET') return this.net.fetch(request, { bypassCustomProtocolHandlers: true });
        this.observe(url);
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), NET_TIMEOUT);
        try {
            const res = await this.net.fetch(request, { bypassCustomProtocolHandlers: true, signal: ctrl.signal });
            clearTimeout(timer);
            if (res.status !== 200) return res;
            const buf = Buffer.from(await res.arrayBuffer());
            this.write(url, res.status, res.headers, buf);
            return new Response(buf, { status: 200, headers: res.headers });
        } catch (e) {
            clearTimeout(timer);
            const hit = this.read(url);
            if (hit) return new Response(hit.body, { status: 200, headers: { ...hit.meta.headers, 'x-pne-offline': '1' } });
            if (process.env.PNE_DEBUG) console.log('[offline] miss', url, '←', String(e && e.message || e));
            return new Response('offline', { status: 504, headers: { 'content-type': 'text/plain' } });
        }
    }

    /* ── رصدُ بلاطات الخريطة التي يطلبها التطبيق، لاستنتاج القالب والمنطقة ── */
    beginObservation(appId) { this.observing = { appId, tiles: new Map() }; }
    endObservation() { const o = this.observing; this.observing = null; return o; }
    observe(url) {
        if (!this.observing) return;
        const t = parseTile(url); if (!t) return;
        let byZ = this.observing.tiles.get(t.template);
        if (!byZ) { byZ = new Map(); this.observing.tiles.set(t.template, byZ); }
        if (!byZ.has(t.z)) byZ.set(t.z, new Set());
        byZ.get(t.z).add(t.x + '/' + t.y);
    }

    /* تنزيلٌ مسبقٌ لبلاطات منطقة العرض — onProgress(done, total) */
    async prefetchTiles(observation, onProgress, isCanceled) {
        const jobs = [];
        for (const [template, byZ] of observation.tiles) {
            const host = (() => { try { return new URL(template.replace(/\{[a-z]\}/g, '0')).hostname; } catch { return ''; } })();
            if (NO_PREFETCH_HOSTS.test(host)) continue;
            const zs = [...byZ.keys()].sort((a, b) => a - b);
            const zTop = zs[zs.length - 1];
            // منطقةُ العرض: حدودُ البلاطات المطلوبة في أعمق مستوى رآه المستخدم
            let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
            for (const k of byZ.get(zTop)) { const [x, y] = k.split('/').map(Number); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
            const [w, n] = tile2lonlat(x0, y0, zTop), [e, s] = tile2lonlat(x1 + 1, y1 + 1, zTop);
            let zMax = Math.min(zTop + 2, TILE_MAX_Z);
            const count = (zm) => { let c = 0; for (let z = zs[0]; z <= zm; z++) { const r = range(w, s, e, n, z); c += (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1); } return c; };
            while (zMax > zTop && count(zMax) > TILE_CAP) zMax--;
            for (let z = zs[0]; z <= zMax; z++) {
                const r = range(w, s, e, n, z);
                for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) {
                    if (jobs.length >= TILE_CAP) break;
                    jobs.push(fill(template, z, x, y));
                }
            }
        }
        const todo = jobs.filter((u) => !this.has(u));
        let done = jobs.length - todo.length, failed = 0;
        onProgress?.(done, jobs.length);
        let i = 0;
        const worker = async () => {
            while (i < todo.length) {
                if (isCanceled?.()) return;
                const u = todo[i++];
                try {
                    const r = await this.net.fetch(u, { headers: { 'User-Agent': this.ua } });
                    if (r.status === 200) this.write(u, 200, r.headers, Buffer.from(await r.arrayBuffer())); else failed++;
                } catch { failed++; }
                done++; if (done % 10 === 0 || done === jobs.length) onProgress?.(done, jobs.length);
            }
        };
        await Promise.all([worker(), worker(), worker(), worker()]);
        return { tiles: jobs.length, failed };
    }

    stats() {
        let bytes = 0, files = 0;
        for (const sub of safeDir(this.dir)) for (const f of safeDir(path.join(this.dir, sub))) if (f.endsWith('.bin')) { files++; try { bytes += fs.statSync(path.join(this.dir, sub, f)).size; } catch { /* */ } }
        return { bytes, files };
    }
    /* تقليمٌ عند تجاوز السقف: الأقدمُ استعمالاً أوّلاً */
    trim() {
        const all = [];
        for (const sub of safeDir(this.dir)) for (const f of safeDir(path.join(this.dir, sub))) {
            if (!f.endsWith('.bin')) continue;
            const p = path.join(this.dir, sub, f);
            try { const st = fs.statSync(p); all.push({ p, size: st.size, t: st.mtimeMs }); } catch { /* */ }
        }
        let total = all.reduce((s, x) => s + x.size, 0);
        if (total <= CACHE_CAP) return 0;
        all.sort((a, b) => a.t - b.t);
        let removed = 0;
        for (const x of all) { if (total <= CACHE_TRIM_TO) break; try { fs.rmSync(x.p); fs.rmSync(x.p.replace(/\.bin$/, '.json'), { force: true }); total -= x.size; removed++; } catch { /* */ } }
        return removed;
    }
    clear() { fs.rmSync(this.dir, { recursive: true, force: true }); fs.mkdirSync(this.dir, { recursive: true }); }
}

/* قوالبُ البلاطات الشائعة: /z/x/y.ext · Esri ‎/tile/z/y/x‎ · Google ‎x=&y=&z=‎ */
function parseTile(url) {
    let m = url.match(/^(https?:\/\/[^?#]*\/MapServer\/tile\/)(\d{1,2})\/(\d+)\/(\d+)(.*)$/i);
    if (m) return { template: `${m[1]}{z}/{y}/{x}${m[5]}`, z: +m[2], y: +m[3], x: +m[4] };
    m = url.match(/^(https?:\/\/[^?#]*[?&])x=(\d+)&y=(\d+)&z=(\d{1,2})(.*)$/i);
    if (m) return { template: `${m[1]}x={x}&y={y}&z={z}${m[5]}`, x: +m[2], y: +m[3], z: +m[4] };
    m = url.match(/^(https?:\/\/[^?#]+\/)(\d{1,2})\/(\d+)\/(\d+)(@2x)?(\.(png|jpe?g|webp|pbf|mvt))(\?.*)?$/i);
    if (m && +m[2] <= 22) return { template: `${m[1]}{z}/{x}/{y}${m[5] || ''}${m[6]}${m[8] || ''}`, z: +m[2], x: +m[3], y: +m[4] };
    return null;
}
const fill = (t, z, x, y) => t.replace('{z}', z).replace('{x}', x).replace('{y}', y);
function tile2lonlat(x, y, z) { const n = 2 ** z; const lon = x / n * 360 - 180; const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI; return [lon, lat]; }
function lonlat2tile(lon, lat, z) { const n = 2 ** z; const x = Math.floor((lon + 180) / 360 * n); const r = lat * Math.PI / 180; const y = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n); return [Math.max(0, Math.min(n - 1, x)), Math.max(0, Math.min(n - 1, y))]; }
function range(w, s, e, n, z) { const [x0, y0] = lonlat2tile(w, n, z), [x1, y1] = lonlat2tile(e - 1e-9, s + 1e-9, z); return { x0, x1, y0, y1 }; }
function safeDir(d) { try { return fs.readdirSync(d); } catch { return []; } }

module.exports = { OfflineCache, parseTile };
