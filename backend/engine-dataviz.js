/* ============================================================================
   محرّكُ الرسوم البيانيّة — يختار الرسمَ من طبيعة البيانات لا من الذوق
   ----------------------------------------------------------------------------
   يقرأ حقولَ الطبقات الحقيقيّة (قبل تسليمها) ويُخرِج اقتراحاتٍ بأرقامها الفعليّة، وألوانُ الرسم هي
   ألوانُ مفتاح الخريطة نفسها. بلا نداء نموذج. القواعد:
     2–4 فئات ⇒ حلقة · 5–9 ⇒ أعمدةٌ أفقيّة مرتّبة · فئةٌ تهيمن (>88%) ⇒ رقمٌ لا رسم
     رقمٌ متّصل ⇒ توزيع · سنوات ⇒ أعمدةٌ زمنيّة · لا حقلَ دالّ ⇒ عددٌ فقط
   ============================================================================ */
const carto = require('./engine-carto');
const BAD = /name|اسم|title|عنوان|captur|تصوير|source|مصدر|version|molg|(^|_)ref|code|كود|objectid|globalid|_id$|^id$|shape_|st_/i;
const YEAR = /year|سنة|عام/i;
const MEASURE = /value|قيم|count|عدد|pop|سكان|height|ارتفاع|floors|طوابق|rate|نسب|capacity|سع[ةه]|students|طلاب/i;

function suggest(layer) {
    const fs = layer.features || []; if (fs.length < 6) return null;
    const out = [];
    for (const f of layer.fields || []) {
        const name = (f && f.name) || f; if (!name || name === layer.title || BAD.test(name)) continue;
        const p = carto.profile(fs, name); if (p.nonNull < fs.length * 0.4) continue;
        const year = YEAR.test(name);
        if (p.distinct >= 2 && p.distinct <= 12 && (p.numericShare < 0.6 || year) && p.distinct <= p.nonNull * 0.6) {
            const n = new Map(); for (const x of fs) { const v = x.properties && x.properties[name]; if (v != null && v !== '') n.set(String(v).trim(), (n.get(String(v).trim()) || 0) + 1); }
            const top = [...n].sort((a, b) => (year ? (a[0] < b[0] ? -1 : 1) : b[1] - a[1])), share = Math.max(...n.values()) / p.nonNull;
            if (share > 0.88) continue;
            out.push({ field: name, kind: year ? 'أعمدةٌ زمنيّة' : top.length <= 4 ? 'حلقة (doughnut) والمجموعُ في وسطها' : 'أعمدةٌ أفقيّة مرتّبة تنازليّاً', how: `g.countBy('${layer.id}','${name}')`, top, rank: (layer.style && layer.style.field === name ? 3 : 0) + (/type|class|status|نوع|استعمال|حال|تصنيف/i.test(name) ? 2 : 1) });
        } else if (p.numericShare > 0.85 && p.distinct > 12 && MEASURE.test(name)) {
            out.push({ field: name, kind: 'توزيعٌ تكراريّ (6–8 فئات)', how: `g.stats('${layer.id}').numeric['${name}']`, top: [], rank: 1 });
        }
    }
    return out.sort((a, b) => b.rank - a.rank).slice(0, 2);
}
function textFor(layers) {
    const L = [];
    for (const l of layers) {
        const s = suggest(l); if (!s || !s.length) continue;
        for (const x of s) L.push(`• ${l.name} حسب «${x.field}»: ${x.kind} ← ${x.how}${x.top.length ? ` — الفعليّ: ${x.top.slice(0, 6).map(([v, n]) => `${v.slice(0, 24)} ${n}`).join('، ')}` : ''}${l.style && l.style.field === x.field ? ' — بألوان مفتاح الخريطة نفسها (g.layers[].style.colors)' : ''}`);
        if (L.length >= 5) break;
    }
    return L.length ? `\n\n[محرّكُ الرسوم — أنسبُ تمثيلٍ لهذه البيانات. استعمل منها ما يخدم الطلب فقط، واحسب القيمَ وقت التشغيل:]\n${L.join('\n')}\n• رقمٌ واحدٌ ⇒ بطاقةٌ لا رسم. لا رسمَ دائريّاً لأكثر من 4 فئات، ولا ثلاثيّ الأبعاد، ولا محورين. عنوانُ الرسم يقول الخلاصة. النقرُ على عمودٍ يُصفّي الخريطة حيث ينفع.` : '';
}
module.exports = { textFor, suggest };
