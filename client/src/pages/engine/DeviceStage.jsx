import React, { useEffect, useRef, useState } from 'react';

/* منصّةُ المعاينة الديناميكيّة — التطبيقُ يُعرَض بمقاس شاشته الحقيقيّ ثمّ يُصغَّر ليلائم اللوحة.
   بدونها كان «سطح المكتب» يُرسَم بعرض اللوحة (~700px) فيظهر تخطيطُ الجوّال/اللوحيّ لا الحاسوب.
   • الحاسوب: عرضٌ افتراضيّ ≥1366 (أو عرضُ اللوحة إن كانت أوسع) وارتفاعٌ يملؤها.
   • اللوحيّ: 834×1194 بإطار.  • الجوّال: 393×852 داخل هيكل هاتفٍ بدقّة عالية.
   المقياس يُعاد حسابه مع كلّ تغيّر في حجم اللوحة (ResizeObserver) — بلا أيّ إعداد من المستخدم.
   على هاتفٍ حقيقيّ (≤820px) يملأ التطبيقُ الشاشةَ مباشرةً بلا تصغير ولا إطار. */
const DEV = {
  desktop: { w: 1366, label: 'حاسوب' },
  tablet: { w: 834, h: 1194, label: 'لوحيّ' },
  mobile: { w: 393, h: 852, label: 'جوّال' },
};
const BEZEL = 11;      // سُمكُ هيكل الهاتف
const PAD = 28;        // هامشٌ حول الإطار داخل اللوحة

export default function DeviceStage({ device, children }) {
  const ref = useRef(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [native, setNative] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width:820px)').matches);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => {
      const r = e.contentRect;
      setBox((b) => (Math.abs(b.w - r.width) < 0.5 && Math.abs(b.h - r.height) < 0.5 ? b : { w: r.width, h: r.height }));
    });
    ro.observe(el);
    const mq = window.matchMedia('(max-width:820px)');
    const onMq = () => setNative(mq.matches);
    mq.addEventListener ? mq.addEventListener('change', onMq) : mq.addListener(onMq);
    return () => { ro.disconnect(); mq.removeEventListener ? mq.removeEventListener('change', onMq) : mq.removeListener(onMq); };
  }, []);

  const { w: W, h: H } = box;
  let vw, vh, s, frame = device;
  if (native || !W || !H) { vw = W; vh = H; s = 1; frame = 'native'; }
  else if (device === 'mobile' || device === 'tablet') {
    const d = DEV[device];
    const bz = device === 'mobile' ? BEZEL : 0;
    vw = d.w; vh = d.h;
    s = Math.min(1, (W - PAD * 2) / (d.w + bz * 2), (H - PAD * 2) / (d.h + bz * 2));
    s = Math.max(0.3, s);
  } else {
    vw = Math.max(DEV.desktop.w, Math.round(W));   // لوحةٌ أوسع ⇒ مقاسٌ طبيعيّ بلا تصغير
    s = W / vw;
    vh = Math.round(H / s);
  }
  const pct = Math.round(s * 100);
  const scaled = frame !== 'native' && s < 0.999;

  return (
    <div ref={ref} className={`pv-stage dev-${frame}`}>
      {W > 0 && (
        <div className="pv-dev" style={{ width: vw * s + (frame === 'mobile' ? BEZEL * 2 * s : 0), height: vh * s + (frame === 'mobile' ? BEZEL * 2 * s : 0) }}>
          <div className={`pv-dev-inner ${frame === 'mobile' ? 'phone' : ''}`}
            style={{ width: vw + (frame === 'mobile' ? BEZEL * 2 : 0), height: vh + (frame === 'mobile' ? BEZEL * 2 : 0), transform: scaled ? `scale(${s})` : 'none' }}>
            <div className="pv-dev-screen" style={{ width: vw, height: vh }}>{children}</div>
          </div>
        </div>
      )}
      {frame !== 'native' && W > 0 && (
        <div className="pv-dev-meta" aria-hidden="true">{DEV[frame]?.label} · <bdi dir="ltr">{vw}×{vh}{scaled ? ` · ${pct}%` : ''}</bdi></div>
      )}
    </div>
  );
}
