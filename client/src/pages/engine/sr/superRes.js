/* توضيحُ منطقةٍ من الصورة الفضائيّة داخل المتصفّح وإعادتُها فوق مكانها بالضبط.
   الشبكةُ نفسُها شبكةُ البلاطات (Web Mercator) فلا إسقاطَ ولا انزياح: كلُّ بكسلٍ أصليّ يصير 4×4. */
const TILE = 256, PAD = 24, X = 4, MODEL = '/kit/models/pn-sr-x4-1.0.onnx';
/* أقصى بكسلاتِ دخل: بطاقةُ شاشة ~65 دونماً، وبلا بطاقة ~11 دونماً (الحسابُ أبطأُ عشرات المرّات) */
const MAX_PX = { webgpu: 1024 * 1024, wasm: 416 * 416 }, MAX_SIDE = 2000;

let worker = null, ready = null, ep = '', job = null, seq = 0;

function kill() { if (worker) worker.terminate(); worker = null; ready = null; }
function engine(onLoad) {
  if (ready) return ready;
  worker = new Worker(new URL('./sr.worker.js', import.meta.url), { type: 'module' });
  ready = new Promise((ok, no) => {
    const t = setTimeout(() => { kill(); no(new Error('timeout')); }, 180000);
    worker.onerror = () => { clearTimeout(t); const j = job; kill(); no(new Error('worker')); if (j) j.fail(new Error('worker')); };
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'load') return onLoad && onLoad(m.p);
      if (m.type === 'ready') { clearTimeout(t); ep = m.ep; return ok(ep); }
      if (m.type === 'error' && m.stage === 'init') { clearTimeout(t); kill(); return no(new Error(m.message)); }
      if (job && m.id === job.id) job.on(m);
    };
    worker.postMessage({ type: 'init', url: new URL(MODEL, window.location.origin).href });
  });
  return ready;
}

export class SrError extends Error { constructor(code, info) { super(code); this.code = code; this.info = info; } }

async function tile(url, signal) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { signal, mode: 'cors', cache: i ? 'reload' : 'default' });
      if (r.ok) return await createImageBitmap(await r.blob());
      if (r.status === 404) return null;
    } catch (e) { if (signal.aborted) throw e; }   // نسخةٌ مخبّأةٌ بلا ترويسة CORS تُرفض ⇒ الإعادةُ من المصدر
    await new Promise((r) => setTimeout(r, 250 * i));
  }
  return null;
}
/* فسيفساءُ بلاطاتٍ تغطّي المستطيلَ [gx,gy,w,h] ببكسلات المستوى z */
async function mosaic(tileUrl, z, gx, gy, w, h, signal, onStep) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const cx = cv.getContext('2d', { willReadFrequently: true }), list = [];
  for (let ty = Math.floor(gy / TILE); ty * TILE < gy + h; ty++) for (let tx = Math.floor(gx / TILE); tx * TILE < gx + w; tx++) list.push([tx, ty]);
  let next = 0, n = 0, miss = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < list.length) {
      const [tx, ty] = list[next++], im = await tile(tileUrl(z, tx, ty), signal);
      if (im) { cx.drawImage(im, tx * TILE - gx, ty * TILE - gy); im.close(); } else miss++;
      if (onStep) onStep(++n / list.length);
    }
  }));
  if (miss) throw new SrError('tiles');
  return cx.getImageData(0, 0, w, h);
}
/* هل في الصورة تفاصيلُ بحجم البكسل فعلاً، أم هي مكبّرةٌ من مستوىً أدنى؟ (المعايرة: أصليّة ≈0.63، مكبّرة ≈0.42) */
function sharpness({ data, width: w, height: h }) {
  const half = (g, w0, h0) => { const W = w0 >> 1, H = h0 >> 1, o = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const a = 2 * y * w0 + 2 * x; o[y * W + x] = (g[a] + g[a + 1] + g[a + w0] + g[a + w0 + 1]) / 4; } return o; };
  const band = (g, w0, h0, d) => { const W = w0 >> 1, H = h0 >> 1; let s = 0, n = 0; for (let y = 2; y < h0 - 2; y++) for (let x = 2; x < w0 - 2; x++) { const fx = (x - 0.5) / 2, fy = (y - 0.5) / 2, x0 = Math.min(W - 2, fx | 0), y0 = Math.min(H - 2, fy | 0), u = fx - x0, v = fy - y0, a = y0 * W + x0; s += Math.abs(g[y * w0 + x] - ((d[a] * (1 - u) + d[a + 1] * u) * (1 - v) + (d[a + W] * (1 - u) + d[a + W + 1] * u) * v)); n++; } return s / n; };
  const g = new Float32Array(w * h); for (let i = 0; i < g.length; i++) g[i] = (data[4 * i] + data[4 * i + 1] + data[4 * i + 2]) / 3;
  const d = half(g, w, h), d2 = half(d, w >> 1, h >> 1);
  return band(g, w, h, d) / Math.max(0.01, band(d, w >> 1, h >> 1, d2));
}

