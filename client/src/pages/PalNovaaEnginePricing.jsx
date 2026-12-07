import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import useEngineBranding from '../hooks/useEngineBranding';
import { creditsOf, editsTxt, projTxt } from './engine/Credits';
import './PalNovaaEngine.css';

/* ============================================================================
   PalNovaa Engine — صفحة الأسعار  (/palnovaa-engine/pricing)
   الرصيد بالمشاريع والتعديلات — لا اشتراكات ولا تجديد:
     مجّانيّ: مشروعان + 4 تعديلات · Pro ‏25₪ مرّةً: 6 مشاريع + 18 تعديلاً · شحن: 5 تعديلات بـ7₪.
   الدفع محلّيّ: تحويلٌ عبر Reflect أو iBuraq إلى رقم PalNovaa، ثمّ تأكيدٌ ببريد الحساب والرقم المحوِّل.
   يرى المشترك «قيد المعالجة» ثمّ يُضاف الرصيد إلى حسابه (تراقبه الصفحة وتحوّله للمحرّك).
   ?buy=pro | ?buy=topup يفتح نافذة الدفع مباشرةً (من تنبيهات المحرّك).
   كلُّ الأرقام من الخادم: GET /engine/pay/info.
   ============================================================================ */

const API = import.meta.env.VITE_API_URL || '/api';
const FALLBACK = {
  to: '0595723393', ils: 25, usd: 7, contact: 'palnovaa.contact@gmail.com',
  free: { projects: 2, edits: 4 }, pro: { projects: 6, edits: 18 }, topup: { edits: 5, ils: 7, maxPacks: 4 },
  methods: [{ id: 'reflect', name: 'Reflect' }, { id: 'iburaq', name: 'iBuraq' }],
};
const QR_SRC = '/pay/iburaq-qr.png';   // رمزٌ ثابتٌ للدفع عبر iBuraq — يظهر فقط إن وُجد الملفّ
const METHOD_META = {
  reflect: { sub: 'محفظة Reflect', icon: '/pay/reflect.svg', color: '#E07B39', steps: ['افتح تطبيق Reflect', 'اختر «تحويل» ثمّ «إلى رقم هاتف»'] },
  iburaq: { sub: 'الدفع الفوريّ من بنكك', icon: '/pay/iburaq.svg', color: '#E07B39', steps: ['افتح تطبيق بنكك', 'اختر الدفع الفوريّ iBuraq ثمّ «إلى رقم هاتف» — أو امسح الرمز'] },
};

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
  return <i className="paym-mark2" style={{ width: size, height: size }}>{m ? <img src={m.icon} alt="" width={size - 8} height={size - 8} /> : null}</i>;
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
  const [form, setForm] = useState({ method: 'reflect', email: '', phone: '', reference: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(false);
  const [step, setStep] = useState(1);
  const [faq, setFaq] = useState(0);
  const [qrOk, setQrOk] = useState(false);
  const contoursRef = useRef(null);
  const toastTimer = useRef(null);
  const autoOpened = useRef(false);
  const loggedIn = !!localStorage.getItem('token');

  const showToast = (m) => { setToast(m); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 2600); };
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  /* هل رُفع رمزُ QR؟ (ملفٌّ ثابت — يظهر قسمه فقط إن وُجد) */
  useEffect(() => { const im = new Image(); im.onload = () => setQrOk(true); im.onerror = () => setQrOk(false); im.src = QR_SRC; }, []);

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
      method: (usePending && req?.method) || 'reflect',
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
  const amount = amountOf(product);
  const T = info.topup, P = info.pro, F = info.free;

  const FAQ = [
    ['ما الفرق بين المشروع والتعديل؟', 'المشروع هو بناءُ تطبيقٍ جديدٍ من الصفر. والتعديل هو أيُّ طلبٍ على مشروعٍ قائم: «أضِف جدولاً»، «غيّر الألوان»، «أصلح الفلتر»… كلُّ طلبٍ ناجحٍ يُحسب تعديلاً واحداً.'],
    [`هل الـ${P.edits} تعديلاً لكلّ مشروع؟`, `لا — هي رصيدٌ مشتركٌ لكلّ مشاريعك. تستطيع صرفها كلَّها على مشروعٍ واحد، أو توزيعها: مثلاً ${Math.min(P.projects, 4)} مشاريع بـ4–5 تعديلات لكلٍّ منها.`],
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
                    <div><span>{IcoProj}</span><b>{F.projects}</b><small>مشاريع جديدة</small></div>
                    <div><span>{IcoEdit}</span><b>{F.edits}</b><small>تعديلات</small></div>
                  </div>
                  <div className="pline" />
                  <ul>
                    <li>{Check}<span>معاينة حيّة + رابط دائم لكلّ مشروع</span></li>
                    <li>{Check}<span>بيانات فلسطين الجاهزة + رفع GeoJSON / CSV</span></li>
                    <li>{Check}<span>إصلاحٌ تلقائيّ للأخطاء — مجّاناً</span></li>
                    <li>{Dash}<span style={{ color: 'var(--faint)' }}>محرّر Claude للتعديلات الدقيقة</span></li>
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
                    <li>{Check}<span>محرّر Claude للتعديلات الدقيقة</span></li>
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

              <div className="phow">
                <div className="phow-head">
                  <h2>كيف تدفع؟</h2>
                  <div className="phow-pay">{info.methods.map((m) => (<span key={m.id}><MethodMark id={m.id} size={26} />{m.name}</span>))}</div>
                </div>
                <ol className="phow-steps">
                  <li><b>1</b><div><strong>حوّل المبلغ</strong><span>من Reflect أو تطبيق بنكك (iBuraq) إلى الرقم <bdi dir="ltr">{info.to}</bdi>{qrOk ? ' أو امسح الرمز' : ''}</span></div></li>
                  <li><b>2</b><div><strong>أرسل التأكيد</strong><span>رقمُ الهاتف الذي حوّلت منه وبريدُ حسابك — أقلّ من دقيقة</span></div></li>
                  <li><b>3</b><div><strong>يُضاف رصيدك</strong><span>مشاريعك وتعديلاتك على حسابك، ويصلك تأكيدٌ على بريدك</span></div></li>
                </ol>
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
                <b style={{ cursor: 'pointer' }} onClick={() => navigate('/privacy')}>سياسة الخصوصيّة</b>، و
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
                      {info.methods.map((m) => {
                        const mm = METHOD_META[m.id] || {};
                        return (
                          <button type="button" key={m.id} role="radio" aria-checked={form.method === m.id} style={{ '--mc': mm.color }}
                            className={`paym-method ${form.method === m.id ? 'on' : ''}`} onClick={() => setForm((f) => ({ ...f, method: m.id }))}>
                            <MethodMark id={m.id} size={44} />
                            <span><b>{m.name}</b><small>{mm.sub}</small></span>
                            <em className="paym-radio" />
                          </button>
                        );
                      })}
                    </div>

                    <div className="paym-step"><span>2</span>حوّل المبلغ</div>
                    <div className={`paym-xfer ${form.method === 'iburaq' && qrOk ? 'has-qr' : ''}`}>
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
                      {form.method === 'iburaq' && qrOk && (
                        <figure className="paym-qr">
                          <img src={QR_SRC} alt="رمز الدفع عبر iBuraq" width="148" height="148" />
                          <figcaption>امسحه من تطبيق بنكك<small>ثمّ أدخل المبلغ {amount}₪</small></figcaption>
                        </figure>
                      )}
                    </div>
                    <ol className="paym-how">
                      {(METHOD_META[form.method]?.steps || []).map((t) => <li key={t}>{t}</li>)}
                      <li>أدخل الرقم <bdi dir="ltr">{info.to}</bdi> والمبلغ <b>{amount}₪</b> وأكّد التحويل</li>
                    </ol>
                  </>) : (<>
                    <div className="paym-recap">
                      <MethodMark id={form.method} size={34} />
                      <span>{amount}₪ عبر <b>{methodName(form.method)}</b> إلى <bdi dir="ltr">{info.to}</bdi><small>{titleOf(product)}</small></span>
                      <button type="button" onClick={() => setStep(1)}>تغيير</button>
                    </div>
                    <div className="paym-step"><span>3</span>أكّد بياناتك</div>
                    <div className="field">
                      <label htmlFor="paym-phone">رقم الهاتف الذي حوّلت منه</label>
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
                    <button type="button" className="btn accent" onClick={() => { setErr(''); setStep(2); }}>حوّلتُ المبلغ — التالي</button>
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
