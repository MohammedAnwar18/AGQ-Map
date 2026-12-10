/* أوامرُ وكيل الخرائط ← تغييراتٌ فعليّة على الورقة. كلُّ أمرٍ يعيد وصفاً لما حدث حقّاً أو يرمي سبباً مفهوماً.
   env: { get, mutate, data, put, status, datasets, apiBase, pickArea, fit, newSheet } */
import { runAnalysis } from './analysis';
import { fetchPNCatalog, fetchPNLayer, fetchDataset, searchPNPlaces, distinctValues, propKeys, fcBBox, QUAL } from './data';
import { clipToAOI, aoiPolygon } from './clip';
import { newId } from './spec';
import { applyDesign } from './sheetExtras';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms) { const t0 = Date.now(); for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(150); } }
const base = (s) => String(s || '').replace(/_in\d+$/, '');
const NO_OSM = /_oms|_osm|open\s*(street\s*map|map\s*street)/i;
const short = (n) => String(n || '').replace(/\s*(في\s+)?(الضف[ةه] الغربي[ةه]|فلسطين)\s*$/, '').trim() || String(n || '');
const aoiOf = (s) => (s.aoi.geojson ? aoiPolygon({ features: [{ geometry: s.aoi.geojson }] }) : null);
const areaOf = (s) => (s.aoi.pn?.id ? { id: s.aoi.pn.id, zone: s.aoi.pn.zone } : null);
const TITLES = { coverage: 'نتائج التغطية', sites: 'المواقع المقترحة', suitability: 'نتائج الملاءمة', conflict: 'نتائج الفحص', density: 'الكثافة', stats: 'إحصاءات المنطقة' };

