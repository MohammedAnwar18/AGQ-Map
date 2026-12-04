/* PalNovaa Topology — كتالوجُ القواعد (نفس أسماء ArcGIS ومعانيها)
   كلّ قاعدة: الطبقةُ الأولى (a) بنوعها، والثانية (b) إن لزمت، والإصلاحاتُ المتاحة لأخطائها.
   الكتالوج نفسه يقرؤه الواجهة والعامل (worker) — مصدرٌ واحد للحقيقة. */

export const GEOM = { polygon: 'مساحات', line: 'خطوط', point: 'نقاط' };

// الإصلاحات: id → وصفٌ عربيّ قصير (يظهر على الزرّ) + شرح
export const FIXES = {
  subtract_both: { label: 'طرح من الطرفين', hint: 'يُزال الجزء المتراكب من كلّ المضلّعات المشتركة (قد ينشأ فراغ).' },
  merge_larger: { label: 'دمج مع الأكبر', hint: 'يبقى الجزء المتراكب في المضلّع الأكبر ويُطرح من البقيّة.' },
  merge_smaller: { label: 'دمج مع الأصغر', hint: 'يبقى الجزء المتراكب في المضلّع الأصغر ويُطرح من البقيّة.' },
  subtract_dup: { label: 'إزالة الجزء المكرّر', hint: 'يُزال الجزء المتراكب من الخطّ الأقصر ويبقى في الأطول.' },
  subtract_a: { label: 'طرح من الأولى', hint: 'يُزال الجزء المخالف من معالم الطبقة الأولى.' },
  subtract_b: { label: 'طرح من الثانية', hint: 'يُزال الجزء المخالف من معالم الطبقة الثانية.' },
  fill_gap: { label: 'سدّ الفراغ', hint: 'يُضمّ الفراغ إلى المضلّع المجاور الذي يشاركه أطولَ حدّ.' },
  create_feature: { label: 'إنشاء معلم', hint: 'يُنشأ معلمٌ جديد من شكل الخطأ.' },
  clip_to_cover: { label: 'قصّ على الغطاء', hint: 'يُقصّ المعلم ليبقى داخل ما يغطّيه فقط.' },
  create_line_b: { label: 'إضافة خطّ مفقود', hint: 'يُضاف الحدّ غير المغطّى خطّاً جديداً إلى طبقة الخطوط.' },
  create_point_b: { label: 'إضافة نقطة', hint: 'تُضاف نقطةٌ جديدة إلى طبقة النقاط في الموضع المناسب.' },
  delete_extra_points: { label: 'إبقاء الأقرب للمركز', hint: 'تُبقى النقطة الأقرب لمركز المضلّع وتُحذف النقاط الزائدة داخله.' },
  split: { label: 'قسمة عند التقاطع', hint: 'تُقسم الخطوط عند نقطة الالتقاء فتصبح نهاياتٍ مشتركة.' },
  simplify: { label: 'تبسيط الخطّ', hint: 'يُزال المقطع المكرّر من مسار الخطّ نفسه.' },
  extend: { label: 'مدّ إلى الأقرب', hint: 'تُمدّ النهاية المعلّقة إلى أقرب خطٍّ ضمن المسافة المحدّدة.' },
  trim: { label: 'قصّ الزائد', hint: 'يُقصّ الجزء المعلّق الزائد بعد آخر تقاطع إن كان أقصر من المسافة المحدّدة.' },
  snap: { label: 'التقاط', hint: 'تُلصق النهاية بأقرب نهايةٍ أو خطٍّ ضمن المسافة المحدّدة.' },
  merge_lines: { label: 'دمج الخطّين', hint: 'يُدمج الخطّان الملتقيان في سجلٍّ واحد (بخصائص الأطول).' },
  explode: { label: 'تفكيك الأجزاء', hint: 'يُفكّك السجلّ متعدّد الأجزاء إلى سجلّاتٍ منفصلة.' },
  delete_feature: { label: 'حذف المعلم', hint: 'يُحذف المعلم المخالف كلّه.' },
};

/* a / b: نوع هندسة الطبقة. b غائبة = قاعدةٌ على طبقةٍ واحدة.
   fixes: الإصلاحات المتاحة (بالترتيب: الأوّل هو المقترح في «أصلح الكل») */
