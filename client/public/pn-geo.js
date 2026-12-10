/*! pn-geo v1 — https://palnovaa.com/pn-geo.js
 *  نواةُ الخريطة لتطبيقات المحرّك: تضمن — مهما كتب كاتبُ الواجهة — أنّ الخريطة لها حجم، وأنّ حدَّ المكان
 *  وطبقاتِه تظهر، وأنّ أيّ بيانٍ خارج النطاق لا يدخل. تقرأ geo من <script type="application/json" id="pn-app">.
 *
 *  const g = await PN.map(el, { mask, cluster, colors:{id:'#hex'}, labels:{FIELD:'اسم'}, popup(feature, layer), hide:['id'] })
 *  g.map (Leaflet)  g.place  g.layers[{id,name,color,geom,count,on}]  g.toggle(id,on)  g.items({layer,q})  g.focus(item)
 *  g.fit()  g.measure('distance'|'area'|null)  g.locate()  g.addLayer({id,name,url|data,color})  g.panel(el)  g.on('ready'|'select'|'change'|'measure', fn)
 *  PN.geo.place  PN.geo.layers  await PN.geo.load(id)   PN.exportCSV(rows,name)   PN.exportPDF(el?,{title})
 */
(function (w) {
  'use strict';
  var D = w.document, PN = w.PN = w.PN || {};
  if (PN.map) return;
  var G = (function () { try { return (JSON.parse(D.getElementById('pn-app').textContent) || {}).geo || {}; } catch (e) { return {}; } })();
  /* بياناتٌ مخبوزةٌ وقت البناء (GeoJSON مقصوصٌ بالحدّ) — تُقرأ محلّيّاً بلا شبكة.
     كسولةٌ عمداً: كتلةُ البيانات قد تُحلَّل بعد تحميل هذا الملفّ، فلا نقرؤها إلّا عند أوّل حاجة. */
  var _DAT = null;
  function dat() { if (_DAT) return _DAT; try { var e = D.getElementById('pn-geo-data'); if (e) { var j = JSON.parse(e.textContent); if (j) { _DAT = j; ST.baked = !!(j.layers && Object.keys(j.layers).length); return j; } } } catch (x) { /* */ } return {}; }
  var place = G.place || null, DEFS = G.layers || [], ST = w.__pnGeo = { defs: DEFS.length, baked: false, layers: {}, boundary: null, maps: 0 };
  var AR = /[؀-ۿ]/;

  /* ① عقدُ النطاق: طلبُ بياناتٍ بلا قصٍّ يُقصّ هنا بمكان التطبيق — لا يتسرّب ما هو خارج الحدود */
  var F0 = w.fetch && w.fetch.bind(w);
  function scoped(s) {
    if (!place || !place.id) return s;
    if (/^https:\/\/data\.palnovaa\.com\/api\/data\/query\?/.test(s) && !/[?&](in|gov|place|area)=/.test(s)) return s + '&in=' + encodeURIComponent(place.id);
    if (/^https:\/\/(www\.)?palnovaa\.com\/api\/shops\/geojson/.test(s) && !/[?&]in=/.test(s)) return s + (s.indexOf('?') < 0 ? '?' : '&') + 'in=' + encodeURIComponent(place.id);
    return s;
  }
  if (F0) w.fetch = function (u, o) { return F0(typeof u === 'string' ? scoped(u) : u instanceof URL ? scoped(u.href) : u, o); };

  /* ② البيانات: جلبٌ واحد لكلّ طبقة، بإعادةٍ عند الفشل */
  var cache = {};
  function get(url) {
    var once = function () { return F0(scoped(url)).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); };
    return once().catch(function () { return new Promise(function (ok) { setTimeout(ok, 1200); }).then(once); });
  }
  /* معلمٌ بلا إحداثيّاتٍ سليمة (يأتي أحياناً من المصدر: coordinates فارغة) يُسقط Leaflet كلَّه ⇒ يُستبعد وحده */
  function okC(c) { return Array.isArray(c) && c.length > 0 && (typeof c[0] === 'number' ? c.length >= 2 && isFinite(c[0]) && typeof c[1] === 'number' && isFinite(c[1]) : c.every(okC)); }
  function okF(f) { var g = f && f.geometry; return !!g && (g.type === 'GeometryCollection' ? (g.geometries || []).length > 0 && g.geometries.every(function (x) { return okF({ geometry: x }); }) : okC(g.coordinates)); }
  var def = function (id) { return DEFS.find(function (d) { return d.id === id; }); };
  function load(id) {
    var d = typeof id === 'string' ? def(id) : id;
    if (!d) return Promise.reject(new Error('طبقةٌ غير معروفة: ' + id));
    var DAT = dat();
    if (DAT.layers && DAT.layers[d.id]) { var bf = (DAT.layers[d.id].features || []).filter(okF); ST.layers[d.id] = { ok: true, n: bf.length, baked: true }; return Promise.resolve(bf); }
    if (d.data) return Promise.resolve([].concat(d.data.features || d.data).filter(okF));
    if (!cache[d.url]) cache[d.url] = get(d.url).then(function (j) {
      var fs = (j.features || []).filter(okF);
      ST.layers[d.id] = { ok: true, n: fs.length }; return fs;
    }, function (e) { delete cache[d.url]; ST.layers[d.id] = { ok: false, n: 0 }; throw e; });
    return cache[d.url];
  }
  function boundary() {
    var DAT = dat();
    if (DAT.boundary) { var df = (DAT.boundary.features || []).filter(function (x) { return okF(x) && /Polygon/.test(x.geometry.type); }); ST.boundary = df.length > 0; return Promise.resolve(df.length ? df : null); }
    if (!G.boundary) return Promise.resolve(null);
    if (!cache.__b) cache.__b = get(G.boundary).then(function (j) { var f = (j.features || []).filter(function (x) { return okF(x) && /Polygon/.test(x.geometry.type); }); ST.boundary = f.length > 0; return f.length ? f : null; }, function () { delete cache.__b; ST.boundary = false; return null; });
    return cache.__b;
  }

  /* ③ نصوصُ المعلم */
  var LABEL = { SchoolName_Arabic: 'اسم المدرسة', CommunityName_Arabic: 'التجمّع', GovernorateName_Arabic: 'المحافظة', Name_AR: 'الاسم', name: 'الاسم', Commercial_Name: 'الاسم', type: 'النوع', category: 'التصنيف', Shape_Area: 'المساحة (م²)', AREA_1: 'المساحة (كم²)', BLOCK_NO: 'رقم الحوض', BLOCK_NAME: 'اسم الحوض', BlockNumber: 'رقم الحوض', ParcelNumber: 'رقم القطعة', PARCEL_NO: 'رقم القطعة', VILLAGE_A: 'القرية', WaterUse_Arabic: 'استعمال المياه', WellName_Arabic: 'اسم البئر', ValueName_Arabic: 'الاسم', LandUse_Arabic: 'استخدام الأرض', StudentsGender_Arabic: 'جنس الطلبة', SupervisingAuthority_Arabic: 'الجهة المشرفة' };
  var TYPE = { tower: 'برج', school: 'مدرسة', clinic: 'عيادة', hospital: 'مستشفى', pharmacy: 'صيدليّة', mosque: 'مسجد', place_of_worship: 'دار عبادة', restaurant: 'مطعم', fuel: 'محطّة وقود', bank: 'بنك', cafe: 'مقهى', park: 'متنزّه', townhall: 'مبنى البلديّة', supermarket: 'بقالة', graveyard: 'مقبرة', kindergarten: 'روضة', post_office: 'بريد', playground: 'ملعب أطفال', pitch: 'ملعب', bakery: 'مخبز', water_tower: 'برج مياه', convenience: 'بقالة', library: 'مكتبة', community_centre: 'مركز مجتمعيّ', swimming_pool: 'مسبح' };
  var val = function (v) { return v == null ? '' : typeof v === 'object' ? '' : String(v).trim(); };
  function nameOf(d, f) {
    var p = f.properties || {}, t = val(d.title && p[d.title]);
    if (t) return t;
    var k = Object.keys(p).find(function (x) { return /name.*arab|name_ar|اسم|^name$|commercial_name/i.test(x) && !/layername|governor|community/i.test(x) && val(p[x]); });
    t = k ? val(p[k]) : '';
    return t || TYPE[p.type] || d.one || d.name;
  }
  function rows(d, f, labels) {
    var p = f.properties || {}, out = [];
    (d.fields || []).forEach(function (x) { var n = x.name || x, v = val(p[n]); if (!v || n === d.title || out.length > 7) return; if (n === 'type' && TYPE[v]) v = TYPE[v]; if (/^\d+\.\d{3,}$/.test(v)) v = Number(v).toLocaleString('en', { maximumFractionDigits: 1 }); var l = (labels && labels[n]) || x.label || LABEL[n] || (AR.test(n) ? n.replace(/_/g, ' ') : ''); if (l) out.push([l, v]); });
    return out;
  }
  function h(t, c, x) { var e = D.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function popupEl(d, f, labels) {
    var b = h('div', 'pn-pop'); b.dir = 'rtl'; b.appendChild(h('small', null, d.name)); b.appendChild(h('b', null, nameOf(d, f)));
    rows(d, f, labels).forEach(function (r) { var l = h('div', 'r'); l.appendChild(h('span', null, r[0])); l.appendChild(h('span', null, r[1])); b.appendChild(l); });
    if (f.geometry.type === 'Point' && PN.nav && PN.nav.open) { var n = h('button', 'pn-dir', 'الاتّجاهات'); n.onclick = function () { var c = f.geometry.coordinates; PN.nav.open({ to: { lat: c[1], lon: c[0], name: nameOf(d, f) } }); }; b.appendChild(n); }
    return b;
  }

  /* لونُ المعلم حسب الطيف (فئويّ/متدرّج) — المصدرُ نفسُه الذي يبني المفتاح، فالتناسق مضمون */
  function colorOf(d, f) {
    var st = d.style, p = (f && f.properties) || {};
    if (!st || st.mode === 'simple' || !st.field) return d.color;
    var v = p[st.field];
    if (st.mode === 'categorical') { var i = st.values.indexOf(v == null ? '' : String(v).trim()); return i >= 0 ? st.colors[i] : d.color; }
    if (st.mode === 'graduated') { var n = parseFloat(String(v).replace(/,/g, '')); if (isNaN(n)) return d.color; for (var j = 0; j < st.breaks.length; j++) if (n <= st.breaks[j]) return st.colors[j] || d.color; return st.colors[st.colors.length - 1] || d.color; }
    return d.color;
  }
  /* نقطةٌ داخل مضلّع (ray casting) — للتربيط المكانيّ بلا مكتبات */
  function ringIn(pt, ring) { var x = pt[0], y = pt[1], inside = false; for (var i = 0, k = ring.length - 1; i < ring.length; k = i++) { var xi = ring[i][0], yi = ring[i][1], xj = ring[k][0], yj = ring[k][1]; if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside; } return inside; }
  function inGeom(lng, lat, geom) {
    if (!geom) return false; var pt = [lng, lat];
    var polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
    for (var p = 0; p < polys.length; p++) { if (!ringIn(pt, polys[p][0])) continue; var hole = false; for (var r = 1; r < polys[p].length; r++) if (ringIn(pt, polys[p][r])) { hole = true; break; } if (!hole) return true; }
    return false;
  }
  function hav(a, b) { var R = 6371000, d2r = Math.PI / 180, dLat = (b.lat - a.lat) * d2r, dLng = (b.lng - a.lng) * d2r, s = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * d2r) * Math.cos(b.lat * d2r) * Math.sin(dLng / 2) * Math.sin(dLng / 2); return 2 * R * Math.asin(Math.min(1, Math.sqrt(s))); }
  var numv = function (v) { var n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isNaN(n) ? null : n; };
  function hexrgb(h) { var m = /^#?([0-9a-f]{6})$/i.exec(String(h || '')); var n = m ? parseInt(m[1], 16) : 0x888888; return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function rgbhex(c) { return '#' + c.map(function (x) { return Math.max(0, Math.min(255, Math.round(x))).toString(16).replace(/^(.)$/, '0$1'); }).join(''); }
  function mixc(a, b, t) { return a.map(function (x, i) { return x + (b[i] - x) * t; }); }

  /* ④ عقدُ الحجم: .pn-map-shell (لوحة + خريطة) يملأ النافذة دائماً؛ وأيُّ حاويةٍ أخرى بلا ارتفاعٍ تُصحَّح */
  var css = '.pn-map-shell{display:flex!important;flex:none!important;width:100%;height:calc(100vh - var(--pn-top,64px))!important;height:calc(100dvh - var(--pn-top,64px))!important;min-height:420px;overflow:hidden;position:relative}'
    + '.pn-map-shell>.pn-map-side{flex:0 0 clamp(310px,26vw,400px);min-height:0;max-height:100%;overflow-y:auto;box-sizing:border-box}.pn-map-shell>.pn-map{flex:1 1 0;min-width:0;height:100%!important;position:relative}'
    + '@media(max-width:860px){.pn-map-shell{flex-direction:column!important;height:auto!important;overflow:visible}.pn-map-shell>.pn-map{flex:none;order:-1;width:100%;height:58vh!important}.pn-map-shell>.pn-map-side{flex:none;width:100%;max-height:none;overflow:visible}}'
    + '.pn-pop{font:500 13px/1.6 var(--font-body,system-ui);min-width:170px;text-align:right}.pn-pop small{display:block;color:var(--text-3,#6b7280);font-size:11.5px}.pn-pop b{display:block;font-size:14.5px;margin-bottom:4px}.pn-pop .r{display:flex;justify-content:space-between;gap:14px;padding:3px 0;border-top:1px solid var(--line,#e6e8ec)}.pn-pop .r span:first-child{color:var(--text-3,#6b7280)}.pn-pop .pn-dir{margin-top:8px;width:100%;min-height:34px;border:0;border-radius:8px;background:var(--accent,#1f5fd6);color:var(--on-accent,#fff);font:600 13px var(--font-body,inherit);cursor:pointer}'
    + '.pn-lp{display:grid;gap:6px}.pn-lp label{display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:10px;background:var(--surface-2,#f5f6f8);cursor:pointer;font-size:14px}.pn-lp i{width:12px;height:12px;border-radius:50%;flex:none}.pn-lp i.line{height:4px;width:16px;border-radius:2px}.pn-lp i.polygon{border-radius:3px}.pn-lp span{flex:1}.pn-lp em{font-style:normal;color:var(--text-3,#6b7280);font-size:12.5px}.pn-lp input{width:17px;height:17px;accent-color:var(--accent,#1f5fd6)}'
    + '.pn-busy{position:absolute;z-index:900;top:12px;left:50%;transform:translateX(-50%);background:var(--surface,#fff);color:var(--text,#111);padding:8px 16px;border-radius:20px;box-shadow:0 4px 14px rgba(0,0,0,.18);font:500 13px var(--font-body,system-ui)}.pn-busy button{margin-inline-start:10px;border:0;background:none;color:var(--accent,#1f5fd6);font:inherit;font-weight:700;cursor:pointer}.pn-mt{background:#111827;color:#fff;border:0;border-radius:8px;font:600 12.5px system-ui;box-shadow:none}.pn-mt:before{display:none}'
    + '.pn-gmc .tg{border:0;border-radius:10px;min-height:40px;padding:0 14px;background:var(--surface,#fff);color:var(--text,#111);box-shadow:0 2px 10px rgba(0,0,0,.25);font:600 13.5px var(--font-body,system-ui);cursor:pointer}.pn-gmc .pp{margin-top:8px;width:min(300px,78vw);padding:12px;border-radius:12px;background:var(--surface,#fff);color:var(--text,#111);box-shadow:0 6px 24px rgba(0,0,0,.28)}.pn-gmc .pp[hidden]{display:none}'
    + '.pn-gm{display:grid;gap:8px;font:500 13.5px/1.5 var(--font-body,system-ui)}.pn-gm .bar{display:flex;gap:6px}.pn-gm button{font:inherit;cursor:pointer;color:inherit;border:1px solid var(--line,#dfe3e8);background:transparent;border-radius:9px;min-height:38px;padding:4px 10px}.pn-gm .bar button{flex:1}.pn-gm .bar button[aria-pressed=true]{background:var(--accent,#1f5fd6);border-color:transparent;color:var(--on-accent,#fff)}.pn-gm input{font:inherit;font-size:16px;color:inherit;background:transparent;border:1px solid var(--line,#dfe3e8);border-radius:9px;padding:7px 10px;width:100%;box-sizing:border-box}.pn-gm p{margin:0;color:var(--text-3,#6b7280);font-size:12.5px}.pn-gm p:empty{display:none}.pn-gm .ls{display:grid;gap:5px;max-height:min(44vh,360px);overflow-y:auto}.pn-gm .it{display:flex;justify-content:space-between;gap:10px;align-items:center;text-align:right}.pn-gm .it em{font-style:normal;font-size:12px;color:var(--text-3,#6b7280);white-space:nowrap}.pn-gm .it:disabled{opacity:.6}'
    + '.pn-lgc{background:var(--surface,#fff);color:var(--text,#111);padding:10px 12px;border-radius:12px;box-shadow:0 4px 18px rgba(0,0,0,.22);max-width:230px;max-height:46vh;overflow:auto}'
    + '.pn-lg{font:500 12.5px/1.5 var(--font-body,system-ui)}.pn-lg .sec{margin-bottom:9px}.pn-lg .sec:last-child{margin-bottom:0}.pn-lg b{display:block;font-size:12px;margin-bottom:5px;color:var(--text-2,#374151)}.pn-lg .r{display:flex;align-items:center;gap:8px;padding:2px 0}.pn-lg .r span{flex:1}'
    + '.pn-lg .pn-sw{width:14px;height:14px;flex:none;border-radius:3px;box-shadow:inset 0 0 0 1px rgba(0,0,0,.15)}.pn-lg .pn-sw.point{border-radius:50%;width:13px;height:13px;border:2px solid #fff}.pn-lg .pn-sw.line{height:4px;width:18px;border-radius:2px}';
  var st = D.createElement('style'); st.setAttribute('data-pn', 'geo'); st.textContent = css; (D.head || D.documentElement).appendChild(st);
  // الخريطةُ قد تكون ملفوفةً بحاوية: الابنُ المباشرُ الذي يحويها هو من يأخذ بقيّة العرض، وإلّا صار عرضُها صفراً
  function ownLegend(el) {
    return [].some.call(D.querySelectorAll('[id^="leg"],[id*="legend"],[class^="leg"],[class*=" leg"],[class*="legend"],h2,h3,h4,summary'), function (e) {
      if (el.contains(e)) return false;
      return /^H\d$|SUMMARY/.test(e.tagName) ? /(مفتاح|دليل) (الخريطة|الرموز|الألوان)/.test(e.textContent) : /^leg(end)?([-_ ]|$)|legend/i.test(e.id + ' ' + (e.className.baseVal == null ? e.className : '')) ;
    });
  }
  function shellFix(shell, el) {
    var k = el; while (k.parentElement && k.parentElement !== shell) k = k.parentElement;
    k.classList.add('pn-map');
    [].forEach.call(shell.children, function (c) {
      if (c === k || c.classList.contains('pn-map-side') || /absolute|fixed/.test(w.getComputedStyle(c).position)) return;
      if (c.tagName === 'ASIDE' || c.offsetWidth > shell.clientWidth * 0.42) c.classList.add('pn-map-side');
    });
  }
  function size(el) {
    var vh = w.innerHeight, shell = el.closest('.pn-map-shell');
    if (shell) { shell.style.setProperty('--pn-top', Math.max(0, Math.round(shell.getBoundingClientRect().top + w.scrollY)) + 'px'); shellFix(shell, el); }
    if (el.clientHeight >= 220 && el.clientHeight <= vh * 1.15) return;
    var top = Math.max(0, el.getBoundingClientRect().top + w.scrollY), H = w.innerWidth <= 860 ? Math.round(vh * 0.58) : Math.max(360, vh - (top < vh * 0.5 ? top : 120));
    // اللوحةُ المجاورة (قائمةٌ طويلة) هي ما يمدّد الصفّ فيُفسد الارتفاع: نحصرها لتتمرّر داخلها
    var p = el.parentElement, cs = p && w.getComputedStyle(p);
    if (p && /flex|grid/.test(cs.display) && p.children.length > 1 && w.innerWidth > 860 && !/column/.test(cs.flexDirection)) {
      p.style.setProperty('height', H + 'px', 'important'); p.style.flex = 'none'; p.style.overflow = 'hidden';
      [].forEach.call(p.children, function (c) { if (c !== el) { c.style.maxHeight = '100%'; c.style.minHeight = '0'; c.style.overflowY = 'auto'; } });
    }
    el.style.setProperty('height', H + 'px', 'important'); el.style.minHeight = '280px';
  }

  var need = {};
  function js(src, ok) { if (ok()) return Promise.resolve(); if (!need[src]) need[src] = new Promise(function (res, rej) { var s = D.createElement('script'); s.src = src; s.crossOrigin = 'anonymous'; s.onload = res; s.onerror = function () { delete need[src]; rej(new Error('تعذّر تحميل ' + src)); }; D.head.appendChild(s); }); return need[src]; }
  function link(href) { if (D.querySelector('link[href="' + href + '"]')) return; var l = D.createElement('link'); l.rel = 'stylesheet'; l.href = href; D.head.appendChild(l); }
  var CDN = 'https://cdnjs.cloudflare.com/ajax/libs/';
  function leaflet() {
    if (!w.L || !w.L.map) link(CDN + 'leaflet/1.9.4/leaflet.css');
    return js(CDN + 'leaflet/1.9.4/leaflet.js', function () { return w.L && w.L.map; }).then(function () {
      if (w.L.markerClusterGroup) return;
      link(CDN + 'leaflet.markercluster/1.5.3/MarkerCluster.css'); link(CDN + 'leaflet.markercluster/1.5.3/MarkerCluster.Default.css');
      return js(CDN + 'leaflet.markercluster/1.5.3/leaflet.markercluster.js', function () { return w.L.markerClusterGroup; }).catch(function () { /* بلا تجميع */ });
    });
  }

  var PAL = ['#e4572e', '#2e86de', '#16a085', '#8e44ad', '#f39c12', '#d6336c', '#0b7285', '#5f3dc4', '#c0392b', '#2b8a3e', '#e67700', '#364fc7', '#a61e4d', '#087f5b'];
  var live = [];
  /* ⑤ الخريطة */
  function map(el, o) {
    o = o || {}; el = typeof el === 'string' ? D.querySelector(el) : el;
    if (!el) return Promise.reject(new Error('PN.map: الحاوية غير موجودة'));
    live = live.filter(function (g) { if (g.el.isConnected && g.el !== el) return true; g.destroy(); return false; });
    return leaflet().then(function () {
      var L = w.L; size(el);
      if (el._leaflet_id) { try { delete el._leaflet_id; } catch (e) { el._leaflet_id = null; } }
      var bb = place && place.bbox, m = L.map(el, Object.assign({ preferCanvas: true, zoomControl: false, maxZoom: 21 }, o.mapOptions));
      m.setView(bb ? [(bb[1] + bb[3]) / 2, (bb[0] + bb[2]) / 2] : [31.95, 35.25], bb ? 14 : 9);
      L.control.zoom({ position: 'bottomleft' }).addTo(m);
      var sub = ['mt0', 'mt1', 'mt2', 'mt3'], T = function (k) { return L.tileLayer('https://{s}.google.com/vt/lyrs=' + k + '&x={x}&y={y}&z={z}', { subdomains: sub, maxZoom: 21, crossOrigin: 'anonymous', attribution: 'Google' + (DEFS.length ? ' · GeoMOLG' : '') }); };
      var base = { 'صور فضائيّة': T('s'), 'شوارع': T('m'), 'تضاريس': T('p') };
      base[o.basemap === 'streets' ? 'شوارع' : 'صور فضائيّة'].addTo(m);
      L.control.layers(base, null, { position: 'topleft' }).addTo(m); L.control.scale({ imperial: false, position: 'bottomright' }).addTo(m);

      var g = { el: el, map: m, place: place, layers: [], dead: false }, ev = {}, target = null;
      g.on = function (k, f) { (ev[k] = ev[k] || []).push(f); return g; };
      var fire = function (k, x) { (ev[k] || []).forEach(function (f) { try { f(x); } catch (e) { console.error(e); } }); };
      g.fit = function (b) { target = b || target; if (target && el.clientHeight > 60 && el.clientWidth > 60) m.fitBounds(target, { padding: [24, 24], maxZoom: 18, animate: false }); };
      var ro = w.ResizeObserver && new ResizeObserver(function () { if (g.dead) return; var z = m.getSize(), bad = z.y < 60 || z.x < 60; m.invalidateSize({ animate: false }); if (bad) g.fit(); });
      if (ro) ro.observe(el);
      var rs = function () { if (!g.dead && el.isConnected) size(el); }; w.addEventListener('resize', rs); [150, 600, 1500].forEach(function (t) { setTimeout(rs, t); });
      var ended = []; g.destroy = function () { if (g.dead) return; g.dead = true; if (ro) ro.disconnect(); w.removeEventListener('resize', rs); ended.forEach(function (f) { f(); }); try { m.remove(); } catch (e) { /* */ } };
      m.on('unload', function () { g.dead = true; });

      function build(d, fs) {
        var isPt = fs.some(function (f) { return /Point/.test(f.geometry.type); }), cl = isPt && L.markerClusterGroup && o.cluster !== false && (o.cluster === true || fs.length > 80) ? L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 44, chunkedLoading: true }) : null;
        var gj = L.geoJSON({ type: 'FeatureCollection', features: fs }, {
          style: function (f) { if (/Point/.test(f.geometry.type)) return {}; var c = colorOf(d, f), st = d.style; return { color: d.geom === 'line' ? c : (st && st.mode !== 'simple' ? '#ffffff' : c), weight: st ? st.weight : (d.geom === 'line' ? 3 : 1.6), opacity: 0.95, fillColor: c, fillOpacity: st ? st.fillOpacity : (d.geom === 'polygon' ? 0.18 : 0.9) }; },
          pointToLayer: function (f, ll) { return L.circleMarker(ll, { radius: (d.style && d.style.radius) || 7, color: '#fff', weight: 2, fillColor: colorOf(d, f), fillOpacity: 0.95 }); },
          onEachFeature: function (f, ly) {
            var it = { id: d.id + ':' + (f.id != null ? f.id : d.items.length), layer: d.id, layerName: d.name, name: nameOf(d, f), color: d.color, props: f.properties || {}, feature: f, rows: rows(d, f, o.labels), __l: ly };
            it.latlng = ly.getLatLng ? ly.getLatLng() : ly.getBounds().getCenter();
            d.items.push(it);
            ly.bindPopup(function () { var c = o.popup && o.popup(f, d); return c && c.nodeType ? c : c ? String(c) : popupEl(d, f, o.labels); }, { maxWidth: 300 });
            ly.bindTooltip(function () { return it.name; }, { sticky: true, direction: 'top' });
            ly.on('click', function () { fire('select', it); });
          }
        });
        if (cl) { cl.addLayer(gj); d.leaflet = cl; } else d.leaflet = gj;
      }
      g.addLayer = function (d) {
        d = Object.assign({ id: 'l' + g.layers.length, name: 'طبقة', on: true }, d);
        d.color = (o.colors && o.colors[d.id]) || d.color || PAL[g.layers.length % PAL.length]; d.items = []; d.count = null;
        if (o.hide && o.hide.indexOf(d.id) >= 0) d.on = false;
        g.layers.push(d);
        d.ready = load(d).then(function (fs) {
          if (g.dead) return; d.count = fs.length; if (!d.geom && fs[0]) d.geom = /Point/.test(fs[0].geometry.type) ? 'point' : /Line/.test(fs[0].geometry.type) ? 'line' : 'polygon';
          build(d, fs); if (d.on) { m.addLayer(d.leaflet); order(); } fire('change', g);
        }).catch(function (e) { d.error = e.message; console.warn('pn-geo', d.id, e.message); fire('change', g); });
        return d.ready.then(function () { return d; });
      };
      var order = function () { g.layers.forEach(function (d) { if (d.geom === 'polygon' && d.leaflet && m.hasLayer(d.leaflet) && d.leaflet.bringToBack) d.leaflet.bringToBack(); }); };
      /* بياناتٌ من GeoMOLG أثناء العمل: تُسأل الوزارة الآن عمّا داخل الحدّ (أو المنطقة المرسومة) وحده */
      g.addLive = function (slug, a) {
        a = a || {}; var id = slug + (a.poly ? '_' + Date.now().toString(36) : ''), ex = g.layer(id); if (ex && !ex.error) { if (!ex.on) g.toggle(id, true); return Promise.resolve(ex); }
        if (ex) g.layers.splice(g.layers.indexOf(ex), 1);
        var b = m.getBounds(), q = 'https://data.palnovaa.com/api/data/query?layer=' + encodeURIComponent(slug) + '&limit=5000';
        if (place && place.id) q += '&in=' + encodeURIComponent(place.id);
        if (a.poly) q += '&poly=' + encodeURIComponent(a.poly.map(function (p) { return p.lng.toFixed(6) + ',' + p.lat.toFixed(6); }).join(';'));
        else if (!place) q += '&bbox=' + [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(function (v) { return v.toFixed(5); }).join(',');
        return g.addLayer({ id: id, name: a.name || slug, url: q, geom: a.geom });
      };
      g.geomolg = function (to) {
        to = typeof to === 'string' ? D.querySelector(to) : to; if (!to) return;
        to.textContent = ''; var box = h('div', 'pn-gm'); box.dir = 'rtl'; to.appendChild(box);
        var poly = null, inp = h('input'), bar = h('div', 'bar'), list = h('div', 'ls'), msg = h('p', null, 'جارٍ تحميل القائمة…'), all = [];
        inp.type = 'search'; inp.placeholder = 'ابحث عن طبقة: مبانٍ، طرق، مخططات…'; inp.setAttribute('aria-label', 'بحث عن طبقة');
        var sc = [h('button', null, place ? 'داخل ' + place.name : 'الشاشة الحاليّة'), h('button', null, 'منطقةٌ أرسمها')];
        var mark = function () { sc.forEach(function (b, i) { b.type = 'button'; b.setAttribute('aria-pressed', String(!!poly === !!i)); }); };
        sc[0].onclick = function () { poly = null; if (g.__gp) { g.__gp.remove(); g.__gp = null; } g.measure(null); mark(); msg.textContent = ''; };
        sc[1].onclick = function () { g.measure(null); msg.textContent = 'انقر على الخريطة لرسم الحدود، ثمّ نقرةٌ مزدوجة للإنهاء'; draw(m, function (pts) { poly = pts; if (g.__gp) g.__gp.remove(); g.__gp = L.polygon(pts, { color: '#22d3ee', weight: 3, fillOpacity: 0.08, interactive: false }).addTo(m); msg.textContent = 'حُدّدت المنطقة — اختر طبقةً'; mark(); }); };
        sc.forEach(function (b) { bar.appendChild(b); }); box.appendChild(bar); box.appendChild(inp); box.appendChild(msg); box.appendChild(list); mark();
        var show = function () {
          list.textContent = ''; var s = nz(inp.value).trim();
          all.filter(function (x) { return !s || s.split(/\s+/).every(function (t) { return nz(x.name_ar + ' ' + x.name_en).indexOf(t) >= 0; }); }).slice(0, 60).forEach(function (x) {
            var b = h('button', 'it'), e = h('em', null, /point/i.test(x.geometry) ? 'نقاط' : /line/i.test(x.geometry) ? 'خطوط' : 'مضلّعات'); b.type = 'button'; b.appendChild(h('span', null, x.name_ar || x.name_en)); b.appendChild(e);
            b.onclick = function () {
              b.disabled = true; e.textContent = 'جارٍ الجلب…';
              g.addLive(x.slug, { name: x.name_ar || x.name_en, poly: poly, geom: /point/i.test(x.geometry) ? 'point' : /line/i.test(x.geometry) ? 'line' : 'polygon' }).then(function (d) {
                b.disabled = false; e.textContent = d.error ? 'تعذّر — أعد المحاولة' : d.count ? d.count.toLocaleString('en') + ' معلم' : 'لا معالم هنا';
                if (!d.error && !d.count) g.layers.splice(g.layers.indexOf(d), 1), fire('change', g);
              });
            };
            list.appendChild(b);
          });
          if (all.length && !list.children.length) list.appendChild(h('p', null, 'لا طبقةَ بهذا الاسم'));
        };
        inp.oninput = show;
        F0('https://data.palnovaa.com/api/data/geomolg/index').then(function (r) { return r.json(); }).then(function (j) { all = (j.layers || []).filter(function (x) { return (x.name_ar || x.name_en) && !/gaza|غزة/i.test(x.slug + x.name_ar); }); msg.textContent = ''; show(); }, function () { msg.textContent = 'تعذّر تحميل القائمة'; });
      };
      /* رسمُ منطقة: نقرٌ للرؤوس ونقرةٌ مزدوجة للإنهاء */
      function draw(m, done) {
        var pts = [], ln = L.polygon([], { color: '#22d3ee', weight: 3, dashArray: '6 5', interactive: false }).addTo(m), c, dd; el.style.cursor = 'crosshair'; m.doubleClickZoom.disable();
        c = function (e) { var z = pts[pts.length - 1]; if (z && m.latLngToContainerPoint(z).distanceTo(m.latLngToContainerPoint(e.latlng)) < 6) return; pts.push(e.latlng); ln.setLatLngs(pts); };
        dd = function () { if (pts.length < 3) return; stop(); done(pts); };
        var stop = function () { m.off('click', c); m.off('dblclick', dd); ln.remove(); el.style.cursor = ''; setTimeout(function () { m.doubleClickZoom.enable(); }, 300); g.__ds = null; };
        if (g.__ds) g.__ds(); g.__ds = stop; m.on('click', c); m.on('dblclick', dd);
      }
      if (G.live && o.live !== false) {
        var gmc = L.control({ position: 'topright' });
        gmc.onAdd = function () {
          var w0 = h('div', 'pn-gmc'), bt = h('button', 'tg', '＋ بيانات GeoMOLG'), pn = h('div', 'pp'); w0.dir = 'rtl'; bt.type = 'button'; pn.hidden = true; bt.setAttribute('aria-expanded', 'false');
          bt.onclick = function () { pn.hidden = !pn.hidden; bt.setAttribute('aria-expanded', String(!pn.hidden)); if (!pn.hidden && !pn.firstChild) g.geomolg(pn); };
          w0.appendChild(bt); w0.appendChild(pn); L.DomEvent.disableClickPropagation(w0); L.DomEvent.disableScrollPropagation(w0); return w0;
        };
        gmc.addTo(m);
      }
      g.layer = function (id) { return g.layers.find(function (d) { return d.id === id; }); };
      g.toggle = function (id, on) { var d = g.layer(id); if (!d) return; d.on = on == null ? !d.on : !!on; if (d.leaflet) { if (d.on) { m.addLayer(d.leaflet); order(); } else m.removeLayer(d.leaflet); } fire('change', g); };
      var nz = function (s) { return String(s).toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي'); };
      g.items = function (q) { q = q || {}; var s = nz(q.q || '').trim(), out = []; g.layers.forEach(function (d) { if (q.layer && q.layer !== 'all' && d.id !== q.layer || !q.layer && !d.on) return; d.items.forEach(function (it) { if (!s || nz(it.name + ' ' + it.rows.map(function (r) { return r[1]; }).join(' ')).indexOf(s) >= 0) out.push(it); }); }); return out; };
      g.focus = function (it) { if (typeof it === 'string') it = g.layers.reduce(function (a, d) { return a || d.items.find(function (x) { return x.id === it; }); }, null); if (!it) return; var d = g.layer(it.layer); if (d && !d.on) g.toggle(d.id, true); if (d && d.leaflet && d.leaflet.zoomToShowLayer) return d.leaflet.zoomToShowLayer(it.__l, function () { it.__l.openPopup(); }); if (it.__l.getBounds) m.fitBounds(it.__l.getBounds(), { maxZoom: 18, padding: [30, 30] }); else m.setView(it.latlng, Math.max(17, m.getZoom())); it.__l.openPopup(); };
      g.locate = function () { m.locate({ setView: true, maxZoom: 17 }); m.once('locationfound', function (e) { L.circleMarker(e.latlng, { radius: 8, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1 }).addTo(m); }); m.once('locationerror', function () { if (PN.toast) PN.toast('تعذّر تحديد موقعك'); }); };
      /* قياس: نقرٌ للنقاط، نقرةٌ مزدوجة للإنهاء */
      var ms = null;
      g.measure = function (kind) {
        if (ms) { m.off('click', ms.c); m.off('dblclick', ms.d); m.doubleClickZoom.enable(); ms.g.remove(); el.style.cursor = ''; ms = null; }
        if (!kind) { fire('measure', null); return; }
        var pts = [], grp = L.layerGroup().addTo(m); el.style.cursor = 'crosshair'; m.doubleClickZoom.disable();
        var out = function () {
          grp.clearLayers(); if (!pts.length) return; var i, t = 0;
          pts.forEach(function (p) { L.circleMarker(p, { radius: 4, color: '#fff', weight: 2, fillColor: '#111827', fillOpacity: 1, interactive: false }).addTo(grp); });
          (kind === 'area' ? L.polygon(pts, { color: '#ffd43b', weight: 3, fillOpacity: 0.2, interactive: false }) : L.polyline(pts, { color: '#ffd43b', weight: 4, interactive: false })).addTo(grp);
          var txt; if (kind === 'area') { var R = 6378137, k = Math.PI / 180; for (i = 0; i < pts.length; i++) { var a = pts[i], b = pts[(i + 1) % pts.length]; t += (b.lng - a.lng) * k * (2 + Math.sin(a.lat * k) + Math.sin(b.lat * k)); } t = Math.abs(t * R * R / 2); txt = t ? (t / 1000).toLocaleString('en', { maximumFractionDigits: 2 }) + ' دونم' : '—'; } else { for (i = 1; i < pts.length; i++) t += pts[i - 1].distanceTo(pts[i]); txt = t < 1000 ? Math.round(t) + ' م' : (t / 1000).toFixed(2) + ' كم'; }
          L.tooltip({ permanent: true, direction: 'top', className: 'pn-mt', offset: [0, -8] }).setLatLng(pts[pts.length - 1]).setContent(txt).addTo(grp); fire('measure', { kind: kind, value: t, text: txt });
        };
        ms = { g: grp, c: function (e) { pts.push(e.latlng); out(); }, d: function () { m.off('click', ms.c); m.off('dblclick', ms.d); el.style.cursor = ''; setTimeout(function () { m.doubleClickZoom.enable(); }, 300); } };
        m.on('click', ms.c); m.on('dblclick', ms.d);
      };
      /* قائمةُ الطبقات جاهزةً (اسم، لون، عدد، إظهار/إخفاء) */
      g.panel = function (to) {
        to = typeof to === 'string' ? D.querySelector(to) : to; if (!to) return; var box = h('div', 'pn-lp'); box.dir = 'rtl'; to.textContent = ''; to.appendChild(box);
        var draw = function () { box.textContent = ''; g.layers.forEach(function (d) { if (d.count === 0) return; var l = h('label'), i = h('i', d.geom || ''), c = h('input'); i.style.background = d.color; c.type = 'checkbox'; c.checked = d.on; c.onchange = function () { g.toggle(d.id, c.checked); }; l.appendChild(i); l.appendChild(h('span', null, d.name)); l.appendChild(h('em', null, d.error ? 'تعذّر التحميل' : d.count == null ? '…' : d.count.toLocaleString('en'))); l.appendChild(c); box.appendChild(l); }); };
        draw(); g.on('change', draw);
      };
      /* مفتاحٌ مطابقٌ لما على الخريطة (شكلٌ ولونٌ ونصّ من الطيف نفسه) */
      function swatch(shape, color) { var i = h('i', 'pn-sw ' + (shape || 'polygon')); i.style.background = color; return i; }
      g.legend = function (to, only) {
        to = typeof to === 'string' ? D.querySelector(to) : to; if (!to) return;
        var box = h('div', 'pn-lg'); box.dir = 'rtl'; to.textContent = ''; to.appendChild(box);
        var draw = function () {
          box.textContent = '';
          g.layers.forEach(function (d) {
            if (!d.on || d.count === 0) return;
            if (only && !(d.style && d.style.legend && d.style.legend.items.length > 1)) return;
            var st = d.style && d.style.legend, sec = h('div', 'sec');
            if (st && st.items.length > 1) { sec.appendChild(h('b', null, st.title)); st.items.forEach(function (it) { var r = h('div', 'r'), sp = h('span', null, it.label); if (/\d/.test(it.label) && /[–-]/.test(it.label)) { sp.style.direction = 'ltr'; sp.style.textAlign = 'right'; } r.appendChild(swatch(st.shape, it.color)); r.appendChild(sp); sec.appendChild(r); }); }
            else { var r = h('div', 'r'); r.appendChild(swatch(d.geom, d.color)); r.appendChild(h('span', null, d.name)); sec.appendChild(r); }
            box.appendChild(sec);
          });
        };
        draw(); g.on('change', draw); g.on('ready', draw); return g;
      };
      /* ـــ التحليلُ المكانيّ: إحصاءٌ وتربيطٌ وجوارٌ، كلّه من المعالم الحقيقيّة ـــ */
      g.stats = function (id) {
        var d = g.layer(id); if (!d) return null; var its = d.items || [], out = { count: d.count != null ? d.count : its.length, numeric: {}, categories: {} };
        (d.fields || []).forEach(function (fn) {
          var name = fn.name || fn, nums = [], cat = {};
          its.forEach(function (it) { var v = it.props[name]; if (v == null || v === '') return; var n = numv(v); if (n != null) nums.push(n); cat[String(v)] = (cat[String(v)] || 0) + 1; });
          if (nums.length >= its.length * 0.6 && nums.length > 2) { var s = nums.reduce(function (a, b) { return a + b; }, 0); out.numeric[name] = { min: Math.min.apply(null, nums), max: Math.max.apply(null, nums), sum: s, mean: s / nums.length, n: nums.length }; }
          else { var keys = Object.keys(cat); if (keys.length >= 2 && keys.length <= 40) out.categories[name] = keys.map(function (k) { return { value: k, count: cat[k] }; }).sort(function (a, b) { return b.count - a.count; }); }
        });
        return out;
      };
      g.countBy = function (id, field) { var d = g.layer(id); if (!d) return []; var m = {}; (d.items || []).forEach(function (it) { var v = it.props[field]; if (v == null || v === '') return; m[String(v)] = (m[String(v)] || 0) + 1; }); return Object.keys(m).map(function (k) { return { value: k, count: m[k] }; }).sort(function (a, b) { return b.count - a.count; }); };
      g.within = function (latlng, meters, id) { var c = L.latLng(latlng.lat != null ? latlng : { lat: latlng[0], lng: latlng[1] }); return g.items(id ? { layer: id } : {}).map(function (it) { return { item: it, dist: hav(c, it.latlng) }; }).filter(function (x) { return x.dist <= meters; }).sort(function (a, b) { return a.dist - b.dist; }); };
      g.nearest = function (latlng, id) { var r = g.within(latlng, Infinity, id); return r.length ? r[0] : null; };
      /* تربيطٌ مكانيّ: عدُّ نقاطِ طبقةٍ داخل مضلّعات أخرى (points-in-polygon) ⇒ يضع _count ويعيد الإجمالَ والتفصيل */
      g.join = function (ptId, polyId, opt) {
        opt = opt || {}; var P = g.layer(ptId), G2 = g.layer(polyId); if (!P || !G2) return null;
        var field = opt.as || '_count', per = [];
        (G2.items || []).forEach(function (poly) {
          var geom = poly.feature.geometry, n = 0;
          (P.items || []).forEach(function (pt) { if (inGeom(pt.latlng.lng, pt.latlng.lat, geom)) n++; });
          poly.props[field] = n; poly.rows.push([opt.label || 'العدد', n]); per.push({ name: poly.name, count: n, item: poly });
        });
        if (opt.choropleth !== false) g.recolor(polyId, field);
        return { total: (P.items || []).length, perPolygon: per.sort(function (a, b) { return b.count - a.count; }) };
      };
      /* إعادةُ تلوينٍ متدرّجةٍ بحقلٍ رقميّ وقت التشغيل (مثلاً بعد التربيط) */
      g.recolor = function (id, field, n) {
        var d = g.layer(id); if (!d || !d.leaflet) return; n = n || 5;
        var vals = (d.items || []).map(function (it) { return numv(it.props[field]); }).filter(function (x) { return x != null; }).sort(function (a, b) { return a - b; });
        if (vals.length < 2) return;
        var br = [], i; for (i = 1; i <= n; i++) { var q = vals[Math.min(vals.length - 1, Math.floor(vals.length * i / n))]; if (!br.length || q > br[br.length - 1]) br.push(q); }
        var base = d.color, c = hexrgb(base), lo = mixc(c, [255, 255, 255], 0.74), hi = mixc(c, [0, 0, 0], 0.32), cols = br.map(function (_, k) { return rgbhex(mixc(lo, hi, br.length < 2 ? 0.6 : k / (br.length - 1))); });
        var fmt = function (x) { return Math.abs(x) >= 1000 ? Math.round(x).toLocaleString('en') : Number(x.toFixed(1)).toLocaleString('en'); }, last = Math.min.apply(null, vals);
        d.style = { mode: 'graduated', field: field, breaks: br, colors: cols, weight: d.geom === 'line' ? 3 : 1.1, fillOpacity: d.geom === 'polygon' ? 0.62 : 0.9, radius: 6,
          legend: { title: d.name + ' — ' + field, shape: d.geom, kind: 'grad', items: br.map(function (b, k) { var it = { color: cols[k], label: fmt(k ? br[k - 1] : last) + ' – ' + fmt(b) }; return it; }) } };
        d.leaflet.setStyle ? d.leaflet.setStyle(function (f) { var col = colorOf(d, f); return /Point/.test(f.geometry.type) ? { fillColor: col } : { color: d.geom === 'line' ? col : '#fff', fillColor: col, fillOpacity: d.style.fillOpacity, weight: d.style.weight }; }) : d.leaflet.eachLayer && d.leaflet.eachLayer(function (ly) { if (ly.setStyle) ly.setStyle({ fillColor: colorOf(d, ly.feature) }); });
        fire('change', g);
      };

      // لوحتا رسمٍ منفصلتان (canvas فتظهران في PDF): التعتيمُ تحت الطبقات والحدُّ فوقها، ولا تعترضان النقر
      var pane = function (n, z) { var p = m.getPane(n) || m.createPane(n); p.style.zIndex = z; p.style.pointerEvents = 'none'; return L.canvas({ pane: n }); };
      live.push(g); ST.maps++;
      var busy = h('div', 'pn-busy', 'جارٍ تحميل البيانات…'); el.appendChild(busy);
      var bd = boundary().then(function (fs) {
        if (!fs || g.dead) return;
        if (o.mask !== false) { var holes = []; fs.forEach(function (f) { (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).forEach(function (p) { holes.push(p[0].map(function (c) { return [c[1], c[0]]; })); }); }); L.polygon([[[-85, -180], [-85, 180], [85, 180], [85, -180]]].concat(holes), { stroke: false, fillColor: '#0b1220', fillOpacity: 0.38, interactive: false, renderer: pane('pn-mask', 350) }).addTo(m); }
        g.boundary = L.geoJSON({ type: 'FeatureCollection', features: fs }, { interactive: false, renderer: pane('pn-line', 420), style: function () { return Object.assign({ color: '#ffd43b', weight: 3.5, fill: false, dashArray: '8 5' }, o.boundaryStyle); } }).addTo(m);
        g.fit(g.boundary.getBounds());
      });
      var all = Promise.all([bd.catch(function (e) { console.warn('pn-geo boundary', e); })].concat(DEFS.map(function (d) { return g.addLayer(d); })));
      all.then(function () {
        if (g.dead) return; busy.remove();
        if (!g.boundary) { var b = L.latLngBounds([]); g.layers.forEach(function (d) { if (d.on) d.items.forEach(function (it) { b.extend(it.__l.getBounds ? it.__l.getBounds() : it.latlng); }); }); if (b.isValid()) g.fit(b); }
        var bad = g.layers.filter(function (d) { return d.error; });
        if (bad.length) { var bb2 = h('div', 'pn-busy', 'تعذّر تحميل: ' + bad.map(function (d) { return d.name; }).join('، ')), rt = h('button', null, 'أعد المحاولة'); rt.onclick = function () { bb2.remove(); bad.forEach(function (d) { g.layers.splice(g.layers.indexOf(d), 1); delete d.error; g.addLayer(d); }); }; bb2.appendChild(rt); el.appendChild(bb2); }
        // مفتاحٌ تلقائيٌّ للخرائط الموضوعاتيّة (فئويّ/متدرّج) — يضمن التناسق حين لا يبني الكاتبُ مفتاحَه
        if (o.legend !== false && !g._lgc && g.layers.some(function (d) { return d.style && d.style.mode && d.style.mode !== 'simple'; })) { g._lgc = true; var lc = L.control({ position: 'bottomright' }); lc.onAdd = function () { var el2 = h('div', 'pn-lgc'); el2.dir = 'rtl'; g.legend(el2, ownLegend(el)); L.DomEvent.disableClickPropagation(el2); L.DomEvent.disableScrollPropagation(el2); return el2; }; lc.addTo(m); }
        fire('ready', g);
      });
      g.ready = all;
      // g يعود بعد اكتمال البيانات (أو 9 ثوانٍ) كي لا تُبنى القوائمُ على فراغ
      return Promise.race([all, new Promise(function (ok) { setTimeout(ok, 9000); })]).then(function () { return g; });
    });
  }

  /* ⑥ التصدير */
  function save(blob, name) { var a = D.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; D.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000); }
  PN.exportCSV = function (list, name) {
    list = (list || []).map(function (x) { if (!x || !x.feature) return x || {}; var o = { 'الاسم': x.name, 'الطبقة': x.layerName, 'خط العرض': x.latlng.lat.toFixed(6), 'خط الطول': x.latlng.lng.toFixed(6) }; x.rows.forEach(function (r) { o[r[0]] = r[1]; }); return o; });
    var ks = []; list.forEach(function (r) { Object.keys(r).forEach(function (k) { if (ks.indexOf(k) < 0) ks.push(k); }); });
    var q = function (v) { v = v == null ? '' : String(v); if (/^[=+\-@]/.test(v) && isNaN(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    save(new Blob(['﻿' + [ks.map(q).join(',')].concat(list.map(function (r) { return ks.map(function (k) { return q(r[k]); }).join(','); })).join('\r\n')], { type: 'text/csv;charset=utf-8' }), (name || 'بيانات') + '.csv');
  };
  PN.exportPDF = function (el, o) {
    o = o || {}; el = (typeof el === 'string' ? D.querySelector(el) : el) || D.querySelector('.leaflet-container') || D.querySelector('main') || D.body;
    // معاينةُ المحرّك معزولة (sandbox) فلا تسمح بالتقاط الصفحة — التصديرُ يعمل في الموقع المنشور
    if (w.origin === 'null' || w.location.origin === 'null' && w.location.protocol === 'about:') { if (PN.toast) PN.toast('تصدير PDF يعمل في الموقع المنشور (المعاينة معزولة)'); return Promise.resolve(false); }
    if (PN.toast) PN.toast('جارٍ تجهيز ملفّ PDF…');
    return Promise.all([js('https://cdn.jsdelivr.net/npm/html2canvas-pro@1.5.11/dist/html2canvas-pro.min.js', function () { return w.html2canvas && w.html2canvas.__pro; }), js(CDN + 'jspdf/2.5.1/jspdf.umd.min.js', function () { return w.jspdf; })]).then(function () {
      w.html2canvas.__pro = 1;
      return w.html2canvas(el, { useCORS: true, scale: Math.min(2, w.devicePixelRatio + 0.5), logging: false, backgroundColor: '#ffffff', ignoreElements: function (e) { return e.classList && (e.classList.contains('leaflet-control-container') || e.classList.contains('pn-busy') || e.classList.contains('pnx-pv')); } });
    }).then(function (c) {
      var P = w.jspdf.jsPDF, ls = c.width >= c.height, pdf = new P(ls ? 'landscape' : 'portrait', 'mm', 'a4'), W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight(), mg = 8, top = mg;
      if (o.title) { var t = D.createElement('canvas'); t.width = 2000; t.height = 120; var x = t.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 2000, 120); x.fillStyle = '#111'; x.direction = 'rtl'; x.textAlign = 'right'; x.font = '700 60px ' + (w.getComputedStyle(D.body).fontFamily || 'Arial'); x.fillText(o.title, 1985, 80); pdf.addImage(t.toDataURL('image/png'), 'PNG', mg, mg, W - 2 * mg, (W - 2 * mg) * 0.06); top += (W - 2 * mg) * 0.06 + 3; }
      var iw = W - 2 * mg, k = iw / c.width, ph = H - top - mg;
      if (c.height * k <= ph * 1.05 || ls) { var s = Math.min(k, ph / c.height); pdf.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', (W - c.width * s) / 2, top, c.width * s, c.height * s); }
      else for (var y = 0, first = true; y < c.height; first = false) { var tp = first ? top : mg, hh = Math.min(c.height - y, Math.floor((H - tp - mg) / k)), pc = D.createElement('canvas'); pc.width = c.width; pc.height = hh; pc.getContext('2d').drawImage(c, 0, -y); if (!first) pdf.addPage(); pdf.addImage(pc.toDataURL('image/jpeg', 0.9), 'JPEG', mg, tp, iw, hh * k); y += hh; }
      pdf.save((o.name || o.title || D.title || 'تقرير') + '.pdf');
    }).catch(function (e) { console.warn('exportPDF', e); if (PN.toast) PN.toast('تعذّر إنشاء PDF — أعد المحاولة'); throw e; });
  };

  PN.map = map;
  PN.geo = { place: place, layers: DEFS.map(function (d) { return { id: d.id, name: d.name, geom: d.geom, count: d.count }; }), load: load, boundary: boundary, nameOf: function (id, f) { return nameOf(def(id) || {}, f); }, rowsOf: function (id, f, l) { return rows(def(id) || {}, f, l); } };
})(window);
