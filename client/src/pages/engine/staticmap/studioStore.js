/* حفظُ الاستوديو على جهاز المستخدم (اللوحاتُ ونتائجُ التحليل) — لا يُرفع شيء */
const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('pn-staticmap-studio', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('s');
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const run = async (mode, fn) => { const db = await open(); try { return await new Promise((ok, no) => { const q = fn(db.transaction('s', mode).objectStore('s')); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); } finally { db.close(); } };
export const loadStudio = () => Promise.race([run('readonly', (s) => s.get('cur')), new Promise((ok) => setTimeout(() => ok(null), 2500))]).catch(() => null);
export const saveStudio = (v) => run('readwrite', (s) => s.put(v, 'cur')).catch(() => {});
