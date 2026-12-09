import React, { useCallback, useEffect, useRef, useState } from 'react';
import { API, jpost } from './kit';

/* ============================================================================
   «المساعد الصوتيّ» — ورقةٌ بارزة خلف المُحرِّر (بمبدأ «هويّة من موقع» نفسه) بلون الموقع.
   الضغط ⇒ إذنُ المايكروفون ⇒ ترحيبٌ بالاسم ⇒ محادثةٌ صوتيّة بالعربيّة:
     استماع (كشفُ كلامٍ وصمتٍ محلّيّ) ⇒ تفريغ (الخادم) ⇒ ردّ العقل (HUMAIN/بديل) ⇒ صوتٌ مبثوث.
   في النهاية يكتب الوصفَ في الصندوق ويتوقّف — المستخدمُ هو من يضغط «بناء».
   نصفُ مزدوج: المايكروفون لا يُسجِّل أثناء كلام المساعد (لا صدى)، والضغط على الدائرة يقاطعه.
   ============================================================================ */

const MIC = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;

const STATUS = {
  idle: 'اضغط لنبدأ الحديث',
  asking: 'اسمح للمايكروفون لنبدأ…',
  speaking: 'المساعد يتحدّث — اضغط الدائرة لمقاطعته',
  listening: 'أسمعك… تفضّل احكِ',
  hearing: 'أسمعك…',
  transcribing: 'أفهم ما قلت…',
  thinking: 'يفكّر في ردّه…',
  paused: 'متوقّف مؤقّتاً — اضغط الدائرة لنكمل',
  done: 'كتبتُ الوصف في الصندوق — راجعه واضغط «بناء»',
  error: '',
};
const ERR = {
  denied: 'لم يُسمح بالمايكروفون. فعّله من إعدادات المتصفّح ثمّ حاول ثانية.',
  nomic: 'لا يوجد مايكروفون متاح على هذا الجهاز.',
  unsupported: 'متصفّحك لا يدعم التسجيل الصوتيّ. جرّب Chrome أو Edge.',
  login: 'سجّل الدخول لاستخدام المساعد الصوتيّ.',
  voice_unavailable: 'المساعد الصوتيّ غير مُفعَّل على الخادم حالياً.',
  rate_limited: 'تحدّثنا كثيراً هذه الساعة — جرّب بعد قليل.',
  net: 'تعذّر الاتصال بالخادم. تحقّق من الإنترنت وحاول ثانية.',
};

const pickMime = () => {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) {
    try { if (MediaRecorder.isTypeSupported(m)) return m; } catch { /* */ }
  }
  return '';
};
const blobToB64 = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onerror = rej; fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.readAsDataURL(blob); });

/* ------------------------------ الورقة البارزة ------------------------------ */
export function VoiceTab({ open, onToggle }) {
  return (
    <button type="button" className={`bk-tab vk-tab ${open ? 'open' : ''}`} onClick={onToggle} aria-expanded={open} title="المساعد الصوتيّ — احكِ فكرتك ويكتب لك الوصف">
      <span className="bk-tab-ico">{MIC}</span>
      <span className="bk-tab-t">المساعد الصوتيّ</span>
    </button>
  );
}

