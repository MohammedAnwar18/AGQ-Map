/* PalNovaa Vector 1.0 — بياناتٌ متّجهةٌ ضخمة من خادم خرائط PalNovaa
   ---------------------------------------------------------------------------
   كلُّ ملفٍّ ضخم يُرفع (حتى عدّة GB) يُعالَج مرّةً على الخادم إلى:
     • بلاطات متّجهة جاهزة (MVT) → العرض فوريٌّ لملايين العناصر
     • جدول PostGIS → استعلام وفلترة وإحصاءات وتعريف بالنقر + OGC API - Features

   الاستعمال:
     const v = await PNVector.open(SLUG, { status: '#s' });
     await v.addTo(map, { by: { field: 'type' } });          // تلوينٌ بالفئات (أو type:'graduated')
     v.setFilter([['area', '>', 500]]);                       // فلترةٌ فوريّة على الخريطة
     const s = await v.stats({ field: 'area', filter: [...] });  // count, area_km2, min/max/mean/sum
     const fc = await v.query({ filter, bbox, limit: 100 });  // GeoJSON من الخادم
     v.on('click', (props, latlng) => ...);
   =========================================================================== */
(function (root) {
  'use strict';
  var BASE = 'https://data.palnovaa.com/vectors/';
  var VG_URL = 'https://cdn.jsdelivr.net/npm/leaflet.vectorgrid@1.3.0/dist/Leaflet.VectorGrid.bundled.js';
  var PAL = ['#E07B39', '#3B82F6', '#10B981', '#A855F7', '#F59E0B', '#EF4444', '#14B8A6', '#EC4899', '#84CC16', '#6366F1', '#F97316', '#0EA5E9'];
  var SEQ = ['#fde7d4', '#f8b98a', '#ef8a4c', '#d4592a', '#9a3412'];
  var OTHER = '#9CA3AF';

  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var el = function (x) { return typeof x === 'string' ? document.querySelector(x) : x; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function say(st, msg, kind) {
    if (!st) return;
    if (typeof st === 'function') return st(msg, kind);
    var e = el(st); if (!e) return;
    e.textContent = msg || ''; e.hidden = !msg;
    if (e.classList) { e.classList.toggle('is-error', kind === 'error'); e.classList.toggle('is-busy', kind === 'busy'); }
  }
  function slugOf(src) {
    src = String(src || '').trim();
    if (/^[a-z0-9]{5,12}$/i.test(src)) return src;
    var m = /\/(?:vectors|api\/v)\/([a-z0-9]{5,12})(?:\/|$)/i.exec(src) || /\/data\/([a-z0-9]{5,12})\.[a-z0-9]+(\?|$)/i.exec(src);
    return m ? m[1] : null;
  }
  var vgP = null;
  function vectorGrid() {
    if (!root.L) return Promise.reject(new Error('PNVector يحتاج Leaflet'));
    if (root.L.vectorGrid) return Promise.resolve();
    if (vgP) return vgP;
    vgP = new Promise(function (res, rej) {
      var s = document.createElement('script'); s.src = VG_URL; s.async = true;
      s.onload = function () { res(); }; s.onerror = function () { vgP = null; rej(new Error('تعذّر تحميل VectorGrid')); };
      document.head.appendChild(s);
    });
    return vgP;
  }
  function qs(o) {
    var p = [];
    for (var k in o) {
      var v = o[k]; if (v == null || v === '') continue;
      if (k === 'bbox' && v.getWest) v = [v.getWest(), v.getSouth(), v.getEast(), v.getNorth()].join(',');   // L.LatLngBounds
      else if (k === 'bbox' && Array.isArray(v) && Array.isArray(v[0])) v = [v[0][1], v[0][0], v[1][1], v[1][0]].join(',');   // [[s,w],[n,e]]
      else if (k === 'filter' || (typeof v === 'object' && !Array.isArray(v))) v = JSON.stringify(v);
      else if (Array.isArray(v)) v = k === 'bbox' ? v.join(',') : (k === 'fields' ? v.join(',') : JSON.stringify(v));
      p.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
    }
    return p.length ? '?' + p.join('&') : '';
  }
  function getJSON(url) {
    return fetch(url).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.reason || ('HTTP ' + r.status)); return j; });
    });
  }
  /* تقييمُ فلترٍ على خصائص عنصر (نفس صيغة الخادم) */
  function match(props, filter) {
    if (!filter || !filter.length) return true;
    var list = Array.isArray(filter[0]) ? filter : [filter];
    for (var i = 0; i < list.length; i++) {
      var f = list[i], a = props[f[0]], op = String(f[1] || '=').toLowerCase(), b = f[2];
      var num = typeof a === 'number' || (a != null && a !== '' && !isNaN(a) && typeof b === 'number');
      var A = num ? +a : a, B = num && !Array.isArray(b) ? +b : b;
      var ok = op === '=' ? A == B : op === '!=' ? A != B : op === '>' ? A > B : op === '>=' ? A >= B : op === '<' ? A < B : op === '<=' ? A <= B
        : op === 'like' || op === 'ilike' ? String(a == null ? '' : a).toLowerCase().indexOf(String(b).replace(/%/g, '').toLowerCase()) >= 0
        : op === 'in' ? (Array.isArray(b) ? b : [b]).some(function (x) { return x == a; })
        : op === 'nin' ? !(Array.isArray(b) ? b : [b]).some(function (x) { return x == a; })
        : op === 'between' ? A >= +b[0] && A <= +b[1]
        : op === 'null' ? a == null : op === 'notnull' ? a != null : true;
      if (!ok) return false;
    }
    return true;
  }
  function legendEl(items, o) {
    o = o || {};
    var d = document.createElement('div');
    d.className = 'pn-card pn-vector-legend';
    d.style.cssText = 'padding:10px 12px;min-width:170px;font-size:12px;line-height:1.4;max-height:300px;overflow:auto';
    d.innerHTML = (o.title ? '<b style="display:block;margin-bottom:6px">' + esc(o.title) + '</b>' : '')
      + items.map(function (it) { return '<div style="display:flex;gap:8px;align-items:center;margin:3px 0"><i style="flex:none;width:14px;height:14px;border-radius:3px;background:' + it.color + '"></i><span>' + esc(it.label) + '</span></div>'; }).join('');
    return d;
  }
  var fmtN = function (x) { return x == null ? '—' : Math.abs(x) >= 1000 ? Math.round(x).toLocaleString('ar') : (+(+x).toFixed(2)).toLocaleString('ar'); };

  /* ---------- مجموعة البيانات ---------- */
  function Vector(meta) {
    this.meta = meta;
    var b = meta.bounds; this.bounds = [[b[1], b[0]], [b[3], b[2]]];
    this.fields = meta.fields || [];
    this.urls = { tiles: meta.tiles, api: meta.api, ogc: meta.ogc };
    this._filter = null; this._handlers = { click: [] }; this._opts = {};
  }
  Vector.prototype.field = function (n) { for (var i = 0; i < this.fields.length; i++) if (this.fields[i].name === n) return this.fields[i]; return null; };
  Vector.prototype.on = function (ev, fn) { (this._handlers[ev] = this._handlers[ev] || []).push(fn); return this; };

  /* يبني دالّة التنسيق من خيارات التلوين */
  Vector.prototype._styler = function (o) {
    var self = this, gk = this.meta.geomKind, by = o.by, color = o.color || '#E07B39';
    var base = function (c) {
      return gk === 'point' ? { radius: o.radius || 4, weight: 1, color: '#fff', fill: true, fillColor: c, fillOpacity: o.opacity != null ? o.opacity : 0.9 }
        : gk === 'line' ? { weight: o.weight || 1.6, color: c, opacity: o.opacity != null ? o.opacity : 0.9 }
        : { weight: o.weight != null ? o.weight : 0.6, color: o.stroke || c, fill: true, fillColor: c, fillOpacity: o.opacity != null ? o.opacity : 0.45, opacity: 0.9 };
    };
    var colorOf = function () { return color; };
    this._legend = [{ color: color, label: o.label || this.meta.name || 'العناصر' }];
    if (by && by.field) {
      var f = this.field(by.field) || { name: by.field };
      var type = by.type || (f.kind === 'number' && !(f.values && f.values.length <= 12) ? 'graduated' : 'category');
      if (type === 'graduated') {
        var br = by.breaks || this._breaks && this._breaks[by.field] || [], cols = by.colors || SEQ;
        colorOf = function (p) { var x = +p[by.field]; if (p[by.field] == null || isNaN(x)) return OTHER; var k = 0; while (k < br.length && x >= br[k]) k++; return cols[Math.min(cols.length - 1, Math.round(k * (cols.length - 1) / Math.max(1, br.length)))]; };
        var lo = f.min, edges = [lo].concat(br).concat([f.max]);
        this._legend = edges.slice(0, -1).map(function (e, i) { return { color: cols[Math.min(cols.length - 1, Math.round(i * (cols.length - 1) / Math.max(1, br.length)))], label: fmtN(e) + ' – ' + fmtN(edges[i + 1]) }; });
      } else {
        var vals = by.values || (f.values || []).slice(0, 12).map(function (x) { return x.v; });
        var map = {}; vals.forEach(function (v, i) { map[String(v)] = (by.colors && (by.colors[v] || by.colors[i])) || PAL[i % PAL.length]; });
        colorOf = function (p) { var c = map[String(p[by.field])]; return c || OTHER; };
        this._legend = vals.map(function (v) { return { color: map[String(v)], label: v }; });
        if ((f.distinct || 0) > vals.length) this._legend.push({ color: OTHER, label: 'أخرى' });
      }
    }
    return function (props) {
      if (self._filter && !match(props, self._filter)) return [];
      return base(colorOf(props));
    };
  };
  Vector.prototype._popup = function (props, latlng, map) {
    var o = this._opts, keys = Object.keys(props).filter(function (k) { return k !== '_fid'; });
    if (typeof o.popup === 'function') { var h = o.popup(props); if (h) root.L.popup({ maxWidth: 360 }).setLatLng(latlng).setContent(h).openOn(map); return; }
    var title = props[o.titleField] || props.name || props.Name || props.NAME || props['الاسم'] || props['اسم'] || this.meta.name || '';
    var rows = keys.slice(0, 30).map(function (k) { var v = props[k]; return '<tr><th style="text-align:start;padding:2px 8px;color:#666;font-weight:500">' + esc(k) + '</th><td style="padding:2px 8px">' + esc(typeof v === 'number' ? fmtN(v) : v) + '</td></tr>'; }).join('');
    root.L.popup({ maxWidth: 360 }).setLatLng(latlng).setContent('<div dir="auto" style="font-size:13px">' + (title ? '<b style="display:block;margin-bottom:6px">' + esc(title) + '</b>' : '') + '<table style="border-collapse:collapse">' + rows + '</table></div>').openOn(map);
  };
  Vector.prototype.addTo = function (map, o) {
    var self = this; o = o || {};
    this._opts = o; this._map = map;
    if (o.filter) this._filter = o.filter;
    return vectorGrid().then(function () {
      var by = o.by;
      var f = by && by.field ? self.field(by.field) : null;
      var needBreaks = f && (by.type === 'graduated' || (!by.type && f.kind === 'number' && !(f.values && f.values.length <= 12))) && !by.breaks;
      return needBreaks ? self.stats({ field: by.field, breaks: (by.colors || SEQ).length, measure: 0 }).then(function (s) { self._breaks = self._breaks || {}; self._breaks[by.field] = s.breaks || []; }).catch(function () {}) : null;
    }).then(function () {
      var m = self.meta;
      var lyr = root.L.vectorGrid.protobuf(m.tiles, {
        rendererFactory: root.L.canvas.tile, interactive: o.interactive !== false,
        vectorTileLayerStyles: { data: self._styler(o) },
        maxNativeZoom: m.maxzoom, minZoom: 0, maxZoom: o.maxZoom || 22, bounds: root.L.latLngBounds(self.bounds).pad(0.05),
        getFeatureId: function (f) { return f.properties._fid; }, pane: o.pane || 'overlayPane', attribution: o.attribution || ''
      });
      lyr.on('click', function (e) {
        var p = (e.layer && e.layer.properties) || {};
        if (o.popup !== false) self._popup(p, e.latlng, map);
        self._handlers.click.forEach(function (fn) { try { fn(p, e.latlng, e); } catch (err) { console.error(err); } });
      });
      lyr.addTo(map);
      if (o.fit !== false) map.fitBounds(self.bounds, { padding: [20, 20] });
      self.layer = lyr;
      return lyr;
    });
  };
  /* فلترةٌ فوريّة على البلاطات (حقول البلاطات: meta.tileFields) */
  Vector.prototype.setFilter = function (filter) {
    this._filter = filter && filter.length ? filter : null;
    if (this.layer) this.layer.redraw();
    return this;
  };
  Vector.prototype.style = function (o) {
    var self = this; o = Object.assign({}, this._opts, o || {});
    if (!this._map) return Promise.resolve();
    if (this.layer) { this._map.removeLayer(this.layer); this.layer = null; }
    return this.addTo(this._map, Object.assign({ fit: false }, o)).then(function () { return self; });
  };
  Vector.prototype.legend = function (o) { return legendEl(this._legend || [], Object.assign({ title: this.meta.name }, o || {})); };
  Vector.prototype.query = function (o) {
    o = o || {};
    return getJSON(this.meta.api + '/features' + qs({ bbox: o.bbox, filter: o.filter, fields: o.fields, limit: o.limit, offset: o.offset, orderBy: o.orderBy, desc: o.desc ? 1 : null, geometry: o.geometry === false ? 0 : null, simplify: o.simplify }));
  };
  Vector.prototype.identify = function (latlng, o) {
    o = o || {};
    var lat = latlng.lat != null ? latlng.lat : latlng[0], lng = latlng.lng != null ? latlng.lng : latlng[1];
    return getJSON(this.meta.api + '/identify' + qs({ lat: lat, lng: lng, z: o.z != null ? o.z : (this._map ? this._map.getZoom() : null), tol: o.tol, limit: o.limit }));
  };
  Vector.prototype.stats = function (o) {
    o = o || {};
    return getJSON(this.meta.api + '/stats' + qs({ field: o.field, filter: o.filter, bbox: o.bbox, groupBy: o.groupBy, breaks: o.breaks, measure: o.measure }));
  };
  Vector.prototype.highlight = function (gj, o) {
    if (!this._map || !gj) return null;
    this.clearHighlight();
    this._hl = root.L.geoJSON(gj, { style: Object.assign({ color: '#111827', weight: 3, fillOpacity: 0.08, fillColor: '#FACC15' }, (o && o.style) || {}), pointToLayer: function (f, ll) { return root.L.circleMarker(ll, { radius: 8, color: '#111827', weight: 3, fillColor: '#FACC15', fillOpacity: 0.9 }); } }).addTo(this._map);
    if (o && o.fit) { try { this._map.fitBounds(this._hl.getBounds(), { maxZoom: 17, padding: [30, 30] }); } catch (e) { /* */ } }
    return this._hl;
  };
  Vector.prototype.clearHighlight = function () { if (this._hl && this._map) this._map.removeLayer(this._hl); this._hl = null; };

  /* ---------- الفتح ---------- */
  var STAGES = { download: 'جارٍ استلام الملفّ', read: 'جارٍ قراءة الطبقات', import: 'جارٍ الاستيراد إلى قاعدة البيانات المكانيّة', tiles: 'جارٍ تقطيع البلاطات للعرض السريع', stats: 'جارٍ حساب إحصاءات الحقول' };
  function open(src, o) {
    o = o || {};
    var slug = slugOf(src);
    if (!slug) return Promise.reject(new Error('مصدر بيانات غير معروف — استعمل معرّف بياناتٍ من مكتبة PalNovaa'));
    var url = (o.base || BASE) + slug + '/meta.json', t0 = Date.now(), timeout = o.timeout || 60 * 60 * 1000;
    say(o.status, 'جارٍ تحميل البيانات…', 'busy');
    var loop = function () {
      return fetch(url, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : { status: r.status === 404 ? 'waiting' : 'retry' }; })
        .catch(function () { return { status: 'retry' }; })
        .then(function (m) {
          if (m.status === 'ready') { say(o.status, ''); return new Vector(m); }
          if (m.status === 'error') { say(o.status, 'تعذّرت معالجة البيانات: ' + (m.error || ''), 'error'); throw new Error(m.error || 'vector error'); }
          if (Date.now() - t0 > timeout) { say(o.status, 'البيانات ما زالت قيد التجهيز — أعد التحميل بعد قليل.', 'error'); throw new Error('timeout'); }
          say(o.status, (STAGES[m.stage] || 'جارٍ تجهيز البيانات الضخمة') + '… (مرّةً واحدة)', 'busy');
          if (o.onStatus) o.onStatus(m.status, m.stage);
          return sleep(3000).then(loop);
        });
    };
    return loop();
  }

  root.PNVector = { version: '1.0', open: open, slugOf: slugOf, match: match, palette: PAL, _Vector: Vector };
})(typeof window !== 'undefined' ? window : this);
