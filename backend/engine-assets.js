/* ============================================================================
   محرّكُ الأصول البصريّة — صورٌ حقيقيّة مرخّصة تناسب موضوع الموقع
   المصدر: ويكيميديا كومنز (CC0 / ملكٌ عامّ / CC BY / CC BY-SA فقط) مع نسب كلّ صورةٍ لصاحبها.
   للمواقع ذات الصفحات لا لأدوات الخرائط. أيُّ فشلٍ يُتجاهَل.
   ============================================================================ */
const SYS = 'من وصف الموقع أخرِج JSON فقط: {"q":["…"]} — 3 عباراتِ بحثٍ إنجليزيّةٍ قصيرة (2–4 كلمات) لصورٍ فوتوغرافيّة تصلح غلافاً وأقساماً لهذا الموقع. إن ذُكر مكانٌ فلسطينيّ فعبارتان باسمه الإنجليزيّ المعروف (Hebron old city). المبانيُ والمدنُ والشوارعُ تُقرن دائماً بـPalestine أو West Bank كي لا تخرج مدينةٌ أجنبيّة؛ والعامّةُ للموادّ والطبيعة فقط (olive harvest). لا أشخاص.';
const OKLIC = /^(cc0|public domain|pd|cc[ -]by(?:-sa)?[ -]\d)/i;
const SKIP = /soldier|army|idf|protest|clash|war|martyr|funeral|settler|checkpoint|weapon|portrait|child|people|crowd|map of|\bmap\b|logo|flag|coat of arms|diagram|scan|stamp/i;
const clean = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/["<>\n\r]/g, ' ').replace(/\s+/g, ' ').trim();

async function commons(q) {
    const u = new URL('https://commons.wikimedia.org/w/api.php');
    for (const [k, v] of Object.entries({ action: 'query', format: 'json', generator: 'search', gsrnamespace: '6', gsrsearch: `${q} filetype:bitmap fileres:>1400`, gsrlimit: '14', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '1600', iiextmetadatafilter: 'LicenseShortName|Artist|ImageDescription' })) u.searchParams.set(k, v);
    const r = await fetch(u, { headers: { 'User-Agent': 'image-search/1.0' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return [];
    const pages = Object.values(((await r.json()).query || {}).pages || {}).sort((a, b) => a.index - b.index);
    return pages.map((p) => {
        const i = (p.imageinfo || [])[0] || {}, m = i.extmetadata || {}, title = clean(p.title).replace(/^File:|\.\w+$/g, '');
        const desc = clean((m.ImageDescription || {}).value).slice(0, 90), lic = clean((m.LicenseShortName || {}).value);
        if (i.mime !== 'image/jpeg' || !(i.width >= 1400) || i.width / i.height < 1.25 || i.width / i.height > 2.6 || !OKLIC.test(lic) || SKIP.test(title + ' ' + desc)) return null;
        return { url: String(i.thumburl || '').split('?')[0], desc: desc || title, credit: `${clean((m.Artist || {}).value).slice(0, 50) || 'Wikimedia Commons'} — ${lic}`, page: i.descriptionurl };
    }).filter((x) => x && /^https:\/\/[\w.]*wikimedia\.org\//.test(x.url));
}
async function find(prompt, ask) {
    let qs = [];
    try { qs = (JSON.parse((/\{[\s\S]*\}/.exec(await ask(SYS, String(prompt).slice(0, 900))) || ['{}'])[0]).q || []).filter((x) => typeof x === 'string' && x.length > 2).slice(0, 3); } catch { return null; }
    const lists = await Promise.all(qs.map((q) => commons(q.replace(/[^\w\s'-]/g, ' ').slice(0, 60)).catch(() => [])));
    const out = [], seen = new Set();
    for (let i = 0; i < 4 && out.length < 6; i++) for (const l of lists) if (l[i] && !seen.has(l[i].url) && out.length < 6) { seen.add(l[i].url); out.push(l[i]); }
    return out.length ? out : null;
}
const textOf = (list) => `\n\n[محرّكُ الصور — صورٌ حقيقيّة مرخّصة. استعمل منها 1–3 حيث تخدم (غلاف، قسم)، واترك ما لا يطابق وصفُه موضوعَ الموقع؛ لا تنسب صورةً إلى مكانٍ لا تصوّره:]\n${list.map((x) => `• ${x.url}\n  الوصف: ${x.desc} · النسب: ${x.credit}`).join('\n')}\n• <img loading="lazy" alt="…" style="object-fit:cover"> بارتفاعٍ ثابت، وتدرّجٌ داكنٌ تحت أيّ نصٍّ فوقها، وخلفيّةٌ لونيّة إن تعذّر تحميلُها. النسبُ سطرٌ صغيرٌ في التذييل «الصور: …» لكلّ صورةٍ استُعملت (شرطُ الرخصة). لا روابطَ صورٍ غيرها.`;
module.exports = { find, textOf };
