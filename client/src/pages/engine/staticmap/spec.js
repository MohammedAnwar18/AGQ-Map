/* PalNovaa Static Maps — مواصفةُ الخريطة الافتراضيّة ودمجُ مخطّط الذكاء الاصطناعيّ */
import { PRESETS, QUAL } from './data';

let uid = 0;
export const newId = () => `l${Date.now().toString(36)}${(uid++).toString(36)}`;

export function defaultSpec(lang = 'ar') {
  return {
    v: 1,
    lang,
    paper: { series: 'A', size: 'A3', orientation: 'landscape', dpi: 300, margin: null },
    layout: { panel: 'auto', panelSide: 'auto' },
    view: { center: [35.2, 31.9], zoom: 8, bearing: 0, scaleLock: null },
    // الافتراضيّ: ورقةٌ بيضاء وحدودُ المنطقة فقط — لا خريطةَ أساس ولا طبقاتٍ لم تُطلب
    aoi: { query: '', name: '', geojson: null, pn: null, mask: false, maskColor: '#ffffff', maskOpacity: 0.55, outline: true, color: '#111827', width: 2, legend: '' },
    basemap: { kind: 'plain', color: '#ffffff', labels: true, poi: false, labelScale: 1, satSaturation: -0.05, satBrightness: 1 },
    grid: { crs: 'both', style: 'ticks', interval: 0, unit: 'deg', labels: true, color: '#1b1f24', color2: '#1d4ed8', opacity: 0.5, labelSize: 6.5, font: 'Roboto Condensed', kmLabels: true },
    title: { text: lang === 'ar' ? 'خريطة' : 'Map', subtitle: '', font: lang === 'ar' ? 'Cairo' : 'Montserrat', size: null, subSize: null, weight: 800, color: '#111827', subColor: '#4b5563', align: 'center' },
    texts: { source: '', author: '', date: '', notes: '' },
    layers: [],
    furniture: {
      legend: { on: true, title: '', size: 8.5, titleSize: 11 },
      north: { on: true, style: 'classic', label: 'N' },
      scalebar: { on: true, style: 'alternating' },
      rf: true,
      inset: { on: true },
    },
    style: { paper: '#ffffff', ink: '#111827', ink2: '#1f2937', accent: '#E07B39', frame: 'double', bodyFont: lang === 'ar' ? 'Cairo' : 'Inter' },
  };
}

export function layerFromPreset(id, lang, over = {}) {
  const p = PRESETS[id];
  if (!p) return null;
  return {
    id: newId(), name: over.name || p[lang] || p.ar, kind: p.kind, visible: true, legend: true,
    source: { type: 'osm', preset: id },
    style: { ...p.style, ...(over.color ? { color: over.color } : {}) },
    label: { on: !!(over.label ?? p.label), field: 'name', size: p.labelSize || 10.5, bold: true },
    classify: null,
  };
}

