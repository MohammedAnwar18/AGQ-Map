import React, { useEffect, useMemo, useRef, useState } from 'react';

/* مشهدٌ حيّ لكلّ قسم. لا يعمل إلّا وهو ظاهرٌ في الشاشة، ويقف عند prefers-reduced-motion. */
export const calm = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function useSeen(once = false, margin = '-12% 0px') {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el || !('IntersectionObserver' in window)) { setSeen(true); return undefined; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); if (once) io.disconnect(); } else if (!once) setSeen(false); }, { rootMargin: margin });
    io.observe(el); return () => io.disconnect();
  }, [once, margin]);
  return [ref, seen];
}
function useFrame(on, fn) {
  const f = useRef(fn); f.current = fn;
  useEffect(() => {
    if (!on || calm()) return undefined;
    let id, t0 = 0;
    const tick = (t) => { if (!t0) t0 = t; f.current((t - t0) / 1000); id = requestAnimationFrame(tick); };
    id = requestAnimationFrame(tick); return () => cancelAnimationFrame(id);
  }, [on]);
}
function useTick(on, ms) {
  const [n, setN] = useState(0);
  useEffect(() => { if (!on || calm()) return undefined; const id = setInterval(() => setN((x) => x + 1), ms); return () => clearInterval(id); }, [on, ms]);
  return n;
}

/* ── Geospatial: كنتورٌ ونطاقاتُ وصولٍ تتّسع ── */
function Geo({ on }) {
  const rings = useMemo(() => Array.from({ length: 13 }, (_, i) => {
    const r = 26 + i * 27; let d = '';
    for (let a = 0; a <= 360; a += 4) {
      const t = (a * Math.PI) / 180, w = 1 + 0.13 * Math.sin(3 * t + i * 0.42) + 0.08 * Math.cos(5 * t - i * 0.27);
      d += `${a ? 'L' : 'M'}${(330 + Math.cos(t) * r * 1.3 * w).toFixed(1)} ${(220 + Math.sin(t) * r * 0.86 * w).toFixed(1)}`;
    }
    return `${d}Z`;
  }), []);
  const pts = [[236, 178], [418, 262], [356, 118]];
  return (
    <svg viewBox="0 0 640 440" className={`sc sc-geo ${on ? 'on' : ''}`} aria-hidden="true">
      {rings.map((d, i) => <path key={i} d={d} pathLength="1" className={i % 4 === 0 ? 'ln hv' : 'ln'} style={{ '--i': i }} />)}
      {pts.map(([x, y], k) => (
        <g key={k} style={{ '--k': k, transformOrigin: `${x}px ${y}px` }}>
          <circle className="reach" cx={x} cy={y} r="78" style={{ transformOrigin: `${x}px ${y}px` }} />
          <circle className="reach in" cx={x} cy={y} r="42" style={{ transformOrigin: `${x}px ${y}px` }} />
          <circle className="pt" cx={x} cy={y} r="5" />
        </g>
      ))}
    </svg>
  );
}