/* ring: [{lat,lng}] · tileUrl(z,x,y) · onStage({stage,p}) · onCanvas(canvas,bounds) يُستدعى قبل أوّل قطعة.
   يعيد {canvas,bounds,ep,gsd}. الأخطاء SrError: too_big{max,area} · too_small · tiles · engine · aborted */
export async function enhance({ map, ring, tileUrl, signal, onStage, onCanvas }) {
  const L = window.L, halt = () => { if (signal.aborted) throw new SrError('aborted'); };
  try {
    onStage({ stage: 'engine', p: 0 });
    try { await Promise.race([engine((p) => onStage({ stage: 'engine', p })), new Promise((_, no) => signal.addEventListener('abort', () => no(new SrError('aborted')), { once: true }))]); } catch (e) { if (e.code === 'aborted') throw e; throw new SrError('engine', e.message); }
    halt();
    const cap = MAX_PX[ep] || MAX_PX.wasm;
    const boxAt = (z) => { const ps = ring.map((c) => map.project(c, z)), xs = ps.map((p) => p.x), ys = ps.map((p) => p.y), x = Math.floor(Math.min(...xs)), y = Math.floor(Math.min(...ys)); return { z, ps, x, y, w: Math.ceil(Math.max(...xs)) - x, h: Math.ceil(Math.max(...ys)) - y }; };
    const fits = (b) => b.w * b.h <= cap && Math.max(b.w, b.h) <= MAX_SIDE;
    let b = boxAt(19);
    if (!fits(b)) throw new SrError('too_big', { times: Math.max((b.w * b.h) / cap, (Math.max(b.w, b.h) / MAX_SIDE) ** 2) });
    if (b.w < 24 || b.h < 24) throw new SrError('too_small');
    // المستوى 20 لا يُستعمل إلّا إن كانت تفاصيلُه حقيقيّة (وإلّا فهو 19 مكبّراً، والنموذجُ يُخدع به)
    const b20 = boxAt(20);
    if (fits(b20)) try {
      const s = await mosaic(tileUrl, 20, Math.floor((b20.x + b20.w / 2) / TILE) * TILE, Math.floor((b20.y + b20.h / 2) / TILE) * TILE, TILE, TILE, signal);
      if (sharpness(s) >= 0.55) b = b20;
    } catch (e) { halt(); }
    onStage({ stage: 'tiles', p: 0 });
    const step = (p) => onStage({ stage: 'tiles', p }), grab = (q) => mosaic(tileUrl, q.z, q.x - PAD, q.y - PAD, q.w + 2 * PAD, q.h + 2 * PAD, signal, step);
    let img; try { img = await grab(b); } catch (e) { halt(); if (b.z !== 20) throw e; b = boxAt(19); img = await grab(b); }
    halt();

    const cv = document.createElement('canvas'); cv.width = b.w * X; cv.height = b.h * X;
    const cx = cv.getContext('2d'), path = () => { cx.beginPath(); b.ps.forEach((p, i) => cx[i ? 'lineTo' : 'moveTo']((p.x - b.x) * X, (p.y - b.y) * X)); cx.closePath(); };
    // يبدأ بالأصل مكبّراً، فتظهر القطعُ الموضَّحة فوقه تباعاً
    const src = document.createElement('canvas'); src.width = img.width; src.height = img.height; src.getContext('2d').putImageData(img, 0, 0);
    path(); cx.clip(); cx.imageSmoothingQuality = 'high'; cx.drawImage(src, PAD, PAD, b.w, b.h, 0, 0, cv.width, cv.height);
    const bounds = L.latLngBounds(map.unproject([b.x, b.y + b.h], b.z), map.unproject([b.x + b.w, b.y], b.z));
    onCanvas(cv, bounds); onStage({ stage: 'run', p: 0 });

    await new Promise((ok, no) => {
      const id = ++seq, tmp = document.createElement('canvas');
      const fin = (f, v) => { job = null; signal.removeEventListener('abort', stop); f(v); };
      const stop = () => { kill(); fin(no, new SrError('aborted')); };   // الحسابُ لا يُقاطَع ⇒ نُنهي العاملَ ويُنشأ غيره لاحقاً
      signal.addEventListener('abort', stop, { once: true });
      job = { id, fail: (e) => fin(no, new SrError('engine', e.message)), on: (m) => {
        if (m.type === 'chunk') { tmp.width = m.w; tmp.height = m.h; tmp.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(m.px), m.w, m.h), 0, 0); cx.drawImage(tmp, m.x, m.y); onStage({ stage: 'run', p: m.p }); }
        else if (m.type === 'done') fin(ok);
        else if (m.type === 'error') { kill(); fin(no, new SrError('engine', m.message)); }
      } };
      worker.postMessage({ type: 'run', id, rgba: img.data.buffer, w: b.w, h: b.h }, [img.data.buffer]);
    });
    const lat = (bounds.getNorth() + bounds.getSouth()) / 2, gsd = (156543.034 * Math.cos((lat * Math.PI) / 180)) / 2 ** b.z;
    return { canvas: cv, bounds, ep, gsd };
  } catch (e) {
    if (signal.aborted) throw new SrError('aborted');
    throw e instanceof SrError ? e : new SrError('engine', e.message);
  }
}
export const disposeSr = kill;

