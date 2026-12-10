/* تشغيلُ التحليل في خيطٍ مستقلّ فلا تتجمّد الواجهة */
let w = null, seq = 0;
const wait = new Map();
const drop = (why) => { for (const p of wait.values()) { clearTimeout(p.t); p.no(new Error(why)); } wait.clear(); if (w) w.terminate(); w = null; };

export function runAnalysis(job) {
  if (!w) {
    w = new Worker(new URL('./analysis.worker.js', import.meta.url), { type: 'module' });
    w.onmessage = (e) => {
      const p = wait.get(e.data.id); if (!p) return;
      wait.delete(e.data.id); clearTimeout(p.t);
      if (e.data.error) p.no(new Error(e.data.error)); else p.ok(e.data.out);
    };
    w.onerror = () => drop('تعذّر تشغيل التحليل');
  }
  return new Promise((ok, no) => {
    const id = ++seq, t = setTimeout(() => drop('طال الحساب — جرّب منطقةً أصغر'), 90000);
    wait.set(id, { ok, no, t });
    w.postMessage({ id, job });
  });
}
