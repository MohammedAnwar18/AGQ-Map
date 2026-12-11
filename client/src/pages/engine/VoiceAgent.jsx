import React, { useCallback, useEffect, useRef, useState } from 'react';
import { API, jpost } from './kit';

/* ============================================================================
   «الوكيل الفنّيّ» — ورقةٌ بارزة خلف المُحرِّر (بمبدأ «هويّة من موقع» نفسه) بلون الموقع.
   الضغط ⇒ إذنُ المايكروفون ⇒ ترحيبٌ بالاسم ⇒ حديثٌ صوتيٌّ مباشر بالعربيّة كإنسان:
     استماع (كشفُ كلامٍ وصمتٍ محلّيّ) ⇒ رحلةٌ واحدة للخادم (تفريغ + ردّ) ⇒ صوتٌ مبثوث مُضخَّم.
   لا يكتب المحادثةَ على الشاشة — يتكلّم فقط. وفي النهاية يكتب الوصفَ كاملاً في الصندوق
   ويتوقّف؛ المستخدمُ هو من يضغط «بناء».
   نصفُ مزدوج: المايكروفون لا يُسجِّل أثناء كلام الوكيل (لا صدى)، والضغط على الدائرة يقاطعه.
   ============================================================================ */

const MIC = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;

const STATUS = {
  idle: 'اضغط الدائرة لنبدأ الحديث',
  asking: 'اسمح للمايكروفون لنبدأ…',
  speaking: 'الوكيل يتحدّث — اضغط الدائرة لمقاطعته',
  listening: 'تفضّل احكِ… أنا أسمعك',
  hearing: 'أسمعك…',
  thinking: 'لحظة…',
  writing: 'يكتب الوصف في الصندوق…',
  paused: 'متوقّف مؤقّتاً — اضغط الدائرة لنكمل',
  done: 'كتبتُ الوصف في الصندوق — راجعه ثمّ اضغط زرّ البناء',
  error: '',
};
const ERR = {
  denied: 'لم يُسمح بالمايكروفون. فعّله من إعدادات المتصفّح ثمّ حاول ثانية.',
  nomic: 'لا يوجد مايكروفون متاح على هذا الجهاز.',
  unsupported: 'متصفّحك لا يدعم التسجيل الصوتيّ. جرّب Chrome أو Edge.',
  login: 'سجّل الدخول لاستخدام الوكيل الفنّيّ.',
  voice_unavailable: 'الوكيل الفنّيّ غير مُفعَّل على الخادم حالياً.',
  rate_limited: 'تحدّثنا كثيراً هذه الساعة — جرّب بعد قليل.',
  net: 'تعذّر الاتصال بالخادم. تحقّق من الإنترنت وحاول ثانية.',
  brain_failed: 'الوكيل لم يستطع الردّ الآن — اضغط الدائرة لنحاول ثانية.',
};
const OUT_GAIN = 2.2;           // تضخيمُ صوت الوكيل (مع ضاغطٍ يمنع التشوّه)
const SILENCE_MS = 700;         // صمتٌ بعد الكلام ⇒ انتهت جملتك
const SPEECH_MS = 110;          // كلامٌ متّصل ⇒ بدأت تتكلّم

const pickMime = () => {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) {
    try { if (MediaRecorder.isTypeSupported(m)) return m; } catch { /* */ }
  }
  return '';
};
const blobToB64 = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onerror = rej; fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.readAsDataURL(blob); });
const sameOrigin = () => { try { return new URL(API, window.location.href).origin === window.location.origin; } catch { return false; } };

/* ------------------------------ الورقة البارزة ------------------------------ */
export function VoiceTab({ open, onToggle }) {
  return (
    <button type="button" className={`bk-tab vk-tab ${open ? 'open' : ''}`} onClick={onToggle} aria-expanded={open} title="الوكيل الفنّيّ — احكِ فكرتك بصوتك ويكتب لك الوصف">
      <span className="bk-tab-t">الوكيل الفنّيّ</span>
      <span className="bk-tab-ico">{MIC}</span>
    </button>
  );
}

