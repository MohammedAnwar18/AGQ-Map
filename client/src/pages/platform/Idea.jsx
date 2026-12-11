import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import Stage from './Stage';
import { calm } from './Scenes';
import { ideaPath, planIdea, readIdea, saveIdea, step as track } from '../../utils/idea';
import './Idea.css';

/* «اكتب فكرتك وشوف خطّتها»: صندوقٌ في صدر الصفحة، والخطّةُ تحلّ محلّ المسرح في مكانه.
   لا حساب قبل أن يرى شيئاً يخصّه؛ والدخولُ يُطلب عند «ابنِه الآن» وفكرتُه محفوظة. */
const WAIT = ['أقرأ فكرتك', 'أحدّد من يستعملها وماذا يفعل', 'أرتّب صفحاتها', 'أكتب محتواها وأرسمها'];

/* محتوى الصفحة كما كُتب لفكرة الزائر — القيمُ أمثلةٌ للعرض، ويُقال ذلك تحت الرسم */
const tone = (v) => (/جاهز|مكتمل|منجز|مؤك|متاح|مدفوع|فعّال|تمّ|ناجح|نشط/.test(v) ? 'ok' : /ملغ|متأخّ|متأخر|نفد|رفض|غائب|منخفض|عاجل/.test(v) ? 'no' : 'mid');
const BARS = [58, 82, 46, 94, 70, 62];

function Page({ p }) {
  const { kind, items: I, cols: C } = p;
  const head = (btn) => <header><div><h3>{p.title}</h3>{p.sub && <p>{p.sub}</p>}</div>{btn && p.action && <em>{p.action}</em>}</header>;
  if (kind === 'site') return (
    <div className="sk sk-site">
      <div className="hero"><h3>{p.title}</h3>{p.sub && <p>{p.sub}</p>}{p.action && <em>{p.action}</em>}</div>
      <div className="g">{I.map(([n, d], i) => <article key={n} style={{ '--i': i }}><i /><b>{n}</b>{d && <p>{d}</p>}</article>)}</div>
    </div>);
  if (kind === 'form') return (
    <div className="sk sk-form">{head()}<div className="f">{I.map(([n, v]) => <label key={n}><span>{n}</span><i>{v}</i></label>)}</div>{p.action && <em>{p.action}</em>}</div>);
  if (kind === 'calendar') {
    const days = C.length >= 3 ? C.slice(0, 5) : ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'];
    const day = (x, i) => { const d = parseInt(x[2], 10); return d >= 1 && d <= days.length ? d - 1 : i % days.length; };
    return (
      <div className="sk sk-cal">{head(true)}<div className="g" style={{ gridTemplateColumns: `repeat(${days.length},minmax(0,1fr))` }}>
        {days.map((d, k) => <div key={d}><b>{d}</b>{I.map((x, i) => [x, day(x, i)]).filter((x) => x[1] === k).sort((a, b) => String(a[0][1]).localeCompare(String(b[0][1]), 'en', { numeric: true })).map(([x]) => <span key={x[0] + x[1]}><u dir="ltr">{x[1]}</u>{x[0]}</span>)}</div>)}
      </div></div>);
  }
  if (kind === 'chart') return (
    <div className="sk sk-chart">{head(true)}<div className="t">{I.slice(0, 3).map(([n, v]) => <div key={n}><span>{n}</span><b>{v}</b></div>)}</div>
      <div className="g">{(C.length >= 3 ? C : I.map((x) => x[0])).map((c, i) => <div key={c}><i style={{ height: `${BARS[i % 6]}%` }} /><span>{c}</span></div>)}</div></div>);
  if (kind === 'chat') return (
    <div className="sk sk-chat">{head()}{I.map(([m], i) => <p key={m} className={i % 2 ? 'bot' : 'me'}>{m}</p>)}<div className="w"><span>اكتب رسالتك…</span><em>{p.action || 'إرسال'}</em></div></div>);
  if (kind === 'map') return (
    <div className="sk sk-map">
      <div className="m">
        <svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <path className="a" d="M0 60 140 30l60 70-90 70L0 150zM230 0h170v90l-110 30zM150 220l120-50 130 40v90H170z" />
          <path className="b" d="M20 190h34v26H20zm46-6h40v30H66zm-30 44h46v28H36zM300 120h30v26h-30zm40 8h38v30h-38zm-120-92h30v24h-30zm40 0h26v28h-26z" />
          <path className="r" d="M-10 180C90 150 150 130 210 60S320 20 410 40M120 310C150 190 250 170 410 160M60-10c10 90 60 140 120 160" />
        </svg>
        {I.slice(0, 3).map(([n], i) => <s key={n} style={{ left: `${[26, 64, 47][i]}%`, top: `${[36, 26, 66][i]}%` }}><u>{i + 1}</u></s>)}
      </div>
      <aside><h3>{p.title}</h3>{C.length > 0 && <div className="l">{C.slice(0, 3).map((c, i) => <span key={c} className={i ? '' : 'on'}>{c}</span>)}</div>}{I.slice(0, 3).map(([n, d], i) => <div key={n} className="i"><u>{i + 1}</u><span><b>{n}</b>{d}</span></div>)}</aside>
    </div>);
  if (kind === 'lesson') return (
    <div className="sk sk-les">{head()}<div className="g">{I.map(([x], i) => <span key={x} className={i === 1 ? 'on' : ''}>{x}</span>)}</div>{p.action && <em>{p.action}</em>}</div>);
  return (
    <div className="sk sk-list">{head(true)}
      <table><thead><tr>{C.map((c) => <th key={c}>{c}</th>)}</tr></thead><tbody>{I.map((r, k) => <tr key={k}>{r.map((v, i) => <td key={i}>{i && i === r.length - 1 ? <mark className={tone(v)}>{v}</mark> : v}</td>)}</tr>)}</tbody></table>
    </div>);
}

