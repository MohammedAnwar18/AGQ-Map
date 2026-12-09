/* PN.parts — مكوّناتٌ سلوكيّة بلا شكل. كلُّ قاعدة CSS هنا داخل :where فيغلبها أيُّ تنسيقٍ يكتبه التطبيق. */
(function (W, D) {
  'use strict';
  if (W.PN && W.PN.parts) return;
  var css = D.createElement('style');
  css.textContent = ':where(.pnui-table){width:100%;border-collapse:collapse}:where(.pnui-table th,.pnui-table td){padding:.55em .75em;text-align:start;border-bottom:1px solid rgba(128,128,128,.2)}:where(.pnui-table th[data-k]){cursor:pointer;user-select:none;white-space:nowrap;position:sticky;top:0;background:inherit}:where(.pnui-table thead){background:Canvas}:where(.pnui-table .num){font-variant-numeric:tabular-nums}:where(.pnui-table tr.act){cursor:pointer}:where(.pnui-wrap){overflow:auto;max-width:100%}:where(.pnui-pager){display:flex;gap:.6em;align-items:center;justify-content:center;padding:.6em}:where(.pnui-empty){padding:2em;text-align:center;opacity:.7}:where([data-panel][hidden]){display:none!important}:where(dialog.pnui-modal){border:0;border-radius:12px;padding:0;max-width:min(92vw,720px);max-height:88vh}:where(dialog.pnui-modal::backdrop){background:rgba(0,0,0,.45)}@media(max-width:820px){:where(.pnui-drawer){position:fixed;inset-block:0;inset-inline-start:0;width:min(86vw,340px);z-index:2000;transform:translateX(110%);transition:transform .22s}:where([dir=ltr]) :where(.pnui-drawer){transform:translateX(-110%)}.pnui-drawer.open{transform:none}}';
  (D.head || D.documentElement).insertBefore(css, (D.head || D.documentElement).firstChild);
  var $ = function (x) { return typeof x === 'string' ? D.querySelector(x) : x; };
  var mk = function (t, c, x) { var e = D.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  var norm = function (s) { return String(s == null ? '' : s).toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي'); };
  var num = function (n) { var v = Number(n); return n == null || n === '' || isNaN(v) ? String(n == null ? '' : n) : v.toLocaleString('en', { maximumFractionDigits: 2 }); };
  var debounce = function (f, ms) { var t; return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { f.apply(s, a); }, ms || 200); }; };

  function table(el, rows, o) {
    el = $(el); o = o || {}; rows = rows || [];
    var cols = o.columns || Object.keys(rows[0] || {}).slice(0, 6).map(function (k) { return { key: k, label: k }; });
    var size = o.pageSize || 12, page = 0, sort = null, dir = 1, q = '', fn = null, api;
    var view = function () {
      var r = rows.filter(function (x) { return (!fn || fn(x)) && (!q || cols.some(function (c) { return norm(x[c.key]).indexOf(q) >= 0; })); });
      if (sort) r = r.slice().sort(function (a, b) { var x = a[sort], y = b[sort], nx = Number(x), ny = Number(y); if (x == null || x === '') return 1; if (y == null || y === '') return -1; return dir * (!isNaN(nx) && !isNaN(ny) ? nx - ny : String(x).localeCompare(String(y), 'ar')); });
      return r;
    };
    function draw() {
      var r = view(), pages = Math.max(1, Math.ceil(r.length / size)); page = Math.min(page, pages - 1); api.count = r.length;
      el.textContent = '';
      if (!r.length) { el.appendChild(mk('div', 'pnui-empty', o.empty || 'لا نتائج')); return; }
      var w = mk('div', 'pnui-wrap'), t = mk('table', 'pnui-table'), h = mk('tr'), th = mk('thead'), tb = mk('tbody');
      cols.forEach(function (c) { var x = mk('th', c.num ? 'num' : '', c.label + (sort === c.key ? (dir > 0 ? ' ▲' : ' ▼') : '')); x.setAttribute('data-k', c.key); x.tabIndex = 0; x.setAttribute('aria-sort', sort === c.key ? (dir > 0 ? 'ascending' : 'descending') : 'none'); var go = function () { if (sort === c.key) dir = -dir; else { sort = c.key; dir = 1; } draw(); }; x.onclick = go; x.onkeydown = function (e) { if (e.key === 'Enter') go(); }; h.appendChild(x); });
      th.appendChild(h); t.appendChild(th);
      r.slice(page * size, (page + 1) * size).forEach(function (x) {
        var tr = mk('tr', o.onRow ? 'act' : ''); if (o.onRow) { tr.tabIndex = 0; tr.onclick = function () { o.onRow(x); }; tr.onkeydown = function (e) { if (e.key === 'Enter') o.onRow(x); }; }
        cols.forEach(function (c) { var td = mk('td', c.num ? 'num' : ''), v = c.render ? c.render(x[c.key], x) : (c.num ? num(x[c.key]) : x[c.key]); if (v instanceof Node) td.appendChild(v); else td.textContent = v == null || v === '' ? '—' : v; tr.appendChild(td); });
        tb.appendChild(tr);
      });
      t.appendChild(tb); w.appendChild(t); el.appendChild(w);
      if (pages > 1) {
        var p = mk('div', 'pnui-pager'), b = function (txt, d) { var x = mk('button', '', txt); x.type = 'button'; x.disabled = page + d < 0 || page + d >= pages; x.onclick = function () { page += d; draw(); }; return x; };
        p.appendChild(b('السابق', -1)); p.appendChild(mk('span', '', 'صفحة ' + (page + 1) + ' من ' + pages)); p.appendChild(b('التالي', 1)); el.appendChild(p);
      }
    }
    var s = o.search && $(o.search); if (s) s.addEventListener('input', debounce(function () { q = norm(s.value.trim()); page = 0; draw(); }, 160));
    var xb = o.exportBtn && $(o.exportBtn); if (xb) xb.addEventListener('click', function () {
      // القيمةُ التي تبدأ برمز معادلةٍ تُنفَّذ في Excel ⇒ تُسبق بفاصلةٍ عليا
      var cell = function (v) { v = String(v == null ? '' : v); if (/^[=+@\t\r]|^-(?!\d)/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
      var csv = '﻿' + [cols.map(function (c) { return cell(c.label); }).join(',')].concat(view().map(function (x) { return cols.map(function (c) { return cell(x[c.key]); }).join(','); })).join('\r\n');
      var a = D.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = (o.fileName || 'بيانات') + '.csv'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    });
    api = { count: 0, set: function (r) { rows = r || []; page = 0; draw(); }, filter: function (f) { fn = f; page = 0; draw(); } };
    draw(); return api;
  }

  var cj = null;
  function lib() { return W.Chart ? Promise.resolve(W.Chart) : (cj = cj || new Promise(function (ok, no) { var s = D.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js'; s.onload = function () { ok(W.Chart); }; s.onerror = function () { cj = null; no(new Error('chart.js')); }; D.head.appendChild(s); })); }
  var PAL = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#b07aa1', '#76b7b2', '#edc948', '#9c755f', '#ff9da7', '#bab0ac'];
  function chart(cv, o) {
    cv = $(cv); o = o || {};
    return lib().then(function (C) {
      var st = getComputedStyle(cv.parentElement || D.body), ink = st.color || '#333', font = st.fontFamily, old = C.getChart && C.getChart(cv); if (old) old.destroy();
      var ring = o.type === 'doughnut' || o.type === 'pie', hb = o.type === 'hbar', line = o.type === 'line', many = ring || (o.colors && o.colors.length > 1), col = o.colors && o.colors.length ? o.colors : many ? PAL : [PAL[0]];
      var grid = { color: 'rgba(128,128,128,.16)', drawTicks: false }, none = { display: false }, tick = { color: ink, font: { family: font } }, val = { ticks: Object.assign({ callback: function (v) { return num(v); }, precision: 0, maxTicksLimit: 6 }, tick), grid: grid, border: none, beginAtZero: true }, cat = { ticks: Object.assign({ autoSkip: !hb }, tick), grid: none, border: none };
      if (hb) { cat.position = 'right'; val.reverse = true; }
      return new C(cv, { type: ring ? 'doughnut' : line ? 'line' : 'bar',
        data: { labels: o.labels || [], datasets: [{ label: o.label || '', data: o.data || [], backgroundColor: line ? 'transparent' : (o.labels || []).map(function (_, i) { return many ? col[i % col.length] : col[0]; }), borderColor: line ? col[0] : ring ? (st.backgroundColor && st.backgroundColor !== 'rgba(0, 0, 0, 0)' ? st.backgroundColor : '#fff') : undefined, borderWidth: line ? 2.5 : ring ? 2 : 0, borderRadius: line || ring ? 0 : 4, maxBarThickness: 34, tension: .3, pointRadius: line ? 3 : 0 }] },
        options: { responsive: true, maintainAspectRatio: false, indexAxis: hb ? 'y' : 'x', cutout: ring ? '64%' : undefined, animation: { duration: 350 },
          onClick: o.onPick ? function (e, a) { if (a[0]) o.onPick((o.labels || [])[a[0].index], a[0].index); } : undefined,
          plugins: { legend: { display: ring, position: 'bottom', rtl: true, labels: { color: ink, font: { family: font }, usePointStyle: true } }, tooltip: { rtl: true, textDirection: 'rtl', titleFont: { family: font }, bodyFont: { family: font }, callbacks: { label: function (c) { return ' ' + num(c.raw) + (o.unit ? ' ' + o.unit : ''); } } } },
          scales: ring ? {} : hb ? { x: val, y: cat } : { y: val, x: cat } } });
    });
  }
  function modal(el) {
    el = $(el); var dlg = el.tagName === 'DIALOG' ? el : null;
    if (!dlg) { dlg = mk('dialog'); el.parentNode.insertBefore(dlg, el); el.hidden = false; dlg.appendChild(el); }
    dlg.classList.add('pnui-modal'); dlg.addEventListener('click', function (e) { if (e.target === dlg || (e.target.closest && e.target.closest('[data-close]'))) dlg.close(); });
    return { open: function () { if (!dlg.open) dlg.showModal(); }, close: function () { if (dlg.open) dlg.close(); }, el: dlg };
  }
  function tabs(root) {
    root = $(root); var bs = [].slice.call(root.querySelectorAll('[data-tab]')), ps = [].slice.call(root.querySelectorAll('[data-panel]'));
    function show(id) { bs.forEach(function (b) { var on = b.getAttribute('data-tab') === id; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); }); ps.forEach(function (p) { p.hidden = p.getAttribute('data-panel') !== id; }); W.dispatchEvent(new Event('resize')); }
    bs.forEach(function (b) { b.setAttribute('role', 'tab'); b.addEventListener('click', function () { show(b.getAttribute('data-tab')); }); });
    if (bs[0]) show((bs.filter(function (b) { return b.classList.contains('active'); })[0] || bs[0]).getAttribute('data-tab'));
    return { show: show };
  }
  function drawer(el, btn) {
    el = $(el); btn = $(btn); el.classList.add('pnui-drawer');
    var set = function (v) { el.classList.toggle('open', v); if (btn) btn.setAttribute('aria-expanded', v); };
    if (btn) btn.addEventListener('click', function (e) { e.stopPropagation(); set(!el.classList.contains('open')); });
    D.addEventListener('click', function (e) { if (!el.contains(e.target)) set(false); }); D.addEventListener('keydown', function (e) { if (e.key === 'Escape') set(false); });
    return { open: function () { set(true); }, close: function () { set(false); } };
  }
  W.PN = W.PN || {}; W.PN.parts = { table: table, chart: chart, modal: modal, tabs: tabs, drawer: drawer, num: num, debounce: debounce };
})(window, document);
