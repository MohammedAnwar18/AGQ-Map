/* صفحة المؤسِّس — /founder
   صفحةٌ مستقلّةٌ بلا هيكل التطبيق (لها شريطُها وتذييلُها)، تقرأ محتواها من
   /api/founder. التحريرُ كلُّه في لوحة الإدارة، وهذه للعرض وحدها. */
import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Link, useParams, useLocation, useNavigate } from 'react-router-dom';
import api from '../services/api';
import { useAdmin, PostDialog, ProfileDialog } from './FounderEdit';
import './FounderPage.css';

/* ───────────────────────── أدوات ───────────────────────── */

/* عشوائيٌّ ببذرة: الغلافُ نفسُه للمقال نفسِه في كلّ زيارة */
const rng = (seed) => { let s = (seed >>> 0) || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; };

const contours = (seed, w, h, rings = 9, step = 26) => {
    const r = rng(seed); let out = '';
    const cx = w * (0.25 + r() * 0.5), cy = h * (0.25 + r() * 0.5);
    const ph = [...Array(5)].map(() => r() * 6.28);
    for (let k = 1; k <= rings; k++) {
        const R = k * step; let d = '';
        for (let j = 0; j <= 48; j++) {
            const a = (j / 48) * 6.2832;
            const n = 1 + 0.18 * Math.sin(3 * a + ph[0] + k * 0.3) + 0.1 * Math.sin(5 * a + ph[1]) + 0.06 * Math.sin(7 * a + ph[2] + k * 0.2);
            d += (j ? 'L' : 'M') + (cx + Math.cos(a) * R * n * 1.25).toFixed(1) + ' ' + (cy + Math.sin(a) * R * n).toFixed(1);
        }
        out += `<path d="${d}Z" stroke-width="${k % 4 === 0 ? 1.6 : 0.8}"/>`;
    }
    return out;
};

const L = 'ar-u-nu-latn';
const fDay = new Intl.DateTimeFormat(L, { weekday: 'long' });
const fDate = new Intl.DateTimeFormat(L, { day: 'numeric', month: 'long', year: 'numeric' });
const fTime = new Intl.DateTimeFormat(L, { hour: 'numeric', minute: '2-digit' });
const fShort = new Intl.DateTimeFormat(L, { day: 'numeric', month: 'short', year: 'numeric' });

