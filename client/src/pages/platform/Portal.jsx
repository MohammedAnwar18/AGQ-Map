import React, { useEffect, useMemo, useState } from 'react';

/* ── Geospatial: مثالٌ حيّ لبوّابةٍ مكانيّة كما يبنيها المحرّك ──
   مخطَّطٌ توضيحيّ مولَّد (أحواضٌ وقطعٌ وشوارع ومبانٍ)، وليس بياناتِ مكانٍ بعينه. */

const USES = [
  { id: 'res', t: 'سكنيّ', c: '#39424E' },
  { id: 'com', t: 'تجاريّ', c: '#8A4A1E' },
  { id: 'pub', t: 'مرافق عامّة', c: '#3F5F7A' },
  { id: 'grn', t: 'حدائق', c: '#33583F' },
];
const rnd = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
// تشويهٌ ناعم يحوّل الشبكة إلى نسيجٍ عمرانيّ طبيعيّ
const warp = (x, y) => {
  const a = -0.2, u = x + 20 * Math.sin(y / 120) + 8 * Math.sin(x / 70 + y / 130), v = y + 22 * Math.sin(x / 150) + 7 * Math.cos(y / 70);
  const cx = u - 300, cy = v - 250;
  return [300 + 1.14 * (cx * Math.cos(a) - cy * Math.sin(a)), 250 + 1.14 * (cx * Math.sin(a) + cy * Math.cos(a))];
};
const poly = (pts) => `M${pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
const quad = (x0, y0, x1, y1) => [[x0, y0], [(x0 + x1) / 2, y0], [x1, y0], [x1, (y0 + y1) / 2], [x1, y1], [(x0 + x1) / 2, y1], [x0, y1], [x0, (y0 + y1) / 2]].map(([x, y]) => warp(x, y));
const area = (p) => Math.abs(p.reduce((s, [x, y], i) => { const [x2, y2] = p[(i + 1) % p.length]; return s + x * y2 - x2 * y; }, 0) / 2);

function buildTown() {
  const X = [-130, -20, 96, 206, 320, 430, 548, 660, 760], Y = [-120, -14, 86, 178, 282, 380, 478, 590, 690];
  const parcels = [], blds = []; let no = 100;
  for (let i = 0; i < X.length - 1; i++) for (let j = 0; j < Y.length - 1; j++) {
    const s = i * 13 + j * 7, g = i === 4 || j === 3 ? 9 : 5;           // شارعٌ رئيسيّ أعرض
    const x0 = X[i] + g, x1 = X[i + 1] - 5, y0 = Y[j] + 5, y1 = Y[j + 1] - 5;
    const park = (i === 2 && j === 4) || (i === 6 && j === 2), civic = (i === 4 && j === 3) || (i === 1 && j === 2);
    const nx = park || civic ? 1 : rnd(s) > 0.45 ? 3 : 2, ny = park ? 1 : 2;
    for (let a = 0; a < nx; a++) for (let b = 0; b < ny; b++) {
      const w = (x1 - x0) / nx, h = (y1 - y0) / ny, k = s * 31 + a * 5 + b * 3 + 1;
      const px = x0 + a * w, py = y0 + b * h;
      const use = park ? 3 : civic ? 2 : (Math.abs(i - 4) < 1 || (j === 3 && i > 2)) && rnd(k) > 0.25 ? 1 : rnd(k) > 0.93 ? 2 : 0;
      const p = quad(px, py, px + w, py + h);
      no += 1;
      parcels.push({ no, use, d: poly(p), m2: Math.round(area(p) * 0.36), c: warp(px + w / 2, py + h / 2) });
      if (!park && rnd(k + 9) > 0.16) {
        const m = 0.18 + rnd(k + 2) * 0.1;
        blds.push(poly(quad(px + w * m, py + h * m, px + w * (1 - m), py + h * (0.62 + rnd(k + 4) * 0.2))));
      }
    }
  }
  const tot = [0, 0, 0, 0]; parcels.forEach((p) => { tot[p.use] += p.m2; });
  const sum = tot.reduce((a, b) => a + b, 0);
  const near = (x, y, use) => parcels.filter((p) => p.use === use).sort((a, b) => Math.hypot(a.c[0] - x, a.c[1] - y) - Math.hypot(b.c[0] - x, b.c[1] - y))[0];
  return { parcels, blds: blds.join(''), share: tot.map((t) => Math.round((t / sum) * 100)), stops: [near(330, 170, 1), near(170, 220, 0), near(360, 300, 2), near(210, 330, 3)] };
}

const calm = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function Portal({ on }) {
  const town = useMemo(buildTown, []);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on || calm()) return undefined;
    const id = setInterval(() => setN((x) => x + 1), 3200);
    return () => clearInterval(id);
  }, [on]);
  const p = town.stops[n % town.stops.length], use = USES[p.use];
  return (
    <div className={`sc sc-portal ${on ? 'on' : ''}`} aria-hidden="true">
      <div className="win">
        <div className="hd"><b>بوّابة الأراضي</b><span className="q">ابحث برقم القطعة</span><em>طباعة</em></div>
        <div className="bd">
          <aside>
            <h4>استعمال الأرض</h4>
            <ul>
              {USES.map((u, i) => (
                <li key={u.id} className={p.use === i ? 'hit' : ''}><i style={{ background: u.c }} /><span>{u.t}</span><b dir="ltr">{town.share[i]}%</b></li>
              ))}
            </ul>
            <div className="bar">{USES.map((u, i) => <i key={u.id} style={{ background: u.c, flexGrow: town.share[i] }} />)}</div>
            <div className="card" key={p.no}>
              <h4>القطعة <b>{p.no}</b></h4>
              <p><span>المساحة</span><b>{p.m2.toLocaleString('en-US')} م²</b></p>
              <p><span>الاستعمال</span><b>{use.t}</b></p>
            </div>
          </aside>
          <div className="map">
            <svg viewBox="40 20 520 460" preserveAspectRatio="xMidYMid slice">
              {town.parcels.map((q) => <path key={q.no} d={q.d} fill={USES[q.use].c} className={`pc u${q.use}`} />)}
              <path d={town.blds} className="bl" />
              <g key={p.no}>
                <path d={p.d} className="sel" />
                <circle cx={p.c[0]} cy={p.c[1]} r="9" className="ping" style={{ transformOrigin: `${p.c[0]}px ${p.c[1]}px` }} />
                <circle cx={p.c[0]} cy={p.c[1]} r="4.5" className="dot" />
              </g>
            </svg>
            <div className="zm"><i>+</i><i>−</i></div>
            <div className="sb" dir="ltr"><u /><span>100 m</span></div>
          </div>
        </div>
      </div>
    </div>
  );
}
