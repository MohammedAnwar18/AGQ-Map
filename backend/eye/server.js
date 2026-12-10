/* ============================================================================
   عينُ المحرّك — تفتح التطبيق في متصفّحٍ حقيقيّ، تصوّره، وتقيس عيوبه
   ----------------------------------------------------------------------------
   خدمةٌ مستقلّة على خادم البيانات تسمع على مقبسٍ محلّيّ (Unix socket) لا على الشبكة.
   تشغّل كوداً مُولَّداً، فهي: مستخدمٌ خاصّ بلا أسرار، بلا شبكةٍ داخليّة (systemd)، وتُسقِط كلَّ طلبِ
   كتابةٍ (POST/PUT/DELETE) من التطبيق المفحوص كي لا يلمس بياناتٍ حقيقيّة.
   POST /look {html, mobile?} ⇒ {ok, errors[], issues[], shots:{desktop, mobile}}
   ============================================================================ */
const http = require('http'), fs = require('fs'), path = require('path');
const HOME = process.env.EYE_HOME || '/opt/palnovaa-eye';
const { chromium } = require(path.join(HOME, 'node_modules/playwright-core'));
const SOCK = process.env.EYE_SOCK || '/run/palnovaa-eye/eye.sock';
const ORIGIN = 'https://preview.palnovaa.com/';
const MAX_WAIT = 6;

/* يُنفَّذ داخل الصفحة: عيوبٌ تُقاس لا تُخمَّن */
function measure() {
  const out = [], W = innerWidth, H = innerHeight;
  const name = (e) => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : ''));
  const say = (code, e, text) => { if (out.length < 24) out.push({ code, at: e ? name(e) : '', text }); };
  const shown = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 2 && r.height > 2 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.1; };
  const txt = (e) => (e.innerText || e.value || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const body = (document.body.innerText || '').trim(), maps = [...document.querySelectorAll('.leaflet-container,.maplibregl-map')].filter(shown);
  if (body.length < 12 && !maps.length) say('blank', null, 'الصفحة فارغة');
  if (document.documentElement.scrollWidth > W + 8) say('overflow', null, `المحتوى أعرض من الشاشة بـ${document.documentElement.scrollWidth - W}px (تمريرٌ أفقيّ)`);
  for (const m of maps) {
    const r = m.getBoundingClientRect();
    if (r.height < 200 || r.width < 220) say('map_small', m, `الخريطة صغيرة ${Math.round(r.width)}×${Math.round(r.height)}`);
  }
  // خريطةٌ مقصودةٌ لا تُرى: عرضُها صفر، أو فشل إنشاؤها فابتلع التطبيقُ الخطأ
  if (!maps.length) { const spot = [...document.querySelectorAll('.leaflet-container,.maplibregl-map,.pn-map-shell,#map')].find((e) => e.offsetParent !== null); if (spot) say('map_missing', spot, 'الخريطة لا تظهر إطلاقاً: مساحتُها صفرٌ أو فشل إنشاؤها'); }
  for (const i of document.images) if (shown(i) && i.complete && !i.naturalWidth && !i.closest('.leaflet-container')) say('img_broken', i, 'صورةٌ لا تظهر: ' + (i.getAttribute('src') || '').slice(0, 60));
  // أزرارٌ مغطّاة أو خارج الشاشة
  const hit = [...document.querySelectorAll('button,a[href],input,select,[role=button]')].filter((e) => shown(e) && !e.closest('.leaflet-container') && !e.disabled).slice(0, 160);
  for (const e of hit) {
    const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (getComputedStyle(e).position === 'fixed' && (r.right < 4 || r.left > W - 4) && !e.closest('[aria-hidden=true],.drawer,.modal')) continue;
    if (x < 0 || y < 0 || x > W || y > H) continue;
    const t = document.elementFromPoint(x, y);
    if (t && t !== e && !e.contains(t) && !t.contains(e) && !(e.labels && [...e.labels].some((l) => l.contains(t)))) say('covered', e, `«${txt(e) || name(e)}» مغطّى بـ${name(t)} فلا يُنقر`);
  }
  // نصوصٌ: مقصوصة، خافتة، دقيقة
  const lum = (c) => { const a = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; };
  const rgb = (s) => { const m = /rgba?\(([^)]+)\)/.exec(s); if (!m) return null; const p = m[1].split(/[,\s/]+/).map(Number); return p.length >= 3 ? p : null; };
  const bgOf = (e) => { for (let n = e; n; n = n.parentElement) { const s = getComputedStyle(n); if (s.backgroundImage !== 'none') return null; const c = rgb(s.backgroundColor); if (c && (c[3] === undefined || c[3] > 0.95)) return c; if (c && c[3] > 0.05) return null; if (n.classList.contains('leaflet-container')) return null; } return [255, 255, 255]; };
  let low = 0, clip = 0, tiny = 0;
  const texts = [...document.querySelectorAll('h1,h2,h3,h4,p,span,button,a,label,td,th,li,div')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1) && shown(e) && !e.closest('.leaflet-container')).slice(0, 500);
  for (const e of texts) {
    const s = getComputedStyle(e), r = e.getBoundingClientRect(); if (r.bottom < 0 || r.top > H * 2) continue;
    const size = parseFloat(s.fontSize), fg = rgb(s.color), bg = bgOf(e);
    if (size < 10.5 && tiny++ < 2) say('tiny', e, `نصٌّ دقيق ${size}px: «${txt(e)}»`);
    if (fg && bg && (fg[3] === undefined || fg[3] > 0.95)) { const a = lum(fg), b = lum(bg), c = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); if (c < (size >= 20 ? 2.4 : 3.2) && low++ < 4) say('contrast', e, `نصٌّ خافت (تباين ${c.toFixed(1)}): «${txt(e)}»`); }
    if (/hidden|clip/.test(s.overflow + s.overflowX) && s.textOverflow !== 'ellipsis' && e.scrollWidth > e.clientWidth + 6 && e.clientWidth > 20 && !e.children.length && clip++ < 3) say('clipped', e, `نصٌّ مقصوص: «${txt(e)}»`);
  }
  const g = window.__pnGeo;
  if (g && g.maps && !Object.keys(g.layers || {}).some((k) => g.layers[k].n > 0) && g.boundary === false) say('map_empty', maps[0], 'الخريطة بلا بيانات');
  return out;
}

