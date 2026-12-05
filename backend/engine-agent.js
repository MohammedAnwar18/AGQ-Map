/* ============================================================================
   وكيلُ الجودة في PalNovaa Engine — حلقة «افحص ← راجِع ← أصلِح ← تحقّق».

   الفكرة (كالمُتحقّق في وكلاء البناء الاحترافيّين): لا نسلّم المستخدمَ ما كتبه
   الموديلُ كما هو. بعد كتابة الكود:
     1) أدواتٌ حتميّة بلا توكِنز تفحص المستند: صياغةُ كلّ سكربت (تُترجَم ولا
        تُنفَّذ)، مكتباتٌ مُستعمَلةٌ غيرُ مُحمَّلة، عناصرُ يُشار إليها ولا وجود لها،
        معرّفاتٌ مكرّرة، محتوى http مختلط، ومستندٌ مقطوع.
     2) مراجعٌ خبير (Claude) يقرأ الطلبَ والمخطّطَ وموجزَ التصميم ونتائجَ الأدوات
        والكودَ، ويُخرج إصلاحاتٍ جراحيّةً صغيرة (SEARCH/REPLACE) لا إعادةَ كتابة.
     3) نطبّق الإصلاحات ثمّ نُعيد الفحص. إن ساءت النتيجة (أخطاءٌ أكثر، مستندٌ
        انقطع، حجمٌ انهار) نتراجع عن الجولة كلّها — فالمراجعةُ لا تُفسد تطبيقاً أبداً.
     4) جولةٌ ثانيةٌ مركّزة فقط إن بقيت أخطاءٌ حتميّة والوقتُ يسمح.

   كلُّ ما هنا اختياريّ: أيُّ فشلٍ (مفتاح، شبكة، مهلة) يُعيد الكودَ الأصليّ كما هو.
   ============================================================================ */
const vm = require('vm');

