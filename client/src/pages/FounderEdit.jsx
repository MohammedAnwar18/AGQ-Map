/* أدواتُ التحرير المباشر على /founder — لا تظهر إلّا لأدمنٍ مسجَّل.
   حوارٌ للمقال وحوارٌ للملفّ الشخصيّ، ورفعُ الصور إلى نفس مخزن الموقع. */
import React, { useEffect, useRef, useState } from 'react';
import api from '../services/api';

/* نداءاتُ المصادقة بـfetch خام، لا عبر مُعترِض axios المشترك.
   سببٌ محدَّد: المُعترِضُ يمسح التوكِن ويقذف المتصفّحَ إلى /login عند أيّ 401
   من /auth/me أو /auth/login. فزائرٌ يحمل توكِناً منتهياً كان سيُطرَد من
   صفحةٍ عامّة، وكلمةُ مرورٍ خاطئةٌ هنا كانت ستقذفه خارجَ /founder/login.
   نتجنّبه محلّيّاً بدل تغيير سلوكٍ يعتمد عليه بقيّةُ الموقع. */
const API_BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');

export async function authFetch(path, { method = 'GET', body } = {}) {
    const token = localStorage.getItem('token');
    const res = await fetch(`${API_BASE}${path}`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
    });
    let data = null;
    try { data = await res.json(); } catch { /* جوابٌ بلا JSON */ }
    return { ok: res.ok, status: res.status, data };
}

/* هل المستخدمُ الحاليُّ أدمن؟ نسأل الخادم لا الواجهة: الدورُ المحفوظ في
   localStorage يمكن تزويره. والمساراتُ محميّةٌ على الخادم على كلّ حال —
   هذا الفحصُ لإظهار الأدوات لا للحماية. */
export function useAdmin() {
    const [state, setState] = useState({ checked: false, admin: false, user: null });
    useEffect(() => {
        let alive = true;
        if (!localStorage.getItem('token')) { setState({ checked: true, admin: false, user: null }); return undefined; }
        authFetch('/auth/me')
            .then(({ ok, data }) => {
                const u = ok ? (data?.user || null) : null;
                if (alive) setState({ checked: true, admin: u?.role === 'admin', user: u });
            })
            .catch(() => { if (alive) setState({ checked: true, admin: false, user: null }); });
        return () => { alive = false; };
    }, []);
    return state;
}

