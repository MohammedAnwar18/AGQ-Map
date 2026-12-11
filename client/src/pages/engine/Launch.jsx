import React, { useEffect, useRef, useState } from 'react';
import { step as track } from '../../utils/idea';
import './Launch.css';

/* لحظةُ النشر الأوّل: «تطبيقك صار على الإنترنت» — الرابطُ والمشاركة، ولا شيء عن الدفع. */
export default function Launch({ title, link, onClose }) {
  const [copied, setCopied] = useState('');
  const box = useRef(null);
  useEffect(() => {
    box.current?.focus();
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const copy = async () => {
    track('share');
    try { await navigator.clipboard.writeText(link); setCopied('نُسخ'); } catch { setCopied('تعذّر'); }
    setTimeout(() => setCopied(''), 2200);
  };
  const wa = `https://wa.me/?text=${encodeURIComponent(`بنيتُ «${title}» على بالنوفا. جرّبه:\n${link}`)}`;
  return (
    <div className="ln-scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ln-card" ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="ln-t">
        <div className="ln-top" aria-hidden="true">{Array.from({ length: 18 }, (_, i) => <i key={i} style={{ '--i': i }} />)}<svg viewBox="0 0 52 52"><path d="M14 27l8.5 8.5L39 18" /></svg></div>
        <h2 id="ln-t">تطبيقك صار على الإنترنت</h2>
        <p><b>{title}</b> منشورٌ الآن على رابطٍ دائم. أرسله لأوّل من تحبّ أن يراه.</p>
        <div className="ln-link"><button type="button" onClick={copy}>{copied || 'نسخ'}</button><span dir="ltr">{link.replace(/^https?:\/\//, '')}</span></div>
        <div className="ln-acts">
          <a className="ln-wa" href={wa} target="_blank" rel="noopener noreferrer" onClick={() => track('share')}>شاركه على واتساب</a>
          <a href={link} target="_blank" rel="noopener noreferrer">افتح التطبيق</a>
        </div>
        <button type="button" className="ln-x" onClick={onClose}>أكمل التعديل</button>
      </div>
    </div>
  );
}
