#!/usr/bin/env node
/* ============================================================================
   PalNovaa Data API — خدمةٌ مستقلّةٌ تعمل على خادم البيانات (Hetzner)
   تخدم /api/data وحدها، بجوار PostGIS على الجهاز نفسه — فلا تمرّ الاستعلامات
   المكانيّة عبر الشبكة، ولا تُفتَح اتّصالاتُ قاعدةٍ جديدةٌ مع كلّ طلبٍ كما
   يحدث مع الدوالّ عديمة الحالة.
   المصادقة: التحقّق من JWT بالمفتاح نفسه الذي يوقّع به التطبيق الرئيس — بلا
   استعلام قاعدة، فلا حاجة لمشاركة قاعدة المستخدمين.
   ============================================================================ */
require('dotenv').config();
const express = require('express');

const app = express();
const PORT = parseInt(process.env.DATA_API_PORT, 10) || 8080;

// النطاقات المسموح لها — تُضبَط بـDATA_API_ORIGINS مفصولةً بفواصل
const ORIGINS = (process.env.DATA_API_ORIGINS || 'https://palnovaa.com,https://www.palnovaa.com')
    .split(',').map((s) => s.trim()).filter(Boolean);

app.disable('x-powered-by');
app.set('trust proxy', 1);   // خلف Caddy
app.use(express.json({ limit: '96mb' }));   // ملفّات GeoJSON المرفوعة

/* CORS يدويّ: لا نضيف اعتماديّةً لأجل بضعة رؤوس.
   كان هذا يسمح لـpalnovaa.com وحدها، فكانت التطبيقاتُ المولَّدةُ محجوبةً تماماً:
   المنشورةُ تعيش على <slug>.palnovaa.com، والمعاينةُ في إطارٍ مقيَّدٍ بلا
   allow-same-origin فتُرسل Origin: null. كلتاهما كانت تفشل في كلّ متصفّح.
   البياناتُ عامّةٌ أصلاً (طلبٌ بلا Origin يأخذ `*`)، فالتوسيعُ لا يكشف جديداً —
   لكنّه يُحيي المكتبةَ والتوجيهَ في الاستعمال الحقيقيّ.
   المساراتُ الإداريّةُ تبقى محميّةً بـJWT لا بالأصل، ولا نستعمل الكوكيز
   (ولا نضع Allow-Credentials) فلا بابَ لتزوير الطلبات. */
const SUBDOMAIN = /^https:\/\/[a-z0-9-]+\.palnovaa\.com$/i;
app.use((req, res, next) => {
    const origin = req.headers.origin;
    const allowed = !origin
        || origin === 'null'                       // إطارُ المعاينة المقيَّد
        || ORIGINS.includes(origin)
        || SUBDOMAIN.test(origin)                  // التطبيقاتُ المنشورة
        || /^http:\/\/localhost(:\d+)?$/.test(origin);
    if (allowed && origin) res.set('Access-Control-Allow-Origin', origin);
    else if (!origin) res.set('Access-Control-Allow-Origin', '*');
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.set('Access-Control-Max-Age', '86400');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    return next();
});

app.get('/health', async (_req, res) => {
    try {
        const pool = require('../config/database');
        const r = await pool.query('SELECT postgis_version() v');
        const c = await pool.query(`SELECT count(*)::int n FROM geo_layers`).catch(() => ({ rows: [{ n: null }] }));
        return res.json({ ok: true, postgis: r.rows[0].v, layers: c.rows[0].n, uptime: Math.round(process.uptime()) });
    } catch (e) { return res.status(500).json({ ok: false, reason: String(e.message || e) }); }
});

app.use('/api/data', require('../routes/data'));
app.use('/api/route', require('../routes/route'));   // التوجيه ونطاقاتُ الوصول — وسيطُ Valhalla
app.use('/api/nasa', require('../routes/nasa'));     // بياناتُ ناسا المفتوحة: حرائق FIRMS · مناخ POWER · أحداث EONET · صور GIBS
// خادمُ الخرائط: بيانات المستخدمين المتّجهة الضخمة (PostGIS ud.*) + OGC API - Features.
// يضع CORS `*` بنفسه: تطبيقاتٌ على دومينات المستخدمين الخاصّة تجلب منه أيضاً.
app.use('/api/v', require('../routes/vectorData'));
/* عينُ المحرّك لبناءٍ يجري على Vercel — بتوقيع خدمةٍ وحده */
app.post('/api/eye/look', require('../middleware/auth').authenticateToken, (req, res) => {
    if (!req.user || req.user.role !== 'service' || req.user.svc !== 'engine') return res.status(403).json({ ok: false });
    const html = req.body && req.body.html;
    if (typeof html !== 'string' || html.length > 8e6) return res.status(400).json({ ok: false });
    const body = Buffer.from(JSON.stringify({ html, mobile: req.body.mobile !== false }), 'utf8');
    const up = require('http').request({ socketPath: process.env.EYE_SOCK || '/run/palnovaa-eye/eye.sock', path: '/look', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': body.length } },
        (r) => { res.status(r.statusCode || 502).type('json'); r.pipe(res); });
    up.on('error', () => { if (!res.headersSent) res.status(502).json({ ok: false }); });
    up.setTimeout(75000, () => up.destroy(new Error('timeout')));
    up.end(body);
});

app.use((req, res) => res.status(404).json({ ok: false, reason: 'مسارٌ غير معروف: ' + req.path }));

const server = app.listen(PORT, '127.0.0.1', () => {
    console.log(`🌍 PalNovaa Data API على 127.0.0.1:${PORT}`);
    console.log(`   النطاقات المسموحة: ${ORIGINS.join(', ')}`);
    if (!process.env.JWT_SECRET) console.warn('⚠️  JWT_SECRET غير مضبوط — مسارات الأدمن سترفض كلّ طلب');
});

/* فهرسُ GeoMOLG: يُبنى بعد الإقلاع إن كان فارغاً أو أقدم من أسبوع، ثمّ فحصٌ يوميّ (الزحفُ مهذّبٌ وبطيءٌ عمداً) */
process.env.PALNOVAA_DATA_SERVER = '1';
const geomolg = require('./geomolg');
setTimeout(() => geomolg.refreshIfStale(), 20000);
setInterval(() => geomolg.refreshIfStale(), 24 * 3600e3).unref();

for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => { console.log(`\n${sig}: إغلاق…`); server.close(() => process.exit(0)); });
}