/* ------------------------------ لوحة المحادثة ------------------------------ */
export function VoicePanel({ name, loggedIn, onPrompt, onClose }) {
  const [st, setSt] = useState('idle');
  const [err, setErr] = useState('');
  const [log, setLog] = useState([]);            // [{role:'agent'|'user', text}]
  const R = useRef({});                           // كلُّ ما هو غير مرئيّ: الأجهزة والمؤقّتات والحالة الحيّة
  const orbRef = useRef(null);
  const logRef = useRef(null);
  const stRef = useRef('idle');
  const set = useCallback((s) => { stRef.current = s; setSt(s); }, []);

  useEffect(() => { const el = logRef.current; if (el) el.scrollTop = el.scrollHeight; }, [log, st]);

  /* ---- تحرير كلّ شيء ---- */
  const stopRec = () => { const r = R.current; if (r.vadTimer) { clearInterval(r.vadTimer); r.vadTimer = null; } if (r.rec && r.rec.state !== 'inactive') { r.discard = true; try { r.rec.stop(); } catch { /* */ } } };
  const stopAudio = () => { const a = R.current.audio; if (a) { try { a.pause(); } catch { /* */ } a.onended = null; a.onerror = null; } try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch { /* */ } };
  const release = useCallback(() => {
    const r = R.current; r.dead = true;
    stopRec(); stopAudio();
    if (r.stream) r.stream.getTracks().forEach((t) => t.stop());
    if (r.ctx) { try { r.ctx.close(); } catch { /* */ } }
    r.stream = null; r.ctx = null;
  }, []);
  useEffect(() => () => release(), [release]);

  const fail = (code, detail) => { stopRec(); stopAudio(); setErr(ERR[code] || detail || 'حدث خطأ غير متوقّع. حاول ثانية.'); set('error'); };

  /* ---- النطق: صوتُ الخادم المبثوث، والاحتياطُ صوتُ المتصفّح ---- */
  const speak = (text, url) => new Promise((resolve) => {
    const r = R.current; if (r.dead) { resolve(); return; }
    set('speaking');
    let settled = false;
    const done = () => { if (!settled) { settled = true; r.speakDone = null; resolve(); } };
    r.speakDone = done;                         // المقاطعة تُنهي الجولة نظاميّاً (لا وعدَ عالق)
    const viaBrowser = () => {
      try {
        const ss = window.speechSynthesis; if (!ss || !text) { resolve(); return; }
        const u = new SpeechSynthesisUtterance(text);
        const v = ss.getVoices().find((x) => /^ar/i.test(x.lang));
        if (v) u.voice = v; u.lang = v ? v.lang : 'ar-SA'; u.rate = 1;
        u.onend = done; u.onerror = done;
        ss.speak(u);
      } catch { done(); }
    };
    if (!url) { viaBrowser(); return; }
    const a = r.audio; let fellBack = false;
    const toBrowser = () => { if (!fellBack && !settled) { fellBack = true; viaBrowser(); } };
    a.onended = done;
    a.onerror = toBrowser;
    a.src = API + url;
    a.play().catch(toBrowser);
  });

  /* ---- جولة: نصُّ المستخدم ⇒ العقل ⇒ الصوت ⇒ نستمع ثانيةً أو ننهي ---- */
  const think = async (history, finalize = false) => {
    set('thinking');
    let d;
    try { d = await jpost('/engine/voice/turn', { history, name, finalize }); } catch { fail('net'); return; }
    if (R.current.dead) return;
    if (!d || !d.ok) { fail(d?.reason === 'rate_limited' ? 'rate_limited' : d?.reason === 'voice_unavailable' ? 'voice_unavailable' : d?.error ? 'login' : null, d?.reason === 'brain_failed' ? 'المساعد لم يستطع الردّ الآن — حاول ثانية.' : ''); return; }
    const next = [...history, { role: 'agent', text: d.say }];
    R.current.history = next; setLog(next);
    if (d.done && d.prompt) onPrompt(d.prompt);          // يُكتب فوراً — المستخدم يراه وهو يسمع الختام
    await speak(d.say, d.audio);
    if (R.current.dead) return;
    if (d.done && d.prompt) { set('done'); setTimeout(() => { if (!R.current.dead) { release(); onClose(true); } }, 1600); return; }
    listen();
  };

  /* ---- الاستماع: كشفُ الكلام والصمت محلّيّاً من مستوى الصوت ---- */
  const listen = () => {
    const r = R.current; if (r.dead || !r.stream) return;
    stopRec();
    set('listening');
    const chunks = [];
    let rec;
    try { rec = r.mime ? new MediaRecorder(r.stream, { mimeType: r.mime }) : new MediaRecorder(r.stream); } catch { fail('unsupported'); return; }
    r.rec = rec; r.discard = false;
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = async () => {
      if (r.discard || r.dead) return;
      const blob = new Blob(chunks, { type: rec.mimeType || r.mime || 'audio/webm' });
      if (blob.size < 2500) { listen(); return; }
      set('transcribing');
      let d;
      try { d = await jpost('/engine/voice/stt', { audio: await blobToB64(blob), mime: blob.type }); } catch { fail('net'); return; }
      if (r.dead) return;
      if (!d || !d.ok) { if (d?.reason === 'rate_limited' || d?.reason === 'voice_unavailable') fail(d.reason); else if (d?.error) fail('login'); else listen(); return; }
      const text = String(d.text || '').trim();
      if (text.length < 2) { listen(); return; }
      const h = [...(r.history || []), { role: 'user', text }];
      r.history = h; setLog(h);
      const wantsEnd = /^(خلص|خلاص|اكتب(ه|ها)?|جاهز|يلا اكتب|بكفي|هيك تمام)[.!،\s]*$/.test(text);
      think(h, wantsEnd);
    };
    rec.start(250);

    // كشفُ النشاط الصوتيّ: أرضيّةُ ضجيجٍ متكيّفة، كلامٌ ≥120ms يبدأ، صمتٌ 1.1s بعده يُنهي
    const an = r.an, buf = new Float32Array(an.fftSize);
    let floor = r.floor || 0.01, speechMs = 0, silentMs = 0, talking = false, waitedMs = 0, totalMs = 0;
    const STEP = 50;
    r.vadTimer = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const lv = Math.min(1, rms * 14);
      if (orbRef.current) orbRef.current.style.setProperty('--lv', lv.toFixed(3));
      const thr = Math.max(0.018, floor * 3.2);
      totalMs += STEP;
      if (!talking) {
        if (rms > thr) { speechMs += STEP; if (speechMs >= 120) { talking = true; silentMs = 0; if (stRef.current === 'listening') set('hearing'); } }
        else { speechMs = 0; floor = floor * 0.95 + rms * 0.05; r.floor = floor; waitedMs += STEP; }
        if (waitedMs > 25000) { stopRec(); set('paused'); }                     // لا كلام ⇒ لا نُبقي التسجيل مفتوحاً
      } else {
        if (rms < thr * 0.65) { silentMs += STEP; if (silentMs >= 1100) { clearInterval(r.vadTimer); r.vadTimer = null; if (orbRef.current) orbRef.current.style.setProperty('--lv', '0'); try { rec.stop(); } catch { /* */ } } }
        else silentMs = 0;
        if (totalMs > 45000) { clearInterval(r.vadTimer); r.vadTimer = null; try { rec.stop(); } catch { /* */ } }   // حدٌّ أعلى للجملة الواحدة
      }
    }, STEP);
  };

  /* ---- البدء: الإذن ⇒ الأجهزة ⇒ الترحيب ---- */
  const start = async () => {
    if (!loggedIn) { fail('login'); return; }
    const mime = pickMime();
    if (mime === null || !navigator.mediaDevices?.getUserMedia) { fail('unsupported'); return; }
    const r = R.current; r.dead = false; setErr('');
    // عنصرُ الصوت يُنشأ داخل نقرة المستخدم ⇒ يُفتَح للتشغيل التلقائيّ لاحقاً (Safari)
    if (!r.audio) { r.audio = new Audio(); r.audio.preload = 'auto'; }
    try { r.audio.src = 'data:audio/mp3;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4Ljc2LjEwMAAAAAAAAAAAAAAA'; r.audio.play().catch(() => {}); } catch { /* */ }
    set('asking');
    try {
      r.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch (e) { fail(e && (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') ? 'nomic' : 'denied'); return; }
    if (r.dead) { r.stream.getTracks().forEach((t) => t.stop()); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    r.ctx = new AC(); try { await r.ctx.resume(); } catch { /* */ }
    r.an = r.ctx.createAnalyser(); r.an.fftSize = 1024;
    r.ctx.createMediaStreamSource(r.stream).connect(r.an);
    r.mime = mime; r.history = [];
    think([]);   // سجلٌّ فارغ ⇒ ترحيبٌ ثابتٌ بالاسم (بلا نداء نموذج)
  };

  const orbClick = () => {
    const s = stRef.current;
    if (s === 'idle' || s === 'error') { start(); return; }
    if (s === 'speaking') { const fin = R.current.speakDone; stopAudio(); if (fin) fin(); else listen(); return; }
    if (s === 'paused') { listen(); return; }
    if (s === 'listening' || s === 'hearing') { stopRec(); set('paused'); }
  };
  const finishNow = () => {
    const h = R.current.history || [];
    if (!h.some((t) => t.role === 'user')) return;
    stopRec(); R.current.speakDone = null; stopAudio();   // جولةُ الكلام الجارية تُترك معلّقة عمداً فلا تنافس جولةَ الإنهاء
    think(h, true);
  };
  const close = () => { release(); onClose(false); };

  // يبدأ فور فتح اللوحة (النقرةُ على الورقة هي إيماءةُ المستخدم)
  useEffect(() => { start(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const busy = st === 'thinking' || st === 'transcribing';
  const canFinish = log.some((t) => t.role === 'user') && !busy && st !== 'done' && st !== 'error';
  return (
    <div className="vk-panel" role="dialog" aria-label="المساعد الصوتيّ">
      <div className="vk-head">
        <div className="vk-title">
          <span className="vk-badge">{MIC}</span>
          <div><b>المساعد الصوتيّ</b><small aria-live="polite">{st === 'error' ? err : STATUS[st]}</small></div>
        </div>
        <button type="button" className="vk-x" onClick={close}>إنهاء</button>
      </div>
      <div className="vk-body">
        <button type="button" ref={orbRef} className={`vk-orb s-${st}`} onClick={orbClick} disabled={busy || st === 'asking' || st === 'done'}
          aria-label={st === 'speaking' ? 'مقاطعة المساعد' : st === 'paused' || st === 'idle' || st === 'error' ? 'متابعة الحديث' : 'إيقاف مؤقّت'}>
          <i className="vk-ring r1" /><i className="vk-ring r2" /><i className="vk-ring r3" />
          <span className="vk-core">{st === 'thinking' || st === 'transcribing' ? <span className="vk-dots"><b /><b /><b /></span> : st === 'speaking' ? <span className="vk-wave"><b /><b /><b /><b /><b /></span> : MIC}</span>
        </button>
        <div className="vk-log" ref={logRef}>
          {log.length === 0 && <p className="vk-empty">احكِ فكرتك بكلامك العاديّ — المساعد يسأل ويقترح، وبالآخر يكتب لك الوصف في الصندوق.</p>}
          {log.map((t, i) => <div key={i} className={`vk-msg ${t.role}`}><span>{t.text}</span></div>)}
          {(st === 'transcribing') && <div className="vk-msg user pending"><span>…</span></div>}
        </div>
      </div>
      <div className="vk-foot">
        <small>{st === 'error' ? 'يمكنك المحاولة ثانيةً بالضغط على الدائرة.' : 'المساعد يكتب الوصف فقط — البناء بيدك.'}</small>
        <button type="button" className="vk-go" onClick={finishNow} disabled={!canFinish}>اكتب الوصف الآن</button>
      </div>
    </div>
  );
}
