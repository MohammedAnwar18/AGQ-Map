/* عاملُ توضيح الصور: Real-ESRGAN (general-x4v3) داخل المتصفّح — WebGPU وإلّا المعالج.
   دخلُه صورةٌ RGBA بهامش سياقٍ P حولها، وخرجُه قطعٌ مكبّرةٌ ×4 تصل تباعاً. */
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
const IN = 256, P = 24, CORE = IN - 2 * P, X = 4;
let ort = null, session = null, ep = '', model = null;

async function load(path) {
  const m = await import(/* @vite-ignore */ ORT + path);
  const o = m.default && m.default.InferenceSession ? m.default : m;
  o.env.wasm.wasmPaths = ORT; o.env.wasm.numThreads = 1; o.env.logLevel = 'error';
  return o;
}
async function fetchModel(url) {
  const r = await fetch(url); if (!r.ok) throw new Error('model ' + r.status);
  const total = +r.headers.get('content-length') || 4866341, rd = r.body.getReader(), parts = []; let got = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; postMessage({ type: 'load', p: Math.min(1, got / total) }); }
  const out = new Uint8Array(got); let i = 0; for (const c of parts) { out.set(c, i); i += c.length; }
  return out;
}
async function open(kind) {
  ort = await load(kind === 'webgpu' ? 'ort.webgpu.min.mjs' : 'ort.wasm.min.mjs');
  const s = await ort.InferenceSession.create(model, { executionProviders: [kind], graphOptimizationLevel: 'all' });
  // تجربةٌ صغيرة: بعضُ بطاقات الشاشة تفتح الجلسةَ ثمّ تفشل عند أوّل حساب
  const d = new Float32Array(3 * IN * IN).fill(0.5), y = (await s.run({ x: new ort.Tensor('float32', d, [1, 3, IN, IN]) })).y;
  const v = y.data[((IN * X) * (IN * X) >> 1) + 7]; if (!(v > 0.2 && v < 0.8)) throw new Error('bad output');
  if (y.dispose) y.dispose();
  session = s; ep = kind;
}
async function init(url) {
  if (session) return;
  model = await fetchModel(url);
  let gpu = false; try { gpu = !!(navigator.gpu && await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })); } catch { /* */ }
  if (gpu) try { await open('webgpu'); } catch (e) { console.warn('sr: webgpu', e && e.message); session = null; }
  if (!session) await open('wasm');
  model = null;
}

/* يُلزم الناتجَ بألوان الأصل وإضاءته: الفرقُ بين الأصل والناتج المصغّر يُنعَّم ويُضاف.
   (بدونها يُخضِّر النموذجُ الألوانَ ويُسوّد الظلال — قيس: +1 إلى +2 ديسيبل أقربَ إلى الحقيقة) */
function harmonize(y, x) {
  const n = IN * IN, W = IN * X, d = new Float32Array(n), t = new Float32Array(n), R = 2;
  const box = (a, b, step, stride) => { for (let l = 0; l < IN; l++) { const o = l * stride; for (let i = 0; i < IN; i++) { let s = 0; for (let k = -R; k <= R; k++) s += a[o + Math.min(IN - 1, Math.max(0, i + k)) * step]; b[o + i * step] = s / (2 * R + 1); } } };
  for (let c = 0; c < 3; c++) {
    const yo = c * W * W, xo = c * n;
    for (let j = 0; j < IN; j++) for (let i = 0; i < IN; i++) {
      let s = 0; for (let b = 0; b < X; b++) { const r = yo + (j * X + b) * W + i * X; s += y[r] + y[r + 1] + y[r + 2] + y[r + 3]; }
      d[j * IN + i] = x[xo + j * IN + i] - s / 16;
    }
    box(d, t, 1, IN); box(t, d, IN, 1); box(d, t, 1, IN); box(t, d, IN, 1);
    for (let j = P * X; j < (P + CORE) * X; j++) {
      const fy = (j + 0.5) / X - 0.5, y0 = fy | 0, wy = fy - y0, a = y0 * IN, b = a + IN;
      for (let i = P * X; i < (P + CORE) * X; i++) {
        const fx = (i + 0.5) / X - 0.5, x0 = fx | 0, wx = fx - x0;
        y[yo + j * W + i] += (d[a + x0] * (1 - wx) + d[a + x0 + 1] * wx) * (1 - wy) + (d[b + x0] * (1 - wx) + d[b + x0 + 1] * wx) * wy;
      }
    }
  }
}

async function run({ id, rgba, w, h }) {
  // w,h بلا الهامش؛ الصورةُ نفسُها (w+2P)×(h+2P)
  const fw = w + 2 * P, fh = h + 2 * P, cols = Math.ceil(w / CORE), rows = Math.ceil(h / CORE), n = IN * IN, W = IN * X;
  const order = []; for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) order.push([c, r, Math.hypot(c - (cols - 1) / 2, r - (rows - 1) / 2)]);
  order.sort((a, b) => a[2] - b[2]);                         // من الوسط إلى الأطراف
  const x = new Float32Array(3 * n); let k = 0;
  for (const [c, r] of order) {
    for (let j = 0; j < IN; j++) { const sy = Math.min(fh - 1, r * CORE + j); for (let i = 0; i < IN; i++) { const s = (sy * fw + Math.min(fw - 1, c * CORE + i)) * 4, o = j * IN + i; x[o] = rgba[s] / 255; x[n + o] = rgba[s + 1] / 255; x[2 * n + o] = rgba[s + 2] / 255; } }
    const out = (await session.run({ x: new ort.Tensor('float32', x, [1, 3, IN, IN]) })).y, y = out.data;
    harmonize(y, x);
    const cw = Math.min(CORE, w - c * CORE) * X, ch = Math.min(CORE, h - r * CORE) * X, px = new Uint8ClampedArray(cw * ch * 4);
    for (let j = 0; j < ch; j++) { let s = (j + P * X) * W + P * X, o = j * cw * 4; for (let i = 0; i < cw; i++, s++, o += 4) { px[o] = y[s] * 255; px[o + 1] = y[W * W + s] * 255; px[o + 2] = y[2 * W * W + s] * 255; px[o + 3] = 255; } }
    if (out.dispose) out.dispose();
    postMessage({ type: 'chunk', id, x: c * CORE * X, y: r * CORE * X, w: cw, h: ch, px: px.buffer, p: ++k / order.length }, [px.buffer]);
  }
  postMessage({ type: 'done', id });
}

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') { await init(m.url); postMessage({ type: 'ready', ep }); }
    else if (m.type === 'run') await run({ ...m, rgba: new Uint8ClampedArray(m.rgba) });
  } catch (err) { postMessage({ type: 'error', id: m.id, stage: m.type, message: String((err && err.message) || err).slice(0, 200) }); }
};
