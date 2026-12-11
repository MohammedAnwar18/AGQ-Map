import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import useEngineBranding from '../hooks/useEngineBranding';
import PlatformBar, { CONTACT, CopyEmail, Wordmark } from './platform/PlatformBar';
import './platform/platform.css';
import './Support.css';

/* مركزُ الدعم: بحثٌ في الأجوبة، ثمّ رسالةٌ تصل إلى بريد PalNovaa (backend/routes/support.js). */
const TOPICS = [
  { id: 'account', t: 'الحساب والدخول', qa: [
    ['نسيتُ كلمة المرور', <>افتح <Link to="/login">صفحة الدخول</Link> واضغط «نسيت كلمة المرور؟»، ثمّ اكتب بريدك. يصلك رمزٌ تضع به كلمةً جديدة.</>, 'نسيت كلمة السر استعادة رمز باسورد'],
    ['لم يصلني رمز التحقّق', 'ابحث في مجلّد الرسائل غير المرغوبة، وتأكّد أنّ البريد مكتوبٌ كما سجّلت به. إن لم تجده فاطلب رمزاً جديداً، أو راسلنا من البريد نفسه.', 'كود ايميل لم يصل otp'],
    ['كيف أنشئ حساباً؟', <>من <Link to="/login" state={{ mode: 'register' }}>صفحة التسجيل</Link>، بحساب Google أو ببريدك وكلمة مرور. حسابٌ واحد يكفي لكلّ أقسام المنصّة.</>, 'تسجيل جوجل جديد'],
  ] },
  { id: 'build', t: 'البناء والتعديل', qa: [
    ['كيف أبدأ أوّل مشروع؟', <>اختر قسماً من <Link to="/">صفحة المنصّة</Link> واكتب فكرتك بكلامك العاديّ. يسألك الوكيل عمّا يلزم، ثمّ يبني ويراجع عمله.</>, 'البداية اول تطبيق'],
    ['كيف أحصل على نتيجةٍ أدقّ؟', 'اذكر من سيستعمل التطبيق، وما الذي يفعله فيه، وما البيانات التي يحفظها. وأرفق شعارك وبياناتك الحقيقيّة إن وُجدت، فالوكيل لا يخترعها.', 'افضل جودة وصف برومبت'],
    ['توقّف البناء أو فشل', 'أعد المحاولة؛ البناء الذي يفشل لا يُخصم من رصيدك. وإن أغلقت الصفحة أثناء البناء فقد يكمل على خوادمنا وتجده عند عودتك. إن تكرّر الفشل فأرسل لنا رابط المشروع.', 'خطأ عالق بطيء لا يعمل'],
    ['لم يعجبني التعديل الأخير', 'افتح «النُّسَخ والتراجع» أعلى مساحة العمل، واختر النسخة التي تريد الرجوع إليها.', 'رجوع نسخة سابقة استعادة تراجع'],
    ['ما الملفّات التي أستطيع إرفاقها؟', 'في قسم Geospatial: ملفّاتٌ مكانيّة مثل GeoJSON وShapefile وGeoTIFF. وفي بقيّة الأقسام: جداول CSV.', 'رفع ملف بيانات شيب فايل اكسل'],
  ] },
  { id: 'publish', t: 'النشر والملكيّة', qa: [
    ['أين يُنشر تطبيقي؟', 'على رابطٍ خاصٍّ به تحت palnovaa.com، ويعمل فور انتهاء البناء الأوّل. شاركه مع من تريد.', 'رابط لينك مشاركة استضافة'],
    ['هل أستطيع استعمال اسم نطاقٍ خاصّ بي؟', 'نعم. افتح مشروعك واضغط «دومين» أعلى مساحة العمل.', 'دومين domain نطاق'],
    ['هل الكود ملكي؟', <>نعم، التطبيقات التي تبنيها ملكُك بحسب <Link to="/terms">شروط الخدمة</Link>. تستطيع تنزيل ملفّاتها أو إرسالها إلى حسابك في GitHub.</>, 'تنزيل تحميل github كود'],
    ['هل يوجد برنامجٌ للحاسوب؟', <>نعم، لنظام ويندوز 10 و11. <a href="/api/engine/desktop/download">نزّل PalNovaa Engine</a>.</>, 'ويندوز تطبيق سطح المكتب تحميل'],
  ] },
  { id: 'billing', t: 'الرصيد والدفع', qa: [
    ['ما الفرق بين المشروع والتعديل؟', 'المشروع بناءُ تطبيقٍ جديد من الصفر. والتعديل أيُّ طلبٍ على تطبيقٍ بنيته.', 'رصيد'],
    ['كيف أدفع؟', <>من <Link to="/palnovaa-engine/pricing">صفحة الأسعار</Link>، عبر iBuraq أو Reflect. ادفع المبلغ ثمّ أرسل الطلب بالرقم الذي دفعت منه.</>, 'تحويل بنك سعر شراء'],
    ['دفعتُ ولم يُضَف رصيدي', 'تأكّد أنّ رقم الهاتف في الطلب هو الذي دفعت منه فعلاً. إن بقي الأمر فأرسل لنا بريد حسابك، ورقم الهاتف، وتاريخ الدفع.', 'لم يصل رصيد مشكلة دفع'],
    ['هل ينتهي رصيدي؟', 'لا. تستعمله متى شئت، ولا اشتراك شهريّ عليك.', 'مدة انتهاء صلاحية شهري'],
    ['كيف أستردّ ما دفعت؟', <>اطلبه خلال 14 يوماً من أوّل دفعة. التفاصيل في <Link to="/refund">سياسة الاسترداد</Link>.</>, 'استرجاع فلوس ارجاع'],
  ] },
];
// يتجاهل التشكيل واختلاف الهمزات والتاء المربوطة
const norm = (s) => String(s).toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[؟?!.،,«»"]/g, ' ').trim();
const plain = (n) => (n == null || typeof n === 'boolean' ? '' : typeof n === 'string' || typeof n === 'number' ? String(n) : Array.isArray(n) ? n.map(plain).join(' ') : plain(n.props?.children));

function Faq({ id, q, a, open, onFlip }) {
  return (
    <div className={`sp-q ${open ? 'on' : ''}`}>
      <h3><button type="button" aria-expanded={open} aria-controls={id} onClick={onFlip}><span>{q}</span><i aria-hidden="true" /></button></h3>
      <div className="sp-a" id={id}><div><p>{a}</p></div></div>
    </div>
  );
}

function ContactForm() {
  const { user } = useAuth();
  const [f, setF] = useState({ name: '', email: '', topic: 'build', link: '', message: '', website: '' });
  const [st, setSt] = useState('');            // '' · busy · ok
  const [err, setErr] = useState(null);
  const okRef = useRef(null);
  useEffect(() => { if (user) setF((x) => ({ ...x, name: x.name || user.full_name || '', email: x.email || user.email || '' })); }, [user]);
  useEffect(() => { if (st === 'ok') okRef.current?.focus(); }, [st]);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setErr(null); };
  const send = async (e) => {
    e.preventDefault();
    if (st === 'busy') return;
    if (f.message.trim().length < 10) { setErr({ field: 'message', message: 'اكتب تفاصيل أكثر قليلاً لنفهم طلبك.' }); document.getElementById('sp-message')?.focus(); return; }
    setSt('busy'); setErr(null);
    try {
      const r = await fetch('/api/support', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) { setErr({ field: d.field, message: d.message || `تعذّر الإرسال. راسلنا على ${CONTACT}` }); setSt(''); return; }
      setSt('ok');
    } catch { setErr({ message: 'انقطع الاتصال قبل الإرسال. رسالتك ما زالت هنا، أعد المحاولة.' }); setSt(''); }
  };
  if (st === 'ok') {
    return (
      <div className="sp-form sp-ok" tabIndex={-1} ref={okRef} role="status">
        <h3>وصلتنا رسالتك</h3>
        <p>نردّ عليك على <b dir="ltr">{f.email}</b>.</p>
        <button type="button" className="sp-again" onClick={() => { setF((x) => ({ ...x, message: '', link: '' })); setSt(''); }}>إرسال رسالةٍ أخرى</button>
      </div>
    );
  }
  const bad = (k) => (err?.field === k ? { 'aria-invalid': true, 'aria-describedby': 'sp-err' } : {});
  return (
    <form className="sp-form" onSubmit={send}>
      <div className="two">
        <div><label htmlFor="sp-name">الاسم</label><input id="sp-name" value={f.name} onChange={set('name')} autoComplete="name" maxLength={80} /></div>
        <div><label htmlFor="sp-email">البريد الإلكترونيّ</label><input id="sp-email" type="email" dir="ltr" required value={f.email} onChange={set('email')} autoComplete="email" maxLength={160} {...bad('email')} /></div>
      </div>
      <fieldset>
        <legend>الموضوع</legend>
        <div className="seg">
          {[...TOPICS.map((t) => [t.id, t.t]), ['other', 'استفسار آخر']].map(([id, t]) => (
            <label key={id} className={f.topic === id ? 'on' : ''}><input type="radio" name="topic" value={id} checked={f.topic === id} onChange={set('topic')} />{t}</label>
          ))}
        </div>
      </fieldset>
      {(f.topic === 'build' || f.topic === 'publish') && <div><label htmlFor="sp-link">رابط المشروع <small>إن وُجد</small></label><input id="sp-link" dir="ltr" value={f.link} onChange={set('link')} maxLength={200} /></div>}
      <div><label htmlFor="sp-message">رسالتك</label><textarea id="sp-message" rows={5} required value={f.message} onChange={set('message')} maxLength={4000} placeholder="ماذا كنت تفعل؟ وماذا ظهر لك؟" {...bad('message')} /></div>
      <input className="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={f.website} onChange={set('website')} />
      {err && <p className="sp-err" id="sp-err" role="alert">{err.message}</p>}
      <button type="submit" className="send" disabled={st === 'busy'}>{st === 'busy' ? 'نرسلها…' : 'أرسل الرسالة'}</button>
    </form>
  );
}