const findLayer = (s, r) => s.layers.find((l) => l.id === r) || s.layers.find((l) => l.source.type !== 'calc' && l.source.slug === r) || s.layers.find((l) => l.source.type === 'pn' && base(l.source.slug) === base(r)) || s.layers.find((l) => l.name === r);
async function catalogEntry(env, r) {
  if (NO_OSM.test(r)) throw new Error('هذه الطبقة غير متاحة في الخرائط الثابتة');
  const cat = await fetchPNCatalog(env.get().aoi.pn?.id || null);
  return cat.find((c) => c.slug === r) || cat.find((c) => base(c.slug) === base(r)) || null;
}
/* بياناتُ طبقةٍ للتحليل. pad (م): نجلب ما حول المنطقة أيضاً — المدرسةُ خلف الحدّ تخدم من داخله */
const cache = new Map();
async function input(env, r, pad = 0) {
  const s = env.get(), ly = findLayer(s, r), aoi = aoiOf(s), bb = fcBBox({ features: [aoi] });
  if (ly?.source.type === 'calc') return { fc: env.data()[ly.id], name: ly.name };
  const ds = ly?.source.type === 'dataset' ? { slug: ly.source.slug, name: ly.name } : env.datasets.find((d) => d.slug === r || d.name === r);
  if (ds) { const fc = await fetchDataset(env.apiBase, ds.slug); return { fc: pad ? fc : clipToAOI(fc, aoi), name: short(ly?.name || ds.name), ly }; }
  const c = await catalogEntry(env, ly?.source.slug || r), slug = c?.slug || ly?.source.slug;
  if (!slug) throw new Error(`«${r}» ليست في مكتبة هذه المنطقة`);
  const dy = pad / 110900, dx = pad / (111320 * Math.cos((bb[1] * Math.PI) / 180)), box = [bb[0] - dx, bb[1] - dy, bb[2] + dx, bb[3] + dy];
  const key = `${slug}|${s.aoi.pn?.id}|${s.aoi.pn?.zone}|${pad}`;
  if (!cache.has(key)) { if (cache.size > 24) cache.clear(); cache.set(key, fetchPNLayer(slug, pad ? null : areaOf(s), box).catch((e) => { cache.delete(key); throw e; })); }
  const fc = await cache.get(key), name = short(ly?.name || c?.name || slug);
  if (fc.features.length >= 20000) throw new Error(`«${name}» أكبر من أن تُحلَّل كاملةً هنا (أكثر من 20 ألف معلم) — اختر منطقةً أصغر`);
  return { fc, name, slug, kind: c?.kind };
}
async function waitData(env, id, ms = 30000) {
  await until(() => env.data()[id] || env.status(id)?.state === 'error', ms);
  if (!env.data()[id]) throw new Error('تعذّر جلب بيانات الطبقة');
  return env.data()[id];
}
async function addLayer(env, o) {
  const s = env.get(), had = findLayer(s, o.layer);
  if (had) { await styleLayer(env, { ...o, id: had.id }); return had; }
  const ds = env.datasets.find((d) => d.slug === o.layer), c = ds ? null : await catalogEntry(env, o.layer);
  if (!ds && !c) throw new Error(`«${o.name || o.layer}» ليست في مكتبة هذه المنطقة`);
  if (s.layers.length >= 14) throw new Error('الورقة ممتلئة — احذف طبقةً أوّلاً');
  const kind = c ? c.kind : 'auto', id = newId();
  env.mutate((n) => {
    n.layers.push({ id, name: o.name || short(c?.name || ds.name), kind, visible: true, legend: true, source: ds ? { type: 'dataset', slug: ds.slug } : { type: 'pn', slug: c.slug },
      style: { color: o.color || QUAL[n.layers.length % QUAL.length], radius: o.radius || 4, width: o.width || 1.6, opacity: o.opacity || (kind === 'polygon' ? 0.45 : 1), strokeWidth: 0.6 },
      label: { on: false, field: 'name', size: 9.5, bold: true }, classify: null });
    return n;
  });
  const fc = await waitData(env, id);
  if (!fc.features.length) { env.mutate((n) => { n.layers = n.layers.filter((l) => l.id !== id); return n; }); throw new Error(`لا توجد معالم من «${o.name || short(c?.name || '')}» داخل المنطقة`); }
  if (o.label || o.labelField || o.classifyField) await styleLayer(env, { ...o, id });
  return env.get().layers.find((l) => l.id === id);
}
async function styleLayer(env, o) {
  const ly = findLayer(env.get(), o.id);
  if (!ly) throw new Error('الطبقة غير موجودة على الخريطة');
  const fc = o.labelField || o.classifyField || o.label ? await waitData(env, ly.id) : null, keys = fc ? propKeys(fc) : [];
  const lf = o.labelField && keys.includes(o.labelField) ? o.labelField : null, cf = o.classifyField && keys.includes(o.classifyField) ? o.classifyField : null;
  env.mutate((n) => {
    const l = n.layers.find((x) => x.id === ly.id); if (!l) return n;
    if (o.name) l.name = o.name;
    for (const k of ['color', 'opacity', 'radius', 'width']) if (o[k] != null) l.style[k] = o[k];
    if (o.color) { if (!cf) l.classify = l.source.type === 'calc' ? l.classify : null; if (l.style.stroke && l.kind === 'polygon') l.style.stroke = o.color; }
    if (o.visible != null) l.visible = o.visible;
    if (o.label != null || lf) l.label = { ...l.label, on: o.label !== false, field: lf || l.label?.field || (keys.includes('_name') ? '_name' : keys.includes('name') ? 'name' : keys[0] || ''), size: l.label?.size || 9.5, bold: true };
    if (cf) { const v = distinctValues(fc, cf, 12); l.classify = v.length > 1 ? { field: cf, classes: v.map((x, i) => ({ value: x, label: x, color: QUAL[i % QUAL.length] })) } : null; }
    return n;
  });
}
export const dropCalc = (s) => { s.layers = s.layers.filter((l) => l.source.type !== 'calc'); s.insights = { on: false, title: '', kpis: [], bars: [], note: '' }; return s; };

