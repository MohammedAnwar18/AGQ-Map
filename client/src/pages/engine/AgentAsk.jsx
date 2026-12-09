/* وكيلُ المحرّك: يسأل قبل أن يبني.
   بطاقةُ أسئلةٍ قصيرة بخياراتٍ جاهزة (مفرد / متعدّد / نصّ). كلُّ قرارٍ يُتّخذ هنا يوفّر جولةَ تعديلٍ
   لاحقة (توكِنز ووقت). «قرّر أنت» يأخذ اقتراح الوكيل، و«ابدأ الآن» يكمل الباقي بالمقترحات.
   onDone(decisions) — decisions = [{ q, a }] أو [] إن تخطّى كلّ شيء. */
import React, { useMemo, useRef, useState, useEffect } from 'react';
import './AgentAsk.css';

const CHECK = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
const SPARK = <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9z" /></svg>;
const recLabels = (q) => (q.rec || []).map((i) => q.options[i]?.label).filter(Boolean);

/* أجوبةٌ ← قرارات: ما اختاره المستخدم نصّاً، أو اقتراحُ الوكيل موسوماً */
export function toDecisions(questions, answers) {
  const out = [];
  for (const q of questions) {
    const a = answers[q.id];
    let txt = '', picked = [];
    if (a && !a.skipped) {
      picked = a.sel || [];
      const sel = picked.map((i) => q.options[i]?.label).filter(Boolean);
      txt = [...sel, (a.text || '').trim()].filter(Boolean).join('، ');
    }
    if (!txt) { const r = recLabels(q); picked = q.rec || []; if (r.length) txt = `${r.join('، ')} (اقتراح الوكيل)`; }
    // ألوانُ الطابع المختار تصل الخادمَ كما هي ⇒ نظامُ التصميم يشتقّ منها لوحةً كاملة
    const colors = picked.length === 1 ? q.options[picked[0]]?.colors : null;
    if (txt) out.push(Array.isArray(colors) && colors.length >= 2 ? { q: q.q, a: txt, colors } : { q: q.q, a: txt });
  }
  return out;
}

export function AgentLoading({ text }) {
  return (
    <div className="pa-card pa-loading" role="status">
      <span className="pa-dots"><i /><i /><i /></span>
      <span>{text || 'أقرأ طلبك والبيانات المتاحة…'}</span>
    </div>
  );
}

export function AgentSummary({ decisions, understood, label = 'اختياراتك' }) {
  const [open, setOpen] = useState(false);
  if (!decisions?.length) return null;
  return (
    <div className="pa-card pa-sum">
      <button className="pa-sum-h" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="pa-ic" aria-hidden="true">{CHECK}</span>
        <b>{label} ({decisions.length})</b>
        <span className={`pa-chev ${open ? 'on' : ''}`} aria-hidden="true">‹</span>
      </button>
      {open && (
        <ul className="pa-sum-l">
          {understood && <li className="pa-und">{understood}</li>}
          {decisions.map((d, i) => <li key={i}><span>{d.q}</span><b>{d.a}</b></li>)}
        </ul>
      )}
    </div>
  );
}

