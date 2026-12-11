'use strict';
/* ============================================================================
   PalNovaa Design Intelligence — مخُّ التصميم في المحرّك
   ----------------------------------------------------------------------------
   يعمل قبل كتابة الكود وبعدها، وكلُّه حتميٌّ بلا أيّ نداء نموذج (كلفة صفر):
     analyze()  يفهم المشروع: نوعه، جمهوره، كثافته، شخصيّته البصريّة
     spec()     يولّد مواصفةَ تصميمٍ كاملة خاصّة بالمشروع (خطوط، سلالم، لوحة ألوان، ظلال، مكوّنات…)
     contract() يحوّل المواصفةَ والقواعدَ المختارة إلى نصٍّ مُلزِم يدخل طلبَ البناء
     audit()    يفحص الكودَ الناتج برمجيّاً ضدّ المواصفة والقواعد ويقترح إصلاحاتٍ محدّدة
     embed/read المواصفةُ تُحفظ داخل التطبيق نفسه، فتحكم كلَّ تعديلٍ لاحق
   المواصفةُ تكتب أسماءَ الرموز نفسها التي يعتمد عليها الاستوديو وكسوةُ الخريطة (--bg --surface --text --accent …).
   ============================================================================ */
const kb = require('./kb');
const { FONT_LIB, PERSONALITIES, COMPOSITIONS } = require('./personalities');
const base = require('../engine-design');   // اللوحةُ المضمونة التباين + عقدُ الخرائط

const VERSION = 1;
/* ---------------- أدوات ---------------- */
const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const pickBy = (arr, seed, salt = 0) => arr[(seed + salt * 7919) % arr.length];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function hsl(h, s, l) {
    h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}
function toHsl(hex) {
    const n = parseInt(hex.slice(1), 16); let r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
    if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
    return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}
