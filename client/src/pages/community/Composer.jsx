import React, { useEffect, useRef, useState } from 'react';
import { Icon, KINDS, KIND, fileExt, fmtSize, isImage, usePreviewView, PreviewControls } from './kinds';
import { api, uploadFile, buildDoc, hostOf, isFullDoc, partsToFull, fullToParts } from './api';

/* نافذةُ النشر: اختيارُ النوع ثمّ حقولُه. الملفّاتُ تُرفع لحظةَ اختيارها
   (إلى التخزين مباشرةً) فيكون زرُّ «انشر» سريعاً. */

const ACCEPT = { post: 'image/*', project: 'image/*', map: 'image/*,.pdf,.geojson,.kml,.kmz,.zip,.tif,.tiff', poster: 'image/*,.pdf', cv: '.pdf,.doc,.docx,.odt,.rtf,.txt', file: '' };
const MULTI = { post: true, project: true, map: true, poster: true, file: true, cv: false };
const STARTER = {
    html: '<div class="card">\n  <h1>PalNovaa</h1>\n  <p>واجهةٌ أماميّة من المجتمع</p>\n  <button>ابدأ</button>\n</div>',
    css: 'body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0B0D10;font-family:system-ui;color:#E9E2DA}\n.card{padding:32px 40px;border-radius:18px;background:#15181d;border:1px solid #2A2F37;text-align:center}\nh1{color:#E0954F;margin:0 0 8px}\nbutton{margin-top:14px;padding:10px 22px;border:0;border-radius:10px;background:#E0954F;color:#0B0D10;font-weight:700;cursor:pointer}',
    js: "document.querySelector('button').onclick = () => alert('مرحباً من PalNovaa Community');",
};

// مثالٌ جاهز لوضع «صفحة HTML كاملة»: خريطة MapLibre.
const FULL_STARTER = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Display a map</title>
    <link rel="stylesheet" href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css">
    <script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
    <style>
        body { margin: 0; padding: 0; }
        html, body, #map { height: 100%; }
    </style>
</head>
<body>
<div id="map"></div>
<script>
    const map = new maplibregl.Map({
        container: 'map',
        style: 'https://demotiles.maplibre.org/style.json',
        center: [35.2, 31.9],
        zoom: 5
    });
    map.addControl(new maplibregl.NavigationControl());