async function doAnalyze(env, o) {
  const s = env.get(), aoi = aoiOf(s);
  if (!aoi) throw new Error('حدّد منطقة الدراسة أوّلاً (بلدة أو محافظة)');
  const p = { ...o }, inputs = {}, pad = o.tool === 'coverage' ? Math.max(...o.radii) : o.tool === 'sites' ? o.radius : 0;
  if (o.layer) { const x = await input(env, o.layer, pad); inputs.layer = x.fc; p.layerName = x.name; }
  if (o.demand) { const x = await input(env, o.demand).catch(() => null); if (x?.fc?.features.length) { inputs.demand = x.fc; p.demandName = x.name; } }
  if (o.with) { const x = await input(env, o.with, Math.max(50, o.distance || 0)); inputs.with = x.fc; p.withName = x.name; }
  if (o.within) inputs.within = (await input(env, o.within)).fc;
  if (o.avoid) inputs.avoid = await Promise.all(o.avoid.map(async (a) => ({ fc: (await input(env, a.layer)).fc, distance: a.distance })));
  if (o.criteria) inputs.criteria = await Promise.all(o.criteria.map(async (c) => { const x = await input(env, c.layer, c.rule === 'near' || c.rule === 'far' ? c.distance : 0).catch(() => null); return { ...c, fc: x?.fc || null, name: x?.name || c.layer }; }));
  if (o.tool === 'stats' && o.field) p.palette = Object.fromEntries((findLayer(s, o.layer)?.classify?.classes || []).map((c) => [String(c.value), c.color]));
  const r = await runAnalysis({ tool: o.tool, aoi, inputs, p });
  // الطبقةُ التي قامت عليها الدراسة تظهر معها ليُقرأ الناتج
  const shown = o.tool === 'coverage' || o.tool === 'sites' ? o.layer : o.tool === 'conflict' ? o.with : null;
  if (shown && !findLayer(env.get(), shown)) await addLayer(env, { layer: shown, color: o.tool === 'conflict' ? '#64748b' : '#12324a', opacity: o.tool === 'conflict' ? 0.35 : 1 }).catch(() => {});
  const ids = r.layers.map(() => newId());
  r.layers.forEach((l, i) => env.put(ids[i], l.fc));
  env.mutate((n) => {
    n.layers = n.layers.filter((l) => l.source.type !== 'calc');
    // ما فوقه ناتجُ الدراسة من مضلّعاتٍ يخفّ كي لا يطمسه
    if (r.layers.some((l) => l.kind === 'polygon')) for (const l of n.layers) if (l.kind === 'polygon') l.style.opacity = Math.min(l.style.opacity ?? 0.5, 0.18);
    r.layers.forEach((l, i) => n.layers.push({ id: ids[i], name: l.name, kind: l.kind, visible: true, legend: true, source: { type: 'calc', tool: o.tool }, style: { color: '#1f6f8b', radius: 5, width: 2, ...l.style }, label: l.label || { on: false, field: 'zone', size: 9.5, bold: true }, classify: l.classify || null }));
    n.insights = { on: true, title: o.title || TITLES[o.tool], kpis: r.kpis, bars: r.bars, note: r.text };
    n.texts.notes = r.method.slice(0, 300);
    return n;
  });
  env.refit();
  return `${r.text} [${r.kpis.map((k) => `${k.label}: ${k.value}`).join('، ')}${r.bars.length ? '؛ ' + r.bars.map((b) => `${b.label}: ${b.text}`).join('، ') : ''}]`;
}

export const OP_LABEL = { analyze: { coverage: 'يحسب التغطية', sites: 'يبحث عن أفضل المواقع', suitability: 'يقيّم ملاءمة الأرض', conflict: 'يفحص التعارضات', density: 'يحسب الكثافة', stats: 'يحصي ويقيس' },
  add_layer: 'يضيف طبقة', style_layer: 'ينسّق طبقة', remove_layer: 'يحذف طبقة', area: 'ينتقل إلى المنطقة', fit: 'يضبط العرض', scale: 'يضبط المقياس', text: 'يكتب النصوص', finding: 'يكتب الخلاصة', paper: 'يضبط الورقة', basemap: 'يبدّل الخلفيّة', grid: 'يضبط الإحداثيّات', show: 'يرتّب العناصر', design: 'يصمّم المظهر', identity: 'يضع هويّة الجهة', new_sheet: 'يفتح لوحةً جديدة', clear_analysis: 'يمسح التحليل' };
export const labelOf = (o) => { const l = OP_LABEL[o.op]; return (typeof l === 'object' ? l[o.tool] : l) + (o.title && (o.op === 'new_sheet' || o.op === 'analyze') ? `: ${o.title}` : o.place ? `: ${o.place}` : o.name && o.op === 'add_layer' ? `: ${o.name}` : ''); };