/* ===== فائق: نفسُ الصورة معادٌ بناؤها بدقّةٍ أعلى على الخادم =====
   الرقعةُ 320 بكسلاً من المستوى 19 (≈80 م) ⇒ 1024. الرقعُ متداخلةٌ ٦٤ بكسلاً وتُدمج بتدرّج. */
const G = 320, OV = 64, OUT = 1024, K = OUT / G, MAX_TILES = 4;

const blur = (a, n, r) => {              // صندوقيّ منفصل مع تكرار الحافّة
  const t = new Float32Array(a.length), o = new Float32Array(a.length), w = 2 * r + 1;
  for (const [src, dst, st, ln] of [[a, t, 1, n], [t, o, n, 1]]) for (let l = 0; l < n; l++) {
    const b = l * ln, at = (i) => src[b + Math.min(n - 1, Math.max(0, i)) * st];
    let s = 0; for (let k = -r; k <= r; k++) s += at(k);
    for (let i = 0; i < n; i++) { dst[b + i * st] = s / w; s += at(i + r + 1) - at(i - r); }
  }
  return o;
};
const toYcc = (d) => { const n = d.length / 4, Y = new Float32Array(n), B = new Float32Array(n), R = new Float32Array(n); for (let i = 0, k = 0; i < n; i++, k += 4) { const r = d[k], g = d[k + 1], b = d[k + 2]; Y[i] = 0.299 * r + 0.587 * g + 0.114 * b; B[i] = -0.1687 * r - 0.3313 * g + 0.5 * b; R[i] = 0.5 * r - 0.4187 * g - 0.0813 * b; } return [Y, B, R]; };
/* يُلزم الناتجَ بألوان الأصل (85%) وإضاءته (60%) على مقياس المتر تقريباً */
function lockColors(src, big, small) {
  const a = toYcc(src.data), b = toYcc(small.data), S = [0.6, 0.85, 0.85];
  const d = a.map((ch, c) => { const x = new Float32Array(G * G); for (let i = 0; i < x.length; i++) x[i] = (ch[i] - b[c][i]) * S[c]; return blur(blur(x, G, 2), G, 2); });
  const q = big.data;
  for (let j = 0; j < OUT; j++) {
    const fy = Math.max(0, (j + 0.5) / K - 0.5), y0 = Math.min(G - 2, fy | 0), v = fy - y0;
    for (let i = 0; i < OUT; i++) {
      const fx = Math.max(0, (i + 0.5) / K - 0.5), x0 = Math.min(G - 2, fx | 0), u = fx - x0, p = y0 * G + x0;
      const at = (m) => (m[p] * (1 - u) + m[p + 1] * u) * (1 - v) + (m[p + G] * (1 - u) + m[p + G + 1] * u) * v;
      const y = at(d[0]), cb = at(d[1]), cr = at(d[2]), o = (j * OUT + i) * 4;
      q[o] += y + 1.402 * cr; q[o + 1] += y - 0.34414 * cb - 0.71414 * cr; q[o + 2] += y + 1.772 * cb;
    }
  }
}
/* مطابقةُ الحدود بين الأصل والناتج مصغّراً (1 = متطابقان). تحت ~0.45 اختلف المحتوى */
function fidelity(src, small) {
  const e = (d) => { const y = toYcc(d)[0], o = new Float32Array(G * G); for (let j = 1; j < G - 1; j++) for (let i = 1; i < G - 1; i++) { const p = j * G + i; o[p] = Math.hypot(y[p + 1] - y[p - 1], y[p + G] - y[p - G]); } const r = blur(o, G, 1); let m = 0; for (const x of r) m += x; m /= r.length; return r.map((x) => x - m); };
  const a = e(src.data), b = e(small.data); let ab = 0, aa = 1e-6, bb = 1e-6; for (let i = 0; i < a.length; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return ab / Math.sqrt(aa * bb);
}
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; };

