/* وكيلُ الخرائط: اطلب بجملة ← يخطّط، ينفّذ أمامك، يرى النتيجة، ويكمل. وكلُّ جولةٍ قابلةٌ للتراجع. */
import React, { useEffect, useRef, useState } from 'react';
import { execOp, labelOf, digest, trueNumbers } from './agentOps';
import { THEMES } from './sheetExtras';

const ROUNDS = 4;
const STUDIES = [
  ['M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', 'تغطية الخدمات', 'من تصله الخدمة ومن لا تصله', 'ادرس تغطية المدارس: من يبعد أكثر من 1 كم عن أقرب مدرسة؟'],
  ['M12 3v18M3 12h18M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'أين نبني؟', 'مواقع جديدة تخدم أكبر مساحة', 'اقترح أفضل موقعين لمدرستين جديدتين يخدمان أكبر مساحة غير مخدومة'],
  ['M3 20l5-9 4 5 3-4 6 8zM16 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'ملاءمة الأرض', 'درجاتٌ حسب شروطك وأوزانها', 'أين أنسب أرض لمنطقة صناعيّة: قريبة من الطرق وبعيدة عن المدارس والآبار؟'],
  ['M12 3l9 16H3zM12 9v5M12 17v.5', 'كشف التعارضات', 'ما يخالف الشروط أو يقترب من خطر', 'ما المدارس الواقعة ضمن 100 م من مجاري الأودية؟'],
  ['M4 5h6v14H4zM14 5h6v14h-6zM7 8v.5M17 8v.5', 'أطلس كامل', 'عدّة لوحات في ملفّ PDF واحد', 'اعمل أطلساً للبلدة من 4 لوحات: الخدمات، الطرق، التغطية، والمواقع المقترحة'],
  ['M4 20V10l8-6 8 6v10zM9 20v-6h6v6', 'لوحة رسميّة', 'ترويسة البلديّة وخانات الاعتماد', 'جهّز اللوحة باسم البلديّة مع خانات إعداد وتدقيق واعتماد وتصميم بلديّ رسميّ'],
];
let seq = 0;

export default function AgentDock({ env, ready, prompt, authHeaders, snap, restore, shot, busyRef }) {
  const [msgs, setMsgs] = useState([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [themes, setThemes] = useState(false);
  const alive = useRef({ run: 0 }), list = useRef(null), ta = useRef(null), msgsRef = useRef([]);
  const push = (m) => { const x = { id: ++seq, ...m }; msgsRef.current = [...msgsRef.current, x]; setMsgs(msgsRef.current); return x.id; };
  const upd = (id, fn) => { msgsRef.current = msgsRef.current.map((m) => (m.id === id ? { ...m, ...fn(m) } : m)); setMsgs(msgsRef.current); };
  useEffect(() => { if (list.current) list.current.scrollTop = list.current.scrollHeight; }, [msgs, busy]);
  useEffect(() => () => { alive.current.run = -1; }, []);
  useEffect(() => { busyRef.current = busy; }, [busy, busyRef]);

  const post = (path, body) => fetch(`${env.apiBase}/engine/staticmap/${path}`, { method: 'POST', headers: authHeaders(), body: JSON.stringify(body) }).then((r) => r.json());

  const run = async (text, auto) => {
    const t = String(text || '').trim();
    if (!t || busy || !ready) return;
    const my = ++alive.current.run, on = () => alive.current.run === my;
    const history = msgsRef.current.filter((m) => m.t).map((m) => ({ me: m.me, t: m.t }));
    setQ(''); setBusy(true);
    if (!auto) push({ me: true, t });
    const id = push({ t: '', steps: [], think: 'يفهم طلبك…' });
    const before = snap(), results = []; let changed = false, seen = null, looked = false, suggest = [], said = '', fact = '';
    const message = auto ? `${t}\n(المخطِّطُ رسم الخريطة الأوّليّة أعلاه؛ نفّذ ما بقي من الطلب من تحليلٍ وتصميمٍ ولوحات، ولا تكرّر الموجود)` : t;
    try {
      for (let round = 0; round < ROUNDS && on(); round++) {
        const r = await post('agent', { message, state: digest(env), history, results, seen });
        if (!on()) return;
        seen = null;
        if (!r || !r.ok) throw new Error(r?.reason && /[؀-ۿ]/.test(r.reason) ? r.reason : 'تعذّر الوصول إلى الوكيل — حاول ثانية');
        if (r.suggest?.length) suggest = r.suggest;
        const known = [t, JSON.stringify(digest(env)), ...results].join(' ');
        if (r.say && !looked) { said = trueNumbers(r.say, known); upd(id, () => ({ t: said || fact })); }
        let asked = false;
        for (const o of r.ops) {
          if (!on()) return;
          if (o.op === 'finding' && o.note) { o.note = trueNumbers(o.note, known); if (!o.note && !o.title) continue; }
          const sid = ++seq;
          upd(id, (m) => ({ think: '', steps: [...m.steps, { id: sid, t: labelOf(o), st: 'run' }] }));
          const done = (p) => upd(id, (m) => ({ steps: m.steps.map((x) => (x.id === sid ? { ...x, ...p } : x)) }));
          try {
            const out = await execOp(o, env); changed = true;
            if (o.op === 'analyze') { asked = true; fact = out.replace(/\s*\[.*\]$/, ''); }
            results.push(`${labelOf(o)} ⇐ ${out}`);
            done({ st: 'ok', out: o.op === 'analyze' ? out.replace(/\s*\[.*\]$/, '') : '' });
          } catch (e) { const why = String(e.message || e); results.push(`${labelOf(o)} ⇐ لم ينجح: ${why}`); asked = true; done({ st: 'bad', out: why }); }
        }
        if (!on()) return;
        { const n = await env.dropEmpty(before.sheets.length); if (n) results.push(`حُذفت ${n} من اللوحات لأنّ المكتبة لا تحوي بياناتها هنا`); }
        // جولةٌ أخرى فقط حين يوجد ما يُرى: نتيجةُ تحليل، أو ما لم ينجح
        if ((asked || (!r.done && r.ops.length)) && round < ROUNDS - 1) { upd(id, () => ({ think: 'يقرأ النتائج…' })); continue; }
        if (changed && !looked && round < ROUNDS - 1) {
          looked = true; upd(id, () => ({ think: 'ينظر إلى الورقة…' }));
          const img = await shot().catch(() => null), v = img ? await post('see', { shot: img, prompt: t }).catch(() => null) : null;
          if (v?.issues?.length) { seen = v.issues; upd(id, (m) => ({ think: 'يصلح ما رآه…', steps: [...m.steps, { id: ++seq, t: 'لاحظ: ' + v.issues[0].what, st: 'eye' }] })); continue; }
        }
        break;
      }
      if (on()) upd(id, (m) => ({ think: '', t: m.t || said || fact || (m.steps.length ? (m.steps.some((x) => x.st === 'ok') ? 'تمّ.' : 'لم أتمكّن من التنفيذ — السبب أعلاه.') : 'لم أجد ما أنفّذه — وضّح لي أكثر.'), undo: changed ? before : null, suggest }));
    } catch (e) {
      if (on()) upd(id, () => ({ think: '', t: String(e.message || e), undo: changed ? before : null, bad: true }));
    } finally { if (on()) setBusy(false); }
  };
  const stop = () => { alive.current.run++; setBusy(false); const last = msgsRef.current.at(-1); if (last) upd(last.id, (m) => ({ think: '', t: m.t || 'أوقفتُه.', steps: (m.steps || []).map((s) => (s.st === 'run' ? { ...s, st: 'bad', out: 'أُوقف' } : s)) })); };

  // الطلبُ الأوّل إن حمل دراسةً لا مجرّد خريطة ⇒ يكملها الوكيل وحده
  const first = useRef(false);
  useEffect(() => { if (ready && prompt && !first.current) { first.current = true; run(prompt, true); } }, [ready, prompt]); // eslint-disable-line react-hooks/exhaustive-deps

  const lastAi = [...msgs].reverse().find((m) => !m.me);
  return (
    <div className="sma">
      <div className="sma-list" ref={list}>
        {!msgs.length && (
          <div className="sma-hello">
            <b>ماذا تريد أن تعرف عن هذه المنطقة؟</b>
            <p>اكتب سؤالك كما تقوله، وأنا أحلّل وأرسم وأكتب النتيجة على الورقة.</p>
            <div className="sma-cards">
              {STUDIES.map(([d, h, s, ex]) => (
                <button key={h} disabled={!ready} onClick={() => { setQ(ex); setTimeout(() => { ta.current?.focus(); ta.current?.select(); }, 0); }}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
                  <span><b>{h}</b><small>{s}</small></span>
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m) => (
          <div key={m.id} className={`sma-m ${m.me ? 'me' : ''} ${m.bad ? 'bad' : ''}`}>
            {m.steps?.length > 0 && <ul className="sma-steps">{m.steps.map((s) => <li key={s.id} className={s.st}><i />{<span>{s.t}{s.out && <small>{s.out}</small>}</span>}</li>)}</ul>}
            {m.t && <p>{m.t}</p>}
            {m.think && <div className="sma-think"><i /><i /><i /><span>{m.think}</span></div>}
            {m.undo && !busy && <button className="sma-undo" onClick={() => { restore(m.undo); upd(m.id, () => ({ undo: null })); }}>تراجع عن هذه الخطوة</button>}
            {m === lastAi && !busy && m.suggest?.length > 0 && <div className="sma-sug">{m.suggest.map((x) => <button key={x} onClick={() => run(x)}>{x}</button>)}</div>}
          </div>
        ))}
      </div>
      {themes && (
        <div className="sma-themes">{Object.entries(THEMES).map(([k, t]) => <button key={k} onClick={() => { execOp({ op: 'design', theme: k }, env); }}><i>{t.sw.map((c) => <u key={c} style={{ background: c }} />)}</i>{t.ar}</button>)}</div>
      )}
      <form className="sma-in" onSubmit={(e) => { e.preventDefault(); run(q); }}>
        <textarea ref={ta} rows={2} value={q} placeholder={ready ? 'اسأل أو اطلب: «أين نبني عيادة جديدة؟»' : 'تُجهَّز الخريطة…'} onChange={(e) => setQ(e.target.value)} aria-label="اطلب من وكيل الخرائط"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); run(q); } }} />
        <div className="sma-bar">
          <button type="button" className={themes ? 'on' : ''} onClick={() => setThemes((v) => !v)}>المظهر</button>
          <span />
          {busy ? <button type="button" className="go stop" onClick={stop}>إيقاف</button> : <button className="go" disabled={!ready || !q.trim()}>نفّذ</button>}
        </div>
      </form>
    </div>
  );
}
