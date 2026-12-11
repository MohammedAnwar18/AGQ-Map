import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import useEngineBranding from '../../hooks/useEngineBranding';
import PlatformBar, { usePlans, Wordmark } from './PlatformBar';
import Stage, { STEPS, STEP_MS } from './Stage';
import Scene, { calm, useSeen } from './Scenes';
import { DIVISIONS } from './divisions';
import './platform.css';
import './MainPage.css';

const COMPANY = [
  ['المنتج الرئيسيّ', 'PalNovaa Engine'],
  ['التصنيف', 'شركةٌ ناشئة في تقنيات الذكاء الاصطناعيّ'],
  ['القطاع', 'الذكاء الاصطناعيّ وتطوير البرمجيّات'],
  ['المجال', 'بناء التطبيقات بالذكاء الاصطناعيّ'],
  ['نموذج العمل', 'برمجيّاتٌ كخدمة (SaaS)'],
  ['التسعير', 'الدفع مقابل الاستخدام والبناء'],
  ['الانطلاق', 'فلسطين'],
  ['السوق', 'المحلّيّ والعربيّ والعالميّ'],
];
const AGENT = [
  ['يسأل قبل أن يبني', 'يقرأ وصفك، ويسألك عن القرارات التي تغيّر النتيجة: من يستعمله، وما يُحفظ، وكيف يبدو.'],
  ['يخطّط ويصمّم', 'يرسم الصفحات والبيانات والصلاحيّات، ويختار نظام ألوانٍ وخطوطٍ يناسب موضوعك.'],
  ['يكتب التطبيق كاملاً', 'واجهةٌ وقاعدة بيانات وحسابات ولوحة إدارة، تراها تُكتب أمامك.'],
  ['يجرّبه ويصلحه', 'يفتح التطبيق في متصفّحٍ حقيقيّ، يفحص شكله وعمله، ويصلح ما يجده قبل أن يسلّمه.'],
];
const ease = () => ({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });

function Reveal({ className = '', children }) {
  const [ref, seen] = useSeen(true);
  return <div ref={ref} className={`rv ${seen ? 'seen' : ''} ${className}`}>{children}</div>;
}

