/* مرحلةُ التصميم: من أين صورُ الموقع وشعارُه؟ — المحرّكُ يختار، أو المستخدمُ يعطي صوره وشعاره، أو بلا صور.
   onDone({ mode, fill, logo, images }) — تدخل البناءَ الأوّل نفسَه (صورُ الواجهة، لا ما يُضاف لاحقاً من الإدارة). */
import React, { useEffect, useRef, useState } from 'react';
import { jpost } from './kit';
import './MediaAsk.css';

const CHECK = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
const FRAME = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M4 17l5-5 4 4 3-3 4 4" /></svg>;
const MAX = 10;

/* تُصغَّر في المتصفّح قبل الرفع (≤ 2000px) — فتُرفع بسرعة، وتسقط بياناتُ الموقع من الصورة */
function shrink(file, max, type) {
  return new Promise((ok, no) => {
    if (file.size > 30e6) { no(new Error('الصورة أكبر من 30MB')); return; }
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      let k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), out = '';
      for (let i = 0; i < 4; i++) {
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        out = c.toDataURL(type, 0.86);
        if (out.length < (type === 'image/png' ? 2.4e6 : 3.6e6)) break;
        k *= 0.75;
      }
      URL.revokeObjectURL(url); ok(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('صيغةٌ غير مدعومة. استعمل JPG أو PNG أو WebP')); };
    img.src = url;
  });
}
const dataUrl = (file) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error('تعذّرت قراءة الملفّ')); r.readAsDataURL(file); });

