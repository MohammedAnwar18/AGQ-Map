import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { DIVISIONS } from './divisions';
import Stage from './Stage';
import { calm } from './Scenes';
import { ideaPath, planIdea, readIdea, saveIdea, step as track } from '../../utils/idea';
import './Idea.css';

/* «اكتب فكرتك وشوف خطّتها»: صندوقٌ في صدر الصفحة، والخطّةُ تحلّ محلّ المسرح في مكانه.
   لا حساب قبل أن يرى شيئاً يخصّه؛ والدخولُ يُطلب عند «ابنِه الآن» وفكرتُه محفوظة. */
const TRY = ['متجرٌ لحلويات بيتيّة', 'حجز مواعيد لعيادة أسنان', 'خريطةُ شققٍ للإيجار في نابلس'];
const WAIT = ['أقرأ فكرتك', 'أختار صفحاتها', 'أرسم شكلها الأوّل'];

/* رسمٌ أوّليّ لصفحة — عناصرُه ممّا في فكرة الزائر، بلا أرقامٍ ولا بياناتٍ مخترعة */
function Sketch({ kind, parts: P }) {
  if (kind === 'site') return <div className="sk-site"><b>{P[0]}</b><i className="w70" />{P[1] && <em>{P[1]}</em>}<div>{(P.length > 2 ? P.slice(2) : P).map((p) => <span key={p}>{p}</span>)}</div></div>;
  if (kind === 'form') return <div className="sk-form">{P.slice(0, 3).map((p) => <label key={p}><span>{p}</span><i /></label>)}<em>{P[3] || 'إرسال'}</em></div>;
  if (kind === 'calendar') return <div className="sk-cal"><div className="t">{P.map((p) => <span key={p}>{p}</span>)}</div><div className="g">{Array.from({ length: 20 }, (_, i) => <i key={i} className={[2, 6, 9, 13, 15].includes(i) ? 'on' : ''} />)}</div></div>;
  if (kind === 'chart') return <div className="sk-chart"><div className="t">{P.slice(0, 3).map((p) => <span key={p}>{p}<i /></span>)}</div><div className="g">{[46, 70, 38, 86, 60, 94, 52].map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}</div></div>;
  if (kind === 'chat') return <div className="sk-chat">{P.slice(0, 3).map((p, i) => <span key={p} className={i % 2 ? 'me' : ''}>{p}</span>)}<div><i /><em>إرسال</em></div></div>;
  if (kind === 'map') return (
    <div className="sk-map">
      <svg viewBox="0 0 400 260" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <path className="a" d="M0 60 140 30l60 70-90 70L0 150zM230 0h170v90l-110 30zM150 190l120-50 130 40v80H170z" />
        <path className="r" d="M-10 180C90 150 150 130 210 60S320 20 410 40M120 270C150 180 250 160 410 150" />
        <g className="p"><circle cx="110" cy="104" r="9" /><circle cx="262" cy="74" r="9" /><circle cx="236" cy="196" r="9" /></g>
      </svg>
      <div>{P.map((p) => <span key={p}>{p}</span>)}</div>
    </div>);
  if (kind === 'lesson') return <div className="sk-les"><b>{P[0]}</b><i /><i className="w70" /><div>{P.slice(1).map((p, i) => <span key={p} className={i ? '' : 'on'}>{p}</span>)}</div></div>;
  return <div className="sk-list"><div className="t">{P.slice(0, 3).map((p) => <span key={p}>{p}</span>)}</div>{[0, 1, 2, 3].map((r) => <div key={r} className="r">{P.slice(0, 3).map((p, i) => <i key={p} style={{ width: `${[64, 46, 54][(i + r) % 3]}%` }} className={i === 2 ? 'tag' : ''} />)}</div>)}</div>;
}

function Plan({ plan, name, setName, color, setColor, onBuild, onAgain, guest }) {
  const [pg, setPg] = useState(0);
  const page = plan.pages[pg] || plan.pages[0];
  const div = DIVISIONS.find((d) => d.id === plan.division);
  return (
    <div className="st id-plan" style={{ '--c': color }}>
      <div className="st-log">
        <div className="id-head">
          <label><span>اسمُ تطبيقك</span><input value={name} maxLength={32} onChange={(e) => setName(e.target.value)} /></label>
          <p>{plan.line}</p>
        </div>
        <dl>
          {plan.users.length > 0 && <div><dt>يستعمله</dt><dd>{plan.users.map((u) => <span key={u}>{u}</span>)}</dd></div>}
          {plan.saves.length > 0 && <div><dt>يحفظ</dt><dd>{plan.saves.join('، ')}</dd></div>}
          {div && <div><dt>يُبنى في</dt><dd dir="ltr">{div.en}</dd></div>}
          <div><dt>لونُه</dt><dd className="id-col" role="group" aria-label="لون التطبيق">{plan.colors.map((c, i) => <button type="button" key={c} style={{ background: c }} aria-pressed={c === color} aria-label={`اللون ${i + 1}`} onClick={() => setColor(c)} />)}</dd></div>
        </dl>
        <div className="id-go">
          <button type="button" className="pf-cta big" onClick={onBuild}>ابنِه الآن</button>
          <button type="button" className="id-again" onClick={onAgain}>عدّل فكرتي</button>
          {guest && <small>مجّاناً وبلا بطاقة. تسجّل الدخول ويكمل البناء من هنا.</small>}
        </div>
      </div>
      <div className="st-view">
        <div className="id-app">
          <div className="id-bar"><b>{name || plan.name}</b><div role="tablist" aria-label="صفحات التطبيق">{plan.pages.map((p, i) => <button type="button" role="tab" key={p.t} aria-selected={i === pg} className={i === pg ? 'on' : ''} onClick={() => setPg(i)}>{p.t}</button>)}</div></div>
          <div className="id-pg" key={pg}><h3>{page.t}</h3><Sketch kind={page.kind} parts={page.parts} /></div>
        </div>
        <p className="id-note">رسمٌ أوّليّ. تنقّل بين صفحاته، والتطبيقُ يُبنى كاملاً.</p>
      </div>
    </div>
  );
}

