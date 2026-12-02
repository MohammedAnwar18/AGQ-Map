/* الواجهةُ المحلّيّة دون اتّصال — تعرض المشاريع المحفوظة وتشغّلها */
(function () {
  var D = window.palnovaaDesktop;
  var list = document.getElementById('list');
  var fmt = new Intl.DateTimeFormat('ar-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function render(projects) {
    list.textContent = '';
    if (!projects.length) { list.appendChild(el('div', 'empty', 'لا مشاريع محفوظة على هذا الجهاز بعد. احفظ تطبيقاتك من المحرّك («حفظ على الجهاز») لتعمل هنا دون اتّصال.')); return; }
    projects.forEach(function (p) {
      var c = el('div', 'card');
      var info = el('div');
      info.appendChild(el('b', null, p.title));
      var m = el('div', 'meta');
      m.appendChild(document.createTextNode('حُفظ ' + fmt.format(new Date(p.savedAt)) + ' · '));
      m.appendChild(el('span', p.offline ? 'ok' : 'warn', p.offline ? 'مجهَّزٌ للعمل دون اتّصال' : 'لم يُجهَّز — قد تنقصه الخريطة أو البيانات'));
      info.appendChild(m);
      var acts = el('div', 'acts');
      var run = el('button', 'accent', 'تشغيل');
      run.onclick = function () { D.projects.run(p.id); };
      acts.appendChild(run);
      c.appendChild(info); c.appendChild(acts);
      list.appendChild(c);
    });
  }
  function load() { D.projects.list().then(function (r) { render((r && r.projects) || []); }); }

  document.getElementById('retry').onclick = function () { this.disabled = true; this.textContent = 'جارٍ الاتّصال…'; D.app.retryOnline(); };
  document.getElementById('folder').onclick = function () { D.app.openData(); };
  window.addEventListener('online', function () { D.app.retryOnline(); });
  load();
})();