export async function uploadImage(file, onBusy) {
    const fd = new FormData();
    fd.append('image', file);
    onBusy?.(true);
    try {
        const r = await api.post('/founder/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
        return r.data?.url || null;
    } finally { onBusy?.(false); }
}

function useDialog(open) {
    const ref = useRef(null);
    useEffect(() => {
        const d = ref.current;
        if (!d) return;
        if (open && !d.open) d.showModal();
        if (!open && d.open) d.close();
    }, [open]);
    return ref;
}

const X = () => (
    <svg width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <path d="M5 5l10 10M15 5 5 15" />
    </svg>
);

/* ═════════════════ حوارُ المقال ═════════════════ */
export function PostDialog({ open, post, cats, onClose, onSaved, onDeleted }) {
    const ref = useDialog(open);
    const [f, setF] = useState({ title: '', cat: '', status: 'pub', excerpt: '', body: '', img: '' });
    const [busy, setBusy] = useState(false);
    const [up, setUp] = useState(false);
    const [err, setErr] = useState('');
    const bodyRef = useRef(null);

    /* تنسيقُ المحتوى من شريط الأدوات: «عريض» يحيط التحديدَ بـ**…** (ويزيله إن كان محاطاً)،
       و«عنوان» يضيف ## لبداية السطر الحاليّ أو يزيلها. يبقى التحديدُ على النصّ نفسِه بعد التنسيق. */
    const applyFormat = (kind) => {
        const ta = bodyRef.current; if (!ta) return;
        const v = f.body, s = ta.selectionStart, e = ta.selectionEnd;
        let next, selS, selE;
        if (kind === 'bold') {
            const sel = v.slice(s, e);
            if (v.slice(s - 2, s) === '**' && v.slice(e, e + 2) === '**') {
                next = v.slice(0, s - 2) + sel + v.slice(e + 2); selS = s - 2; selE = e - 2;
            } else if (/^\*\*[\s\S]*\*\*$/.test(sel) && sel.length >= 4) {
                next = v.slice(0, s) + sel.slice(2, -2) + v.slice(e); selS = s; selE = e - 4;
            } else {
                const t = sel || 'نصّ عريض';
                next = v.slice(0, s) + '**' + t + '**' + v.slice(e); selS = s + 2; selE = s + 2 + t.length;
            }
        } else {
            const ls = v.lastIndexOf('\n', s - 1) + 1;
            if (v.startsWith('## ', ls)) { next = v.slice(0, ls) + v.slice(ls + 3); selS = Math.max(ls, s - 3); selE = Math.max(ls, e - 3); }
            else { next = v.slice(0, ls) + '## ' + v.slice(ls); selS = s + 3; selE = e + 3; }
        }
        setF((x) => ({ ...x, body: next }));
        requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(selS, selE); });
    };

    useEffect(() => {
        if (!open) return;
        setErr('');
        setF(post
            ? { title: post.title || '', cat: post.cat || '', status: post.status || 'pub', excerpt: post.excerpt || '', body: post.body || '', img: post.img || '' }
            : { title: '', cat: '', status: 'pub', excerpt: '', body: '', img: '' });
    }, [open, post]);

    const save = async (e) => {
        e.preventDefault();
        if (!f.title.trim() || !f.body.trim()) { setErr('العنوان والمحتوى مطلوبان.'); return; }
        setBusy(true); setErr('');
        try {
            const r = post?.id ? await api.put(`/founder/posts/${post.id}`, f) : await api.post('/founder/posts', f);
            onSaved(r.data.post, !post?.id);
        } catch (e2) {
            setErr(e2.response?.data?.reason || e2.message || 'تعذّر الحفظ');
        } finally { setBusy(false); }
    };

    const del = async () => {
        if (!post?.id || !window.confirm(`حذف «${post.title}» نهائيًا؟`)) return;
        setBusy(true);
        try { await api.delete(`/founder/posts/${post.id}`); onDeleted(post); }
        catch (e2) { setErr(e2.response?.data?.reason || e2.message); }
        finally { setBusy(false); }
    };

    return (
        <dialog ref={ref} onCancel={(e) => { e.preventDefault(); onClose(); }} onClose={onClose}>
            <form onSubmit={save}>
                <div className="dh">
                    <h2>{post ? 'تعديل المقال' : 'مقال جديد'}</h2>
                    <button className="x" type="button" onClick={onClose} aria-label="إغلاق"><X /></button>
                </div>
                <div className="db">
                    {err && <div className="err">{err}</div>}
                    <div className="f">
                        <label htmlFor="fd-t">العنوان</label>
                        <input id="fd-t" required maxLength={180} value={f.title}
                               onChange={(e) => setF({ ...f, title: e.target.value })} />
                    </div>
                    <div className="two">
                        <div className="f">
                            <label htmlFor="fd-c">التصنيف</label>
                            <input id="fd-c" list="fd-cats" value={f.cat} placeholder="مثال: نظم المعلومات الجغرافية"
                                   onChange={(e) => setF({ ...f, cat: e.target.value })} />
                            <datalist id="fd-cats">{(cats || []).map((c) => <option key={c} value={c} />)}</datalist>
                        </div>
                        <div className="f">
                            <label htmlFor="fd-s">الحالة</label>
                            <select id="fd-s" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
                                <option value="pub">منشور — يراه الجميع</option>
                                <option value="draft">مسودة — لك وحدك</option>
                            </select>
                        </div>
                    </div>
                    <div className="f">
                        <label htmlFor="fd-e">مقتطف قصير</label>
                        <input id="fd-e" maxLength={240} value={f.excerpt} placeholder="يُولَّد من المحتوى إن تُرك فارغًا"
                               onChange={(e) => setF({ ...f, excerpt: e.target.value })} />
                    </div>
                    <div className="f">
                        <label>صورة الغلاف</label>
                        <div className="imgrow">
                            {f.img && <img src={f.img} alt="" />}
                            <input type="file" accept="image/*" onChange={async (e) => {
                                const file = e.target.files?.[0]; e.target.value = '';
                                if (!file) return;
                                const url = await uploadImage(file, setUp).catch(() => null);
                                if (url) setF((s) => ({ ...s, img: url })); else setErr('فشل رفعُ الصورة');
                            }} />
                            {up && <span>⏳ جارٍ الرفع…</span>}
                            {f.img && <button className="btn ghost sm" type="button" onClick={() => setF({ ...f, img: '' })}>إزالة</button>}
                        </div>
                        <small>تُعرض بالأبيض والأسود. بدونها يُرسَم غلافُ خطوطِ كنتور تلقائيّ.</small>
                    </div>
                    <div className="f">
                        <label htmlFor="fd-b">المحتوى</label>
                        <div className="fd-tools" role="toolbar" aria-label="تنسيق المحتوى">
                            <button type="button" onClick={() => applyFormat('bold')} title="عريض (Ctrl+B)"><b>B</b> عريض</button>
                            <button type="button" onClick={() => applyFormat('h2')} title="عنوان فرعي">H عنوان</button>
                        </div>
                        <textarea id="fd-b" ref={bodyRef} required value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })}
                                  onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && (e.key === 'b' || e.key === 'B' || e.key === 'ذ')) { e.preventDefault(); applyFormat('bold'); } }} />
                        <small>حدّد نصّاً ثمّ «عريض» لتغميقه (أو ‎**نصّ**‎) · ‎##‎ عنوان فرعي · ‎&gt;‎ اقتباس · ‎-‎ قائمة · افصل الفقرات بسطر فارغ</small>
                    </div>
                </div>
                <div className="df">
                    <div style={{ display: 'flex', gap: 10 }}>
                        <button className="btn ghost sm" type="button" onClick={onClose}>إلغاء</button>
                        {post?.id && <button className="btn ghost sm" type="button" onClick={del} disabled={busy}>حذف</button>}
                    </div>
                    <button className="btn sm" type="submit" disabled={busy || up}>
                        {busy ? '…' : post ? 'حفظ التعديلات' : (f.status === 'pub' ? 'نشر المقال' : 'حفظ المسودة')}
                    </button>
                </div>
            </form>
        </dialog>
    );
}

