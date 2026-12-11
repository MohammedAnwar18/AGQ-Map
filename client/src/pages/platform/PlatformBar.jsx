import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { DIVISIONS } from './divisions';

const API = import.meta.env.VITE_API_URL || '/api';
const PLANS0 = { ils: 25, free: { projects: 1, edits: 2 }, pro: { projects: 5, edits: 16 }, topup: { edits: 5, ils: 7 } };
/* الأسعارُ من الخادم (نفس مصدر صفحة الأسعار) */
export function usePlans() {
  const [p, setP] = useState(PLANS0);
  useEffect(() => {
    let on = true;
    fetch(`${API}/engine/pay/info`).then((r) => r.json()).then((d) => { if (on && d && d.pro && d.free && d.topup) setP({ ...PLANS0, ...d }); }).catch(() => {});
    return () => { on = false; };
  }, []);
  const n = (k, one, two, few, many) => (k === 1 ? one : k === 2 ? two : k <= 10 ? `${k} ${few}` : `${k} ${many}`);
  const proj = (k) => n(k, 'مشروعٌ واحد', 'مشروعان', 'مشاريع', 'مشروعاً');
  const ed = (k) => n(k, 'تعديلٌ واحد', 'تعديلان', 'تعديلات', 'تعديلاً');
  return [
    { id: 'free', t: 'مجّانيّ', price: '0₪', d: `${proj(p.free.projects)} و${ed(p.free.edits)}`, note: 'للتجربة', to: '/palnovaa-engine', go: 'ابدأ مجّاناً' },
    { id: 'pro', t: 'Pro', price: `${p.ils}₪`, d: `${proj(p.pro.projects)} و${ed(p.pro.edits)}`, note: 'دفعةٌ واحدة بلا اشتراك', to: '/palnovaa-engine/pricing?buy=pro', go: 'اختر Pro' },
    { id: 'topup', t: 'شحن تعديلات', price: `${p.topup.ils}₪`, d: ed(p.topup.edits), note: 'لمن أنهى تعديلاته', to: '/palnovaa-engine/pricing?buy=topup', go: 'اشحن' },
  ];
}

export function Wordmark() {
  return (
    <span className="pf-mark" dir="ltr">
      <svg viewBox="0 0 512 512" width="30" height="30" aria-hidden="true">
        <rect width="512" height="512" rx="118" fill="#E07B39" />
        <g transform="translate(79.2 89.6) scale(5.2)" fill="none" strokeWidth="5" strokeLinecap="round">
          <path d="M14 58V6h19a20 20 0 0 1 0 40H14" stroke="#1A0D04" strokeLinejoin="round" />
          <path d="M23 15.5h10a10.5 10.5 0 0 1 0 21H23" stroke="#1A0D04" />
          <circle cx="33" cy="26" r="2.8" fill="#1A0D04" stroke="none" />
        </g>
      </svg>
      <span>PalNovaa <b>Engine</b></span>
    </span>
  );
}

/* بريدُ التواصل الرسميّ (نفسُه في backend: PALNOVAA_CONTACT_EMAIL) */
export const CONTACT = 'palnovaa.contact@gmail.com';
export function CopyEmail() {
  const [st, setSt] = useState('');
  useEffect(() => { if (!st) return undefined; const id = setTimeout(() => setSt(''), 2200); return () => clearTimeout(id); }, [st]);
  const copy = async () => { try { await navigator.clipboard.writeText(CONTACT); setSt('نُسخ البريد'); } catch { setSt('تعذّر النسخ'); } };
  return <button type="button" className={`pf-copy ${st ? 'ok' : ''}`} onClick={copy}><span aria-live="polite">{st || 'نسخ البريد'}</span></button>;
}

/* الشريطُ العلويّ — واحدٌ في الصفحة الرسميّة وصفحات الأقسام */
export default function PlatformBar({ current = null, onHow = null, right = null }) {
  const nav = useNavigate();
  const { isAuthenticated } = useAuth();
  const plans = usePlans();
  const [open, setOpen] = useState('');
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => { if (!ref.current?.contains(e.target)) setOpen(''); };
    const esc = (e) => { if (e.key === 'Escape') { setOpen(''); ref.current?.querySelector('[aria-expanded="true"]')?.focus(); } };
    document.addEventListener('pointerdown', off); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', off); document.removeEventListener('keydown', esc); };
  }, [open]);
  const flip = (k) => setOpen((o) => (o === k ? '' : k));
  const cur = DIVISIONS.find((d) => d.id === current);
  const Trigger = ({ k, children }) => <button type="button" className={`pf-nav ${open === k ? 'on' : ''}`} aria-expanded={open === k} onClick={() => flip(k)}>{children}</button>;
  return (
    <header className={`pf-bar ${cur ? 'has-cur' : ''}`} ref={ref}>
      <Link to="/" className="pf-home" aria-label="PalNovaa Engine — الصفحة الرئيسيّة"><Wordmark /></Link>
      {cur && <span className="pf-cur" dir="ltr">{cur.en}</span>}
      <nav className="pf-links" aria-label="المنصّة">
        <Trigger k="div">المنصّة</Trigger>
        {onHow && <button type="button" className="pf-nav pf-wide" onClick={() => { setOpen(''); onHow(); }}>الوكيل</button>}
        <Trigger k="price">الأسعار</Trigger>
        <Trigger k="contact">تواصل</Trigger>
      </nav>
      <div className="pf-end">
        {right || (
          !isAuthenticated && <button type="button" className="pf-nav" onClick={() => nav('/login', { state: { from: '/palnovaa-engine' } })}>دخول</button>
        )}
      </div>

      {open === 'div' && (
        <div className="pf-drop pf-divs">
          {DIVISIONS.map((d, i) => (
            <Link key={d.id} to={d.path} className={current === d.id ? 'on' : ''} style={{ '--i': i }} onClick={() => setOpen('')}>
              <b dir="ltr">{d.en}</b><span>{d.ar}</span>
            </Link>
          ))}
        </div>
      )}
      {open === 'price' && (
        <div className="pf-drop pf-prices">
          {plans.map((p, i) => (
            <Link key={p.id} to={p.to} style={{ '--i': i }} onClick={() => setOpen('')}>
              <b>{p.t}</b><em>{p.price}</em><span>{p.d}</span><small>{p.note}</small>
            </Link>
          ))}
          <Link className="pf-all" to="/palnovaa-engine/pricing" style={{ '--i': 3 }} onClick={() => setOpen('')}>صفحة الأسعار وطرق الدفع</Link>
        </div>
      )}
      {open === 'contact' && (
        <div className="pf-drop pf-contact">
          <div className="pf-mail" style={{ '--i': 0 }}>
            <span>راسلنا على</span>
            <a href={`mailto:${CONTACT}`} dir="ltr">{CONTACT}</a>
            <CopyEmail />
          </div>
          <div className="pf-ways">
            <Link to="/support#contact" style={{ '--i': 1 }} onClick={() => setOpen('')}><b>أرسل رسالة</b><span>نموذجٌ قصير، ويصلك الردّ على بريدك</span></Link>
            <Link to="/support" style={{ '--i': 2 }} onClick={() => setOpen('')}><b>مركز الدعم</b><span>أجوبةٌ جاهزة عن الحساب والبناء والنشر والدفع</span></Link>
          </div>
        </div>
      )}
    </header>
  );
}
