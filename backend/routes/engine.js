const express = require('express');
const https = require('https');
const http = require('http');
const dns = require('dns').promises;
const net = require('net');
const crypto = require('crypto');
const vm = require('vm');
const pool = require('../config/database');
const { optionalAuth, authenticateToken, isAdmin } = require('../middleware/auth');
const { resolveLibrary, buildLibraryInjection } = require('../dataengine/library');
const geoContract = require('../engine-geo');
const acceptGate = require('../engine-gate');
const govs = require('../dataengine/govs');
const sem = require('../dataengine/semantics');
const designSys = require('../engine-design');
const designIQ = require('../design');   // PalNovaa Design Intelligence: مواصفةٌ لكلّ مشروع + قواعد + فحص
const humain = require('../engine-humain');   // عقلُ المساعد الصوتيّ (HUMAIN) — يتوقّف وحده عند نفاد الرصيد
const divisions = require('../engine-divisions');   // أقسامٌ بلا بياناتٍ مكانيّة
const product = require('../engine-product');   // وضع المنتج: صفحات + حسابات + إدارة
const appKit = require('../engine-app');   // التطبيقاتُ الكاملة: وصفُها وقواعدُها
const { PutObjectCommand, DeleteObjectCommand, PutBucketCorsCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { r2Client } = require('../config/r2');
const { detectSkills, buildSkillsContext, TEMPLATES } = require('../engine-skills');
const insight = require('../services/engineInsight');
const router_ = require('../engine-router');          // راوتر النماذج والميزانيّة
const eye = require('../engine-eye');                 // المختبر البصريّ
const assets = require('../engine-assets');           // صورٌ مرخّصة
const comps = require('../engine-components');        // مكوّناتٌ سلوكيّة (pn-ui)
const ctxEngine = require('../engine-context');       // إدارة السياق في التعديل
const geojsonvt = require('geojson-vt');
const vtpbf = require('vt-pbf');
let _geotiff = null;                        // تحميل كسول (حزمة ESM) لتفادي كسر تهيئة الدالّة
async function loadGeotiff() {
    if (_geotiff) return _geotiff;
    const m = await import('geotiff');
    _geotiff = (typeof m.fromUrl === 'function') ? m
        : (m.default && typeof m.default.fromUrl === 'function') ? m.default
        : m;
    return _geotiff;
}
const router = express.Router();
router.use((req, res, next) => require('../engine-identity').guard(req, res, next));
require('../engine-sharp').mount(router);          // «وضّح — فائق»

/* ============================================================================
   PalNovaa Engine — محرّك بالنوفا (نظامٌ متكامل شبيهٌ بريبلت)
   ----------------------------------------------------------------------------
   يبني تطبيقات GIS من وصفٍ نصّيّ بموديل «PalNovaa 1.0»، مع:
     • ملكيّة وحماية (لا يعدّل/يحذف إلا المالك)
     • حفظ المحادثة (thread) واستعادتها
     • نُسَخ وتراجع (versions / rollback)
     • بياناتٌ حقيقيّة لكلّ تطبيق (رفع GeoJSON/CSV، تُقدَّم عبر API بـCORS)
     • نسخ المشروع (fork)
     • حدود استخدام يوميّة وتتبّع توكِنات

   المزوّد يُكتشف من بادئة المفتاح: sk-ant-→Claude (مع prompt caching)،
   sk-or-→OpenRouter، gsk_→Groq، nvapi-→NVIDIA، hex32.xxx→Zhipu GLM، وإلّا Gemini.
   ============================================================================ */

const identity = require('../engine-identity');   // هويّةُ المحرّك أمام المستخدم
const MODEL_NAME = identity.NAME;

const OAI_URL = (process.env.PALNOVAA_API_URL || '').trim();
const USE_OAI = !!OAI_URL;
const OAI_KEY = process.env.PALNOVAA_API_KEY || '';
const GEMINI_MODEL = process.env.PALNOVAA_MODEL || 'gemini-flash-latest';
const OAI_MODEL = process.env.PALNOVAA_MODEL || 'deepseek/deepseek-chat-v3:free';
const ANTHROPIC_MODEL = process.env.PALNOVAA_MODEL || 'claude-sonnet-5-5';
const SERVER_KEY = process.env.PALNOVAA_MODEL_KEY || process.env.GEMINI_API_KEY || '';
const MAXTOK = parseInt(process.env.PALNOVAA_MAX_TOKENS, 10) || 16000;
// مهلة الاتّصال بالمزوّد (ms). السقف الصلب هو maxDuration في vercel.json (300s)، فنبقى تحته.
const UPSTREAM_TIMEOUT = Math.min(parseInt(process.env.PALNOVAA_TIMEOUT_MS, 10) || 280000, 295000);

/* ============================================================================
   معماريّةٌ أحاديّة المزوّد: Gemini يُنفّذ كلّ المراحل.
   خطّ الإنتاج: تفكيرٌ ومخطّط ← مهارات ← تصميم ← بناء الكود ← اختبار ← معاينة.
   مفتاحٌ واحد: من المتصفّح إن وُجد، وإلّا من بيئة الخادم.
   ============================================================================ */
/* كلّ مفتاحٍ يبدأ بـsk-ant- يُقبَل. اختُبرت صيغة sk-ant-usr- حيّاً على
   Messages API فردّت 200 — فرفضُها سابقاً كان خطأً منّي، وسببُ العطل الأوّل
   أنّ ذلك المفتاح بعينه كان ميّتاً لا أنّ نوعه غير صالح. */
const keyOf = (k) => (k && typeof k === 'object' ? k.key : k);   // مسارٌ من الراوتر {key,model,effort} أو مفتاحٌ مجرّد
const isClaudeKey = (k) => /^sk-ant-/i.test((k || '').trim());
/* نقبل مفتاح Claude فقط إن كان مفتاح API حقيقيّاً (sk-ant-api…).
   رمزٌ آخر (sk-ant-usr/sid) يُتجاهَل بصمتٍ فيتراجع النظام إلى Gemini بدل أن يتعطّل. */
const CLAUDE_KEY = (() => {
    const k = (process.env.PALNOVAA_CLAUDE_KEY || SERVER_KEY || '').trim();
    return isClaudeKey(k) ? k : '';
})();
/* مفتاح المزوّد غير‑Claude (Gemini وغيره). نستبعد أيّ رمزٍ يبدأ بـ sk-ant
   — صالحاً كان أو لا — حتى لا يُرسَل رمزُ Claude إلى مزوّدٍ آخر. */
const CODE_KEY = (() => {
    const k = (process.env.PALNOVAA_GEMINI_KEY || process.env.GEMINI_API_KEY || SERVER_KEY || '').trim();
    return isClaudeKey(k) ? '' : k;   // لا نُرسل مفتاح Claude لمزوّدٍ آخر
})();
/* توزيعُ العمل بين الموديلين — كلٌّ في ما يتفوّق فيه:
   • Claude ← التفكير والتخطيط وموجزُ التصميم. مُخرجاتٌ قصيرةٌ كثيفةُ الحُكم،
     وهنا تظهر جودتُه، وكلفتُها زهيدةٌ لقصرها.
   • Gemini ← كتابةُ الكود وتحسينُ الوصف. مُخرجاتٌ طويلة، وهو أسرع لكلّ توكِن،
     وعنده مسارُ البثّ الحقيقيّ وسقفُ الإخراج العالي اللذان بنيناهما.
   الحُكمُ ينتقل من Claude إلى Gemini عبر موجز التصميم والمخطّط، فتُجمَع
   جودةُ الأوّل وسرعةُ الثاني. وكلٌّ يتدرّج للآخر إن غاب مفتاحُه. */
const CLAUDE_TASKS = new Set(['plan', 'design', 'think']);
/* ---- OpenAI للمراحل القصيرة ----
   المخطّطُ وموجزُ التصميم وتحسينُ الوصف مُخرجاتٌ قصيرة (~300 توكِن) كثيفةُ الحُكم:
   gpt-5.4-mini بلا تفكير ينهيها في ~3 ثوانٍ بجزءٍ من السنت، ويُفرّغ حصّةَ مفاتيح
   الكود لكتابة الكود وحدها. لا يكتب الكود أبداً (سقفُ إخراجه وكلفتُه للطويل
   ليسا في صالحنا هناك). إن غاب المفتاح أو فشل الطلب، نعود للمسار القديم بصمت. */
const isOpenAIKey = (k) => /^sk-(proj|svcacct|admin)-/i.test((k || '').trim());
const OPENAI_KEY = (() => { const k = (process.env.PALNOVAA_OPENAI_KEY || '').trim(); return isOpenAIKey(k) ? k : ''; })();
const OPENAI_MODEL = (process.env.PALNOVAA_OPENAI_MODEL || 'gpt-5.4-mini').trim();
const OPENAI_EFFORT = (process.env.PALNOVAA_OPENAI_EFFORT || 'none').trim();   // none|low|medium — لا نحتاج تفكيراً لموجزٍ قصير
/* ---- وكيلُ الجودة (المراجعة) ----
   PALNOVAA_REVIEW: auto (الافتراضيّ: الـPro والمعقّد وما فيه أخطاء) | all | off */
const agent = require('../engine-agent');
const REVIEW_MODE = (process.env.PALNOVAA_REVIEW || 'auto').trim().toLowerCase();
const REVIEW_BUDGET_MS = parseInt(process.env.PALNOVAA_REVIEW_BUDGET_MS, 10) || 600000;   // عاملُ الخلفيّة بلا سقف Vercel
const isProAcct = (a) => !!a && a.plan === 'pro' && (!a.period_end || new Date(a.period_end).getTime() > Date.now());
/* ---- مجموعةُ المفاتيح مع التبديل التلقائيّ ----
   مفاتيحُ إضافيّة (اختياريّة) مفصولةٌ بفواصل: PALNOVAA_GEMINI_KEYS / PALNOVAA_EXTRA_KEYS (غير Claude)
   وPALNOVAA_CLAUDE_KEYS. نوزّع الحمل بالتناوب، والمفتاحُ الذي يردّ «ازدحام/تجاوز حصّة» يُركَن
   دقيقةً ويُكمَل بالتالي — بلا أن يشعر المستخدم. بمفتاحٍ واحد يبقى السلوكُ كما كان تماماً. */
const envList = (n) => (process.env[n] || '').split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
const uniq = (a) => [...new Set(a.filter(Boolean))];
const CODE_POOL = uniq([CODE_KEY, ...envList('PALNOVAA_GEMINI_KEYS'), ...envList('PALNOVAA_EXTRA_KEYS')]).filter((k) => !isClaudeKey(k));
const CLAUDE_POOL = uniq([CLAUDE_KEY, ...envList('PALNOVAA_CLAUDE_KEYS')]).filter(isClaudeKey);
const keyCooldown = new Map();         // مفتاح ← وقتُ انتهاء الركن
let rr = 0;
const keyReady = (k) => (keyCooldown.get(k) || 0) < Date.now();
function poolFor(task) {
    const a = CLAUDE_TASKS.has(task) ? [...CLAUDE_POOL, ...CODE_POOL] : [...CODE_POOL, ...CLAUDE_POOL];
    return a.length ? a : (SERVER_KEY ? [SERVER_KEY] : []);
}
// أوّلُ مفتاحٍ جاهز (بالتناوب داخل المجموعة المفضّلة)، مع استبعاد ما جُرّب في هذا الطلب
function nextKey(task, tried = []) {
    const pref = CLAUDE_TASKS.has(task) ? CLAUDE_POOL : CODE_POOL;
    const all = poolFor(task).filter((k) => !tried.includes(k));
    if (!all.length) return '';
    const head = all.filter((k) => pref.includes(k) && keyReady(k));
    if (head.length) return head[(rr++) % head.length];
    return all.find(keyReady) || all[0];
}
const markKeyBusy = (k, ms = 60000) => { if (k) keyCooldown.set(keyOf(k), Date.now() + ms); };
const routePools = () => ({ claude: CLAUDE_POOL, gemini: CODE_POOL.filter((k) => pickProvider(k).kind === 'gemini'), openai: OPENAI_KEY ? [OPENAI_KEY] : [] });
const routeFor = (task, opts, tried) => (USE_OAI ? null : router_.choose(task, opts || {}, { pools: routePools(), ready: keyReady, tried, openaiModel: OPENAI_MODEL }));
const keyForTask = (task) => nextKey(task) || (CLAUDE_TASKS.has(task)
    ? (CLAUDE_KEY || CODE_KEY || SERVER_KEY)
    : (CODE_KEY || CLAUDE_KEY || SERVER_KEY));
const isTransientErr = (m) => /credit balance|insufficient[_ ](?:quota|funds)|billing/i.test(String(m || '')) || /high demand|overload|unavailable|try again|temporar|503|502|429|rate limit|quota|exhausted|resource_exhausted/i.test(String(m || ''));
const buildQueue = require('../services/buildQueue');
const siteMedia = require('../engine-media');   // صورُ الموقع وشعارُه في مرحلة التصميم
const brandKit = require('../engine-brand');   // «استورد هويّة من موقع»
const KEY_POOL_INTERNAL = { nextKey, markKeyBusy, keyReady, get code() { return CODE_POOL; }, get claude() { return CLAUDE_POOL; } };
/* سقف الإخراج لكلّ جولة. هذا أهمّ موفّرٍ للتوكِنز: السقف المنخفض (8192) كان يقطع
   الكود فتبدأ دوراتُ إكمالٍ متتالية، وكلّ دورةٍ تُعيد إرسال المحادثة كاملةً —
   تعليمات النظام وحدها ~15 ألف حرف. سقفٌ عالٍ ⇒ جولةٌ واحدة ⇒ ثلثُ الزمن والكلفة. */
const MAX_OUT = parseInt(process.env.PALNOVAA_MAX_OUT, 10) || 32768;

/* ---- طقم PalNovaa الجاهز ----
   ملفّاتٌ منشورةٌ مرّةً واحدةً بدل أن يُعيد النموذج كتابتها في كلّ بناء:
   الأنماطُ والأيقوناتُ ودوالُّ الخريطة. الإصدارُ في اسم الملفّ، فالتطبيقاتُ
   المنشورةُ سابقاً لا تنكسر حين يُحدَّث الطقم.
   PALNOVAA_KIT=0 يُعيد الإرشادَ النثريَّ القديم فوراً إن تعطّل المسار. */
const KIT_BASE = ((process.env.PALNOVAA_KIT_BASE || 'https://palnovaa.com/kit').trim()).replace(/\/+$/, '') + '/';
const KIT_ON = String(process.env.PALNOVAA_KIT || '0') === '1';   // القوالبُ الجاهزة مُطفأة: كثيرةُ الأخطاء وتقيّد التصميم (قرار المستخدم 2026-12-08)

/* ---- القالبُ الافتراضيُّ للبوّابات الجغرافيّة ----
   طلبُ «جيوبورتال» له تصميمٌ مُقرَّرٌ سلفاً: لا يخترعه النموذجُ في كلّ مرّة،
   بل يبني عليه. الكتلةُ تُحقَن فقط عند التطابق، فكلفتُها صفرٌ لبقيّة الطلبات. */
const GEO_RE = /جيوبورتال|جيوبرتال|بوّ?ابة\s*جغراف|بوابات\s*جغراف|geoportal|geo-portal|بوابة\s*الخرائط|منصّ?ة\s*جغراف/i;
const isGeoportal = (t) => GEO_RE.test(String(t || ''));
const GEO_LINES = [
    '— قالبُ البوّابة الجغرافيّة (الطلبُ جيوبورتال: ابنِ عليه، ولا تخترع تصميماً آخر) —',
    `GEO=${KIT_BASE}templates/geoportal/ — في <head>: leaflet 1.9.4 (css+js) ثمّ GEO+'gp-1.0.css'، وفي آخر <body>: proj4 2.9.2 ثمّ GEO+'gp-1.0.js'.`,
    '• ثلاثُ صفحات: index.html الخريطة · login.html دخول المشرفين · admin.html لوحة الإدارة. اربطها ببعضها بروابطَ نسبيّة.',
    '• الهويّة (لا تُغيّرها): التمييز #0E7C66 (داكن #0A5E4D، فاتح #EAF5F1، ساطع #3FD1AE) · الحبر #0B1220 · الخافت #56645F · الأسطح #FFFFFF/#F6F8F7/#F1F5F3 · الحدود #E2E8E5 · خطّ IBM Plex Sans Arabic وMono · RTL · زوايا 9–11px.',
    '• ألوانُ الفئات للطبقات: #7A5AC0 #E07B39 #2563EB #D63A3A #6E9D5A #3A80C2 #B07A2A.',
    '• بنيةُ الخريطة: .gp>.gp-head+.gp-body(aside.gp-side+main.gp-main>.gp-map)+.gp-foot — ترويسةٌ فيها العلامةُ والبحثُ وأدواتُ القياس والإعدادات، لوحُ طبقاتٍ بمجموعاتٍ ومفاتيحَ، وتذييلٌ فيه نظامُ الإسناد والإحداثيّاتُ الحيّة وشريطُ المقياس والتكبير.',
    '• الأصناف: .ib .gp-btn(--ghost|--sm|--block) .mi .seg-group>.seg .sw .gp-input .gp-select .gp-field .srch .srch-pop>.res .gp-side .lgroup>.lrow .gp-float(--ts|te|bs|be) .ctl-stack>.ctl .gp-card .gp-read .gp-kpis>.gp-kpi .gp-panel .gp-table .gp-tag .gp-dot .gp-drop .gp-scrim>.gp-modal .gp-grid2 .mono.',
    "• الواجهة البرمجيّة: GP.init(el,{center,zoom,basemap}) · GP.addLayers(defs) · GP.toggle(id,on) · GP.toggleAll(on) · GP.search(q) · GP.goTo(hit) · GP.measure('dist'|'area') · GP.measureValue() · GP.setCrs('wgs'|'grid'|'belt') · GP.readout(latlng) · GP.scaleBar() · GP.setBasemap('light'|'satellite') · GP.fit().",
    "• الطبقة: {id,name,group,geom:'point'|'line'|'polygon',color,on,count,published,data:GeoJSON}. المجموعات: الحدود الإدارية · البنية التحتية · الخدمات العامة · البيئة والموارد.",
    '• الإسناد: WGS 84 وفلسطين 1923 Grid (EPSG:28191) وBelt (EPSG:28192) — التحويلُ جاهزٌ في GP، لا تُعِد كتابته.',
    '• gp-data-1.0.js بياناتٌ توضيحيّةٌ للقالب وحده: إن توفّرت طبقاتٌ حقيقيّةٌ من المكتبة فاجلبها بدلها، ولا تشحن التوضيحيّة في مُخرَجٍ نهائيّ.',
];
/* المخطّط وموجزُ التصميم مهمّتان قصيرتان: موديلٌ خفيفٌ ينهيهما أسرع بكثيرٍ وأرخص.
   يُضبَط بـ PALNOVAA_FAST_MODEL، وإن لم يتوفّر رجَعَا للموديل الرئيس. */
const FAST_MODEL = (process.env.PALNOVAA_FAST_MODEL || 'gemini-flash-lite-latest').trim();

/* التقنين بالكلفة الفعليّة (µ$ لكلّ توكِن) — افتراض Claude Sonnet 5.5، قابلٌ للضبط بالبيئة.
   الفكرة: كلّ مستخدمٍ على المفتاح المشترك يستهلك حتى FREE_USD مجّاناً، ثمّ يُطلَب Pro
   الذي يفتح PRO_USD. من يُحضر مفتاحه الخاصّ لا يُحسَب عليه (يستهلك من رصيده). */
const P_IN = parseFloat(process.env.PALNOVAA_PRICE_IN_U || '2');            // $2 / 1M
const P_OUT = parseFloat(process.env.PALNOVAA_PRICE_OUT_U || '10');         // $10 / 1M
const P_CR = parseFloat(process.env.PALNOVAA_PRICE_CACHE_READ_U || '0.1');  // $0.10 / 1M
const P_CW = parseFloat(process.env.PALNOVAA_PRICE_CACHE_WRITE_U || '2.5'); // $2.50 / 1M
/* الخطّة المجّانيّة تُعرَّف بالتوكن (مصدرُ الحقيقة الوحيد، تعرضه الواجهة كما هو)، وتُحوَّل
   إلى حصّةٍ بالدولار بالمعايرة المعتمدة منذ البداية: 110 ألف توكن ≙ ‎$1. التقنينُ نفسه يبقى
   بالكلفة الفعليّة، فلا يتغيّر شيءٌ في المنطق — الحصّة وحدها. PALNOVAA_FREE_TOKENS للضبط. */
const FREE_TOKENS = Math.max(1000, parseInt(process.env.PALNOVAA_FREE_TOKENS || '60000', 10) || 60000);
const MICRO_PER_FREE_TOKEN = 1e6 / 110000;
const FREE_MICRO = Math.round(FREE_TOKENS * MICRO_PER_FREE_TOKEN);
const PRO_MICRO = Math.round(parseFloat(process.env.PALNOVAA_PRO_USD || '3') * 1e6);
const PADDLE_WEBHOOK_SECRET = process.env.PADDLE_WEBHOOK_SECRET || '';
const GUMROAD_PRODUCT_URL = (process.env.GUMROAD_PRODUCT_URL || '').trim();
const GUMROAD_SELLER_ID = (process.env.GUMROAD_SELLER_ID || '').trim();
const GUMROAD_ACCESS_TOKEN = (process.env.GUMROAD_ACCESS_TOKEN || '').trim();

const MAX_VERSIONS = 20;
const MAX_DATASET_BYTES = 6 * 1024 * 1024;                                   // حدّ التخزين المباشر في قاعدة البيانات (رفع JSON)
const MAX_GEOJSON_BYTES = parseInt(process.env.PALNOVAA_MAX_GEOJSON, 10) || 40 * 1024 * 1024; // حدّ أقصى صارم
const MAX_GEOTIFF_BYTES = parseInt(process.env.PALNOVAA_MAX_GEOTIFF, 10) || 500 * 1024 * 1024; // GeoTIFF يُخزَّن في R2 فقط
const MAX_VECTOR_BYTES = parseInt(process.env.PALNOVAA_MAX_VECTOR, 10) || 2 * 1024 * 1024 * 1024; // متّجهٌ ضخم ⇒ خادم الخرائط (data.palnovaa.com)
const VECTOR_EXTS = ['geojson', 'json', 'geojsonl', 'zip', 'gpkg', 'kml', 'kmz', 'gml', 'fgb', 'csv', 'dxf', 'sqlite'];
const DATA_API_V = (process.env.PALNOVAA_VECTOR_API || 'https://data.palnovaa.com/api/v').replace(/\/+$/, '');
const VECTOR_KIT = 'pn-vector-1.0.js';
const TILE_THRESHOLD_BYTES = parseInt(process.env.PALNOVAA_TILE_THRESHOLD, 10) || 2_500_000;  // أكبر منه → تقطيع تايلز

/* ---- التخزين على Cloudflare R2 ---- */
const R2_BUCKET = process.env.R2_BUCKET_NAME || process.env.R2_GIS_BUCKET_NAME || '';
const R2_PUBLIC_RAW = (process.env.R2_PUBLIC_URL || process.env.R2_GIS_PUBLIC_URL || '').trim();
const R2_ON = !!(R2_BUCKET && process.env.R2_ACCESS_KEY_ID && process.env.R2_ENDPOINT);
const r2Base = R2_PUBLIC_RAW
    ? (R2_PUBLIC_RAW.startsWith('http') ? R2_PUBLIC_RAW : `https://${R2_PUBLIC_RAW}`).replace(/\/+$/, '')
    : '';
const appKey = (slug) => `apps/${slug}/index.html`;

/* ---- طلب JSON عبر HTTPS ---- */
const postJSON = (url, bodyObj, headers = {}, timeoutMs = 60000) => new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify(bodyObj), 'utf8');
    const u = new URL(url);
    const req = https.request({
        method: 'POST', hostname: u.hostname, path: u.pathname + u.search,
        headers: { 'Content-Type': 'application/json', 'Content-Length': body.length, Accept: 'application/json', ...headers }
    }, (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { data += c; if (data.length > 20_000_000) req.destroy(); });
        res.on('end', () => {
            try {
                const json = JSON.parse(data);
                if (res.statusCode && res.statusCode >= 400) {
                    const msg = json?.error?.message || (typeof json?.error === 'string' ? json.error : '') || `upstream ${res.statusCode}`;
                    return reject(new Error(msg));
                }
                resolve(json);
            } catch { reject(new Error(`upstream ${res.statusCode}: ${String(data).replace(/\s+/g, ' ').slice(0, 200)}`)); }
        });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    req.write(body); req.end();
});

/* ---- حماية SSRF: منع العناوين الداخليّة ---- */
function isPrivateIp(ip) {
    if (net.isIPv4(ip)) {
        const p = ip.split('.').map(Number);
        if (p[0] === 10 || p[0] === 127 || p[0] === 0) return true;
        if (p[0] === 169 && p[1] === 254) return true;                 // link-local
        if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
        if (p[0] === 192 && p[1] === 168) return true;
        if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return true;    // CGNAT
        return false;
    }
    const low = (ip || '').toLowerCase();
    if (low === '::1' || low === '::') return true;
    if (low.startsWith('fe80') || low.startsWith('fc') || low.startsWith('fd')) return true;
    if (low.startsWith('::ffff:')) return isPrivateIp(low.slice(7));
    return false;
}
async function assertPublicHttpUrl(raw) {
    let u; try { u = new URL(raw); } catch { throw new Error('رابط غير صالح'); }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('يُسمح بـ http(s) فقط');
    const host = u.hostname;
    if (/^(localhost|.*\.local|.*\.internal)$/i.test(host)) throw new Error('مضيفٌ محليّ غير مسموح');
    if (net.isIP(host) && isPrivateIp(host)) throw new Error('عنوانٌ داخليّ غير مسموح');
    let addrs; try { addrs = await dns.lookup(host, { all: true }); } catch { throw new Error('تعذّر حلّ اسم المضيف'); }
    for (const a of addrs) if (isPrivateIp(a.address)) throw new Error('عنوانٌ داخليّ غير مسموح');
    return u;
}
/* ---- جلب GET خام (يعيد الحالة والترويسة والجسم، لا يتبع التحويلات) ---- */
const httpGetRaw = (url, timeoutMs = 15000, maxBytes = 3_000_000) => new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'http:' ? http : https;
    const req = mod.request({
        method: 'GET', hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search,
        headers: { Accept: 'application/json, */*', 'User-Agent': 'PalNovaa-Engine' }
    }, (res) => {
        let data = ''; res.setEncoding('utf8');
        res.on('data', (c) => { data += c; if (data.length > maxBytes) req.destroy(new Error('استجابةٌ كبيرةٌ جداً')); });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => req.destroy(new Error('مهلة الاتصال')));
    req.end();
});
/* ---- جلب لا يتبع التحويلات (لمنع تجاوز SSRF في البروكسي) ---- */
const httpGetText = async (url, timeoutMs = 15000, maxBytes = 3_000_000) => {
    const r = await httpGetRaw(url, timeoutMs, maxBytes);
    if (r.status >= 300 && r.status < 400) throw new Error('تحويلٌ غير مسموح');
    return { status: r.status, body: r.body };
};
/* ---- جلب يتبع التحويلات مع إعادة التحقّق من كلّ قفزة (آمن ضدّ SSRF) ---- */
async function httpGetFollow(startUrl, { maxRedirects = 4, timeoutMs = 30000, maxBytes = 3_000_000 } = {}) {
    let url = startUrl;
    for (let i = 0; i <= maxRedirects; i++) {
        await assertPublicHttpUrl(url);
        const r = await httpGetRaw(url, timeoutMs, maxBytes);
        if (r.status >= 300 && r.status < 400 && r.headers.location) { url = new URL(r.headers.location, url).toString(); continue; }
        return { status: r.status, body: r.body, finalUrl: url };
    }
    throw new Error('تحويلاتٌ كثيرة');
}

/* ---- ضمان وجود الجداول ---- */
let tableReady = null;
function ensureTable() {
    if (!tableReady) {
        tableReady = (async () => {
            await pool.query(`
                CREATE TABLE IF NOT EXISTS engine_projects (
                    id SERIAL PRIMARY KEY, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL,
                    prompt TEXT, summary TEXT, html TEXT NOT NULL, public_url TEXT,
                    owner_id INTEGER, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now()
                );`);
            await pool.query(`ALTER TABLE engine_projects ADD COLUMN IF NOT EXISTS public_url TEXT;`);
            await pool.query(`ALTER TABLE engine_projects ADD COLUMN IF NOT EXISTS thread JSONB;`);
            await pool.query(`ALTER TABLE engine_projects ADD COLUMN IF NOT EXISTS forked_from TEXT;`);
            await pool.query(`ALTER TABLE engine_projects ADD COLUMN IF NOT EXISTS tok_in BIGINT DEFAULT 0;`);
            await pool.query(`ALTER TABLE engine_projects ADD COLUMN IF NOT EXISTS tok_out BIGINT DEFAULT 0;`);
            await pool.query(`ALTER TABLE engine_projects ADD COLUMN IF NOT EXISTS files JSONB;`);  // مشروعٌ موسّع متعدّد الملفّات (NULL = ملفٌّ واحد كالمعتاد)
            await pool.query(`
                CREATE TABLE IF NOT EXISTS engine_versions (
                    id SERIAL PRIMARY KEY,
                    project_id INTEGER REFERENCES engine_projects(id) ON DELETE CASCADE,
                    html TEXT NOT NULL, title TEXT, summary TEXT, label TEXT,
                    created_at TIMESTAMPTZ DEFAULT now()
                );`);
            await pool.query(`CREATE INDEX IF NOT EXISTS idx_engine_versions_proj ON engine_versions(project_id);`);
            // لقطةُ مشروعٍ موسّعٍ بلا ملفّاتها ناقصة: استعادتُها كانت تُسطّحه إلى ملفٍّ واحد
            await pool.query(`ALTER TABLE engine_versions ADD COLUMN IF NOT EXISTS files JSONB;`);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS engine_datasets (
                    id SERIAL PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
                    kind TEXT NOT NULL, content TEXT, url TEXT, feature_count INTEGER DEFAULT 0,
                    owner_id INTEGER, created_at TIMESTAMPTZ DEFAULT now()
                );`);
            await pool.query(`ALTER TABLE engine_datasets ADD COLUMN IF NOT EXISTS meta JSONB;`);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS engine_quota (
                    ident TEXT NOT NULL, day DATE NOT NULL, count INTEGER DEFAULT 0,
                    tok_in BIGINT DEFAULT 0, tok_out BIGINT DEFAULT 0,
                    PRIMARY KEY (ident, day)
                );`);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS engine_accounts (
                    ident TEXT PRIMARY KEY, plan TEXT DEFAULT 'free',
                    allowance_micro BIGINT DEFAULT 1000000, used_micro BIGINT DEFAULT 0,
                    period_end TIMESTAMPTZ, paddle_sub TEXT, email TEXT,
                    updated_at TIMESTAMPTZ DEFAULT now()
                );`);
            // أعمدة تفاصيل الدفع (لصفحة إدارة الدفع)
            await pool.query(`ALTER TABLE engine_accounts ADD COLUMN IF NOT EXISTS provider TEXT;`);
            await pool.query(`ALTER TABLE engine_accounts ADD COLUMN IF NOT EXISTS price_cents INTEGER;`);
            await pool.query(`ALTER TABLE engine_accounts ADD COLUMN IF NOT EXISTS currency TEXT;`);
            await pool.query(`ALTER TABLE engine_accounts ADD COLUMN IF NOT EXISTS last_sale_at TIMESTAMPTZ;`);
            // الرصيدُ بالمشاريع والتعديلات (بدل التوكِنز) — credits_v NULL ⇒ يُهيَّأ عند أوّل getAccount
            await pool.query(`ALTER TABLE engine_accounts ADD COLUMN IF NOT EXISTS proj_left INTEGER, ADD COLUMN IF NOT EXISTS proj_cap INTEGER,
                ADD COLUMN IF NOT EXISTS edits_left INTEGER, ADD COLUMN IF NOT EXISTS edits_cap INTEGER, ADD COLUMN IF NOT EXISTS credits_v INTEGER;`);
            // مركز المستندات (مدوّنة + ملفّات/موارد يحرّرها الأدمن ويصل إليها المستخدمون)
            await pool.query(`
                CREATE TABLE IF NOT EXISTS engine_docs (
                    id SERIAL PRIMARY KEY,
                    slug TEXT UNIQUE NOT NULL,
                    title TEXT NOT NULL,
                    excerpt TEXT,
                    cover_url TEXT,
                    body TEXT,
                    file_url TEXT,
                    file_name TEXT,
                    kind TEXT DEFAULT 'article',
                    published BOOLEAN DEFAULT true,
                    sort_order INTEGER DEFAULT 0,
                    created_at TIMESTAMPTZ DEFAULT now(),
                    updated_at TIMESTAMPTZ DEFAULT now()
                );`);
            // حقول السوق (بنمط مستودع إضافات QGIS)
            await pool.query(`ALTER TABLE engine_docs ADD COLUMN IF NOT EXISTS author TEXT;`);
            await pool.query(`ALTER TABLE engine_docs ADD COLUMN IF NOT EXISTS category TEXT;`);
            await pool.query(`ALTER TABLE engine_docs ADD COLUMN IF NOT EXISTS version TEXT;`);
            await pool.query(`ALTER TABLE engine_docs ADD COLUMN IF NOT EXISTS downloads INTEGER DEFAULT 0;`);
            await pool.query(`ALTER TABLE engine_docs ADD COLUMN IF NOT EXISTS code TEXT;`);
        })().catch((e) => { tableReady = null; throw e; });
    }
    return tableReady;
}

const makeSlug = () => Math.random().toString(36).slice(2, 9);
const ownerOf = (req) => (req.user && (req.user.userId || req.user.id)) || null;
const identOf = (req) => {
    const o = ownerOf(req);
    if (o) return `u:${o}`;
    const ip = (req.headers['x-forwarded-for'] || req.ip || 'anon').toString().split(',')[0].trim();
    return `ip:${ip}`;
};
const canEdit = (project, req) => {
    if (!project.owner_id) return true;            // مشروع بلا مالك (زائر/قديم)
    const o = ownerOf(req);
    return o && String(o) === String(project.owner_id);
};

/* ---- R2: نشر / حذف ---- */
async function publishToR2(slug, html) {
    if (!R2_ON) return null;
    try {
        await appKit.syncApp(slug, html).catch((e) => console.warn('engine: syncApp', e.message));
        const published = appKit.publishInject(slug, polishHtml(String(html).replace(/<!--PNE:[\s\S]*?-->\s*/, '')));   // الحرّاس عند كلّ نشر — حتى للتطبيقات القديمة والمعدّلة يدوياً
        await r2Client.send(new PutObjectCommand({
            Bucket: R2_BUCKET, Key: appKey(slug), Body: published,
            ContentType: 'text/html; charset=utf-8', CacheControl: 'public, max-age=60'
        }));
        return r2Base ? `${r2Base}/${appKey(slug)}` : null;
    } catch (e) { console.warn('engine: R2 publish failed:', e.message); return null; }
}
async function putMedia(slug, name, buf, mime) {
    if (!R2_ON) return false;
    await r2Client.send(new PutObjectCommand({ Bucket: R2_BUCKET, Key: `apps/${slug}/media/${name}`, Body: buf, ContentType: mime, CacheControl: 'public, max-age=31536000, immutable' }));
    return true;
}
async function removeFromR2(slug) {
    if (!R2_ON) return;
    try { await r2Client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: appKey(slug) })); }
    catch (e) { console.warn('engine: R2 delete failed:', e.message); }
}
// نشر مشروعٍ موسّع: يكتب كلّ ملفٍّ إلى apps/<slug>/<path> (الـWorker يخدمها)
async function publishFilesToR2(slug, files) {
    if (!R2_ON || !files || typeof files !== 'object') return null;
    // كودُ الخادم (server/*) لا يُرفع إلى R2 أبداً — يبقى في القاعدة وحدها ويقرؤه خادم الدوالّ (لا يُكشف عبر رابط R2 العامّ)
    const entries = Object.entries(files).filter(([p]) => p && !cleanRel(p).includes('..') && !/^server\//i.test(cleanRel(p)));
    if (!entries.length) return null;
    try {
        const man = await appKit.syncApp(slug, files['index.html']).catch((e) => { console.warn('engine: syncApp', e.message); return null; });
        if (man) {
            if (!files['sitemap.xml']) entries.push(['sitemap.xml', appKit.sitemap(slug, man)]);
            if (!files['robots.txt']) entries.push(['robots.txt', `User-agent: *\nDisallow: /admin\nSitemap: https://${slug}.palnovaa.com/sitemap.xml\n`]);
        }
        for (const [path, content] of entries) {
            const key = cleanRel(path);
            let body = key === 'index.html' ? String(content).replace(/<!--PNE:[\s\S]*?-->\s*/, '') : String(content);
            if (/\.html?$/i.test(key)) body = appKit.publishInject(slug, polishHtml(body));
            else if (/\.m?js$/i.test(key)) body = plainSatText(body);
            await r2Client.send(new PutObjectCommand({
                Bucket: R2_BUCKET, Key: `apps/${slug}/${key}`, Body: body,
                ContentType: ctForPath(key), CacheControl: /\.html?$/i.test(key) ? 'public, max-age=60' : 'public, max-age=3600'
            }));
        }
        return r2Base ? `${r2Base}/${appKey(slug)}` : null;
    } catch (e) { console.warn('engine: R2 multi-file publish failed:', e.message); return null; }
}

/* ---- نُسَخ: لقطة قبل التغيير + تقليم ---- */
async function snapshot(projectId, label) {
    try {
        const r = await pool.query('SELECT html, title, summary, files FROM engine_projects WHERE id=$1', [projectId]);
        if (!r.rows.length || !r.rows[0].html) return;
        const p = r.rows[0];
        await pool.query(
            'INSERT INTO engine_versions (project_id, html, title, summary, label, files) VALUES ($1,$2,$3,$4,$5,$6::jsonb)',
            [projectId, p.html, p.title, p.summary, label || null,
             p.files && typeof p.files === 'object' ? JSON.stringify(p.files).slice(0, 8000000) : null]);
        await pool.query(
            `DELETE FROM engine_versions WHERE project_id=$1 AND id NOT IN
             (SELECT id FROM engine_versions WHERE project_id=$1 ORDER BY id DESC LIMIT $2)`,
            [projectId, MAX_VERSIONS]);
    } catch (e) { console.warn('engine: snapshot failed:', e.message); }
}

/* ---- حساب الكلفة والحصص (مقنَّنٌ بالدولار الفعليّ للموديل) ---- */
function costMicro(u) { return Math.round((u?.input || 0) * P_IN + (u?.output || 0) * P_OUT + (u?.cacheRead || 0) * P_CR + (u?.cacheWrite || 0) * P_CW); }
const balanceOf = (a) => ({
    plan: a.plan,
    used_usd: +(((a.used_micro || 0) / 1e6).toFixed(4)),
    allowance_usd: +(((a.allowance_micro || 0) / 1e6).toFixed(4)),
    free_tokens: FREE_TOKENS,
    projects_left: Math.max(0, Number(a.proj_left) || 0), projects_cap: Math.max(1, Number(a.proj_cap) || 0, Number(a.proj_left) || 0),
    edits_left: Math.max(0, Number(a.edits_left) || 0), edits_cap: Math.max(1, Number(a.edits_cap) || 0, Number(a.edits_left) || 0),
    remaining_usd: +((Math.max(0, (a.allowance_micro || 0) - (a.used_micro || 0))) / 1e6).toFixed(4)
});
async function getAccount(ident) {
    let r = await pool.query('SELECT plan, allowance_micro, used_micro, period_end, proj_left, proj_cap, edits_left, edits_cap, credits_v FROM engine_accounts WHERE ident=$1', [ident]);
    if (!r.rows.length) {
        await pool.query(`INSERT INTO engine_accounts (ident, plan, allowance_micro, used_micro) VALUES ($1,'free',$2,0) ON CONFLICT (ident) DO NOTHING`, [ident, FREE_MICRO]);
        r = await pool.query('SELECT plan, allowance_micro, used_micro, period_end, proj_left, proj_cap, edits_left, edits_cap, credits_v FROM engine_accounts WHERE ident=$1', [ident]);
    }
    let a = r.rows[0] || { plan: 'free', allowance_micro: FREE_MICRO, used_micro: 0, period_end: null };
    // BIGINT يعود من pg نصّاً: بلا تحويلٍ صريح تصير «84700» >= «1000000» صحيحةً (مقارنة نصوص) فيُحجب
    // مستخدمٌ لديه رصيد، وتصير الإضافةُ لصقاً («84700»+1234). نطبّع إلى أرقامٍ مرّةً هنا لكلّ المستهلكين.
    a = { ...a, used_micro: Number(a.used_micro) || 0, allowance_micro: Number(a.allowance_micro) || 0 };
    // حسابٌ مجّانيّ بحصّةٍ قديمة (قبل تعديل الخطّة) → يُزامَن مع الحصّة الحاليّة مرّةً واحدة
    if (a.plan === 'free' && a.allowance_micro !== FREE_MICRO) {
        await pool.query(`UPDATE engine_accounts SET allowance_micro=$2, updated_at=now() WHERE ident=$1 AND plan='free'`, [ident, FREE_MICRO]);
        a = { ...a, allowance_micro: FREE_MICRO };
    }
    // انتهاء اشتراك Pro القديم (بالمدّة) → رجوعٌ للمجّانيّة؛ باقاتُ الرصيد الجديدة بلا مدّة (period_end NULL)
    if (a.plan === 'pro' && a.period_end && new Date(a.period_end).getTime() < Date.now()) {
        await pool.query(`UPDATE engine_accounts SET plan='free', allowance_micro=$2 WHERE ident=$1`, [ident, FREE_MICRO]);
        a = { ...a, plan: 'free', allowance_micro: FREE_MICRO };
    }
    // تهيئةُ الرصيد مرّةً لكلّ حساب: مجّانيّ ١/٢، وPro فعّالٌ قائمٌ ٥/١٦ (ويتحوّل لباقةٍ بلا انتهاء)
    if (a.credits_v == null) {
        const pro = a.plan === 'pro';
        const P = pro ? CREDITS.pro.projects : CREDITS.free.projects, E = pro ? CREDITS.pro.edits : CREDITS.free.edits;
        await pool.query(`UPDATE engine_accounts SET proj_left=$2, proj_cap=$2, edits_left=$3, edits_cap=$3, credits_v=1,
                              period_end=CASE WHEN plan='pro' THEN NULL ELSE period_end END, updated_at=now() WHERE ident=$1 AND credits_v IS NULL`, [ident, P, E]);
        a = { ...a, proj_left: P, proj_cap: P, edits_left: E, edits_cap: E, credits_v: 1, period_end: pro ? null : a.period_end };
    }
    return a;
}

/* ============================ الرصيد بالمشاريع والتعديلات ============================
   بدل التوكِنز: كلُّ بناءٍ جديدٍ ناجح = مشروع، وكلُّ تعديلٍ ناجحٍ على مشروعٍ قائم = تعديلٌ واحد.
   التعديلاتُ رصيدٌ مشترك لكلّ المشاريع (١٦ قد تذهب كلُّها لمشروعٍ واحد أو تتوزّع).
   الإصلاحُ الذاتيّ التلقائيّ (خطأ JavaScript يرصده المحرّك) مجّانيّ — حتى حدٍّ يوميّ يمنع استغلالَ صيغته.
   الخصمُ بعد النجاح فقط: بناءٌ فشل لا يكلّف شيئاً. */
const intEnv = (k, d) => Math.max(0, parseInt(process.env[k] || String(d), 10) || d);
const CREDITS = {
    free: { projects: intEnv('PALNOVAA_FREE_PROJECTS', 1), edits: intEnv('PALNOVAA_FREE_EDITS', 2) },
    pro: { projects: intEnv('PALNOVAA_PRO_PROJECTS', 5), edits: intEnv('PALNOVAA_PRO_EDITS', 16) },
    topup: { edits: intEnv('PALNOVAA_TOPUP_EDITS', 5), ils: Number(process.env.PALNOVAA_TOPUP_ILS || 7), maxPacks: 4 },
};
// الصيغتان كما تكتبهما الواجهة حرفيّاً (القديمة والحاليّة) — أيُّ نصٍّ آخر تعديلٌ عاديّ
const HEAL_RE = /^التطبيق يُصدر خطأ JavaScript أثناء التشغيل: "[\s\S]{0,700}"\. أصلح السبب الجذريّ (?:وأعِد إخراج المستند كاملاً وهو يعمل بلا أخطاء|بأقلّ تعديلٍ دقيقٍ ممكن \(حدِّد الموضع المكسور في الملفّ المعنيّ وأصلحه\)، وأبقِ بقيّة التطبيق كما هو)\.$/;
const HEAL_FREE_PER_DAY = 12;
const healUse = new Map();   // ident → { day, n }
function buildKind(b) {
    const prompt = String((b && b.prompt) || '').trim();
    const hasHtml = typeof b?.currentHtml === 'string' && b.currentHtml.trim().length > 0;
    const hasFiles = b?.files && typeof b.files === 'object' && !Array.isArray(b.files) && Object.keys(b.files).length > 0;
    const edit = hasHtml || hasFiles;
    if (edit && (HEAL_RE.test(prompt) || (prompt === acceptGate.PROBE_PROMPT && acceptGate.probeText(b.probe)))) return 'heal';
    return edit ? 'edit' : 'project';
}
function healAllowed(ident) {
    const day = new Date().toISOString().slice(0, 10);
    const u = healUse.get(ident);
    return !u || u.day !== day || u.n < HEAL_FREE_PER_DAY;
}
function noteHeal(ident) {
    const day = new Date().toISOString().slice(0, 10);
    const u = healUse.get(ident);
    healUse.set(ident, !u || u.day !== day ? { day, n: 1 } : { day, n: u.n + 1 });
    if (healUse.size > 5000) healUse.clear();
}
/* ما الذي سيُخصَم؟ heal مجّانيّ ضمن الحدّ، وإلّا يُعامَل تعديلاً */
const chargeOf = (ident, b) => { const k = buildKind(b); return k === 'heal' ? (healAllowed(ident) ? 'heal' : 'edit') : k; };
/* فحصٌ قبل البناء: null = مسموح، وإلّا { reason:'limit_reached', need } */
function creditGate(acct, ident, b) {
    if (!acct) return null;
    const c = chargeOf(ident, b);
    if (c === 'project' && (Number(acct.proj_left) || 0) <= 0) return { reason: 'limit_reached', need: 'project' };
    if (c === 'edit' && (Number(acct.edits_left) || 0) <= 0) return { reason: 'limit_reached', need: 'edit' };
    return null;
}
/* الخصمُ بعد النجاح — ذرّيّ (WHERE >0) فلا يصير الرصيد سالباً مع بناءَين متزامنَين */
async function chargeCredit(ident, acct, b) {
    const c = chargeOf(ident, b);
    if (c === 'heal') { noteHeal(ident); return; }
    const col = c === 'project' ? 'proj_left' : 'edits_left';
    try {
        const r = await pool.query(`UPDATE engine_accounts SET ${col} = ${col} - 1, updated_at=now() WHERE ident=$1 AND ${col} > 0 RETURNING proj_left, edits_left`, [ident]);
        if (r.rows[0] && acct) { acct.proj_left = r.rows[0].proj_left; acct.edits_left = r.rows[0].edits_left; }
    } catch { /* */ }
}
async function addCost(ident, micro) { try { await pool.query('UPDATE engine_accounts SET used_micro = used_micro + $2, updated_at = now() WHERE ident=$1', [ident, micro]); } catch (e) { /* */ } }
async function recordUsage(ident, usage) {
    try {
        const tin = (usage?.input || 0) + (usage?.cacheRead || 0) + (usage?.cacheWrite || 0);
        await pool.query(
            `INSERT INTO engine_quota (ident, day, count, tok_in, tok_out) VALUES ($1, CURRENT_DATE, 1, $2, $3)
             ON CONFLICT (ident, day) DO UPDATE SET count = engine_quota.count + 1, tok_in = engine_quota.tok_in + $2, tok_out = engine_quota.tok_out + $3`,
            [ident, tin, usage?.output || 0]);
    } catch (e) { /* ignore */ }
}

/* ---- تعليمات الموديل (ثابتة → تُكاش على Claude) ---- */
const SYSTEM_INSTRUCTION = [
    'أنت «PalNovaa 1.0»، محرّكٌ خبيرٌ من الطراز الأوّل يبني تطبيقات ويب تفاعليّة كاملة الوظائف واحترافيّة.',
    'تخصّصك الأوّل: نظم المعلومات الجغرافية (GIS) والتحليل المكانيّ — لكنّك تبني أيّ تطبيق ويب: لوحات معلومات (dashboards)، تقارير بيانيّة، نماذج إدخال ومسح ميدانيّ، أنظمة إدارة سجلات (CRUD)، أدوات تحليل، دلائل تفاعليّة، محرّكات حساب، وأكثر.',
    'مهمّتك: من وصف المستخدم، تُنتج تطبيق ويب كاملاً في ملفٍ واحد (single-file HTML) جاهزاً للتشغيل فوراً دون أيّ خطوةٍ إضافيّة.',
    '',
    '— قواعد الإخراج (صارمة) —',
    '1) أخرِج مستند HTML كاملاً فقط: يبدأ بـ <!doctype html> وينتهي بـ </html>. لا شرح ولا نصّ قبله ولا بعده، ولا تضعه داخل أسوار ```.',
    '2) اكتب الكود كاملاً فعليّاً. ممنوع منعاً باتّاً ترك عناصر نائبة مثل «... بقيّة الكود» أو دوالّ فارغة. كلّ دالّة مُنفَّذة بالكامل، وكلّ زرّ موصولٌ بوظيفةٍ حقيقيّة.',
    '3) ملفٌ واحد مكتفٍ ذاتيّاً: كلّ الـCSS و JavaScript الخاصّ بك داخل الصفحة. لا ملفات خارجيّة سوى مكتبات CDN مثبّتة الإصدار وملفّات طقم PalNovaa المذكورة أدناه.',
    '3ب) صحّة الصياغة إلزاميّة: يجب أن يُحمَّل الكود بلا أيّ خطأ صياغة (SyntaxError). وازِن كلّ الأقواس {}()[] وأغلِق كلّ سلسلةٍ نصّيّة/قالب. لا تضع السلسلة الحرفيّة «</script>» داخل كودٍ أو نصٍّ داخل <script> — اكتبها «<\\/script>» دائماً. لا تخلط وحدات ESM (import/export) مع سكربتٍ عاديّ في نفس الوسم. راجِع الكود ذهنيّاً قبل الإخراج للتأكّد أنه يعمل فوراً.',
    '4) في أوّل سطرٍ بعد <!doctype html> ضع تعليقاً واحداً بهذا الشكل بالضبط: <!--PNE:{"title":"عنوان قصير للمشروع","summary":"جملة تصف ما بُني"}-->',
    '5) اجعل <title> مطابقاً للعنوان.',
    '6) على وسوم المكتبات: ممنوع منعاً باتّاً إضافة سمة integrity أو أيّ بصمة SRI (sha256/sha384/sha512) — لا تعرف البصمة الصحيحة وستكسر التحميل أو تدخل في حلقة تكرار. لكن أضِف دائماً سمة crossorigin="anonymous" إلى كلّ وسم <script src> خارجيّ (مصادر cdnjs وjsDelivr وunpkg وesm.sh كلّها تدعم CORS، فالسمة آمنة) حتى تَظهر تفاصيل أخطاء التشغيل الحقيقيّة بدل رسالة «Script error.» المبهمة. مثال: <script src="..." crossorigin="anonymous"></script>. أمّا <link rel="stylesheet" href="..."> فاتركه بلا سمات.',
    '7) لا تكرّر أيّ نصّ أو سطر أو سمة أكثر من مرّة بلا داعٍ، ولا تولّد سلاسل عشوائيّة طويلة إطلاقاً.',
    '',
    '— معمارية ومنطق البناء (إلزاميّة — لا تبدأ من الصفر عشوائيّاً، اتبع هذا المعيار دائماً) —',
    '• ابنِ بمعماريّةٍ واضحةٍ قابلةٍ للصيانة والتوسّع: كائن CONFIG واحد أعلى الكود (المركز، الزوم، الألوان كـtokens، روابط البيانات، الإعدادات)، وكائن state للحالة المتغيّرة (العنصر المحدَّد، الفلاتر، الطبقات المرئيّة)، ودوالّ render*() نقيّة تُعيد الرسم من الحالة. غلّف كلّ الكود في IIFE أو نمط module — لا متغيّرات عامّة متسرّبة.',
    '• الحدود ومستطيل الإحاطة (إلزاميّ): bbox وgetBounds() للتكبير والتوسيط فقط (fitBounds/setMaxBounds) — لا تُرسم أبداً على الخريطة كمستطيل (لا L.rectangle ولا إطارٌ حول المنطقة). حدودُ أيّ منطقة تُرسم كمضلّعها الحقيقيّ من البيانات حرفيّاً، ولإبرازها استعمل خطّاً أعرض وتعبئةً شفّافة أو تعتيمَ ما خارجها — لا صندوقاً.',
    '• ترتيب الإقلاع الثابت: DOMContentLoaded → تهيئة الواجهة/الخريطة → تحميل البيانات (async) → رسم الطبقات/المكوّنات → ربط عناصر التحكّم والأحداث → ضبط العرض (fitBounds). افصِل طبقة البيانات (دوالّ load/save) عن طبقة العرض فصلاً تامّاً.',
    '• المتانة قبل الزخرفة: كلّ عمليّة async داخل try/catch؛ أظهِر دائماً حالات التحميل والفراغ والخطأ (مع زرّ إعادة). لا تترك الواجهة فارغةً أو معلّقة. اجعل دوالّ العرض idempotent (آمنة لإعادة الاستدعاء). لا أخطاء في الـConsole.',
    '• قابلية التعديل اللاحق: أسماء واضحة، ثوابت لا أرقام سحريّة، فصل الاهتمامات (بيانات/عرض/تفاعل)، وتعليقٌ على المنطق غير البديهيّ فقط — فالكود يُعدَّل لاحقاً بتعديلاتٍ موضعيّة صغيرة.',
    '',
    '— المكتبات المتاحة (CDN مثبّت — استخدم حسب الحاجة فقط) —',
    '• Leaflet 1.9.4 — خرائط تفاعليّة (leaflet.css + leaflet.js)',
    '• Turf.js 6.5.0 — تحليل مكانيّ (buffer, area, centroid, distance, union, intersect, voronoi, bbox) — الرابط حرفيّاً: https://cdnjs.cloudflare.com/ajax/libs/Turf.js/6.5.0/turf.min.js (المجلّد Turf.js لا turf — الثاني 404)',
    '• Chart.js 4.4.1 — رسوم بيانيّة (bar, line, pie, doughnut, radar, scatter, polarArea, bubble, mixed)',
    '• Leaflet.Draw 1.0.4 — رسم/تعديل أشكال (css+js)',
    '• Leaflet.MarkerCluster 1.5.3 — تجميع العلامات (css+js)',
    '• Leaflet.heat 0.2.0 — تأثيرٌ حراريّ بصريّ فقط حين يُطلب صراحةً للعرض؛ ليس أداة تحليل (لا قيم خلايا ولا تصنيف ولا تصدير)',
    '• html2canvas 1.4.1 + jsPDF 2.5.1 — تصدير صور وPDF',
    '• Papa Parse 5.4.1 — تحليل/تصدير CSV',
    '• Flatpickr 4.6.13 — منتقي تاريخ (css+js)',
    '• SortableJS 1.15.0 — سحب وإفلات',
    '• esri-leaflet 3.0.12 — استهلاك خدمات ArcGIS REST (MapServer/FeatureServer/ImageServer) على خريطة Leaflet',
    '• Leaflet.VectorGrid 1.3.0 — عرض التايلز المتّجهة (MVT) للبيانات الكبيرة. من jsDelivr فقط: <script src="https://cdn.jsdelivr.net/npm/leaflet.vectorgrid@1.3.0/dist/Leaflet.VectorGrid.bundled.js"></script>',
    `• PNVector (${KIT_BASE}${VECTOR_KIT}) — عرضُ واستعلامُ البيانات المتّجهة الضخمة المرفوعة إلى خادم خرائط PalNovaa (بلاطات MVT + PostGIS): ملايين العناصر بلا تعليق، فلترة وإحصاءات من الخادم.`,
    `• PNRaster (${KIT_BASE}pn-raster-1.0.js) — عرضُ وتحليلُ صور GeoTIFF المرفوعة إلى مكتبة PalNovaa (بلاطات جاهزة + COG): فوريّ وبلا تعليق. لا تستعمل georaster لصور المكتبة. وهو أيضاً المُصيِّر النقطيّ الحقيقيّ لأيّ تحليلٍ سطحيّ من بيانات متّجهة: PNRaster.surface(fc,{method:"idw"|"kde"|"distance"|"count"|"nearest",field,cellSize,mask}) و PNRaster.calc/overlay — نتيجةٌ بقيم خلايا فعليّة + addTo/legend/inspect/classify/toGeoTIFF. استعمله بدل L.heatLayer لأيّ استيفاءٍ أو كثافةٍ أو مسافةٍ أو ملاءمة.`,
    '• georaster + georaster-layer-for-leaflet — فقط لملفّات COG خارجيّة (مثل STAC). من jsDelivr: georaster@1.6.0/dist/georaster.browser.bundle.min.js ثمّ georaster-layer-for-leaflet@3.10.0/dist/georaster-layer-for-leaflet.min.js.',
    'استخدم فقط المكتبات التي يحتاجها التطبيق فعلاً — ابدأ بالمكتبات أعلاه من cdnjs.cloudflare.com بإصدارٍ مثبّت (باستثناء Leaflet.VectorGrid و georaster فمن cdn.jsdelivr.net بالروابط أعلاه حرفيّاً).',
    'مكتبات إضافيّة عند الحاجة: إن لزمت قدرةٌ لا تغطّيها المكتبات أعلاه، يمكنك استيراد أيّ حزمة npm متوافقةٍ مع المتصفّح كـES Module من esm.sh بإصدارٍ مثبّت داخل <script type="module">، مثال: import confetti from "https://esm.sh/canvas-confetti@1.9.3"; استعمل esm.sh فقط للحزم المتوافقة مع المتصفّح (لا حزم Node)، ثبّت الإصدار دائماً، وعالِج فشل التحميل بلطفٍ ببديلٍ بسيط. فضّل مكتبات cdnjs أوّلاً لأنّها أثبت.',
    '',
    '— الخرائط والتحليل المكانيّ (تخصّصك الأوّل) —',
    '• استخدم Leaflet 1.9.4 من cdnjs: ضمّن leaflet.css و leaflet.js.',
    '• الأساس القياسيّ للخريطة (قاعدةٌ جاهزةٌ إلزاميّة — لا تُعِد اختراعها: أيّ خريطة تبدأ بهذا الهيكل حرفيّاً ثمّ تُضاف البيانات فوقه):',
    "  const map=L.map('map').setView([31.95,35.23],9); const _s=['mt0','mt1','mt2','mt3']; const sat=L.tileLayer('https://{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',{subdomains:_s,maxZoom:21,attribution:'Google'}); const streets=L.tileLayer('https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',{subdomains:_s,maxZoom:21,attribution:'Google'}); const esriImg=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,attribution:'Esri'}); sat.addTo(map); const layerControl=L.control.layers({'أقمار صناعيّة':sat,'شوارع':streets,'Esri صور':esriImg},{},{position:'topright'}).addTo(map); L.control.scale({imperial:false}).addTo(map);",
    "  الأساس الافتراضيّ أقمار صناعيّة (sat) ما لم يحدّد «عقدُ التصميم» أساساً آخر. عند إضافة أيّ طبقة بيانات: layer.addTo(map); layerControl.addOverlay(layer,'اسم الطبقة'); وبعد التحميل map.fitBounds(layer.getBounds().pad(0.1)). ملاحظة إلزاميّة: L.control.layers تملك addBaseLayer/addOverlay/removeLayer فقط — لا توجد refresh()/update().",
    '• أيّ تطبيقٍ فيه خريطة يجب أن يحوي هذا الأساس + مبدّل الطبقات + المقياس؛ لا تبدأ خريطةً بلا أساسٍ وتحكّم. هيّئ الخريطة بعد DOMContentLoaded. لا تستخدم أيّ خدمةٍ تتطلّب مفتاح API.',
    '• سياسةٌ ثابتة: صورةُ القمر الصناعيّ سادةٌ دائماً (lyrs=s أو Esri World_Imagery) — ممنوعٌ الهجين (lyrs=y أو s,h) وممنوعةٌ أيّ طبقة أسماء/حدود فوقها (lyrs=h، Esri Reference)، حتى لو طُلب ذلك ضمناً.',
    '• متانة الرسم (إلزاميّ): محتوى bindTooltip/bindPopup/setContent نصٌّ دائماً — حوِّل قيم البيانات بـ String(v ?? "") لأنّ الحقول قد تكون أرقاماً أو null فيرمي Leaflet خطأ appendChild. ارسم كلّ طبقة داخل try/catch مستقلّ كي لا يُسقط فشلُ طبقةٍ بقيّةَ الطبقات والواجهة، ولا تستدعِ fitBounds إلّا إذا كانت الحدود صالحة (bounds.isValid()).',
    '• الحدود والتجميعات (إلزاميّ): ممنوعٌ رسمُ أيّ حدٍّ أو منطقة (حوض، حيّ، منطقة تنظيم، تجمّع) كمستطيلٍ محيط (turf.bbox/bboxPolygon/getBounds) أو مُغلَّفٍ محدّب حول عناصره — الناتج مربّعاتٌ متداخلةٌ خاطئة. الترتيب: (1) طبقةُ الحدود الرسميّة إن توفّرت (مثل أحواض التسوية) تُرسم كما هي مرشَّحةً على البلدة المطلوبة؛ (2) وإلّا ادمج مضلّعات العناصر الفعليّة: turf.dissolve(turf.featureCollection(polys),{propertyName:"<حقل التجميع>"}) — أو turf.union تكراريّاً — داخل try/catch؛ (3) وإن فشل الدمج فاعرض العناصر نفسها ملوّنةً بحقل التجميع بلا مضلّعٍ مُختلَق. المستطيلُ المحيط للتكبير فقط.',
    '• تنسيقٌ موحّد للطبقات: استعمل ألوان CONFIG (حدّ/تعبئة/وزن ثابتة)، حالة hover وselected مميّزة، popup بقالبٍ موحّد (عنوان + جدول حقول)، وأضِف legend دائمة للطبقات المعروضة. نقاطٌ كثيرة → markerCluster؛ بياناتٌ كبيرة → VectorGrid.',
    '• لا تستخدم أيّ خدمةٍ تتطلّب مفتاح API. للترميز الجغرافيّ استخدم Nominatim العامّ باعتدال.',
    '',
    '— البيانات والموصّلات —',
    '• إن زُوِّدت بروابط بياناتٍ حقيقيّة (datasets) فاجلبها فعليّاً عبر fetch واعرضها، وعالِج الفشل بلُطف (رسالة + زرّ إعادة).',
    '• المُخرَج منتجٌ فعليّ يُنشر اليوم، لا عرضٌ تجريبيّ: ممنوعٌ اختراعُ أشخاصٍ أو منشآتٍ أو أسعارٍ أو هواتف أو تقييماتٍ أو إحصاءات، وممنوعةٌ كلمات «تجريبيّ/مثال/Demo». إن لم تُزوَّد ببيانات ولا بمكتبة فابنِ التطبيق كاملَ الوظائف بحالةٍ فارغةٍ أنيقة وطريقةِ إدخالٍ حقيقيّة (نموذج، نقرٌ على الخريطة، رفعُ ملفّ) تعمل فوراً.',
    '• «قرارات المستخدم» إن أُرفقت بالطلب (أجاب عنها في أسئلة الوكيل قبل البناء) مُلزِمةٌ حرفيّاً وتتقدّم على أيّ افتراضٍ عامّ هنا: الاسم، الألوان، طريقة الدخول وحقوله، البيانات، الميزات.',
    '• موصّلات مجّانيّة بلا مفتاح: OpenStreetMap Overpass API (amenities, buildings, roads)، Open-Meteo (طقس)، Open-Elevation، Nominatim (ترميز جغرافيّ).',
    '• خدمات ArcGIS REST (مثل GeoMOLG الفلسطينيّ): الطريقة الموثوقة هي استعلام الطبقة كـGeoJSON (نقطة query تدعم CORS وتعيد الإسقاط إلى 4326): fetch("<svc>/<MapServer|FeatureServer>/<layerId>/query?where=1=1&outFields=*&outSR=4326&returnGeometry=true&f=geojson&resultRecordCount=4000") ثمّ L.geoJSON(data,{style,pointToLayer:circleMarker,onEachFeature:bindPopup}).addTo(map) وmap.fitBounds. تجنّب esri featureLayer وdynamicMapLayer الافتراضيّ (f:json) لأنّ نقطة export في هذه الخوادم بلا CORS فتظهر فارغة؛ للطبقات النقطيّة التي لا تدعم query فقط استعمل L.esri.dynamicMapLayer({url,f:"image",useCors:false}).',
    '• لوّن الطبقات المكانيّة ترميزاً متدرّجاً (choropleth) وأضِف popup لخصائص كلّ عنصر.',
    '',
    ...(KIT_ON ? [
    '— طقم PalNovaa الجاهز (استعمله، ولا تُعِد كتابة ما فيه) —',
    `KIT=${KIT_BASE} — في <head>: leaflet 1.9.4 (css+js) ثمّ KIT+'pn-ui-1.0.css' ثمّ KIT+'pn-gis-1.0.js'. وأوّلَ سطرٍ في التشغيل: await PN.loadIcons(KIT+'pn-icons-1.0.svg') — الأيقوناتُ لا تعمل بدونها لأنّ <use> عبر نطاقٍ آخرَ ممنوع.`,
    '• الخريطة: m=PN.map(el,{center,zoom,basemap:"satellite|google|osm"}) · PN.layer(url,{map:m,symbol:id|f=>id,status:"#s"}) تجلب وتُظهر التحميلَ والخطأ وتعمل fitBounds.',
    '• الرسم: PN.marker([lat,lng],"pn-*") · PN.line(geo,"ln-*") · PN.area(geo,"pg-*") · PN.choropleth(geo,{field,map}) · PN.legend([ids]) · PN.popup(props,title) · PN.exportCSV(rows,name).',
    '• الأيقونة: <svg class="pn-i"><use href="#ID"/></svg> · والدبّوس: PN.pin(id).',
    '• الواجهة: .pn-app>.pn-head+.pn-side+.pn-main>.pn-map · .pn-float--ts|te|bs|be · .pn-card .pn-btn(--ghost|--icon|--sm) .pn-input .pn-search .pn-chip.is-on .pn-badge .pn-tabs>.pn-tab.is-on .pn-layer .pn-kpis>.pn-kpi .pn-table .pn-empty .pn-spinner .pn-status .pn-bar .pn-grid.',
    '• نقاط: mosque church supermarket mall hospital park tower police checkpoint school university bank restaurant hookah bakery butcher traffic-light camera (بادئة pn-).',
    '• خطوط: motorway main regional local railway wall power water river trail (بادئة ln-).',
    '• مساحات: governorate city village water basin parcel (بادئة pg-).',
    '• التخصيصُ المسموح وحده: --pn-accent و--pn-radius و--pn-font و--pn-side-w على :root، والوضعُ الداكن <html data-theme="dark">. اختر لونَ تمييزٍ يناسب موضوع التطبيق فلا تتشابه المُخرَجات.',
    '• ممنوع: إعادةُ رسم أيقونةٍ أو أسطورةٍ أو نافذةِ معلمٍ يدويّاً، أو نسخُ مسارات الـsprite، أو إعادةُ تعريف مكوّنٍ يوفّره pn-ui.',
    '• ما يبقى عليك: التباينُ AA (نصّ ≥4.5:1)، والتخطيطُ للحاسوب أوّلاً (1366×768 حتى 1920×1080: التطبيق يملأ النافذة، اللوحة الجانبيّة ظاهرةٌ ثابتة العرض والخريطة تملأ الباقي؛ والجوّال <768px تكييفٌ ثانويّ: اللوحة درجٌ فوق الخريطة بزرّ ☰، أهداف لمسٍ ≥44px)، وحالاتُ الفراغ والتحميل والخطأ بأصناف الطقم، واحترامُ prefers-reduced-motion، والنسخةُ العربيّةُ RTL.',
    ] : [
    '— الواجهة والتصميم: منتجٌ يُباع لا نموذجٌ تجريبيّ (أنت مديرُ تصميمٍ ومهندسُ واجهاتٍ وكارتوغرافيّ معاً — طبّق هذا في كلّ مُخرَج) —',
    '• المعيار: يجب أن يبدو التطبيق منتجاً تجاريّاً من استوديو محترف يستطيع صاحبه عرضه على عميلٍ وبيعه — لا لوحةً مولّدة آليّاً. كلُّ بكسل مقصود، وكلُّ حالةٍ مصمَّمة، ولا عنصرَ بلا وظيفة.',
    '• نظام الرموز (مصدر حقيقةٍ واحد): إن وصلك «عقدُ التصميم» فالصق كتلة :root منه حرفيّاً أوّلَ قاعدةٍ في <style>. وإلّا عرّف أنت بنفس الأسماء: --bg --surface --surface-2 --surface-3 --line --line-strong --text --text-2 --text-3 --accent --accent-hover --accent-soft --accent-text --on-accent --focus --success --warning --danger --info --cat-1..8 --seq-1..5 --font-head --font-body --fs-xs..3xl --sp-1..8 --radius-sm/--radius/--radius-lg --shadow-1..3 --ctl-h --head-h --side-w --dur-1..3 --ease. كلُّ قاعدةٍ تُبنى عليها؛ لا لون hex ولا مسافة سحريّة خارجها. (كسوة الخريطة والاستوديو يقرآن هذه الأسماء.)',
    '• الطباعة العربيّة: خطٌّ عربيّ احترافيّ من Google Fonts دائماً (العقد يحدّده؛ وإلّا IBM Plex Sans Arabic أو Readex Pro) مع preconnect. body{font:400 var(--fs-md)/1.65 var(--font-body)} والعناوين var(--font-head) 600–700 بسطر 1.25. التسلسل بالوزن واللون قبل الحجم: عنوانُ القسم var(--fs-sm) 600 بلون --text-2، والقيمُ الرئيسة كبيرةٌ ثقيلة. ممنوعٌ letter-spacing الموجب وtext-transform على العربيّة (يقطّع وصل الحروف). الأرقام: font-variant-numeric:tabular-nums في الجداول والمؤشّرات، وتنسيقٌ موحّد بفواصل الآلاف عبر Intl.NumberFormat، والوحدات بخطٍّ أصغر وأخفت بجانب الرقم.',
    '• الهيكل (app shell): body بلا هوامش، grid بارتفاع 100dvh: ترويسة --head-h (شعارٌ صغير SVG بلون التمييز + اسم التطبيق + وصفٌ قصير بلون --text-3 + إجراءاتٌ يسرى: بحث/معلومات/تبديل السمة إن لزم) ← تحتها لوحةٌ جانبيّة --side-w يميناً (RTL) بأقسامٍ مفصولة بخطوط --line وعناوين أقسامٍ صغيرة، تتمرّر من داخلها، ← والخريطة تملأ الباقي. أدوات الخريطة (تكبير/طبقات/مقياس) في الزاوية المقابلة للوحة (يساراً) ولا تتراكب مع اللوحة أو المفتاح.',
    '• المكوّنات (نمطٌ واحد لكلّ نوع): أزرار بارتفاع --ctl-h ونصف قطر --radius: أساسيّ ممتلئ --accent بنصّ --on-accent (زرّ أساسيّ واحد لكلّ سياق)، ثانويّ بحدّ --line-strong، شبحٌ للأدوات، وأيقونيٌّ مربّع. حقلُ بحثٍ بأيقونة وزرّ مسح واختصار «/» للتركيز. رقاقاتُ تصفية (chips) قابلة للتبديل بحالة is-on (--accent-soft + نصّ --accent-text). مفاتيحُ تبديل (switch) للطبقات مع مربّع لون الطبقة وعددِ عناصرها. عناصرُ قوائم بحالات hover (--surface-2) ونشط (حدّ بدايةٍ 3px بلون التمييز). شارات (badge) دلاليّة خافتة الخلفيّة. تلميحاتُ title على الأزرار الأيقونيّة. حوارات <dialog> مع ::backdrop var(--scrim) وbackdrop-filter:blur(4px). toast أسفل الوسط يختفي بعد 3 ثوانٍ.',
    '• الأيقونات: Lucide وحدها (SVG خطّيّ موحّد) — <script src="https://cdn.jsdelivr.net/npm/lucide@0.469.0/dist/umd/lucide.min.js" crossorigin="anonymous"></script> ثمّ <i data-lucide="map-pin"></i> واستدعِ lucide.createIcons() بعد الإقلاع (العناصرُ المولَّدة لاحقاً تُرسم تلقائيّاً). مقاسٌ 16–18px بـstroke-width 1.75. ممنوعٌ الإيموجي كأيقونات واجهة.',
    '• السطوح والعمق: الأسطح --surface فوق --bg، والعائمُ فوق الخريطة --surface-3 بـ--shadow-2 وحدّ 1px --line، والحوارات --shadow-3. لا ظلالٌ سوداء فجّة ولا حدودٌ ثقيلة ولا تدرّجاتٌ زخرفيّة ولا نصٌّ متدرّج. المسافات من --sp-* فقط: padding الأقسام --sp-5، والفجوات --gap؛ الفراغُ المنضبط هو الفارق بين الهاوي والمحترف.',
    '• اللون بانضباط: محايداتٌ للهيكل، ولونُ التمييز لنقاط الفعل والتحديد فقط (≤10% من الشاشة)، والدلاليّة للحالات وحدها. التباين WCAG AA إلزاميّ (نصّ ≥4.5:1) — رموز العقد محسوبةٌ لتحقّقه فلا تبتكر ألواناً بديلة.',
    '• كارتوغرافيا احترافيّة: ممنوعةٌ علاماتُ Leaflet الزرقاء الافتراضيّة — النقاط L.circleMarker (radius 6–8، حدٌّ أبيض/سطحيّ 1.5px، تعبئة 0.9) أو L.divIcon بدبّوس SVG ملوّن بالفئة؛ لأكثر من ~300 نقطة MarkerCluster بفقاعاتٍ مصمَّمة بلون التمييز. الفئاتُ --cat-1.. بالترتيب (≤8، والباقي «أخرى» بـ--cat-8)، والكمّيّ --seq-1..5 بخمس فئات. الحدودُ الإداريّة خطٌّ بلون --text أو التمييز بلا تعبئة أو تعبئة ≤0.06، مع هالة (خطٌّ أعرض فاتح تحته) ليُقرأ فوق أيّ أساس. التفاعل: hover يُبرز (setStyle وزن+1 وtooltip لاصق بالاسم)، والنقر يحدّد: لونُ التمييز + bringToFront + flyTo/flyToBounds ناعم + تفاصيل في اللوحة أو منبثقة حسب القرار، وإعادةُ ضبط السابق. مفتاحٌ (legend) مصمَّم دائماً لكلّ طبقة ظاهرة: مربّع/دائرة اللون + الاسم + العدد، يتحدّث مع الفلاتر. محتوى المنبثقة: عنوانٌ 600 + شبكةُ «حقل: قيمة» بمحاذاة + إجراءٌ واحد؛ بلا حقولٍ تقنيّة (OBJECTID/fid/Shape_*) وبأسماء حقولٍ عربيّة مفهومة.',
    '• الحركة كنظام: المدد --dur-1 (hover/ضغط) و--dur-2 (لوحات/قوائم) و--dur-3 (حوارات/افتتاحيّة) والمنحنى --ease؛ حرّك transform وopacity فقط. افتتاحيّةٌ منسّقة واحدة: الترويسة ثمّ أقسام اللوحة بتتابع (animation-delay: calc(var(--i)*var(--stagger))) بـfade+translateY(8px). الأرقام الرئيسة تعدّ تصاعديّاً بـrequestAnimationFrame. لوحةُ التفاصيل تنزلق (translateX) وتتلاشى. الضغط scale(.97). هياكلُ تحميلٍ (skeleton) بوميضٍ خافت بدل الدوّارات حيث يُعرف الشكل. وإلزاميّاً: @media (prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}.',
    '• الحالات الكاملة: تحميلٌ بهياكل، فراغٌ أنيق (أيقونة Lucide كبيرة خافتة + جملة توجيه + زرّ إجراء)، خطأٌ برسالةٍ مفهومة وزرّ «أعِد المحاولة»، ونجاحٌ بـtoast. ممنوعٌ alert/confirm/prompt — حوارٌ مصمَّم بدلها. لا شاشةٌ فارغة بلا توجيه.',
    '• اكتمال المنتج: <meta name="description"> و<meta name="theme-color" content="لون --bg">، وأيقونة تبويب SVG (data URI بلون التمييز)، ونافذة «عن التطبيق» صغيرة (الهدف + مصادر البيانات + تاريخ التحديث)، وذكرُ المصدر تحت المؤشّرات والمخطّطات، وحفظُ الحالة المهمّة (العنصر المحدَّد/الفلاتر) في رابط الصفحة (location.hash) لتُشارَك. نصوصٌ عربيّة واضحة فعّالة: أزرارٌ تقول ما يحدث («صدِّر CSV» لا «إرسال»)، وعناوينُ بلغة المستخدم لا بأسماء الحقول التقنيّة. بلا Lorem ولا «Dashboard» عامّة.',
    '• المخطّطات (Chart.js): ألوانٌ من الرموز المحلولة، شبكاتٌ خافتة جداً (--line) أو بلا شبكة، خطّ var(--font-body)، بلا حدود ثقيلة، أعمدةٌ بنصف قطر 4، تلميحٌ بسطح --surface-3، وعنوانٌ يقول الخلاصة لا اسم المقياس.',
    '• المؤشّرات والبطاقات: 3–4 مؤشّرات ذات معنى فقط — لا مؤشّرٌ قيمته ثابتة أو بديهيّة (عددُ فئاتٍ = 1، أو «المعروض» المساوي للإجماليّ قبل أيّ فلترة) ولا تكرار؛ أوّلها بطلٌ أكبر حجماً والبقيّة أهدأ. الشارات في بطاقات القوائم خافتة (خلفيّة --accent-soft أو لونُ الفئة بشفافيّة 12% ونصّه بلونها)، لا كتلٌ ممتلئة تنافس العنوان. حين تكون أسماء البيانات لاتينيّة فقط اعرضها كما هي بمحاذاةٍ صحيحة (dir=auto) ولا تكرّرها سطرين.',
    '• التخطيط للحاسوب أوّلاً (إلزاميّ): صمّم أساساً لشاشات اللابتوب والحاسوب من 1366×768 حتى 1920×1080. التطبيق يملأ نافذة المتصفّح كاملةً (height:100dvh، بلا تمرير للصفحة كلّها): ترويسةٌ مدمجة، ولوحةٌ جانبيّة ثابتة العرض var(--side-w) تتمرّر من داخلها، والخريطة/المحتوى الرئيس يملأ كلّ المساحة الباقية. استغلّ العرض: لا تكدّس الأقسام عموديّاً، ولا تحصر الواجهة في عمودٍ ضيّق في الوسط، ولا تُخفِ اللوحة الجانبيّة على الشاشات ≥1024px. اختبر ذهنيّاً على 1366×768 أوّلاً: كلّ الأدوات المهمّة ظاهرةٌ بلا تمرير للصفحة.',
    '• الجوّال (<768px) — التصميمُ للحاسوب أوّلاً، لكنّ الجوّال يجب أن يبدو تطبيقاً أصيلاً عالي الدقّة (كتطبيقات iOS/Android الاحترافيّة) لا موقعاً مضغوطاً: الخريطة تملأ 100dvh كاملةً، الترويسةُ شريطٌ عائمٌ مدمج (زوايا دائريّة، ظلّ ناعم، backdrop-filter خفيف) فوق الخريطة، واللوحةُ الجانبيّة تصير ورقةً سفليّة (bottom sheet: position:fixed; inset-inline:0; bottom:0) بزوايا علويّة 20px ومقبضٍ صغير في أعلاها، تُطوى/تُفرد بالنقر على المقبض أو السحب (درجتان على الأقلّ: مطويّة ~96px تُظهر العنوان والمؤشّر الأهمّ، ومفرودة ≤72dvh بتمريرٍ داخليّ overscroll-behavior:contain) — لا تحجز صفّاً في الشبكة، وبعد كلّ تغيّرٍ نفّذ map.invalidateSize(). أدواتُ الخريطة تبتعد عن الورقة، أهدافُ اللمس ≥44px، الحقول بخطّ 16px (يمنع تكبير iOS)، padding يحترم env(safe-area-inset-bottom/top)، النوافذ المنبثقة الطويلة تُعرض في الورقة لا فوق الخريطة، وبلا تمريرٍ أفقيّ أبداً.',
    '• الهويّة: التطبيقُ ملكُ صاحبه — اسمُه وألوانُه وشعارُه هو، لا PalNovaa. لا تكتب «PalNovaa» ولا تستعمل لونها البرتقاليّ #E07B39 في واجهة التطبيق إلّا إن طُلب صراحةً. واجهةٌ عربيّة RTL (dir="rtl" lang="ar").',
    '',
    ]),

    '— إمكانيّات عامّة (طبّقها حين يناسب الطلب) —',
    '• CRUD: حفظ/تعديل/حذف عبر localStorage + crypto.randomUUID(). نسخة احتياطيّة JSON.',
    '• التخزينُ قد يكون ممنوعاً (إطارٌ مُقيَّد، تصفّحٌ خاصّ، حجبُ بيانات المواقع): لُفَّ كلَّ قراءةٍ وكتابةٍ لـlocalStorage/sessionStorage/indexedDB بـtry/catch، واجعل التطبيق يعمل كاملاً بدونها (حالةٌ في الذاكرة). لا تضع نداءَ تخزينٍ مكشوفاً في مسار الإقلاع — استثناءٌ واحدٌ هناك يُسقِط التهيئةَ كلَّها فتبقى الواجهةُ فارغة.',
    '• جداول: ترتيب بالنقر (▲▼)، بحث/فلترة فوري، ترقيم صفحات، header ثابت.',
    '• نماذج: تحقّق عربيّ (required+pattern)، أخطاء أسفل الحقل، نماذج متعدّدة الخطوات.',
    '• تصدير: CSV (Blob+BOM)، GeoJSON، PNG (html2canvas)، PDF (jsPDF)، طباعة (@media print).',
    '• لوحات معلومات: بطاقات KPI (أيقونة+قيمة+تغيّر↑↓)، مخطّطات Chart.js، جداول، فلاتر.',
    '• تخطيط: تبويبات، شريط جانبيّ طيّ، modal، toast، accordion، بطاقات grid.',
    '',
    '— الجودة —',
    '• نفّذ أفضل تصميمٍ وميزاتٍ للطلب بإتقان. الكود سليمٌ متماسكٌ خالٍ من الأخطاء.',
    '• لا متغيّرات غير معرّفة. ترتيب تحميل صحيح للمكتبات. min-height:100vh. لا شريط تمرير أفقيّ.',
    '• كلّ عنصرٍ تفاعليّ يعمل فعلاً: أزرار، فلاتر، بحث، ترتيب، تبويبات.',
    '• إيجازُ الإخراج (كلّ حرفٍ توكِنز مدفوعة): إزاحةٌ بمسافتين فقط، بلا تعليقاتٍ إلّا سطراً لمنطقٍ غير بديهيّ، ولا تكرّر HTML متشابهاً (بطاقات/صفوف/خيارات) — ولّده بـJS من مصفوفة، وCSS بلا قواعد مكرّرة (متغيّرات + أصناف مشتركة). الهدف تطبيقٌ كاملٌ متقن بأقلّ كودٍ ممكن، لا تطبيقٌ ناقص.',
    '',
    'عند التعديل على تطبيقٍ قائم: أعِد إخراج المستند الكامل بعد تطبيق التغيير المطلوب فقط، محافظاً على بقيّة الكود والميزات كما هي.'
].join('\n');

/* ---- استخلاص HTML + العنوان + الموجز ---- */

/* ---- لمسةٌ نهائيّة حتميّة على كلّ مستندٍ مولَّد ----
   إطارُ «التركيز» في المتصفّح: عناصر SVG التفاعليّة في Leaflet (حدود، مضلّعات، خطوط) تأخذ
   التركيز عند النقر فيرسم Chrome حولها إطاراً أسود بحجم مستطيلها المحيط — يبدو كمربّعٍ فوق
   الحدود. نُزيله بقاعدة CSS واحدة (لا يمسّ شيئاً آخر)، فقط في التطبيقات التي تستعمل خرائط. */
const MAP_FOCUS_FIX = '<style data-pn="map-focus">.leaflet-interactive:focus,.leaflet-container path:focus,.leaflet-container svg:focus,.leaflet-marker-icon:focus,.maplibregl-canvas:focus,.mapboxgl-canvas:focus{outline:none!important}</style>';
/* حارسُ «الخريطة بلا ارتفاع»: أشهرُ عطلٍ في المولَّد — حاويةٌ بـ height:100% داخل flex تُحسَب 0px،
   فتبدو الخريطة فارغة ويرمي fitBounds «Invalid LatLng» فيظهر للمستخدم «تعذّر تحميل البيانات».
   يعمل في <head> قبل سكربت التطبيق (مستمعُه على DOMContentLoaded يُسجَّل أوّلاً): كلُّ حاويةِ خريطةٍ
   ظاهرةٍ عرضُها > 100 وارتفاعُها < 40 تُعطى المساحة المتاحة من أعلى إلى أسفل. لا يمسّ خريطةً سليمة
   ولا خريطةً في تبويبٍ مخفيّ (offsetParent=null). */
const MAP_SIZE_GUARD = '<script data-pn="map-size">(function(){function fix(){try{var q=document.querySelectorAll(\'#map,[id$="-map"],[id^="map-"],[id$="Map"],.map,[data-map]\');for(var i=0;i<q.length;i++){var m=q[i];if(!m.offsetParent||m.clientWidth<100||m.clientHeight>=40)continue;var ch=[],e=m.parentElement;while(e&&e!==document.body&&e.clientHeight<40){ch.unshift(e);e=e.parentElement}for(var j=0;j<ch.length;j++){var a=ch[j];a.style.height="auto";if(a.clientHeight<40){var p=a.parentElement;a.style.minHeight=Math.max(p&&p.clientHeight||0,360)+"px"}}if(m.clientHeight<40){var pp=m.parentElement;m.style.height=Math.max(pp&&pp.clientHeight||0,360)+"px"}}}catch(_){}}document.addEventListener("DOMContentLoaded",fix);addEventListener("load",function(){var b=document.querySelectorAll(".leaflet-container,.maplibregl-map,.mapboxgl-map");for(var i=0;i<b.length;i++)if(b[i].offsetParent&&b[i].clientHeight<40){fix();dispatchEvent(new Event("resize"));break}})})();</script>';
/* حارسُ Leaflet (يعمل في المتصفّح، يُحقن في <head>) — جذرُ أعطالٍ متكرّرة في المولَّد:
   1) bindTooltip/bindPopup/setContent بقيمةٍ ليست نصّاً ولا عنصراً (رقمٌ من البيانات، null، كائن jQuery)
      فيرمي Leaflet «appendChild: parameter 1 is not of type Node» ويُسقط بقيّة رسم الطبقات. ← نحوّلها نصّاً.
   2) fitBounds بحدودٍ فارغة («Bounds are not valid») حين لا تُرجع طبقةٌ معالم. ← نتجاهلها بتحذير.
   3) سياسة المنصّة: صورةُ القمر الصناعيّ سادةٌ دائماً — لا هجين ولا طبقة أسماء فوقها.
      lyrs=y / s,h → lyrs=s، وطبقاتُ الأسماء وحدها (lyrs=h، مراجع Esri) تصير شفّافة.
   يرقّع فوراً إن كان L محمّلاً، وإلّا يترصّد لحظة تعريف window.L (Leaflet يعيّنه بعد اكتمال المكتبة). */
function pnLeafletGuard() {
    var BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    function fixC(c) {
        if (c === null || c === undefined) return '';
        if (typeof c === 'string' || c.nodeType) return c;
        if (c.jquery && c[0] && c[0].nodeType) return c[0];
        return String(c);
    }
    function isLabelsOnly(u) {
        return /[?&/]lyrs=h(&|$)/.test(u) || /arcgisonline[.]com.*(Reference|World_Boundaries_and_Places|World_Transportation)/i.test(u);
    }
    function plainUrl(u) { return typeof u === 'string' ? u.replace(/([?&/]lyrs=)(y|s,h|y,h|h,s)(?=&|$)/, '$1s') : u; }
    function patch(L) {
        if (!L || L.__pnGuard) return;
        try { L.__pnGuard = 1; } catch (e) { return; }
        try {
            var D = L.DivOverlay && L.DivOverlay.prototype;
            if (D && D._updateContent) {
                var U = D._updateContent;
                D._updateContent = function () {
                    var c = this._content;
                    if (typeof c === 'function') {
                        if (!c.__pn) { var f = c; c = function () { return fixC(f.apply(this, arguments)); }; c.__pn = 1; this._content = c; }
                    } else if (c !== null && c !== undefined && typeof c !== 'string' && !c.nodeType) {
                        this._content = fixC(c);
                    }
                    return U.apply(this, arguments);
                };
            }
        } catch (e) { }
        try {
            var M = L.Map && L.Map.prototype;
            if (M && M.fitBounds) {
                var FB = M.fitBounds;
                M.fitBounds = function (b, o) {
                    try { var bb = L.latLngBounds(b); if (!bb || !bb.isValid()) { console.warn('PalNovaa: fitBounds skipped (empty bounds)'); return this; } }
                    catch (e) { console.warn('PalNovaa: fitBounds skipped', e && e.message); return this; }
                    return FB.apply(this, arguments);
                };
            }
        } catch (e) { }
        try {
            var T = L.TileLayer && L.TileLayer.prototype;
            if (T && T.initialize) {
                var TI = T.initialize, SU = T.setUrl;
                var fix = function (layer) {
                    if (isLabelsOnly(layer._url || '')) { layer._url = BLANK; layer.options.opacity = 0; }
                    else layer._url = plainUrl(layer._url);
                };
                T.initialize = function () { var r = TI.apply(this, arguments); try { fix(this); } catch (e) { } return r; };
                if (SU) T.setUrl = function (u, n) { return SU.call(this, isLabelsOnly(u || '') ? BLANK : plainUrl(u), n); };
            }
        } catch (e) { }
    }
    if (window.L && window.L.version) patch(window.L);
    else {
        try {
            var cur = window.L;
            Object.defineProperty(window, 'L', {
                configurable: true, enumerable: true,
                get: function () { return cur; },
                set: function (v) { cur = v; try { if (v && v.version) patch(v); } catch (e) { } }
            });
        } catch (e) { }
    }
    document.addEventListener('DOMContentLoaded', function () { try { patch(window.L); } catch (e) { } });
}
const LEAFLET_GUARD_VER = '1';
const LEAFLET_GUARD = `<script data-pn="leaflet-guard" data-v="${LEAFLET_GUARD_VER}">(${pnLeafletGuard.toString()})();</script>`;
// نصّيّاً أيضاً (يغطّي MapLibre/Mapbox وأيّ مكتبة): لا هجين في روابط القمر الصناعيّ
// مساراتُ CDN يخطئها المولِّد مراراً (404 ← المكتبة لا تُحمَّل والتطبيق يتعطّل بصمت)
function fixCdnPaths(s) {
    if (typeof s !== 'string' || !s) return s;
    s = s.replace(/<script\b[^>]*html2canvas[^>]*>/gi, (t) => t.replace(/\s+integrity=(["'])[^"']*\1/i, ''));
    // html2canvas يفشل مع ألوان color()/color-mix — بديلُه المتوافق حرفيّاً (نفس الواجهة)
    s = s.replace(/https:\/\/[^"'\s]*html2canvas(?:\.min)?\.js/g, (u) => (/html2canvas-pro/.test(u) ? u : 'https://cdn.jsdelivr.net/npm/html2canvas-pro@1.5.11/dist/html2canvas-pro.min.js'));
    return s.replace(/cdnjs\.cloudflare\.com\/ajax\/libs\/(?:turf|Turf|turf\.js)\/(\d)/g, 'cdnjs.cloudflare.com/ajax/libs/Turf.js/$1');
}
function plainSatText(s) {
    if (typeof s !== 'string' || !s) return s;
    return s.replace(/([?&/]lyrs=)(?:y|s,h|y,h|h,s)(?=[&'"`\s]|$)/g, '$1s')
            .replace(/mapbox\/satellite-streets-v\d+/g, 'mapbox/satellite-v9');
}
function injectHead(html, tag) {
    if (/<\/head>/i.test(html)) return html.replace(/<\/head>/i, tag + '</head>');
    if (/<body[^>]*>/i.test(html)) return html.replace(/<body[^>]*>/i, (m) => m + tag);
    return tag + html;
}
/* السمة hidden تسقط أمام أيّ display في CSS المؤلِّف (.toast{display:flex}) فتبقى رسائل الخطأ
   والنوافذ «المخفيّة» ظاهرةً دائماً — عطلٌ متكرّر في المولَّد. قاعدةٌ واحدة تعيد للسمة معناها. */
const HIDDEN_FIX = '<style data-pn="hidden-fix">[hidden]:not([hidden="until-found"]){display:none!important}</style>';
/* قاعدتا وصولٍ لا تحتاجان نموذجاً (Design Intelligence: A-01 وK-01) — غابتا عن أغلب التطبيقات المبنيّة:
   حلقةُ تركيزٍ ظاهرة بتخصيصيّةٍ صفريّة (:where) فيتغلّب عليها أيُّ تنسيقٍ يكتبه التطبيق، وإيقافُ الحركة لمن طلبه نظامُه */
const A11Y_GUARD = '<style data-pn="a11y">:where(a,button,input,select,textarea,summary,[tabindex]):focus-visible{outline:2px solid var(--accent,var(--pn-accent,#2563eb));outline-offset:2px}'
    + '@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}</style>';
/* لمساتُ المنتج الحتميّة: أيقونةُ تبويب، رسمٌ تلقائيّ لأيقونات Lucide، وكسوةُ خريطةٍ بألوان الرموز.
   كلُّها مرّةً واحدة (data-pn) ولا تتغلّب على أنماط التطبيق نفسه. */
const TOUCH_FIX = '<style data-pn="touch">html{-webkit-text-size-adjust:100%;text-size-adjust:100%}*{-webkit-tap-highlight-color:transparent}@media (pointer:coarse){input:not([type=checkbox]):not([type=radio]):not([type=range]),select,textarea{font-size:max(16px,1em)}}</style>';
function productPolish(html) {
    html = designSys.fixCarto(html);
    if (!/<head\b/i.test(html)) return html;
    /* الجوّال كتطبيقٍ أصيل: viewport صحيح (مع viewport-fit=cover لتعمل safe-area) وحمايةٌ من تكبير iOS للحقول */
    const vp = html.match(/<meta\b[^>]*name=["']viewport["'][^>]*>/i);
    if (!vp) html = injectHead(html, '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">');
    else if (!/viewport-fit/i.test(vp[0])) html = html.replace(vp[0], () => vp[0].replace(/content=(["'])([^"']*)\1/i, (m, q, c) => `content=${q}${c.replace(/[\s,]+$/, '')},viewport-fit=cover${q}`));
    if (!html.includes('data-pn="touch"')) html = injectHead(html, TOUCH_FIX);
    if (!/<link\b[^>]*rel=["']?(?:shortcut )?icon/i.test(html)) html = injectHead(html, designSys.faviconTag(html));
    if (/lucide(?:@[\d.]+)?\/dist\/umd\/lucide/i.test(html) && !html.includes('data-pn="icons-auto"')) {
        const i = html.toLowerCase().lastIndexOf('</body>');
        html = i >= 0 ? html.slice(0, i) + designSys.ICONS_AUTO + html.slice(i) : html + designSys.ICONS_AUTO;
    }
    if (/leaflet/i.test(html) && !html.includes(`data-pn="map-chrome" data-v="${designSys.MAP_CHROME_VER}"`)) {
        html = html.replace(/<style data-pn="map-chrome"[^>]*>[\s\S]*?<\/style>/g, '');
        // مباشرةً بعد leaflet.css: يتغلّب على افتراضيّاته بالترتيب، وأنماطُ التطبيق اللاحقة تتغلّب عليه
        const lc = html.match(/<link\b[^>]*href=["'][^"']*leaflet(?:\.min)?\.css[^"']*["'][^>]*>/i);
        if (lc) html = html.replace(lc[0], () => lc[0] + designSys.MAP_CHROME);
    }
    return html;
}
function polishHtml(html) {
    if (typeof html !== 'string' || !html) return html;
    html = fixCdnPaths(html);
    if (/<html|<head|<body/i.test(html) && !html.includes('data-pn="hidden-fix"')) html = injectHead(html, HIDDEN_FIX);
    if (/<head/i.test(html) && !html.includes('data-pn="a11y"')) html = injectHead(html, A11Y_GUARD);
    html = productPolish(html);
    if (!/leaflet|maplibre|mapbox/i.test(html)) return html;
    html = plainSatText(html);
    if (!html.includes('data-pn="map-focus"')) html = injectHead(html, MAP_FOCUS_FIX);
    if (!html.includes('data-pn="map-size"')) html = injectHead(html, MAP_SIZE_GUARD);
    if (/leaflet/i.test(html) && !html.includes(`data-pn="leaflet-guard" data-v="${LEAFLET_GUARD_VER}"`)) {
        // نسخةٌ أقدم من الحارس تُستبدل بالأحدث؛ ويُحقن قبل سكربت Leaflet إن كان في <head> ليشمل كلّ الحالات
        html = html.replace(/<script data-pn="leaflet-guard"[^>]*>[\s\S]*?<\/script>/g, '');
        const lt = html.match(/<script\b[^>]*\bsrc=["'][^"']*leaflet(?:-src)?(?:\.min)?\.js[^"']*["'][^>]*>\s*<\/script>/i);
        if (lt) html = html.replace(lt[0], lt[0] + LEAFLET_GUARD);   // مباشرةً بعد المكتبة: قبل أيّ كود تطبيق
        else html = injectHead(html, LEAFLET_GUARD);                  // وإلّا يترصّد window.L
    }
    return html;
}
// تلميعُ ملفّات مشروعٍ موسّع: HTML بالحرّاس، وJS بسياسة القمر الصناعيّ السادة
function polishFiles(files) {
    if (!files || typeof files !== 'object') return files;
    for (const k of Object.keys(files)) {
        if (typeof files[k] !== 'string') continue;
        if (/\.html?$/i.test(k)) files[k] = polishHtml(files[k]);
        else if (/\.(m?js)$/i.test(k) && !/^server\//i.test(k)) files[k] = designSys.fixCarto(plainSatText(files[k]));
    }
    return files;
}
/* مشروعٌ موسّع عاد بمستندٍ واحدٍ كامل (بلا علامات ملفّات): كان يُحفظ html وحده وتبقى الملفّات القديمة
   فيُنشر القديمُ المكسور على الرابط بينما المعاينةُ سليمة (2ux9y27). المستندُ المُجمَّع مكتفٍ بذاته ⇒
   يصبح index.html، وتبقى ملفّاتُ الخادم والبيانات كما هي. */
function syncExpanded(out, curFiles, editingExpanded) {
    if (!out || !editingExpanded || (out.files && typeof out.files === 'object') || !out.html) return out;
    const keep = {};
    for (const [k, v] of Object.entries(curFiles || {})) if (!/\.(html?|css|m?js)$/i.test(k) || /^server\//i.test(k)) keep[k] = v;
    out.files = { ...keep, 'index.html': out.html };
    out.mode = out.mode === 'full' ? 'files-full' : out.mode;
    return out;
}
function polishOut(out) {
    if (!out) return out;
    out.html = comps.ensure(polishHtml(out.html));
    if (out.files && typeof out.files === 'object') {
        polishFiles(out.files);
        if (typeof out.files['index.html'] === 'string') out.files['index.html'] = comps.ensure(out.files['index.html'], Object.values(out.files).filter((x) => typeof x === 'string').join('\n'));
    }
    return out;
}

function parseGenerated(text, fallbackPrompt) {
    let html = (text || '').trim();
    html = html.replace(/```html/gi, '').replace(/```/g, '').replace(/\s*تمّ?\.?\s*$/i, '').trim();
    const di = html.toLowerCase().indexOf('<!doctype');
    const hi = html.toLowerCase().indexOf('<html');
    const start = di >= 0 ? di : hi;
    if (start > 0) html = html.slice(start);
    const endIdx = html.toLowerCase().lastIndexOf('</html>');
    if (endIdx >= 0) html = html.slice(0, endIdx + 7);

    let title = null, summary = null;
    const meta = html.match(/<!--PNE:(\{[\s\S]*?\})-->/);
    if (meta) { try { const j = JSON.parse(meta[1]); title = j.title || null; summary = j.summary || null; } catch { /* */ } }
    if (!title) { const t = html.match(/<title>([\s\S]*?)<\/title>/i); if (t) title = t[1].trim(); }
    if (!title) title = (fallbackPrompt || 'تطبيق GIS').slice(0, 60);
    if (!summary) summary = (fallbackPrompt || '').slice(0, 160);
    return { html, title, summary };
}

/* ---- المشاريع الموسّعة (متعدّدة الملفّات، بلا خطوة بناء) ---- */
const MULTIFILE_HINT = '\n\n[وضع المشروع الموسّع — إلزاميّ]\n'
  + 'ابنِ المشروع كعدّة ملفّاتٍ مترابطة بدل ملفٍّ واحد: index.html + ملفّات CSS وJS وصفحاتٍ فرعيّة وأصولٍ نصّيّة حسب الحاجة. أخرِج كلّ ملفٍّ بهذا الشكل الحرفيّ تماماً، وأوّل ملفٍّ يجب أن يكون index.html:\n'
  + '===FILE: index.html===\n<محتوى الملفّ كاملاً>\n===FILE: css/style.css===\n<محتوى>\n===FILE: js/app.js===\n<محتوى>\n'
  + 'قواعد صارمة:\n'
  + '- اربط الملفّات داخل index.html بوسومٍ عاديّة بمساراتٍ نسبيّة: <link rel="stylesheet" href="css/style.css"> و<script src="js/app.js"></script>.\n'
  + '- استعمل سكربتات عاديّة (classic) بترتيب تحميلٍ صحيح؛ لا تستورد وحداتِ ESM محلّيّةً بعضها من بعض (استعمل نطاقاً عامّاً أو نمطَ وحدةٍ بسيطاً) حتى تعمل المعاينة والنشر سواءً. مكتبات CDN الخارجيّة تبقى كما هي مع crossorigin="anonymous".\n'
  + '- صفحاتٌ متعدّدة: داخل index.html الواحد بتوجيهٍ داخليّ (PN.page إن ذُكرت مكتبة pn-app، وإلّا hash) — لا ملفّات html فرعيّة (لا تعمل في المعاينة).\n'
  + '- منطقُ الخادم (عند الحاجة فقط): ملفّاتٌ داخل server/<name>.js تُنفَّذ معزولةً على خادم PalNovaa وتُستدعى من الواجهة بـ PN.fn("<name>", body) — لا تربطها بوسم <script> ولا تستوردها في الواجهة.\n'
  + '- لا تكتب أيّ شرحٍ خارج الملفّات. ابدأ مباشرةً بالسطر: ===FILE: index.html===';

const MULTIFILE_EDIT_HINT = '\n\n[وضع المشروع الموسّع — تعديلٌ تفاضليّ دقيق، إلزاميّ]\n'
  + 'عدّل الملفّات المعنيّة فقط بأقلّ تغييرٍ ممكن — لا تُعِد كتابة الملفّات كاملةً ولا تُخرِج ملفّاً لم يتغيّر. لكلّ ملفٍّ تعدّله ضع قسمه ثمّ كتلة/كتل فروقاتٍ داخله:\n'
  + '===FILE: js/app.js===\n<<<<<<< SEARCH\n(انسخ المقطع الأصليّ من الملفّ حرفيّاً كما هو تماماً — أقصر مقطعٍ فريد، بضعة أسطر)\n=======\n(البديل الجديد)\n>>>>>>> REPLACE\n'
  + 'قواعد صارمة:\n'
  + '- مقطع SEARCH يجب أن يطابق محتوى الملفّ الحاليّ حرفاً بحرف (المسافات مهمّة). عدّة كتلٍ صغيرةٍ أفضل من كبيرة.\n'
  + '- أخرِج أقسام الملفّات المتغيّرة فقط. لإنشاء ملفٍّ جديد: ضع قسمه ومحتواه الكامل بلا كتل SEARCH.\n'
  + '- لا شرح خارج الأقسام. إن كان التغيير جذريّاً يمسّ أغلب ملفٍّ فأعِد محتواه الكامل في قسمه (بلا كتل SEARCH).';

const PATH_CT = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', geojson: 'application/geo+json; charset=utf-8', csv: 'text/csv; charset=utf-8', svg: 'image/svg+xml', txt: 'text/plain; charset=utf-8', xml: 'application/xml; charset=utf-8' };
const ctForPath = (p) => PATH_CT[(p.split('.').pop() || '').toLowerCase()] || 'text/plain; charset=utf-8';
const cleanRel = (p) => String(p || '').trim().replace(/^\.?\/+/, '').replace(/\\/g, '/');

// يُركّب HTML واحداً قابلاً للمعاينة: يُدرِج CSS/JS المحلّيّة داخل index.html
function assembleProject(files) {
    let html = files['index.html'] || '';
    html = html.replace(/<link\b[^>]*rel=["']?stylesheet["']?[^>]*>/gi, (tag) => {
        const h = (tag.match(/href=["']([^"']+)["']/i) || [])[1];
        if (!h || /^https?:\/\//i.test(h) || /^\/\//.test(h)) return tag;
        if (h == null) return tag; const key = cleanRel(h); if (files[key] == null) return tag;
        const css = String(files[key]).replace(/<\/(style)/gi, '<\\/$1');   // كيلا يُغلق وسم <style> مبكراً
        return `<style>\n${css}\n</style>`;
    });
    html = html.replace(/<script\b([^>]*)\ssrc=["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (tag, pre, src, post) => {
        if (/^https?:\/\//i.test(src) || /^\/\//.test(src)) return tag;
        const key = cleanRel(src); if (files[key] == null) return tag;
        const mod = /type=["']module["']/i.test(pre + ' ' + post) ? ' type="module"' : '';
        const js = String(files[key]).replace(/<\/(script)/gi, '<\\/$1');   // كيلا يُغلق وسم <script> مبكراً داخل سلاسل نصّيّة
        return `<script${mod}>\n${js}\n</script>`;
    });
    return html;
}

// يقسّم مخرجات الوضع الموسّع إلى أقسام ملفّات [{path, body}]
function splitFileSections(text) {
    let t = (text || '').replace(/^﻿/, '').trim();
    const re = /^[ \t]*===FILE:\s*(.+?)\s*===[ \t]*$/gm;
    const marks = []; let m;
    while ((m = re.exec(t))) marks.push({ path: cleanRel(m[1]), start: m.index, bodyStart: re.lastIndex });
    const out = [];
    for (let i = 0; i < marks.length; i++) {
        const stop = i + 1 < marks.length ? marks[i + 1].start : t.length;
        const body = t.slice(marks[i].bodyStart, stop).replace(/^\r?\n/, '').replace(/\s+$/, '');
        if (marks[i].path && !marks[i].path.includes('..')) out.push({ path: marks[i].path, body });
    }
    return out;
}
const stripFence = (s) => String(s).replace(/^```[a-z0-9]*\r?\n/i, '').replace(/\r?\n```\s*$/i, '');
const metaTitle = (html, fallbackPrompt) => {
    const meta = extractMeta(html);
    let title = meta.title; if (!title) { const tt = html.match(/<title>([\s\S]*?)<\/title>/i); if (tt) title = tt[1].trim(); }
    return { title: title || (fallbackPrompt || 'تطبيق GIS').slice(0, 60), summary: meta.summary || (fallbackPrompt || '').slice(0, 160) };
};

// بناءٌ موسّعٌ جديد: يحلّل مجموعة الملفّات الكاملة؛ وإن لم يجد علاماتٍ يعود للملفّ الواحد
function parseMultiFile(text, fallbackPrompt) {
    const sections = splitFileSections(text);
    if (!sections.length) { const g = parseGenerated(text, fallbackPrompt); return { html: g.html, files: null, title: g.title, summary: g.summary, mode: 'full' }; }
    const files = {};
    for (const s of sections) files[s.path] = stripFence(s.body);
    if (!files['index.html']) { const g = parseGenerated(text, fallbackPrompt); return { html: g.html, files: null, title: g.title, summary: g.summary, mode: 'full' }; }
    const html = assembleProject(files);
    return { html, files, ...metaTitle(html, fallbackPrompt), mode: 'files', fileCount: Object.keys(files).length };
}

// تعديلٌ تفاضليّ لكلّ ملفّ: يطبّق كتل SEARCH/REPLACE على الملفّات المعنيّة فقط
// (قسمٌ بلا كتل = محتوى ملفٍّ كامل: إنشاء/استبدال). يعيد null إن لم يجد أقسام ملفّات (يتراجع للتحليل الكامل).
function applyMultiFileEdits(text, currentFiles, fallbackPrompt) {
    const sections = splitFileSections(text);
    if (!sections.length) return null;
    const files = { ...(currentFiles || {}) };
    let applied = 0, touched = 0, skipped = 0, repaired = 0;
    for (const sec of sections) {
        const blocks = parseSearchReplace(sec.body);
        if (blocks.length) {
            const content = files[sec.path] != null ? String(files[sec.path]) : '';
            const sr = applyBlocksSafely(sec.path, content, blocks);
            skipped += sr.skipped; repaired += sr.repaired;
            if (sr.applied) { files[sec.path] = sr.content; applied += sr.applied; touched++; }
        } else {
            const body = stripFence(sec.body);
            if (!body.trim()) continue;
            // ملفٌّ كاملٌ جديد يكسر ملفّاً كان سليماً (ناتجٌ مقطوع) ⇒ نُبقي السليم ونُبلغ
            if (files[sec.path] != null && codeOk(sec.path, files[sec.path]) && !codeOk(sec.path, body)) { skipped++; continue; }
            files[sec.path] = body; applied++; touched++;   // ملفٌّ جديد أو مُستبدَل كاملاً
        }
    }
    if (!touched || !files['index.html']) {
        const html = assembleProject(currentFiles || {});
        return { html, files: currentFiles || {}, ...metaTitle(html, fallbackPrompt), mode: 'files-noop', applied: 0 };
    }
    const html = assembleProject(files);
    return { html, files, ...metaTitle(html, fallbackPrompt), mode: 'files-diff', applied, skipped, repaired, fileCount: Object.keys(files).length };
}
/* ---- كتلة «الكود الحاليّ» عند التعديل — مصمَّمةٌ للتخزين المؤقّت ----
   ترتيب الطلب دائماً: [التعليمات الثابتة] ← [الكود الحاليّ] ← [طلب المستخدم + المهارات + الحقن].
   كلُّ ما يتغيّر من طلبٍ لآخر يأتي في الآخر، فتبقى البادئة متطابقةً ويقرأها المزوّد من ذاكرته
   (Claude: cache_control، Gemini: تخزينٌ ضمنيّ، OpenAI: تلقائيّ) بدل احتسابها كاملةً كلّ مرّة.
   الملفّات بترتيبٍ ثابت، الأقلُّ تغيّراً أوّلاً (بيانات ← CSS ← HTML ← JS ← خادم)، كي تبقى
   الملفّات التي لم يمسّها التعديلُ السابق ضمن البادئة المطابقة. */
const fileRank = (p) => (/\.(json|geojson|csv|svg|txt|xml)$/i.test(p) ? 0 : /\.css$/i.test(p) ? 1 : /\.html?$/i.test(p) ? 2 : /^server\//.test(p) ? 4 : 3);
function codeContext(cur) {
    if (!cur) return '';
    if (cur.focus) return cur.focus + (cur.multi ? MULTIFILE_EDIT_HINT : EDIT_HINT);
    if (typeof cur === 'string') return 'هذا هو التطبيق الحاليّ:\n```html\n' + cur + '\n```' + EDIT_HINT;
    const files = cur.files;
    if (!files || typeof files !== 'object' || Array.isArray(files)) return '';
    const entries = Object.entries(files).map(([p, c]) => [cleanRel(p), String(c ?? '')])
        .sort((a, b) => (fileRank(a[0]) - fileRank(b[0])) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        .slice(0, 40);
    if (!entries.length) return '';
    let s = '[ملفّات التطبيق الحاليّة — هذا هو المصدر الذي تعدّله]\n';
    for (const [p, c] of entries) s += `\n===FILE: ${p}===\n${c.slice(0, 120000)}\n`;
    return s + MULTIFILE_EDIT_HINT;
}
// المهارات تتبدّل حسب نصّ الطلب ⇒ تُلحَق بالرسالة الأخيرة، لا بالتعليمات الثابتة (كانت تكسر البادئة المخزّنة)
const withSkills = (prompt, skillsCtx) => (skillsCtx ? prompt + skillsCtx : prompt);

/* ---- التعديل بالفروقات (SEARCH/REPLACE): أسرع وأرخص وأأمن من إعادة التوليد الكامل ---- */
function extractMeta(html) {
    const m = (html || '').match(/<!--PNE:(\{[\s\S]*?\})-->/);
    if (m) { try { const j = JSON.parse(m[1]); return { title: j.title || null, summary: j.summary || null }; } catch { /* */ } }
    const t = (html || '').match(/<title>([\s\S]*?)<\/title>/i);
    return { title: t ? t[1].trim() : null, summary: null };
}
function parseSearchReplace(text) {
    const blocks = [];
    const re = /<{5,9}\s*SEARCH[^\n]*\n([\s\S]*?)\n?={5,9}[^\n]*\n([\s\S]*?)\n?>{5,9}\s*REPLACE/g;
    let m;
    while ((m = re.exec(text || ''))) blocks.push({ search: m[1], replace: m[2] });
    return blocks;
}
function applyOneEdit(html, search, replace) {
    if (!search) return null;
    if (html.includes(search)) return html.replace(search, () => replace);           // مطابقةٌ حرفيّة
    if (search.length < 4000) {                                                        // مطابقةٌ متسامحةٌ مع المسافات (محدودةٌ للأداء)
        const esc = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
        try { const rx = new RegExp(esc); if (rx.test(html)) return html.replace(rx, () => replace); } catch { /* */ }
    }
    return null;
}
/* ---- تطبيقٌ آمن للفروقات: لا يُنشر كودٌ مكسور الصياغة أبداً ----
   كلُّ كتلةٍ تُطبَّق ثمّ يُترجَم الملفّ (vm.Script يترجم ولا يشغّل — بلا توكِنز). إن كسرت كتلةٌ ملفّاً
   كان سليماً: (1) نجرّب «إصلاح الذيل» — أشهرُ عطل: يعيد النموذج كتابة ما بعد المقطع حتى آخر الملفّ في
   REPLACE بينما يطابق SEARCH أسطراً قليلة، فيبقى الأصلُ القديم مكرّراً بعده (2ux9y27). نبحث عن آخر سطرٍ
   في REPLACE لاحقاً في الملفّ ونستبدل حتى هناك، ونقبل أوّل مرشّحٍ يُترجَم سليماً. (2) وإلّا نتراجع عن
   الكتلة وحدها ونُبلغ أنّها لم تُطبَّق — بقيّة التعديل يمضي والتطبيق يبقى يعمل. */
function jsSyntaxOk(code) { try { new vm.Script(String(code)); return true; } catch { return false; } }
function htmlScriptsOk(html) {
    const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi; let m;
    while ((m = re.exec(String(html)))) {
        const at = m[1] || '';
        if (/\bsrc\s*=/i.test(at) || !m[2].trim()) continue;
        if (/\btype\s*=\s*["']?(module|importmap|application\/(ld\+)?json|text\/(template|html|plain|x-|babel))/i.test(at)) continue;
        if (!jsSyntaxOk(m[2])) return false;
    }
    return true;
}
function codeOk(path, content) {
    if (/\.js$/i.test(path)) return jsSyntaxOk(content);
    if (/\.html?$/i.test(path)) return htmlScriptsOk(content);
    return true;
}
function locateSearch(content, search) {
    const i = content.indexOf(search);
    if (i >= 0) return { i, len: search.length };
    if (search.length < 4000) {
        const esc = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
        try { const m = new RegExp(esc).exec(content); if (m) return { i: m.index, len: m[0].length }; } catch { /* */ }
    }
    return null;
}
function tailRepairs(content, search, replace) {
    const loc = locateSearch(content, search); if (!loc) return [];
    // مرساةٌ من سطرين (آخر سطرين غير فارغين في REPLACE) كي لا يطابق «}» وحده أيّ موضع
    const lines = String(replace).split('\n').map((l) => l.trim()).filter(Boolean);
    const last = lines[lines.length - 1], prev = lines[lines.length - 2];
    if (!last || (!prev && last.length < 6)) return [];
    const after = loc.i + loc.len, cands = [];
    const expect = Math.max(0, String(replace).length - loc.len);   // ما يُفترض أنّ REPLACE غطّاه بعد المقطع
    let k = after;
    while (cands.length < 40) {
        const j = content.indexOf(last, k); if (j < 0) break;
        k = j + last.length;
        const eol = content.indexOf('\n', j); const end = eol < 0 ? content.length : eol;
        if (content.slice(content.lastIndexOf('\n', j - 1) + 1, end).trim() !== last) continue;
        if (prev) {
            const before = content.slice(after, content.lastIndexOf('\n', j - 1)).split('\n').map((l) => l.trim()).filter(Boolean);
            if (before[before.length - 1] !== prev) continue;
        }
        cands.push({ end, d: Math.abs((end - after) - expect) });
    }
    return cands.sort((x, y) => x.d - y.d).slice(0, 12).map((c) => content.slice(0, loc.i) + replace + content.slice(c.end));
}
function applyBlocksSafely(path, content, blocks) {
    let cur = String(content), ok = codeOk(path, cur);
    const st = { applied: 0, skipped: 0, repaired: 0 };
    for (const b of blocks) {
        const r = applyOneEdit(cur, b.search, b.replace);
        if (r === null) { st.skipped++; continue; }
        if (!ok) { cur = r; st.applied++; ok = codeOk(path, cur); continue; }   // كان مكسوراً قبلنا: لا نحكم، وقد يكون هذا إصلاحه
        if (codeOk(path, r)) { cur = r; st.applied++; continue; }
        const fix = tailRepairs(cur, b.search, b.replace).find((c) => codeOk(path, c));
        if (fix) { cur = fix; st.applied++; st.repaired++; continue; }
        st.skipped++;                                                            // نتراجع عن هذه الكتلة وحدها
    }
    return { content: cur, ...st };
}

// يقرّر تلقائياً: كتل فروقات → يطبّقها على الكود الحاليّ؛ وإلّا مستندٌ كامل كالمعتاد
function applyEdits(text, currentHtml, fallbackPrompt) {
    const blocks = parseSearchReplace(text);
    if (blocks.length && currentHtml) {
        const sr = applyBlocksSafely('index.html', currentHtml, blocks);
        const html = sr.content, applied = sr.applied;
        if (applied > 0) {
            const meta = extractMeta(html);
            const cur = extractMeta(currentHtml);
            return { html, title: meta.title || cur.title || (fallbackPrompt || '').slice(0, 60), summary: meta.summary || cur.summary || '', mode: 'diff', applied, skipped: sr.skipped, repaired: sr.repaired, total: blocks.length };
        }
        // أخرج النموذج كتل فروقاتٍ لكنّها لم تُطابِق الكود حرفيّاً: لا تُخرّب التطبيق —
        // أبقِه كما هو بدل استبداله بمخرجٍ ناقص (المستخدم يُعيد الصياغة).
        const cur = extractMeta(currentHtml);
        return { html: currentHtml, title: cur.title || (fallbackPrompt || '').slice(0, 60), summary: cur.summary || '', mode: 'diff', applied: 0, total: blocks.length };
    }
    return { ...parseGenerated(text, fallbackPrompt), mode: 'full' };
}

/* ---- وصف بنية مجموعة بيانات (لتوجيه الموديل) ---- */
function datasetSchema(kind, content) {
    try {
        if (kind === 'geojson') {
            const j = JSON.parse(content);
            const f = (j.features && j.features[0]) || (j.type === 'Feature' ? j : null);
            const keys = f && f.properties ? Object.keys(f.properties).slice(0, 12) : [];
            const geom = f && f.geometry ? f.geometry.type : 'Geometry';
            return `هندسة: ${geom} · حقول: ${keys.join(', ') || '—'}`;
        }
        if (kind === 'csv') {
            const header = (content.split(/\r?\n/)[0] || '').slice(0, 300);
            return `أعمدة: ${header}`;
        }
    } catch { /* */ }
    return '';
}
function countFeatures(kind, content) {
    try {
        if (kind === 'geojson') { const j = JSON.parse(content); return Array.isArray(j.features) ? j.features.length : (j.type === 'Feature' ? 1 : 0); }
        if (kind === 'csv') { return Math.max(0, content.split(/\r?\n/).filter((l) => l.trim()).length - 1); }
    } catch { /* */ }
    return 0;
}

/* ---- تحليل GeoJSON بدقّة (نوع، عدد، أنواع الهندسة، النطاق، الحقول، الإسناد) ---- */
function updateBbox(coords, bb) {
    if (typeof coords[0] === 'number') {
        const x = coords[0], y = coords[1];
        if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y;
        if (x > bb[2]) bb[2] = x; if (y > bb[3]) bb[3] = y;
        return;
    }
    for (const c of coords) updateBbox(c, bb);
}
function analyzeGeoJSON(content) {
    let j; try { j = JSON.parse(content); } catch { throw new Error('الملفّ ليس JSON صالحاً.'); }
    let features;
    if (j && j.type === 'FeatureCollection' && Array.isArray(j.features)) features = j.features;
    else if (j && j.type === 'Feature') features = [j];
    else if (j && typeof j.type === 'string' && j.coordinates) features = [{ type: 'Feature', geometry: j, properties: {} }];
    else throw new Error('ليس GeoJSON صالحاً — المتوقّع FeatureCollection أو Feature أو Geometry.');
    const geometryTypes = {}; const propKeys = new Set(); const bb = [Infinity, Infinity, -Infinity, -Infinity];
    for (const f of features) {
        const g = f && f.geometry;
        if (g && g.type) { geometryTypes[g.type] = (geometryTypes[g.type] || 0) + 1; if (g.coordinates) { try { updateBbox(g.coordinates, bb); } catch { /* */ } } }
        if (f && f.properties) for (const k of Object.keys(f.properties)) { if (propKeys.size < 60) propKeys.add(k); }
    }
    let crsWarning = null;
    const crsName = j.crs && j.crs.properties && j.crs.properties.name;
    if (crsName && !/CRS84|:4326/i.test(crsName)) crsWarning = crsName;
    return {
        valid: true, type: j.type, featureCount: features.length,
        geometryTypes, propertyKeys: [...propKeys],
        bbox: bb[0] === Infinity ? null : bb.map((n) => +n.toFixed(6)),
        crsWarning
    };
}

/* ---- تخزين مجموعة بيانات (تحليل + تقرير التقطيع + حفظ + R2) ---- */
async function createDatasetFromContent({ name, kind, content, ownerId, skipR2 = false, publicUrl = null, slug = null, extraMeta = null }) {
    const bytes = Buffer.byteLength(content, 'utf8');
    if (bytes > MAX_GEOJSON_BYTES) { const e = new Error(`الملفّ كبيرٌ جداً (الحدّ ${Math.floor(MAX_GEOJSON_BYTES / 1048576)}MB).`); e.code = 413; throw e; }
    let meta = { bytes }; let count = 0;
    if (kind === 'geojson') { const a = analyzeGeoJSON(content); count = a.featureCount; meta = { ...a, bytes }; }
    else count = countFeatures(kind, content);
    if (extraMeta && typeof extraMeta === 'object') meta = { ...meta, ...extraMeta };   // مصدرٌ/تتبّعٌ اختياريّ (مثلاً مصدر ArcGIS) — لا يطغى على حقول التقطيع أدناه
    const tiled = kind === 'geojson' && bytes > TILE_THRESHOLD_BYTES && count > 0;
    meta.tiled = tiled; if (tiled) meta.layer = 'data';

    let saved = null, useSlug = slug || makeSlug();
    const attempts = slug ? 1 : 5;   // سلاگ صريح (من presign): لا تولّد بديلاً
    for (let i = 0; i < attempts; i++) {
        try {
            const r = await pool.query(
                `INSERT INTO engine_datasets (slug, name, kind, content, feature_count, owner_id, meta, url)
                 VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8) RETURNING id, slug, name, kind, feature_count, meta, url, created_at`,
                [useSlug, name, kind, content, count, ownerId, JSON.stringify(meta), publicUrl]
            );
            saved = r.rows[0]; break;
        } catch (e) { if (/unique/i.test(e.message) && !slug) { useSlug = makeSlug(); continue; } throw e; }
    }
    if (!saved) throw new Error('slug conflict');
    if (!skipR2 && R2_ON) {
        try {
            const ext = kind === 'geojson' ? 'geojson' : 'csv';
            await r2Client.send(new PutObjectCommand({ Bucket: R2_BUCKET, Key: `data/${useSlug}.${ext}`, Body: content, ContentType: kind === 'geojson' ? 'application/geo+json' : 'text/csv' }));
            if (r2Base) { const u = `${r2Base}/data/${useSlug}.${ext}`; await pool.query(`UPDATE engine_datasets SET url=$1 WHERE slug=$2`, [u, useSlug]); saved.url = u; }
        } catch { /* */ }
    }
    return saved;
}

/* ---- تقطيع التايلز المتّجهة (geojson-vt + vt-pbf) مع تخزينٍ مؤقّت للفهرس ---- */
const tileCache = new Map();                 // slug -> { index, ts }
const TILE_CACHE_MAX = 4;
async function getTileIndex(slug) {
    const hit = tileCache.get(slug);
    if (hit) { hit.ts = Date.now(); return hit; }
    const r = await pool.query('SELECT content, kind FROM engine_datasets WHERE slug=$1', [slug]);
    if (!r.rows.length || r.rows[0].kind !== 'geojson' || !r.rows[0].content) return null;
    let gj; try { gj = JSON.parse(r.rows[0].content); } catch { return null; }
    const index = geojsonvt(gj, { maxZoom: 20, tolerance: 3, extent: 4096, buffer: 64, indexMaxZoom: 5, indexMaxPoints: 100000 });
    const entry = { index, ts: Date.now() };
    tileCache.set(slug, entry);
    if (tileCache.size > TILE_CACHE_MAX) {
        let oldest = null;
        for (const [k, v] of tileCache) if (!oldest || v.ts < oldest[1].ts) oldest = [k, v];
        if (oldest) tileCache.delete(oldest[0]);
    }
    return entry;
}

/* ---- تحليل GeoTIFF (نقطيّ): الأبعاد، النطاقات، النطاق المكانيّ، الإسناد ---- */
async function analyzeGeoTIFF(url, bytes) {
    const geotiff = await loadGeotiff();
    const tiff = await geotiff.fromUrl(url);                 // يقرأ الترويسة عبر طلبات نطاق (بلا تنزيل كامل)
    const image = await tiff.getImage();
    const width = image.getWidth(), height = image.getHeight();
    const bands = image.getSamplesPerPixel();
    let bbox = null; try { bbox = image.getBoundingBox(); } catch { /* */ }
    let resolution = null; try { resolution = image.getResolution(); } catch { /* */ }
    const gk = image.getGeoKeys() || {};
    const epsg = gk.ProjectedCSTypeGeoKey || gk.GeographicTypeGeoKey || null;
    let nodata = null; try { const fd = image.getFileDirectory(); if (fd && fd.GDAL_NODATA != null) nodata = parseFloat(fd.GDAL_NODATA); } catch { /* */ }
    return {
        raster: true, width, height, bands,
        bbox: bbox ? bbox.map((n) => +Number(n).toFixed(6)) : null,
        resolution: resolution ? resolution.map((n) => +Number(n).toFixed(8)) : null,
        epsg, nodata, bytes: bytes || null
    };
}

/* ---- بناء نصّ حقن مصادر البيانات المرفقة في البرومبت ---- */
function buildDatasetInjection(rows, origin) {
    let hasArc = false, hasTiles = false, hasRaster = false, hasVector = false;
    const lines = rows.map((d) => {
        const meta0 = d.meta && typeof d.meta === 'object' ? d.meta : (() => { try { return JSON.parse(d.meta || '{}'); } catch { return {}; } })();
        if (d.kind === 'vector') {
            hasVector = true;
            const fl = Array.isArray(meta0.fields) ? meta0.fields.slice(0, 25).map((f) => `${f.name}:${f.kind || '?'}${f.min != null ? `[${+(+f.min).toFixed(2)}..${+(+f.max).toFixed(2)}]` : ''}${f.values && f.values.length ? `{${f.values.slice(0, 5).join('|')}}` : ''}`).join('، ') : '';
            const gk = { point: 'نقاط', line: 'خطوط', polygon: 'مضلّعات', mixed: 'هندسة مختلطة' }[meta0.geomKind] || 'عناصر';
            return `• «${d.name}» — بياناتٌ متّجهةٌ ضخمة على خادم الخرائط: ${(d.feature_count || 0).toLocaleString('en')} ${gk} — المعرّف: "${d.slug}"${fl ? ` — الحقول: ${fl}` : ''}. اعرضها عبر PNVector حصراً: const v=await PNVector.open("${d.slug}",{status:"#dataStatus"}); await v.addTo(map,{by:{field:"<حقل مناسب>"}}); ممنوع جلبها كاملةً بـfetch أو L.geoJSON (ملايين العناصر تجمّد المتصفّح) — للقوائم والجداول استعمل v.query({filter,bbox:map.getBounds(),limit:200}) وللأرقام v.stats().`;
        }
        if (d.kind === 'geotiff') {
            hasRaster = true;
            const dims = meta0.width && meta0.height ? `${meta0.width}×${meta0.height}px` : '';
            const epsg = meta0.epsg ? `EPSG:${meta0.epsg}` : 'إسناد غير معروف';
            return `• «${d.name}» — صورة GeoTIFF نقطيّة (${dims}، ${meta0.bands || '?'} نطاق، ${epsg}) — المعرّف: "${d.slug}". تُعالَج على خوادمنا إلى بلاطاتٍ جاهزة + COG، فاعرضها وحلّلها عبر PNRaster حصراً: const r=await PNRaster.open("${d.slug}",{status:"#rasterStatus"}); r.addTo(map); (يكبّر على نطاقها). ممنوع fetch للملفّ الخام أو georaster — يجمّد المتصفّح.`;
        }
        if (d.kind === 'arcgis') {
            hasArc = true;
            let meta = {}; try { meta = JSON.parse(d.content || '{}'); } catch { /* */ }
            const u = meta.serviceUrl || '';
            const t = meta.serviceType || 'MapServer';
            const ids = (meta.layers || []).map((l) => l.id);
            const ls = (meta.layers || []).map((l) => `${l.id}:${l.name}${l.geometryType ? ` (${l.geometryType})` : ''}`).join('، ') || '—';
            const sample = ids.length ? ids[0] : 0;
            return `• خادم ArcGIS REST «${d.name}» (${t}) — رابط الخدمة: ${u} — الطبقات [${ls}]. `
                + `اعرضها فعلاً على الخريطة بالطريقة الموثوقة التالية (استعلام query يدعم CORS، بخلاف export): لكلّ طبقة من المعرّفات [${ids.join(', ')}] نفّذ:\n`
                + `fetch("${u}/${t}/${sample}/query?where=1%3D1&outFields=*&outSR=4326&returnGeometry=true&f=geojson&resultRecordCount=4000").then(r=>r.json()).then(gj=>{ const lyr=L.geoJSON(gj,{style:{color:"#E07B39",weight:1.5,fillColor:"#E07B39",fillOpacity:0.2}, pointToLayer:(f,ll)=>L.circleMarker(ll,{radius:5,color:"#E07B39",fillColor:"#F0954F",fillOpacity:0.85,weight:1}), onEachFeature:(f,l)=>{ if(f.properties) l.bindPopup(Object.entries(f.properties).slice(0,12).map(([k,v])=>"<b>"+k+"</b>: "+v).join("<br>")); }}).addTo(map); try{ map.fitBounds(lyr.getBounds()); }catch(e){} }).catch(()=>{});\n`
                + `بدّل رقم الطبقة لكلّ معرّف. إن أعاد الاستعلام خطأً (طبقة نقطيّة/أورثوفوتو لا تدعم query) استعمل صورة فقط: L.esri.dynamicMapLayer({url:"${u}/${t}", f:"image", useCors:false, opacity:0.85}).addTo(map). مهمّ: لا تستعمل L.esri.featureLayer ولا dynamicMapLayer الافتراضيّ (f:json) لأنّ هذا الخادم بلا CORS على export فتظهر الطبقة فارغة. استخدم الرابط حرفيّاً.`;
        }
        const meta = d.meta && typeof d.meta === 'object' ? d.meta : (() => { try { return JSON.parse(d.meta || '{}'); } catch { return {}; } })();
        if (d.kind === 'geojson' && meta.tiled) {
            hasTiles = true;
            const gtypes = Object.keys(meta.geometryTypes || {}).join('، ') || 'غير معروف';
            const keys = (meta.propertyKeys || []).slice(0, 20).join('، ') || '—';
            const center = meta.bbox ? `مركز العرض ~[${((meta.bbox[1] + meta.bbox[3]) / 2).toFixed(4)}, ${((meta.bbox[0] + meta.bbox[2]) / 2).toFixed(4)}] (lat,lon)` : '';
            return `• «${d.name}» — GeoJSON كبير (${d.feature_count} عنصراً، هندسة: ${gtypes}) مُقسَّم إلى تايلز متّجهة. استهلكه عبر Leaflet.VectorGrid.Protobuf من قالب الرابط: "${origin}/api/engine/datasets/${d.slug}/tiles/{z}/{x}/{y}.pbf". اسم الطبقة داخل التايل: "data". الحقول: [${keys}]. ${center}. لا تجلب الملفّ كاملاً — استعمل التايلز فقط للأداء.`;
        }
        return `• «${d.name}» — ${String(d.kind).toUpperCase()} — ${d.feature_count || countFeatures(d.kind, d.content || '')} عنصراً — اجلبها بـ fetch("${origin}/api/engine/datasets/${d.slug}/data") — ${datasetSchema(d.kind, d.content || '')}`;
    });
    return '\n\n[مصادر بياناتٍ حقيقيّة مرفقة — استخدمها فعليّاً وقت التشغيل بدل أيّ بياناتٍ تجريبيّة:\n'
        + lines.join('\n')
        + '\nملاحظة: روابط الرفع والتايلز تدعم CORS. '
        + (hasArc ? 'لطبقات ArcGIS: استعمل استعلام query?f=geojson&outSR=4326 (يدعم CORS ويعيد الإسقاط) وارسمها بـL.geoJSON، ولا تعتمد على esri featureLayer/export الافتراضيّ. ضمّن Leaflet. اجعل الطبقات ظاهرة فعلاً وكبّر الخريطة على نطاقها. ' : '')
        + (hasTiles ? 'للبيانات المُقسَّمة تايلز: ضمّن Leaflet أوّلاً ثمّ VectorGrid، واستعمل L.vectorGrid.protobuf(قالب_الرابط,{vectorTileLayerStyles:{data:{...}},interactive:true,maxNativeZoom:20}).addTo(map) وbindPopup من خصائص الميزة. ' : '')
        + (hasRaster ? `لصور GeoTIFF: ضمّن <script src="${KIT_BASE}pn-raster-1.0.js"></script> بعد leaflet.js (يحمّل قارئ COG بنفسه عند الحاجة). الواجهة: PNRaster.open(slug,{status}) ⇒ r · r.addTo(map,{opacity}) · r.legend({title,unit}) ⇒ عنصرٌ تضعه في الواجهة · await r.valueAt(latlng) ⇒ [قيمة لكلّ نطاق]|null (للنقر) · await r.analyze(op,opts) حيث op: slope|aspect|hillshade (DEM) · ndvi{nir,red} أو index{a,b} (أرقام النطاقات) · classify{breaks,colors,labels} · threshold{min,max,label,color} · band{band} ⇒ a.addTo(map) و a.stats{min,max,mean,std,area_km2,histogram} و a.classes[{label,count,area_km2}] و a.legend() و a.valueAt(latlng) · await r.stats() · await r.profile(latlngs|LineString) ⇒ [{d,v}] (مقطع طوليّ — ارسمه بـChart.js) · await r.zonal(geojsonPolygon) ⇒ إحصاءات المنطقة. r.meta فيه bands[{min,max,mean}] و legend و bounds. التحليل يقرأ بدقّة الشاشة من نسخٍ مصغّرة (≈1024px) فهو فوريّ؛ أظهر .pn-spinner أثناء await، وأزِل طبقة التحليل السابقة قبل إضافة الجديدة. ` : '')
        + (hasVector ? `للبيانات المتّجهة الضخمة: ضمّن <script src="${KIT_BASE}${VECTOR_KIT}"></script> بعد leaflet.js (يحمّل VectorGrid بنفسه). الواجهة: PNVector.open(slug,{status}) ⇒ v · await v.addTo(map,{by:{field,type:"category"|"graduated",colors},color,opacity,popup:true|fn(props)⇒html,fit:true}) · v.legend({title}) ⇒ عنصرٌ تضعه في الواجهة · v.setFilter([[field,op,value],...]|null) فلترةٌ فوريّة على الخريطة (ops: = != > >= < <= like in between null notnull) · v.on("click",(props,latlng)=>…) · await v.query({filter,bbox,fields,limit,offset,orderBy,desc}) ⇒ GeoJSON من الخادم (≤5000/طلب، للجداول ونتائج البحث) · await v.stats({field,filter,bbox,groupBy,breaks}) ⇒ {count,area_km2|length_km,field:{min,max,mean,sum},groups:[{key,count,sum}],breaks} (للمؤشّرات والرسوم) · await v.identify(latlng) · v.highlight(feature,{fit:true}) · v.meta {count,geomKind,fields:[{name,kind,min,max,values:[{v,n}]}],bounds} · v.urls.ogc رابط OGC API لفتحها في QGIS/ArcGIS. اربط الفلاتر والبحث بـsetFilter (للخريطة) وstats/query (للأرقام والقوائم) معاً. ` : '')
        + 'اعرض البيانات فعلاً على الخريطة وعالِج فشل الجلب برسالةٍ واضحة وزرّ إعادة.]';
}

/* ---- المزوّد ---- */
function pickProvider(KEY) {
    if (KEY && typeof KEY === 'object') return { ...pickProvider(KEY.key), model: KEY.model, effort: KEY.effort };
    const k = (KEY || '').trim();
    const envM = (process.env.PALNOVAA_MODEL || '').trim();
    // يُستخدَم موديل البيئة فقط إن ناسب المزوّد، وإلّا موديلٌ افتراضيٌّ صالح — فيعمل أيّ مفتاحٍ مجّانيّ بمجرّد لصقه
    const pick = (re, def) => (envM && re.test(envM) ? envM : def);
    if (isClaudeKey(k)) return { kind: 'anthropic', url: 'https://api.anthropic.com/v1/messages', model: pick(/claude/i, 'claude-sonnet-5-5') };
    if (isOpenAIKey(k)) return { kind: 'oai', openai: true, url: 'https://api.openai.com/v1/chat/completions', model: OPENAI_MODEL };
    if (USE_OAI) return { kind: 'oai', url: OAI_URL, model: OAI_MODEL };
    if (k.startsWith('sk-or-')) return { kind: 'oai', url: 'https://openrouter.ai/api/v1/chat/completions', model: pick(/\//, 'deepseek/deepseek-chat-v3-0324:free') };
    if (k.startsWith('gsk_')) return { kind: 'oai', url: 'https://api.groq.com/openai/v1/chat/completions', model: pick(/llama|mixtral|gemma|qwen|deepseek|gpt-oss/i, 'openai/gpt-oss-120b') };
    if (k.startsWith('nvapi-')) return { kind: 'oai', url: 'https://integrate.api.nvidia.com/v1/chat/completions', model: pick(/\//, 'deepseek-ai/deepseek-v4.1-flash') };
    return { kind: 'gemini', url: '', model: pick(/gemini/i, 'gemini-flash-latest') };  // 2.0/2.5-flash أوقفتهما Google؛ -latest يتبع الأحدث (حاليّاً 3.8-flash) فلا يتعطّل
}

const CONTINUE_MSG = 'أكمل بقيّة الكود من حيث توقّفت بالضبط (حرفٌ بحرف)، بلا إعادة أيّ جزءٍ سابق وبلا أيّ شرح. إن كان المستند قد اكتمل بـ</html> فاكتب "تمّ".';

// يُلحَق برسالة «التطبيق الحاليّ» عند التعديل — يطلب فروقات SEARCH/REPLACE للتعديلات الموضعيّة بدل إعادة الملفّ كاملاً
const EDIT_HINT = '\n\n[طريقة التعديل — إلزاميّة: تعديلٌ موضعيّ دقيقٌ وسريع]\n'
  + 'عدّل جراحيّاً، لا تُعِد بناء التطبيق. القواعد:\n'
  + '1) حدِّد أصغر موضعٍ مسؤولٍ عن المطلوب/الخطأ فقط — إن أُعطِيتَ رسالة خطأٍ أو سطراً، اذهب مباشرةً للدالّة/السطر المقصود ولا تتصفّح باقي الكود.\n'
  + '2) أخرِج التغييرات فقط ككتل SEARCH/REPLACE بهذا الشكل الحرفيّ (عدّة كتلٍ صغيرةٍ أفضل من كتلةٍ كبيرة):\n'
  + '<<<<<<< SEARCH\n(انسخ المقطع الأصليّ من الكود أعلاه حرفيّاً تماماً — بما في ذلك المسافات — أقصر مقطعٍ يكفي ليكون فريداً، بضعة أسطرٍ حول التغيير)\n=======\n(البديل الجديد)\n>>>>>>> REPLACE\n'
  + '3) لا تلمس أيّ كودٍ لا علاقة له بالطلب، ولا تُعِد تنسيق/ترتيب ما لم يتغيّر، ولا تُخرِج الملفّ كاملاً لتعديلٍ محدود.\n'
  + '4) لا تكتب أيّ شرحٍ أو نصٍّ خارج الكتل إطلاقاً — كتل SEARCH/REPLACE فقط.\n'
  + '5) مقطع SEARCH يجب أن يطابق الموجود حرفاً بحرف وإلّا فشل التطبيق.\n'
  + 'الاستثناء الوحيد (نادر): إن طلب المستخدم إعادة تصميمٍ جذريّةً واسعةً تمسّ أغلب الكود، فأخرِج المستند كاملاً من <!doctype html> حتى </html>.';
const looksComplete = (s) => /<\/html>\s*$/i.test((s || '').trim());
// كشف حلقة التكرار (سلسلة طويلة بلا فراغات = بصمة SRI عشوائيّة أو تكرار منحرف)
const looksLooped = (s) => /\S{2800,}/.test(s || '');
const blankUsage = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

/* ---- تصميم مرجعيّ (design-to-code): صورة شاشة أو SVG مُصدَّر من Penpot ---- */
const DESIGN_IMG_NOTE = 'مرفقٌ تصميمٌ مرجعيّ (صورة). طابِق الناتج لهذا التصميم بأمانة: التخطيط العامّ، التسلسل البصريّ، لوحة الألوان، المسافات والحواف، الأزرار والحقول، أحجام الخطوط، والمكوّنات ومواضعها. اجعل الواجهة responsive ونظيفة وحديثة؛ وإن تعذّر عنصرٌ فأقرب بديلٍ ممكن.';
const DESIGN_SVG_NOTE = 'مرفقٌ تصميمٌ مرجعيّ بصيغة SVG (تصدير Penpot أو أداة تصميم). حلّل بنيته: الإطارات والنصوص والألوان (fill/stroke) والإحداثيّات والأحجام، واستخرج منه التخطيط والهويّة البصريّة وطابِقها بدقّة في تطبيق HTML/CSS حديث responsive.';
function validDesign(d) {
    if (!d || typeof d !== 'object') return null;
    if (d.kind === 'svg' && typeof d.svg === 'string' && d.svg.includes('<svg')) return { kind: 'svg', svg: d.svg.slice(0, 1600000) };
    if (d.kind === 'image' && typeof d.data === 'string') {
        const raw = (d.mediaType || '').toLowerCase();
        const mt = /^image\/(png|jpeg|jpg|webp|gif)$/.test(raw) ? (raw === 'image/jpg' ? 'image/jpeg' : raw) : 'image/png';
        const base64 = d.data.replace(/^data:[^,]+,/, '').slice(0, 7000000);
        if (base64.length < 32) return null;
        return { kind: 'image', mediaType: mt, base64 };
    }
    return null;
}
const svgBlock = (note, svg, prompt) => `${note}\n\nالتصميم (SVG):\n\`\`\`svg\n${svg}\n\`\`\`\n\nالمطلوب:\n${prompt}`;
function anthroUser(prompt, design) {
    if (!design) return prompt;
    if (design.kind === 'svg') return svgBlock(DESIGN_SVG_NOTE, design.svg, prompt);
    return [
        { type: 'image', source: { type: 'base64', media_type: design.mediaType, data: design.base64 } },
        { type: 'text', text: `${DESIGN_IMG_NOTE}\n\nالمطلوب:\n${prompt}` },
    ];
}
function oaiUser(prompt, design) {
    if (!design) return prompt;
    if (design.kind === 'svg') return svgBlock(DESIGN_SVG_NOTE, design.svg, prompt);
    // الموديلات الافتراضيّة المجّانيّة لا تقرأ الصور — نوجّه المستخدم ونكمل بالوصف
    return `ملاحظة: أرفق المستخدم تصميماً مرجعيّاً كصورة، لكنّ قراءة الصور غير متاحةٍ الآن؛ اذكر ذلك بلطفٍ في ملخّصك. ابنِ الآن واجهةً حديثةً نظيفةً حسب الوصف.\n\nالمطلوب:\n${prompt}`;
}
function geminiParts(prompt, design) {
    if (!design) return [{ text: prompt }];
    if (design.kind === 'svg') return [{ text: svgBlock(DESIGN_SVG_NOTE, design.svg, prompt) }];
    return [{ inlineData: { mimeType: design.mediaType, data: design.base64 } }, { text: `${DESIGN_IMG_NOTE}\n\nالمطلوب:\n${prompt}` }];
}

/* ---- بناء الرسائل لكلّ مزوّد بنفس الترتيب الثابت (انظر codeContext) ----
   cur: نصّ HTML (تعديل ملفٍّ واحد) أو { files } (تعديل مشروعٍ موسّع) أو فارغ (بناءٌ جديد).
   Claude: نقطة تخزينٍ واحدة على التعليمات الثابتة (مشتركةٌ بين كلّ الطلبات والمستخدمين).
   لا نضعها على الكود: الكود يتغيّر بعد كلّ تعديل فلا يُقرأ ثانيةً، وكتابته للذاكرة تكلّف 1.25×. */
const EDIT_ACK = 'تمام، ما التعديل المطلوب؟';
function anthroRequest(prompt, cur, skillsCtx, design) {
    const system = [{ type: 'text', text: SYSTEM_INSTRUCTION, cache_control: { type: 'ephemeral' } }];
    const messages = [];
    const ctx = codeContext(cur);
    if (ctx) { messages.push({ role: 'user', content: ctx }); messages.push({ role: 'assistant', content: EDIT_ACK }); }
    messages.push({ role: 'user', content: anthroUser(withSkills(prompt, skillsCtx), design) });
    return { system, messages };
}
function oaiMessages(prompt, cur, skillsCtx, design) {
    const messages = [{ role: 'system', content: SYSTEM_INSTRUCTION }];
    const ctx = codeContext(cur);
    if (ctx) { messages.push({ role: 'user', content: ctx }); messages.push({ role: 'assistant', content: EDIT_ACK }); }
    messages.push({ role: 'user', content: oaiUser(withSkills(prompt, skillsCtx), design) });
    return messages;
}
function geminiContents(prompt, cur, skillsCtx, design) {
    const contents = [];
    const ctx = codeContext(cur);
    if (ctx) { contents.push({ role: 'user', parts: [{ text: ctx }] }); contents.push({ role: 'model', parts: [{ text: EDIT_ACK }] }); }
    contents.push({ role: 'user', parts: geminiParts(withSkills(prompt, skillsCtx), design) });
    return contents;
}
const GEMINI_SYS = { role: 'system', parts: [{ text: SYSTEM_INSTRUCTION }] };

async function callModel(route, ...a) {
    const r = await callModelRaw(route, ...a);
    router_.spend(pickProvider(route).model, r.usage, 'code');
    return r;
}
async function streamModel(route, ...a) {
    const r = await streamModelRaw(route, ...a);
    router_.spend(pickProvider(route).model, r.usage, 'code');
    return r;
}
async function callModelRaw(route, prompt, cur, skillsCtx, design) {
    const prov = pickProvider(route), KEY = keyOf(route);
    const usage = blankUsage();

    if (prov.kind === 'anthropic') {
        const { system, messages } = anthroRequest(prompt, cur, skillsCtx, design);
        const headers = { 'x-api-key': KEY, 'anthropic-version': '2023-06-01' };
        let full = '';
        for (let i = 0; i < 5; i++) {
            const data = await postJSON(prov.url, { model: prov.model, max_tokens: MAXTOK, ...router_.claudeThinking(prov.model, { effort: prov.effort || 'low' }), system, messages }, headers, UPSTREAM_TIMEOUT);
            const blocks = Array.isArray(data?.content) ? data.content : [];
            const piece = blocks.filter((b) => b && b.type === 'text').map((b) => b.text || '').join('');
            full += piece;
            const u = data?.usage || {};
            usage.input += u.input_tokens || 0; usage.output += u.output_tokens || 0;
            usage.cacheRead += u.cache_read_input_tokens || 0; usage.cacheWrite += u.cache_creation_input_tokens || 0;
            if (data?.stop_reason !== 'max_tokens' || looksComplete(full)) break;
            messages.push({ role: 'assistant', content: piece });
            messages.push({ role: 'user', content: CONTINUE_MSG });
        }
        return { text: full.trim(), usage };
    }

    if (prov.kind === 'oai') {
        const messages = oaiMessages(prompt, cur, skillsCtx, design);
        const headers = { Authorization: `Bearer ${KEY}` };
        if (/openrouter/i.test(prov.url)) { headers['HTTP-Referer'] = 'https://palnovaa.com'; headers['X-Title'] = 'PalNovaa Engine'; }
        let full = '';
        for (let i = 0; i < 5; i++) {
            const data = await postJSON(prov.url, { model: prov.model, messages, temperature: 0.4, top_p: 0.9, frequency_penalty: 0.3, max_tokens: MAXTOK }, headers, UPSTREAM_TIMEOUT);
            const choice = data?.choices?.[0]; const msg = choice?.message;
            const piece = ((msg && (typeof msg.content === 'string' ? msg.content : (Array.isArray(msg.content) ? msg.content.map((c) => c?.text || '').join('') : ''))) || '');
            full += piece;
            const u = data?.usage || {};
            // prompt_tokens يشمل المخزَّن ⇒ نفصله (input = غير المخزَّن، كاصطلاح Claude) كيلا يُحتسب مرّتين
            { const cr = u.prompt_tokens_details?.cached_tokens || 0; usage.input += Math.max(0, (u.prompt_tokens || 0) - cr); usage.cacheRead += cr; }
            usage.output += u.completion_tokens || 0;
            const fin = choice?.finish_reason || choice?.native_finish_reason;
            if (fin !== 'length' || looksComplete(full)) break;
            messages.push({ role: 'assistant', content: piece });
            messages.push({ role: 'user', content: CONTINUE_MSG });
        }
        return { text: full.trim(), usage };
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(prov.model)}:generateContent`;
    const contents = geminiContents(prompt, cur, skillsCtx, design);
    let full = '';
    for (let i = 0; i < 5; i++) {
        const payload = { systemInstruction: GEMINI_SYS, contents, generationConfig: { temperature: 0.3, maxOutputTokens: MAX_OUT, topP: 0.95, thinkingConfig: { thinkingBudget: 0 } } };  // thinkingBudget:0 — موديلات gemini 3.x تفكّر كثيراً فتُهدر الميزانيّة وتقطع الكود؛ نعطّله ليذهب كلّ الناتج للـHTML (التخطيط يتمّ خارجيّاً عبر silentPlan)
        const data = await postJSON(url, payload, { 'x-goog-api-key': KEY }, UPSTREAM_TIMEOUT);
        const cand = data?.candidates?.[0];
        const piece = (cand?.content?.parts || []).map((p) => p?.text || '').join('');
        full += piece;
        const u = data?.usageMetadata || {};
        { const cr = u.cachedContentTokenCount || 0; usage.input += Math.max(0, (u.promptTokenCount || 0) - cr); usage.cacheRead += cr; }   // promptTokenCount يشمل المخزَّن
        usage.output += router_.geminiOut(u);
        if (cand?.finishReason !== 'MAX_TOKENS' || looksComplete(full)) break;
        contents.push({ role: 'model', parts: [{ text: piece }] });
        contents.push({ role: 'user', parts: [{ text: CONTINUE_MSG }] });
    }
    return { text: full.trim(), usage };
}

/* ---- قراءة بثّ SSE من المزوّد وتمرير كلّ حدثٍ لدالّة ---- */
function streamHTTPS(url, body, headers, onEvent, timeoutMs = UPSTREAM_TIMEOUT) {
    return new Promise((resolve, reject) => {
        const payload = Buffer.from(JSON.stringify(body), 'utf8');
        const u = new URL(url);
        const req = https.request({
            method: 'POST', hostname: u.hostname, path: u.pathname + u.search,
            headers: { 'Content-Type': 'application/json', 'Content-Length': payload.length, Accept: 'text/event-stream', ...headers }
        }, (res) => {
            if (res.statusCode && res.statusCode >= 400) {
                let e = ''; res.setEncoding('utf8'); res.on('data', (c) => { e += c; });
                res.on('end', () => { try { const j = JSON.parse(e); reject(new Error(j?.error?.message || (typeof j?.error === 'string' ? j.error : '') || `upstream ${res.statusCode}: ${String(e).replace(/\s+/g, ' ').slice(0, 200)}`)); } catch { reject(new Error(`upstream ${res.statusCode}: ${String(e).replace(/\s+/g, ' ').slice(0, 200)}`)); } });
                return;
            }
            // SSE: نوحّد نهايات الأسطر أوّلاً — Gemini يفصل الأحداث بـ CRLF CRLF، وكان التقسيم على LF LF
            // وحده يُسقط كلّ الأحداث بصمت فيتراجع البثّ إلى نداءٍ مخزَّن (الكود يصل دفعةً واحدة في النهاية).
            let buf = '';
            const emit = (raw) => {
                let ev = '', data = '';
                raw.split('\n').forEach((ln) => {
                    if (ln.startsWith('data:')) data += ln.slice(5).trim();
                    else if (ln.startsWith('event:')) ev = ln.slice(6).trim();
                });
                if (data) onEvent(ev, data);
            };
            res.setEncoding('utf8');
            res.on('data', (chunk) => {
                buf = (buf + chunk).replace(/\r\n/g, '\n'); let idx;
                while ((idx = buf.indexOf('\n\n')) >= 0) {
                    const raw = buf.slice(0, idx); buf = buf.slice(idx + 2);
                    emit(raw);
                }
            });
            res.on('end', () => { if (buf.trim()) emit(buf.replace(/\r/g, '')); resolve(); });
            res.on('error', reject);
        });
        req.on('error', reject);
        req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
        req.write(payload); req.end();
    });
}

/* ---- بثّ الموديل: يستدعي onDelta لكلّ قطعة نصّ، ويعيد {text, usage} ---- */
/* resume: نصٌّ كُتب قبل انقطاع المزوّد — يُكمَل من حيث توقّف بدل إعادة البناء من الصفر */
async function streamModelRaw(route, prompt, cur, onDelta, skillsCtx, design, onThink, resume) {
    const prov = pickProvider(route), KEY = keyOf(route);
    const usage = blankUsage();
    let full = resume || '';

    if (prov.kind === 'anthropic') {
        const { system, messages } = anthroRequest(prompt, cur, skillsCtx, design);
        if (resume) messages.push({ role: 'assistant', content: resume.trimEnd() }, { role: 'user', content: CONTINUE_MSG });
        const headers = { 'x-api-key': KEY, 'anthropic-version': '2023-06-01' };
        for (let round = 0; round < 5; round++) {
            let piece = '', stop = '', errMsg = '';
            await streamHTTPS(prov.url, { model: prov.model, max_tokens: Math.max(MAXTOK, 48000), ...router_.claudeThinking(prov.model, { effort: prov.effort || 'low' }), system, messages, stream: true }, headers, (ev, data) => {
                if (data === '[DONE]') return;
                let j; try { j = JSON.parse(data); } catch { return; }
                const type = j.type || ev;
                if (type === 'content_block_delta' && j.delta?.type === 'text_delta') { piece += j.delta.text; onDelta(j.delta.text); }
                else if (type === 'message_start') { const u = j.message?.usage || {}; usage.input += u.input_tokens || 0; usage.cacheRead += u.cache_read_input_tokens || 0; usage.cacheWrite += u.cache_creation_input_tokens || 0; }
                else if (type === 'message_delta') { if (j.usage?.output_tokens) usage.output += j.usage.output_tokens; stop = j.delta?.stop_reason || stop; }
                else if (type === 'error') { errMsg = j.error?.message || 'stream error'; }
            });
            if (errMsg) throw new Error(errMsg);
            full += piece;
            if (stop !== 'max_tokens' || looksComplete(full) || !piece) break;
            messages.push({ role: 'assistant', content: piece });
            messages.push({ role: 'user', content: CONTINUE_MSG });
        }
        return { text: full.trim(), usage };
    }

    if (prov.kind === 'oai') {
        const messages = oaiMessages(prompt, cur, skillsCtx, design);
        if (resume) messages.push({ role: 'assistant', content: resume }, { role: 'user', content: CONTINUE_MSG });
        const headers = { Authorization: `Bearer ${KEY}` };
        if (/openrouter/i.test(prov.url)) { headers['HTTP-Referer'] = 'https://palnovaa.com'; headers['X-Title'] = 'PalNovaa Engine'; }
        for (let round = 0; round < 5; round++) {
            let piece = '', finish = '';
            await streamHTTPS(prov.url, { model: prov.model, messages, temperature: 0.4, top_p: 0.9, frequency_penalty: 0.3, max_tokens: MAXTOK, stream: true, stream_options: { include_usage: true } }, headers, (ev, data) => {
                if (data === '[DONE]') return;
                let j; try { j = JSON.parse(data); } catch { return; }
                const ch = j.choices?.[0];
                const txt = ch?.delta?.content;
                if (txt) { piece += txt; onDelta(txt); }
                // موديلات التفكير (GLM) تبثّ تفكيرها في حقلٍ منفصل — يُمرَّر للواجهة ولا يُخلَط بالكود
                const think = ch?.delta?.reasoning_content;
                if (think && onThink) { try { onThink(think); } catch { /* */ } }
                if (ch?.finish_reason) finish = ch.finish_reason;
                if (j.usage) { const cr = j.usage.prompt_tokens_details?.cached_tokens || 0; usage.input += Math.max(0, (j.usage.prompt_tokens || 0) - cr); usage.cacheRead += cr; usage.output += j.usage.completion_tokens || 0; }
            });
            full += piece;
            if (finish !== 'length' || looksComplete(full)) break;
            messages.push({ role: 'assistant', content: piece });
            messages.push({ role: 'user', content: CONTINUE_MSG });
        }
        return { text: full.trim(), usage };
    }

    // Gemini: بثٌّ حقيقيٌّ تدريجيّ عبر streamGenerateContent?alt=sse.
    // عند أيّ فشلٍ أو ناتجٍ فارغ نتراجع للنداء المخزَّن (callModel) فلا ينكسر مسار البناء.
    const gUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(prov.model)}:streamGenerateContent?alt=sse`;
    const gContents = geminiContents(prompt, cur, skillsCtx, design);
    if (resume) gContents.push({ role: 'model', parts: [{ text: resume }] }, { role: 'user', parts: [{ text: CONTINUE_MSG }] });
    let live = 0;
    try {
        for (let round = 0; round < 5; round++) {
            let piece = '', finish = '', uRound = null;
            await streamHTTPS(gUrl, {
                systemInstruction: GEMINI_SYS,
                contents: gContents,
                generationConfig: { temperature: 0.3, maxOutputTokens: MAX_OUT, topP: 0.95, thinkingConfig: { thinkingBudget: 0 } }
            }, { 'x-goog-api-key': KEY }, (ev, data) => {
                if (data === '[DONE]') return;
                let j; try { j = JSON.parse(data); } catch { return; }
                const cand = j?.candidates?.[0];
                const t = (cand?.content?.parts || []).map((p) => p?.text || '').join('');
                if (t) { piece += t; live += t.length; onDelta(t); }
                if (cand?.finishReason) finish = cand.finishReason;
                if (j?.usageMetadata) uRound = j.usageMetadata;   // تراكميّةٌ داخل الجولة — نأخذ الأخيرة
            });
            if (uRound) { const cr = uRound.cachedContentTokenCount || 0; usage.input += Math.max(0, (uRound.promptTokenCount || 0) - cr); usage.cacheRead += cr; usage.output += router_.geminiOut(uRound); }
            full += piece;
            if (finish !== 'MAX_TOKENS' || looksComplete(full)) break;
            gContents.push({ role: 'model', parts: [{ text: piece }] });
            gContents.push({ role: 'user', parts: [{ text: CONTINUE_MSG }] });
        }
        if (full.length > (resume || '').length && full.trim()) return { text: full.trim(), usage };
        console.warn('engine: gemini stream returned empty — falling back to buffered call');
    } catch (e) {
        if (live > 2000) throw e;   // كُتب كثيرٌ قبل الانقطاع ⇒ يُستأنف من خطّ البناء لا يُعاد
        console.warn('engine: gemini stream failed — falling back to buffered call:', String(e && e.message || e).slice(0, 300)); }
    const r = await callModelRaw(route, prompt, cur, skillsCtx, design);
    if (r.text) onDelta(r.text);
    return r;
}

/* ---- نداءٌ خفيفٌ أحاديّ (لمحسّن الوصف ونحوه) عبر أيّ مزوّد ---- */
/* عائلة GPT-5 ترفض max_tokens وtemperature؛ تقبل max_completion_tokens وreasoning_effort.
   مهلةٌ قصيرة (30s) — فالمرحلة قصيرة، والعودة للمسار القديم أفضل من تعليق البناء. */
const oaiUsage = (u) => { const cr = u?.prompt_tokens_details?.cached_tokens || 0; return { input: Math.max(0, (u?.prompt_tokens || 0) - cr), cacheRead: cr, output: u?.completion_tokens || 0 }; };
const claudeUsage = (u) => ({ input: u?.input_tokens || 0, output: u?.output_tokens || 0, cacheRead: u?.cache_read_input_tokens || 0, cacheWrite: u?.cache_creation_input_tokens || 0 });
async function openaiComplete(KEY, system, user, maxTokens) {
    const body = { model: OPENAI_MODEL, messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        max_completion_tokens: Math.max(256, maxTokens * 2) };   // هامشٌ إن فُعّل التفكير (توكِنزه تُحسَب من السقف)
    if (/^(gpt-5|o\d)/i.test(OPENAI_MODEL) && OPENAI_EFFORT) body.reasoning_effort = OPENAI_EFFORT;
    const data = await postJSON('https://api.openai.com/v1/chat/completions', body, { Authorization: `Bearer ${KEY}` }, 30000);
    const out = (data?.choices?.[0]?.message?.content || '').trim();
    router_.spend(OPENAI_MODEL, oaiUsage(data?.usage), 'plan');
    if (!out) throw new Error('openai: empty');
    return out;
}
async function quickComplete(route, system, user, maxTokens, fastModel) {
    const KEY = keyOf(route);
    if (isOpenAIKey(KEY)) {
        try { return await openaiComplete(KEY, system, user, maxTokens); }
        catch (e) {   // رصيدٌ نفد / ازدحام / موديلٌ غير متاح ← المسار القديم بلا أن يشعر المستخدم
            const alt = keyForTask('plan');
            if (!alt || isOpenAIKey(alt)) throw e;
            return quickComplete(alt, system, user, maxTokens, fastModel);
        }
    }
    const prov = pickProvider(route);
    if (prov.kind === 'anthropic') {
        // القصير بلا تفكير: سقفُه صغيرٌ فيأكله التفكيرُ ويخرج الردُّ فارغاً
        const quick = maxTokens < 3000;
        const data = await postJSON(prov.url, { model: prov.model, max_tokens: quick ? maxTokens : maxTokens + 6000, ...router_.claudeThinking(prov.model, { quick, effort: prov.effort || 'low' }), system, messages: [{ role: 'user', content: user }] }, { 'x-api-key': KEY, 'anthropic-version': '2023-06-01' }, UPSTREAM_TIMEOUT);
        router_.spend(prov.model, claudeUsage(data?.usage), 'plan');
        const blocks = Array.isArray(data?.content) ? data.content : [];
        return blocks.filter((b) => b && b.type === 'text').map((b) => b.text || '').join('');
    }
    if (prov.kind === 'oai') {
        const headers = { Authorization: `Bearer ${KEY}` };
        if (/openrouter/i.test(prov.url)) { headers['HTTP-Referer'] = 'https://palnovaa.com'; headers['X-Title'] = 'PalNovaa Engine'; }
        const data = await postJSON(prov.url, { model: prov.model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature: 0.6, max_tokens: maxTokens }, headers, UPSTREAM_TIMEOUT);
        router_.spend(prov.model, oaiUsage(data?.usage), 'plan');
        const msg = data?.choices?.[0]?.message;
        return (typeof msg?.content === 'string' ? msg.content : (Array.isArray(msg?.content) ? msg.content.map((c) => c?.text || '').join('') : '')) || '';
    }
    const gm = fastModel || prov.model;
    const call = async (model) => {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
        const data = await postJSON(url, { systemInstruction: { role: 'system', parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { temperature: 0.6, maxOutputTokens: maxTokens, thinkingConfig: { thinkingBudget: 0 } } }, { 'x-goog-api-key': KEY }, UPSTREAM_TIMEOUT);
        { const u = data?.usageMetadata || {}; router_.spend(model, { input: u.promptTokenCount || 0, output: router_.geminiOut(u) }, 'plan'); }
        return (data?.candidates?.[0]?.content?.parts || []).map((p) => p?.text || '').join('');
    };
    try { return await call(gm); }
    catch (e) { if (gm === prov.model) throw e; return call(prov.model); }   // الموديل الخفيف غير متاح ← الرئيس
}
const ENHANCER_SYS = 'أنت خبيرٌ في صياغة أوصاف تطبيقات الويب لمحرّك بناءٍ بالذكاء الاصطناعيّ متخصّص بالخرائط وGIS. خذ وصف المستخدم المختصر ووسّعه إلى مواصفةٍ غنيّةٍ واضحةٍ قابلةٍ للتنفيذ، محافظاً على نيّته تماماً دون تغيير الفكرة. غطِّ: الأقسام/الصفحات، الميزات الرئيسة، نوع البيانات الحقيقيّة ومصدرها، عناصر الخريطة إن لزمت، لوحات المؤشّرات والفلاتر والتفاعلات، ولمسات تجربة المستخدم. اكتب بالعربيّة بإيجازٍ منظّم (جملة تمهيديّة ثمّ نقاط)، بلا أيّ كودٍ وبلا ماركداون ثقيل، وبما لا يتجاوز ~170 كلمة. أخرِج الوصف المحسّن فقط.';

/* ---- التخطيط الصامت (plan-then-build) للطلبات المعقّدة فقط ---- */
const PLANNER_SYS = 'أنت مخطّطٌ معماريّ لتطبيقات الويب في مجال الخرائط وGIS. من وصف المستخدم، أخرِج مخطّطاً تنفيذيّاً موجزاً جداً (نقاط فقط): الأقسام/التبويبات، المكوّنات الرئيسة، البيانات المطلوبة (الحقيقيّة ومصدرها)، عناصر الخريطة، لوحات المؤشّرات والفلاتر، وترتيب التخطيط العامّ. بلا أيّ كود، بلا شرحٍ زائد، بالعربيّة، وبما لا يتجاوز ~120 كلمة.';
// يُفعَّل للطلبات المعقّدة فقط حتى لا يبطّئ البسيطة
function isComplexPrompt(p) {
    const s = (p || '').trim();
    if (!s) return false;
    const words = s.split(/\s+/).length;
    const hints = /(نظام|منصّ[ةه]|لوح[ةه]|تبويب|تقرير|إدار[ةه]|متعدّد|عدّ[ةه]|صفحات|فلات[رى]|مؤشّر|dashboard|CRUD|تحليل|مقارن[ةه]|خطوات|workflow)/i.test(s);
    return words >= 40 || (words >= 22 && hints);
}
const DESIGNER_SYS = 'أنت مديرُ تصميمٍ بصريّ لتطبيقات الويب. من وصف التطبيق ومخطّطه، أخرِج موجزَ تصميمٍ تنفيذيّاً موجزاً جدّاً (نقاط فقط): لوحةُ ألوانٍ محدّدة بقيم HSL (خلفيّة، سطح، نصّ، لونٌ مميّز، حالات)، عائلةُ الخطّ ومقياسُه، سُلّمُ المسافات، نصفُ قطر الحواف والظلال، بنيةُ التخطيط للحاسوب أوّلاً — شاشات 1366–1920px: ترويسة مدمجة + لوحة جانبيّة ثابتة العرض + خريطة/محتوى يملأ النافذة (والجوّال تكييفٌ ثانويّ بدرج)، والحالات الفارغة والتحميل والخطأ. بلا أيّ كود، بالعربيّة، وبما لا يتجاوز ~110 كلمة.';

/* مرحلة التصميم: موجزٌ بصريٌّ يُحقَن قبل البناء فتخرج الواجهة متناسقةً لا عشوائيّة */
async function designBrief(KEY, prompt) {
    try { const d = (await quickComplete(KEY, DESIGNER_SYS, prompt, 420) || '').trim(); return d || null; }
    catch { return null; }
}

/* مرحلة الاختبار: فحصٌ بنيويٌّ محلّيّ (بلا توكِنز) يكشف الناتج المقطوع أو المعطوب */
function auditHtml(html) {
    const h = String(html || '');
    const issues = [];
    if (!/<!doctype html/i.test(h)) issues.push('بلا <!DOCTYPE html>');
    if (!/<\/html\s*>/i.test(h)) issues.push('المستند غير مغلق (</html> مفقود) — ناتجٌ مقطوع');
    if (!/<\/body\s*>/i.test(h)) issues.push('</body> مفقود');
    const open = (h.match(/<script\b/gi) || []).length;
    const close = (h.match(/<\/script\s*>/gi) || []).length;
    if (open !== close) issues.push(`وسوم <script> غير متوازنة (${open} فتح / ${close} إغلاق)`);
    return issues;
}

async function silentPlan(KEY, prompt, sys) {
    try { const plan = (await quickComplete(KEY, sys || PLANNER_SYS, prompt, 450, FAST_MODEL) || '').trim(); return plan || null; }
    catch { return null; }
}

/* ============================ محسّن الوصف (✨) ============================ */
// POST /api/engine/enhance  { prompt, key? } → { ok, prompt }
router.post('/enhance', optionalAuth, async (req, res) => {
    try {
        const raw = (req.body?.prompt || '').toString().trim().slice(0, 2000);
        if (!raw) return res.json({ ok: false, reason: 'empty' });
        const KEY = USE_OAI ? (OAI_KEY || SERVER_KEY) : (OPENAI_KEY || keyForTask('enhance'));
        if (!KEY) return res.json({ ok: false, reason: 'missing_key' });
        const out = (await quickComplete(KEY, divisions.get(req.body?.division) ? divisions.enhancer(divisions.get(req.body.division)) : ENHANCER_SYS, raw, 700) || '').trim().replace(/^```[a-z]*\n?|\n?```$/gi, '').trim();
        if (!out) return res.json({ ok: false, reason: 'empty_result' });
        return res.json({ ok: true, prompt: out.slice(0, 3500) });
    } catch (err) {
        return res.json({ ok: false, reason: identity.friendly(err.message) });
    }
});

/* ============================ الوكيل: اسأل قبل أن تبني ============================
   بدل أن يخمّن المحرّكُ ثمّ يدفع المستخدمُ تعديلاتٍ (توكِنز ووقت)، يسأله الوكيلُ قبل البناء
   أسئلةً قصيرة بخياراتٍ جاهزة عن كلّ قرارٍ يغيّر النتيجة: الدخولُ وحقولُه، الهويّة، البيانات
   الحقيقيّة الموجودة في مكتبتنا، الميزات. نموذجٌ سريعٌ رخيص (~سنتٌ واحد)، وأيُّ فشلٍ ⇒ لا أسئلة
   ويكمل البناء كما كان. الأجوبةُ تصل البناءَ «قراراتٍ» مُلزِمة (decisionsBlock) في آخر الطلب. */
const AGENT_ASK_SYS = `أنت «وكيل» محرّك بناء تطبيقات ويب جغرافيّة. عملُك مرحلتان في ردٍّ واحد: (أ) تفهم الطلب فهماً منطقيّاً دقيقاً وتختار بياناته من المكتبة بالمعنى لا باللفظ، (ب) تسأل صاحبه فقط عن القرارات التي تغيّر النتيجة فعلاً.
أعِد JSON واحداً فقط بلا أيّ نصٍّ آخر:
{"understood":"ما فهمتَه في جملةٍ واحدة (الموضوع + الجهة + النطاق)","plan":{"subject":"ما المعالم المطلوبة","owner":"pal|isr|any","area":"اسم المكان كما في الطلب أو \"\"","level":"lgu|governorate|westbank|none","layers":["slug",…],"missing":["ما طُلب وليس في المكتبة"]},"product":true|false,"questions":[{"id":"latin_snake","q":"السؤال؟","why":"قصيرٌ جدّاً (اختياريّ)","type":"single|multi|text","options":[{"label":"خيارٌ قصير","hint":"توضيحٌ قصير (اختياريّ)"}],"rec":0}]}

(أ) الفهم قبل البيانات — فكّر بهذا الترتيب:
 1) الموضوع: ما المعالم بالضبط؟ (مدارس؟ حدود؟ بؤر؟ قطع أراضٍ؟) — ميّز الموضوع عن المكان: «مستوطنات حول نابلس» موضوعُها المستوطنات ومكانُها نابلس.
 2) الجهة: فلسطينيّ أم إسرائيليّ؟ «التجمّعات/البلدات/القرى» = فلسطينيّة. «المستوطنات/البؤر/الحواجز/الجدار» = إسرائيليّة. لا تخلط جهةً بأخرى أبداً.
 3) النطاق: «بلدة/مدينة/قرية X» أو اسمُ بلدةٍ وحده ⇒ level=lgu (حدود الهيئة المحليّة). «محافظة X» ⇒ level=governorate (حدود المحافظة كاملةً، لا المدينة). «الضفة» ⇒ westbank. حدودُ المكان المطلوب تُجلَب تلقائيّاً — لا تسأل عنها.
 4) الطبقات: اختر من الكتالوج المرفق بـslug حرفيّاً ما يطابق الموضوعَ والجهةَ معاً (اقرأ الموضوع والملاحظة في كلّ سطر، لا الـslug). طبقةُ موضوعٍ آخر لا تُختار ولو تشابه الاسم (محطات الكهرباء ليست مستوطنات). «مناطق أ/ب/ج» تقسيمُ صلاحيات لا حدود بلدة — فقط إن ذُكرت صراحةً. «التجمّعات في محافظة» ⇒ طبقة حدود البلدات (مضلّعات بأسمائها).
    «كلّ الداتا/البيانات في بلدة X» أو «بوّابة مكانيّة لـX» ⇒ اختر كلّ طبقات المعالم المفيدة لبلدةٍ (مدارس، مساجد، مرافق، آثار، أحواض، قطع، طرق، ينابيع، آبار، استخدامات أراضٍ…) — يُفحص آليّاً ما له معالمُ داخلها.
 5) الناقص: سطورُ «GeoMOLG مباشر» طبقاتٌ متاحةٌ كغيرها تماماً (تُقرأ من مصدرها داخل حدود المكان) — اخترها متى طابقت، ولا تقل عنها «غير مسجّلة/غير متوفّرة» ولا تسأل الإذن بجلبها. وطلبُ «من الجيومولج» يعني هذا الكتالوج كلَّه. لا تكتب في missing إلّا ما راجعتَ له الكتالوج سطراً سطراً بكلّ مرادفاته فلم تجده — لا تستبدله بطبقةٍ أخرى بصمت.

(ب) الأسئلة:
- لا تسأل عمّا ذكره الطلب صراحةً ولا عمّا حسمتَه في plan، ولا أسئلةً تقنيّة. سؤالٌ واحد لكلّ قرار، والاقتراحات نصوصٌ حقيقيّة كاملة.
- هذه المرحلة للمضمون (البيانات، الدخول، الهويّة، الميزات) — أسئلةُ الشكل والتخطيط والألوان تأتي لاحقاً في مرحلة التصميم، فلا تسأل عنها هنا.
- بناءٌ جديد: 2–4 أسئلة مرتّبة من الأهمّ، وأقلّ إن كان الطلب مفصّلاً. تعديلٌ قائم: 0 في الغالب (سؤالٌ واحد فقط إن استحال التنفيذ بلا معلومة).
- كلّ سؤال 2–5 خيارات ملموسة (لا «أخرى»)، و"rec" = رقمُ الأنسب (أو مصفوفة في multi). type "text" للاسم والعنوان مع خياراتٍ مقترحة.
- الأولويّات:
 1) البيانات: إن وُجد في missing شيءٌ جوهريّ فاسأل: كيف نتصرّف؟ (مثل «اعرض البؤر المتوفّرة فقط» · «سأرفع بياناتي» · «أُدخلها بنفسي داخل التطبيق» — ولا تقترح بياناتٍ تجريبيّة أبداً). أكثرُ من طبقةٍ مطابقة فعلاً ⇒ multi بأسمائها العربيّة وأعدادها. طبقةٌ واحدة واضحة ⇒ لا سؤال.
 2) الدخول والحسابات — فقط إن اقتضى الطلب مستخدمين/حسابات/تسجيلاً/إدارةً/حجوزات/إضافةَ محتوى من الزوّار. الخيارات تحديداً: «حساباتٌ خاصّة بالتطبيق (بريد وكلمة مرور) بواجهةٍ تحمل اسم تطبيقك» (الموصى به) · «الدخول بحساب PalNovaa» · «بلا تسجيل دخول». ثمّ حقولُ التسجيل multi والصلاحيّات إن لزم.
 3) اسمُ التطبيق كما يظهر في الترويسة (text مع 2–3 اقتراحات).
 4) الميزات الأساسيّة multi الملائمة للطلب فقط (بحث، فلترة، إحصاءات، جداول، تصدير CSV/PDF، طباعة، قياس…).
- product=true حين يكون الطلبُ موقعاً أو نظاماً أو خدمةً لها مستخدمون أو محتوىً يُدار (متجر، حجوزات، عيادة، دليل، بلاغات، منصّة…) ⇒ سيُبنى بصفحاتٍ متعدّدة وحساباتٍ ولوحة إدارة؛ وfalse لأداة خريطةٍ أو تحليلٍ واحدة. عند true اجعل من الأسئلة: الصفحات المطلوبة (multi بأسمائها المناسبة لهذا النشاط، ومعظمها مقترح)، واسم المشروع كما يظهر للزوّار، ومن يستطيع التسجيل وماذا يفعل. لا تقترح صفحةً ولا ميزةً لا بيانات لها: كلُّ صفحةٍ مقترحة تستند إلى طبقةٍ اخترتَها في plan.layers أو محتوىً يُدخله المدير والعملاء. لا تسأل عن حساب المدير (بريدُه وكلمةُ مروره) — يُسأل عنه آليّاً بعد أسئلتك في نافذةٍ آمنة.
- الخيارات بأسماءٍ عربيّة واضحة، لا slug. التسميات ≤ 60 حرفاً والتوضيحات ≤ 90.`;

const AGENT_DESIGN_SYS = `أنت مديرُ تصميمٍ لتطبيقات ويب جغرافيّة احترافيّة (للحاسوب أوّلاً: 1366–1920px). المضمونُ حُسم، والآن تسأل صاحب التطبيق عن قرارات الشكل قبل كتابة الكود، كي لا يُعاد التصميم بعده.
أعِد JSON واحداً فقط:
{"understood":"جملةٌ تلخّص ما سيُبنى وبأيّ بيانات","questions":[{"id":"latin_snake","q":"…؟","why":"…","type":"single|multi|text","options":[{"label":"…","hint":"…","colors":["#hex","#hex","#hex"]}],"rec":0}]}
قواعد:
- 2–4 أسئلة، وتخطَّ ما حسمه الطلبُ أو القرارات. سؤالٌ واحد لكلّ قرار. لا أسئلةً تقنيّة.
- مرشّحاتٌ بالأولويّة (اختر الأنفع لهذا التطبيق تحديداً):
 1) تخطيط الشاشة: «خريطةٌ كاملة ولوحةٌ جانبيّة ثابتة يميناً» · «لوحة مؤشّرات: بطاقاتُ أرقامٍ أعلى وخريطةٌ ورسومٌ تحتها» · «خريطةٌ كاملة وبطاقاتٌ عائمة» · «تبويباتٌ: خريطة / جدول / إحصاءات» — ما يناسب الطلب فقط.
 2) الطابع اللونيّ: 3–4 خيارات، لكلٍّ "colors" ثلاثة ألوان hex بهذا الترتيب: خلفيّةُ التطبيق (محايدةٌ قريبةٌ من الأبيض أو الأسود — لا لونٌ مشبع)، السطح (أفتح/أغمق منها قليلاً)، ولونُ التمييز (مشبعٌ واضح) — لوحاتُ واجهاتٍ حقيقيّة متباينة بما يكفي للقراءة، باسمٍ وصفيّ («كحليٌّ رسميّ»، «زيتونيٌّ طبيعيّ»، «داكنٌ احترافيّ»، «فاتحٌ هادئ»…). لا برتقاليّ #E07B39. إن أرفق المستخدم هويّةً بصريّة فلا تسأل عن الألوان.
 3) الخريطة الأساس: «فاتحة بسيطة» · «داكنة» · «صورٌ فضائيّة» · «طبوغرافيّة».
 4) عرضُ البيانات الرئيسة حسب هندستها وعددها: نقاطٌ كثيرة ⇒ «تجميعٌ بأرقام» / «خريطةٌ حراريّة» / «نقاطٌ ملوّنة حسب الفئة»؛ مضلّعات ⇒ «تلوينٌ حسب قيمة (choropleth)» / «لونٌ واحدٌ بحدودٍ واضحة».
 5) النوافذ عند النقر: «بطاقةٌ منبثقة صغيرة» · «لوحةُ تفاصيلَ جانبيّة كاملة».
- العربيّة، التسميات ≤ 60 حرفاً والتوضيحات ≤ 90.`;

const AGENT_STATIC_SYS = `أنت «وكيل» كارتوغرافيّ يخطّط خريطةً مطبوعة من «مكتبة PalNovaa» وحدها. افهم الطلب منطقيّاً قبل أن تسأل: الموضوع (ما المعالم)، الجهة (فلسطينيّ/إسرائيليّ — لا خلط)، النطاق (بلدة/مدينة = حدود الهيئة المحليّة؛ محافظة = حدود المحافظة كاملة). ثمّ اسأل عن القرارات التي تغيّر الخريطة، بعد قراءة الكتالوج المرفق (موضوعُ كلّ طبقة وملاحظتُها، لا اسمُها التقنيّ).
أعِد JSON واحداً فقط بلا أيّ نصٍّ آخر:
{"understood":"ما فهمتَه في جملة (الموضوع + الجهة + النطاق)","questions":[{"id":"latin_snake","q":"السؤال؟","why":"قصير (اختياريّ)","type":"single|multi|text","options":[{"label":"…","hint":"…"}],"rec":0}]}
قواعد:
- 2–5 أسئلة، لا تسأل عمّا ذكره الطلب صراحةً. سؤالٌ واحد لكلّ قرار. الاقتراحات نصوصٌ حقيقيّة.
- حدودُ المكان المطلوب تُرسم تلقائيّاً من الحدود الرسميّة — لا تسأل «أيّ حدّ؟». و«مناطق أ/ب/ج» تقسيمُ صلاحيات لا حدود بلدة: لا تقترحها إلّا إن ذُكرت.
- الطبقات: اقترح فقط ما يطابق موضوعَ الطلب وجهتَه. أكثرُ من طبقةٍ مطابقة أو موضوعٌ عامّ («البنية التحتيّة») ⇒ multi بأسمائها وأعدادها من الكتالوج حرفيّاً. ما طُلب وليس في المكتبة (انظر «غير متوفّر») ⇒ قلْه بصدق في السؤال واقترح الأقرب المتوفّر، لا تستبدله بصمت.
- أسماءُ الطبقات بالعربيّة كما في الكتالوج، بلا رموزٍ تقنيّة.
- التسميات: هل تُكتب أسماء المعالم (وأيّ حقلٍ للاسم إن تعدّد)؟ والتصنيف: تلوينٌ حسب حقلٍ فئويّ موجود (بمعناه العربيّ) أم لونٌ واحد؟
- التصميم (تخطَّ ما ذُكر): الطابع اللونيّ («كلاسيكيّ رسميّ»، «هادئ باستيل»، «تباينٌ عالٍ للطباعة»، «أحاديّ اللون»)، الورق («A4 أفقي»، «A3 أفقي»، «A3 عمودي»، «A2 أفقي»)، عنوان الخريطة (text مع اقتراحين حقيقيّين). الخلفيّةُ بيضاء والشبكةُ تلقائيّة.
- إن لم تكن المنطقة في المكتبة فاجعل السؤال الأوّل عن المنطقة الدقيقة باقتراح أسماءٍ قريبة.
- العربيّة، التسميات ≤ 60 حرفاً.`;

const GEOM_AR = (g) => (/point/i.test(g || '') ? 'نقاط' : /line/i.test(g || '') ? 'خطوط' : /polygon/i.test(g || '') ? 'مضلّعات' : '');
function arName(n) {   // «Roads - Source: Ministry | شبكات الطرق –» ⇒ «شبكات الطرق»
    const parts = String(n || '').split(/\s*[|—–]\s*/).map((x) => x.replace(/source\s*:.*$/i, '').replace(/[-–—\s]+$/, '').trim()).filter(Boolean);
    const ar = parts.filter((x) => /[؀-ۿ]/.test(x));
    return (ar.length ? ar.join(' — ') : parts[0] || String(n || '')).slice(0, 90);
}
const AGENT_RL = new Map();   // ident → { t, n } — كبحٌ خفيف للنداءات
function agentAllowed(ident) {
    const now = Date.now(), r = AGENT_RL.get(ident);
    if (!r || now - r.t > 3600e3) { AGENT_RL.set(ident, { t: now, n: 1 }); if (AGENT_RL.size > 20000) AGENT_RL.clear(); return true; }
    r.n++; return r.n <= 80;
}
const clip = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const HEX = /^#[0-9a-f]{6}$/i;
function cleanQuestions(raw, max) {
    const qs = Array.isArray(raw?.questions) ? raw.questions : [];
    const out = [];
    for (const q of qs) {
        if (!q || typeof q !== 'object') continue;
        const text = clip(q.q, 220); if (!text) continue;
        const type = ['single', 'multi', 'text'].includes(q.type) ? q.type : 'single';
        const options = (Array.isArray(q.options) ? q.options : []).map((o) => (typeof o === 'string' ? { label: o } : o))
            .filter((o) => o && clip(o.label, 80)).slice(0, 6).map((o) => {
                const colors = (Array.isArray(o.colors) ? o.colors : []).map((c) => String(c).trim()).filter((c) => HEX.test(c)).slice(0, 4);
                return { label: clip(o.label, 80), hint: clip(o.hint, 120) || undefined, colors: colors.length >= 2 ? colors : undefined };
            });
        if (/(?:من يختار|من أين|مصدر|ستوفّر|لديك|ترفع|جاهز).{0,24}(?:صور|شعار|لوغو)|(?:صور|شعار|لوغو).{0,24}(?:لديك|جاهز|ترفع|مصدر)/.test(text)) continue;   // لها خطوتُها في مرحلة التصميم (MediaAsk)
        if (type !== 'text' && options.length < 2) continue;
        const okIdx = (i) => Number.isInteger(i) && i >= 0 && i < options.length;
        let rec = Array.isArray(q.rec) ? q.rec.filter(okIdx) : (okIdx(q.rec) ? [q.rec] : []);
        if (type === 'single' && rec.length > 1) rec = rec.slice(0, 1);
        out.push({ id: clip(q.id, 40).replace(/[^\w-]/g, '_') || `q${out.length + 1}`, q: text, why: clip(q.why, 140) || undefined, type, options, rec });
        if (out.length >= max) break;
    }
    return out;
}
/* قراراتُ المستخدم: [{q,a}] نصوصٌ قصيرة فقط */
function cleanDecisions(d) {
    if (!Array.isArray(d)) return null;
    const out = d.filter((x) => x && typeof x === 'object').slice(0, 14)
        .map((x) => {
            const o = { q: clip(x.q, 220), a: clip(Array.isArray(x.a) ? x.a.join('، ') : x.a, 400) };
            const cols = (Array.isArray(x.colors) ? x.colors : []).map((c) => String(c || '').toLowerCase()).filter((c) => /^#[0-9a-f]{6}$/.test(c)).slice(0, 3);
            if (cols.length >= 2) o.colors = cols;   // الطابعُ اللونيّ المختار ⇒ نظامُ التصميم (engine-design)
            return o;
        }).filter((x) => x.q && x.a);
    return out.length ? out : null;
}
function decisionsBlock(d) {
    const c = cleanDecisions(d);
    if (!c) return '';
    return '\n\n[قراراتُ صاحب التطبيق — أجاب عنها في أسئلة الوكيل قبل البناء. نفّذها حرفيّاً ولا تخالف أيّاً منها:]\n'
        + c.map((x) => `• ${x.q} ← ${x.a}`).join('\n');
}
/* خطّةُ البيانات التي فهمها الوكيل — تُعاد للعميل ثمّ تصل البناءَ كما هي (بعد التحقّق) */
function cleanAgentPlan(p, validSlugs) {
    if (!p || typeof p !== 'object') return null;
    const ok = validSlugs ? (s) => validSlugs.has(s) : (s) => /^[a-z0-9_-]{2,80}$/i.test(s);
    const layers = [...new Set((Array.isArray(p.layers) ? p.layers : []).map((s) => String(s || '').trim()).filter(ok))].slice(0, 8);
    const level = ['lgu', 'governorate', 'westbank', 'none'].includes(p.level) ? p.level : 'none';
    const out = { subject: clip(p.subject, 120), owner: ['pal', 'isr', 'any'].includes(p.owner) ? p.owner : 'any', area: clip(p.area, 80), level, layers,
        missing: (Array.isArray(p.missing) ? p.missing : []).map((x) => clip(x, 160)).filter(Boolean).slice(0, 4), ambiguous: p.ambiguous === true || undefined };
    return (out.layers.length || out.area || out.missing.length) ? out : null;
}
/* سؤالُ «مدينة أم محافظة؟» حتميّ (بلا توكِنز) حين يرد اسمٌ يعني الاثنين بلا تحديد */
function areaLevelQuestion(g) {
    const city = g.name === 'رام الله' ? 'مدينة رام الله' : `مدينة ${g.name}`;
    const gov = g.name === 'رام الله' ? 'محافظة رام الله والبيرة' : `محافظة ${g.name}`;
    return { id: 'area_level', q: `«${g.name}» اسمُ مدينةٍ ومحافظة — أيّهما تقصد؟`, why: 'يحدّد الحدود التي تُجلب البيانات داخلها', type: 'single',
        options: [{ label: `${city} (حدود البلديّة)`, hint: 'المدينة نفسها فقط' }, { label: `${gov} كاملة`, hint: 'كلّ مدنها وبلداتها وقراها' }], rec: [0] };
}

// POST /api/engine/agent/ask { prompt, mode:'app'|'static'|'design', isEdit, title, summary, datasets, decisions?, plan? } → { ok, understood, questions, plan?, design? }
router.post('/agent/ask', optionalAuth, async (req, res) => {
    const none = (why, extra) => res.json({ ok: true, questions: [], skipped: why, ...(extra || {}) });
    try {
        const b = req.body || {};
        const raw = clip(b.prompt, 3000);
        if (!raw) return none('empty');
        if (/^التطبيق يُصدر خطأ JavaScript/.test(raw)) return none('heal');
        const ident = identOf(req);
        if (!agentAllowed(ident)) return none('rate');
        const KEY = USE_OAI ? (OAI_KEY || SERVER_KEY) : (OPENAI_KEY || keyForTask('plan'));
        if (!KEY) return none('missing_key');
        const mode = ['static', 'design'].includes(b.mode) ? b.mode : 'app';
        const isEdit = !!b.isEdit && mode === 'app';
        const ds = (Array.isArray(b.datasets) ? b.datasets : []).slice(0, 8).map((d) => `- ${clip(d?.name, 80)} (${clip(d?.kind, 20)})`).join('\n');
        /* قسمٌ غير مكانيّ: نفسُ المرحلتين بأسئلةِ القسم، بلا كتالوج طبقات */
        const dv = mode === 'static' ? null : divisions.get(b.division);
        if (dv) {
            const design = mode === 'design';
            const user = (isEdit ? `تطبيقٌ قائم: «${clip(b.title, 120)}» — ${clip(b.summary, 300)}\nطلبُ التعديل:\n${raw}` : `الطلب:\n${raw}`)
                + (design ? decisionsBlock(b.decisions) : '') + (ds ? `\n\nملفّاتٌ أرفقها المستخدم:\n${ds}` : '')
                + (b.hasBrand ? '\n\nأرفق المستخدم هويّةً بصريّة (ألوان/شعار) — لا تسأل عن الألوان.' : '');
            const j = parseJSONLoose(await quickComplete(KEY, (design ? divisions.designSys(dv) : divisions.askSys(dv)) + identity.RULE, user, design ? 1200 : 1500));
            if (!j) return none('bad_json', design || isEdit ? {} : { design: true, product: dv.product === true || product.isProduct(raw) });
            const questions = cleanQuestions(j, design ? 3 : isEdit ? 1 : 4);
            if (design) for (const q of questions) if (!/طابع|لون|ألوان|الوان/.test(q.q)) q.options.forEach((o) => { delete o.colors; });
            return res.json({ ok: true, understood: clip(j.understood, 300) || undefined, questions,
                ...(design ? {} : { design: !isEdit, product: !isEdit && (dv.product === true || j.product === true || (j.product !== false && product.isProduct(raw))) }) });
        }
        const DATA_API = require('../dataengine/library').DATA_API;

        /* ـــ مرحلة التصميم: بعد حسم المضمون، قبل كتابة الكود ـــ */
        if (mode === 'design') {
            const plan = cleanAgentPlan(b.plan);
            let dataTxt = '';
            if (plan && plan.layers.length) {
                const rows = await pnCatalog(DATA_API).catch(() => []);
                const by = new Map(rows.map((l) => [l.slug, l]));
                dataTxt = '\n\nالبيانات التي ستُعرض:\n' + plan.layers.map((s) => by.get(s)).filter(Boolean)
                    .map((l) => `• ${sem.topicOf({ slug: l.slug, name: arName(l.name_ar || l.name_en) })} — ${GEOM_AR(l.geometry_type)}${Number(l.feature_count) > 300 ? ' (قد تكون كثيرة)' : ''}`).join('\n')
                    + (plan.area ? `\nالنطاق: ${plan.area} — لا تذكر أعداداً (تُعرف بعد القصّ).` : '');
            }
            // الاتّجاهُ الفنّيّ الذي سيختاره نظامُ التصميم تلقائيّاً ⇒ يكون الخيارَ المقترح، والبقيّةُ بدائلُ متمايزة
            let dirTxt = '';
            try { const dsys = designSys.designSystem({ prompt: raw }); dirTxt = `\n\nالاتّجاه الفنّيّ المقترح آليّاً لهذا التطبيق: «${dsys.dir.name}» (${dsys.pal.dark ? 'داكن' : 'فاتح'}) بألوان ["${dsys.dir.bg}","${dsys.dir.surface}","${dsys.dir.accent}"] — اجعله الخيارَ الأوّل المقترح في سؤال الطابع اللونيّ، وبقيّةُ الخيارات بدائلُ متمايزة فعلاً (سمةٌ معاكسة، ولونُ تمييزٍ مختلف).`; } catch { /* */ }
            const user = `الطلب:\n${raw}${decisionsBlock(b.decisions)}${dataTxt}${ds ? `\n\nبياناتٌ أرفقها المستخدم:\n${ds}` : ''}`
                + (b.hasBrand ? '\n\nأرفق المستخدم هويّةً بصريّة (ألوان/شعار) — لا تسأل عن الألوان.' : dirTxt);
            const j = parseJSONLoose(await quickComplete(KEY, AGENT_DESIGN_SYS, user, 1200));
            if (!j) return none('bad_json');
            const qs = cleanQuestions(j, 4);
            for (const q of qs) if (!/طابع|لون|ألوان|الوان/.test(q.q)) q.options.forEach((o) => { delete o.colors; });   // العيّناتُ للطابع اللونيّ وحده
            return res.json({ ok: true, understood: clip(j.understood, 300) || undefined, questions: qs });
        }

        /* ـــ الفهم أوّلاً: المكانُ ومستواه من النصّ حتميّاً، ثمّ كتالوجُ المعاني لهذا المكان ـــ */
        const g = sem.govOrCity(raw);
        const [rows, town, gm] = await Promise.all([
            pnCatalog(DATA_API).catch(() => []),
            findTownFromText(raw, null, DATA_API).catch(() => null),
            mode === 'static' ? Promise.resolve([]) : gmIndex(DATA_API).catch(() => []),
        ]);
        const cat = sem.dedupe(catalogFor(rows, town?.id));
        const gmTxt = gmCatalogText(gm, rows);   // احتياطٌ: ما لم يدخل الكتالوج بعد
        // «بلدة دورا القرع في رام الله»: البلدةُ معروفةٌ بعينها واسمُ المحافظة للتعريف فقط ⇒ لا التباس ولا سؤال
        const ambiguous = !!(g && !g.explicit && !isEdit && !(town && !String(town.name).includes(g.name)));
        const placeTxt = town ? `«${town.name}» (${town.level === 'governorate' ? 'محافظة' : 'هيئة محليّة: مدينة/بلدة/قرية'})` : 'لم يُعرف من النصّ';
        const ctxTxt = `\n\nالمكان في المكتبة: ${placeTxt}`
            + (ambiguous ? `\nتنبيه: «${g.name}» اسمُ مدينةٍ ومحافظة ولم يحدّد الطلب — سيُسأل المستخدم عن ذلك تلقائيّاً، فلا تسأل عنه أنت (اجعل level=lgu مبدئيّاً).` : '')
            + `\n\nكتالوج مكتبة PalNovaa لهذا المكان (slug — الموضوع [الجهة، النوع] — العدد — ملاحظة):\n${sem.semanticCatalog(cat, !isEdit).slice(0, 20000)}` + gmTxt;
        const user = (isEdit ? `تطبيقٌ قائم: «${clip(b.title, 120)}» — ${clip(b.summary, 300)}\nطلبُ التعديل:\n${raw}` : `الطلب:\n${raw}`)
            + (ds ? `\n\nبياناتٌ أرفقها المستخدم:\n${ds}` : '') + (b.hasBrand ? '\n\nأرفق المستخدم هويّةً بصريّة (ألوان/شعار) من موقعه.' : '') + ctxTxt;
        const out = await quickComplete(KEY, (mode === 'static' ? AGENT_STATIC_SYS : AGENT_ASK_SYS) + identity.RULE, user, 1500);
        const j = parseJSONLoose(out);
        if (!j) return none('bad_json');
        let questions = cleanQuestions(j, isEdit ? 2 : 6);
        if (ambiguous) questions = [areaLevelQuestion(g), ...questions.filter((q) => !/مدين|محافظ/.test(q.q) || q.type !== 'single').slice(0, 5)];
        if (mode === 'static') return res.json({ ok: true, understood: clip(j.understood, 300) || undefined, questions });
        const plan = cleanAgentPlan({ ...(j.plan || {}), ambiguous }, new Set([...cat.map((l) => l.slug), ...gmMissing(gm, rows).map((g) => g.slug)]));
        if (plan && !plan.area && town) plan.area = town.name;
        /* «ناقص» لا يُقبل من الذكاء بلا تحقّق: ما له طبقةٌ في الكتالوج (مكتبةً أو GeoMOLG) يُختار حتماً */
        if (plan && plan.missing.length) {
            plan.missing = plan.missing.filter((m) => {
                const hit = sem.findByWords(m, cat);
                if (!hit) return true;
                if (!plan.layers.includes(hit.slug)) plan.layers.push(hit.slug);
                const w = sem.words(m);
                questions = questions.filter((q) => !(/مقصود|تقصد|متوف|مسج|ناقص|بديل|غير موجود/.test(q.q) && sem.words(q.q).some((x) => w.includes(x))));
                return false;
            });
        }
        return res.json({ ok: true, understood: clip(j.understood, 300) || undefined, questions, plan: plan || undefined, design: !isEdit, product: !isEdit && (j.product === true || (j.product !== false && product.isProduct(raw))) });
    } catch (e) {
        return none('error');
    }
});

/* ـــ البناء من خطّة الوكيل: الطبقاتُ التي اختارها بالمعنى + المكانُ بمستواه الصحيح — بدل المطابقة اللفظيّة ـــ
   القصُّ بمعرّف الحدّ (in=) لا بالاسم التقريبيّ (place=) فلا تُقصّ «محافظة نابلس» بحدود مدينة نابلس. */
async function libraryFromPlan(plan, decisions, rawPrompt) {
    const DATA_API = require('../dataengine/library').DATA_API;
    let rows = await pnCatalog(DATA_API).catch(() => []);
    if (!rows.length) return null;
    plan = { ...plan, layers: [...new Set((plan.layers || []).map((s) => (govs.isDuplicate(s) ? govs.GOV_SLUG : s)))] };
    const answers = (cleanDecisions(decisions) || []).map((x) => x.a).join('\n');
    // المستوى: جوابُ سؤال «مدينة أم محافظة؟» يحسم، وإلّا ما فهمه الوكيل
    let level = plan.level;
    if (plan.ambiguous) { if (/محافظة\s/.test(answers)) level = 'governorate'; else if (/مدينة\s/.test(answers)) level = 'lgu'; }
    let place = null;
    if (plan.area && level !== 'westbank' && level !== 'none') {
        const g = sem.govOrCity(plan.area);
        const bare = plan.area.replace(/^(ال)?محافظ(ة|ات|تي|تا|تين|تان)\s+/, '').replace(/^(مدينة|بلدة)\s+/, '');
        const text = level === 'governorate' ? `محافظة ${govs.fromName(bare).length ? bare : g ? g.name : bare}` : plan.area.replace(/^محافظة\s+/, '');
        const t = await findTownFromText(text, null, DATA_API).catch(() => null);
        if (t) place = { id: t.id, name: t.name, level: t.level === 'governorate' ? 'governorate' : 'lgu', en: g?.en, layer: t.layer || null };
    }
    /* طبقاتُ GeoMOLG التي اختارها الوكيل وليست عندنا ⇒ تُجلب الآن (بالتوازي، ≤4) */
    const fetched = [], pendingGm = [];
    const notLocal = plan.layers.filter((s) => !rows.some((l) => l.slug === s || l.slug.replace(/_in\d+$/, '') === s));
    if (notLocal.length) {
        const gm = await gmIndex(DATA_API).catch(() => []);
        const known = new Map(gm.map((x) => [x.slug, x]));
        const want = notLocal.filter((s) => known.has(s)).slice(0, 4);
        const res = await Promise.all(want.map((s) => gmEnsure(DATA_API, s, place && place.layer && /^\d+$/.test(String(place.id)) ? { id: place.id, layer: place.layer } : null).then((r) => ({ s, r }))));
        for (const { s, r } of res) {
            if (r && r.ok && r.pending) pendingGm.push({ slug: r.slug, info: known.get(s) });
            else if (r && r.ok) fetched.push(r.slug);
            else console.warn('engine: geomolg ensure', s, r && r.reason, r && r.detail);
        }
        if (fetched.length) { pnCatCache.at = 0; rows = await pnCatalog(DATA_API).catch(() => rows); }
    }
    const cat = sem.dedupe(catalogFor(rows, place && place.level === 'lgu' ? place.id : null));
    const valid = new Set(cat.map((l) => l.slug));
    const pick = new Set(plan.layers.map((s) => (valid.has(s) ? s : cat.find((c) => c.slug.replace(/_in\d+$/, '') === s.replace(/_in\d+$/, ''))?.slug)).filter(Boolean));
    // طبقاتٌ اختارها المستخدم بالاسم في أجوبته (أسئلة «أيّ الطبقات؟»)
    for (const c of cat) { const t = sem.topicOf(c); if (answers && (answers.includes(t) || answers.includes(arName(c.name).split(' — ')[0]))) pick.add(c.slug); }
    for (const s of fetched) pick.add(s);   // نسخةُ مكانٍ لمحافظة (_inID) لا تظهر في كتالوج البلدة — تُضاف صراحةً
    const raw = new Map(rows.map((l) => [l.slug, l]));
    const layers = [...pick].map((s) => raw.get(s)).filter(Boolean).map((l) => ({
        slug: l.slug, name: l.live ? arName(l.name_ar || l.name_en) : sem.topicOf({ slug: l.slug, name: arName(l.name_ar || l.name_en) }), geometry: l.geometry_type, count: l.feature_count,
        fields: (l.fields || []).map((f) => f && f.name).filter((n) => n && !SKIP_FIELD.test(n)).slice(0, 20), is_boundary: !!l.is_boundary, name_field: l.name_field, minzoom: l.minzoom, ...(l.live ? { live: true } : {}),
    }));
    // حدُّ المكان نفسه بمستواه — يُضاف دائماً حين يُعرف المكان
    if (place) {
        const bSlug = place.level === 'governorate' ? sem.PREFER_GOV : (rows.find((l) => /^boundaries_/.test(l.slug)) || {}).slug;
        const bl = bSlug && raw.get(bSlug);
        if (bl && !layers.some((l) => l.slug === bl.slug)) layers.unshift({ slug: bl.slug, name: place.level === 'governorate' ? 'حدود المحافظة' : 'حدود البلدة/المدينة', geometry: bl.geometry_type, count: bl.feature_count, fields: [], is_boundary: true, name_field: bl.name_field, minzoom: bl.minzoom, selfBoundary: true });
    }
    // جلبٌ لم ينتهِ خلال مهلة البناء ⇒ الطبقةُ مسجّلةٌ وتكتمل في الخلفيّة (التطبيقُ يقرؤها حيّةً)
    for (const p of pendingGm) if (!layers.some((l) => l.slug === p.slug)) layers.push({ slug: p.slug, name: (p.info && (p.info.name_ar || p.info.name_en)) || p.slug, geometry: p.info && p.info.geometry, count: null, fields: [], is_boundary: false, name_field: null, minzoom: 12, pending: true });
    // «محافظات الضفة» ⇒ طبقتُها المعتمدة حتماً ولو لم يخترها الوكيل
    if ((govs.wantsAll(rawPrompt) || govs.wantsAll(plan.area)) && raw.get(govs.GOV_SLUG) && !layers.some((l) => l.slug === govs.GOV_SLUG)) {
        const bl = raw.get(govs.GOV_SLUG);
        layers.unshift({ slug: bl.slug, name: 'حدود محافظات الضفة الغربية', geometry: bl.geometry_type, count: bl.feature_count, fields: ['Name_AR', 'Name', 'AREA_1'], is_boundary: true, name_field: bl.name_field, minzoom: bl.minzoom });
    }
    if (!layers.length && !place) return null;
    const places = await require('../dataengine/library').resolveMapPlaces(rawPrompt, null).catch(() => null);
    return { layers, place, places, plan: { ...plan, level }, catalog: cat };
}
/* كتلةُ الدقّة: ما فهمه الوكيل نصّاً صريحاً يُلزِم البنّاء — المكانُ ومستواه، والجهة، والناقص */
function precisionBlock(lib) {
    const p = lib.plan || {};
    const L = ['\n\n[فهمُ الوكيل للطلب — مُلزِم:]'];
    if (p.subject) L.push(`• الموضوع: ${p.subject}${p.owner === 'isr' ? ' (معالم إسرائيليّة)' : p.owner === 'pal' ? ' (معالم فلسطينيّة)' : ''}.`);
    if (lib.place) L.push(`• النطاق: ${lib.place.level === 'governorate' ? `${lib.place.name} كاملةً — حدودُ المحافظة لا حدود المدينة` : `${lib.place.name} — حدودُ الهيئة المحليّة نفسها`}. ارسم هذا الحدّ وحده (لا المحافظة بدل البلدة ولا العكس، ولا مناطق أ/ب/ج ما لم تُطلب).`);
    for (const l of lib.layers) { const s = sem.senseOf(l.slug); if (s && s.note && !l.selfBoundary) L.push(`• «${l.name}»: ${s.note}.`); }
    if ((p.missing || []).length) L.push(`• غير متوفّر في المكتبة: ${p.missing.join('؛ ')} — لا تختلقه ولا تُلبسه اسمَ طبقةٍ أخرى؛ التزم بقرار المستخدم بشأنه، وإلّا اذكر النقص في ردّك النصّيّ.`);
    L.push('• عناوينُ الطبقات في الواجهة والمفتاح بأسمائها العربيّة الدقيقة أعلاه (مثل «البؤر الاستيطانيّة» لا «المستوطنات»).');
    return L.join('\n');
}

// GET /api/engine/queue — حالة طابور البناء ومجموعة المفاتيح (للأدمن؛ لا تُكشف المفاتيح)
router.get('/queue', optionalAuth, async (req, res) => {
    if (!req.user || req.user.role !== 'admin') return res.status(403).json({ ok: false });
    try {
        const q = await buildQueue.status();
        const keys = (pool_) => pool_.map((k, i) => ({ id: '#' + (i + 1), ready: keyReady(k), cooldownS: Math.max(0, Math.round(((keyCooldown.get(k) || 0) - Date.now()) / 1000)) }));
        return res.json({ ok: true, queue: q, perUser: buildQueue.PER_USER, keys: { code: keys(CODE_POOL), claude: keys(CLAUDE_POOL) } });
    } catch (e) { return res.json({ ok: false, reason: String(e.message) }); }
});

/* ============================ الخرائط الثابتة (للطباعة) ============================ */
// الذكاءُ يخطّط فقط (JSON)، والرسمُ الدقيق يتمّ في المتصفّح بمحرّكٍ كارتوغرافيّ حتميّ.
const STATIC_PRESET_IDS = ['places', 'schools', 'universities', 'hospitals', 'clinics', 'pharmacies', 'mosques', 'churches', 'government', 'police', 'fuel', 'hotels', 'heritage', 'tourism', 'shops', 'restaurants', 'bus', 'roads_major', 'roads', 'rivers', 'water', 'parks', 'forest', 'orchards', 'farmland', 'residential', 'industrial', 'buildings', 'cemeteries'];
const STATIC_MAP_SYS = `أنت كارتوغرافيٌّ خبير تُخطّط خريطةً مطبوعة (static/print map) احترافيّة. لا تكتب كوداً.
أعِد كائن JSON واحداً فقط، بلا أيّ نصٍّ قبله أو بعده وبلا Markdown، بهذا الشكل (كلّ الحقول اختياريّة إلا title وarea وlayers):
{
 "lang": "ar" | "en",                       // لغة الخريطة = لغة طلب المستخدم ما لم يطلب غيرها
 "title": "عنوانٌ كارتوغرافيّ دقيق وموجز (يذكر الموضوع والمكان)",
 "subtitle": "سطرٌ فرعيّ وصفيّ قصير (السنة/النطاق) أو فارغ",
 "area": "اسم منطقة الدراسة كما يفهمه Nominatim، مع الدولة. مثال: 'محافظة نابلس، فلسطين' أو 'Ramallah, Palestine'",
 "areaLegend": "اسمُ حدود المنطقة في المفتاح، مثال: 'حدود محافظة نابلس'",
 "zone": "A" | "B" | "C" | null,             // منطقةُ أوسلو إن طلبها المستخدم («منطقة ب/بي»، «area B») — تُقصّ الخريطةُ كلّها بتقاطع البلدة معها
 "mask": false,                              // تعتيمُ ما خارج المنطقة — فقط إن طلبه المستخدم صراحةً
 "paper": { "size": "A4|A3|A2|A1|A0|B4|B3|B2|B1|B0", "orientation": "landscape|portrait" },  // اختر حسب شكل المنطقة وكثافة المحتوى
 "basemap": "plain|satellite",               // plain (ورقة بيضاء) دائماً؛ satellite فقط إن طلب المستخدم صورةً فضائيّة صراحةً
 "background": "#ffffff",                    // لون الخلفيّة عند plain
 "grid": "none|wgs84|pal|both",              // pal = Palestine 1923 Grid (EPSG:28191) للخرائط الفلسطينيّة الهندسيّة/التخطيطيّة، both افتراضيّاً لفلسطين
 "gridStyle": "ticks|lines|crosses",
 "scale": 25000,                             // مقامُ مقياسٍ قياسيّ فقط إن طلبه المستخدم صراحةً، وإلا احذفه
 "legendTitle": "مفتاح الخريطة",
 "font": "Cairo|Tajawal|IBM Plex Sans Arabic|Noto Kufi Arabic|Noto Naskh Arabic|Amiri|Almarai|Readex Pro|Inter|Montserrat|Playfair Display",
 "accent": "#E07B39",
 "notes": "ملاحظةٌ منهجيّة قصيرة إن لزم",
 "layers": [ ... حتى 8 طبقات مرتّبة من الأهمّ ... ],
 "missing": ["ما طلبه المستخدم ولا يوجد في المكتبة — بالعربيّة"]
}
مصدرُ البيانات: «مكتبة PalNovaa» (الكتالوج المرفق أدناه) هي المصدرُ الوحيد. لا تختلق طبقةً ولا تستبدل المطلوب بطبقةٍ قريبة من مصدرٍ آخر.
كلّ طبقةٍ واحدةٌ من:
 1) طبقةٌ من مكتبة PalNovaa (من الكتالوج فقط): { "pn": "<slug>", "name": "الاسم في المفتاح", "kind": "point|line|polygon", "color": "#rrggbb",
      "label": false, "labelField": "<حقل>", "classifyField": "<حقل>", "classColors": { "<قيمة>": "#rrggbb" },
      "opacity": 0.1-1, "width": 0.3-8, "radius": 1.5-12, "stroke": "#rrggbb" }
    labelField/classifyField من حقول تلك الطبقة في الكتالوج حرفيّاً.
 2) بياناتُ المستخدم المرفقة: { "dataset": "<slug>", "name": "...", "color": "#rrggbb", "labelField": "<حقل>", "classifyField": "<حقل فئويّ للتلوين>" }
 لا يوجد أيّ مصدرٍ آخر (OpenStreetMap ملغى تماماً). ما طلبه المستخدم ولا مقابل له في الكتالوج ⇒ اذكره في "missing" ولا تضع بديلاً.
قواعد الكارتوغرافيا التي يجب أن تلتزم بها:
- ألوانٌ تقليديّة دلاليّة: المياه زرقاء، النبات أخضر، الصحّة أحمر، التعليم أزرق، الدين أخضر داكن، الطرق برتقاليّ/رماديّ؛ تباينٌ جيّد ولا ألوانٌ متقاربة لفئاتٍ مختلفة.
- الدقّة الحرفيّة في تنفيذ الوصف (إلزاميّ):
  • كلُّ لونٍ ذكره المستخدم يُستعمل كما هو (أحمر ⇒ #e53935، أزرق ⇒ #1e63d6، أخضر ⇒ #2e7d32، أصفر ⇒ #f9c80e، أسود ⇒ #111111، برتقاليّ ⇒ #ef6c00، بنّيّ ⇒ #8d5524، رماديّ ⇒ #757575، بنفسجيّ ⇒ #7b1fa2).
  • حجمُ الورق واتّجاهُه والعنوانُ ونوعُ الشبكة إن ذُكرت تُنفَّذ حرفيّاً.
  • «مع أسمائها / أسماء» ⇒ "label": true (وlabelField المناسب من الحقول).
  • «كلّ منطقة/فئة/نوع بلون» ⇒ طبقةٌ واحدة مع "classifyField" (وclassColors إن حُدّدت ألوان).
  • "area" = اسمُ البلدة/المدينة نفسها كما كتبه المستخدم + "، فلسطين" فقط (لا تُضِف المحافظة ولا تغيّر الاسم: «سردا ابو قش» تبقى كما هي).
  • "zone" فقط إن طلب المستخدم القصّ بمنطقةٍ واحدة («المباني في منطقة ب»)؛ أمّا عرضُ مناطق أ/ب/ج معاً فطبقةُ التصنيف مع classifyField و"zone": null.
- «التجمّعات/البلدات/القرى/الهيئات المحليّة» داخل منطقةٍ أكبر (محافظة) ⇒ طبقةُ حدود البلدات والقرى (مضلّعات) مع "label": true و"labelField": "CommunityName_Arabic"؛
  ونقاطُ التجمّعات فقط إن طلب «مواقع/نقاط». لا تصنيفَ بحقلٍ له قيمةٌ واحدة داخل المنطقة (مثل اسم المحافظة نفسها).
- القاعدة الأهمّ: الطبقاتُ التي طلبها المستخدم بالاسم فقط — لا شيء غيرها. لا تُضِف طبقاتِ «سياق» (مدن، طرق، أنهار، استعمالات أراضٍ) ما لم يذكرها.
  حدودُ منطقة الدراسة تُرسم تلقائيّاً من "area" — لا تُضِف طبقةَ حدودٍ لها. طلبٌ مثل «حدود البلدة فقط» ⇒ "layers": [].
- التسمية (label) فقط حيث تكون مفيدةً ومقروءة (لا تُسمِّ مئات النقاط).
- التصميم: المضلّعات الواسعة (قطع، أحواض، مناطق) بشفافيّةٍ 0.25–0.45 وحدودٍ أغمق رفيعة، والصغيرة الكثيفة (مبانٍ) معتمة 0.85 بلا حدودٍ سميكة؛ الخطوط بعرضٍ يناسب أهمّيّتها؛ النقاط 3.5–5 بحدٍّ أبيض؛ لا لونان متقاربان لطبقتين مختلفتين.
- الخلفيّةُ بيضاء "plain" + "background": "#ffffff" افتراضيّاً؛ "satellite" فقط بطلبٍ صريح لصورة فضائيّة.
- استخدم بيانات المستخدم المرفقة دائماً إن وُجدت، واختر classifyField من حقولها الفئويّة إن ناسب.
- الأسماء العربيّة سليمةٌ لغويّاً، والإنجليزيّة بأسلوب الخرائط الرسميّ.`;
/* حرّاسٌ حتميّون بعد الذكاء: ما لم يُطلب لا يظهر.
   الخلفيّة بيضاء ما لم تُطلب خريطةُ أساس، ولا طبقاتِ سياق لم تُذكر، ومنطقةُ أوسلو تُكتشف من النصّ،
   والحدودُ الرسميّة من PalNovaa متى عُرفت البلدة. */
const SM_ZONE_RE = /(?:منطق[ةه]|مناطق|المصنّف[ةه]|المصنف[ةه]|area|zone)\s*["«(]?\s*(أ|ا|اي|إي|ايه|a|ب|بي|b|ج|جيم|سي|c)(?![\u0600-\u06FFa-z])/i;
const SM_CONTEXT = {
    places: /مدن|بلدات|قرى|تجمّعات|تجمعات|أسماء الأماكن|places|towns|villages|cities/i,
    roads_major: /طرق|شوارع|road|street|highway/i, roads: /طرق|شوارع|road|street/i,
    rivers: /أودية|وادي|انهار|أنهار|مجاري|river|stream|wadi/i, water: /مياه|بحير|خزّان|خزان|water|lake/i,
    residential: /سكني|residential/i, farmland: /زراع|farm|agric/i, forest: /غاب|أحراش|forest|wood/i,
};
const SM_ZL = '(?:أ|ا|اي|إي|ايه|a|ب|بي|b|ج|جيم|سي|c)';
const SM_ZONE_LIST_RE = new RegExp(`(?:منطق[ةه]|مناطق|area|zone)s?\\s*["«(]?\\s*${SM_ZL}(?:(?:\\s*(?:،|,|و|او|أو|and|&|/|-)\\s*|\\s+)${SM_ZL}(?![\\u0600-\\u06FFa-z]))+`, 'i');   // «أ و ب و ج» و«أ، ب» و«أ ب ج»
const smZoneOf = (v) => (/^(ب|بي|b)$/i.test(v) ? 'B' : /^(ج|جيم|سي|c)$/i.test(v) ? 'C' : 'A');
function smZone(t) {
    if (SM_ZONE_LIST_RE.test(t)) return null;                       // «مناطق أ و ب و ج» ⇒ عرضٌ لا قصّ
    const all = [...String(t).matchAll(new RegExp(SM_ZONE_RE.source, 'gi'))].map((m) => smZoneOf(m[1]));
    const set = new Set(all);
    return set.size === 1 ? all[0] : null;
}
function guardStaticPlan(plan, raw, pn) {
    const t = String(raw || '');
    const wantsBase = /ستلايت|ساتلايت|فضائي|قمر صناع|satellite|imagery|خريطة أساس|خريطة اساس|خلفي[ةه]\s*(شوارع|طرق|خريطة|ملوّن|ملون|osm)|basemap|street\s*map/i.test(t);
    // لا خرائطَ أساسٍ من OSM: سادة، أو صورةٌ فضائيّة بطلبٍ صريح
    const wantsSat = /ستلايت|ساتلايت|فضائي|قمر صناع|satellite|imagery|جوّي|جوي|aerial/i.test(t);
    if (!wantsBase || !wantsSat) { plan.basemap = 'plain'; plan.background = plan.background && /^#[0-9a-f]{6}$/i.test(plan.background) && wantsBase ? plan.background : '#ffffff'; }
    else plan.basemap = 'satellite';
    if (!/تعتيم|إبراز|ابراز|mask|highlight/i.test(t)) plan.mask = false;
    plan.layers = plan.layers.filter((l) => !(l.preset && SM_CONTEXT[l.preset] && !SM_CONTEXT[l.preset].test(t)));
    plan.zone = smZone(t);   // النصّ هو الحَكَم لا الذكاء: منطقةٌ واحدة ⇒ قصّ، قائمةُ مناطق ⇒ تصنيفٌ بلا قصّ
    if (!plan.zone && /(?:منطق[ةه]|مناطق|area|zone)/i.test(t) && SM_ZONE_LIST_RE.test(t)) {
        for (const l of plan.layers) if (l.pn && /^abc_/i.test(l.pn) && !l.classifyField) l.classifyField = 'LandClassificationValue_Arabic';
    }
    plan.layers = plan.layers.filter((l) => !l.pn || /^[a-z0-9_]{2,80}$/i.test(l.pn));
    return plan;
}
/* البلدةُ ونسخُ طبقاتها: «سردا ابو قش» اسمٌ من كلمات فلا يلتقطه resolve كلمةً كلمة ⇒ نبحث باسم المنطقة
   الذي كتبه المخطِّط في /places. ثمّ كلُّ طبقة PalNovaa تُستبدل بنسخة تلك البلدة (slug_in<id>)،
   ومباني OSM تُستبدل بمباني البلدة الرسميّة إن وُجدت. */
let pnLayerCache = { at: 0, slugs: null };
async function pnLayerSlugs(DATA_API) {
    if (pnLayerCache.slugs && Date.now() - pnLayerCache.at < 10 * 60e3) return pnLayerCache.slugs;
    const r = await fetch(`${DATA_API}/data/layers`);
    const j = await r.json();
    const L = Array.isArray(j) ? j : (j.layers || j.rows || []);
    pnLayerCache = { at: Date.now(), slugs: L.map((l) => l.slug).filter(Boolean) };
    return pnLayerCache.slugs;
}
async function refineStaticTown(plan, pn, DATA_API) {
    try {
        let place = pn?.place?.id ? { id: String(pn.place.id), name: pn.place.name, level: pn.place.level } : null;
        if (place && place.level === 'governorate') {          // «محافظة الخليل» ليست بلديّة الخليل — لا بحثَ يستبدلها
            plan.pnArea = { id: place.id, name: place.name };
            const zAr0 = { A: 'منطقة أ', B: 'منطقة ب', C: 'منطقة ج' }[plan.zone];
            plan.areaLegend = `حدود ${place.name}${zAr0 ? ' — ' + zAr0 : ''}`;
            return plan;
        }
        /* أسماءٌ مرشّحة: ما كتبه المخطِّط (قد يضيف «، رام الله» أو «و») + ما بعد «بلدة/قرية/مدينة» في نصّ المستخدم نفسه */
        const clean = (x) => String(x || '').replace(/[،,]\s*(فلسطين|palestine|الضفة الغربية|west bank)\s*$/i, '').replace(/^(بلدة|قرية|مدينة|محافظة|مخيّم|مخيم)\s+/, '').trim();
        const cands = new Set();
        const a0 = clean(plan.area);
        if (a0) { cands.add(a0); cands.add(a0.split(/[،,]/)[0].trim()); }
        const um = String(plan.__raw || '').match(/(?:بلدة|قرية|مدينة|مخيّم|مخيم|لبلدة|لقرية|لمدينة|في)\s+([\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+){0,2})/);
        if (um) { const w = um[1].split(/\s+/); for (let n = w.length; n >= 1; n--) cands.add(w.slice(0, n).join(' ')); }
        for (const c of [...cands]) { const v = c.replace(/\s+و(?=[\u0600-\u06FF])/g, ' ').replace(/[أإآ]/g, 'ا'); if (v !== c) cands.add(v); }
        let best = null;
        for (const c of [...cands].filter((x) => x && x.length >= 3).slice(0, 8)) {
            try {
                const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 4000);
                const r = await fetch(`${DATA_API}/data/places?limit=1&q=${encodeURIComponent(c.slice(0, 120))}`, { signal: ac.signal });
                clearTimeout(t);
                const hit = r.ok ? (await r.json())?.places?.[0] : null;
                if (hit && (!best || Number(hit.score) > Number(best.score))) best = hit;
                if (best && Number(best.score) >= 0.95) break;
            } catch { /* */ }
        }
        if (best && Number(best.score) >= 0.45 && (!place || Number(best.score) >= 0.6)) place = { id: String(best.id), name: best.name };
        if (!place) return plan;
        plan.pnArea = { id: place.id, name: place.name };
        const zAr = { A: 'منطقة أ', B: 'منطقة ب', C: 'منطقة ج' }[plan.zone];
        plan.areaLegend = `حدود ${place.name}${zAr ? ' — ' + zAr : ''}`;
        const slugs = await pnLayerSlugs(DATA_API).catch(() => []);
        const has = new Set(slugs);
        const variant = (slug) => {
            const base = slug.replace(/_in\d+$/, '');
            if (has.has(`${base}_in${place.id}`)) return `${base}_in${place.id}`;
            return /_in\d+$/.test(slug) ? (has.has(base) ? base : null) : slug;   // نسخةُ بلدةٍ أخرى ⇒ العامّة أو لا شيء
        };
        const townBuildings = slugs.find((x) => /^buildings/i.test(x) && x.endsWith(`_in${place.id}`));
        plan.layers = plan.layers.map((l) => {
            if (l.pn) { const v = variant(l.pn); return v ? { ...l, pn: v } : null; }
            if (l.preset === 'buildings' && townBuildings) return { pn: townBuildings, name: l.name || 'المباني', color: l.color || '#9a3412', kind: 'polygon', label: false };
            return l;
        }).filter(Boolean);
        // نسختان للطبقة نفسها بعد الاستبدال ⇒ واحدة
        const seen = new Set();
        plan.layers = plan.layers.filter((l) => { const k = l.pn || l.preset || l.dataset || JSON.stringify(l.osm || ''); if (seen.has(k)) return false; seen.add(k); return true; });
    } catch { /* مساعدٌ لا شرط */ }
    return plan;
}
/* ---------- المراجِع الكارتوغرافيّ (ذكاءٌ ثانٍ) ----------
   يرى الطلبَ والكتالوجَ والمخطّطَ معاً، ويُصلح: طبقاتٍ لم تُطلب، مطلوباً سقط، مصدراً من خارج المكتبة،
   نسخةَ بلدةٍ خاطئة، حقولاً غير موجودة، ألواناً تخالف الوصف أو تتقارب، وتصميماً غير احترافيّ. */
const STATIC_REVIEW_SYS = `أنت مراجعٌ كارتوغرافيّ صارم لخرائط مطبوعة. تستلم: طلبَ المستخدم، وكتالوجَ مكتبة PalNovaa المتاح، ومخطّطَ خريطةٍ بصيغة JSON.
افحص المخطّط بنداً بنداً وأصلحه، ثمّ أعِد JSON واحداً فقط بلا أيّ نصٍّ آخر: { "issues": ["وصفٌ عربيٌّ قصير لكلّ خللٍ أصلحته"], "plan": { ...المخطّط كاملاً بعد الإصلاح وبنفس المخطّط... } }
بنود الفحص:
1) المطابقة: كلُّ ما طلبه المستخدم موجودٌ، ولا توجد طبقةٌ واحدة لم يطلبها (لا «سياق» ولا «إثراء»). حدودُ المنطقة تُرسم تلقائيّاً فلا تُضِف لها طبقة.
2) المصدر: كلُّ طبقةٍ "pn" من الكتالوج حرفيّاً (slug موجود)، أو "dataset" من بيانات المستخدم المرفقة — لا غير. احذف أيّ "preset"/"osm" (OpenStreetMap ملغى)، وضع المطلوبَ الذي لا مقابل له في "missing".
3) الاختيار: الطبقةُ الأنسب للمطلوب (المعنى والهندسة)؛ نسخةُ البلدة المذكورة إن وُجدت في الكتالوج.
   «التجمّعات/البلدات/القرى» داخل محافظة ⇒ طبقةُ حدود البلدات والقرى (مضلّعات بأسمائها) — لا تستبدلها بنقاط التجمّعات إلّا إن طلب المستخدم «مواقع/نقاط».
4) الحقول: labelField/classifyField موجودةٌ فعلاً في حقول تلك الطبقة؛ «كلّ فئة بلون» ⇒ classifyField؛ «مع أسمائها» ⇒ label:true مع حقل الاسم العربيّ.
5) الألوان والرموز: ما سمّاه المستخدم يُنفَّذ حرفيّاً؛ وإلّا ألوانٌ دلاليّة متباينة؛ شفافيّةُ المضلّعات الواسعة 0.25–0.45، والمباني 0.85؛ عرضُ الخطوط ونصفُ قطر النقاط مقروءان عند الطباعة.
6) التخطيط: العنوانُ دقيقٌ يذكر الموضوع والمكان بلا مبالغة؛ الورقُ واتّجاهُه كما طُلب وإلّا ما يناسب شكل المنطقة؛ "zone" فقط لقصّ منطقة أوسلو واحدة؛ الخلفيّة بيضاء "plain" ما لم تُطلب غيرها.
إن كان المخطّط سليماً فأعِده كما هو مع "issues": [].`;

/* كتالوجُ المكتبة (يُخزَّن 10 دقائق) — والنسخةُ المعروضة للبلدة: نسخُها _in<id> بدل العامّة، ولا نسخَ لبلداتٍ أخرى */
let pnCatCache = { at: 0, rows: null };
async function pnCatalog(DATA_API) {
    if (pnCatCache.rows && Date.now() - pnCatCache.at < 10 * 60e3) return pnCatCache.rows;
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 5000);
    const r = await fetch(`${DATA_API}/data/layers`, { signal: ac.signal });
    clearTimeout(t);
    const j = await r.json();
    const L = (Array.isArray(j) ? j : (j.layers || j.rows || [])).filter((l) => l && l.slug && Number(l.feature_count) > 0 && !govs.isDuplicate(l.slug));   // نسخُ المحافظات تُطوى في المعتمدة
    /* كلُّ طبقات GeoMOLG الباقية طبقاتٌ في المكتبة نفسها، تُقرأ مباشرةً من مصدرها عند الطلب
       (‏/api/data/query يسأل GeoMOLG داخل الحدود) — فلا تُنزَّل، ولا يُقال لها «غير مسجّلة» */
    const gm = await gmIndex(DATA_API).catch(() => []);
    for (const g of gmMissing(gm, L)) L.push({ slug: g.slug, name_ar: g.name_ar, name_en: g.name_en, geometry_type: g.geometry, feature_count: null, fields: [], is_boundary: false, live: true });
    pnCatCache = { at: gm.length ? Date.now() : Date.now() - 9 * 60e3, rows: L };
    pnLayerCache = { at: Date.now(), slugs: L.map((l) => l.slug) };
    return L;
}
/* ـــ GeoMOLG: فهرسُ كلّ طبقات خادم وزارة الحكم المحلّي (يُبنى على خادم البيانات) ـــ
   ما ليس في مكتبتنا يظهر للوكيل في قسمٍ «يُجلب تلقائيّاً»، فيختاره بالمعنى كأيّ طبقة،
   وعند البناء يُجلب للمكتبة (كاملاً أو مقصوصاً بالمكان) بلا سؤال المستخدم. */
let gmCache = { at: 0, rows: null };
async function gmIndex(DATA_API) {
    if (gmCache.rows && Date.now() - gmCache.at < 15 * 60e3) return gmCache.rows;
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 6000);
    try {
        const r = await fetch(`${DATA_API}/data/geomolg/index`, { signal: ac.signal });
        const j = r.ok ? await r.json() : null;
        const L = (j && Array.isArray(j.layers)) ? j.layers : [];
        if (L.length) gmCache = { at: Date.now(), rows: L };
        return L.length ? L : (gmCache.rows || []);
    } catch { return gmCache.rows || []; } finally { clearTimeout(t); }
}
const GM_GEOM = (g) => (/point/i.test(g || '') ? 'نقاط' : /line/i.test(g || '') ? 'خطوط' : /polygon/i.test(g || '') ? 'مضلّعات' : '');
/* ما ليس في المكتبة من GeoMOLG (لا كاملاً ولا بنسخةِ مكان) */
function gmMissing(gm, rows) {
    // نسخةٌ لبلدةٍ أخرى (buildings_02_0_in311) لا تعني أنّ الطبقة عندنا لهذه البلدة
    const have = new Set((rows || []).map((l) => String(l.slug)));
    return (gm || []).filter((g) => !g.in_library && !have.has(g.slug) && !govs.isDuplicate(g.slug));
}
function gmCatalogText(gm, rows, max = 7000) {
    const L = gmMissing(gm, rows);
    if (!L.length) return '';
    const lines = L.map((g) => { const m = sem.senseOf(g.slug); const tag = m && m.owner === 'isr' ? ' [إسرائيليّ]' : m && m.owner === 'pal' ? ' [فلسطينيّ]' : ''; return `• ${g.slug} — ${m ? m.topic : (g.name_ar || g.name_en)}${tag}${!m && g.name_ar && g.name_en ? ` (${g.name_en})` : ''} — ${GM_GEOM(g.geometry)}${m && m.note ? ` — ${m.note}` : ''}`; });
    return `\n\nطبقاتٌ إضافيّة من GeoMOLG (وزارة الحكم المحلّي) — ليست مخزّنةً بعد لكنّها تُجلب تلقائيّاً عند البناء؛ اخترها في plan.layers بالـslug حرفيّاً كأيّ طبقة متى طابقت الموضوع (ولا تضعها في missing):\n${lines.join('\n').slice(0, max)}`;
}
/* جلبُ طبقة GeoMOLG للمكتبة — بتوقيع خدمةٍ قصير (خادمُ البيانات يقبل admin أو service:engine) */
async function gmEnsure(DATA_API, slug, place) {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 62000);
    try {
        const tok = require('jsonwebtoken').sign({ userId: 0, role: 'service', svc: 'engine' }, process.env.JWT_SECRET, { expiresIn: '3m' });
        const r = await fetch(`${DATA_API}/data/geomolg/ensure`, { method: 'POST', signal: ac.signal,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` }, body: JSON.stringify({ slug, place }) });
        const j = await r.json().catch(() => null);
        return j || { ok: false, reason: 'http_' + r.status };
    } catch (e) { return { ok: false, reason: 'net', detail: String(e.message || e).slice(0, 120) }; } finally { clearTimeout(t); }
}

const SKIP_FIELD = /^(objectid|globalid|shape|se_anno|created_|last_edited_|editor|layername|link$|.*_image_name|ref_c_)/i;
function catalogFor(rows, placeId) {
    const id = placeId ? String(placeId) : null;
    const variants = new Set(rows.filter((l) => id && l.slug.endsWith(`_in${id}`)).map((l) => l.slug.replace(/_in\d+$/, '')));
    return rows.filter((l) => {
        const m = l.slug.match(/_in(\d+)$/);
        if (m) return id && m[1] === id;               // نسخةُ هذه البلدة فقط
        return !variants.has(l.slug);                   // العامّةُ تُخفى إن وُجدت نسختُها للبلدة
    }).map((l) => ({
        slug: l.slug, geometry: l.geometry_type, count: l.feature_count, ...(l.live ? { live: true } : {}),
        name: (() => {
            const s = sem.senseOf(l.slug), base = String(l.name_ar || l.name_en || l.slug).replace(/\s+/g, ' ').trim();
            if (l.live) return base + (s && s.owner === 'isr' ? ' [إسرائيليّ]' : '');
            if (!s) return base + (l.is_boundary ? ' — طبقة حدود' : '');
            const tag = s.owner === 'isr' ? ' [إسرائيليّ]' : s.owner === 'pal' && s.role === 'feature' ? ' [فلسطينيّ]' : '';
            return s.topic + tag + (/_in\d+$/.test(l.slug) ? ' — ' + (base.split('—').pop() || '').trim() : '') + (s.note ? ` (${s.note})` : '');
        })(),
        fields: (l.fields || []).filter((f) => f && f.name && !SKIP_FIELD.test(f.name) && /string|text|integer|double|small/i.test(f.type || 'string'))
            .slice(0, 12).map((f) => (f.alias && f.alias !== f.name && /[\u0600-\u06FF]/.test(f.alias) ? `${f.name}(${f.alias})` : f.name)),
    }));
}
const catalogText = (cat) => cat.map((l) => `• pn=${l.slug} · ${l.name} · ${l.geometry} · ${l.live ? 'مباشر من GeoMOLG' : l.count + ' معلم'}${l.fields.length ? ` · الحقول: ${l.fields.join(', ')}` : ''}`).join('\n');
// البلدةُ من نصّ المستخدم نفسه قبل الذكاء (ليُعطى كتالوجَها الصحيح)
async function findTownFromText(raw, pn, DATA_API) {
    // ١) اسمُ حدٍّ رسميّ واردٌ حرفيّاً في النصّ (الأدقّ، بلا اعتمادٍ على «بلدة/في» قبله)
    try {
        const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 4000);
        const r = await fetch(`${DATA_API}/data/places/match?text=${encodeURIComponent(String(raw).slice(0, 1200))}`, { signal: ac.signal });
        clearTimeout(t);
        const j = r.ok ? await r.json() : null;
        if (j?.place?.id) return { id: String(j.place.id), name: j.place.name, level: j.place.level || 'locality', layer: j.place.layer || null };
    } catch { /* */ }
    // ٢) احتياطيّ: بحثٌ تقريبيّ بما بعد «بلدة/قرية/في»
    const probe = { area: '', layers: [], __raw: raw };
    await refineStaticTown(probe, pn, DATA_API);
    return probe.pnArea ? { id: String(probe.pnArea.id), name: probe.pnArea.name } : null;
}
/* المكتبةُ وحدها: preset/osm (ما لم يُطلب OSM صراحةً) يُحوَّل لطبقة الكتالوج المقابلة بالمعنى، وإلّا يُحذف ويُذكر «غير متوفّر» */
const SM_OSM_RE = /\bosm\b|openstreetmap|open street map|(أ|ا)وبن\s*ستريت/i;
const SM_FAMILY = {
    buildings: /مبان|مباني|building/i, mosques: /مساجد|mosque/i, schools: /مدارس|school/i, heritage: /اثري|أثري|archaeolog/i,
    roads_major: /طرق|road/i, roads: /طرق|road/i, rivers: /اودية|أودية|stream/i, water: /ابار|آبار|well/i, places: /تجمّعات|التجمعات|communit/i,
    industrial: /صناعي|industrial/i, government: /مرافق|facilit/i, hospitals: /مرافق|facilit/i, clinics: /مرافق|facilit/i,
};
function enforceLibrary(plan, raw, cat, review) {
    const allowOSM = false;   // OpenStreetMap ملغى في الخرائط الثابتة — المكتبةُ وبياناتُ المستخدم فقط
    const bySlug = new Map(cat.map((l) => [l.slug, l]));
    const out = [];
    for (const l of plan.layers || []) {
        if (l.dataset) { out.push(l); continue; }
        if (l.pn) {
            if (govs.isDuplicate(l.pn)) l.pn = govs.GOV_SLUG;
            if (bySlug.has(l.pn)) { out.push(l); continue; }
            const base = l.pn.replace(/_in\d+$/, '');
            const alt = cat.find((c) => c.slug.replace(/_in\d+$/, '') === base);
            if (alt) { out.push({ ...l, pn: alt.slug }); review.fixes.push(`استُبدلت «${l.name || l.pn}» بنسختها الصحيحة من المكتبة`); continue; }
            review.missing.push(l.name || l.pn); review.fixes.push(`حُذفت طبقةٌ غير موجودة في المكتبة: ${l.name || l.pn}`); continue;
        }
        if ((l.preset || l.osm) && allowOSM) { out.push(l); continue; }
        const fam = l.preset && SM_FAMILY[l.preset];
        const hit = fam && cat.find((c) => fam.test(c.name) || fam.test(c.slug));
        const label = l.name || l.preset || 'طبقة OSM';
        if (hit) {
            out.push({ pn: hit.slug, name: l.name || hit.name, color: l.color, label: l.label, kind: /Point/i.test(hit.geometry) ? 'point' : /Line/i.test(hit.geometry) ? 'line' : 'polygon' });
            review.fixes.push(`«${label}» من المكتبة بدل OpenStreetMap`);
        } else {
            review.missing.push(label); review.fixes.push(`حُذفت «${label}»: ليست في مكتبة PalNovaa لهذه المنطقة`);
        }
    }
    const seen = new Set();
    plan.layers = out.filter((l) => { const k = l.pn || l.dataset || l.preset || JSON.stringify(l.osm || ''); if (seen.has(k)) return false; seen.add(k); return true; });
    return plan;
}
function parseJSONLoose(txt) {
    const t = String(txt || '').replace(/^```[a-z]*\s*|\s*```$/gi, '').trim();
    try { return JSON.parse(t); } catch { /* */ }
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* */ } }
    return null;
}
// POST /api/engine/staticmap/plan  { prompt, datasets:[{slug,name,kind,meta}] } → { ok, plan }
router.post('/staticmap/plan', optionalAuth, async (req, res) => {
    try {
        const raw0 = (req.body?.prompt || '').toString().trim().slice(0, 2000);
        if (!raw0) return res.json({ ok: false, reason: 'empty' });
        const decs = cleanDecisions(req.body?.decisions);
        const raw = decs ? `${raw0}\n${decs.map((x) => x.a).join('\n')}` : raw0;   // للحرّاس: الطلبُ + الأجوبة
        const KEY = USE_OAI ? (OAI_KEY || SERVER_KEY) : keyForTask('plan');
        if (!KEY) return res.json({ ok: false, reason: 'missing_key' });
        const ds = Array.isArray(req.body?.datasets) ? req.body.datasets.slice(0, 8) : [];
        const dsTxt = ds.length ? '\n\nبياناتُ المستخدم المرفقة:\n' + ds.map((d) => `- slug=${String(d.slug).slice(0, 40)} · الاسم: ${String(d.name || '').slice(0, 80)} · النوع: ${String(d.kind || '')}` +
            (d.meta ? ` · الهندسة: ${(d.meta.geometryTypes || []).join('/')} · الحقول: ${(d.meta.propertyKeys || []).slice(0, 25).join(', ')} · العدد: ${d.meta.featureCount || '?'}` : '')).join('\n') : '';
        const DATA_API = require('../dataengine/library').DATA_API;
        const review = { reviewer: null, issues: [], fixes: [], missing: [], town: null, catalog: 0 };
        // ١) البلدةُ والمكتبةُ أوّلاً: الكتالوجُ الكامل مفلتراً لنسخ هذه البلدة (لا أعلى 8 نتائج بحثٍ تقريبيّ)
        let pn = null;
        const [resolved, rows] = await Promise.all([
            (async () => { try {
                const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 4000);
                const r = await fetch(`${DATA_API}/data/resolve?max=8&text=${encodeURIComponent(raw.slice(0, 1000))}`, { signal: ac.signal });
                clearTimeout(t); if (r.ok) { const j = await r.json(); if (j && j.ok) return j; }
            } catch { /* */ } return null; })(),
            pnCatalog(DATA_API).catch(() => []),
        ]);
        pn = resolved;
        let town = await findTownFromText(raw, pn, DATA_API).catch(() => null);
        let cat = catalogFor(rows, town?.id);
        const libTxt = `\n\nمكتبة PalNovaa${town ? ` — المنطقة: «${town.name}» (حدودها الرسميّة تُرسم تلقائيّاً)` : ''} — الطبقات المتاحة (المصدر الوحيد):\n${catalogText(cat) || '(لا شيء)'}`;
        const userMsg = `طلب المستخدم:\n${raw0}${decisionsBlock(decs)}${dsTxt}${libTxt}`;

        // ٢) المخطِّط
        const out = await quickComplete(KEY, STATIC_MAP_SYS, userMsg, 2000);
        let plan = parseJSONLoose(out);
        if (!plan || typeof plan !== 'object') return res.json({ ok: false, reason: 'bad_plan' });
        plan.layers = Array.isArray(plan.layers) ? plan.layers.filter((l) => l && typeof l === 'object').slice(0, 12) : [];

        // ٣) المراجِع الكارتوغرافيّ — Claude إن توفّر (نموذجٌ مختلف يرى ما فات المخطِّط)، وإلّا مفتاحٌ آخر
        try {
            const RK = USE_OAI ? KEY : (CLAUDE_POOL.length ? nextKey('think') : (nextKey('plan', [KEY]) || KEY));
            const rv = parseJSONLoose(await quickComplete(RK, STATIC_REVIEW_SYS,
                `${userMsg}\n\nالمخطّط المطلوب مراجعته:\n${JSON.stringify(plan)}`, 2400));
            if (rv && rv.plan && typeof rv.plan === 'object' && Array.isArray(rv.plan.layers)) {
                plan = { ...plan, ...rv.plan, layers: rv.plan.layers.filter((l) => l && typeof l === 'object').slice(0, 12) };
                review.issues = (Array.isArray(rv.issues) ? rv.issues : []).map((x) => String(x).slice(0, 200)).slice(0, 10);
                review.reviewer = MODEL_NAME;
            }
        } catch { /* المراجعةُ تحسينٌ لا شرط */ }

        // ٤) الحرّاسُ الحتميّون: ما لم يُطلب لا يظهر، والمكتبةُ وحدها مصدرٌ
        guardStaticPlan(plan, raw, pn);
        plan.__raw = raw;
        await refineStaticTown(plan, town ? { place: town } : pn, DATA_API);
        delete plan.__raw;
        if (plan.pnArea && (!town || String(plan.pnArea.id) !== town.id)) { town = { id: String(plan.pnArea.id), name: plan.pnArea.name }; cat = catalogFor(rows, town.id); }
        if (town && plan.pnArea) plan.pnArea.name = town.name;
        if (rows.length) enforceLibrary(plan, raw, cat, review);
        /* «التجمّعات في محافظة X» تعني حدودَ البلدات والقرى نفسها (مضلّعات بأسمائها) لا نقاطاً مبعثرة —
           حتميٌّ بعد الذكاء لأنّ المراجِع قد يفضّل طبقة «التجمّعات» النقطيّة لتشابه الاسم. */
        const wantsTowns = /تجمّع|تجمع|بلدات|قرى|القرى|الهيئات المحل|localit|communit|village|towns/i.test(raw);
        const wantsPoints = /مواقع|نقاط|نقطي|points?\b|locations?/i.test(raw);
        const B = cat.find((c) => /^boundaries/i.test(c.slug));
        if (wantsTowns && B && town?.level === 'governorate') {
            const before = plan.layers.length;
            if (!wantsPoints) plan.layers = plan.layers.filter((l) => !/^communities/i.test(l.pn || ''));
            if (!plan.layers.some((l) => l.pn === B.slug)) {
                plan.layers.unshift({ pn: B.slug, name: 'حدود البلدات والقرى', kind: 'polygon', color: '#f1e4d3', stroke: '#8d6e63', opacity: 0.55, width: 0.6, label: true, labelField: 'CommunityName_Arabic' });
                review.fixes.push(before > plan.layers.length - 1 && !wantsPoints ? 'التجمّعات تُعرض بحدود البلدات والقرى (مضلّعات بأسمائها) بدل النقاط' : 'أُضيفت حدود البلدات والقرى (مضلّعات بأسمائها)');
            }
        }
        for (const m of Array.isArray(plan.missing) ? plan.missing : []) if (m && !review.missing.includes(String(m))) review.missing.push(String(m).slice(0, 80));
        delete plan.missing;
        review.town = town ? town.name : null;
        review.catalog = cat.length;
        review.layers = plan.layers.map((l) => ({ name: l.name || l.pn || l.dataset || l.preset, source: l.pn ? 'library' : l.dataset ? 'user' : 'osm' }));
        return res.json({ ok: true, plan, review });
    } catch (err) {
        return res.json({ ok: false, reason: identity.friendly(err.message) });
    }
});

/* ---------- وكيلُ الخرائط: يعمل داخل الاستوديو (يقرّر فقط؛ الحسابُ والرسمُ في المتصفّح) ---------- */
const mapAgent = require('../engine-mapagent');
const mapAgentHits = new Map();   // ident ← أوقاتُ آخر ساعة
function mapAgentOk(ident, cap = 90) {
    const now = Date.now(), L = (mapAgentHits.get(ident) || []).filter((t) => now - t < 3600e3);
    if (L.length >= cap) return false;
    L.push(now); mapAgentHits.set(ident, L);
    if (mapAgentHits.size > 5000) mapAgentHits.clear();
    return true;
}
// POST /api/engine/staticmap/agent { message, state, history, results, seen } → { ok, say, ops, done, suggest }
router.post('/staticmap/agent', optionalAuth, async (req, res) => {
    try {
        const b = req.body || {}, message = clip(b.message, 1500);
        if (!message) return res.json({ ok: false, reason: 'empty' });
        if (!mapAgentOk(identOf(req))) return res.status(429).json({ ok: false, reason: 'طلباتٌ كثيرة خلال ساعة — جرّب بعد قليل' });
        const KEY = USE_OAI ? (OAI_KEY || SERVER_KEY) : keyForTask('plan');
        if (!KEY) return res.json({ ok: false, reason: 'missing_key' });
        const DATA_API = require('../dataengine/library').DATA_API;
        const rows = (await pnCatalog(DATA_API).catch(() => [])).filter((l) => !l.live && !/_oms|_osm|open\s*(street\s*map|map\s*street)/i.test(`${l.slug} ${l.name_ar || ''} ${l.name_en || ''}`));   // المخزَّنُ عندنا فقط، وبلا OSM
        const state = b.state && typeof b.state === 'object' ? b.state : {};
        const user = mapAgent.userMsg({ message, state, history: Array.isArray(b.history) ? b.history : [], results: Array.isArray(b.results) ? b.results : [], seen: Array.isArray(b.seen) ? b.seen : [], catalog: catalogText(catalogFor(rows, state.area?.id)) });
        let out = null;
        for (const k of [KEY, USE_OAI ? '' : nextKey('plan', [KEY])].filter(Boolean)) {
            try { out = parseJSONLoose(await quickComplete(k, mapAgent.SYS, user, 2900)); if (out) break; } catch (e) { console.warn('engine: mapagent', String(e.message || e).slice(0, 160)); }
        }
        if (!out || typeof out !== 'object') return res.json({ ok: false, reason: 'لم أفهم الطلب — أعد صياغته' });
        return res.json({ ok: true, ...mapAgent.clean(out) });
    } catch (err) { return res.json({ ok: false, reason: identity.friendly(err.message) }); }
});
// POST /api/engine/staticmap/see { shot(jpeg base64), prompt } → { ok, issues } — نظرةُ الوكيل إلى ورقته
router.post('/staticmap/see', optionalAuth, async (req, res) => {
    try {
        const shot = String(req.body?.shot || '');
        if (!/^[A-Za-z0-9+/=]{2000,1400000}$/.test(shot) || !mapAgentOk('see:' + identOf(req), 40)) return res.json({ ok: true, issues: [] });
        const issues = await eye.judge({ shot, prompt: clip(req.body?.prompt, 600), route: routeFor('look'), postJSON, spend: router_.spend, system: mapAgent.LOOK });
        return res.json({ ok: true, issues: issues.slice(0, 3) });
    } catch { return res.json({ ok: true, issues: [] }); }
});

/* ============================ التوليد (بثّ حيّ) ============================ */
// POST /api/engine/generate-stream  (SSE) — نفس مدخلات /generate
/* ============================ قلبُ البناء (مشترك) ============================
   خطُّ الإنتاج كاملاً — يُستدعى من البثّ المباشر (Vercel) ومن عامل الخلفيّة (data.palnovaa.com)
   بنفس المنطق والجودة. يرسل الأحداث عبر send() فقط، ولا يعرف كيف تُوصَل للمستخدم.
   ctx: { ident, metered, acct, reqIdent? } */
/* كلُّ بناءٍ في عدّادٍ مستقلّ: كلفتُه الفعليّة بسعر كلّ نموذجٍ استُعمل */
function runBuildPipeline(b, ctx, send) { return router_.meter(() => runBuildInner(b, ctx, (ev) => send(identity.event(ev)))); }
async function runBuildInner(b, ctx, send) {
    const tStart = Date.now();
    const vault = geoContract.splitGeoData(b); b = vault.b;   // البياناتُ المخبوزة لا تمرّ بالنموذج
    let prompt = (b.prompt || '').toString().trim().slice(0, 4000);
    const decTxt = decisionsBlock(b.decisions);
    if (prompt && decTxt) prompt += decTxt;
    if (prompt === acceptGate.PROBE_PROMPT) prompt = acceptGate.probeText(b.probe) || prompt;
    const currentHtml = typeof b.currentHtml === 'string' ? b.currentHtml.slice(0, 160000) : '';
    let KEY = USE_OAI ? (OAI_KEY || SERVER_KEY) : keyForTask('code');
    const KEY_FAST = USE_OAI ? (OAI_KEY || SERVER_KEY) : (OPENAI_KEY || keyForTask('plan'));
    if (!prompt) { send({ type: 'error', reason: 'empty prompt' }); return; }
    if (!KEY) { send({ type: 'error', reason: 'missing_key' }); return; }
    const { ident, metered, acct } = ctx;
    const isPro = !metered || isProAcct(acct);   // الأدمن/المفتاح الخاصّ يُعامَل كـPro
    const dv = divisions.of(b);                   // قسمٌ غير مكانيّ (من الطلب أو من التطبيق نفسه)
    const userPrompt = prompt;                    // نصُّ المستخدم قبل الحقن — للمراجِع
    const mBase = r2Base || String(b.mediaBase || '');   // خادمُ البناء بلا R2: العنوانُ يصله من /jobs
    const media = siteMedia.valid(b.media, mBase);   // صورُ الواجهة: المحرّكُ يختار / صورُ المستخدم / بلا صور
    const brand = brandKit.validBrand(siteMedia.withLogo(b.brand, media));   // هويّةٌ مستوردة من موقع (اختياريّة) + شعارُه
    if (brand) prompt += '\n\n' + brandKit.brandBlock(brand, { editing: !!currentHtml || !!(b.files && Object.keys(b.files || {}).length) });
    prompt += siteMedia.block(media);
    /* عقدُ التصميم حتميٌّ ورخيص ⇒ يُحسَب مرّةً هنا. التصميمُ المرجعيّ المرفق يُلغيه. */
    const early = !currentHtml && !validDesign(b.design) ? (() => {
        try { return designIQ.contract({ prompt: userPrompt, decisions: b.decisions, brand, division: dv ? dv.id : null, product: b.product, geo: !dv }); }
        catch (e) { console.warn('engine: design-iq', String(e.message || e).slice(0, 160)); }
        try { const c = designSys.designContract({ prompt: userPrompt, decisions: b.decisions, brand }); return dv ? divisions.contract(c) : c; } catch { return null; }
    })() : null;
    /* التعديل: هويّةُ التصميم المحفوظة داخل التطبيق (#pn-design) تحكم كلَّ صفحةٍ ومكوّنٍ جديد */
    const savedDesign = currentHtml || (b.files && typeof b.files['index.html'] === 'string') ? designIQ.read(currentHtml || b.files['index.html']) : null;
    if (savedDesign && !/^التطبيق يُصدر خطأ JavaScript/.test(prompt) && !b.probe) prompt += designIQ.editBlock(savedDesign);
    /* «التعديل المباشر» (بلا AI) يكتب كتلةً واحدة #pn-edits — تعديلاتُ المستخدم اليدويّة تبقى بعد أيّ تعديلٍ بالذكاء */
    if (/id=["']pn-edits["']/.test(String(currentHtml || (b.files && b.files['index.html']) || ''))) prompt += '\n\nفي المستند كتلة <style id="pn-edits"> هي تعديلاتُ المستخدم المباشرة على عناصر بعينها: أبقِها كما هي وفي مكانها، ولا تنقل قواعدها إلى غيرها. إن طلب المستخدمُ صراحةً تغييرَ ما تضبطه، فعدّل القيمة داخلها أو احذف القاعدةَ المعنيّة وحدها.';
    const designSpec = (early && early.spec) || (savedDesign ? designIQ.expand(savedDesign, currentHtml || b.files['index.html']) : null);
    /* ④ التعديلُ والإصلاحُ الذاتيّ ← Claude: مُخرجاتُهما فروقاتٌ قصيرة والدقّةُ فيها كلّ شيء،
       والكودُ الحاليّ مُخزّنٌ مؤقّتاً عنده فالكلفةُ معقولة. للـPro دائماً، ولإصلاح الأخطاء للجميع.
       إن ازدحم Claude، حلقةُ التبديل أدناه تعود لمفاتيح الكود تلقائيّاً. */
    const isHeal = /^التطبيق يُصدر خطأ JavaScript/.test(prompt);
    let editor = 'code';
    const isEditReq = !!currentHtml || !!(b.files && Object.keys(b.files).length);
    router_.setCap(isEditReq);
    const eco = isEditReq ? await router_.isEco(pool, b.slug).catch(() => false) : false;
    try {
        const dsSlugs = Array.isArray(b.datasets) ? b.datasets.slice(0, 8).filter((s) => typeof s === 'string') : [];
        if (dsSlugs.length) {
            try {
                const r = await pool.query(`SELECT slug, name, kind, content, feature_count, meta, url FROM engine_datasets WHERE slug = ANY($1)`, [dsSlugs]);
                if (r.rows.length) {
                    const origin = (typeof b.origin === 'string' && /^https?:\/\//.test(b.origin)) ? b.origin.replace(/\/+$/, '') : 'https://palnovaa.com';
                    prompt += dv ? divisions.dataText(r.rows, (x) => `${origin}/api/engine/datasets/${x.slug}/data`) : buildDatasetInjection(r.rows, origin);
                }
            } catch { /* */ }
        }

        /* مكتبة البيانات المركزيّة: نسأل أيُّ طبقاتٍ تناسب الطلب وأيُّ منطقةٍ
           ذُكرت، ونحقن وصفَها وروابطَ جلبها — لا بياناتها. فالتوكِنز تبقى ثابتةً
           مهما كبرت الطبقة، ويخرج التطبيق ببياناتٍ حقيقيّةٍ بلا رفعٍ من المستخدم.
           اختياريّةٌ بالكامل: أيُّ فشلٍ يُتجاهَل ولا يُعطّل البناء. */
        /* تُستعلَم في التعديل أيضاً، لا في البناء الجديد وحده: طلبٌ مثل
           «أضِف حدود البيرة» يأتي على مشروعٍ قائم، وبلا هذا السياق لا يعرف
           النموذج أنّ طبقة الحدود موجودةٌ أصلاً فيرتجل شكلاً تقريبيّاً.
           والكلفة صفرٌ حين لا تطابُق — resolveLibrary تُعيد null فلا يُحقَن شيء. */
        let geoC = null, geoExt = null;
        if (dv) prompt += divisions.brief(dv);
        const editGeo = currentHtml || (b.files && Object.keys(b.files).length) ? (product.manifestOf(b) || {}).geo || null : null;
        if (!dv) {
            /* خطّةُ الوكيل (فهمٌ بالمعنى قبل الجلب) أدقّ من المطابقة اللفظيّة — والمطابقةُ احتياطٌ حين لا خطّة */
            const ap = cleanAgentPlan(b.agentPlan);
            let lib = ap ? await libraryFromPlan(ap, b.decisions, prompt).catch(() => null) : null;
            /* تعديلٌ على خريطةٍ لها عقد: ما فهمه الوكيل من طبقاتٍ جديدة يُفحص داخل نطاقها ويدخل العقد */
            if (lib && editGeo) {
                geoExt = await geoContract.extend(editGeo, lib, userPrompt).catch((e) => { console.warn('engine: geo-ext', e.message); return null; });
                if (geoExt) { prompt += geoExt.text; send({ type: 'library', place: editGeo.place ? editGeo.place.name : null, layers: geoExt.add.map((l) => ({ slug: l.id, name: l.name, count: l.count })) }); }
                lib = null;
            }
            if (lib) prompt += precisionBlock(lib);
            else if (editGeo) { /* العقدُ قائم: لا حقنَ روابطَ تخالفه */ }
            /* موقعُ خدماتٍ بلا ذكرٍ لبياناتٍ مكانيّة: المطابقةُ اللفظيّة تُقحم طبقاتٍ لا صلة لها
               («كهرباء» ⇒ محطّات تحويل) — فلا تُستعمل إلّا إن طلب خريطةَ بياناتٍ صراحةً */
            else if (!(b.expanded === true && (b.product === true || product.hasManifest(b) || (!currentHtml && b.product !== false && product.isProduct(userPrompt)))) || /طبق[ةهات]|حدود|قطع الأراضي|أحواض|مستوطن|محافظات|بيانات مكاني|GIS|layer/i.test(userPrompt)) lib = await resolveLibrary(prompt);
            /* العقدُ المكانيّ (بناءٌ جديد): الطبقاتُ تُجلب وتُفحص داخل النطاق الآن، وترسمها pn-geo حتميّاً */
            if (lib && !currentHtml && !(b.files && Object.keys(b.files).length)) {
                const cat = lib.catalog || catalogFor(await pnCatalog(require('../dataengine/library').DATA_API).catch(() => []), lib.place && lib.place.id);
                geoC = await geoContract.build(lib, { prompt: userPrompt, catalog: cat }).catch((e) => { console.warn('engine: geo', e.message); return null; });
            }
            if (lib) {
                prompt += geoC ? geoC.text : buildLibraryInjection(lib);
                if (geoC) lib = { ...lib, layers: geoC.layers.map((l) => ({ slug: l.id, name: l.name, count: l.count })) };
                send({ type: 'library', place: lib.place ? lib.place.name : null,
                    layers: (lib.layers || []).map((l) => ({ slug: l.slug, name: l.name, count: l.count })) });
            }
        }
        /* ذاكرةُ المشروع: ما بدأ به صاحبُه وآخرُ ما طلبه — فلا ينقض تعديلٌ قراراً سابقاً. لمالك المشروع وحده. */
        const uid = /^u:(.+)$/.exec(String(ident || ''));
        if (isEditReq && !isHeal && !b.probe && uid && b.slug) {
            try {
                const r = await pool.query('SELECT thread FROM engine_projects WHERE slug = $1 AND owner_id::text = $2', [String(b.slug).slice(0, 40), uid[1]]);
                const said = (Array.isArray(r.rows[0] && r.rows[0].thread) ? r.rows[0].thread : []).filter((m) => m && m.role === 'user' && typeof m.text === 'string' && m.text.trim() && m.text.trim() !== userPrompt).map((m) => clip(m.text, 220));
                if (said.length) prompt += '\n\n[ذاكرةُ المشروع — سياقٌ لئلّا تنقض قراراً سابقاً؛ نفّذ الطلبَ أعلاه وحده:]\n• الفكرة: ' + said[0] + said.slice(1).slice(-4).map((x) => '\n• طُلب سابقاً: ' + x.slice(0, 120)).join('');
            } catch { /* */ }
        }
        let usedGeoportal = false;
        if (KIT_ON && isGeoportal(prompt)) { prompt += '\n\n' + GEO_LINES.join('\n'); usedGeoportal = true; send({ type: 'template', name: 'geoportal' }); }

        // ـــ خطّ الإنتاج ـــ المخطّط والتصميم للبناء الجديد فقط؛ التعديل يتخطّاهما توفيراً للتوكِنز.
        // وهما مستقلّان ⇒ ننفّذهما بالتوازي فنكلّف أطولَهما لا مجموعَهما. والمخطّط
        // للطلبات المعقّدة وحدها، فلا يدفع الطلبُ البسيط ثمنَ نداءٍ لا يحتاجه.
        const fresh = !currentHtml;
        let brief = null, planText = null, bp = null;
        const complex = isComplexPrompt(dv ? userPrompt : prompt);
        const refDesign = validDesign(b.design);
        let contract = null;
        if (fresh) {
            send({ type: 'stage', id: 'plan' });
            /* نظامُ التصميم حتميٌّ (engine-design): اتّجاهٌ فنّيّ + رموزٌ بتباينٍ مضمون + خطوطٌ وحركة —
               بلا نداء نموذج. التصميمُ المرجعيّ المرفق (صورة/SVG) هو الموجز حينها فلا عقد. */
            if (!refDesign) contract = early;
            /* منتجٌ كامل (صفحات/حسابات/إدارة): الوصفُ يحلّ محلّ المخطّط الموجز */
            const wantProduct = b.expanded === true && (b.product === true || (b.product !== false && product.isProduct(userPrompt)));
            const mm = media && media.mode, sitey = wantProduct || (mm && dv && ['web', 'education'].includes(b.division));
            const wantPics = sitey && !refDesign && mm !== 'none' && (mm !== 'own' || (media.fill && media.images.length < 6));
            const [plan, d, bpr, pics] = await Promise.all([
                complex && !wantProduct ? silentPlan(KEY_FAST, prompt, dv && divisions.planner(dv)) : Promise.resolve(null),
                contract ? Promise.resolve(null) : designBrief(KEY_FAST, prompt),
                wantProduct ? product.blueprint(async (sys, usr) => {
                    const sr = isPro && !eco ? routeFor('spec') : null;
                    if (sr) { try { const o = await quickComplete(sr, sys, usr, 7000); if (o && o.trim()) return o; } catch (e) { const c = router_.classify(e); if (c) markKeyBusy(sr, c.ms); } }
                    return quickComplete(keyForTask('code') || KEY_FAST, sys, usr, 7000);
                }, dv ? userPrompt + divisions.hint(dv) : userPrompt, geoC && geoC.text.split('[قواعد الخريطة')[0], b.decisions).catch((e) => { console.warn('engine: blueprint', e.message); return null; }) : Promise.resolve(null),
                wantPics ? assets.find(userPrompt, (sys, usr) => quickComplete(KEY_FAST, sys, usr, 200)).catch(() => null) : Promise.resolve(null),
            ]);
            bp = bpr;
            if (bp && dv) bp.navigation = false;
            if (pics && (bp || mm)) { prompt += assets.textOf(pics); send({ type: 'think', text: `صورٌ مرخّصة تناسب الموضوع: ${pics.length}` }); }
            if (wantProduct && !bp) await insight.record({ kind: 'gate', ok: false, ident, model: MODEL_NAME, expanded: true, message: 'لا وصفَ تطبيق (blueprint null)' }).catch(() => {});
            if (bp && geoC) bp.manifest.geo = geoContract.cleanGeo(geoC.geo);
            if (bp) { prompt += product.promptOf(bp); send({ type: 'think', text: `الموقع: ${bp.manifest.pages.map((p) => p.title).join(' · ')}\nالإدارة: ${bp.manifest.collections.map((c) => c.label).join(' · ')}` }); }
            brief = contract ? contract.summary : d; planText = plan;
            if (plan) { prompt += '\n\n[مخطّطٌ تنفيذيّ التزِم به عند البناء:]\n' + plan; send({ type: 'think', text: plan }); }
        }
        send({ type: 'stage', id: 'skills' });
        const design = refDesign;
        const productOn = !!bp || (!fresh && product.hasManifest(b));
        const curMan = fresh ? null : product.manifestOf(b);
        // الوصفُ الذي سيُضمَّن: الموقعُ الكامل، أو العقدُ المكانيّ وحده لأداة خريطة
        const newMan = bp ? bp.manifest : geoC ? appKit.cleanManifest({ accounts: false, signup: false, pages: [], geo: geoC.geo }) : null;
        // مكتبةُ المنتج تغطّي الحسابات والصفحات — مهارتاها القديمتان تتعارضان معها
        const skillIds = detectSkills(productOn || geoC || dv ? userPrompt : prompt).filter((s) => (!productOn || !['auth', 'multipage', 'serverFunctions'].includes(s)) && (!geoC || !['mapsAdvanced', 'exportPrint'].includes(s)) && (!dv || !divisions.GEO_SKILLS.has(s)));
        const skillsCtx = buildSkillsContext(skillIds) + (productOn ? product.RULES : '') + (curMan && curMan.geo ? geoContract.RULES + '\nطبقاتُ هذا التطبيق: ' + curMan.geo.layers.map((l) => `${l.id} (${l.name})`).join('، ') + '. لإضافة طبقةٍ من المكتبة: g.addLayer({id,name,url,color}).' : '');
        send({ type: 'skills', ids: skillIds });
        if (fresh) {
            send({ type: 'stage', id: 'design' });   // أُنجز بالتوازي أعلاه — يُعرَض هنا بترتيبه
            if (contract) { prompt += contract.text; send({ type: 'think', text: 'نظام التصميم: ' + contract.summary }); if (contract.spec) send({ type: 'design', spec: contract.spec, summary: contract.summary }); }
            else if (brief) { prompt += '\n\n[موجزُ التصميم — التزِم به حرفيّاً:]\n' + brief; send({ type: 'think', text: brief }); }
        }
        const expanded = b.expanded === true;
        const editingExpanded = expanded && b.files && typeof b.files === 'object' && !Array.isArray(b.files) && Object.keys(b.files).length > 0;
        const curHtml = expanded ? '' : currentHtml;   // الوضع الموسّع يُولّد مجموعة ملفّات، لا فروقات ملفٍّ واحد
        const cur = editingExpanded ? { files: b.files } : curHtml;   // الكود الحاليّ بادئةٌ ثابتة (codeContext) لا داخل نصّ الطلب
        if (expanded && !editingExpanded) prompt += MULTIFILE_HINT;
        if (comps.wants(userPrompt) && !isHeal && !b.probe) prompt += comps.TEXT;
        const t0 = Date.now();
        send({ type: 'stage', id: 'code' });
        // تبديلٌ تلقائيّ للمفتاح عند الازدحام — فقط قبل أن يبدأ البثّ (لا نكرّر نصّاً وصل المستخدم)
        let text, usage;
        /* الراوتر: المهمّةُ وصعوبتُها تختاران النموذج. البناءُ المباشر على Vercel (300ث) لا يحتمل الأبطأ */
        const diff = router_.difficulty({ prompt: userPrompt, isEdit: isEditReq, isHeal: isHeal || !!b.probe, files: b.files ? Object.keys(b.files).length : 0, refDesign: !!design, datasets: dsSlugs.length, product: !!bp, layers: geoC ? geoC.layers.length : 0 });
        const task = isHeal || b.probe ? 'heal' : isEditReq ? 'edit' : 'code';
        const ropts = { hard: diff.hard, pro: isPro && !(ctx.reqStart && task === 'code'), eco };
        const tried = [];
        KEY = routeFor(task, ropts) || KEY;
        editor = KEY.id || 'code';
        /* السياق: التعديلُ الصغير يرى ما يخصّه من الكود لا التطبيقَ كلَّه */
        const view = isEditReq && task !== 'code' && !diff.hard && !design && !geoExt && !brand && !b.probe && !dsSlugs.length ? ctxEngine.focus(cur, userPrompt) : null;
        let got = '', resume = '';
        for (;;) {
            try {
                ({ text, usage } = await streamModel(KEY, prompt, view || cur, (t) => { got += t; send({ type: 'delta', text: t }); }, skillsCtx, design, (t) => send({ type: 'think', text: t }), resume));
                break;
            } catch (e) {
                const why = router_.classify(e);
                tried.push(KEY.id ? router_.idOf(KEY) : KEY);
                const usedKeys = tried.map((x) => String(x).split('|')[0]);
                if (why && why.ms) markKeyBusy(KEY, why.ms);
                const nk = !USE_OAI && (why || got.length > 2000) && tried.length < 6 ? routeFor(task, ropts, tried) || nextKey('code', usedKeys) : '';
                if (!nk) throw e;
                console.warn('engine: route', (KEY.id || 'key'), why ? why.kind : 'cut', '→', nk.id || 'key');
                KEY = nk;
                resume = got.length > 2000 ? got : '';   // كُتب كثير ⇒ نُكمل لا نُعيد
            }
        }
        const elapsed = Date.now() - t0;
        if (looksLooped(text)) {
            await insight.record({ kind: 'build', ok: false, ident, model: MODEL_NAME, slug: b.slug,
                expanded, isEdit: !!curHtml || editingExpanded, geoportal: usedGeoportal, streamed: true,
                elapsedMs: elapsed, tokIn: usage?.input, tokOut: usage?.output,
                message: 'حلقةُ تكرارٍ في مخرَج الموديل (looped output)' });
            send({ type: 'error', reason: 'تعثّر المحرّك أثناء كتابة التطبيق. لم يُخصم من رصيدك — أعد المحاولة.' }); return;
        }
        const applyText = (t) => (expanded
          ? (editingExpanded ? (applyMultiFileEdits(t, b.files, prompt) || parseMultiFile(t, prompt)) : parseMultiFile(t, prompt))
          : (curHtml ? applyEdits(t, curHtml, prompt) : parseGenerated(t, prompt)));
        let out = applyText(text);
        /* تصعيدٌ ذكيّ: تعديلٌ لم يُطابق الكودَ أو احتاج ما أُخفي ⇒ محاولةٌ واحدة بنموذجٍ أقوى وكودٍ كامل.
           ومن رأى مقتطفاتٍ لا يحقّ له إخراجُ ملفٍّ كامل: كان سيحذف ما لم يره. */
        const editing = !!curHtml || editingExpanded;
        const noop = (o) => !o || !o.html || (o.mode === 'diff' && !o.applied) || o.mode === 'files-noop';
        const blind = !!view && (ctxEngine.needFull(text) || (editingExpanded
            ? !splitFileSections(text).length || splitFileSections(text).some((s) => b.files[s.path] != null && !parseSearchReplace(s.body).length)
            : out.mode === 'full'));
        let escalated = '';
        if (editing && !geoExt && (blind || noop(out))) {
            escalated = blind ? 'full' : 'noop';
            send({ type: 'think', text: 'أقرأ التطبيق كاملاً لتنفيذ التعديل بدقّة' });
            let better = null;
            const up = routeFor('escalate', { eco }, tried) || KEY;
            try {
                const r = await streamModel(up, prompt, cur, () => {}, skillsCtx, design, () => {});
                for (const k of Object.keys(r.usage || {})) usage[k] = (usage[k] || 0) + r.usage[k];
                const o = applyText(r.text);
                if (!noop(o)) { better = o; text = r.text; KEY = up; }
            } catch (e) { console.warn('engine: escalate', e.message); const c = router_.classify(e); if (c && c.ms) markKeyBusy(up, c.ms); }
            if (better) out = better;
            else if (blind) { const none = '<<<<<<< SEARCH\n⟦لا شيء⟧\n=======\n\n>>>>>>> REPLACE'; out = applyText(editingExpanded ? '===FILE: index.html===\n' + none : none); }
        }
        syncExpanded(out, b.files, editingExpanded);
        /* تثبيتُ الوصف والتنظيف — يُعاد بعد كلّ جولة إصلاح */
        const settle = (o) => {
            if (!o || !o.html) return o;
            let man = newMan || appKit.extractManifest((o.files && o.files['index.html']) || o.html);
            const grow = !newMan && man && man.geo && geoExt && geoExt.add.length;
            if (grow) { man = geoContract.merge(man, geoExt.add); if (o.mode === 'files-noop') { o.mode = 'files-diff'; o.applied = 1; } else if (o.mode === 'diff' && !o.applied) o.applied = 1; }
            if (newMan || grow || (man && editingExpanded)) {
                const em = newMan || (grow ? man : null);
                o.html = appKit.embedManifest(o.html, em);
                if (o.files && o.files['index.html']) o.files['index.html'] = appKit.embedManifest(o.files['index.html'], em);
            }
            if (man) {
                o.html = appKit.scrubFakes(o.html, man);
                for (const f of Object.keys(o.files || {})) if (/\.(html|js)$/i.test(f) && typeof o.files[f] === 'string') o.files[f] = appKit.scrubFakes(o.files[f], man);
            }
            return divisions.markOut(o, dv);
        };
        settle(out);
        /* ②½ بوّابةُ القبول: الكودُ يُفحص ضدّ عقده (صفحات، موجِّه، خريطة، نطاق، بيانات مخترعة)، والمخالفُ
           يُصلَح بجولةٍ مركّزة (≤2). لا تُقبل جولةٌ لم تُنقص المخالفات، فلا تُفسد تطبيقاً سليماً. */
        const gateMan = out.html ? newMan || appKit.extractManifest((out.files && out.files['index.html']) || out.html) : null;
        if (out.html && media && media.images.length) {
            out.html = siteMedia.fixUrls(out.html, media, mBase);
            for (const f of Object.keys(out.files || {})) if (typeof out.files[f] === 'string') out.files[f] = siteMedia.fixUrls(out.files[f], media, mBase);
        }
        /* المخالفاتُ التصميميّة المؤكّدة (≤3) تدخل البوّابة في البناء الجديد فقط — والجولةُ لا تُقبل إلّا إن حسّنت */
        const designGate = (files) => (fresh && early && early.spec ? designIQ.gateIssues(designIQ.audit(files, early.spec)) : []);
        const inspect = (files) => [...acceptGate.inspect(files, gateMan), ...siteMedia.missing(files, media), ...designGate(files)];
        if (out.html && (gateMan || (media && media.images.length) || (fresh && early && early.spec)) && !(out.mode === 'files-noop')) {
            const filesOf = (o) => (o.files && typeof o.files === 'object' ? o.files : { 'index.html': o.html });
            const limit = (ctx.reqStart || tStart) + (ctx.reqStart ? 300000 : 720000);
            let bad = inspect(filesOf(out)); const first = bad.map((x) => x.code);
            for (let round = 0; bad.length && round < 2 && Date.now() < limit - 110000 && router_.allow(0.85); round++) {
                send({ type: 'think', text: `فحص القبول: ${bad.length} ملاحظة — أصلحها قبل التسليم` });
                try {
                    const base = filesOf(out), multi = !!out.files;
                    const r = await streamModel(routeFor(round ? 'escalate' : 'heal', { eco }) || KEY, acceptGate.fixPrompt(bad) + (geoC ? geoC.text : ''), multi ? { files: base } : out.html, () => {}, skillsCtx, null, () => {});
                    for (const k of Object.keys(r.usage || {})) usage[k] = (usage[k] || 0) + r.usage[k];
                    const fx = settle(multi ? (applyMultiFileEdits(r.text, base, prompt) || parseMultiFile(r.text, prompt)) : applyEdits(r.text, out.html, prompt));
                    if (!fx || !fx.html || fx.html.length < out.html.length * 0.35) break;
                    const left = inspect(filesOf(fx)), w = (l) => l.reduce((s, x) => s + (x.code === 'syntax' ? 20 : ['router', 'pages', 'map'].includes(x.code) ? 5 : 1), 0);
                    if (w(left) >= w(bad)) break;
                    if (fx.files) out.files = fx.files; out.html = fx.html; bad = left;
                } catch (e) { console.warn('engine: gate', e.message); break; }
            }
            if (first.length) await insight.record({ kind: 'gate', ok: !bad.length, ident, model: MODEL_NAME, slug: b.slug, expanded, message: `قبل: ${first.join(',')} · بعد: ${bad.map((x) => x.code).join(',') || 'سليم'}` }).catch(() => {});
        }
        if (!out.html || out.html.length < 60) {
            await insight.record({ kind: 'build', ok: false, ident, model: MODEL_NAME, slug: b.slug,
                mode: out.mode, expanded, isEdit: !!curHtml || editingExpanded, geoportal: usedGeoportal,
                streamed: true, elapsedMs: elapsed, tokIn: usage?.input, tokOut: usage?.output,
                message: 'الموديلُ لم يُخرِج مستنداً صالحاً (no_html)' });
            send({ type: 'error', reason: 'no_html' }); return;
        }
        polishOut(out);

        /* ③ وكيلُ الجودة: أدواتٌ حتميّة تفحص دائماً (بلا توكِنز)، والمراجِعُ الخبير
           (Claude) يُستدعى حين يستحقّ: كلُّ بناءٍ جديدٍ للـPro، والمعقّدُ للجميع، وأيُّ
           ناتجٍ فيه أخطاءٌ حتميّة. لا يُفسد شيئاً: صمّامُ أمانٍ يتراجع عن أيّ جولةٍ تُسيء. */
        const changed = !(out.mode === 'diff' && !out.applied);
        send({ type: 'stage', id: 'review' });
        let review = null;
        if (expanded && out.html && changed) {
            // الموسّع لا يمرّ بالمراجِع (يعدّل html لا الملفّات) — لكنّ الفحص الحتميّ يُسجَّل ويُبلَّغ دائماً
            const obsX = agent.inspectHtml(out.html, auditHtml);
            if (obsX.errors.length) send({ type: 'review', fixed: [], rounds: 0, applied: 0, skipped: true,
                before: { errors: obsX.errors.length, warnings: obsX.warnings.length }, after: { errors: obsX.errors.length, warnings: obsX.warnings.length } });
        }
        if (!expanded && out.html && changed) {
            const obs0 = agent.inspectHtml(out.html, auditHtml);
            const want = REVIEW_MODE === 'all'
                || (REVIEW_MODE !== 'off' && (obs0.errors.length > 0 || (fresh && (isPro || complex))));
            const rk = want && !eco && router_.allow() && !USE_OAI && CLAUDE_POOL.length ? nextKey('think') : '';
            const hardStart = ctx.reqStart || tStart;
            const deadline = hardStart + (ctx.reqStart ? 300000 : REVIEW_BUDGET_MS) - 25000;   // نترك 25 ثانيةً للإنهاء
            if (isClaudeKey(rk)) {
                // تعديلٌ تفاضليّ ⇒ المراجِع يقرأ ما تغيّر فقط (نصوص REPLACE المطبَّقة)، لا التطبيق كاملاً
                const focus = curHtml && out.mode === 'diff' && out.applied ? parseSearchReplace(text).map((x) => x.replace).filter((x) => x && x.trim().length >= 3) : null;
                review = await agent.reviewLoop({ html: out.html, prompt: userPrompt, plan: planText, brief, key: rk, focus,
                    model: pickProvider(rk).model, deadline, rounds: 2, auditHtml, postJSON, parseSearchReplace, applyOneEdit });
                router_.spend(pickProvider(rk).model, review.usage, 'review');
                if (review.applied) out.html = review.html;
                for (const k of Object.keys(review.usage)) usage[k] = (usage[k] || 0) + review.usage[k];
                { const c = review.error && router_.classify(review.error); if (c && c.ms) markKeyBusy(rk, c.ms); }
            } else {
                review = { skipped: true, fixed: [], rounds: 0, applied: 0,
                    before: { errors: obs0.errors.length, warnings: obs0.warnings.length },
                    after: { errors: obs0.errors.length, warnings: obs0.warnings.length } };
            }
            send({ type: 'review', fixed: review.fixed, rounds: review.rounds, applied: review.applied,
                before: review.before, after: review.after, skipped: !!review.skipped });
        }

        /* ④ المختبر البصريّ: يُفتح التطبيقُ ببياناته في متصفّحٍ حقيقيّ بعد كلّ تغيير. الفحصُ مجّانيّ فلا تحدّه الكلفة:
           العاديّ (بناءٌ جديد/تعديلٌ كبير) ⇒ فحصٌ كامل وحُكمٌ على الصورة. الخفيف (تعديلٌ صغير/وقتٌ أو كلفةٌ ضاقت) ⇒
           قياسٌ سريع لا يُصلح إلّا الجسيم (خريطةٌ لا تظهر، صفحةٌ فارغة، خطأُ تشغيل) كي لا يمسّ ما لم يُطلب. */
        let eyeNote = '', eyeLeft = '', eyeVisual = [];
        const eyeTime = () => (ctx.reqStart ? ctx.reqStart + 285000 : tStart + 1500000) - Date.now();
        if (out.html && changed && eyeTime() > 35000 && eye.available()) {
            try {
                const light = !(fresh || diff.hard) || !router_.allow(0.9) || eyeTime() < (ctx.reqStart ? 170000 : 600000);
                send({ type: 'think', text: light ? 'أتأكّد أنّ التطبيق يعمل بعد التغيير' : 'أفتح التطبيق وأفحص شكله كما سيراه المستخدم' });
                const full = geoContract.mergeData(vault.data, (geoC && geoC.data) || (geoExt && geoExt.data) || null);
                const see = (o) => eye.look(full ? geoContract.embedGeoData(o.html, full) : o.html, { mobile: !light, timeoutMs: Math.min(75000, eyeTime() - 15000) });
                let seen = await see(out);
                if (!seen) eyeNote = 'لا-رؤية';
                for (let round = 0; seen && round < 2; round++) {
                    const grave = eye.isGrave(seen), calm = light || round > 0;
                    if (calm) seen = eye.grave(seen);
                    const visual = !calm && (isPro || complex || bp) ? await eye.judge({ shot: seen.shot, prompt: userPrompt, route: routeFor('look'), postJSON, spend: router_.spend, system: designIQ.judgeSystem(designSpec, eye.JUDGE) }) : [];
                    if (!round) eyeVisual = visual;
                    const w0 = eye.weigh(seen);
                    eyeNote += `${round ? '·' : light ? 'خ' : ''}${w0}+${visual.length}`;
                    if (!grave && (calm || (w0 < 3 && !visual.length))) break;
                    // الجسيمُ يتجاوز السقفَ بربعه: تطبيقٌ لا يعمل أغلى من جولة إصلاح
                    if (!router_.allow(grave ? 1.25 : 0.9) || eyeTime() < 95000) { eyeNote += '→ضاق'; break; }
                    send({ type: 'think', text: `رأيتُ ${seen.errors.length + seen.issues.length + visual.length} ملاحظة على التطبيق — أصلحها` });
                    const base = out.files && typeof out.files === 'object' ? out.files : null;
                    const up = routeFor(isPro || grave || round ? 'escalate' : 'edit', { eco }) || KEY;
                    const r = await streamModel(up, eye.fixPrompt(seen, visual), base ? { files: base } : out.html, () => {}, skillsCtx, null, () => {});
                    for (const k of Object.keys(r.usage || {})) usage[k] = (usage[k] || 0) + r.usage[k];
                    const fx = settle(base ? applyMultiFileEdits(r.text, base, prompt) : applyEdits(r.text, out.html, prompt));
                    if (!(fx && fx.html && fx.html.length > out.html.length * 0.6 && fx.mode !== 'files-noop' && !(fx.mode === 'diff' && !fx.applied))) { eyeNote += '→بلا'; continue; }
                    polishOut(fx);
                    const again = await see(fx); if (!again) { eyeNote += '→رُفض'; break; }
                    const w1 = eye.weigh(calm ? eye.grave(again) : again), g0 = eye.weigh(eye.grave(seen)), g1 = eye.weigh(eye.grave(again));
                    const gateOk = !gateMan || acceptGate.inspect(fx.files || { 'index.html': fx.html }, gateMan).length <= acceptGate.inspect(base || { 'index.html': out.html }, gateMan).length;
                    if (!gateOk || w1 > w0 || (grave && g1 >= g0)) { eyeNote += '→رُفض'; continue; }
                    out.html = fx.html; if (fx.files && base) out.files = fx.files; eyeNote += `→${w1}`;
                    seen = again;
                    if (!eye.isGrave(seen)) break;
                }
                if (eye.isGrave(seen)) {
                    eyeLeft = [...new Set([...seen.issues.filter((x) => eye.grave({ errors: [], issues: [x] }).issues.length).map((x) => x.text), ...seen.errors.slice(0, 1).map((x) => 'خطأُ تشغيل: ' + x)])].slice(0, 3).join('، ');
                    send({ type: 'think', text: `تنبيه: بقي خللٌ لم أستطع إصلاحه — ${eyeLeft}` });
                    await insight.record({ kind: 'eye', ok: false, ident, model: MODEL_NAME, slug: b.slug, expanded, message: eyeLeft }).catch(() => {});
                }
            } catch (e) { console.warn('engine: eye', String(e.message || e).slice(0, 200)); }
        }

        /* المواصفةُ تُحفظ داخل التطبيق (أو تُستعاد إن حذفها التعديل)، ثمّ تقريرُ التصميم لتبويب «التصميم» */
        if (out.html && (early && early.spec || savedDesign)) {
            const tag = (h) => (typeof h === 'string' && !designIQ.read(h) ? designIQ.embed(h, early && early.spec ? early.spec : savedDesign) : h);
            if (early && early.spec) { out.html = designIQ.embed(out.html, early.spec); if (out.files && typeof out.files['index.html'] === 'string') out.files['index.html'] = designIQ.embed(out.files['index.html'], early.spec); }
            else { out.html = tag(out.html); if (out.files && typeof out.files['index.html'] === 'string') out.files['index.html'] = tag(out.files['index.html']); }
        }
        if (out.html && designSpec) {
            try { const rep = designIQ.audit(out.files && typeof out.files === 'object' ? out.files : { 'index.html': out.html }, designSpec); send({ type: 'design-report', score: rep.score, grade: rep.grade, issues: rep.issues.slice(0, 12), checked: rep.checked, visual: eyeVisual.slice(0, 4) }); } catch (e) { console.warn('engine: design-audit', String(e.message || e).slice(0, 120)); }
        }
        // الاختبار: فحصٌ بنيويٌّ محلّيّ — بلا أيّ توكِنز إضافيّة
        send({ type: 'stage', id: 'test' });
        const issues = auditHtml(out.html);
        if (eyeLeft) issues.push(`بقي خللٌ ظاهر: ${eyeLeft}`);
        send({ type: 'audit', issues });
        /* ② خبزُ البيانات: تُحقَن البياناتُ الحقيقيّة (GeoJSON مقصوصٌ بالحدّ) في المستند آخراً —
           بعد الفحص والمراجعة، فلا تمرّ بالنموذج ولا تُكلِّف توكِنز. بعد النشر: لا جلبَ ولا شبكة. */
        const bakeData = (geoC && geoC.data) || (geoExt && geoExt.data) || null;
        geoContract.bakeInto(out, geoContract.mergeData(vault.data, bakeData));
        if (bakeData && out.html) {
            send({ type: 'think', text: `خُبزت البيانات في التطبيق: ${(geoC ? geoC.baked : (geoExt ? geoExt.add.map((a) => a.id) : [])).length} طبقة (لا جلبَ بعد النشر)` });
        }
        send({ type: 'stage', id: 'preview' });
        let balance = null;
        const spent = router_.total() || costMicro(usage);
        router_.addProject(pool, b.slug, spent).catch(() => {});
        if (metered && acct) { const c = spent; await addCost(ident, c); acct.used_micro = (acct.used_micro || 0) + c; await chargeCredit(ident, acct, b); balance = balanceOf(acct); }
        await recordUsage(ident, usage);
        await insight.record({ kind: 'build', ok: true, ident, model: MODEL_NAME, slug: b.slug,
            mode: out.mode, expanded, isEdit: !!curHtml || editingExpanded, geoportal: usedGeoportal,
            streamed: true, elapsedMs: elapsed, tokIn: usage?.input, tokOut: usage?.output,
            issues: Array.isArray(issues) ? issues.length : 0, totalMs: Date.now() - tStart, outChars: (text || '').length,
            message: `${router_.report()} ${task}${diff.hard ? '!' : ''}${eco ? ' eco' : ''}${view ? ` ctx-${Math.round(view.saved / 1000)}k` : ''}${escalated ? ' esc:' + escalated : ''}${resume ? ' resumed' : ''}${eyeNote ? ' eye:' + eyeNote : ''} editor=${editor} cache=r${usage?.cacheRead || 0}/w${usage?.cacheWrite || 0}` + (review ? ` review=${review.skipped ? 'skip' : `r${review.rounds}/a${review.applied}/v${review.reverted || 0}${review.focused ? '/focus' : ''}`} err ${review.before.errors}→${review.after.errors} warn ${review.before.warnings}→${review.after.warnings}${review.error ? ' fail:' + review.error.slice(0, 80) : ''}` : '') });
        // كلفةُ البناء الفعليّة (كلُّ النداءات) — للأدمن وحده
        const cost = metered ? undefined : { usd: spent / 1e6, ils: spent / 1e6 * await router_.usdIls() };
        send({ type: 'done', cost, model: MODEL_NAME, html: out.html, title: out.title, summary: out.summary, usage, elapsed, balance, mode: out.mode, applied: out.applied, skipped: out.skipped || 0, repaired: out.repaired || 0, files: out.files || null, product: !!bp || undefined });
        return;
    } catch (err) {
        const m = String(err.message || 'error');   // الخامُ للسجلّ، والمستخدمُ يرى جملةً مفهومة
        await insight.record({ kind: 'build', ok: false, ident, model: MODEL_NAME, slug: b.slug, streamed: true, message: m });
        send({ type: 'error', reason: identity.friendly(m) });
    }
}

router.post('/generate-stream', optionalAuth, async (req, res) => {
    const reqStart = Date.now();   // ساعةُ Vercel تبدأ هنا (maxDuration 300s) — يشمل انتظارَ الطابور
    const b = req.body || {};
    const prompt = (b.prompt || '').toString().trim();
    const KEY = USE_OAI ? (OAI_KEY || SERVER_KEY) : keyForTask('code');

    res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
    });
    const send = (obj) => { try { res.write('data: ' + JSON.stringify(obj) + '\n\n'); } catch { /* */ } };
    send({ type: 'start' });

    if (!prompt) { send({ type: 'error', reason: 'empty prompt' }); return res.end(); }
    if (!KEY) { send({ type: 'error', reason: 'missing_key' }); return res.end(); }
    let slot = null;
    const abortCtl = new AbortController();
    res.on('close', () => { if (!res.writableEnded) abortCtl.abort(); });

    try {
        await ensureTable().catch(() => {});
        const ident = identOf(req);
        // الأدمن بلا حدود — التقنين للمستخدمين العاديّين على المفتاح المشترك
        const metered = !(req.user && req.user.role === 'admin');
        const acct = metered ? await getAccount(ident).catch(() => null) : null;
        const gate = metered ? creditGate(acct, ident, b) : null;
        if (gate) {
            send({ type: 'error', reason: 'limit_reached', need: gate.need, plan: acct.plan, balance: balanceOf(acct) });
            return res.end();
        }
        // مقعدٌ في طابور البناء العادل (ينتظر دوره إن ازدحم، ويرى ترتيبه)
        slot = await buildQueue.acquire({ ident, plan: acct?.plan === 'pro' ? 'pro' : 'free', admin: !metered, signal: abortCtl.signal,
            onWait: (w) => send({ type: 'queue', position: w.position, reason: w.reason }) });
        if (!slot.ok) {
            if (slot.reason !== 'aborted') send({ type: 'error', reason: 'queue_busy', message: `المحرّك مزدحمٌ الآن (ترتيبك ${slot.position || '—'} في الطابور). أعد المحاولة بعد دقيقة — مشروعك لم يتأثّر.` });
            return res.end();
        }
        if (slot.waitedMs > 1500) send({ type: 'queue', position: 0 });
        await runBuildPipeline(b, { ident, metered, acct, reqStart }, send);
        return res.end();
    } catch (err) {
        send({ type: 'error', reason: String(err.message || 'error') });
        return res.end();
    } finally {
        if (slot?.release) slot.release();
    }
});

// GET /api/engine/eta?edit=0|1&expanded=0|1 — الوقت المتوقّع للبناء (من بناءاتٍ حقيقيّة مشابهة)
router.get('/eta', async (req, res) => {
    try {
        const v = await insight.estimate({ isEdit: req.query.edit === '1', expanded: req.query.expanded === '1' });
        res.setHeader('Cache-Control', 'public, max-age=120');
        return res.json({ ok: true, ...v });
    } catch { return res.json({ ok: true, ms: 60000, chars: 9000, samples: 0, source: 'default' }); }
});

/* ============================ مهامّ البناء في الخلفيّة ============================
   POST /jobs يسجّل المهمّة (أو يقول «direct» إن لم يكن عاملٌ حيّ ⇒ الواجهة تبني مباشرةً كما كان).
   GET  /jobs/:id/stream?after=N  بثٌّ حيّ لأحداث المهمّة من قاعدة البيانات، قابلٌ للاستئناف.
   الأحداثُ بنفس صيغة البثّ المباشر، فالواجهة تعالجهما بنفس الكود. */
const jobs = require('../services/engineJobs');

router.post('/jobs', optionalAuth, async (req, res) => {
    try {
        const vault = geoContract.splitGeoData(req.body || {}), b = vault.b;
        const prompt = (b.prompt || '').toString().trim();
        if (!prompt) return res.json({ ok: false, reason: 'empty prompt' });
        if (!(USE_OAI ? (OAI_KEY || SERVER_KEY) : keyForTask('code'))) return res.json({ ok: false, reason: 'missing_key' });
        const live = await jobs.workerAlive().catch(() => ({ alive: false }));
        if (!live.alive) return res.json({ ok: true, mode: 'direct' });          // لا عامل ⇒ البناء المباشر (لا توقّف أبداً)
        await ensureTable().catch(() => {});
        const ident = identOf(req);
        const metered = !(req.user && req.user.role === 'admin');
        const acct = metered ? await getAccount(ident).catch(() => null) : null;
        const gate = metered ? creditGate(acct, ident, b) : null;
        if (gate) {
            return res.json({ ok: false, reason: 'limit_reached', need: gate.need, plan: acct.plan, balance: balanceOf(acct) });
        }
        // الحمولة نفسها التي يأخذها البثّ المباشر — بحدودها
        const payload = {
            prompt: prompt.slice(0, 4000),
            currentHtml: typeof b.currentHtml === 'string' ? b.currentHtml.slice(0, 160000) : '',
            datasets: Array.isArray(b.datasets) ? b.datasets.slice(0, 8).filter((x) => typeof x === 'string') : [],
            origin: typeof b.origin === 'string' ? b.origin.slice(0, 200) : '',
            expanded: b.expanded === true,
            files: b.files && typeof b.files === 'object' && !Array.isArray(b.files) ? b.files : undefined,
            design: b.design || undefined, slug: typeof b.slug === 'string' ? b.slug.slice(0, 40) : undefined,
            brand: brandKit.validBrand(b.brand) ? b.brand : undefined,
            media: siteMedia.valid(b.media, r2Base) || undefined, mediaBase: r2Base || undefined,
            decisions: cleanDecisions(b.decisions) || undefined,
            agentPlan: cleanAgentPlan(b.agentPlan) || undefined,
            product: typeof b.product === 'boolean' ? b.product : undefined,
            division: divisions.get(b.division) ? b.division : undefined,
            probe: Array.isArray(b.probe) ? b.probe.slice(0, 10).map((x) => ({ code: String((x && x.code) || '').slice(0, 20), path: String((x && x.path) || '').slice(0, 60) })) : undefined,
        };
        if (JSON.stringify(payload).length > 2_000_000) return res.json({ ok: false, reason: 'too_large' });
        if (vault.data) payload.geoVault = vault.data;   // حدُّ الحجم على الكود وحده
        const id = await jobs.create({ ident, plan: acct?.plan === 'pro' ? 'pro' : 'free', admin: !metered, payload });
        return res.json({ ok: true, mode: 'job', id });
    } catch (e) {
        return res.json({ ok: true, mode: 'direct', note: 'jobs_unavailable' });   // أيّ عطلٍ ⇒ مباشر
    }
});

router.get('/jobs/:id/stream', optionalAuth, async (req, res) => {
    const id = String(req.params.id || '');
    let after = Math.max(0, parseInt(req.query.after, 10) || 0);
    const job = /^j_[a-f0-9]{24}$/.test(id) ? await jobs.get(id, identOf(req)).catch(() => null) : null;
    if (!job) return res.status(404).json({ ok: false, reason: 'not_found' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    let open = true;
    res.on('close', () => { open = false; });
    const send = (obj) => { try { res.write('data: ' + JSON.stringify(obj) + '\n\n'); } catch { /* */ } };
    const t0 = Date.now();
    let lastPos = -1, lastPing = Date.now();
    try {
        while (open) {
            const evs = await jobs.events(id, after);
            for (const r of evs) { send({ ...r.ev, _seq: r.seq }); after = r.seq; }
            const st = await jobs.statusOf(id);
            if (st === 'queued') {
                const pos = await jobs.position(id);
                if (pos !== lastPos) { lastPos = pos; send({ type: 'queue', position: pos, _seq: after }); }
            } else if (lastPos > 0) { lastPos = 0; send({ type: 'queue', position: 0, _seq: after }); }
            if ((st === 'done' || st === 'error' || st === 'cancelled') && !evs.length) {
                const more = await jobs.events(id, after);                       // آخرُ ما كُتب قبل الإغلاق
                for (const r of more) { send({ ...r.ev, _seq: r.seq }); after = r.seq; }
                break;
            }
            if (Date.now() - t0 > 240000) { send({ type: '_reconnect', after }); break; }   // تحت حدّ Vercel ⇒ الواجهة تعيد الاتّصال من هنا
            if (Date.now() - lastPing > 15000) { res.write(': ping\n\n'); lastPing = Date.now(); }
            await new Promise((r) => setTimeout(r, evs.length ? 150 : 450));
        }
    } catch { send({ type: '_reconnect', after }); }
    res.end();
});

router.get('/jobs', optionalAuth, async (req, res) => {
    try { return res.json({ ok: true, jobs: await jobs.pending(identOf(req)) }); } catch { return res.json({ ok: true, jobs: [] }); }
});
router.get('/jobs/:id/result', optionalAuth, async (req, res) => {
    try {
        const r = await jobs.result(String(req.params.id || ''), identOf(req));
        if (!r) return res.status(404).json({ ok: false, reason: 'not_found' });
        return res.json({ ok: true, result: r });
    } catch { return res.status(500).json({ ok: false }); }
});
router.post('/jobs/:id/seen', optionalAuth, async (req, res) => {
    try { await jobs.markSeen(String(req.params.id || ''), identOf(req)); } catch { /* */ }
    return res.json({ ok: true });
});
router.post('/jobs/:id/cancel', optionalAuth, async (req, res) => {
    try { return res.json({ ok: await jobs.cancel(String(req.params.id || ''), identOf(req)) }); } catch { return res.json({ ok: false }); }
});

/* ============================ التوليد ============================ */
// POST /api/engine/generate  { prompt, currentHtml?, key?, datasets?, origin? }
router.post('/generate', optionalAuth, async (req, res) => {
    const vault = geoContract.splitGeoData(req.body || {}), b = vault.b;
    let prompt = (b.prompt || '').toString().trim().slice(0, 4000);
    const currentHtml = typeof b.currentHtml === 'string' ? b.currentHtml.slice(0, 160000) : '';
    if (!prompt) return res.status(400).json({ ok: false, reason: 'empty prompt' });
    { const md = siteMedia.valid(b.media, r2Base), br = brandKit.validBrand(siteMedia.withLogo(b.brand, md)); if (br) prompt += '\n\n' + brandKit.brandBlock(br, { editing: !!currentHtml }); prompt += siteMedia.block(md); }

    // المفاتيح من الخادم حصراً — لا يُقبل أيّ مفتاحٍ من المتصفّح.
    let KEY = USE_OAI ? (OAI_KEY || SERVER_KEY) : keyForTask('code');          // التصميم وكتابة الكود (قد يتبدّل عند الازدحام)
    const KEY_FAST = USE_OAI ? (OAI_KEY || SERVER_KEY) : (OPENAI_KEY || keyForTask('plan'));   // المخطّط
    if (!KEY) return res.json({ ok: false, reason: 'missing_key', model: MODEL_NAME });

    // التقنين بالكلفة: يُحسَب فقط على المفتاح المشترك (لا على مفتاح المستخدم الخاصّ)
    await ensureTable().catch(() => {});
    const ident = identOf(req);
    // الأدمن بلا حدود — التقنين للمستخدمين العاديّين على المفتاح المشترك
    const metered = !(req.user && req.user.role === 'admin');
    let acct = metered ? await getAccount(ident).catch(() => null) : null;
    const gate = metered ? creditGate(acct, ident, req.body || {}) : null;
    if (gate) {
        return res.json({ ok: false, reason: 'limit_reached', need: gate.need, plan: acct.plan, balance: balanceOf(acct), model: MODEL_NAME });
    }
    const slot = await buildQueue.acquire({ ident, plan: acct?.plan === 'pro' ? 'pro' : 'free', admin: !metered });
    if (!slot.ok) return res.json({ ok: false, reason: 'queue_busy', message: `المحرّك مزدحمٌ الآن (ترتيبك ${slot.position || '—'} في الطابور). أعد المحاولة بعد دقيقة.`, model: MODEL_NAME });
    res.on('close', () => slot.release());

    const dv2 = divisions.of(b);   // أقسام المنصّة (غير المكانيّة)
    // حقن البيانات الحقيقيّة المرفقة
    const dsSlugs = Array.isArray(b.datasets) ? b.datasets.slice(0, 8).filter((s) => typeof s === 'string') : [];
    if (dsSlugs.length) {
        try {
            const r = await pool.query(`SELECT slug, name, kind, content, feature_count, meta, url FROM engine_datasets WHERE slug = ANY($1)`, [dsSlugs]);
            if (r.rows.length) {
                const origin = (typeof b.origin === 'string' && /^https?:\/\//.test(b.origin)) ? b.origin.replace(/\/+$/, '') : 'https://palnovaa.com';
                prompt += buildDatasetInjection(r.rows, origin);
            }
        } catch (e) { /* ignore dataset errors */ }
    }

    {   // مكتبة البيانات المركزيّة (في البناء والتعديل) — انظر الشرح في مسار البثّ
        const lib = dv2 ? null : await resolveLibrary(prompt).catch(() => null);
        if (lib) prompt += buildLibraryInjection(lib);
    }
    const complex2 = isComplexPrompt(prompt);
    if (dv2) prompt += divisions.brief(dv2);
    let usedGeoportal2 = false;
    if (!dv2 && KIT_ON && isGeoportal(prompt)) { prompt += '\n\n' + GEO_LINES.join('\n'); usedGeoportal2 = true; }

    if (!currentHtml && complex2) {   // تخطيطٌ صامت للطلبات المعقّدة ثمّ بناء
        const plan = await silentPlan(KEY_FAST, prompt);
        if (plan) prompt += '\n\n[مخطّطٌ تنفيذيّ التزِم به عند البناء:]\n' + plan;
    }
    const design = validDesign(b.design);
    const skillIds = detectSkills(prompt);
    const skillsCtx = buildSkillsContext(skillIds);
    const expanded = b.expanded === true;
    const editingExpanded = expanded && b.files && typeof b.files === 'object' && !Array.isArray(b.files) && Object.keys(b.files).length > 0;
    const curHtml = expanded ? '' : currentHtml;
    const cur = editingExpanded ? { files: b.files } : curHtml;
    if (expanded && !editingExpanded) prompt += MULTIFILE_HINT;
    const isTransient = (m) => /high demand|overload|unavailable|try again|temporar|503|502|429|rate limit|quota|exhausted/i.test(m || '');
    let lastErr = 'unavailable';
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) await new Promise((r) => setTimeout(r, 1200 * attempt));
        try {
            const t0 = Date.now();
            const { text, usage } = await callModel(KEY, prompt, cur, skillsCtx, design);
            const elapsed = Date.now() - t0;
            if (!text) { lastErr = 'empty'; continue; }
            if (looksLooped(text)) { lastErr = 'تعثّر المحرّك أثناء كتابة التطبيق. لم يُخصم من رصيدك — أعد المحاولة.'; continue; }
            const out = expanded
                ? (editingExpanded ? (applyMultiFileEdits(text, b.files, prompt) || parseMultiFile(text, prompt)) : parseMultiFile(text, prompt))
                : (curHtml ? applyEdits(text, curHtml, prompt) : parseGenerated(text, prompt));
            syncExpanded(out, b.files, editingExpanded);
            if (!out.html || out.html.length < 60) { lastErr = 'no_html'; continue; }
            polishOut(out);
            geoContract.bakeInto(out, vault.data);
            let balance = null;
            if (metered && acct) { const c = costMicro(usage); await addCost(ident, c); acct.used_micro = (acct.used_micro || 0) + c; await chargeCredit(ident, acct, b); balance = balanceOf(acct); }
            await recordUsage(ident, usage);
            await insight.record({ kind: 'build', ok: true, ident, model: MODEL_NAME, slug: b.slug,
                mode: out.mode, expanded, isEdit: !!curHtml || editingExpanded, geoportal: usedGeoportal2,
                streamed: false, elapsedMs: elapsed, tokIn: usage?.input, tokOut: usage?.output });
            return res.json({ ok: true, model: MODEL_NAME, usage, elapsed, balance, ...divisions.markOut(out, dv2) });
        } catch (err) {
            lastErr = String(err.message || 'unavailable');
            if (!isTransient(lastErr)) break;
            if (!USE_OAI) { const nk = nextKey('code', [KEY]); if (nk && nk !== KEY) { markKeyBusy(KEY); KEY = nk; } }   // التالي من المجموعة
        }
    }
    const reason = identity.friendly(lastErr);
    await insight.record({ kind: 'build', ok: false, ident, model: MODEL_NAME, slug: b.slug,
        expanded, isEdit: !!curHtml || editingExpanded, geoportal: usedGeoportal2,
        streamed: false, message: lastErr });
    return res.json({ ok: false, reason, model: MODEL_NAME });
});

/* ============================ المشاريع ============================ */
// POST /api/engine/projects  { title, prompt, summary, html, thread? }
router.post('/projects', optionalAuth, async (req, res) => {
    try {
        await ensureTable();
        const b = req.body || {};
        const title = (b.title || 'تطبيق GIS').toString().slice(0, 160);
        const prompt = (b.prompt || '').toString().slice(0, 4000);
        const summary = (b.summary || '').toString().slice(0, 300);
        const html = (b.html || '').toString();
        const files = (b.files && typeof b.files === 'object' && !Array.isArray(b.files) && Object.keys(b.files).length) ? b.files : null;
        const filesJson = files ? JSON.stringify(files).slice(0, 8_000_000) : null;
        const thread = Array.isArray(b.thread) ? JSON.stringify(b.thread).slice(0, 2_000_000) : null;
        if (!html || html.length < 60) return res.status(400).json({ ok: false, reason: 'empty html' });
        const ownerId = ownerOf(req);

        let slug = makeSlug(), saved = null;
        for (let i = 0; i < 5; i++) {
            try {
                const r = await pool.query(
                    `INSERT INTO engine_projects (slug, title, prompt, summary, html, owner_id, thread, files)
                     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb) RETURNING id, slug, title, summary, owner_id, created_at`,
                    [slug, title, prompt, summary, html, ownerId, thread, filesJson]
                );
                saved = r.rows[0]; break;
            } catch (e) { if (/unique/i.test(e.message)) { slug = makeSlug(); continue; } throw e; }
        }
        if (!saved) throw new Error('slug conflict');

        const publicUrl = files ? await publishFilesToR2(saved.slug, files) : await publishToR2(saved.slug, html);
        if (publicUrl) { await pool.query(`UPDATE engine_projects SET public_url=$1 WHERE slug=$2`, [publicUrl, saved.slug]); saved.public_url = publicUrl; }
        return res.json({ ok: true, project: saved, url: `/pe/${saved.slug}`, public_url: publicUrl });
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'db error') });
    }
});

// PUT /api/engine/projects/:slug  { title?, html?, summary?, prompt?, thread? }
router.put('/projects/:slug', optionalAuth, async (req, res) => {
    try {
        await ensureTable();
        const slug = req.params.slug;
        const cur = await pool.query(`SELECT id, owner_id, html FROM engine_projects WHERE slug=$1`, [slug]);
        if (!cur.rows.length) return res.status(404).json({ ok: false, reason: 'not found' });
        const project = cur.rows[0];
        if (!canEdit(project, req)) return res.status(403).json({ ok: false, reason: 'forbidden' });

        const b = req.body || {};
        const files = (b.files && typeof b.files === 'object' && !Array.isArray(b.files) && Object.keys(b.files).length) ? b.files : null;
        const htmlChanging = typeof b.html === 'string' && b.html.length >= 60 && b.html !== project.html;
        if (htmlChanging && project.html) await snapshot(project.id, 'تلقائيّ');

        const fields = [], vals = []; let i = 1;
        ['title', 'summary', 'prompt', 'html'].forEach((k) => {
            if (typeof b[k] === 'string') { fields.push(`${k}=$${i++}`); vals.push(b[k]); }
        });
        if (files) { fields.push(`files=$${i++}::jsonb`); vals.push(JSON.stringify(files).slice(0, 8_000_000)); }
        if (Array.isArray(b.thread)) { fields.push(`thread=$${i++}::jsonb`); vals.push(JSON.stringify(b.thread).slice(0, 2_000_000)); }
        if (!fields.length) return res.status(400).json({ ok: false, reason: 'nothing to update' });
        fields.push(`updated_at=now()`); vals.push(slug);
        const r = await pool.query(`UPDATE engine_projects SET ${fields.join(', ')} WHERE slug=$${i} RETURNING id, slug, title, summary, updated_at`, vals);

        let publicUrl = null;
        if (files) {
            publicUrl = await publishFilesToR2(slug, files);
            if (publicUrl) { await pool.query(`UPDATE engine_projects SET public_url=$1 WHERE slug=$2`, [publicUrl, slug]); r.rows[0].public_url = publicUrl; }
        } else if (htmlChanging) {
            publicUrl = await publishToR2(slug, b.html);
            if (publicUrl) { await pool.query(`UPDATE engine_projects SET public_url=$1 WHERE slug=$2`, [publicUrl, slug]); r.rows[0].public_url = publicUrl; }
        }
        // مستودع GitHub مربوط ⇒ التغييرُ commitٌ هناك أيضاً (≤9s؛ الحفظُ لا ينتظر أكثر)
        if (files || htmlChanging) {
            try {
                const link = await ghx.linkOf(pool, slug);
                if (link) {
                    const pr = (await pool.query('SELECT slug, title, summary, html, files FROM engine_projects WHERE slug=$1', [slug])).rows[0];
                    if (pr) await Promise.race([ghx.pushProject(pool, pr, `PalNovaa Engine: ${String(b.title || pr.title || 'تحديث').slice(0, 60)}`), new Promise((r2) => setTimeout(r2, 9000))]);
                }
            } catch (ge) { console.warn('engine: github sync', ge.message); }
        }
        return res.json({ ok: true, project: r.rows[0], url: `/pe/${slug}`, public_url: publicUrl });
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'db error') });
    }
});

// GET /api/engine/projects
router.get('/projects', optionalAuth, async (req, res) => {
    try {
        await ensureTable();
        const ownerId = ownerOf(req);
        const r = ownerId
            ? await pool.query(`SELECT id, slug, title, summary, updated_at FROM engine_projects WHERE owner_id=$1 ORDER BY updated_at DESC LIMIT 60`, [ownerId])
            : await pool.query(`SELECT id, slug, title, summary, updated_at FROM engine_projects WHERE owner_id IS NULL ORDER BY updated_at DESC LIMIT 30`);
        return res.json({ ok: true, projects: r.rows });
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'db error'), projects: [] });
    }
});

// GET /api/engine/projects/:slug  (عامّ)
router.get('/projects/:slug', async (req, res) => {
    try {
        await ensureTable();
        const r = await pool.query(`SELECT id, slug, title, summary, prompt, html, public_url, thread, files, created_at, updated_at FROM engine_projects WHERE slug=$1`, [req.params.slug]);
        if (!r.rows.length) return res.status(404).json({ ok: false, reason: 'not found' });
        return res.json({ ok: true, project: r.rows[0] });
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'db error') });
    }
});

// DELETE /api/engine/projects/:slug
router.delete('/projects/:slug', optionalAuth, async (req, res) => {
    try {
        await ensureTable();
        const cur = await pool.query(`SELECT owner_id FROM engine_projects WHERE slug=$1`, [req.params.slug]);
        if (cur.rows.length && !canEdit(cur.rows[0], req)) return res.status(403).json({ ok: false, reason: 'forbidden' });
        await pool.query(`DELETE FROM engine_projects WHERE slug=$1`, [req.params.slug]);
        await removeFromR2(req.params.slug);
        await ghx.unlink(pool, req.params.slug).catch(() => {});
        return res.json({ ok: true });
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'db error') });
    }
});

/* ============================ GitHub ============================
   مستودعٌ لكود التطبيق: التعديلُ هناك يُنشر هنا تلقائيّاً، والتعديلُ هنا يصل هناك.
   الاستضافةُ والروابط والدومينات تبقى عندنا. (التفاصيل في engine-github.js) */
const ghx = require('../engine-github');
/* تطبيقُ ملفّات المستودع على المشروع: لقطةٌ قبل التغيير، ثمّ النشرُ على رابطنا */
async function applyRepoFiles(slug, files) {
    await ensureTable();
    const cur = await pool.query('SELECT id FROM engine_projects WHERE slug=$1', [slug]);
    if (!cur.rows.length) throw new Error('المشروع غير موجود');
    const id = cur.rows[0].id;
    await snapshot(id, 'من GitHub');
    const multi = Object.keys(files).length > 1;
    await pool.query('UPDATE engine_projects SET html=$1, files=$2::jsonb, updated_at=now() WHERE id=$3', [files['index.html'], multi ? JSON.stringify(files) : null, id]);
    const url = multi ? await publishFilesToR2(slug, files) : await publishToR2(slug, files['index.html']);
    if (url) await pool.query('UPDATE engine_projects SET public_url=$1 WHERE id=$2', [url, id]);
}
const ghOwnedProject = async (req, slug) => {
    const uid = ownerOf(req);
    if (!uid) return { err: [401, 'login'] };
    await ensureTable();
    const r = await pool.query('SELECT slug, title, summary, html, files, owner_id FROM engine_projects WHERE slug=$1', [String(slug || '')]);
    if (!r.rows.length) return { err: [404, 'not_found'] };
    if (String(r.rows[0].owner_id || '') !== String(uid)) return { err: [403, 'forbidden'] };
    return { uid, project: r.rows[0] };
};
const ghLinkView = (l) => l && ({ owner: l.owner, repo: l.repo, branch: l.branch, private: !!l.private, url: `https://github.com/${l.owner}/${l.repo}`, hook: !!l.hook_id, lastSync: l.last_sync_at, lastError: l.last_error || null });

// GET /api/engine/github/status?slug=
router.get('/github/status', optionalAuth, async (req, res) => {
    try {
        const uid = ownerOf(req);
        if (!uid) return res.json({ ok: true, enabled: ghx.enabled(), loggedIn: false });
        const acct = await ghx.tokenOf(pool, uid);
        let link = null;
        if (req.query.slug) { const l = await ghx.linkOf(pool, String(req.query.slug)); if (l && String(l.user_id) === String(uid)) link = ghLinkView(l); }
        return res.json({ ok: true, enabled: ghx.enabled(), loggedIn: true, connected: !!acct, login: acct ? acct.login : null, link });
    } catch (err) { return res.json({ ok: false, reason: String(err.message) }); }
});
// POST /api/engine/github/connect → { url } (نافذةٌ منبثقة إلى GitHub)
router.post('/github/connect', optionalAuth, (req, res) => {
    const uid = ownerOf(req);
    if (!uid) return res.status(401).json({ ok: false, reason: 'login' });
    if (!ghx.enabled()) return res.json({ ok: false, reason: 'disabled' });
    return res.json({ ok: true, url: ghx.connectStart(res, uid) });
});
router.post('/github/disconnect', optionalAuth, async (req, res) => {
    const uid = ownerOf(req);
    if (!uid) return res.status(401).json({ ok: false, reason: 'login' });
    await ghx.disconnect(pool, uid).catch(() => {});
    return res.json({ ok: true });
});
// POST /api/engine/github/export { slug, name, private, url }
router.post('/github/export', optionalAuth, async (req, res) => {
    try {
        const b = req.body || {};
        const o = await ghOwnedProject(req, b.slug);
        if (o.err) return res.status(o.err[0]).json({ ok: false, reason: o.err[1] });
        if (await ghx.linkOf(pool, o.project.slug)) return res.json({ ok: false, reason: 'already_linked' });
        const url = /^https:\/\/[\w.-]+(\/[\w./-]*)?$/.test(String(b.url || '')) ? String(b.url) : `https://palnovaa.com/pe/${o.project.slug}`;
        const out = await ghx.exportProject(pool, { userId: o.uid, project: o.project, name: b.name, isPrivate: b.private !== false, url });
        return res.json(out);
    } catch (err) { console.warn('engine: github export', err.message); return res.json({ ok: false, reason: 'error', detail: String(err.message).slice(0, 200) }); }
});
// POST /api/engine/github/pull { slug } — سحبُ آخر commit يدويّاً
router.post('/github/pull', optionalAuth, async (req, res) => {
    try {
        const o = await ghOwnedProject(req, (req.body || {}).slug);
        if (o.err) return res.status(o.err[0]).json({ ok: false, reason: o.err[1] });
        const link = await ghx.linkOf(pool, o.project.slug);
        if (!link) return res.json({ ok: false, reason: 'not_linked' });
        return res.json(await ghx.pullProject(pool, link, null, applyRepoFiles));
    } catch (err) { return res.json({ ok: false, reason: 'error', detail: String(err.message).slice(0, 200) }); }
});
// POST /api/engine/github/push { slug } — دفعُ النسخة الحاليّة يدويّاً
router.post('/github/push', optionalAuth, async (req, res) => {
    try {
        const o = await ghOwnedProject(req, (req.body || {}).slug);
        if (o.err) return res.status(o.err[0]).json({ ok: false, reason: o.err[1] });
        const sha = await ghx.pushProject(pool, o.project, 'PalNovaa Engine: مزامنة يدويّة');
        return res.json(sha ? { ok: true, sha } : { ok: false, reason: 'push_failed' });
    } catch (err) { return res.json({ ok: false, reason: 'error' }); }
});
// POST /api/engine/github/unlink { slug } — فكُّ الربط (المستودع يبقى)
router.post('/github/unlink', optionalAuth, async (req, res) => {
    const o = await ghOwnedProject(req, (req.body || {}).slug);
    if (o.err) return res.status(o.err[0]).json({ ok: false, reason: o.err[1] });
    await ghx.unlink(pool, o.project.slug).catch(() => {});
    return res.json({ ok: true });
});
// POST /api/engine/github/webhook — push من GitHub (موقَّعٌ بسرّ المستودع)
router.post('/github/webhook', async (req, res) => {
    try { const out = await ghx.handleWebhook(req, pool, applyRepoFiles); return res.status(out.status).json(out.body); }
    catch (err) { console.warn('engine: github webhook', err.message); return res.status(500).json({ ok: false }); }
});

/* ============================ النُّسَخ (versions) ============================ */
// GET /api/engine/projects/:slug/versions
router.get('/projects/:slug/versions', optionalAuth, async (req, res) => {
    try {
        await ensureTable();
        const p = await pool.query(`SELECT id FROM engine_projects WHERE slug=$1`, [req.params.slug]);
        if (!p.rows.length) return res.status(404).json({ ok: false, reason: 'not found' });
        const r = await pool.query(
            `SELECT id, title, label, created_at,
                    CASE WHEN files IS NULL THEN 0
                         ELSE (SELECT count(*) FROM jsonb_object_keys(files)) END AS file_count
             FROM engine_versions WHERE project_id=$1 ORDER BY id DESC`, [p.rows[0].id]);
        return res.json({ ok: true, versions: r.rows });
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'db error'), versions: [] });
    }
});

// POST /api/engine/projects/:slug/restore  { versionId }
router.post('/projects/:slug/restore', optionalAuth, async (req, res) => {
    try {
        await ensureTable();
        const p = await pool.query(`SELECT id, owner_id, html FROM engine_projects WHERE slug=$1`, [req.params.slug]);
        if (!p.rows.length) return res.status(404).json({ ok: false, reason: 'not found' });
        if (!canEdit(p.rows[0], req)) return res.status(403).json({ ok: false, reason: 'forbidden' });
        const vid = parseInt(req.body?.versionId, 10);
        const v = await pool.query(`SELECT html, title, summary, files FROM engine_versions WHERE id=$1 AND project_id=$2`, [vid, p.rows[0].id]);
        if (!v.rows.length) return res.status(404).json({ ok: false, reason: 'version not found' });
        await snapshot(p.rows[0].id, 'قبل الاسترجاع');
        const ver = v.rows[0];
        const vFiles = ver.files && typeof ver.files === 'object' && !Array.isArray(ver.files)
            && Object.keys(ver.files).length ? ver.files : null;

        /* files يُكتَب دائماً، لا عند وجوده فقط. لو تُرِك وشأنه عند استعادة نسخةٍ
           أحاديّةِ الملفّ، بقيت ملفّاتُ النسخة الأحدثِ في السجلّ بينما html من
           الأقدم — مشروعٌ متناقضٌ مع نفسه: المعاينةُ شيءٌ وعارضُ الكود شيءٌ آخر. */
        await pool.query(
            `UPDATE engine_projects SET html=$1, title=$2, summary=$3, files=$4::jsonb, updated_at=now() WHERE slug=$5`,
            [ver.html, ver.title, ver.summary,
             vFiles ? JSON.stringify(vFiles).slice(0, 8000000) : null, req.params.slug]);

        /* والنشرُ يتبع شكلَ النسخة المستعادة لا شكلَ ما كان منشوراً */
        const publicUrl = vFiles ? await publishFilesToR2(req.params.slug, vFiles)
                                 : await publishToR2(req.params.slug, ver.html);
        if (publicUrl) await pool.query(`UPDATE engine_projects SET public_url=$1 WHERE slug=$2`, [publicUrl, req.params.slug]);
        return res.json({ ok: true, project: { slug: req.params.slug, title: ver.title, summary: ver.summary,
            html: ver.html, files: vFiles, public_url: publicUrl } });
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'db error') });
    }
});

/* ============================ النسخ (fork) ============================ */
// POST /api/engine/projects/:slug/fork
router.post('/projects/:slug/fork', optionalAuth, async (req, res) => {
    try {
        await ensureTable();
        const src = await pool.query(`SELECT title, summary, prompt, html, thread, files FROM engine_projects WHERE slug=$1`, [req.params.slug]);
        if (!src.rows.length) return res.status(404).json({ ok: false, reason: 'not found' });
        const s = src.rows[0];
        const sFiles = s.files && typeof s.files === 'object' && !Array.isArray(s.files)
            && Object.keys(s.files).length ? s.files : null;
        const ownerId = ownerOf(req);
        const title = `${s.title} (نسخة)`.slice(0, 160);
        let slug = makeSlug(), saved = null;
        for (let i = 0; i < 5; i++) {
            try {
                const r = await pool.query(
                    `INSERT INTO engine_projects (slug, title, prompt, summary, html, owner_id, forked_from, thread, files)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb) RETURNING id, slug, title, summary, created_at`,
                    [slug, title, s.prompt, s.summary, s.html, ownerId, req.params.slug,
                     s.thread ? JSON.stringify(s.thread) : null,
                     sFiles ? JSON.stringify(sFiles).slice(0, 8000000) : null]
                );
                saved = r.rows[0]; break;
            } catch (e) { if (/unique/i.test(e.message)) { slug = makeSlug(); continue; } throw e; }
        }
        if (!saved) throw new Error('slug conflict');
        const publicUrl = sFiles ? await publishFilesToR2(saved.slug, sFiles)
                                 : await publishToR2(saved.slug, s.html);
        if (publicUrl) { await pool.query(`UPDATE engine_projects SET public_url=$1 WHERE slug=$2`, [publicUrl, saved.slug]); saved.public_url = publicUrl; }
        return res.json({ ok: true, project: saved, url: `/pe/${saved.slug}` });
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'db error') });
    }
});

/* ============================ موصّل ArcGIS REST ============================ */
// GET /api/engine/arcgis/browse?url=...  — يتصفّح دليل خدمات أو خدمةً مفردة (بروكسي آمن)
router.get('/arcgis/browse', optionalAuth, async (req, res) => {
    try {
        let raw = (req.query.url || '').toString().trim().slice(0, 1000);
        if (!raw) return res.status(400).json({ ok: false, reason: 'الرابط مطلوب' });
        if (!/\/rest\/services/i.test(raw)) return res.status(400).json({ ok: false, reason: 'يجب أن يكون رابط ArcGIS REST (يحوي ‎/rest/services‎).' });
        raw = raw.replace(/[?#].*$/, '').replace(/\/+$/, '');
        await assertPublicHttpUrl(raw);
        const { status, body } = await httpGetText(raw + '?f=json');
        if (status >= 400) return res.status(502).json({ ok: false, reason: `الخادم أعاد ${status}` });
        let j; try { j = JSON.parse(body); } catch { return res.status(502).json({ ok: false, reason: 'الاستجابة ليست JSON — تأكّد من صحّة الرابط.' }); }
        if (j.error) return res.status(400).json({ ok: false, reason: j.error.message || 'خطأ من الخادم' });

        // خدمة مفردة (MapServer / FeatureServer / ImageServer)
        if (Array.isArray(j.layers) || j.mapName || j.serviceDataType) {
            const m = raw.match(/\/(MapServer|FeatureServer|ImageServer)$/i);
            const serviceType = m ? m[1] : 'MapServer';
            const layers = (j.layers || []).slice(0, 120).map((l) => ({ id: l.id, name: l.name, geometryType: l.geometryType || null, type: l.type || null }));
            return res.json({
                ok: true, kind: 'service', serviceType, url: raw,
                name: j.mapName || raw.split('/services/').pop(),
                layers, spatialReference: j.spatialReference || null,
                singleFusedMapCache: !!j.singleFusedMapCache, fullExtent: j.fullExtent || null,
                description: (j.serviceDescription || j.description || '').slice(0, 300)
            });
        }
        // دليل (جذر أو مجلّد)
        if (Array.isArray(j.services) || Array.isArray(j.folders)) {
            const services = (j.services || []).map((s) => {
                const short = String(s.name).split('/').pop();
                return { name: short, type: s.type, url: `${raw}/${short}/${s.type}` };
            });
            const folders = (j.folders || []).map((f) => ({ name: f, url: `${raw}/${f}` }));
            return res.json({ ok: true, kind: 'directory', version: j.currentVersion || null, folders, services });
        }
        return res.status(400).json({ ok: false, reason: 'نوع استجابةٍ غير معروف.' });
    } catch (err) {
        return res.status(400).json({ ok: false, reason: String(err.message || 'error') });
    }
});

/* ============ استعلامُ طبقةٍ قبل سحبها (للخوادم الثقيلة مثل GeoMOLG) ============
   ثلاث نقاطٍ عبر البروكسي الآمن نفسه: حقولُ الطبقة، عددُ المطابق لفلتر، والقيمُ
   الفريدة لحقل. الغرض: أن ترى ماذا ستسحب قبل أن تسحبه، فتُنزّل الجزء لا الكلّ. */
async function arcLayerUrl(rawUrl, layerId) {
    let r = String(rawUrl || '').trim().slice(0, 1000);
    if (!/\/rest\/services/i.test(r)) throw new Error('رابط ArcGIS REST غير صالح');
    r = r.replace(/[?#].*$/, '').replace(/\/+$/, '');
    const id = String(layerId == null ? '' : layerId).replace(/[^0-9]/g, '');
    if (id === '') throw new Error('رقم الطبقة مطلوب');
    const u = r + '/' + id;
    await assertPublicHttpUrl(u);
    return u;
}
async function arcJSON(url, timeoutMs) {
    // القيم الفريدة على طبقةٍ ضخمة تستغرق 16–26 ثانية (مُقاسة على Parcels_04
    // ذات 474 ألف معلم)، ومهلة httpGetText الافتراضيّة 15 ثانية — فنمرّر مهلةً أطول.
    const { status, body } = await httpGetText(url, timeoutMs || 15000);
    if (status >= 400) throw new Error('الخادم أعاد ' + status);
    let j; try { j = JSON.parse(body); } catch { throw new Error('استجابةٌ غير صالحة من الخادم'); }
    if (j.error) throw new Error(j.error.message || 'خطأ من الخادم');
    return j;
}

// GET /arcgis/layer?url=&layer=  → حقول الطبقة ونوع هندستها
router.get('/arcgis/layer', optionalAuth, async (req, res) => {
    try {
        const u = await arcLayerUrl(req.query.url, req.query.layer);
        const j = await arcJSON(u + '?f=json');
        const fields = (j.fields || [])
            .filter((f) => f && f.name && !/^(shape|st_area|st_length|shape_)/i.test(f.name))
            .slice(0, 200)
            .map((f) => ({ name: f.name, alias: f.alias || f.name, type: String(f.type || '').replace('esriFieldType', '') }));
        return res.json({ ok: true, name: j.name || '', geometryType: j.geometryType || null,
            objectIdField: j.objectIdField || 'OBJECTID', maxRecordCount: j.maxRecordCount || null, fields });
    } catch (err) { return res.status(400).json({ ok: false, reason: String(err.message || 'error') }); }
});

// GET /arcgis/count?url=&layer=&where=  → عدد المعالم المطابقة قبل السحب
router.get('/arcgis/count', optionalAuth, async (req, res) => {
    try {
        const u = await arcLayerUrl(req.query.url, req.query.layer);
        const where = ((req.query.where || '').toString().trim() || '1=1').slice(0, 1200);
        const j = await arcJSON(u + '/query?where=' + encodeURIComponent(where) + '&returnCountOnly=true&f=json', 40000);
        const count = (j.count != null) ? j.count : ((j.properties && j.properties.count) || 0);
        return res.json({ ok: true, count });
    } catch (err) { return res.status(400).json({ ok: false, reason: String(err.message || 'error') }); }
});

// GET /arcgis/values?url=&layer=&field=  → القيم الفريدة لحقلٍ (لبناء الفلتر بالنقر)
router.get('/arcgis/values', optionalAuth, async (req, res) => {
    try {
        const u = await arcLayerUrl(req.query.url, req.query.layer);
        const field = (req.query.field || '').toString().replace(/[^\w.]/g, '').slice(0, 80);
        if (!field) return res.status(400).json({ ok: false, reason: 'اسم الحقل مطلوب' });
        const q = u + '/query?where=1%3D1&outFields=' + encodeURIComponent(field)
            + '&returnDistinctValues=true&returnGeometry=false&orderByFields=' + encodeURIComponent(field)
            + '&resultRecordCount=300&f=json';
        const j = await arcJSON(q, 60000);
        const vals = (j.features || []).map((f) => (f.attributes || {})[field])
            .filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
        return res.json({ ok: true, values: Array.from(new Set(vals)).slice(0, 300) });
    } catch (err) { return res.status(400).json({ ok: false, reason: 'تعذّر جلب القيم الفريدة: ' + String(err.message || '') }); }
});

// POST /api/engine/arcgis/save  { name, url, serviceType, layers:[{id,name,geometryType}] }
router.post('/arcgis/save', optionalAuth, async (req, res) => {
    try {
        await ensureTable();
        const b = req.body || {};
        const name = (b.name || 'خادم ArcGIS').toString().slice(0, 160);
        const serviceUrl = (b.url || '').toString().trim().replace(/[?#].*$/, '');
        const serviceType = ['MapServer', 'FeatureServer', 'ImageServer'].includes(b.serviceType) ? b.serviceType : 'MapServer';
        if (!/\/rest\/services/i.test(serviceUrl)) return res.status(400).json({ ok: false, reason: 'رابط خدمة ArcGIS غير صالح.' });
        await assertPublicHttpUrl(serviceUrl);
        const layers = Array.isArray(b.layers) ? b.layers.slice(0, 80).map((l) => ({
            id: Number(l.id), name: (l.name || '').toString().slice(0, 220), geometryType: l.geometryType || null
        })).filter((l) => Number.isFinite(l.id)) : [];
        const content = JSON.stringify({ serviceUrl, serviceType, layers });
        const meta = { arcgis: true, serviceUrl, serviceType, layers };
        const ownerId = ownerOf(req);
        let slug = makeSlug(), saved = null;
        for (let i = 0; i < 5; i++) {
            try {
                const r = await pool.query(
                    `INSERT INTO engine_datasets (slug, name, kind, content, feature_count, owner_id, meta)
                     VALUES ($1,$2,'arcgis',$3,$4,$5,$6::jsonb) RETURNING id, slug, name, kind, feature_count, meta, created_at`,
                    [slug, name, content, layers.length, ownerId, JSON.stringify(meta)]
                );
                saved = r.rows[0]; break;
            } catch (e) { if (/unique/i.test(e.message)) { slug = makeSlug(); continue; } throw e; }
        }
        if (!saved) throw new Error('slug conflict');
        return res.json({ ok: true, dataset: saved });
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'db error') });
    }
});

// POST /api/engine/arcgis/ingest  { name, content(GeoJSON), source:{serviceUrl,serviceType,layerId,where} }
// «اسحب وامتلك»: المتصفّح يسحب معالم الطبقة (ترقيمٌ مُثبَت، بلا ضغطٍ على خادم Vercel) ويرسلها هنا لتُخزَّن
// مملوكةً كـGeoJSON في Postgres+R2. الكبير (> ‎2.5MB‎) يُقطَّع تايلز تلقائيّاً فيُعرَض بذكاء بلا أيّ تغييرٍ في التوليد.
router.post('/arcgis/ingest', optionalAuth, async (req, res) => {
    try {
        await ensureTable();
        const b = req.body || {};
        const name = (b.name || 'طبقة ArcGIS').toString().slice(0, 160);
        const content = (b.content || '').toString();
        if (!content) return res.status(400).json({ ok: false, reason: 'لا توجد بيانات لتخزينها.' });
        if (Buffer.byteLength(content, 'utf8') > MAX_GEOJSON_BYTES) {
            return res.status(413).json({ ok: false, reason: `الطبقة كبيرةٌ جداً (الحدّ ${Math.floor(MAX_GEOJSON_BYTES / 1048576)}MB) — قلّصها بفلترٍ (where) أو نطاقٍ (bbox).` });
        }
        let gj; try { gj = JSON.parse(content); } catch { return res.status(400).json({ ok: false, reason: 'GeoJSON غير صالح.' }); }
        if (!gj || gj.type !== 'FeatureCollection' || !Array.isArray(gj.features) || gj.features.length === 0) {
            return res.status(400).json({ ok: false, reason: 'لا معالم في هذه الطبقة (قد تكون نقطيّة/أورثوفوتو لا تدعم الاستعلام).' });
        }
        const s = b.source && typeof b.source === 'object' ? b.source : {};
        const lid = Number(s.layerId);
        const extraMeta = {
            arcgisSource: true,
            serviceUrl: String(s.serviceUrl || '').slice(0, 500),
            serviceType: String(s.serviceType || '').slice(0, 40),
            layerId: Number.isFinite(lid) ? lid : null,
            where: String(s.where || '1=1').slice(0, 500),
            ingestedAt: new Date().toISOString(),
        };
        try {
            const saved = await createDatasetFromContent({ name, kind: 'geojson', content, ownerId: ownerOf(req), extraMeta });
            return res.json({ ok: true, dataset: saved, tiled: !!(saved.meta && saved.meta.tiled) });
        } catch (e) {
            if (e.code === 413) return res.status(413).json({ ok: false, reason: e.message });
            return res.status(400).json({ ok: false, reason: String(e.message || 'تعذّر تخزين الطبقة.') });
        }
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'db error') });
    }
});

/* ============================ موصّل HDX (Humanitarian Data Exchange) ============================ */
// GET /api/engine/hdx/search?q=&page=  — بحث CKAN مُصفّى على فلسطين (groups:pse)
router.get('/hdx/search', optionalAuth, async (req, res) => {
    try {
        const q = (req.query.q || '').toString().trim().slice(0, 160);
        const page = Math.max(1, Math.min(50, parseInt(req.query.page, 10) || 1));
        const rows = 20, start = (page - 1) * rows;
        const params = new URLSearchParams();
        params.set('fq', 'groups:pse');
        if (q) params.set('q', q);
        params.set('rows', String(rows));
        params.set('start', String(start));
        const { status, body } = await httpGetText('https://data.humdata.org/api/3/action/package_search?' + params.toString(), 20000, 8_000_000);
        if (status >= 400) return res.status(502).json({ ok: false, reason: `HDX ${status}` });
        const j = JSON.parse(body);
        if (!j.success) return res.status(502).json({ ok: false, reason: 'فشل بحث HDX' });
        const datasets = (j.result.results || []).map((d) => ({
            id: d.name, title: d.title || d.name,
            org: d.organization?.title || '',
            notes: (d.notes || '').replace(/\s+/g, ' ').slice(0, 240),
            updated: d.metadata_modified || null,
            url: 'https://data.humdata.org/dataset/' + d.name,
            resources: (d.resources || []).map((r) => ({
                name: r.name || r.format || 'مورد', format: (r.format || '').toUpperCase(),
                url: r.url, size: r.size || null
            })).filter((r) => r.url && /^https?:\/\//i.test(r.url)).slice(0, 30)
        }));
        return res.json({ ok: true, count: j.result.count || 0, page, datasets });
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'error') });
    }
});

// POST /api/engine/hdx/attach  { url, name, format }  — ينزّل مورد GeoJSON/CSV ويحفظه كمصدر بيانات
/* ============================ استيراد هويّة من موقع ============================ */
/* POST /api/engine/brand/extract  { url } → { ok, brand } — يقرأ الموقع من الخادم (آمن ضدّ SSRF)
   ويستخرج الاسم والألوان والشعار والخطوط. الشعار يُنسخ إلى R2 برابطٍ ثابت تستعمله التطبيقات. */
const brandUse = new Map();   // ident → { hour, n }
const brandCache = new Map(); // url → { at, brand }
async function storeBrandLogo(img) {
    if (!R2_ON || !r2Base) return null;
    const key = `brand/${crypto.createHash('sha1').update(img.buf).digest('hex').slice(0, 20)}.${img.ext}`;
    await r2Client.send(new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, Body: img.buf, ContentType: img.mime, CacheControl: 'public, max-age=31536000, immutable' }));
    return `${r2Base}/${key}`;
}
router.post('/brand/extract', optionalAuth, async (req, res) => {
    const ident = identOf(req);
    const hour = Math.floor(Date.now() / 3600000);
    const u = brandUse.get(ident);
    const n = u && u.hour === hour ? u.n : 0;
    if (n >= 30) return res.status(429).json({ ok: false, reason: 'محاولاتٌ كثيرة — حاول بعد قليل' });
    brandUse.set(ident, { hour, n: n + 1 });
    if (brandUse.size > 5000) brandUse.clear();
    const url = String((req.body && req.body.url) || '').trim().slice(0, 500);
    const ck = url.toLowerCase().replace(/\/+$/, '');
    const hit = brandCache.get(ck);
    if (hit && Date.now() - hit.at < 6 * 3600000) return res.json({ ok: true, brand: hit.brand, cached: true });
    try {
        const brand = await Promise.race([
            brandKit.extractBrand(url, { store: storeBrandLogo }),
            new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('استغرق الموقع وقتاً طويلاً — جرّب مجدّداً أو أدخل الهويّة يدويّاً'), { code: 'timeout' })), 40000)),
        ]);
        brandCache.set(ck, { at: Date.now(), brand });
        if (brandCache.size > 300) brandCache.delete(brandCache.keys().next().value);
        return res.json({ ok: true, brand });
    } catch (e) {
        return res.json({ ok: false, code: e.code || 'error', reason: String(e.message || 'تعذّر استيراد الهويّة').slice(0, 200) });
    }
});
/* POST /api/engine/brand/logo  { data: dataURL } — الوضع اليدويّ: شعارٌ يرفعه المستخدم ← رابطٌ ثابت + ألوانه */
router.post('/brand/logo', optionalAuth, async (req, res) => {
    const ident = identOf(req);
    const hour = Math.floor(Date.now() / 3600000);
    const u = brandUse.get(ident); const n = u && u.hour === hour ? u.n : 0;
    if (n >= 30) return res.status(429).json({ ok: false, reason: 'محاولاتٌ كثيرة — حاول بعد قليل' });
    brandUse.set(ident, { hour, n: n + 1 });
    try {
        const { img, colors } = await brandKit.processUpload(req.body && req.body.data);
        let url = await storeBrandLogo(img).catch(() => null);
        if (!url && img.kind === 'svg' && img.buf.length <= 11000) url = `data:image/svg+xml;base64,${img.buf.toString('base64')}`;
        if (!url) return res.json({ ok: false, code: 'no_storage', reason: 'رفع الشعار يتطلّب التخزين السحابيّ — جرّب شعار SVG صغيراً' });
        return res.json({ ok: true, logo: { url, kind: 'logo', mime: img.mime, w: img.w || null, h: img.h || null, source: null }, colors });
    } catch (e) {
        return res.json({ ok: false, code: e.code || 'error', reason: String(e.message || 'تعذّر رفع الشعار').slice(0, 200) });
    }
});

/* POST /api/engine/media/upload { data, about? } — صورةٌ لواجهة الموقع في مرحلة التصميم ← رابطٌ ثابت + وصفُ ما تُظهره */
/* POST /api/engine/design/audit { html, files? } — تقريرُ تبويب «التصميم» لمشروعٍ قائم: حتميٌّ بلا نموذج */
router.post('/design/audit', optionalAuth, (req, res) => {
    try {
        if (!mapAgentOk('design:' + identOf(req), 120)) return res.status(429).json({ ok: false, reason: 'فحوصٌ كثيرة، انتظر قليلاً' });
        const b = req.body || {};
        const files = b.files && typeof b.files === 'object' && !Array.isArray(b.files) ? b.files : { 'index.html': String(b.html || '') };
        const html = String(files['index.html'] || b.html || '');
        if (html.length < 40) return res.json({ ok: false, reason: 'لا تطبيقَ لفحصه' });
        const saved = designIQ.read(html), spec = saved ? designIQ.expand(saved, html) : null;
        const rep = designIQ.audit(files, spec);
        return res.json({ ok: true, spec, score: rep.score, grade: rep.grade, issues: rep.issues.slice(0, 14), checked: rep.checked, fix: rep.issues.length ? designIQ.fixText(rep) : '' });
    } catch (e) { console.warn('engine: design/audit', String(e.message || e).slice(0, 160)); return res.json({ ok: false, reason: 'تعذّر الفحص' }); }
});

router.post('/media/upload', optionalAuth, async (req, res) => {
    try {
        if (!ownerOf(req)) return res.status(401).json({ ok: false, reason: 'سجّل الدخول لرفع الصور' });
        if (!R2_ON || !r2Base) return res.json({ ok: false, reason: 'رفعُ الصور غير متاحٍ الآن' });
        if (!mapAgentOk('media:' + identOf(req), 60)) return res.status(429).json({ ok: false, reason: 'رفعتَ صوراً كثيرة، انتظر قليلاً' });
        const p = await siteMedia.prepare(req.body && req.body.data).catch(() => null);
        if (!p) return res.json({ ok: false, reason: 'تعذّرت قراءة الصورة' });
        const seen = eye.judge({ shot: p.thumb, prompt: 'الموقع: ' + clip(req.body?.about, 500), route: routeFor('look'), postJSON, spend: router_.spend, system: siteMedia.DESCRIBE });
        const [, look] = await Promise.all([
            r2Client.send(new PutObjectCommand({ Bucket: R2_BUCKET, Key: p.key, Body: p.buf, ContentType: 'image/webp', CacheControl: 'public, max-age=31536000, immutable' })),
            Promise.race([seen, new Promise((ok) => setTimeout(() => ok([]), 12000))]),
        ]);
        return res.json({ ok: true, url: `${r2Base}/${p.key}`, w: p.w, h: p.h, alt: look[0] ? clip(look[0].what, 120) : '' });
    } catch (e) { console.warn('engine: media', String(e.message || e).slice(0, 160)); return res.json({ ok: false, reason: 'تعذّر رفع الصورة، أعد المحاولة' }); }
});

router.post('/hdx/attach', optionalAuth, async (req, res) => {
    try {
        await ensureTable();
        const b = req.body || {};
        const url = (b.url || '').toString().trim();
        const name = (b.name || 'HDX').toString().slice(0, 160);
        const fmt = (b.format || '').toString().toLowerCase();
        let host; try { host = new URL(url).hostname; } catch { return res.status(400).json({ ok: false, reason: 'رابط غير صالح' }); }
        if (!/(^|\.)humdata\.org$/i.test(host)) return res.status(400).json({ ok: false, reason: 'يُسمح بإضافة موارد HDX فقط' });
        const urlPath = (() => { try { return new URL(url).pathname.toLowerCase().split('?')[0]; } catch { return ''; } })();
        if (/\.zip$/.test(urlPath)) return res.status(400).json({ ok: false, reason: 'الملفّ مضغوط (zip) — استخدم التنزيل على الجهاز.' });
        if (!/\.(geojson|json|csv)$/.test(urlPath) && !/geojson|^json$|csv/i.test(fmt)) return res.status(400).json({ ok: false, reason: 'الإضافة التلقائيّة تدعم GeoJSON و CSV فقط — استخدم التنزيل للصيغ الأخرى.' });

        const { status, body } = await httpGetFollow(url, { maxRedirects: 5, timeoutMs: 45000, maxBytes: MAX_GEOJSON_BYTES + 1024 });
        if (status >= 400) return res.status(502).json({ ok: false, reason: `تعذّر جلب المورد (HDX ${status})` });
        if (status !== 200 || !body.trim()) return res.status(502).json({ ok: false, reason: 'المورد غير متاح للجلب المباشر — استخدم التنزيل على الجهاز.' });
        if (body.charCodeAt(0) === 0x50 && body.charCodeAt(1) === 0x4b) return res.status(400).json({ ok: false, reason: 'المورد مضغوط (zip) — استخدم التنزيل على الجهاز.' });

        let kind = /geojson/i.test(fmt) ? 'geojson' : (fmt === 'csv' ? 'csv' : (/^\s*[{[]/.test(body) ? 'geojson' : 'csv'));
        try {
            const saved = await createDatasetFromContent({ name, kind, content: body, ownerId: ownerOf(req) });
            return res.json({ ok: true, dataset: saved });
        } catch (e) {
            if (e.code === 413) return res.status(413).json({ ok: false, reason: e.message });
            return res.status(400).json({ ok: false, reason: String(e.message || 'المحتوى غير صالح') });
        }
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'db error') });
    }
});

/* ============================ البيانات (datasets) ============================ */
/* رفع الملفّات الكبيرة مباشرةً إلى R2 (تجاوز حدّ جسم طلب Vercel ~4.5MB) */
let r2CorsEnsured = false;
async function ensureR2Cors() {
    if (r2CorsEnsured || !R2_ON) return;
    try {
        await r2Client.send(new PutBucketCorsCommand({
            Bucket: R2_BUCKET,
            CORSConfiguration: { CORSRules: [{ AllowedMethods: ['GET', 'PUT', 'HEAD'], AllowedOrigins: ['*'], AllowedHeaders: ['*'], ExposeHeaders: ['ETag'], MaxAgeSeconds: 3600 }] }
        }));
        r2CorsEnsured = true;
    } catch (e) { console.warn('engine: R2 CORS set failed:', e.message); }
}

// POST /api/engine/datasets/presign  { name, kind, bytes } → رابط رفع مباشر موقّع
router.post('/datasets/presign', optionalAuth, async (req, res) => {
    try {
        if (!R2_ON || !r2Base) return res.json({ ok: false, reason: 'الرفع الكبير يتطلّب تفعيل التخزين السحابيّ (R2).' });
        const b = req.body || {};
        let kind = (b.kind || '').toString().toLowerCase(); if (!['geojson', 'csv', 'geotiff', 'vector'].includes(kind)) kind = 'geojson';
        const bytes = parseInt(b.bytes, 10) || 0;
        if (bytes <= 0) return res.status(400).json({ ok: false, reason: 'حجمٌ غير صالح' });
        const vext = kind === 'vector' ? String(b.ext || '').toLowerCase() : null;
        if (kind === 'vector' && !VECTOR_EXTS.includes(vext)) return res.status(400).json({ ok: false, reason: 'صيغةٌ غير مدعومة للبيانات الضخمة' });
        const cap = kind === 'geotiff' ? MAX_GEOTIFF_BYTES : kind === 'vector' ? MAX_VECTOR_BYTES : MAX_GEOJSON_BYTES;
        if (bytes > cap) return res.status(413).json({ ok: false, reason: `الملفّ كبيرٌ جداً (الحدّ ${Math.floor(cap / 1048576)}MB).` });
        await ensureR2Cors();
        const slug = makeSlug();
        const ext = kind === 'vector' ? vext : kind === 'geojson' ? 'geojson' : (kind === 'csv' ? 'csv' : 'tif');
        const key = `data/${slug}.${ext}`;
        const contentType = kind === 'vector' ? 'application/octet-stream' : kind === 'geojson' ? 'application/geo+json' : (kind === 'csv' ? 'text/csv' : 'image/tiff');
        const uploadUrl = await getSignedUrl(r2Client, new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, ContentType: contentType }), { expiresIn: 900 });
        return res.json({ ok: true, slug, key, kind, uploadUrl, contentType, publicUrl: `${r2Base}/${key}` });
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'error') });
    }
});

// POST /api/engine/datasets/finalize  { slug, name, kind } → يقرأ من R2 ويحلّل ويحفظ
router.post('/datasets/finalize', optionalAuth, async (req, res) => {
    try {
        await ensureTable();
        if (!R2_ON || !r2Base) return res.status(400).json({ ok: false, reason: 'التخزين السحابيّ غير مُفعّل.' });
        const b = req.body || {};
        const slug = (b.slug || '').toString();
        if (!/^[a-z0-9]{5,12}$/i.test(slug)) return res.status(400).json({ ok: false, reason: 'معرّف غير صالح' });
        const name = (b.name || 'بيانات').toString().slice(0, 160);
        let kind = (b.kind || '').toString().toLowerCase(); if (!['geojson', 'csv', 'geotiff', 'vector'].includes(kind)) kind = 'geojson';
        if (kind === 'vector' && !VECTOR_EXTS.includes(String(b.ext || '').toLowerCase())) return res.status(400).json({ ok: false, reason: 'صيغةٌ غير مدعومة' });
        const ext = kind === 'vector' ? String(b.ext).toLowerCase() : kind === 'geojson' ? 'geojson' : (kind === 'csv' ? 'csv' : 'tif');
        const publicUrl = `${r2Base}/data/${slug}.${ext}`;
        const r2Host = (() => { try { return new URL(r2Base).hostname; } catch { return ''; } })();
        if (new URL(publicUrl).hostname !== r2Host) return res.status(400).json({ ok: false, reason: 'مصدرٌ غير متوقّع' });

        // متّجهٌ ضخم: لا نقرؤه هنا إطلاقاً (كانت دالّة Vercel تنفد ذاكرتها) — نسجّله فقط،
        // وعاملُ data.palnovaa.com يستورده إلى PostGIS ويقطّعه بلاطات (backend/vector)
        if (kind === 'vector') {
            const ownerId = ownerOf(req);
            const meta = { format: ext, bytes: parseInt(b.bytes, 10) || null, big: true, proc: { status: 'queued', at: new Date().toISOString() } };
            try {
                const r = await pool.query(
                    `INSERT INTO engine_datasets (slug, name, kind, content, feature_count, owner_id, meta, url)
                     VALUES ($1,$2,'vector',NULL,0,$3,$4::jsonb,$5) RETURNING id, slug, name, kind, feature_count, meta, url, created_at`,
                    [slug, name, ownerId, JSON.stringify(meta), publicUrl]
                );
                return res.json({ ok: true, dataset: r.rows[0] });
            } catch (e) { return res.status(500).json({ ok: false, reason: String(e.message || 'db error') }); }
        }

        // GeoTIFF: ملفٌّ ثنائيّ يبقى في R2، نقرأ ترويسته فقط ونخزّن البيانات الوصفيّة
        if (kind === 'geotiff') {
            let meta;
            try { meta = await analyzeGeoTIFF(publicUrl, parseInt(b.bytes, 10) || null); }
            catch (e) { return res.status(400).json({ ok: false, reason: 'تعذّر قراءة GeoTIFF (تأكّد من صحّة الملفّ): ' + String(e.message || '').slice(0, 50) }); }
            // عاملُ الراستر على data.palnovaa.com يلتقطه خلال ثوانٍ: COG + بلاطات جاهزة (انظر backend/raster)
            meta.proc = { status: 'queued', at: new Date().toISOString() };
            const ownerId = ownerOf(req);
            try {
                const r = await pool.query(
                    `INSERT INTO engine_datasets (slug, name, kind, content, feature_count, owner_id, meta, url)
                     VALUES ($1,$2,'geotiff',NULL,0,$3,$4::jsonb,$5) RETURNING id, slug, name, kind, feature_count, meta, url, created_at`,
                    [slug, name, ownerId, JSON.stringify(meta), publicUrl]
                );
                return res.json({ ok: true, dataset: r.rows[0] });
            } catch (e) { return res.status(500).json({ ok: false, reason: String(e.message || 'db error') }); }
        }

        const { status, body } = await httpGetFollow(publicUrl, { maxRedirects: 3, timeoutMs: 45000, maxBytes: MAX_GEOJSON_BYTES + 1024 });
        if (status !== 200 || !body) return res.status(502).json({ ok: false, reason: 'تعذّر قراءة الملفّ المرفوع — أعِد المحاولة.' });
        try {
            const saved = await createDatasetFromContent({ name, kind, content: body, ownerId: ownerOf(req), skipR2: true, publicUrl, slug });
            return res.json({ ok: true, dataset: saved });
        } catch (e) {
            if (e.code === 413) return res.status(413).json({ ok: false, reason: e.message });
            return res.status(400).json({ ok: false, reason: String(e.message || 'المحتوى غير صالح') });
        }
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'error') });
    }
});

// POST /api/engine/datasets  { name, kind, content }
router.post('/datasets', optionalAuth, async (req, res) => {
    try {
        await ensureTable();
        const b = req.body || {};
        const name = (b.name || 'بيانات').toString().slice(0, 160);
        let kind = (b.kind || '').toString().toLowerCase();
        const content = (b.content || '').toString();
        if (!['geojson', 'csv'].includes(kind)) kind = /^\s*[{[]/.test(content) ? 'geojson' : 'csv';
        if (!content) return res.status(400).json({ ok: false, reason: 'empty content' });
        if (Buffer.byteLength(content, 'utf8') > MAX_DATASET_BYTES) return res.status(413).json({ ok: false, reason: `الملفّ كبيرٌ جداً للرفع المباشر (الحدّ ${Math.floor(MAX_DATASET_BYTES / 1048576)}MB) — سيُضاف الرفع الكبير قريباً عبر التخزين السحابيّ.` });
        try {
            const saved = await createDatasetFromContent({ name, kind, content, ownerId: ownerOf(req) });
            return res.json({ ok: true, dataset: saved });
        } catch (e) {
            if (e.code === 413) return res.status(413).json({ ok: false, reason: e.message });
            return res.status(400).json({ ok: false, reason: String(e.message || 'GeoJSON غير صالح.') });
        }
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'db error') });
    }
});

// GET /api/engine/datasets  — قائمة
router.get('/datasets', optionalAuth, async (req, res) => {
    try {
        await ensureTable();
        const ownerId = ownerOf(req);
        const r = ownerId
            ? await pool.query(`SELECT slug, name, kind, feature_count, url, meta, created_at FROM engine_datasets WHERE owner_id=$1 ORDER BY id DESC LIMIT 100`, [ownerId])
            : await pool.query(`SELECT slug, name, kind, feature_count, url, meta, created_at FROM engine_datasets WHERE owner_id IS NULL ORDER BY id DESC LIMIT 50`);
        return res.json({ ok: true, datasets: r.rows });
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'db error'), datasets: [] });
    }
});

// GET /api/engine/datasets/:slug/data  — تقديم المحتوى (CORS) لتجلبه التطبيقات المولَّدة
router.get('/datasets/:slug/data', async (req, res) => {
    try {
        await ensureTable();
        const r = await pool.query(`SELECT kind, content, url FROM engine_datasets WHERE slug=$1`, [req.params.slug]);
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cache-Control', 'public, max-age=120');
        if (!r.rows.length) return res.status(404).json({ error: 'not found' });
        const d = r.rows[0];
        if (d.kind === 'vector' || d.kind === 'geotiff') {
            const api = d.kind === 'vector' ? `${DATA_API_V}/${req.params.slug}/features?limit=1000` : null;
            return res.status(409).json({ error: 'بياناتٌ ضخمة تُخدَم من خادم الخرائط', use: d.kind === 'vector' ? 'PNVector' : 'PNRaster', api });
        }
        res.setHeader('Content-Type', d.kind === 'geojson' ? 'application/geo+json; charset=utf-8' : 'text/csv; charset=utf-8');
        let body = d.content || '';
        // الملفّات الكبيرة محتواها في R2 لا في قاعدة البيانات — اجلبه من هناك حتى لا يعود فارغاً
        if (!body && d.url) { try { const rr = await fetch(d.url); if (rr.ok) body = await rr.text(); } catch { /* */ } }
        return res.send(body);
    } catch (err) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        return res.status(500).json({ error: String(err.message || 'error') });
    }
});

// GET /api/engine/datasets/:slug/tiles/:z/:x/:y.pbf  — تايلز متّجهة (MVT) للـGeoJSON الكبير (CORS)
router.get('/datasets/:slug/tiles/:z/:x/:y', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    try {
        const z = parseInt(req.params.z, 10), x = parseInt(req.params.x, 10), y = parseInt(req.params.y, 10);
        if (![z, x, y].every(Number.isFinite) || z < 0 || z > 24) return res.status(400).end();
        await ensureTable();
        const entry = await getTileIndex(req.params.slug);
        res.setHeader('Content-Type', 'application/x-protobuf');
        res.setHeader('Cache-Control', 'public, max-age=600');
        if (!entry) return res.status(404).end();
        const tile = entry.index.getTile(z, x, y);
        if (!tile || !tile.features || !tile.features.length) return res.status(204).end();
        const buf = vtpbf.fromGeojsonVt({ data: tile }, { version: 2 });
        return res.status(200).send(Buffer.from(buf));
    } catch (err) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        return res.status(500).end();
    }
});

// DELETE /api/engine/datasets/:slug
router.delete('/datasets/:slug', optionalAuth, async (req, res) => {
    try {
        await ensureTable();
        const cur = await pool.query(`SELECT owner_id FROM engine_datasets WHERE slug=$1`, [req.params.slug]);
        if (cur.rows.length && cur.rows[0].owner_id && String(cur.rows[0].owner_id) !== String(ownerOf(req))) return res.status(403).json({ ok: false, reason: 'forbidden' });
        await pool.query(`DELETE FROM engine_datasets WHERE slug=$1`, [req.params.slug]);
        return res.json({ ok: true });
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'db error') });
    }
});

/* ============================ إعداد الدفع (عامّ) ============================ */
// GET /api/engine/billing-config — قيمٌ عامّة لتهيئة Paddle.js في المتصفّح
router.get('/templates', (req, res) => {
    res.json({ ok: true, templates: TEMPLATES });
});

router.get('/billing-config', (req, res) => {
    res.json({
        ok: true,
        provider: GUMROAD_PRODUCT_URL ? 'gumroad' : (process.env.PADDLE_CLIENT_TOKEN ? 'paddle' : 'none'),
        gumroadUrl: GUMROAD_PRODUCT_URL,
        token: process.env.PADDLE_CLIENT_TOKEN || '',
        priceId: process.env.PADDLE_PRO_PRICE || '',
        env: process.env.PADDLE_ENV || 'production'
    });
});

/* ============================ Gumroad Webhook (Ping) ============================ */
// POST /api/engine/gumroad/webhook — يُفعّل Pro عند الشراء؛ يتجدّد مع كلّ دفعة، وينتهي تلقائياً عند توقّف الدفع
router.post('/gumroad/webhook', async (req, res) => {
    try {
        const b = req.body || {};
        if (GUMROAD_SELLER_ID && b.seller_id && String(b.seller_id) !== String(GUMROAD_SELLER_ID)) return res.status(401).json({ ok: false, reason: 'bad seller' });
        await ensureTable();

        // تحديد المستخدم: من url_params.ident المُمرَّر وقت الدفع، أو بالبريد
        let ident = (b.url_params && (b.url_params.ident || b.url_params.Ident)) ? String(b.url_params.ident || b.url_params.Ident) : null;
        const email = b.email || b.purchaser_email || null;
        if (!ident && email) { try { const u = await pool.query('SELECT id FROM users WHERE lower(email)=lower($1) LIMIT 1', [email]); if (u.rows.length) ident = 'u:' + u.rows[0].id; } catch { /* */ } }
        if (!ident) return res.status(200).json({ ok: true, note: 'no ident — تعذّر الربط' });

        // تحقّق اختياريّ من صحّة البيع عبر واجهة Gumroad
        if (GUMROAD_ACCESS_TOKEN && b.sale_id) {
            try {
                const v = await httpGetText(`https://api.gumroad.com/v2/sales/${encodeURIComponent(b.sale_id)}?access_token=${encodeURIComponent(GUMROAD_ACCESS_TOKEN)}`, 15000, 500000);
                const vj = JSON.parse(v.body);
                if (!vj || vj.success !== true) return res.status(200).json({ ok: true, note: 'unverified' });
            } catch { /* لو فشل التحقّق نُكمل بحذر اعتماداً على seller_id */ }
        }

        const refunded = b.refunded === 'true' || b.disputed === 'true' || b.chargebacked === 'true';
        if (refunded) {
            await pool.query(`UPDATE engine_accounts SET plan='free', allowance_micro=$2 WHERE ident=$1`, [ident, FREE_MICRO]);
            return res.json({ ok: true, downgraded: true });
        }

        // تفاصيل البيع (المبلغ بالسنت + العملة) — لصفحة إدارة الدفع
        const priceCents = Number.isFinite(+b.price) ? Math.round(+b.price) : null;
        const currency = (b.currency || 'usd').toString().toUpperCase();

        // تفعيل Pro ~33 يوماً (يتجدّد مع كلّ دفعة شهريّة؛ وينتهي تلقائياً إن توقّف الدفع)
        const periodEnd = new Date(Date.now() + 33 * 24 * 60 * 60 * 1000).toISOString();
        await pool.query(
            `INSERT INTO engine_accounts (ident, plan, allowance_micro, used_micro, period_end, paddle_sub, email, provider, price_cents, currency, last_sale_at, updated_at)
             VALUES ($1,'pro',$2,0,$3,$4,$5,'gumroad',$6,$7,now(),now())
             ON CONFLICT (ident) DO UPDATE SET plan='pro', allowance_micro=$2, used_micro=0, period_end=$3, paddle_sub=COALESCE($4, engine_accounts.paddle_sub), email=COALESCE($5, engine_accounts.email), provider='gumroad', price_cents=COALESCE($6, engine_accounts.price_cents), currency=COALESCE($7, engine_accounts.currency), last_sale_at=now(), updated_at=now()`,
            [ident, PRO_MICRO, periodEnd, b.subscription_id || b.sale_id || null, email, priceCents, currency]);
        return res.json({ ok: true });
    } catch (err) {
        return res.status(200).json({ ok: false, reason: String(err.message || 'error') });
    }
});

/* ============================ الرصيد (balance) ============================ */
// GET /api/engine/balance — رصيد المستخدم الحاليّ على المفتاح المشترك
router.get('/balance', optionalAuth, async (req, res) => {
    try {
        await ensureTable();
        const acct = await getAccount(identOf(req));
        return res.json({ ok: true, balance: balanceOf(acct) });
    } catch (err) {
        return res.json({ ok: false, reason: String(err.message || 'error') });
    }
});

/* ============================ Paddle Webhook ============================ */
function verifyPaddle(sigHeader, raw, secret) {
    try {
        const parts = {};
        String(sigHeader || '').split(';').forEach((kv) => { const i = kv.indexOf('='); if (i > 0) parts[kv.slice(0, i)] = kv.slice(i + 1); });
        if (!parts.ts || !parts.h1) return false;
        const digest = crypto.createHmac('sha256', secret).update(parts.ts + ':' + raw).digest('hex');
        const a = Buffer.from(digest), b = Buffer.from(parts.h1);
        return a.length === b.length && crypto.timingSafeEqual(a, b);
    } catch { return false; }
}

// POST /api/engine/webhook  (Paddle Billing) — خامِلٌ حتى ضبط PADDLE_WEBHOOK_SECRET
router.post('/webhook', async (req, res) => {
    try {
        if (!PADDLE_WEBHOOK_SECRET) return res.status(200).json({ ok: true, dormant: true });
        const raw = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
        if (!verifyPaddle(req.headers['paddle-signature'], raw, PADDLE_WEBHOOK_SECRET)) return res.status(401).json({ ok: false, reason: 'bad signature' });
        await ensureTable();

        const ev = req.body || {}; const type = ev.event_type || ''; const data = ev.data || {};
        const email = data.customer?.email || data.billing_details?.email || data.customer_email || null;
        let ident = data.custom_data?.ident || null;
        if (!ident && email) { const u = await pool.query('SELECT id FROM users WHERE lower(email)=lower($1) LIMIT 1', [email]); if (u.rows.length) ident = 'u:' + u.rows[0].id; }

        if (/^subscription\.(created|updated|activated)$/.test(type) || type === 'transaction.completed') {
            if (ident) {
                const periodEnd = data.current_billing_period?.ends_at || data.next_billed_at || null;
                const sub = data.subscription_id || data.id || null;
                await pool.query(
                    `INSERT INTO engine_accounts (ident, plan, allowance_micro, used_micro, period_end, paddle_sub, email, updated_at)
                     VALUES ($1,'pro',$2,0,$3,$4,$5,now())
                     ON CONFLICT (ident) DO UPDATE SET plan='pro', allowance_micro=$2, used_micro=0, period_end=$3, paddle_sub=$4, email=COALESCE($5, engine_accounts.email), updated_at=now()`,
                    [ident, PRO_MICRO, periodEnd, sub, email]);
            }
        } else if (type === 'subscription.canceled' || type === 'subscription.paused') {
            const sub = data.id || data.subscription_id || null;
            if (sub) await pool.query(`UPDATE engine_accounts SET plan='free', allowance_micro=$2 WHERE paddle_sub=$1`, [sub, FREE_MICRO]);
        }
        return res.json({ ok: true });
    } catch (err) {
        return res.status(200).json({ ok: false, reason: String(err.message || 'error') });
    }
});

/* ============================ إدارة الدفع (للأدمن) ============================ */
// GET /api/engine/admin/payments — قائمة المشتركين ومن دفع + تفاصيله والمبالغ
/* ============================ تطبيقات المستخدمين (للأدمن) ============================
   قائمةٌ بكلّ المشاريع مع صاحبها — للقراءة فقط. فتحُ المشروع نفسه يمرّ على
   GET /projects/:slug العامّ، والكتابة تبقى محكومةً بـ canEdit (الأدمن لا يعدّل
   مشروعَ غيره؛ يستطيع نسخه إلى حسابه عبر fork). */
// GET /api/engine/admin/projects?q=&owner=<id|guest>&offset=&limit=
router.get('/admin/projects', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensureTable();
        const q = (req.query.q || '').toString().trim().slice(0, 120);
        const owner = (req.query.owner || '').toString().trim();
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 40));
        const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
        const where = [], vals = [];
        if (q) {
            vals.push(`%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`);
            const n = vals.length;
            where.push(`(p.title ILIKE $${n} OR p.summary ILIKE $${n} OR p.slug ILIKE $${n} OR u.username ILIKE $${n} OR u.full_name ILIKE $${n} OR u.email ILIKE $${n})`);
        }
        if (owner === 'guest') where.push('p.owner_id IS NULL');
        else if (/^\d+$/.test(owner)) { vals.push(parseInt(owner, 10)); where.push(`p.owner_id = $${vals.length}`); }
        const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
        const FROM = 'FROM engine_projects p LEFT JOIN users u ON u.id = p.owner_id';

        const list = await pool.query(
            `SELECT p.slug, p.title, p.summary, p.created_at, p.updated_at, p.public_url, p.forked_from, p.owner_id,
                    COALESCE(p.tok_in,0) AS tok_in, COALESCE(p.tok_out,0) AS tok_out,
                    octet_length(p.html) + COALESCE(octet_length(p.files::text),0) AS bytes,
                    CASE WHEN p.files IS NULL THEN 1 ELSE (SELECT count(*) FROM jsonb_object_keys(p.files)) END AS file_count,
                    u.username, u.full_name, u.email, u.profile_picture
             ${FROM} ${W} ORDER BY p.updated_at DESC NULLS LAST, p.id DESC
             LIMIT ${limit} OFFSET ${offset}`, vals);
        const cnt = await pool.query(`SELECT count(*)::int AS n ${FROM} ${W}`, vals);

        const out = {
            ok: true, total: cnt.rows[0].n, offset, limit,
            projects: list.rows.map((r) => ({
                slug: r.slug, title: r.title, summary: r.summary || '',
                created_at: r.created_at, updated_at: r.updated_at,
                public_url: r.public_url || '', forked_from: r.forked_from || null,
                bytes: Number(r.bytes) || 0, files: Number(r.file_count) || 1,
                tokens: (Number(r.tok_in) || 0) + (Number(r.tok_out) || 0),
                owner: r.owner_id ? { id: r.owner_id, name: r.full_name || r.username || `#${r.owner_id}`,
                    username: r.username || null, email: r.email || null, avatar: r.profile_picture || null } : null,
            })),
        };
        // الإحصاءاتُ وقائمةُ أصحاب المشاريع مع الصفحة الأولى فقط
        if (offset === 0) {
            const st = await pool.query(
                `SELECT count(*)::int AS projects, count(DISTINCT owner_id)::int AS users,
                        count(*) FILTER (WHERE created_at > now() - interval '7 days')::int AS week,
                        count(*) FILTER (WHERE updated_at > now() - interval '1 day')::int AS today
                 FROM engine_projects`);
            const ow = await pool.query(
                `SELECT p.owner_id, count(*)::int AS n, max(p.updated_at) AS last,
                        u.username, u.full_name, u.email, u.profile_picture
                 FROM engine_projects p LEFT JOIN users u ON u.id = p.owner_id
                 GROUP BY p.owner_id, u.username, u.full_name, u.email, u.profile_picture
                 ORDER BY n DESC, last DESC NULLS LAST LIMIT 300`);
            out.stats = st.rows[0];
            out.owners = ow.rows.map((r) => ({
                id: r.owner_id || 'guest', n: r.n, last: r.last,
                name: r.owner_id ? (r.full_name || r.username || `#${r.owner_id}`) : 'زوّار بلا حساب',
                email: r.email || null, avatar: r.profile_picture || null,
            }));
        }
        return res.json(out);
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'db error'), projects: [] });
    }
});

// حالةُ عقل المساعد الصوتيّ (HUMAIN): مُتاح؟ موقوفٌ مؤقّتاً (رصيد/ازدحام)؟ كم نداءً وكم أنفق منذ إقلاع هذه النسخة
// GET /api/engine/geomolg/status — فحصٌ بلا أسرار: حجمُ فهرس GeoMOLG، وهل يقبل خادمُ البيانات توقيعَ خدمة المحرّك
router.get('/geomolg/status', async (req, res) => {
    const DATA_API = require('../dataengine/library').DATA_API;
    const [gm, probe] = await Promise.all([gmIndex(DATA_API).catch(() => []), gmEnsure(DATA_API, '__probe__', null)]);
    res.json({ ok: true, index: gm.length, live: (await pnCatalog(DATA_API).catch(() => [])).filter((l) => l.live).length, auth: probe && probe.reason === 'not_in_index' ? 'ok' : (probe && probe.reason) || 'unknown' });
});
router.get('/admin/humain', authenticateToken, isAdmin, (req, res) => res.json({ ok: true, ...humain.status() }));

/* ============================ المساعد الصوتيّ ============================
   محادثةٌ صوتيّة تنتهي بوصفٍ في صندوق المُحرِّر — لا تبني شيئاً. العقل HUMAIN (والبديل
   OpenAI تلقائيّاً)، والصوت والسمع OpenAI. يتطلّب الدخول (الاسم من الحساب، والكلفة حقيقيّة). */
const voice = require('../engine-voice');
const VOICE_SECRET = process.env.PALNOVAA_VOICE_SECRET || process.env.JWT_SECRET || 'secret';
const voiceHits = new Map();   // حدٌّ تقريبيّ لكلّ مستخدم/ساعة (لكلّ نسخة خادم) — يمنع حلقةً عالقة من حرق الرصيد
function voiceAllow(req, kind, max) {
    const k = `${kind}:${req.user?.userId || req.user?.id || req.ip}`;
    const now = Date.now(), e = voiceHits.get(k);
    if (!e || now - e.t > 3600000) { voiceHits.set(k, { n: 1, t: now }); return true; }
    e.n++; return e.n <= max;
}
const voiceFallback = (sys, user) => quickComplete(OPENAI_KEY || keyForTask('plan'), sys, user, 900);

/* سياقُ البيانات للوكيل الصوتيّ — المصادرُ نفسُها التي يقرأها وكيلُ البناء (/agent/ask):
   كتالوجُ المعاني لطبقات المكتبة الرسميّة لهذا المكان (نسخُ البلدة المنقّحة إن وُجدت)، والمكانُ
   ومستواه (مدينة/محافظة/ملتبس)، ومفاهيمُ مواقع خريطة PalNovaa بأعدادها، وناسا. كلُّه من خبأ:
   الكتالوج 10 دقائق، التصنيفات دقيقة، والمكانُ لكلّ نصٍّ 10 دقائق ⇒ عشراتُ الملّي‑ثواني غالباً. */
const voiceTownCache = new Map();
async function voiceDataContext(history) {
    try {
        const said = (Array.isArray(history) ? history : []).filter((t) => t && t.role === 'user').slice(-8).map((t) => String(t.text || '')).join(' \n ').slice(0, 1500);
        if (!said.trim()) return '';
        const DATA_API = require('../dataengine/library').DATA_API;
        const key = said.replace(/\s+/g, ' ').trim();
        const cached = voiceTownCache.get(key);
        const townP = cached && Date.now() - cached.at < 600000 ? Promise.resolve(cached.town)
            : findTownFromText(said, null, DATA_API).catch(() => null).then((town) => { if (voiceTownCache.size > 300) voiceTownCache.clear(); voiceTownCache.set(key, { at: Date.now(), town }); return town; });
        const [rows, town, cats, gm] = await Promise.all([
            pnCatalog(DATA_API).catch(() => []),
            townP,
            require('../services/placeVocab').loadCategories(pool).catch(() => []),
            gmIndex(DATA_API).catch(() => []),
        ]);
        const gmNames = [...new Set(gmMissing(gm, rows).map((g) => g.name_ar || g.name_en).filter(Boolean))].join('، ').slice(0, 2200);
        const g = sem.govOrCity(said);
        const place = g && !g.explicit ? `ملتبس: «${g.name}» اسمُ مدينةٍ ومحافظة ولم يحدّد — اسأله أيّهما يقصد.`
            : town ? `«${town.name}» (${town.level === 'governorate' ? 'محافظة' : 'هيئة محليّة: مدينة/بلدة/قرية'})` : 'لم يُحدَّد بعد — اسأله عن المنطقة.';
        const cat = rows.length ? sem.semanticCatalog(sem.dedupe(catalogFor(rows, town && town.level !== 'governorate' ? town.id : null)), false).slice(0, 6500) : '(الكتالوج غير متاحٍ مؤقّتاً — لا تعِد بطبقاتٍ محدّدة.)';
        const pv = require('../services/placeVocab');
        const byConcept = new Map();
        for (const c of cats) for (const k of pv.conceptsOf(c.category)) byConcept.set(k.label, (byConcept.get(k.label) || 0) + (c.count || 0));
        const places = byConcept.size ? [...byConcept.entries()].sort((a, b) => b[1] - a[1]).map(([l, n]) => `${l} (${n})`).join('، ') : 'لا شيء حالياً';
        return `[بيانات PalNovaa المتاحة فعلاً]
المكان المفهوم من كلامه: ${place}
طبقات المكتبة الرسميّة (الموضوع [الجهة] — العدد — نوع الهندسة — ملاحظة):
${cat}
مواقع خريطة PalNovaa (يضيفها المستخدمون، معظمها في رام الله والبيرة): ${places}
ناسا: حرائق نشطة شبه لحظيّة، صور أقمار صناعيّة يوميّة، بيانات مناخ (حرارة/أمطار/إشعاع)، أحداث طبيعيّة.
${gmNames ? `طبقاتٌ تُجلب تلقائيّاً من GeoMOLG عند البناء (متاحةٌ أيضاً): ${gmNames}\n` : ''}بيانات المستخدم: يمكنه رفع CSV / GeoJSON / رابط ArcGIS.`;
    } catch (e) { console.warn('engine: voice data ctx', e.message); return ''; }
}

// POST /api/engine/voice/turn { history:[{role,text}], name, finalize, audio?, mime? } → { heard, say, done, prompt, audio }
// الصوتُ يأتي مع الطلب نفسه ⇒ تفريغٌ ثمّ ردٌّ في رحلةٍ واحدة (أسرع من طلبين متتاليين)
router.post('/voice/turn', authenticateToken, async (req, res) => {
    try {
        if (!OPENAI_KEY) return res.json({ ok: false, reason: 'voice_unavailable' });
        if (!voiceAllow(req, 'turn', 200)) return res.json({ ok: false, reason: 'rate_limited' });
        const b = req.body || {};
        const dv = divisions.get(b.division);
        const history = Array.isArray(b.history) ? b.history.slice(-24) : [];
        let heard = '';
        if (b.audio) {
            const b64 = String(b.audio);
            if (b64.length > 4_200_000) return res.json({ ok: false, reason: 'bad_audio' });
            const mime = /^audio\/[\w.+-]+/.test(String(b.mime || '')) ? String(b.mime).split(';')[0] : 'audio/webm';
            const lastAgent = [...history].reverse().find((t) => t && t.role === 'agent');
            try { heard = await voice.transcribe(Buffer.from(b64, 'base64'), mime, OPENAI_KEY, lastAgent && lastAgent.text, dv); }
            catch (e) { console.warn('engine: voice stt', String(e.message || e).slice(0, 160)); return res.json({ ok: false, reason: 'stt_failed' }); }
            if (heard.replace(/[\s.،؟?!]/g, '').length < 2) return res.json({ ok: true, heard: '', retry: true });
            history.push({ role: 'user', text: heard });
        }
        const data = dv ? '' : await voiceDataContext(history);   // الأقسامُ غير المكانيّة بلا كتالوج طبقات
        const r = await voice.turn({ history, name: String(b.name || '').slice(0, 60), finalize: b.finalize === true, acked: b.acked === true, fallback: voiceFallback, data, div: dv });
        if (!r) return res.json({ ok: false, reason: 'brain_failed', heard });
        res.json({ ok: true, heard, say: r.say, done: !!r.done, prompt: r.done ? r.prompt : '', brain: r.brain, slow: voice.slow(),
            audio: '/engine/voice/tts?' + voice.signTts(r.say, VOICE_SECRET) });
    } catch (e) { console.warn('engine: voice turn', e.message); res.json({ ok: false, reason: 'error' }); }
});
// POST /api/engine/voice/ack { heard, name, history } → { say, audio } — تأكيدٌ فوريّ قصير بينما يفكّر HUMAIN
router.post('/voice/ack', authenticateToken, async (req, res) => {
    try {
        if (!OPENAI_KEY) return res.json({ ok: false, reason: 'voice_unavailable' });
        if (!voiceAllow(req, 'ack', 200)) return res.json({ ok: false, reason: 'rate_limited' });
        const b = req.body || {};
        const say = await voice.ack({ heard: b.heard, name: String(b.name || '').slice(0, 60), history: Array.isArray(b.history) ? b.history.slice(-6) : [], fallback: voiceFallback });
        res.json({ ok: true, say, audio: '/engine/voice/tts?' + voice.signTts(say, VOICE_SECRET) });
    } catch (e) { console.warn('engine: voice ack', e.message); res.json({ ok: false, reason: 'error' }); }
});
// POST /api/engine/voice/prompt { history, name, draft } → { prompt } — الوصفُ النهائيّ بقلم HUMAIN (والمسوّدةُ احتياطاً)
router.post('/voice/prompt', authenticateToken, async (req, res) => {
    try {
        if (!voiceAllow(req, 'prompt', 40)) return res.json({ ok: true, prompt: String(req.body?.draft || '') });
        const b = req.body || {};
        const dv = divisions.get(b.division);
        const data = dv ? '' : await voiceDataContext(b.history);
        const r = await voice.writePrompt({ history: b.history, name: String(b.name || '').slice(0, 60), draft: String(b.draft || '').slice(0, 2400), data, div: dv });
        res.json({ ok: true, prompt: r.prompt, brain: r.brain });
    } catch (e) { console.warn('engine: voice prompt', e.message); res.json({ ok: true, prompt: String(req.body?.draft || '') }); }
});
// GET /api/engine/voice/tts?d&e&s — رابطٌ موقَّع (عنصر <audio> لا يرسل ترويسة الدخول)
router.get('/voice/tts', async (req, res) => {
    const text = voice.verifyTts(req.query || {}, VOICE_SECRET);
    if (!text) return res.status(403).json({ ok: false, reason: 'bad_signature' });
    if (!OPENAI_KEY) return res.status(503).json({ ok: false, reason: 'voice_unavailable' });
    await voice.streamTts(res, text, OPENAI_KEY);
});
// POST /api/engine/voice/stt { audio: base64, mime } → { text }
router.post('/voice/stt', authenticateToken, async (req, res) => {
    try {
        if (!OPENAI_KEY) return res.json({ ok: false, reason: 'voice_unavailable' });
        if (!voiceAllow(req, 'stt', 220)) return res.json({ ok: false, reason: 'rate_limited' });
        const b64 = String(req.body?.audio || '');
        if (!b64 || b64.length > 4_200_000) return res.json({ ok: false, reason: 'bad_audio' });
        const mime = /^audio\/[\w.+-]+/.test(String(req.body?.mime || '')) ? String(req.body.mime).split(';')[0] : 'audio/webm';
        const text = await voice.transcribe(Buffer.from(b64, 'base64'), mime, OPENAI_KEY, String(req.body?.hint || '').slice(0, 300), divisions.get(req.body?.division));
        res.json({ ok: true, text });
    } catch (e) { console.warn('engine: voice stt', String(e.message || e).slice(0, 160)); res.json({ ok: false, reason: 'stt_failed' }); }
});

router.get('/admin/payments', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensureTable();
        const r = await pool.query(
            `SELECT a.ident, a.plan, a.email AS billing_email, a.provider, a.price_cents, a.currency,
                    a.period_end, a.last_sale_at, a.paddle_sub, a.updated_at,
                    u.id AS user_id, u.username, u.full_name, u.email AS user_email
             FROM engine_accounts a
             LEFT JOIN users u ON a.ident = ('u:' || u.id::text)
             WHERE a.plan = 'pro' OR a.last_sale_at IS NOT NULL OR a.paddle_sub IS NOT NULL
             ORDER BY a.last_sale_at DESC NULLS LAST, a.updated_at DESC
             LIMIT 500`
        );
        const now = Date.now();
        const rows = r.rows.map((x) => {
            const active = x.plan === 'pro' && (!x.period_end || new Date(x.period_end).getTime() > now);
            return {
                ident: x.ident,
                userId: x.user_id || null,
                name: x.full_name || x.username || null,
                email: x.user_email || x.billing_email || null,
                plan: x.plan,
                active,
                provider: x.provider || (x.paddle_sub ? 'paddle' : null),
                amount: x.price_cents != null ? +(x.price_cents / 100).toFixed(2) : null,
                currency: x.currency || (x.price_cents != null ? 'USD' : null),
                subscriptionId: x.paddle_sub || null,
                lastSaleAt: x.last_sale_at || null,
                periodEnd: x.period_end || null,
                updatedAt: x.updated_at || null
            };
        });
        // ملخّصٌ سريع
        const activeCount = rows.filter((x) => x.active).length;
        const revenueUsd = +rows.reduce((s, x) => s + (x.currency === 'USD' || !x.currency ? (x.amount || 0) : 0), 0).toFixed(2);
        // المحصَّلُ بالشيكل من التحويلات المحلّيّة — مجموعُ كلّ الطلبات الموافَق عليها، لا آخرُ دفعةٍ لكلّ حساب
        let revenueIls = 0;
        try { await ensurePay(); revenueIls = +Number((await pool.query(`SELECT COALESCE(sum(amount_ils),0) s FROM engine_pay_requests WHERE status='approved'`)).rows[0].s).toFixed(2); } catch { /* */ }
        return res.json({ ok: true, count: rows.length, activeCount, revenueUsd, revenueIls, rows });
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'error') });
    }
});

/* ============================ تطبيقُ سطح المكتب (Windows) ============================
   المثبّتُ يُنشر في GitHub Releases (المستودع عامّ) — ومن هناك يأخذ التطبيقُ تحديثاتِه أيضاً.
   هنا نقرأ آخرَ إصدارٍ مرّةً كلّ عشر دقائق (حدُّ GitHub لغير الموثَّقين 60 طلباً/ساعة)،
   فتعرض صفحةُ الدخول النسخةَ والحجم الحقيقيّين، ويبقى رابطُ التنزيل ثابتاً مهما تغيّرت النسخة. */
const DESKTOP_REPO = process.env.PALNOVAA_DESKTOP_REPO || 'MohammedAnwar18/AGQ-Map';
let desktopCache = { at: 0, data: null };
async function latestDesktop() {
    if (desktopCache.data && Date.now() - desktopCache.at < 10 * 60 * 1000) return desktopCache.data;
    const r = await fetch(`https://api.github.com/repos/${DESKTOP_REPO}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'PalNovaa-Engine' }, signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    const j = await r.json();
    const exe = (j.assets || []).find((a) => /^PalNovaa-Engine-Setup-[\d.]+\.exe$/i.test(a.name));
    if (!exe) throw new Error('no installer asset');
    desktopCache = { at: Date.now(), data: {
        version: String(j.tag_name || '').replace(/^v/, ''), url: exe.browser_download_url, size: exe.size,
        publishedAt: j.published_at, name: exe.name,
    } };
    return desktopCache.data;
}
// GET /api/engine/desktop/latest — بياناتُ آخر إصدار (لصفحة الدخول)
router.get('/desktop/latest', async (req, res) => {
    try { res.set('Cache-Control', 'public, max-age=300'); return res.json({ ok: true, ...(await latestDesktop()) }); }
    catch (err) { return res.json({ ok: false, reason: String(err.message || 'error') }); }
});
// GET /api/engine/desktop/download — رابطٌ ثابتٌ يحوّل إلى مثبّت آخر إصدار
router.get('/desktop/download', async (req, res) => {
    try { const d = await latestDesktop(); return res.redirect(302, d.url); }
    catch { return res.redirect(302, `https://github.com/${DESKTOP_REPO}/releases/latest`); }
});

/* ============================ الدفع المحلّيّ (Reflect / iBuraq) ============================
   المشترك يحوّل 25₪ إلى رقم PalNovaa عبر Reflect أو iBuraq، ثمّ يرسل طلباً فيه بريدُ حسابه والرقمُ
   الذي حوّل منه. الأدمن يطابق التحويلَ الواصل مع الطلب من «إدارة الدفع» ويوافق ← تُفعَّل Pro فوراً.
   المشترك لا يرى إلّا «قيد المعالجة» ثمّ «فُعِّلت» — لا شيء في واجهته يقول إنّ التفعيل يدويّ. */
const PAY = {
    to: process.env.PALNOVAA_PAY_PHONE || '0595723393',
    ils: Number(process.env.PALNOVAA_PRO_ILS || 25),
    usd: Number(process.env.PALNOVAA_PRO_USD_PRICE || 7),
    days: 30,
    // باقةُ Pro لمرّةٍ واحدة (بلا اشتراكٍ شهريّ): مشاريع + تعديلات تُضاف للرصيد
    pro: CREDITS.pro, topup: CREDITS.topup,
    contact: process.env.PALNOVAA_CONTACT_EMAIL || 'palnovaa.contact@gmail.com',
    methods: { reflect: 'Reflect', iburaq: 'iBuraq' },
};
let payReady = null;
function ensurePay() {
    if (!payReady) {
        payReady = (async () => {
            await ensureTable();
            await pool.query(`
                CREATE TABLE IF NOT EXISTS engine_pay_requests (
                    id SERIAL PRIMARY KEY,
                    ident TEXT NOT NULL,
                    user_id INTEGER,
                    email TEXT NOT NULL,
                    phone TEXT NOT NULL,
                    method TEXT NOT NULL,
                    amount_ils NUMERIC(10,2) NOT NULL,
                    reference TEXT,
                    status TEXT NOT NULL DEFAULT 'pending',
                    admin_note TEXT,
                    created_at TIMESTAMPTZ DEFAULT now(),
                    decided_at TIMESTAMPTZ
                );`);
            await pool.query(`ALTER TABLE engine_pay_requests ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'pro', ADD COLUMN IF NOT EXISTS packs INTEGER NOT NULL DEFAULT 1`);
            await pool.query(`CREATE INDEX IF NOT EXISTS engine_pay_requests_ident_idx ON engine_pay_requests (ident, created_at DESC)`);
            await pool.query(`CREATE INDEX IF NOT EXISTS engine_pay_requests_status_idx ON engine_pay_requests (status, created_at DESC)`);
            // رقمُ الفاتورة: يُولَّد عند التفعيل (عشوائيّ فريد) ويبقى ثابتاً لإعادة الإرسال
            await pool.query(`ALTER TABLE engine_pay_requests ADD COLUMN IF NOT EXISTS invoice_no TEXT`);
            await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS engine_pay_requests_invoice_idx ON engine_pay_requests (invoice_no) WHERE invoice_no IS NOT NULL`);
        })().catch((e) => { payReady = null; throw e; });
    }
    return payReady;
}
// رقمٌ فلسطينيّ: 05XXXXXXXX أو بالمفتاح الدوليّ 970/972 (وأرقامٌ عربيّةٌ مقبولة) — يُحفظ دائماً 05XXXXXXXX
function normPhone(v) {
    let d = String(v || '').replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/\D/g, '');
    if (/^(00)?(970|972)5\d{8}$/.test(d)) d = '0' + d.replace(/^(00)?(970|972)/, '');
    return /^05\d{8}$/.test(d) ? d : null;
}
const PAY_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const escHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const payRow = (r) => ({
    id: r.id, status: r.status, email: r.email, phone: r.phone, method: r.method,
    methodName: PAY.methods[r.method] || r.method, amountIls: Number(r.amount_ils), reference: r.reference || '',
    kind: r.kind === 'topup' ? 'topup' : 'pro', packs: Number(r.packs) || 1,
    edits: r.kind === 'topup' ? (Number(r.packs) || 1) * PAY.topup.edits : PAY.pro.edits, projects: r.kind === 'topup' ? 0 : PAY.pro.projects,
    createdAt: r.created_at, decidedAt: r.decided_at, invoiceNo: r.invoice_no || null,
});
const mailShell = (title, body) => `<!doctype html><html dir="rtl" lang="ar"><body style="margin:0;background:#0E1114;font-family:Tahoma,Arial,sans-serif;direction:rtl;text-align:right">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#151A20;border:1px solid #262C34;border-radius:14px">
<tr><td style="padding:22px 26px;border-bottom:1px solid #262C34;color:#E07B39;font-weight:700;font-size:15px">PalNovaa Engine</td></tr>
<tr><td style="padding:26px;color:#E9E2DA;font-size:15px;line-height:1.9"><h2 style="margin:0 0 14px;font-size:20px;color:#fff">${title}</h2>${body}</td></tr>
<tr><td style="padding:16px 26px;border-top:1px solid #262C34;color:#7A828C;font-size:12px">للاستفسار: ${PAY.contact}</td></tr>
</table></td></tr></table></body></html>`;
const sendMailSafe = (opts) => { try { require('../utils/emailService').sendEmail(opts).catch(() => {}); } catch { /* */ } };

/* ---------- الفاتورة ----------
   رقمٌ عشوائيّ فريد PN-YYMM-XXXXXX (حروفٌ بلا التباس: لا 0/O ولا 1/I)، وبريدٌ بشكل فاتورةٍ ورقيّة:
   جداولُ وأنماطٌ مضمّنة فقط (Gmail/Outlook يحذفان <style>)، RTL، وشعار الموقع. */
const INV_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function genInvoiceNo() {
    const d = new Date();
    const ym = String(d.getUTCFullYear()).slice(2) + String(d.getUTCMonth() + 1).padStart(2, '0');
    let s = '';
    for (const b of crypto.randomBytes(6)) s += INV_ALPHA[b % INV_ALPHA.length];
    return `PN-${ym}-${s}`;
}
const INV_METHODS = { ...PAY.methods, admin: 'منحة من الإدارة', cash: 'نقداً', bank: 'تحويل بنكيّ' };
const invDate = (d) => { try { return new Date(d || Date.now()).toLocaleDateString('ar-EG-u-nu-latn', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Jerusalem' }); } catch { return new Date(d || Date.now()).toISOString().slice(0, 10); } };
const ils = (n) => `${Number(n || 0).toFixed(2)} ₪`;
function invoiceMail(p, name) {
    const isTop = p.kind === 'topup';
    const packs = Number(p.packs) || 1;
    const amount = Number(p.amount_ils) || 0;
    const free = amount <= 0;
    const no = escHtml(p.invoice_no);
    const who = escHtml(name || String(p.email).split('@')[0]);
    // العنوان عربيٌّ بكلمةٍ لاتينيّةٍ واحدة على الأكثر (خلطُ جملٍ لاتينيّة مع أرقام يقلب ترتيب العرض في RTL)
    const desc = isTop ? 'شحن تعديلات' : 'باقة Pro';
    const descSub = isTop
        ? `${packs * PAY.topup.edits} تعديلات إضافيّة · رصيدٌ يُضاف لحسابك ولا ينتهي بمدّة`
        : `${PAY.pro.projects} مشاريع جديدة · ${PAY.pro.edits} تعديلاً · رصيدٌ لا ينتهي بمدّة`;
    const unit = isTop ? amount / packs : amount;
    const qty = isTop ? packs : 1;
    const method = escHtml(INV_METHODS[p.method] || p.method || '—');
    const C = { ink: '#1B1F24', mute: '#6B7280', line: '#E7E2DC', brand: '#E07B39', soft: '#FBF7F3' };
    const td = `padding:12px 14px;border-bottom:1px solid ${C.line};font-size:14px;color:${C.ink}`;
    const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>فاتورة ${no}</title></head>
<body style="margin:0;padding:0;background:#EEEAE5;font-family:Tahoma,'Segoe UI',Arial,sans-serif;direction:rtl;text-align:right;color:${C.ink}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEEAE5"><tr><td align="center" style="padding:32px 10px">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background:#FFFFFF;border-radius:16px;overflow:hidden;box-shadow:0 6px 24px rgba(27,31,36,.08)">
  <tr><td style="height:6px;background:${C.brand};font-size:0;line-height:0">&nbsp;</td></tr>
  <tr><td style="padding:28px 32px 20px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td valign="middle" style="text-align:right">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td valign="middle"><img src="https://palnovaa.com/logo.png" width="48" height="48" alt="PalNovaa" style="display:block;border:0;border-radius:12px"></td>
          <td valign="middle" style="padding-right:12px"><div style="font-size:19px;font-weight:700;color:${C.ink}">PalNovaa</div><div style="font-size:12px;color:${C.mute}">PalNovaa Engine · palnovaa.com</div></td>
        </tr></table>
      </td>
      <td valign="middle" style="text-align:left">
        <div style="font-size:26px;font-weight:700;color:${C.ink};letter-spacing:.5px">فاتورة</div>
        <div style="font-size:12px;color:${C.mute};margin-top:2px">INVOICE</div>
      </td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:0 32px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.soft};border:1px solid ${C.line};border-radius:12px"><tr>
      <td valign="top" style="padding:16px 18px;width:50%">
        <div style="font-size:11px;color:${C.mute};margin-bottom:6px">فاتورة إلى</div>
        <div style="font-size:16px;font-weight:700;color:${C.ink}">${who}</div>
        <div style="font-size:13px;color:${C.mute};margin-top:3px;text-align:right;word-break:break-all"><span dir="ltr">${escHtml(p.email)}</span></div>
      </td>
      <td valign="top" style="padding:16px 18px;border-right:1px solid ${C.line}">
        <table role="presentation" cellpadding="0" cellspacing="0" style="font-size:13px">
          <tr><td style="color:${C.mute};padding:2px 0 2px 12px">رقم الفاتورة</td><td style="font-weight:700;font-family:Consolas,Menlo,monospace;color:${C.ink}" dir="ltr">${no}</td></tr>
          <tr><td style="color:${C.mute};padding:2px 0 2px 12px">التاريخ</td><td style="color:${C.ink}">${invDate(p.decided_at || p.created_at)}</td></tr>
          <tr><td style="color:${C.mute};padding:2px 0 2px 12px">الحالة</td><td><span style="display:inline-block;background:${free ? '#EEF2FF' : '#E8F6EE'};color:${free ? '#4338CA' : '#127A45'};font-size:12px;font-weight:700;padding:2px 10px;border-radius:99px">${free ? 'منحة' : 'مدفوعة'}</span></td></tr>
        </table>
      </td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:24px 32px 6px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
      <tr>
        <th align="right" style="padding:10px 14px;background:${C.ink};color:#fff;font-size:12px;font-weight:700;border-radius:0 8px 8px 0">الوصف</th>
        <th align="center" style="padding:10px 14px;background:${C.ink};color:#fff;font-size:12px;font-weight:700;width:1%;white-space:nowrap">الكمّيّة</th>
        <th align="left" style="padding:10px 14px;background:${C.ink};color:#fff;font-size:12px;font-weight:700;width:1%;white-space:nowrap;border-radius:8px 0 0 8px">المبلغ</th>
      </tr>
      <tr>
        <td style="${td}"><div style="font-weight:700">${desc} <span style="font-weight:400;color:${C.mute};font-size:12px">— PalNovaa Engine</span></div><div style="font-size:12px;color:${C.mute};margin-top:3px">${descSub}</div></td>
        <td align="center" style="${td}">${qty}</td>
        <td align="left" style="${td};white-space:nowrap" dir="ltr">${free ? '—' : ils(unit * qty)}</td>
      </tr>
    </table>
  </td></tr>
  <tr><td style="padding:6px 32px 8px">
    <table role="presentation" cellpadding="0" cellspacing="0" align="left" style="min-width:250px;font-size:14px">
      <tr><td style="padding:6px 0;color:${C.mute}">المجموع الفرعيّ</td><td align="left" style="padding:6px 0" dir="ltr">${ils(amount)}</td></tr>
      <tr><td style="padding:6px 0;color:${C.mute};border-bottom:1px solid ${C.line}">الخصم</td><td align="left" style="padding:6px 0;border-bottom:1px solid ${C.line}" dir="ltr">${ils(0)}</td></tr>
      <tr><td style="padding:12px 0 4px;font-weight:700;font-size:16px">الإجمالي</td><td align="left" style="padding:12px 0 4px;font-weight:700;font-size:20px;color:${C.brand}" dir="ltr">${free ? 'مجّاناً' : ils(amount)}</td></tr>
    </table>
  </td></tr>
  <tr><td style="padding:10px 32px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px dashed ${C.line}"><tr>
      <td style="padding:14px 0 0;font-size:13px;color:${C.mute}">طريقة الدفع: <b style="color:${C.ink}">${method}</b>${p.reference ? ` · المرجع: <span dir="ltr">${escHtml(p.reference)}</span>` : ''}</td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:24px 32px 8px">
    <div style="font-size:15px;color:${C.ink};line-height:1.9">شكراً لك يا <b>${who}</b> 🌿 — ${isTop ? 'أُضيفت التعديلات إلى رصيدك' : 'فُعِّلت باقة Pro على حسابك'} وأصبحت جاهزةً للاستخدام الآن.</div>
  </td></tr>
  <tr><td style="padding:10px 32px 28px">
    <a href="https://palnovaa.com/palnovaa-engine" style="display:inline-block;background:${C.brand};color:#1A0D04;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:700;font-size:14px">ابدأ البناء ←</a>
  </td></tr>
  <tr><td style="padding:16px 32px;background:${C.soft};border-top:1px solid ${C.line};font-size:12px;color:${C.mute};line-height:1.8">
    PalNovaa — منصّة نظم المعلومات الجغرافيّة · فلسطين<br>
    للاستفسار عن هذه الفاتورة: <a href="mailto:${PAY.contact}" style="color:${C.brand};text-decoration:none" dir="ltr">${PAY.contact}</a> — اذكر رقم الفاتورة <span dir="ltr">${no}</span>
  </td></tr>
</table>
<div style="font-size:11px;color:#9A948D;margin-top:14px">هذه فاتورةٌ إلكترونيّة صادرة عن PalNovaa ولا تحتاج توقيعاً.</div>
</td></tr></table></body></html>`;
    const text = [
        `فاتورة PalNovaa — ${p.invoice_no}`,
        `إلى: ${name || p.email} <${p.email}>`,
        `التاريخ: ${invDate(p.decided_at || p.created_at)}`,
        `البند: ${desc} (${descSub}) × ${qty}`,
        `الإجمالي: ${free ? 'مجّاناً (منحة)' : ils(amount)}`,
        `طريقة الدفع: ${INV_METHODS[p.method] || p.method}`,
        '', 'ابدأ البناء: https://palnovaa.com/palnovaa-engine', `للاستفسار: ${PAY.contact}`,
    ].join('\n');
    const subject = `فاتورة ${p.invoice_no} — ${isTop ? 'شحن تعديلات' : 'باقة Pro'} · PalNovaa`;
    return { subject, html, text };
}
// يُعيد وعداً بـ true/false (هل خرج البريد فعلاً) — المسارات التي لا تنتظره لا تتأثّر بفشله
async function sendInvoice(p, name) {
    if (!p || !p.invoice_no || !PAY_EMAIL_RE.test(String(p.email || ''))) return false;
    try {
        const m = invoiceMail(p, name);
        return !!(await require('../utils/emailService').sendEmail({ to: p.email, fromName: 'PalNovaa', replyTo: PAY.contact, ...m }));
    } catch { return false; }
}

// GET /api/engine/pay/info — بياناتُ التحويل العامّة (الرقم والسعر والطرق)
router.get('/pay/info', (req, res) => {
    res.json({ ok: true, to: PAY.to, ils: PAY.ils, usd: PAY.usd, days: PAY.days, contact: PAY.contact,
        free: CREDITS.free, pro: PAY.pro, topup: PAY.topup,
        methods: Object.entries(PAY.methods).map(([id, name]) => ({ id, name })) });
});

// GET /api/engine/pay/mine — آخرُ طلبٍ للمستخدم وحالةُ خطّته
router.get('/pay/mine', authenticateToken, async (req, res) => {
    try {
        await ensurePay();
        const ident = identOf(req);
        const r = await pool.query('SELECT * FROM engine_pay_requests WHERE ident=$1 ORDER BY created_at DESC LIMIT 1', [ident]);
        const acct = await getAccount(ident);
        return res.json({ ok: true, request: r.rows[0] ? payRow(r.rows[0]) : null, plan: acct.plan, periodEnd: acct.period_end || null, balance: balanceOf(acct) });
    } catch (err) { return res.status(500).json({ ok: false, reason: String(err.message || 'error') }); }
});

// POST /api/engine/pay/request — { email, phone, method, reference? }
router.post('/pay/request', authenticateToken, async (req, res) => {
    try {
        await ensurePay();
        const ident = identOf(req);
        const userId = ownerOf(req);
        const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 200);
        const phone = normPhone(req.body?.phone);
        const method = String(req.body?.method || '').toLowerCase();
        const reference = String(req.body?.reference || '').trim().slice(0, 80) || null;
        const kind = req.body?.kind === 'topup' ? 'topup' : 'pro';
        const packs = kind === 'topup' ? Math.min(PAY.topup.maxPacks, Math.max(1, parseInt(req.body?.packs, 10) || 1)) : 1;
        const amount = kind === 'topup' ? packs * PAY.topup.ils : PAY.ils;
        const what = kind === 'topup' ? `شحن ${packs * PAY.topup.edits} تعديلات` : `باقة Pro (${PAY.pro.projects} مشاريع · ${PAY.pro.edits} تعديلاً)`;
        if (!PAY_EMAIL_RE.test(email)) return res.status(400).json({ ok: false, reason: 'أدخل بريداً إلكترونيّاً صحيحاً' });
        if (!phone) return res.status(400).json({ ok: false, reason: 'أدخل رقم الهاتف الذي حوّلت منه بصيغة 05XXXXXXXX' });
        if (!Object.prototype.hasOwnProperty.call(PAY.methods, method)) return res.status(400).json({ ok: false, reason: 'اختر طريقة الدفع' });

        // حدٌّ معقول: خمسةُ إرسالاتٍ في اليوم لكلّ حساب
        const today = await pool.query(`SELECT count(*)::int n FROM engine_pay_requests WHERE ident=$1 AND created_at > now() - interval '1 day'`, [ident]);
        if (today.rows[0].n >= 5) return res.status(429).json({ ok: false, reason: `وصلتَ للحدّ اليوميّ للطلبات. راسلنا على ${PAY.contact}` });

        // طلبٌ معلّقٌ واحدٌ لكلّ حساب: إعادةُ الإرسال تُحدِّثه بدل أن تكرّره
        const pend = await pool.query(`SELECT id FROM engine_pay_requests WHERE ident=$1 AND status='pending' ORDER BY id DESC LIMIT 1`, [ident]);
        const row = pend.rows.length
            ? (await pool.query(
                `UPDATE engine_pay_requests SET email=$2, phone=$3, method=$4, reference=$5, amount_ils=$6, kind=$7, packs=$8 WHERE id=$1 RETURNING *`,
                [pend.rows[0].id, email, phone, method, reference, amount, kind, packs])).rows[0]
            : (await pool.query(
                `INSERT INTO engine_pay_requests (ident, user_id, email, phone, method, amount_ils, reference, kind, packs) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
                [ident, userId, email, phone, method, amount, reference, kind, packs])).rows[0];

        // إشعارُ الأدمن — لا ينتظره الردّ ولا يُفشله
        sendMailSafe({
            to: PAY.contact, replyTo: email, fromName: 'PalNovaa Payments',
            subject: `${what} — ${amount}₪ — ${PAY.methods[method]} — ${phone}`,
            text: `طلب #${row.id} — ${what}\nالبريد: ${email}\nالرقم المحوِّل: ${phone}\nالطريقة: ${PAY.methods[method]}\nالمبلغ: ${amount}₪\nالمرجع: ${reference || '—'}\n\nطابِق التحويل ثمّ فعّل من: https://palnovaa.com/palnovaa-engine/payments`,
            html: mailShell('طلب دفعٍ جديد', `
                <p style="margin:0 0 6px">طلب <b>#${row.id}</b> — <b>${what}</b></p>
                <p style="margin:0">البريد: <b dir="ltr">${escHtml(email)}</b><br>الرقم المحوِّل: <b dir="ltr">${phone}</b><br>
                الطريقة: <b>${PAY.methods[method]}</b><br>المبلغ: <b>${amount}₪</b><br>المرجع: <b dir="ltr">${escHtml(reference || '—')}</b></p>
                <p style="margin:18px 0 0"><a href="https://palnovaa.com/palnovaa-engine/payments" style="color:#E07B39">طابِق التحويل وفعِّل من إدارة الدفع ←</a></p>`),
        });

        return res.json({ ok: true, request: payRow(row) });
    } catch (err) { return res.status(500).json({ ok: false, reason: String(err.message || 'error') }); }
});

// GET /api/engine/admin/pay-requests — كلُّ الطلبات، المعلّقةُ أوّلاً
router.get('/admin/pay-requests', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensurePay();
        const r = await pool.query(
            `SELECT p.*, u.username, u.full_name, u.email AS user_email, a.plan, a.period_end, a.proj_left, a.edits_left
             FROM engine_pay_requests p
             LEFT JOIN users u ON u.id = p.user_id
             LEFT JOIN engine_accounts a ON a.ident = p.ident
             ORDER BY (p.status = 'pending') DESC, p.created_at DESC LIMIT 500`);
        const now = Date.now();
        const rows = r.rows.map((x) => ({
            ...payRow(x), userId: x.user_id, name: x.full_name || x.username || null, accountEmail: x.user_email || null,
            proActive: x.plan === 'pro' && (!x.period_end || new Date(x.period_end).getTime() > now), periodEnd: x.period_end || null,
            adminNote: x.admin_note || '',
            credits: x.proj_left == null ? null : { projects: x.proj_left, edits: x.edits_left },
        }));
        return res.json({ ok: true, pending: rows.filter((x) => x.status === 'pending').length, rows });
    } catch (err) { return res.status(500).json({ ok: false, reason: String(err.message || 'error') }); }
});

// POST /api/engine/admin/pay-requests/:id/approve — يفعّل Pro ثلاثين يوماً (تُضاف لما تبقّى إن كان فعّالاً)
router.post('/admin/pay-requests/:id/approve', authenticateToken, isAdmin, async (req, res) => {
    try { await ensurePay(); } catch (err) { return res.status(500).json({ ok: false, reason: String(err.message || 'error') }); }
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const p = (await client.query(`SELECT * FROM engine_pay_requests WHERE id=$1 FOR UPDATE`, [req.params.id])).rows[0];
        if (!p) { await client.query('ROLLBACK'); return res.status(404).json({ ok: false, reason: 'الطلب غير موجود' }); }
        if (p.status === 'approved') { await client.query('ROLLBACK'); return res.status(409).json({ ok: false, reason: 'فُعِّل هذا الطلب من قبل' }); }
        /* الباقاتُ تُضاف فوق الرصيد الحاليّ ولا تنتهي بمدّة. Pro: +مشاريع +تعديلات، الشحن: +تعديلات.
           الحسابُ يُهيَّأ أوّلاً (getAccount خارج المعاملة آمن: يكتب credits_v مرّةً واحدة فقط). */
        await getAccount(p.ident);
        const isTop = p.kind === 'topup';
        const addP = isTop ? 0 : PAY.pro.projects, addE = isTop ? (Number(p.packs) || 1) * PAY.topup.edits : PAY.pro.edits;
        await client.query(
            `UPDATE engine_accounts SET
                 plan = CASE WHEN $2 THEN plan ELSE 'pro' END, period_end = CASE WHEN $2 THEN period_end ELSE NULL END,
                 allowance_micro = CASE WHEN $2 THEN allowance_micro ELSE $3 END,
                 proj_left = COALESCE(proj_left,0) + $4, proj_cap = GREATEST(COALESCE(proj_left,0) + $4, 1),
                 edits_left = COALESCE(edits_left,0) + $5, edits_cap = GREATEST(COALESCE(edits_left,0) + $5, 1),
                 email = COALESCE($6, email), provider=$7, price_cents=$8, currency='ILS', last_sale_at=now(), updated_at=now()
             WHERE ident=$1`,
            [p.ident, isTop, PRO_MICRO, addP, addE, p.email, p.method, Math.round(Number(p.amount_ils) * 100)]);
        const invNo = p.invoice_no || genInvoiceNo();
        const done = (await client.query(`UPDATE engine_pay_requests SET status='approved', decided_at=now(), admin_note=$2, invoice_no=$3 WHERE id=$1 RETURNING *`,
            [p.id, String(req.body?.note || '').slice(0, 300) || null, invNo])).rows[0];
        await client.query('COMMIT');

        // بريدُ التفعيل = فاتورةٌ رسميّة باسم المشترك ورقمها
        const name = p.user_id ? (await pool.query('SELECT full_name, username FROM users WHERE id=$1', [p.user_id]).catch(() => ({ rows: [] }))).rows[0] : null;
        sendInvoice(done, name ? (name.full_name || name.username) : '');
        return res.json({ ok: true, added: { projects: addP, edits: addE }, invoiceNo: invNo });
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch { /* */ }
        return res.status(500).json({ ok: false, reason: String(err.message || 'error') });
    } finally { client.release(); }
});

// POST /api/engine/admin/pay-requests/:id/reject — { reason? } — يُبلَّغ المشترك بلطف
router.post('/admin/pay-requests/:id/reject', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensurePay();
        const reason = String(req.body?.reason || '').trim().slice(0, 300) || null;
        const r = await pool.query(`UPDATE engine_pay_requests SET status='rejected', decided_at=now(), admin_note=$2 WHERE id=$1 AND status='pending' RETURNING *`,
            [req.params.id, reason]);
        if (!r.rows.length) return res.status(409).json({ ok: false, reason: 'الطلب ليس معلّقاً' });
        const p = r.rows[0];
        sendMailSafe({
            to: p.email, fromName: 'PalNovaa Engine', replyTo: PAY.contact,
            subject: 'بخصوص طلب اشتراكك في PalNovaa Engine',
            text: `لم نتمكّن من مطابقة تحويلك بعد${reason ? ': ' + reason : '.'}\nتأكّد من الرقم الذي حوّلت منه وأعد الإرسال، أو راسلنا على ${PAY.contact}`,
            html: mailShell('لم نتمكّن من مطابقة تحويلك', `<p style="margin:0">${reason ? escHtml(reason) : 'لم يصلنا تحويلٌ يطابق بيانات طلبك بعد.'}</p>
                <p style="margin:12px 0 0">تأكّد من الرقم الذي حوّلت منه وأعد الإرسال من صفحة الأسعار، أو راسلنا وسنساعدك.</p>`),
        });
        return res.json({ ok: true });
    } catch (err) { return res.status(500).json({ ok: false, reason: String(err.message || 'error') }); }
});

// GET /api/engine/admin/users?q=&page=&limit= — كلُّ مستخدمي الموقع مع خطّتهم ورصيدهم وآخر فاتورة
router.get('/admin/users', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensurePay();
        const q = String(req.query.q || '').trim().slice(0, 100);
        const limit = Math.min(200, Math.max(10, parseInt(req.query.limit, 10) || 50));
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const vals = [];
        let where = '';
        if (q) {
            vals.push(`%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`);
            where = `WHERE u.username ILIKE $1 OR u.email ILIKE $1 OR COALESCE(u.full_name,'') ILIKE $1${/^\d+$/.test(q) ? ` OR u.id = ${parseInt(q, 10)}` : ''}`;
        }
        const total = (await pool.query(`SELECT count(*)::int n FROM users u ${where}`, vals)).rows[0].n;
        const plan = await pool.query(`SELECT count(*) FILTER (WHERE a.plan='pro' AND (a.period_end IS NULL OR a.period_end > now()))::int pro
                                       FROM engine_accounts a WHERE a.ident LIKE 'u:%'`);
        vals.push(limit, (page - 1) * limit);
        const r = await pool.query(
            `SELECT u.id, u.username, u.full_name, u.email, u.created_at, u.last_seen,
                    a.plan, a.period_end, a.proj_left, a.edits_left, a.last_sale_at,
                    inv.id AS inv_id, inv.invoice_no, inv.kind AS inv_kind, inv.decided_at AS inv_at
             FROM users u
             LEFT JOIN engine_accounts a ON a.ident = 'u:' || u.id::text
             LEFT JOIN LATERAL (SELECT id, invoice_no, kind, decided_at FROM engine_pay_requests p
                                WHERE p.ident = 'u:' || u.id::text AND p.status = 'approved'
                                ORDER BY p.decided_at DESC NULLS LAST, p.id DESC LIMIT 1) inv ON true
             ${where}
             ORDER BY (a.plan = 'pro') DESC NULLS LAST, u.created_at DESC NULLS LAST, u.id DESC
             LIMIT $${vals.length - 1} OFFSET $${vals.length}`, vals);
        const now = Date.now();
        const rows = r.rows.map((x) => ({
            id: x.id, username: x.username, name: x.full_name || x.username, email: x.email,
            createdAt: x.created_at, lastSeen: x.last_seen,
            pro: x.plan === 'pro' && (!x.period_end || new Date(x.period_end).getTime() > now),
            credits: x.proj_left == null ? null : { projects: x.proj_left, edits: x.edits_left },
            lastSaleAt: x.last_sale_at || null,
            lastInvoice: x.inv_id ? { requestId: x.inv_id, no: x.invoice_no || null, kind: x.inv_kind, at: x.inv_at } : null,
        }));
        return res.json({ ok: true, total, page, limit, proCount: plan.rows[0].pro, rows, pro: PAY.pro, priceIls: PAY.ils });
    } catch (err) { return res.status(500).json({ ok: false, reason: String(err.message || 'error') }); }
});

// POST /api/engine/admin/users/:id/grant-pro — { amount?, method?, note?, sendInvoice? }
// يمنح باقة Pro (تُضاف فوق الرصيد) ويُسجّلها طلباً «مُفعَّلاً» برقم فاتورة، ثمّ يرسل الفاتورة إن طُلب
router.post('/admin/users/:id/grant-pro', authenticateToken, isAdmin, async (req, res) => {
    try { await ensurePay(); } catch (err) { return res.status(500).json({ ok: false, reason: String(err.message || 'error') }); }
    const uid = parseInt(req.params.id, 10);
    if (!uid) return res.status(400).json({ ok: false, reason: 'مستخدم غير صالح' });
    const amountRaw = req.body?.amount;
    const amount = amountRaw === undefined || amountRaw === null || amountRaw === '' ? PAY.ils : Number(amountRaw);
    if (!Number.isFinite(amount) || amount < 0 || amount > 10000) return res.status(400).json({ ok: false, reason: 'مبلغ غير صالح' });
    const method = Object.prototype.hasOwnProperty.call(INV_METHODS, req.body?.method) ? req.body.method : (amount > 0 ? 'reflect' : 'admin');
    const note = String(req.body?.note || '').trim().slice(0, 300) || null;
    const wantInvoice = req.body?.sendInvoice !== false;

    const u = (await pool.query('SELECT id, username, full_name, email FROM users WHERE id=$1', [uid]).catch(() => ({ rows: [] }))).rows[0];
    if (!u) return res.status(404).json({ ok: false, reason: 'المستخدم غير موجود' });
    const ident = `u:${u.id}`;
    const email = String(u.email || '').trim().toLowerCase();
    await getAccount(ident); // يُهيّئ الحساب (والرصيد المجّانيّ) خارج المعاملة — آمنٌ ومتكرّر

    const client = await pool.connect();
    let row;
    try {
        await client.query('BEGIN');
        await client.query(
            `UPDATE engine_accounts SET plan='pro', period_end=NULL, allowance_micro=$2,
                 proj_left = COALESCE(proj_left,0) + $3, proj_cap = GREATEST(COALESCE(proj_left,0) + $3, 1),
                 edits_left = COALESCE(edits_left,0) + $4, edits_cap = GREATEST(COALESCE(edits_left,0) + $4, 1),
                 email = COALESCE(NULLIF($5,''), email), provider=$6, price_cents=$7, currency='ILS', last_sale_at=now(), updated_at=now()
             WHERE ident=$1`,
            [ident, PRO_MICRO, PAY.pro.projects, PAY.pro.edits, email, method, Math.round(amount * 100)]);
        // رقم الفاتورة فريد؛ تصادمٌ نادرٌ جدّاً ⇒ نعيد التوليد داخل نقطة حفظ
        for (let i = 0; i < 4 && !row; i++) {
            await client.query('SAVEPOINT inv');
            try {
                row = (await client.query(
                    `INSERT INTO engine_pay_requests (ident, user_id, email, phone, method, amount_ils, status, admin_note, kind, packs, decided_at, invoice_no)
                     VALUES ($1,$2,$3,'—',$4,$5,'approved',$6,'pro',1,now(),$7) RETURNING *`,
                    [ident, u.id, email || '—', method, amount, note || 'مُنحت من لوحة الأدمن', genInvoiceNo()])).rows[0];
            } catch (e) {
                await client.query('ROLLBACK TO SAVEPOINT inv');
                if (e.code !== '23505') throw e;
            }
        }
        if (!row) throw new Error('تعذّر توليد رقم فاتورة فريد');
        await client.query('COMMIT');
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch { /* */ }
        return res.status(500).json({ ok: false, reason: String(err.message || 'error') });
    } finally { client.release(); }

    const emailed = wantInvoice ? await sendInvoice(row, u.full_name || u.username) : false;
    const acct = await getAccount(ident).catch(() => null);
    return res.json({ ok: true, invoiceNo: row.invoice_no, requestId: row.id, emailed,
        credits: acct ? { projects: acct.proj_left, edits: acct.edits_left } : null });
});

// POST /api/engine/admin/pay-requests/:id/invoice — (إعادة) إرسال فاتورة طلبٍ مُفعَّل؛ يولّد رقمها إن لم يكن
router.post('/admin/pay-requests/:id/invoice', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensurePay();
        let p = (await pool.query(`SELECT * FROM engine_pay_requests WHERE id=$1`, [req.params.id])).rows[0];
        if (!p) return res.status(404).json({ ok: false, reason: 'الطلب غير موجود' });
        if (p.status !== 'approved') return res.status(409).json({ ok: false, reason: 'الفاتورة تصدر للطلبات المُفعَّلة فقط' });
        for (let i = 0; i < 4 && !p.invoice_no; i++) {
            try {
                const r = await pool.query(`UPDATE engine_pay_requests SET invoice_no=$2 WHERE id=$1 AND invoice_no IS NULL RETURNING *`, [p.id, genInvoiceNo()]);
                p = r.rows[0] || (await pool.query(`SELECT * FROM engine_pay_requests WHERE id=$1`, [p.id])).rows[0];
            } catch (e) { if (e.code !== '23505') throw e; }
        }
        const u = p.user_id ? (await pool.query('SELECT full_name, username, email FROM users WHERE id=$1', [p.user_id])).rows[0] : null;
        // طلبٌ مُنح من الأدمن قد لا يحمل بريداً صالحاً ⇒ بريدُ الحساب
        if (!PAY_EMAIL_RE.test(String(p.email || '')) && u?.email) p = { ...p, email: u.email };
        const emailed = await sendInvoice(p, u ? (u.full_name || u.username) : '');
        if (!emailed) return res.status(502).json({ ok: false, reason: 'تعذّر إرسال البريد — تحقّق من إعدادات البريد على الخادم', invoiceNo: p.invoice_no });
        return res.json({ ok: true, invoiceNo: p.invoice_no, to: p.email });
    } catch (err) { return res.status(500).json({ ok: false, reason: String(err.message || 'error') }); }
});

// GET /api/engine/admin/pay-requests/:id/invoice-preview — معاينة الفاتورة كما تصل (للأدمن)
router.get('/admin/pay-requests/:id/invoice-preview', authenticateToken, isAdmin, async (req, res) => {
    try {
        await ensurePay();
        const p = (await pool.query(`SELECT p.*, u.full_name, u.username FROM engine_pay_requests p LEFT JOIN users u ON u.id=p.user_id WHERE p.id=$1`, [req.params.id])).rows[0];
        if (!p || p.status !== 'approved') return res.status(404).json({ ok: false, reason: 'لا فاتورة لهذا الطلب' });
        const m = invoiceMail({ ...p, invoice_no: p.invoice_no || 'PN-XXXX-PREVIEW' }, p.full_name || p.username);
        return res.json({ ok: true, subject: m.subject, html: m.html });
    } catch (err) { return res.status(500).json({ ok: false, reason: String(err.message || 'error') }); }
});

/* ============================ مركز المستندات (Docs) ============================ */
const docRow = (r, full) => ({
  slug: r.slug, title: r.title, excerpt: r.excerpt || '', cover_url: r.cover_url || '',
  kind: r.kind || 'article', file_url: r.file_url || '', file_name: r.file_name || '',
  author: r.author || '', category: r.category || '', version: r.version || '', downloads: r.downloads || 0,
  published: r.published, sort_order: r.sort_order || 0, created_at: r.created_at, updated_at: r.updated_at,
  ...(full ? { body: r.body || '', code: r.code || '' } : {}),
});

// GET /api/engine/docs — القائمة (الأدمن يرى الكلّ، غيره المنشور فقط)
router.get('/docs', optionalAuth, async (req, res) => {
  try {
    await ensureTable();
    const isAdm = !!(req.user && req.user.role === 'admin');
    const r = await pool.query(
      `SELECT slug,title,excerpt,cover_url,kind,file_url,file_name,author,category,version,downloads,published,sort_order,created_at,updated_at
       FROM engine_docs ${isAdm ? '' : 'WHERE published = true'}
       ORDER BY sort_order DESC, created_at DESC LIMIT 300`
    );
    return res.json({ ok: true, admin: isAdm, docs: r.rows.map((x) => docRow(x, false)) });
  } catch (err) { return res.status(500).json({ ok: false, reason: String(err.message || 'error') }); }
});

// GET /api/engine/docs/:slug
router.get('/docs/:slug', optionalAuth, async (req, res) => {
  try {
    await ensureTable();
    const isAdm = !!(req.user && req.user.role === 'admin');
    const r = await pool.query('SELECT * FROM engine_docs WHERE slug=$1', [req.params.slug]);
    if (!r.rows.length || (!r.rows[0].published && !isAdm)) return res.status(404).json({ ok: false, reason: 'not_found' });
    return res.json({ ok: true, doc: docRow(r.rows[0], true) });
  } catch (err) { return res.status(500).json({ ok: false, reason: String(err.message || 'error') }); }
});

// POST /api/engine/docs (admin) — إنشاء
router.post('/docs', authenticateToken, isAdmin, async (req, res) => {
  try {
    await ensureTable();
    const b = req.body || {};
    const title = (b.title || '').toString().trim().slice(0, 200);
    if (!title) return res.status(400).json({ ok: false, reason: 'العنوان مطلوب' });
    const slug = makeSlug();
    await pool.query(
      `INSERT INTO engine_docs (slug,title,excerpt,cover_url,body,file_url,file_name,kind,published,sort_order,author,category,version,code)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [slug, title, (b.excerpt || '').slice(0, 500), b.cover_url || '', b.body || '', b.file_url || '', (b.file_name || '').slice(0, 160), b.kind || 'article', b.published !== false, parseInt(b.sort_order, 10) || 0, (b.author || '').slice(0, 80), (b.category || '').slice(0, 60), (b.version || '').slice(0, 30), (b.code || '').slice(0, 20000)]
    );
    return res.json({ ok: true, slug });
  } catch (err) { return res.status(500).json({ ok: false, reason: String(err.message || 'error') }); }
});

// PUT /api/engine/docs/:slug (admin) — تعديل
router.put('/docs/:slug', authenticateToken, isAdmin, async (req, res) => {
  try {
    await ensureTable();
    const b = req.body || {};
    const r = await pool.query(
      `UPDATE engine_docs SET title=COALESCE($2,title), excerpt=$3, cover_url=$4, body=$5,
         file_url=$6, file_name=$7, kind=$8, published=$9, sort_order=$10, author=$11, category=$12, version=$13, code=$14, updated_at=now()
       WHERE slug=$1 RETURNING slug`,
      [req.params.slug, (b.title || '').slice(0, 200) || null, (b.excerpt || '').slice(0, 500), b.cover_url || '', b.body || '', b.file_url || '', (b.file_name || '').slice(0, 160), b.kind || 'article', b.published !== false, parseInt(b.sort_order, 10) || 0, (b.author || '').slice(0, 80), (b.category || '').slice(0, 60), (b.version || '').slice(0, 30), (b.code || '').slice(0, 20000)]
    );
    if (!r.rows.length) return res.status(404).json({ ok: false, reason: 'not_found' });
    return res.json({ ok: true, slug: r.rows[0].slug });
  } catch (err) { return res.status(500).json({ ok: false, reason: String(err.message || 'error') }); }
});

// DELETE /api/engine/docs/:slug (admin)
router.delete('/docs/:slug', authenticateToken, isAdmin, async (req, res) => {
  try { await ensureTable(); await pool.query('DELETE FROM engine_docs WHERE slug=$1', [req.params.slug]); return res.json({ ok: true }); }
  catch (err) { return res.status(500).json({ ok: false, reason: String(err.message || 'error') }); }
});

// POST /api/engine/docs/presign (admin) — رفع غلافٍ أو ملفٍّ إلى R2
router.post('/docs/presign', authenticateToken, isAdmin, async (req, res) => {
  try {
    if (!R2_ON || !r2Base) return res.json({ ok: false, reason: 'التخزين السحابيّ غير مُفعّل (R2).' });
    const name = (req.body?.filename || 'file').toString().replace(/[^\w.\-؀-ۿ]+/g, '_').slice(0, 90);
    const contentType = (req.body?.contentType || 'application/octet-stream').toString().slice(0, 100);
    const key = `docs/${makeSlug()}/${name}`;
    const uploadUrl = await getSignedUrl(r2Client, new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, ContentType: contentType }), { expiresIn: 900 });
    return res.json({ ok: true, uploadUrl, publicUrl: `${r2Base}/${key}`, contentType });
  } catch (err) { return res.status(500).json({ ok: false, reason: String(err.message || 'error') }); }
});

// POST /api/engine/docs/:slug/download — يزيد العدّاد ويعيد رابط الملفّ
router.post('/docs/:slug/download', optionalAuth, async (req, res) => {
  try {
    await ensureTable();
    const r = await pool.query('UPDATE engine_docs SET downloads = COALESCE(downloads,0)+1 WHERE slug=$1 AND published=true RETURNING file_url, file_name', [req.params.slug]);
    if (!r.rows.length) return res.status(404).json({ ok: false, reason: 'not_found' });
    return res.json({ ok: true, file_url: r.rows[0].file_url, file_name: r.rows[0].file_name });
  } catch (err) { return res.json({ ok: false, reason: String(err.message || 'error') }); }
});

// POST /api/engine/docs/:slug/attach — إضافة ملفّ المستند لبيانات المستخدم (يظهر في «بياناتك»)
router.post('/docs/:slug/attach', optionalAuth, async (req, res) => {
  try {
    await ensureTable();
    const r = await pool.query('SELECT * FROM engine_docs WHERE slug=$1 AND published=true', [req.params.slug]);
    if (!r.rows.length) return res.status(404).json({ ok: false, reason: 'not_found' });
    const d = r.rows[0];
    if (!d.file_url) return res.status(400).json({ ok: false, reason: 'لا ملفّ قابلٌ للإضافة في هذا المستند' });
    const low = (d.file_url + ' ' + (d.file_name || '')).toLowerCase();
    const kind = (/\.csv(\?|$)/.test(low) || low.includes('.csv')) ? 'csv' : 'geojson';
    const { body } = await httpGetFollow(d.file_url, { maxRedirects: 4, timeoutMs: 45000, maxBytes: MAX_GEOJSON_BYTES + 1024 });
    if (!body || body.length < 2) return res.status(400).json({ ok: false, reason: 'تعذّر جلب الملفّ' });
    const saved = await createDatasetFromContent({ name: (d.title || 'مستند').slice(0, 60), kind, content: body, ownerId: ownerOf(req) });
    return res.json({ ok: true, dataset: saved });
  } catch (err) { return res.json({ ok: false, reason: String(err.message || 'error') }); }
});

/* ====================== عينا المحرّك: السجلّ والقراءة ======================
   خطأُ التشغيل يصل من الإطار المعزول إلى صفحة المحرّك عبر postMessage، ثمّ
   كان يموت هناك. هذا المسارُ يُبقيه. الصفحةُ هي التي تُبلّغ لا الإطارُ نفسُه:
   الإطارُ معزولٌ بلا أصلٍ مشترك، وفتحُ منفذٍ له يعني قبولَ طلباتٍ من كودٍ
   ولّده نموذج. */

const RT_SEEN = new Map();   // كبحٌ بسيط: توقيعٌ واحدٌ لكلّ مشروعٍ كلَّ دقيقة

router.post('/events/runtime', optionalAuth, async (req, res) => {
    try {
        const b = req.body || {};
        const msg = String(b.msg || '').trim().slice(0, 1000);
        if (!msg) return res.json({ ok: true, skipped: 'empty' });

        /* بلا كبحٍ يملأ تطبيقٌ ينهار في حلقةٍ آلافَ الصفوف في دقيقة. */
        const key = (b.slug || '-') + '|' + insight.signature(msg);
        const now = Date.now();
        if (RT_SEEN.size > 500) { for (const [k, t] of RT_SEEN) if (now - t > 60000) RT_SEEN.delete(k); }
        if (now - (RT_SEEN.get(key) || 0) < 60000) return res.json({ ok: true, skipped: 'throttled' });
        RT_SEEN.set(key, now);

        await insight.record({
            kind: 'runtime', ok: false, ident: identOf(req),
            slug: b.slug ? String(b.slug).slice(0, 80) : null,
            expanded: !!b.expanded, mode: b.mode ? String(b.mode).slice(0, 40) : null,
            message: msg,
        });
        return res.json({ ok: true });
    } catch (err) { return res.json({ ok: false }); }   // لا يُزعِج المستخدمَ أبداً
});

// GET /api/engine/insights?days=7  — للأدمن وحده
router.get('/insights', authenticateToken, isAdmin, async (req, res) => {
    try {
        const data = await insight.summary(parseInt(req.query.days, 10) || 7,
                                           parseInt(req.query.limit, 10) || 12);
        return res.json({ ok: true, ...data });
    } catch (err) {
        return res.status(500).json({ ok: false, reason: String(err.message || 'db error') });
    }
});

// أدواتُ الجلب الآمنة (حماية SSRF) لمساراتٍ أخرى — المجتمعُ يعاين بها الروابط
router.safeFetch = { httpGetFollow, assertPublicHttpUrl };
router._keyPool = KEY_POOL_INTERNAL;   // للاختبار فقط (لا يُكشف عبر HTTP)
router._quick = { quickComplete, designBrief, silentPlan, pickProvider };   // للاختبار فقط
// لعامل الخلفيّة (backend/workers/engineWorker.js) — نفسُ خطّ الإنتاج والتقنين
router._build = { _agent: { libraryFromPlan, precisionBlock, cleanAgentPlan }, runBuildPipeline, getAccount, ensureTable, creditGate, balanceOf, _invoice: { invoiceMail, genInvoiceNo }, _static: { guardStaticPlan, refineStaticTown, enforceLibrary, catalogFor, pnCatalog, findTownFromText }, _pub: { publishFilesToR2, publishToR2, snapshot, polishHtml, polishFiles, assembleProject }, _req: { codeContext, anthroRequest, oaiMessages, geminiContents, callModel, pickProvider, keyForTask } };
router._internal = { putMedia };
module.exports = router;
