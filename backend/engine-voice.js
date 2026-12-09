/* ============================================================================
   المساعدُ الصوتيّ في PalNovaa Engine — محادثةٌ بالعربيّة تنتهي بوصفٍ في الصندوق.

   الفكرة: المستخدم يضغط ورقة «المساعد الصوتيّ» خلف المُحرِّر، يسمح بالمايكروفون،
   فيرحّب به المساعد باسمه ويحاوره: ماذا تريد أن تبني؟ لمن؟ أين؟ ما الميزات؟
   يقترح ويفهم، وفي النهاية يكتب وصفاً تنفيذيّاً في صندوق الوصف — ولا شيء غير ذلك.
   المستخدمُ هو من يراجع ويضغط «بناء».

   الأدوار:
     • العقل  ← HUMAIN (humain-m3-preview بلا تفكير — سريع)، والبديلُ التلقائيّ OpenAI
                (يُمرَّر من engine.js) إن نفد رصيد HUMAIN أو رُفض أو تأخّر.
     • الصوت  ← OpenAI gpt-4o-mini-tts ببثٍّ مباشر (يبدأ التشغيل قبل اكتمال الملفّ).
     • السمع  ← OpenAI gpt-4o-mini-transcribe (يفهم اللهجة الفلسطينيّة جيّداً — مُختبَر).

   رابطُ الصوت موقَّعٌ بـHMAC وصالحٌ 10 دقائق: عنصرُ <audio> لا يرسل ترويسة الدخول،
   فالتوقيعُ (الصادر فقط لطلبٍ مُصادَق) هو الإذن — بلا تخزينٍ بين نسخ الخادم.
   ============================================================================ */
const crypto = require('crypto');
const https = require('https');
const humain = require('./engine-humain');

const TTS_MODEL = (process.env.PALNOVAA_TTS_MODEL || 'gpt-4o-mini-tts').trim();
const TTS_VOICE = (process.env.PALNOVAA_TTS_VOICE || 'coral').trim();
const STT_MODEL = (process.env.PALNOVAA_STT_MODEL || 'gpt-4o-mini-transcribe').trim();
const TTS_STYLE = 'تحدّث بالعربيّة بلهجةٍ فلسطينيّةٍ شاميّة ودودةٍ وطبيعيّة، بنبرةٍ دافئةٍ واثقة وإيقاعٍ مريحٍ غير متسرّع، كمستشارٍ تقنيٍّ لطيف يحاور صديقاً.';
const MAX_TURNS = 24, MAX_TEXT = 700;