export const RULES = [
  // ── المساحات ──
  { id: 'pg_no_overlap', group: 'polygon', en: 'Must Not Overlap', ar: 'لا تتراكب', a: 'polygon',
    desc: 'مضلّعات الطبقة نفسها لا تتشارك أيّ مساحة. مسموحٌ التلامس عند نقطة أو الاشتراك بحدّ.', fixes: ['merge_larger', 'merge_smaller', 'subtract_both'] },
  { id: 'pg_no_gaps', group: 'polygon', en: 'Must Not Have Gaps', ar: 'بلا فراغات', a: 'polygon',
    desc: 'المضلّعات تشكّل تغطيةً متّصلة بلا فراغاتٍ بينها. الحدّ الخارجيّ للتغطية ليس خطأ.', fixes: ['fill_gap', 'create_feature'] },
  { id: 'pg_no_overlap_with', group: 'polygon', en: 'Must Not Overlap With', ar: 'لا تتراكب مع', a: 'polygon', b: 'polygon',
    desc: 'مضلّعات طبقتين مختلفتين لا تتشارك أيّ مساحة (مثل اليابسة والبحيرات).', fixes: ['subtract_a', 'subtract_b'] },
  { id: 'pg_covered_by', group: 'polygon', en: 'Must Be Covered By', ar: 'مغطّاة بمضلّعٍ واحد من', a: 'polygon', b: 'polygon',
    desc: 'كلّ مضلّع في الأولى يقع بالكامل داخل مضلّعٍ واحد من الثانية (كلّ قطعة داخل حوضٍ واحد).', fixes: ['clip_to_cover'] },
  { id: 'pg_covered_by_class', group: 'polygon', en: 'Must Be Covered By Feature Class Of', ar: 'مغطّاة بمجموع', a: 'polygon', b: 'polygon',
    desc: 'كلّ مضلّع في الأولى مغطّى بالكامل بمضلّعٍ أو مجموعة مضلّعات من الثانية.', fixes: ['clip_to_cover'] },
  { id: 'pg_cover_each_other', group: 'polygon', en: 'Must Cover Each Other', ar: 'تغطّيان بعضهما', a: 'polygon', b: 'polygon',
    desc: 'الطبقتان تغطّيان المساحة الإجماليّة نفسها، والتقسيم الداخليّ قد يختلف.', fixes: ['subtract_a', 'subtract_b'] },
  { id: 'pg_boundary_by_line', group: 'polygon', en: 'Boundary Must Be Covered By', ar: 'حدودها مغطّاة بخطوط', a: 'polygon', b: 'line',
    desc: 'حدود المضلّعات تتطابق مع معالم طبقة خطوط (حدود القطع على خطوط الحدود المساحيّة).', fixes: ['create_line_b'] },
  { id: 'pg_boundary_by_boundary', group: 'polygon', en: 'Area Boundary Must Be Covered By Boundary Of', ar: 'حدودها على حدود', a: 'polygon', b: 'polygon',
    desc: 'حدود مضلّعات الأولى تتطابق مع حدود مضلّعات الثانية.', fixes: [] },
  { id: 'pg_contains_point', group: 'polygon', en: 'Contains Point', ar: 'تحتوي نقطة', a: 'polygon', b: 'point',
    desc: 'كلّ مضلّع يحتوي نقطةً واحدة على الأقلّ في داخله. النقطة على الحدّ لا تُحسب.', fixes: ['create_point_b'] },
  { id: 'pg_contains_one_point', group: 'polygon', en: 'Contains One Point', ar: 'تحتوي نقطةً واحدة', a: 'polygon', b: 'point',
    desc: 'كلّ مضلّع يحتوي نقطةً واحدة بالضبط، وكلّ نقطة داخل مضلّعٍ واحد فقط.', fixes: ['create_point_b', 'delete_extra_points'] },

  // ── الخطوط ──
  { id: 'ln_no_overlap', group: 'line', en: 'Must Not Overlap', ar: 'لا تتراكب', a: 'line',
    desc: 'خطّان في الطبقة نفسها لا يمشيان فوق بعض على جزءٍ مشترك. التقاطع عند نقطة مسموح.', fixes: ['subtract_dup'] },
  { id: 'ln_no_overlap_with', group: 'line', en: 'Must Not Overlap With', ar: 'لا تتراكب مع', a: 'line', b: 'line',
    desc: 'لا مقاطع خطّيّة مشتركة بين طبقتين (الطريق يعبر النهر عند نقطة، لا يسير فوقه).', fixes: ['subtract_a', 'subtract_b'] },
  { id: 'ln_no_intersect', group: 'line', en: 'Must Not Intersect', ar: 'لا تتقاطع', a: 'line',
    desc: 'لا تقاطع داخليّ ولا تراكب بين خطوط الطبقة. نهايةٌ تلمس منتصف خطّ (وصلة T) مسموحة.', fixes: ['split', 'subtract_dup'] },
  { id: 'ln_no_intersect_with', group: 'line', en: 'Must Not Intersect With', ar: 'لا تتقاطع مع', a: 'line', b: 'line',
    desc: 'لا تقاطع داخليّ ولا تراكب بين خطوط طبقتين مختلفتين.', fixes: ['split', 'subtract_a'] },
  { id: 'ln_no_intersect_touch', group: 'line', en: 'Must Not Intersect Or Touch Interior', ar: 'لا تتقاطع ولا تلمس الداخل', a: 'line',
    desc: 'الالتقاء مسموحٌ نهايةً بنهاية فقط؛ وصلة T خطأ.', fixes: ['split', 'subtract_dup'] },
  { id: 'ln_no_intersect_touch_with', group: 'line', en: 'Must Not Intersect Or Touch Interior With', ar: 'لا تتقاطع ولا تلمس داخل', a: 'line', b: 'line',
    desc: 'بين طبقتين: الالتقاء نهايةً بنهاية فقط.', fixes: ['split', 'subtract_a'] },
  { id: 'ln_no_self_overlap', group: 'line', en: 'Must Not Self-Overlap', ar: 'لا يتراكب مع نفسه', a: 'line',
    desc: 'الخطّ لا يعود ليمشي فوق جزءٍ من مساره.', fixes: ['simplify'] },
  { id: 'ln_no_self_intersect', group: 'line', en: 'Must Not Self-Intersect', ar: 'لا يقطع نفسه', a: 'line',
    desc: 'الخطّ لا يقطع مساره عند نقطة ولا يتراكب مع جزءٍ منه.', fixes: ['split', 'simplify'] },
  { id: 'ln_no_dangles', group: 'line', en: 'Must Not Have Dangles', ar: 'بلا نهايات معلّقة', a: 'line',
    desc: 'كلّ نهاية خطّ تتّصل بخطٍّ آخر أو بالخطّ نفسه. الشارع المسدود فعلاً يُعلَّم استثناءً.', fixes: ['extend', 'trim', 'snap'] },
  { id: 'ln_no_pseudo', group: 'line', en: 'Must Not Have Pseudo Nodes', ar: 'بلا عُقد زائفة', a: 'line',
    desc: 'نقطةٌ تلتقي فيها نهاية خطٍّ بنهاية خطٍّ آخر فقط بلا تفرّع — غالباً خطٌّ انقسم بلا داعٍ.', fixes: ['merge_lines'] },
  { id: 'ln_single_part', group: 'line', en: 'Must Be Single Part', ar: 'جزءٌ واحد', a: 'line',
    desc: 'كلّ سجلّ سلسلةٌ خطّيّة واحدة متّصلة.', fixes: ['explode'] },
  { id: 'ln_covered_by_class', group: 'line', en: 'Must Be Covered By Feature Class Of', ar: 'مغطّاة بخطوط', a: 'line', b: 'line',
    desc: 'كلّ جزءٍ من خطّ الأولى فوق خطٍّ من الثانية (مسار الحافلة على شبكة الطرق).', fixes: ['subtract_a'] },
  { id: 'ln_covered_by_boundary', group: 'line', en: 'Must Be Covered By Boundary Of', ar: 'على حدود مضلّعات', a: 'line', b: 'polygon',
    desc: 'الخطّ يقع على حدود مضلّع (خطّ الحدّ المساحيّ على حافّة القطعة).', fixes: ['subtract_a'] },
  { id: 'ln_inside', group: 'line', en: 'Must Be Properly Inside', ar: 'داخل مضلّعات', a: 'line', b: 'polygon',
    desc: 'الخطّ داخل حدود مضلّعات الثانية (مجرى مائيّ داخل حوضه).', fixes: ['clip_to_cover', 'delete_feature'] },
  { id: 'ln_endpoint_by_point', group: 'line', en: 'Endpoint Must Be Covered By', ar: 'نهاياتها على نقاط', a: 'line', b: 'point',
    desc: 'كلّ نهاية خطّ تتطابق مع نقطةٍ من طبقة نقاط (نهايات الخدمة على العدّادات).', fixes: ['create_point_b'] },
];

export const RULE = Object.fromEntries(RULES.map((r) => [r.id, r]));
