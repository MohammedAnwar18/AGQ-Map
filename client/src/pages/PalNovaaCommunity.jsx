import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import useEngineBranding from '../hooks/useEngineBranding';
import PostCard, { Avatar } from './community/PostCard';
import Composer, { CodeEditor } from './community/Composer';
import AdminPanel from './community/AdminPanel';
import { Icon, KINDS, KIND } from './community/kinds';
import { api, ago } from './community/api';
import './PalNovaaCommunity.css';

/* ============================================================================
   PalNovaa Community — /palnovaa-community
   شبكةٌ مفتوحة: يتصفّحها الجميع، وينشر ويعلّق فيها أصحابُ الحسابات.
   لا ملفّاتٍ شخصيّة ولا صداقات ولا إعجابات — المحتوى والنقاش فقط.

   الإشعاراتُ محلّيّة: ما دامت الصفحةُ مفتوحة تسأل الخادمَ عمّا جدّ منذ آخر
   زيارة (المحفوظة في المتصفّح)، وتعرضه في الجرس — لا بريدَ ولا دفع.
   ============================================================================ */
const SEEN_KEY = 'pnc_seen_at';
const ASIDE_KEY = 'pnc_aside';
const POLL_MS = 25000;
const FILTERS = [{ id: '', label: 'الكلّ', icon: Icon.globe }, ...KINDS.filter((k) => k.id !== 'poster').map((k) => (k.id === 'map' ? { id: 'visual', label: 'خرائط وبوسترات', icon: k.icon } : { id: k.id, label: k.label, icon: k.icon }))];

const readSeen = () => { try { return localStorage.getItem(SEEN_KEY) || ''; } catch { return ''; } };
const writeSeen = (v) => { try { localStorage.setItem(SEEN_KEY, v); } catch { /* */ } };