/* ═════════════════ حوارُ الملفّ الشخصيّ ═════════════════ */
const TEXTS = [
    ['name', 'الاسم بالعربية'], ['nameEn', 'الاسم بالإنجليزية'], ['initials', 'الأحرف (الشعار الصغير)'],
    ['tagline', 'السطر التعريفي تحت الاسم'], ['email', 'البريد الإلكتروني'], ['linkedin', 'رابط LinkedIn'],
    ['github', 'رابط GitHub'], ['website', 'الموقع'], ['uniName', 'الجامعة'],
    ['availableText', 'نص شارة التوفّر'], ['projectTitle', 'اسم المشروع'], ['projectUrl', 'رابط المشروع'],
];
const AREAS = [
    ['intro', 'المقدّمة في الواجهة'], ['bio', 'نبذة «من أنا»'],
    ['uniText', 'نص الجامعة'], ['projectDesc', 'وصف المشروع'],
];

export function ProfileDialog({ open, profile, onClose, onSaved }) {
    const ref = useDialog(open);
    const [p, setP] = useState({});
    const [busy, setBusy] = useState(false);
    const [up, setUp] = useState(false);
    const [err, setErr] = useState('');

    useEffect(() => { if (open) { setP({ ...(profile || {}) }); setErr(''); } }, [open, profile]);
    const set = (k, v) => setP((s) => ({ ...s, [k]: v }));

    const save = async (e) => {
        e.preventDefault(); setBusy(true); setErr('');
        try { const r = await api.put('/founder/profile', p); onSaved(r.data.profile); }
        catch (e2) { setErr(e2.response?.data?.reason || e2.message || 'تعذّر الحفظ'); }
        finally { setBusy(false); }
    };

    return (
        <dialog ref={ref} onCancel={(e) => { e.preventDefault(); onClose(); }} onClose={onClose}>
            <form onSubmit={save}>
                <div className="dh">
                    <h2>تعديل الصفحة</h2>
                    <button className="x" type="button" onClick={onClose} aria-label="إغلاق"><X /></button>
                </div>
                <div className="db">
                    {err && <div className="err">{err}</div>}

                    <div className="two">
                        {[['photo', 'صورتك الشخصية'], ['uniLogo', 'شعار الجامعة']].map(([k, label]) => (
                            <div className="f" key={k}>
                                <label>{label}</label>
                                <div className="imgrow">
                                    {p[k] && <img className="rnd" src={p[k]} alt="" />}
                                    <input type="file" accept="image/*" onChange={async (e) => {
                                        const file = e.target.files?.[0]; e.target.value = '';
                                        if (!file) return;
                                        const url = await uploadImage(file, setUp).catch(() => null);
                                        if (url) set(k, url); else setErr('فشل رفعُ الصورة');
                                    }} />
                                    {p[k] && <button className="btn ghost sm" type="button" onClick={() => set(k, '')}>إزالة</button>}
                                </div>
                            </div>
                        ))}
                    </div>
                    {up && <div>⏳ جارٍ الرفع…</div>}

                    <div className="two">
                        {TEXTS.map(([k, label]) => (
                            <div className="f" key={k}>
                                <label htmlFor={`fp-${k}`}>{label}</label>
                                <input id={`fp-${k}`} value={p[k] || ''} onChange={(e) => set(k, e.target.value)} />
                            </div>
                        ))}
                    </div>

                    {AREAS.map(([k, label]) => (
                        <div className="f" key={k}>
                            <label htmlFor={`fp-${k}`}>{label}</label>
                            <textarea id={`fp-${k}`} style={{ minHeight: 86 }} value={p[k] || ''}
                                      onChange={(e) => set(k, e.target.value)} />
                        </div>
                    ))}

                    <div className="two">
                        <div className="f">
                            <label>الأدوار المتبدّلة — سطرٌ لكلّ دور</label>
                            <textarea style={{ minHeight: 110 }} value={(p.roles || []).join('\n')}
                                      onChange={(e) => set('roles', e.target.value.split('\n').map((s) => s.trim()).filter(Boolean))} />
                        </div>
                        <div className="f">
                            <label>الشريط المتحرّك — سطرٌ لكلّ كلمة</label>
                            <textarea style={{ minHeight: 110 }} value={(p.skills || []).join('\n')}
                                      onChange={(e) => set('skills', e.target.value.split('\n').map((s) => s.trim()).filter(Boolean))} />
                        </div>
                    </div>

                    <div className="f">
                        <label>البطاقات الثلاث — «عنوان | وصف» في كلّ سطر</label>
                        <textarea style={{ minHeight: 86 }}
                                  value={(p.facts || []).map((x) => `${x.k} | ${x.v}`).join('\n')}
                                  onChange={(e) => set('facts', e.target.value.split('\n').map((l) => {
                                      const [k, ...rest] = l.split('|');
                                      return { k: (k || '').trim(), v: rest.join('|').trim() };
                                  }).filter((x) => x.k))} />
                    </div>

                    <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
                        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 600, fontSize: 14 }}>
                            <input type="checkbox" style={{ width: 18, height: 18 }} checked={p.available !== false}
                                   onChange={(e) => set('available', e.target.checked)} />
                            إظهار شارة «متاح للتعاون»
                        </label>
                        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 600, fontSize: 14 }}>
                            <input type="checkbox" style={{ width: 18, height: 18 }} checked={p.showProject !== false}
                                   onChange={(e) => set('showProject', e.target.checked)} />
                            إظهار قسم المشروع
                        </label>
                    </div>
                </div>
                <div className="df">
                    <button className="btn ghost sm" type="button" onClick={onClose}>إلغاء</button>
                    <button className="btn sm" type="submit" disabled={busy || up}>{busy ? '…' : 'حفظ'}</button>
                </div>
            </form>
        </dialog>
    );
}