export default function Support() {
  useEngineBranding(true, 'مركز الدعم — PalNovaa');
  const { hash } = useLocation();
  const root = useRef(null);
  const [q, setQ] = useState('');
  const [topic, setTopic] = useState('account');
  const [open, setOpen] = useState('account-0');
  const words = useMemo(() => norm(q).split(/\s+/).filter((w) => w.length > 1), [q]);
  const hits = useMemo(() => {
    if (!words.length) return null;
    const out = [];
    TOPICS.forEach((t) => t.qa.forEach(([qq, a, k], i) => {
      const head = norm(qq + ' ' + k), all = head + ' ' + norm(plain(a));
      const score = words.reduce((s, w) => s + (head.includes(w) ? 2 : all.includes(w) ? 1 : 0), 0);
      if (score) out.push({ id: `${t.id}-${i}`, q: qq, a, score });
    }));
    return out.sort((x, y) => y.score - x.score).slice(0, 6);
  }, [words]);
  const toContact = (smooth = true) => root.current?.querySelector('#contact')?.scrollIntoView({ behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  useEffect(() => { if (hash === '#contact') { const id = setTimeout(() => toContact(), 60); return () => clearTimeout(id); } return undefined; }, [hash]);
  const cur = TOPICS.find((t) => t.id === topic);
  const list = hits || cur.qa.map(([qq, a], i) => ({ id: `${cur.id}-${i}`, q: qq, a }));
  const flip = (id) => setOpen((o) => (o === id ? '' : id));
  return (
    <div className="pf sp" dir="rtl" ref={root}>
      <PlatformBar />
      <main>
        <section className="sp-hero">
          <h1>كيف نساعدك؟</h1>
          <form role="search" onSubmit={(e) => { e.preventDefault(); if (hits?.[0]) setOpen(hits[0].id); }}>
            <label className="pf-sr" htmlFor="sp-search">ابحث في الأجوبة</label>
            <input id="sp-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث: كلمة المرور، الدفع، النشر…" autoComplete="off" />
            {q && <button type="button" onClick={() => { setQ(''); document.getElementById('sp-search')?.focus(); }}>مسح</button>}
          </form>
        </section>

        <section className="sp-body">
          <nav aria-label="مواضيع الدعم">
            {TOPICS.map((t) => (
              <button type="button" key={t.id} className={!hits && topic === t.id ? 'on' : ''} aria-pressed={!hits && topic === t.id}
                onClick={() => { setQ(''); setTopic(t.id); setOpen(`${t.id}-0`); }}>{t.t}</button>
            ))}
          </nav>
          <div className="sp-list" key={hits ? 'search' : topic} aria-live="polite">
            {hits && <p className="sp-count">{hits.length ? `نتائج «${q.trim()}»` : `لا جواب جاهزاً عن «${q.trim()}»`}</p>}
            {list.map((x) => <Faq key={x.id} id={`a-${x.id}`} q={x.q} a={x.a} open={open === x.id} onFlip={() => flip(x.id)} />)}
            {hits && !hits.length && <button type="button" className="sp-ask" onClick={() => toContact()}>اسألنا مباشرةً</button>}
          </div>
        </section>

        <section className="sp-contact" id="contact">
          <div className="wrap">
            <div className="say">
              <h2>لم تجد جوابك؟</h2>
              <p>اكتب لنا ما حدث، ويصلك الردّ على بريدك.</p>
              <div className="mail">
                <span>أو راسلنا مباشرةً</span>
                <a href={`mailto:${CONTACT}`} dir="ltr">{CONTACT}</a>
                <CopyEmail />
              </div>
            </div>
            <ContactForm />
          </div>
        </section>

        <footer className="sp-foot">
          <Wordmark />
          <nav aria-label="روابط"><Link to="/palnovaa-engine/pricing">الأسعار</Link><Link to="/terms">الشروط</Link><Link to="/palnovaa-engine/privacy">الخصوصيّة</Link><Link to="/refund">الاسترداد</Link></nav>
          <small dir="ltr">© {new Date().getFullYear()} PalNovaa</small>
        </footer>
      </main>
    </div>
  );
}