const wordsOf = (p) => String(p.body || '').trim().split(/\s+/).filter(Boolean).length;
const minsOf = (p) => Math.max(1, Math.round(wordsOf(p) / 180));
const readTime = (p) => { const m = minsOf(p); return m === 1 ? 'دقيقة واحدة' : m === 2 ? 'دقيقتان' : m + (m <= 10 ? ' دقائق' : ' دقيقة'); };
const wasEdited = (p) => p.updated - p.created > 60e3;
const short = (u) => String(u || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

/* التوثيقُ العلميّ — منشوراتٌ بمعرّفٍ رقميٍّ دائم (DOI). لإضافة منشورٍ جديد يكفي عنصرٌ هنا. */
const PUBLICATIONS = [{
    title: 'PalNovaa Engine – AI-Powered Geospatial Application Development Engine',
    kind: 'Technical Report',
    venue: 'Zenodo',
    authors: 'Mohammed Housheya',
    year: 2026,
    date: '2026-12-04',
    doi: '10.5281/zenodo.24848059',
    url: 'https://zenodo.org/records/24848059',
    license: 'CC BY 4.0',
    abstract: 'ورقةٌ تقنيّة تصف المحرّك: خطَّ البناء الوكيليّ متعدّد النماذج (تخطيط، تصميم، كتابة كود، مراجعة جودة)، وقدراتِه الجغرافيّة، ومصادرَ البيانات، ونموذجَ النشر المعزول.',
}];
const citeOf = (x) => `${x.authors.split(' ').slice(-1)[0]}, ${x.authors[0]}. (${x.year}). ${x.title} [${x.kind}]. ${x.venue}. https://doi.org/${x.doi}`;

const Icon = ({ n, style }) => (
    <svg className="i" style={style} aria-hidden="true"><use href={`#fdr-${n}`} /></svg>
);

/* ───────────────────────── مكوّنات صغيرة ───────────────────────── */

const Topo = ({ seed, stroke }) => (
    <svg className="lines" viewBox="0 0 440 250" preserveAspectRatio="xMidYMid slice" fill="none"
         stroke={stroke} aria-hidden="true"
         dangerouslySetInnerHTML={{ __html: contours(seed, 440, 250, 10, 22) }} />
);

const Cover = ({ post }) => {
    if (post.img) return <img src={post.img} alt="" loading="lazy" />;
    const marks = ['MH', 'GIS', 'AI', '</>', '{ }'];
    return (
        <div className="ph">
            <b className="en">{marks[(post.seed || 1) % 5]}</b>
            <span>{post.cat || 'مقال'}</span>
        </div>
    );
};

const Meta = ({ p }) => (
    <>
        <span><Icon n="cal" />{fShort.format(p.created)}</span>
        <span><Icon n="clock" />{fTime.format(p.created)}</span>
        <span><Icon n="book" />{readTime(p)} قراءة</span>
        {wasEdited(p) && <span><Icon n="edit" />عُدّل {fShort.format(p.updated)}</span>}
    </>
);

/* تنسيقٌ داخل السطر: **نصّ** ← عريض. يعمل في الفقرات والعناوين والاقتباسات والقوائم.
   نجمتان بلا إغلاقٍ تبقيان نصّاً كما هما، فلا يختفي شيءٌ ممّا كُتب. */
const inline = (s) => String(s).split(/(\*\*[^*\n]+?\*\*)/g).map((part, i) =>
    (/^\*\*[^*\n]+\*\*$/.test(part) ? <strong key={i}>{part.slice(2, -2)}</strong> : part));

/* نصٌّ مبسّط: ## عنوان، > اقتباس، - قائمة، **عريض**، وسطرٌ فارغٌ يفصل الفقرات */
function RichBody({ text }) {
    const blocks = useMemo(() => {
        const out = []; let para = [], list = [];
        const flushP = () => { if (para.length) { out.push({ t: 'p', v: para.slice() }); para = []; } };
        const flushU = () => { if (list.length) { out.push({ t: 'ul', v: list.slice() }); list = []; } };
        for (const raw of String(text || '').split('\n')) {
            const l = raw.trim();
            if (!l) { flushP(); flushU(); }
            else if (/^##\s/.test(l)) { flushP(); flushU(); out.push({ t: 'h2', v: l.replace(/^##\s*/, '') }); }
            else if (/^>/.test(l)) { flushP(); flushU(); out.push({ t: 'q', v: l.replace(/^>\s?/, '') }); }
            else if (/^-\s/.test(l)) { flushP(); list.push(l.slice(2)); }
            else { flushU(); para.push(l); }
        }
        flushP(); flushU();
        return out;
    }, [text]);

    return (
        <div className="body">
            {blocks.map((b, i) => {
                if (b.t === 'h2') return <h2 key={i}>{inline(b.v)}</h2>;
                if (b.t === 'q') return <blockquote key={i}>{inline(b.v)}</blockquote>;
                if (b.t === 'ul') return <ul key={i}>{b.v.map((x, j) => <li key={j}>{inline(x)}</li>)}</ul>;
                return <p key={i}>{b.v.map((line, j) => <React.Fragment key={j}>{j > 0 && <br />}{inline(line)}</React.Fragment>)}</p>;
            })}
        </div>
    );
}

/* محرّرُ الكود المتحرّك في قسم المشروع */
function CodeWindow() {
    const [n, setN] = useState(0);
    const [termLines, setTermLines] = useState(0);
    const boxRef = useRef(null);
    const reduce = useMemo(() => matchMedia('(prefers-reduced-motion: reduce)').matches, []);

    const T = useMemo(() => [
        ['c', '// مثال توضيحي لفكرة المحرك'], ['p', '\n'],
        ['k', 'import'], ['p', ' { '], ['n', 'Engine'], ['p', ' } '], ['k', 'from'], ['p', ' '], ['s', '"@palnovaa/engine"'], ['p', ';\n\n'],
        ['k', 'const'], ['p', ' app = '], ['k', 'await'], ['p', ' Engine.'], ['fn', 'build'], ['p', '({\n'],
        ['p', '  prompt: '], ['s', '"اعرض المدارس ضمن 500 متر من الطرق"'], ['p', ',\n'],
        ['p', '  layers: ['], ['s', '"roads"'], ['p', ', '], ['s', '"schools"'], ['p', '],\n'],
        ['p', '  analysis: { type: '], ['s', '"buffer"'], ['p', ', distance: '], ['n', '500'], ['p', ' },\n'],
        ['p', '  output: '], ['s', '"web-map"'], ['p', '\n});\n\n'],
        ['k', 'await'], ['p', ' app.'], ['fn', 'deploy'], ['p', '();'],
    ], []);
    const total = useMemo(() => T.reduce((a, t) => a + t[1].length, 0), [T]);
    const OUT = ['$ npx palnovaa run build-app.ts', '✓ layers loaded', '✓ buffer analysis (500 m)', '✓ deployed'];

    useEffect(() => {
        if (reduce) { setN(total); setTermLines(OUT.length); return; }
        let alive = true, timer = null, running = false;
        const cycle = () => {
            if (!alive || running) return;
            running = true; setN(0); setTermLines(0);
            let i = 0;
            const type = () => {
                if (!alive) return;
                i += Math.random() < 0.3 ? 2 : 1;
                setN(Math.min(i, total));
                if (i < total) timer = setTimeout(type, 30);
                else {
                    let j = 0;
                    const term = () => {
                        if (!alive) return;
                        setTermLines(++j);
                        if (j < OUT.length) timer = setTimeout(term, 450);
                        else timer = setTimeout(() => { running = false; cycle(); }, 6000);
                    };
                    timer = setTimeout(term, 400);
                }
            };
            type();
        };
        const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) cycle(); }), { threshold: 0.35 });
        if (boxRef.current) io.observe(boxRef.current);
        return () => { alive = false; clearTimeout(timer); io.disconnect(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [total, reduce]);

    const { parts, lines, col } = useMemo(() => {
        const out = []; let c = 0, txt = '';
        for (const [k, t] of T) {
            if (c >= n) break;
            const part = t.slice(0, n - c); c += part.length; txt += part;
            out.push([k, part]);
        }
        const ls = txt.split('\n');
        return { parts: out, lines: ls, col: ls[ls.length - 1].length + 1 };
    }, [n, T]);

    return (
        <div className="win rv" ref={boxRef} aria-label="محرر كود يوضح فكرة PalNovaa Engine">
            <div className="win-bar"><i /><i /><i /><span>palnovaa-engine — Visual Studio Code</span></div>
            <div className="tabs"><b className="on">build-app.ts</b><b>engine.config.json</b><b>README.md</b></div>
            <div className="ide">
                <div className="act"><Icon n="files" /><Icon n="search" /><Icon n="branch" /><Icon n="layers" /></div>
                <div className="code">
                    <div className="ln">{lines.map((_, i) => i + 1).join('\n')}</div>
                    <pre className="src">
                        {parts.map(([k, t], i) => (k === 'p' ? <React.Fragment key={i}>{t}</React.Fragment> : <span key={i} className={k}>{t}</span>))}
                        {n < total && <span className="cur" />}
                    </pre>
                </div>
            </div>
            <div className="term">
                {OUT.slice(0, termLines).map((l, j) => (
                    <React.Fragment key={j}>
                        {j > 0 ? <><span className="ok">{l.slice(0, 1)}</span>{l.slice(1)}</> : l}
                        {'\n'}
                    </React.Fragment>
                ))}
            </div>
            <div className="sbar"><span>⎇ main</span><span>Ln {lines.length}, Col {col}</span><span>TypeScript</span></div>
        </div>
    );
}

/* ───────────────────────── الصفحة ───────────────────────── */

export default function FounderPage() {
    const { slug } = useParams();
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const view = slug ? 'post' : (pathname.startsWith('/founder/blog') ? 'blog' : 'home');

    const [profile, setProfile] = useState(null);
    const [posts, setPosts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [one, setOne] = useState(null);
    const [oneErr, setOneErr] = useState('');
    const [cat, setCat] = useState('الكل');
    const [query, setQuery] = useState('');
    const [open, setOpen] = useState(false);
    const [flip, setFlip] = useState(false);
    const [toast, setToast] = useState('');
    const toastT = useRef(null);
    const rootRef = useRef(null);   // وعاءُ التمرير — لا النافذة

    /* وضعُ التحرير */
    const { checked, admin } = useAdmin();
    const [postDlg, setPostDlg] = useState(null);   // null | {post|null}
    const [profDlg, setProfDlg] = useState(false);

    const say = useCallback((m) => {
        setToast(m); clearTimeout(toastT.current);
        toastT.current = setTimeout(() => setToast(''), 2200);
    }, []);

    /* تحميلٌ أوّليّ: الملفُّ الشخصيُّ وقائمةُ المقالات.
       ننتظر نتيجةَ فحص الدور، فالأدمنُ يرى المسودّاتِ أيضاً (all=1). */
    useEffect(() => {
        if (!checked) return;
        let alive = true;
        (async () => {
            try {
                const [p, l] = await Promise.all([
                    api.get('/founder/profile').catch(() => null),
                    api.get(`/founder/posts${admin ? '?all=1' : ''}`).catch(() => null),
                ]);
                if (!alive) return;
                if (p?.data?.profile) setProfile(p.data.profile);
                if (Array.isArray(l?.data?.posts)) setPosts(l.data.posts);
            } finally { if (alive) setLoading(false); }
        })();
        return () => { alive = false; };
    }, [checked, admin]);

    /* المقالُ المفرد — يُجلَب كاملاً بمعرّفه */
    useEffect(() => {
        if (!slug) { setOne(null); setOneErr(''); return; }
        let alive = true;
        setOne(null); setOneErr('');
        api.get(`/founder/posts/${encodeURIComponent(slug)}`)
            .then((r) => { if (alive) setOne(r.data.post); })
            .catch(() => { if (alive) setOneErr('المقال غير موجود.'); });
        return () => { alive = false; };
    }, [slug]);

    useEffect(() => { rootRef.current?.scrollTo({ top: 0, behavior: 'auto' }); }, [view, slug]);
    useEffect(() => { document.title = one?.title || 'محمد حوشية'; }, [one]);

    /* ظهورٌ تدريجيٌّ عند التمرير */
    useEffect(() => {
        const root = rootRef.current;
        if (!root) return undefined;
        const io = new IntersectionObserver((es) => es.forEach((e) => {
            if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
        }), { root, threshold: 0.12 });
        root.querySelectorAll('.rv:not(.in)').forEach((el) => io.observe(el));
        return () => io.disconnect();
    }, [view, loading, one, posts.length]);

    /* الأدوارُ المتبدّلة */
    const roles = profile?.roles?.length ? profile.roles : ['مؤسس PalNovaa Engine'];
    const [typed, setTyped] = useState('');
    useEffect(() => {
        if (view !== 'home') return;
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setTyped(roles[0]); return; }
        let alive = true, ri = 0, ci = 0, del = false, t = null;
        const tick = () => {
            if (!alive) return;
            const w = roles[ri % roles.length];
            setTyped(w.slice(0, ci));
            if (!del && ci < w.length) { ci++; t = setTimeout(tick, 70); }
            else if (!del) { del = true; t = setTimeout(tick, 1800); }
            else if (ci > 0) { ci--; t = setTimeout(tick, 35); }
            else { del = false; ri++; t = setTimeout(tick, 300); }
        };
        tick();
        return () => { alive = false; clearTimeout(t); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view, roles.join('|')]);

    const P = profile || {};
    /* العنوانُ الكبير: اسمٌ من كلمتين يبقى سطراً واحداً («محمد حوشية» يُقرأ
       هكذا)، وثلاثُ كلماتٍ فأكثر تُقسَم: ما قبل الأخيرة، ثمّ الأخيرة. */
    const nameLines = useMemo(() => {
        const w = String(P.name || 'محمد حوشية').trim().split(/\s+/).filter(Boolean);
        if (w.length <= 2) return [w.join(' ')];
        return [w.slice(0, -1).join(' '), w[w.length - 1]];
    }, [P.name]);
    const cats = useMemo(() => ['الكل', ...new Set(posts.map((p) => p.cat).filter(Boolean))], [posts]);
    const drafts = useMemo(() => posts.filter((p) => p.status === 'draft').length, [posts]);
    const list = useMemo(() => {
        const q = query.trim().toLowerCase();
        return posts.filter((p) => (cat === 'الكل' || p.cat === cat)
            && (!q || (p.title + ' ' + p.excerpt + ' ' + p.body).toLowerCase().includes(q)));
    }, [posts, cat, query]);

    const copyMail = async (e) => {
        e.preventDefault(); e.stopPropagation();
        try { await navigator.clipboard.writeText(P.email || ''); say('تم نسخ البريد'); }
        catch { say(P.email || ''); }
    };
    const copyCite = async (x) => {
        const c = citeOf(x);
        try { await navigator.clipboard.writeText(c); say('تم نسخ الاقتباس'); }
        catch { say(c); }
    };

    /* ما بعد الحفظ/الحذف: نُحدّث القائمةَ محلّيّاً بدل إعادة جلبِ كلّ شيء */
    const onSaved = (p, isNew) => {
        setPosts((list) => (isNew ? [p, ...list] : list.map((x) => (x.id === p.id ? p : x)))
            .sort((a, b) => b.created - a.created));
        if (one && one.id === p.id) setOne(p);
        setPostDlg(null);
        say(isNew ? 'نُشر المقال' : 'حُفظت التعديلات');
        if (isNew) navigate(`/founder/blog/${encodeURIComponent(p.slug)}`);
        else if (one && one.id === p.id && p.slug !== slug) navigate(`/founder/blog/${encodeURIComponent(p.slug)}`, { replace: true });
    };
    const onDeleted = (p) => {
        setPosts((list) => list.filter((x) => x.id !== p.id));
        setPostDlg(null);
        say('حُذف المقال');
        if (one && one.id === p.id) navigate('/founder/blog');
    };
    const logout = () => {
        localStorage.removeItem('token'); localStorage.removeItem('user');
        window.location.assign('/founder');
    };

    const go = (to) => (e) => { e.preventDefault(); setOpen(false); navigate(to); };
    const jump = (id) => (e) => {
        e.preventDefault(); setOpen(false);
        if (view !== 'home') { navigate('/founder'); setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 80); }
        else document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
    };

    return (
        <div className="fdr" ref={rootRef}>
            {/* ── أيقونات ── */}
            <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
                <symbol id="fdr-in" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M8 10v7M8 7v.01M12 17v-4a2 2 0 0 1 4 0v4M12 10v7" /></symbol>
                <symbol id="fdr-mail" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 7 8 6 8-6" /></symbol>
                <symbol id="fdr-gh" viewBox="0 0 24 24"><path d="M9 19c-4 1.5-4-2-6-2.5m12 4.5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12 12 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21" /></symbol>
                <symbol id="fdr-web" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></symbol>
                <symbol id="fdr-arr" viewBox="0 0 24 24"><path d="M19 12H5m6-6-6 6 6 6" /></symbol>
                <symbol id="fdr-cal" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></symbol>
                <symbol id="fdr-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></symbol>
                <symbol id="fdr-edit" viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" /></symbol>
                <symbol id="fdr-book" viewBox="0 0 24 24"><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5zM4 19a2 2 0 0 1 2-2h13" /></symbol>
                <symbol id="fdr-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></symbol>
                <symbol id="fdr-link" viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1" /></symbol>
                <symbol id="fdr-menu" viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h10" /></symbol>
                <symbol id="fdr-chat" viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4V5z" /></symbol>
                <symbol id="fdr-layers" viewBox="0 0 24 24"><path d="m12 3 9 5-9 5-9-5 9-5zM3 13l9 5 9-5" /></symbol>
                <symbol id="fdr-rocket" viewBox="0 0 24 24"><path d="M5 19c0-3 1-4 3-5l2 2c-1 2-2 3-5 3zM9 13l2 2 7-7c1-2 1-4 1-5-1 0-3 0-5 1l-7 7z" /></symbol>
                <symbol id="fdr-files" viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5zM14 3v5h5" /></symbol>
                <symbol id="fdr-branch" viewBox="0 0 24 24"><circle cx="6" cy="5" r="2" /><circle cx="6" cy="19" r="2" /><circle cx="18" cy="8" r="2" /><path d="M6 7v10M18 10c0 4-6 3-12 7" /></symbol>
                <symbol id="fdr-flip" viewBox="0 0 24 24"><path d="M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2M20 4v5h-5M4 20v-5h5" /></symbol>
            </svg>

            {/* ── الشريط ── */}
            <header className="nav">
                <div className="wrap">
                    <a className="brand" href="/founder" onClick={go('/founder')}>
                        <span className="mono en">{P.initials || 'MH'}</span>
                        <span>{P.name || 'محمد حوشية'}</span>
                    </a>
                    <nav className={`links${open ? ' open' : ''}`}>
                        <a href="/founder" className={view === 'home' ? 'on' : ''} onClick={jump('home')}>الرئيسية</a>
                        <a href="/founder#about" onClick={jump('about')}>عنّي</a>
                        {P.showProject !== false && <a href="/founder#project" onClick={jump('project')}>المشروع</a>}
                        <a href="/founder#research" onClick={jump('research')}>التوثيق</a>
                        <a href="/founder#contact" onClick={jump('contact')}>تواصل</a>
                        <a href="/founder/blog" className="blog" onClick={go('/founder/blog')}>المدونة</a>
                    </nav>
                    <button className="menu" aria-label="القائمة" aria-expanded={open}
                            onClick={() => setOpen((v) => !v)}><Icon n="menu" /></button>
                </div>
            </header>

            {/* ── شريطُ التحرير: لا يظهر إلّا لأدمنٍ مسجَّل ── */}
            {admin && (
                <div className="ebar">
                    <b><Icon n="edit" style={{ width: 17, height: 17 }} />وضعُ التحرير</b>
                    {drafts > 0 && <span className="epill">{drafts} مسودّة</span>}
                    <button className="ebtn" type="button" onClick={() => setProfDlg(true)}>تعديل الصفحة</button>
                    <button className="ebtn" type="button" onClick={() => setPostDlg({ post: null })}>+ مقال جديد</button>
                    {view === 'post' && one && (
                        <button className="ebtn" type="button" onClick={() => setPostDlg({ post: one })}>تعديل هذا المقال</button>
                    )}
                    <button className="ebtn sp" type="button" onClick={logout}>خروج</button>
                </div>
            )}

            {/* ══════════ الرئيسية ══════════ */}
            {view === 'home' && (
                <main>
                    <section className="hero" id="home">
                        <div className="wrap band">
                            <div>
                                {P.available !== false && (
                                    <span className="hello"><span className="dot" />{P.availableText || 'متاح للتعاون والمشاريع'}</span>
                                )}
                                <h1 className="name">
                                    {nameLines.map((lineTxt, i) => <span key={i}><i>{lineTxt}</i></span>)}
                                </h1>
                                {P.nameEn && <div className="ename en">{P.nameEn}</div>}
                                <div className="role"><b>{typed}</b></div>
                                {P.intro && <p className="intro">{P.intro}</p>}
                                <div className="cta">
                                    <a className="btn" href="/founder/blog" onClick={go('/founder/blog')}><Icon n="book" />اقرأ المدونة</a>
                                    {P.showProject !== false && (
                                        <a className="btn ghost" href="/founder#project" onClick={jump('project')}>مشروع {P.projectTitle || 'PalNovaa Engine'}</a>
                                    )}
                                </div>
                                <div className="socials">
                                    {P.linkedin && <a href={P.linkedin} target="_blank" rel="noopener noreferrer" aria-label="LinkedIn"><Icon n="in" /></a>}
                                    {P.github && <a href={P.github} target="_blank" rel="noopener noreferrer" aria-label="GitHub"><Icon n="gh" /></a>}
                                    {P.email && <a href={`mailto:${P.email}`} aria-label="البريد"><Icon n="mail" /></a>}
                                </div>
                            </div>
                            <div className="stage">
                                <div className={`card3d${flip ? ' flip' : ''}`} tabIndex={0} role="button"
                                     aria-label="اقلب بطاقة الأعمال"
                                     onClick={() => setFlip((v) => !v)}
                                     onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFlip((v) => !v); } }}>
                                    <div className="face front">
                                        <Topo seed={31} stroke="#fff" />
                                        <div className="fr-top">
                                            <div className="photo">
                                                {P.photo ? <img src={P.photo} alt="" /> : (P.initials || 'MH')}
                                            </div>
                                            <span className="chip">GIS · AI · WEB</span>
                                        </div>
                                        <div className="fr-bot">
                                            <h3>{P.name || 'محمد أنور حوشية'}</h3>
                                            {P.nameEn && <p className="en" style={{ textAlign: 'right' }}>{P.nameEn}</p>}
                                            <p>{P.tagline}</p>
                                        </div>
                                    </div>
                                    <div className="face back">
                                        <Topo seed={40} stroke="#000" />
                                        <h3>
                                            <span>تواصل معي</span>
                                            <span className="mono en" style={{ width: 34, height: 34, fontSize: 12, borderRadius: 10, background: '#0b0b0b', color: '#fff' }}>{P.initials || 'MH'}</span>
                                        </h3>
                                        <ul>
                                            {P.email && <li><Icon n="mail" /><span className="en">{P.email}</span></li>}
                                            {P.linkedin && <li><Icon n="in" /><span className="en">{short(P.linkedin)}</span></li>}
                                            {P.github && <li><Icon n="gh" /><span className="en">{short(P.github)}</span></li>}
                                            {P.website && <li><Icon n="web" /><span className="en">{P.website}</span></li>}
                                        </ul>
                                    </div>
                                </div>
                                <div className="hint"><Icon n="flip" style={{ width: 16, height: 16 }} />اضغط على البطاقة لقلبها</div>
                            </div>
                        </div>
                    </section>

                    {!!(P.skills || []).length && (
                        <div className="marq" aria-hidden="true">
                            <div>{[...P.skills, ...P.skills].map((s, i) => <span key={i}>{s}</span>)}</div>
                        </div>
                    )}

                    <section className="band" id="about">
                        <div className="wrap">
                            <div className="sh rv"><div><span className="tag">عنّي</span><h2>من أنا</h2></div></div>
                            <div className="about">
                                <div className="rv">
                                    {P.bio && <p className="bio">{P.bio}</p>}
                                    <div className="facts">
                                        {(P.facts || []).map((f, i) => (
                                            <div className="fact" key={i}><b>{f.k}</b><span>{f.v}</span></div>
                                        ))}
                                    </div>
                                </div>
                                <div className="uni rv">
                                    <div className="uni-logo">
                                        {P.uniLogo ? <img src={P.uniLogo} alt="" /> : <>شعار<br />الجامعة</>}
                                    </div>
                                    <div>
                                        <h3>{P.uniName || 'جامعة بيرزيت'}</h3>
                                        <p>{P.uniText}</p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </section>

                    {P.showProject !== false && (
                        <section className="band proj" id="project">
                            <div className="wrap">
                                <div className="sh rv"><div>
                                    <span className="tag">المشروع</span>
                                    <h2>{P.projectTitle || 'PalNovaa Engine'}</h2>
                                    <p>{P.projectDesc}</p>
                                </div></div>
                                <div className="pgrid">
                                    <div className="rv">
                                        <ul className="steps">
                                            <li><span className="ic"><Icon n="chat" /></span><div><h3>اكتب فكرتك</h3><p>وصف بلغة طبيعية، بدون كتابة كود.</p></div></li>
                                            <li><span className="ic"><Icon n="layers" /></span><div><h3>المحرك يبني</h3><p>طبقات، تحليل مكاني، واجهة وخريطة تفاعلية.</p></div></li>
                                            <li><span className="ic"><Icon n="rocket" /></span><div><h3>انشر وشارك</h3><p>تطبيق جاهز يعمل على الويب مباشرة.</p></div></li>
                                        </ul>
                                        <div className="cta">
                                            {P.github && <a className="btn" href={P.github} target="_blank" rel="noopener noreferrer"><Icon n="gh" />افتح على GitHub</a>}
                                            {P.projectUrl && <a className="btn ghost" href={P.projectUrl} target="_blank" rel="noopener noreferrer"><Icon n="web" />{short(P.projectUrl)}</a>}
                                        </div>
                                    </div>
                                    <CodeWindow />
                                </div>
                            </div>
                        </section>
                    )}

                    <section className="band" id="research">
                        <div className="wrap">
                            <div className="sh rv"><div>
                                <span className="tag">التوثيق العلمي</span>
                                <h2>منشورٌ علميٌّ موثّق</h2>
                                <p>الورقةُ التقنيّة للمحرّك منشورةٌ على Zenodo، المستودعِ العلميّ المفتوح التابع لـ CERN، بمعرّفٍ رقميٍّ دائم (DOI) يجعلها قابلةً للاقتباس ومحفوظةً على المدى الطويل.</p>
                            </div></div>
                            {PUBLICATIONS.map((x) => (
                                <article className="pub rv" key={x.doi}>
                                    <a className="pub-doc" href={x.url} target="_blank" rel="noopener noreferrer" aria-label="افتح الورقة على Zenodo">
                                        <div className="pub-page en">
                                            <span className="pub-kind">{x.kind}</span>
                                            <b>{x.title.split(' – ')[0]}</b>
                                            <small>{x.title.split(' – ')[1] || ''}</small>
                                            <i /><i /><i /><i className="s" />
                                            <span className="pub-foot">{x.authors} · {x.year}</span>
                                        </div>
                                    </a>
                                    <div className="pub-body">
                                        <div className="pub-meta">
                                            <span><Icon n="files" />{x.kind === 'Technical Report' ? 'ورقة تقنيّة' : x.kind}</span>
                                            <span><Icon n="cal" /><span className="en">{x.date}</span></span>
                                            <span><Icon n="book" />{x.venue}</span>
                                        </div>
                                        <h3 className="en">{x.title}</h3>
                                        <p className="pub-auth en">{x.authors}</p>
                                        <p className="pub-abs">{x.abstract}</p>
                                        <div className="pub-chips">
                                            <a className="pub-doi en" href={`https://doi.org/${x.doi}`} target="_blank" rel="noopener noreferrer"><b>DOI</b>{x.doi}</a>
                                            <span className="pub-chip en">{x.license}</span>
                                            <span className="pub-chip en">Open Access</span>
                                        </div>
                                        <div className="cta">
                                            <a className="btn" href={x.url} target="_blank" rel="noopener noreferrer"><Icon n="files" />اقرأ الورقة على Zenodo</a>
                                            <button className="btn ghost" type="button" onClick={() => copyCite(x)}><Icon n="link" />نسخ الاقتباس</button>
                                        </div>
                                    </div>
                                </article>
                            ))}
                        </div>
                    </section>

                    <section className="band" id="contact">
                        <div className="wrap">
                            <div className="sh rv"><div><span className="tag">تواصل</span><h2>لنتحدث</h2><p>بطاقاتي في مكان واحد. اختر الطريقة الأنسب لك.</p></div></div>
                            <div className="cards">
                                {P.linkedin && (
                                    <a className="bc dark rv" href={P.linkedin} target="_blank" rel="noopener noreferrer">
                                        <div className="top"><Icon n="in" /><span className="arrow"><Icon n="arr" /></span></div>
                                        <h3>LinkedIn</h3><p className="en" style={{ textAlign: 'right' }}>{short(P.linkedin)}</p>
                                    </a>
                                )}
                                {P.email && (
                                    <a className="bc rv" href={`mailto:${P.email}`}>
                                        <div className="top"><Icon n="mail" /></div>
                                        <h3>البريد الإلكتروني</h3><p className="en" style={{ textAlign: 'right' }}>{P.email}</p>
                                        <button className="copy" type="button" onClick={copyMail}>نسخ</button>
                                    </a>
                                )}
                                {P.github && (
                                    <a className="bc rv" href={P.github} target="_blank" rel="noopener noreferrer">
                                        <div className="top"><Icon n="gh" /><span className="arrow"><Icon n="arr" /></span></div>
                                        <h3>GitHub</h3><p className="en" style={{ textAlign: 'right' }}>{short(P.github)}</p>
                                    </a>
                                )}
                            </div>
                        </div>
                    </section>
                </main>
            )}

            {/* ══════════ المدونة ══════════ */}
            {view === 'blog' && (
                <main>
                    <section className="band bhead">
                        <div className="wrap row">
                            <div>
                                <span className="tag">المدونة</span><h1>مقالات وأفكار</h1>
                                <div className="stats">
                                    <span><b>{posts.length}</b>مقال منشور</span>
                                    <span><b>{Math.max(0, cats.length - 1)}</b>تصنيفات</span>
                                    {posts[0] && <span>آخر نشر: {fShort.format(posts[0].created)}</span>}
                                </div>
                            </div>
                            {admin && (
                                <button className="btn" type="button" onClick={() => setPostDlg({ post: null })}>
                                    <Icon n="edit" />مقال جديد
                                </button>
                            )}
                        </div>
                    </section>
                    <section className="band" style={{ paddingTop: 36 }}>
                        <div className="wrap">
                            <div className="tools">
                                <label className="search">
                                    <Icon n="search" />
                                    <input type="search" placeholder="ابحث في المقالات…" value={query}
                                           onChange={(e) => setQuery(e.target.value)} />
                                </label>
                                <div className="chips">
                                    {cats.map((c) => (
                                        <button key={c} type="button" className={c === cat ? 'on' : ''} onClick={() => setCat(c)}>{c}</button>
                                    ))}
                                </div>
                            </div>

                            {loading ? <div className="skel" /> : !list.length ? (
                                <div className="empty">
                                    {posts.length ? 'لا توجد مقالات تطابق البحث.' : 'لا توجد مقالات بعد.'}
                                </div>
                            ) : (
                                <>
                                    <div className="ewrap">
                                        {admin && (
                                            <div className="etools">
                                                <button type="button" onClick={() => setPostDlg({ post: list[0] })}>✏️ تعديل</button>
                                            </div>
                                        )}
                                        <Link className="feat rise" to={`/founder/blog/${encodeURIComponent(list[0].slug)}`}>
                                            <div className="cv"><Cover post={list[0]} /></div>
                                            <div className="tx">
                                                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                                    <span className="cat">{list[0].cat || 'عام'}</span>
                                                    {list[0].status === 'draft' && <span className="draft">مسودة</span>}
                                                </div>
                                                <h2>{list[0].title}</h2>
                                                <p>{list[0].excerpt}</p>
                                                <div className="meta foot"><Meta p={list[0]} /></div>
                                            </div>
                                        </Link>
                                    </div>
                                    <div className="grid">
                                        {list.slice(1).map((p, i) => (
                                            <div className="ewrap" key={p.id}>
                                                {admin && (
                                                    <div className="etools">
                                                        <button type="button" onClick={() => setPostDlg({ post: p })}>✏️ تعديل</button>
                                                    </div>
                                                )}
                                                <Link className="post rise" style={{ animationDelay: `${0.08 * (i + 1)}s`, height: '100%' }}
                                                      to={`/founder/blog/${encodeURIComponent(p.slug)}`}>
                                                    <div className="cv"><Cover post={p} /></div>
                                                    <div className="tx">
                                                        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                                            <span className="cat">{p.cat || 'عام'}</span>
                                                            {p.status === 'draft' && <span className="draft">مسودة</span>}
                                                        </div>
                                                        <h3>{p.title}</h3>
                                                        <p>{p.excerpt}</p>
                                                        <div className="meta foot"><Meta p={p} /></div>
                                                    </div>
                                                </Link>
                                            </div>
                                        ))}
                                    </div>
                                </>
                            )}
                        </div>
                    </section>
                </main>
            )}

            {/* ══════════ المقال ══════════ */}
            {view === 'post' && (
                <main>
                    <section className="band">
                        <article className="art">
                            <Link className="back-l" to="/founder/blog">
                                <Icon n="arr" style={{ transform: 'scaleX(-1)' }} />العودة للمدونة
                            </Link>
                            {oneErr ? <div className="empty">{oneErr}</div> : !one ? <div className="skel" /> : (
                                <>
                                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                        <span className="cat">{one.cat || 'عام'}</span>
                                        {one.status === 'draft' && <span className="draft">مسودة</span>}
                                    </div>
                                    <h1>{one.title}</h1>
                                    <div className="ameta">
                                        <div><small>تاريخ النشر</small><b>{fDay.format(one.created)}، {fDate.format(one.created)}</b></div>
                                        <div><small>ساعة النشر</small><b>{fTime.format(one.created)}</b></div>
                                        <div><small>آخر تعديل</small><b>{wasEdited(one) ? `${fDay.format(one.updated)}، ${fShort.format(one.updated)} · ${fTime.format(one.updated)}` : 'لم يُعدّل'}</b></div>
                                        <div><small>مدة القراءة</small><b>{readTime(one)} · {wordsOf(one)} كلمة</b></div>
                                    </div>
                                    <div className="cv"><Cover post={one} /></div>
                                    <RichBody text={one.body} />
                                    <div className="author">
                                        <div className="photo">{P.photo ? <img src={P.photo} alt="" /> : (P.initials || 'MH')}</div>
                                        <div><b>{P.name}</b><div className="lbl">{P.tagline}</div></div>
                                    </div>
                                    <div className="actions">
                                        {admin && (
                                            <button className="btn sm" type="button" onClick={() => setPostDlg({ post: one })}>
                                                <Icon n="edit" />تعديل المقال
                                            </button>
                                        )}
                                        <button className="btn ghost sm" type="button" onClick={async () => {
                                            try { await navigator.clipboard.writeText(window.location.href); say('تم نسخ رابط المقال'); }
                                            catch { say('انسخ الرابط من شريط العنوان'); }
                                        }}><Icon n="link" />نسخ الرابط</button>
                                    </div>
                                    {(() => {
                                        const i = posts.findIndex((p) => p.slug === one.slug);
                                        const prev = i >= 0 ? posts[i + 1] : null, next = i > 0 ? posts[i - 1] : null;
                                        if (!prev && !next) return null;
                                        return (
                                            <div className="actions" style={{ justifyContent: 'space-between', border: 0, marginTop: 10, paddingTop: 0 }}>
                                                {prev ? <Link className="btn ghost sm" to={`/founder/blog/${encodeURIComponent(prev.slug)}`}>← الأقدم: {prev.title.slice(0, 28)}…</Link> : <span />}
                                                {next && <Link className="btn ghost sm" to={`/founder/blog/${encodeURIComponent(next.slug)}`}>الأحدث: {next.title.slice(0, 28)}… →</Link>}
                                            </div>
                                        );
                                    })()}
                                </>
                            )}
                        </article>
                    </section>
                </main>
            )}

            <footer>
                <span>© {new Date().getFullYear()} {P.name || 'محمد أنور حوشية'}</span>
                <span className="en">GIS · AI · Web — Palestine</span>
                {checked && !admin && (
                    <Link to="/founder/login" style={{ opacity: .55, textDecoration: 'none' }}>دخول</Link>
                )}
            </footer>

            {admin && (
                <>
                    <PostDialog
                        open={!!postDlg}
                        post={postDlg?.post || null}
                        cats={cats.slice(1)}
                        onClose={() => setPostDlg(null)}
                        onSaved={onSaved}
                        onDeleted={onDeleted}
                    />
                    <ProfileDialog
                        open={profDlg}
                        profile={profile}
                        onClose={() => setProfDlg(false)}
                        onSaved={(p) => { setProfile(p); setProfDlg(false); say('حُفظت الصفحة'); }}
                    />
                </>
            )}

            <div className={`toast${toast ? ' show' : ''}`}>{toast}</div>
        </div>
    );
}
