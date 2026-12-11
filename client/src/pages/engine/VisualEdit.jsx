/* «التعديل المباشر» — اختر عنصراً في المعاينة وغيّره فوراً، بلا ذكاءٍ اصطناعيّ ولا رصيد.
   التغييرُ يُرى حيّاً في الإطار، و«حفظ» يكتبه في مصدر التطبيق نفسه (editSource.js) فيُنشر بالحفظ التلقائيّ.
   ما هو أكبر من عنصرٍ واحد (قسمٌ جديد، تغييرُ التصميم) يُطلب في المحادثة كتعديلٍ عاديّ. */
import React, { useEffect, useMemo, useState } from 'react';
import { jpost } from './kit';
import { readEdits, cssOf, appColors } from './editSource';
import './VisualEdit.css';

const X = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>;
const AL = [['start', 'بداية', 'M21 6H3M21 12H9M21 18H7'], ['center', 'وسط', 'M21 6H3M17 12H7M19 18H5'], ['end', 'نهاية', 'M21 6H3M15 12H3M17 18H3']];

function Swatches({ colors, value, onPick, label }) {
  const hex = value && value.startsWith('#') ? value : '';
  return (
    <div className="ve-field">
      <span className="ve-lab">{label}</span>
      <div className="ve-sw">
        {colors.map((c) => <button key={c.v} type="button" title={c.name} aria-label={c.name} className={value === c.v ? 'on' : ''} style={{ background: c.hex }} onClick={() => onPick(c.v)} />)}
        <label className="ve-custom" title="لونٌ آخر"><input type="color" value={hex || '#888888'} onChange={(e) => onPick(e.target.value)} /><span>+</span></label>
        {value && <button type="button" className="ve-reset" onClick={() => onPick('')}>الأصل</button>}
      </div>
    </div>
  );
}

