/* ============================================================================
   «بوّابة القبول» — لا يُسلَّم تطبيقٌ خالف عقدَه
   ----------------------------------------------------------------------------
   فحصٌ حتميٌّ للكود المولَّد (بلا توكِنز) ضدّ الوصف: صفحاتٌ ناقصة، موجِّهٌ ثانٍ، خريطةٌ خارج العقد،
   روابطُ ميّتة، بياناتٌ مكتوبةٌ في الكود. كلُّ مخالفةٍ ⇒ تعليمةُ إصلاحٍ واحدة لجولة إصلاحٍ مركّزة.
   ============================================================================ */
const vm = require('vm');
const BUILTIN = /^\/(login|signup|forgot|invite|account|admin)(\/|$)/;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function inlineScripts(html) {
    const out = [];
    String(html || '').replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (m, a, body) => { if (!/\bsrc=|data-pn=|type=["']?(?:module|importmap|application|text\/)/i.test(a) && body.trim()) out.push(body); return m; });
    return out;
}
/* مصفوفةُ سجلّاتٍ مكتوبةٌ في الكود وفيها قيمٌ قابلةٌ للقياس ⇒ بياناتٌ مخترعة (لا قوائمُ إعداداتٍ أو أسئلة) */
function fabricated(js) {
    const hits = [], re = /\[\s*(?:\{[^{}[\]]{8,600}\}\s*,\s*){2,}\{[^{}[\]]{8,600}\}\s*,?\s*\]/g; let m;
    while ((m = re.exec(js)) && hits.length < 4) {
        if (/["'`][^"'`]*\d+\s*(?:دونم|نسمة|شيكل|₪|م²|كم²|كم\b)|\b(?:area|population|price|phone|rating|lat|lng|lon|latitude)\s*:\s*["'`]?\+?\d|\bstatus\s*:\s*["'`][\u0600-\u06FF]/.test(m[0]) && !/\bpath\s*:/.test(m[0])) hits.push(m[0].replace(/\s+/g, ' ').slice(0, 140));
    }
    return hits;
}
function inspect(files, manifest) {
    const issues = [], add = (code, msg) => issues.push({ code, msg });
    if (!files || !manifest) return issues;
    const html = String(files['index.html'] || '');
    const jsFiles = Object.keys(files).filter((f) => /\.m?js$/i.test(f) && !/^server\//.test(f));
    for (const f of jsFiles) try { new vm.Script(String(files[f])); } catch (e) { if (!/import|export|await is only/i.test(e.message)) add('syntax', `خطأُ صياغةٍ في ${f}: ${e.message}`); }
    const inline = inlineScripts(html);
    const js = jsFiles.map((f) => String(files[f])).concat(inline).join('\n');
    const pages = (manifest.pages || []).filter((p) => !BUILTIN.test(p.path));

    if (pages.length > 1 || (manifest.collections || []).length) {
        if (/history\.(?:push|replace)State\s*\(|addEventListener\(\s*["'](?:popstate|hashchange)["']|onpopstate|onhashchange/.test(js)) add('router', 'الكود يبني موجِّهَ صفحاتٍ خاصّاً به (history.pushState/popstate/hashchange) فيتعارض مع PN ولا تُفتح الصفحات. احذفه كلَّه (دوالّ التوجيه، ومعالجات نقر الروابط، ومستمعات popstate) وسجّل كلَّ صفحةٍ بـPN.page(المسار، {title, render(el){…}}) ثمّ PN.start()؛ والانتقالُ البرمجيّ PN.go(المسار).');
        const missing = pages.filter((p) => !new RegExp(`PN\\.page\\(\\s*["'\`]${esc(p.path)}["'\`]`).test(js));
        // صفحاتٌ تُسجَّل في حلقةٍ (PN.page(p.path,…)) لا تُرى نصّاً — نكتفي بوجودها
        if (missing.length && !/PN\.page\(\s*[a-z_$]/i.test(js)) add('pages', `صفحاتٌ بلا تسجيل: ${missing.map((p) => `${p.path} («${p.title}»)`).join('، ')}. سجّل كلّاً منها بـPN.page بمحتوى كامل.`);
        const known = (h) => h === '/' || BUILTIN.test(h) || /^\/(media|api)\//.test(h) || pages.some((p) => new RegExp('^' + p.path.split('/').map((s) => (s[0] === ':' ? '[^/]+' : esc(s))).join('/') + '/?$').test(h));
        const dead = new Set();
        (html + '\n' + js).replace(/\bhref=["'](\/[a-z0-9/_-]*)["'?#]/gi, (m, h) => { if (!/\.[a-z]{2,4}$/.test(h) && !known(h)) dead.add(h); return m; });
        if (dead.size) add('links', `روابطُ لا صفحةَ لها: ${[...dead].slice(0, 6).join('، ')}. وجّهها إلى صفحةٍ موجودة أو احذفها.`);
    }
    if (manifest.geo) {
        if (!/PN\.map\s*\(/.test(js)) add('map', 'لا خريطةَ في الكود عبر PN.map: أنشئها بـ const g = await PN.map(el) داخل <div class="pn-map-shell"><aside class="pn-map-side">…</aside><div class="pn-map" id="map"></div></div>، واحذف أيّ L.map وجلبٍ ورسمٍ يدويّ للطبقات، وابنِ اللوحة على g.layers وg.items() وg.toggle() وg.focus().');
        else if (/\bL\.map\s*\(/.test(js)) add('map', 'تُنشأ خريطةٌ بـL.map بجانب PN.map: احذفها واعتمد PN.map وحدها (g.map هي خريطة Leaflet).');
        const ids = new Set((manifest.geo.layers || []).map((l) => l.id)), foreign = new Set();
        js.replace(/data\.palnovaa\.com\/api\/data\/query\?layer=([\w-]+)/g, (m, s) => { foreign.add(s); return m; });
        if (/api\/shops\/geojson/.test(js) && !ids.has('pn_places')) foreign.add('أماكن بالنوفا');
        if (foreign.size) add('foreign', `الكود يجلب طبقاتٍ بنفسه (${[...foreign].slice(0, 6).join('، ')}): احذف هذا الجلب؛ طبقاتُ العقد تُحمَّل وحدها، وبياناتُها من g.items() أو PN.geo.load('id')، وما ليس في العقد يُحذف.`);
        js.replace(/PN\.geo\.load\(\s*["'`]([\w-]+)["'`]/g, (m, s) => { if (!ids.has(s)) add('badlayer', `PN.geo.load('${s}'): لا طبقةَ بهذا المعرّف. المتاح: ${[...ids].join('، ')}.`); return m; });
        if (/\.pn-map(?:-shell|-side)?\s*\{[^}]*(?:height|overflow|display)\s*:/.test(Object.keys(files).filter((f) => /\.css$/.test(f)).map((f) => files[f]).join('\n') + html.replace(/<style data-pn[\s\S]*?<\/style>/g, ''))) { /* المكتبةُ تتغلّب بـ!important */ }
    }
    if (/\bhtml2canvas\s*\(/.test(js)) add('pdf', 'يُستعمل html2canvas مباشرةً (يفشل مع ألوان CSS الحديثة): استبدل كتلة التصدير كلَّها بـ PN.exportPDF(el, { title }).');
    const fab = fabricated(js);
    if (fab.length) add('data', `بياناتٌ مكتوبةٌ في الكود كأنّها حقيقيّة: ${fab.map((x) => `«${x}…»`).join(' ، ')}. احذفها وما يعرضها (صفحةً أو جدولاً)، أو ابنِها من ${manifest.geo ? 'PN.geo.load/g.items' : 'PN.db'}.`);
    const kpi = js.match(/(?:value|val|num|count|kpi|stat)[^>\n]{0,40}>\s*(?:\d{2,3}\s*%|\+\d{2,}|\d{1,3}(?:,\d{3})+)\s*</gi);
    if (kpi) add('kpi', `أرقامٌ مكتوبةٌ بيدك في بطاقات الإحصاء (${kpi.slice(0, 3).map((x) => x.replace(/^.*>/, '').replace(/.*?>\s*/, '').replace('<', '').trim()).join('، ')}): احذف البطاقة أو احسب القيمة من البيانات.`);
    return issues;
}
const fixPrompt = (issues) => `فحصُ القبول رفض التطبيق. أصلح هذه المخالفات كلَّها الآن بأقلّ تغييرٍ ممكن مع إبقاء التصميم والمحتوى السليم كما هو:\n${issues.map((x, i) => `${i + 1}) ${x.msg}`).join('\n')}\nإن كان ملفٌّ يحتاج إعادةَ بناءٍ واسعة (موجِّه + خريطة) فأعِد كتابته كاملاً تحت ===FILE: المسار=== بدل الفروقات.`;

/* رموزُ فحص المتصفّح (مُثبَّتةٌ هنا: الواجهةُ تُرسل رموزاً لا نصوصاً، فلا يُستغلّ الإصلاحُ المجّانيّ) */
const PROBE_MSG = {
    blank: 'الصفحة تظهر فارغة', notfound: 'الصفحة غير مسجّلة (PN.page)', pageerr: 'الصفحة ترمي خطأً عند عرضها', map_small: 'الخريطةُ بلا ارتفاعٍ كافٍ — استعمل هيكل pn-map-shell/pn-map بلا ارتفاعاتٍ من عندك',
    map_tall: 'الخريطةُ أطولُ من الشاشة لأنّ القائمة المجاورة تمدّدها — استعمل هيكل pn-map-shell', map_missing: 'لا خريطةَ ظاهرة رغم أنّ للتطبيق بياناتٍ مكانيّة — أنشئها بـPN.map', map_empty: 'الخريطةُ ظاهرةٌ بلا أيّ طبقةٍ أو حدّ', overflow: 'محتوىً أعرضُ من الشاشة (تمريرٌ أفقيّ)', stuck: 'الرابطُ يتغيّر والصفحةُ لا تتغيّر — موجِّهان متعارضان: أبقِ PN.page/PN.go وحدهما',
};
const PROBE_PROMPT = 'فحصُ القبول الآليّ رصد خللاً في التطبيق. أصلحه.';
function probeText(list) {
    const l = (Array.isArray(list) ? list : []).slice(0, 10).filter((x) => x && PROBE_MSG[x.code]).map((x) => `- ${/^\/[\w:/-]{0,60}$/.test(x.path || '') ? `في «${x.path}»: ` : ''}${PROBE_MSG[x.code]}.`);
    return l.length ? `فحصُ القبول (متصفّحٌ حقيقيّ) رصد في التطبيق:\n${[...new Set(l)].join('\n')}\nأصلح السبب الجذريّ لكلٍّ منها بأقلّ تغيير، وأبقِ بقيّة التطبيق كما هو.` : '';
}

module.exports = { inspect, fixPrompt, probeText, PROBE_PROMPT, PROBE_MSG, fabricated };
