import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import useEngineBranding from '../hooks/useEngineBranding';
import './PalNovaaEngine.css';

/* ============================================================================
   PalNovaa Engine — صفحة الأسعار  (/palnovaa-engine/pricing)
   الاشتراك بالدفع المحلّيّ: يحوّل المشترك 25₪ عبر Reflect أو iBuraq إلى رقم PalNovaa،
   ثمّ يرسل بريدَه والرقمَ الذي حوّل منه. يظهر له «قيد المعالجة»، وحين يُطابَق التحويل
   تُفعَّل Pro على حسابه تلقائياً (تراقبها الصفحة وتحوّله للمحرّك).
   بياناتُ التحويل (الرقم، السعر، الطرق) تأتي من الخادم: GET /engine/pay/info.
   ============================================================================ */

const API = import.meta.env.VITE_API_URL || '/api';
const FALLBACK = { to: '0595723393', ils: 25, usd: 7, days: 30, contact: 'palnovaa.contact@gmail.com', methods: [{ id: 'reflect', name: 'Reflect' }, { id: 'iburaq', name: 'iBuraq' }] };
const METHOD_HINT = { reflect: 'من تطبيق Reflect: تحويل ← إلى رقم هاتف', iburaq: 'من تطبيق بنكك: الدفع الفوريّ iBuraq ← إلى رقم هاتف' };
const METHOD_META = {
  reflect: { sub: 'محفظة Reflect', mark: 'R', color: '#7C5CFF', steps: ['افتح تطبيق Reflect', 'اختر «تحويل» ثمّ «إلى رقم هاتف»'] },
  iburaq: { sub: 'الدفع الفوريّ من بنكك', mark: 'iB', color: '#1FA37A', steps: ['افتح تطبيق بنكك', 'اختر الدفع الفوريّ iBuraq ثمّ «إلى رقم هاتف»'] },
};
const FAQ = [
  ['كيف أدفع؟', 'بتحويلٍ عاديّ من تطبيق Reflect أو من تطبيق بنكك عبر الدفع الفوريّ iBuraq إلى رقم PalNovaa — بلا بطاقة ائتمان ولا حسابٍ خارجيّ.'],
  ['متى تتفعّل Pro؟', 'بعد إرسال تأكيد التحويل نطابقه ونفعّل Pro على حسابك، ويصلك تأكيدٌ على بريدك وتتحوّل الصفحة تلقائياً.'],
  ['هل يتجدّد الاشتراك تلقائياً؟', 'لا خصمَ تلقائيّ أبداً. الاشتراك 30 يوماً، وتجدّده بتحويلٍ جديد متى شئت — وأيّامك المتبقّية تُضاف فوق المدّة الجديدة.'],
  ['ماذا يحدث عند انتهاء المدّة؟', 'يعود حسابك للخطّة المجّانيّة ومشاريعُك وروابطُها الدائمة تبقى كما هي.'],
];

const Check = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#3DB37E" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>;
const Dash = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5A616B" strokeWidth="2.2" strokeLinecap="round"><path d="M5 12h14" /></svg>;
const XIcon = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>;
const CopyIcon = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>;
const Clock = <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
const Spark = <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>;

const PLANS = [
  {
    id: 'free', name: 'Free', tag: 'للتجربة والبداية', price: '0', unit: '',
    cta: 'ابدأ مجاناً', feat: false,
    items: [
      { ok: true, t: 'رصيد بناء 60 ألف توكن' },
      { ok: true, t: '~10 توليدات في اليوم' },
      { ok: true, t: 'حتى 3 مشاريع محفوظة' },
      { ok: true, t: 'معاينة حيّة + رابط دائم /pe' },
      { ok: true, t: 'رفع GeoJSON / CSV' },
      { ok: false, t: 'نُسَخ وتراجع غير محدود' },
      { ok: false, t: 'أولويّة في التوليد' },
    ],
  },
  {
    id: 'pro', name: 'Pro', tag: 'للمحترفين والعمل الجادّ', price: '25', unit: '/ شهر',
    feat: true, badge: 'الأكثر شيوعاً',
    items: [
      { ok: true, t: '~100 توليدة في اليوم' },
      { ok: true, t: 'مشاريع غير محدودة' },
      { ok: true, t: 'نُسَخ وتراجع كامل' },
      { ok: true, t: 'بثٌّ حيّ + إصلاحٌ ذاتيّ للأخطاء' },
      { ok: true, t: 'بيانات أكبر وأولويّة في التوليد' },
      { ok: true, t: 'بلا علامة ترويجيّة' },
    ],
  },
];