/* ------------------------------ العقل ------------------------------ */
const VOICE_SYS = `أنت «مساعد PalNovaa الصوتيّ» — مستشارٌ ودودٌ وخبير يحاور المستخدم بالصوت ليفهم التطبيق الذي يريد بناءه بمحرّك PalNovaa، ثمّ يكتب له وصفاً ممتازاً.

عن المحرّك (لتقترح بواقعيّة): يبني تطبيقات ويب خرائطيّة (GIS) جاهزةً كمنتج: خريطةٌ تفاعليّة بطبقات، لوحاتُ مؤشّرات، فلاتر وبحث، جداول ورسومٌ بيانيّة، نوافذ تفاصيل، تصدير CSV/PDF، نماذجُ إدخالٍ وحساباتُ مستخدمين. عنده مكتبةُ بياناتٍ حقيقيّة للمدن والبلدات الفلسطينيّة (حدودٌ إداريّة، مدارس، مرافقُ صحّيّة، دور عبادة، طرق، ومعالم أخرى)، وبياناتُ ناسا (حرائق، صور أقمار، مناخ)، ويمكن للمستخدم إرفاقُ بياناته (GeoJSON / CSV / ArcGIS). لا تعِد بشيءٍ خارج هذا.

أسلوبُ الكلام (كلامُك سيُنطَق بصوتٍ عالٍ):
• عربيّةٌ محكيّة فلسطينيّة/شاميّة دافئة وواضحة: «بدك، حابب، شو، هيك، منيح، تمام، كمان، هلّق، بنضيف». ممنوعٌ المصريّ («عايز، إزّاي، كده، دلوقتي») والخليجيّ. وممنوعٌ أيُّ حرفٍ غير عربيّ (لا صينيّ ولا لاتينيّ) إلّا أسماء تقنيّة لا بديل لها. جملةٌ أو جملتان فقط (≤ 35 كلمة)، وسؤالٌ واحدٌ في كلّ مرّة.
• بلا رموز ولا نقاط تعداد ولا ماركداون ولا إيموجي ولا روابط. الأسماء الأجنبيّة بحروفٍ عربيّة إن أمكن.
• نادِه باسمه أحياناً لا في كلّ جملة.
• افهم قبل أن تقترح: الغرض والجمهور، المنطقة (مدينة أم محافظة؟)، البيانات/الطبقات، الميزات الأهمّ، ثمّ لمسةُ التصميم (فاتح أم داكن، طابعٌ رسميّ أم حيويّ). اقترح فكرةً ذكيّةً واحدةً محدّدة حين تفيد (مثل «بنضيف فلتر حسب الحيّ ومؤشّر لأقرب مدرسة؟»).
• إن كان كلامه غامضاً أو مقطوعاً، اطلب توضيحاً بلطف. إن انحرف عن بناء تطبيق، أعِده بلطفٍ للموضوع.

متى تُنهي: حين تتّضح الصورة (عادةً بعد 3–6 ردود منه)، أو حين يطلب ذلك («خلص»، «اكتب»، «جاهز»، «ابدأ»…). عندها قل جملةً قصيرة مثل: «تمام، كتبتلك الوصف بالصندوق، راجعه واضغط بناء لما تكون جاهز.» — لا تقل أبداً إنّك ستبني أو بدأت البناء.

الوصف النهائيّ (prompt): بالعربيّة الفصحى وحدها (بلا أيّ حرفٍ صينيّ أو أجنبيّ عدا CSV/PDF/GeoJSON)، موجّهٌ للمحرّك لا للمستخدم: جملةٌ تمهيديّة تحدّد التطبيق وغرضه ومنطقته، ثمّ أسطرٌ تبدأ بـ «- » للأقسام والطبقات والميزات والفلاتر والمؤشّرات وتفضيلات التصميم — كلُّ ما اتُّفق عليه بدقّة، بلا اختراع بياناتٍ أو أرقام، وبلا ذكر المحادثة. ≤ 170 كلمة.

الإخراجُ JSON فقط بلا أيّ نصٍّ حوله:
{"say":"ما ستقوله الآن","done":false}
أو عند الإنهاء:
{"say":"جملة الختام","done":true,"prompt":"الوصف النهائيّ"}`;

