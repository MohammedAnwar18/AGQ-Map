/* إدارة صفحة المؤسِّس — تبويبٌ في لوحة الإدارة.
   كلُّ ما يظهر على /founder يُحرَّر من هنا: الملفُّ الشخصيُّ والمقالات. */
import React, { useEffect, useRef, useState } from 'react';
import api from '../services/api';
import './AdminDashboard.css';

const EMPTY = { title: '', cat: '', status: 'pub', excerpt: '', body: '', img: '' };

const fmt = (t) => new Intl.DateTimeFormat('ar-u-nu-latn', {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
}).format(t);

export default function AdminFounder() {
    const [tab, setTab] = useState('posts');
    const [posts, setPosts] = useState([]);
    const [profile, setProfile] = useState(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState('');

    const [editing, setEditing] = useState(null);   // null | {…post} | EMPTY
    const [form, setForm] = useState(EMPTY);
    const [uploading, setUploading] = useState(false);
    const fileRef = useRef(null);

    const flash = (m) => { setMsg(m); setTimeout(() => setMsg(''), 3000); };

    const load = async () => {
        setLoading(true);
        try {
            const [p, l] = await Promise.all([
                api.get('/founder/profile'),
                api.get('/founder/posts?all=1'),
            ]);
            setProfile(p.data.profile);
            setPosts(l.data.posts || []);
        } catch (e) {
            flash('⚠️ تعذّر التحميل: ' + (e.response?.data?.reason || e.message));
        } finally { setLoading(false); }
    };
    useEffect(() => { load(); }, []);

    /* ── رفعُ صورة ── */
    const uploadImage = async (file) => {
        if (!file) return null;
        const fd = new FormData();
        fd.append('image', file);
        setUploading(true);
        try {
            const r = await api.post('/founder/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
            return r.data.url;
        } catch (e) {
            flash('⚠️ فشل رفعُ الصورة: ' + (e.response?.data?.reason || e.message));
            return null;
        } finally { setUploading(false); }
    };

    /* ── المقالات ── */
    const openNew = () => { setForm(EMPTY); setEditing(EMPTY); };
    const openEdit = (p) => { setForm({ ...p }); setEditing(p); };

    const savePost = async (e) => {
        e.preventDefault();
        if (!form.title.trim() || !form.body.trim()) return flash('⚠️ العنوان والمحتوى مطلوبان');
        setBusy(true);
        try {
            if (editing && editing.id) await api.put(`/founder/posts/${editing.id}`, form);
            else await api.post('/founder/posts', form);
            flash(editing && editing.id ? '✅ حُفظت التعديلات' : '✅ نُشر المقال');
            setEditing(null);
            await load();
        } catch (e2) {
            flash('⚠️ ' + (e2.response?.data?.reason || e2.message));
        } finally { setBusy(false); }
    };

    const toggleStatus = async (p) => {
        setBusy(true);
        try {
            await api.put(`/founder/posts/${p.id}`, { status: p.status === 'pub' ? 'draft' : 'pub' });
            await load();
        } catch (e) { flash('⚠️ ' + (e.response?.data?.reason || e.message)); }
        finally { setBusy(false); }
    };

    const remove = async (p) => {
        if (!window.confirm(`حذف «${p.title}» نهائيًا؟`)) return;
        setBusy(true);
        try { await api.delete(`/founder/posts/${p.id}`); flash('🗑️ حُذف المقال'); await load(); }
        catch (e) { flash('⚠️ ' + (e.response?.data?.reason || e.message)); }
        finally { setBusy(false); }
    };

    /* ── الملفُّ الشخصيّ ── */
    const setP = (k, v) => setProfile((s) => ({ ...s, [k]: v }));
    const saveProfile = async () => {
        setBusy(true);
        try { await api.put('/founder/profile', profile); flash('✅ حُفظ الملفُّ الشخصيّ'); }
        catch (e) { flash('⚠️ ' + (e.response?.data?.reason || e.message)); }
        finally { setBusy(false); }
    };

    if (loading) return <div className="admin-content-card"><div className="spinner" /></div>;

    const pub = posts.filter((p) => p.status === 'pub').length;

    return (
        <div className="admin-content-card">
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 18 }}>
                <h3 style={{ margin: 0 }}>صفحة المؤسِّس</h3>
                <a href="/founder" target="_blank" rel="noopener noreferrer"
                   style={{ fontSize: 14, textDecoration: 'underline' }}>فتح /founder ↗</a>
                <span style={{ marginInlineStart: 'auto', fontSize: 14, opacity: .75 }}>
                    {pub} منشور · {posts.length - pub} مسودّة
                </span>
            </div>

            <div style={{ display: 'flex', gap: 8, marginBottom: 18, flexWrap: 'wrap' }}>
                {[['posts', '📝 المقالات'], ['profile', '👤 الملف الشخصي']].map(([id, label]) => (
                    <button key={id} className="btn-action" onClick={() => setTab(id)}
                            style={tab === id ? { background: '#111', color: '#fff' } : undefined}>{label}</button>
                ))}
                {tab === 'posts' && <button className="btn-action" onClick={openNew} style={{ marginInlineStart: 'auto' }}>➕ مقال جديد</button>}
            </div>

            {msg && <div style={{ padding: '10px 14px', borderRadius: 10, background: '#f3f4f6', marginBottom: 14 }}>{msg}</div>}

            {/* ══════════ المقالات ══════════ */}
            {tab === 'posts' && !editing && (
                posts.length === 0 ? (
                    <p style={{ opacity: .7 }}>لا مقالات بعد. اضغط «مقال جديد».</p>
                ) : (
                    <div className="table-responsive">
                        <table className="admin-table">
                            <thead>
                                <tr>
                                    <th>العنوان</th><th>التصنيف</th><th>الحالة</th><th>النشر</th><th>إجراءات</th>
                                </tr>
                            </thead>
                            <tbody>
                                {posts.map((p) => (
                                    <tr key={p.id}>
                                        <td style={{ maxWidth: 360 }}>
                                            <strong>{p.title}</strong>
                                            <div style={{ fontSize: 12, opacity: .6, overflowWrap: 'anywhere' }}>/founder/blog/{p.slug}</div>
                                        </td>
                                        <td>{p.cat || '—'}</td>
                                        <td>
                                            <span style={{
                                                padding: '2px 10px', borderRadius: 999, fontSize: 12,
                                                background: p.status === 'pub' ? '#dcfce7' : '#fee2e2',
                                                color: p.status === 'pub' ? '#166534' : '#991b1b',
                                            }}>{p.status === 'pub' ? 'منشور' : 'مسودة'}</span>
                                        </td>
                                        <td style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{fmt(p.created)}</td>
                                        <td style={{ whiteSpace: 'nowrap' }}>
                                            <button className="btn-action" disabled={busy} onClick={() => toggleStatus(p)}>
                                                {p.status === 'pub' ? '🚫 أخفِ' : '✅ انشر'}
                                            </button>{' '}
                                            <button className="btn-action" onClick={() => openEdit(p)}>✏️ تعديل</button>{' '}
                                            <a className="btn-action" href={`/founder/blog/${encodeURIComponent(p.slug)}`}
                                               target="_blank" rel="noopener noreferrer">👁️ عرض</a>{' '}
                                            <button className="btn-action" disabled={busy} onClick={() => remove(p)}>🗑️</button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )
            )}

            {/* ══════════ محرّر المقال ══════════ */}
            {tab === 'posts' && editing && (
                <form onSubmit={savePost}>
                    <div className="form-group">
                        <label>العنوان *</label>
                        <input value={form.title} maxLength={180} required
                               onChange={(e) => setForm({ ...form, title: e.target.value })} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                        <div className="form-group">
                            <label>التصنيف</label>
                            <input value={form.cat} list="fdr-cats" placeholder="مثال: نظم المعلومات الجغرافية"
                                   onChange={(e) => setForm({ ...form, cat: e.target.value })} />
                            <datalist id="fdr-cats">
                                {[...new Set(posts.map((p) => p.cat).filter(Boolean))].map((c) => <option key={c} value={c} />)}
                            </datalist>
                        </div>
                        <div className="form-group">
                            <label>الحالة</label>
                            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                                <option value="pub">منشور</option>
                                <option value="draft">مسودة</option>
                            </select>
                        </div>
                    </div>
                    <div className="form-group">
                        <label>مقتطف قصير</label>
                        <input value={form.excerpt} maxLength={240} placeholder="يُولَّد تلقائيًا من المحتوى إن تُرك فارغًا"
                               onChange={(e) => setForm({ ...form, excerpt: e.target.value })} />
                    </div>
                    <div className="form-group">
                        <label>صورة الغلاف</label>
                        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                            {form.img && <img src={form.img} alt="" style={{ width: 120, height: 68, objectFit: 'cover', borderRadius: 8, filter: 'grayscale(1)' }} />}
                            <input ref={fileRef} type="file" accept="image/*" onChange={async (e) => {
                                const f = e.target.files?.[0]; if (!f) return;
                                const url = await uploadImage(f);
                                if (url) setForm((s) => ({ ...s, img: url }));
                                if (fileRef.current) fileRef.current.value = '';
                            }} />
                            {uploading && <span>⏳ جارٍ الرفع…</span>}
                            {form.img && <button type="button" className="btn-action" onClick={() => setForm({ ...form, img: '' })}>إزالة</button>}
                        </div>
                        <small style={{ opacity: .7 }}>تُعرض بالأبيض والأسود. بدونها يُرسَم غلافُ خطوط كنتور تلقائيّ.</small>
                    </div>
                    <div className="form-group">
                        <label>المحتوى *</label>
                        <textarea value={form.body} required rows={16} style={{ lineHeight: 1.8, fontFamily: 'inherit' }}
                                  onChange={(e) => setForm({ ...form, body: e.target.value })} />
                        <small style={{ opacity: .7 }}>
                            افصل الفقرات بسطر فارغ · ابدأ السطر بـ ## لعنوان فرعي · &gt; لاقتباس · - لقائمة
                        </small>
                    </div>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                        <button className="btn-action" type="submit" disabled={busy || uploading}>
                            {busy ? '⏳' : (editing.id ? '💾 حفظ التعديلات' : '🚀 نشر المقال')}
                        </button>
                        <button className="btn-action" type="button" onClick={() => setEditing(null)}>إلغاء</button>
                    </div>
                </form>
            )}

            {/* ══════════ الملفُّ الشخصيّ ══════════ */}
            {tab === 'profile' && profile && (
                <div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: 14 }}>
                        {[
                            ['name', 'الاسم بالعربية'], ['nameEn', 'الاسم بالإنجليزية'], ['initials', 'الأحرف (شعار صغير)'],
                            ['tagline', 'السطر التعريفي'], ['email', 'البريد الإلكتروني'], ['linkedin', 'رابط LinkedIn'],
                            ['github', 'رابط GitHub'], ['website', 'الموقع'], ['uniName', 'الجامعة'],
                            ['availableText', 'نص شارة التوفّر'], ['projectTitle', 'اسم المشروع'], ['projectUrl', 'رابط المشروع'],
                        ].map(([k, label]) => (
                            <div className="form-group" key={k}>
                                <label>{label}</label>
                                <input value={profile[k] || ''} onChange={(e) => setP(k, e.target.value)} />
                            </div>
                        ))}
                    </div>

                    {[['intro', 'المقدّمة في الواجهة'], ['bio', 'نبذة «من أنا»'], ['uniText', 'نص الجامعة'], ['projectDesc', 'وصف المشروع']].map(([k, label]) => (
                        <div className="form-group" key={k}>
                            <label>{label}</label>
                            <textarea rows={3} value={profile[k] || ''} onChange={(e) => setP(k, e.target.value)} />
                        </div>
                    ))}

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: 14 }}>
                        {[['photo', 'صورتك الشخصية'], ['uniLogo', 'شعار الجامعة']].map(([k, label]) => (
                            <div className="form-group" key={k}>
                                <label>{label}</label>
                                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                                    {profile[k] && <img src={profile[k]} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: '50%', filter: 'grayscale(1)' }} />}
                                    <input type="file" accept="image/*" onChange={async (e) => {
                                        const f = e.target.files?.[0]; if (!f) return;
                                        const url = await uploadImage(f);
                                        if (url) setP(k, url);
                                        e.target.value = '';
                                    }} />
                                    {profile[k] && <button type="button" className="btn-action" onClick={() => setP(k, '')}>إزالة</button>}
                                </div>
                            </div>
                        ))}
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: 14 }}>
                        <div className="form-group">
                            <label>الأدوار المتبدّلة (سطر لكل دور)</label>
                            <textarea rows={4} value={(profile.roles || []).join('\n')}
                                      onChange={(e) => setP('roles', e.target.value.split('\n').map((s) => s.trim()).filter(Boolean))} />
                        </div>
                        <div className="form-group">
                            <label>الشريط المتحرّك (سطر لكل كلمة)</label>
                            <textarea rows={4} value={(profile.skills || []).join('\n')}
                                      onChange={(e) => setP('skills', e.target.value.split('\n').map((s) => s.trim()).filter(Boolean))} />
                        </div>
                        <div className="form-group">
                            <label>البطاقات الثلاث (عنوان | وصف)</label>
                            <textarea rows={4} value={(profile.facts || []).map((f) => `${f.k} | ${f.v}`).join('\n')}
                                      onChange={(e) => setP('facts', e.target.value.split('\n').map((l) => {
                                          const [k, ...rest] = l.split('|');
                                          return { k: (k || '').trim(), v: rest.join('|').trim() };
                                      }).filter((f) => f.k))} />
                        </div>
                    </div>

                    <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', margin: '10px 0 18px' }}>
                        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                            <input type="checkbox" checked={profile.available !== false}
                                   onChange={(e) => setP('available', e.target.checked)} />
                            إظهار شارة «متاح للتعاون»
                        </label>
                        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                            <input type="checkbox" checked={profile.showProject !== false}
                                   onChange={(e) => setP('showProject', e.target.checked)} />
                            إظهار قسم المشروع
                        </label>
                    </div>

                    <button className="btn-action" disabled={busy || uploading} onClick={saveProfile}>
                        {busy ? '⏳' : '💾 حفظ الملف الشخصي'}
                    </button>
                </div>
            )}
        </div>
    );
}
