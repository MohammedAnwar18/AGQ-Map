import React from 'react';

/* ============================================================================
   رصيدُ المحرّك: مشاريع + تعديلات (بدل التوكِنز)
   - المشروع = بناءٌ جديد ناجح. التعديل = طلبٌ ناجحٌ على مشروعٍ قائم. التعديلاتُ رصيدٌ مشتركٌ لكلّ المشاريع.
   - الألوان بنسبة الرصيد من سقف الباقة (على باقة 16): 16–8 أخضر · 7–5 برتقاليّ · 4 فأقلّ أحمر.
   - الأرقام كلّها من الخادم (/engine/balance) — لا شيء هنا يقرّر الحدّ.
   ============================================================================ */

export function creditsOf(balance) {
  if (!balance || balance.edits_cap == null) return null;
  const eL = Math.max(0, Number(balance.edits_left) || 0), eC = Math.max(1, Number(balance.edits_cap) || 1);
  const pL = Math.max(0, Number(balance.projects_left) || 0), pC = Math.max(1, Number(balance.projects_cap) || 1);
  const redAt = Math.max(1, Math.round((eC * 4) / 16));
  const tone = eL <= redAt ? 'low' : eL / eC >= 0.5 ? 'ok' : 'mid';
  const pTone = pL === 0 ? 'low' : pL === 1 ? 'mid' : 'ok';
  return { eL, eC, pL, pC, tone, pTone, pro: balance.plan === 'pro' };
}

const nAr = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? `${n} ${few}` : `${n} ${many}`);
/* أنهى التجربة المجّانيّة كلّها (المشروع والتعديلات)؟ — قبل ذلك لا يُعرض عليه Pro */
export const freeSpent = (c) => !!c && !c.pro && c.pL === 0 && c.eL === 0;
export const editsTxt = (n) => (n === 0 ? 'لا تعديلات' : nAr(n, 'تعديلٌ واحد', 'تعديلان', 'تعديلات', 'تعديلاً'));
export const projTxt = (n) => (n === 0 ? 'لا مشاريع' : nAr(n, 'مشروعٌ واحد', 'مشروعان', 'مشاريع', 'مشروعاً'));

const IcoEdit = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>;
const IcoProj = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><path d="M17.5 14v7M14 17.5h7" /></svg>;
const IcoWarn = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4M12 17h.01" /></svg>;
const IcoX = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>;

/* شريطٌ مقطّع (حتى 24 خانة) — كلُّ خانةٍ تعديل؛ وفوق ذلك شريطٌ متّصل */
function Segments({ left, cap, tone }) {
  if (cap > 24) return <div className={`cr-bar t-${tone}`}><i style={{ width: `${Math.round((left / cap) * 100)}%` }} /></div>;
  return (
    <div className={`cr-segs t-${tone}`} style={{ '--n': cap }} aria-hidden="true">
      {Array.from({ length: cap }, (_, i) => <i key={i} className={i < left ? 'on' : ''} />)}
    </div>
  );
}

/* variant: 'foot' (تحت الاسم في اللوح الجانبيّ) · 'stat' (بطاقة الخطّة) · 'full' (الإعدادات) */
export function CreditMeter({ credits: c, variant = 'full', onTopup, onUpgrade }) {
  if (!c) return null;
  if (variant === 'foot') {
    return (
      <span className={`cr-foot t-${c.tone}`} title={`رصيدك: ${editsTxt(c.eL)} و${projTxt(c.pL)}`}>
        <i className="cr-dot" />{c.eL}<small>/{c.eC} تعديل</small><em>·</em>{c.pL}<small> مشروع</small>
      </span>
    );
  }
  if (variant === 'stat') {
    return (
      <div className="cr-stat">
        <div className={`cr-stat-row t-${c.tone}`}><span>{IcoEdit}التعديلات</span><b>{c.eL}<small>/{c.eC}</small></b></div>
        <Segments left={c.eL} cap={c.eC} tone={c.tone} />
        <div className={`cr-stat-row t-${c.pTone}`}><span>{IcoProj}المشاريع</span><b>{c.pL}<small>/{c.pC}</small></b></div>
      </div>
    );
  }
  return (
    <div className="cr-full">
      <div className="cr-row">
        <div className="cr-row-head">
          <span className="cr-lbl">{IcoEdit}رصيد التعديلات<small>مشتركٌ لكلّ مشاريعك</small></span>
          <b className={`cr-num t-${c.tone}`}>{c.eL}<small> / {c.eC}</small></b>
        </div>
        <Segments left={c.eL} cap={c.eC} tone={c.tone} />
      </div>
      <div className="cr-row">
        <div className="cr-row-head">
          <span className="cr-lbl">{IcoProj}المشاريع الجديدة<small>كلُّ بناءٍ جديدٍ ناجح = مشروع</small></span>
          <b className={`cr-num t-${c.pTone}`}>{c.pL}<small> / {c.pC}</small></b>
        </div>
        <div className={`cr-dots t-${c.pTone}`} aria-hidden="true">{Array.from({ length: Math.min(c.pC, 12) }, (_, i) => <i key={i} className={i < c.pL ? 'on' : ''} />)}</div>
      </div>
      <p className="cr-note">الإصلاحُ التلقائيّ للأخطاء لا يُحسب من رصيدك، والبناءُ الذي يفشل لا يُخصم.</p>
      <div className="cr-acts">
        {onTopup && <button type="button" className="cr-btn" onClick={onTopup}>اشحن 5 تعديلات · 7₪</button>}
        {onUpgrade && <button type="button" className="cr-btn pri" onClick={onUpgrade}>{c.pro ? 'باقة Pro جديدة · 25₪' : 'ترقية إلى Pro · 25₪'}</button>}
      </div>
    </div>
  );
}

