import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import './PalNovaaEnginePrivacy.css';

/* سياسة خصوصيّة محرّك بالنوفا — صفحةٌ مستقلّة عامّة (بلا تسجيل دخول) على /palnovaa-engine/privacy.
   تخصّ المحرّك وحده. لا نجمع موقع المستخدم الجغرافيّ إطلاقاً. */
const EMAIL = 'palnovaa.contact@gmail.com';
const UPDATED = '7 ديسمبر 2026';

const ic = (d) => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{d}</svg>;
const I = {
  user: ic(<><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>),
  folder: ic(<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />),
  pin: ic(<><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" /><path d="M4 4l16 16" /></>),
  gear: ic(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>),
  spark: ic(<path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z" />),
  card: ic(<><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /></>),
  share: ic(<><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" /></>),
  globe: ic(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>),
  lock: ic(<><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>),
  clock: ic(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
  check: ic(<><path d="M9 12l2 2 4-4" /><circle cx="12" cy="12" r="9" /></>),
  cookie: ic(<><path d="M21 12a9 9 0 1 1-9-9 3 3 0 0 0 3 3 3 3 0 0 0 3 3 3 3 0 0 0 3 3z" /><circle cx="9" cy="10" r=".6" /><circle cx="14" cy="15" r=".6" /><circle cx="9" cy="15" r=".6" /></>),
  child: ic(<><circle cx="12" cy="6" r="3" /><path d="M8 21v-5l-2-3 6-2 6 2-2 3v5" /></>),
  edit: ic(<><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></>),
  mail: ic(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>),
};

const SECTIONS = [
  { id: 'scope', icon: I.globe, title: 'نطاق هذه السياسة', body: <>
    <p>توضّح هذه السياسة كيف يتعامل <b>محرّك بالنوفا (PalNovaa Engine)</b> مع بياناتك عند استخدامك المحرّك عبر الموقع أو تطبيق سطح المكتب، بما في ذلك إنشاء المشاريع وتعديلها ونشرها وشراء الرصيد.</p>
    <p>باستخدامك المحرّك فإنّك توافق على ما ورد فيها. وإن لم توافق على أيّ جزءٍ منها، يُرجى عدم استخدام الخدمة.</p>
  </> },
  { id: 'collect', icon: I.user, title: 'البيانات التي نجمعها', body: <>
    <p>نجمع الحدّ الأدنى اللازم لتشغيل الخدمة فقط:</p>
    <ul>
      <li><b>بيانات الحساب:</b> الاسم أو اسم المستخدم، والبريد الإلكترونيّ، وصورة الملفّ الشخصيّ إن أضفتها.</li>
      <li><b>محتوى المشاريع:</b> الطلبات التي تكتبها للمحرّك، والكود الذي يُولَّد، والملفّات والطبقات والبيانات التي ترفعها، وإعدادات المظهر والنشر.</li>
      <li><b>بيانات الرصيد والدفع:</b> عدد المشاريع والتعديلات المتبقّية، وطلبات الشراء (النوع، المبلغ، طريقة الدفع، رقم الهاتف الذي دفعت منه، ورقم العمليّة إن أدخلته).</li>
      <li><b>بيانات تقنيّة:</b> سجلّات تشغيلٍ وأخطاءٍ تقنيّة للبناء والمعاينة، لتحسين جودة المحرّك وإصلاح المشكلات.</li>
    </ul>
  </> },
  { id: 'location', icon: I.pin, title: 'لا نجمع موقعك الجغرافيّ', hl: true, body: <>
    <p>محرّك بالنوفا <b>لا يطلب ولا يجمع ولا يخزّن</b> موقعك الجغرافيّ أو إحداثيّات جهازك، ولا يتتبّع تنقّلاتك بأيّ شكل.</p>
    <p>الخرائط والبيانات المكانيّة في مشاريعك هي بياناتٌ <b>أنت</b> من يختارها أو يرفعها، ولا علاقة لها بمكان وجودك.</p>
    <p className="pnp-note">إن بنى أحد المستخدمين تطبيقاً يعرض «موقعي على الخريطة»، فإنّ المتصفّح يطلب إذنك مباشرةً، ويبقى القرار لك وحدك. صاحب ذلك التطبيق هو المسؤول عن طريقة استخدامه له.</p>
  </> },
  { id: 'use', icon: I.gear, title: 'كيف نستخدم بياناتك', body: <ul>
    <li>تشغيل حسابك وبناء مشاريعك وتعديلها ونشرها على روابطها.</li>
    <li>احتساب رصيدك من المشاريع والتعديلات وتفعيل ما تشتريه.</li>
    <li>التواصل معك بشأن حسابك أو طلباتك أو التحديثات المهمّة.</li>
    <li>حماية الخدمة من الإساءة والاحتيال، وتحسين الأداء والجودة.</li>
  </ul> },
  { id: 'ai', icon: I.spark, title: 'الذكاء الاصطناعيّ', body: <>
    <p>لبناء تطبيقك تُرسَل طلباتك والكود الحاليّ لمشروعك إلى مزوّدي نماذج ذكاءٍ اصطناعيّ موثوقين <b>لغرض التوليد فقط</b>.</p>
    <p className="pnp-tags"><span>من مزوّدينا:</span><bdi>OpenAI</bdi><bdi>Google</bdi><bdi>Anthropic</bdi></p>
    <p>نستخدم واجهاتهم البرمجيّة المخصّصة للأعمال، والتي لا تُستخدم بياناتها لتدريب النماذج وفق سياساتهم المعلنة. ننصحك بعدم إدخال معلوماتٍ شخصيّةٍ حسّاسة في الطلبات.</p>
  </> },
  { id: 'pay', icon: I.card, title: 'الدفع', body: <>
    <p>يتمّ الدفع مباشرةً عبر <b>iBuraq</b> أو <b>Reflect</b> أو تطبيق بنكك. <b>لا نجمع ولا نخزّن</b> بيانات بطاقتك أو حسابك البنكيّ إطلاقاً.</p>
    <p>نحتفظ فقط بما يلزم لمطابقة الدفعة وتفعيل رصيدك: بريد الحساب، ورقم الهاتف الذي دفعت منه، والمبلغ، ورقم العمليّة إن وُجد.</p>
  </> },
  { id: 'publish', icon: I.share, title: 'التطبيقات المنشورة', body: <>
    <p>عند نشر مشروعك يصبح متاحاً لكلّ من يملك رابطه أو يزور نطاقك الخاصّ. أنت المسؤول عن المحتوى والبيانات التي تضعها في تطبيقاتك المنشورة.</p>
    <p>إن استخدم تطبيقك تسجيل الدخول عبر بالنوفا، فإنّه يحصل على معرّفٍ خاصٍّ به لكلّ مستخدم، ولا يحصل على هويّة المستخدم الكاملة في المنصّة.</p>
  </> },
  { id: 'third', icon: I.globe, title: 'المشاركة مع أطرافٍ ثالثة', body: <>
    <p><b>لا نبيع بياناتك ولا نؤجّرها</b>، ولا نستخدمها للإعلانات.</p>
    <p>نشارك الحدّ الأدنى اللازم فقط مع مزوّدي خدماتٍ يساعدوننا في تشغيل المحرّك: الاستضافة والتخزين السحابيّ، ونماذج الذكاء الاصطناعيّ، وإرسال البريد الإلكترونيّ. وقد نُفصح عن بياناتٍ إذا ألزمنا القانون بذلك.</p>
  </> },
  { id: 'cookies', icon: I.cookie, title: 'ملفّات تعريف الارتباط والتخزين المحلّيّ', body: <p>نستخدم التخزين المحلّيّ في متصفّحك لإبقائك مسجّلاً وحفظ تفضيلاتك (مثل المظهر الفاتح أو الداكن). لا نستخدم ملفّات تتبّعٍ إعلانيّة.</p> },
  { id: 'security', icon: I.lock, title: 'حماية البيانات', body: <p>تُنقل البيانات مشفّرةً عبر HTTPS، وتُعزل المشاريع والتطبيقات المنشورة عن جلسات المنصّة، ويُقيَّد الوصول الإداريّ بأضيق نطاق. ومع ذلك لا يوجد نظامٌ آمنٌ بنسبة 100%، لذا نحرص على المراجعة والتحسين المستمرّ.</p> },
  { id: 'retention', icon: I.clock, title: 'مدّة الاحتفاظ', body: <p>نحتفظ ببياناتك ما دام حسابك قائماً. عند حذف مشروعٍ تُحذف ملفّاته، وعند حذف حسابك نحذف بياناته خلال مدّةٍ معقولة، باستثناء ما يلزمنا القانون أو المحاسبة بالاحتفاظ به (مثل سجلّات الدفع).</p> },
  { id: 'rights', icon: I.check, title: 'حقوقك', body: <ul>
    <li>الاطّلاع على بياناتك وتصحيحها.</li>
    <li>تنزيل مشاريعك أو حذفها في أيّ وقت.</li>
    <li>طلب حذف حسابك وبياناته نهائياً.</li>
    <li>الاعتراض على أيّ استخدامٍ لبياناتك أو الاستفسار عنه.</li>
  </ul> },
  { id: 'children', icon: I.child, title: 'الأطفال', body: <p>المحرّك غير موجّهٍ لمن هم دون 13 عاماً، ولا نجمع بياناتهم عن علم. وإن علمنا بذلك نحذف الحساب.</p> },
  { id: 'changes', icon: I.edit, title: 'التعديلات على السياسة', body: <p>قد نحدّث هذه السياسة عند تطوير الخدمة، وسيظهر تاريخ آخر تحديثٍ أعلى الصفحة. وعند أيّ تغييرٍ جوهريّ سنُعلمك داخل المحرّك أو عبر البريد.</p> },
];

export default function PalNovaaEnginePrivacy() {
  const navigate = useNavigate();
  const [active, setActive] = useState(SECTIONS[0].id);
  const rootRef = useRef(null);

  useEffect(() => {
    document.title = 'سياسة الخصوصيّة — محرّك بالنوفا';
    const root = rootRef.current;
    if (!root) return undefined;
    const io = new IntersectionObserver((ents) => {
      const vis = ents.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (root.scrollTop + root.clientHeight >= root.scrollHeight - 4) setActive(SECTIONS[SECTIONS.length - 1].id);
      else if (vis[0]) setActive(vis[0].target.id);
    }, { root, rootMargin: '-15% 0px -70% 0px' });
    root.querySelectorAll('.pnp-sec').forEach((s) => io.observe(s));
    /* عند بلوغ نهاية الصفحة يصبح آخر قسمٍ هو النشط */
    const onScroll = () => { if (root.scrollTop + root.clientHeight >= root.scrollHeight - 4) setActive(SECTIONS[SECTIONS.length - 1].id); };
    root.addEventListener('scroll', onScroll, { passive: true });
    return () => { io.disconnect(); root.removeEventListener('scroll', onScroll); };
  }, []);

  /* على الهاتف: شريط المحتويات أفقيّ — نُبقي العنصر النشط ظاهراً فيه دون تحريك الصفحة */
  const tocRef = useRef(null);
  useEffect(() => {
    const toc = tocRef.current; const btn = toc?.querySelector('button.on');
    if (!toc || !btn || toc.scrollWidth <= toc.clientWidth) return;
    const t = toc.getBoundingClientRect(); const b = btn.getBoundingClientRect();
    toc.scrollLeft += (b.left + b.width / 2) - (t.left + t.width / 2);
  }, [active]);

  const go = (id) => {
    const el = rootRef.current?.querySelector('#' + id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="pnp" dir="rtl" ref={rootRef}>
      <header className="pnp-top">
        <a className="pnp-brand" href="/palnovaa-engine" onClick={(e) => { e.preventDefault(); navigate('/palnovaa-engine'); }}>
          <span className="pnp-logo" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M12 2l9 5-9 5-9-5z" /><path d="M3 12l9 5 9-5" /><path d="M3 17l9 5 9-5" /></svg>
          </span>
          PalNovaa Engine
        </a>
        <button type="button" className="pnp-back" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/palnovaa-engine'))}>
          العودة
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M9 6l6 6-6 6" transform="rotate(180 12 12)" /></svg>
        </button>
      </header>

      <section className="pnp-hero">
        <span className="pnp-eye">{I.lock}الخصوصيّة</span>
        <h1>سياسة الخصوصيّة</h1>
        <p>بياناتك ملكك. نجمع ما يلزم فقط لتشغيل محرّك بالنوفا، ونوضّح هنا بلغةٍ بسيطة ما نجمعه ولماذا.</p>
        <span className="pnp-date">آخر تحديث: {UPDATED}</span>
        <div className="pnp-pillars">
          <div><i>{I.pin}</i><b>لا نجمع موقعك</b><small>لا إحداثيّات ولا تتبّع</small></div>
          <div><i>{I.share}</i><b>لا نبيع بياناتك</b><small>ولا نستخدمها للإعلانات</small></div>
          <div><i>{I.card}</i><b>لا نخزّن بطاقتك</b><small>الدفع مباشرةً عبر بنكك</small></div>
        </div>
      </section>

      <div className="pnp-layout">
        <nav className="pnp-toc" aria-label="محتويات السياسة" ref={tocRef}>
          <b>المحتويات</b>
          <ol>
            {SECTIONS.map((s, i) => (
              <li key={s.id}><button type="button" className={active === s.id ? 'on' : ''} onClick={() => go(s.id)}><span>{String(i + 1).padStart(2, '0')}</span>{s.title}</button></li>
            ))}
          </ol>
        </nav>

        <main className="pnp-main">
          {SECTIONS.map((s, i) => (
            <section key={s.id} id={s.id} className={'pnp-sec' + (s.hl ? ' hl' : '')}>
              <div className="pnp-sec-h"><i>{s.icon}</i><span>{String(i + 1).padStart(2, '0')}</span><h2>{s.title}</h2></div>
              <div className="pnp-sec-b">{s.body}</div>
            </section>
          ))}

          <section className="pnp-contact">
            <i>{I.mail}</i>
            <div>
              <h2>تواصل معنا</h2>
              <p>لأيّ سؤالٍ عن خصوصيّتك أو لطلب حذف بياناتك، راسلنا وسنردّ عليك في أقرب وقت.</p>
            </div>
            <a href={`mailto:${EMAIL}`}>{EMAIL}</a>
          </section>
        </main>
      </div>

      <footer className="pnp-foot">
        <span>© {new Date().getFullYear()} PalNovaa — محرّك بالنوفا</span>
        <nav>
          <a href="/palnovaa-engine/pricing" onClick={(e) => { e.preventDefault(); navigate('/palnovaa-engine/pricing'); }}>الأسعار</a>
          <a href="/terms" onClick={(e) => { e.preventDefault(); navigate('/terms'); }}>شروط الخدمة</a>
          <a href="/refund" onClick={(e) => { e.preventDefault(); navigate('/refund'); }}>سياسة الاسترداد</a>
        </nav>
      </footer>
    </div>
  );
}
