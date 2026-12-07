import React, { useEffect, useRef, useState } from 'react';
import { jpost } from './kit';

/* ============================================================================
   «استورد هويّة من موقع» — ورقةٌ بارزة من حافّة المُحرِّر (كورقةٍ داخل كتاب).
   الضغط عليها يفتح «وضع المستكشف»: رابط موقع ← الخادم يستخرج الاسم والشعار والألوان
   والخطّ ← معاينةٌ قابلةٌ للتعديل ← «اعتماد» يرفق الحزمة بالبناء القادم.
   إن منع الموقعُ القراءةَ الآليّة: وضعٌ يدويّ (رفع شعار + اختيار ألوان).
   ============================================================================ */

const ROLE = { primary: 'أساسيّ', secondary: 'ثانويّ', accent: 'تمييز', extra: 'إضافيّ' };
const ROLES = ['primary', 'secondary', 'accent', 'extra'];
const FONTS = ['', 'IBM Plex Sans Arabic', 'Tajawal', 'Cairo', 'Almarai', 'Noto Kufi Arabic', 'Readex Pro'];
const STEPS = ['نفتح الموقع…', 'نقرأ الألوان من التصميم…', 'نلتقط الشعار…', 'نرتّب لوحة الهويّة…'];

const I = {
  globe: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></svg>,
  x: <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>,
  check: <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>,
  upload: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4M7 9l5-5 5 5M5 20h14" /></svg>,
  plus: <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>,
  wand: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 4V2M15 10V8M11 6h2M17 6h2M4 20 14 10" /><path d="M18.5 13.5l.7 1.6 1.6.7-1.6.7-.7 1.6-.7-1.6-1.6-.7 1.6-.7z" /></svg>,
  pen: <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>,
};

const luminance = (hex) => { const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
const onColor = (hex) => (luminance(hex) > 0.42 ? '#111111' : '#ffffff');

/* صورةٌ نقطيّة كبيرة ← PNG بحدٍّ أقصى 900px (يبقى الطلب صغيراً) */
function readLogoFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) { reject(new Error('no file')); return; }
    if (file.size > 6e6) { reject(new Error('الصورة كبيرةٌ جداً (الحدّ 6MB)')); return; }
    const fr = new FileReader();
    fr.onerror = () => reject(new Error('تعذّرت قراءة الملفّ'));
    fr.onload = () => {
      const url = String(fr.result || '');
      if (/^data:image\/svg/.test(url)) { if (file.size > 400000) reject(new Error('ملفّ SVG كبيرٌ جداً')); else resolve(url); return; }
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 900 / Math.max(img.width, img.height));
        if (k === 1 && file.size < 1.4e6) { resolve(url); return; }
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('صيغة صورةٍ غير مدعومة'));
      img.src = url;
    };
    fr.readAsDataURL(file);
  });
}

/* ------------------------------ الورقة البارزة ------------------------------ */
export function BrandTab({ open, kit, onToggle }) {
  const sw = kit?.useColors !== false ? (kit?.colors || []).slice(0, 3) : [];
  return (
    <button type="button" className={`bk-tab ${open ? 'open' : ''} ${kit ? 'has' : ''}`} onClick={onToggle}
      aria-expanded={open} title={kit ? 'الهويّة المستوردة — اضغط للتعديل' : 'استورد هويّة بصريّة من موقع'}>
      <span className="bk-tab-ico">{kit ? I.check : I.globe}</span>
      <span className="bk-tab-t">{kit ? (kit.site?.name || 'هويّةٌ معتمدة') : 'هويّة من موقع'}</span>
      {sw.length > 0 && <span className="bk-tab-sw">{sw.map((c) => <i key={c.hex} style={{ background: c.hex }} />)}</span>}
    </button>
  );
}

