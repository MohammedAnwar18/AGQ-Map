/* حسابُ مدير التطبيق: بطاقةٌ في المحادثة قبل البناء + نافذةُ «الإدارة» فوق المعاينة.
   كلمةُ المرور لا تدخل المحادثة ولا الطلب ولا النموذج: تُرسَل مرّةً واحدة مباشرةً إلى خادم الحسابات بعد الحفظ. */
import { useCallback, useEffect, useState } from 'react';
import { Ico, jget, jpost, appLink } from './kit';
import './AgentAsk.css';
import './AppAdmin.css';

const SHIELD = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 4 6v6c0 5 3.5 7.6 8 9 4.5-1.4 8-4 8-9V6z" /><path d="m9 12 2 2 4-4" /></svg>;
export const REASONS = { invalid_email: 'البريد الإلكترونيّ غير صالح', weak_password: 'كلمة المرور 8 أحرفٍ على الأقلّ', not_owner: 'هذا المشروع ليس لحسابك', rate_limited: 'محاولاتٌ كثيرة — انتظر قليلاً', not_found: 'احفظ المشروع أوّلاً' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const setAppAdmin = (slug, cred) => jpost(`/appauth/owner/${slug}`, cred);

function Fields({ email, setEmail, pass, setPass, onEnter }) {
  const [show, setShow] = useState(false);
  return (<>
    <label className="aa-l">بريد المدير
      <input className="pa-text" dir="ltr" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@example.com" />
    </label>
    <label className="aa-l">كلمة المرور
      <span className="aa-pw"><input className="pa-text" dir="ltr" type={show ? 'text' : 'password'} autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter?.(); } }} />
        <button type="button" onClick={() => setShow((s) => !s)}>{show ? 'إخفاء' : 'إظهار'}</button></span>
      <small>8 أحرفٍ على الأقلّ</small>
    </label>
  </>);
}

/* بطاقةُ السؤال في المحادثة: onDone({email,password}|null) */
export function AdminAsk({ onDone }) {
  const [email, setEmail] = useState(''); const [pass, setPass] = useState(''); const [err, setErr] = useState('');
  const ok = () => {
    if (!EMAIL.test(email.trim())) return setErr(REASONS.invalid_email);
    if (pass.length < 8) return setErr(REASONS.weak_password);
    onDone({ email: email.trim(), password: pass });
  };
  return (
    <div className="pa-card pa-ask" dir="rtl">
      <div className="pa-head"><span className="pa-mark" aria-hidden="true">{SHIELD}</span><b>حساب المدير</b></div>
      <h4 className="pa-q">بأيّ حسابٍ تدير موقعك؟</h4>
      <p className="pa-why">تدخل به إلى لوحة الإدارة: المحتوى والطلبات والمستخدمون. تستطيع لاحقاً منح الإدارة لغيرك من داخلها.</p>
      <Fields {...{ email, setEmail, pass, setPass, onEnter: ok }} />
      {err && <p className="aa-err" role="alert">{err}</p>}
      <div className="pa-foot">
        <button type="button" className="pa-btn ghost" onClick={() => onDone(null)}>لاحقاً</button>
        <span className="pa-sp" />
        <button type="button" className="pa-btn" onClick={ok}>ابدأ البناء</button>
      </div>
    </div>
  );
}

export default function AppAdminModal({ slug, user, onClose, toast }) {
  const [st, setSt] = useState(null); const [email, setEmail] = useState(''); const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const load = useCallback(() => { if (slug && user) jget(`/appauth/owner/${slug}`).then((d) => setSt(d || { ok: false })).catch(() => setSt({ ok: false })); }, [slug, user]);
  useEffect(() => { load(); }, [load]);
  const url = slug ? `${appLink(slug).replace(/\/+$/, '')}/admin` : '';
  const save = async () => {
    setErr('');
    if (!EMAIL.test(email.trim())) return setErr(REASONS.invalid_email);
    if (pass.length < 8) return setErr(REASONS.weak_password);
    setBusy(true);
    const d = await setAppAdmin(slug, { email: email.trim(), password: pass }).catch(() => null);
    setBusy(false);
    if (d?.ok) { toast?.('حُفظ حساب المدير ✓'); setPass(''); setEmail(''); load(); } else setErr(REASONS[d?.reason] || 'تعذّر الحفظ — أعد المحاولة.');
  };
  return (
    <div className="scrim" onClick={(e) => { if (e.target.classList.contains('scrim')) onClose(); }}>
      <div className="modal dm-modal gh-modal" role="dialog" aria-label="الإدارة">
        <div className="modal-head"><span className="s-ic">{SHIELD}</span><div><b>إدارة الموقع</b><small>لوحة الإدارة وحساب المدير</small></div><button className="icon-btn" onClick={onClose}>{Ico.close}</button></div>
        <div className="modal-body dm-body">
          {!user ? <div className="dm-hint"><b>سجّل الدخول أوّلاً</b>تعيينُ المدير لصاحب المشروع وحده.</div>
            : !slug ? <div className="dm-hint"><b>احفظ التطبيق أوّلاً</b>ثمّ عيّن حساب المدير.</div>
              : st?.reason === 'not_owner' ? <div className="dm-err">{REASONS.not_owner}</div> : (
                <div className="aa-body">
                  <div className="aa-link"><bdi dir="ltr">{url}</bdi><button className="btn ghost sm" onClick={() => navigator.clipboard?.writeText(url).then(() => toast?.('نُسخ')).catch(() => {})}>نسخ</button><a className="btn ghost sm" href={url} target="_blank" rel="noreferrer">فتح</a></div>
                  {st?.ok && st.admins.length > 0 && <ul className="aa-list">{st.admins.map((a) => <li key={a.email}><bdi dir="ltr">{a.email}</bdi>{a.is_owner && <em>المالك</em>}</li>)}</ul>}
                  <b className="aa-t">{st?.ok && st.admins.length ? 'إضافة مدير، أو تغيير كلمة مرور مديرٍ بكتابة بريده' : 'عيّن حساب المدير'}</b>
                  <Fields {...{ email, setEmail, pass, setPass, onEnter: save }} />
                  {err && <div className="dm-err">{err}</div>}
                  <button className="btn accent gh-big" onClick={save} disabled={busy}>{busy ? 'يُحفظ…' : 'حفظ'}</button>
                </div>)}
        </div>
      </div>
    </div>
  );
}
