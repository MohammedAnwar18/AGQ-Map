/* PalNovaa Raster 1.0 — عرضٌ وتحليلٌ سلسٌ لصور GeoTIFF من مكتبة PalNovaa
   ---------------------------------------------------------------------------
   كلُّ صورةٍ تُرفع تُعالَج مرّةً على الخادم إلى:
     • بلاطات ملوّنة جاهزة  → العرض فوريّ (L.tileLayer) بلا أيّ حسابٍ في المتصفّح
     • COG (بلاطات + نسخ مصغّرة) → القراءة والتحليل بدقّة الشاشة فقط، لا الشبكة كاملة

   الاستعمال:
     const r = await PNRaster.open(SLUG_OR_URL, { status: '#s' });
     r.addTo(map);                                 // يعرض ويكبّر على النطاق
     const v = await r.valueAt(e.latlng);          // [قيمة لكلّ نطاق] أو null
     const a = await r.analyze('slope');           // slope|aspect|hillshade|ndvi|index|classify|threshold|band
     a.addTo(map); a.stats; a.legend();            // طبقةٌ + إحصاءات + أسطورة
     await r.stats(); await r.profile(latlngs); await r.zonal(geojson);

   أسطحٌ تحليليّة حقيقيّة من بيانات متّجهة (1.1) — بديلُ «الهيتماب» البصريّ:
     const s = await PNRaster.surface(points, { method: 'idw', field: 'ph', cellSize: 100 });  // idw|kde|distance|count|nearest
     s.addTo(map); s.legend(); s.inspect(map); s.stats; s.toGeoTIFF('ph');
     const c = s.classify(5, { method: 'quantile' });            // أصنافٌ + مساحة كلّ صنف (c.classes)
     PNRaster.calc([a, b], (x, y) => x - y);  PNRaster.overlay([{ r: a, weight: 2 }, { r: d, invert: true }]);
   =========================================================================== */