/* call(dataUrl, seed, signal) ⇒ Blob صورة. الأخطاء SrError: too_big · too_small · tiles · quota · off · engine · mismatch · aborted */
export async function regenerate({ map, ring, tileUrl, signal, call, onStage, onCanvas }) {
  const L = window.L, z = 19, ps = ring.map((c) => map.project(c, z)), xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
  const bx = Math.floor(Math.min(...xs)), by = Math.floor(Math.min(...ys)), bw = Math.ceil(Math.max(...xs)) - bx, bh = Math.ceil(Math.max(...ys)) - by;
  try {
    if (bw < 24 || bh < 24) throw new SrError('too_small');
    const nt = (n) => (n <= G ? 1 : Math.ceil((n - OV) / (G - OV))), cols = nt(bw), rows = nt(bh), span = (n) => n * (G - OV) + OV;
    if (cols * rows > MAX_TILES) throw new SrError('too_big', { times: (bw * bh) / (span(2) * span(2)) });
    const gx = Math.round(bx + bw / 2 - span(cols) / 2), gy = Math.round(by + bh / 2 - span(rows) / 2);
    onStage({ stage: 'tiles', p: 0 });
    const img = await mosaic(tileUrl, z, gx, gy, span(cols), span(rows), signal, (p) => onStage({ stage: 'tiles', p }));
    const [src, sx] = canvasOf(img.width, img.height); sx.putImageData(img, 0, 0);
    const W = Math.round(bw * K), H = Math.round(bh * K), [cv] = canvasOf(W, H), cx = cv.getContext('2d');
    cx.beginPath(); ps.forEach((p, i) => cx[i ? 'lineTo' : 'moveTo']((p.x - bx) * K, (p.y - by) * K)); cx.closePath(); cx.clip();
    cx.imageSmoothingQuality = 'high'; cx.drawImage(src, bx - gx, by - gy, bw, bh, 0, 0, W, H);
    const bounds = L.latLngBounds(map.unproject([bx, by + bh], z), map.unproject([bx + bw, by], z));
    onCanvas(cv, bounds);
    const total = cols * rows; let done = 0; onStage({ stage: 'gen', p: 0.04 });
    const t0 = Date.now(), timer = setInterval(() => onStage({ stage: 'gen', p: Math.max(done / total, Math.min(0.95, 1 - Math.exp(-(Date.now() - t0) / 7000))) * 0.98 }), 400);

    const one = async (c, r) => {
      const x = c * (G - OV), y = r * (G - OV), lr = sx.getImageData(x, y, G, G);
      const [inp, ix] = canvasOf(510, 510); ix.imageSmoothingQuality = 'high'; ix.drawImage(src, x, y, G, G, 0, 0, 510, 510);
      const data = inp.toDataURL('image/jpeg', 0.95);
      let best = null;
      for (const seed of [7, 21]) {                   // محاولةٌ ثانيةٌ فقط إن ابتعدت الأولى عن الأصل
        let blob; try { blob = await call(data, seed, signal); } catch (e) { if (best) break; throw e; }
        const bm = await createImageBitmap(blob), [bc, bcx] = canvasOf(OUT, OUT), [, scx] = canvasOf(G, G);
        bcx.drawImage(bm, 0, 0, OUT, OUT); scx.imageSmoothingQuality = 'high'; scx.drawImage(bm, 0, 0, G, G); bm.close();
        const small = scx.getImageData(0, 0, G, G), fit = fidelity(lr, small);
        if (!best || fit > best.fit) best = { fit, bc, bcx, small };
        if (best.fit >= 0.5) break;
      }
      if (best.fit < 0.3) throw new SrError('mismatch');
      const big = best.bcx.getImageData(0, 0, OUT, OUT); lockColors(lr, big, best.small); best.bcx.putImageData(big, 0, 0);
      // تدرّجٌ عند الحافّة الملاصقة لرقعةٍ سابقة
      const fade = (x1, y1) => { const g = best.bcx.createLinearGradient(0, 0, x1, y1); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000'); best.bcx.globalCompositeOperation = 'destination-in'; best.bcx.fillStyle = g; best.bcx.fillRect(0, 0, OUT, OUT); best.bcx.globalCompositeOperation = 'source-over'; };
      if (c) fade(OV * K, 0); if (r) fade(0, OV * K);
      done++; return best.bc;
    };
    try {
      const jobs = []; for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) jobs.push({ c, r, p: one(c, r) });
      jobs.forEach((j) => j.p.catch(() => {}));
      for (const j of jobs) { const bc = await j.p; if (signal.aborted) throw new SrError('aborted'); cx.drawImage(bc, (gx + j.c * (G - OV) - bx) * K, (gy + j.r * (G - OV) - by) * K); }
    } finally { clearInterval(timer); }
    return { canvas: cv, bounds };
  } catch (e) {
    if (signal.aborted) throw new SrError('aborted');
    if (!(e instanceof SrError)) console.warn('sharp', e);
    throw e instanceof SrError ? e : new SrError('gen', e.message);
  }
}