/* ── Web Builder: الصفحةُ نفسها تُعاد صفُّها لكلّ نوع موقع ── */
const LAY = [
  { t: 'شخصيّ', b: { nav: [6, 6, 88, 3], h: [6, 19, 48, 12], s: [6, 35, 36, 4], img: [62, 18, 32, 52], a: [6, 48, 48, 22], b: [6, 77, 42, 15], c: [52, 77, 42, 15] } },
  { t: 'تجاريّ', b: { nav: [6, 6, 88, 3], h: [6, 16, 62, 8], s: [6, 28, 30, 3.5], img: [6, 39, 27, 38], a: [36.5, 39, 27, 38], b: [67, 39, 27, 38], c: [6, 83, 88, 9] } },
  { t: 'مؤسّساتيّ', b: { nav: [6, 6, 88, 3], img: [6, 15, 88, 34], h: [6, 55, 54, 8], s: [6, 67, 34, 3.5], a: [6, 77, 27, 15], b: [36.5, 77, 27, 15], c: [67, 77, 27, 15] } },
];
function Web({ on }) {
  const n = useTick(on, 2800) % 3;
  return (
    <div className={`sc sc-web ${on ? 'on' : ''}`} aria-hidden="true">
      <div className="sheet">
        {Object.entries(LAY[n].b).map(([k, [x, y, w, h]]) => <i key={k} className={`b-${k}`} style={{ insetInlineStart: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` }} />)}
      </div>
      <div className="cap">{LAY.map((l, i) => <span key={l.t} className={i === n ? 'on' : ''}>{l.t}</span>)}</div>
    </div>
  );
}

/* ── Business Systems: سجلٌّ تتحرّك فيه المعاملات بين مراحلها ── */
const ROWS = [['موعد', 0], ['طلب شراء', 1], ['فاتورة', 2], ['حجز قاعة', 0], ['عرض سعر', 1]];
const ST = ['جديد', 'مؤكّد', 'منجز'];
function Business({ on }) {
  const n = useTick(on, 1300);
  const order = [0, 3, 1, 4, 2];
  return (
    <div className={`sc sc-biz ${on ? 'on' : ''}`} aria-hidden="true">
      <div className="hd"><span>المعاملة</span>{ST.map((s) => <span key={s}>{s}</span>)}</div>
      {ROWS.map(([t, s], i) => {
        const k = order.indexOf(i), moves = n > k ? Math.floor((n - k - 1) / 5) + 1 : 0, at = (s + moves) % 3;
        return (
          <div className="rw" key={t}>
            <span>{t}</span>
            <div className="rail"><i className={`tok s${at}`} style={{ insetInlineStart: `${at * 33.333}%` }}>{ST[at]}</i></div>
          </div>
        );
      })}
    </div>
  );
}

/* ── Data & Analytics: محاكاةٌ حقيقيّة (نموٌّ لوجستيّ) يحرّكها المشاهد ── */
const W = 600, H = 300;
const curve = (r) => { let d = ''; for (let i = 0; i <= 60; i++) { const t = i / 3, y = 100 / (1 + 19 * Math.exp(-r * t)); d += `${i ? 'L' : 'M'}${((i / 60) * W).toFixed(1)} ${(H - (y / 100) * (H - 16)).toFixed(1)}`; } return d; };
function Analytics({ on }) {
  const [r, setR] = useState(0.42);
  const held = useRef(false);
  useFrame(on, (t) => { if (!held.current) setR(0.42 + 0.26 * Math.sin(t * 0.55)); });
  const half = Math.log(19) / r;
  return (
    <div className={`sc sc-ana ${on ? 'on' : ''}`}>
      <svg viewBox={`0 0 ${W} ${H + 8}`} role="img" aria-label="منحنى نموّ يتغيّر مع المعدّل" dir="ltr">
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2={W} y1={H - g * (H - 16)} y2={H - g * (H - 16)} className="gr" />)}
        <line x1="0" x2={W} y1={H} y2={H} className="ax" />
        {[-0.1, -0.05, 0.05, 0.1].map((k) => <path key={k} d={curve(Math.max(0.08, r + k))} className="fan" />)}
        <path d={curve(r)} className="cv" />
        {half <= 20 && <><line x1={(half / 20) * W} x2={(half / 20) * W} y1={H} y2={H - 0.5 * (H - 16)} className="mk" /><circle cx={(half / 20) * W} cy={H - 0.5 * (H - 16)} r="6" className="dot" /></>}
      </svg>
      <label className="kn">
        <span>معدّل النموّ</span>
        <input type="range" min="0.16" max="0.8" step="0.01" value={r} aria-label="معدّل النموّ" onPointerDown={() => { held.current = true; }} onKeyDown={() => { held.current = true; }} onChange={(e) => { held.current = true; setR(+e.target.value); }} />
        <output dir="ltr">{r.toFixed(2)}</output>
      </label>
      <p>يبلغ نصف السعة بعد <b>{half.toFixed(1)}</b> فترة</p>
    </div>
  );
}

/* ── AI Agents: قرارُ الوكيل — يفهم ثمّ يختار الطريق ── */
const PATHS = [
  { d: 'M580 210 H430 C350 210 340 80 250 80 H222', t: 'يجيب من معرفتك', y: 80 },
  { d: 'M580 210 H222', t: 'ينجز المهمّة', y: 210 },
  { d: 'M580 210 H430 C350 210 340 340 250 340 H222', t: 'يسلّم لموظّف', y: 340 },
];
const SAYS = ['متى تفتحون يوم السبت؟', 'احجز لي موعداً الخميس.', 'أريد تقديم شكوى.'];
function Agents({ on }) {
  const dot = useRef(null), refs = useRef([]);
  const [k, setK] = useState(0);
  const [fin, setFin] = useState(false);
  const last = useRef(-1);
  useFrame(on, (t) => {
    const cyc = 3.4, n = Math.floor(t / cyc) % 3, u = (t % cyc) / cyc, p = refs.current[n];
    if (n !== last.current) { last.current = n; setK(n); }
    const e = Math.min(1, u / 0.62), ease = e < 0.5 ? 2 * e * e : 1 - ((-2 * e + 2) ** 2) / 2;
    setFin(u > 0.58);
    if (p && dot.current) { const q = p.getPointAtLength(p.getTotalLength() * ease); dot.current.setAttribute('cx', q.x); dot.current.setAttribute('cy', q.y); }
  });
  return (
    <div className={`sc sc-agt ${on ? 'on' : ''}`} aria-hidden="true">
      <div className="say" key={k}>{SAYS[k]}</div>
      <svg viewBox="0 0 640 420">
        {PATHS.map((p, i) => <path key={i} ref={(el) => { refs.current[i] = el; }} d={p.d} className={i === k ? 'wy on' : 'wy'} />)}
        <rect x="378" y="176" width="104" height="68" rx="6" className="nd" /><text x="430" y="218" className="nt">يفهم</text>
        {PATHS.map((p, i) => <g key={p.t} className={i === k && fin ? 'end on' : 'end'}><rect x="14" y={p.y - 30} width="196" height="60" rx="6" /><text x="112" y={p.y + 8}>{p.t}</text></g>)}
        <circle ref={dot} cx="580" cy="210" r="9" className="dt" />
      </svg>
    </div>
  );
}

/* ── Education: الدائرةُ ترسم الجيب ── */
function Education({ on }) {
  const [a, setA] = useState(0.9);
  useFrame(on, (t) => setA(0.9 + t * 0.9));
  const cx = 490, cy = 200, R = 108, px = cx + R * Math.cos(a), py = cy - R * Math.sin(a), x0 = 330;
  let d = ''; for (let x = 0; x <= 310; x += 5) d += `${x ? 'L' : 'M'}${x0 - x} ${(cy - R * Math.sin(a - x / 46)).toFixed(1)}`;
  return (
    <svg viewBox="0 0 640 400" className={`sc sc-edu ${on ? 'on' : ''}`} aria-hidden="true" dir="ltr">
      <line x1="10" x2="630" y1={cy} y2={cy} className="ax" /><line x1={x0} x2={x0} y1="70" y2="330" className="ax" />
      <circle cx={cx} cy={cy} r={R} className="ci" />
      <path d={`M${cx} ${cy} L${px} ${py}`} className="ra" />
      <line x1={px} y1={py} x2={x0} y2={py} className="pr" />
      <path d={d} className="cv" />
      <circle cx={px} cy={py} r="6" className="dt" /><circle cx={x0} cy={py} r="6" className="dt" />
      <text x={x0 - 12} y="56" className="tx" textAnchor="end">sin θ = {Math.sin(a).toFixed(2)}</text>
    </svg>
  );
}

const MAP = { geo: Geo, web: Web, business: Business, analytics: Analytics, agents: Agents, education: Education };
export default function Scene({ id }) {
  const [ref, seen] = useSeen(false, '0px');
  const C = MAP[id];
  return <div className="pf-scene" ref={ref}>{C ? <C on={seen} /> : null}</div>;
}