/* ينفّذ أمراً واحداً ويعيد وصفَ ما حدث */
export async function execOp(o, env) {
  const m = env.mutate;
  switch (o.op) {
    case 'analyze': return doAnalyze(env, o);
    case 'add_layer': { const l = await addLayer(env, o); return `على الخريطة: ${l.name} (${env.data()[l.id]?.features.length ?? 0} معلماً)`; }
    case 'style_layer': await styleLayer(env, o); return 'نُسّقت الطبقة';
    case 'remove_layer': { const l = findLayer(env.get(), o.id); if (!l) throw new Error('الطبقة غير موجودة'); m((s) => { s.layers = s.layers.filter((x) => x.id !== l.id); if (l.source.type === 'calc' && !s.layers.some((x) => x.source.type === 'calc')) s.insights.on = false; return s; }); return `حُذفت ${l.name}`; }
    case 'area': {
      const hit = (await searchPNPlaces(o.place))[0];
      if (!hit) throw new Error(`«${o.place}» غير موجودة في حدود المكتبة`);
      env.pickArea(hit);
      const ok = await until(() => env.get().aoi.geojson && String(env.get().aoi.pn?.id) === hit.id, 20000);
      if (!ok) throw new Error('تعذّر جلب حدود المنطقة');
      await sleep(400); env.fit();
      return `المنطقة: ${env.get().aoi.name}`;
    }
    case 'fit': env.fit(); return 'ضُبط العرض';
    case 'scale': m((s) => { s.view.scaleLock = o.value; return s; }); return o.value ? `المقياس 1:${o.value}` : 'المقياس حرّ';
    case 'text': m((s) => { if (o.title) s.title.text = o.title; if (o.subtitle) s.title.subtitle = o.subtitle; if (o.notes) s.texts.notes = o.notes; if (o.author) s.texts.author = o.author; if (o.legendTitle) s.furniture.legend.title = o.legendTitle; return s; }); return 'كُتبت النصوص';
    case 'finding': m((s) => { if (o.title) s.insights.title = o.title; if (o.note) { s.insights.note = o.note; s.insights.on = true; } return s; }); return 'كُتبت الخلاصة على الورقة';
    case 'paper': m((s) => { if (o.size) { s.paper.size = o.size; s.paper.series = o.size[0]; } if (o.orientation) s.paper.orientation = o.orientation; if (o.panel) s.layout.panel = o.panel; return s; }); await sleep(350); env.fit(); return 'ضُبطت الورقة';
    case 'basemap': m((s) => { s.basemap.kind = o.kind; return s; }); return 'بُدّلت الخلفيّة';
    case 'grid': m((s) => { if (o.crs) { s.grid.crs = o.crs; s.grid.interval = 0; } if (o.style) s.grid.style = o.style; return s; }); return 'ضُبطت الشبكة';
    case 'show': m((s) => { const f = s.furniture; for (const k of ['legend', 'north', 'scalebar', 'inset']) if (o[k] != null) f[k].on = o[k]; if (o.insights != null) s.insights.on = o.insights; return s; }); return 'رُتّبت العناصر';
    case 'design': m((s) => applyDesign(s, o.theme || o)); return 'طُبّق التصميم';
    case 'identity': m((s) => { s.brand = { ...s.brand, ...(o.org ? { org: o.org } : {}), ...(o.dept ? { dept: o.dept } : {}), ...(o.approval ? { approval: o.approval } : {}) }; return s; }); return 'وُضعت هويّة الجهة';
    case 'clear_analysis': m(dropCalc); return 'مُسح التحليل';
    case 'new_sheet': await env.newSheet(o.title); return 'لوحةٌ جديدة';
    default: throw new Error('أمرٌ غير معروف');
  }
}

/* ما يراه الوكيل من الحالة */
export function digest(env) {
  const s = env.get(), D = env.data();
  return {
    title: s.title.text, subtitle: s.title.subtitle, area: s.aoi.pn?.id ? { id: String(s.aoi.pn.id), name: s.aoi.name } : null, paper: `${s.paper.size} ${s.paper.orientation}`, basemap: s.basemap.kind, grid: s.grid.crs,
    org: s.brand?.org || '', ...(env.sheets().length > 1 ? { sheets: env.sheets(), current: env.current() + 1 } : {}),
    layers: s.layers.map((l) => {
      const fc = D[l.id], keys = fc && l.source.type !== 'calc' ? propKeys(fc).filter((k) => !/^(objectid|shape|globalid|layername|fid)/i.test(k)).slice(0, 10) : [];
      return { id: l.id, name: l.name, kind: l.kind, color: l.style.color, visible: l.visible, count: fc ? fc.features.length : null, ...(l.source.type === 'calc' ? { analysis: l.source.tool } : { source: l.source.slug }),
        ...(keys.length ? { fields: Object.fromEntries(keys.map((k) => [k, distinctValues(fc, k, 5).map((v) => v.slice(0, 28))])) } : {}) };
    }),
    ...(s.insights?.on ? { insights: { title: s.insights.title, kpis: s.insights.kpis, bars: s.insights.bars.map((b) => `${b.label}: ${b.text}`), note: s.insights.note } } : {}),
    userData: env.datasets.slice(0, 12).map((d) => ({ slug: d.slug, name: d.name })),
  };
}

/* لا رقمَ من الخيال: الجملةُ التي تحمل رقماً لم يظهر في النتائج تُحذف */
const AR = '٠١٢٣٤٥٦٧٨٩';
const west = (t) => String(t).replace(/[٠-٩]/g, (d) => AR.indexOf(d)).replace(/٪/g, '%').replace(/(\d)[,٬](?=\d{3})/g, '$1').replace(/٫/g, '.');
export function trueNumbers(text, sources) {
  const ok = new Set((west(sources).match(/\d+(?:\.\d+)?/g) || []).map(Number));
  return String(text || '').split(/(?<=[.!؟?؛\n])\s+/).filter((sen) => (west(sen).match(/\d+(?:\.\d+)?%?/g) || []).every((x) => { const v = parseFloat(x); return (!x.includes('%') && Number.isInteger(v) && v <= 10) || ok.has(v); })).join(' ');
}