/* طبقةُ لوحةٍ فوق الخريطة (ImageOverlay عنصرُه canvas) */
export function canvasOverlay(canvas, bounds, pane) {
  const L = window.L, O = L.ImageOverlay.extend({ _initImage() {
    const el = this._image = canvas; L.DomUtil.addClass(el, 'leaflet-image-layer');
    if (this._zoomAnimated) L.DomUtil.addClass(el, 'leaflet-zoom-animated');
    el.onselectstart = L.Util.falseFn; el.onmousemove = L.Util.falseFn;
  } });
  return new O('', bounds, { pane, interactive: false });
}

/* ستارةُ قبل/بعد: تقصّ لوحةَ الطبقات عند خطٍّ رأسيّ يُسحب */
export function createCurtain(map, paneName) {
  const L = window.L, pane = map.getPane(paneName), box = map.getContainer(), bar = L.DomUtil.create('div', 'sr-bar', box);
  bar.innerHTML = '<span class="sr-tag a">بعد</span><span class="sr-grip" role="slider" tabindex="0" aria-label="قبل / بعد">⟺</span><span class="sr-tag b">قبل</span>';
  let f = 0.5;
  const put = () => {
    const s = map.getSize(), x = s.x * f, nw = map.containerPointToLayerPoint([0, 0]), se = map.containerPointToLayerPoint(s);
    bar.style.left = x + 'px'; pane.style.clip = `rect(${nw.y - 4000}px, ${nw.x + x}px, ${se.y + 4000}px, ${nw.x - 4000}px)`;
  };
  const move = (e) => { const r = box.getBoundingClientRect(); f = Math.min(0.98, Math.max(0.02, ((e.touches ? e.touches[0].clientX : e.clientX) - r.left) / r.width)); put(); e.preventDefault(); };
  const up = () => { map.dragging.enable(); document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); };
  const down = (e) => { map.dragging.disable(); document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); e.preventDefault(); };
  const key = (e) => { const d = { ArrowLeft: -0.02, ArrowRight: 0.02 }[e.key]; if (d) { f = Math.min(0.98, Math.max(0.02, f + d)); put(); e.preventDefault(); e.stopPropagation(); } };
  L.DomEvent.disableClickPropagation(bar); bar.addEventListener('pointerdown', down); bar.addEventListener('keydown', key);
  map.on('move zoomend resize viewreset', put); put();
  return () => { map.off('move zoomend resize viewreset', put); up(); pane.style.clip = ''; bar.remove(); };
}