function Plan({ plan, name, setName, color, setColor, onBuild, onRefine, onAgain, guest }) {
  const [pg, setPg] = useState(0);
  const [fix, setFix] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const page = plan.pages[pg] || plan.pages[0];
  const side = ['business', 'analytics', 'agents'].includes(plan.division) && !['site', 'form'].includes(plan.pages[0].kind);   // الأنظمةُ بقائمةٍ جانبيّة، والمواقعُ بشريطٍ أعلى
  const send = async (e) => {
    e.preventDefault(); const t = fix.trim(); if (t.length < 3 || busy) return;
    setBusy(true); setErr('');
    const m = await onRefine(t).catch(() => 'تعذّر الاتصال. أعد المحاولة.');
    setBusy(false); if (m) setErr(m); else { setFix(''); setPg(0); }
  };
  return (
    <div className={`st id-plan ${busy ? 'busy' : ''}`} style={{ '--c': color }}>
      <div className="st-log">
        <div className="id-head">
          <label><span>اسمُ تطبيقك</span><input value={name} maxLength={32} onChange={(e) => setName(e.target.value)} /></label>
          <p>{plan.line}</p>
        </div>
        <dl>
          {plan.users.length > 0 && <div><dt>يستعمله</dt><dd>{plan.users.map((u) => <span key={u}>{u}</span>)}</dd></div>}
          {plan.does?.length > 0 && <div><dt>أهمّ ما فيه</dt><dd>{plan.does.map((u) => <span key={u}>{u}</span>)}</dd></div>}
          <div><dt>لونُه</dt><dd className="id-col" role="group" aria-label="لون التطبيق">{plan.colors.map((c, i) => <button type="button" key={c} style={{ background: c }} aria-pressed={c === color} aria-label={`اللون ${i + 1}`} onClick={() => setColor(c)} />)}</dd></div>
        </dl>
        <div className="id-go">
          <button type="button" className="pf-cta big" disabled={busy} onClick={onBuild}>ابنِه الآن</button>
          <button type="button" className="id-again" onClick={onAgain}>فكرةٌ أخرى</button>
          {guest && <small>مجّاناً وبلا بطاقة. تسجّل الدخول ويكمل البناء من هنا.</small>}
        </div>
      </div>
      <div className="st-view" aria-busy={busy}>
        <div className={`id-app ${side ? 'side' : ''}`}>
          <div className="id-bar"><b>{name || plan.name}</b><div role="tablist" aria-label="صفحات التطبيق">{plan.pages.map((p, i) => <button type="button" role="tab" key={p.t} aria-selected={p === page} className={p === page ? 'on' : ''} onClick={() => setPg(i)}>{p.t}</button>)}</div></div>
          <div className="id-pg" key={page.t}><Page p={page} /></div>
        </div>
        <form className="id-fix" onSubmit={send}>
          <label htmlFor="id-fx">شيءٌ غير دقيق؟</label>
          <div><input id="id-fx" value={fix} maxLength={300} disabled={busy} placeholder="أضِف صفحةً للعروض…" onChange={(e) => { setFix(e.target.value); setErr(''); }} /><button type="submit" disabled={busy || fix.trim().length < 3}>{busy ? 'أعدّل…' : 'عدّل'}</button></div>
          {err && <small role="alert">{err}</small>}
        </form>
        <p className="id-note">معاينةٌ ببياناتٍ تجريبيّة. تنقّل بين الصفحات، والتطبيقُ يُبنى كاملاً.</p>
      </div>
    </div>
  );
}

export default function Idea({ step, onPhase }) {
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
    if (x?.plan?.v === 2) { asked.current = x.idea; setIdea(x.idea); setPlan(x.plan); setName(x.name || x.plan.name); setColor(x.color || x.plan.colors[0]); setSt('plan'); onPhase(1); }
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
  /* «شيءٌ غير دقيق؟» — تُعدَّل الخطّة نفسُها ويبقى ما لم يُطلب تغييرُه */
  const refine = async (change) => {
    const me = ++seq.current;
    const d = await planIdea(asked.current, { plan: { ...plan, name, colors: [color, ...plan.colors.filter((c) => c !== color)] }, change }).catch(() => null);
    if (me !== seq.current) return '';
    if (!d?.ok || !d.plan) return d?.ask || d?.message || 'تعذّر الاتصال. أعد المحاولة.';
    asked.current = `${asked.current}\n${change}`;
    setPlan(d.plan); setName(d.plan.name); setColor(d.plan.colors.includes(color) ? color : d.plan.colors[0]);
    return '';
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
        </div>
      </div>
      <div ref={out} className="id-out" aria-live="polite">
        {st === 'wait' ? (
          <div className="st id-wait" aria-busy="true"><div className="st-log"><p className="st-ask">{idea}</p><ul>{WAIT.map((w, i) => <li key={w} style={{ '--i': i }}>{w}</li>)}</ul></div>
            <div className="st-view" aria-hidden="true"><div className="id-ghost">{[0, 1, 2, 3, 4, 5, 6].map((i) => <i key={i} style={{ '--i': i }} />)}</div></div></div>
        ) : st === 'plan' && plan ? <Plan plan={plan} name={name} setName={setName} color={color} setColor={setColor} onBuild={build} onRefine={refine} onAgain={again} guest={!isAuthenticated} />
          : <Stage step={step} />}
      </div>
    </>
  );
}
