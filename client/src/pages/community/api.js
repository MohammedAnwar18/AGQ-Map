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
export function buildDoc(code) {
    const c = code || {};
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${c.css || ''}</style></head><body>${c.html || ''}<script>${(c.js || '').replace(/<\/script/gi, '<\\/script')}<\/script></body></html>`;
}
