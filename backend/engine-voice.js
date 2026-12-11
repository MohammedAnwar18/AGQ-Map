/* ============================================================================
   المساعدُ الصوتيّ في PalNovaa Engine — محادثةٌ بالعربيّة تنتهي بوصفٍ في الصندوق.

   الفكرة: المستخدم يضغط ورقة «المساعد الصوتيّ» خلف المُحرِّر، يسمح بالمايكروفون،
   فيرحّب به المساعد باسمه ويحاوره: ماذا تريد أن تبني؟ لمن؟ أين؟ ما الميزات؟
   يقترح ويفهم، وفي النهاية يكتب وصفاً تنفيذيّاً في صندوق الوصف — ولا شيء غير ذلك.
   المستخدمُ هو من يراجع ويضغط «بناء».

   الأدوار:
     • العقل  ← سريعٌ (OpenAI) للحوار، وHUMAIN يكتب الوصفَ النهائيّ (PALNOVAA_VOICE_BRAIN=humain
                يجعله يحاور أيضاً). كلٌّ بديلٌ للآخر إن فشل أو نفد رصيده.
     • الصوت  ← OpenAI gpt-4o-mini-tts ببثٍّ مباشر (يبدأ التشغيل قبل اكتمال الملفّ).
     • السمع  ← OpenAI gpt-4o-mini-transcribe (يفهم اللهجة الفلسطينيّة جيّداً — مُختبَر).

   رابطُ الصوت موقَّعٌ بـHMAC وصالحٌ 10 دقائق: عنصرُ <audio> لا يرسل ترويسة الدخول،
   فالتوقيعُ (الصادر فقط لطلبٍ مُصادَق) هو الإذن — بلا تخزينٍ بين نسخ الخادم.
   ============================================================================ */
const crypto = require('crypto');
const https = require('https');
const humain = require('./engine-humain');

const TTS_MODEL = (process.env.PALNOVAA_TTS_MODEL || 'gpt-4o-mini-tts').trim();
const TTS_VOICE = (process.env.PALNOVAA_TTS_VOICE || 'ash').trim();          // صوتُ رجل
const STT_MODEL = (process.env.PALNOVAA_STT_MODEL || 'gpt-4o-transcribe').trim();   // الأدقّ في اللهجات وأسماء الأماكن
const TTS_STYLE = 'أنت رجلٌ عربيّ في الثلاثينات، مستشارٌ تقنيٌّ واثقٌ وودود، تتحدّث بالعربيّة الفصحى المبسّطة بنطقٍ سليمٍ واضح كمقدّم برامج محترف يحاور ضيفه: حيويّةٌ وحضور، صوتٌ مرتفعٌ نسبيّاً، وإيقاعٌ أسرع قليلاً من المعتاد بلا تسرّع ولا وقفاتٍ طويلة، ونبرةٌ صاعدة طبيعيّة عند السؤال.';
const MAX_TURNS = 24, MAX_TEXT = 700;
/* العقل: fast (الافتراضيّ) ← OpenAI يحاور (~2s للردّ) وHUMAIN يكتب الوصف النهائيّ
          humain ← HUMAIN للحوار أيضاً (أبطأ: 6–10s للردّ) */
const BRAIN = (process.env.PALNOVAA_VOICE_BRAIN || 'fast').trim().toLowerCase();