export default function AgentAsk({ understood, questions, onDone, onCancel, finishLabel = 'ابدأ البناء', head = 'قبل أن أبدأ', nextLabel }) {
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState({});
  const q = questions[idx];
  const last = idx === questions.length - 1;
  const textRef = useRef(null);
  const a = answers[q?.id] || { sel: [], text: '' };
  const hasAnswer = (a.sel?.length || 0) > 0 || !!(a.text || '').trim();

  useEffect(() => {
    if (q?.type === 'text') setTimeout(() => textRef.current?.focus(), 60);
    // متعدّد: المقترحاتُ مُعلَّمةٌ مسبقاً — «التالي» وحده يكفي إن وافق
    if (q?.type === 'multi' && !answers[q.id] && q.rec?.length) setAnswers((m) => ({ ...m, [q.id]: { sel: [...q.rec], text: '', skipped: false } }));
  }, [idx]); // eslint-disable-line react-hooks/exhaustive-deps

  const setA = (patch) => setAnswers((m) => ({ ...m, [q.id]: { sel: [], text: '', ...(m[q.id] || {}), skipped: false, ...patch } }));
  const finish = (ans) => onDone(toDecisions(questions, ans));
  const next = (ans = answers) => { if (last) finish(ans); else setIdx((i) => i + 1); };

  const pick = (i) => {
    if (q.type === 'multi') {
      const s = new Set(a.sel || []); s.has(i) ? s.delete(i) : s.add(i);
      setA({ sel: [...s].sort((x, y) => x - y) });
    } else if (q.type === 'text') {
      setA({ text: q.options[i].label, sel: [] });
    } else {
      const ans = { ...answers, [q.id]: { sel: [i], text: '', skipped: false } };
      setAnswers(ans);
      setTimeout(() => next(ans), 170);   // اختيارٌ مفرد ⇒ تقدّمٌ تلقائيّ
    }
  };
  const skip = () => { const ans = { ...answers, [q.id]: { sel: [], text: '', skipped: true } }; setAnswers(ans); next(ans); };
  const allRec = () => finish(answers);   // ما لم يُجَب ⇒ اقتراح الوكيل

  const recSet = useMemo(() => new Set(q?.rec || []), [q]);
  if (!q) return null;
  return (
    <div className="pa-card pa-ask" dir="rtl">
      <div className="pa-head">
        <span className="pa-mark" aria-hidden="true">{SPARK}</span>
        <b>{head}</b>
        <span className="pa-step">{idx + 1} من {questions.length}</span>
      </div>
      <span className="pa-bar" aria-hidden="true">{questions.map((x, i) => <i key={x.id} className={i < idx ? 'on' : i === idx ? 'cur' : ''} />)}</span>
      {idx === 0 && understood && <p className="pa-und">{understood}</p>}
      <h4 className="pa-q">{q.q}</h4>
      {q.why && <p className="pa-why">{q.why}</p>}
      {q.type === 'multi' && <p className="pa-hint">اختر كلّ ما ينطبق</p>}

      {q.options.length > 0 && (
        <div className={`pa-opts ${q.type === 'text' ? 'chips' : ''}`}>
          {q.options.map((o, i) => {
            const on = q.type === 'text' ? a.text === o.label : (a.sel || []).includes(i);
            return (
              <button key={i} type="button" className={`pa-opt ${on ? 'on' : ''}`} onClick={() => pick(i)} aria-pressed={on}>
                {q.type !== 'text' && <span className={`pa-ind ${q.type === 'multi' ? 'sq' : ''}`} aria-hidden="true">{CHECK}</span>}
                <span className="pa-opt-t"><b>{o.label}{recSet.has(i) && <em className="pa-rec">مقترح</em>}</b>{o.hint && <small>{o.hint}</small>}</span>
                {o.colors && <span className="pa-sw" aria-hidden="true">{o.colors.map((c, k) => <i key={k} style={{ background: c }} />)}</span>}
              </button>
            );
          })}
        </div>
      )}
      <input ref={textRef} className="pa-text" value={a.text || ''} maxLength={300}
        placeholder={q.type === 'text' ? 'اكتب إجابتك…' : 'أو اكتب إجابتك/تفصيلاً بنفسك…'}
        onChange={(e) => setA({ text: e.target.value, ...(q.type === 'single' ? { sel: [] } : {}) })}
        onKeyDown={(e) => { if (e.key === 'Enter' && hasAnswer) { e.preventDefault(); next(); } }} />

      <div className="pa-foot">
        {idx > 0 && <button type="button" className="pa-btn ghost" onClick={() => setIdx((i) => i - 1)}>السابق</button>}
        <button type="button" className="pa-btn ghost" onClick={skip} title="اترك هذا الاختيار لي">قرّر أنت</button>
        <span className="pa-sp" />
        {!last && <button type="button" className="pa-link" onClick={allRec}>أكمل بالمقترحات</button>}
        {onCancel && idx === 0 && <button type="button" className="pa-link" onClick={onCancel}>تخطَّ</button>}
        {(q.type !== 'single' || last || !!(a.text || '').trim()) && (
          <button type="button" className="pa-btn" disabled={!hasAnswer && q.type !== 'multi'} onClick={() => next()}>{last ? (nextLabel || finishLabel) : 'التالي'}</button>
        )}
      </div>
    </div>
  );
}
