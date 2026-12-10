/* ضبطُ الصورة المعاد بناؤها على الأصل — حسابٌ خالصٌ بلا DOM.
   ① align  : حقلُ إزاحةٍ محلّيّ يسحب كلّ بقعةٍ إلى مكانها في الأصل (لا تموّج ولا انزياح)
   ② anchor : كلُّ ما يُرى بدقّة الأصل (لونٌ وضوءٌ وشكل) يعود إلى الأصل، ولا يبقى من الجديدة
              إلّا الدقّةُ الأدقّ من بكسله؛ وما له بنيةٌ لا أثرَ لها في الأصل يُخفَّت.
   الصورُ RGBA مربّعة: src ضلعُها n، big ضلعُها N. */
export function boxBlur(a, n, r) {
  const t = new Float32Array(a.length), o = new Float32Array(a.length), w = 2 * r + 1;
  for (const [src, dst, st, ln] of [[a, t, 1, n], [t, o, n, 1]]) for (let l = 0; l < n; l++) {
    const b = l * ln, at = (i) => src[b + Math.min(n - 1, Math.max(0, i)) * st];
    let s = 0; for (let k = -r; k <= r; k++) s += at(k);
    for (let i = 0; i < n; i++) { dst[b + i * st] = s / w; s += at(i + r + 1) - at(i - r); }
  }
  return o;
}
const lumOf = (d) => { const o = new Float32Array(d.length / 4); for (let i = 0, k = 0; i < o.length; i++, k += 4) o[i] = 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2]; return o; };
const bil = (m, n, x, y) => { x = Math.min(n - 1.001, Math.max(0, x)); y = Math.min(n - 1.001, Math.max(0, y)); const a = x | 0, b = y | 0, u = x - a, v = y - b, p = b * n + a; return (m[p] * (1 - u) + m[p + 1] * u) * (1 - v) + (m[p + n] * (1 - u) + m[p + n + 1] * u) * v; };
/* تصغيرٌ بمتوسّط المساحة ⇒ RGBA أعشاريّة */
export function shrink(d, N, n) {
  const pass = (src, w, h, horiz) => {          // يقلّص البعدَ w→n
    const out = new Float32Array((horiz ? n * h : w * n) * 4), L = horiz ? w : h, R = L / n, M = horiz ? h : w;
    for (let i = 0; i < n; i++) {
      const a = i * R, b = a + R, p0 = Math.floor(a), p1 = Math.min(L - 1, Math.ceil(b) - 1);
      for (let p = p0; p <= p1; p++) {
        const k = (Math.min(b, p + 1) - Math.max(a, p)) / R;
        for (let m = 0; m < M; m++) { const s = (horiz ? m * w + p : p * w + m) * 4, t = (horiz ? m * n + i : i * w + m) * 4; out[t] += src[s] * k; out[t + 1] += src[s + 1] * k; out[t + 2] += src[s + 2] * k; out[t + 3] += src[s + 3] * k; }
      }
    }
    return out;
  };
  return pass(pass(d, N, N, true), n, N, false);
}
function gradNorm(y, n) { // تدرّجان مُسوَّيان محلّيّاً ⇒ لا يتأثّران باختلاف الإضاءة
  const gx = new Float32Array(n * n), gy = new Float32Array(n * n), m = new Float32Array(n * n);
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const p = j * n + i; gx[p] = y[p + 1] - y[p - 1]; gy[p] = y[p + n] - y[p - n]; m[p] = Math.hypot(gx[p], gy[p]); }
  const a = boxBlur(m, n, 6); for (let p = 0; p < m.length; p++) { const k = 1 / (a[p] + 4); gx[p] *= k; gy[p] *= k; }
  return [gx, gy];
}
/* إزاحةُ كلّ بقعة: البكسلُ p في الأصل يقابله p+(dx,dy) في الجديدة */
export function flow(srcY, genY, n, { R = 6, rad = 10, step = 10 } = {}) {
  const [ax, ay] = gradNorm(srcY, n), [bx, by] = gradNorm(genY, n), side = 2 * R + 1, c = Math.ceil(n / step) + 1;
  const dx = new Float32Array(c * c), dy = new Float32Array(c * c), w = new Float32Array(c * c), sc = new Float32Array(side * side);
  for (let gj = 0; gj < c; gj++) for (let gi = 0; gi < c; gi++) {
    const cx = Math.min(n - 1, gi * step), cy = Math.min(n - 1, gj * step); let best = -9, bi = 0;
    for (let k = 0; k < sc.length; k++) {
      const ox = (k % side) - R, oy = ((k / side) | 0) - R; let ab = 0, aa = 1e-3, bb = 1e-3;
      for (let j = -rad; j <= rad; j++) { const y = cy + j, yb = y + oy; if (y < 1 || y >= n - 1 || yb < 1 || yb >= n - 1) continue; for (let i = -rad; i <= rad; i++) { const x = cx + i, xb = x + ox; if (x < 1 || x >= n - 1 || xb < 1 || xb >= n - 1) continue; const p = y * n + x, q = yb * n + xb; ab += ax[p] * bx[q] + ay[p] * by[q]; aa += ax[p] * ax[p] + ay[p] * ay[p]; bb += bx[q] * bx[q] + by[q] * by[q]; } }
      sc[k] = ab / Math.sqrt(aa * bb) - 0.006 * Math.hypot(ox, oy); if (sc[k] > best) { best = sc[k]; bi = k; }
    }
    const i = bi % side, j = (bi / side) | 0, sub = (l, m, r) => { const d = l - 2 * m + r; return d < -1e-6 ? Math.max(-0.5, Math.min(0.5, 0.5 * (l - r) / d)) : 0; }, g = gj * c + gi;
    const edge = i === 0 || j === 0 || i === side - 1 || j === side - 1;
    dx[g] = i - R + (edge ? 0 : sub(sc[bi - 1], sc[bi], sc[bi + 1])); dy[g] = j - R + (edge ? 0 : sub(sc[bi - side], sc[bi], sc[bi + side]));
    w[g] = edge ? 0.001 : Math.max(0.001, best - 0.2) ** 2;
  }
  // تنعيمٌ موزونٌ بالثقة: البقعُ الواضحةُ تقود جاراتِها الخالية
  const bl = (a) => boxBlur(boxBlur(a, c, 1), c, 1), W = bl(w), sm = (d) => { const o = bl(d.map((v, i) => v * w[i])); return o.map((v, i) => v / W[i]); };
  return { c, step, dx: sm(dx), dy: sm(dy) };
}
export function warp(big, N, n, f) {
  const out = new Uint8ClampedArray(big.length), S = N / n;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = (i + 0.5) / S / f.step, v = (j + 0.5) / S / f.step, x = Math.min(N - 1.001, Math.max(0, i + bil(f.dx, f.c, u, v) * S)), y = Math.min(N - 1.001, Math.max(0, j + bil(f.dy, f.c, u, v) * S)), a = x | 0, b = y | 0, p = x - a, q = y - b, s = (b * N + a) * 4, t = (j * N + i) * 4;
    for (let k = 0; k < 3; k++) out[t + k] = (big[s + k] * (1 - p) + big[s + 4 + k] * p) * (1 - q) + (big[s + N * 4 + k] * (1 - p) + big[s + N * 4 + 4 + k] * p) * q + 0.5;
    out[t + 3] = 255;
  }
  return out;
}
/* مطابقةُ الحدود: متوسّطُ ارتباط التدرّجات موضعيّاً (1 = متطابق) */
export function agreement(srcY, genY, n) {
  const [ax, ay] = gradNorm(srcY, n), [bx, by] = gradNorm(genY, n); let ab = 0, aa = 1e-6, bb = 1e-6;
  for (let p = 0; p < ax.length; p++) { ab += ax[p] * bx[p] + ay[p] * by[p]; aa += ax[p] ** 2 + ay[p] ** 2; bb += bx[p] ** 2 + by[p] ** 2; }
  return ab / Math.sqrt(aa * bb);
}
/* src,big: Uint8 RGBA ⇒ {data, before, after} */
export function makeFaithful(src, n, big, N, { luma = 1, chroma = 1, r = 0, gate = true } = {}) {
  const sy = lumOf(src), g0 = lumOf(shrink(big, N, n)), before = agreement(sy, g0, n);
  let d = warp(big, N, n, flow(sy, g0, n));
  let sm = shrink(d, N, n); d = warp(d, N, n, flow(sy, lumOf(sm), n, { R: 2, rad: 7, step: 8 })); sm = shrink(d, N, n);
  const gy = lumOf(sm), n2 = n * n, after = agreement(sy, gy, n);
  // ما يُرى بدقّة الأصل يعود إلى الأصل
  const dY = new Float32Array(n2), dB = new Float32Array(n2), dR = new Float32Array(n2), wt = new Float32Array(n2);
  for (let i = 0, k = 0; i < n2; i++, k += 4) { const R = src[k] - sm[k], G = src[k + 1] - sm[k + 1], B = src[k + 2] - sm[k + 2]; dY[i] = (0.299 * R + 0.587 * G + 0.114 * B) * luma; dB[i] = (-0.1687 * R - 0.3313 * G + 0.5 * B) * chroma; dR[i] = (0.5 * R - 0.4187 * G - 0.0813 * B) * chroma; }
  const bY = boxBlur(dY, n, r), bB = boxBlur(boxBlur(dB, n, 2), n, 1), bR = boxBlur(boxBlur(dR, n, 2), n, 1);
  // بنيةٌ لا أثرَ لها في الأصل ⇒ تُخفَّت
  const sq = (a) => a.map((v) => v * v), sd = (a) => { const m = boxBlur(a, n, 2), q = boxBlur(sq(a), n, 2); return q.map((v, i) => Math.sqrt(Math.max(0, v - m[i] * m[i]))); }, vs = sd(sy), vg = sd(gy);
  for (let i = 0; i < n2; i++) wt[i] = gate ? Math.min(1, (1.3 * vs[i] + 5) / (vg[i] + 0.1)) : 1;
  const w2 = boxBlur(wt, n, 1), ch = [0, 1, 2].map((k) => { const o = new Float32Array(n2); for (let i = 0; i < n2; i++) o[i] = sm[i * 4 + k]; return o; }), S = N / n;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i + 0.5) / S - 0.5, y = (j + 0.5) / S - 0.5, w = bil(w2, n, x, y), Y = bil(bY, n, x, y), B = bil(bB, n, x, y), R = bil(bR, n, x, y), t = (j * N + i) * 4, add = [Y + 1.402 * R, Y - 0.34414 * B - 0.71414 * R, Y + 1.772 * B];
    for (let k = 0; k < 3; k++) { const l = bil(ch[k], n, x, y); d[t + k] = l + (d[t + k] - l) * w + add[k]; }
  }
  return { data: d, before, after };
}