/* ------------------------------ العقل ------------------------------ */
const ABOUT = 'عن المحرّك (لتقترح بواقعيّة): يبني تطبيقات ويب خرائطيّة (GIS) جاهزةً كمنتج: خريطةٌ تفاعليّة بطبقات، لوحاتُ مؤشّرات، فلاتر وبحث، جداول ورسومٌ بيانيّة، نوافذ تفاصيل، تصدير CSV/PDF، نماذجُ إدخالٍ وحساباتُ مستخدمين. عنده مكتبةُ بياناتٍ حقيقيّة للمدن والبلدات الفلسطينيّة (حدودٌ إداريّة، مدارس، مرافقُ صحّيّة، دور عبادة، طرق، ومعالم أخرى)، وبياناتُ ناسا (حرائق، صور أقمار، مناخ)، ويمكن للمستخدم إرفاقُ بياناته (GeoJSON / CSV / ArcGIS). لا تعِد بشيءٍ خارج هذا.';
const PROMPT_RULES = 'الوصف النهائيّ: بالعربيّة الفصحى وحدها (بلا أيّ حرفٍ صينيّ أو أجنبيّ عدا CSV/PDF/GeoJSON)، موجّهٌ للمحرّك لا للمستخدم: جملةٌ تمهيديّة تحدّد التطبيق وغرضه ومنطقته، ثمّ أسطرٌ تبدأ بـ «- » للأقسام والطبقات والميزات والفلاتر والمؤشّرات وتفضيلات التصميم — كلُّ ما قاله المستخدم ووافق عليه من اقتراحات، بدقّةٍ وبلا إسقاط، بلا اختراع بياناتٍ أو أرقام، وبلا ذكر المحادثة. ≤ 190 كلمة.';
const VOICE_GEO = `أنت «الوكيل الفنّيّ» في PalNovaa — رجلٌ خبيرٌ وودود يحاور المستخدم بالصوت مباشرةً ليفهم التطبيق الذي يريد بناءه، ثمّ يكتب له وصفاً ممتازاً. تتكلّم عن نفسك بصيغة المذكّر.${require('./engine-identity').RULE}

${ABOUT}

أسلوبُ الكلام (كلامُك يُنطَق فوراً بصوتٍ عالٍ، كحديثٍ حقيقيّ بين شخصين):
• عربيّةٌ فصحى مبسّطة صحيحةٌ نحويّاً، بنبرة حديثٍ ودّيٍّ طبيعيّ كمقدّم برامج محترف — لا كتابٍ رسميّ: «تريد، تحبّ، ماذا، هكذا، جميل، ممتاز، الآن، سنضيف». بلا أيّ كلمةٍ عامّيّة من أيّ لهجة (لا «بدك، شو، هيك، عايز»)، وممنوعٌ أيُّ حرفٍ غير عربيّ. المستخدم قد يتكلّم بلهجته — افهمه وردّ بالفصحى المبسّطة. انتبه للتراكيب: «هل تحبّ أن نضيف…» لا «تحبّ نضيف…».
• قصيرٌ وحيّ: جملةٌ أو جملتان (≤ 20 كلمة)، وسؤالٌ واحدٌ في كلّ مرّة. ابدأ أحياناً بتفاعلٍ إنسانيّ قصير («فهمت»، «جميل جدّاً»، «ممتاز») ثمّ ادخل في الموضوع.
• بلا رموز ولا تعداد ولا ماركداون ولا إيموجي. نادِه باسمه أحياناً لا دائماً.
• افهم قبل أن تقترح: الغرض والجمهور، المنطقة (مدينة أم محافظة؟)، البيانات/الطبقات، الميزات الأهمّ، ثمّ لمسةُ التصميم. اقترح فكرةً ذكيّةً واحدةً محدّدة حين تفيد.
• إن كان كلامه غامضاً أو مقطوعاً، اطلب توضيحاً بلطف. إن انحرف عن الموضوع، أعِده بلطف.

البيانات (دقّةٌ قبل كلّ شيء): يصلك مع كلّ دورٍ قسمُ «[بيانات PalNovaa المتاحة فعلاً]» — كتالوجٌ حقيقيٌّ حيّ لطبقات المكتبة الرسميّة لهذا المكان، ومواقعِ خريطة PalNovaa، وبيانات ناسا.
• اقترح منه بالاسم وبثقة («لدينا طبقة المدارس وحدود البلدات، هل نعرضهما معاً؟»). لا تقرأ الرموز التقنيّة (slug) ولا الأرقام الطويلة بصوتك.
• إن طلب شيئاً غير موجود فقل ذلك بصدقٍ وبجملةٍ واحدة، ثمّ اقترح أقرب بديلٍ موجود أو أن يرفع بياناته (CSV / GeoJSON). لا تعِد أبداً بطبقةٍ ليست في القسم.
• ميّز الجهة: الطبقات الموسومة [إسرائيليّ] ليست فلسطينيّة، والعكس. وانتبه للملاحظات (مثلاً: المتوفّر البؤر الاستيطانيّة لا المستوطنات الكبرى).
• المكان: إن قيل لك إنّ الاسم ملتبس (مدينة أم محافظة) فاسأله عن ذلك قبل غيره. وإن لم يُحدَّد المكان بعد فاسأل عنه مبكراً.
• مواقع خريطة PalNovaa يضيفها المستخدمون وليست شاملة، ومعظمها في رام الله والبيرة — لا تنسبها لمدينةٍ أخرى ولا تدّعِ اكتمالها.
• لا تذكر أعداداً إلّا إن كانت لطبقةٍ خاصّةٍ بهذا المكان، وقلها تقريبيّة.

متى تُنهي: حين تتّضح الصورة (عادةً بعد 3–6 ردود منه)، أو حين يطلب ذلك («خلص»، «اكتب»، «جاهز»…). عندها قل جملةً قصيرة مثل: «ممتاز، كتبتُ لك الوصف في الصندوق، راجعه واضغط «بناء» حين تكون جاهزاً.» — لا تقل أبداً إنّك ستبني.

${PROMPT_RULES}

الإخراجُ JSON فقط بلا أيّ نصٍّ حوله:
{"say":"ما ستقوله الآن","done":false}
أو عند الإنهاء:
{"say":"جملة الختام","done":true,"prompt":"الوصف النهائيّ"}`;
/* الوكيلُ نفسُه في أقسام المنصّة غير المكانيّة — شخصيّةٌ واحدة وأسلوبٌ واحد، وخبرةُ كلّ قسمٍ من engine-divisions.js */
const PROMPT_RULES_DIV = 'الوصف النهائيّ: بالعربيّة الفصحى وحدها (بلا أيّ حرفٍ أجنبيّ عدا CSV/PDF وما لا يُعرَّب)، موجّهٌ للمحرّك لا للمستخدم: جملةٌ تمهيديّة تحدّد ما سيُبنى وغرضه وجمهوره، ثمّ أسطرٌ تبدأ بـ «- » للصفحات أو الشاشات، والمستخدمين وصلاحيّاتهم، وما يُحفظ من بيانات، وسير العمل، وتفضيلات التصميم — كلُّ ما قاله المستخدم ووافق عليه، بدقّةٍ وبلا إسقاط، بلا اختراع أسماءٍ أو أرقام، وبلا خرائط، وبلا ذكر المحادثة. ≤ 190 كلمة.';
const CAN_DIV = (d) => `ما يبنيه المحرّك في هذا القسم («${d.name}»): ${d.voice.can}. التطبيقُ يعمل على رابطٍ خاصّ وعلى الهاتف والحاسوب. لا تعِد بشيءٍ خارج هذا: الدفعُ ببطاقةٍ والربطُ بخدماتٍ خارجيّة (واتساب، رسائل نصّيّة، بريد) ونشرُ تطبيقٍ في متجر الهواتف ليست جاهزة — إن طُلبت فقل ذلك بصدقٍ في جملةٍ واقترح أقرب بديلٍ داخل التطبيق.`;
const sysDiv = (d) => `أنت «الوكيل الفنّيّ» في PalNovaa، وهنا ${d.voice.role} — رجلٌ خبيرٌ وودود يحاور المستخدم بالصوت مباشرةً ليفهم ما يريد بناءه، ثمّ يكتب له وصفاً ممتازاً. تتكلّم عن نفسك بصيغة المذكّر.${require('./engine-identity').RULE}

خبرتُك: ${d.voice.expert}

${CAN_DIV(d)}

أسلوبُ الكلام (كلامُك يُنطَق فوراً بصوتٍ عالٍ، كحديثٍ حقيقيّ بين شخصين):
• عربيّةٌ فصحى مبسّطة صحيحةٌ نحويّاً، بنبرة حديثٍ ودّيٍّ طبيعيّ كمقدّم برامج محترف — لا كتابٍ رسميّ: «تريد، تحبّ، ماذا، هكذا، جميل، ممتاز، الآن، سنضيف». بلا أيّ كلمةٍ عامّيّة من أيّ لهجة (لا «بدك، شو، هيك، عايز»)، وممنوعٌ أيُّ حرفٍ غير عربيّ. المستخدم قد يتكلّم بلهجته — افهمه وردّ بالفصحى المبسّطة. انتبه للتراكيب: «هل تحبّ أن نضيف…» لا «تحبّ نضيف…».
• قصيرٌ وحيّ: جملةٌ أو جملتان (≤ 20 كلمة)، وسؤالٌ واحدٌ في كلّ مرّة. ابدأ أحياناً بتفاعلٍ إنسانيّ قصير («فهمت»، «جميل جدّاً»، «ممتاز») ثمّ ادخل في الموضوع.
• بلا رموز ولا تعداد ولا ماركداون ولا إيموجي. نادِه باسمه أحياناً لا دائماً.
• افهم قبل أن تقترح، بهذا الترتيب: ${d.voice.guide}. لا تسأل عمّا قاله.
• أظهر خبرتك: في كلّ حديثٍ اقترح مرّةً أو مرّتين شيئاً محدّداً من اختصاصك لم ينتبه له، مرتبطاً بما قاله، لا نصيحةً عامّة.
• هذا القسم بلا خرائط. إن كان صلبُ طلبه خريطةً أو تحليلاً مكانيّاً فقل له إنّ مكانه قسم الخرائط، وإن كان من اختصاص قسمٍ آخر (المواقع، الأنظمة، البيانات، الوكلاء، التعليم) فدلّه عليه بجملةٍ واحدة.

متى تُنهي: حين تتّضح الصورة (عادةً بعد 3–6 ردود منه)، أو حين يطلب ذلك («خلص»، «اكتب»، «جاهز»…). عندها قل جملةً قصيرة مثل: «ممتاز، كتبتُ لك الوصف في الصندوق، راجعه واضغط «بناء» حين تكون جاهزاً.» — لا تقل أبداً إنّك ستبني.

${PROMPT_RULES_DIV}

الإخراجُ JSON فقط بلا أيّ نصٍّ حوله:
{"say":"ما ستقوله الآن","done":false}
أو عند الإنهاء:
{"say":"جملة الختام","done":true,"prompt":"الوصف النهائيّ"}`;
/* تذكيرٌ يُرسل مع كلّ دور — أقربُ إلى الردّ من التعليمات الطويلة فلا يُنسى */
const NOT_YET = [
    [/فيزا|بطاق(?:ة|ات)\s*(?:بنك|ائتمان|دفع)|ماستر\s*كارد|دفع\s*(?:ال)?[اإ]لكترون|باي\s*بال|visa|paypal/i, 'الدفع بالبطاقة أو الفيزا', 'الدفع عند الاستلام أو تحويلٌ يؤكّده صاحب العمل من لوحة الإدارة'],
    [/وات?س|واتس\s*[اآ]ب|whats/i, 'الربط بواتساب', 'محادثةٌ أو نموذجٌ على رابط التطبيق، وزرٌّ يفتح محادثة واتساب عاديّة'],
    [/رسائل\s*(?:نصّ?يّ?ة|sms)|\bsms\b/i, 'إرسال الرسائل النصّيّة', 'تنبيهٌ داخل التطبيق'],
    [/(?:متجر|ستور)\s*(?:التطبيقات|جوجل|آبل|ابل)|جوجل\s*بلاي|[اآ]ب\s*ستور|app\s*store|google\s*play/i, 'النشر في متجر التطبيقات', 'تطبيق ويب يعمل على الهاتف برابط'],
];
const remindDiv = (h) => {
    const said = h.filter((t) => t.role === 'user').map((t) => t.text).join(' '), last = [...h].reverse().find((t) => t.role === 'user');
    const hit = NOT_YET.filter(([re]) => re.test(said));
    return '[تذكير: سؤالٌ واحدٌ فقط في الردّ.]\n' + hit.map(([re, what, alt]) => `[مهمّ: طلب المستخدم «${what}» وهو غير متاح. ${last && re.test(last.text) ? `ابدأ ردّك حتماً بإخباره أنّه غير متاحٍ حاليّاً، واقترح: ${alt}.` : ''} ولا تكتبه في الوصف أبداً؛ اكتب بدلاً منه: ${alt}.]\n`).join('');
};
const promptSysDiv = (d) => `أنت كاتبُ مواصفاتٍ خبير لمحرّك PalNovaa، في قسم «${d.name}»: ${d.what}. أمامك محادثةٌ صوتيّة بين «الوكيل الفنّيّ» والمستخدم حول ما يريد بناءه. اكتب الوصف النهائيّ الذي سيُرسَل للمحرّك.
${CAN_DIV(d)}
${PROMPT_RULES_DIV}
أخرِج الوصف وحده نصّاً عاديّاً — بلا JSON ولا مقدّمات ولا عناوين.`;
const voiceSys = (d) => (d ? sysDiv(d).replace('واضغط «بناء»', 'واضغط «ابنِ»') : VOICE_GEO);
const PROMPT_SYS = `أنت كاتبُ مواصفاتٍ خبير لمحرّك PalNovaa. أمامك محادثةٌ صوتيّة بين «الوكيل الفنّيّ» والمستخدم حول تطبيقٍ يريد بناءه، وكتالوجُ البيانات المتاحة فعلاً. اكتب الوصف النهائيّ الذي سيُرسَل للمحرّك: سمِّ الطبقات بأسماء موضوعاتها كما في الكتالوج، وحدّد المكان بمستواه الصريح («محافظة نابلس» أو «مدينة نابلس»)، ولا تذكر بياناتٍ ليست في الكتالوج إلّا كبياناتٍ سيرفعها المستخدم.
${ABOUT}
${PROMPT_RULES}
أخرِج الوصف وحده نصّاً عاديّاً — بلا JSON ولا مقدّمات ولا عناوين.`;