/* ------------------------------ شارة داخل المُحرِّر ------------------------------ */
export function BrandChip({ kit, onEdit, onRemove }) {
  if (!kit) return null;
  return (
    <span className="chip bk-chip">
      {kit.useLogo !== false && kit.logo?.url ? <img src={kit.logo.url} alt="" /> : <span className="ct">هويّة</span>}
      <button type="button" className="bk-chip-n" onClick={onEdit} title="تعديل الهويّة">{kit.site?.name || kit.site?.host || 'هويّةٌ مستوردة'}</button>
      {kit.useColors !== false && <span className="bk-chip-sw">{(kit.colors || []).slice(0, 4).map((c) => <i key={c.hex} style={{ background: c.hex }} />)}</span>}
      <button type="button" title="إزالة الهويّة" onClick={onRemove}>{I.x}</button>
    </span>
  );
}

/* ------------------------------ لوحة المستكشف ------------------------------ */
export function BrandPanel({ kit, onApply, onClose }) {
  const [url, setUrl] = useState(kit?.site?.url || '');
  const [phase, setPhase] = useState(kit ? 'result' : 'idle');   // idle | loading | result | error | manual
  const [draft, setDraft] = useState(kit || null);
  const [err, setErr] = useState('');
  const [errCode, setErrCode] = useState('');
  const [step, setStep] = useState(0);
  const [upBusy, setUpBusy] = useState(false);
  const inputRef = useRef(null);
  const fileRef = useRef(null);
  const reqRef = useRef(0);

  useEffect(() => { if (phase === 'idle') setTimeout(() => inputRef.current?.focus(), 60); }, [phase]);
  useEffect(() => {
    if (phase !== 'loading') return undefined;
    setStep(0);
    const t = setInterval(() => setStep((s) => Math.min(STEPS.length - 1, s + 1)), 1700);
    return () => clearInterval(t);
  }, [phase]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const extract = async (e) => {
    e?.preventDefault?.();
    const u = url.trim();
    if (!u) { inputRef.current?.focus(); return; }
    const my = ++reqRef.current;
    setPhase('loading'); setErr(''); setErrCode(''); setDraft(null);
    try {
      const d = await jpost('/engine/brand/extract', { url: u });
      if (my !== reqRef.current) return;
      if (d?.ok && d.brand) {
        setDraft({ ...d.brand, useLogo: !!d.brand.logo, useColors: (d.brand.colors || []).length > 0, useFonts: (d.brand.fonts || []).length > 0, fonts: (d.brand.fonts || []).slice(0, 1) });
        setPhase('result');
      } else { setErr(d?.reason || 'تعذّر استيراد الهويّة'); setErrCode(d?.code || ''); setPhase('error'); }
    } catch {
      if (my !== reqRef.current) return;
      setErr('تعذّر الاتّصال بالخادم — حاول مجدّداً'); setErrCode('net'); setPhase('error');
    }
  };

  const startManual = () => {
    let host = ''; try { host = new URL(/^https?:/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`).hostname.replace(/^www\./, ''); } catch { /* */ }
    setErr('');
    setDraft((d) => (d && d.manual) ? d : { site: { name: '', host, url: url.trim() }, logo: null, colors: [{ hex: '#1d4e89', role: 'primary' }, { hex: '#e07b39', role: 'secondary' }], background: '#ffffff', text: '#1c222b', onPrimary: '#ffffff', fonts: [], useLogo: true, useColors: true, useFonts: false, manual: true });
    setPhase('manual');
  };

  const upload = async (file) => {
    if (!file) return;
    setUpBusy(true); setErr('');
    try {
      const data = await readLogoFile(file);
      const d = await jpost('/engine/brand/logo', { data });
      if (!d?.ok) throw new Error(d?.reason || 'تعذّر رفع الشعار');
      setDraft((x) => {
        const base = x || {};
        const auto = (d.colors || []).map((hex, i) => ({ hex, role: ROLES[i] }));
        // ألوان الشعار تقترح نفسها إن كانت اللوحة ما زالت افتراضيّة
        const colors = base.manual && auto.length && !base.colorsTouched ? auto.slice(0, 3) : base.colors;
        return { ...base, logo: d.logo, useLogo: true, colors, onPrimary: colors?.[0] ? onColor(colors[0].hex) : base.onPrimary };
      });
    } catch (e) { setErr(e.message || 'تعذّر رفع الشعار'); }
    finally { setUpBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const setColor = (i, hex) => setDraft((d) => {
    const colors = d.colors.map((c, j) => (j === i ? { ...c, hex } : c));
    return { ...d, colors, colorsTouched: true, onPrimary: i === 0 ? onColor(hex) : d.onPrimary };
  });
  const addColor = () => setDraft((d) => ({ ...d, colorsTouched: true, colors: [...d.colors, { hex: '#3a7bd5', role: ROLES[d.colors.length] || 'extra' }].slice(0, 4) }));
  const rmColor = (i) => setDraft((d) => ({ ...d, colorsTouched: true, colors: d.colors.filter((_, j) => j !== i).map((c, j) => ({ ...c, role: ROLES[j] })) }));
  const toggle = (k) => setDraft((d) => ({ ...d, [k]: !d[k] }));
  const setName = (name) => setDraft((d) => ({ ...d, site: { ...(d.site || {}), name } }));
  const setFont = (f) => setDraft((d) => ({ ...d, fonts: f ? [f] : [], useFonts: !!f }));

  const canApply = draft && ((draft.useColors && draft.colors?.length) || (draft.useLogo && draft.logo?.url));
  const apply = () => { if (canApply) onApply({ ...draft, colorsTouched: undefined }); };

  const editable = phase === 'result' || phase === 'manual';

  return (
    <div className="bk-panel" role="region" aria-label="استيراد هويّة من موقع">
      <div className="bk-head">
        <div className="bk-title">
          <span className="bk-badge">{I.wand}</span>
          <div>
            <b>استورد هويّة من موقع</b>
            <small>الصق رابط موقع جهتك، ونستخرج الشعار والألوان والخطّ لنبني بها تطبيقك.</small>
          </div>
        </div>
        <button type="button" className="bk-x" onClick={onClose} title="إغلاق (Esc)">{I.x}</button>
      </div>

      <form className="bk-url" onSubmit={extract}>
        <span className="bk-url-ico">{I.globe}</span>
        <input ref={inputRef} dir="ltr" inputMode="url" autoComplete="off" spellCheck={false} placeholder="birzeit.edu" value={url}
          onChange={(e) => setUrl(e.target.value)} disabled={phase === 'loading'} aria-label="رابط الموقع" />
        <button type="submit" className="bk-go" disabled={phase === 'loading' || !url.trim()}>
          {phase === 'loading' ? <span className="bk-spin" /> : I.wand}<span>{phase === 'loading' ? 'نستخرج…' : 'استخراج'}</span>
        </button>
      </form>

      {phase === 'idle' && (
        <div className="bk-hint">
          <span>مثال: موقع جامعة، بلديّة، شركة، أو مؤسّسة.</span>
          <button type="button" className="bk-link" onClick={startManual}>{I.pen}أدخل الهويّة يدويّاً</button>
        </div>
      )}

      {phase === 'loading' && (
        <div className="bk-load" aria-live="polite">
          <div className="bk-sk-logo" />
          <div className="bk-sk-body">
            <div className="bk-sk-line" /><div className="bk-sk-line s" />
            <div className="bk-sk-sw"><i /><i /><i /><i /></div>
          </div>
          <span className="bk-step">{STEPS[step]}</span>
        </div>
      )}

      {phase === 'error' && (
        <div className={`bk-err ${errCode === 'blocked' ? 'warn' : ''}`}>
          <p>{err}</p>
          <div className="bk-err-act">
            {errCode !== 'blocked' && <button type="button" className="bk-btn ghost" onClick={extract}>إعادة المحاولة</button>}
            <button type="button" className="bk-btn" onClick={startManual}>{I.pen}أدخل الهويّة يدويّاً</button>
          </div>
        </div>
      )}

      {editable && draft && (
        <div className="bk-result">
          <div className="bk-id">
            <div className={`bk-logo ${draft.useLogo === false ? 'off' : ''}`}>
              {draft.logo?.url ? <img src={draft.logo.url} alt="الشعار" /> : <span className="bk-nologo">بلا شعار</span>}
              <button type="button" className="bk-up" onClick={() => fileRef.current?.click()} disabled={upBusy} title="رفع شعارٍ آخر">
                {upBusy ? <span className="bk-spin" /> : I.upload}<span>{draft.logo?.url ? 'تغيير' : 'رفع الشعار'}</span>
              </button>
              <input ref={fileRef} type="file" accept="image/png,image/svg+xml,image/jpeg,image/webp" hidden onChange={(e) => upload(e.target.files?.[0])} />
            </div>
            <div className="bk-meta">
              <input className="bk-name" value={draft.site?.name || ''} onChange={(e) => setName(e.target.value)} placeholder="اسم الجهة" maxLength={80} aria-label="اسم الجهة" />
              {draft.site?.host && <span className="bk-host" dir="ltr">{draft.site.host}</span>}
              <div className="bk-toggles">
                <button type="button" className={draft.useLogo !== false && draft.logo?.url ? 'on' : ''} disabled={!draft.logo?.url} onClick={() => toggle('useLogo')}>{I.check}الشعار</button>
                <button type="button" className={draft.useColors !== false && draft.colors?.length ? 'on' : ''} disabled={!draft.colors?.length} onClick={() => toggle('useColors')}>{I.check}الألوان</button>
                <button type="button" className={draft.useFonts && draft.fonts?.length ? 'on' : ''} disabled={!draft.fonts?.length} onClick={() => toggle('useFonts')}>{I.check}الخطّ</button>
              </div>
            </div>
          </div>

          <div className={`bk-colors ${draft.useColors === false ? 'off' : ''}`}>
            {(draft.colors || []).map((c, i) => (
              <label key={i} className="bk-sw" title="اضغط لتعديل اللون">
                <span className="bk-sw-c" style={{ background: c.hex, color: onColor(c.hex) }}>
                  <input type="color" value={c.hex} onChange={(e) => setColor(i, e.target.value)} />
                  {draft.colors.length > 1 && <button type="button" className="bk-sw-x" onClick={(e) => { e.preventDefault(); rmColor(i); }} title="إزالة">{I.x}</button>}
                </span>
                <b>{ROLE[c.role] || 'لون'}</b>
                <code dir="ltr">{c.hex.toUpperCase()}</code>
              </label>
            ))}
            {(draft.colors || []).length < 4 && <button type="button" className="bk-sw-add" onClick={addColor} title="إضافة لون">{I.plus}</button>}
          </div>

          <div className="bk-row">
            <label className="bk-font">
              <span>الخطّ</span>
              <select value={draft.fonts?.[0] || ''} onChange={(e) => setFont(e.target.value)}>
                {[...new Set([...(draft.fonts || []), ...FONTS])].map((f) => <option key={f || 'none'} value={f}>{f || 'تلقائيّ'}</option>)}
              </select>
            </label>
            <div className="bk-preview" style={{ '--p': draft.colors?.[0]?.hex || '#1d4e89', '--s': draft.colors?.[1]?.hex || draft.colors?.[0]?.hex || '#e07b39', '--op': draft.onPrimary || '#fff', fontFamily: draft.useFonts && draft.fonts?.[0] ? `"${draft.fonts[0]}", inherit` : undefined }}>
              <span className="bk-pv-bar">{draft.useLogo !== false && draft.logo?.url && <img src={draft.logo.url} alt="" />}<b>{draft.site?.name || 'تطبيقك'}</b></span>
              <span className="bk-pv-btn">زرّ</span><span className="bk-pv-dot" />
            </div>
          </div>

          {err && <p className="bk-inline-err">{err}</p>}
          <div className="bk-foot">
            <small>استخدم شعار جهةٍ تملك حقّ استخدامه.</small>
            <div>
              {phase === 'result' && !kit && <button type="button" className="bk-btn ghost" onClick={() => { setPhase('idle'); setDraft(null); }}>رابطٌ آخر</button>}
              <button type="button" className="bk-btn primary" disabled={!canApply} onClick={apply}>{I.check}{kit ? 'تحديث الهويّة' : 'اعتماد الهويّة'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