/* ملعبُ الواجهة الأماميّة: كلُّ زائرٍ يعدّل ويعاين نسختَه، وصاحبُ المنشور يحفظ */
function Playground({ post, onClose, onSaved, toast }) {
    const [code, setCode] = useState(post.meta?.code || { html: '', css: '', js: '' });
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        const onEsc = (e) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onEsc);
        return () => { window.removeEventListener('keydown', onEsc); };
    }, [onClose]);
    const save = async () => {
        setBusy(true);
        try { const d = await api(`/posts/${post.id}`, { method: 'PATCH', body: { code } }); onSaved(d.post); toast('حُفظ الكود'); onClose(); }
        catch (e) { toast(e.message, 'err'); }
        setBusy(false);
    };
    const download = () => {
        const html = `<!doctype html>\n<html lang="ar">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>${(post.title || 'PalNovaa').replace(/</g, '')}</title>\n<style>\n${code.css}\n</style>\n</head>\n<body>\n${code.html}\n<script>\n${code.js}\n</script>\n</body>\n</html>\n`;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
        a.download = `${(post.title || 'design').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60)}.html`;
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
    return (
        <div className="pnc-modal-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
            <div className="pnc-modal wide play" role="dialog" aria-modal="true" aria-labelledby="pnc-play-t">
                <div className="pnc-modal-head">
                    <span className="pnc-adm-ic"><Icon.frontend size={18} /></span>
                    <h2 id="pnc-play-t" dir="auto">{post.title || 'واجهة أماميّة'}</h2>
                    <button type="button" className="pnc-icon-btn" onClick={onClose} title="إغلاق"><Icon.close size={18} /></button>
                </div>
                <CodeEditor code={code} setCode={setCode} height={Math.max(320, Math.min(560, window.innerHeight - 260))} />
                <div className="pnc-form-foot">
                    <span className="pnc-form-note">{post.mine ? 'أنت صاحبُ التصميم — احفظ ليرى الجميعُ التعديل.' : 'تعديلاتُك تبقى عندك — جرّب بحرّيّة أو نزّلها ملفّاً.'}</span>
                    <div className="pnc-row">
                        <button type="button" className="pnc-btn ghost" onClick={() => setCode(post.meta?.code || { html: '', css: '', js: '' })}>استعادةُ الأصل</button>
                        <button type="button" className="pnc-btn ghost" onClick={download}><Icon.download size={15} /> تنزيل HTML</button>
                        {post.mine && <button type="button" className="pnc-btn" disabled={busy} onClick={save}>حفظ</button>}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function PalNovaaCommunity() {
    useEngineBranding(true, 'PalNovaa Community');
    const navigate = useNavigate();
    const location = useLocation();
    const { isAuthenticated, user } = useAuth();

    const [meta, setMeta] = useState({ limits: { fileMB: 25, files: 6 }, me: null, storage: true });
    const [posts, setPosts] = useState(null);
    const [more, setMore] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [filter, setFilter] = useState('');
    const [q, setQ] = useState('');
    const [qLive, setQLive] = useState('');
    const [composer, setComposer] = useState({ open: false, kind: null });
    const [admin, setAdmin] = useState({ open: false, user: null });
    const [play, setPlay] = useState(null);
    const [toasts, setToasts] = useState([]);
    const [focusPost, setFocusPost] = useState(null);     // منشورٌ مفتوحٌ من رابط ?post=
    const [notes, setNotes] = useState([]);               // الإشعاراتُ المحلّيّة
    const [unread, setUnread] = useState(0);
    const [bellOpen, setBellOpen] = useState(false);
    const [fresh, setFresh] = useState(0);                // منشوراتٌ جديدة لم تظهر في الخلاصة
    const sinceRef = useRef(readSeen() || new Date(Date.now() - 86400_000).toISOString());
    const bellRef = useRef(null);
    // العمودُ الجانبيّ الأيسر يُطوى إلى الحافّة ويُفتح — ويُتذكَّر الاختيار في هذا المتصفّح
    const [asideOpen, setAsideOpen] = useState(() => { try { return localStorage.getItem(ASIDE_KEY) !== '0'; } catch { return true; } });
    const toggleAside = () => setAsideOpen((v) => { try { localStorage.setItem(ASIDE_KEY, v ? '0' : '1'); } catch { /* */ } return !v; });
    const rootRef = useRef(null);                         // حاويةُ التمرير (الجسمُ ثابتٌ في هذا الموقع)
    const scrollToFeed = () => { const f = rootRef.current?.querySelector('.pnc-feed'); rootRef.current?.scrollTo({ top: Math.max(0, (f?.offsetTop || 0) - 80), behavior: 'smooth' }); };
    const seenIds = useRef(new Set());
    const notesBooted = useRef(false);

    const me = meta.me;
    const isAdmin = !!me?.admin;

    const toast = useCallback((text, kind = 'ok') => {
        const id = Math.random();
        setToasts((t) => [...t.slice(-2), { id, text, kind }]);
        setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
    }, []);

    // حالةُ الزائر والحدود
    useEffect(() => { api('/meta').then(setMeta).catch(() => {}); }, [isAuthenticated]);

    // الخلاصة
    const loadFeed = useCallback(async (reset = true) => {
        const params = new URLSearchParams();
        if (filter) params.set('kind', filter);
        if (qLive) params.set('q', qLive);
        if (!reset && posts?.length) params.set('before', posts[posts.length - 1].id);
        try {
            const d = await api(`/feed?${params}`);
            setPosts((cur) => (reset ? d.posts : [...(cur || []), ...d.posts]));
            setMore(d.more);
            if (reset) setFresh(0);
        } catch (e) { if (reset) setPosts([]); toast(e.message, 'err'); }
    }, [filter, qLive, posts, toast]);
    useEffect(() => { setPosts(null); loadFeed(true); }, [filter, qLive, isAuthenticated]);  // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { const t = setTimeout(() => setQLive(q.trim()), 400); return () => clearTimeout(t); }, [q]);

    // رابطُ منشورٍ بعينه
    useEffect(() => {
        const id = new URLSearchParams(location.search).get('post');
        if (!id) { setFocusPost(null); return; }
        api(`/posts/${parseInt(id, 10)}`).then((d) => setFocusPost(d.post)).catch((e) => toast(e.message, 'err'));
    }, [location.search, toast]);

    // الإشعاراتُ المحلّيّة: سؤالٌ دوريٌّ ما دامت الصفحةُ ظاهرة
    useEffect(() => {
        let alive = true, timer = 0;
        const tick = async () => {
            if (document.visibilityState === 'visible') {
                try {
                    const d = await api(`/updates?since=${encodeURIComponent(sinceRef.current)}`);
                    if (!alive) return;
                    const items = [
                        ...d.posts.map((p) => ({ id: `p${p.id}`, type: 'post', postId: p.id, at: p.createdAt, author: p.author, kind: p.kind, text: p.title })),
                        ...d.comments.map((c) => ({ id: `c${c.id}`, type: 'comment', postId: c.postId, at: c.createdAt, author: c.author, kind: c.postKind, text: c.body, postTitle: c.postTitle, onMine: c.onMine })),
                    ];
                    const add = items.filter((x) => !seenIds.current.has(x.id));
                    if (add.length) {
                        const firstRound = seenIds.current.size === 0 && !notesBooted.current;
                        add.forEach((x) => seenIds.current.add(x.id));
                        setNotes((cur) => [...add, ...cur].sort((x, y) => new Date(y.at) - new Date(x.at)).slice(0, 40));
                        setUnread((u) => u + add.length);
                        const np = add.filter((x) => x.type === 'post').length;
                        if (np && !firstRound) setFresh((f) => f + np);
                        const first = add[0];
                        if (!firstRound) toast(first.type === 'post' ? `منشورٌ جديد من ${first.author.name}` : `${first.author.name} علّق${first.onMine ? ' على منشورك' : ''}`, 'note');
                    }
                    notesBooted.current = true;
                    sinceRef.current = d.now;
                } catch { /* صامت — المحاولةُ التالية بعد قليل */ }
            }
            if (alive) timer = setTimeout(tick, POLL_MS);
        };
        tick();
        const onVis = () => { if (document.visibilityState === 'visible') { clearTimeout(timer); tick(); } };
        document.addEventListener('visibilitychange', onVis);
        return () => { alive = false; clearTimeout(timer); document.removeEventListener('visibilitychange', onVis); };
    }, [isAuthenticated, toast]);

    // عدّادُ غير المقروء في عنوان التبويب
    useEffect(() => {
        document.title = unread ? `(${unread}) PalNovaa Community` : 'PalNovaa Community';
    }, [unread]);
    useEffect(() => {
        if (!bellOpen) return undefined;
        const close = (e) => { if (!bellRef.current?.contains(e.target)) setBellOpen(false); };
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, [bellOpen]);
    const openBell = () => {
        setBellOpen((v) => !v);
        setUnread(0);
        writeSeen(new Date().toISOString());
    };
    // حين يغادر الزائر، يُحفظ أنّه رأى ما وصل حتى الآن
    useEffect(() => () => writeSeen(sinceRef.current), []);

    const needLogin = () => navigate('/login', { state: { from: `/palnovaa-community${location.search}` } });
    const startPost = (kind = null) => {
        if (!isAuthenticated) return needLogin();
        if (me?.ban) return toast(me.ban.message, 'err');
        setComposer({ open: true, kind });
    };
    const onPosted = (p) => {
        setComposer({ open: false, kind: null });
        setPosts((cur) => [p, ...(cur || [])]);
        toast('نُشر — شكراً لمشاركتك');
        scrollToFeed();
    };
    const onDelete = async (p) => {
        if (!window.confirm(p.mine ? 'حذفُ منشورك؟ لا تراجع.' : `حذفُ منشور ${p.author.name}؟`)) return;
        try {
            await api(`/posts/${p.id}`, { method: 'DELETE' });
            setPosts((cur) => cur.filter((x) => x.id !== p.id));
            if (focusPost?.id === p.id) setFocusPost(null);
            toast('حُذف المنشور');
        } catch (e) { toast(e.message, 'err'); }
    };
    const onUpdate = (p) => {
        setPosts((cur) => cur.map((x) => (x.id === p.id ? p : x)));
        if (focusPost?.id === p.id) setFocusPost(p);
    };
    const gotoNote = (n) => {
        setBellOpen(false);
        navigate(`/palnovaa-community?post=${n.postId}`);
        rootRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const cardProps = { me, isAdmin, onDelete, onUpdate, onNeedLogin: needLogin, onOpenPlayground: setPlay, onAdminUser: (u) => setAdmin({ open: true, user: u }), toast };
    const myName = user?.full_name || user?.username || '';

    return (
        <div className="pnc" dir="rtl" ref={rootRef}>
            {/* ─── الشريطُ العلويّ ─── */}
            <header className="pnc-top">
                <Link to="/palnovaa-community" className="pnc-brand" onClick={() => { setFilter(''); setQ(''); }}>
                    <span className="pnc-brand-mark"><Icon.globe size={20} /></span>
                    <span className="pnc-brand-name" dir="ltr"><b>PalNovaa</b> Community</span>
                </Link>
                <label className="pnc-search">
                    <Icon.search size={16} />
                    <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث في المجتمع…" aria-label="بحث" />
                    {q && <button type="button" onClick={() => setQ('')} aria-label="مسح"><Icon.close size={14} /></button>}
                </label>
                <div className="pnc-top-end">
                    <div className="pnc-bell-wrap" ref={bellRef}>
                        <button type="button" className={`pnc-icon-btn lg${bellOpen ? ' on' : ''}`} onClick={openBell} aria-label="الإشعارات" aria-expanded={bellOpen}>
                            <Icon.bell size={19} />
                            {unread > 0 && <span className="pnc-dot">{unread > 9 ? '9+' : unread}</span>}
                        </button>
                        {bellOpen && (
                            <div className="pnc-bell">
                                <div className="pnc-bell-head"><b>الإشعارات</b><small>ما جدَّ منذ زيارتك</small></div>
                                {!notes.length && <p className="pnc-empty-sm">لا جديدَ الآن — سنُعلمك هنا ما دامت الصفحةُ مفتوحة.</p>}
                                {notes.map((n) => (
                                    <button key={n.id} type="button" className="pnc-note" onClick={() => gotoNote(n)}>
                                        <Avatar author={n.author} size={34} />
                                        <span>
                                            <b>{n.author.name}</b>{' '}
                                            {n.type === 'post' ? <>نشر {KIND[n.kind]?.label || 'منشوراً'}</> : <>علّق {n.onMine ? 'على منشورك' : 'على منشورٍ تتابعه'}</>}
                                            {(n.text || n.postTitle) && <em dir="auto">«{(n.text || n.postTitle).slice(0, 70)}»</em>}
                                            <time>{ago(n.at)}</time>
                                        </span>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                    {isAdmin && <button type="button" className="pnc-icon-btn lg" onClick={() => setAdmin({ open: true, user: null })} title="إدارة المجتمع"><Icon.shield size={19} /></button>}
                    {isAuthenticated
                        ? <span className="pnc-me"><Avatar author={{ name: myName, pic: user?.profile_picture }} size={34} /><span className="pnc-me-name">{myName}</span></span>
                        : <button type="button" className="pnc-btn sm" onClick={needLogin}><span className="pnc-long">تسجيل الدخول</span><span className="pnc-short">دخول</span></button>}
                </div>
            </header>

            {/* ─── الواجهة ─── */}
            <section className="pnc-hero">
                <div className="pnc-hero-bg" aria-hidden="true" />
                <div className="pnc-hero-inner">
                    <div className="pnc-hero-text">
                        <span className="pnc-eyebrow">مجتمعُ PalNovaa</span>
                        <h1>شارك ما تبنيه.<br /><span>وتعلّم ممّا يبنيه غيرك.</span></h1>
                        <p>مشاريع، ومستودعات GitHub، وواجهاتٌ بكودها، وخرائطُ وبوسترات، وملفّاتٌ وسِيَرٌ ذاتيّة — في مكانٍ واحدٍ مفتوحٍ للجميع.</p>
                        <div className="pnc-row">
                            <button type="button" className="pnc-btn lg" onClick={() => startPost()}><Icon.plus size={18} /> انشر شيئاً</button>
                            {!isAuthenticated && <span className="pnc-hero-note">التصفّحُ بلا حساب · النشرُ والتعليقُ بحساب PalNovaa</span>}
                        </div>
                    </div>
                    <div className="pnc-hero-globe"><img src="/community-earth.webp" alt="" width="900" height="900" decoding="async" /></div>
                </div>
            </section>

            <div className={`pnc-layout${asideOpen ? '' : ' aside-off'}`}>
                {/* ─── التصنيفات ─── */}
                <aside className="pnc-side">
                    <nav className="pnc-filters" aria-label="أنواع المنشورات">
                        {FILTERS.map((x) => {
                            const I = x.icon;
                            return (
                                <button key={x.id || 'all'} type="button" className={filter === x.id ? 'on' : ''} onClick={() => setFilter(x.id)}>
                                    <I size={17} /><span>{x.label}</span>
                                </button>
                            );
                        })}
                    </nav>
                </aside>

                {/* ─── الخلاصة ─── */}
                <main className="pnc-feed">
                    <div className="pnc-composer-bar">
                        <Avatar author={isAuthenticated ? { name: myName, pic: user?.profile_picture } : { name: '؟' }} size={42} />
                        <button type="button" className="pnc-composer-input" onClick={() => startPost()}>
                            {isAuthenticated ? (me?.ban ? me.ban.message : `ماذا تبني اليوم${myName ? `، ${myName.split(' ')[0]}` : ''}؟`) : 'سجّل الدخول لتنشر في المجتمع'}
                        </button>
                        <div className="pnc-quick">
                            {[KIND.github, KIND.frontend, KIND.map, KIND.file].map((k) => {
                                const I = k.icon;
                                return <button key={k.id} type="button" className={`t-${k.tone}`} onClick={() => startPost(k.id)} title={k.label}><I size={18} /></button>;
                            })}
                        </div>
                    </div>

                    {fresh > 0 && (
                        <button type="button" className="pnc-fresh" onClick={() => { loadFeed(true); scrollToFeed(); }}>
                            {fresh === 1 ? 'منشورٌ جديد' : `${fresh} منشوراتٍ جديدة`} — اعرض
                        </button>
                    )}

                    {focusPost && (
                        <div className="pnc-focus">
                            <div className="pnc-focus-head">
                                <span>منشورٌ مشترَك</span>
                                <button type="button" onClick={() => navigate('/palnovaa-community')}>إغلاق <Icon.close size={14} /></button>
                            </div>
                            <PostCard key={`f${focusPost.id}`} post={focusPost} {...cardProps} highlight defaultOpen />
                        </div>
                    )}

                    {posts === null && [0, 1, 2].map((i) => <div key={i} className="pnc-card pnc-skel"><i /><i /><i /></div>)}
                    {posts?.length === 0 && (
                        <div className="pnc-empty">
                            <Icon.globe size={34} />
                            <b>{qLive || filter ? 'لا نتائج هنا' : 'كن أوّل من ينشر'}</b>
                            <p>{qLive || filter ? 'جرّب تصنيفاً آخر أو كلماتٍ أخرى.' : 'المجتمعُ ينتظر أوّل مشروعٍ أو فكرة.'}</p>
                            {!qLive && !filter && <button type="button" className="pnc-btn" onClick={() => startPost()}>انشر الآن</button>}
                        </div>
                    )}
                    {posts?.filter((p) => p.id !== focusPost?.id).map((p) => <PostCard key={p.id} post={p} {...cardProps} />)}
                    {more && (
                        <button type="button" className="pnc-more-btn" disabled={loadingMore} onClick={async () => { setLoadingMore(true); await loadFeed(false); setLoadingMore(false); }}>
                            {loadingMore ? <span className="pnc-spin" /> : 'المزيد'}
                        </button>
                    )}
                </main>

                {/* ─── عن المجتمع ─── */}
                <div className="pnc-aside-col">
                    <div className="pnc-rail">
                        <span className="pnc-rail-title">عن المجتمع</span>
                        <button type="button" className="pnc-aside-toggle" onClick={toggleAside} aria-expanded={asideOpen} aria-controls="pnc-aside" title={asideOpen ? 'طيُّ العمود' : 'إظهار العمود'}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
                        </button>
                        {!asideOpen && (
                            <div className="pnc-rail-kinds">
                                {KINDS.map((k) => {
                                    const I = k.icon;
                                    return <button key={k.id} type="button" onClick={() => startPost(k.id)} title={k.label} aria-label={k.label}><span className={`pnc-badge t-${k.tone} compact`}><I size={14} /></span></button>;
                                })}
                            </div>
                        )}
                    </div>
                {asideOpen && <aside className="pnc-aside" id="pnc-aside">
                    <div className="pnc-panel">
                        <h4>ماذا تنشر هنا؟</h4>
                        <ul className="pnc-kinds-list">
                            {KINDS.map((k) => {
                                const I = k.icon;
                                return <li key={k.id}><button type="button" onClick={() => startPost(k.id)}><span className={`pnc-badge t-${k.tone} compact`}><I size={13} /></span><span><b>{k.label}</b><small>{k.hint}</small></span></button></li>;
                            })}
                        </ul>
                    </div>
                    <div className="pnc-panel">
                        <h4>روحُ المجتمع</h4>
                        <ul className="pnc-rules">
                            <li>شارك ما يفيد: عملاً، أو سؤالاً، أو مصدراً.</li>
                            <li>النقدُ للعمل لا لصاحبه.</li>
                            <li>لا محتوى مسيئاً ولا ملفّاتٍ ضارّة — يُحذف ويوقَف صاحبُه.</li>
                        </ul>
                    </div>
                    <Link to="/palnovaa-engine" className="pnc-engine-link">
                        <img src="/palnovaa-engine-icon.svg" alt="" width="34" height="34" />
                        <span><b dir="ltr">PalNovaa Engine</b><small>ابنِ تطبيق GIS من وصف — ثمّ شاركه هنا</small></span>
                    </Link>
                </aside>}
                </div>
            </div>

            <Composer open={composer.open} initialKind={composer.kind} limits={meta.limits} onClose={() => setComposer({ open: false, kind: null })} onPosted={onPosted} toast={toast} />
            {isAdmin && <AdminPanel open={admin.open} focusUser={admin.user} onClose={() => setAdmin({ open: false, user: null })} toast={toast} onChanged={() => loadFeed(true)} />}
            {play && <Playground post={play} onClose={() => setPlay(null)} onSaved={onUpdate} toast={toast} />}

            <div className="pnc-toasts" aria-live="polite">
                {toasts.map((t) => <div key={t.id} className={`pnc-toast ${t.kind}`}>{t.kind === 'note' && <Icon.bell size={15} />}{t.text}</div>)}
            </div>
        </div>
    );
}