export default function MediaAsk({ site, about, brandLogo, last, onDone }) {
  const [mode, setMode] = useState('auto');
  const [logo, setLogo] = useState(brandLogo ? { url: brandLogo, src: brandLogo, state: 'ok' } : null);
  const [imgs, setImgs] = useState([]);       // { id, src, url, w, h, alt, note, state: up|ok|err, err }
  const [fill, setFill] = useState(true);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState('');
  const id = useRef(0), count = useRef(0), live = useRef(true), urls = useRef([]);
  count.current = imgs.length;
  useEffect(() => { live.current = true; const u = urls.current; return () => { live.current = false; u.forEach((x) => URL.revokeObjectURL(x)); }; }, []);
  const view = (f) => { const u = URL.createObjectURL(f); urls.current.push(u); return u; };

  const addLogo = async (f) => {
    if (!f) return; setErr('');
    const src = view(f); setLogo({ src, state: 'up' });
    try {
      const data = /svg/.test(f.type) ? await dataUrl(f) : await shrink(f, 900, 'image/png');
      const d = await jpost('/engine/brand/logo', { data });
      if (!d?.ok) throw new Error(d?.reason || 'تعذّر رفع الشعار');
      if (live.current) setLogo((l) => (l && l.src === src ? { src, url: d.logo.url, state: 'ok' } : l));
    } catch (e) { if (live.current) { setLogo((l) => (l && l.src === src ? null : l)); setErr(`الشعار: ${e.message}`); } }
  };
  const addImgs = async (list) => {
    const fs = [...list].filter((f) => /^image\//.test(f.type) && !/svg/.test(f.type)).slice(0, MAX - count.current);
    setErr(list.length > fs.length ? (count.current + list.length > MAX ? `حتى ${MAX} صور.` : 'بعض الملفّات ليست صوراً.') : '');
    const rows = fs.map((f) => ({ id: ++id.current, f, src: view(f), note: '', state: 'up' }));
    setImgs((m) => [...m, ...rows.map(({ f, ...r }) => r)]);
    const set = (k, p) => live.current && setImgs((m) => m.map((x) => (x.id === k ? { ...x, ...p } : x)));
    const q = [...rows];
    const work = async () => {
      for (let r = q.shift(); r; r = q.shift()) {
        try {
          const d = await jpost('/engine/media/upload', { data: await shrink(r.f, 2000, 'image/jpeg'), about: String(about || '').slice(0, 500) });
          if (!d?.ok) throw new Error(d?.reason || 'تعذّر الرفع');
          set(r.id, { url: d.url, w: d.w, h: d.h, alt: d.alt || '', state: 'ok' });
        } catch (e) { set(r.id, { state: 'err', err: e.message && !/fetch|JSON/i.test(e.message) ? e.message : 'تعذّر الرفع' }); }
      }
    };
    await Promise.all([work(), work(), work()]);
  };
  const good = imgs.filter((x) => x.state === 'ok'), up = imgs.some((x) => x.state === 'up') || logo?.state === 'up';
  const ready = mode !== 'own' || (!up && (good.length > 0 || logo?.state === 'ok'));
  const done = () => {
    if (!ready) return;
    if (mode !== 'own') { onDone({ mode }); return; }
    onDone({ mode, fill: site && fill, logo: logo?.url ? { url: logo.url } : undefined, images: good.map(({ url, w, h, alt, note }) => ({ url, w, h, alt, note: note.trim() })) });
  };
  const OPTS = site
    ? [['auto', 'المحرّك يختارها', 'صورٌ مرخّصة تناسب موضوعك، واسمُ موقعك بخطٍّ يليق به'], ['own', 'أعطيه صوري وشعاري', 'تظهر في الغلاف والأقسام من أوّل بناء'], ['none', 'بلا صور', 'تصميمٌ بالخطّ واللون والمساحات']]
    : [['auto', 'المحرّك يصمّم الواجهة', 'اسمُ التطبيق بخطٍّ أنيق'], ['own', 'أعطيه شعاري وصوري', 'تظهر في التطبيق من أوّل بناء']];

  return (
    <div className="pa-card pa-ask ma" dir="rtl">
      <div className="pa-head"><span className="pa-mark" aria-hidden="true">{FRAME}</span><b>الصور والشعار</b></div>
      <h4 className="pa-q">{site ? 'من يختار صور موقعك وشعاره؟' : 'هل لديك شعارٌ أو صورٌ للتطبيق؟'}</h4>
      <p className="pa-why">هذه صورُ التصميم نفسه، تدخل في البناء الأوّل.</p>
      <div className="pa-opts">
        {OPTS.map(([k, t, h], i) => (
          <button key={k} type="button" className={`pa-opt ${mode === k ? 'on' : ''}`} aria-pressed={mode === k} onClick={() => setMode(k)}>
            <span className="pa-ind" aria-hidden="true">{CHECK}</span>
            <span className="pa-opt-t"><b>{t}{i === 0 && <em className="pa-rec">مقترح</em>}</b><small>{h}</small></span>
          </button>
        ))}
      </div>

      {mode === 'own' && (
        <div className="ma-own">
          <div className="ma-row">
            <div className="ma-lab"><b>الشعار</b><small>PNG شفّاف أو SVG أفضل</small></div>
            <label className={`ma-logo ${logo ? 'has' : ''} ${logo?.state === 'up' ? 'up' : ''}`}>
              {logo ? <img src={logo.src} alt="شعارك" /> : <span>ارفع الشعار</span>}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => { addLogo(e.target.files[0]); e.target.value = ''; }} />
            </label>
            {logo && <button type="button" className="pa-link" onClick={() => setLogo(null)}>{logo.state === 'up' ? 'يُرفع…' : 'إزالة'}</button>}
          </div>

          <div className="ma-lab"><b>صور الموقع</b><small>{imgs.length ? `${imgs.length} من ${MAX}` : `حتى ${MAX} صور`}</small></div>
          {imgs.length > 0 && (
            <ul className="ma-list">
              {imgs.map((x) => (
                <li key={x.id} className={x.state}>
                  <img src={x.src} alt={x.alt || ''} />
                  <div>
                    {x.state === 'err' ? <p role="alert">{x.err}</p> : <p>{x.state === 'up' ? 'تُرفع…' : x.alt || 'جاهزة'}</p>}
                    {x.state !== 'err' && <input value={x.note} maxLength={120} aria-label="أين تظهر الصورة؟" placeholder="أين تظهر؟" onChange={(e) => { const v = e.target.value; setImgs((m) => m.map((y) => (y.id === x.id ? { ...y, note: v } : y))); }} />}
                  </div>
                  <button type="button" className="pa-link" onClick={() => setImgs((m) => m.filter((y) => y.id !== x.id))}>حذف</button>
                </li>
              ))}
            </ul>
          )}
          {imgs.length < MAX && (
            <label className={`ma-drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); addImgs(e.dataTransfer.files); }}>
              <b>{imgs.length ? 'أضف صوراً أخرى' : 'اختر الصور'}</b><small>أو اسحبها إلى هنا</small>
              <input type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={(e) => { addImgs([...e.target.files]); e.target.value = ''; }} />
            </label>
          )}
          {site && <label className="ma-fill"><input type="checkbox" checked={fill} onChange={(e) => setFill(e.target.checked)} /><span>أكمِل المواضع الناقصة بصورٍ يختارها المحرّك</span></label>}
          {err && <p className="ma-err" role="alert">{err}</p>}
        </div>
      )}

      <div className="pa-foot">
        {mode === 'own' && !ready && <span className="ma-tip">{up ? 'لحظة، تُرفع الصور…' : 'ارفع شعاراً أو صورةً لتكمل'}</span>}
        <span className="pa-sp" />
        <button type="button" className="pa-btn" disabled={!ready} onClick={done}>{last ? 'ابدأ البناء' : 'التالي'}</button>
      </div>
    </div>
  );
}
