/* POST /api/support { name, email, topic, message, link? } — رسالةُ الدعم تصل إلى بريد PalNovaa،
   والردُّ عليها يذهب إلى صاحبها مباشرةً (replyTo). بلا تخزين. */
const express = require('express');
const { sendEmail } = require('../utils/emailService');
const router = express.Router();

const TO = process.env.PALNOVAA_CONTACT_EMAIL || 'palnovaa.contact@gmail.com';
const TOPICS = { account: 'الحساب والدخول', build: 'البناء والتعديل', publish: 'النشر', billing: 'الرصيد والدفع', other: 'استفسار آخر' };
const EMAIL_RE = /^[^\s@<>"'(),;:]{1,64}@[^\s@<>"'(),;:]{1,190}\.[a-z]{2,24}$/i;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const line = (v, n) => String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim().slice(0, n);

const HITS = new Map();
function limited(ip) {   // 5 رسائل في الساعة لكلّ زائر
    const now = Date.now(), r = HITS.get(ip);
    if (!r || now - r.t > 3600e3) { if (HITS.size > 5000) HITS.clear(); HITS.set(ip, { t: now, n: 1 }); return false; }
    r.n++; return r.n > 5;
}

router.post('/', async (req, res) => {
    const b = req.body || {};
    if (b.website) return res.json({ ok: true });   // حقلٌ مخفيّ لا يملؤه إلّا برنامج
    const name = line(b.name, 80), email = line(b.email, 160), link = line(b.link, 200), msg = String(b.message || '').trim().slice(0, 4000);
    const topic = Object.prototype.hasOwnProperty.call(TOPICS, b.topic) ? TOPICS[b.topic] : TOPICS.other;
    if (!EMAIL_RE.test(email)) return res.status(400).json({ ok: false, field: 'email', message: 'اكتب بريداً صحيحاً لنردّ عليك.' });
    if (msg.length < 10) return res.status(400).json({ ok: false, field: 'message', message: 'اكتب تفاصيل أكثر قليلاً لنفهم طلبك.' });
    const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
    if (limited(ip)) return res.status(429).json({ ok: false, message: `وصلتنا منك عدّة رسائل. راسلنا على ${TO}` });

    const row = (k, v, ltr) => (v ? `<tr><td style="padding:4px 0 4px 18px;color:#777">${k}</td><td${ltr ? ' dir="ltr" style="text-align:right"' : ''}>${esc(v)}</td></tr>` : '');
    let sent = false;
    try {
        sent = await sendEmail({
            to: TO, replyTo: email, fromName: 'PalNovaa Support',
            subject: `دعم — ${topic}${name ? ' — ' + name : ''}`,
            text: `${topic}\nالاسم: ${name || '—'}\nالبريد: ${email}\n${link ? 'المشروع: ' + link + '\n' : ''}\n${msg}`,
            html: `<div dir="rtl" style="font:16px/1.8 Tahoma,Arial,sans-serif;color:#222;max-width:640px"><h2 style="margin:0 0 12px;color:#B8520F">${esc(topic)}</h2><table style="border-collapse:collapse">${row('الاسم', name)}${row('البريد', email, 1)}${row('المشروع', link, 1)}</table><p style="white-space:pre-wrap;border-top:1px solid #ddd;padding-top:14px;margin-top:14px">${esc(msg)}</p></div>`,
        });
    } catch (e) { console.warn('support:', String(e.message || e).slice(0, 160)); }
    if (!sent) return res.status(502).json({ ok: false, message: `تعذّر الإرسال الآن. راسلنا على ${TO}` });
    return res.json({ ok: true });
});

module.exports = router;
