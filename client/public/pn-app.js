/*! pn-app v1 — https://palnovaa.com/pn-app.js (بعد pn-auth.js)
 *  يحوّل تطبيق المحرّك إلى موقعٍ كامل: صفحاتٌ بمساراتٍ حقيقيّة، حساباتٌ، لوحةُ إدارة، قاعدةُ بياناتٍ بصلاحيّات،
 *  رفعُ صور، نماذجُ جاهزة، وملاحةٌ على الشوارع. يقرأ وصف التطبيق من <script type="application/json" id="pn-app">.
 *
 *  PN.page('/services/:id', { title, auth, role, render(el, { params, query, user }) {…} })   PN.start()
 *  PN.go('/path')   PN.db('orders').list/get/add/update/remove/count   PN.form(el, 'orders', {…})
 *  PN.settings()    PN.upload(file)   PN.nav.open({ to:{lat,lon,name} })   PN.pick()   PN.toast('…')   PN.confirm('…')
 */
(function (w) {
  'use strict';
  var D = w.document, PN = w.PN;
  if (!PN || !PN.auth || PN.page) return;
  var auth = PN.auth, PREVIEW = auth.preview, API = 'https://palnovaa.com/api/appdb', ROUTE = 'https://data.palnovaa.com/api/route/route';
  var M = (function () { try { return JSON.parse(D.getElementById('pn-app').textContent) || {}; } catch (e) { return {}; } })();
  M.collections = M.collections || []; M.pages = M.pages || []; M.settings = M.settings || []; M.roles = M.roles || [];
  M.collections.forEach(function (c) { c.fields = c.fields || []; c.access = c.access || {}; });
  var ACCOUNTS = M.accounts !== false, SIGNUP = ACCOUNTS && M.signup !== false;
  var colDef = function (n) { return M.collections.find(function (c) { return c.name === n; }); };
  var isAdmin = function () { return !!auth.user && auth.user.role === 'admin'; };

  /* ───────────── أدواتُ DOM (كلُّ نصٍّ عبر textContent: لا حقنَ ممكن) ───────────── */
  function h(tag, at) {
    var e = D.createElement(tag), i;
    for (var k in at || {}) {
      var v = at[k];
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'svg') e.innerHTML = v;                       // أيقوناتُنا الثابتة وحدها
      else if (k === 'style') e.style.cssText = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') e[k] = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (i = 2; i < arguments.length; i++) put(e, arguments[i]);
    return e;
  }
  function put(e, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(function (x) { put(e, x); });
    else e.appendChild(c.nodeType ? c : D.createTextNode(String(c)));
  }
  var P = {
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8"/>',
    home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    pin: '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    dl: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
    shield: '<path d="M12 3 4 6v6c0 5 3.5 7.6 8 9 4.5-1.4 8-4 8-9V6z"/>',
    arrow: '<path d="M12 21V4M5 11l7-7 7 7"/>', flag: '<path d="M5 21V4h13l-2.5 4L18 12H5"/>',
    vol: '<path d="M11 5 6 9H3v6h3l5 4zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12"/>', mute: '<path d="M11 5 6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6"/>',
    target: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    car: '<path d="M4 16v3M20 16v3M3 16v-4l2-6h14l2 6v4zM3 12h18M7 14h.01M17 14h.01"/>',
    walk: '<circle cx="13" cy="4" r="1.6"/><path d="m9 21 2.5-6L14 17.5V21M11.5 15 12 9l-4 2v3M12 9l3 3h3"/>',
    bike: '<circle cx="5.5" cy="17" r="3.5"/><circle cx="18.5" cy="17" r="3.5"/><path d="M5.5 17 9 9h6l3.5 8M9 9l4 8h-7.5M14 6h2"/>',
    play: '<path d="M7 4v16l13-8z"/>', round: '<circle cx="12" cy="10" r="4.5"/><path d="M12 14.5V21M15 4.5 18 3M16.5 10h4"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5zM3 13l9 5 9-5"/>'
  };
  function ic(n, s) { return h('span', { class: 'pnx-ic', 'aria-hidden': 'true', svg: '<svg width="' + (s || 18) + '" height="' + (s || 18) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + (P[n] || '') + '</svg>' }); }

  var css = [
    ':root{--pnx-a:var(--accent,#1f5fd6);--pnx-on:var(--on-accent,#fff);--pnx-s:var(--surface,#fff);--pnx-s2:var(--surface-2,#f3f5f8);--pnx-t:var(--text,#16202e);--pnx-t2:var(--text-2,#4b5768);--pnx-t3:var(--text-3,#66717f);--pnx-l:var(--line,#dde3ea);--pnx-r:var(--radius,10px);--pnx-d:var(--danger,#c02a2a);--pnx-ok:var(--success,#16794b)}',
    '.pnx,.pnx *{box-sizing:border-box}.pnx{font-family:var(--font-body,inherit);color:var(--pnx-t);font-size:15px;line-height:1.6}.pnx h1,.pnx h2,.pnx h3{font-family:var(--font-head,system-ui);margin:0;line-height:1.35}.pnx-ic{display:inline-flex;flex:0 0 auto}',
    '[data-pn-off],html:not(.pn-set) [data-pn-optional]{display:none!important}'+
    '.pnx-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:42px;padding:0 18px;border-radius:var(--pnx-r);border:1px solid transparent;background:var(--pnx-a);color:var(--pnx-on);font:600 14px/1.2 var(--font-body,system-ui);cursor:pointer;text-decoration:none;white-space:nowrap;transition:filter .15s,background .15s}.pnx-btn:hover{filter:brightness(1.07)}.pnx-btn:disabled{opacity:.55;cursor:default}',
    '.pnx-btn.g{background:transparent;color:var(--pnx-t);border-color:var(--pnx-l)}.pnx-btn.g:hover{background:var(--pnx-s2);filter:none}.pnx-btn.d{background:transparent;color:var(--pnx-d);border-color:currentColor}.pnx-btn.s{min-height:34px;padding:0 12px;font-size:13px}.pnx-btn.i{padding:0;width:42px}.pnx-btn.s.i{width:34px}.pnx-btn.w{width:100%}',
    '.pnx :focus-visible,.pnx-btn:focus-visible{outline:2px solid var(--pnx-a);outline-offset:2px}',
    '.pnx-f{display:flex;flex-direction:column;gap:6px;margin:0 0 14px}.pnx-f>label{font-weight:600;font-size:13.5px;color:var(--pnx-t)}.pnx-f small{color:var(--pnx-t3);font-size:12.5px}.pnx-f.bad .pnx-in{border-color:var(--pnx-d)}',
    '.pnx-in{width:100%;min-height:44px;padding:9px 12px;border:1px solid var(--pnx-l);border-radius:var(--pnx-r);background:var(--pnx-s);color:var(--pnx-t);font:400 15px/1.5 var(--font-body,system-ui);outline:0}.pnx-in:focus{border-color:var(--pnx-a);box-shadow:0 0 0 3px color-mix(in srgb,var(--pnx-a) 18%,transparent)}textarea.pnx-in{min-height:104px;resize:vertical}.pnx-in[type=color]{padding:4px}',
    '.pnx-pw{position:relative}.pnx-pw .pnx-in{padding-inline-end:46px}.pnx-pw button{position:absolute;inset-inline-end:2px;top:2px;width:40px;height:40px;border:0;background:0;color:var(--pnx-t3);cursor:pointer;display:grid;place-items:center}',
    '.pnx-chk{display:flex;align-items:center;gap:10px;min-height:40px;cursor:pointer}.pnx-chk input{width:18px;height:18px;accent-color:var(--pnx-a)}.pnx-chips{display:flex;flex-wrap:wrap;gap:4px 18px}.pnx-err{color:var(--pnx-d);font-size:13.5px;min-height:20px;margin:0 0 8px}.pnx-link{background:0;border:0;padding:0;color:var(--accent-text,var(--pnx-a));font:600 14px var(--font-body,system-ui);cursor:pointer;text-decoration:none}.pnx-link:hover{text-decoration:underline}',
    '.pnx-auth{min-height:70vh;display:grid;place-items:center;padding:40px 18px}.pnx-card{width:100%;max-width:420px;background:var(--pnx-s);border:1px solid var(--pnx-l);border-radius:var(--radius-lg,16px);padding:30px 28px}.pnx-card h1{font-size:23px}.pnx-card .sub{color:var(--pnx-t2);margin:4px 0 20px}.pnx-card .alt{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:16px;font-size:14px;color:var(--pnx-t2)}',
    '.pnx-um{position:relative;display:inline-flex;gap:8px;align-items:center}.pnx-av{width:36px;height:36px;border-radius:50%;background:var(--pnx-a);color:var(--pnx-on);display:grid;place-items:center;font-weight:700;font-size:15px;border:0;cursor:pointer;flex:0 0 auto}.pnx-menu{position:absolute;top:calc(100% + 8px);inset-inline-end:0;min-width:210px;background:var(--pnx-s);border:1px solid var(--pnx-l);border-radius:12px;box-shadow:0 14px 40px rgba(15,23,42,.16);padding:6px;z-index:9000}.pnx-menu a,.pnx-menu button{display:flex;align-items:center;gap:10px;width:100%;padding:10px 12px;border:0;background:0;border-radius:8px;color:var(--pnx-t);font:500 14px var(--font-body,system-ui);text-decoration:none;cursor:pointer;text-align:start}.pnx-menu a:hover,.pnx-menu button:hover{background:var(--pnx-s2)}.pnx-menu .who{padding:8px 12px 10px;border-bottom:1px solid var(--pnx-l);margin-bottom:6px;font-size:13px;color:var(--pnx-t2);overflow-wrap:anywhere}.pnx-menu .who b{display:block;color:var(--pnx-t);font-size:14px}',
    '.pnx-state{text-align:center;padding:56px 20px;color:var(--pnx-t2)}.pnx-state h2{font-size:20px;color:var(--pnx-t);margin-bottom:6px}.pnx-state p{margin:0 0 18px}.pnx-spin{width:26px;height:26px;border-radius:50%;border:3px solid var(--pnx-l);border-top-color:var(--pnx-a);animation:pnxs .8s linear infinite;margin:40px auto}@keyframes pnxs{to{transform:rotate(1turn)}}',
    '.pnx-toasts{position:fixed;bottom:22px;left:0;right:0;display:grid;justify-items:center;gap:8px;z-index:200000;pointer-events:none;padding:0 16px}.pnx-toast{background:#16202e;color:#fff;padding:11px 18px;border-radius:10px;font:500 14px/1.5 var(--font-body,system-ui);box-shadow:0 10px 30px rgba(0,0,0,.25)}.pnx-toast.bad{background:#8f1f1f}',
    '.pnx-ov{position:fixed;inset:0;background:rgba(12,18,28,.5);z-index:160000;display:grid;place-items:center;padding:16px}.pnx-dlg{background:var(--pnx-s);border-radius:16px;padding:24px;width:100%;max-width:440px;max-height:92dvh;overflow:auto}.pnx-dlg h3{font-size:18px;margin-bottom:8px}.pnx-dlg p{margin:0 0 16px;color:var(--pnx-t2)}.pnx-row{display:flex;gap:10px;flex-wrap:wrap}.pnx-row.e{justify-content:flex-end}',
    '.pnx-side{position:fixed;inset-block:0;inset-inline-end:0;width:min(520px,100%);background:var(--pnx-s);display:flex;flex-direction:column;z-index:110001;box-shadow:0 0 60px rgba(0,0,0,.25)}.pnx-side header{display:flex;align-items:center;justify-content:space-between;padding:16px 20px;border-bottom:1px solid var(--pnx-l)}.pnx-side .bd{padding:20px;overflow:auto;flex:1}',
    '.pna{position:fixed;inset:0;z-index:100000;background:var(--bg,#f4f6f9);display:grid;grid-template-columns:248px minmax(0,1fr)}html.pnx-lock,html.pnx-lock body{overflow:hidden}.pna-nav{background:var(--pnx-s);border-inline-end:1px solid var(--pnx-l);display:flex;flex-direction:column;padding:18px 12px;gap:3px;overflow:auto}.pna-nav .nm{font:700 17px/1.4 var(--font-head,system-ui);padding:2px 10px 14px}.pna-nav .nm small{display:block;font:400 12.5px var(--font-body,system-ui);color:var(--pnx-t3)}.pna-nav a,.pna-nav button{display:flex;align-items:center;gap:11px;padding:10px 12px;border-radius:9px;color:var(--pnx-t2);text-decoration:none;font:500 14.5px var(--font-body,system-ui);border:0;background:0;cursor:pointer;text-align:start}.pna-nav a:hover,.pna-nav button:hover{background:var(--pnx-s2);color:var(--pnx-t)}.pna-nav a.on{background:var(--accent-soft,color-mix(in srgb,var(--pnx-a) 13%,transparent));color:var(--accent-text,var(--pnx-a));font-weight:600}.pna-nav .sp{flex:1;min-height:14px}',
    '.pna-m{overflow:auto;padding:26px 30px 60px;min-width:0}.pna-h{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:20px}.pna-h h1{font-size:23px;flex:1;min-width:160px}',
    '.pna-k{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:14px;margin-bottom:22px}.pna-k a{display:block;background:var(--pnx-s);border:1px solid var(--pnx-l);border-radius:var(--radius-lg,14px);padding:16px 18px;text-decoration:none;color:var(--pnx-t2);font-size:14px}.pna-k a:hover{border-color:var(--pnx-a)}.pna-k b{display:block;font:700 28px/1.25 var(--font-head,system-ui);color:var(--pnx-t);font-variant-numeric:tabular-nums}.pna-k small{color:var(--pnx-t3)}.pna-b{background:var(--pnx-s);border:1px solid var(--pnx-l);border-radius:var(--radius-lg,14px);padding:18px;margin-bottom:18px}.pna-b h3{font-size:16px;margin-bottom:12px}.pna-ch{display:flex;align-items:flex-end;gap:4px;height:110px}.pna-ch div{flex:1;display:flex;align-items:flex-end;height:100%}.pna-ch i{display:block;width:100%;background:var(--pnx-a);border-radius:4px 4px 0 0;min-height:2px}',
    '.pna-t{background:var(--pnx-s);border:1px solid var(--pnx-l);border-radius:var(--radius-lg,14px);overflow:auto}.pna-t table{width:100%;border-collapse:collapse;font-size:14px}.pna-t th{font-weight:600;color:var(--pnx-t2);font-size:13px;background:var(--pnx-s2);position:sticky;top:0}.pna-t th,.pna-t td{padding:11px 14px;text-align:start;border-bottom:1px solid var(--pnx-l);white-space:nowrap;max-width:260px;overflow:hidden;text-overflow:ellipsis}.pna-t tbody tr{cursor:pointer}.pna-t tbody tr:hover{background:var(--pnx-s2)}.pna-t tr:last-child td{border-bottom:0}.pna-t img{width:38px;height:38px;object-fit:cover;border-radius:7px;display:block}.pna-t .pnx-in{min-height:34px;padding:3px 8px;font-size:13px;width:auto}',
    '.pna-tag{display:inline-block;padding:2px 10px;border-radius:99px;background:var(--pnx-s2);font-size:12.5px;color:var(--pnx-t2)}.pna-tag.ok{background:color-mix(in srgb,var(--pnx-ok) 14%,transparent);color:var(--pnx-ok)}.pna-tb{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px}.pna-tb .pnx-in{width:auto;min-width:150px}.pna-tb .q{flex:1;min-width:190px}.pna-pg{display:flex;align-items:center;gap:10px;justify-content:center;margin-top:14px;color:var(--pnx-t2);font-size:14px}',
    '@media(max-width:820px){.pna{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)}.pna-nav{flex-direction:row;padding:8px 10px;border-inline-end:0;border-bottom:1px solid var(--pnx-l);overflow-x:auto;align-items:center}.pna-nav .nm,.pna-nav .sp{display:none}.pna-nav a,.pna-nav button{white-space:nowrap;padding:9px 12px;font-size:14px;gap:7px}.pna-m{padding:18px 14px 70px}.pnx-card{padding:24px 18px}}',
    '.pnx-pv{position:fixed;bottom:12px;inset-inline-end:12px;z-index:125000;display:flex;align-items:center;gap:2px;background:#16202e;border-radius:99px;padding:4px;box-shadow:0 8px 24px rgba(0,0,0,.25);font:500 12.5px system-ui,Tahoma}.pnx-pv span{color:#aab4c2;padding:0 10px 0 6px}.pnx-pv button{border:0;background:0;color:#dfe5ee;font:inherit;padding:6px 12px;border-radius:99px;cursor:pointer}.pnx-pv button.on{background:#fff;color:#16202e;font-weight:600}',
    '.pnv{position:fixed;inset:0;z-index:130000;background:#e8ebef}.pnv-map{position:absolute;inset:0}.pnv-top{position:absolute;top:14px;left:50%;transform:translateX(-50%);width:min(560px,calc(100% - 28px));z-index:800;background:var(--pnx-a);color:var(--pnx-on);border-radius:16px;padding:14px 18px;display:flex;align-items:center;gap:16px;box-shadow:0 12px 34px rgba(15,23,42,.28)}.pnv-top .dr{flex:0 0 46px;display:grid;place-items:center}.pnv-top b{display:block;font:700 22px/1.2 var(--font-head,system-ui);font-variant-numeric:tabular-nums}.pnv-top span.tx{font-size:15px;line-height:1.45}',
    '.pnv-bot{position:absolute;bottom:0;left:50%;transform:translateX(-50%);width:min(560px,100%);z-index:800;background:var(--pnx-s);border-radius:20px 20px 0 0;box-shadow:0 -8px 34px rgba(15,23,42,.2);padding:16px 18px calc(16px + env(safe-area-inset-bottom));max-height:46dvh;display:flex;flex-direction:column}.pnv-sum{display:flex;align-items:center;gap:12px}.pnv-sum .t{flex:1;min-width:0}.pnv-sum .t b{display:block;font:700 23px/1.25 var(--font-head,system-ui);color:var(--pnx-t);font-variant-numeric:tabular-nums}.pnv-sum .t span{color:var(--pnx-t2);font-size:14px}',
    '.pnv-seg{display:flex;background:var(--pnx-s2);border-radius:12px;padding:3px;margin-bottom:12px;flex:0 0 auto}.pnv-seg button{flex:1;display:flex;gap:7px;align-items:center;justify-content:center;border:0;background:0;color:var(--pnx-t2);min-height:40px;border-radius:9px;font:500 14px var(--font-body,system-ui);cursor:pointer}.pnv-seg button.on{background:var(--pnx-s);color:var(--pnx-t);font-weight:600;box-shadow:0 1px 4px rgba(0,0,0,.12)}.pnv-st{overflow:auto;margin:12px -18px 0;border-top:1px solid var(--pnx-l)}.pnv-st li{display:flex;gap:12px;align-items:center;padding:11px 18px;border-bottom:1px solid var(--pnx-l);font-size:14.5px;list-style:none}.pnv-st ul{margin:0;padding:0}.pnv-st li i{margin-inline-start:auto;font-style:normal;color:var(--pnx-t3);font-size:13px;white-space:nowrap}',
    '.pnv-fab{position:absolute;z-index:800;inset-inline-end:14px;top:120px;display:grid;gap:8px}.pnv-fab button{width:46px;height:46px;border-radius:50%;border:0;background:var(--pnx-s);color:var(--pnx-t);display:grid;place-items:center;cursor:pointer;box-shadow:0 4px 14px rgba(15,23,42,.22)}.pnv-me{width:34px;height:34px;display:grid;place-items:center}.pnv-me svg{filter:drop-shadow(0 2px 5px rgba(0,0,0,.4))}.pnx-pm{height:320px;border-radius:12px;overflow:hidden;margin-bottom:14px}.pnx-thumb{max-height:130px;border-radius:10px;display:block;margin-bottom:8px;align-self:start}[hidden].pnx-thumb{display:none}'
  ].join('');
  D.head.appendChild(h('style', { id: 'pn-app-css' }, css));

  /* ───────────── تنبيهاتٌ ونوافذ ───────────── */
  var toasts;
  function toast(msg, bad) {
    if (!toasts || !toasts.isConnected) { toasts = h('div', { class: 'pnx-toasts', role: 'status', 'aria-live': 'polite' }); D.body.appendChild(toasts); }
    var t = h('div', { class: 'pnx-toast' + (bad ? ' bad' : '') }, msg); toasts.appendChild(t); setTimeout(function () { t.remove(); }, 3600);
  }
  function dialog(title, body, actions) {
    var prev = D.activeElement, ov = h('div', { class: 'pnx pnx-ov', dir: 'rtl' });
    var close = function () { ov.remove(); D.removeEventListener('keydown', key, true); if (prev && prev.focus) prev.focus(); };
    var key = function (e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    var box = h('div', { class: 'pnx-dlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('h3', null, title), body, actions && h('div', { class: 'pnx-row e' }, actions(close)));
    ov.addEventListener('mousedown', function (e) { if (e.target === ov) close(); });
    ov.appendChild(box); D.body.appendChild(ov); D.addEventListener('keydown', key, true);
    var f = box.querySelector('input,button'); if (f) f.focus();
    return close;
  }
  function confirmDlg(msg, o) {
    o = o || {};
    return new Promise(function (ok) {
      var body = h('p', null, msg);
      dialog(o.title || 'تأكيد', body, function (close) {
        return [h('button', { class: 'pnx-btn g', onclick: function () { close(); } }, 'إلغاء'), h('button', { class: 'pnx-btn' + (o.danger ? ' d' : ''), onclick: function () { ok(true); close(); } }, o.yes || 'تأكيد')];
      });
      // أيُّ إغلاقٍ آخر (Esc أو الخلفيّة) = إلغاء
      new MutationObserver(function (_, ob) { if (!body.isConnected) { ob.disconnect(); ok(false); } }).observe(D.body, { childList: true });
    });
  }
  var spin = function () { return h('div', { class: 'pnx-spin', role: 'status', 'aria-label': 'جارٍ التحميل' }); };
  function state(title, text, btn) { return h('div', { class: 'pnx pnx-state' }, h('h2', null, title), text && h('p', null, text), btn); }
  function busy(btn, fn) { if (btn.disabled) return; btn.disabled = true; return Promise.resolve().then(fn).catch(function (e) { toast(e.message || 'تعذّر تنفيذ العمليّة', true); }).then(function (r) { btn.disabled = false; return r; }); }
  function fmtDate(v) { try { return new Date(v).toLocaleDateString('ar-u-nu-latn', { year: 'numeric', month: 'short', day: 'numeric' }); } catch (e) { return ''; } }

  /* ───────────── قاعدةُ البيانات ───────────── */
  var MSG = { unauthenticated: 'يلزم تسجيل الدخول', forbidden: 'لا تملك صلاحيّة هذا الإجراء', taken: 'هذا الموعد أو العنصر محجوزٌ مسبقاً — اختر غيره', rate_limited: 'محاولاتٌ كثيرة — انتظر قليلاً', not_found: 'العنصر غير موجود', too_large: 'الحجم كبير', quota: 'بلغ التطبيق سعته القصوى', bad_image: 'الصورة غير مدعومة — استخدم JPG أو PNG أو WebP', no_config: 'يعمل هذا بعد نشر التطبيق' };
  function err(d) { var e = new Error(d && d.reason === 'invalid_field' ? 'تحقّق من حقل «' + d.label + '»' : (MSG[d && d.reason] || 'تعذّر الاتّصال بالخادم — أعد المحاولة')); e.code = (d && d.reason) || 'server'; e.field = d && d.field; return e; }
  /* القراءةُ وحدها تُعاد عند تعثّرٍ عابر (شبكة/قاعدة)؛ الكتابةُ لا تُعاد أبداً كي لا تتكرّر */
  function post(url, body, n) {
    n = n || 0;
    return post1(url, body).catch(function (e) {
      if (e.code !== 'server' || n >= 2 || !/^(list|get|count)$/.test((body && body.op) || '')) throw e;
      return new Promise(function (r) { setTimeout(r, n ? 2000 : 700); }).then(function () { return post(url, body, n + 1); });
    });
  }
  function post1(url, body) {
    var hd = { 'content-type': 'application/json' }, t = auth.token(); if (t) hd.authorization = 'Bearer ' + t;
    return fetch(url, { method: 'POST', headers: hd, body: JSON.stringify(Object.assign({ app: auth.app }, body)) })
      .then(function (r) { return r.json().catch(function () { return {}; }); }, function () { throw err(); })
      .then(function (d) { if (!d || !d.ok) throw err(d); return d; });
  }
  var mem = {}, seq = 0;
  function memCol(n) { if (!mem[n]) { var c = colDef(n); mem[n] = ((c && c.seed) || []).map(function (x, i) { return Object.assign({}, x, { id: 's' + i, created: new Date(Date.now() - i * 1000).toISOString(), _owner: null }); }); } return mem[n]; }
  function can(rule, u) { if (u && u.role === 'admin') return true; if (rule === 'public') return true; if (!u) return false; if (rule === 'user') return true; if (rule === 'owner' || rule == null) return 'own'; return Array.isArray(rule) && rule.indexOf(u.role) >= 0; }
  /* المعاينة: نفسُ سلوك الخادم في الذاكرة (صلاحيّاتٌ وحقولٌ إلزاميّة وتفرُّد) */
  function memQ(op, n, o) {
    var c = n === '_settings' ? { access: { read: 'public', create: 'admin', update: 'admin', delete: 'admin' }, fields: M.settings } : (colDef(n) || { access: { read: 'owner', create: 'user', update: 'owner', delete: 'owner' } });
    var u = auth.user, A = c.access || {}, rows = memCol(n), uid = u && u.id;
    var no = function () { return Promise.reject(err({ reason: u ? 'forbidden' : 'unauthenticated' })); };
    var shape = function (x) { var y = Object.assign({}, x, { _mine: !!uid && x._owner === uid }); if (!isAdmin() && !y._mine) (c.fields || []).forEach(function (f) { if (f.private) delete y[f.name]; }); return y; };
    var i = rows.findIndex(function (x) { return x.id === o.id; }), k;
    if (op === 'list' || op === 'get' || op === 'count') {
      k = can(A.read, u); if (!k) return no();
      var r = rows.map(shape);
      if (k === 'own' || o.mine) r = r.filter(function (x) { return x._mine; });
      if (op === 'get') { r = r.find(function (x) { return x.id === o.id; }); return r ? Promise.resolve({ item: r }) : Promise.reject(err({ reason: 'not_found' })); }
      Object.keys(o.where || {}).forEach(function (f) { var v = [].concat(o.where[f]).map(String); r = r.filter(function (x) { return v.indexOf(String(x[f])) >= 0; }); });
      if (o.q) r = r.filter(function (x) { return JSON.stringify(x).toLowerCase().indexOf(String(o.q).toLowerCase()) >= 0; });
      var s = String(o.sort || '-created'), d = s[0] === '-', f = s.replace(/^-/, '');
      r.sort(function (a, b) { var p = a[f], q = b[f]; return (p > q ? 1 : p < q ? -1 : 0) * (d ? -1 : 1); });
      return Promise.resolve({ total: r.length, items: r.slice(o.offset || 0, (o.offset || 0) + (o.limit || 100)) });
    }
    var data = {};
    Object.keys(o.data || {}).forEach(function (f) { var fd = (c.fields || []).find(function (x) { return x.name === f; }); if ((!c.fields || fd) && !(fd && fd.adminOnly && !isAdmin())) data[f] = o.data[f]; });
    if (op === 'add') {
      if (!can(A.create, u)) return no();
      for (var j = 0; j < (c.fields || []).length; j++) { var fl = c.fields[j]; if (data[fl.name] == null || data[fl.name] === '') { if (fl.default !== undefined) data[fl.name] = fl.default; else if (fl.required && (!fl.adminOnly || isAdmin())) return Promise.reject(err({ reason: 'invalid_field', field: fl.name, label: fl.label })); } }
      if (c.unique && rows.some(function (x) { return c.unique.every(function (f) { return data[f] != null && String(x[f]) === String(data[f]); }); })) return Promise.reject(err({ reason: 'taken' }));
      var it = Object.assign(data, { id: 'm' + (++seq), created: new Date().toISOString(), updated: new Date().toISOString(), _owner: uid || null }); rows.unshift(it); return Promise.resolve({ item: shape(it) });
    }
    k = can(op === 'remove' ? A.delete : A.update, u); if (!k) return no();
    if (i < 0) { if (n === '_settings' && op === 'update') { rows.push(Object.assign(data, { id: o.id })); return Promise.resolve({ item: data }); } return Promise.reject(err({ reason: 'not_found' })); }
    if (k === 'own' && rows[i]._owner !== uid) return no();
    if (op === 'remove') { rows.splice(i, 1); return Promise.resolve({}); }
    Object.assign(rows[i], data, { updated: new Date().toISOString() }); return Promise.resolve({ item: shape(rows[i]) });
  }
  function db(n) {
    var q = function (op, o) { return auth.ready.then(function () { return PREVIEW ? memQ(op, n, o || {}) : post(API + '/q', Object.assign({ op: op, col: n }, o)); }); };
    return {
      list: function (o) { return q('list', o).then(function (d) { var a = d.items || []; a.total = d.total; return a; }); },
      get: function (id) { return q('get', { id: id }).then(function (d) { return d.item; }, function (e) { if (e.code === 'not_found') return null; throw e; }); },
      count: function (o) { return q('count', o).then(function (d) { return d.total; }); },
      add: function (x) { return q('add', { data: x }).then(function (d) { return d.item; }); },
      update: function (id, x) { return q('update', { id: id, data: x }).then(function (d) { return d.item; }); },
      remove: function (id) { return q('remove', { id: id }).then(function () { return true; }); }
    };
  }
  var setP = null;
  function settings(fresh) {
    if (!setP || fresh) setP = db('_settings').get('site').catch(function () { return null; }).then(function (s) {
      var o = {}; s = s || {};
      M.settings.forEach(function (f) { if (f.default !== undefined) o[f.name] = f.default; if (s[f.name] != null && s[f.name] !== '') o[f.name] = s[f.name]; });
      return o;
    });
    return setP;
  }
  function fillSlots() {
    if (!D.querySelector('[data-pn-text],[data-pn-src]')) return;
    settings().then(function (s) {
      D.documentElement.classList.add('pn-set');
      var none = function (v) { return v == null || v === ''; }, hide = function (e, off) { if (off) e.setAttribute('data-pn-off', ''); else e.removeAttribute('data-pn-off'); };
      var wraps = [];
      D.querySelectorAll('[data-pn-text]').forEach(function (e) {
        var v = s[e.getAttribute('data-pn-text')], wrap = e.closest('[data-pn-optional]');
        if (!none(v) && e.textContent !== String(v)) e.textContent = v;
        if (!wrap && (none(v) ? !e.textContent.trim() : e.__w)) {          // خانةٌ فارغة بلا غلاف: نخفي سطرها (بأيقونته وعنوانه)
          wrap = e.__w || e.closest('li,a') || e.parentElement;
          while (!e.__w && wrap.parentElement && wrap.parentElement.tagName !== 'LI' && wrap.parentElement.querySelectorAll('[data-pn-text]').length === 1 && wrap.parentElement.textContent.trim() === wrap.textContent.trim()) wrap = wrap.parentElement;
          e.__w = wrap;
        }
        if (wrap && wraps.indexOf(wrap) < 0) wraps.push(wrap);
      });
      wraps.forEach(function (w) { hide(w, ![].some.call(w.matches('[data-pn-text]') ? [w] : w.querySelectorAll('[data-pn-text]'), function (e) { return !none(s[e.getAttribute('data-pn-text')]); })); });
      // قائمةٌ خُفيت كلُّ سطورها: نخفي عنوانها أيضاً («بيانات التواصل» بلا بيانات)
      wraps.forEach(function (w) { var l = w.parentElement, t = l && l.previousElementSibling; if (!l || l === D.body || wraps.indexOf(l) >= 0) return; var off = [].every.call(l.children, function (c) { return c.hasAttribute('data-pn-off'); }); hide(l, off); if (t && /^H[1-6]$/.test(t.tagName)) hide(t, off); });
      D.querySelectorAll('[data-pn-src]').forEach(function (e) { var v = s[e.getAttribute('data-pn-src')]; if (v && e.getAttribute('src') !== v) e.setAttribute('src', v); });
    });
  }

  /* ───────────── رفعُ الصور (تُصغَّر في المتصفّح) ───────────── */
  function upload(file) {
    if (!file || !/^image\//.test(file.type)) return Promise.reject(err({ reason: 'bad_image' }));
    return new Promise(function (ok, no) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onerror = function () { URL.revokeObjectURL(u); no(err({ reason: 'bad_image' })); };
      im.onload = function () {
        var k = Math.min(1, 1600 / Math.max(im.width, im.height)), c = D.createElement('canvas');
        c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); ok(c.toDataURL('image/webp', 0.84));
      };
      im.src = u;
    }).then(function (d) { return PREVIEW ? d : post(API + '/upload', { data: d }).then(function (r) { return r.url; }); });
  }

  /* ───────────── النماذج ───────────── */
  var LTR = ['tel', 'email', 'url'];
  function field(f, value) {
    var id = 'pnx' + (++seq), box = h('div', { class: 'pnx-f' }), input, t = f.type;
    if (t === 'boolean') {
      input = h('input', { type: 'checkbox', id: id, checked: value === true }); box.appendChild(h('label', { class: 'pnx-chk' }, input, f.label || f.name));
      return { el: box, name: f.name, get: function () { return input.checked; }, focus: function () { input.focus(); } };
    }
    box.appendChild(h('label', { for: id }, f.label || f.name, f.required && h('span', { style: 'color:var(--pnx-d)' }, ' *')));
    if (t === 'multiselect') {
      var sel = new Set([].concat(value || []));
      box.appendChild(h('div', { class: 'pnx-chips' }, (f.options || []).map(function (o) { return h('label', { class: 'pnx-chk' }, h('input', { type: 'checkbox', checked: sel.has(o.value), onchange: function (e) { if (e.target.checked) sel.add(o.value); else sel.delete(o.value); } }), o.label); })));
      return { el: box, name: f.name, get: function () { return Array.from(sel); }, focus: function () { } };
    }
    if (t === 'image') {
      var url = value || '', pend = null, th = h('img', { class: 'pnx-thumb', alt: '', hidden: !url }), st = h('small'); if (url) th.src = url;
      input = h('input', { type: 'file', accept: 'image/*', id: id, class: 'pnx-in', onchange: function () { var fl = input.files[0]; if (!fl) return; st.textContent = 'جارٍ الرفع…'; pend = upload(fl).then(function (u) { url = u; th.src = u; th.hidden = false; st.textContent = ''; }, function (e) { st.textContent = e.message; throw e; }); pend.catch(function () { }); } });
      put(box, [th, input, st]);
      return { el: box, name: f.name, get: function () { return url; }, wait: function () { return pend; }, focus: function () { input.focus(); } };
    }
    if (t === 'location') {
      var loc = value && value.lat != null ? value : null, tx = h('small', null, loc ? loc.lat.toFixed(5) + '، ' + loc.lon.toFixed(5) : 'لم يُحدَّد الموقع');
      put(box, [h('button', { type: 'button', class: 'pnx-btn g', id: id, onclick: function () { pick(loc).then(function (p) { if (p) { loc = p; tx.textContent = p.lat.toFixed(5) + '، ' + p.lon.toFixed(5); } }); } }, ic('pin'), 'حدّد على الخريطة'), tx]);
      return { el: box, name: f.name, get: function () { return loc; }, focus: function () { } };
    }
    if (t === 'textarea') input = h('textarea', { class: 'pnx-in', id: id, value: value || '', maxlength: 20000 });
    else if (t === 'select' || t === 'ref') {
      input = h('select', { class: 'pnx-in', id: id }, h('option', { value: '' }, 'اختر…'), (f.options || []).map(function (o) { return h('option', { value: o.value, selected: o.value === value }, o.label); }));
      if (t === 'ref' && f.ref) { if (value) input.appendChild(h('option', { value: value, selected: true }, '…')); db(f.ref).list({ limit: 300 }).then(function (a) { var now = input.value; while (input.options.length > 1) input.remove(1); a.forEach(function (x) { input.appendChild(h('option', { value: x.id, selected: x.id === now }, titleOf(f.ref, x))); }); }, function () { }); }
    } else {
      var ty = { number: 'number', money: 'number', date: 'date', time: 'time', datetime: 'datetime-local', phone: 'tel', email: 'email', url: 'url', color: 'color', password: 'password' }[t] || 'text', ltr = LTR.indexOf(ty) >= 0;
      input = h('input', { class: 'pnx-in', id: id, type: ty, value: value == null ? '' : value, step: ty === 'number' ? 'any' : null, dir: ltr ? 'ltr' : null, style: ltr ? 'text-align:right' : null, autocomplete: f.auto || null, maxlength: ty === 'text' ? 1000 : null });
      if (ty === 'password') box.appendChild(h('div', { class: 'pnx-pw' }, input, h('button', { type: 'button', 'aria-label': 'إظهار كلمة المرور', onclick: function () { input.type = input.type === 'password' ? 'text' : 'password'; } }, ic('eye'))));
    }
    if (!input.parentNode) box.appendChild(input);
    if (f.hint) box.appendChild(h('small', null, f.hint));
    return { el: box, name: f.name, get: function () { return (t === 'number' || t === 'money') ? (input.value === '' ? null : Number(input.value)) : t === 'password' ? input.value : input.value.trim(); }, focus: function () { input.focus(); } };
  }
  function makeForm(fields, values, submit, o) {
    o = o || {};
    var fs = fields.map(function (f) { return field(f, values && values[f.name] !== undefined ? values[f.name] : f.default); });
    var er = h('p', { class: 'pnx-err', role: 'alert' }), btn = h('button', { class: 'pnx-btn' + (o.wide ? ' w' : ''), type: 'submit' }, o.label || 'حفظ');
    return h('form', { class: 'pnx', novalidate: true, onsubmit: function (e) {
      e.preventDefault(); if (btn.disabled) return; er.textContent = ''; btn.disabled = true;
      fs.forEach(function (x) { x.el.classList.remove('bad'); });
      Promise.all(fs.map(function (x) { return x.wait && x.wait(); })).then(function () {
        var v = {};
        for (var i = 0; i < fs.length; i++) {
          var val = fs[i].get(), f = fields[i];
          if (f.required && (val == null || val === '' || val === false || (Array.isArray(val) && !val.length))) { fs[i].el.classList.add('bad'); fs[i].focus(); throw new Error('«' + (f.label || f.name) + '» مطلوب'); }
          if (val !== '' || (values && values[f.name] != null)) v[f.name] = val;
        }
        return submit(v);
      }).catch(function (x) { er.textContent = x.message; var bad = fs.find(function (y) { return y.name === x.field; }); if (bad) bad.el.classList.add('bad'); }).then(function () { btn.disabled = false; });
    } }, fs.map(function (x) { return x.el; }), er, o.extra ? h('div', { class: 'pnx-row' }, btn, o.extra) : btn);
  }
  /* نموذجُ مجموعةٍ جاهز: PN.form(el, 'orders', { fields?, id?, values?, label?, hidden?:{…}, done?:'نصّ النجاح', onDone(item) }) */
  function form(el, n, o) {
    o = o || {}; el = typeof el === 'string' ? D.querySelector(el) : el;
    var c = colDef(n); if (!c || !el) return;
    var fl = (o.fields ? o.fields.map(function (k) { return c.fields.find(function (f) { return f.name === k; }); }).filter(Boolean) : c.fields).filter(function (f) { return (!f.adminOnly || isAdmin()) && !(o.hidden && f.name in o.hidden); });
    el.textContent = '';
    if (!can(c.access.create, auth.user) && !o.id) { el.appendChild(state('سجّل الدخول للمتابعة', 'يلزم حسابٌ لإتمام هذه الخطوة.', h('a', { class: 'pnx-btn', href: '/login?next=' + encodeURIComponent(cur + qs) }, 'تسجيل الدخول'))); return; }
    el.appendChild(makeForm(fl, o.values, function (v) {
      v = Object.assign({}, o.hidden, v);
      return (o.id ? db(n).update(o.id, v) : db(n).add(v)).then(function (it) {
        if (o.onDone) return o.onDone(it);
        el.textContent = ''; el.appendChild(state('تمّ بنجاح', o.done || 'وصلنا طلبك وسنتابعه قريباً.'));
      });
    }, { label: o.label || 'إرسال', wide: true }));
  }
  function titleOf(n, x) { var c = colDef(n); if (!x) return ''; var f = c && (c.titleField || (c.fields.find(function (y) { return y.type === 'text'; }) || {}).name); return String((f && x[f]) || x.name || x.title || x.id); }

  /* ───────────── المسارات ───────────── */
  var routes = [], cur = '/', qs = '', started = false, cleanup = null, scrolls = {}, token = 0, defTitle = D.title, lt = null;
  function page(path, o) { if (typeof o === 'function') o = { render: o }; routes.push(Object.assign({}, o, { path: norm(path) })); if (started && match(norm(path))) { clearTimeout(lt); lt = setTimeout(show, 0); } }
  function match(pat) {
    var a = pat.split('/').filter(Boolean), b = cur.split('/').filter(Boolean), o = {};
    if (a.length !== b.length) return null;
    for (var i = 0; i < a.length; i++) { if (a[i][0] === ':') { try { o[a[i].slice(1)] = decodeURIComponent(b[i]); } catch (e) { o[a[i].slice(1)] = b[i]; } } else if (a[i] !== b[i]) return null; }
    return o;
  }
  function norm(p) { p = '/' + String(p || '/').replace(/^\/+|\/+$/g, ''); return p === '/index.html' ? '/' : p; }
  function go(to, o) {
    o = o || {}; var u = String(to || '/'), hash = '', hi = u.indexOf('#'); if (hi >= 0) { hash = u.slice(hi); u = u.slice(0, hi); }
    var q = u.indexOf('?'); scrolls[cur] = w.scrollY; cur = norm(q >= 0 ? u.slice(0, q) : u); qs = q >= 0 ? u.slice(q) : '';
    if (!PREVIEW) try { w.history[o.replace ? 'replaceState' : 'pushState']({}, '', cur + qs + hash); } catch (e) { /* */ }
    show(hash);
  }
  function outlet() {
    var v = D.querySelector('[data-pn-view]') || D.getElementById('view');
    if (!v) { v = h('main', { 'data-pn-view': '', 'data-pn-made': '', style: 'position:fixed;inset:0;overflow:auto;background:var(--bg,#fff);z-index:90000' }); D.body.appendChild(v); }
    return v;
  }
  function meta(title) {
    D.title = title && cur !== '/' ? title + (M.name && title.indexOf(M.name) < 0 ? ' — ' + M.name : '') : (defTitle || M.name || '');
    if (PREVIEW) return;
    var c = D.querySelector('link[rel=canonical]'); if (!c) { c = h('link', { rel: 'canonical' }); D.head.appendChild(c); } c.href = w.location.origin + cur;
  }
  function mark() {
    D.querySelectorAll('a[href^="/"]').forEach(function (a) {
      var p = norm(a.getAttribute('href').split(/[?#]/)[0]), on = p === '/' ? cur === '/' : (cur === p || cur.indexOf(p + '/') === 0);
      // زرّ الإجراء ليس تبويباً: صنفُ النشاط يقلب ألوانه فيختفي نصُّه
      if (!/btn|button|cta|brand|logo/i.test(a.className)) a.classList.toggle('is-active', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  function find() {
    var best = null;
    routes.forEach(function (r) { var p = match(r.path); if (p && (!best || r.path.indexOf(':') < 0)) best = { r: r, p: p }; });
    return best;
  }
  function show(hash) {
    if (cleanup) { try { cleanup(); } catch (e) { /* */ } cleanup = null; }
    var my = ++token, admin = cur === '/admin' || cur.indexOf('/admin/') === 0;
    var old = D.querySelector('.pna'); if (old && !admin) { old.remove(); D.documentElement.classList.remove('pnx-lock'); }
    if (admin && ACCOUNTS) { meta('لوحة الإدارة'); adminShow(); return; }
    var b = ACCOUNTS && BUILTIN[cur], f = b ? null : find(), r = f && f.r;
    var ctx = { params: (f && f.p) || {}, query: Object.fromEntries(new URLSearchParams(qs)), user: auth.user, path: cur };
    var made = D.querySelector('[data-pn-made]');
    if (!b && !routes.length) { if (made) made.remove(); mark(); userSlot(); fillSlots(); return; }   // تطبيقٌ بلا صفحاتٍ مسجَّلة: لا نمسّ محتواه
    var el = outlet(); el.textContent = '';
    var run = function () {
      if (b) { meta(b[0]); b[1](el, ctx); return; }
      if (!r) { meta('الصفحة غير موجودة'); el.appendChild(state('الصفحة غير موجودة', 'قد يكون الرابط قديماً أو تغيّر مكانه.', h('a', { class: 'pnx-btn', href: '/' }, 'العودة إلى الرئيسيّة'))); return; }
      if ((r.auth || r.role) && ACCOUNTS) {
        if (!auth.user) { meta('تسجيل الدخول'); ctx.stay = true; return BUILTIN['/login'][1](el, ctx); }
        if (r.role && auth.user.role !== 'admin' && [].concat(r.role).indexOf(auth.user.role) < 0) { el.appendChild(state('لا تملك صلاحيّة هذه الصفحة', 'تواصل مع إدارة الموقع إن كنت ترى أنّ هذا خطأ.', h('a', { class: 'pnx-btn', href: '/' }, 'الرئيسيّة'))); return; }
      }
      meta(r.title);
      var out = r.render(el, ctx);
      if (out && out.then) { var sp = el.childNodes.length ? null : spin(); if (sp) el.appendChild(sp); return out.then(function (fn) { if (typeof fn === 'function') { if (my === token) cleanup = fn; else fn(); } }).finally(function () { if (sp) sp.remove(); }); }
      if (typeof out === 'function') cleanup = out;
    };
    new Promise(function (ok) { ok(run()); }).catch(function (e) {
      if (my !== token) return; console.error(e);
      el.textContent = ''; el.appendChild(state('تعذّر عرض الصفحة', e.code ? e.message : 'حدث خللٌ غير متوقّع.', h('button', { class: 'pnx-btn', onclick: function () { show(); } }, 'أعد المحاولة')));
      if (!e.code) setTimeout(function () { throw e; }, 0);   // يُرصَد خطأً برمجيّاً (الإصلاحُ التلقائيّ في المحرّك)
    }).then(function () { if (my === token) { mark(); userSlot(); fillSlots(); } });
    var t = typeof hash === 'string' && hash.length > 1 && D.getElementById(hash.slice(1));
    if (t) t.scrollIntoView(); else if (hash !== 'keep') { w.scrollTo(0, 0); el.scrollTop = 0; }
  }
  D.addEventListener('click', function (e) {
    if (!started || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
    var a = e.target.closest && e.target.closest('a[href]'); if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
    var u = a.getAttribute('href');
    if (u[0] === '#') { e.preventDefault(); var t = u.length > 1 && D.getElementById(u.slice(1)); if (t) t.scrollIntoView({ behavior: 'smooth' }); return; }
    if (u[0] !== '/' || u[1] === '/' || /^\/(media|api)\/|\.[a-z0-9]{2,5}$/i.test(u.split(/[?#]/)[0])) return;
    // تطبيقٌ له موجِّهُه الخاصّ (لا صفحاتَ مسجَّلةً عندنا): نترك النقرةَ له — التقاطُها يغيّر الرابط فتبدو الصفحةُ مفتوحةً ولا تُفتح
    var pth = norm(u.split(/[?#]/)[0]); if (!routes.length && !(ACCOUNTS && (BUILTIN[pth] || /^\/admin(\/|$)/.test(pth)))) return;
    e.preventDefault(); go(u);
  });
  w.addEventListener('popstate', function () { if (PREVIEW || !started) return; cur = norm(w.location.pathname); qs = w.location.search; show('keep'); var y = scrolls[cur]; setTimeout(function () { w.scrollTo(0, y || 0); }, 30); });
  function start() {
    if (started) return; started = true;
    if (!PREVIEW) { cur = norm(w.location.pathname); qs = w.location.search; }
    auth.ready.then(function () {
      show(PREVIEW ? '' : w.location.hash); previewBar();
      var key = function () { return auth.user ? auth.user.id + auth.user.role : ''; }, last = key();
      auth.onChange(function () { var k = key(); userSlot(); if (k === last) return; last = k; setP = null; if (!BUILTIN[cur]) show('keep'); });
    });
  }

  /* ───────────── خانةُ الحساب في ترويسة التطبيق: <div data-pn-user></div> ───────────── */
  function logout() { auth.logout().then(function () { toast('سجّلتَ الخروج'); go('/'); }); }
  function userSlot() {
    D.querySelectorAll('[data-pn-user]').forEach(function (s) {
      var k = auth.user ? auth.user.id + auth.user.role + auth.user.name : '-'; if (s.__k === k) return; s.__k = k; s.textContent = '';
      if (!ACCOUNTS) return;
      if (!auth.user) { s.appendChild(h('a', { class: 'pnx-btn s', href: '/login' }, 'تسجيل الدخول')); return; }
      var um = h('div', { class: 'pnx pnx-um' }), menu = null, u = auth.user;
      var close = function () { if (menu) { menu.remove(); menu = null; D.removeEventListener('click', outside); } };
      var outside = function (e) { if (!um.contains(e.target) || e.target.closest('.pnx-menu a')) close(); };
      um.appendChild(h('button', { class: 'pnx-av', 'aria-label': 'قائمة الحساب', 'aria-haspopup': 'true', onclick: function () {
        if (menu) return close();
        menu = h('div', { class: 'pnx-menu', dir: 'rtl' }, h('div', { class: 'who' }, h('b', null, u.name), u.email || ''), h('a', { href: '/account' }, ic('user'), 'حسابي'), isAdmin() && h('a', { href: '/admin' }, ic('shield'), 'لوحة الإدارة'), h('button', { onclick: function () { close(); logout(); } }, ic('out'), 'تسجيل الخروج'));
        um.appendChild(menu);
        var bx = menu.getBoundingClientRect(); if (bx.left < 8) { menu.style.insetInlineEnd = 'auto'; menu.style.left = '0'; } else if (bx.right > w.innerWidth - 8) { menu.style.insetInlineEnd = 'auto'; menu.style.right = '0'; }
        setTimeout(function () { D.addEventListener('click', outside); }, 0);
      } }, (u.name || '؟').trim()[0]));
      s.appendChild(um);
    });
  }
  function previewBar() {
    if (!PREVIEW || !ACCOUNTS || !D.getElementById('pn-app')) return;
    var mk = function (id, l) { return h('button', { 'data-r': id, onclick: function () { auth.previewAs(id === 'guest' ? null : id); if (id === 'admin') go('/admin'); else if (cur.indexOf('/admin') === 0 || BUILTIN[cur]) go('/'); } }, l); };
    var bar = h('div', { class: 'pnx-pv', dir: 'rtl', title: 'يظهر في المعاينة فقط' }, h('span', null, 'معاينة كـ'), mk('guest', 'زائر'), mk('user', 'عميل'), mk('admin', 'مدير'));
    var upd = function () { var k = !auth.user ? 'guest' : isAdmin() ? 'admin' : 'user'; bar.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.r === k); }); };
    D.body.appendChild(bar); upd(); auth.onChange(upd);
  }

  /* ───────────── صفحاتُ الحساب الجاهزة ───────────── */
  var E = { name: 'email', label: 'البريد الإلكترونيّ', type: 'email', required: true, auto: 'email' };
  var PW = function (nu) { return { name: 'password', label: nu ? 'كلمة مرورٍ جديدة' : 'كلمة المرور', type: 'password', required: true, auto: nu ? 'new-password' : 'current-password', hint: nu ? '8 أحرفٍ على الأقلّ' : null }; };
  function card(el, title, sub, kids) { el.appendChild(h('section', { class: 'pnx pnx-auth', dir: 'rtl' }, h('div', { class: 'pnx-card' }, h('h1', null, title), h('p', { class: 'sub' }, sub), kids))); }
  function after(ctx) { var n = ctx.query.next; if (ctx.stay) return show(); go(n && /^\/(?![\/\\])/.test(n) ? n : isAdmin() ? '/admin' : '/', { replace: true }); }
  var nx = function (ctx) { var n = ctx.stay ? cur : ctx.query.next; return n ? '?next=' + encodeURIComponent(n) : ''; };
  var BUILTIN = {
    '/login': ['تسجيل الدخول', function (el, ctx) {
      if (auth.user && !ctx.stay) return after(ctx);
      card(el, 'تسجيل الدخول', M.name ? 'أهلاً بعودتك إلى ' + M.name : 'أهلاً بعودتك', [makeForm([E, PW()], null, function (v) { return auth.signIn(v).then(function () { after(ctx); }); }, { label: 'دخول', wide: true }),
        h('div', { class: 'alt' }, SIGNUP && h('span', null, 'ليس لديك حساب؟ ', h('a', { class: 'pnx-link', href: '/signup' + nx(ctx) }, 'أنشئ حساباً')), h('a', { class: 'pnx-link', href: '/forgot' }, 'نسيت كلمة المرور؟'))]);
    }],
    '/signup': ['إنشاء حساب', function (el, ctx) {
      if (!SIGNUP) return go('/login', { replace: true });
      if (auth.user) return after(ctx);
      card(el, 'إنشاء حساب', M.name ? 'انضمّ إلى ' + M.name : 'حسابٌ جديد', [makeForm([{ name: 'name', label: 'الاسم الكامل', type: 'text', required: true, auto: 'name' }, E, PW(true)], null, function (v) { return auth.signUp(v).then(function () { toast('أهلاً بك'); after(ctx); }); }, { label: 'إنشاء الحساب', wide: true }),
        h('div', { class: 'alt' }, h('span', null, 'لديك حساب؟ ', h('a', { class: 'pnx-link', href: '/login' + nx(ctx) }, 'سجّل الدخول')))]);
    }],
    '/forgot': ['استعادة كلمة المرور', function (el, ctx) {
      card(el, 'استعادة كلمة المرور', 'نرسل إلى بريدك رمزاً من 6 أرقام.', makeForm([E], null, function (v) {
        return auth.requestReset(v.email).then(function () {
          el.textContent = ''; card(el, 'أدخل الرمز', 'إن كان البريد مسجّلاً فسيصلك الرمز خلال دقيقة.', makeForm([{ name: 'code', label: 'الرمز', type: 'text', required: true, auto: 'one-time-code' }, PW(true)], null, function (x) { return auth.confirmReset({ email: v.email, code: x.code, password: x.password }).then(function () { toast('تغيّرت كلمة المرور'); after(ctx); }); }, { label: 'تعيين كلمة المرور', wide: true }));
        });
      }, { label: 'إرسال الرمز', wide: true }));
    }],
    '/invite': ['تفعيل الدعوة', function (el, ctx) {
      card(el, 'تفعيل حسابك', M.name ? 'دُعيتَ للانضمام إلى ' + M.name : '', makeForm([{ name: 'name', label: 'الاسم الكامل', type: 'text', required: true }, PW(true)], null, function (v) { return auth.__local('invite/accept', { token: ctx.query.t, name: v.name, password: v.password }).then(function () { ctx.query = {}; after(ctx); }); }, { label: 'تفعيل الحساب', wide: true }));
    }],
    '/account': ['حسابي', function (el, ctx) {
      var u = auth.user; if (!u) { ctx.stay = true; return BUILTIN['/login'][1](el, ctx); }
      var pf = Object.keys(u.profile || {}).map(function (k) { return { name: k, label: { phone: 'الهاتف', city: 'المدينة', address: 'العنوان', org: 'المؤسّسة' }[k] || k, type: 'text' }; });
      card(el, 'حسابي', u.email || '', [makeForm([{ name: 'name', label: 'الاسم الكامل', type: 'text', required: true }].concat(pf), Object.assign({}, u.profile, { name: u.name }), function (v) { var p = Object.assign({}, v); delete p.name; return auth.updateProfile({ name: v.name, profile: p }).then(function () { toast('حُفظ'); }); }, { label: 'حفظ', wide: true }),
        h('div', { class: 'alt' }, isAdmin() && h('a', { class: 'pnx-link', href: '/admin' }, 'لوحة الإدارة'), h('button', { class: 'pnx-link', onclick: logout }, 'تسجيل الخروج'))]);
      var bx = h('div', { class: 'pnx', dir: 'rtl', style: 'max-width:640px;margin:0 auto;padding:0 18px 48px' }); el.appendChild(bx);
      M.collections.filter(function (c) { return c.access.create === 'user'; }).forEach(function (c) {
        db(c.name).list({ mine: true, limit: 30 }).then(function (a) {
          if (!a.length) return; var s = c.fields.find(function (f) { return f.type === 'select'; });
          bx.appendChild(h('div', { class: 'pna-b' }, h('h3', null, c.label), a.map(function (x) { return h('div', { style: 'display:flex;gap:12px;padding:9px 0;border-top:1px solid var(--pnx-l)' }, h('span', { style: 'flex:1' }, titleOf(c.name, x)), s && x[s.name] && h('span', { class: 'pna-tag' }, optLabel(s, x[s.name])), h('small', { style: 'color:var(--pnx-t3)' }, fmtDate(x.created))); })));
        }, function () { });
      });
    }]
  };
  function optLabel(f, v) { var o = (f.options || []).find(function (x) { return x.value === v; }); return o ? o.label : v; }

  /* ───────────── لوحةُ الإدارة ───────────── */
  function adminShow() {
    var root = D.querySelector('.pna'); if (!root) { root = h('div', { class: 'pnx pna', dir: 'rtl' }); D.body.appendChild(root); }
    D.documentElement.classList.add('pnx-lock'); root.textContent = '';
    if (!isAdmin()) {
      root.style.gridTemplateColumns = 'minmax(0,1fr)'; root.style.gridTemplateRows = 'minmax(0,1fr)'; var box = h('div', { style: 'overflow:auto' }); root.appendChild(box);
      if (!auth.user) card(box, 'لوحة الإدارة', 'سجّل الدخول بحساب المدير.', [makeForm([E, PW()], null, function (v) { return auth.signIn(v); }, { label: 'دخول', wide: true }), h('div', { class: 'alt' }, h('a', { class: 'pnx-link', href: '/' }, 'العودة إلى الموقع'), h('a', { class: 'pnx-link', href: '/forgot' }, 'نسيت كلمة المرور؟'))]);
      else box.appendChild(state('هذه الصفحة للإدارة', 'حسابك ليس مديراً. اطلب من مدير الموقع منحك الصلاحيّة.', h('a', { class: 'pnx-btn', href: '/' }, 'العودة إلى الموقع')));
      return;
    }
    root.style.gridTemplateColumns = root.style.gridTemplateRows = '';
    var lk = function (p, i, l) { return h('a', { href: p, class: cur === p ? 'on' : '' }, ic(i), l); };
    var main = h('div', { class: 'pna-m' });
    root.appendChild(h('nav', { class: 'pna-nav', 'aria-label': 'الإدارة' }, h('div', { class: 'nm' }, M.name || 'الإدارة', h('small', null, 'لوحة الإدارة')), lk('/admin', 'grid', 'نظرة عامّة'), M.collections.map(function (c) { return lk('/admin/c/' + c.name, 'list', c.label); }), lk('/admin/users', 'users', 'المستخدمون والصلاحيّات'), M.settings.length ? lk('/admin/settings', 'gear', 'إعدادات الموقع') : null, h('div', { class: 'sp' }), h('a', { href: '/' }, ic('home'), 'العودة إلى الموقع'), h('button', { onclick: logout }, ic('out'), 'تسجيل الخروج')));
    root.appendChild(main);
    var m = /^\/admin\/c\/(.+)$/.exec(cur), c = m && colDef(m[1]);
    if (c) adCol(main, c); else if (cur === '/admin/users') adUsers(main); else if (cur === '/admin/settings') adSet(main); else adHome(main);
  }
  function adHead(main, title, kids) { main.appendChild(h('div', { class: 'pna-h' }, h('h1', null, title), kids)); }
  function adHome(main) {
    adHead(main, 'نظرة عامّة'); var sp = spin(); main.appendChild(sp);
    var get = PREVIEW ? Promise.all([Promise.all(M.collections.map(function (c) { return db(c.name).count().then(function (n) { return { col: c.name, n: n, week: 0 }; }); })), auth.admin.listUsers()]).then(function (r) { return { collections: r[0], users: { n: r[1].length, week: 0 }, days: [] }; }) : post(API + '/q', { op: 'stats' });
    get.then(function (d) {
      sp.remove(); var by = {}; d.collections.forEach(function (x) { by[x.col] = x; });
      var tile = function (p, l, n, wk) { return h('a', { href: p }, l, h('b', null, n || 0), wk ? h('small', null, '+' + wk + ' هذا الأسبوع') : null); };
      main.appendChild(h('div', { class: 'pna-k' }, M.collections.map(function (c) { var x = by[c.name] || {}; return tile('/admin/c/' + c.name, c.label, x.n, x.week); }), tile('/admin/users', 'المستخدمون', d.users.n, d.users.week)));
      if (d.days && d.days.length) {
        var map = {}, mx = 1, bars = []; d.days.forEach(function (x) { map[x.day] = x.n; mx = Math.max(mx, x.n); });
        for (var i = 13; i >= 0; i--) { var dt = new Date(Date.now() - i * 864e5), n = map[dt.toISOString().slice(0, 10)] || 0; bars.push(h('div', { title: fmtDate(dt) + ': ' + n }, h('i', { style: 'height:' + (n / mx * 100) + '%' }))); }
        main.appendChild(h('div', { class: 'pna-b' }, h('h3', null, 'النشاط خلال 14 يوماً'), h('div', { class: 'pna-ch', role: 'img', 'aria-label': 'العناصر المضافة يوميّاً، الأعلى ' + mx }, bars)));
      }
      M.collections.filter(function (c) { return c.access.create !== 'admin'; }).slice(0, 3).forEach(function (c) {
        db(c.name).list({ limit: 5 }).then(function (a) {
          if (!a.length) return;
          main.appendChild(h('div', { class: 'pna-b' }, h('h3', null, 'أحدث ' + c.label), a.map(function (x) { return h('a', { href: '/admin/c/' + c.name, style: 'display:flex;gap:12px;padding:9px 0;border-top:1px solid var(--pnx-l);color:inherit;text-decoration:none' }, h('span', { style: 'flex:1' }, titleOf(c.name, x)), h('small', { style: 'color:var(--pnx-t3)' }, fmtDate(x.created))); })));
        }, function () { });
      });
    }).catch(function (e) { sp.remove(); main.appendChild(state('تعذّر التحميل', e.message)); });
  }
  function cell(f, v) {
    if (v == null || v === '') return '—';
    if (f.type === 'image') return h('img', { src: v, alt: '', loading: 'lazy' });
    if (f.type === 'select') return h('span', { class: 'pna-tag' }, optLabel(f, v));
    if (f.type === 'multiselect') return [].concat(v).map(function (x) { return optLabel(f, x); }).join('، ');
    if (f.type === 'boolean') return v ? 'نعم' : 'لا';
    if (f.type === 'location') return Number(v.lat).toFixed(4) + '، ' + Number(v.lon).toFixed(4);
    if (f.type === 'date' || f.type === 'datetime') return fmtDate(v);
    if (f.type === 'number' || f.type === 'money') return Number(v).toLocaleString('en');
    if (LTR.indexOf({ phone: 'tel' }[f.type] || f.type) >= 0) return h('bdi', { dir: 'ltr' }, v);
    return String(v).slice(0, 120);
  }
  function adCol(main, c) {
    var pg = 0, q = '', flt = '', N = 25, total = 0, req = 0, sf = c.fields.find(function (f) { return f.type === 'select'; });
    var rank = function (f) { return f.name === c.titleField ? 0 : f.type === 'image' ? 1 : f.adminOnly ? 2 : 3; };
    var cols = c.fields.filter(function (f) { return f.type !== 'textarea' && f.type !== 'ref'; }).sort(function (a, b) { return rank(a) - rank(b); }).slice(0, 6);
    var box = h('div'), tm;
    adHead(main, c.label, [h('button', { class: 'pnx-btn g', onclick: function (e) { busy(e.currentTarget, exportCsv); } }, ic('dl'), 'تصدير CSV'), h('button', { class: 'pnx-btn', onclick: function () { edit(null); } }, ic('plus'), 'إضافة')]);
    main.appendChild(h('div', { class: 'pna-tb' }, h('input', { class: 'pnx-in q', type: 'search', placeholder: 'ابحث في ' + c.label + '…', 'aria-label': 'بحث', oninput: function (e) { clearTimeout(tm); tm = setTimeout(function () { q = e.target.value; pg = 0; load(); }, 300); } }),
      sf && h('select', { class: 'pnx-in', 'aria-label': sf.label, onchange: function (e) { flt = e.target.value; pg = 0; load(); } }, h('option', { value: '' }, sf.label + ': الكلّ'), (sf.options || []).map(function (o) { return h('option', { value: o.value }, o.label); }))));
    main.appendChild(box);
    function query(lim, off) { var o = { limit: lim, offset: off }; if (q) o.q = q; if (flt) { o.where = {}; o.where[sf.name] = flt; } return db(c.name).list(o); }
    function load() {
      var my = ++req; box.textContent = ''; box.appendChild(spin());
      query(N, pg * N).then(function (a) {
        if (my !== req) return; box.textContent = ''; total = a.total || 0;
        if (!a.length) { box.appendChild(state(q || flt ? 'لا نتائج مطابقة' : 'لا عناصر بعد', q || flt ? 'جرّب بحثاً آخر.' : 'ما تضيفه هنا يظهر في الموقع مباشرةً.', !q && !flt && h('button', { class: 'pnx-btn', onclick: function () { edit(null); } }, ic('plus'), 'إضافة'))); return; }
        box.appendChild(h('div', { class: 'pna-t' }, h('table', null, h('thead', null, h('tr', null, cols.map(function (f) { return h('th', null, f.label); }), h('th', null, 'أُضيف'))), h('tbody', null, a.map(function (x) {
          return h('tr', { tabindex: 0, onclick: function (e) { if (!e.target.closest('select')) edit(x); }, onkeydown: function (e) { if (e.key === 'Enter' && e.target.tagName === 'TR') edit(x); } }, cols.map(function (f) {
            if (f.type === 'select' && f.adminOnly) return h('td', null, h('select', { class: 'pnx-in', 'aria-label': f.label, onchange: function (e) { var s = e.target, p = {}; p[f.name] = s.value; busy(s, function () { return db(c.name).update(x.id, p).then(function () { x[f.name] = p[f.name]; toast('حُدِّث'); }, function (er) { s.value = x[f.name] || ''; throw er; }); }); } }, !x[f.name] && h('option', { value: '' }, '—'), (f.options || []).map(function (o) { return h('option', { value: o.value, selected: o.value === x[f.name] }, o.label); })));
            return h('td', null, cell(f, x[f.name]));
          }), h('td', null, fmtDate(x.created)));
        })))));
        if (total > N) box.appendChild(h('div', { class: 'pna-pg' }, h('button', { class: 'pnx-btn g s', disabled: pg === 0, onclick: function () { pg--; load(); } }, 'السابق'), (pg * N + 1) + '–' + Math.min(total, (pg + 1) * N) + ' من ' + total, h('button', { class: 'pnx-btn g s', disabled: (pg + 1) * N >= total, onclick: function () { pg++; load(); } }, 'التالي')));
      }).catch(function (e) { if (my !== req) return; box.textContent = ''; box.appendChild(state('تعذّر التحميل', e.message, h('button', { class: 'pnx-btn', onclick: load }, 'أعد المحاولة'))); });
    }
    function edit(x) {
      var ov = h('div', { class: 'pnx', dir: 'rtl' }), close = function () { ov.remove(); D.removeEventListener('keydown', esc); }, esc = function (e) { if (e.key === 'Escape' && !D.querySelector('.pnx-dlg')) close(); };
      var del = x && h('button', { type: 'button', class: 'pnx-btn d', onclick: function () { confirmDlg('يُحذف «' + titleOf(c.name, x) + '» نهائيّاً.', { title: 'حذف العنصر؟', yes: 'حذف', danger: true }).then(function (y) { if (y) db(c.name).remove(x.id).then(function () { toast('حُذف'); close(); load(); }, function (e) { toast(e.message, true); }); }); } }, ic('trash'), 'حذف');
      var fm = makeForm(c.fields, x, function (v) { return (x ? db(c.name).update(x.id, v) : db(c.name).add(v)).then(function () { toast('حُفظ'); close(); load(); }); }, { label: 'حفظ', extra: del });
      put(ov, [h('div', { class: 'pnx-ov', style: 'z-index:110000', onclick: close }), h('aside', { class: 'pnx-side', role: 'dialog', 'aria-label': 'تحرير' }, h('header', null, h('h3', null, x ? titleOf(c.name, x) : 'إضافة ' + (c.one || 'عنصر')), h('button', { class: 'pnx-btn g s i', 'aria-label': 'إغلاق', onclick: close }, ic('x'))), h('div', { class: 'bd' }, fm))]);
      D.body.appendChild(ov); D.addEventListener('keydown', esc); var f = fm.querySelector('input,select,textarea'); if (f) f.focus();
    }
    function exportCsv() {
      var all = [], next = function (o) { return query(500, o).then(function (a) { all = all.concat(a); return a.length === 500 && o < 10000 ? next(o + 500) : all; }); };
      return next(0).then(function () {
        // خليّةٌ تبدأ بـ = + - @ قد تُنفَّذ صيغةً في Excel ⇒ تُسبَق بفاصلةٍ عليا
        var esc = function (v) { v = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); if (/^[=+\-@\t]/.test(v) && isNaN(Number(v))) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
        var csv = '﻿' + [c.fields.map(function (f) { return esc(f.label); }).join(',')].concat(all.map(function (x) { return c.fields.map(function (f) { return esc(x[f.name]); }).join(','); })).join('\r\n');
        var u = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), a = h('a', { href: u, download: c.name + '.csv' }); D.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 3000);
      });
    }
    load();
  }
  function adUsers(main) {
    var box = h('div'), RO = [{ id: 'admin', label: 'مدير' }].concat(M.roles, [{ id: 'user', label: 'مستخدم' }]), rl = function (id) { var r = RO.find(function (x) { return x.id === id; }); return r ? r.label : id; };
    adHead(main, 'المستخدمون والصلاحيّات', h('button', { class: 'pnx-btn', onclick: invite }, ic('plus'), 'دعوة مدير')); main.appendChild(box);
    function load() {
      box.textContent = ''; box.appendChild(spin());
      auth.admin.listUsers().then(function (us) {
        box.textContent = '';
        box.appendChild(h('div', { class: 'pna-t' }, h('table', null, h('thead', null, h('tr', null, ['الاسم', 'البريد', 'الصلاحيّة', 'الحالة', 'آخر دخول', ''].map(function (t) { return h('th', null, t); }))), h('tbody', null, us.map(function (u) {
          var me = u.id === auth.user.id;
          return h('tr', { style: 'cursor:default' }, h('td', null, u.name, me && h('small', { style: 'color:var(--pnx-t3)' }, ' (أنت)')), h('td', null, h('bdi', { dir: 'ltr' }, u.email)),
            h('td', null, u.owner ? h('span', { class: 'pna-tag ok' }, 'المالك') : me ? rl(u.role) : h('select', { class: 'pnx-in', 'aria-label': 'صلاحيّة ' + u.name, onchange: function (e) {
              var s = e.target, r = s.value;
              confirmDlg(r === 'admin' ? 'سيستطيع ' + u.name + ' إدارة كلّ محتوى الموقع ومستخدميه.' : 'تصير صلاحيّة ' + u.name + ': ' + rl(r) + '.', { title: r === 'admin' ? 'منح صلاحيّة المدير؟' : 'تغيير الصلاحيّة؟' }).then(function (y) { if (!y) { s.value = u.role; return; } auth.admin.setRole(u.id, r).then(function () { u.role = r; toast('تغيّرت الصلاحيّة'); }, function (x) { s.value = u.role; toast(x.message, true); }); });
            } }, RO.map(function (r) { return h('option', { value: r.id, selected: r.id === u.role }, r.label); }))),
            h('td', null, h('span', { class: 'pna-tag' + (u.disabled ? '' : ' ok') }, u.disabled ? 'موقوف' : 'فعّال')), h('td', null, u.last ? fmtDate(u.last) : '—'),
            h('td', null, !me && !u.owner && h('div', { class: 'pnx-row', style: 'flex-wrap:nowrap' }, h('button', { class: 'pnx-btn g s', onclick: function (e) { busy(e.currentTarget, function () { return auth.admin.setDisabled(u.id, !u.disabled).then(load); }); } }, u.disabled ? 'تفعيل' : 'إيقاف'), auth.user.owner && !u.disabled && h('button', { class: 'pnx-btn g s', onclick: function () { transfer(u); } }, 'نقل الملكيّة'))));
        })))));
      }).catch(function (e) { box.textContent = ''; box.appendChild(state('تعذّر التحميل', e.message)); });
    }
    function invite() {
      var bd = h('div'), close;
      bd.appendChild(makeForm([E, { name: 'role', label: 'الصلاحيّة', type: 'select', required: true, default: 'admin', options: RO.filter(function (r) { return r.id !== 'user'; }).map(function (r) { return { value: r.id, label: r.label }; }) }], null, function (v) {
        return auth.__local('invite', v, true).then(function (d) {
          bd.textContent = ''; var inp = h('input', { class: 'pnx-in', readonly: true, dir: 'ltr', value: d.link, 'aria-label': 'رابط الدعوة' });
          put(bd, [h('p', null, d.sent ? 'أُرسلت الدعوة إلى ' + v.email + '. ويمكنك إرسال هذا الرابط له مباشرةً:' : 'أرسل هذا الرابط إلى ' + v.email + ' — صالحٌ 7 أيّام ولمرّةٍ واحدة:'), inp, h('div', { class: 'pnx-row e', style: 'margin-top:14px' }, h('button', { class: 'pnx-btn', onclick: function () { inp.select(); (w.navigator.clipboard ? w.navigator.clipboard.writeText(d.link) : Promise.reject()).catch(function () { D.execCommand('copy'); }).then(function () { toast('نُسخ الرابط'); close(); }); } }, 'نسخ الرابط'))]);
        });
      }, { label: 'إنشاء الدعوة', wide: true }));
      close = dialog('دعوة مدير أو عضو', bd);
    }
    function transfer(u) {
      var close, bd = h('div', null, h('p', null, 'يصير ' + u.name + ' مالك الموقع، وتبقى أنت مديراً. لا تستطيع استعادة الملكيّة إلّا إن أعادها هو.'), makeForm([Object.assign(PW(), { label: 'كلمة مرورك للتأكيد' })], null, function (v) { return auth.__local('transfer', { id: u.id, password: v.password }, true).then(function () { close(); toast('نُقلت الملكيّة'); load(); }); }, { label: 'نقل الملكيّة', wide: true }));
      close = dialog('نقل الملكيّة', bd);
    }
    load();
  }
  function adSet(main) {
    adHead(main, 'إعدادات الموقع'); var sp = spin(); main.appendChild(sp);
    settings(true).then(function (s) { sp.remove(); main.appendChild(h('div', { class: 'pna-b', style: 'max-width:640px' }, makeForm(M.settings, s, function (v) { return db('_settings').update('site', v).then(function () { return settings(true); }).then(function () { toast('حُفظت الإعدادات'); fillSlots(); }); }, { label: 'حفظ الإعدادات' }))); });
  }

  /* ───────────── الخرائط والملاحة ───────────── */
  var LF = null, ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
  function leaflet() {
    if (w.L && w.L.map) return Promise.resolve(w.L);
    if (!LF) LF = new Promise(function (ok, no) {
      D.head.appendChild(h('link', { rel: 'stylesheet', href: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css' }));
      var s = h('script', { src: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js' }); s.onload = function () { ok(w.L); }; s.onerror = function () { LF = null; no(new Error('تعذّر تحميل الخريطة')); }; D.head.appendChild(s);
    });
    return LF;
  }
  var streets = function (L) { return L.tileLayer(ESRI + 'World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19, attribution: 'Esri' }); };
  var sat = function (L) { return L.tileLayer(ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 18, attribution: 'Esri' }); };
  function locate() { return new Promise(function (ok, no) { if (!w.navigator.geolocation) return no(); w.navigator.geolocation.getCurrentPosition(function (p) { ok({ lat: p.coords.latitude, lon: p.coords.longitude }); }, no, { enableHighAccuracy: true, timeout: 9000, maximumAge: 20000 }); }); }
  function pick(val) {
    return leaflet().then(function (L) {
      return new Promise(function (ok) {
        var el = h('div', { class: 'pnx-pm' }), p = val || null, mk, map, done = false, fin = function (v) { if (!done) { done = true; if (map) map.remove(); ok(v); } };
        dialog('حدّد الموقع', h('div', null, h('p', null, 'انقر على الخريطة لتثبيت النقطة.'), el), function (cl) {
          return [h('button', { class: 'pnx-btn g', onclick: function () { locate().then(function (q) { if (done) return; map.setView([q.lat, q.lon], 16); set(q); }, function () { toast('تعذّر تحديد موقعك', true); }); } }, ic('target'), 'موقعي'), h('button', { class: 'pnx-btn', onclick: function () { if (!p) return toast('انقر على الخريطة أولاً', true); fin(p); cl(); } }, 'تأكيد')];
        });
        new MutationObserver(function (_, ob) { if (!el.isConnected) { ob.disconnect(); fin(null); } }).observe(D.body, { childList: true });
        map = L.map(el).setView(p ? [p.lat, p.lon] : [31.95, 35.23], p ? 16 : 9); streets(L).addTo(map);
        function set(q) { p = { lat: q.lat, lon: q.lon }; if (mk) mk.setLatLng([p.lat, p.lon]); else mk = L.circleMarker([p.lat, p.lon], { radius: 9, color: '#fff', weight: 3, fillColor: '#d92d20', fillOpacity: 1 }).addTo(map); }
        if (p) set(p); map.on('click', function (e) { set({ lat: e.latlng.lat, lon: e.latlng.lng }); }); setTimeout(function () { if (!done) map.invalidateSize(); }, 60);
      });
    });
  }
  var R = Math.PI / 180;
  function dist(a, b) { var x = (b[0] - a[0]) * R * Math.cos((a[1] + b[1]) / 2 * R), y = (b[1] - a[1]) * R; return Math.sqrt(x * x + y * y) * 6371000; }
  function bearing(a, b) { var y = Math.sin((b[0] - a[0]) * R) * Math.cos(b[1] * R), x = Math.cos(a[1] * R) * Math.sin(b[1] * R) - Math.sin(a[1] * R) * Math.cos(b[1] * R) * Math.cos((b[0] - a[0]) * R); return (Math.atan2(y, x) / R + 360) % 360; }
  function snap(p, cs, from, to) {   // أقربُ نقطةٍ على المسار ضمن نافذةٍ من القطع
    var best = { d: Infinity }, kx = Math.cos(p[1] * R);
    for (var i = Math.max(0, from); i < Math.min(cs.length - 1, to); i++) {
      var a = cs[i], b = cs[i + 1], dx = (b[0] - a[0]) * kx, dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * kx * dx + (p[1] - a[1]) * dy) / l)) : 0, q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], d = dist(p, q);
      if (d < best.d) best = { d: d, i: i, p: q };
    }
    return best;
  }
  var mtr = function (m) { return m >= 1000 ? (m / 1000).toFixed(m >= 10000 ? 0 : 1) + ' كم' : Math.max(0, Math.round(m / 10) * 10) + ' م'; };
  var mins = function (m) { m = Math.max(1, Math.round(m)); return m < 60 ? m + ' دقيقة' : Math.floor(m / 60) + ' س ' + (m % 60 ? (m % 60) + ' د' : ''); };
  var ROT = { 9: 45, 10: 90, 11: 135, 12: 180, 13: 180, 14: -135, 15: -90, 16: -45, 18: 45, 19: -45, 20: 45, 21: -45, 23: 30, 24: -30 };
  function turnIcon(t, s) { var e = ic(t === 4 || t === 5 || t === 6 ? 'flag' : t === 26 || t === 27 ? 'round' : 'arrow', s); if (ROT[t]) e.style.transform = 'rotate(' + ROT[t] + 'deg)'; return e; }
  function speak(tx) { try { if (!w.speechSynthesis) return; var u = new SpeechSynthesisUtterance(tx); u.lang = 'ar'; var v = w.speechSynthesis.getVoices().find(function (x) { return /^ar/i.test(x.lang); }); if (v) u.voice = v; w.speechSynthesis.cancel(); w.speechSynthesis.speak(u); } catch (e) { /* */ } }
  function ll(p) { if (!p) return null; if (Array.isArray(p)) p = { lat: p[0], lon: p[1] }; return { lat: Number(p.lat), lon: Number(p.lon != null ? p.lon : p.lng), name: p.name }; }
  function route(a, b, mode) {
    return fetch(ROUTE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ locations: [{ lat: a.lat, lon: a.lon }, { lat: b.lat, lon: b.lon }], costing: mode || 'auto' }) })
      .then(function (r) { return r.json(); }).catch(function () { throw new Error('تعذّر الاتّصال بخدمة المسارات'); }).then(function (d) {
        if (!d || !d.ok) throw new Error((d && (d.message || d.reason || d.error)) || 'تعذّر حساب المسار');
        var cs = d.geometry.coordinates, cum = [0]; for (var i = 1; i < cs.length; i++) cum.push(cum[i - 1] + dist(cs[i - 1], cs[i]));
        var acc = 0; d.steps.forEach(function (s) { s.m = s.at != null && cum[s.at] != null ? cum[s.at] : acc; acc += (s.distance_km || 0) * 1000; });
        d.coords = cs; d.cum = cum; d.total = cum[cum.length - 1] || 0; return d;
      });
  }
  /* PN.nav.open({ to:{lat,lon,name}, from?, mode?:'auto'|'pedestrian'|'bicycle' }) — معاينةُ المسار ثمّ ملاحةٌ حيّة خطوةً بخطوة */
  function navOpen(o) {
    var to = ll(o && (o.to || o)); if (!to || !isFinite(to.lat) || !isFinite(to.lon)) { toast('لا موقع محدَّد لهذا المكان', true); return Promise.resolve(); }
    var was = D.documentElement.classList.contains('pnx-lock');
    return leaflet().then(function (L) {
      var from = ll(o.from), mode = o.mode || 'auto', rt = null, live = false, voice = true, follow = true, watch = null, wl = null, sim = null, idx = 0, off = 0, said = {}, lastP = null, rerouting = false, satOn = false, dead = false, req = 0, hd = 0;
      var mapEl = h('div', { class: 'pnv-map' }), top = h('div', { class: 'pnv-top', 'aria-live': 'polite' }), bot = h('div', { class: 'pnv-bot' }), fab = h('div', { class: 'pnv-fab' });
      var root = h('div', { class: 'pnx pnv', dir: 'rtl', role: 'dialog', 'aria-label': 'الملاحة' }, mapEl, top, fab, bot); D.body.appendChild(root); D.documentElement.classList.add('pnx-lock');
      var map = L.map(mapEl, { zoomControl: false }).setView([to.lat, to.lon], 14), base = streets(L).addTo(map);
      var tip = h('span', null, to.name || 'الوجهة');
      L.circleMarker([to.lat, to.lon], { radius: 10, color: '#fff', weight: 3, fillColor: '#d92d20', fillOpacity: 1 }).addTo(map).bindTooltip(tip, { direction: 'top' });
      var acc = getComputedStyle(D.documentElement).getPropertyValue('--accent').trim() || '#1f5fd6'; if (!/^#[0-9a-f]{3,8}$|^(rgb|hsl)a?\([\d\s.,%/]+\)$/i.test(acc)) acc = '#1f5fd6';
      var line = null, cas = null, me = null;
      var fb = function (i, l, f) { return h('button', { 'aria-label': l, title: l, onclick: f }, ic(i, 21)); };
      var vb = fb('vol', 'الصوت', function () { voice = !voice; vb.textContent = ''; vb.appendChild(ic(voice ? 'vol' : 'mute', 21)); if (!voice && w.speechSynthesis) w.speechSynthesis.cancel(); });
      put(fab, [fb('x', 'إغلاق', close), fb('target', 'موقعي', function () { follow = true; if (lastP) map.setView([lastP[1], lastP[0]], Math.max(16, map.getZoom())); else if (from) map.setView([from.lat, from.lon], 16); }), fb('layers', 'نوع الخريطة', function () { satOn = !satOn; map.removeLayer(base); base = (satOn ? sat(L) : streets(L)).addTo(map); }), vb]);
      map.on('dragstart', function () { follow = false; });
      map.on('click', function (e) { if (!live && !from) { from = { lat: e.latlng.lat, lon: e.latlng.lng }; calc(); } });
      var key = function (e) { if (e.key === 'Escape') close(); }; D.addEventListener('keydown', key);
      function close() { if (dead) return; dead = true; stop(); D.removeEventListener('keydown', key); map.remove(); root.remove(); if (!was) D.documentElement.classList.remove('pnx-lock'); }
      function stop() { live = false; if (watch != null) { w.navigator.geolocation.clearWatch(watch); watch = null; } clearInterval(sim); sim = null; if (wl) { wl.release().catch(function () { }); wl = null; } if (w.speechSynthesis) w.speechSynthesis.cancel(); }
      function banner(i, b, t) { top.textContent = ''; put(top, [h('span', { class: 'dr' }, i), h('div', null, b && h('b', null, b), h('span', { class: 'tx' }, t))]); }
      function marker(p, dir) { if (dir != null) hd = dir; var icn = L.divIcon({ html: '<div class="pnv-me"><svg width="34" height="34" viewBox="0 0 24 24" style="transform:rotate(' + hd + 'deg)"><path d="M12 2 20 21 12 16.5 4 21Z" fill="' + acc + '" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg></div>', className: '', iconSize: [34, 34], iconAnchor: [17, 17] }); if (me) { me.setLatLng([p[1], p[0]]); me.setIcon(icn); } else me = L.marker([p[1], p[0]], { icon: icn, interactive: false, zIndexOffset: 900 }).addTo(map); }
      function wipe() { if (line) { map.removeLayer(line); map.removeLayer(cas); line = cas = null; } }
      function draw() { wipe(); var pts = rt.coords.map(function (c) { return [c[1], c[0]]; }); cas = L.polyline(pts, { color: '#fff', weight: 11, opacity: 0.95 }).addTo(map); line = L.polyline(pts, { color: acc, weight: 7, opacity: 0.95 }).addTo(map); }
      function segs() { return h('div', { class: 'pnv-seg' }, [['auto', 'car', 'سيّارة'], ['pedestrian', 'walk', 'مشياً'], ['bicycle', 'bike', 'درّاجة']].map(function (x) { return h('button', { class: mode === x[0] ? 'on' : '', 'aria-pressed': String(mode === x[0]), onclick: function () { mode = x[0]; calc(); } }, ic(x[1]), x[2]); })); }
      function calc() {
        bot.__s = null;
        if (!from) { wipe(); banner(ic('pin', 30), null, 'انقر على الخريطة لاختيار نقطة الانطلاق'); bot.textContent = ''; put(bot, h('div', { class: 'pnv-sum' }, h('div', { class: 't' }, h('b', null, to.name || 'الوجهة'), h('span', null, 'لم نتمكّن من تحديد موقعك تلقائيّاً')), h('button', { class: 'pnx-btn g', onclick: begin }, 'أعد المحاولة'))); return; }
        var my = ++req; banner(ic('pin', 30), null, 'جارٍ حساب المسار…'); bot.textContent = ''; put(bot, [segs(), spin()]); marker([from.lon, from.lat]);
        route(from, to, mode).then(function (d) { if (dead || my !== req) return; rt = d; overview(); }, function (e) { if (dead || my !== req) return; wipe(); banner(ic('x', 30), null, e.message); bot.textContent = ''; put(bot, [segs(), h('div', { class: 'pnx-row' }, h('button', { class: 'pnx-btn', onclick: calc }, 'أعد المحاولة'), h('button', { class: 'pnx-btn g', onclick: function () { from = null; calc(); } }, 'تغيير نقطة الانطلاق'))]); });
      }
      function overview() {
        draw(); var H = root.clientHeight; bot.__s = null; bot.textContent = '';
        banner(turnIcon(rt.steps[0] && rt.steps[0].type, 34), mtr(rt.total), 'إلى ' + (to.name || 'وجهتك'));
        put(bot, [segs(), h('div', { class: 'pnv-sum' }, h('div', { class: 't' }, h('b', null, mins(rt.duration_min)), h('span', null, mtr(rt.total) + ' · الوصول ' + eta(rt.duration_min))), h('button', { class: 'pnx-btn g i', title: 'محاكاة المسير', 'aria-label': 'محاكاة المسير', onclick: function () { go2(true); } }, ic('play')), h('button', { class: 'pnx-btn', onclick: function () { go2(false); } }, 'ابدأ الملاحة')),
          h('div', { class: 'pnv-st' }, h('ul', null, rt.steps.map(function (s) { return h('li', null, turnIcon(s.type, 20), h('span', null, s.instruction), s.distance_km > 0 && h('i', null, mtr(s.distance_km * 1000))); })))]);
        map.fitBounds(line.getBounds(), { paddingTopLeft: [40, 105], paddingBottomRight: [40, Math.min(bot.offsetHeight + 20, H * 0.5)] });
      }
      function eta(m) { return new Date(Date.now() + m * 60000).toLocaleTimeString('ar-u-nu-latn', { hour: 'numeric', minute: '2-digit' }); }
      function go2(simulate) {
        if (!simulate && !w.navigator.geolocation) { toast('المتصفّح لا يدعم تحديد الموقع', true); return; }
        live = true; follow = true; idx = 0; off = 0; said = {}; lastP = null;
        try { if (w.navigator.wakeLock) w.navigator.wakeLock.request('screen').then(function (x) { if (dead || !live) x.release(); else wl = x; }, function () { }); } catch (e) { /* */ }
        map.setView([rt.coords[0][1], rt.coords[0][0]], 17); if (voice && rt.steps[0]) speak(rt.steps[0].instruction);
        if (simulate) {
          var d = 0, sp = Math.max(14, rt.total / 60), step = function () { var i = 1; while (i < rt.cum.length - 1 && rt.cum[i] < d) i++; var a = rt.coords[i - 1], b = rt.coords[i], t = Math.min(1, Math.max(0, (d - rt.cum[i - 1]) / ((rt.cum[i] - rt.cum[i - 1]) || 1))); tick([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], 5, bearing(a, b)); };
          sim = setInterval(function () { d += sp * 0.25; step(); }, 250); step();
        } else watch = w.navigator.geolocation.watchPosition(function (p) { tick([p.coords.longitude, p.coords.latitude], p.coords.accuracy, p.coords.heading); }, function (e) {
          if (e.code === 1) { stop(); overview(); toast('اسمح للمتصفّح بالوصول إلى موقعك لبدء الملاحة', true); } else toast('إشارة الموقع ضعيفة…');
        }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
      }
      function tick(p, accu, heading) {
        if (!live || dead) return;
        var s = snap(p, rt.coords, idx - 3, idx + 60); if (s.d > 60) s = snap(p, rt.coords, 0, rt.coords.length);
        if (!(s.d < Infinity)) return;
        var dir = heading != null && !isNaN(heading) ? heading : lastP && dist(lastP, p) > 4 ? bearing(lastP, p) : null;
        lastP = s.d < 35 ? s.p : p; marker(lastP, dir);
        if (follow) map.setView([lastP[1], lastP[0]], Math.max(16, map.getZoom()), { animate: true, duration: 0.3 });
        if (!bot.__s) { bot.__s = h('div', { class: 't' }, h('b'), h('span')); bot.textContent = ''; put(bot, h('div', { class: 'pnv-sum' }, bot.__s, h('button', { class: 'pnx-btn d', onclick: function () { stop(); overview(); } }, 'إيقاف'))); }
        if (s.d > Math.max(50, Math.min(accu || 0, 90)) && !sim) {
          if (++off >= 3 && !rerouting) { rerouting = true; banner(ic('round', 34), null, 'خرجتَ عن المسار — نعيد الحساب…'); route({ lat: p[1], lon: p[0] }, to, mode).then(function (d) { if (dead || !live) return; rt = d; idx = 0; off = 0; said = {}; draw(); if (voice) speak('أُعيد حساب المسار'); }, function () { }).then(function () { setTimeout(function () { rerouting = false; }, 4000); }); }
          return;
        }
        off = 0; idx = s.i;
        var along = rt.cum[s.i] + dist(rt.coords[s.i], s.p), left = Math.max(0, rt.total - along), k = rt.steps.findIndex(function (x, i) { return i > 0 && x.m > along + 8; }), nxs = k >= 0 ? rt.steps[k] : null;
        if (left < 25) { stop(); banner(ic('flag', 34), 'وصلت', to.name || 'هذه وجهتك'); if (voice) speak('وصلتَ إلى وجهتك'); bot.textContent = ''; put(bot, h('button', { class: 'pnx-btn w', onclick: close }, 'إنهاء')); return; }
        var dn = nxs ? nxs.m - along : left; banner(turnIcon(nxs ? nxs.type : 4, 36), mtr(dn), nxs ? nxs.instruction : 'تابع إلى وجهتك');
        if (nxs && voice) { var near = mode === 'auto' ? 90 : 30, far = mode === 'auto' ? 400 : 120; if (dn < near && !said[k + 'n']) { said[k + 'n'] = said[k + 'f'] = 1; speak(nxs.instruction); } else if (dn < far && !said[k + 'f']) { said[k + 'f'] = 1; speak('بعد ' + mtr(dn).replace(' م', ' متر').replace('متر', dn >= 1000 ? 'كيلومتر' : 'متر') + '، ' + nxs.instruction); } }
        var lm = rt.duration_min * (left / (rt.total || 1));
        bot.__s.firstChild.textContent = mins(lm); bot.__s.lastChild.textContent = mtr(left) + ' · الوصول ' + eta(lm);
      }
      function begin() { banner(ic('target', 30), null, 'نحدّد موقعك…'); locate().then(function (p) { if (dead || from) return; from = p; calc(); }, function () { if (!dead && !from) calc(); }); }
      if (from) calc(); else begin();
    }).catch(function (e) { toast(e.message, true); });
  }

  Object.assign(PN, { app: M, page: page, start: start, go: go, db: db, form: form, settings: settings, upload: upload, pick: pick, toast: toast, confirm: confirmDlg, dialog: dialog, state: state, isAdmin: isAdmin, nav: { open: navOpen, route: function (a, b, m) { return route(ll(a), ll(b), m); } } });
  // لم يُستدعَ PN.start()؟ نبدأ وحدنا: صفحاتُ الحساب والإدارة تعمل في كلّ الأحوال
  var auto = function () { setTimeout(function () { if (D.getElementById('pn-app')) start(); }, 60); };
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', auto); else auto();
})(window);
