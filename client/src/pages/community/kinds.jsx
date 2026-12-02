import React, { useEffect, useState } from 'react';
import { readView, writeView } from './api';

/* أيقوناتُ المجتمع وأنواعُ النشر — لكلّ نوعٍ شارتُه. العلاماتُ التجاريّة
   (GitHub، يوتيوب، LinkedIn) بأشكالها الرسميّة، والباقي خطوطٌ بلون الهويّة. */

const line = (d, extra) => (p) => (
    <svg viewBox="0 0 24 24" width={p.size || 18} height={p.size || 18} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...extra}>{d}</svg>
);
const solid = (d) => (p) => (
    <svg viewBox="0 0 24 24" width={p.size || 18} height={p.size || 18} fill="currentColor" aria-hidden="true"><path d={d} /></svg>
);

export const Icon = {
    github: solid('M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12'),
    youtube: solid('M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z'),
    linkedin: solid('M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 1 1 0-4.125 2.062 2.062 0 0 1 0 4.125zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z'),
    post: line(<><path d="M4 5h16v11H8l-4 4z" /><path d="M8 9h8M8 12.5h5" /></>),
    link: line(<><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1" /><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" /></>),
    file: line(<><path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z" /><path d="M14 3v5h5" /></>),
    cv: line(<><rect x="4" y="3" width="16" height="18" rx="2" /><circle cx="12" cy="9.5" r="2.6" /><path d="M7.5 17c.8-2.2 2.5-3.3 4.5-3.3s3.7 1.1 4.5 3.3" /></>),
    project: line(<><path d="M3 7.5 12 3l9 4.5-9 4.5z" /><path d="M3 12l9 4.5 9-4.5" /><path d="M3 16.5 12 21l9-4.5" /></>),
    frontend: line(<><path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" /></>),
    map: line(<><path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z" /><path d="M9 4v13.5M15 6.5V20" /></>),
    poster: line(<><rect x="4" y="3" width="16" height="18" rx="2" /><path d="m4 16 5-5 4 4 2.5-2.5L20 17" /><circle cx="15.5" cy="8" r="1.6" /></>),
    image: line(<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="m3 16 5-5 4 4 3-3 6 6" /><circle cx="15.5" cy="8.5" r="1.5" /></>),
    comment: line(<path d="M20 15a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2z" />),
    bell: line(<><path d="M18 16v-5a6 6 0 1 0-12 0v5l-2 2h16z" /><path d="M10 21h4" /></>),
    search: line(<><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>),
    plus: line(<path d="M12 5v14M5 12h14" />),
    close: line(<path d="M6 6l12 12M18 6 6 18" />),
    trash: line(<><path d="M4 7h16M10 11v6M14 11v6" /><path d="M6 7l1 13h10l1-13M9 7V4h6v3" /></>),
    edit: line(<><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m13.5 6.5 4 4" /></>),
    download: line(<path d="M12 4v11M7 10l5 5 5-5M5 20h14" />),
    external: line(<><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>),
    star: line(<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" />),
    fork: line(<><circle cx="6" cy="5" r="2" /><circle cx="18" cy="5" r="2" /><circle cx="12" cy="19" r="2" /><path d="M6 7v2a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V7M12 12v5" /></>),
    play: solid('M8 5v14l11-7z'),
    shield: line(<path d="M12 3 4.5 6v6c0 4.5 3.2 7.8 7.5 9 4.3-1.2 7.5-4.5 7.5-9V6z" />),
    globe: line(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" /></>),
    code: line(<path d="m8 8-4 4 4 4M16 8l4 4-4 4" />),
    eye: line(<><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" /></>),
    copy: line(<><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></>),
    attach: line(<path d="m20 11.5-8.2 8.2a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" />),
    back: line(<path d="M9 6l6 6-6 6" />),
    send: line(<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z" />),
};

/* أنواعُ النشر: التسمية، والأيقونة، ولونُ الشارة (المتغيّرُ في CSS) */
export const KINDS = [
    { id: 'post', label: 'منشور', hint: 'نصٌّ وصور', icon: Icon.post, tone: 'accent' },
    { id: 'link', label: 'رابط', hint: 'أيُّ رابطٍ ببطاقة معاينة', icon: Icon.link, tone: 'cream' },
    { id: 'youtube', label: 'يوتيوب', hint: 'فيديو يُشغَّل في مكانه', icon: Icon.youtube, tone: 'youtube' },
    { id: 'github', label: 'GitHub', hint: 'مستودعٌ أو حساب', icon: Icon.github, tone: 'github' },
    { id: 'project', label: 'مشروع', hint: 'ما بنيتَه ورابطُه', icon: Icon.project, tone: 'accent' },
    { id: 'frontend', label: 'واجهة أماميّة', hint: 'HTML · CSS · JS بمعاينةٍ حيّة', icon: Icon.frontend, tone: 'code' },
    { id: 'map', label: 'خريطة', hint: 'صورةُ خريطةٍ أو رابطُ مشروع', icon: Icon.map, tone: 'map' },
    { id: 'poster', label: 'بوستر', hint: 'تصميمٌ أو ملصق', icon: Icon.poster, tone: 'rust' },
    { id: 'file', label: 'ملفّ', hint: 'أيُّ نوعٍ من الملفّات', icon: Icon.file, tone: 'cream' },
    { id: 'cv', label: 'سيرة ذاتيّة', hint: 'ملفُّ السيرة + LinkedIn', icon: Icon.cv, tone: 'linkedin' },
];
export const KIND = Object.fromEntries(KINDS.map((k) => [k.id, k]));

export function KindBadge({ kind, compact }) {
    const k = KIND[kind] || KIND.post;
    const I = k.icon;
    return (
        <span className={`pnc-badge t-${k.tone}${compact ? ' compact' : ''}`} title={k.label}>
            <I size={compact ? 13 : 14} />
            {!compact && <span>{k.label}</span>}
        </span>
    );
}

/* أيقونةُ الملفّ حسب امتداده */
export function fileExt(name) { return ((String(name || '').match(/\.([A-Za-z0-9]{1,8})$/) || [])[1] || '').toUpperCase(); }
export function fmtSize(b) {
    if (!b) return '';
    if (b < 1024) return `${b} B`;
    if (b < 1048576) return `${(b / 1024).toFixed(0)} KB`;
    return `${(b / 1048576).toFixed(b < 10485760 ? 1 : 0)} MB`;
}
export const isImage = (f) => /^image\/(png|jpe?g|gif|webp|avif)$/i.test(f?.type || '') || /\.(png|jpe?g|gif|webp|avif)$/i.test(f?.name || '');
export const isPdf = (f) => /pdf/i.test(f?.type || '') || /\.pdf$/i.test(f?.name || '');
export const isVideo = (f) => /^video\/(mp4|webm|ogg)$/i.test(f?.type || '');

/* أدواتُ عرض الواجهة: لونُ الخلفيّة وتوسيطُ التصميم. */
export function usePreviewView() {
    const [view, setView] = useState(readView);
    useEffect(() => {
        const on = (e) => setView(e.detail);
        window.addEventListener('pnc-view', on);
        return () => window.removeEventListener('pnc-view', on);
    }, []);
    return [view, (patch) => writeView({ ...readView(), ...patch })];
}

const BG_OPTS = [['light', 'خلفيّة فاتحة'], ['dark', 'خلفيّة داكنة'], ['grid', 'خلفيّة شفّافة (مربّعات)']];
export function PreviewControls({ view, set }) {
    return (
        <div className="pnc-view-ctl">
            <div className="pnc-view-bg" role="group" aria-label="خلفيّة المعاينة">
                {BG_OPTS.map(([k, l]) => (
                    <button key={k} type="button" className={`sw-${k}${view.bg === k ? ' on' : ''}`} onClick={() => set({ bg: k })} title={l} aria-label={l} aria-pressed={view.bg === k} />
                ))}
            </div>
            <button type="button" className={`pnc-view-center${view.center ? ' on' : ''}`} onClick={() => set({ center: !view.center })} aria-pressed={view.center}
                title={view.center ? 'التصميمُ في المنتصف — اضغط لعرضه كما كُتب' : 'اعرض التصميم في المنتصف'}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="3" width="18" height="18" rx="3" /><rect x="8.5" y="8.5" width="7" height="7" rx="1.5" />
                </svg>
            </button>
        </div>
    );
}
