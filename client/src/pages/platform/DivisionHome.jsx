import React, { useRef, useState } from 'react';
import PlatformBar from './PlatformBar';
import Scene from './Scenes';
import { divisionOf } from './divisions';
import { editsTxt, freeSpent, projTxt } from '../engine/Credits';
import { VoicePanel } from '../engine/VoiceAgent';
import './platform.css';

/* واجهةُ قسمٍ غير مكانيّ: الوصفُ في الصدارة، ونماذجُ القسم، ومشاريعُ المستخدم.
   البناءُ نفسه يجري في المحرّك (PalNovaaEnginePage) — هذه بدايتُه فقط. */
export default function DivisionHome({ division, prompt, setPrompt, taRef, fit, onSend, busy, onEnhance, enhancing,
  projects, onOpen, credits, onUpgrade, files, onAttach, onDetach, account, onSettings, name, loggedIn }) {
  const d = divisionOf(division);
  const [k, setK] = useState(0);
  const kind = d.kinds[k];
  const [asked] = useState(() => new URLSearchParams(window.location.search).get('agent') === '1');   // جاء من زرّ الوكيل في صفحة المنصّة
  const [talk, setTalk] = useState(asked ? 'wait' : '');
  const talkRef = useRef(null);
  const endTalk = (done) => { setTalk(''); setTimeout(() => (done ? taRef.current : talkRef.current)?.focus(), 60); };
  const send = () => { setTalk(''); onSend(); };
  const set = (t) => { setPrompt(t); setTimeout(() => { fit?.(taRef.current); taRef.current?.focus(); }, 0); };
  const onTabs = (e) => {
    const s = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0; if (!s) return;
    e.preventDefault(); const n = (k + s + d.kinds.length) % d.kinds.length; setK(n); e.currentTarget.children[n]?.focus();
  };
  return (
    <div className={`pf dv g-${d.id}`} dir="rtl">
      <PlatformBar current={d.id} right={<button type="button" className="pf-nav" onClick={onSettings}>{account || 'حسابي'}</button>} />
      <main className="dv-main">
        <section className="dv-top">
          <div className="dv-col">
            <p className="dv-sub">{d.ar}</p>
            <h1>{d.ask}</h1>
            {credits && !credits.pro && credits.pL === 0 && !freeSpent(credits) && <p className="dv-out">استعملت مشروعك المجّانيّ، ولك {editsTxt(credits.eL)} عليه. {projects[0] && <button type="button" onClick={() => onOpen(projects[0])}>افتح تطبيقي</button>}</p>}
            {credits && credits.pL === 0 && (credits.pro || freeSpent(credits)) && <p className="dv-out">استعملت مشاريع رصيدك. <button type="button" onClick={onUpgrade}>{credits.pro ? 'اشترِ باقةً جديدة' : 'الترقية إلى Pro'}</button></p>}
            <div className="dv-kinds" role="tablist" aria-label="نوع المشروع" onKeyDown={onTabs}>
              {d.kinds.map((x, i) => <button type="button" role="tab" key={x.t} aria-selected={i === k} tabIndex={i === k ? 0 : -1} className={i === k ? 'on' : ''} onClick={() => setK(i)}>{x.t}</button>)}
            </div>
            <div className={`dv-box ${talk ? 'talking' : ''}`}>
              {talk
                ? <VoicePanel name={name} loggedIn={loggedIn} division={d.id} role={d.expert} auto={talk === 'now'} onPrompt={set} onClose={endTalk} />
                : <div className="dv-agent">
                    <p><b>الوكيل الفنّيّ <i>{d.expert}</i></b><span>{d.talk}</span></p>
                    <button type="button" ref={talkRef} disabled={busy} onClick={() => setTalk('now')}>تحدّث معه</button>
                  </div>}
              <textarea ref={taRef} aria-label="وصف المشروع" value={prompt} maxLength={4000} rows={4} placeholder={kind.ph}
                onChange={(e) => { setPrompt(e.target.value); fit?.(e.target); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
              {files && files.length > 0 && <div className="dv-files">{files.map((f) => <span key={f.slug}>{f.name}<button type="button" onClick={() => onDetach(f.slug)}>إزالة</button></span>)}</div>}
              <div className="dv-act">
                {d.id === 'analytics' && <button type="button" className="lk" onClick={onAttach}>أرفق ملفّ CSV</button>}
                <button type="button" className="lk" disabled={!prompt.trim() || enhancing || busy} onClick={onEnhance}>{enhancing ? 'يحسّن الوصف…' : 'حسّن الوصف'}</button>
                <span className="sp" />
                {credits && credits.pL > 0 && <span className="cr">رصيدك {projTxt(credits.pL)}</span>}
                <button type="button" className="go" disabled={!prompt.trim() || busy} onClick={send}>{busy ? 'قيد البناء…' : 'ابنِ'}</button>
              </div>
            </div>
            <div className="dv-models" key={k}>
              <h2>نماذج للبدء</h2>
              {kind.m.map((x) => <button type="button" key={x.t} onClick={() => set(x.p)}><b>{x.t}</b><span>{x.p}</span></button>)}
            </div>
          </div>
          <Scene id={d.id} />
        </section>
        {projects.length > 0 && (
          <section className="dv-proj">
            <h2>مشاريعي</h2>
            <div>{projects.slice(0, 8).map((p) => <button type="button" key={p.slug} onClick={() => onOpen(p)}>{p.title || 'مشروع'}</button>)}</div>
          </section>
        )}
      </main>
    </div>
  );
}