(function (root) {
  'use strict';
  var BASE = 'https://data.palnovaa.com/rasters/';
  var GEOTIFF_URL = 'https://cdn.jsdelivr.net/npm/geotiff@2.1.3/dist-browser/geotiff.js';
  var R = 6378137, D2R = Math.PI / 180;
  var BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

  var RAMPS = {
    terrain: ['#1a6648', '#4f9a5a', '#a8c47a', '#e8d68c', '#c99a62', '#9a6a48', '#f4f1ec'],
    viridis: ['#440154', '#414487', '#2a788e', '#22a884', '#7ad151', '#fde725'],
    magma: ['#000004', '#3b0f70', '#8c2981', '#de4968', '#fe9f6d', '#fcfdbf'],
    ndvi: ['#a50026', '#f46d43', '#fee08b', '#d9ef8b', '#66bd63', '#006837'],
    slope: ['#1a9850', '#91cf60', '#fee08b', '#fc8d59', '#d73027', '#7f0000'],
    aspect: ['#e41a1c', '#ff7f00', '#ffff33', '#4daf4a', '#377eb8', '#984ea3', '#e41a1c'],
    gray: ['#000000', '#ffffff'],
    blues: ['#f7fbff', '#c6dbef', '#6baed6', '#2171b5', '#08306b'],
    heat: ['#ffffb2', '#fecc5c', '#fd8d3c', '#f03b20', '#bd0026'],
  };
  var OP_RAMP = { slope: 'slope', aspect: 'aspect', hillshade: 'gray', ndvi: 'ndvi', index: 'ndvi' };

  /* ---------- أدوات ---------- */
  var mx = function (lng) { return R * lng * D2R; };
  var my = function (lat) { return R * Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2)); };
  var ilat = function (y) { return (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) / D2R; };
  var ilng = function (x) { return x / R / D2R; };
  var ll = function (p) { return Array.isArray(p) ? { lat: p[0], lng: p[1] } : { lat: p.lat, lng: p.lng != null ? p.lng : p.lon }; };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  function el(x) { return typeof x === 'string' ? document.querySelector(x) : x; }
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
    var m = /\/rasters\/([a-z0-9]{5,12})\//i.exec(src) || /\/data\/([a-z0-9]{5,12})\.tiff?(\?|$)/i.exec(src);
    return m ? m[1] : null;
  }
  var gtP = null;
  function geotiff() {
    if (root.GeoTIFF && root.GeoTIFF.fromUrl) return Promise.resolve(root.GeoTIFF);
    if (gtP) return gtP;
    gtP = new Promise(function (res, rej) {
      var s = document.createElement('script'); s.src = GEOTIFF_URL; s.async = true;
      s.onload = function () { root.GeoTIFF ? res(root.GeoTIFF) : rej(new Error('geotiff')); };
      s.onerror = function () { gtP = null; rej(new Error('تعذّر تحميل قارئ GeoTIFF')); };
      document.head.appendChild(s);
    });
    return gtP;
  }
  function lut(ramp) {
    var stops = (Array.isArray(ramp) ? ramp : RAMPS[ramp] || RAMPS.viridis).map(function (h) {
      return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    });
    var out = new Uint8ClampedArray(256 * 3);
    for (var i = 0; i < 256; i++) {
      var t = (i / 255) * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(t)), f = t - k;
      for (var c = 0; c < 3; c++) out[i * 3 + c] = stops[k][c] + (stops[k + 1][c] - stops[k][c]) * f;
    }
    return out;
  }
  function statsOf(v, w, h, cellRow, bins) {
    var n = 0, sum = 0, sq = 0, mn = Infinity, mxv = -Infinity, area = 0, i, x;
    for (var r = 0; r < h; r++) {
      var ca = cellRow ? cellRow[r] * cellRow[r] : 0;
      for (var c = 0; c < w; c++) {
        x = v[r * w + c]; if (x !== x) continue;
        n++; sum += x; sq += x * x; if (x < mn) mn = x; if (x > mxv) mxv = x; area += ca;
      }
    }
    if (!n) return { count: 0, min: null, max: null, mean: null, std: null, area_km2: 0, histogram: [] };
    var mean = sum / n, B = bins || 12, hist = [], step = (mxv - mn) / B || 1;
    for (i = 0; i < B; i++) hist.push({ from: mn + step * i, to: mn + step * (i + 1), count: 0 });
    for (i = 0; i < v.length; i++) { x = v[i]; if (x === x) hist[Math.min(B - 1, Math.floor((x - mn) / step))].count++; }
    // مئينات تقريبيّة من المدرّج (للتلوين المتين)
    var p = function (q) { var acc = 0; for (var j = 0; j < B; j++) { acc += hist[j].count; if (acc / n >= q) return hist[j].from + step / 2; } return mxv; };
    return { count: n, min: mn, max: mxv, mean: mean, std: Math.sqrt(Math.max(0, sq / n - mean * mean)), p2: p(0.02), p98: p(0.98), area_km2: area / 1e6, histogram: hist };
  }
  function legendEl(stops, o) {
    o = o || {};
    var d = document.createElement('div');
    d.className = 'pn-card pn-raster-legend';
    d.style.cssText = 'padding:10px 12px;min-width:180px;font-size:12px;line-height:1.4';
    var fmt = o.format || function (x) { return Math.abs(x) >= 100 ? Math.round(x).toLocaleString('ar') : (+x.toFixed(2)).toLocaleString('ar'); };
    var html = o.title ? '<b style="display:block;margin-bottom:6px">' + o.title + '</b>' : '';
    if (o.classes) {
      html += o.classes.map(function (c) { return '<div style="display:flex;gap:8px;align-items:center;margin:2px 0"><i style="width:14px;height:14px;border-radius:3px;background:' + c.color + '"></i><span>' + c.label + '</span></div>'; }).join('');
    } else {
      html += '<div style="height:10px;border-radius:5px;background:linear-gradient(to left,' + stops.map(function (s) { return s.c; }).join(',') + ')"></div>'
        + '<div style="display:flex;justify-content:space-between;margin-top:4px;direction:rtl"><span>' + fmt(stops[0].v) + '</span><span>' + fmt(stops[stops.length - 1].v) + '</span></div>';
      if (o.unit) html += '<small style="opacity:.7">' + o.unit + '</small>';
    }
    d.innerHTML = html;
    return d;
  }
  function stopsFor(ramp, lo, hi) {
    var cols = Array.isArray(ramp) ? ramp : RAMPS[ramp] || RAMPS.viridis;
    return cols.map(function (c, i) { return { v: lo + ((hi - lo) * i) / (cols.length - 1), c: c }; });
  }

  /* ---------- الصورة ---------- */
  function Raster(meta) {
    this.meta = meta;
    var b = meta.bounds; // [w,s,e,n]
    this.bounds = [[b[1], b[0]], [b[3], b[2]]];
    this.bands = meta.bands || [];
  }
  Raster.prototype.layer = function (o) {
    o = o || {};
    if (!root.L) throw new Error('PNRaster.layer يحتاج Leaflet');
    var m = this.meta;
    return root.L.tileLayer(m.tiles, {
      bounds: root.L.latLngBounds(this.bounds),
      minNativeZoom: m.minzoom, maxNativeZoom: m.maxzoom, minZoom: 0, maxZoom: o.maxZoom || 22,
      opacity: o.opacity != null ? o.opacity : 0.9, keepBuffer: 4, updateWhenZooming: false,
      errorTileUrl: BLANK, className: 'pn-raster', pane: o.pane || 'tilePane', zIndex: o.zIndex || 50, // فوق الخريطة الأساس وتحت طبقات التحليل والمتّجهات
      attribution: o.attribution || ''
    });
  };
  Raster.prototype.addTo = function (map, o) {
    o = o || {};
    var lyr = this.layer(o).addTo(map);
    if (o.fit !== false) map.fitBounds(this.bounds, { padding: [20, 20] });
    this._layer = lyr;
    return lyr;
  };
  Raster.prototype.legend = function (o) {
    o = o || {};
    if (this.meta.legend) return legendEl(this.meta.legend.map(function (s) { return { v: s.v, c: s.c }; }), o);
    return null;
  };
  Raster.prototype._tiff = function () {
    var self = this;
    if (!this._tp) {
      this._tp = geotiff().then(function (G) {
        try { self._pool = G.Pool ? new G.Pool() : null; } catch (e) { self._pool = null; }
        return G.fromUrl(self.meta.cog, { allowFullFile: false });
      });
      this._tp.catch(function () { self._tp = null; });
    }
    return this._tp;
  };
  Raster.prototype._rr = function (target, opts) {
    var self = this;
    var go = function (pool) { var o = {}; for (var k in opts) o[k] = opts[k]; if (pool) o.pool = pool; return target.readRasters(o); };
    return go(self._pool).catch(function (e) { if (!self._pool) throw e; self._pool = null; return go(null); });
  };
  /* يحوّل نطاقاتٍ مقروءة إلى Float32 مع NaN مكان «لا بيانات» */
  Raster.prototype._clean = function (arrs) {
    var m = this.meta, nd = m.nodata, alpha = m.alphaBand ? arrs[m.alphaBand - 1] : null;
    var ndNum = nd === 'nan' || nd == null ? null : +nd;
    var out = [];
    for (var b = 0; b < arrs.length; b++) {
      if (m.alphaBand && b === m.alphaBand - 1) continue;
      var a = arrs[b], f = new Float32Array(a.length);
      for (var i = 0; i < a.length; i++) {
        var x = a[i];
        f[i] = (alpha && alpha[i] === 0) || (ndNum !== null && x === ndNum) ? NaN : x;
      }
      out.push(f);
    }
    return out;
  };
  Raster.prototype.valueAt = function (p) {
    var self = this, m = this.meta; p = ll(p);
    var x = mx(p.lng), y = my(p.lat), bb = m.bbox3857;
    if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) return Promise.resolve(null);
    var c = Math.min(m.width - 1, Math.floor((x - bb[0]) / m.resolution));
    var r = Math.min(m.height - 1, Math.floor((bb[3] - y) / m.resolution));
    return this._tiff().then(function (t) { return t.getImage(0); }).then(function (img) {
      return self._rr(img, { window: [c, r, c + 1, r + 1] });
    }).then(function (arrs) {
      var v = self._clean(arrs).map(function (a) { return a[0]; });
      return v.every(function (x) { return x !== x; }) ? null : v;
    });
  };
  /* قراءةٌ بدقّة الشاشة (تختار النسخة المصغّرة المناسبة تلقائيّاً) */
  Raster.prototype.read = function (o) {
    o = o || {};
    var self = this, m = this.meta, bb = m.bbox3857.slice();
    if (o.bounds) {
      var b = o.bounds.getSouthWest ? [[o.bounds.getSouth(), o.bounds.getWest()], [o.bounds.getNorth(), o.bounds.getEast()]] : o.bounds;
      bb = [Math.max(bb[0], mx(b[0][1])), Math.max(bb[1], my(b[0][0])), Math.min(bb[2], mx(b[1][1])), Math.min(bb[3], my(b[1][0]))];
      if (bb[2] <= bb[0] || bb[3] <= bb[1]) return Promise.reject(new Error('النطاق خارج الصورة'));
    }
    var max = o.maxSize || 1024;
    var nw = (bb[2] - bb[0]) / m.resolution, nh = (bb[3] - bb[1]) / m.resolution;
    var s = Math.min(1, max / Math.max(nw, nh));
    var w = Math.max(2, Math.round(nw * s)), h = Math.max(2, Math.round(nh * s));
    return this._tiff().then(function (t) {
      return self._rr(t, { bbox: bb, width: w, height: h, resampleMethod: o.resample || 'bilinear', fillValue: NaN });
    }).then(function (arrs) {
      var bands = self._clean(Array.prototype.slice.call(arrs));
      var cell = (bb[2] - bb[0]) / w, cellRow = new Float32Array(h);
      for (var r = 0; r < h; r++) cellRow[r] = cell * Math.cos(ilat(bb[3] - (r + 0.5) * ((bb[3] - bb[1]) / h)) * D2R);
      return { bands: bands, width: w, height: h, bbox3857: bb, cell: cell, cellRow: cellRow,
        bounds: [[ilat(bb[1]), ilng(bb[0])], [ilat(bb[3]), ilng(bb[2])]] };
    });
  };
  /* يرسم شبكةً على صورة → طبقة Leaflet */
  Raster.prototype.render = function (g, values, o) { return renderGrid(g, values, o); };
  /* التحليل: يعيد { values, grid, stats, layer, addTo(map), legend() } */
  Raster.prototype.analyze = function (op, o) {
    o = o || {};
    var self = this;
    return this.read({ maxSize: o.maxSize || 1024, bounds: o.bounds }).then(function (g) {
      var w = g.width, h = g.height, N = w * h, v = new Float32Array(N).fill(NaN), b1 = g.bands[(o.band || 1) - 1] || g.bands[0];
      var r, c, i, classes = null;
      var nb = function (a, rr, cc) { rr = rr < 0 ? 0 : rr >= h ? h - 1 : rr; cc = cc < 0 ? 0 : cc >= w ? w - 1 : cc; return a[rr * w + cc]; };
      if (op === 'slope' || op === 'aspect' || op === 'hillshade') {
        var z = o.zFactor || 1, az = (360 - (o.azimuth != null ? o.azimuth : 315) + 90) * D2R, alt = (o.altitude != null ? o.altitude : 45) * D2R;
        for (r = 0; r < h; r++) {
          var cs = g.cellRow[r] || g.cell;
          for (c = 0; c < w; c++) {
            i = r * w + c; if (b1[i] !== b1[i]) continue;
            var a = nb(b1, r - 1, c - 1), bq = nb(b1, r - 1, c), cq = nb(b1, r - 1, c + 1), dq = nb(b1, r, c - 1), f = nb(b1, r, c + 1), gq = nb(b1, r + 1, c - 1), hq = nb(b1, r + 1, c), iq = nb(b1, r + 1, c + 1);
            if (a !== a || cq !== cq || gq !== gq || iq !== iq || bq !== bq || dq !== dq || f !== f || hq !== hq) continue;
            var dzdx = ((cq + 2 * f + iq) - (a + 2 * dq + gq)) / (8 * cs) * z;
            var dzdy = ((gq + 2 * hq + iq) - (a + 2 * bq + cq)) / (8 * cs) * z;
            var sl = Math.atan(Math.sqrt(dzdx * dzdx + dzdy * dzdy));
            if (op === 'slope') v[i] = sl / D2R;
            else {
              var asp = Math.atan2(dzdy, -dzdx);
              if (op === 'aspect') { var deg = 90 - asp / D2R; v[i] = (deg % 360 + 360) % 360; }
              else v[i] = Math.max(0, 255 * (Math.sin(alt) * Math.cos(sl) + Math.cos(alt) * Math.sin(sl) * Math.cos(az - asp)));
            }
          }
        }
      } else if (op === 'ndvi' || op === 'index') {
        var nir = g.bands[(o.nir || o.a || 4) - 1], red = g.bands[(o.red || o.b || 3) - 1];
        if (!nir || !red) throw new Error('الصورة لا تحوي النطاقين المطلوبين (nir/red)');
        for (i = 0; i < N; i++) { var s = nir[i] + red[i]; if (s === s && s !== 0) v[i] = (nir[i] - red[i]) / s; }
      } else if (op === 'classify') {
        var br = o.breaks || [], cl = o.colors || [];
        classes = (o.labels || br.concat([null]).map(function (_, k) { return k < br.length ? (k ? br[k - 1] + '–' : '< ') + br[k] : '≥ ' + br[br.length - 1]; }))
          .map(function (lb, k) { return { label: lb, color: cl[k] || RAMPS.viridis[Math.min(5, k)], count: 0, area_km2: 0 }; });
        for (r = 0; r < h; r++) for (c = 0; c < w; c++) {
          i = r * w + c; var x = b1[i]; if (x !== x) continue;
          var k = 0; while (k < br.length && x >= br[k]) k++;
          v[i] = k; classes[k].count++; classes[k].area_km2 += (g.cellRow[r] * g.cellRow[r]) / 1e6;
        }
      } else if (op === 'threshold') {
        var lo = o.min != null ? o.min : -Infinity, hi = o.max != null ? o.max : Infinity;
        classes = [{ label: o.label || 'ضمن النطاق', color: o.color || '#E07B39', count: 0, area_km2: 0 }];
        for (r = 0; r < h; r++) for (c = 0; c < w; c++) { i = r * w + c; var y = b1[i]; if (y === y && y >= lo && y <= hi) { v[i] = 0; classes[0].count++; classes[0].area_km2 += (g.cellRow[r] * g.cellRow[r]) / 1e6; } }
      } else { // band
        v = b1;
      }
      var ramp = o.ramp || OP_RAMP[op] || self.meta.ramp || 'viridis';
      var range = o.range || (op === 'hillshade' ? [0, 255] : op === 'aspect' ? [0, 360] : op === 'ndvi' || op === 'index' ? [-0.2, 0.8] : null);
      return makeResult(g, v, { op: op, ramp: ramp, range: range, classes: classes, opacity: o.opacity, smooth: o.smooth,
        title: o.title, unit: o.unit || (op === 'slope' || op === 'aspect' ? 'درجة' : '') });
    });
  };
  Raster.prototype.stats = function (o) {
    o = o || {};
    return this.read({ maxSize: o.maxSize || 1024, bounds: o.bounds }).then(function (g) {
      return statsOf(g.bands[(o.band || 1) - 1], g.width, g.height, g.cellRow, o.bins);
    });
  };
  /* مقطعٌ طوليّ على خطّ: [{d (م), v, lat, lng}] */
  Raster.prototype.profile = function (line, o) {
    o = o || {};
    var pts = (line.type === 'Feature' ? line.geometry.coordinates : line.type === 'LineString' ? line.coordinates : null);
    pts = pts ? pts.map(function (p) { return { lat: p[1], lng: p[0] }; }) : line.map(ll);
    var la = pts.map(function (p) { return p.lat; }), ln = pts.map(function (p) { return p.lng; });
    var pad = 0.002, b = [[Math.min.apply(0, la) - pad, Math.min.apply(0, ln) - pad], [Math.max.apply(0, la) + pad, Math.max.apply(0, ln) + pad]];
    var n = o.samples || 200;
    return this.read({ bounds: b, maxSize: o.maxSize || 1024 }).then(function (g) {
      var a = g.bands[(o.band || 1) - 1], bb = g.bbox3857, w = g.width, h = g.height;
      var hav = function (p, q) { var dl = (q.lat - p.lat) * D2R, dn = (q.lng - p.lng) * D2R, s = Math.sin(dl / 2) * Math.sin(dl / 2) + Math.cos(p.lat * D2R) * Math.cos(q.lat * D2R) * Math.sin(dn / 2) * Math.sin(dn / 2); return 2 * R * Math.asin(Math.sqrt(s)); };
      var seg = [0]; for (var i = 1; i < pts.length; i++) seg.push(seg[i - 1] + hav(pts[i - 1], pts[i]));
      var total = seg[seg.length - 1], out = [];
      for (var k = 0; k <= n; k++) {
        var d = (total * k) / n, j = 1; while (j < seg.length - 1 && seg[j] < d) j++;
        var t = seg[j] - seg[j - 1] ? (d - seg[j - 1]) / (seg[j] - seg[j - 1]) : 0;
        var p = { lat: pts[j - 1].lat + (pts[j].lat - pts[j - 1].lat) * t, lng: pts[j - 1].lng + (pts[j].lng - pts[j - 1].lng) * t };
        var fx = (mx(p.lng) - bb[0]) / ((bb[2] - bb[0]) / w) - 0.5, fy = (bb[3] - my(p.lat)) / ((bb[3] - bb[1]) / h) - 0.5;
        var x0 = Math.max(0, Math.min(w - 2, Math.floor(fx))), y0 = Math.max(0, Math.min(h - 2, Math.floor(fy))), ax = fx - x0, ay = fy - y0;
        var q = function (yy, xx) { return a[yy * w + xx]; };
        var v = q(y0, x0) * (1 - ax) * (1 - ay) + q(y0, x0 + 1) * ax * (1 - ay) + q(y0 + 1, x0) * (1 - ax) * ay + q(y0 + 1, x0 + 1) * ax * ay;
        out.push({ d: d, v: v === v ? v : null, lat: p.lat, lng: p.lng });
      }
      return out;
    });
  };
  /* إحصاءاتُ منطقة (مضلّع/مضلّعات GeoJSON) */
  Raster.prototype.zonal = function (gj, o) {
    o = o || {};
    var polys = [];
    var add = function (g) {
      if (!g) return;
      if (g.type === 'FeatureCollection') g.features.forEach(function (f) { add(f.geometry); });
      else if (g.type === 'Feature') add(g.geometry);
      else if (g.type === 'Polygon') polys.push(g.coordinates);
      else if (g.type === 'MultiPolygon') g.coordinates.forEach(function (p) { polys.push(p); });
    };
    add(gj);
    if (!polys.length) return Promise.reject(new Error('يلزم مضلّع GeoJSON'));
    var W = 180, S = 90, E = -180, Nn = -90;
    polys.forEach(function (p) { p[0].forEach(function (c) { W = Math.min(W, c[0]); E = Math.max(E, c[0]); S = Math.min(S, c[1]); Nn = Math.max(Nn, c[1]); }); });
    var inRing = function (x, y, ring) { var ins = false; for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) { var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins; };
    var inPoly = function (x, y) { for (var k = 0; k < polys.length; k++) { var p = polys[k]; if (inRing(x, y, p[0])) { var hole = false; for (var hh = 1; hh < p.length; hh++) if (inRing(x, y, p[hh])) { hole = true; break; } if (!hole) return true; } } return false; };
    return this.read({ bounds: [[S, W], [Nn, E]], maxSize: o.maxSize || 1024 }).then(function (g) {
      var a = g.bands[(o.band || 1) - 1], w = g.width, h = g.height, bb = g.bbox3857, m = new Float32Array(w * h).fill(NaN);
      for (var r = 0; r < h; r++) {
        var lat = ilat(bb[3] - (r + 0.5) * ((bb[3] - bb[1]) / h));
        for (var c = 0; c < w; c++) { var lng = ilng(bb[0] + (c + 0.5) * ((bb[2] - bb[0]) / w)); if (inPoly(lng, lat)) m[r * w + c] = a[r * w + c]; }
      }
      return statsOf(m, w, h, g.cellRow, o.bins);
    });
  };

  /* =====================================================================
     مُصيِّرٌ نقطيّ حقيقيّ (Raster Renderer) — لا «هيتماب» بصريّ
     ---------------------------------------------------------------------
     كلُّ نتيجة شبكةُ خلايا في EPSG:3857 لكلّ خليّةٍ قيمةٌ فعليّة: تُرسم بكسلاً
     بكسلاً بتدرّجٍ أو أصناف، تُستعلَم بالنقر، تُصنَّف بمساحة كلّ صنف، وتُصدَّر
     GeoTIFF يفتح في QGIS/ArcGIS. الحسابُ الثقيل في Web Worker فلا تتجمّد الصفحة.
     ===================================================================== */
  RAMPS.density = ['#fff5eb', '#fdd0a2', '#fd8d3c', '#e6550d', '#a63603', '#5a1a02'];
  RAMPS.distance = ['#0b3d6b', '#2171b5', '#6baed6', '#c6dbef', '#f7fbff'];
  RAMPS.suitability = ['#b2182b', '#ef8a62', '#fddbc7', '#d1e5f0', '#67a9cf', '#1a9850'];
  RAMPS.rdylgn = ['#d73027', '#fc8d59', '#fee08b', '#d9ef8b', '#91cf60', '#1a9850'];
  var DEF_RAMP = { idw: 'viridis', nearest: 'viridis', kde: 'density', count: 'density', distance: 'distance', overlay: 'suitability' };
  var DEF_UNIT = { kde: 'لكلّ كم²', count: 'عدد/خليّة', distance: 'م' };

  var cssDone = false;
  function ensureCss() {
    if (cssDone || typeof document === 'undefined') return; cssDone = true;
    var s = document.createElement('style');
    s.textContent = '.pn-raster-crisp{image-rendering:pixelated;image-rendering:crisp-edges}';
    document.head.appendChild(s);
  }
  var fmtNum = function (x) { return x == null || x !== x ? '—' : Math.abs(x) >= 100 ? Math.round(x).toLocaleString('ar') : (+(+x).toFixed(2)).toLocaleString('ar'); };
  var hex = function (rgb) { return '#' + rgb.map(function (c) { return ('0' + Math.round(c).toString(16)).slice(-2); }).join(''); };
  function palette(ramp, n) {
    var L8 = lut(ramp), out = [];
    for (var i = 0; i < n; i++) { var j = Math.round((n === 1 ? 1 : i / (n - 1)) * 255) * 3; out.push(hex([L8[j], L8[j + 1], L8[j + 2]])); }
    return out;
  }
  function toBounds(b) { // ← [[s,w],[n,e]] من LatLngBounds أو [w,s,e,n] أو [[s,w],[n,e]]
    if (!b) return null;
    if (b.getSouthWest) return [[b.getSouth(), b.getWest()], [b.getNorth(), b.getEast()]];
    if (b.length === 4 && typeof b[0] === 'number') return [[b[1], b[0]], [b[3], b[2]]];
    return b;
  }

  /* شبكةٌ فارغة على نطاق: الخليّة بالأمتار (cellSize) أو أكبر بُعدٍ بالخلايا (maxSize، افتراضيّاً 400) */
  function makeGrid(bounds, o) {
    o = o || {};
    var b = toBounds(bounds);
    var bb = [mx(b[0][1]), my(b[0][0]), mx(b[1][1]), my(b[1][0])];
    var k = Math.cos(((b[0][0] + b[1][0]) / 2) * D2R) || 1;
    var cell = o.cellSize ? o.cellSize / k : Math.max(bb[2] - bb[0], bb[3] - bb[1]) / (o.maxSize || 400);
    var w = Math.max(2, Math.ceil((bb[2] - bb[0]) / cell)), h = Math.max(2, Math.ceil((bb[3] - bb[1]) / cell));
    var cap = o.maxCells || 1500000;   // سقفٌ يحمي المتصفّح من خليّةٍ صغيرةٍ على نطاقٍ واسع
    if (w * h > cap) { cell *= Math.sqrt((w * h) / cap); w = Math.ceil((bb[2] - bb[0]) / cell); h = Math.ceil((bb[3] - bb[1]) / cell); }
    bb[2] = bb[0] + w * cell; bb[1] = bb[3] - h * cell;
    var cellRow = new Float32Array(h);
    for (var r = 0; r < h; r++) cellRow[r] = cell * Math.cos(ilat(bb[3] - (r + 0.5) * cell) * D2R);
    return { width: w, height: h, bbox3857: bb, cell: cell, cellRow: cellRow, bands: [], k: k,
      cellMeters: cell * k, bounds: [[ilat(bb[1]), ilng(bb[0])], [ilat(bb[3]), ilng(bb[2])]] };
  }

  /* المدخلات: GeoJSON (FeatureCollection/Feature/هندسة) أو مصفوفة [{lat,lng,value}] / [lat,lng,v] */
  function pointsOf(input, field) {
    var xs = [], hasVal = !field ? false : true;
    var push = function (lng, lat, v) { if (isFinite(lng) && isFinite(lat)) xs.push(mx(lng), my(lat), v); };
    var val = function (props) { if (!field) return 1; var x = props ? props[field] : null; return x === null || x === '' || x === undefined ? NaN : +x; };
    var ctr = function (cs) { var a = 0, b = 0, n = 0; (function walk(c) { if (typeof c[0] === 'number') { a += c[0]; b += c[1]; n++; } else c.forEach(walk); })(cs); return n ? [a / n, b / n] : null; };
    var walk = function (g, props) {
      if (!g) return;
      if (g.type === 'FeatureCollection') return g.features.forEach(function (f) { walk(f.geometry, f.properties); });
      if (g.type === 'Feature') return walk(g.geometry, g.properties);
      if (g.type === 'Point') return push(g.coordinates[0], g.coordinates[1], val(props));
      if (g.type === 'MultiPoint') return g.coordinates.forEach(function (c) { push(c[0], c[1], val(props)); });
      if (g.coordinates) { var c0 = ctr(g.coordinates); if (c0) push(c0[0], c0[1], val(props)); }   // خطوط/مضلّعات → مركزٌ تقريبيّ
    };
    if (Array.isArray(input)) input.forEach(function (p) {
      if (Array.isArray(p)) { if (p.length > 2) hasVal = true; push(p[1], p[0], p.length > 2 ? +p[2] : 1); }
      else if (p && p.type) walk(p);
      else if (p) { var q = ll(p), v = field ? +p[field] : p.value != null ? +p.value : 1; if (field || p.value != null) hasVal = true; push(q.lng, q.lat, v); }
    }); else walk(input);
    var clean = [];
    for (var i = 0; i < xs.length; i += 3) if (xs[i + 2] === xs[i + 2]) clean.push(xs[i], xs[i + 1], xs[i + 2]);
    return { xyz: new Float64Array(clean), n: clean.length / 3, hasVal: hasVal };
  }
  function shapesOf(input) {
    var pts = [], segs = [], polys = [];
    var P = function (c) { return [mx(c[0]), my(c[1])]; };
    var line = function (cs) {
      if (cs.length === 1) { var q = P(cs[0]); pts.push(q[0], q[1]); }
      for (var i = 1; i < cs.length; i++) { var a = P(cs[i - 1]), b = P(cs[i]); segs.push(a[0], a[1], b[0], b[1]); }
    };
    var walk = function (g) {
      if (!g) return;
      switch (g.type) {
        case 'FeatureCollection': g.features.forEach(function (f) { walk(f.geometry); }); break;
        case 'Feature': walk(g.geometry); break;
        case 'GeometryCollection': g.geometries.forEach(walk); break;
        case 'Point': var p = P(g.coordinates); pts.push(p[0], p[1]); break;
        case 'MultiPoint': g.coordinates.forEach(function (c) { var q = P(c); pts.push(q[0], q[1]); }); break;
        case 'LineString': line(g.coordinates); break;
        case 'MultiLineString': g.coordinates.forEach(line); break;
        case 'Polygon': g.coordinates.forEach(line); polys.push(g.coordinates.map(function (rg) { return rg.map(P); })); break;
        case 'MultiPolygon': g.coordinates.forEach(function (pg) { pg.forEach(line); polys.push(pg.map(function (rg) { return rg.map(P); })); }); break;
      }
    };
    if (Array.isArray(input)) input.forEach(function (p) { if (p && p.type) walk(p); else if (Array.isArray(p)) pts.push(mx(p[1]), my(p[0])); else if (p) { var q = ll(p); pts.push(mx(q.lng), my(q.lat)); } });
    else walk(input);
    return { pts: new Float64Array(pts), segs: new Float64Array(segs), polys: polys };
  }

  /* نواةُ الحساب — دالّةٌ مكتفيةٌ بذاتها (بلا إغلاقات خارجيّة) لأنّها تُنسخ نصّاً إلى Web Worker */
  function COMPUTE(j) {
    var w = j.w, h = j.h, bb = j.bb, cell = j.cell, N = w * h, K = j.k || 1;
    var out = new Float32Array(N), i, r, c, x, y, t;
    var cx = function (cc) { return bb[0] + (cc + 0.5) * cell; };
    var cy = function (rr) { return bb[3] - (rr + 0.5) * cell; };
    function fill(polys, arr, val) {   // تعبئةُ مضلّعاتٍ بمسح الأسطر (فردي/زوجي — يحترم الثقوب)
      for (var p = 0; p < polys.length; p++) {
        var rings = polys[p], ymin = Infinity, ymax = -Infinity, a, b;
        for (a = 0; a < rings.length; a++) for (b = 0; b < rings[a].length; b++) { var yy = rings[a][b][1]; if (yy < ymin) ymin = yy; if (yy > ymax) ymax = yy; }
        var r0 = Math.max(0, Math.floor((bb[3] - ymax) / cell)), r1 = Math.min(h - 1, Math.ceil((bb[3] - ymin) / cell));
        for (var rr = r0; rr <= r1; rr++) {
          var yc = cy(rr), xs = [];
          for (a = 0; a < rings.length; a++) {
            var ring = rings[a];
            for (var q = 0, z = ring.length - 1; q < ring.length; z = q++) {
              var y1 = ring[z][1], y2 = ring[q][1];
              if ((y1 > yc) !== (y2 > yc)) xs.push(ring[z][0] + ((yc - y1) * (ring[q][0] - ring[z][0])) / (y2 - y1));
            }
          }
          xs.sort(function (m, n) { return m - n; });
          for (var s = 0; s + 1 < xs.length; s += 2) {
            var c0 = Math.max(0, Math.ceil((xs[s] - bb[0]) / cell - 0.5)), c1 = Math.min(w - 1, Math.floor((xs[s + 1] - bb[0]) / cell - 0.5));
            for (var cc = c0; cc <= c1; cc++) arr[rr * w + cc] = val;
          }
        }
      }
    }
    var P = j.xyz, np = P ? P.length / 3 : 0;
    if (j.method === 'idw' || j.method === 'nearest') {
      // IDW: أوزانٌ 1/d^p. نقاطٌ كثيرة → أقرب k نقطة عبر فهرسٍ شبكيّ (لا مرورَ على كلّ النقاط لكلّ خليّة)
      var pw = j.power || 2, maxD = j.maxDist ? j.maxDist / K : Infinity, maxD2 = maxD * maxD, kn = j.neighbors || 12;
      var global = np <= (j.globalMax || 300);
      var B = Math.max(cell * 2, Math.sqrt(((bb[2] - bb[0]) * (bb[3] - bb[1])) / Math.max(1, np)) * 2);
      var bw = Math.max(1, Math.ceil((bb[2] - bb[0]) / B)), bh = Math.max(1, Math.ceil((bb[3] - bb[1]) / B)), buckets = [];
      if (!global) for (i = 0; i < np; i++) {
        var bx = Math.min(bw - 1, Math.max(0, Math.floor((P[i * 3] - bb[0]) / B))), by = Math.min(bh - 1, Math.max(0, Math.floor((bb[3] - P[i * 3 + 1]) / B)));
        (buckets[by * bw + bx] || (buckets[by * bw + bx] = [])).push(i);
      }
      var ds = new Float64Array(np), vs = new Float64Array(np), got = [];
      for (r = 0; r < h; r++) {
        y = cy(r);
        for (c = 0; c < w; c++) {
          x = cx(c);
          var m = 0, idx = r * w + c;
          if (global) {
            for (t = 0; t < np; t++) { var dx = P[t * 3] - x, dy = P[t * 3 + 1] - y, d2 = dx * dx + dy * dy; if (d2 <= maxD2) { ds[m] = d2; vs[m] = P[t * 3 + 2]; m++; } }
          } else {
            var bx0 = Math.floor((x - bb[0]) / B), by0 = Math.floor((bb[3] - y) / B), ring = 0, extra = -1; got.length = 0;
            for (;;) {
              for (var yy2 = by0 - ring; yy2 <= by0 + ring; yy2++) for (var xx2 = bx0 - ring; xx2 <= bx0 + ring; xx2++) {
                if (Math.max(Math.abs(yy2 - by0), Math.abs(xx2 - bx0)) !== ring || yy2 < 0 || xx2 < 0 || yy2 >= bh || xx2 >= bw) continue;
                var bk = buckets[yy2 * bw + xx2]; if (bk) for (var q2 = 0; q2 < bk.length; q2++) got.push(bk[q2]);
              }
              if (extra === 0) break;
              if (extra > 0) extra--;
              else if (got.length >= kn) extra = 1;   // حلقةٌ إضافيّة: أقربُ نقطةٍ قد تقع في الحلقة التالية
              ring++;
              if (ring > bw + bh || (ring - 1) * B > maxD) break;
            }
            for (t = 0; t < got.length; t++) { var pi = got[t], ex = P[pi * 3] - x, ey = P[pi * 3 + 1] - y, e2 = ex * ex + ey * ey; if (e2 <= maxD2) { ds[m] = e2; vs[m] = P[pi * 3 + 2]; m++; } }
            if (m > kn) {   // اختيارٌ جزئيّ لأقرب k
              for (var a1 = 0; a1 < kn; a1++) { var bi = a1; for (var a2 = a1 + 1; a2 < m; a2++) if (ds[a2] < ds[bi]) bi = a2; var td = ds[a1]; ds[a1] = ds[bi]; ds[bi] = td; var tv = vs[a1]; vs[a1] = vs[bi]; vs[bi] = tv; }
              m = kn;
            }
          }
          if (!m) { out[idx] = NaN; continue; }
          if (j.method === 'nearest') { var nb2 = 0; for (t = 1; t < m; t++) if (ds[t] < ds[nb2]) nb2 = t; out[idx] = vs[nb2]; continue; }
          var num = 0, den = 0, hit = -1;
          for (t = 0; t < m; t++) { if (ds[t] < 1e-9) { hit = t; break; } var wt = 1 / Math.pow(ds[t], pw / 2); num += wt * vs[t]; den += wt; }
          out[idx] = hit >= 0 ? vs[hit] : num / den;
        }
      }
    } else if (j.method === 'kde' || j.method === 'count') {
      if (j.method === 'count') {
        for (i = 0; i < np; i++) { c = Math.floor((P[i * 3] - bb[0]) / cell); r = Math.floor((bb[3] - P[i * 3 + 1]) / cell); if (c >= 0 && r >= 0 && c < w && r < h) out[r * w + c] += P[i * 3 + 2]; }
      } else {
        // كثافة النواة الرباعيّة (Quartic/Biweight) كما في ArcGIS Kernel Density: القيمة لكلّ كم²
        var R3 = j.radius / K, R2 = R3 * R3, rc = Math.ceil(R3 / cell), norm = 1 / ((j.radius * j.radius) / 1e6);
        for (i = 0; i < np; i++) {
          var px = P[i * 3], py = P[i * 3 + 1], pv = P[i * 3 + 2], ci = Math.floor((px - bb[0]) / cell), ri = Math.floor((bb[3] - py) / cell);
          for (r = Math.max(0, ri - rc); r <= Math.min(h - 1, ri + rc); r++) {
            y = cy(r);
            for (c = Math.max(0, ci - rc); c <= Math.min(w - 1, ci + rc); c++) {
              x = cx(c); var kx = x - px, ky = y - py, u = (kx * kx + ky * ky) / R2;
              if (u < 1) { var kq = 1 - u; out[r * w + c] += pv * (3 / Math.PI) * kq * kq * norm; }
            }
          }
        }
      }
    } else if (j.method === 'distance') {
      // مسافةٌ إقليديّة دقيقة: بذورٌ من العناصر ثمّ تحويل مسافةٍ إقليديّ (Felzenszwalb) — O(خلايا)، مهما كثرت العناصر
      var INF = 1e20, f = new Float64Array(N);
      for (i = 0; i < N; i++) f[i] = INF;
      var seed = function (sx, sy) { var c2 = Math.floor((sx - bb[0]) / cell), r2 = Math.floor((bb[3] - sy) / cell); if (c2 >= 0 && r2 >= 0 && c2 < w && r2 < h) f[r2 * w + c2] = 0; };
      var Q = j.pts || [];
      for (i = 0; i < Q.length; i += 2) seed(Q[i], Q[i + 1]);
      var S = j.segs || [];
      for (i = 0; i < S.length; i += 4) {
        var x1 = S[i], y1b = S[i + 1], x2 = S[i + 2], y2b = S[i + 3], L = Math.sqrt((x2 - x1) * (x2 - x1) + (y2b - y1b) * (y2b - y1b)), st = Math.max(1, Math.ceil(L / (cell * 0.5)));
        for (t = 0; t <= st; t++) seed(x1 + ((x2 - x1) * t) / st, y1b + ((y2b - y1b) * t) / st);
      }
      if (j.polys && j.polys.length) fill(j.polys, f, 0);   // داخل المضلّع = 0
      var n = Math.max(w, h), fv = new Float64Array(n), dd = new Float64Array(n), vv = new Int32Array(n), zz = new Float64Array(n + 1);
      var edt = function (len) {
        var k = 0, q, s; vv[0] = 0; zz[0] = -INF; zz[1] = INF;
        for (q = 1; q < len; q++) {
          s = ((fv[q] + q * q) - (fv[vv[k]] + vv[k] * vv[k])) / (2 * q - 2 * vv[k]);
          while (s <= zz[k]) { k--; s = ((fv[q] + q * q) - (fv[vv[k]] + vv[k] * vv[k])) / (2 * q - 2 * vv[k]); }
          k++; vv[k] = q; zz[k] = s; zz[k + 1] = INF;
        }
        k = 0;
        for (q = 0; q < len; q++) { while (zz[k + 1] < q) k++; dd[q] = (q - vv[k]) * (q - vv[k]) + fv[vv[k]]; }
      };
      for (c = 0; c < w; c++) { for (r = 0; r < h; r++) fv[r] = f[r * w + c]; edt(h); for (r = 0; r < h; r++) f[r * w + c] = dd[r]; }
      for (r = 0; r < h; r++) { for (c = 0; c < w; c++) fv[c] = f[r * w + c]; edt(w); for (c = 0; c < w; c++) f[r * w + c] = dd[c]; }
      for (i = 0; i < N; i++) out[i] = f[i] >= INF / 2 ? NaN : Math.sqrt(f[i]) * cell * K;
      if (j.maxDist) for (i = 0; i < N; i++) if (out[i] > j.maxDist) out[i] = NaN;
    }
    if (j.mask && j.mask.length) { var mk = new Uint8Array(N); fill(j.mask, mk, 1); for (i = 0; i < N; i++) if (!mk[i]) out[i] = NaN; }
    if (j.zeroNoData) for (i = 0; i < N; i++) if (out[i] === 0) out[i] = NaN;
    return out;
  }
  function runJob(job) {
    return new Promise(function (res) {
      var local = function () { setTimeout(function () { res(COMPUTE(job)); }, 0); };
      var url = null, wk = null, done = false;
      var finish = function (ok, data) {
        if (done) return; done = true;
        try { if (wk) wk.terminate(); if (url) URL.revokeObjectURL(url); } catch (e) { /* */ }
        if (ok) res(data); else local();
      };
      try {
        if (typeof Worker === 'undefined' || typeof Blob === 'undefined') return local();
        var src = 'var COMPUTE=' + COMPUTE.toString() + ';onmessage=function(e){var o=COMPUTE(e.data);postMessage(o,[o.buffer]);};';
        url = URL.createObjectURL(new Blob([src], { type: 'application/javascript' }));
        wk = new Worker(url);
        wk.onmessage = function (e) { finish(true, e.data); };
        wk.onerror = function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); finish(false); };   // بيئةٌ تمنع العامل → حسابٌ محلّيّ
        wk.postMessage(job);
      } catch (e) { finish(false); }
    });
  }

  function renderGrid(g, values, o) {
    o = o || {}; ensureCss();
    var w = g.width, h = g.height, cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var ctx = cv.getContext('2d'), img = ctx.createImageData(w, h), d = img.data, i, x;
    if (o.classes) {
      var cols = o.classes.map(function (c) { var hx = c.color; return [parseInt(hx.slice(1, 3), 16), parseInt(hx.slice(3, 5), 16), parseInt(hx.slice(5, 7), 16)]; });
      for (i = 0; i < values.length; i++) { x = values[i]; if (x !== x || !cols[x]) continue; d[i * 4] = cols[x][0]; d[i * 4 + 1] = cols[x][1]; d[i * 4 + 2] = cols[x][2]; d[i * 4 + 3] = 255; }
    } else {
      var L8 = lut(o.ramp || 'viridis'), lo = o.range[0], hi = o.range[1], k = 255 / ((hi - lo) || 1);
      for (i = 0; i < values.length; i++) {
        x = values[i]; if (x !== x) continue;
        var j = Math.max(0, Math.min(255, Math.round((x - lo) * k))) * 3;
        d[i * 4] = L8[j]; d[i * 4 + 1] = L8[j + 1]; d[i * 4 + 2] = L8[j + 2]; d[i * 4 + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    if (!root.L) return cv;
    return root.L.imageOverlay(cv.toDataURL('image/png'), g.bounds, {
      opacity: o.opacity != null ? o.opacity : 0.85, interactive: false, pane: o.pane,
      className: 'pn-raster-analysis' + (o.smooth ? '' : ' pn-raster-crisp')   // حوافُّ خلايا حادّة كما في برامج GIS
    });
  }

  /* GeoTIFF حقيقيّ: Float32، EPSG:3857، بلا ضغط، NoData = nan — يفتح في QGIS/ArcGIS مباشرةً */
  function geotiffBlob(g, v) {
    var w = g.width, h = g.height, bb = g.bbox3857, cx = (bb[2] - bb[0]) / w, cy = (bb[3] - bb[1]) / h;
    var ents = [[256, 4, 1, w], [257, 4, 1, h], [258, 3, 1, 32], [259, 3, 1, 1], [262, 3, 1, 1], [273, 4, 1, 'IMG'], [277, 3, 1, 1],
      [278, 4, 1, h], [279, 4, 1, w * h * 4], [284, 3, 1, 1], [339, 3, 1, 3], [33550, 12, 3, 'PS'], [33922, 12, 6, 'TP'], [34735, 3, 16, 'GK'], [42113, 2, 4, 'ND']];
    var ifdEnd = 8 + 2 + ents.length * 12 + 4, ps = Math.ceil(ifdEnd / 8) * 8, tp = ps + 24, gk = tp + 48, im = Math.ceil((gk + 32) / 8) * 8;
    var buf = new ArrayBuffer(im + w * h * 4), dv = new DataView(buf), p = 8;
    dv.setUint8(0, 73); dv.setUint8(1, 73); dv.setUint16(2, 42, true); dv.setUint32(4, 8, true);
    dv.setUint16(p, ents.length, true); p += 2;
    ents.forEach(function (e) {
      dv.setUint16(p, e[0], true); dv.setUint16(p + 2, e[1], true); dv.setUint32(p + 4, e[2], true);
      var val = e[3];
      if (val === 'IMG') dv.setUint32(p + 8, im, true);
      else if (val === 'PS') dv.setUint32(p + 8, ps, true);
      else if (val === 'TP') dv.setUint32(p + 8, tp, true);
      else if (val === 'GK') dv.setUint32(p + 8, gk, true);
      else if (val === 'ND') { dv.setUint8(p + 8, 110); dv.setUint8(p + 9, 97); dv.setUint8(p + 10, 110); dv.setUint8(p + 11, 0); }
      else if (e[1] === 3) dv.setUint16(p + 8, val, true);
      else dv.setUint32(p + 8, val, true);
      p += 12;
    });
    dv.setUint32(p, 0, true);
    [cx, cy, 0].forEach(function (x, i) { dv.setFloat64(ps + i * 8, x, true); });
    [0, 0, 0, bb[0], bb[3], 0].forEach(function (x, i) { dv.setFloat64(tp + i * 8, x, true); });
    [1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, 3857].forEach(function (x, i) { dv.setUint16(gk + i * 2, x, true); });
    new Float32Array(buf, im, w * h).set(v);
    return new Blob([buf], { type: 'image/tiff' });
  }

  function breaksOf(st, v, n, method) {
    var lo = st.min, hi = st.max, out = [], i;
    if (lo == null) return out;
    if (method === 'quantile') {
      var step = Math.max(1, Math.floor(v.length / 60000)), s = [];
      for (i = 0; i < v.length; i += step) if (v[i] === v[i]) s.push(v[i]);
      s.sort(function (a, b) { return a - b; });
      for (i = 1; i < n; i++) out.push(s[Math.min(s.length - 1, Math.floor((s.length * i) / n))]);
      return out.filter(function (x, k) { return k === 0 || x > out[k - 1]; });
    }
    for (i = 1; i < n; i++) out.push(lo + ((hi - lo) * i) / n);
    return out;
  }

  /* النتيجة الموحّدة لكلّ تحليل: سطحٌ من نقاط، تحليلُ DEM، جبرٌ نقطيّ، تراكبٌ موزون */
  function makeResult(g, v, o) {
    o = o || {};
    var w = g.width, h = g.height, N = w * h;
    var st = statsOf(v, w, h, g.cellRow);
    var classes = o.classes || null;
    var res = {
      op: o.op || 'band', values: v, grid: g, stats: st, classes: classes, ramp: o.ramp || 'viridis',
      range: o.range || [st.p2 != null ? st.p2 : st.min, st.p98 != null ? st.p98 : st.max],
      title: o.title || '', unit: o.unit || '', cellSize: g.cellMeters || (g.cellRow ? g.cellRow[Math.floor(h / 2)] : null),
      opacity: o.opacity != null ? o.opacity : 0.85, smooth: !!o.smooth, layer: null, _map: null
    };
    if (res.range[0] == null) res.range = [0, 1];
    if (res.range[0] === res.range[1]) res.range = [res.range[0] - 0.5, res.range[1] + 0.5];
    var draw = function () { res.layer = st.count ? renderGrid(g, v, { ramp: res.ramp, range: res.range, classes: res.classes, opacity: res.opacity, smooth: res.smooth, pane: o.pane }) : null; };
    draw();
    res.addTo = function (map) { res._map = map; if (res.layer) res.layer.addTo(map); return res.layer; };
    res.remove = function () { if (res.layer && res._map) res._map.removeLayer(res.layer); res._map = null; return res; };
    res.setOpacity = function (op) { res.opacity = op; if (res.layer && res.layer.setOpacity) res.layer.setOpacity(op); return res; };
    /* إعادة التلوين دون إعادة الحساب: {ramp, range, opacity, smooth} */
    res.setStyle = function (s) {
      s = s || {}; var map = res._map;
      if (s.ramp) res.ramp = s.ramp; if (s.range) res.range = s.range; if (s.opacity != null) res.opacity = s.opacity; if (s.smooth != null) res.smooth = !!s.smooth;
      if (res.layer && map) map.removeLayer(res.layer);
      draw(); if (map && res.layer) res.layer.addTo(map);
      return res;
    };
    res.valueAt = function (p) {
      p = ll(p); var bb = g.bbox3857;
      var cc = Math.floor((mx(p.lng) - bb[0]) / ((bb[2] - bb[0]) / w)), rr = Math.floor((bb[3] - my(p.lat)) / ((bb[3] - bb[1]) / h));
      if (cc < 0 || rr < 0 || cc >= w || rr >= h) return null;
      var x = v[rr * w + cc]; return x === x ? x : null;
    };
    res.format = function (x) { if (x == null) return '—'; if (res.classes) return res.classes[x] ? res.classes[x].label : '—'; return fmtNum(x) + (res.unit ? ' ' + res.unit : ''); };
    /* إعادة تصنيف: breaks = [حدود] أو عدد أصناف؛ {method:'equal'|'quantile', colors, labels, title} → نتيجةٌ بأصنافٍ ومساحاتها */
    res.classify = function (br, co) {
      co = co || {};
      if (typeof br === 'number') br = breaksOf(st, v, br, co.method || 'equal');
      br = (br || []).slice().sort(function (a, b) { return a - b; });
      var cols = co.colors || palette(res.ramp, br.length + 1);
      var labels = co.labels || br.concat([null]).map(function (_, k) {
        return k === 0 ? 'أقلّ من ' + fmtNum(br[0]) : k === br.length ? fmtNum(br[k - 1]) + ' فأكثر' : fmtNum(br[k - 1]) + ' – ' + fmtNum(br[k]);
      });
      var cls = labels.map(function (lb, k) { return { label: lb, color: cols[k] || cols[cols.length - 1], count: 0, area_km2: 0, pct: 0 }; });
      var out = new Float32Array(N).fill(NaN), tot = 0;
      for (var r = 0; r < h; r++) for (var c = 0; c < w; c++) {
        var i = r * w + c, x = v[i]; if (x !== x) continue;
        var k = 0; while (k < br.length && x >= br[k]) k++;
        out[i] = k; cls[k].count++; cls[k].area_km2 += (g.cellRow[r] * g.cellRow[r]) / 1e6; tot++;
      }
      cls.forEach(function (c) { c.pct = tot ? (100 * c.count) / tot : 0; });
      return makeResult(g, out, { op: 'classify', classes: cls, title: co.title || res.title, unit: res.unit, opacity: res.opacity, smooth: res.smooth });
    };
    res.legend = function (lo) {
      lo = lo || {};
      var cl = res.classes && lo.area !== false ? res.classes.map(function (c) { return { color: c.color, label: c.label + (c.area_km2 ? ' <small style="opacity:.7">(' + fmtNum(c.area_km2) + ' كم²)</small>' : '') }; }) : res.classes;
      return legendEl(stopsFor(res.ramp, res.range[0], res.range[1]), Object.assign({ classes: cl, title: res.title, unit: res.unit }, lo));
    };
    /* استعلامٌ بالنقر: قيمةُ الخليّة الفعليّة في نافذة. تعيد دالّةً لإيقافه */
    res.inspect = function (map, io) {
      io = io || {};
      var fn = function (e) {
        var x = res.valueAt(e.latlng);
        if (io.onValue) io.onValue(x, e.latlng);
        if (x == null || io.popup === false || !root.L) return;
        root.L.popup({ closeButton: false, className: 'pn-raster-pop' }).setLatLng(e.latlng)
          .setContent('<b>' + (io.title || res.title || 'القيمة') + '</b><br>' + (io.format ? io.format(x) : res.format(x))).openOn(map);
      };
      map.on('click', fn);
      return function () { map.off('click', fn); };
    };
    res.toGeoTIFF = function (name) {
      var b = geotiffBlob(g, v);
      if (name !== false && typeof document !== 'undefined') {
        var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = (name || res.title || 'raster').replace(/[\\/:*?"<>|]+/g, '_') + '.tif';
        document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      }
      return b;
    };
    return res;
  }

  /* سطحٌ تحليليّ من بيانات متّجهة:
       PNRaster.surface(geojson|points, {method:'idw'|'kde'|'distance'|'count'|'nearest', field, cellSize(م)|maxSize,
                       bounds, mask, power, neighbors, maxDist(م), radius(م), ramp, range, title, unit, status}) */
  function surface(input, o) {
    o = o || {};
    var method = o.method || (o.field ? 'idw' : 'kde');
    if (!/^(idw|kde|distance|count|nearest)$/.test(method)) return Promise.reject(new Error('طريقة غير معروفة: ' + method));
    var job = { method: method, power: o.power, neighbors: o.neighbors, maxDist: o.maxDist, zeroNoData: method === 'kde' || method === 'count' ? o.zeroNoData !== false : false };
    var ext = [Infinity, Infinity, -Infinity, -Infinity], grow = function (x, y) { if (x < ext[0]) ext[0] = x; if (y < ext[1]) ext[1] = y; if (x > ext[2]) ext[2] = x; if (y > ext[3]) ext[3] = y; };
    var i, n = 0;
    if (method === 'distance') {
      var sh = shapesOf(input);
      for (i = 0; i < sh.pts.length; i += 2) grow(sh.pts[i], sh.pts[i + 1]);
      for (i = 0; i < sh.segs.length; i += 2) grow(sh.segs[i], sh.segs[i + 1]);
      if (!sh.pts.length && !sh.segs.length) return Promise.reject(new Error('لا عناصر لحساب المسافة'));
      job.pts = sh.pts; job.segs = sh.segs; job.polys = sh.polys;
    } else {
      var pp = pointsOf(input, o.field);
      if (!pp.n) return Promise.reject(new Error(o.field ? 'لا نقاط بقيمٍ رقميّة في الحقل «' + o.field + '»' : 'لا نقاط صالحة'));
      if ((method === 'idw' || method === 'nearest') && !pp.hasVal) return Promise.reject(new Error('الاستيفاء يحتاج حقلاً رقميّاً: {field:"اسم الحقل"}'));
      job.xyz = pp.xyz; n = pp.n;
      for (i = 0; i < pp.xyz.length; i += 3) grow(pp.xyz[i], pp.xyz[i + 1]);
    }
    var midLat = ilat((ext[1] + ext[3]) / 2), K = Math.cos(midLat * D2R) || 1;
    if (method === 'kde' && !o.radius) {   // نصف قطرٍ تلقائيّ (قاعدة Silverman المكانيّة المعتمدة في ArcGIS)
      var mxx = 0, myy = 0, sd = 0; for (i = 0; i < job.xyz.length; i += 3) { mxx += job.xyz[i]; myy += job.xyz[i + 1]; } mxx /= n; myy /= n;
      for (i = 0; i < job.xyz.length; i += 3) sd += Math.pow(job.xyz[i] - mxx, 2) + Math.pow(job.xyz[i + 1] - myy, 2);
      sd = Math.sqrt(sd / Math.max(1, n)) * K;
      o.radius = Math.max(50, 0.9 * sd * Math.pow(n, -0.2));
    }
    job.radius = o.radius;
    var span = Math.max(ext[2] - ext[0], ext[3] - ext[1]) || 1000 / K;
    var pad = method === 'kde' ? Math.max(span * 0.05, o.radius / K) : span * (o.pad != null ? o.pad : method === 'distance' ? 0.15 : 0.06);
    var bounds = o.bounds ? toBounds(o.bounds) : [[ilat(ext[1] - pad), ilng(ext[0] - pad)], [ilat(ext[3] + pad), ilng(ext[2] + pad)]];
    var g = o.grid || makeGrid(bounds, { cellSize: o.cellSize, maxSize: o.maxSize || 400, maxCells: o.maxCells });
    job.w = g.width; job.h = g.height; job.bb = g.bbox3857; job.cell = g.cell; job.k = g.k || K;
    if (o.mask) job.mask = shapesOf(o.mask).polys;
    say(o.status, 'جارٍ حساب السطح النقطيّ…', 'busy');
    return runJob(job).then(function (v) {
      say(o.status, '');
      return makeResult(g, v, { op: method, ramp: o.ramp || DEF_RAMP[method], range: o.range, opacity: o.opacity, smooth: o.smooth,
        title: o.title || '', unit: o.unit != null ? o.unit : DEF_UNIT[method] || '' });
    });
  }

  /* إعادة أخذ عيّنةٍ (أقرب خليّة) لمواءمة شبكتين مختلفتين */
  function resample(src, g) {
    var s = src.grid, sb = s.bbox3857, sw = s.width, shh = s.height, sx = (sb[2] - sb[0]) / sw, sy = (sb[3] - sb[1]) / shh;
    var bb = g.bbox3857, w = g.width, h = g.height, cx = (bb[2] - bb[0]) / w, cy = (bb[3] - bb[1]) / h, out = new Float32Array(w * h).fill(NaN);
    for (var r = 0; r < h; r++) {
      var rr = Math.floor((sb[3] - (bb[3] - (r + 0.5) * cy)) / sy); if (rr < 0 || rr >= shh) continue;
      for (var c = 0; c < w; c++) { var cc = Math.floor((bb[0] + (c + 0.5) * cx - sb[0]) / sx); if (cc >= 0 && cc < sw) out[r * w + c] = src.values[rr * sw + cc]; }
    }
    return out;
  }
  /* جبرٌ نقطيّ: PNRaster.calc([a,b,…], (x,y,…)=>…, {title,unit,ramp}) — تُواءَم الشبكات على شبكة الأولى */
  function calc(inputs, fn, o) {
    o = o || {};
    if (!inputs || !inputs.length) throw new Error('calc يحتاج نتيجةً واحدةً على الأقلّ');
    var base = o.grid || inputs[0].grid, N = base.width * base.height;
    var arrs = inputs.map(function (r) { return r.grid === base ? r.values : resample(r, base); });
    var out = new Float32Array(N), args = new Array(arrs.length);
    for (var i = 0; i < N; i++) {
      var bad = false;
      for (var k = 0; k < arrs.length; k++) { args[k] = arrs[k][i]; if (args[k] !== args[k]) { bad = true; break; } }
      var y = bad ? NaN : +fn.apply(null, args);
      out[i] = isFinite(y) ? y : NaN;
    }
    return makeResult(base, out, { op: 'calc', ramp: o.ramp || 'viridis', range: o.range, title: o.title, unit: o.unit, opacity: o.opacity, smooth: o.smooth });
  }
  /* تراكبٌ موزون (ملاءمة 0–100): [{r: نتيجة, weight, invert:true إن كان الأقلّ أفضل, range:[lo,hi]}] */
  function overlay(items, o) {
    o = o || {};
    var tot = items.reduce(function (a, it) { return a + (it.weight != null ? it.weight : 1); }, 0) || 1;
    var ins = items.map(function (it) { return it.r || it.raster || it; });
    var rg = items.map(function (it, k) { var st = ins[k].stats; return it.range || [st.p2 != null ? st.p2 : st.min, st.p98 != null ? st.p98 : st.max]; });
    return calc(ins, function () {
      var s = 0;
      for (var k = 0; k < items.length; k++) {
        var t = (arguments[k] - rg[k][0]) / ((rg[k][1] - rg[k][0]) || 1);
        t = t < 0 ? 0 : t > 1 ? 1 : t; if (items[k].invert) t = 1 - t;
        s += t * (items[k].weight != null ? items[k].weight : 1);
      }
      return (100 * s) / tot;
    }, { ramp: o.ramp || 'suitability', range: o.range || [0, 100], title: o.title || 'درجة الملاءمة', unit: o.unit || '%', opacity: o.opacity, grid: o.grid });
  }

  /* ---------- الفتح ---------- */
  function open(src, o) {
    o = o || {};
    var slug = slugOf(src);
    if (!slug) return Promise.reject(new Error('مصدر راستر غير معروف — استعمل رابط/معرّف صورةٍ من مكتبة PalNovaa'));
    var url = (o.base || BASE) + slug + '/meta.json', t0 = Date.now(), timeout = o.timeout || 15 * 60 * 1000;
    say(o.status, 'جارٍ تحميل الصورة…', 'busy');
    var loop = function () {
      return fetch(url, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : { status: r.status === 404 ? 'waiting' : 'retry' }; })
        .catch(function () { return { status: 'retry' }; })
        .then(function (m) {
          if (m.status === 'ready') { say(o.status, ''); return new Raster(m); }
          if (m.status === 'error') { say(o.status, 'تعذّرت معالجة الصورة: ' + (m.error || ''), 'error'); throw new Error(m.error || 'raster error'); }
          if (Date.now() - t0 > timeout) { say(o.status, 'الصورة ما زالت قيد التجهيز — أعد التحميل بعد قليل.', 'error'); throw new Error('timeout'); }
          say(o.status, 'جارٍ تجهيز الصورة للعرض السريع (مرّةً واحدة)…', 'busy');
          if (o.onStatus) o.onStatus(m.status);
          return sleep(3000).then(loop);
        });
    };
    return loop();
  }

  root.PNRaster = { version: '1.1', open: open, surface: surface, calc: calc, overlay: overlay, grid: makeGrid,
    ramps: RAMPS, palette: palette, slugOf: slugOf, legend: legendEl, _Raster: Raster, _compute: COMPUTE, _geotiff: geotiffBlob };
})(typeof window !== 'undefined' ? window : this);