const authHeaders = () => { const t = localStorage.getItem('token'); return t ? { Authorization: `Bearer ${t}` } : {}; };
const storedUser = () => { try { return JSON.parse(localStorage.getItem('user') || '{}') || {}; } catch { return {}; } };
const fmtDay = (d) => { try { return new Intl.DateTimeFormat('ar-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d)); } catch { return ''; } };

export default function PalNovaaEnginePricing() {
  const navigate = useNavigate();
  useEngineBranding();
  const [toast, setToast] = useState('');
  const [info, setInfo] = useState(FALLBACK);
  const [mine, setMine] = useState(null);          // { request, plan, periodEnd } للمستخدم المسجَّل
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ method: 'reflect', email: '', phone: '', reference: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(false);   // تعديلُ طلبٍ معلّقٍ دون أن تتغيّر حالتُه
  const [step, setStep] = useState(1);             // نافذة الدفع: ١ التحويل · ٢ التأكيد
  const [faq, setFaq] = useState(0);
  const contoursRef = useRef(null);
  const toastTimer = useRef(null);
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

  /* بياناتُ التحويل العامّة */
  useEffect(() => {
    fetch(`${API}/engine/pay/info`).then((r) => r.json()).then((d) => { if (d?.ok) setInfo({ ...FALLBACK, ...d }); }).catch(() => {});
  }, []);

  /* حالةُ المستخدم: آخرُ طلبٍ وخطّتُه */
  const loadMine = () => {
    if (!localStorage.getItem('token')) return Promise.resolve(null);
    return fetch(`${API}/engine/pay/mine`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d?.ok) { setMine(d); return d; } return null; })
      .catch(() => null);
  };
  useEffect(() => { loadMine(); }, []);

  const pending = mine?.request?.status === 'pending';
  const isPro = mine?.plan === 'pro';

  /* أثناء انتظار المعالجة: مراقبةٌ هادئة؛ حين تُفعَّل Pro نُبلغه ونحوّله */
  useEffect(() => {
    if (!pending) return undefined;
    const id = setInterval(async () => {
      const d = await loadMine();
      if (d?.plan === 'pro' && d?.request?.status === 'approved') {
        clearInterval(id);
        showToast('تمّ تفعيل Pro على حسابك! يتمّ تحويلك للمحرّك…');
        setTimeout(() => navigate('/palnovaa-engine'), 1600);
      }
    }, 15000);
    return () => clearInterval(id);
  }, [pending]); // eslint-disable-line react-hooks/exhaustive-deps

  const openCheckout = () => {
    if (!loggedIn) { navigate('/login', { state: { from: '/palnovaa-engine/pricing' } }); return; }
    const u = storedUser();
    const r = mine?.request;
    setForm({
      method: (pending && r?.method) || 'reflect',
      email: (pending && r?.email) || u.email || '',
      phone: (pending && r?.phone) || '',
      reference: (pending && r?.reference) || '',
    });
    setErr('');
    setEditing(false);
    setStep(pending ? 2 : 1);
    setOpen(true);
  };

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
        body: JSON.stringify({ ...form, email: form.email.trim(), phone: digits }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.status === 401 || r.status === 403) { navigate('/login', { state: { from: '/palnovaa-engine/pricing' } }); return; }
      if (!r.ok || !d?.ok) { setErr(d?.reason || 'تعذّر إرسال الطلب، حاول مجدّداً'); return; }
      setMine((m) => ({ ...(m || {}), request: d.request }));
      setEditing(false);
    } catch { setErr('تعذّر الاتّصال، تحقّق من الإنترنت وحاول مجدّداً'); }
    finally { setBusy(false); }
  };

  const req = mine?.request;
  const showStatus = req?.status === 'pending' && !editing;
  const methodName = (id) => (info.methods.find((m) => m.id === id) || {}).name || id;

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
              <h1>ابنِ تطبيقات GIS بلا حدود</h1>
              <p className="sub">ابدأ مجاناً، ثمّ ارتقِ إلى Pro حين تجدّ. ادفع محلّيّاً بتحويلٍ بسيط عبر Reflect أو iBuraq — بلا بطاقة ائتمان.</p>

              <div className="plans">
                {PLANS.map((p) => (
                  <div className={`plan ${p.feat ? 'feat' : ''}`} key={p.id}>
                    {p.badge && <span className="pbadge">{p.badge}</span>}
                    <h3>{p.name}</h3>
                    <div className="ptag">{p.tag}</div>
                    <div className="price">
                      <b>{p.id === 'pro' ? info.ils : p.price}<i>₪</i></b><small>{p.id === 'pro' ? '/ شهر' : 'للأبد'}</small>
                    </div>
                    {p.id === 'pro'
                      ? <div className="pils">≈ ${info.usd} · {info.days} يوماً · بلا تجديدٍ تلقائيّ</div>
                      : <div className="pils">بلا بطاقة ولا التزام</div>}
                    <div className="pline" />
                    <ul>
                      {p.items.map((it, i) => (<li key={i}>{it.ok ? Check : Dash}<span style={{ color: it.ok ? 'var(--text-2)' : 'var(--faint)' }}>{it.t}</span></li>))}
                    </ul>
                    <div className="cta">
                      {p.id === 'free' && <button className="btn" onClick={() => navigate('/palnovaa-engine')}>ابدأ مجاناً</button>}
                      {p.id === 'pro' && pending && (
                        <button className="btn pro-pending" onClick={openCheckout}><span className="pp-dot" />طلبك قيد المعالجة</button>
                      )}
                      {p.id === 'pro' && !pending && isPro && (
                        <button className="btn pro-cta" onClick={openCheckout}>
                          {mine?.periodEnd ? `خطّتك الحاليّة · حتى ${fmtDay(mine.periodEnd)} — تجديد` : 'خطّتك الحاليّة — تجديد'}
                        </button>
                      )}
                      {p.id === 'pro' && !pending && !isPro && (
                        <button className="btn pro-cta" onClick={openCheckout}>اشترك بـ {info.ils}₪</button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="phow">
                <div className="phow-head">
                  <h2>كيف تدفع؟</h2>
                  <div className="phow-pay">{info.methods.map((m) => (<span key={m.id} style={{ '--mc': METHOD_META[m.id]?.color }}><i>{METHOD_META[m.id]?.mark}</i>{m.name}</span>))}</div>
                </div>
                <ol className="phow-steps">
                  <li><b>1</b><div><strong>حوّل {info.ils}₪</strong><span>من Reflect أو تطبيق بنكك إلى الرقم <bdi dir="ltr">{info.to}</bdi></span></div></li>
                  <li><b>2</b><div><strong>أرسل التأكيد</strong><span>رقمُ الهاتف الذي حوّلت منه وبريدُ حسابك — أقلّ من دقيقة</span></div></li>
                  <li><b>3</b><div><strong>تتفعّل Pro</strong><span>على حسابك لمدّة {info.days} يوماً، ويصلك تأكيدٌ على بريدك</span></div></li>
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
                اشتراك Pro ‏{info.ils}₪ لكلّ {info.days} يوماً، ويُجدَّد بتحويلٍ جديد. للاستفسار:{' '}
                <a href={`mailto:${info.contact}`} dir="ltr" style={{ color: 'var(--text-2)' }}>{info.contact}</a>.
                {' '}بالاشتراك توافق على{' '}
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
                <b id="paym-title">{showStatus ? 'طلبك قيد المعالجة' : 'الاشتراك في Pro'}</b>
                <small>{info.ils}₪ شهريّاً · ≈ ${info.usd}</small>
              </div>
              <button className="icon-btn" onClick={() => setOpen(false)} aria-label="إغلاق" disabled={busy}>{XIcon}</button>
            </div>

            {showStatus ? (
              <>
                <div className="modal-body">
                  <div className="paym-done">
                    <div className="paym-done-ic">{Spark}</div>
                    <p>استلمنا طلبك. نتحقّق من التحويل ونفعّل <b>Pro</b> على حسابك في أقرب وقت، وسيصلك تأكيدٌ على بريدك.</p>
                  </div>
                  <dl className="paym-sum">
                    <div><dt>طريقة الدفع</dt><dd>{methodName(req.method)}</dd></div>
                    <div><dt>المبلغ</dt><dd>{req.amountIls}₪</dd></div>
                    <div><dt>الرقم المحوِّل</dt><dd dir="ltr">{req.phone}</dd></div>
                    <div><dt>البريد</dt><dd dir="ltr">{req.email}</dd></div>
                    {req.reference && <div><dt>رقم العمليّة</dt><dd dir="ltr">{req.reference}</dd></div>}
                  </dl>
                  <p className="paym-note">ستتحوّل هذه الصفحة تلقائياً حين يُفعَّل حسابك. أيّ سؤال؟ راسلنا على <a href={`mailto:${info.contact}`} dir="ltr">{info.contact}</a></p>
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
                    <div className="paym-step"><span>1</span>اختر طريقة الدفع</div>
                    <div className="paym-methods" role="radiogroup">
                      {info.methods.map((m) => {
                        const mm = METHOD_META[m.id] || {};
                        return (
                          <button type="button" key={m.id} role="radio" aria-checked={form.method === m.id} style={{ '--mc': mm.color }}
                            className={`paym-method ${form.method === m.id ? 'on' : ''}`} onClick={() => setForm((f) => ({ ...f, method: m.id }))}>
                            <i className="paym-mark">{mm.mark}</i>
                            <span><b>{m.name}</b><small>{mm.sub}</small></span>
                            <em className="paym-radio" />
                          </button>
                        );
                      })}
                    </div>

                    <div className="paym-step"><span>2</span>حوّل المبلغ</div>
                    <div className="paym-ticket">
                      <div className="paym-tk-row">
                        <div><small>المبلغ</small><b>{info.ils}<i>₪</i></b></div>
                        <button type="button" className="btn" onClick={() => copy(String(info.ils), 'المبلغ')}>{CopyIcon}نسخ</button>
                      </div>
                      <div className="paym-tk-cut" />
                      <div className="paym-tk-row">
                        <div><small>إلى الرقم</small><b dir="ltr" className="mono">{info.to}</b></div>
                        <button type="button" className="btn" onClick={() => copy(info.to)}>{CopyIcon}نسخ</button>
                      </div>
                    </div>
                    <ol className="paym-how">
                      {(METHOD_META[form.method]?.steps || [METHOD_HINT[form.method] || '']).map((t) => <li key={t}>{t}</li>)}
                      <li>أدخل الرقم <bdi dir="ltr">{info.to}</bdi> والمبلغ <b>{info.ils}₪</b> وأكّد التحويل</li>
                    </ol>
                  </>) : (<>
                    <div className="paym-recap">
                      <i className="paym-mark" style={{ '--mc': METHOD_META[form.method]?.color }}>{METHOD_META[form.method]?.mark}</i>
                      <span>{info.ils}₪ عبر <b>{methodName(form.method)}</b> إلى <bdi dir="ltr">{info.to}</bdi></span>
                      <button type="button" onClick={() => setStep(1)}>تغيير</button>
                    </div>
                    <div className="paym-step"><span>3</span>أكّد بياناتك</div>
                    <div className="field">
                      <label htmlFor="paym-phone">رقم الهاتف الذي حوّلت منه</label>
                      <input id="paym-phone" inputMode="tel" autoComplete="tel" placeholder="05XXXXXXXX" value={form.phone} dir="ltr" autoFocus
                        onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} required />
                    </div>
                    <div className="field">
                      <label htmlFor="paym-email">بريد حسابك — يصلك عليه تأكيد التفعيل</label>
                      <input id="paym-email" type="email" autoComplete="email" placeholder="name@example.com" value={form.email} dir="ltr"
                        onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} required />
                    </div>
                    <div className="field">
                      <label htmlFor="paym-ref">رقم العمليّة <span style={{ color: 'var(--faint)' }}>(اختياريّ — يسرّع التفعيل)</span></label>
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