/* ------------------------------ لوحة الحديث ------------------------------ */
export function VoicePanel({ name, loggedIn, onPrompt, onClose, division, role, auto = true }) {
  const [st, setSt] = useState('idle');
  const [err, setErr] = useState('');
  const [turns, setTurns] = useState(0);         // عددُ ما قاله المستخدم — لتفعيل «اكتب الوصف الآن»
  const R = useRef({});                           // الأجهزة والمؤقّتات والسجلّ الحيّ (غير مرئيّ)
  const orbRef = useRef(null);
  const stRef = useRef('idle');
  const set = useCallback((s) => { stRef.current = s; setSt(s); }, []);

  /* ---- تحرير كلّ شيء ---- */
  const stopRec = () => { const r = R.current; if (r.vadTimer) { clearInterval(r.vadTimer); r.vadTimer = null; } if (r.rec && r.rec.state !== 'inactive') { r.discard = true; try { r.rec.stop(); } catch { /* */ } } };
  const stopAudio = () => { const a = R.current.audio; if (a) { try { a.pause(); } catch { /* */ } a.onended = null; a.onerror = null; } try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch { /* */ } };
  const release = useCallback(() => {
    const r = R.current; r.dead = true;
    stopRec(); stopAudio();
    if (r.stream) r.stream.getTracks().forEach((t) => t.stop());
    if (r.ctx) { try { r.ctx.close(); } catch { /* */ } }
    r.stream = null; r.ctx = null; r.outWired = false; r.audio = null;
  }, []);
  useEffect(() => () => release(), [release]);

  const fail = (code, detail) => { stopRec(); stopAudio(); setErr(ERR[code] || detail || 'حدث خطأ غير متوقّع. حاول ثانية.'); set('error'); };

  /* ---- مخرجُ الصوت: عنصر <audio> ⇒ ضاغط ⇒ تضخيم ⇒ السمّاعة (أعلى وأوضح بلا تشوّه) ---- */
  const wireOut = () => {
    const r = R.current;
    if (r.outWired || !r.ctx || !r.audio || !sameOrigin()) return;
    try {
      const src = r.ctx.createMediaElementSource(r.audio);
      const comp = r.ctx.createDynamicsCompressor();
      comp.threshold.value = -22; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.2;
      const g = r.ctx.createGain(); g.gain.value = OUT_GAIN;
      src.connect(comp); comp.connect(g); g.connect(r.ctx.destination);
      r.outWired = true;
    } catch { /* يبقى التشغيل العاديّ */ }
  };

  /* ---- النطق: صوتُ الخادم المبثوث، والاحتياطُ صوتُ المتصفّح ---- */
  const speak = (text, url) => new Promise((resolve) => {
    const r = R.current; if (r.dead) { resolve(); return; }
    set('speaking');
    let settled = false;
    const done = () => { if (!settled) { settled = true; r.speakDone = null; resolve(); } };
    r.speakDone = done;                         // المقاطعة تُنهي الجولة نظاميّاً (لا وعدَ عالق)
    const viaBrowser = () => {
      try {
        const ss = window.speechSynthesis; if (!ss || !text) { done(); return; }
        const u = new SpeechSynthesisUtterance(text);
        const v = ss.getVoices().find((x) => /^ar/i.test(x.lang));
        if (v) u.voice = v; u.lang = v ? v.lang : 'ar-SA'; u.rate = 1.05; u.volume = 1;
        u.onend = done; u.onerror = done;
        ss.speak(u);
      } catch { done(); }
    };
    if (!url || !r.audio) { viaBrowser(); return; }
    const a = r.audio; let fellBack = false;
    const toBrowser = () => { if (!fellBack && !settled) { fellBack = true; viaBrowser(); } };
    a.onended = done;
    a.onerror = toBrowser;
    a.volume = 1;
    a.src = API + url;
    if (r.ctx && r.ctx.state === 'suspended') r.ctx.resume().catch(() => {});
    a.play().catch(toBrowser);
  });

  /* ---- الختام: جملةُ الختام تُنطَق بينما يُكتب الوصفُ النهائيّ (HUMAIN) بالتوازي ---- */
  const finish = async (d, history) => {
    const r = R.current;
    const writing = jpost('/engine/voice/prompt', { history, name, division, draft: d.prompt })
      .then((x) => (x && x.prompt) || d.prompt).catch(() => d.prompt);
    await speak(d.say, d.audio);
    if (r.dead) return;
    set('writing');
    const text = await writing;
    if (r.dead) return;
    onPrompt(text);
    set('done');
    setTimeout(() => { if (!r.dead) { release(); onClose(true); } }, 1300);
  };

  /* ---- جولة: (صوتُ المستخدم) ⇒ الخادم يفرّغ ويردّ ⇒ الوكيل يتكلّم ⇒ نستمع ثانيةً ---- */
  const exchange = async (payload) => {
    const r = R.current;
    set('thinking');
    let d;
    try { d = await jpost('/engine/voice/turn', { history: r.history || [], name, division, ...payload }); } catch { fail('net'); return; }
    if (r.dead) return;
    if (d && d.error) { fail('login'); return; }
    if (!d || !d.ok) { fail(ERR[d?.reason] ? d.reason : 'brain_failed'); return; }
    if (d.retry) { listen(); return; }                       // لم يُفهم شيء ⇒ نستمع ثانيةً بصمت
    const h = [...(r.history || [])];
    if (d.heard) { h.push({ role: 'user', text: d.heard }); setTurns((n) => n + 1); }
    reply(d, h);
  };

  /* ---- ردُّ الوكيل: يُنطَق ثمّ نستمع، أو يُختَم ---- */
  const reply = async (d, h) => {
    const r = R.current;
    if (typeof d.slow === 'boolean') r.slow = d.slow;
    h.push({ role: 'agent', text: d.say });
    r.history = h;
    if (d.done && d.prompt) { finish(d, h); return; }
    await speak(d.say, d.audio);
    if (r.dead) return;
    listen();
  };

  /* ---- وضعُ HUMAIN (6–9 ثوانٍ للردّ): تفريغٌ أوّلاً، ثمّ بالتوازي تأكيدٌ فوريّ يُنطَق خلال ثانيتين
     ("آه، يعني بدك…  خليني أفكّر") والردُّ الحقيقيّ — فلا صمتَ طويل كأنّ الجهاز معلّق ---- */
  const slowExchange = async (audio, mime) => {
    const r = R.current;
    set('thinking');
    let s;
    const lastAgent = [...(r.history || [])].reverse().find((t) => t.role === 'agent');
    try { s = await jpost('/engine/voice/stt', { audio, mime, division, hint: lastAgent ? lastAgent.text : '' }); } catch { fail('net'); return; }
    if (r.dead) return;
    if (s && s.error) { fail('login'); return; }
    if (!s || !s.ok) { fail(ERR[s?.reason] ? s.reason : 'brain_failed'); return; }
    const heard = String(s.text || '').trim();
    if (heard.replace(/[\s.،؟?!]/g, '').length < 2) { listen(); return; }
    const h = [...(r.history || []), { role: 'user', text: heard }];
    setTurns((n) => n + 1);
    const turnP = jpost('/engine/voice/turn', { history: h, name, division, acked: true }).catch(() => null);
    let early = null;
    turnP.then((d) => { early = d; });
    const a = await jpost('/engine/voice/ack', { heard, name, history: h.slice(-6) }).catch(() => null);
    if (r.dead) return;
    if (a && a.ok && a.say && !early) {             // الردُّ الحقيقيّ لم يصل بعد ⇒ نملأ الانتظار بالتأكيد
      await speak(a.say, a.audio);
      if (r.dead) return;
      h.push({ role: 'agent', text: a.say });
      set('thinking');
    }
    const d = await turnP;
    if (r.dead) return;
    if (!d) { fail('net'); return; }
    if (d.error) { fail('login'); return; }
    if (!d.ok) { fail(ERR[d.reason] ? d.reason : 'brain_failed'); return; }
    reply(d, h);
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
      let audio;
      try { audio = await blobToB64(blob); } catch { listen(); return; }
      if (r.slow) slowExchange(audio, blob.type); else exchange({ audio, mime: blob.type });
    };
    rec.start(250);

    // أرضيّةُ ضجيجٍ متكيّفة؛ كلامٌ متّصل يبدأ الجملة، وصمتٌ قصير بعده يُنهيها
    const an = r.an, buf = new Float32Array(an.fftSize);
    let floor = r.floor || 0.01, speechMs = 0, silentMs = 0, talking = false, waitedMs = 0, totalMs = 0;
    const STEP = 40;
    r.vadTimer = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      if (orbRef.current) orbRef.current.style.setProperty('--lv', Math.min(1, rms * 14).toFixed(3));
      const thr = Math.max(0.018, floor * 3.2);
      totalMs += STEP;
      if (!talking) {
        if (rms > thr) { speechMs += STEP; if (speechMs >= SPEECH_MS) { talking = true; silentMs = 0; if (stRef.current === 'listening') set('hearing'); } }
        else { speechMs = 0; floor = floor * 0.95 + rms * 0.05; r.floor = floor; waitedMs += STEP; }
        if (waitedMs > 25000) { stopRec(); set('paused'); }
      } else {
        if (rms < thr * 0.65) {
          silentMs += STEP;
          if (silentMs >= SILENCE_MS) { clearInterval(r.vadTimer); r.vadTimer = null; if (orbRef.current) orbRef.current.style.setProperty('--lv', '0'); try { rec.stop(); } catch { /* */ } }
        } else silentMs = 0;
        if (totalMs > 45000) { clearInterval(r.vadTimer); r.vadTimer = null; try { rec.stop(); } catch { /* */ } }
      }
    }, STEP);
  };

  /* ---- البدء: الإذن ⇒ الأجهزة ⇒ الترحيب ---- */
  const start = async () => {
    if (!loggedIn) { fail('login'); return; }
    const mime = pickMime();
    if (mime === null || !navigator.mediaDevices?.getUserMedia) { fail('unsupported'); return; }
    const r = R.current; r.dead = false; setErr('');
    // عنصرُ الصوت يُنشأ داخل نقرة المستخدم ⇒ يُسمح بتشغيله لاحقاً (Safari)
    if (!r.audio) { r.audio = new Audio(); r.audio.preload = 'auto'; if (!sameOrigin()) r.audio.crossOrigin = 'anonymous'; r.outWired = false; }
    set('asking');
    try {
      r.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch (e) { fail(e && (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') ? 'nomic' : 'denied'); return; }
    if (r.dead) { r.stream.getTracks().forEach((t) => t.stop()); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!r.ctx) { r.ctx = new AC(); r.outWired = false; }
    try { await r.ctx.resume(); } catch { /* */ }
    r.an = r.ctx.createAnalyser(); r.an.fftSize = 1024;
    r.ctx.createMediaStreamSource(r.stream).connect(r.an);
    wireOut();
    r.mime = mime; r.history = [];
    exchange({});   // سجلٌّ فارغ ⇒ ترحيبٌ ثابتٌ بالاسم (بلا نداء نموذج)
  };

  const orbClick = () => {
    const s = stRef.current;
    if (s === 'idle' || s === 'error') { if (R.current.stream && s === 'error') listen(); else start(); return; }
    if (s === 'speaking') { const fin = R.current.speakDone; stopAudio(); if (fin) fin(); else listen(); return; }
    if (s === 'paused') { listen(); return; }
    if (s === 'listening' || s === 'hearing') { stopRec(); set('paused'); }
  };
  const finishNow = () => {
    if (!turns) return;
    stopRec(); R.current.speakDone = null; stopAudio();   // جولةُ الكلام الجارية تُترك معلّقة عمداً فلا تنافس جولةَ الإنهاء
    exchange({ finalize: true });
  };
  const close = () => { release(); onClose(false); };

  // يبدأ فور فتح اللوحة (النقرةُ على الورقة هي إيماءةُ المستخدم) — ومن رابطٍ خارجيّ (auto=false) ينتظر ضغطة الدائرة
  useEffect(() => { if (auto) start(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const busy = st === 'thinking' || st === 'writing';
  const canFinish = turns > 0 && !busy && st !== 'done' && st !== 'error' && st !== 'asking';
  return (
    <div className="vk-panel" role="dialog" aria-label="الوكيل الفنّيّ">
      <div className="vk-head">
        <div className="vk-title">
          <span className="vk-badge">{MIC}</span>
          <div><b>الوكيل الفنّيّ</b><small>{role ? `${role}، يكتب لك الوصف بعد الحديث` : 'يحاورك بصوته ويكتب لك الوصف في النهاية'}</small></div>
        </div>
        <button type="button" className="vk-x" onClick={close}>إنهاء</button>
      </div>
      <div className="vk-center">
        <button type="button" ref={orbRef} className={`vk-orb s-${st}`} onClick={orbClick} disabled={busy || st === 'asking' || st === 'done'}
          aria-label={st === 'speaking' ? 'مقاطعة الوكيل' : st === 'paused' || st === 'idle' || st === 'error' ? 'متابعة الحديث' : 'إيقاف مؤقّت'}>
          <i className="vk-ring r1" /><i className="vk-ring r2" /><i className="vk-ring r3" />
          <span className="vk-core">{busy ? <span className="vk-dots"><b /><b /><b /></span> : st === 'speaking' ? <span className="vk-wave"><b /><b /><b /><b /><b /></span> : MIC}</span>
        </button>
        <p className={`vk-status ${st === 'error' ? 'err' : ''}`} aria-live="polite">{st === 'error' ? err : STATUS[st]}</p>
      </div>
      <div className="vk-foot">
        <small>{st === 'error' ? 'اضغط الدائرة للمحاولة ثانية.' : 'يكتب الوصف فقط — البناء بيدك.'}</small>
        <button type="button" className="vk-go" onClick={finishNow} disabled={!canFinish}>اكتب الوصف الآن</button>
      </div>
    </div>
  );
}
