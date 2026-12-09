/* «GitHub» — مستودعٌ لكود التطبيق، والاستضافةُ تبقى في PalNovaa.
   ١) اربط حسابك (نافذةٌ منبثقة، إذنٌ منفصل عن تسجيل الدخول)
   ٢) أنشئ المستودع: كلُّ ملفّات التطبيق + README، وwebhook للنشر التلقائيّ
   ٣) بعدها: commit على main ⇒ يُنشر هنا خلال ثوانٍ، وتعديلاتُ المحرّك تصل هناك. */
import { useCallback, useEffect, useState } from 'react';
import { Ico, jget, jpost, appLink } from './kit';

const GH = <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.2.5-2.3 1.2-3.1-.1-.4-.5-1.6.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17.3 4.7 18.3 5 18.3 5c.6 1.6.2 2.8.1 3.2.8.8 1.2 1.9 1.2 3.1 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3" /></svg>;
const COPY = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h8" /></svg>;

const REASON = {
  not_connected: 'اربط حساب GitHub أوّلاً.',
  reconnect: 'انتهت صلاحيّة ربط GitHub — اربطه من جديد.',
  name_taken: 'لديك مستودعٌ بهذا الاسم على GitHub — اختر اسماً آخر.',
  already_linked: 'هذا التطبيق مربوطٌ بمستودعٍ بالفعل.',
  forbidden: 'هذا المشروع ليس ملكك.',
  login: 'سجّل الدخول أوّلاً.',
  not_found: 'احفظ المشروع أوّلاً.',
  disabled: 'ربط GitHub غير مفعّل على الخادم بعد.',
};
const latin = (s) => String(s || '').normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 60);
const since = (t) => {
  if (!t) return '';
  const s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000);
  return s < 60 ? 'الآن' : s < 3600 ? `قبل ${Math.round(s / 60)} د` : s < 86400 ? `قبل ${Math.round(s / 3600)} س` : `قبل ${Math.round(s / 86400)} يوم`;
};

