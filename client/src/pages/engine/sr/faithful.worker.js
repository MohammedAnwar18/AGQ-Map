import { makeFaithful } from './faithful.js';
self.onmessage = (e) => {
  const { id, src, n, big, N } = e.data;
  try { const r = makeFaithful(new Uint8ClampedArray(src), n, new Uint8ClampedArray(big), N); postMessage({ id, data: r.data.buffer, fit: r.after }, [r.data.buffer]); }
  catch (err) { postMessage({ id, error: String((err && err.message) || err) }); }
};
