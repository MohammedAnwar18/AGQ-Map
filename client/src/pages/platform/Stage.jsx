import React, { useEffect, useState } from 'react';
import { calm, useSeen } from './Scenes';

/* مسرحُ الوكيل: تطبيقٌ واحد يُبنى أمام الزائر عبر الكلمات الخمس. */
export const STEPS = [
  { ar: 'تخيّل', en: 'Imagine' }, { ar: 'ابنِ', en: 'Build' }, { ar: 'اختبر', en: 'Test' }, { ar: 'انشر', en: 'Deploy' }, { ar: 'بِع', en: 'Sell' },
];
export const STEP_MS = 5400;
const ASK = 'نظام حجوزات لعيادة: يختار المريض الطبيب والوقت، ويؤكّد الموظّف الموعد.';
const LOG = [
  [['يفهم', 'مريضٌ يحجز، وموظّفٌ يؤكّد'], ['يسأل', 'متى يُلغى الموعد غير المؤكّد؟'], ['جوابك', 'بعد ساعتين']],
  [['يخطّط', 'الأطبّاء، المواعيد، المرضى'], ['يصمّم', 'تقويمٌ أسبوعيّ وصفحة حجز'], ['يكتب', 'الحسابات والصلاحيّات']],
  [['يفتح', 'التطبيق كما يراه المستخدم'], ['يكتشف', 'موعدان في الوقت نفسه', 'bad'], ['يصلح', 'منعَ التعارض وأعاد الفحص', 'ok']],
  [['يحفظ', 'نسخةً يمكن الرجوع إليها'], ['ينشر', 'clinic.palnovaa.com', 'ltr'], ['يتأكّد', 'الحاسوب والجوّال']],
  [['يربط', 'دوميناً باسم العيادة'], ['يستقبل', 'مواعيد المرضى'], ['يدير', 'صاحبُ العيادة من لوحته']],
];
const NAV = ['المواعيد', 'المرضى', 'الأطبّاء', 'التقارير'];
const DAYS = ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء'];
const BASE = new Set([1, 8, 12, 19]);
const SOLD = [3, 5, 10, 14, 16, 22, 0, 24];

export default function Stage({ step }) {
  const [typed, setTyped] = useState(calm() ? ASK.length : 0);
  const [ref, seen] = useSeen(false, '0px');
  useEffect(() => {
    if (step !== 0 || calm()) { setTyped(ASK.length); return undefined; }
    if (!seen) return undefined;
    setTyped(0); let n = 0;
    const id = setInterval(() => { n += 1; setTyped(n); if (n >= ASK.length) clearInterval(id); }, 34);
    return () => clearInterval(id);
  }, [step, seen]);
  return (
    <div className={`st s${step} ${seen ? 'on' : ''}`} ref={ref} aria-hidden="true">
      <div className="st-log">
        <p className="st-ask">{ASK.slice(0, typed)}{step === 0 && <i />}</p>
        <div className="st-lines" key={step}>
          {LOG[step].map(([v, t, c], i) => <div key={v} className={c || ''} style={{ '--i': i }}><b>{v}</b><span dir={c === 'ltr' ? 'ltr' : undefined}>{t}</span></div>)}
        </div>
      </div>
      <div className="st-view">
        <div className="ap">
          <div className="ap-url" dir="ltr"><span className="u1">clinic.palnovaa.com</span><span className="u2">www.clinic.ps</span></div>
          <div className="ap-side">{NAV.map((x, i) => <span key={x} style={{ '--i': i }} className={i ? '' : 'on'}>{x}</span>)}</div>
          <div className="ap-main">
            <div className="ap-hd"><b>مواعيد الأسبوع</b><em>حجز موعد</em></div>
            <div className="ap-days">{DAYS.map((x, i) => <span key={x} style={{ '--i': i }}>{x}</span>)}</div>
            <div className="ap-grid">
              {Array.from({ length: 25 }, (_, i) => {
                const s = SOLD.indexOf(i);
                return <i key={i} style={{ '--i': (i % 5) + Math.floor(i / 5), '--s': s }} className={`${BASE.has(i) ? 'b' : ''} ${s >= 0 ? 'sold' : ''} ${i === 12 ? 'clash' : ''}`} />;
              })}
            </div>
          </div>
          <div className="ap-scan" />
        </div>
        <div className="ph"><b>حجز موعد</b>{[0, 1, 2, 3].map((i) => <i key={i} />)}<em>تأكيد</em></div>
      </div>
    </div>
  );
}