export default function Idea({ step, onPhase, onDivisions }) {
  const nav = useNavigate();
  const { isAuthenticated } = useAuth();
  const [idea, setIdea] = useState('');
  const [st, setSt] = useState('');            // '' · wait · plan
  const [msg, setMsg] = useState('');
  const [plan, setPlan] = useState(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState('');
  const ta = useRef(null), out = useRef(null), seq = useRef(0), asked = useRef('');

  // عاد قبل أن يبني؟ يجد خطّتَه كما تركها
  useEffect(() => {
    track('visit');
    const x = readIdea();
    if (x?.plan) { asked.current = x.idea; setIdea(x.idea); setPlan(x.plan); setName(x.name || x.plan.name); setColor(x.color || x.plan.colors[0]); setSt('plan'); onPhase(1); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const e = ta.current; if (e) { e.style.height = 'auto'; e.style.height = `${Math.min(e.scrollHeight, 150)}px`; } }, [idea]);
  useEffect(() => { if (st === 'plan' && plan) saveIdea({ idea: asked.current, plan, name, color }); }, [st, plan, name, color]);

  const show = () => setTimeout(() => {
    const e = out.current; if (!e) return;
    const b = e.getBoundingClientRect();
    if (b.top > window.innerHeight * 0.55 || b.top < 60) e.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
  }, 80);
  const run = async (text = idea) => {
    const t = text.trim();
    if (t.length < 4) { setMsg('اكتب فكرتك بكلماتك، ولو جملةً واحدة.'); ta.current?.focus(); return; }
    const me = ++seq.current;
    setIdea(text); setMsg(''); setSt('wait'); onPhase(0); track('idea'); show();
    const d = await planIdea(t).catch(() => null);
    if (me !== seq.current) return;
    if (d?.ok && d.plan) { asked.current = t; setPlan(d.plan); setName(d.plan.name); setColor(d.plan.colors[0]); setSt('plan'); onPhase(1); track('plan'); return; }
    setSt(''); setMsg(d?.ask || d?.message || 'تعذّر الاتصال. أعد المحاولة.');
    setTimeout(() => { ta.current?.focus(); ta.current?.scrollIntoView({ block: 'center' }); }, 40);
  };
  const build = () => {
    saveIdea({ idea: asked.current, plan, name, color }); track('start');
    try { sessionStorage.setItem('pn_idea_run', '1'); } catch { /* */ }
    const to = ideaPath(plan.division);
    if (isAuthenticated) nav(to); else nav('/login', { state: { from: to } });
  };
  const again = () => setTimeout(() => { ta.current?.focus(); ta.current?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' }); }, 40);

  return (
    <>
      <div className="id-ask">
        <form className={st === 'wait' ? 'busy' : ''} onSubmit={(e) => { e.preventDefault(); run(); }}>
          <label htmlFor="id-ta">ما فكرتك؟</label>
          <textarea id="id-ta" ref={ta} rows={1} maxLength={600} value={idea} disabled={st === 'wait'} placeholder="موقعٌ لمشغل خياطة يحجز فيه الزبون موعد القياس…"
            onChange={(e) => { setIdea(e.target.value); setMsg(''); }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); run(); } }} />
          <button type="submit" className="pf-cta big" disabled={st === 'wait'}>{st === 'wait' ? 'أخطّط…' : 'أرني الخطّة'}</button>
        </form>
        <div className="id-under">
          {msg ? <p className="id-msg" role="alert">{msg}</p> : <p>جرّب فكرتك قبل التسجيل. <b>أوّلُ مشروعٍ مجّاناً، بلا بطاقة.</b></p>}
          <div className="id-try"><span>أو ابدأ من</span>{TRY.map((t) => <button type="button" key={t} disabled={st === 'wait'} onClick={() => run(t)}>{t}</button>)}<button type="button" onClick={onDivisions}>كلّ الأقسام</button></div>
        </div>
      </div>
      <div ref={out} className="id-out" aria-live="polite">
        {st === 'wait' ? (
          <div className="st id-wait" aria-busy="true"><div className="st-log"><p className="st-ask">{idea}</p><ul>{WAIT.map((w, i) => <li key={w} style={{ '--i': i }}>{w}</li>)}</ul></div>
            <div className="st-view" aria-hidden="true"><div className="id-ghost">{[0, 1, 2, 3, 4, 5, 6].map((i) => <i key={i} style={{ '--i': i }} />)}</div></div></div>
        ) : st === 'plan' && plan ? <Plan key={asked.current} plan={plan} name={name} setName={setName} color={color} setColor={setColor} onBuild={build} onAgain={again} guest={!isAuthenticated} />
          : <Stage step={step} />}
      </div>
    </>
  );
}