export default function VisualEdit({ picked, html, readOnly, onPost, onCommit, onAsk, onStyle, onClose, onUndo, canUndo }) {
  const colors = useMemo(() => appColors(html), [html]);
  const saved = useMemo(() => readEdits(html), [html]);
  const [d, setD] = useState(null);       // التغييراتُ المعلّقة للعنصر المختار
  const [scope, setScope] = useState('one');
  const [busyUp, setBusyUp] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => { setD(picked ? { text: picked.text, src: picked.src, href: picked.href, css: {} } : null); setScope('one'); setMsg(''); }, [picked]);
  const key = picked ? (scope === 'all' && picked.simN > 1 ? picked.sim : picked.sel) : '';
  /* معاينةٌ حيّة: الأنماطُ ككتلةٍ كاملة، والنصُّ/الصورة/الرابط على العنصر نفسه */
  const live = (next) => {
    setD(next);
    const st = { ...saved }; if (Object.keys(next.css).length) st[key] = { ...(st[key] || {}), ...next.css };
    onPost({ __pne: 'edits', css: cssOf(st) });
    onPost({ __pne: 'apply', sel: picked.sel, text: next.text !== picked.text ? next.text : undefined, src: next.src !== picked.src ? next.src : undefined, href: next.href !== picked.href ? next.href : undefined });
  };
  const setCss = (p, v) => live({ ...d, css: { ...d.css, [p]: v } });
  const changed = d && (d.text !== picked.text || d.src !== picked.src || d.href !== picked.href || Object.keys(d.css).length > 0);
  const cancel = () => { onPost({ __pne: 'edits', css: cssOf(saved) }); onPost({ __pne: 'apply', sel: picked.sel, text: d.text !== picked.text ? picked.text : undefined, src: d.src !== picked.src ? picked.src : undefined, href: d.href !== picked.href ? picked.href : undefined }); setD({ text: picked.text, src: picked.src, href: picked.href, css: {} }); setMsg(''); };
  const save = () => {
    if (!changed || readOnly) return;
    const r = onCommit(picked, d, key);
    if (r && r.error) setMsg(r.error); else setMsg('');
  };
  const upload = async (f) => {
    if (!f) return; setBusyUp(true); setMsg('');
    try {
      const data = await new Promise((ok, no) => { const img = new Image(), u = URL.createObjectURL(f); img.onload = () => { const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight)); const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); ok(c.toDataURL('image/jpeg', 0.86)); }; img.onerror = () => no(new Error('صيغةٌ غير مدعومة')); img.src = u; });
      const r = await jpost('/engine/media/upload', { data });
      if (!r?.ok) throw new Error(r?.reason || 'تعذّر رفع الصورة');
      live({ ...d, src: r.url });
    } catch (e) { setMsg(e.message || 'تعذّر رفع الصورة'); }
    setBusyUp(false);
  };

  return (
    <div className="ve" dir="rtl" role="dialog" aria-label="التعديل المباشر">
      <div className="ve-head">
        <div><b>{picked ? `تعديل ${picked.label}` : 'التعديل المباشر'}</b><small>{picked ? 'تغييرٌ فوريّ بلا رصيد' : 'مرّر المؤشّر على الواجهة واختر أيّ عنصر'}</small></div>
        <button type="button" className="ve-x" aria-label="إغلاق" onClick={onClose}>{X}</button>
      </div>

      {!picked && (
        <div className="ve-body">
          <ol className="ve-steps"><li>مرّر المؤشّر على المعاينة: يظهر إطارٌ حول العنصر.</li><li>انقر العنصر الذي تريد تغييره.</li><li>غيّر النصّ أو اللون أو الحجم أو الصورة، ثمّ احفظ.</li></ol>
          <p className="ve-note">التغييراتُ الكبيرة (قسمٌ جديد، صفحة، وظيفة) اكتبها في المحادثة.</p>
          <div className="ve-row">
            <button type="button" className="ve-btn ghost" onClick={onStyle}>الألوان والخطّ العامّة</button>
            {canUndo && <button type="button" className="ve-btn ghost" onClick={onUndo}>تراجع عن آخر حفظ</button>}
          </div>
        </div>
      )}

      {picked && d && (
        <div className="ve-body">
          {(picked.text || picked.tag === 'button' || picked.tag === 'a') && !['img', 'input', 'select', 'textarea'].includes(picked.tag) && (
            <label className="ve-field"><span className="ve-lab">النصّ{picked.kids ? <em> — النصُّ المباشر فقط</em> : null}</span>
              <textarea rows={Math.min(5, Math.max(1, Math.ceil((d.text || '').length / 38)))} value={d.text} maxLength={1500} onChange={(e) => live({ ...d, text: e.target.value })} />
            </label>
          )}
          {picked.tag === 'img' && (
            <div className="ve-field"><span className="ve-lab">الصورة</span>
              <div className="ve-img"><img src={d.src} alt="" /><label className="ve-btn ghost">{busyUp ? 'يُرفع…' : 'استبدل الصورة'}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busyUp} onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} /></label></div>
            </div>
          )}
          {picked.tag === 'a' && (
            <label className="ve-field"><span className="ve-lab">الرابط</span><input dir="ltr" value={d.href} maxLength={800} onChange={(e) => live({ ...d, href: e.target.value })} /></label>
          )}
          {picked.tag !== 'img' && <Swatches label="لون النصّ" colors={colors} value={d.css.color ?? ''} onPick={(v) => setCss('color', v)} />}
          <Swatches label="الخلفيّة" colors={colors} value={d.css['background-color'] ?? ''} onPick={(v) => setCss('background-color', v)} />
          <div className="ve-grid">
            {picked.tag !== 'img' && (
              <div className="ve-field"><span className="ve-lab">الحجم</span>
                <div className="ve-step">
                  <button type="button" aria-label="أصغر" onClick={() => setCss('font-size', `${Math.max(10, Math.round(parseFloat(d.css["font-size"]) || picked.st.fs) - 1)}px`)}>−</button>
                  <b className="mono">{Math.round(parseFloat(d.css['font-size']) || picked.st.fs)}</b>
                  <button type="button" aria-label="أكبر" onClick={() => setCss('font-size', `${Math.min(140, Math.round(parseFloat(d.css["font-size"]) || picked.st.fs) + 1)}px`)}>+</button>
                </div>
              </div>
            )}
            {picked.tag !== 'img' && (
              <div className="ve-field"><span className="ve-lab">الوزن</span>
                <div className="ve-seg">{[['400', 'عاديّ'], ['600', 'متوسّط'], ['800', 'عريض']].map(([v, t]) => <button key={v} type="button" className={(d.css['font-weight'] || '') === v ? 'on' : ''} onClick={() => setCss('font-weight', d.css['font-weight'] === v ? '' : v)}>{t}</button>)}</div>
              </div>
            )}
            {picked.tag !== 'img' && (
              <div className="ve-field"><span className="ve-lab">المحاذاة</span>
                <div className="ve-seg">{AL.map(([v, t, p]) => <button key={v} type="button" title={t} aria-label={t} className={d.css['text-align'] === v ? 'on' : ''} onClick={() => setCss('text-align', d.css['text-align'] === v ? '' : v)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d={p} /></svg></button>)}</div>
              </div>
            )}
            <div className="ve-field"><span className="ve-lab">الحوافّ</span>
              <div className="ve-step">
                <button type="button" aria-label="أقلّ استدارة" onClick={() => setCss('border-radius', `${Math.max(0, (parseFloat(d.css['border-radius'] ?? picked.st.rd) || 0) - 2)}px`)}>−</button>
                <b className="mono">{Math.round(parseFloat(d.css['border-radius'] ?? picked.st.rd) || 0)}</b>
                <button type="button" aria-label="أكثر استدارة" onClick={() => setCss('border-radius', `${Math.min(80, (parseFloat(d.css['border-radius'] ?? picked.st.rd) || 0) + 2)}px`)}>+</button>
              </div>
            </div>
          </div>
          <label className="ve-check"><input type="checkbox" checked={d.css.display === 'none'} onChange={(e) => setCss('display', e.target.checked ? 'none' : '')} /><span>إخفاء هذا العنصر</span></label>
          {picked.simN > 1 && (
            <label className="ve-check"><input type="checkbox" checked={scope === 'all'} onChange={(e) => { setScope(e.target.checked ? 'all' : 'one'); }} /><span>طبّق الألوان والأحجام على كلّ العناصر المشابهة ({picked.simN})</span></label>
          )}
          {msg && <p className="ve-err" role="alert">{msg}</p>}
          <div className="ve-foot">
            <button type="button" className="ve-btn" disabled={!changed || readOnly} onClick={save}>حفظ</button>
            <button type="button" className="ve-btn ghost" disabled={!changed} onClick={cancel}>إلغاء</button>
            <span className="ve-sp" />
            <button type="button" className="ve-link" onClick={() => onAsk(picked)}>تغييرٌ أكبر؟ اطلبه في المحادثة</button>
          </div>
        </div>
      )}
    </div>
  );
}