export default function GitHubModal({ slug, user, title, onClose, toast, onPulled }) {
  const [st, setSt] = useState(null);
  const [name, setName] = useState(() => latin(title) || (slug ? `palnovaa-${slug}` : ''));
  const [priv, setPriv] = useState(true);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(() => {
    jget(`/engine/github/status${slug ? `?slug=${encodeURIComponent(slug)}` : ''}`).then((d) => setSt(d && d.ok ? d : { ok: false })).catch(() => setSt({ ok: false }));
  }, [slug]);
  useEffect(() => { load(); }, [load]);

  // النافذةُ المنبثقة تُبلغنا بنتيجة الربط
  useEffect(() => {
    const on = (e) => {
      if (e.origin !== window.location.origin || !e.data || e.data.source !== 'pn-github') return;
      setBusy('');
      if (e.data.ok) { toast?.('تمّ ربط GitHub'); load(); } else setErr(e.data.msg || 'تعذّر ربط GitHub.');
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [load, toast]);

  const connect = async () => {
    setErr('');
    // تُفتح النافذة فوراً داخل النقرة (حاجب النوافذ المنبثقة)، ثمّ يُضبط رابطها
    const w = window.open('about:blank', 'pn-github', 'width=760,height=820');
    setBusy('connect');
    try {
      const d = await jpost('/engine/github/connect', {});
      if (!d?.ok || !d.url) { w?.close(); setBusy(''); setErr(REASON[d?.reason] || 'تعذّر بدء الربط.'); return; }
      if (w) w.location.href = d.url; else window.location.href = d.url;
      const t = setInterval(() => { if (!w || w.closed) { clearInterval(t); setBusy((b) => (b === 'connect' ? '' : b)); load(); } }, 800);
    } catch { w?.close(); setBusy(''); setErr('تعذّر الاتّصال — أعد المحاولة.'); }
  };
  const disconnect = async () => { setBusy('disc'); await jpost('/engine/github/disconnect', {}).catch(() => {}); setBusy(''); load(); };

  const create = async (e) => {
    e?.preventDefault();
    setErr(''); setBusy('export');
    try {
      const d = await jpost('/engine/github/export', { slug, name: latin(name) || `palnovaa-${slug}`, private: priv, url: appLink(slug) });
      if (d?.ok) { toast?.('أُنشئ المستودع ودُفع الكود'); load(); }
      else setErr(REASON[d?.reason] || d?.detail || 'تعذّر إنشاء المستودع.');
    } catch { setErr('تعذّر الاتّصال — أعد المحاولة.'); }
    setBusy('');
  };
  const pull = async () => {
    setErr(''); setBusy('pull');
    try {
      const d = await jpost('/engine/github/pull', { slug });
      if (d?.ok) { toast?.(d.unchanged ? 'لا تعديلات جديدة على GitHub' : `سُحب آخر تعديل (${d.files} ملف) ونُشر`); if (!d.unchanged) onPulled?.(); load(); }
      else setErr(d?.detail || REASON[d?.reason] || 'تعذّر السحب.');
    } catch { setErr('تعذّر الاتّصال.'); }
    setBusy('');
  };
  const push = async () => {
    setErr(''); setBusy('push');
    try { const d = await jpost('/engine/github/push', { slug }); if (d?.ok) { toast?.('دُفعت النسخة الحاليّة إلى GitHub'); load(); } else setErr('تعذّر الدفع — جرّب إعادة ربط الحساب.'); }
    catch { setErr('تعذّر الاتّصال.'); }
    setBusy('');
  };
  const unlink = async () => {
    if (!window.confirm('فكّ ربط هذا التطبيق بالمستودع؟ يبقى المستودع على GitHub كما هو، لكن لن يُنشر منه تلقائيّاً.')) return;
    setBusy('unlink'); await jpost('/engine/github/unlink', { slug }).catch(() => {}); setBusy(''); load();
  };
  const copy = (v) => navigator.clipboard?.writeText(v).then(() => toast?.('نُسخ')).catch(() => {});

  const L = st?.link;
  return (
    <div className="scrim" onClick={(e) => { if (e.target.classList.contains('scrim')) onClose(); }}>
      <div className="modal dm-modal gh-modal" role="dialog" aria-label="GitHub">
        <div className="modal-head">
          <span className="s-ic">{GH}</span>
          <div><b>GitHub</b><small>كودُ تطبيقك في مستودعك — والاستضافةُ تبقى هنا</small></div>
          <button className="icon-btn" onClick={onClose}>{Ico.close}</button>
        </div>
        <div className="modal-body dm-body">
          {!st && <div className="dm-loading">{[0, 1, 2].map((i) => <i key={i} />)}</div>}
          {st && st.ok === false && <div className="dm-err">تعذّر قراءة حالة GitHub — أعد المحاولة.</div>}
          {st?.ok && !st.enabled && <div className="dm-hint"><b>غير مفعّل بعد</b>ربط GitHub يحتاج ضبطاً على الخادم.</div>}
          {st?.ok && st.enabled && !user && <div className="dm-hint"><b>سجّل الدخول أوّلاً</b>المستودع مرتبطٌ بحسابك.</div>}
          {st?.ok && st.enabled && user && !slug && <div className="dm-hint"><b>احفظ التطبيق أوّلاً</b>ابنِ التطبيق واحفظه ليصبح له رابطٌ دائم، ثمّ أنشئ مستودعه.</div>}

          {st?.ok && st.enabled && user && slug && !st.connected && (<>
            <div className="gh-how">
              <div><span>1</span><p><b>اربط حسابك</b>إذنٌ لإنشاء مستودعٍ لتطبيقك وإضافة نشرٍ تلقائيّ له.</p></div>
              <div><span>2</span><p><b>نُنشئ المستودع</b>كلُّ ملفّات التطبيق مع README، خاصٌّ أو عامّ كما تختار.</p></div>
              <div><span>3</span><p><b>عدّل أينما شئت</b>كلُّ commit على main يُنشر على رابطك هنا خلال ثوانٍ، وتعديلاتُ المحرّك تصل للمستودع.</p></div>
            </div>
            {err && <div className="dm-err">{err}</div>}
            <button className="btn accent gh-big" onClick={connect} disabled={busy === 'connect'}>{busy === 'connect' ? <span className="dm-spin" /> : GH}<span>اربط حساب GitHub</span></button>
          </>)}

          {st?.ok && st.enabled && user && slug && st.connected && !L && (<>
            <div className="gh-acct"><span>{GH}</span><b dir="ltr">@{st.login}</b><button className="btn ghost sm" onClick={disconnect} disabled={busy === 'disc'}>تغيير الحساب</button></div>
            <form className="gh-form" onSubmit={create}>
              <label>اسم المستودع</label>
              <div className="gh-name" dir="ltr"><span>{st.login}/</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder={`palnovaa-${slug}`} spellCheck={false} /></div>
              <small className="gh-sub">أحرفٌ لاتينيّة وأرقام وشرطات — GitHub لا يقبل غيرها.</small>
              <div className="gh-vis">
                <button type="button" className={priv ? 'on' : ''} onClick={() => setPriv(true)}><b>خاصّ</b><small>تراه أنت ومن تدعوه فقط</small></button>
                <button type="button" className={!priv ? 'on' : ''} onClick={() => setPriv(false)}><b>عامّ</b><small>يراه الجميع ويمكنهم نسخه</small></button>
              </div>
              {err && <div className="dm-err">{err}</div>}
              <button className="btn accent gh-big" type="submit" disabled={busy === 'export'}>{busy === 'export' ? <span className="dm-spin" /> : GH}<span>{busy === 'export' ? 'يُنشئ المستودع ويدفع الكود…' : 'أنشئ المستودع وادفع الكود'}</span></button>
            </form>
          </>)}

          {st?.ok && st.enabled && user && slug && L && (<>
            <div className="dm-card live">
              <div className="dm-card-h">
                <span className="dm-dot on" />
                <a dir="ltr" href={L.url} target="_blank" rel="noopener noreferrer" className="dm-card-name">{L.owner}/{L.repo}</a>
                <span className="dm-badge ok">{L.private ? 'خاصّ' : 'عامّ'}</span>
              </div>
              <p className="dm-step">{L.hook ? <>النشرُ التلقائيّ فعّال: كلُّ commit على <b dir="ltr">{L.branch}</b> يُنشر على رابطك خلال ثوانٍ.</> : <>لم يُضَف النشرُ التلقائيّ — استعمل «اسحب آخر تعديل» بعد كلّ تعديل.</>}{L.lastSync ? ` آخرُ مزامنة ${since(L.lastSync)}.` : ''}</p>
              {L.lastError && <div className="dm-err">آخرُ خطأ: {L.lastError}</div>}
              <div className="gh-clone" dir="ltr"><code>git clone {L.url}.git</code><button className="icon-btn" title="نسخ" onClick={() => copy(`git clone ${L.url}.git`)}>{COPY}</button></div>
            </div>
            {err && <div className="dm-err">{err}</div>}
            <div className="gh-acts">
              <a className="btn accent" href={L.url} target="_blank" rel="noopener noreferrer">{GH}<span>افتح على GitHub</span></a>
              <button className="btn" onClick={pull} disabled={!!busy}>{busy === 'pull' ? <span className="dm-spin" /> : null}اسحب آخر تعديل</button>
              <button className="btn" onClick={push} disabled={!!busy}>{busy === 'push' ? <span className="dm-spin" /> : null}ادفع النسخة الحاليّة</button>
              <button className="btn ghost" onClick={unlink} disabled={!!busy}>فكّ الربط</button>
            </div>
          </>)}
        </div>
      </div>
    </div>
  );
}
