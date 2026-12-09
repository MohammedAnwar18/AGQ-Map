/* فحصُ القبول: يُشغَّل التطبيقُ الجديد في إطارٍ خفيّ بحجم حاسوب، تُفتح صفحاتُه واحدةً واحدة، ويُتحقَّق أنّ كلّ
   صفحةٍ تظهر وأنّ الخريطة لها حجمٌ وعليها بيانات. يعيد رموزاً يفهمها الخادم (engine-gate PROBE_MSG). */
export const PROBE_PROMPT = 'فحصُ القبول الآليّ رصد خللاً في التطبيق. أصلحه.';

function probe() {
  var out = [], seen = {}, add = function (c, p) { var k = c + (p || ''); if (!seen[k]) { seen[k] = 1; out.push({ code: c, path: p || '/' }); } };
  var wait = function (t) { return new Promise(function (r) { setTimeout(r, t); }); };
  var M = {}; try { M = JSON.parse(document.getElementById('pn-app').textContent); } catch (e) { /* */ }
  var vis = function (e) { var r = e.getBoundingClientRect(); return e.isConnected && r.width > 40 && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none'; };
  var maps = 0;
  function check(p) {
    var v = document.querySelector('[data-pn-view]') || document.body, t = (v.innerText || '').trim(), ms = [].filter.call(document.querySelectorAll('.leaflet-container,.maplibregl-map,.mapboxgl-map'), vis);
    if (/الصفحة غير موجودة/.test(t)) add('notfound', p); else if (/تعذّر عرض الصفحة/.test(t)) add('pageerr', p); else if (t.length < 12 && !ms.length) add('blank', p);
    ms.forEach(function (m) { maps++; var r = m.getBoundingClientRect(); if (r.height < 200 || r.width < 220) add('map_small', p); else if (r.height > innerHeight * 1.4) add('map_tall', p); });
    if (document.documentElement.scrollWidth > innerWidth + 12) add('overflow', p);
    return t.slice(0, 400);
  }
  (async function () {
    await wait(9000);
    var pages = (M.pages || []).filter(function (x) { return x.path.indexOf(':') < 0 && !x.auth; }).map(function (x) { return x.path; }).slice(0, 8), texts = {};
    texts['/'] = check('/');
    if (window.PN && PN.go && pages.length > 1) for (var i = 0; i < pages.length; i++) {
      var p = pages[i]; if (p === '/') continue;
      PN.go(p); await wait(3500); texts[p] = check(p);
      if (texts[p].length > 60 && texts[p] === texts['/']) add('stuck', p);
    }
    var g = window.__pnGeo;
    if (M.geo && M.geo.layers) {
      if (!maps) add('map_missing', '/');
      else if (g && g.maps && M.geo.boundary && g.boundary === false && !Object.keys(g.layers).some(function (k) { return g.layers[k].n > 0; })) add('map_empty', '/');
    }
    parent.postMessage({ __pne: 'probe', issues: out, pages: Object.keys(texts).length }, '*');
  })();
}

/* يعيد {issues} أو null (انتهت المهلة/لا ينطبق). لا يرمي أبداً */
export function runProbe(html) {
  return new Promise((resolve) => {
    if (!html || !/<\/body>/i.test(html)) return resolve(null);
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts'); f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
    // داخل النافذة وشفّاف (لا خارجها): المتصفّح يُبطئ الإطارات البعيدة عن العين فتفشل الخرائط
    f.style.cssText = 'position:fixed;top:0;left:0;width:1366px;height:768px;border:0;opacity:0.001;pointer-events:none;z-index:-1';
    let done = false;
    const end = (v) => { if (done) return; done = true; clearTimeout(t); window.removeEventListener('message', on); f.remove(); resolve(v); };
    const on = (e) => { if (e.source === f.contentWindow && e.data && e.data.__pne === 'probe') end({ issues: Array.isArray(e.data.issues) ? e.data.issues.slice(0, 10) : [], pages: e.data.pages }); };
    const t = setTimeout(() => end(null), 75000);
    window.addEventListener('message', on);
    const tag = '<script>(' + probe.toString() + ')()<' + '/script>';
    const i = html.toLowerCase().lastIndexOf('</body>');
    f.srcdoc = html.slice(0, i) + tag + html.slice(i);
    document.body.appendChild(f);
  });
}
