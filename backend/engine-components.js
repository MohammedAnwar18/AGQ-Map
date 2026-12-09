/* ذكاءُ المكوّنات — السلوكُ جاهزٌ ومجرَّب (pn-ui.js بلا أيّ شكل)، والشكلُ يكتبه النموذج لكلّ مشروع.
   ليست قوالب: لا ألوان ولا تخطيط ولا أصناف مفروضة. */
const TAG = '<script src="https://palnovaa.com/pn-ui.js"></script>';
const NEED = /جدول|سجلّ?ات|قائم|فلتر|تصفي|بحث|تصدير|لوح[ةه]|داشبورد|dashboard|إحصائ|احصائ|تقرير|تقارير|مؤشّ?ر|رسم|مخطط|تبويب|table|chart|منصّ?[ةه]|بو[ّ]?اب|نظام/i;
const TEXT = `

[مكوّناتٌ سلوكيّة جاهزة — PN.parts (تُحمَّل آليّاً حين تستعملها). السلوكُ منها والشكلُ كلُّه منك بـCSS؛ استعمل ما يلزم فقط ولا تُعِد كتابته:]
• PN.parts.table(el, rows, {columns:[{key,label,num?,render?(value,row)→نصّ أو عنصر}], pageSize:12, search:inputEl?, exportBtn:btnEl?, fileName?, empty?, onRow?(row)}) → {set(rows), filter(fn), count} — ترتيبٌ بالنقر وبحثٌ وترقيمٌ وتصديرُ CSV عربيّ. أصنافُ التنسيق: pnui-table, pnui-pager, pnui-empty.
• PN.parts.chart(canvas, {type:'bar'|'hbar'|'line'|'doughnut', labels, data, colors?, label?, unit?, onPick?(label,i)}) → Chart (يحمّل Chart.js بنفسه ويأخذ الخطّ والألوانَ من CSS) — لفّ canvas بحاويةٍ لها ارتفاع.
• PN.parts.modal(el) → {open(), close()} · PN.parts.tabs(root) يربط [data-tab="x"] بـ[data-panel="x"] · PN.parts.drawer(el, btn) لوحةٌ جانبيّة للشاشات الصغيرة · PN.parts.num(n) رقمٌ منسَّق · PN.parts.debounce(fn,ms).`;
const wants = (prompt) => NEED.test(String(prompt || ''));
/* يُضمَّن آليّاً إن استُعمل */
function ensure(html, all) {
    if (typeof html !== 'string' || !/PN.parts./.test(all || html) || /\/pn-ui\.js/.test(html)) return html;
    const pn = [...html.matchAll(/<script\b[^>]*\/pn-(?:app|geo)\.js["'][^>]*>\s*<\/script>/gi)].pop();
    if (pn) return html.slice(0, pn.index + pn[0].length) + TAG + html.slice(pn.index + pn[0].length);
    return /<\/head>/i.test(html) ? html.replace(/<\/head>/i, () => TAG + '</head>') : TAG + html;
}
module.exports = { TEXT, wants, ensure };
