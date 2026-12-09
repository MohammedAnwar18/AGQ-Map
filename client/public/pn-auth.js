/*! PalNovaa Auth SDK v1 — https://palnovaa.com/pn-auth.js
 *  حساباتٌ خاصّة بتطبيقك (شاشتك وهويّتك: PN.auth.signUp/signIn) أو الدخول بحساب PalNovaa (PN.auth.login)،
 *  + بياناتٌ سحابيّة بصلاحيّات (خاصّة / مشتركة). كلماتُ المرور تُحفَظ مشفّرةً على الخادم ولا يراها التطبيق.
 *
 *  <script src="https://palnovaa.com/pn-auth.js"></script>
 *  const user = await PN.auth.ready;          // المستخدم أو null
 *  PN.auth.login();  PN.auth.logout();  PN.auth.require();   PN.auth.onChange(u => …)
 *  const notes = PN.data.private('notes');    // لكلّ مستخدمٍ بياناته (تتطلّب دخولاً)
 *  const posts = PN.data.shared('posts');     // مشتركة؛ ما يُنشئه المسجَّل لا يعدّله غيرُه
 *  await notes.add({...}); await notes.list(); await notes.update(id,{...}); await notes.remove(id)
 *
 *  const r = await PN.fn('orders', {...})      // دالّة خادم server/orders.js تُنفَّذ معزولةً
 *  داخل معاينة المحرّك (بيئةٌ معزولة بلا نطاق) يعمل «وضع المعاينة»: مستخدمٌ تجريبيّ
 *  وتخزينٌ مؤقّت في الذاكرة، فيعمل التطبيق كاملاً قبل النشر.
 */