let browser = null, uses = 0;
async function getBrowser() {
  if (browser && browser.isConnected() && uses < 40) { uses++; return browser; }
  if (browser) browser.close().catch(() => {});
  uses = 1;
  return (browser = await chromium.launch({ args: ['--disable-dev-shm-usage', '--disable-extensions', '--js-flags=--max-old-space-size=384'], chromiumSandbox: true }));
}
async function view(b, html, vp, full) {
  const errors = [];
  const cx = await b.newContext({ viewport: vp, deviceScaleFactor: 1, locale: 'ar', isMobile: vp.width < 600, hasTouch: vp.width < 600, serviceWorkers: 'block', acceptDownloads: false });
  try {
    await cx.route('**/*', (r) => {
      const q = r.request(), u = q.url();
      if (u === ORIGIN || (q.isNavigationRequest() && u.startsWith(ORIGIN))) return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
      if (q.isNavigationRequest() && q.frame().parentFrame() === null) return r.abort();        // لا يغادر الصفحة
      if (!/^https?:|^data:|^blob:/.test(u) || !/^(GET|HEAD|OPTIONS)$/.test(q.method())) return r.abort();
      return r.continue();
    });
    const p = await cx.newPage();
    p.on('dialog', (d) => d.dismiss().catch(() => {}));
    p.on('pageerror', (e) => { if (/Failed to fetch|NetworkError|Load failed|AbortError|aborted|ERR_FAILED/i.test(String(e.message || e))) return;   // كتاباتٌ حجبناها نحن لا عيبٌ في التطبيق
      if (errors.length < 6) errors.push(String(e.message || e).slice(0, 220)); });
    await p.goto(ORIGIN, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await p.waitForLoadState('networkidle', { timeout: 9000 }).catch(() => {});
    await p.waitForTimeout(2500);
    const issues = await p.evaluate(measure).catch(() => []);
    const shot = full ? (await p.screenshot({ type: 'jpeg', quality: 68, timeout: 15000 })).toString('base64') : null;
    return { errors, issues, shot };
  } finally { await cx.close().catch(() => {}); }
}
async function look({ html, mobile }) {
  const b = await getBrowser();
  const d = await view(b, html, { width: 1440, height: 860 }, true);
  let m = null;
  if (mobile !== false) m = await view(b, html, { width: 390, height: 844 }, false).catch(() => null);
  const issues = d.issues.map((x) => ({ ...x, on: 'desktop' }));
  if (m) for (const x of m.issues) if (/overflow|blank|covered/.test(x.code)) issues.push({ ...x, on: 'mobile' });
  return { ok: true, errors: d.errors, issues, shot: d.shot };
}

let chain = Promise.resolve(), waiting = 0;
const limit = (pr, ms) => Promise.race([pr, new Promise((_, j) => setTimeout(() => j(new Error('timeout')), ms).unref())]);
http.createServer((req, res) => {
  const end = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.url === '/health') return end(200, { ok: true, waiting });
  if (req.method !== 'POST' || req.url !== '/look') return end(404, { ok: false });
  if (waiting >= MAX_WAIT) { req.resume(); return end(503, { ok: false, reason: 'busy' }); }
  let size = 0; const parts = [];
  req.on('data', (c) => { size += c.length; if (size > 9e6) req.destroy(); else parts.push(c); });
  req.on('end', () => {
    let q; try { q = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return end(400, { ok: false }); }
    if (!q || typeof q.html !== 'string') return end(400, { ok: false });
    waiting++;
    chain = chain.then(async () => {
      try { end(200, await limit(look(q), 55000)); }
      catch (e) { console.warn('look:', e.message); if (browser) { browser.close().catch(() => {}); browser = null; } end(500, { ok: false, reason: String(e.message).slice(0, 200) }); }
      finally { waiting--; }
    });
  });
}).listen((() => { try { fs.unlinkSync(SOCK); } catch { /* */ } return SOCK; })(), () => { fs.chmodSync(SOCK, 0o666); console.log('eye on', SOCK); });
