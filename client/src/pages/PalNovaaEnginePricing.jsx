import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import useEngineBranding from '../hooks/useEngineBranding';
import { creditsOf, editsTxt, projTxt } from './engine/Credits';
import './PalNovaaEngine.css';

/* ============================================================================
   PalNovaa Engine — صفحة الأسعار  (/palnovaa-engine/pricing)
   الرصيد بالمشاريع والتعديلات — لا اشتراكات ولا تجديد:
     مجّانيّ: مشروعٌ واحد + تعديلان · Pro ‏25₪ مرّةً: 5 مشاريع + 16 تعديلاً · شحن: 5 تعديلات بـ7₪.
   الدفع محلّيّ: تحويلٌ عبر Reflect أو iBuraq إلى رقم PalNovaa، ثمّ تأكيدٌ ببريد الحساب والرقم المحوِّل.
   يرى المشترك «قيد المعالجة» ثمّ يُضاف الرصيد إلى حسابه (تراقبه الصفحة وتحوّله للمحرّك).
   ?buy=pro | ?buy=topup يفتح نافذة الدفع مباشرةً (من تنبيهات المحرّك).
   كلُّ الأرقام من الخادم: GET /engine/pay/info.
   ============================================================================ */

const API = import.meta.env.VITE_API_URL || '/api';
const FALLBACK = {
  to: '0595723393', ils: 25, usd: 7, contact: 'palnovaa.contact@gmail.com',
  free: { projects: 1, edits: 2 }, pro: { projects: 5, edits: 16 }, topup: { edits: 5, ils: 7, maxPacks: 4 },
  methods: [{ id: 'reflect', name: 'Reflect' }, { id: 'iburaq', name: 'iBuraq' }],
};
/* رمزُ الدفع الثابت عبر iBuraq (EMVCo ثابت) — أُعيد توليده نقيّاً من محتوى رمز المستخدم نفسه وتُحقِّق من قراءته.
   يُمسح من تطبيق iBuraq أو من تطبيق أيّ بنكٍ يدعم الدفع الفوريّ. PNG للحفظ على الهاتف وفتحه من المعرض. */
const QR_SRC = '/pay/iburaq-qr.svg';
const QR_PNG = '/pay/iburaq-qr.png';
const METHOD_META = {
  iburaq: { sub: 'امسح الرمز من iBuraq أو بنكك', icon: '/pay/iburaq.svg', color: '#E07B39', badge: 'الأسرع' },
  reflect: { sub: 'تحويلٌ إلى رقم هاتف', icon: '/pay/reflect.svg', color: '#E07B39', steps: ['افتح تطبيق Reflect', 'اختر «تحويل» ثمّ «إلى رقم هاتف»'] },
};
const QrIcon = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" /><rect x="7" y="7" width="4" height="4" rx=".5" /><rect x="13" y="13" width="4" height="4" rx=".5" /><path d="M13 7h4v2M7 13v4h2" /></svg>;
const DlIcon = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>;
/* بطاقة الرمز: إطارُ مسحٍ بزوايا + الرمز النقيّ */
function QrCard({ size = 200, amount }) {
  return (
    <div className="qr-card" style={{ '--qs': size + 'px' }}>
      <div className="qr-frame"><img src={QR_SRC} alt="رمز الدفع عبر iBuraq" width={size} height={size} /><i /><i /><i /><i /></div>
      {amount != null && <div className="qr-amt">أدخل <b>{amount}₪</b> بعد المسح</div>}
    </div>
  );
}

const Check = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#3DB37E" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>;
const Dash = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5A616B" strokeWidth="2.2" strokeLinecap="round"><path d="M5 12h14" /></svg>;
const XIcon = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>;
const CopyIcon = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>;
const Clock = <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
const Spark = <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>;
const IcoProj = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><path d="M17.5 14v7M14 17.5h7" /></svg>;
const IcoEdit = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>;
const IcoHeal = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s-7-4.4-9.3-9A5.3 5.3 0 0 1 12 6a5.3 5.3 0 0 1 9.3 6c-2.3 4.6-9.3 9-9.3 9Z" /><path d="M12 10v5M9.5 12.5h5" /></svg>;

const authHeaders = () => { const t = localStorage.getItem('token'); return t ? { Authorization: `Bearer ${t}` } : {}; };
const storedUser = () => { try { return JSON.parse(localStorage.getItem('user') || '{}') || {}; } catch { return {}; } };