</script>
</body>
</html>
`;

export function CodeEditor({ code, setCode, height = 280 }) {
    const full = isFullDoc(code);
    const [lang0, setLang] = useState('html');
    const lang = full ? 'html' : lang0;
    const toFull = () => { if (!full) setCode({ html: (code.html || code.css || code.js).trim() ? partsToFull(code) : FULL_STARTER, css: '', js: '' }); };
    const toParts = () => { if (full) setCode(fullToParts(code.html)); };
    const [view, setView] = usePreviewView();
    const [doc, setDoc] = useState(() => buildDoc(code, view));
    useEffect(() => { const t = setTimeout(() => setDoc(buildDoc(code, view)), 450); return () => clearTimeout(t); }, [code, view]);
    const onKey = (e) => {
        if (e.key !== 'Tab') return;
        e.preventDefault();
        const el = e.currentTarget, s = el.selectionStart, v = code[lang];
        setCode({ ...code, [lang]: `${v.slice(0, s)}  ${v.slice(el.selectionEnd)}` });
        requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = s + 2; });
    };
    return (
        <div className={`pnc-ide${full ? ' is-full' : ''}`} style={{ '--ide-h': `${height}px` }}>
            <div className="pnc-ide-side">
                <div className="pnc-ide-mode">
                    <div className="pnc-seg" role="tablist" aria-label="نوع الكود">
                        <button type="button" role="tab" aria-selected={!full} className={!full ? 'on' : ''} onClick={toParts}>HTML · CSS · JS</button>
                        <button type="button" role="tab" aria-selected={full} className={full ? 'on' : ''} onClick={toFull}>صفحة HTML كاملة</button>
                    </div>
                    {full && <button type="button" className="pnc-ide-ex" onClick={() => setCode({ html: FULL_STARTER, css: '', js: '' })} title="استبدال الكود بمثال خريطة MapLibre"><Icon.map size={14} /> مثال خريطة</button>}
                </div>
                <div className="pnc-fe-langs" dir="ltr">
                    {full
                        ? <span className="pnc-ide-file">index.html</span>
                        : [['html', 'HTML'], ['css', 'CSS'], ['js', 'JS']].map(([k, l]) => (
                            <button key={k} type="button" className={lang === k ? 'on' : ''} onClick={() => setLang(k)}>{l}</button>
                        ))}
                </div>
                <textarea className="pnc-ide-src" dir="ltr" spellCheck={false} value={code[lang]} onKeyDown={onKey}
                    onChange={(e) => setCode({ ...code, [lang]: e.target.value })} aria-label={`كود ${lang}`} />
            </div>
            <div className="pnc-ide-prev">
                <div className="pnc-ide-prev-bar"><span><Icon.eye size={14} /> معاينةٌ حيّة</span>{!full && <PreviewControls view={view} set={setView} />}</div>
                <iframe sandbox="allow-scripts allow-modals" srcDoc={doc} title="معاينة" />
            </div>
        </div>
    );
}

export default function Composer({ open, initialKind, limits, onClose, onPosted, toast }) {
    const [kind, setKind] = useState(null);
    const [f, setF] = useState({ title: '', body: '', url: '', linkedin: '', role: '', stack: '' });
    const [code, setCode] = useState(STARTER);
    const [files, setFiles] = useState([]);           // {id, name, size, type, progress, key?, error?, preview?}
    const [preview, setPreview] = useState(null);     // معاينةُ الرابط
    const [unfurling, setUnfurling] = useState(false);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    const fileRef = useRef(null);

    useEffect(() => {
        if (!open) return;
        setKind(initialKind || null); setF({ title: '', body: '', url: '', linkedin: '', role: '', stack: '' });
        setCode(STARTER); setFiles([]); setPreview(null); setErr(''); setBusy(false);
    }, [open, initialKind]);
    useEffect(() => {
        if (!open) return undefined;
        const onEsc = (e) => { if (e.key === 'Escape' && !busy) onClose(); };
        window.addEventListener('keydown', onEsc);
        return () => { window.removeEventListener('keydown', onEsc); };
    }, [open, busy, onClose]);

    // معاينةُ الرابط بعد توقّف الكتابة
    const needsUrl = ['link', 'youtube', 'github'].includes(kind) || (kind === 'project' && /github\.com/i.test(f.url));
    useEffect(() => {
        if (!needsUrl) { setPreview(null); return undefined; }
        const u = f.url.trim();
        if (u.length < 6) { setPreview(null); return undefined; }
        let alive = true;
        const t = setTimeout(async () => {
            setUnfurling(true);
            try { const d = await api('/unfurl', { method: 'POST', body: { url: u } }); if (alive) setPreview(d); }
            catch { if (alive) setPreview(null); }
            if (alive) setUnfurling(false);
        }, 650);
        return () => { alive = false; clearTimeout(t); };
    }, [f.url, needsUrl]);

    if (!open) return null;
    const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

    const pick = async (list) => {
        const arr = Array.from(list || []);
        if (!arr.length) return;
        const room = (MULTI[kind] ? limits.files : 1) - files.filter((x) => !x.error).length;
        if (room <= 0) { toast(`الحدُّ ${MULTI[kind] ? limits.files : 1} ملفّات`, 'err'); return; }
        for (const file of arr.slice(0, room)) {
            const id = Math.random().toString(36).slice(2);
            if (file.size > limits.fileMB * 1048576) { toast(`«${file.name}» أكبر من ${limits.fileMB}MB`, 'err'); continue; }
            const item = { id, name: file.name, size: file.size, type: file.type, progress: 0, preview: isImage(file) ? URL.createObjectURL(file) : '' };
            setFiles((x) => [...x, item]);
            uploadFile(file, (p) => setFiles((x) => x.map((y) => (y.id === id ? { ...y, progress: p } : y))))
                .then((up) => setFiles((x) => x.map((y) => (y.id === id ? { ...y, ...up, progress: 1 } : y))))
                .catch((e) => setFiles((x) => x.map((y) => (y.id === id ? { ...y, error: e.message } : y))));
        }
    };
    const removeFile = (id) => setFiles((x) => x.filter((y) => y.id !== id));
    const uploading = files.some((x) => !x.key && !x.error);

    const submit = async () => {
        setErr('');
        if (uploading) { setErr('انتظر حتى يكتمل رفعُ الملفّات.'); return; }
        setBusy(true);
        try {
            const body = { kind, title: f.title, body: f.body, url: f.url, linkedin: f.linkedin, role: f.role, stack: f.stack,
                files: files.filter((x) => x.key).map(({ key, name, type }) => ({ key, name, type })) };
            if (kind === 'frontend') body.code = code;
            const d = await api('/posts', { method: 'POST', body });
            onPosted(d.post);
        } catch (e) { setErr(e.message); }
        setBusy(false);
    };

    const k = KIND[kind];
    const showFiles = ['post', 'project', 'map', 'poster', 'file', 'cv'].includes(kind);
    const titleReq = kind === 'project' || kind === 'frontend';

    return (
        <div className="pnc-modal-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
            <div className={`pnc-modal${kind === 'frontend' ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="pnc-comp-t">
                <div className="pnc-modal-head">
                    {kind && <button type="button" className="pnc-icon-btn" onClick={() => setKind(null)} title="رجوع"><Icon.back size={18} /></button>}
                    <h2 id="pnc-comp-t">{k ? <>نشرُ {k.label}</> : 'ماذا تشارك اليوم؟'}</h2>
                    <button type="button" className="pnc-icon-btn" onClick={onClose} disabled={busy} title="إغلاق"><Icon.close size={18} /></button>
                </div>

                {!kind ? (
                    <div className="pnc-kind-grid">
                        {KINDS.map((x) => {
                            const I = x.icon;
                            return (
                                <button key={x.id} type="button" className={`pnc-kind t-${x.tone}`} onClick={() => setKind(x.id)}>
                                    <span className="pnc-kind-ic"><I size={22} /></span>
                                    <b>{x.label}</b>
                                    <small>{x.hint}</small>
                                </button>
                            );
                        })}
                    </div>
                ) : (
                    <div className="pnc-form">
                        {kind === 'cv' && (
                            <input className="pnc-in" value={f.role} onChange={set('role')} placeholder="مسمّاك أو تخصّصك (مثلاً: محلّل GIS)" maxLength={100} dir="auto" />
                        )}
                        {kind !== 'cv' && (
                            <input className="pnc-in" value={f.title} onChange={set('title')} maxLength={140} dir="auto"
                                placeholder={kind === 'project' ? 'اسمُ المشروع' : kind === 'frontend' ? 'عنوانُ التصميم أو المثال' : kind === 'map' ? 'عنوانُ الخريطة (اختياريّ)' : 'العنوان (اختياريّ)'} required={titleReq} />
                        )}
                        <textarea className="pnc-in" value={f.body} onChange={set('body')} rows={kind === 'post' ? 5 : 3} maxLength={8000} dir="auto"
                            placeholder={kind === 'post' ? 'اكتب ما تريد مشاركته…' : kind === 'cv' ? 'نبذةٌ قصيرة عنك (اختياريّ)' : 'وصفٌ أو تعليق (اختياريّ)'} />

                        {(['link', 'youtube', 'github', 'project', 'map'].includes(kind)) && (
                            <div className="pnc-url">
                                <span className="pnc-url-ic">{kind === 'youtube' ? <Icon.youtube size={17} /> : kind === 'github' ? <Icon.github size={17} /> : <Icon.link size={17} />}</span>
                                <input className="pnc-in" value={f.url} onChange={set('url')} dir="ltr" inputMode="url"
                                    placeholder={kind === 'youtube' ? 'https://youtu.be/…' : kind === 'github' ? 'https://github.com/user/repo' : kind === 'project' ? 'رابطُ المشروع أو المستودع (اختياريّ)' : kind === 'map' ? 'رابطُ الخريطة (اختياريّ) — مثل palnovaa.com/pe/…' : 'https://…'} />
                                {unfurling && <span className="pnc-spin" />}
                            </div>
                        )}
                        {preview && needsUrl && (
                            <div className="pnc-prev">
                                {preview.kind === 'youtube' && <div className="pnc-prev-yt"><img src={`https://i.ytimg.com/vi/${preview.meta.youtubeId}/mqdefault.jpg`} alt="" /><div><Icon.youtube size={16} /><b dir="auto">{preview.meta.title || 'فيديو يوتيوب'}</b><small dir="auto">{preview.meta.channel}</small></div></div>}
                                {preview.kind === 'github' && <div className="pnc-prev-gh"><Icon.github size={20} /><div><b dir="ltr">{preview.meta.github.fullName}</b><small dir="auto">{preview.meta.github.description || 'GitHub'}</small></div></div>}
                                {preview.kind === 'link' && <div className="pnc-prev-gh"><Icon.link size={18} /><div><b dir="auto">{preview.meta.og?.title || hostOf(preview.url)}</b><small dir="auto">{preview.meta.og?.description || hostOf(preview.url)}</small></div></div>}
                                {preview.kind !== kind && kind !== 'project' && <span className="pnc-prev-note">سيُنشر بشارة {KIND[preview.kind]?.label}</span>}
                            </div>
                        )}

                        {kind === 'project' && <input className="pnc-in" value={f.stack} onChange={set('stack')} dir="auto" placeholder="التقنيات، مفصولةً بفواصل: React, PostGIS, Leaflet" />}
                        {kind === 'cv' && (
                            <div className="pnc-url li">
                                <span className="pnc-url-ic"><Icon.linkedin size={16} /></span>
                                <input className="pnc-in" value={f.linkedin} onChange={set('linkedin')} dir="ltr" placeholder="رابطُ LinkedIn (اختياريّ)" inputMode="url" />
                            </div>
                        )}

                        {kind === 'frontend' && <CodeEditor code={code} setCode={setCode} />}

                        {showFiles && (
                            <div
                                className="pnc-drop"
                                onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('over'); }}
                                onDragLeave={(e) => e.currentTarget.classList.remove('over')}
                                onDrop={(e) => { e.preventDefault(); e.currentTarget.classList.remove('over'); pick(e.dataTransfer.files); }}
                            >
                                <input ref={fileRef} type="file" hidden multiple={MULTI[kind]} accept={ACCEPT[kind] || undefined} onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
                                <button type="button" className="pnc-drop-btn" onClick={() => fileRef.current?.click()}>
                                    <Icon.attach size={18} />
                                    {kind === 'cv' ? 'أرفق ملفّ السيرة' : kind === 'file' ? 'اختر ملفّات — أيُّ نوع' : kind === 'map' ? 'أرفق صورة الخريطة أو ملفّها' : kind === 'poster' ? 'أرفق البوستر' : 'أضف صوراً'}
                                </button>
                                <small>أو اسحبها إلى هنا · حتى {limits.fileMB}MB للملفّ{MULTI[kind] ? ` · ${limits.files} ملفّات` : ''}</small>
                                {files.length > 0 && (
                                    <div className="pnc-up-list">
                                        {files.map((x) => (
                                            <div key={x.id} className={`pnc-up${x.error ? ' err' : ''}`}>
                                                {x.preview ? <img src={x.preview} alt="" /> : <span className="pnc-file-ext" dir="ltr">{fileExt(x.name) || 'FILE'}</span>}
                                                <div className="pnc-up-meta">
                                                    <b dir="auto">{x.name}</b>
                                                    <small>{x.error || (x.key ? `${fmtSize(x.size)} · جاهز` : `${Math.round(x.progress * 100)}%`)}</small>
                                                    {!x.key && !x.error && <i style={{ width: `${Math.round(x.progress * 100)}%` }} />}
                                                </div>
                                                <button type="button" className="pnc-icon-btn sm" onClick={() => removeFile(x.id)} title="إزالة"><Icon.close size={14} /></button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        {err && <div className="pnc-err" role="alert">{err}</div>}
                        <div className="pnc-form-foot">
                            <span className="pnc-form-note">يظهر منشورُك للجميع باسمك.</span>
                            <button type="button" className="pnc-btn" onClick={submit} disabled={busy || uploading}>
                                {busy ? <span className="pnc-spin dark" /> : <Icon.send size={16} />} انشر
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