/* ---------------------------- الأدوات الحتميّة ---------------------------- */
const NON_JS_TYPE = /\btype\s*=\s*["']?(module|importmap|application\/(ld\+)?json|text\/(template|x-template|html|plain|babel|markdown))/i;

// مكتبةٌ تُستعمَل في الكود ولا وسمَ يحمّلها ⇒ «X is not defined» عند التشغيل
const LIBS = [
    { name: 'Leaflet', use: /\bL\.(map|tileLayer|geoJSON|geoJson|marker|circleMarker|polyline|polygon|layerGroup|featureGroup|control|latLng|icon|divIcon)\s*\(/, has: /leaflet(\.min)?\.js|\/leaflet[@/]/ },
    { name: 'Turf', use: /\bturf\.\w+\s*\(/, has: /turf/ },
    { name: 'Chart.js', use: /\bnew\s+Chart\s*\(/, has: /chart(\.umd)?(\.min)?\.js|chart\.js[@/]|\/chart\.js/ },
    { name: 'ECharts', use: /\becharts\.(init|graphic)\b/, has: /echarts/ },
    { name: 'MapLibre GL', use: /\bnew\s+maplibregl\.\w+/, has: /maplibre/ },
    { name: 'proj4', use: /\bproj4\s*\(/, has: /proj4/ },
    { name: 'esri-leaflet', use: /\bL\.esri\.\w+/, has: /esri-leaflet/ },
    { name: 'Leaflet.markercluster', use: /\bL\.markerClusterGroup\s*\(/, has: /markercluster/ },
    { name: 'Leaflet.VectorGrid', use: /\bL\.vectorGrid\.\w+/, has: /vectorgrid/i },
    { name: 'Leaflet.heat', use: /\bL\.heatLayer\s*\(/, has: /leaflet[-.]heat|heatmap/ },
    { name: 'D3', use: /\bd3\.(select|scale\w*|geo\w*|json|csv|line|area|arc|pie|contours|axis\w*)\b/, has: /\bd3(@|\.v\d|\.min|\.js|\/)/ },
    { name: 'JSTS', use: /\bjsts\.\w+/, has: /jsts/ },
    { name: 'PNVector', use: /\bPNVector\.(open|match|slugOf)\b/, has: /pn-vector/ },
    { name: 'PNRaster', use: /\bPNRaster\.(open|ramps|legend)\b/, has: /pn-raster/ },
    { name: 'georaster', use: /\b(parseGeoraster\s*\(|new\s+GeoRasterLayer\b)/, has: /georaster/ },
    { name: 'GSAP', use: /\bgsap\.\w+\s*\(/, has: /gsap/ },
    { name: 'Three.js', use: /\bnew\s+THREE\.\w+/, has: /three(\.module)?(\.min)?\.js|\/three[@/]/ },
];

function lineOf(code, n) {
    const l = String(code).split('\n')[n - 1];
    return l ? l.trim().slice(0, 160) : '';
}

/* يُعيد { errors:[نصّ], warnings:[نصّ] } — كلُّها بالعربيّة، جاهزةٌ للمراجِع وللسجلّ */
function inspectHtml(html, auditHtml) {
    const h = String(html || '');
    const errors = [], warnings = [];
    for (const i of (auditHtml ? auditHtml(h) : [])) errors.push(i);

    const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
    const srcs = [], classic = [], allJs = [];
    let m;
    while ((m = scriptRe.exec(h))) {
        const attrs = m[1] || '', body = m[2] || '';
        const src = (attrs.match(/\bsrc\s*=\s*["']([^"']+)/i) || [])[1];
        if (src) { srcs.push(src); continue; }
        if (!body.trim()) continue;
        if (/\btype\s*=\s*["']?module/i.test(attrs)) { allJs.push(body); (body.match(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g) || []).forEach((x) => srcs.push(x)); continue; }
        if (NON_JS_TYPE.test(attrs)) continue;
        classic.push(body); allJs.push(body);
    }

    // 1) صياغةُ كلّ سكربتٍ كلاسيكيّ: تُترجَم ولا تُنفَّذ (vm.Script لا يشغّل شيئاً)
    classic.forEach((code, i) => {
        try { new vm.Script(code, { filename: `inline-${i + 1}.js` }); }
        catch (e) {
            const ln = +(((e.stack || '').match(/inline-\d+\.js:(\d+)/) || [])[1] || 0);
            const at = ln ? ` — السطر ${ln} من السكربت: «${lineOf(code, ln)}»` : '';
            errors.push(`خطأ صياغة JavaScript في السكربت المضمّن رقم ${i + 1}: ${e.message}${at}`);
        }
    });

    // 2) مكتبةٌ مُستعمَلةٌ بلا تحميل
    const loaded = srcs.join(' ').toLowerCase();   // السكربتات وحدها: leaflet.css لا يُعرّف L
    const js = allJs.join('\n');
    for (const L of LIBS) if (L.use.test(js) && !L.has.test(loaded)) errors.push(`يستعمل الكودُ مكتبة ${L.name} لكن لا يوجد وسمُ <script> يحمّلها — سيظهر «not defined» عند التشغيل.`);

    // 3) عناصرُ يُشار إليها بالمعرّف ولا وجود لها في أيّ مكان (ولا تُنشأ ديناميكيّاً)
    const ids = new Set();
    (h.match(/\bid\s*=\s*["'`]([\w-]+)["'`]/g) || []).forEach((x) => ids.add(x.replace(/^.*["'`]([\w-]+)["'`]$/, '$1')));
    (h.match(/\.id\s*=\s*["'`]([\w-]+)["'`]/g) || []).forEach((x) => ids.add(x.replace(/^.*["'`]([\w-]+)["'`]$/, '$1')));
    (h.match(/\bid\s*:\s*["'`]([\w-]+)["'`]/g) || []).forEach((x) => ids.add(x.replace(/^.*["'`]([\w-]+)["'`]$/, '$1')));
    const refs = new Set();
    for (const r of js.matchAll(/getElementById\(\s*["'`]([\w-]+)["'`]\s*\)/g)) refs.add(r[1]);
    for (const r of js.matchAll(/querySelector(?:All)?\(\s*["'`]#([\w-]+)["'`]\s*\)/g)) refs.add(r[1]);
    const missing = [...refs].filter((x) => !ids.has(x));
    if (missing.length) warnings.push(`الكود يطلب عناصرَ غيرَ موجودةٍ في الصفحة: ${missing.slice(0, 8).map((x) => '#' + x).join('، ')} — أيُّ استدعاءٍ عليها (addEventListener/innerHTML…) سيرمي خطأً.`);

    // 4) معرّفاتٌ مكرّرةٌ في الترميز الثابت
    const markup = h.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '').replace(/<style\b[\s\S]*?<\/style\s*>/gi, '');
    const seen = new Map();
    (markup.match(/\bid\s*=\s*["']([\w-]+)["']/g) || []).forEach((x) => { const k = x.replace(/^.*["']([\w-]+)["']$/, '$1'); seen.set(k, (seen.get(k) || 0) + 1); });
    const dups = [...seen].filter(([, n]) => n > 1).map(([k]) => '#' + k);
    if (dups.length) warnings.push(`معرّفاتٌ مكرّرة في الصفحة: ${dups.slice(0, 6).join('، ')} — getElementById يلتقط الأوّل فقط.`);

    // 5) محتوى http داخل صفحةٍ تُخدَم عبر https ⇒ يحجبه المتصفّح
    const mixed = (h.match(/\b(?:src|href)\s*=\s*["']http:\/\/[^"']+/gi) || []).filter((x) => !/localhost|127\.0\.0\.1/.test(x));
    if (mixed.length) warnings.push(`روابطُ http غيرُ آمنة سيحجبها المتصفّح: ${mixed.slice(0, 3).map((x) => x.replace(/^.*?=\s*["']/, '')).join('، ')} — استعمل https.`);

    return { errors, warnings };
}

/* ------------------------------- المراجِع ------------------------------- */
const REVIEWER_SYS = `أنت مهندسُ جودةٍ أوّل ومراجعُ تصميمٍ في PalNovaa Engine — مُحرّكٍ يبني تطبيقاتِ ويبٍ جغرافيّة (GIS) في ملفّ HTML واحد. كتب مهندسٌ آخر التطبيقَ للتوّ، ومهمّتك أن تجعله يعمل بلا عيوبٍ ويطابق المطلوب قبل أن يراه المستخدم.

راجِع بهذا الترتيب (الأهمّ أوّلاً):
1) نتائجُ الفحص الآليّ المرفقة: كلُّ «خطأ» فيها حقيقيٌّ ويجب إصلاحه.
2) التشغيل: كلُّ زرٍّ ونموذجٍ وفلترٍ وتبويبٍ موصولٌ بمنطقٍ يعمل فعلاً؛ لا دوالَّ تُستدعى ولا تُعرَّف؛ لا متغيّراتٍ قبل تعريفها؛ الخريطةُ تُنشأ في حاويةٍ لها ارتفاعٌ فعليّ؛ البياناتُ تُجلب مع معالجةِ الفشل برسالةٍ وزرّ إعادة.
3) المطلوب: كلُّ ميزةٍ طلبها المستخدمُ أو وردت في المخطّط موجودةٌ وتعمل — لا عناصرَ شكليّةً بلا وظيفة.
4) التصميم: الالتزامُ بموجز التصميم (الألوان والخطّ والمسافات والحواف)، وحالاتُ الفراغ والتحميل والخطأ موجودة، والواجهةُ سليمةٌ على الجوّال، واتّجاهُ RTL صحيحٌ للعربيّة، والتباينُ مقروء.

قواعدُ صارمة:
• أصلِح بأصغر تغييرٍ ممكن. لا تُعِد كتابةَ التطبيق، ولا تُعِد تنسيقَ كودٍ سليم، ولا تغيّر هويّةً بصريّةً تعمل.
• لا تُضِف مكتباتٍ جديدةً إلّا لإصلاح مكتبةٍ مُستعمَلةٍ غيرِ مُحمَّلة (بنفس النسخة والمصدر المعتاد: cdnjs أو jsDelivr).
• أخرِج بالضبط هذا الشكل ولا شيءَ غيره:
تقرير:
- (سطرٌ قصيرٌ بالعربيّة لكلّ إصلاحٍ مهمّ، حتى 6 أسطر، بلغةٍ يفهمها المستخدم لا المبرمج)
ثمّ كتلُ الإصلاح:
<<<<<<< SEARCH
(مقطعٌ منسوخٌ حرفيّاً من الكود — بما فيه المسافات — أقصرُ مقطعٍ فريد)
=======
(البديل)
>>>>>>> REPLACE
• حتى 10 كتل. كلُّ مقطع SEARCH يجب أن يطابق الكودَ حرفاً بحرف وأن يكون فريداً فيه.
• إن كان التطبيقُ سليماً ولا يستحقّ شيءٌ الإصلاح فأخرِج كلمةً واحدةً فقط: سليم`;

const FOCUS_SYS_TAIL = '\n\nهذه جولةٌ ثانية: أصلِح فقط الأخطاءَ الآليّةَ المتبقّية المذكورة، ولا شيءَ غيرها.';

function parseReport(text) {
    const t = String(text || '');
    const head = t.split(/<{5,9}\s*SEARCH/)[0];
    return head.split('\n').map((l) => l.trim()).filter((l) => /^[-•*]\s+/.test(l)).map((l) => l.replace(/^[-•*]\s+/, '').trim()).filter(Boolean).slice(0, 6);
}

/* نداءُ Claude (غيرُ مبثوث): التعليماتُ والكودُ مُخزّنان مؤقّتاً — الجولة الثانية
   تقرأ التعليماتِ من الذاكرة المؤقّتة فتكاد تكون مجّانيّة. */
async function callReviewer({ key, model, postJSON, system, code, task, timeoutMs }) {
    const body = {
        model, max_tokens: 6000,
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: [
            { type: 'text', text: 'كود التطبيق:\n```html\n' + code + '\n```', cache_control: { type: 'ephemeral' } },
            { type: 'text', text: task },
        ] }],
    };
    const data = await postJSON('https://api.anthropic.com/v1/messages', body, { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, timeoutMs);
    const u = data?.usage || {};
    const usage = { input: u.input_tokens || 0, output: u.output_tokens || 0, cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0 };
    const text = (Array.isArray(data?.content) ? data.content : []).filter((b) => b?.type === 'text').map((b) => b.text || '').join('');
    return { text, usage };
}

const fmtObs = (o) => [
    ...o.errors.map((x) => '• خطأ: ' + x),
    ...o.warnings.map((x) => '• تنبيه: ' + x),
].join('\n') || '• لا مشكلاتٍ آليّة مرصودة.';

/* الحلقة الكاملة. لا ترمي أبداً — في أسوأ الأحوال تُعيد الكود كما وصلها.
   opts: { html, prompt, plan, brief, key, model, deadline, rounds, auditHtml, postJSON,
           parseSearchReplace, applyOneEdit, onStatus } */
async function reviewLoop(opts) {
    const { prompt, plan, brief, key, model, deadline, auditHtml, postJSON, parseSearchReplace, applyOneEdit } = opts;
    const maxRounds = Math.max(1, Math.min(2, opts.rounds || 2));
    let html = opts.html;
    const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    const fixed = [];
    const before = inspectHtml(html, auditHtml);
    let obs = before, rounds = 0, applied = 0, reverted = 0, error = null;

    for (let r = 0; r < maxRounds; r++) {
        if (r > 0 && !obs.errors.length) break;                 // الجولةُ الثانية للأخطاء الحتميّة وحدها
        const left = deadline - Date.now();
        if (left < 35000) break;                                  // لا نُعلّق المستخدم: الوقتُ لا يكفي جولةً آمنة
        const task = [
            '[طلب المستخدم]', String(prompt || '').slice(0, 3000),
            plan ? '\n[المخطّط التنفيذيّ]\n' + plan : '',
            brief ? '\n[موجز التصميم المعتمد]\n' + brief : '',
            '\n[نتائج الفحص الآليّ]', fmtObs(obs),
            r > 0 ? '\nجولةٌ ثانية: الأخطاءُ أعلاه بقيت بعد الإصلاح الأوّل — أصلِحها فقط.' : '',
        ].filter(Boolean).join('\n');
        let res;
        try {
            res = await callReviewer({ key, model, postJSON, system: r > 0 ? REVIEWER_SYS + FOCUS_SYS_TAIL : REVIEWER_SYS, code: html, task, timeoutMs: Math.min(110000, left - 15000) });
        } catch (e) { error = String(e.message || e).slice(0, 200); break; }
        rounds++;
        for (const k of Object.keys(usage)) usage[k] += res.usage[k] || 0;
        const text = String(res.text || '').trim();
        if (/^سليم\.?$/.test(text) || !/SEARCH/.test(text)) break;    // المراجِع راضٍ

        const blocks = parseSearchReplace(text);
        let next = html, n = 0;
        for (const b of blocks.slice(0, 10)) { const out = applyOneEdit(next, b.search, b.replace); if (out !== null) { next = out; n++; } }
        if (!n) break;

        // صمّامُ الأمان: الجولةُ تُقبَل فقط إن لم تُسِئ
        const after = inspectHtml(next, auditHtml);
        const broke = after.errors.length > obs.errors.length
            || (/<\/html\s*>/i.test(html) && !/<\/html\s*>/i.test(next))
            || next.length < html.length * 0.7;
        if (broke) { reverted++; break; }
        html = next; applied += n; obs = after;
        for (const f of parseReport(text)) if (!fixed.includes(f)) fixed.push(f);
        if (opts.onStatus) opts.onStatus({ round: r + 1, applied: n });
    }
    return { html, usage, fixed: fixed.slice(0, 8), rounds, applied, reverted, error,
        before: { errors: before.errors.length, warnings: before.warnings.length },
        after: { errors: obs.errors.length, warnings: obs.warnings.length } };
}

module.exports = { inspectHtml, reviewLoop, REVIEWER_SYS };
