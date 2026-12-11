/* فكرةُ الزائر: تُحفظ في متصفّحه من الصفحة الرئيسيّة حتى يبنيها بعد الدخول — فلا يعيد كتابتها. */
const API = import.meta.env.VITE_API_URL || '/api';
const K = 'pn_idea', WEEK = 7 * 864e5;

export const ideaPath = (division) => `/palnovaa-engine${division && division !== 'geo' ? `/${division}` : ''}?idea=1`;
export function saveIdea(x) { try { localStorage.setItem(K, JSON.stringify({ ...x, at: Date.now() })); } catch { /* */ } }
export function readIdea() {
  try {
    const x = JSON.parse(localStorage.getItem(K) || 'null');
    return x && typeof x.idea === 'string' && Date.now() - x.at < WEEK ? x : null;
  } catch { return null; }
}
export function dropIdea() { try { localStorage.removeItem(K); } catch { /* */ } }
export const planIdea = (idea, extra) => fetch(`${API}/idea/plan`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idea, ...extra }) }).then((r) => r.json());

/* الوصفُ الذي يُرسَل للمحرّك: كلامُ الزائر أوّلاً ثمّ الخطّة التي رآها ووافق عليها */
export function ideaPrompt({ idea, plan, name, color }) {
  if (!plan) return idea;
  return [
    idea,
    '',
    `الاسم: ${name || plan.name}`,
    plan.line,
    'الصفحات:',
    ...plan.pages.map((p) => `- ${p.t}: ${[p.title !== p.t ? p.title : '', p.sub, (p.parts || []).join('، ')].filter(Boolean).join(' — ')}`),
    plan.users?.length ? `المستخدمون: ${plan.users.join('، ')}` : '',
    plan.does?.length ? `الوظائف: ${plan.does.join('؛ ')}` : '',
    plan.saves?.length ? `يُحفظ: ${plan.saves.join('، ')}` : '',
    color ? `لونُ التمييز: ${color}` : '',
  ].filter((l, i) => l || i === 1).join('\n');
}

/* عدّادُ خطوات الرحلة — مرّةً لكلّ خطوةٍ في الجلسة، بلا أيّ هويّة */
export function step(s) {
  try {
    const k = `pn_s_${s}`;
    if (sessionStorage.getItem(k)) return;
    sessionStorage.setItem(k, '1');
    if (JSON.parse(localStorage.getItem('user_cache') || 'null')?.role === 'admin') return;
    fetch(`${API}/idea/step`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ s }), keepalive: true }).catch(() => {});
  } catch { /* */ }
}
