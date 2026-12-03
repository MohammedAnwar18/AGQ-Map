/* PalNovaa Auth — صفحةُ الدخول والموافقة لتطبيقات المحرّك
   /app-login?app=<slug>&redirect=<https://slug.palnovaa.com/…>&state=<s>
   الدخولُ يتمّ هنا على palnovaa.com، ثمّ نعيد الزائر لتطبيقه ومعه رمزٌ لمرّةٍ واحدة. */
import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getImageUrl } from '../services/api';
import './AppLogin.css';

const API = import.meta.env.VITE_API_URL || '/api';
const authFetch = (p, opts = {}) => {
  const t = localStorage.getItem('token');
  return fetch(`${API}${p}`, { ...opts, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(opts.headers || {}) } }).then((r) => r.json());
};

export default function AppLogin() {
  const location = useLocation();
  const navigate = useNavigate();
  const { isAuthenticated, user, loading, logout } = useAuth();
  const q = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const slug = (q.get('app') || '').toLowerCase();
  const redirect = q.get('redirect') || '';
  const state = q.get('state') || '';
  const [app, setApp] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);

  // تحقّقٌ مبكّر من صلاحيّة الطلب (نفس قواعد الخادم) — لا نُظهر شاشة موافقةٍ لرابطٍ مريب
  const validReq = useMemo(() => {
    if (!/^[a-z0-9]{5,12}$/.test(slug)) return false;
    try { const u = new URL(redirect); return u.protocol === 'https:' && u.hostname === `${slug}.palnovaa.com`; } catch { return false; }
  }, [slug, redirect]);

  useEffect(() => {
    if (!validReq) { setErr('رابطُ الدخول غير صالح.'); setChecking(false); return; }
    fetch(`${API}/appauth/app/${slug}`).then((r) => r.json()).then((d) => {
      if (d.ok) setApp(d.app); else setErr('هذا التطبيق غير موجود أو لم يعد منشوراً.');
    }).catch(() => setErr('تعذّر الاتصال — حاول مجدّداً.'));
  }, [slug, validReq]);

  // غير مسجّل ⇒ صفحة الدخول ثمّ العودة هنا
  useEffect(() => {
    if (loading || !validReq) return;
    if (!isAuthenticated) navigate('/login', { replace: true, state: { from: `/app-login${location.search}` } });
  }, [loading, isAuthenticated, validReq]); // eslint-disable-line react-hooks/exhaustive-deps

  // وافق سابقاً ⇒ متابعةٌ تلقائيّة بلا شاشة
  useEffect(() => {
    if (loading || !isAuthenticated || !app) return;
    authFetch(`/appauth/consent/${slug}`).then((d) => {
      if (d.ok && d.granted) allow(); else setChecking(false);
    }).catch(() => setChecking(false));
  }, [loading, isAuthenticated, app]); // eslint-disable-line react-hooks/exhaustive-deps

  const allow = async () => {
    setBusy(true); setErr('');
    try {
      const d = await authFetch('/appauth/authorize', { method: 'POST', body: JSON.stringify({ app: slug, redirect, state }) });
      if (!d.ok) throw new Error(d.reason === 'bad_redirect' ? 'رابطُ العودة غير مسموح.' : 'تعذّر إكمال الدخول.');
      window.location.replace(d.redirect);
    } catch (e) { setErr(e.message); setBusy(false); setChecking(false); }
  };
  const deny = () => {
    if (!validReq) { navigate('/'); return; }
    const u = new URL(redirect); u.hash = new URLSearchParams({ pn_error: 'denied', ...(state ? { pn_state: state } : {}) }).toString();
    window.location.replace(u.toString());
  };
  const switchAccount = () => { logout?.(); navigate('/login', { replace: true, state: { from: `/app-login${location.search}` } }); };

  const name = user?.full_name || user?.username || '';
  const pic = user?.profile_picture ? getImageUrl(user.profile_picture) : null;

  return (
    <div className="apl" dir="rtl">
      <div className="apl-card">
        <div className="apl-brand">
          <span className="apl-logo">P</span>
          <span><b>PalNovaa</b> <em>Auth</em></span>
        </div>

        {err ? (
          <div className="apl-err">
            <b>تعذّر المتابعة</b>
            <p>{err}</p>
            <button type="button" className="apl-btn ghost" onClick={() => navigate('/')}>العودة إلى PalNovaa</button>
          </div>
        ) : (!app || loading || !isAuthenticated || checking) ? (
          <div className="apl-wait"><span className="apl-spin" />جارٍ التحقّق…</div>
        ) : (
          <>
            <h1>تسجيل الدخول إلى</h1>
            <div className="apl-app">
              <span className="apl-app-ic">{(app.title || slug).trim().charAt(0)}</span>
              <span><b>{app.title || slug}</b><small dir="ltr">{slug}.palnovaa.com</small></span>
            </div>

            <div className="apl-user">
              {pic ? <img src={pic} alt="" /> : <span className="apl-av">{name.charAt(0) || '؟'}</span>}
              <span><small>المتابعة باسم</small><b>{name}</b></span>
              <button type="button" onClick={switchAccount}>تبديل</button>
            </div>

            <ul className="apl-perms">
              <li className="ok">سيعرف التطبيقُ <b>اسمك وصورتك</b> فقط</li>
              <li className="no">لن يرى <b>بريدك ولا كلمة مرورك</b> — الدخولُ يتمّ هنا على PalNovaa</li>
              <li className="no">لا يستطيع ربطَ حسابك بتطبيقاتٍ أخرى (معرّفٌ خاصٌّ بكلّ تطبيق)</li>
            </ul>

            <div className="apl-actions">
              <button type="button" className="apl-btn" disabled={busy} onClick={allow}>{busy ? 'جارٍ الدخول…' : `متابعة باسم ${name.split(' ')[0] || ''}`}</button>
              <button type="button" className="apl-btn ghost" disabled={busy} onClick={deny}>إلغاء</button>
            </div>
            <p className="apl-note">هذا التطبيق بناه أحدُ مستخدمي PalNovaa Engine. تابع فقط إن كنت تثق به.</p>
          </>
        )}
      </div>
    </div>
  );
}
