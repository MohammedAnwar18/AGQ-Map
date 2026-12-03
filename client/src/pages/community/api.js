/* طلباتُ المجتمع — الرمزُ نفسُه الذي تستعمله المنصّة كلّها */
const API = import.meta.env.VITE_API_URL || '/api';
const BASE = `${API}/pnc`;

export const token = () => { try { return localStorage.getItem('token') || ''; } catch { return ''; } };
const headers = (json) => {
    const h = {};
    const t = token();
    if (t) h.Authorization = `Bearer ${t}`;
    if (json) h['Content-Type'] = 'application/json';
    return h;
};

export async function api(path, { method = 'GET', body } = {}) {
    let res;
    try {
        res = await fetch(`${BASE}${path}`, { method, headers: headers(body !== undefined), body: body !== undefined ? JSON.stringify(body) : undefined, cache: 'no-store' });
    } catch { throw new Error('تعذّر الاتّصال — تحقّق من الإنترنت.'); }
    let data = {};
    try { data = await res.json(); } catch { /* */ }
    if (res.status === 401 || (res.status === 403 && data.error)) throw new Error('انتهت الجلسة — سجّل الدخول من جديد.');
    if (!res.ok || data.ok === false) throw new Error(data.reason || 'حدث خطأ، حاول مجدّداً.');
    return data;
}

/* رفعٌ مباشرٌ إلى التخزين برابطٍ موقَّع، مع تقدّمٍ حيّ */
export async function uploadFile(file, onProgress) {
    const pre = await api('/upload', { method: 'POST', body: { filename: file.name, contentType: file.type || 'application/octet-stream', size: file.size } });
    await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', pre.uploadUrl);
        xhr.setRequestHeader('Content-Type', pre.contentType);
        xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
        xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error('فشل رفعُ الملفّ.')));
        xhr.onerror = () => reject(new Error('انقطع رفعُ الملفّ.'));
        xhr.send(file);
    });
    return { key: pre.key, name: pre.name, type: pre.contentType, size: file.size };
}

/* «منذ…» بالعربيّة */
export function ago(iso) {
    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return 'الآن';
    const m = Math.floor(s / 60);
    if (m < 60) return m === 1 ? 'منذ دقيقة' : m === 2 ? 'منذ دقيقتين' : `منذ ${m} ${m <= 10 ? 'دقائق' : 'دقيقة'}`;
    const h = Math.floor(m / 60);
    if (h < 24) return h === 1 ? 'منذ ساعة' : h === 2 ? 'منذ ساعتين' : `منذ ${h} ${h <= 10 ? 'ساعات' : 'ساعة'}`;
    const d = Math.floor(h / 24);
    if (d < 7) return d === 1 ? 'أمس' : d === 2 ? 'منذ يومين' : `منذ ${d} أيّام`;
    return new Intl.DateTimeFormat('ar-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));
}

export const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

/* صفحةُ الواجهة الأماميّة كاملةً لإطارٍ معزول */
/* إعدادُ عرض الواجهات: الخلفيّة (light/dark/grid) والتوسيط — يتذكّره المتصفّح ويتزامن بين البطاقات. */
const VIEW_KEY = 'pnc_fe_view';
export const VIEW_DEFAULT = { bg: 'dark', center: true };
export function readView() {
    try { return { ...VIEW_DEFAULT, ...JSON.parse(localStorage.getItem(VIEW_KEY) || '{}') }; } catch { return { ...VIEW_DEFAULT }; }
}
export function writeView(v) {
    try { localStorage.setItem(VIEW_KEY, JSON.stringify(v)); } catch { /* */ }
    window.dispatchEvent(new CustomEvent('pnc-view', { detail: v }));
}
const BG = {
    light: 'html{background:#fff;color:#111}',
    dark: 'html{background:#0f1115;color:#e9e2da}',
    grid: 'html{background:#16191e;color:#e9e2da;background-image:linear-gradient(45deg,#1d2127 25%,transparent 25%,transparent 75%,#1d2127 75%),linear-gradient(45deg,#1d2127 25%,transparent 25%,transparent 75%,#1d2127 75%);background-size:20px 20px;background-position:0 0,10px 10px}',
};
// تُحقن قبل CSS صاحب التصميم، فقواعدُه هو تغلب دائماً.
const CENTER = 'body{margin:0;min-height:100vh;box-sizing:border-box;padding:24px;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;align-content:center;gap:16px}';

/* صفحةُ HTML كاملة (تبدأ بـ <!DOCTYPE html> أو <html>) تُعرض كما هي حرفيّاً — مثل أمثلة MapLibre. */
export const isFullDoc = (code) => /^\s*(<!--[\s\S]*?-->\s*)*(<!doctype\s+html|<html[\s>])/i.test(code?.html || '');

// تحويلٌ بين الوضعين: الأجزاءُ الثلاثة ← صفحةٌ كاملة، والعكس (بأفضل جهد).
export function partsToFull(code, title = 'PalNovaa') {
    const c = code || {};
    return `<!DOCTYPE html>\n<html lang="en">\n<head>\n    <meta charset="utf-8">\n    <meta name="viewport" content="width=device-width, initial-scale=1">\n    <title>${String(title).replace(/</g, '')}</title>\n    <style>\n${c.css || ''}\n    </style>\n</head>\n<body>\n${c.html || ''}\n${(c.js || '').trim() ? `<script>\n${c.js}\n</script>\n` : ''}</body>\n</html>\n`;
}
export function fullToParts(html) {
    const d = new DOMParser().parseFromString(html || '', 'text/html');
    const css = [...d.querySelectorAll('style')].map((x) => x.textContent.trim()).join('\n\n');
    const inline = [...d.querySelectorAll('script:not([src])')].filter((x) => x.type !== 'module');
    const js = inline.map((x) => x.textContent.trim()).join('\n\n');
    d.querySelectorAll('style').forEach((x) => x.remove()); inline.forEach((x) => x.remove());
    const headRes = [...d.head.querySelectorAll('link[rel="stylesheet"], script[src]')].map((x) => x.outerHTML).join('\n');
    return { html: `${headRes ? `${headRes}\n` : ''}${d.body.innerHTML.trim()}`, css, js };
}

export function buildDoc(code, view) {
    const c = code || {};
    if (isFullDoc(c)) return c.html;
    const v = view || VIEW_DEFAULT;
    const base = `${BG[v.bg] || BG.dark}${v.center ? CENTER : ''}`;
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${base}</style><style>${c.css || ''}</style></head><body>${c.html || ''}<script>${(c.js || '').replace(/<\/script/gi, '<\/script')}<\/script></body></html>`;
}