const HEXRE = /^#[0-9a-f]{6}$/i;
const normHex = (h) => { h = String(h || '').trim().toLowerCase(); if (/^#[0-9a-f]{3}$/.test(h)) h = '#' + h.slice(1).split('').map((c) => c + c).join(''); return HEXRE.test(h) ? h : null; };

/* سُلّمُ درجاتٍ من 50 إلى 900 — الإضاءةُ وحدها تُطفئ الألوان، فنرفع التشبّعَ عند الطرفين،
   ونُدير الصبغةَ قليلاً نحو الأغمق/الأفتح إدراكيّاً (Refactoring UI) بدل إضاءةٍ فقط */
const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];
const LIGHT = [97, 93, 86, 76, 64, 52, 43, 35, 27, 19];
function ramp(h, s) {
    const toward = (l) => { const t = (52 - l) / 40; const darkTo = h > 60 && h < 300 ? 240 : 0; const lightTo = 60; const tgt = t > 0 ? darkTo : lightTo; let d = ((tgt - h + 540) % 360) - 180; return h + clamp(d, -12, 12) * Math.abs(t) * 0.6; };
    return LIGHT.map((l) => hsl(toward(l), clamp(s + (Math.abs(l - 52) / 45) * (s < 25 ? 4 : 14), 0, 100), l));
}
const NEUTRAL = { cool: [216, 16], warm: [34, 12], neutral: [220, 6] };

/* ---------------- ١) التحليل ---------------- */
const KINDS = {
    store: { name: 'متجر', test: /متجر|منتجات|سلّة|سلة|تسوّق|تسوق|اطلب|طلبات|بيع|أسعار|كتالوج|shop|store/i },
    portfolio: { name: 'موقعٌ شخصيّ / معرض أعمال', test: /شخصي|سيرة|portfolio|معرض أعمال|أعمالي|مصوّر|مصور|مصمّم|مصمم|فنان|كاتب|ملف تعريفي|cv/i },
    education: { name: 'منصّةٌ تعليميّة', test: /تعليم|دورة|دورات|دروس|درس|مدرسة|طلاب|طلّاب|اختبار|كورس|أكاديمية|جامعة|تدريب/i },
    dashboard: { name: 'لوحةُ بيانات', test: /لوحة|داشبورد|dashboard|مؤشّر|مؤشر|تحليل|إحصاء|احصاء|تقارير|kpi|رصد/i },
    system: { name: 'نظامُ إدارة', test: /نظام|إدارة|ادارة|فواتير|مخزون|حجوزات|مواعيد|موظّف|موظف|عملاء|crm|erp|صلاحيات|محاسبة/i },
    agent: { name: 'وكيلٌ ذكيّ', test: /وكيل|chatbot|شات|محادثة آلية|مساعد ذكي/i },
};
const DIV_KIND = { web: 'site', business: 'system', analytics: 'dashboard', agents: 'agent', education: 'education' };
const KIND_DEFAULT_P = { site: 'corporate', store: 'friendly', portfolio: 'minimal', education: 'friendly', dashboard: 'scientific', system: 'corporate', agent: 'tech', geo: 'scientific' };
const GEO_DIR_P = { emergency: 'tech', record: 'editorial', heritage: 'editorial', nature: 'friendly', services: 'formal', urban: 'creative', analyst: 'scientific', civic: 'formal', modern: 'minimal' };
const HUE_HINTS = [
    [/زيتون|زيت|أخضر|طبيع|بيئ|زراع|نبات|حديقة|شاي/i, 120], [/بحر|ماء|مياه|سباح|أزرق|سماء/i, 200], [/قهوة|بنّ|شوكولا|خشب|جلد/i, 25],
    [/ورد|زهور|وردي|عروس|أعراس|تجميل|مكياج/i, 340], [/طبّ|طبي|صحة|صحّة|عيادة|صيدل/i, 185], [/طعام|مطعم|أكل|برتقال/i, 18], [/ذهب|مجوهر/i, 40],
];
const AUD = [[/أطفال|طفل|روضة|حضانة/, 'الأطفال وأهاليهم'], [/طلاب|طلّاب|طالب/, 'الطلّاب'], [/موظّف|موظف|فريق/, 'فريق العمل الداخليّ'], [/مستثمر|شركات|b2b/i, 'الشركات وصنّاع القرار'],
    [/مواطن|سكّان|سكان|جمهور/, 'المواطنون'], [/زبائن|عملاء|زبون/, 'الزبائن'], [/باحث|أكاديمي/, 'الباحثون'], [/سيّاح|سياح|زوّار/, 'الزوّار والسيّاح']];

function analyze({ prompt = '', decisions = null, division = null, product = null, geo = false } = {}) {
    const text = String(prompt || ''), decT = (Array.isArray(decisions) ? decisions : []).map((d) => `${d && d.q || ''} ${d && d.a || ''}`).join(' ');
    const all = text + ' ' + decT;
    let kind = geo ? 'geo' : DIV_KIND[division] || null;
    if (!geo) {
        const k = Object.entries(KINDS).find(([, v]) => v.test.test(text));
        if (kind === 'site' || !kind) kind = k ? (kind === 'site' && ['system', 'dashboard', 'agent'].includes(k[0]) ? 'site' : k[0]) : (kind || (product ? 'site' : 'site'));
    }
    // الشخصيّة: درجاتٌ من المعجم (القراراتُ وزنُها أكبر لأنّها اختيارُ صاحب المشروع)
    const scores = {};
    for (const [id, p] of Object.entries(PERSONALITIES)) {
        const re = new RegExp(p.test.source, 'gi');
        scores[id] = (text.match(re) || []).length + 2 * (decT.match(re) || []).length;
    }
    if (/فاخر|راق[يٍ]|أنيق|فخم/.test(decT)) scores.luxury += 3;
    if (/مرح|ودود|ملوّن|مبهج/.test(decT)) scores.friendly += 3;
    if (/رسمي|مؤسّسي|مؤسسي/.test(decT)) scores.formal += 2;
    if (/بسيط|هادئ|نظيف/.test(decT)) scores.minimal += 2;
    if (/جريء|إبداعي|مختلف|فنّي/.test(decT)) scores.creative += 3;
    if (/أطفال|طفل|روضة|حضانة/.test(all)) scores.friendly += 2;   // الجمهورُ يغلب الموضوع: برمجةٌ للأطفال ودودةٌ لا تقنيّة
    if (/عيادة|مستشفى|طبّي|طبي|صحّ|صحة/.test(all)) scores.friendly += 1, scores.corporate += 1;
    let gdir = null;
    if (geo) { try { gdir = base.designSystem({ prompt: text, decisions }).dir.id; } catch { /* */ } }
    const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
    let personality = ranked[0][1] > 0 ? ranked[0][0] : (geo ? GEO_DIR_P[gdir] || 'scientific' : KIND_DEFAULT_P[kind] || 'minimal');
    // نوعٌ كثيف لا يأخذ شخصيّةً تسويقيّةً بحتة إلّا إن طُلبت صراحةً في القرارات
    if (['system', 'dashboard'].includes(kind) && ['luxury', 'creative', 'editorial'].includes(personality) && !/فاخر|إبداعي|جريء/.test(decT)) personality = kind === 'dashboard' ? 'scientific' : 'corporate';
    const second = ranked.find(([id, s]) => id !== personality && s > 0);
    const arabic = !/^[\x00-\x7F\s]+$/.test(text) || !text.trim();
    const dense = ['system', 'dashboard', 'geo'].includes(kind);
    const hueHint = (HUE_HINTS.find(([re]) => re.test(all)) || [])[1];
    const audience = (AUD.find(([re]) => re.test(all)) || [])[1] || ({ system: 'فريق العمل الداخليّ', dashboard: 'صنّاع القرار والمحلّلون', education: 'المتعلّمون', store: 'الزبائن', geo: 'المستخدمون الميدانيّون وصنّاع القرار' })[kind] || 'زوّار الموقع';
    return { kind, kindName: kind === 'site' ? 'موقع' : kind === 'geo' ? 'تطبيقٌ مكانيّ' : KINDS[kind] ? KINDS[kind].name : kind, personality, second: second ? second[0] : null, scores, arabic, lang: arabic ? 'ar' : 'en', dir: arabic ? 'rtl' : 'ltr', dense, audience, hueHint, seed: hash(text.trim() || 'x'), geoDir: gdir };
}

/* ---------------- ٢) المواصفة ---------------- */
const SHADOWS = {
    whisper: (d) => d ? ['0 1px 0 rgba(255,255,255,.04)', '0 2px 6px rgba(0,0,0,.35)', '0 8px 20px -6px rgba(0,0,0,.45)', '0 16px 32px -10px rgba(0,0,0,.5)', '0 28px 56px -16px rgba(0,0,0,.6)']
        : ['0 1px 1px rgba(28,25,23,.04)', '0 2px 6px -1px rgba(28,25,23,.06)', '0 8px 20px -6px rgba(28,25,23,.1)', '0 16px 32px -12px rgba(28,25,23,.14)', '0 28px 56px -18px rgba(28,25,23,.22)'],
    soft: (d) => d ? ['0 1px 2px rgba(0,0,0,.4)', '0 3px 8px -1px rgba(0,0,0,.45)', '0 8px 18px -4px rgba(0,0,0,.5),0 2px 4px rgba(0,0,0,.3)', '0 16px 32px -8px rgba(0,0,0,.55)', '0 28px 56px -12px rgba(0,0,0,.65)']
        : ['0 1px 2px rgba(16,24,40,.06)', '0 2px 6px -1px rgba(16,24,40,.08),0 1px 2px rgba(16,24,40,.04)', '0 8px 18px -4px rgba(16,24,40,.1),0 2px 4px -2px rgba(16,24,40,.05)', '0 16px 32px -8px rgba(16,24,40,.14),0 4px 8px -4px rgba(16,24,40,.06)', '0 28px 56px -12px rgba(16,24,40,.24)'],
    crisp: (d) => d ? ['0 0 0 1px rgba(255,255,255,.06)', '0 1px 3px rgba(0,0,0,.5),0 0 0 1px rgba(255,255,255,.05)', '0 6px 14px -4px rgba(0,0,0,.55),0 0 0 1px rgba(255,255,255,.06)', '0 12px 28px -8px rgba(0,0,0,.6)', '0 24px 48px -12px rgba(0,0,0,.7)']
        : ['0 0 0 1px rgba(16,24,40,.06)', '0 1px 3px rgba(16,24,40,.1),0 0 0 1px rgba(16,24,40,.04)', '0 6px 14px -4px rgba(16,24,40,.12)', '0 12px 28px -8px rgba(16,24,40,.16)', '0 24px 48px -12px rgba(16,24,40,.26)'],
    none: (d) => SHADOWS.whisper(d).map((s, i) => (i < 2 ? 'none' : s)),
    solid: (d, c) => [`2px 2px 0 ${c}`, `3px 3px 0 ${c}`, `5px 5px 0 ${c}`, '0 16px 32px -10px rgba(0,0,0,.25)', '0 28px 56px -14px rgba(0,0,0,.35)'],
};
const DENS = {
    airy: { ctl: 48, section: 'clamp(72px,11vw,144px)', gap: 24, side: 'clamp(300px,24vw,380px)', name: 'سخيّة' },
    balanced: { ctl: 44, section: 'clamp(56px,8vw,112px)', gap: 20, side: 'clamp(300px,24vw,380px)', name: 'متوازنة' },
    dense: { ctl: 36, section: 'clamp(24px,3vw,40px)', gap: 12, side: 'clamp(240px,20vw,300px)', name: 'كثيفة' },
};
const MOTION = { calm: { d: [160, 240, 380], ease: 'cubic-bezier(.25,.8,.25,1)', name: 'هادئة' }, brisk: { d: [110, 180, 280], ease: 'cubic-bezier(.2,.9,.3,1)', name: 'سريعة حاسمة' }, lively: { d: [180, 280, 440], ease: 'cubic-bezier(.22,1,.36,1)', name: 'حيويّة' } };

function fontHref(list) {
    const fam = [...new Set(list.filter((x) => x && FONT_LIB[x]))];
    return 'https://fonts.googleapis.com/css2?' + fam.map((x) => 'family=' + FONT_LIB[x].q).join('&') + '&display=swap';
}
const r1 = (x) => Math.round(x);

function spec(opts = {}) {
    const pr = opts.profile || analyze(opts);
    const P = PERSONALITIES[pr.personality];
    const seed = pr.seed;
    const dec = base.readDecisions(opts.decisions);
    const brand = opts.brand;
    /* الخطوط */
    let fonts = pickBy(P.fonts, seed, 1);
    if (pr.kind === 'geo' || pr.dense) fonts = { ...fonts, body: FONT_LIB[fonts.body] && !/Naskh/.test(fonts.body) ? fonts.body : 'IBM Plex Sans Arabic' };
    if (!pr.arabic && fonts.latin) fonts = { head: fonts.latin, body: 'Inter', latin: null };
    /* الألوان: هويّةٌ مستوردة ← ألوانُ قرار التصميم ← تلميحُ الموضوع ← صبغاتُ الشخصيّة */
    let theme = pickBy(P.theme, seed, 2);
    if (pr.dense && pr.kind !== 'geo') theme = P.theme[0];   // نظامٌ يُستعمل ساعاتٍ يوميّاً: فاتحٌ ما لم يُطلب غيره
    if (dec.theme) theme = dec.theme;
    let [h, s] = pickBy(P.hues, seed, 3);
    if (pr.hueHint != null && P.hues.length > 1 && !(dec.colors || (brand && brand.colors))) h = pr.hueHint;
    let source = 'personality', bg, surface, accent;
    const bc = brand && brand.useColors !== false && Array.isArray(brand.colors) ? brand.colors.map((c) => normHex(c && c.hex)).filter(Boolean) : [];
    if (bc.length) { [h, s] = toHsl(bc[0]); source = 'brand'; }
    else if (dec.colors) { [bg, surface, accent] = dec.colors.length >= 3 ? dec.colors : [dec.colors[0], dec.colors[0], dec.colors[1]]; [h, s] = toHsl(accent); source = 'decision'; }
    const primary = ramp(h, clamp(s, 8, 92));
    const [nh, ns] = pr.personality === 'luxury' && theme === 'light' ? [38, 16] : NEUTRAL[P.neutral];
    const gray = ramp(nh, ns).map((c, i) => (i === 0 ? hsl(nh, ns, 98) : c));
    if (source !== 'decision') {
        if (theme === 'dark') { bg = hsl(nh, ns + 4, 7); surface = hsl(nh, ns + 4, 11); accent = bc[0] || primary[4]; }
        else { bg = pr.personality === 'luxury' || P.neutral === 'warm' ? hsl(nh, ns + 8, 97) : gray[0]; surface = '#ffffff'; accent = bc[0] || primary[6]; }
        if (bc.length && brand.background && normHex(brand.background)) { bg = normHex(brand.background); }
    }
    const pal = base.buildPalette(bg, surface, accent);
    const shadow = SHADOWS[P.shadow](pal.dark, pal.text);
    /* الخطّ: سُلّمٌ عمليّ — المتنُ ثابت، والعناوينُ الكبيرة clamp تصغر على الهاتف أسرع */
    const t = P.type, bs = pr.dense ? Math.min(t.base, 15) : t.base, rr = pr.dense ? Math.min(t.ratio, 1.2) : t.ratio;
    const px = (n) => r1(bs * rr ** n);
    const scale = { xs: Math.max(12, r1(bs * 0.78)), sm: Math.max(13, r1(bs * 0.88)), md: bs, lg: px(1), xl: px(2), '2xl': px(3), '3xl': px(4), '4xl': px(5), '5xl': px(6) };
    const fluid = (k, minPx) => `clamp(${minPx}px,${(scale[k] / 14.4).toFixed(2)}vw,${scale[k]}px)`;
    const radius = pickBy(P.radius, seed, 4);
    const density = DENS[pr.dense ? 'dense' : P.density];
    const motion = MOTION[P.motion];
    const comps = pr.kind === 'geo' ? null : (() => {
        const list = pr.kind === 'store' ? ['catalog', 'lookbook', 'split-hero', 'full-bleed'] : pr.kind === 'dashboard' ? ['cockpit'] : pr.kind === 'system' ? ['app-shell'] : pr.kind === 'portfolio' ? ['index-list', 'asym-grid', 'editorial-split', 'type-led'] : P.compositions;
        const ok = list.filter((c) => P.compositions.includes(c) || ['cockpit', 'app-shell', 'catalog'].includes(c));
        const id = pickBy(ok.length ? ok : list, seed, 5);
        return { id, ...COMPOSITIONS[id] };
    })();
    if (dec.layout && comps) comps.desc = `${dec.layout} (قرارُ صاحب المشروع) — ${comps.desc}`;
    const signature = pickBy(P.signature, seed, 6);
    const contrast = { text: +base.contrast(pal.text, pal.surface).toFixed(1), text2: +base.contrast(pal['text-2'], pal.surface).toFixed(1), text3: +base.contrast(pal['text-3'], pal.surface).toFixed(1), accentText: +base.contrast(pal['accent-text'], pal.surface).toFixed(1), onAccent: +base.contrast(pal['on-accent'], pal.accent).toFixed(1) };
    const sp = { ...pr };
    delete sp.scores;
    return {
        v: VERSION, profile: sp,
        personality: { id: pr.personality, name: P.name, mood: P.mood, second: pr.second ? PERSONALITIES[pr.second].name : null, voice: P.voice },
        composition: comps, signature,
        fonts: { ...fonts, href: fontHref([fonts.head, fonts.body, fonts.latin]), headFeel: FONT_LIB[fonts.head] && FONT_LIB[fonts.head].feel, bodyFeel: FONT_LIB[fonts.body] && FONT_LIB[fonts.body].feel },
        type: { base: bs, ratio: rr, scale, fluid: { '3xl': fluid('3xl', Math.max(scale.xl, 22)), '4xl': fluid('4xl', Math.max(scale['2xl'], 26)), '5xl': fluid('5xl', Math.max(scale['2xl'] + 4, 30)) }, headWeight: t.headWeight, bodyWeight: 400, headLh: t.headLh, bodyLh: pr.arabic ? 1.75 : 1.6, measure: pr.arabic ? '62ch' : '68ch', latinTrack: !!t.track },
        colors: { theme: pal.dark ? 'dark' : 'light', source, primary, gray, roles: Object.fromEntries(['bg', 'surface', 'surface-2', 'surface-3', 'line', 'line-strong', 'text', 'text-2', 'text-3', 'accent', 'accent-hover', 'accent-soft', 'accent-text', 'on-accent', 'focus'].map((k) => [k, pal[k]])), semantic: { success: pal.success, warning: pal.warning, danger: pal.danger, info: pal.info }, cat: pal.cat, seq: pal.seq, div: pal.div, contrast },
        space: [4, 8, 12, 16, 20, 24, 32, 48, 64, 96, 128], section: density.section,
        radius: { sm: Math.max(0, radius - 4 > 0 ? radius - 4 : Math.min(radius, 2)), md: radius, lg: radius ? radius + 6 : 0, pill: radius >= 14 ? 999 : radius },
        shadow, shadowStyle: P.shadow,
        density: { id: pr.dense ? 'dense' : P.density, name: density.name, ctl: density.ctl, gap: density.gap, side: density.side },
        motion: { id: P.motion, name: motion.name, d: motion.d, ease: motion.ease },
        imagery: P.imagery,
        components: { button: P.buttons, card: P.cards, input: `ارتفاع ${density.ctl}px، حدٌّ --line، تسميةٌ ظاهرة فوقه، وحلقةُ تركيز --focus` },
        avoid: P.avoid,
        responsive: ['الحاسوبُ أوّلاً (1366–1920) والهاتفُ قائمةٌ منزلقة؛ لا تمريرَ أفقيّ', 'العناوينُ الكبيرة clamp تصغر أسرع من المتن', 'الأعمدةُ تنهار إلى عمودٍ واحد تحت 768px، ومساحةُ اللمس ≥ 40px'],
        rtl: pr.arabic ? ['dir="rtl" lang="ar"، وخصائصُ منطقيّة (inline-start/end)', 'لا letter-spacing ولا uppercase على العربيّة', 'الأيقوناتُ الاتّجاهيّة (أسهم) تنعكس'] : ['dir="ltr" lang="en"'],
        a11y: ['تباينٌ مضمون في الرموز (النصّ ' + contrast.text + ':1)', 'focus-visible ظاهرٌ لكلّ عنصرٍ تفاعليّ', 'prefers-reduced-motion يوقف الحركة', 'لا معلومةَ باللون وحده'],
    };
}

/* ---------------- ٣) الرموز ---------------- */
function tokens(S) {
    const c = S.colors, r = c.roles, ty = S.type, d = S.density, m = S.motion;
    const v = [`color-scheme:${c.theme}`,
        ...Object.entries(r).map(([k, x]) => `--${k}:${x}`),
        ...Object.entries(c.semantic).map(([k, x]) => `--${k}:${x}`),
        ...STEPS.map((n, i) => `--primary-${n}:${c.primary[i]}`), ...STEPS.map((n, i) => `--gray-${n}:${c.gray[i]}`),
        ...c.cat.map((x, i) => `--cat-${i + 1}:${x}`), ...c.seq.map((x, i) => `--seq-${i + 1}:${x}`), ...c.div.map((x, i) => `--div-${i + 1}:${x}`),
        `--font-head:"${S.fonts.head}",system-ui,sans-serif`, `--font-body:"${S.fonts.body}",system-ui,sans-serif`, ...(S.fonts.latin ? [`--font-latin:"${S.fonts.latin}",var(--font-body)`] : []),
        ...['xs', 'sm', 'md', 'lg', 'xl', '2xl'].map((k) => `--fs-${k}:${ty.scale[k]}px`), ...['3xl', '4xl', '5xl'].map((k) => `--fs-${k}:${ty.fluid[k]}`),
        `--fw-head:${ty.headWeight}`, `--lh-tight:${ty.headLh}`, `--lh-body:${ty.bodyLh}`, `--measure:${ty.measure}`,
        ...S.space.map((x, i) => `--sp-${i + 1}:${x}px`), `--section-y:${S.section}`,
        `--radius-sm:${S.radius.sm}px`, `--radius:${S.radius.md}px`, `--radius-lg:${S.radius.lg}px`, `--radius-pill:${S.radius.pill}px`,
        ...S.shadow.map((x, i) => `--shadow-${i + 1}:${x}`),
        `--ctl-h:${d.ctl}px`, `--head-h:${d.ctl + 20}px`, `--side-w:${d.side}`, `--gap:${d.gap}px`,
        `--dur-1:${m.d[0]}ms`, `--dur-2:${m.d[1]}ms`, `--dur-3:${m.d[2]}ms`, `--ease:${m.ease}`, '--stagger:45ms',
        `--scrim:${c.theme === 'dark' ? 'rgba(0,0,0,.55)' : 'rgba(15,23,42,.36)'}`];
    return `:root{${v.join(';')}}`;
}

/* ---------------- ٤) العقد: المواصفةُ + القواعدُ المختارة ---------------- */
const ruleLines = (rules) => rules.map((r) => `• [${r.id}] ${r.text}${r.except ? ` (استثناء: ${r.except})` : ''}`).join('\n');

function contract(opts = {}) {
    const pr = analyze(opts);
    const S = spec({ ...opts, profile: pr });
    const rules = kb.pick(pr, 'build', pr.kind === 'geo' ? 12 : 18);
    S.rules = rules.map((r) => r.id);
    if (pr.kind === 'geo') {
        // التطبيقاتُ المكانيّة: عقدُ الخرائط المُجرَّب يبقى (أساسٌ، كسوةٌ، رموز)، وتُضاف إليه الشخصيّةُ والقواعد
        const g = base.designContract({ prompt: opts.prompt, decisions: opts.decisions, brand: opts.brand });
        const ds = g.system;
        S.fonts = { head: ds.fonts.head, body: ds.fonts.body, latin: null, href: fontHref([ds.fonts.head, ds.fonts.body]), headFeel: FONT_LIB[ds.fonts.head] && FONT_LIB[ds.fonts.head].feel, bodyFeel: FONT_LIB[ds.fonts.body] && FONT_LIB[ds.fonts.body].feel };
        S.colors.roles = Object.fromEntries(Object.keys(S.colors.roles).map((k) => [k, ds.pal[k]]));
        S.colors.theme = ds.pal.dark ? 'dark' : 'light';
        const [hh, ss] = toHsl(ds.pal.accent); S.colors.primary = ramp(hh, ss);
        S.radius = { sm: Math.max(3, ds.dir.radius - 4), md: ds.dir.radius, lg: ds.dir.radius + 6, pill: ds.dir.radius };
        S.signature = ds.dir.signature; S.direction = ds.dir.name;
        S.colors.contrast = { text: +base.contrast(ds.pal.text, ds.pal.surface).toFixed(1), text2: +base.contrast(ds.pal['text-2'], ds.pal.surface).toFixed(1), text3: +base.contrast(ds.pal['text-3'], ds.pal.surface).toFixed(1), accentText: +base.contrast(ds.pal['accent-text'], ds.pal.surface).toFixed(1), onAccent: +base.contrast(ds.pal['on-accent'], ds.pal.accent).toFixed(1) };
        const text = g.text + `\n• الشخصيّة البصريّة: «${S.personality.name}» — ${S.personality.mood}. تجنّب: ${S.avoid.join('، ')}.\n[قواعد التصميم المختارة لهذا التطبيق — PalNovaa Design Intelligence:]\n` + ruleLines(rules);
        return { text, summary: g.summary + ` · ${S.personality.name}`, system: ds, spec: S, profile: pr };
    }
    const P = PERSONALITIES[pr.personality], ty = S.type, L = [];
    L.push('[مواصفةُ التصميم — PalNovaa Design Intelligence · مولَّدةٌ لهذا المشروع ومُلزِمةٌ حرفيّاً]');
    L.push(`• الشخصيّة: «${P.name}» — ${P.mood}. النوع: ${pr.kindName}، الجمهور: ${pr.audience}. نبرةُ النصوص: ${P.voice}.`);
    if (S.composition) L.push(`• التكوين: «${S.composition.name}» — ${S.composition.desc}. هذا اتّجاهٌ لا قالب: طوّعه للمحتوى الفعليّ ونوّع إيقاعَ الأقسام بعده.`);
    L.push(`• التوقيع البصريّ (عنصرٌ مميّز واحد — اصرف عليه جرأتك وأبقِ ما حوله هادئاً): ${S.signature}.`);
    L.push(`• الخطوط: في <head> قبل <style>: <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${S.fonts.href}"> — العناوين var(--font-head) بوزن var(--fw-head) وارتفاع var(--lh-tight)، والمتن var(--font-body) 400 بارتفاع var(--lh-body)${S.fonts.latin ? '، والأرقامُ والنصوصُ اللاتينيّة var(--font-latin)' : ''}. لا خطوطَ غيرها.`);
    L.push(`• سُلّمُ الخطوط: العرضُ الكبير --fs-5xl، h1 --fs-4xl، h2 --fs-3xl، h3 --fs-xl، المتن --fs-md (${ty.base}px)، الثانويّ --fs-sm، التسمياتُ --fs-xs. الفقراتُ max-width:var(--measure).`);
    L.push(`• الألوان: لونُ التمييز --accent للفعل الرئيسيّ والحالة النشطة فقط؛ الخلفيّاتُ الملوّنة الخفيفة --primary-50/100 بنصٍّ --primary-800؛ الحدودُ --line؛ والدرجاتُ --primary-* و--gray-* لكلّ ما عدا ذلك. السمة ${S.colors.theme === 'dark' ? 'داكنة' : 'فاتحة'}${S.colors.source === 'decision' ? ' (من اختيار صاحب المشروع)' : S.colors.source === 'brand' ? ' (من هويّته)' : ''}.`);
    L.push(`• المكوّنات: الزرّ الرئيسيّ ${S.components.button.primary}؛ الثانويّ ${S.components.button.secondary}؛ الثالثيّ ${S.components.button.tertiary}. الحقول: ${S.components.input}. البطاقات: ${S.components.card}.`);
    L.push(`• الكثافة ${S.density.name}: مسافةُ الأقسام var(--section-y)، والفجواتُ var(--gap)، والحوافُّ --radius-sm/--radius/--radius-lg، والظلالُ --shadow-1…5 بحسب الارتفاع.`);
    L.push(`• الصور: ${S.imagery}.`);
    L.push(`• الحركة (${S.motion.name}): --dur-1/2/3 و--ease فقط، افتتاحيّةٌ واحدة متتابعة بـ--stagger، وprefers-reduced-motion يوقفها.`);
    L.push(`• تجنّب في هذا المشروع: ${S.avoid.join('، ')}.`);
    L.push('• الرموز: الصق هذه الكتلة حرفيّاً كأوّل قاعدةٍ في <style>، ولا تغيّر أسماءها ولا قيمها، وابنِ كلَّ قاعدةٍ عليها:');
    L.push(tokens(S));
    L.push('[قواعد التصميم المختارة لهذا المشروع:]');
    L.push(ruleLines(rules));
    return { text: '\n\n' + L.join('\n'), summary: `${P.name} · ${pr.kindName} · ${S.composition ? S.composition.name + ' · ' : ''}${S.fonts.head}/${S.fonts.body} · تمييز ${S.colors.roles.accent}`, spec: S, profile: pr };
}

/* ---------------- ٥) الحفظ داخل المشروع ---------------- */
const TAG_RE = /<script\b[^>]*\bid=["']pn-design["'][^>]*>([\s\S]*?)<\/script\s*>/i;
function compact(S) {
    return { v: S.v, p: S.personality.id, k: S.profile.kind, c: S.composition && S.composition.id, f: [S.fonts.head, S.fonts.body, S.fonts.latin].filter(Boolean), a: S.colors.roles.accent, t: S.colors.theme, s: S.type.base, r: S.type.ratio, rd: S.radius.md, d: S.density.id, rules: S.rules || [], seed: S.profile.seed };
}
function embed(html, S) {
    if (!html || !S || typeof html !== 'string') return html;
    const tag = `<script type="application/json" id="pn-design">${JSON.stringify(S.personality ? compact(S) : S).replace(/</g, '\\u003c')}</script>`;
    if (TAG_RE.test(html)) return html.replace(TAG_RE, () => tag);
    if (/<\/head>/i.test(html)) return html.replace(/<\/head>/i, tag + '</head>');
    return html;
}
function read(html) {
    const m = TAG_RE.exec(String(html || '').slice(0, 400000));
    if (!m) return null;
    try { const j = JSON.parse(m[1]); return j && j.v ? j : null; } catch { return null; }
}
/* يعيد بناءَ المواصفة الكاملة من المحفوظ (للعرض في تبويب التصميم) — الرموزُ الحيّة تؤخذ من :root التطبيق */
function expand(c, html) {
    if (!c) return null;
    const P = PERSONALITIES[c.p] || PERSONALITIES.minimal;
    const roles = {}; const root = /:root\s*\{([^}]*)\}/i.exec(String(html || ''));
    if (root) for (const m of root[1].matchAll(/--([\w-]+)\s*:\s*([^;]+)/g)) roles[m[1]] = m[2].trim();
    const primary = STEPS.map((n) => roles['primary-' + n]).filter(Boolean), gray = STEPS.map((n) => roles['gray-' + n]).filter(Boolean);
    return { v: c.v, saved: true, profile: { kind: c.k, seed: c.seed }, personality: { id: c.p, name: P.name, mood: P.mood, voice: P.voice }, composition: c.c ? { id: c.c, ...COMPOSITIONS[c.c] } : null,
        fonts: { head: c.f[0], body: c.f[1], latin: c.f[2] || null, href: fontHref(c.f) }, type: { base: c.s, ratio: c.r }, radius: { md: c.rd }, density: { id: c.d, name: (DENS[c.d] || {}).name },
        colors: { theme: c.t, primary, gray, roles: Object.fromEntries(['bg', 'surface', 'surface-2', 'line', 'text', 'text-2', 'text-3', 'accent', 'accent-soft', 'accent-text', 'on-accent'].filter((k) => roles[k]).map((k) => [k, roles[k]])), semantic: Object.fromEntries(['success', 'warning', 'danger', 'info'].filter((k) => roles[k]).map((k) => [k, roles[k]])) },
        avoid: P.avoid, imagery: P.imagery, components: { button: P.buttons, card: P.cards }, rules: c.rules };
}
/* التعديل: الهويّةُ المحفوظة + قواعدُ التعديل — نصٌّ قصير (~150 كلمة) */
function editBlock(c) {
    if (!c) return '';
    const P = PERSONALITIES[c.p]; if (!P) return '';
    const rules = kb.pick({ kind: c.k, arabic: true, dense: ['system', 'dashboard', 'geo'].includes(c.k), personality: c.p }, 'edit', 8);
    return `\n\n[هويّةُ التصميم المحفوظة لهذا المشروع (#pn-design) — حافظ عليها ما لم يطلب المستخدمُ تغييرها صراحةً:]\n• الشخصيّة «${P.name}»: ${P.mood}. الخطوط: ${c.f.slice(0, 2).join(' / ')}. لونُ التمييز ${c.a}. الحوافّ ${c.rd}px.\n• أيُّ صفحةٍ أو مكوّنٍ جديد يُبنى بالرموز الموجودة في :root والمكوّنات القائمة نفسها (أزرار، حقول، بطاقات) — لا ألوانَ ولا خطوطَ ولا أحجامَ جديدة. لا تحذف وسم #pn-design.\n${ruleLines(rules)}`;
}

/* ---------------- ٦) الفحص البرمجيّ بعد البناء ---------------- */
const GENERIC = /^(inherit|initial|unset|system-ui|sans-serif|serif|monospace|cursive|ui-sans-serif|ui-monospace|ui-serif|-apple-system|blinkmacsystemfont|segoe ui|roboto|helvetica|helvetica neue|arial|tahoma|apple color emoji|segoe ui emoji|noto color emoji|var\(.*\))$/i;
function audit(files, S) {
    const all = Object.entries(files || {}).filter(([k, v]) => typeof v === 'string' && /\.(html?|css|m?js)$/i.test(k) && !/^server\//i.test(k));
    const html = all.filter(([k]) => /\.html?$/i.test(k)).map(([, v]) => v).join('\n');
    const js = all.filter(([k]) => /\.m?js$/i.test(k)).map(([, v]) => v).join('\n') + '\n' + (html.match(/<script\b(?![^>]*application\/json)[^>]*>([\s\S]*?)<\/script\s*>/gi) || []).join('\n');
    const css = all.filter(([k]) => /\.css$/i.test(k)).map(([, v]) => v).join('\n') + '\n' + (html.match(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi) || []).filter((x) => !/data-pn=/.test(x)).join('\n');
    const markup = html.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '').replace(/<style\b[\s\S]*?<\/style\s*>/gi, '');
    const arabic = /[\u0600-\u06FF]/.test(markup + js);
    const cssNoRoot = css.replace(/:root(?::root)?\s*\{[^}]*\}/gi, '').replace(/\[data-theme[^\]]*\]\s*\{[^}]*\}/gi, '');
    const issues = [];
    const add = (rule, gate, msg, fix) => { const r = kb.byId[rule]; issues.push({ rule, area: r ? r.area : '', level: r ? r.level : 'guide', gate: !!gate, msg, fix }); };

    if (!/:root\s*\{[^}]*--/.test(css)) add('M-03', true, 'لا رموزَ تصميم في :root — القيمُ مكتوبةٌ متفرّقة', 'الصق كتلة الرموز من المواصفة أوّلَ قاعدةٍ في <style> وابنِ عليها');
    const hexes = (cssNoRoot.match(/#[0-9a-f]{3,8}\b/gi) || []).map((x) => normHex(x.slice(0, 7)) || x.toLowerCase());
    const known = new Set(S ? [...Object.values(S.colors.roles || {}), ...(S.colors.primary || []), ...(S.colors.gray || [])].map((x) => String(x).toLowerCase()) : []);
    const foreign = [...new Set(hexes.filter((x) => !known.has(x) && !/^#(fff|ffffff|000|000000)$/.test(x)))];
    if (foreign.length > 8) add('C-01', foreign.length > 16, `${foreign.length} لوناً مكتوباً مباشرةً خارج لوحة المشروع (مثل ${foreign.slice(0, 4).join('، ')})`, 'استبدلها بأقرب رمزٍ: --primary-* أو --gray-* أو أدوار --text/--surface/--line');
    const fams = new Set();
    for (const m of (css + markup).matchAll(/font-family\s*:\s*([^;}"']+(?:["'][^"']+["'][^;}]*)*)/gi)) for (const x of m[1].split(',')) { const n = x.trim().replace(/^["']|["']$/g, '').replace(/!important/, '').trim(); if (n && !GENERIC.test(n) && !/^var\(/.test(n)) fams.add(n); }
    for (const m of html.matchAll(/fonts\.googleapis\.com\/css2?\?([^"'\s>]+)/gi)) for (const q of m[1].split('&')) { const g = /^family=([^:&]+)/.exec(q); if (g) fams.add(decodeURIComponent(g[1].replace(/\+/g, ' '))); }
    const allowed = new Set(S ? [S.fonts.head, S.fonts.body, S.fonts.latin].filter(Boolean) : []);
    const extraF = [...fams].filter((x) => !allowed.has(x) && !/lucide|icon|awesome|material/i.test(x));
    if (S && extraF.length) add('T-02', extraF.length > 1, `خطوطٌ خارج المواصفة: ${extraF.slice(0, 4).join('، ')}`, `استعمل ${[...allowed].join(' و')} فقط عبر var(--font-head)/var(--font-body)`);
    const sizes = new Set((cssNoRoot.match(/font-size\s*:\s*(\d+(?:\.\d+)?)(px|rem)/gi) || []).map((x) => x.replace(/\s/g, '').toLowerCase()));
    if (sizes.size > 8) add('T-01', false, `${sizes.size} حجمَ خطٍّ مكتوباً مباشرةً بدل السُّلّم`, 'استعمل --fs-xs…--fs-5xl فقط');
    if (arabic && /letter-spacing\s*:\s*(?!0[;\s}]|0px|0em|normal|-)[\d.]+/i.test(cssNoRoot)) add('T-04', true, 'letter-spacing موجبٌ يقطّع وصلَ الحروف العربيّة', 'احذف تباعدَ الأحرف عن النصوص العربيّة (اتركه للّاتينيّة الكبيرة وحدها)');
    if (arabic && /text-transform\s*:\s*uppercase/i.test(cssNoRoot) && !S?.fonts?.latin) add('T-04', false, 'text-transform:uppercase لا معنى له للعربيّة', 'احذفه أو خصّصه لنصوصٍ لاتينيّة');
    const fake = (markup.match(/<a\b[^>]*href=["']#["'][^>]*>/gi) || []).filter((a) => !/onclick|data-|role=|aria-controls/i.test(a)).length + (markup.match(/href=["']javascript:(?:void\(0\)|;)?["']/gi) || []).length;
    if (fake >= 3) add('M-02', true, `${fake} روابطَ وهميّة (href="#") لا تذهب إلى شيء`, 'اربط كلّاً منها بصفحةٍ أو قسمٍ حقيقيّ، أو احذفه');
    const imgs = markup.match(/<img\b[^>]*>/gi) || [];
    const noAlt = imgs.filter((x) => !/\balt\s*=/.test(x)).length;
    if (noAlt) add('I-03', true, `${noAlt} صورةً بلا alt`, 'أضِف alt يصف ما تُظهره كلُّ صورة');
    if ((imgs.length || /createElement\(['"]img|<img/.test(js)) && !/object-fit\s*:\s*cover/i.test(css + markup + js)) add('I-01', false, 'صورٌ بلا حاويةٍ ثابتة النسبة (object-fit/aspect-ratio)', 'ضع الصور في حاوياتٍ بـaspect-ratio مع object-fit:cover');
    if (/(^|[^\w.$])(alert|confirm)\s*\(|window\.prompt\s*\(/.test(js)) add('K-03', true, 'alert/confirm نوافذُ متصفّحٍ خام', 'استبدلها بإشعار toast وحوار تأكيدٍ مصمّم');
    const glass = (cssNoRoot.match(/backdrop-filter\s*:/gi) || []).length;
    if (glass > 2 && !(S && ['tech'].includes(S.personality.id))) add('F-04', false, `تأثيرُ الزجاج مستعملٌ ${glass} مرّات`, 'استبدله بأسطحٍ معتمة من الرموز (--surface/--surface-2)');
    const grads = cssNoRoot.match(/linear-gradient\([^)]*\)/gi) || [];
    const purple = grads.filter((g) => (g.match(/#[0-9a-f]{6}/gi) || []).some((x) => { const [hh, ss] = toHsl(x.toLowerCase()); return hh >= 250 && hh <= 300 && ss > 35; })).length;
    const accHue = S ? toHsl(normHex(S.colors.roles.accent) || '#000000')[0] : 0;
    if (purple && !(accHue >= 245 && accHue <= 305)) add('F-04', false, 'تدرّجٌ بنفسجيّ افتراضيّ لا ينتمي إلى لوحة المشروع', 'احذفه أو اجعله تدرّجاً خفيفاً بين درجتين متقاربتين من --primary-*');
    if (grads.length > 6) add('F-03', false, `${grads.length} تدرّجاً لونيّاً`, 'قلّلها إلى ما يخدم التصميم فقط (تدرّجٌ داكن تحت نصٍّ فوق صورة مثلاً)');
    if (/transition\s*:\s*all\b/i.test(cssNoRoot)) add('A-01', false, 'transition:all يحرّك كلَّ شيء ويُبطئ', 'حدّد الخصائص (opacity, transform, background-color) بمدد الرموز');
    const guard = /data-pn=["']a11y["']/.test(html);   // حارسُ الوصول الحتميّ (engine.js) يغطّي القاعدتين
    if (!guard && /(transition|animation)\s*:/i.test(css) && !/prefers-reduced-motion/i.test(css + html)) add('A-01', false, 'حركةٌ بلا احترام prefers-reduced-motion', 'أضِف @media (prefers-reduced-motion:reduce) يوقفها');
    const phys = (cssNoRoot.match(/(?:margin|padding)-(?:left|right)\s*:|(?:^|[;{\s])(?:left|right)\s*:\s*-?\d/gim) || []).length;
    if (phys > 12) add('A-02', false, `${phys} خاصّيّةً فيزيائيّة (left/right) تكسر انعكاسَ الاتّجاه`, 'استعمل margin-inline-start/end وinset-inline بدلها');
    if (!/<html\b[^>]*\bdir=/i.test(html) || !/<html\b[^>]*\blang=/i.test(html)) add('A-02', false, 'وسمُ <html> بلا dir أو lang', `أضِف dir="${S && S.profile.dir || 'rtl'}" lang="${S && S.profile.lang || 'ar'}"`);
    const shadows = new Set((cssNoRoot.match(/box-shadow\s*:\s*([^;}]+)/gi) || []).map((x) => x.replace(/\s+/g, ' ').toLowerCase()).filter((x) => !/var\(--shadow|none/.test(x)));
    if (shadows.size > 4) add('D-01', false, `${shadows.size} ظلّاً مختلفاً مكتوباً مباشرةً`, 'استعمل --shadow-1…5 بحسب الارتفاع فقط');
    const radii = new Set((cssNoRoot.match(/border-radius\s*:\s*([^;}]+)/gi) || []).map((x) => x.replace(/\s+/g, '').toLowerCase()).filter((x) => !/var\(--radius|50%|999|9999|inherit|0\b/.test(x)));
    if (radii.size > 4) add('F-04', false, `${radii.size} قيمةَ استدارةٍ مختلفة`, 'استعمل --radius-sm/--radius/--radius-lg/--radius-pill فقط');
    const emo = (markup + js).match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu) || [];
    if (emo.length > 4) add('I-04', false, `${emo.length} رمزاً تعبيريّاً يُستعمل أيقونات`, 'استبدلها بأيقونات Lucide الخطّيّة');
    if (!guard && !/:focus-visible/i.test(css)) add('K-01', false, 'لا تنسيقَ لـ:focus-visible — مستخدمُ لوحة المفاتيح لا يرى موضعه', 'أضِف حلقةَ تركيزٍ ظاهرة بـ--focus لكلّ عنصرٍ تفاعليّ');
    if (/<p\b/i.test(markup + js) && !/max-width\s*:\s*(?:var\(--measure\)|\d+ch)/i.test(css)) add('L-05', false, 'الفقراتُ بلا حدٍّ لطول السطر', 'أضِف p{max-width:var(--measure)} للنصوص الطويلة');
    const inputs = (markup.match(/<input\b[^>]*>/gi) || []).filter((x) => !/type=["']?(hidden|submit|button|checkbox|radio|file|range|color)/i.test(x));
    const unlabeled = inputs.filter((x) => { const id = /\bid=["']([^"']+)/.exec(x); return !/aria-label|aria-labelledby/i.test(x) && !(id && new RegExp(`for=["']${id[1].replace(/[^\w-]/g, '')}["']`).test(markup)); }).length;
    if (unlabeled > 1) add('K-04', false, `${unlabeled} حقلاً بلا تسميةٍ مرتبطة`, 'اربط كلَّ حقلٍ بـ<label for> ظاهرة');
    const h1 = (markup.match(/<h1\b/gi) || []).length;
    if (h1 > 3 && !/data-page|pn-page/i.test(markup)) add('H-07', false, `${h1} عناوين h1 في الصفحة`, 'عنوانٌ رئيسيٌّ واحد لكلّ صفحة، والباقي h2/h3');
    const W = { true: 12, false: 4 };
    const score = Math.max(0, 100 - issues.reduce((n, x) => n + W[x.gate] + (x.level === 'must' ? 2 : 0), 0));
    return { score, grade: score >= 90 ? 'ممتاز' : score >= 75 ? 'جيّد' : score >= 55 ? 'مقبول' : 'يحتاج إصلاحاً', issues, checked: kb.RULES.filter((r) => r.check === 'code').length };
}
/* المخالفاتُ المؤكّدة وحدها تدخل بوّابةَ القبول (جولةُ إصلاحٍ تكلّف) — ثلاثٌ على الأكثر */
const gateIssues = (rep) => (rep && rep.issues ? rep.issues.filter((x) => x.gate).slice(0, 3).map((x) => ({ code: 'design', msg: `تصميم [${x.rule}]: ${x.msg} ⇐ ${x.fix}` })) : []);
/* نصُّ إصلاحٍ يرسله المستخدم من تبويب التصميم */
const fixText = (rep) => 'أصلح ملاحظات التصميم هذه فقط، بأصغر تعديلٍ ممكن وبرموز المشروع نفسها، دون تغيير المحتوى أو الوظائف:\n' + (rep.issues || []).slice(0, 8).map((x) => `• [${x.rule}] ${x.msg} ⇐ ${x.fix}`).join('\n');

/* ---------------- ٧) الحُكم البصريّ: قواعدُ النظر تضاف إلى عين المراجِع ---------------- */
function judgeSystem(S, JUDGE) {
    if (!S) return JUDGE;
    const vis = kb.RULES.filter((r) => r.check === 'visual' && kb.applies(r, { kind: S.profile.kind, arabic: true, dense: S.density.id === 'dense', personality: S.personality.id }));
    return JUDGE + `\nمواصفةُ هذا المشروع: شخصيّةٌ «${S.personality.name}» (${S.personality.mood})${S.composition ? `، تكوينُ «${S.composition.name}»` : ''}. احكم أيضاً على هذه القواعد البصريّة وسمِّ رقمها في what:\n` + vis.map((r) => `[${r.id}] ${r.text}`).join('\n');
}

module.exports = { VERSION, analyze, spec, tokens, contract, embed, read, expand, editBlock, audit, gateIssues, fixText, judgeSystem, kb, PERSONALITIES, COMPOSITIONS, FONT_LIB, _t: { ramp, hsl, toHsl } };