(function (w) {
  'use strict';
  if (w.PN && w.PN.auth && w.PN.__v === 1) return;
  var AUTH = 'https://palnovaa.com';
  var host = (w.location && w.location.hostname || '').toLowerCase();
  var m = /^([a-z0-9]{5,12})\.palnovaa\.com$/.exec(host);
  // دومينٌ خاصّ: اسمُ التطبيق يُحقَن عند النشر (والخادمُ يتحقّق أنّ الدومين لهذا التطبيق). إطارٌ معزول ⇒ معاينة
  var SLUG = w.origin === 'null' ? null : m ? m[1] : (/^[a-z0-9]{5,12}$/.test(w.__PN_APP || '') ? w.__PN_APP : null);
  var MANAGED = !!(w.document && w.document.getElementById('pn-app'));
  var PREVIEW = !SLUG;
  var KEY = 'pn_auth_v1';
  var subs = [];

  /* ---------- تخزينٌ آمن (المعاينة بلا localStorage) ---------- */
  var mem = {};
  var store = {
    get: function (k) { try { return w.localStorage.getItem(k); } catch (e) { return mem[k] || null; } },
    set: function (k, v) { try { w.localStorage.setItem(k, v); } catch (e) { mem[k] = v; } },
    del: function (k) { try { w.localStorage.removeItem(k); } catch (e) { delete mem[k]; } },
  };
  var session = null;
  function load() {
    try { var s = JSON.parse(store.get(KEY) || 'null'); if (s && s.token && s.expires > Date.now() + 30000) return s; } catch (e) { /* */ }
    store.del(KEY); return null;
  }
  function emit() { var u = auth.user; subs.forEach(function (f) { try { f(u); } catch (e) { /* */ } }); }
  function rand() { var a = new Uint8Array(16); (w.crypto || w.msCrypto).getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }

  /* ---------- الدخول ---------- */
  var auth = {
    user: null,
    preview: PREVIEW,
    app: SLUG,
    ready: null,
    token: function () { return session && session.expires > Date.now() ? session.token : null; },
    login: function (opts) {
      opts = opts || {};
      if (PREVIEW) {
        // وضع المعاينة: مستخدمٌ تجريبيّ فوريّ (الدخول الحقيقيّ يعمل بعد النشر)
        session = { token: null, preview: true, expires: Date.now() + 864e5, user: { id: 'u_preview', name: opts.previewName || 'مستخدم تجريبيّ', username: 'preview', picture: null } };
        auth.user = session.user; store.set(KEY, JSON.stringify(session)); emit();
        return Promise.resolve(auth.user);
      }
      var state = rand();
      store.set(KEY + '_state', state);
      var back = opts.redirect || (w.location.origin + w.location.pathname + w.location.search);
      store.set(KEY + '_back_hash', opts.redirect ? '' : (w.location.hash || ''));
      w.location.assign(AUTH + '/app-login?app=' + encodeURIComponent(SLUG) + '&redirect=' + encodeURIComponent(back) + '&state=' + state);
      return new Promise(function () {});
    },
    logout: function () {
      session = null; auth.user = null; store.del(KEY); emit();
      return Promise.resolve();
    },
    /* ---------- حساباتٌ خاصّة بالتطبيق: شاشتك أنت (اسمك وهويّتك)، بلا أيّ تحويلٍ لموقعٍ آخر ----------
     *  await PN.auth.signUp({ email, password, name, profile:{ phone, city, … } })
     *  await PN.auth.signIn({ email, password })
     *  await PN.auth.requestReset(email)  →  await PN.auth.confirmReset({ email, code, password })
     *  await PN.auth.updateProfile({ name, profile })
     *  المستخدم: { id, name, email, role:'admin'|'user'|…, profile, provider:'local' } — أوّلُ حسابٍ في التطبيق admin.
     *  الأخطاء: e.code ∈ invalid_email | weak_password | email_taken | bad_credentials | invalid_code | rate_limited | unauthenticated
     *  وe.message رسالةٌ عربيّة جاهزة للعرض. */
    signUp: function (o) { return local('signup', o); },
    signIn: function (o) { return local('signin', o); },
    requestReset: function (email) { return local('reset/request', { email: email }).then(function () { return true; }); },
    confirmReset: function (o) { return local('reset/confirm', o); },
    updateProfile: function (o) { return local('profile', o, true); },
    admin: {
      listUsers: function () { return local('users', {}, true).then(function (d) { return d.users || []; }); },
      setRole: function (id, role) { return local('role', { id: id, role: role }, true).then(function (d) { return d.user; }); },
      setDisabled: function (id, disabled) { return local('role', { id: id, disabled: !!disabled }, true).then(function (d) { return d.user; }); },
    },
    __local: function (op, o, withToken) { return local(op, o, withToken); },
    // المعاينة وحدها: التنقّلُ بين زائرٍ وعميلٍ ومدير لرؤية التطبيق كما يراه كلٌّ منهم
    previewAs: function (role) {
      if (!PREVIEW) return;
      if (!role) { auth.logout(); return; }
      var em = role + '@preview.app', a = pvAcc[em] || (pvAcc[em] = { id: 'u_pv_' + role, email: em, password: '12345678', name: role === 'admin' ? 'مدير الموقع' : 'عميل', profile: {}, role: role, owner: role === 'admin' });
      if (role === 'admin' && !pvAcc['user@preview.app']) pvAcc['user@preview.app'] = { id: 'u_pv_user', email: 'user@preview.app', password: '12345678', name: 'عميل', profile: {}, role: 'user' };
      setSession({ token: null, expires: Date.now() + 864e5, user: pvUser(a) });
    },
    onChange: function (f) { subs.push(f); return function () { subs = subs.filter(function (x) { return x !== f; }); }; },
    // يحمي صفحةً/قسماً: إن لم يكن مسجَّلاً يُحوَّل للدخول
    require: function (opts) {
      return auth.ready.then(function (u) { return u || auth.login(opts); });
    },
  };

  var MSG = {
    invalid_email: 'البريد الإلكترونيّ غير صالح', weak_password: 'كلمة المرور 8 أحرفٍ على الأقلّ', email_taken: 'هذا البريد مسجَّلٌ مسبقاً — سجّل الدخول بدلاً من ذلك',
    bad_credentials: 'البريد أو كلمة المرور غير صحيحة', invalid_code: 'الرمز غير صحيح أو انتهت صلاحيّته', rate_limited: 'محاولاتٌ كثيرة — انتظر قليلاً ثمّ أعد المحاولة',
    unauthenticated: 'يلزم تسجيل الدخول', forbidden: 'لا تملك صلاحيّة هذا الإجراء', not_found: 'غير موجود', signup_closed: 'التسجيل مغلقٌ حاليّاً', owner_only: 'هذا الإجراء لمالك الموقع وحده', owner_protected: 'لا يمكن تعديل حساب المالك', wrong_password: 'كلمة المرور غير صحيحة', invalid_invite: 'الدعوة غير صالحة أو انتهت مدّتها', cannot_demote_self: 'لا يمكنك سحب صلاحيّة المدير من نفسك', server: 'تعذّر الاتّصال بالخادم — أعد المحاولة',
  };
  function fail(code) { var e = new Error(MSG[code] || MSG.server); e.code = code || 'server'; return e; }
  function setSession(d) { session = { token: d.token, expires: d.expires, user: d.user }; auth.user = d.user; store.set(KEY, JSON.stringify(session)); emit(); return d.user; }
  /* المعاينة: حساباتٌ في الذاكرة بنفس السلوك (والرمز 123456 لاستعادة كلمة المرور) */
  var pvAcc = {};
  function pvUser(a) { return { id: a.id, name: a.name, email: a.email, role: a.role, owner: !!a.owner, disabled: !!a.disabled, profile: a.profile || {}, username: null, picture: null, provider: 'local' }; }
  function previewLocal(op, o) {
    o = o || {};
    var email = String(o.email || '').trim().toLowerCase();
    var EM = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    var ok = function (a) { setSession({ token: null, expires: Date.now() + 864e5, user: pvUser(a) }); return Promise.resolve(auth.user); };
    if (op === 'signup') {
      if (!EM.test(email)) return Promise.reject(fail('invalid_email'));
      if (String(o.password || '').length < 8) return Promise.reject(fail('weak_password'));
      if (pvAcc[email]) return Promise.reject(fail('email_taken'));
      var first = !Object.keys(pvAcc).length;
      pvAcc[email] = { id: 'u_pv' + Math.random().toString(16).slice(2, 12), email: email, password: o.password, name: o.name || email.split('@')[0], profile: o.profile || {}, role: first && !MANAGED ? 'admin' : 'user' };
      return ok(pvAcc[email]);
    }
    if (op === 'signin') { var a = pvAcc[email]; return a && a.password === o.password ? ok(a) : Promise.reject(fail('bad_credentials')); }
    if (op === 'reset/request') return Promise.resolve({ ok: true });
    if (op === 'reset/confirm') { var b = pvAcc[email]; if (!b || String(o.code) !== '123456') return Promise.reject(fail('invalid_code')); b.password = o.password; return ok(b); }
    var me = auth.user && Object.keys(pvAcc).map(function (k) { return pvAcc[k]; }).find(function (x) { return x.id === auth.user.id; });
    if (!me) return Promise.reject(fail('unauthenticated'));
    if (op === 'profile') { if (o.name != null) me.name = o.name; if (o.profile) me.profile = Object.assign({}, me.profile, o.profile); return ok(me); }
    if (me.role !== 'admin') return Promise.reject(fail('forbidden'));
    var all = Object.keys(pvAcc).map(function (k) { return pvAcc[k]; });
    if (op === 'invite') return Promise.resolve({ ok: true, sent: false, link: 'يعمل رابط الدعوة بعد النشر' });
    if (op === 'transfer') { if (o.password !== me.password) return Promise.reject(fail('wrong_password')); all.forEach(function (x) { x.owner = x.id === o.id; if (x.owner) x.role = 'admin'; }); return ok(me); }
    if (op === 'users') return Promise.resolve({ ok: true, users: all.map(pvUser) });
    if (op === 'role') { var t = all.find(function (x) { return x.id === o.id; }); if (!t) return Promise.reject(fail('not_found')); if (o.role) t.role = o.role; if (typeof o.disabled === 'boolean') t.disabled = o.disabled; return Promise.resolve({ ok: true, user: pvUser(t) }); }
    return Promise.reject(fail('server'));
  }
  function local(op, o, withToken) {
    if (PREVIEW) return previewLocal(op, o);
    var hd = { 'content-type': 'application/json' };
    if (withToken) { var t = auth.token(); if (!t) return Promise.reject(fail('unauthenticated')); hd.authorization = 'Bearer ' + t; }
    return fetch(AUTH + '/api/appauth/local/' + op, { method: 'POST', headers: hd, body: JSON.stringify(Object.assign({}, o || {}, { app: SLUG })) })
      .then(function (r) { return r.json().catch(function () { return {}; }); }, function () { throw fail('server'); })
      .then(function (d) {
        if (!d || d.ok === false) throw fail(d && d.reason);
        if (d.token && d.user) return setSession(d);
        return d;
      });
  }

  auth.ready = (function () {
    session = load();
    if (session) auth.user = session.user;
    if (PREVIEW) return Promise.resolve(auth.user);
    // عائدٌ من palnovaa.com ومعه رمزٌ لمرّةٍ واحدة؟
    var h = new URLSearchParams((w.location.hash || '').replace(/^#/, ''));
    var code = h.get('pn_code'), err = h.get('pn_error');
    if (!code && !err) {
      // تحديثُ الدور من الخادم: منحُ الإدارة أو سحبُها يظهر بلا خروجٍ ودخول (والمفتاحُ يتجدّد)
      if (session && session.user && session.user.provider === 'local') return Promise.race([local('me', {}, true).catch(function (e) { if (e.code === 'unauthenticated') { session = null; auth.user = null; store.del(KEY); emit(); } return auth.user; }), new Promise(function (ok) { setTimeout(function () { ok(auth.user); }, 2500); })]);
      return Promise.resolve(auth.user);
    }
    var state = h.get('pn_state'), want = store.get(KEY + '_state');
    var backHash = store.get(KEY + '_back_hash') || '';
    store.del(KEY + '_state'); store.del(KEY + '_back_hash');
    try { w.history.replaceState(null, '', w.location.pathname + w.location.search + backHash); } catch (e) { /* */ }
    if (err || !code || !want || state !== want) return Promise.resolve(auth.user);   // إلغاءٌ أو حالةٌ لا تخصّنا
    return fetch(AUTH + '/api/appauth/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: SLUG, code: code }) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || !d.ok) return auth.user;
        session = { token: d.token, expires: d.expires, user: d.user };
        auth.user = d.user; store.set(KEY, JSON.stringify(session)); emit();
        return auth.user;
      })
      .catch(function () { return auth.user; });
  })();

  /* ---------- البيانات ---------- */
  var memDB = {};     // تخزين المعاينة
  function api(path, method, body) {
    var hd = { 'content-type': 'application/json' };
    var t = auth.token(); if (t) hd.authorization = 'Bearer ' + t;
    return fetch('/__pn/' + path, { method: method || 'GET', headers: hd, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (r.status === 401 && path.indexOf('user/') === 0) { var e = new Error('يلزم تسجيل الدخول'); e.code = 'unauthenticated'; throw e; }
          if (r.status === 403) { var e2 = new Error('لا تملك صلاحيّة تعديل هذا العنصر'); e2.code = 'forbidden'; throw e2; }
          if (!r.ok || d.ok === false) { var e3 = new Error(d.reason || ('HTTP ' + r.status)); e3.code = d.reason; throw e3; }
          return d;
        });
      });
  }
  function previewColl(name, kind) {
    var key = kind + ':' + name;
    var arr = function () { return memDB[key] || (memDB[key] = []); };
    var mine = function () { return auth.user ? auth.user.id : null; };
    var stamp = function (o) { return Object.assign({}, o, { _mine: !o._owner || o._owner === mine() }); };
    return {
      list: function (q) { var a = arr(); if (q && q.mine) a = a.filter(function (x) { return x._owner === mine(); }); return Promise.resolve(a.map(stamp)); },
      get: function (id) { var it = arr().find(function (x) { return x.id === id; }); return Promise.resolve(it ? stamp(it) : null); },
      add: function (o) {
        if (kind === 'user' && !auth.user) return Promise.reject(Object.assign(new Error('يلزم تسجيل الدخول'), { code: 'unauthenticated' }));
        var it = Object.assign({}, o, { id: (o && o.id) || Date.now().toString(36) + Math.random().toString(36).slice(2, 7), created: Date.now(), updated: Date.now(), _owner: auth.user ? auth.user.id : null });
        arr().unshift(it); return Promise.resolve(stamp(it));
      },
      update: function (id, o) { var a = arr(); var i = a.findIndex(function (x) { return x.id === id; }); if (i < 0) return Promise.resolve(null); a[i] = Object.assign({}, a[i], o, { updated: Date.now() }); return Promise.resolve(stamp(a[i])); },
      set: function (id, o) { return this.update(id, o); },
      remove: function (id) { memDB[key] = arr().filter(function (x) { return x.id !== id; }); return Promise.resolve(true); },
    };
  }
  function coll(name, kind) {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(name)) throw new Error('اسم مجموعةٍ غير صالح: ' + name);
    if (PREVIEW) return previewColl(name, kind);
    var base = (kind === 'user' ? 'user/' : 'data/') + name;
    return {
      list: function (q) { q = q || {}; var p = []; if (q.limit) p.push('limit=' + q.limit); if (q.offset) p.push('offset=' + q.offset); if (q.mine) p.push('mine=1'); return api(base + (p.length ? '?' + p.join('&') : '')).then(function (d) { return d.items || []; }); },
      get: function (id) { return api(base + '/' + encodeURIComponent(id)).then(function (d) { return d.item; }).catch(function (e) { if (e.code === 'not_found') return null; throw e; }); },
      add: function (o) { return api(base, 'POST', o || {}).then(function (d) { return d.item; }); },
      update: function (id, o) { return api(base + '/' + encodeURIComponent(id), 'PATCH', o || {}).then(function (d) { return d.item; }); },
      set: function (id, o) { return api(base + '/' + encodeURIComponent(id), 'PUT', o || {}).then(function (d) { return d.item; }); },
      remove: function (id) { return api(base + '/' + encodeURIComponent(id), 'DELETE').then(function () { return true; }); },
    };
  }
  var data = {
    private: function (n) { return coll(n, 'user'); },   // لكلّ مستخدمٍ وحده
    shared: function (n) { return coll(n, 'data'); },    // مشتركة بين الجميع (المملوك محميّ)
  };

  /* ---------- دوالّ الخادم (PalNovaa Functions) ----------
   *  const r = await PN.fn('orders', { item: 'x' });          // POST /__pn/fn/orders
   *  const s = await PN.fn('stats', undefined, { method: 'GET', query: { year: 2026 } });
   *  تُنفَّذ معزولةً على خادم PalNovaa (server/<name>.js في مشروعك) باسم المستخدم الحاليّ.
   *  في معاينة المحرّك يُشغَّل كودُ المسوّدة مباشرةً على خادم المعاينة (بياناتٌ مؤقّتة). */
  var FN_BASE = 'https://data.palnovaa.com';
  var FN_PREVIEW = FN_BASE + '/fn-preview';
  var pvSession = 'pv-' + rand();
  function fn(name, body, opts) {
    opts = opts || {};
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(String(name))) return Promise.reject(new Error('اسم دالّةٍ غير صالح: ' + name));
    var method = (opts.method || (body === undefined ? 'GET' : 'POST')).toUpperCase();
    var qs = opts.query ? ('?' + new URLSearchParams(opts.query).toString()) : '';
    var sub = opts.path ? ('/' + String(opts.path).replace(/^\/+/, '')) : '';
    var parse = function (r) {
      return r.text().then(function (t) {
        var d; try { d = t ? JSON.parse(t) : null; } catch (e) { d = t; }
        try { var lg = r.headers.get('x-pn-fn-logs'); if (lg) JSON.parse(decodeURIComponent(lg)).forEach(function (l) { (console[l.level] || console.log)('[server/' + name + ']', l.msg); }); } catch (e) { /* */ }
        if (!r.ok) { var e2 = new Error((d && d.error) || ('HTTP ' + r.status)); e2.status = r.status; e2.data = d; throw e2; }
        return d;
      });
    };
    if (PREVIEW) {
      var src = w.__pnServerFns && w.__pnServerFns[name];
      if (!src) return Promise.reject(new Error('الدالّة server/' + name + '.js غير موجودة في المشروع'));
      return fetch(FN_PREVIEW, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ source: src, session: pvSession, user: auth.user ? {} : null, req: { method: method, path: sub, query: opts.query || {}, body: body === undefined ? null : body } }) }).then(parse);
    }
    var hd = { 'content-type': 'application/json' };
    var t = auth.token(); if (t) hd.authorization = 'Bearer ' + t;
    // اتّصالٌ مشفّرٌ مباشر بخادم الدوالّ (بلا وسيط) — يتحقّق هو من مفتاح الدخول ومن التطبيق
    return fetch(FN_BASE + '/fn/' + SLUG + '/' + name + sub + qs, { method: method, headers: hd, body: (method === 'GET' || method === 'HEAD' || body === undefined) ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) }).then(parse);
  }

  /* ---------- زرّ دخولٍ جاهز بهويّة PalNovaa ---------- */
  var ui = {
    loginButton: function (el, opts) {
      opts = opts || {};
      var target = typeof el === 'string' ? document.querySelector(el) : el;
      if (!target) return;
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('style', 'display:inline-flex;align-items:center;gap:10px;height:42px;padding:0 18px;border-radius:10px;border:1px solid rgba(224,123,57,.45);background:#0E1013;color:#F3F4F6;font:600 14px system-ui,"Segoe UI",Tahoma,sans-serif;cursor:pointer');
      b.innerHTML = '<span style="width:22px;height:22px;border-radius:6px;background:linear-gradient(145deg,#F0954F,#E07B39);display:grid;place-items:center;color:#1a0f06;font-weight:800;font-size:13px">P</span><span>' + (opts.label || 'الدخول بحساب PalNovaa') + '</span>';
      b.onclick = function () { auth.login(opts); };
      target.appendChild(b);
      return b;
    },
  };

  w.PN = Object.assign(w.PN || {}, { __v: 1, auth: auth, data: data, ui: ui, fn: fn });
})(window);
