import React, { useEffect, useRef } from 'react';

/* ============================================================================
   CommunityGlobe — كرةٌ أرضيّةٌ نقطيّةٌ تدور، وبين عُقَدها أقواسٌ تتوهّج:
   صورةُ «شبكةٍ من الناس» بلا مكتبةٍ ولا بيانات — Canvas فقط.

   - النقاطُ على شبكة فيبوناتشي (توزيعٌ متساوٍ على الكرة)، والوجهُ الخلفيّ باهت.
   - الأقواسُ دوائرُ عظمى مرفوعةٌ عن السطح، تُرسم تدريجيّاً ثمّ تخبو.
   - يتوقّف الرسمُ حين تخرج الكرةُ من الشاشة، ويحترم «تقليل الحركة».
   ============================================================================ */
const ACCENT = [224, 149, 79];     // #E0954F
const CREAM = [255, 236, 210];

export default function CommunityGlobe({ size = 420, className = '' }) {
    const ref = useRef(null);

    useEffect(() => {
        const cv = ref.current;
        if (!cv) return undefined;
        const ctx = cv.getContext('2d');
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        let W = 0, R = 0;
        const fit = () => {
            W = cv.clientWidth || size;
            cv.width = W * dpr; cv.height = W * dpr;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            R = W * 0.4;
        };
        fit();

        // نقاطُ السطح
        const N = 900, pts = [];
        const ga = Math.PI * (3 - Math.sqrt(5));
        for (let i = 0; i < N; i++) {
            const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), t = ga * i;
            pts.push([Math.cos(t) * r, y, Math.sin(t) * r]);
        }
        // العُقَد: مستخدمون على الكرة
        const nodes = Array.from({ length: 16 }, (_, i) => pts[(i * 337 + 91) % N]);
        const arcs = [];
        const spawn = (now) => {
            const a = nodes[Math.floor(Math.random() * nodes.length)];
            let b = a; while (b === a) b = nodes[Math.floor(Math.random() * nodes.length)];
            arcs.push({ a, b, t0: now, dur: 2600 + Math.random() * 1400 });
        };

        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const tilt = -0.38, ct = Math.cos(tilt), st = Math.sin(tilt);
        let rot = 0.6, raf = 0, last = 0, visible = true, nextSpawn = 0;

        const proj = (p) => {
            const cr = Math.cos(rot), sr = Math.sin(rot);
            let x = p[0] * cr + p[2] * sr, z = -p[0] * sr + p[2] * cr, y = p[1];
            const y2 = y * ct - z * st; z = y * st + z * ct;
            return [W / 2 + x * R, W / 2 - y2 * R, z];
        };
        const slerp = (a, b, t) => {
            const d = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
            if (d < 1e-4) return a;
            const s = Math.sin(d), k1 = Math.sin((1 - t) * d) / s, k2 = Math.sin(t * d) / s;
            const lift = 1 + Math.sin(Math.PI * t) * 0.22 * d;
            return [(a[0] * k1 + b[0] * k2) * lift, (a[1] * k1 + b[1] * k2) * lift, (a[2] * k1 + b[2] * k2) * lift];
        };
        const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

        const draw = (now) => {
            ctx.clearRect(0, 0, W, W);
            // هالةٌ وجسمُ الكرة
            const halo = ctx.createRadialGradient(W / 2, W / 2, R * 0.9, W / 2, W / 2, R * 1.35);
            halo.addColorStop(0, rgba(ACCENT, 0.22)); halo.addColorStop(1, rgba(ACCENT, 0));
            ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(W / 2, W / 2, R * 1.35, 0, Math.PI * 2); ctx.fill();
            const body = ctx.createRadialGradient(W / 2 - R * 0.35, W / 2 - R * 0.4, R * 0.1, W / 2, W / 2, R);
            body.addColorStop(0, 'rgba(60,32,14,0.95)'); body.addColorStop(0.7, 'rgba(20,12,8,0.96)'); body.addColorStop(1, 'rgba(8,6,5,0.98)');
            ctx.fillStyle = body; ctx.beginPath(); ctx.arc(W / 2, W / 2, R, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = rgba(ACCENT, 0.35); ctx.lineWidth = 1; ctx.stroke();

            // النقاط
            for (const p of pts) {
                const [x, y, z] = proj(p);
                if (z < -0.15) continue;
                const a = z > 0 ? 0.25 + z * 0.6 : 0.08;
                ctx.fillStyle = rgba(z > 0.55 ? CREAM : ACCENT, a);
                ctx.fillRect(x - 0.8, y - 0.8, 1.6, 1.6);
            }
            // الأقواس
            for (let i = arcs.length - 1; i >= 0; i--) {
                const arc = arcs[i], k = (now - arc.t0) / arc.dur;
                if (k >= 1) { arcs.splice(i, 1); continue; }
                const head = Math.min(1, k * 1.6), fade = k > 0.62 ? 1 - (k - 0.62) / 0.38 : 1;
                ctx.beginPath();
                let started = false;
                for (let s = 0; s <= 40; s++) {
                    const t = (s / 40) * head;
                    const [x, y, z] = proj(slerp(arc.a, arc.b, t));
                    if (z < -0.05) { started = false; continue; }
                    if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
                }
                ctx.strokeStyle = rgba(ACCENT, 0.85 * fade); ctx.lineWidth = 1.4; ctx.stroke();
                if (head < 1) {
                    const [x, y, z] = proj(slerp(arc.a, arc.b, head));
                    if (z > -0.05) { ctx.fillStyle = rgba(CREAM, fade); ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill(); }
                }
            }
            // العُقَد
            for (const n of nodes) {
                const [x, y, z] = proj(n);
                if (z < 0) continue;
                const pulse = 0.5 + 0.5 * Math.sin(now / 600 + n[0] * 9);
                ctx.fillStyle = rgba(ACCENT, 0.18 * (0.4 + pulse) * (0.4 + z));
                ctx.beginPath(); ctx.arc(x, y, 6 + pulse * 3, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = rgba(CREAM, 0.6 + 0.4 * z);
                ctx.beginPath(); ctx.arc(x, y, 2.4, 0, Math.PI * 2); ctx.fill();
            }
            // لمعةُ الحافّة
            const rim = ctx.createRadialGradient(W / 2, W / 2, R * 0.82, W / 2, W / 2, R);
            rim.addColorStop(0, 'rgba(0,0,0,0)'); rim.addColorStop(1, rgba(ACCENT, 0.16));
            ctx.fillStyle = rim; ctx.beginPath(); ctx.arc(W / 2, W / 2, R, 0, Math.PI * 2); ctx.fill();
        };

        const loop = (now) => {
            raf = requestAnimationFrame(loop);
            if (!visible) return;
            const dt = last ? Math.min(64, now - last) : 16; last = now;
            rot += dt * 0.00012;
            if (now > nextSpawn && arcs.length < 7) { spawn(now); nextSpawn = now + 380 + Math.random() * 520; }
            draw(now);
        };
        if (reduce) { for (let i = 0; i < 5; i++) spawn(-1000 * i); draw(1200); }
        else raf = requestAnimationFrame(loop);

        const io = typeof IntersectionObserver !== 'undefined'
            ? new IntersectionObserver(([e]) => { visible = e.isIntersecting; last = 0; }, { threshold: 0 }) : null;
        io?.observe(cv);
        const onResize = () => { fit(); if (reduce) draw(1200); };
        window.addEventListener('resize', onResize);
        return () => { cancelAnimationFrame(raf); io?.disconnect(); window.removeEventListener('resize', onResize); };
    }, [size]);

    return <canvas ref={ref} className={className} style={{ width: '100%', maxWidth: size, aspectRatio: '1 / 1', display: 'block' }} aria-hidden="true" />;
}
