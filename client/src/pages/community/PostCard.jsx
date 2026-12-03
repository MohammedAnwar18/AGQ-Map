import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon, KindBadge, fileExt, fmtSize, isImage, isPdf, isVideo, usePreviewView, PreviewControls } from './kinds';
import { api, ago, hostOf, buildDoc, isFullDoc } from './api';

/* نصٌّ بروابطَ قابلةٍ للنقر وأسطرٍ محفوظة — بلا HTML من المستخدم أبداً */
export function RichText({ text, className = 'pnc-text' }) {
    if (!text) return null;
    const parts = String(text).split(/(https?:\/\/[^\s<>"']+)/g);
    return (
        <div className={className} dir="auto">
            {parts.map((p, i) => (/^https?:\/\//.test(p)
                ? <a key={i} href={p} target="_blank" rel="noopener noreferrer nofollow ugc" dir="ltr">{p.length > 60 ? `${p.slice(0, 57)}…` : p}</a>
                : <React.Fragment key={i}>{p}</React.Fragment>))}
        </div>
    );
}

export function Avatar({ author, size = 42 }) {
    const [bad, setBad] = useState(false);
    const initial = (author?.name || '؟').trim().charAt(0);
    if (author?.pic && !bad) return <img className="pnc-avatar" src={author.pic} alt="" width={size} height={size} style={{ width: size, height: size }} onError={() => setBad(true)} loading="lazy" />;
    return <span className="pnc-avatar pnc-avatar-ph" style={{ width: size, height: size, fontSize: size * 0.42 }}>{initial}</span>;
}

/* ───── محتوى كلّ نوع ───── */

function YouTube({ post }) {
    const [play, setPlay] = useState(false);
    const id = post.meta?.youtubeId;
    if (!id) return null;
    return (
        <div className="pnc-yt">
            {play
                ? <iframe src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`} title={post.meta?.title || 'YouTube'} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
                : (
                    <button type="button" className="pnc-yt-poster" onClick={() => setPlay(true)} aria-label="تشغيل الفيديو">
                        <img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" loading="lazy" />
                        <span className="pnc-yt-play"><Icon.play size={26} /></span>
                    </button>
                )}
            {(post.meta?.title || post.meta?.channel) && (
                <div className="pnc-yt-cap">
                    <Icon.youtube size={16} />
                    <span dir="auto">{post.meta.title}</span>
                    {post.meta.channel && <small dir="auto">{post.meta.channel}</small>}
                </div>
            )}
        </div>
    );
}

function GitHubCard({ gh, url }) {
    if (!gh) return null;
    return (
        <a className="pnc-gh" href={url} target="_blank" rel="noopener noreferrer nofollow ugc">
            <div className="pnc-gh-top">
                <span className="pnc-gh-logo"><Icon.github size={22} /></span>
                <div className="pnc-gh-name" dir="ltr">
                    {gh.repo ? <><span>{gh.owner}</span>/<b>{gh.repo}</b></> : <b>{gh.owner}</b>}
                </div>
                {gh.avatar && <img className="pnc-gh-av" src={gh.avatar} alt="" loading="lazy" />}
            </div>
            {gh.description && <p dir="auto">{gh.description}</p>}
            <div className="pnc-gh-stats" dir="ltr">
                {gh.language && <span><i className="pnc-gh-lang" />{gh.language}</span>}
                {gh.repo ? <><span><Icon.star size={14} />{gh.stars}</span><span><Icon.fork size={14} />{gh.forks}</span></>
                    : <span>{gh.repos} repositories</span>}
                {(gh.topics || []).slice(0, 4).map((t) => <span key={t} className="pnc-gh-topic">{t}</span>)}
            </div>
        </a>
    );
}

function LinkCard({ url, og }) {
    if (!url) return null;
    const host = hostOf(url);
    return (
        <a className={`pnc-link${og?.image ? ' has-img' : ''}`} href={url} target="_blank" rel="noopener noreferrer nofollow ugc">
            {og?.image && <img src={og.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
            <div className="pnc-link-body">
                <small dir="ltr"><Icon.link size={13} /> {og?.site || host}</small>
                <b dir="auto">{og?.title || host}</b>
                {og?.description && <p dir="auto">{og.description}</p>}
            </div>
        </a>
    );
}

function Files({ files, big }) {
    if (!files?.length) return null;
    const imgs = files.filter(isImage);
    const vids = files.filter(isVideo);
    const rest = files.filter((f) => !isImage(f) && !isVideo(f));
    return (
        <>
            {imgs.length > 0 && (
                <div className={`pnc-gallery n${Math.min(imgs.length, 4)}${big ? ' big' : ''}`}>
                    {imgs.slice(0, 4).map((f, i) => (
                        <a key={f.url} href={f.url} target="_blank" rel="noopener noreferrer">
                            <img src={f.url} alt={f.name} loading="lazy" />
                            {i === 3 && imgs.length > 4 && <span className="pnc-more">+{imgs.length - 4}</span>}
                        </a>
                    ))}
                </div>
            )}
            {vids.map((f) => <video key={f.url} className="pnc-video" src={f.url} controls preload="metadata" />)}
            {rest.map((f) => (
                <a key={f.url} className="pnc-file" href={f.url} target="_blank" rel="noopener noreferrer" download={f.name}>
                    <span className="pnc-file-ext" dir="ltr">{fileExt(f.name) || 'FILE'}</span>
                    <span className="pnc-file-meta"><b dir="auto">{f.name}</b><small dir="ltr">{fmtSize(f.size)}{isPdf(f) ? ' · PDF' : ''}</small></span>
                    <span className="pnc-file-dl"><Icon.download size={18} /></span>
                </a>
            ))}
        </>
    );
}

/* الواجهةُ الأماميّة: عرضٌ حيٌّ في إطارٍ معزول (بلا allow-same-origin)، والكود، وملعبٌ للتعديل */
export function FrontendView({ post, onOpenPlayground }) {
    const [tab, setTab] = useState('preview');
    const [max, setMax] = useState(false);                 // المعاينةُ بملء الشاشة
    const code = post.meta?.code || {};
    const full = isFullDoc(code);
    const langs = [['html', full ? 'index.html' : 'HTML'], ['css', 'CSS'], ['js', 'JS']].filter(([k]) => (code[k] || '').trim());
    const [lang, setLang] = useState(langs[0]?.[0] || 'html');
    const [view, setView] = usePreviewView();
    const doc = useMemo(() => buildDoc(code, view), [code, view]);
    useEffect(() => {
        if (!max) return undefined;
        const onEsc = (e) => { if (e.key === 'Escape') setMax(false); };
        window.addEventListener('keydown', onEsc);
        return () => window.removeEventListener('keydown', onEsc);
    }, [max]);
    const node = (
        <div className={`pnc-fe${full ? ' is-full' : ''}${max ? ' is-max' : ''}`} role={max ? 'dialog' : undefined} aria-modal={max || undefined}>
            <div className="pnc-fe-bar">
                <div className="pnc-fe-tabs">
                    <div className="pnc-seg">
                        <button type="button" className={tab === 'preview' ? 'on' : ''} onClick={() => setTab('preview')}><Icon.eye size={15} /> العرض</button>
                        <button type="button" className={tab === 'code' ? 'on' : ''} onClick={() => setTab('code')}><Icon.code size={15} /> الكود</button>
                    </div>
                    {full && <span className="pnc-fe-kind" dir="ltr" title="صفحة HTML كاملة تُعرض كما كُتبت">Full HTML</span>}
                </div>
                <div className="pnc-fe-tools">
                    {tab === 'preview' && !full && <PreviewControls view={view} set={setView} />}
                    {tab === 'preview' && (
                        <button type="button" className="pnc-view-center" onClick={() => setMax((v) => !v)} title={max ? 'تصغير (Esc)' : 'ملء الشاشة'} aria-pressed={max}>
                            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                {max ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
                            </svg>
                        </button>
                    )}
                    {!max && <button type="button" className="pnc-chip-btn" onClick={() => onOpenPlayground(post)}><Icon.edit size={15} /> عدّل وعاين</button>}
                </div>
            </div>
            {tab === 'preview'
                ? <iframe className="pnc-fe-frame" sandbox="allow-scripts" srcDoc={doc} title={post.title || 'معاينة'} loading="lazy" />
                : (
                    <div className="pnc-fe-code">
                        <div className="pnc-fe-langs" dir="ltr">
                            {langs.map(([k, l]) => <button key={k} type="button" className={lang === k ? 'on' : ''} onClick={() => setLang(k)}>{l}</button>)}
                            <button type="button" className="pnc-fe-copy" onClick={() => navigator.clipboard?.writeText(code[lang] || '')} title="نسخ"><Icon.copy size={14} /></button>
                        </div>
                        <pre dir="ltr"><code>{code[lang] || ''}</code></pre>
                    </div>
                )}
        </div>
    );
    // ملءُ الشاشة يُرسم على مستوى الصفحة (البطاقةُ تحوي تحويلاتٍ تحبس position:fixed)، ويبقى مكانُه في البطاقة محجوزاً.
    if (max) {
        const host = document.querySelector('.pnc') || document.body;
        return <><div className="pnc-fe-hold" />{createPortal(node, host)}</>;
    }
    return node;
}

function Body({ post, onOpenPlayground }) {
    const m = post.meta || {};
    switch (post.kind) {
        case 'youtube': return <><RichText text={post.body} /><YouTube post={post} /></>;
        case 'github': return <><RichText text={post.body} /><GitHubCard gh={m.github} url={post.url} /></>;
        case 'link': return <><RichText text={post.body} /><LinkCard url={post.url} og={m.og} /></>;
        case 'project': return (
            <>
                <RichText text={post.body} />
                {(m.stack || []).length > 0 && <div className="pnc-stack" dir="ltr">{m.stack.map((s) => <span key={s}>{s}</span>)}</div>}
                <Files files={post.files} big />
                {m.github ? <GitHubCard gh={m.github} url={post.url} /> : post.url && (
                    <a className="pnc-cta" href={post.url} target="_blank" rel="noopener noreferrer nofollow ugc"><Icon.external size={16} /> زيارة المشروع <small dir="ltr">{hostOf(post.url)}</small></a>
                )}
            </>
        );
        case 'cv': return (
            <>
                {m.role && <div className="pnc-cv-role" dir="auto">{m.role}</div>}
                <RichText text={post.body} />
                <Files files={post.files} />
                {m.linkedin && <a className="pnc-cta li" href={m.linkedin} target="_blank" rel="noopener noreferrer nofollow ugc"><Icon.linkedin size={16} /> الملفّ على LinkedIn</a>}
            </>
        );
        case 'frontend': return <><RichText text={post.body} /><FrontendView post={post} onOpenPlayground={onOpenPlayground} /></>;
        case 'map':
        case 'poster': return (
            <>
                <RichText text={post.body} />
                <Files files={post.files} big />
                {m.engineMap && post.url
                    ? <div className="pnc-embed"><iframe src={post.url} title={post.title || 'خريطة'} loading="lazy" sandbox="allow-scripts allow-same-origin allow-popups" /></div>
                    : post.url && <a className="pnc-cta" href={post.url} target="_blank" rel="noopener noreferrer nofollow ugc"><Icon.map size={16} /> فتح الخريطة <small dir="ltr">{hostOf(post.url)}</small></a>}
            </>
        );
        default: return (
            <>
                <RichText text={post.body} />
                <Files files={post.files} big />
                {post.url && (m.og ? <LinkCard url={post.url} og={m.og} /> : null)}
            </>
        );
    }
}

/* ───── التعليقات ───── */
function Comments({ post, me, onNeedLogin, onCount, isAdmin, toast }) {
    const [list, setList] = useState(null);
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const inputRef = useRef(null);
    useEffect(() => {
        let alive = true;
        api(`/posts/${post.id}/comments`).then((d) => alive && setList(d.comments)).catch(() => alive && setList([]));
        return () => { alive = false; };
    }, [post.id]);
    useEffect(() => { if (me) inputRef.current?.focus(); }, [me]);

    const send = async (e) => {
        e.preventDefault();
        if (!me) return onNeedLogin();
        const body = text.trim();
        if (!body || busy) return;
        setBusy(true);
        try {
            const d = await api(`/posts/${post.id}/comments`, { method: 'POST', body: { body } });
            setList((l) => [...(l || []), d.comment]); setText(''); onCount(1);
        } catch (err) { toast(err.message, 'err'); }
        setBusy(false);
    };
    const del = async (c) => {
        if (!window.confirm('حذفُ هذا التعليق؟')) return;
        try { await api(`/comments/${c.id}`, { method: 'DELETE' }); setList((l) => l.filter((x) => x.id !== c.id)); onCount(-1); }
        catch (err) { toast(err.message, 'err'); }
    };

    return (
        <div className="pnc-comments">
            {list === null && <div className="pnc-c-skel" />}
            {list?.map((c) => (
                <div key={c.id} className="pnc-c">
                    <Avatar author={c.author} size={32} />
                    <div className="pnc-c-bubble">
                        <div className="pnc-c-head"><b>{c.author.name}</b><time>{ago(c.createdAt)}</time></div>
                        <RichText text={c.body} className="pnc-c-text" />
                    </div>
                    {(c.mine || post.mine || isAdmin) && <button type="button" className="pnc-icon-btn sm" onClick={() => del(c)} title="حذف"><Icon.trash size={14} /></button>}
                </div>
            ))}
            {me?.ban ? <div className="pnc-banned-note">{me.ban.message}</div> : (
                <form className="pnc-c-form" onSubmit={send}>
                    <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000}
                        placeholder={me ? 'اكتب تعليقاً…' : 'سجّل الدخول لتعلّق'} onFocus={() => { if (!me) onNeedLogin(); }} dir="auto" />
                    <button type="submit" disabled={busy || (me && !text.trim())} aria-label="إرسال"><Icon.send size={17} /></button>
                </form>
            )}
        </div>
    );
}

/* ───── البطاقة ───── */
function PostCard({ post, me, isAdmin, onDelete, onUpdate, onNeedLogin, onOpenPlayground, onAdminUser, toast, highlight, defaultOpen }) {
    const [open, setOpen] = useState(!!defaultOpen);
    const [count, setCount] = useState(post.comments || 0);
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState({ title: post.title, body: post.body });
    const ref = useRef(null);
    useEffect(() => { setCount(post.comments || 0); }, [post.comments]);
    useEffect(() => { if (highlight) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [highlight]);

    const share = () => {
        const url = `${window.location.origin}/palnovaa-community?post=${post.id}`;
        navigator.clipboard?.writeText(url).then(() => toast('نُسخ رابطُ المنشور'), () => {});
    };
    const save = async () => {
        try { const d = await api(`/posts/${post.id}`, { method: 'PATCH', body: draft }); onUpdate(d.post); setEditing(false); toast('حُفظ التعديل'); }
        catch (err) { toast(err.message, 'err'); }
    };

    return (
        <article ref={ref} className={`pnc-card k-${post.kind}${highlight ? ' hl' : ''}`} id={`post-${post.id}`}>
            <header className="pnc-card-head">
                <Avatar author={post.author} />
                <div className="pnc-card-who">
                    <b>{post.author.name}</b>
                    <time dateTime={post.createdAt} title={new Date(post.createdAt).toLocaleString('ar-u-nu-latn')}>{ago(post.createdAt)}</time>
                </div>
                <KindBadge kind={post.kind} />
                <div className="pnc-card-tools">
                    <button type="button" className="pnc-icon-btn" onClick={share} title="نسخ الرابط"><Icon.link size={16} /></button>
                    {post.mine && post.kind !== 'file' && <button type="button" className="pnc-icon-btn" onClick={() => setEditing((v) => !v)} title="تعديل"><Icon.edit size={16} /></button>}
                    {isAdmin && !post.mine && <button type="button" className="pnc-icon-btn" onClick={() => onAdminUser(post.author)} title="إدارة الناشر"><Icon.shield size={16} /></button>}
                    {(post.mine || isAdmin) && <button type="button" className="pnc-icon-btn danger" onClick={() => onDelete(post)} title="حذف"><Icon.trash size={16} /></button>}
                </div>
            </header>

            {editing ? (
                <div className="pnc-edit">
                    <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="العنوان (اختياريّ)" maxLength={140} dir="auto" />
                    <textarea value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} rows={4} maxLength={8000} dir="auto" />
                    <div className="pnc-edit-row">
                        <button type="button" className="pnc-btn ghost" onClick={() => setEditing(false)}>إلغاء</button>
                        <button type="button" className="pnc-btn" onClick={save}>حفظ</button>
                    </div>
                </div>
            ) : (
                <div className="pnc-card-body">
                    {post.title && <h3 dir="auto">{post.title}</h3>}
                    <Body post={post} onOpenPlayground={onOpenPlayground} />
                </div>
            )}

            <footer className="pnc-card-foot">
                <button type="button" className={`pnc-foot-btn${open ? ' on' : ''}`} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
                    <Icon.comment size={17} />
                    {count > 0 ? <><b>{count}</b> {count === 1 ? 'تعليق' : count === 2 ? 'تعليقان' : count <= 10 ? 'تعليقات' : 'تعليقاً'}</> : 'علّق'}
                </button>
                {post.updatedAt && new Date(post.updatedAt) - new Date(post.createdAt) > 60000 && <span className="pnc-edited">عُدِّل</span>}
            </footer>
            {open && <Comments post={post} me={me} isAdmin={isAdmin} onNeedLogin={onNeedLogin} toast={toast} onCount={(d) => setCount((c) => Math.max(0, c + d))} />}
        </article>
    );
}

export default React.memo(PostCard);