/* ---------- مناطق أوسلو: «منطقة بي»، «مناطق ب»، «area B» ← B ---------- */
const ZONE_RE = /(?:منطق[ةه]|مناطق|المصنّف[ةه]|المصنف[ةه]|area|zone)\s*["«(]?\s*(أ|ا|اي|إي|ايه|a|ب|بي|b|ج|جيم|سي|c)(?![\u0600-\u06FFa-z])/i;
export function detectZone(text) {
  const m = String(text || '').match(ZONE_RE);
  if (!m) return null;
  const v = m[1].toLowerCase();
  if (/^(ب|بي|b)$/.test(v)) return 'B';
  if (/^(ج|جيم|سي|c)$/.test(v)) return 'C';
  return 'A';
}
// طلبٌ صريحٌ لخريطة أساس؟ (وإلّا فالخلفيّة بيضاء)
export const wantsBasemap = (t) => /ستلايت|ساتلايت|فضائي|قمر صناع|satellite|imagery|خريطة أساس|خريطة اساس|خلفي[ةه]\s*(شوارع|طرق|خريطة|ملوّن|ملون|osm)|basemap|osm\s*background|street\s*map/i.test(String(t || ''));

/* ---------- تحليلٌ محلّيٌّ احتياطيّ (حين يتعذّر الذكاء) ---------- */
const KW = [
  [/مدارس|مدرسة|تعليم|school/i, 'schools'], [/جامع|كلّي|كلي|universit|college/i, 'universities'],
  [/مستشف|hospital/i, 'hospitals'], [/عياد|صحّ|صحي|clinic|health/i, 'clinics'], [/صيدل|pharmac/i, 'pharmacies'],
  [/مسجد|مساجد|جوامع|mosque/i, 'mosques'], [/كنيس|كنائس|church/i, 'churches'], [/حكوم|بلدي|government|municipal/i, 'government'],
  [/شرطة|دفاع مدني|police|fire/i, 'police'], [/وقود|بنزين|محطّات|fuel|gas station/i, 'fuel'], [/فندق|فنادق|hotel/i, 'hotels'],
  [/أثر|اثر|تاريخ|heritage|archaeolog/i, 'heritage'], [/سياح|tourism|attraction/i, 'tourism'], [/مطعم|مقه|restaurant|cafe/i, 'restaurants'],
  [/طرق|شوارع|road|street/i, 'roads_major'], [/أودية|وادي|مياه|river|stream|wadi/i, 'rivers'], [/حدائق|متنزّه|park/i, 'parks'],
  [/زيتون|بساتين|orchard|olive/i, 'orchards'], [/زراع|farm|agric/i, 'farmland'], [/غاب|أحراش|forest|wood/i, 'forest'],
  [/مبان|مباني|building/i, 'buildings'], [/سكني|residential/i, 'residential'], [/صناع|industrial/i, 'industrial'], [/مقابر|cemeter/i, 'cemeteries'],
  [/مواصلات|باص|bus|transit/i, 'bus'],
];
const PLACES = ['رام الله', 'البيرة', 'نابلس', 'الخليل', 'بيت لحم', 'جنين', 'طولكرم', 'قلقيلية', 'سلفيت', 'أريحا', 'طوباس', 'القدس', 'غزة', 'خانيونس', 'خان يونس', 'رفح', 'دير البلح', 'بيرزيت', 'بيت جالا', 'بيت ساحور', 'يطا', 'دورا', 'حلحول', 'عرابة', 'قباطية', 'الضفة الغربية', 'فلسطين', 'Ramallah', 'Nablus', 'Hebron', 'Bethlehem', 'Jenin', 'Jericho', 'Jerusalem', 'Gaza', 'Tulkarm', 'Qalqilya', 'Palestine', 'West Bank'];
export function heuristicPlan(prompt) {
  const p = String(prompt || '');
  const lang = /[؀-ۿ]/.test(p) ? 'ar' : 'en';
  const layers = [];
  for (const [re, id] of KW) if (re.test(p) && !layers.find((l) => l.preset === id)) layers.push({ preset: id });
  const place = PLACES.find((x) => p.includes(x));
  const gov = /محافظة|governorate/i.test(p);
  let area = place ? (gov && lang === 'ar' ? `محافظة ${place}` : place) : '';
  if (area && !/فلسطين|Palestine/.test(area)) area += lang === 'ar' ? '، فلسطين' : ', Palestine';
  const sat = /ستلايت|ساتلايت|فضائي|قمر صناع|satellite|imagery/i.test(p);
  const vec = wantsBasemap(p) && !sat;
  return {
    lang,
    title: p.replace(/^(اعمل|أنشئ|انشئ|ارسم|بدي|أريد|اريد|make|create|draw)\s+(لي\s+)?/i, '').slice(0, 70) || (lang === 'ar' ? 'خريطة' : 'Map'),
    area: area || (lang === 'ar' ? 'فلسطين' : 'Palestine'),
    zone: detectZone(p),
    basemap: sat ? 'satellite' : vec ? 'vector' : 'plain',
    background: '#ffffff',
    layers: [],                  // بلا ذكاء: لا نخمّن طبقاتٍ من خارج المكتبة — تُضاف يدويّاً من «مكتبة PalNovaa»
  };
}

/* ---------- التصنيف بالألوان ----------
   المخطِّط يعطي الحقل (وألواناً اختياريّة لكلّ قيمة)؛ الفئاتُ الفعليّة تُبنى بعد جلب البيانات من قيمها الحقيقيّة. */
const planClassify = (L) => (L.classifyField && /^[\w\u0600-\u06FF :.-]{1,80}$/.test(L.classifyField)
  ? { field: L.classifyField, classes: [], colors: L.classColors && typeof L.classColors === 'object' ? L.classColors : null } : null);
// ألوانٌ معياريّة لتصنيف أوسلو (كما في الخرائط الرسميّة): أ أخضر، ب أصفر/برتقاليّ، ج أحمر
const ABC_COLORS = [[/(^|\s)(أ|a)$|area a|منطقة أ|منطقة ا$/i, '#2e7d32'], [/(^|\s)(ب|b)$|area b|منطقة ب/i, '#f9a825'], [/(^|\s)(ج|c)$|area c|منطقة ج/i, '#c62828'],
  [/h1/i, '#6a1b9a'], [/h2/i, '#ad1457'], [/محميّ|محمي|reserve/i, '#00897b']];
export function fillClasses(ly, fc) {
  if (!ly.classify?.field || ly.classify.classes?.length) return null;
  const f = ly.classify.field;
  const cnt = new Map();
  for (const x of fc.features || []) { const v = x.properties?.[f]; if (v == null || v === '') continue; cnt.set(String(v), (cnt.get(String(v)) || 0) + 1); }
  const vals = [...cnt.keys()].sort((a, b) => a.localeCompare(b, 'ar')).slice(0, 12);
  const given = ly.classify.colors || {};
  return vals.map((v, i) => {
    const g = Object.entries(given).find(([k]) => String(k).trim() === v.trim());
    const abc = ABC_COLORS.find(([re]) => re.test(v.trim()));
    const c = g && /^#[0-9a-f]{6}$/i.test(g[1]) ? g[1] : abc ? abc[1] : QUAL[i % QUAL.length];
    return { value: v, label: v, color: c };
  });
}

/* ---------- دمجُ المخطّط في المواصفة ---------- */
export function applyPlan(base, plan, datasets = []) {
  const lang = plan.lang === 'en' ? 'en' : 'ar';
  const s = base || defaultSpec(lang);
  s.lang = lang;
  if (!base) Object.assign(s, defaultSpec(lang));
  if (plan.title) s.title.text = String(plan.title).slice(0, 120);
  if (plan.subtitle) s.title.subtitle = String(plan.subtitle).slice(0, 160);
  if (plan.area) s.aoi.query = String(plan.area).slice(0, 160);
  if (plan.areaLegend) s.aoi.legend = String(plan.areaLegend).slice(0, 60);
  // حدودٌ رسميّة من PalNovaa (والمنطقة أ/ب/ج إن طُلبت): أدقّ من Nominatim وتقصّ كلّ الطبقات
  const zone = ['A', 'B', 'C', 'H1', 'H2'].includes(plan.zone) ? plan.zone : null;
  if (plan.pnArea && (plan.pnArea.id || plan.pnArea.place)) s.aoi.pn = { id: plan.pnArea.id || null, place: plan.pnArea.place || null, zone, name: plan.pnArea.name || '' };
  else if (zone) s.aoi.pn = { id: null, place: String(plan.area || '').replace(/[،,]\s*(فلسطين|Palestine)\s*$/i, '').trim(), zone, name: '' };
  s.aoi.mask = plan.mask === true;
  if (plan.paper?.size && /^[AB][0-5]$/.test(plan.paper.size)) { s.paper.size = plan.paper.size; s.paper.series = plan.paper.size[0]; }
  if (plan.paper?.orientation === 'portrait' || plan.paper?.orientation === 'landscape') s.paper.orientation = plan.paper.orientation;
  if (['vector', 'light', 'satellite', 'plain'].includes(plan.basemap)) s.basemap.kind = plan.basemap;
  else if (plan.basemap === 'hybrid') s.basemap.kind = 'satellite';   // الصورة الفضائيّة سادةٌ دائماً — بلا أسماء
  if (plan.background && /^#[0-9a-f]{6}$/i.test(plan.background)) s.basemap.color = plan.background;
  if (s.basemap.kind === 'plain' && !plan.background) s.basemap.color = '#ffffff';
  if (['none', 'wgs84', 'pal', 'both'].includes(plan.grid)) s.grid.crs = plan.grid;
  if (['lines', 'ticks', 'crosses'].includes(plan.gridStyle)) s.grid.style = plan.gridStyle;
  if (plan.source) s.texts.source = String(plan.source).slice(0, 200);
  if (plan.notes) s.texts.notes = String(plan.notes).slice(0, 300);
  if (plan.legendTitle) s.furniture.legend.title = String(plan.legendTitle).slice(0, 60);
  if (plan.font && /^[\w ]{2,40}$/.test(plan.font)) s.title.font = plan.font;
  if (plan.accent && /^#[0-9a-f]{6}$/i.test(plan.accent)) s.style.accent = plan.accent;
  if (plan.scale && +plan.scale > 100) s.view.scaleLock = Math.round(+plan.scale);
  s.title.font = s.title.font || (lang === 'ar' ? 'Cairo' : 'Montserrat');
  s.style.bodyFont = lang === 'ar' ? (s.style.bodyFont || 'Cairo') : (s.style.bodyFont && !/Cairo|Tajawal|Kufi|Naskh|Amiri|Almarai/.test(s.style.bodyFont) ? s.style.bodyFont : 'Inter');
  const layers = [];
  let qi = 0;
  for (const L of (plan.layers || []).slice(0, 12)) {
    if (L.preset && PRESETS[L.preset]) {
      const ly = layerFromPreset(L.preset, lang, { name: L.name, color: /^#[0-9a-f]{6}$/i.test(L.color || '') ? L.color : null, label: L.label });
      if (L.width && ly.kind === 'line') ly.style.width = Math.min(8, Math.max(0.3, +L.width));
      if (L.radius && ly.kind === 'point') ly.style.radius = Math.min(12, Math.max(1.5, +L.radius));
      layers.push(ly);
    } else if (L.pn && /^[a-z0-9_]{2,80}$/i.test(L.pn)) {
      // طبقةٌ من بيانات PalNovaa الرسميّة — تُجلب مقصوصةً على الخادم بحدود المنطقة (والمنطقة أ/ب/ج)
      const kind = ['point', 'line', 'polygon'].includes(L.kind) ? L.kind : 'auto';
      layers.push({
        id: newId(), name: L.name || L.pn, kind, visible: true, legend: true,
        source: { type: 'pn', slug: L.pn },
        // تصميمُ المراجِع الكارتوغرافيّ: شفافيّة/عرض/نصف قطر/لون الحدّ — ضمن حدودٍ مقروءة
        style: {
          color: /^#[0-9a-f]{6}$/i.test(L.color || '') ? L.color : QUAL[qi++ % QUAL.length],
          radius: +L.radius > 0 ? Math.min(12, Math.max(1.5, +L.radius)) : 4,
          width: +L.width > 0 ? Math.min(8, Math.max(0.3, +L.width)) : 1.6,
          opacity: +L.opacity > 0 ? Math.min(1, Math.max(0.1, +L.opacity)) : 0.7,
          strokeWidth: 0.5,
          ...(/^#[0-9a-f]{6}$/i.test(L.stroke || '') ? { stroke: L.stroke } : {}),
        },
        label: { on: !!L.label, field: L.labelField || 'name', size: 9.5, bold: true }, classify: planClassify(L),
      });
    } else if (L.dataset) {
      const d = datasets.find((x) => x.slug === L.dataset);
      if (!d) continue;
      layers.push({
        id: newId(), name: L.name || d.name, kind: 'auto', visible: true, legend: true,
        source: { type: 'dataset', slug: d.slug },
        style: { color: /^#[0-9a-f]{6}$/i.test(L.color || '') ? L.color : QUAL[qi++ % QUAL.length], radius: 4.5, width: 2.2, opacity: 0.55 },
        label: { on: !!L.labelField, field: L.labelField || '', size: 10.5, bold: true },
        classify: planClassify(L),
      });
    } else if (L.osm && Array.isArray(L.osm.q) && L.osm.q.length) {
      // محدِّداتُ Overpass مخصّصة — مقيّدةٌ بصيغةٍ آمنة: nwr/node/way["k"="v"] أو ~"regex"
      const q = L.osm.q.filter((x) => /^(nwr|node|way|relation)(\["[\w:]+"(?:(=|~|!=)"[^"\n]{1,80}")?\]){1,3}$/.test(x)).slice(0, 4);
      if (!q.length) continue;
      const kind = ['point', 'line', 'polygon'].includes(L.kind) ? L.kind : 'point';
      layers.push({
        id: newId(), name: L.name || 'OSM', kind, visible: true, legend: true,
        source: { type: 'osm', custom: { q, kind, asPoint: kind === 'point' } },
        style: { color: /^#[0-9a-f]{6}$/i.test(L.color || '') ? L.color : QUAL[qi++ % QUAL.length], radius: 4, width: 2, opacity: 0.55 },
        label: { on: !!L.label, field: 'name', size: 10.5, bold: true }, classify: null,
      });
    }
  }
  // البيانات المرفقة التي لم يذكرها المخطّط تُضاف كذلك
  for (const d of datasets) {
    if (layers.some((l) => l.source.slug === d.slug)) continue;
    layers.push({ id: newId(), name: d.name, kind: 'auto', visible: true, legend: true, source: { type: 'dataset', slug: d.slug },
      style: { color: QUAL[qi++ % QUAL.length], radius: 4.5, width: 2.2, opacity: 0.55 }, label: { on: false, field: '', size: 10.5, bold: true }, classify: null });
  }
  s.layers = layers;
  return s;
}