export default function MainPage() {
  useEngineBranding(true, 'PalNovaa — Artificial Intelligence & Software Development');
  const root = useRef(null), agentRef = useRef(null), trackRef = useRef(null);
  const plans = usePlans();
  const [step, setStep] = useState(0);
  const [auto, setAuto] = useState(() => !calm());
  const go = useCallback((id) => document.getElementById(id)?.scrollIntoView(ease()), []);

  useEffect(() => {
    if (!auto) return undefined;
    const id = setTimeout(() => setStep((s) => (s + 1) % STEPS.length), STEP_MS);
    return () => clearTimeout(id);
  }, [step, auto]);

  /* خيطُ الوكيل يتقدّم مع التمرير */
  useEffect(() => {
    const r = root.current; if (!r) return undefined;
    let id = 0;
    const on = () => {
      cancelAnimationFrame(id);
      id = requestAnimationFrame(() => {
        const t = trackRef.current; if (!t) return;
        const b = t.getBoundingClientRect(), p = Math.max(0, Math.min(1, (r.clientHeight * 0.72 - b.top) / b.height));
        t.style.setProperty('--p', p.toFixed(3));
        [...t.children].forEach((c, i) => c.classList.toggle('lit', p >= (i + 0.1) / AGENT.length));
      });
    };
    r.addEventListener('scroll', on, { passive: true }); window.addEventListener('resize', on); on();
    return () => { cancelAnimationFrame(id); r.removeEventListener('scroll', on); window.removeEventListener('resize', on); };
  }, []);

  return (
    <div className="pf mp" dir="rtl" ref={root}>
      <PlatformBar onHow={() => agentRef.current?.scrollIntoView(ease())} />
      <main>
        <section className="mp-hero">
          <h1 className="pf-sr">PalNovaa Engine — Imagine. Build. Test. Deploy. Sell.</h1>
          <p className="mp-now" dir="ltr" key={step} aria-hidden="true">{STEPS[step].en}<i>.</i></p>
          <div className="mp-say" dir="ltr" role="group" aria-label="مراحل البناء">
            {STEPS.map((s, i) => (
              <button type="button" key={s.en} className={i === step ? 'on' : ''} aria-pressed={i === step} onClick={() => { setStep(i); setAuto(false); }}>
                <span>{s.en}<i>.</i></span>
                <u key={`${step}-${auto}`} className={i === step ? (auto ? 'run' : 'full') : ''} style={{ '--ms': `${STEP_MS}ms` }} />
              </button>
            ))}
          </div>
          <div className="mp-lead">
            <p>من الفكرة إلى المنتج، ومن المنتج إلى القيمة الاقتصادية.</p>
            <div>
              <button type="button" className="pf-cta big" onClick={() => go('divisions')}>اختر قسمك وابدأ</button>
              <Link className="pf-ghost" to="/palnovaa-engine/pricing">الأسعار</Link>
            </div>
          </div>
          <Stage step={step} />
        </section>

        <section className="mp-map" id="divisions">
          <Reveal className="tree">
            <div className="rootn"><Wordmark /><p>محرّكٌ مركزيّ للبناء بالذكاء الاصطناعيّ</p></div>
            <div className="stem" aria-hidden="true" />
            <div className="kids">
              {DIVISIONS.map((d, i) => (
                <button type="button" key={d.id} style={{ '--i': i }} onClick={() => go(`d-${d.id}`)}><b dir="ltr">{d.en}</b><span>{d.ar}</span></button>
              ))}
            </div>
          </Reveal>
        </section>

        {DIVISIONS.map((d, i) => (
          <section key={d.id} id={`d-${d.id}`} className={`mp-div g-${d.id} ${i % 2 ? 'alt' : ''}`}>
            <div className="wrap">
              <Reveal className="dtext">
                <h2 dir="ltr">{d.en}</h2>
                <p className="ar">{d.ar}</p>
                <p className="ln">{d.line}</p>
                <ul>{(d.parts || d.kinds.map((k) => k.t)).map((t) => <li key={t}>{t}</li>)}</ul>
                <div className="acts"><Link to={d.path} className="enter">ابدأ البناء</Link><Link to={`${d.path}?agent=1`} className="talk">تحدّث مع الوكيل الفنّيّ</Link></div>
              </Reveal>
              <Scene id={d.id} />
            </div>
          </section>
        ))}

        <section className="mp-agent" id="agent" ref={agentRef}>
          <div className="wrap">
            <Reveal className="hd"><h2>وكيلٌ يبني، ويراجع عمله</h2><p>تصف ما تريد بلغتك، ويتولّى الوكيل الباقي حتى يسلّمك تطبيقاً يعمل.</p></Reveal>
            <ol ref={trackRef}>{AGENT.map(([t, p]) => <li key={t}><h3>{t}</h3><p>{p}</p></li>)}</ol>
          </div>
        </section>

        <section className="mp-price" id="pricing">
          <div className="wrap">
            <Reveal className="hd"><h2>تدفع حين تحتاج</h2><p>بلا اشتراكٍ شهريّ. رصيدك مشاريعُ وتعديلات تستعملها متى شئت.</p></Reveal>
            <div className="cols">
              {plans.map((p) => (
                <Link key={p.id} to={p.to} className={p.id === 'pro' ? 'col pro' : 'col'}>
                  <b>{p.t}</b><em>{p.price}</em><span>{p.d}</span><small>{p.note}</small><u>{p.go}</u>
                </Link>
              ))}
            </div>
          </div>
        </section>

        <section className="mp-co" id="company">
          <div className="wrap">
            <Reveal className="hd">
              <h2 dir="ltr">PalNovaa</h2>
              <p dir="ltr">Artificial Intelligence &amp; Software Development</p>
            </Reveal>
            <dl>{COMPANY.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          </div>
        </section>

        <footer className="mp-foot">
          <div className="wrap">
            <p className="big" dir="ltr">Imagine. Build. Test. Deploy. Sell.</p>
            <div className="row">
              <Wordmark />
              <nav aria-label="روابط">
                <Link to="/palnovaa-community">المجتمع</Link><Link to="/founder">المؤسّس</Link>
                <Link to="/palnovaa-engine/pricing">الأسعار</Link><Link to="/palnovaa-engine/privacy">الخصوصيّة</Link><Link to="/terms">الشروط</Link><Link to="/refund">الاسترداد</Link><Link to="/support">الدعم</Link>
              </nav>
              <small dir="ltr">© {new Date().getFullYear()} PalNovaa</small>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
