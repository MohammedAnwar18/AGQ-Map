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
  Raster.prototype.render = function (g, values, o) {
    o = o || {};
    var w = g.width, h = g.height, cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var ctx = cv.getContext('2d'), img = ctx.createImageData(w, h), d = img.data;
    var i, x;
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
    return root.L ? root.L.imageOverlay(cv.toDataURL('image/png'), g.bounds, { opacity: o.opacity != null ? o.opacity : 0.85, interactive: false, className: 'pn-raster-analysis' }) : cv;
  };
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
      var st = statsOf(v, w, h, g.cellRow);
      var ramp = o.ramp || OP_RAMP[op] || self.meta.ramp || 'viridis';
      var range = o.range || (op === 'hillshade' ? [0, 255] : op === 'aspect' ? [0, 360] : op === 'ndvi' || op === 'index' ? [-0.2, 0.8] : [st.p2 != null ? st.p2 : st.min, st.p98 != null ? st.p98 : st.max]);
      var layer = st.count ? self.render(g, v, { ramp: ramp, range: range, classes: classes, opacity: o.opacity }) : null;
      return {
        op: op, values: v, grid: g, stats: st, classes: classes, range: range, ramp: ramp, layer: layer,
        addTo: function (map) { if (layer) layer.addTo(map); return layer; },
        legend: function (lo2) { return legendEl(stopsFor(ramp, range[0], range[1]), Object.assign({ classes: classes }, lo2 || {})); },
        valueAt: function (p) { p = ll(p); var bb = g.bbox3857, cc = Math.floor((mx(p.lng) - bb[0]) / ((bb[2] - bb[0]) / w)), rr = Math.floor((bb[3] - my(p.lat)) / ((bb[3] - bb[1]) / h)); return cc < 0 || rr < 0 || cc >= w || rr >= h ? null : (v[rr * w + cc] === v[rr * w + cc] ? v[rr * w + cc] : null); }
      };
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

  root.PNRaster = { version: '1.0', open: open, ramps: RAMPS, slugOf: slugOf, legend: legendEl, _Raster: Raster };
})(typeof window !== 'undefined' ? window : this);