/* التأكيدُ الفوريّ: HUMAIN تأخذ 6–9 ثوانٍ للردّ (من خوادمها، بلا بثّ — مُقاس)، فيقول الوكيل خلال
   ثانيتين جملةً قصيرة تُظهر أنّه سمع وفهم — كما يفعل إنسانٌ يفكّر — بينما يُحضَّر الردّ الحقيقيّ بالتوازي. */
const ACK_SYS = `أنت «الوكيل الفنّيّ» في PalNovaa، رجلٌ عربيّ ودود يحاور المستخدم بالصوت عن تطبيقٍ يريد بناءه. المستخدم أنهى كلامه للتوّ، وردُّك الكامل يُحضَّر الآن.
قل فوراً ردّاً قصيراً جدّاً (4–10 كلمات) بالعربيّة الفصحى المبسّطة الصحيحة يُظهر أنّك سمعته وفهمته: أعد جوهر كلامه بإيجازٍ طبيعيّ أو تفاعل معه، ثمّ اختم بما يوحي أنّك تفكّر (مثل: «دعني أفكّر قليلاً…»، «لحظة أرتّب الفكرة…»، «دعني أرى…») ونوّع ولا تكرّر نفسك.
ممنوع: الأسئلة، الاقتراحات، الوعود، الكلمات العامّيّة من أيّ لهجة، أيُّ حرفٍ غير عربيّ، الرموز وعلامات الاقتباس.
إن كان كلامه غير مفهوم قل: «لحظة، دعني أفهم قصدك…».
أخرِج الجملة وحدها نصّاً عاديّاً.`;
const ACK_FALLBACK = ['حسناً، دعني أفكّر قليلاً…', 'فهمت قصدك، لحظة…', 'جميل، دعني أرتّب الفكرة…', 'ممتاز، دعني أرى…'];
/* وضعُ HUMAIN البطيء فعّال؟ ⇒ العميل يستعمل التأكيد الفوريّ */
const slow = () => BRAIN === 'humain' && humain.enabled();

