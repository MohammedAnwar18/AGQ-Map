import React, { useEffect, useMemo, useState } from 'react';
import { Icon, KindBadge, fmtSize } from './kinds';
import { api, ago } from './api';
import { Avatar, RichText } from './PostCard';

/* لوحةُ إدارة المجتمع (للأدمن): الأرقام، وكلُّ من نشر أو علّق، وما نشره،
   والإيقافُ المؤقّت والحظرُ الدائم وحذفُ المحتوى. */
export default function AdminPanel({ open, focusUser, onClose, toast, onChanged }) {
    const [data, setData] = useState(null);
    const [q, setQ] = useState('');
    const [sel, setSel] = useState(null);           // المستخدمُ المفتوح
    const [content, setContent] = useState(null);
    const [busy, setBusy] = useState(false);

    const load = () => api('/admin/overview').then(setData).catch((e) => toast(e.message, 'err'));
    useEffect(() => { if (open) { load(); setSel(focusUser || null); } }, [open, focusUser]);  // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!sel) { setContent(null); return; }
        setContent(null);
        api(`/admin/users/${sel.id}`).then(setContent).catch((e) => toast(e.message, 'err'));
    }, [sel]);  // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!open) return undefined;
        const onEsc = (e) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onEsc);
        return () => window.removeEventListener('keydown', onEsc);
    }, [open, onClose]);

    const users = useMemo(() => {
        const list = data?.users || [];
        const s = q.trim().toLowerCase();
        return s ? list.filter((u) => `${u.name} ${u.username} ${u.email}`.toLowerCase().includes(s)) : list;
    }, [data, q]);
    const selRow = sel && (data?.users || []).find((u) => u.id === sel.id);

    if (!open) return null;

    const act = async (path, body, msg) => {
        setBusy(true);
        try { await api(path, { method: 'POST', body }); toast(msg); await load(); onChanged(); if (sel) setSel({ ...sel }); }
        catch (e) { toast(e.message, 'err'); }
        setBusy(false);
    };
    const suspend = () => {
        const days = window.prompt('مدّةُ الإيقاف بالأيّام:', '7');
        if (!days) return;
        const reason = window.prompt('السبب (يراه المستخدم):', '') ?? '';
        act(`/admin/users/${sel.id}/ban`, { kind: 'suspend', days: Number(days), reason }, `أُوقف ${sel.name} ${days} يوماً`);
    };
    const ban = () => {
        const reason = window.prompt(`حظرُ ${sel.name} من النشر والتعليق نهائيّاً. السبب:`, '');
        if (reason === null) return;
        const purge = window.confirm('حذفُ كلّ منشوراته وتعليقاته أيضاً؟\n(موافق = احذف، إلغاء = أبقِها)');
        act(`/admin/users/${sel.id}/ban`, { kind: 'ban', reason, purge }, purge ? 'حُظر وحُذف محتواه' : 'حُظر المستخدم');
    };
    const purge = () => {
        if (!window.confirm(`حذفُ كلّ منشورات ${sel.name} وتعليقاته؟ لا تراجع.`)) return;
        act(`/admin/users/${sel.id}/purge`, {}, 'حُذف المحتوى');
    };
    const delPost = async (p) => {
        if (!window.confirm('حذفُ هذا المنشور؟')) return;
        try { await api(`/posts/${p.id}`, { method: 'DELETE' }); setContent((c) => ({ ...c, posts: c.posts.filter((x) => x.id !== p.id) })); onChanged(); load(); }
        catch (e) { toast(e.message, 'err'); }
    };
    const delComment = async (c) => {
        try { await api(`/comments/${c.id}`, { method: 'DELETE' }); setContent((x) => ({ ...x, comments: x.comments.filter((y) => y.id !== c.id) })); onChanged(); load(); }
        catch (e) { toast(e.message, 'err'); }
    };

    const st = data?.stats;
    return (
        <div className="pnc-modal-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
            <div className="pnc-modal admin" role="dialog" aria-modal="true" aria-labelledby="pnc-adm-t">
                <div className="pnc-modal-head">
                    <span className="pnc-adm-ic"><Icon.shield size={18} /></span>
                    <h2 id="pnc-adm-t">إدارةُ المجتمع</h2>
                    <button type="button" className="pnc-icon-btn" onClick={onClose} title="إغلاق"><Icon.close size={18} /></button>
                </div>

                <div className="pnc-adm-stats">
                    <div><b>{st ? st.posts : '—'}</b><small>منشور</small></div>
                    <div><b>{st ? st.comments : '—'}</b><small>تعليق</small></div>
                    <div><b>{st ? st.postsToday : '—'}</b><small>منشوراتُ اليوم</small></div>
                    <div><b dir="ltr">{st ? fmtSize(st.bytes) || '0' : '—'}</b><small>ملفّاتٌ مخزّنة</small></div>
                    <div><b>{st ? st.banned : '—'}</b><small>موقوف / محظور</small></div>
                </div>

                <div className="pnc-adm-body">
                    <aside className="pnc-adm-users">
                        <div className="pnc-adm-search"><Icon.search size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث بالاسم أو البريد" /></div>
                        {!data && <div className="pnc-c-skel" />}
                        {users.map((u) => (
                            <button key={u.id} type="button" className={`pnc-adm-u${sel?.id === u.id ? ' on' : ''}`} onClick={() => setSel(u)}>
                                <Avatar author={u} size={34} />
                                <span className="pnc-adm-u-meta">
                                    <b>{u.name}</b>
                                    <small dir="ltr">{u.email || `@${u.username}`}</small>
                                    <small>{u.posts} منشور · {u.comments} تعليق · {ago(u.last)}</small>
                                </span>
                                {u.ban && <span className={`pnc-ban-tag ${u.ban.kind}`}>{u.ban.kind === 'ban' ? 'محظور' : 'موقوف'}</span>}
                            </button>
                        ))}
                        {data && !users.length && <p className="pnc-empty-sm">لا أحد بعد.</p>}
                    </aside>

                    <section className="pnc-adm-detail">
                        {!sel ? <div className="pnc-adm-hint"><Icon.shield size={30} /><p>اختر مستخدماً لترى كلَّ ما نشره وتديره.</p></div> : (
                            <>
                                <div className="pnc-adm-who">
                                    <Avatar author={sel} size={48} />
                                    <div>
                                        <b>{sel.name}</b>
                                        <small dir="ltr">{selRow?.email || sel.email || ''}{sel.username ? ` · @${sel.username}` : ''}</small>
                                        {selRow?.ban && (
                                            <small className="pnc-ban-line">
                                                {selRow.ban.kind === 'ban' ? 'محظورٌ نهائيّاً' : `موقوفٌ حتى ${new Date(selRow.ban.until).toLocaleDateString('ar-u-nu-latn')}`}
                                                {selRow.ban.reason ? ` — ${selRow.ban.reason}` : ''}
                                            </small>
                                        )}
                                    </div>
                                </div>
                                <div className="pnc-adm-actions">
                                    {selRow?.ban
                                        ? <button type="button" className="pnc-btn ghost" disabled={busy} onClick={() => act(`/admin/users/${sel.id}/unban`, {}, 'رُفع الإيقاف')}>رفعُ الإيقاف</button>
                                        : <>
                                            <button type="button" className="pnc-btn ghost" disabled={busy} onClick={suspend}>إيقافٌ مؤقّت</button>
                                            <button type="button" className="pnc-btn warn" disabled={busy} onClick={ban}>حظرٌ دائم</button>
                                        </>}
                                    <button type="button" className="pnc-btn danger" disabled={busy} onClick={purge}><Icon.trash size={15} /> حذفُ كلّ محتواه</button>
                                </div>

                                {!content ? <div className="pnc-c-skel" /> : (
                                    <>
                                        <h4>المنشورات ({content.posts.length})</h4>
                                        {content.posts.map((p) => (
                                            <div key={p.id} className="pnc-adm-item">
                                                <KindBadge kind={p.kind} compact />
                                                <div className="pnc-adm-item-main">
                                                    <a href={`/palnovaa-community?post=${p.id}`} target="_blank" rel="noopener noreferrer"><b dir="auto">{p.title || (p.body || p.url || '').slice(0, 80) || `منشور #${p.id}`}</b></a>
                                                    <small>{ago(p.createdAt)} · {p.comments} تعليق{p.files.length ? ` · ${p.files.length} ملفّ (${fmtSize(p.files.reduce((a, f) => a + (f.size || 0), 0))})` : ''}</small>
                                                    {p.files.length > 0 && <div className="pnc-adm-files">{p.files.map((f) => <a key={f.url} href={f.url} target="_blank" rel="noopener noreferrer" dir="auto">{f.name}</a>)}</div>}
                                                </div>
                                                <button type="button" className="pnc-icon-btn danger" onClick={() => delPost(p)} title="حذف"><Icon.trash size={15} /></button>
                                            </div>
                                        ))}
                                        {!content.posts.length && <p className="pnc-empty-sm">لا منشورات.</p>}
                                        <h4>التعليقات ({content.comments.length})</h4>
                                        {content.comments.map((c) => (
                                            <div key={c.id} className="pnc-adm-item">
                                                <span className="pnc-adm-c-ic"><Icon.comment size={14} /></span>
                                                <div className="pnc-adm-item-main">
                                                    <RichText text={c.body} className="pnc-c-text" />
                                                    <small>{ago(c.createdAt)} · على: <a href={`/palnovaa-community?post=${c.postId}`} target="_blank" rel="noopener noreferrer">{c.postTitle || `منشور #${c.postId}`}</a></small>
                                                </div>
                                                <button type="button" className="pnc-icon-btn danger" onClick={() => delComment(c)} title="حذف"><Icon.trash size={15} /></button>
                                            </div>
                                        ))}
                                        {!content.comments.length && <p className="pnc-empty-sm">لا تعليقات.</p>}
                                    </>
                                )}
                            </>
                        )}
                    </section>
                </div>
            </div>
        </div>
    );
}