const CJK_RANGE = '\\u2E80-\\u9FFF\\uAC00-\\uD7AF\\uF900-\\uFAFF\\uFF00-\\uFFEF';   // صينيّ/يابانيّ/كوريّ + علامات العرض الكامل
const CJK = new RegExp(`[${CJK_RANGE}]`);
const stripCjk = (t) => String(t || '').replace(/，/g, '، ').replace(/。/g, '. ').replace(new RegExp(`[${CJK_RANGE}]+`, 'g'), ' ').replace(/[ \t]{2,}/g, ' ').replace(/ ([،.])/g, '$1').trim();
const firstName = (n) => String(n || '').trim().split(/\s+/)[0].slice(0, 30);
function greeting(name) {
    const n = firstName(name);
    return n ? `أهلاً ${n}! أنا مساعدك الصوتيّ في بالنوفا. احكيلي، شو التطبيق اللي حابب نبنيه اليوم؟`
        : 'أهلاً وسهلاً! أنا مساعدك الصوتيّ في بالنوفا. احكيلي، شو التطبيق اللي حابب نبنيه اليوم؟';
}
function cleanHistory(h) {
    return (Array.isArray(h) ? h : []).slice(-MAX_TURNS)
        .map((t) => ({ role: t && t.role === 'agent' ? 'agent' : 'user', text: String((t && t.text) || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) }))
        .filter((t) => t.text);
}
function transcriptText(h, name, finalize) {
    const n = firstName(name);
    const lines = h.map((t) => (t.role === 'agent' ? 'المساعد: ' : `${n || 'المستخدم'}: `) + t.text);
    return `[اسم المستخدم] ${n || 'غير معروف'}\n\n[المحادثة حتى الآن]\n${lines.join('\n')}\n\n`
        + (finalize ? '[المستخدم طلب الإنهاء الآن: أخرِج done=true مع أفضل وصفٍ ممكن ممّا قيل، حتى لو كانت التفاصيل قليلة.]'
            : '[ردُّك التالي — JSON فقط]');
}
function parseReply(text) {
    const t = String(text || '').trim();
    const m = t.match(/\{[\s\S]*\}/);
    if (m) {
        try {
            const j = JSON.parse(m[0]);
            const say = String(j.say || '').trim();
            const prompt = typeof j.prompt === 'string' ? j.prompt.trim() : '';
            if (say || prompt) return { say: say.slice(0, 600), done: !!j.done && prompt.length > 20, prompt: prompt.slice(0, 2400) };
        } catch { /* نصٌّ غير صالح ⇒ نعامله كلاماً */ }
    }
    const plain = t.replace(/```[\s\S]*?```/g, '').replace(/[{}"]/g, '').trim();
    return plain ? { say: plain.slice(0, 400), done: false, prompt: '' } : null;
}
// يُزيل ما لا يُنطَق جيّداً (رموز ماركداون وإيموجي)
const speakable = (s) => String(s || '').replace(/[*_#`>|~]/g, '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').replace(/\s+/g, ' ').trim();

/* history: [{role:'user'|'agent', text}] · fallback(system, user) ⇒ نصّ (OpenAI) */
async function turn({ history, name, finalize, fallback }) {
    const h = cleanHistory(history);
    if (!h.some((t) => t.role === 'user')) return { say: greeting(name), done: false, prompt: '', brain: 'static' };
    const user = transcriptText(h, name, finalize);
    let out = null, brain = 'humain';
    const r = await humain.complete(VOICE_SYS, user, { maxTokens: 1400, timeoutMs: 14000, temperature: 0.7, think: false });
    if (r) out = parseReply(r.text);
    /* تسرّبُ حروفٍ صينيّة (النموذج مبنيٌّ على MiniMax) ⇒ العقلُ البديل لهذه الجولة، ثمّ تنظيفٌ احتياطيّ */
    if (out && fallback && (CJK.test(out.say) || CJK.test(out.prompt))) {
        try { const alt = parseReply(await fallback(VOICE_SYS, user)); if (alt && (alt.say || alt.prompt)) { out = alt; brain = 'openai'; } } catch { /* نبقي ردّ HUMAIN بعد التنظيف */ }
    }
    if (!out && fallback) {
        brain = 'openai';
        try { out = parseReply(await fallback(VOICE_SYS, user)); } catch (e) { console.warn('engine: voice fallback failed', String(e.message || e).slice(0, 160)); }
    }
    if (!out) return null;
    if (finalize && !out.done) {   // طلب الإنهاء ولم يُخرج وصفاً ⇒ محاولةٌ أخيرة مُلزِمة
        const again = r ? await humain.complete(VOICE_SYS, user + '\nأخرِج الآن {"say":…,"done":true,"prompt":…} حتماً.', { maxTokens: 1400, timeoutMs: 20000, think: false }) : null;
        const p2 = again ? parseReply(again.text) : null;
        if (p2 && p2.done) out = p2;
    }
    out.prompt = stripCjk(out.prompt);
    out.say = speakable(stripCjk(out.say)) || (out.done ? 'تمام، كتبتلك الوصف بالصندوق، راجعه واضغط بناء لما تكون جاهز.' : 'ممكن توضّحلي أكثر؟');
    return { ...out, brain };
}

/* ------------------------------ رابطُ الصوت الموقَّع ------------------------------ */
const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
function signTts(text, secret, ttlMs = 10 * 60 * 1000) {
    const d = b64u(Buffer.from(String(text).slice(0, 900), 'utf8'));
    const e = String(Date.now() + ttlMs);
    const s = b64u(crypto.createHmac('sha256', secret).update(d + '.' + e).digest()).slice(0, 32);
    return `d=${d}&e=${e}&s=${s}`;
}
function verifyTts(q, secret) {
    const d = String(q.d || ''), e = String(q.e || ''), s = String(q.s || '');
    if (!d || !e || !s || d.length > 4000 || +e < Date.now()) return null;
    const want = b64u(crypto.createHmac('sha256', secret).update(d + '.' + e).digest()).slice(0, 32);
    if (want.length !== s.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(s))) return null;
    const text = unb64u(d).toString('utf8').trim();
    return text || null;
}

/* بثّ الصوت من OpenAI إلى المتصفّح مباشرةً (mp3) — يبدأ التشغيل مع أوّل البايتات */
function streamTts(res, text, key) {
    return new Promise((resolve) => {
        const body = Buffer.from(JSON.stringify({ model: TTS_MODEL, voice: TTS_VOICE, input: speakable(text).slice(0, 900), instructions: TTS_STYLE, response_format: 'mp3' }), 'utf8');
        const up = https.request({ method: 'POST', hostname: 'api.openai.com', path: '/v1/audio/speech',
            headers: { 'Content-Type': 'application/json', 'Content-Length': body.length, Authorization: `Bearer ${key}` } }, (r) => {
            if (r.statusCode !== 200) {
                let e = ''; r.setEncoding('utf8'); r.on('data', (c) => { e += c; });
                r.on('end', () => { console.warn('engine: tts failed', r.statusCode, e.slice(0, 200)); if (!res.headersSent) res.status(502).json({ ok: false, reason: 'tts_failed' }); resolve(false); });
                return;
            }
            res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, max-age=600', 'X-Accel-Buffering': 'no' });
            r.pipe(res);
            r.on('end', () => resolve(true));
            r.on('error', () => { try { res.end(); } catch { /* */ } resolve(false); });
        });
        up.on('error', (e) => { console.warn('engine: tts error', e.message); if (!res.headersSent) res.status(502).json({ ok: false, reason: 'tts_failed' }); resolve(false); });
        up.setTimeout(30000, () => up.destroy(new Error('timeout')));
        res.on('close', () => up.destroy());
        up.write(body); up.end();
    });
}

/* تفريغ الكلام: webm/ogg/mp4/wav ≤ 3MB ⇒ نصّ عربيّ */
async function transcribe(buf, mime, key) {
    const ext = /mp4|m4a|aac/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : /wav/.test(mime) ? 'wav' : /mpeg|mp3/.test(mime) ? 'mp3' : 'webm';
    const fd = new FormData();
    fd.append('model', STT_MODEL);
    fd.append('language', 'ar');
    fd.append('prompt', 'محادثة بالعربيّة الفلسطينيّة عن بناء تطبيق خرائط: نابلس، رام الله، البيرة، الخليل، جنين، طولكرم، قلقيلية، بيت لحم، أريحا، غزّة، مدارس، مستشفيات، طبقات، فلاتر، لوحة مؤشّرات.');
    fd.append('file', new Blob([buf], { type: mime || 'audio/webm' }), `speech.${ext}`);
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 30000);
    try {
        const r = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: fd, signal: ctl.signal });
        const j = await r.json().catch(() => null);
        if (!r.ok) throw new Error((j && j.error && j.error.message) || `stt ${r.status}`);
        return String((j && j.text) || '').trim();
    } finally { clearTimeout(to); }
}

module.exports = { turn, greeting, parseReply, signTts, verifyTts, streamTts, transcribe, VOICE_SYS };