/* تنبيهٌ لطيفٌ فوق بار الطلب.
   scope='edit' داخل مشروع: يظهر حين يصير الرصيد أحمر (≤4 على باقة 16) أو ينفد.
   scope='project' في الصفحة الرئيسيّة: حين يتبقّى مشروعٌ واحد أو لا شيء. */
export function CreditAlert({ credits: c, scope, onTopup, onUpgrade, onDismiss }) {
  if (!c) return null;
  let tone, title, text, act, fn, act2, fn2;
  if (!c.pro) {
    if (!freeSpent(c)) return null;
    tone = 'mid'; title = 'أكملتَ تجربتك المجّانيّة';
    text = 'تطبيقك يبقى منشوراً. لتكمل: Pro بـ25₪ دفعةً واحدة (5 مشاريع و16 تعديلاً)، أو 5 تعديلات بـ7₪.';
    act = 'اختر Pro'; fn = onUpgrade; act2 = 'اشحن تعديلات'; fn2 = onTopup;
  } else if (scope === 'edit') {
    if (c.tone !== 'low') return null;
    tone = c.eL === 0 ? 'out' : 'low';
    title = c.eL === 0 ? 'نفد رصيد التعديلات' : `تبقّى ${editsTxt(c.eL)} في رصيدك`;
    text = c.eL === 0 ? 'اشحن رصيدك لتكمل التعديل على مشاريعك — 5 تعديلات بـ7₪.' : 'الرصيدُ مشتركٌ لكلّ مشاريعك. اشحن 5 تعديلات بـ7₪ متى احتجت.';
    act = 'اشحن الآن'; fn = onTopup;
  } else {
    if (c.pL > 1) return null;
    tone = c.pL === 0 ? 'out' : 'mid';
    title = c.pL === 0 ? 'استخدمتَ كلَّ مشاريعك' : 'تبقّى لك مشروعٌ جديدٌ واحد';
    text = c.pL === 0
      ? (c.pro ? 'باقة Pro جديدة تضيف 5 مشاريع و16 تعديلاً — بـ25₪.' : 'ترقَّ إلى Pro: 5 مشاريع و16 تعديلاً بـ25₪، دفعةً واحدة بلا اشتراك.')
      : 'ما زال بإمكانك تعديلُ مشاريعك الحاليّة من رصيد التعديلات.';
    act = c.pro ? 'باقة جديدة' : 'ترقية إلى Pro'; fn = onUpgrade;
  }
  return (
    <div className={`cr-alert t-${tone}`} role="status">
      <span className="cr-alert-ic">{IcoWarn}</span>
      <span className="cr-alert-txt"><b>{title}</b><small>{text}</small></span>
      {fn && <button type="button" className="cr-alert-btn" onClick={fn}>{act}</button>}
      {fn2 && <button type="button" className="cr-alert-btn alt" onClick={fn2}>{act2}</button>}
      {onDismiss && tone !== 'out' && <button type="button" className="cr-alert-x" onClick={onDismiss} aria-label="إخفاء">{IcoX}</button>}
    </div>
  );
}