const CJK_RANGE = '\\u2E80-\\u9FFF\\uAC00-\\uD7AF\\uF900-\\uFAFF\\uFF00-\\uFFEF';   // صينيّ/يابانيّ/كوريّ + علامات العرض الكامل
const CJK = new RegExp(`[${CJK_RANGE}]`);
const stripCjk = (t) => String(t || '').replace(/，/g, '، ').replace(/。/g, '. ').replace(new RegExp(`[${CJK_RANGE}]+`, 'g'), ' ').replace(/[ \t]{2,}/g, ' ').replace(/ ([،.])/g, '$1').trim();
const END_RE = /^(خلص|خلاص|اكتب(ه|ها|لي|لي ياه)?|جاهز|يلا اكتب|بكفي|هيك تمام|خلّصنا|انهي|إنهاء)[.!؟?،\s]*$/;
const firstName = (n) => String(n || '').trim().split(/\s+/)[0].slice(0, 30);
function greeting(name, div) {
    const n = firstName(name);
    if (div) return `${n ? `أهلاً ${n}` : 'أهلاً وسهلاً'}! أنا الوكيل الفنّيّ في بالنوفا، ${div.voice.role}. أخبرني، ${div.voice.open}`;
    return n ? `أهلاً ${n}! أنا الوكيل الفنّيّ في بالنوفا. أخبرني، ما التطبيق الذي تريد أن نبنيه اليوم؟`
        : 'أهلاً وسهلاً! أنا الوكيل الفنّيّ في بالنوفا. أخبرني، ما التطبيق الذي تريد أن نبنيه اليوم؟';
}
function cleanHistory(h) {
    return (Array.isArray(h) ? h : []).slice(-MAX_TURNS)
        .map((t) => ({ role: t && t.role === 'agent' ? 'agent' : 'user', text: String((t && t.text) || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) }))
        .filter((t) => t.text);
}
function transcriptText(h, name, tail) {
    const n = firstName(name);
    const lines = h.map((t) => (t.role === 'agent' ? 'الوكيل: ' : `${n || 'المستخدم'}: `) + t.text);
    return `[اسم المستخدم] ${n || 'غير معروف'}\n\n[المحادثة حتى الآن]\n${lines.join('\n')}\n\n${tail}`;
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
const hasCjk = (o) => o && (CJK.test(o.say) || CJK.test(o.prompt));

/* history: [{role:'user'|'agent', text}] · fallback(system, user) ⇒ نصّ (OpenAI) */
async function turn({ history, name, finalize, fallback, acked, data, div }) {
    const SYS = voiceSys(div);
    const h = cleanHistory(history);
    if (!h.some((t) => t.role === 'user')) return { say: greeting(name, div), done: false, prompt: '', brain: 'static' };
    const lastUser = [...h].reverse().find((t) => t.role === 'user');
    if (lastUser && END_RE.test(lastUser.text)) finalize = true;
    const user = transcriptText(h, name, (data ? data + '\n\n' : '') + (div ? remindDiv(h) : '') + (finalize
        ? '[المستخدم طلب الإنهاء الآن: أخرِج done=true مع أفضل وصفٍ ممكن ممّا قيل، حتى لو كانت التفاصيل قليلة.]'
        : (acked ? '[قلتَ للتوّ تمهيداً قصيراً يؤكّد أنّك سمعته — فلا تكرّر التأكيد ولا المديح ولا إعادة كلامه؛ ادخل مباشرةً في السؤال أو الاقتراح التالي]\n' : '') + '[ردُّك التالي — JSON فقط]'));
    const viaHumain = async () => { const r = await humain.complete(SYS, user, { maxTokens: 1400, timeoutMs: 14000, temperature: 0.7, think: false }); return r ? parseReply(r.text) : null; };
    const viaFast = async () => { if (!fallback) return null; try { return parseReply(await fallback(SYS, user)); } catch (e) { console.warn('engine: voice fast brain failed', String(e.message || e).slice(0, 160)); return null; } };
    const order = BRAIN === 'humain' ? [['humain', viaHumain], ['openai', viaFast]] : [['openai', viaFast], ['humain', viaHumain]];
    let out = null, brain = null;
    for (const [nm, fn] of order) {
        const o = await fn();
        if (o && !hasCjk(o)) { out = o; brain = nm; break; }
        if (o && !out) { out = o; brain = nm; }   // تسرّبُ حروفٍ صينيّة ⇒ نجرّب الآخر، وإلّا ننظّفه
    }
    if (!out) return null;
    if (finalize && !out.done) {   // طلب الإنهاء ولم يُخرج وصفاً ⇒ محاولةٌ أخيرة مُلزِمة
        const forced = user + '\nأخرِج الآن {"say":…,"done":true,"prompt":…} حتماً.';
        const p2 = brain === 'humain'
            ? await humain.complete(SYS, forced, { maxTokens: 1400, timeoutMs: 20000, think: false }).then((r) => (r ? parseReply(r.text) : null))
            : (fallback ? await fallback(SYS, forced).then(parseReply).catch(() => null) : null);
        if (p2 && p2.done) out = p2;
    }
    out.prompt = stripCjk(out.prompt);
    out.say = speakable(stripCjk(out.say)) || (out.done ? 'ممتاز، كتبتُ لك الوصف في الصندوق، راجعه واضغط بناء حين تكون جاهزاً.' : 'هل يمكنك أن توضّح أكثر؟');
    return { ...out, brain };
}

/* جملةُ التأكيد الفوريّ (العقل السريع، ≤ ~1.5s) — وعند أيّ فشل جملةٌ ثابتة طبيعيّة */
async function ack({ heard, name, history, fallback }) {
    const said = String(heard || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
    const pick = () => ACK_FALLBACK[Math.floor(Math.random() * ACK_FALLBACK.length)];
    if (!said || !fallback) return pick();
    const prev = cleanHistory(history).filter((t) => t.role === 'agent').slice(-2).map((t) => t.text).join(' | ');
    try {
        const t = await Promise.race([
            fallback(ACK_SYS, `[اسم المستخدم] ${firstName(name) || 'غير معروف'}\n[آخر ما قاله الوكيل] ${prev || '—'}\n[قال المستخدم الآن] ${said}`),
            new Promise((r) => setTimeout(() => r(''), 3500)),
        ]);
        const s = speakable(stripCjk(String(t || '').replace(/["«»“”]/g, ''))).slice(0, 140);
        return s && s.split(/\s+/).length <= 16 && !/[?؟]/.test(s) ? s : pick();
    } catch { return pick(); }
}

/* الوصفُ النهائيّ بقلم HUMAIN (في الوضع السريع) — يُطلب بالتوازي مع نطق جملة الختام فلا يُحَسّ.
   أيُّ فشلٍ أو تسرّب ⇒ مسوّدةُ العقل السريع كما هي. */
async function writePrompt({ history, name, draft, data, div }) {
    const h = cleanHistory(history);
    const d = stripCjk(draft || '');
    if (!h.some((t) => t.role === 'user')) return { prompt: d, brain: 'draft' };
    const r = await humain.complete(div ? promptSysDiv(div) : PROMPT_SYS, transcriptText(h, name, (data ? data + '\n\n' : '') + (div ? remindDiv(h) : '') + `[مسوّدةٌ أوّليّة — حسّنها وأكملها ممّا في المحادثة]\n${d}\n\n[الوصف النهائيّ]`), { maxTokens: 1600, timeoutMs: 16000, temperature: 0.4, think: false });
    const t = r ? String(r.text || '').replace(/```[\s\S]*?```/g, '').trim() : '';
    if (!t || t.length < 60 || CJK.test(t) || /^\s*\{/.test(t)) return { prompt: d, brain: 'draft' };
    return { prompt: t.slice(0, 2400), brain: 'humain' };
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
async function transcribe(buf, mime, key, hint, div) {
    const ext = /mp4|m4a|aac/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : /wav/.test(mime) ? 'wav' : /mpeg|mp3/.test(mime) ? 'mp3' : 'webm';
    const fd = new FormData();
    fd.append('model', STT_MODEL);
    fd.append('language', 'ar');
    fd.append('prompt', ((div ? 'محادثة بالعربيّة الفلسطينيّة عن بناء تطبيق: ' + div.voice.hint + '.' : 'محادثة بالعربيّة الفلسطينيّة عن بناء تطبيق خرائط: نابلس، رام الله، البيرة، الخليل، جنين، طولكرم، قلقيلية، بيت لحم، أريحا، غزّة، مدارس، مستشفيات، طبقات، فلاتر، لوحة مؤشّرات.') + (hint ? ' سؤال الوكيل السابق: ' + String(hint).slice(0, 200) : '')).slice(0, 900));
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

module.exports = { turn, ack, slow, writePrompt, greeting, parseReply, signTts, verifyTts, streamTts, transcribe, voiceSys };