function MethodMark({ id, size = 40 }) {
  const m = METHOD_META[id];
  return <i className="paym-mark2" style={{ width: size, height: size }}>{m ? <img src={m.icon} alt="" width={Math.round(size * 0.86)} height={Math.round(size * 0.86)} /> : null}</i>;
}

export default function PalNovaaEnginePricing() {
  const navigate = useNavigate();
  const location = useLocation();
  useEngineBranding();
  const [toast, setToast] = useState('');
  const [info, setInfo] = useState(FALLBACK);
  const [mine, setMine] = useState(null);          // { request, plan, balance } للمستخدم المسجَّل
  const [open, setOpen] = useState(false);
  const [product, setProduct] = useState({ kind: 'pro', packs: 1 });
  const [packs, setPacks] = useState(1);           // عدّاد الشحن على البطاقة
  const [form, setForm] = useState({ method: 'iburaq', email: '', phone: '', reference: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(false);
  const [step, setStep] = useState(1);
  const [faq, setFaq] = useState(0);
  const contoursRef = useRef(null);
  const toastTimer = useRef(null);
  const autoOpened = useRef(false);
  const loggedIn = !!localStorage.getItem('token');

  const showToast = (m) => { setToast(m); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 2600); };
  useEffect(() => () => clearTimeout(toastTimer.current), []);


  /* خلفيّة الكونتور */
  useEffect(() => {
    const svg = contoursRef.current; if (!svg) return;
    svg.setAttribute('viewBox', '0 0 1200 800');
    let h = '';
    for (let i = 0; i < 16; i++) {
      const r = 60 + i * 42, cx = 640, cy = 300; let d = '';
      for (let a = 0; a <= 360; a += 6) {
        const t = a * Math.PI / 180, w = 1 + 0.12 * Math.sin(3 * t + i * 0.5) + 0.07 * Math.cos(5 * t - i * 0.3);
        d += (a ? 'L' : 'M') + (cx + Math.cos(t) * r * 1.35 * w).toFixed(1) + ' ' + (cy + Math.sin(t) * r * 0.8 * w).toFixed(1);
      }
      h += `<path d="${d}Z" fill="none" stroke="${i % 4 === 0 ? '#2B3038' : '#1A1E24'}" stroke-width="${i % 4 === 0 ? 1.1 : 0.8}"/>`;
      if (i === 5 || i === 9) h += `<path class="isoline" pathLength="1" d="${d}Z" fill="none" stroke="#E07B39" stroke-opacity="${i === 5 ? 0.85 : 0.5}" stroke-width="1.2" stroke-linecap="round" style="animation-duration:${i === 5 ? 18 : 26}s;${i === 9 ? 'animation-direction:reverse' : ''}"/>`;
    }
    svg.innerHTML = h;
  }, []);

  useEffect(() => {
    fetch(`${API}/engine/pay/info`).then((r) => r.json()).then((d) => { if (d?.ok) setInfo({ ...FALLBACK, ...d }); }).catch(() => {});
  }, []);

  const loadMine = () => {
    if (!localStorage.getItem('token')) return Promise.resolve(null);
    return fetch(`${API}/engine/pay/mine`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d?.ok) { setMine(d); return d; } return null; })
      .catch(() => null);
  };
  useEffect(() => { loadMine(); }, []);

  const req = mine?.request;
  const pending = req?.status === 'pending';
  const credits = creditsOf(mine?.balance);
  const isPro = mine?.plan === 'pro';

  /* أثناء المعالجة: مراقبةٌ هادئة؛ حين يُضاف الرصيد نُبلغه ونحوّله للمحرّك */
  useEffect(() => {
    if (!pending) return undefined;
    const id = setInterval(async () => {
      const d = await loadMine();
      if (d?.request?.status === 'approved') {
        clearInterval(id);
        showToast(d.request.kind === 'topup' ? `أُضيف ${editsTxt(d.request.edits)} إلى رصيدك! يتمّ تحويلك…` : 'تمّ تفعيل باقة Pro على حسابك! يتمّ تحويلك…');
        setTimeout(() => navigate('/palnovaa-engine'), 1600);
      }
    }, 15000);
    return () => clearInterval(id);
  }, [pending]); // eslint-disable-line react-hooks/exhaustive-deps

  const amountOf = (p) => (p.kind === 'topup' ? p.packs * info.topup.ils : info.ils);
  const titleOf = (p) => (p.kind === 'topup' ? `شحن ${editsTxt(p.packs * info.topup.edits)}` : `باقة Pro — ${projTxt(info.pro.projects)} و${editsTxt(info.pro.edits)}`);

  const openCheckout = (p) => {
    if (!loggedIn) { navigate('/login', { state: { from: `/palnovaa-engine/pricing?buy=${p.kind}` } }); return; }
    const u = storedUser();
    const usePending = pending && !p.force;
    setProduct(usePending ? { kind: req.kind || 'pro', packs: req.packs || 1 } : { kind: p.kind, packs: p.packs || 1 });
    setForm({
      method: (usePending && req?.method) || 'iburaq',
      email: (usePending && req?.email) || u.email || '',
      phone: (usePending && req?.phone) || '',
      reference: (usePending && req?.reference) || '',
    });
    setErr(''); setEditing(false); setStep(usePending ? 2 : 1); setOpen(true);
  };

  /* ?buy=pro|topup من تنبيهات المحرّك — يفتح النافذة مرّةً بعد تحميل حالة المستخدم */
  useEffect(() => {
    if (autoOpened.current) return;
    const buy = new URLSearchParams(location.search).get('buy');
    if (buy !== 'pro' && buy !== 'topup') return;
    if (loggedIn && !mine) return;
    autoOpened.current = true;
    openCheckout({ kind: buy, packs: 1 });
  }, [mine]); // eslint-disable-line react-hooks/exhaustive-deps

  const copy = (text, what = 'الرقم') => {
    const done = () => showToast(`نُسخ ${what}`);
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done).catch(() => {});
    else { try { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); done(); } catch { /* */ } }
  };

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) { setErr('أدخل بريداً إلكترونيّاً صحيحاً'); return; }
    const digits = form.phone.replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/\D/g, '');
    if (!/^(05\d{8}|(00)?(970|972)5\d{8})$/.test(digits)) { setErr('أدخل رقم الهاتف الذي حوّلت منه بصيغة 05XXXXXXXX'); return; }
    setBusy(true);
    try {
      const r = await fetch(`${API}/engine/pay/request`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ ...form, email: form.email.trim(), phone: digits, kind: product.kind, packs: product.packs }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.status === 401 || r.status === 403) { navigate('/login', { state: { from: '/palnovaa-engine/pricing' } }); return; }
      if (!r.ok || !d?.ok) { setErr(d?.reason || 'تعذّر إرسال الطلب، حاول مجدّداً'); return; }
      setMine((m) => ({ ...(m || {}), request: d.request }));
      setEditing(false);
    } catch { setErr('تعذّر الاتّصال، تحقّق من الإنترنت وحاول مجدّداً'); }
    finally { setBusy(false); }
  };

  const showStatus = pending && !editing;
  const methodName = (id) => (info.methods.find((m) => m.id === id) || {}).name || id;
  const methods = [...info.methods].sort((a, b) => (a.id === 'iburaq' ? -1 : b.id === 'iburaq' ? 1 : 0));
  const amount = amountOf(product);
  const T = info.topup, P = info.pro, F = info.free;

  const FAQ = [
    ['ما الفرق بين المشروع والتعديل؟', 'المشروع هو بناءُ تطبيقٍ جديدٍ من الصفر. والتعديل هو أيُّ طلبٍ على مشروعٍ قائم: «أضِف جدولاً»، «غيّر الألوان»، «أصلح الفلتر»… كلُّ طلبٍ ناجحٍ يُحسب تعديلاً واحداً.'],
    [`هل الـ${P.edits} تعديلاً لكلّ مشروع؟`, `لا — هي رصيدٌ مشتركٌ لكلّ مشاريعك. تستطيع صرفها كلَّها على مشروعٍ واحد، أو توزيعها: مثلاً ${Math.min(P.projects, 4)} مشاريع بـ4 تعديلات لكلٍّ منها.`],
    ['ماذا لا يُحسب من رصيدي؟', 'الإصلاحُ التلقائيّ حين يرصد المحرّك خطأً في تطبيقك ويصلحه وحده، والبناءُ الذي يفشل لأيّ سبب — لا يُخصم منهما شيء. والتعديلُ اليدويّ للألوان والخطّ من «المظهر» مجّانيّ أيضاً.'],
    ['هل هناك اشتراكٌ شهريّ أو تجديدٌ تلقائيّ؟', `لا. تدفع مرّةً واحدة والرصيدُ لك بلا تاريخ انتهاء. حين يقترب من النفاد تشحن ${T.edits} تعديلات بـ${T.ils}₪، أو تأخذ باقة Pro جديدة تضيف ${P.projects} مشاريع و${P.edits} تعديلاً فوق ما تبقّى.`],
    ['كيف أدفع ومتى يُضاف الرصيد؟', 'بتحويلٍ عاديّ من تطبيق Reflect أو من تطبيق بنكك عبر iBuraq إلى رقم PalNovaa، ثمّ ترسل تأكيداً قصيراً. نطابق التحويل ونضيف الرصيد إلى حسابك، ويصلك تأكيدٌ على بريدك وتتحوّل الصفحة تلقائياً.'],
  ];

  return (
    <div className="pne-root" dir="rtl">
      <div className="app" style={{ gridTemplateColumns: '1fr' }}>
        <main className="main">
          <header className="topbar">
            <div className="crumbs" style={{ cursor: 'pointer' }} onClick={() => navigate('/palnovaa-engine')}>
              <div className="brand-mark" style={{ width: 24, height: 24 }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#1A0D04" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2 3 7l9 5 9-5-9-5Z" /><path d="m3 12 9 5 9-5" /><path d="m3 17 9 5 9-5" /></svg></div>
              <b style={{ color: 'var(--text)' }}>PalNovaa Engine</b><span className="sep">/</span><span>الأسعار</span>
            </div>
            <div className="top-actions">
              <button className="btn" onClick={() => navigate('/palnovaa-engine')}>العودة للمحرّك</button>
            </div>
          </header>

          <section className="pricing">
            <svg className="contours" ref={contoursRef} preserveAspectRatio="xMidYMid slice" />
            <div className="pricing-inner">
              <div className="peyebrow"><span>خطط محرّك بالنوفا</span></div>
              <h1>ادفع لما تبنيه — مرّةً واحدة</h1>
              <p className="sub">رصيدٌ بالمشاريع والتعديلات، بلا اشتراكٍ شهريّ ولا تاريخ انتهاء. ادفع محلّيّاً عبر Reflect أو iBuraq — بلا بطاقة ائتمان.</p>

              {credits && (
                <div className="pr-mybal">
                  <span>رصيدك الآن</span>
                  <b className={`t-${credits.tone}`}><i />{editsTxt(credits.eL)}</b>
                  <em>·</em>
                  <b className={`t-${credits.pTone}`}><i />{projTxt(credits.pL)}</b>
                  {pending && <span className="pr-mybal-p">طلبك قيد المعالجة</span>}
                </div>
              )}

              <div className="plans plans3">
                {/* المجّانيّ */}
                <div className="plan">
                  <h3>Free</h3>
                  <div className="ptag">للتجربة والبداية</div>
                  <div className="price"><b>0<i>₪</i></b><small>للأبد</small></div>
                  <div className="pils">بلا بطاقة ولا التزام</div>
                  <div className="pquota">
                    <div><span>{IcoProj}</span><b>{F.projects}</b><small>{F.projects === 1 ? 'مشروع جديد' : 'مشاريع جديدة'}</small></div>
                    <div><span>{IcoEdit}</span><b>{F.edits}</b><small>{F.edits < 3 ? 'تعديل' : 'تعديلات'}</small></div>
                  </div>
                  <div className="pline" />
                  <ul>
                    <li>{Check}<span>معاينة حيّة + رابط دائم لكلّ مشروع</span></li>
                    <li>{Check}<span>بيانات فلسطين الجاهزة + رفع GeoJSON / CSV</span></li>
                    <li>{Check}<span>إصلاحٌ تلقائيّ للأخطاء — مجّاناً</span></li>
                    <li>{Dash}<span style={{ color: 'var(--faint)' }}>محرّر PalNovaa Engine 1.0 للتعديلات الدقيقة</span></li>
                  </ul>
                  <div className="cta"><button className="btn" onClick={() => navigate('/palnovaa-engine')}>ابدأ مجاناً</button></div>
                </div>

                {/* Pro */}
                <div className="plan feat">
                  <span className="pbadge">الأكثر شيوعاً</span>
                  <h3>Pro</h3>
                  <div className="ptag">للمحترفين والعمل الجادّ</div>
                  <div className="price"><b>{info.ils}<i>₪</i></b><small>دفعةً واحدة</small></div>
                  <div className="pils">≈ ${info.usd} · بلا اشتراك ولا تجديدٍ تلقائيّ</div>
                  <div className="pquota">
                    <div><span>{IcoProj}</span><b>{P.projects}</b><small>مشاريع جديدة</small></div>
                    <div><span>{IcoEdit}</span><b>{P.edits}</b><small>تعديلاً مشتركاً</small></div>
                  </div>
                  <div className="pline" />
                  <ul>
                    <li>{Check}<span>التعديلات رصيدٌ لكلّ مشاريعك — وزّعها كما تشاء</span></li>
                    <li>{Check}<span>محرّر PalNovaa Engine 1.0 للتعديلات الدقيقة</span></li>
                    <li>{Check}<span>أولويّة في طابور البناء + بيانات أكبر</span></li>
                    <li>{Check}<span>بلا علامة ترويجيّة</span></li>
                  </ul>
                  <div className="cta">
                    {pending && req?.kind !== 'topup'
                      ? <button className="btn pro-pending" onClick={() => openCheckout({ kind: 'pro' })}><span className="pp-dot" />طلبك قيد المعالجة</button>
                      : <button className="btn pro-cta" onClick={() => openCheckout({ kind: 'pro', force: true })}>{isPro ? `باقة Pro جديدة · ${info.ils}₪` : `احصل على Pro · ${info.ils}₪`}</button>}
                  </div>
                </div>

                {/* الشحن */}
                <div className="plan ptop">
                  <h3>شحن تعديلات</h3>
                  <div className="ptag">حين يقترب رصيدك من النفاد</div>
                  <div className="price"><b>{T.ils}<i>₪</i></b><small>لكلّ {T.edits} تعديلات</small></div>
                  <div className="pils">تُضاف فوق رصيدك الحاليّ</div>
                  <div className="pstep" role="group" aria-label="عدد الحزم">
                    <button type="button" onClick={() => setPacks((n) => Math.max(1, n - 1))} disabled={packs <= 1} aria-label="أقلّ">−</button>
                    <div><b>{packs * T.edits}</b><small>{packs * T.edits <= 10 ? 'تعديلات' : 'تعديلاً'} · {packs * T.ils}₪</small></div>
                    <button type="button" onClick={() => setPacks((n) => Math.min(T.maxPacks || 4, n + 1))} disabled={packs >= (T.maxPacks || 4)} aria-label="أكثر">+</button>
                  </div>
                  <div className="pline" />
                  <ul>
                    <li>{Check}<span>لكلّ مشاريعك القائمة</span></li>
                    <li>{Check}<span>بلا تاريخ انتهاء</span></li>
                  </ul>
                  <div className="cta">
                    {pending && req?.kind === 'topup'
                      ? <button className="btn pro-pending" onClick={() => openCheckout({ kind: 'topup' })}><span className="pp-dot" />طلبك قيد المعالجة</button>
                      : <button className="btn" onClick={() => openCheckout({ kind: 'topup', packs, force: true })}>اشحن {packs * T.edits} تعديلات · {packs * T.ils}₪</button>}
                  </div>
                </div>
              </div>

              {/* كيف يُحسب الرصيد */}
              <div className="pcalc">
                <h2>كيف يُحسب رصيدك؟</h2>
                <div className="pcalc-grid">
                  <div className="pcalc-i"><span className="pc-ic">{IcoProj}</span><b>مشروع</b><p>كلُّ تطبيقٍ جديدٍ تبنيه من الصفر وينجح بناؤه.</p></div>
                  <div className="pcalc-i"><span className="pc-ic">{IcoEdit}</span><b>تعديل</b><p>كلُّ طلبٍ ناجحٍ على مشروعٍ قائم. الرصيدُ مشتركٌ لكلّ مشاريعك.</p></div>
                  <div className="pcalc-i free"><span className="pc-ic">{IcoHeal}</span><b>مجّانيّ دائماً</b><p>الإصلاحُ التلقائيّ للأخطاء، والبناءُ الفاشل، وتعديلُ «المظهر» يدويّاً.</p></div>
                </div>
                <div className="pcalc-meter">
                  <div className="pcm-bar" aria-hidden="true">{Array.from({ length: P.edits }, (_, i) => <i key={i} className={i < 4 ? 'r' : i < 8 ? 'o' : 'g'} />)}</div>
                  <div className="pcm-legend">
                    <span className="g"><i />{P.edits}–{Math.ceil(P.edits / 2)} رصيدٌ مريح</span>
                    <span className="o"><i />8–5 فكّر بالشحن</span>
                    <span className="r"><i />4 فأقلّ — ننبّهك فوق بار الطلب</span>
                  </div>
                </div>
              </div>

              <div className="paysec">
                <div className="paysec-txt">
                  <span className="paysec-eye">{QrIcon}الدفع بمسح الرمز</span>
                  <h2>امسح، أدخل المبلغ، وانتهيت</h2>
                  <p>رمزٌ واحدٌ ثابت يعمل من تطبيق <b>iBuraq</b> أو من تطبيق <b>بنكك</b> مباشرةً — بلا بطاقة ولا رقم حساب تكتبه.</p>
                  <ol className="paysec-steps">
                    <li><b>1</b><span>افتح iBuraq أو تطبيق بنكك واختر <em>مسح رمز QR</em></span></li>
                    <li><b>2</b><span>امسح الرمز وأدخل المبلغ: <em>{info.ils}₪</em> لـPro أو <em>{T.ils}₪</em> لكلّ {T.edits} تعديلات</span></li>
                    <li><b>3</b><span>أرسل تأكيداً قصيراً من «احصل على Pro» أو «اشحن» — ويُضاف رصيدك</span></li>
                  </ol>
                  <div className="paysec-alt">
                    <span>أو حوّل إلى الرقم</span><bdi dir="ltr">{info.to}</bdi>
                    <span className="paysec-via">{methods.map((m) => <span key={m.id}><MethodMark id={m.id} size={30} />{m.name}</span>)}</span>
                  </div>
                </div>
                <div className="paysec-qr">
                  <QrCard size={208} />
                  <a className="qr-dl" href={QR_PNG} download="PalNovaa-iBuraq-QR.png">{DlIcon}حفظ الرمز</a>
                  <small className="qr-tip">على الهاتف؟ احفظ الرمز ثمّ افتحه من «المعرض» داخل شاشة المسح في تطبيق البنك.</small>
                </div>
              </div>

              <div className="pfaq">
                {FAQ.map(([q, a], i) => (
                  <div key={q} className={`pfaq-i ${faq === i ? 'on' : ''}`}>
                    <button type="button" aria-expanded={faq === i} onClick={() => setFaq(faq === i ? -1 : i)}>{q}<span aria-hidden="true">+</span></button>
                    <p>{a}</p>
                  </div>
                ))}
              </div>

              <div className="pfoot">
                باقة Pro ‏{info.ils}₪ دفعةً واحدة · شحن {T.edits} تعديلات بـ{T.ils}₪ · بلا اشتراك. للاستفسار:{' '}
                <a href={`mailto:${info.contact}`} dir="ltr" style={{ color: 'var(--text-2)' }}>{info.contact}</a>.
                {' '}بالدفع توافق على{' '}
                <b style={{ cursor: 'pointer' }} onClick={() => navigate('/terms')}>شروط الخدمة</b>،{' '}
                <b style={{ cursor: 'pointer' }} onClick={() => navigate('/palnovaa-engine/privacy')}>سياسة الخصوصيّة</b>، و
                {' '}<b style={{ cursor: 'pointer' }} onClick={() => navigate('/refund')}>سياسة الاسترداد</b>.
              </div>
            </div>
          </section>
        </main>
      </div>

      {open && (
        <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) setOpen(false); }}>
          <div className="modal paym" role="dialog" aria-modal="true" aria-labelledby="paym-title">
            <div className="modal-head">
              <div className="s-ic paym-ic">{showStatus ? Clock : <b style={{ fontSize: 13 }}>₪</b>}</div>
              <div>
                <b id="paym-title">{showStatus ? 'طلبك قيد المعالجة' : titleOf(product)}</b>
                <small>{amount}₪ · دفعةً واحدة بلا اشتراك</small>
              </div>
              <button className="icon-btn" onClick={() => setOpen(false)} aria-label="إغلاق" disabled={busy}>{XIcon}</button>
            </div>

            {showStatus ? (
              <>
                <div className="modal-body">
                  <div className="paym-done">
                    <div className="paym-done-ic">{Spark}</div>
                    <p>استلمنا طلبك. نتحقّق من التحويل ونضيف {req.kind === 'topup' ? <b>{editsTxt(req.edits)}</b> : <b>باقة Pro</b>} إلى رصيدك في أقرب وقت، وسيصلك تأكيدٌ على بريدك.</p>
                  </div>
                  <dl className="paym-sum">
                    <div><dt>الطلب</dt><dd>{req.kind === 'topup' ? `شحن ${editsTxt(req.edits)}` : `باقة Pro (${projTxt(req.projects)} · ${editsTxt(req.edits)})`}</dd></div>
                    <div><dt>طريقة الدفع</dt><dd>{methodName(req.method)}</dd></div>
                    <div><dt>المبلغ</dt><dd>{req.amountIls}₪</dd></div>
                    <div><dt>الرقم المحوِّل</dt><dd dir="ltr">{req.phone}</dd></div>
                    <div><dt>البريد</dt><dd dir="ltr">{req.email}</dd></div>
                    {req.reference && <div><dt>رقم العمليّة</dt><dd dir="ltr">{req.reference}</dd></div>}
                  </dl>
                  <p className="paym-note">ستتحوّل هذه الصفحة تلقائياً حين يُضاف الرصيد. أيّ سؤال؟ راسلنا على <a href={`mailto:${info.contact}`} dir="ltr">{info.contact}</a></p>
                </div>
                <div className="modal-foot">
                  <button className="btn" onClick={() => { setEditing(true); setStep(2); }}>تعديل البيانات</button>
                  <span className="sp" />
                  <button className="btn primary" onClick={() => setOpen(false)}>تمّ</button>
                </div>
              </>
            ) : (
              <form onSubmit={submit} noValidate>
                <div className="paym-prog" aria-hidden="true"><i className="on" /><i className={step === 2 ? 'on' : ''} /></div>
                <div className="modal-body">
                  {req?.status === 'rejected' && (
                    <div className="paym-err" role="status">لم نتمكّن من مطابقة تحويلك السابق. تأكّد من الرقم الذي حوّلت منه وأعد الإرسال، أو راسلنا.</div>
                  )}

                  {step === 1 ? (<>
                    {product.kind === 'topup' && (
                      <div className="paym-packs">
                        <span>عدد التعديلات</span>
                        <div className="pstep sm">
                          <button type="button" onClick={() => setProduct((p) => ({ ...p, packs: Math.max(1, p.packs - 1) }))} disabled={product.packs <= 1} aria-label="أقلّ">−</button>
                          <div><b>{product.packs * T.edits}</b><small>{product.packs * T.ils}₪</small></div>
                          <button type="button" onClick={() => setProduct((p) => ({ ...p, packs: Math.min(T.maxPacks || 4, p.packs + 1) }))} disabled={product.packs >= (T.maxPacks || 4)} aria-label="أكثر">+</button>
                        </div>
                      </div>
                    )}
                    <div className="paym-step"><span>1</span>اختر طريقة الدفع</div>
                    <div className="paym-methods" role="radiogroup">
                      {methods.map((m) => {
                        const mm = METHOD_META[m.id] || {};
                        return (
                          <button type="button" key={m.id} role="radio" aria-checked={form.method === m.id} style={{ '--mc': mm.color }}
                            className={`paym-method ${form.method === m.id ? 'on' : ''}`} onClick={() => setForm((f) => ({ ...f, method: m.id }))}>
                            <MethodMark id={m.id} size={44} />
                            <span><b>{m.name}{mm.badge && <em className="paym-badge">{mm.badge}</em>}</b><small>{mm.sub}</small></span>
                            <em className="paym-radio" />
                          </button>
                        );
                      })}
                    </div>

                    {form.method === 'iburaq' ? (<>
                      <div className="paym-step"><span>2</span>امسح الرمز وادفع</div>
                      <div className="paym-scan">
                        <QrCard size={176} />
                        <div className="paym-scan-side">
                          <div className="paym-scan-amt"><small>المبلغ</small><b>{amount}<i>₪</i></b>
                            <button type="button" className="btn" onClick={() => copy(String(amount), 'المبلغ')}>{CopyIcon}نسخ</button></div>
                          <ol className="paym-how">
                            <li>افتح <b>iBuraq</b> أو تطبيق <b>بنكك</b></li>
                            <li>اختر «مسح رمز QR» وامسح الرمز</li>
                            <li>أدخل <b>{amount}₪</b> وأكّد الدفع</li>
                          </ol>
                          <a className="qr-dl sm" href={QR_PNG} download="PalNovaa-iBuraq-QR.png">{DlIcon}حفظ الرمز للهاتف</a>
                        </div>
                      </div>
                      <div className="paym-alt">لا تستطيع المسح؟ حوّل إلى <bdi dir="ltr">{info.to}</bdi>
                        <button type="button" onClick={() => copy(info.to)}>{CopyIcon}نسخ الرقم</button></div>
                    </>) : (<>
                      <div className="paym-step"><span>2</span>حوّل المبلغ</div>
                      <div className="paym-ticket">
                        <div className="paym-tk-row">
                          <div><small>المبلغ</small><b>{amount}<i>₪</i></b></div>
                          <button type="button" className="btn" onClick={() => copy(String(amount), 'المبلغ')}>{CopyIcon}نسخ</button>
                        </div>
                        <div className="paym-tk-cut" />
                        <div className="paym-tk-row">
                          <div><small>إلى الرقم</small><b dir="ltr" className="mono">{info.to}</b></div>
                          <button type="button" className="btn" onClick={() => copy(info.to)}>{CopyIcon}نسخ</button>
                        </div>
                      </div>
                      <ol className="paym-how">
                        {(METHOD_META[form.method]?.steps || []).map((t) => <li key={t}>{t}</li>)}
                        <li>أدخل الرقم <bdi dir="ltr">{info.to}</bdi> والمبلغ <b>{amount}₪</b> وأكّد التحويل</li>
                      </ol>
                    </>)}
                  </>) : (<>
                    <div className="paym-recap">
                      <MethodMark id={form.method} size={34} />
                      <span>{amount}₪ عبر <b>{methodName(form.method)}</b>{form.method === 'iburaq' ? ' — مسح الرمز' : <> إلى <bdi dir="ltr">{info.to}</bdi></>}<small>{titleOf(product)}</small></span>
                      <button type="button" onClick={() => setStep(1)}>تغيير</button>
                    </div>
                    <div className="paym-step"><span>3</span>أكّد بياناتك</div>
                    <div className="field">
                      <label htmlFor="paym-phone">رقم هاتفك المسجّل في التطبيق الذي دفعت منه</label>
                      <input id="paym-phone" inputMode="tel" autoComplete="tel" placeholder="05XXXXXXXX" value={form.phone} dir="ltr" autoFocus
                        onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} required />
                    </div>
                    <div className="field">
                      <label htmlFor="paym-email">بريد حسابك — يصلك عليه التأكيد</label>
                      <input id="paym-email" type="email" autoComplete="email" placeholder="name@example.com" value={form.email} dir="ltr"
                        onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} required />
                    </div>
                    <div className="field">
                      <label htmlFor="paym-ref">رقم العمليّة <span style={{ color: 'var(--faint)' }}>(اختياريّ — يسرّع الإضافة)</span></label>
                      <input id="paym-ref" placeholder="مثال: 48213977" value={form.reference} dir="ltr"
                        onChange={(e) => setForm((f) => ({ ...f, reference: e.target.value }))} />
                    </div>
                  </>)}
                  {err && <div className="paym-err" role="alert">{err}</div>}
                </div>
                <div className="modal-foot">
                  {step === 1 ? (<>
                    <span className="note">للاستفسار: <a href={`mailto:${info.contact}`} dir="ltr">{info.contact}</a></span>
                    <span className="sp" />
                    <button type="button" className="btn accent" onClick={() => { setErr(''); setStep(2); }}>دفعتُ — التالي</button>
                  </>) : (<>
                    <button type="button" className="btn" onClick={() => setStep(1)} disabled={busy}>رجوع</button>
                    <span className="sp" />
                    <button type="submit" className="btn accent" disabled={busy}>{busy ? 'جارٍ الإرسال…' : 'أرسل التأكيد'}</button>
                  </>)}
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      <div className={`toast ${toast ? 'show' : ''}`}><i /><span>{toast}</span></div>
    </div>
  );
}
