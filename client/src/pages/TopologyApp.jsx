/* PalNovaa Topology — palnovaa.com/topologyapp
   تطبيقُ ويبٍ مفتوح (بلا حساب) بُني بمحرّك بالنوفا: ارفع طبقاتك ← اختر قواعد ArcGIS للمساحات والخطوط ←
   اكشف الأخطاء على خريطة قمرٍ صناعيّ ← أصلحها (فرديّاً أو دفعةً) ← صدّرها نظيفة.
   الخصوصيّة: لا رفع ولا حفظ. الملفّات تُقرأ في المتصفّح، والتحليل في Web Worker، وكلّ شيءٍ يزول بإغلاق الصفحة. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { RULES, RULE, FIXES, GEOM } from './topology/rules';
import { readFiles, download, safeName, toGeoJSON, toKML, toShapefileZip, toCSV } from './topology/io';
import './TopologyApp.css';

const COLORS = ['#38BDF8', '#A3E635', '#F472B6', '#FBBF24', '#A78BFA', '#34D399', '#FB923C', '#60A5FA'];
const ERR = '#FF3B30', SEL = '#FFE14D', EXC = '#9CA3AF';
const BASEMAPS = {
  sat: { label: 'قمر صناعيّ', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], attr: 'Imagery © Esri, Maxar, Earthstar Geographics', max: 19 },
  light: { label: 'سادة فاتح', tiles: ['https://a.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}@2x.png', 'https://b.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}@2x.png'], attr: '© OpenStreetMap © CARTO', max: 20 },
  dark: { label: 'سادة داكن', tiles: ['https://a.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}@2x.png', 'https://b.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}@2x.png'], attr: '© OpenStreetMap © CARTO', max: 20 },
};
const EMPTY_FC = { type: 'FeatureCollection', features: [] };
const GEOM_ICON = {
  polygon: <svg viewBox="0 0 24 24" width="16" height="16"><path d="M4 7l7-4 9 5-2 11-11 2z" fill="currentColor" fillOpacity=".25" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>,
  line: <svg viewBox="0 0 24 24" width="16" height="16"><path d="M3 18l6-7 5 4 7-10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  point: <svg viewBox="0 0 24 24" width="16" height="16"><circle cx="7" cy="8" r="2.6" fill="currentColor" /><circle cx="16" cy="6" r="2.6" fill="currentColor" /><circle cx="13" cy="17" r="2.6" fill="currentColor" /></svg>,
};

function bboxOfGeoms(geoms) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const walk = (c) => { if (typeof c[0] === 'number') { if (c[0] < x0) x0 = c[0]; if (c[0] > x1) x1 = c[0]; if (c[1] < y0) y0 = c[1]; if (c[1] > y1) y1 = c[1]; } else c.forEach(walk); };
  const g1 = (g) => { if (!g) return; if (g.type === 'GeometryCollection') g.geometries.forEach(g1); else walk(g.coordinates); };
  geoms.forEach(g1);
  return Number.isFinite(x0) ? [[x0, y0], [x1, y1]] : null;
}

// عميلُ العامل: وعدٌ لكلّ أمر + تقدّمٌ حيّ
function useEngine() {
  const ref = useRef(null);
  const pending = useRef(new Map());
  const seq = useRef(0);
  useEffect(() => {
    const w = new Worker(new URL('./topology/topo.worker.js', import.meta.url), { type: 'module' });
    ref.current = w;
    w.onmessage = (ev) => {
      const m = ev.data; const p = pending.current.get(m.id); if (!p) return;
      if (m.type === 'progress') { p.onProgress?.(m); return; }
      pending.current.delete(m.id);
      if (m.ok) p.resolve({ ...m.result, __canUndo: m.canUndo }); else p.reject(Object.assign(new Error(m.error), { canUndo: m.canUndo }));
    };
    w.onerror = (e) => { for (const p of pending.current.values()) p.reject(new Error(e.message || 'تعطّل المحرّك')); pending.current.clear(); };
    return () => { w.terminate(); ref.current = null; };
  }, []);
  return useCallback((cmd, args, onProgress) => new Promise((resolve, reject) => {
    const id = ++seq.current; pending.current.set(id, { resolve, reject, onProgress });
    ref.current?.postMessage({ id, cmd, args });
  }), []);
}

export default function TopologyApp() {
  const call = useEngine();
  const mapEl = useRef(null);
  const mapRef = useRef(null);
  const fcs = useRef({});
  const [mapReady, setMapReady] = useState(false);
  const [basemap, setBasemap] = useState('sat');
  const [layers, setLayers] = useState([]);
  const [rules, setRules] = useState([]);
  const [tol, setTol] = useState(0.001);
  const [fixDist, setFixDist] = useState(2);
  const [errors, setErrors] = useState(null);     // null = لم يُتحقَّق بعد
  const [stats, setStats] = useState({});
  const [validMs, setValidMs] = useState(0);
  const [sel, setSel] = useState(null);
  const [busy, setBusy] = useState(null);         // { label, pct }
  const [toast, setToast] = useState(null);
  const [canUndo, setCanUndo] = useState(0);
  const [tab, setTab] = useState('layers');
  const [dragging, setDragging] = useState(false);
  const [view, setView] = useState('open');       // open | exc | all
  const [ruleFilter, setRuleFilter] = useState('');
  const [limit, setLimit] = useState(150);
  const [draft, setDraft] = useState({ a: '', rule: '', b: '' });
  const fileRef = useRef(null);

  const say = useCallback((text, kind = 'ok') => { setToast({ text, kind, t: Date.now() }); }, []);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(null), 4200); return () => clearTimeout(t); }, [toast]);

  // تحذيرٌ قبل المغادرة: لا شيء محفوظ
  useEffect(() => {
    const h = (e) => { if (layers.length) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [layers.length]);
  useEffect(() => { document.title = 'PalNovaa Topology — فحص وتصحيح الطوبولوجيا'; }, []);

  /* ============================== الخريطة ============================== */
  useEffect(() => {
    const bm = BASEMAPS.sat;
    const map = new maplibregl.Map({
      container: mapEl.current,
      style: { version: 8, sources: { base: { type: 'raster', tiles: bm.tiles, tileSize: 256, maxzoom: bm.max, attribution: bm.attr } }, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#0B0D10' } }, { id: 'base', type: 'raster', source: 'base' }] },
      center: [35.2, 31.9], zoom: 8.2, attributionControl: { compact: true }, maxPitch: 0, dragRotate: false,
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-left');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
    map.on('load', () => {
      map.addSource('errs', { type: 'geojson', data: EMPTY_FC });
      map.addSource('sel', { type: 'geojson', data: EMPTY_FC });
      map.addLayer({ id: 'err-fill', type: 'fill', source: 'errs', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': ['case', ['get', 'exc'], EXC, ERR], 'fill-opacity': 0.42 } });
      map.addLayer({ id: 'err-line', type: 'line', source: 'errs', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': ['case', ['get', 'exc'], EXC, ERR], 'line-width': ['case', ['==', ['geometry-type'], 'Polygon'], 1.6, 4], 'line-dasharray': [1, 0] } });
      map.addLayer({ id: 'err-pt', type: 'circle', source: 'errs', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 6.5, 'circle-color': ['case', ['get', 'exc'], EXC, ERR], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
      map.addLayer({ id: 'sel-fill', type: 'fill', source: 'sel', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': SEL, 'fill-opacity': 0.35 } });
      map.addLayer({ id: 'sel-line', type: 'line', source: 'sel', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': SEL, 'line-width': 5, 'line-blur': 0.5 } });
      map.addLayer({ id: 'sel-pt', type: 'circle', source: 'sel', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 11, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': SEL, 'circle-stroke-width': 3.5 } });
      for (const id of ['err-fill', 'err-line', 'err-pt']) {
        map.on('click', id, (e) => { const f = e.features?.[0]; if (f) setSel(f.properties.id); });
        map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
      }
      setMapReady(true);
    });
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; };
  }, []);

  useEffect(() => {
    const map = mapRef.current; if (!map || !mapReady) return;
    const bm = BASEMAPS[basemap];
    if (map.getLayer('base')) map.removeLayer('base');
    if (map.getSource('base')) map.removeSource('base');
    map.addSource('base', { type: 'raster', tiles: bm.tiles, tileSize: 256, maxzoom: bm.max, attribution: bm.attr });
    const before = map.getStyle().layers.map((l) => l.id).find((id) => id !== 'bg');   // تحت كلّ الطبقات، فوق الخلفيّة
    map.addLayer({ id: 'base', type: 'raster', source: 'base' }, before);
  }, [basemap, mapReady]);

  const ensureDataLayer = useCallback((L) => {
    const map = mapRef.current; if (!map) return;
    const src = `d-${L.id}`;
    const data = fcs.current[L.id] || EMPTY_FC;
    if (map.getSource(src)) { map.getSource(src).setData(data); return; }
    map.addSource(src, { type: 'geojson', data });
    const before = 'err-fill';
    if (L.geom === 'polygon') {
      map.addLayer({ id: `${src}-f`, type: 'fill', source: src, paint: { 'fill-color': L.color, 'fill-opacity': 0.18 } }, before);
      map.addLayer({ id: `${src}-l`, type: 'line', source: src, paint: { 'line-color': L.color, 'line-width': 1.6 } }, before);
    } else if (L.geom === 'line') {
      map.addLayer({ id: `${src}-l`, type: 'line', source: src, paint: { 'line-color': L.color, 'line-width': 2.4 }, layout: { 'line-cap': 'round', 'line-join': 'round' } }, before);
    } else {
      map.addLayer({ id: `${src}-p`, type: 'circle', source: src, paint: { 'circle-radius': 4.5, 'circle-color': L.color, 'circle-stroke-color': '#0B0D10', 'circle-stroke-width': 1.2 } }, before);
    }
  }, []);
  const dropDataLayer = (id) => {
    const map = mapRef.current; if (!map) return;
    for (const suf of ['-f', '-l', '-p']) if (map.getLayer(`d-${id}${suf}`)) map.removeLayer(`d-${id}${suf}`);
    if (map.getSource(`d-${id}`)) map.removeSource(`d-${id}`);
  };
  useEffect(() => {
    const map = mapRef.current; if (!map || !mapReady) return;
    for (const L of layers) {
      ensureDataLayer(L);
      for (const suf of ['-f', '-l', '-p']) if (map.getLayer(`d-${L.id}${suf}`)) map.setLayoutProperty(`d-${L.id}${suf}`, 'visibility', L.visible ? 'visible' : 'none');
    }
  }, [layers, mapReady, ensureDataLayer]);

  // الأخطاء على الخريطة
  useEffect(() => {
    const map = mapRef.current; if (!map || !mapReady) return;
    const list = (errors || []).filter((e) => e.geom && (view === 'all' || (view === 'exc' ? e.exception : !e.exception)) && (!ruleFilter || e.ruleKey === ruleFilter));
    map.getSource('errs')?.setData({ type: 'FeatureCollection', features: list.map((e) => ({ type: 'Feature', properties: { id: e.id, exc: !!e.exception }, geometry: e.geom })) });
  }, [errors, mapReady, view, ruleFilter]);
  const selErr = useMemo(() => (errors || []).find((e) => e.id === sel) || null, [errors, sel]);
  useEffect(() => {
    const map = mapRef.current; if (!map || !mapReady) return;
    map.getSource('sel')?.setData(selErr?.geom ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: selErr.geom }] } : EMPTY_FC);
  }, [selErr, mapReady]);
  const zoomTo = (geoms, maxZoom = 19) => {
    const b = bboxOfGeoms(geoms); const map = mapRef.current; if (!b || !map) return;
    const same = b[0][0] === b[1][0] && b[0][1] === b[1][1];
    if (same) map.flyTo({ center: b[0], zoom: Math.max(map.getZoom(), 18), duration: 700 });
    else map.fitBounds(b, { padding: 80, maxZoom, duration: 700 });
  };
  useEffect(() => { if (selErr?.geom) zoomTo([selErr.geom]); }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ============================== الطبقات ============================== */
  const applyLayerUpdates = (upd) => {
    if (!upd) return;
    for (const [id, v] of Object.entries(upd)) { fcs.current[id] = v.fc; mapRef.current?.getSource(`d-${id}`)?.setData(v.fc); }
    setLayers((ls) => ls.map((L) => (upd[L.id] ? { ...L, count: upd[L.id].count } : L)));
  };
  const onFiles = async (files) => {
    if (!files?.length) return;
    setBusy({ label: 'قراءة الملفّات…', pct: 10 });
    try {
      const read = await readFiles(files);
      const added = [];
      for (const r of read) {
        if (r.error) { say(`${r.name}: ${r.error}`, 'err'); continue; }
        setBusy({ label: `تحضير ${r.name}…`, pct: 50 });
        const res = await call('addLayers', { name: r.name, fc: r.fc });
        for (const L of res.layers) {
          fcs.current[L.id] = res.fcs[L.id];
          added.push({ ...L, visible: true });
        }
        const notes = [r.note, res.layers.some((l) => l.fixedInvalid) ? `صُحّح ${res.layers.reduce((s, l) => s + (l.fixedInvalid || 0), 0)} مضلّعٍ غير صالح هندسيّاً` : null, res.dropped ? `تُجوهل ${res.dropped} معلماً بلا هندسة صالحة` : null].filter(Boolean);
        if (notes.length) say(`${r.name}: ${notes.join(' · ')}`, 'info');
      }
      if (added.length) {
        setLayers((ls) => {
          const used = ls.length;
          return [...ls, ...added.map((L, i) => ({ ...L, color: COLORS[(used + i) % COLORS.length] }))];
        });
        zoomTo(added.flatMap((L) => (fcs.current[L.id]?.features || []).map((f) => f.geometry)), 18);
        say(`أُضيفت ${added.length === 1 ? 'طبقة' : `${added.length} طبقات`}: ${added.map((l) => `${l.name} (${l.count})`).join('، ')}`);
        setErrors((e) => (e ? null : e));
      }
    } catch (e) { say(e.message || 'تعذّرت القراءة', 'err'); }
    finally { setBusy(null); }
  };
  const removeLayer = async (id) => {
    await call('removeLayer', { id });
    dropDataLayer(id); delete fcs.current[id];
    setLayers((ls) => ls.filter((L) => L.id !== id));
    setRules((rs) => rs.filter((r) => r.a !== id && r.b !== id));
    setErrors((es) => (es ? es.filter((e) => e.la !== id && e.lb !== id) : es));
  };
  const toggleLayer = (id) => setLayers((ls) => ls.map((L) => (L.id === id ? { ...L, visible: !L.visible } : L)));
  const layerName = (id) => layers.find((L) => L.id === id)?.name || '—';
  const layerColor = (id) => layers.find((L) => L.id === id)?.color || '#888';

  /* ============================== القواعد ============================== */
  const layerA = layers.find((L) => L.id === draft.a);
  const rulesForA = layerA ? RULES.filter((r) => r.a === layerA.geom) : [];
  const ruleDef = RULE[draft.rule];
  const layersForB = ruleDef?.b ? layers.filter((L) => L.geom === ruleDef.b) : [];
  const canAdd = layerA && ruleDef && (!ruleDef.b || layersForB.some((L) => L.id === draft.b));
  const addRule = () => {
    if (!canAdd) return;
    const r = { key: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, rule: draft.rule, a: draft.a, b: ruleDef.b ? draft.b : null };
    if (rules.some((x) => x.rule === r.rule && x.a === r.a && x.b === r.b)) { say('هذه القاعدة مضافةٌ مسبقاً', 'info'); return; }
    setRules((rs) => [...rs, r]); setDraft((d) => ({ ...d, rule: '', b: '' }));
  };
  const suggest = () => {
    const add = [];
    for (const L of layers) {
      const ids = L.geom === 'polygon' ? ['pg_no_overlap', 'pg_no_gaps'] : L.geom === 'line' ? ['ln_no_overlap', 'ln_no_self_intersect', 'ln_no_dangles', 'ln_single_part', 'ln_no_pseudo'] : [];
      for (const rule of ids) if (!rules.some((x) => x.rule === rule && x.a === L.id)) add.push({ key: `r${Date.now().toString(36)}${add.length}${Math.random().toString(36).slice(2, 4)}`, rule, a: L.id, b: null });
    }
    if (!add.length) { say('القواعد الأساسيّة مضافةٌ لكلّ الطبقات', 'info'); return; }
    setRules((rs) => [...rs, ...add]); say(`أُضيفت ${add.length} قواعد أساسيّة`);
  };

  /* ============================== التحقّق والإصلاح ============================== */
  const afterRun = (res) => {
    setErrors(res.errors); setStats(res.stats || {}); setValidMs(res.ms || 0); setCanUndo(res.__canUndo || 0);
    if (sel && !res.errors.some((e) => e.id === sel)) setSel(null);
  };
  const validate = async () => {
    if (!rules.length) { say('أضف قاعدةً واحدة على الأقلّ', 'info'); return; }
    setBusy({ label: 'التحقّق…', pct: 0 }); setSel(null);
    try {
      const res = await call('validate', { rules, tol, fixDist }, (p) => setBusy({ label: p.label, pct: p.pct }));
      afterRun(res); setTab('errors'); setLimit(150);
      const open = res.errors.filter((e) => !e.exception).length;
      say(open ? `وُجد ${open} خطأ طوبولوجيّ` : 'لا أخطاء — البيانات نظيفة طوبولوجيّاً ✓', open ? 'info' : 'ok');
      const failed = Object.entries(res.stats || {}).filter(([, s]) => s.failed);
      if (failed.length) say(`تعذّر تنفيذ ${failed.length} قاعدة: ${failed[0][1].failed}`, 'err');
    } catch (e) { say(e.message, 'err'); }
    finally { setBusy(null); }
  };
  const runFix = async (err, fix) => {
    setBusy({ label: `${FIXES[fix].label}…`, pct: 20 });
    try {
      const res = await call('fix', { id: err.id, fix }, (p) => setBusy({ label: `إعادة التحقّق: ${p.label}`, pct: p.pct }));
      applyLayerUpdates(res.layers); afterRun(res); setSel(null); say(res.msg);
    } catch (e) { say(e.message, 'err'); setCanUndo(e.canUndo || 0); }
    finally { setBusy(null); }
  };
  const runFixAll = async (ruleKey, fix) => {
    setBusy({ label: `${FIXES[fix].label} للكلّ…`, pct: 5 });
    try {
      const res = await call('fixAll', { ruleKey, fix }, (p) => setBusy({ label: p.label, pct: p.pct }));
      applyLayerUpdates(res.layers); afterRun(res); setSel(null); say(res.msg);
    } catch (e) { say(e.message, 'err'); }
    finally { setBusy(null); }
  };
  const undo = async () => {
    setBusy({ label: 'تراجع…', pct: 30 });
    try { const res = await call('undo', {}, (p) => setBusy({ label: p.label, pct: p.pct })); applyLayerUpdates(res.layers); afterRun(res); say(res.msg); } catch (e) { say(e.message, 'err'); }
    finally { setBusy(null); }
  };
  const toggleException = async (err) => {
    await call('setException', { id: err.id, on: !err.exception });
    setErrors((es) => es.map((e) => (e.id === err.id ? { ...e, exception: !e.exception } : e)));
  };
  const resetAll = async () => {
    if (layers.length && !window.confirm('بدء جلسة جديدة؟ ستُمسح كلّ الطبقات والنتائج (لا شيء محفوظ).')) return;
    await call('reset', {});
    for (const L of layers) dropDataLayer(L.id);
    fcs.current = {}; setLayers([]); setRules([]); setErrors(null); setStats({}); setSel(null); setCanUndo(0); setTab('layers');
  };

  /* ============================== التصدير ============================== */
  const exportLayer = async (L, fmt) => {
    try {
      const { fc, name, geom } = await call('exportLayer', { id: L.id });
      const n = safeName(name);
      if (fmt === 'geojson') download(`${n}.geojson`, toGeoJSON(fc), 'application/geo+json');
      else if (fmt === 'kml') download(`${n}.kml`, toKML(name, fc), 'application/vnd.google-earth.kml+xml');
      else download(`${n}_shp.zip`, new Blob([toShapefileZip(name, fc, geom)], { type: 'application/zip' }));
    } catch (e) { say(e.message, 'err'); }
  };
  const exportErrors = async (fmt) => {
    const rows = await call('errorReport', {});
    if (!rows.length) { say('لا أخطاء للتصدير', 'info'); return; }
    if (fmt === 'csv') download('topology_errors.csv', toCSV(rows.map(({ geom, ...r }) => r)), 'text/csv');
    else download('topology_errors.geojson', JSON.stringify({ type: 'FeatureCollection', features: rows.map(({ geom, ...r }) => ({ type: 'Feature', properties: r, geometry: geom })) }), 'application/geo+json');
  };

  /* ============================== العرض ============================== */
  const ruleLabel = (r) => `${RULE[r.rule]?.en}`;
  const visibleErrors = useMemo(() => (errors || []).filter((e) => (view === 'all' || (view === 'exc' ? e.exception : !e.exception)) && (!ruleFilter || e.ruleKey === ruleFilter)), [errors, view, ruleFilter]);
  const openCount = (errors || []).filter((e) => !e.exception).length;
  const excCount = (errors || []).filter((e) => e.exception).length;
  const byRule = useMemo(() => {
    const m = {};
    for (const e of errors || []) { (m[e.ruleKey] ||= { open: 0, exc: 0, fixes: new Set() }); if (e.exception) m[e.ruleKey].exc++; else { m[e.ruleKey].open++; e.fixes.forEach((f) => m[e.ruleKey].fixes.add(f)); } }
    return m;
  }, [errors]);
  const hasData = layers.length > 0;

  const onDrop = (e) => { e.preventDefault(); setDragging(false); onFiles(e.dataTransfer.files); };

  return (
    <div className="tpa" dir="rtl" onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }} onDrop={onDrop}>
      <header className="tpa-top">
        <Link to="/login" state={{ from: '/palnovaa-engine' }} className="tpa-brand" title="بُني بمحرّك بالنوفا">
          <img src="/topology-app-icon.svg" alt="" width="34" height="34" />
          <span className="tpa-brand-t"><b lang="en" dir="ltr">PalNovaa <i>Topology</i></b><small>بُني بمحرّك بالنوفا</small></span>
        </Link>
        <span className="tpa-privacy" title="الملفّات تُقرأ وتُعالج داخل متصفّحك فقط، ولا تُرسل لأيّ خادم، وتزول عند إغلاق الصفحة">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
          لا يُحفظ شيء · كلّ المعالجة في متصفّحك
        </span>
        <div className="tpa-top-act">
          <div className="tpa-seg" role="group" aria-label="خريطة الأساس">
            {Object.entries(BASEMAPS).map(([k, b]) => <button key={k} className={basemap === k ? 'on' : ''} onClick={() => setBasemap(k)}>{b.label}</button>)}
          </div>
          <button className="tpa-ibtn" onClick={undo} disabled={!canUndo || !!busy} title="تراجع عن آخر إصلاح">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 14l-5-5 5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg>
            <span>تراجع</span>
          </button>
          <button className="tpa-ibtn" onClick={resetAll} disabled={!!busy} title="جلسة جديدة">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
            <span>جديد</span>
          </button>
        </div>
      </header>

      <div className="tpa-body">
        <aside className="tpa-panel">
          <nav className="tpa-steps">
            {[['layers', '١', 'الطبقات', layers.length], ['rules', '٢', 'القواعد', rules.length], ['errors', '٣', 'الأخطاء', errors ? openCount : null], ['export', '٤', 'التصدير', null]].map(([k, n, t, c]) => (
              <button key={k} className={`${tab === k ? 'on' : ''} ${k === 'errors' && errors && openCount ? 'warn' : ''} ${k === 'errors' && errors && !openCount ? 'good' : ''}`} onClick={() => setTab(k)} disabled={k !== 'layers' && !hasData}>
                <i>{n}</i><span>{t}</span>{c !== null && c !== undefined && (c > 0 || k === 'errors') && <em>{c}</em>}
              </button>
            ))}
          </nav>

          <div className="tpa-scroll">
            {tab === 'layers' && (
              <section className="tpa-sec">
                <div className={`tpa-drop ${dragging ? 'over' : ''}`} onClick={() => fileRef.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') fileRef.current?.click(); }}>
                  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 15V4M7 9l5-5 5 5" /><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></svg>
                  <b>اسحب ملفّاتك هنا أو اضغط للاختيار</b>
                  <small>GeoJSON · Shapefile (‎.zip أو shp+dbf+prj معاً) · KML/KMZ</small>
                  <input ref={fileRef} type="file" multiple hidden accept=".geojson,.json,.zip,.shp,.dbf,.prj,.cpg,.shx,.kml,.kmz" onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
                </div>
                {layers.length > 0 && (
                  <ul className="tpa-layers">
                    {layers.map((L) => (
                      <li key={L.id} className={L.visible ? '' : 'off'}>
                        <span className="tpa-sw" style={{ '--c': L.color }}>{GEOM_ICON[L.geom]}</span>
                        <span className="tpa-ln"><b title={L.name}>{L.name}</b><small>{GEOM[L.geom]} · {L.count.toLocaleString('en')} معلم</small></span>
                        <button className="tpa-mini" onClick={() => zoomTo((fcs.current[L.id]?.features || []).map((f) => f.geometry), 18)} title="تكبير إلى الطبقة"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg></button>
                        <button className="tpa-mini" onClick={() => toggleLayer(L.id)} title={L.visible ? 'إخفاء' : 'إظهار'}>{L.visible ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg> : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.3 4M6.6 6.6A17 17 0 0 0 2 12s4 7 10 7a9.6 9.6 0 0 0 4.4-1" /></svg>}</button>
                        <button className="tpa-mini del" onClick={() => removeLayer(L.id)} title="إزالة"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
                      </li>
                    ))}
                  </ul>
                )}
                {hasData && <button className="tpa-next" onClick={() => setTab('rules')}>التالي: اختر القواعد <span>←</span></button>}
                {!hasData && (
                  <div className="tpa-how">
                    <h4>كيف يعمل؟</h4>
                    <ol>
                      <li><b>ارفع</b> طبقة مساحات أو خطوط (ونقاط إن احتجتها لقواعد النقاط).</li>
                      <li><b>اختر القواعد</b> — نفس قواعد ArcGIS للمساحات والخطوط.</li>
                      <li><b>تحقّق</b>: تظهر الأخطاء بالأحمر على الخريطة مع شرحٍ لكلٍّ منها.</li>
                      <li><b>أصلح</b> خطأً خطأً أو دفعةً واحدة، وتراجَع متى شئت.</li>
                      <li><b>صدّر</b> البيانات المصحّحة — ثمّ أغلق الصفحة ولا يبقى شيء.</li>
                    </ol>
                  </div>
                )}
              </section>
            )}

            {tab === 'rules' && (
              <section className="tpa-sec">
                <div className="tpa-card">
                  <h4>إضافة قاعدة</h4>
                  <label className="tpa-f"><span>الطبقة</span>
                    <select value={draft.a} onChange={(e) => setDraft({ a: e.target.value, rule: '', b: '' })}>
                      <option value="">— اختر طبقة —</option>
                      {layers.filter((L) => L.geom !== 'point').map((L) => <option key={L.id} value={L.id}>{L.name} ({GEOM[L.geom]})</option>)}
                    </select>
                  </label>
                  {layerA && (
                    <label className="tpa-f"><span>القاعدة</span>
                      <select value={draft.rule} onChange={(e) => setDraft((d) => ({ ...d, rule: e.target.value, b: '' }))}>
                        <option value="">— اختر قاعدة —</option>
                        {rulesForA.map((r) => <option key={r.id} value={r.id}>{r.en} — {r.ar}</option>)}
                      </select>
                    </label>
                  )}
                  {ruleDef && <p className="tpa-desc">{ruleDef.desc}</p>}
                  {ruleDef?.b && (
                    <label className="tpa-f"><span>الطبقة الثانية ({GEOM[ruleDef.b]})</span>
                      <select value={draft.b} onChange={(e) => setDraft((d) => ({ ...d, b: e.target.value }))}>
                        <option value="">— اختر —</option>
                        {layersForB.map((L) => <option key={L.id} value={L.id}>{L.name}</option>)}
                      </select>
                      {!layersForB.length && <small className="tpa-warn">ارفع طبقة {GEOM[ruleDef.b]} أوّلاً لهذه القاعدة.</small>}
                    </label>
                  )}
                  <div className="tpa-row">
                    <button className="tpa-btn" disabled={!canAdd} onClick={addRule}>+ أضف القاعدة</button>
                    <button className="tpa-btn ghost" onClick={suggest} title="لا تراكب وبلا فراغات للمساحات؛ ولا تراكب، ولا تقاطع ذاتيّ، وبلا نهايات معلّقة، وجزءٌ واحد، وبلا عُقد زائفة للخطوط">القواعد الأساسيّة تلقائيّاً</button>
                  </div>
                </div>

                {rules.length > 0 && (
                  <ul className="tpa-rules">
                    {rules.map((r) => {
                      const st = stats[r.key];
                      return (
                        <li key={r.key}>
                          <span className="tpa-rdot" style={{ background: layerColor(r.a) }} />
                          <span className="tpa-rt">
                            <b lang="en" dir="ltr">{ruleLabel(r)}</b>
                            <small>{RULE[r.rule]?.ar} · {layerName(r.a)}{r.b ? ` ← ${layerName(r.b)}` : ''}</small>
                          </span>
                          {st && <em className={st.failed ? 'bad' : st.count ? 'warn' : 'good'}>{st.failed ? '!' : st.count}</em>}
                          <button className="tpa-mini del" onClick={() => setRules((rs) => rs.filter((x) => x.key !== r.key))} title="حذف القاعدة"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <details className="tpa-adv">
                  <summary>إعدادات الدقّة</summary>
                  <label className="tpa-f inline"><span>تسامح التجميع (م)</span><input type="number" min="0.0001" step="0.001" value={tol} onChange={(e) => setTol(Number(e.target.value) || 0.001)} /></label>
                  <small>ما هو أقرب من هذه المسافة يُعدّ منطبقاً (مثل Cluster Tolerance في ArcGIS). الافتراضيّ 1 مم.</small>
                  <label className="tpa-f inline"><span>مسافة الإصلاح (م)</span><input type="number" min="0.01" step="0.5" value={fixDist} onChange={(e) => setFixDist(Number(e.target.value) || 1)} /></label>
                  <small>أقصى مسافةٍ للمدّ والالتقاط والقصّ عند إصلاح النهايات المعلّقة.</small>
                </details>

                <button className="tpa-run" onClick={validate} disabled={!rules.length || !!busy}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
                  تحقّق من الطوبولوجيا
                </button>
              </section>
            )}

            {tab === 'errors' && (
              <section className="tpa-sec">
                {errors === null ? (
                  <div className="tpa-empty"><p>لم يُجرَ التحقّق بعد.</p><button className="tpa-btn" onClick={() => setTab('rules')}>اذهب إلى القواعد</button></div>
                ) : (
                  <>
                    <div className={`tpa-sum ${openCount ? 'warn' : 'good'}`}>
                      <b>{openCount ? `${openCount.toLocaleString('en')} خطأ مفتوح` : 'لا أخطاء مفتوحة ✓'}</b>
                      <small>{excCount ? `${excCount} استثناء · ` : ''}{rules.length} قواعد · {(validMs / 1000).toFixed(1)} ث</small>
                      <button className="tpa-mini" onClick={validate} title="أعد التحقّق" disabled={!!busy}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg></button>
                    </div>

                    <div className="tpa-rulesum">
                      {rules.filter((r) => byRule[r.key]).map((r) => {
                        const s = byRule[r.key]; const fixes = RULE[r.rule].fixes.filter((f) => s.fixes.has(f));
                        return (
                          <div key={r.key} className={`tpa-rs ${ruleFilter === r.key ? 'on' : ''}`}>
                            <button className="tpa-rs-h" onClick={() => setRuleFilter((x) => (x === r.key ? '' : r.key))}>
                              <span className="tpa-rdot" style={{ background: layerColor(r.a) }} />
                              <span lang="en" dir="ltr">{ruleLabel(r)}</span>
                              <em>{s.open}</em>
                            </button>
                            {s.open > 0 && fixes.length > 0 && (
                              <div className="tpa-rs-fix">
                                <span>أصلح الكلّ:</span>
                                {fixes.map((f) => <button key={f} className="tpa-chip" onClick={() => runFixAll(r.key, f)} disabled={!!busy} title={FIXES[f].hint}>{FIXES[f].label}</button>)}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="tpa-seg small" role="group">
                      <button className={view === 'open' ? 'on' : ''} onClick={() => setView('open')}>مفتوحة ({openCount})</button>
                      <button className={view === 'exc' ? 'on' : ''} onClick={() => setView('exc')}>استثناءات ({excCount})</button>
                      <button className={view === 'all' ? 'on' : ''} onClick={() => setView('all')}>الكلّ</button>
                    </div>

                    <ul className="tpa-errs">
                      {visibleErrors.slice(0, limit).map((e) => (
                        <li key={e.id} className={`${sel === e.id ? 'sel' : ''} ${e.exception ? 'exc' : ''}`}>
                          <button className="tpa-eh" onClick={() => setSel(e.id === sel ? null : e.id)}>
                            <span className={`tpa-ek d${e.dim}`} />
                            <span className="tpa-et"><b>{e.kind}</b><small>{e.msg}</small></span>
                            {e.size && <em>{e.size}</em>}
                          </button>
                          {sel === e.id && (
                            <div className="tpa-ea">
                              <div className="tpa-emeta"><span lang="en" dir="ltr">{RULE[e.rule]?.en}</span> · {layerName(e.la)}{e.lb ? ` ← ${layerName(e.lb)}` : ''}</div>
                              <div className="tpa-row wrap">
                                {!e.exception && e.fixes.map((f) => <button key={f} className="tpa-chip solid" onClick={() => runFix(e, f)} disabled={!!busy} title={FIXES[f].hint}>{FIXES[f].label}</button>)}
                                {!e.exception && !e.fixes.length && <small className="tpa-muted">لا إصلاح آليّ لهذا الخطأ — عدّله في برنامجك أو علّمه استثناءً.</small>}
                                <button className="tpa-chip" onClick={() => toggleException(e)}>{e.exception ? 'إلغاء الاستثناء' : 'علّمه استثناءً'}</button>
                              </div>
                              {!e.exception && e.fixes[0] && <p className="tpa-hint">{FIXES[e.fixes[0]].hint}</p>}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                    {visibleErrors.length > limit && <button className="tpa-btn ghost wide" onClick={() => setLimit((l) => l + 300)}>عرض المزيد ({visibleErrors.length - limit})</button>}
                    {!visibleErrors.length && <div className="tpa-empty"><p>{view === 'exc' ? 'لا استثناءات.' : 'لا أخطاء هنا.'}</p></div>}
                    {errors && !openCount && <button className="tpa-next" onClick={() => setTab('export')}>التالي: صدّر البيانات المصحّحة <span>←</span></button>}
                  </>
                )}
              </section>
            )}

            {tab === 'export' && (
              <section className="tpa-sec">
                {errors && openCount > 0 && <div className="tpa-note warn">ما زال هناك {openCount} خطأ مفتوح. يمكنك التصدير الآن أو الرجوع لإصلاحها.</div>}
                {errors && !openCount && <div className="tpa-note good">البيانات اجتازت كلّ القواعد ✓</div>}
                <ul className="tpa-exp">
                  {layers.map((L) => (
                    <li key={L.id}>
                      <span className="tpa-sw" style={{ '--c': L.color }}>{GEOM_ICON[L.geom]}</span>
                      <span className="tpa-ln"><b>{L.name}</b><small>{GEOM[L.geom]} · {L.count.toLocaleString('en')} معلم</small></span>
                      <div className="tpa-fmt">
                        <button onClick={() => exportLayer(L, 'shp')}>SHP</button>
                        <button onClick={() => exportLayer(L, 'geojson')}>GeoJSON</button>
                        <button onClick={() => exportLayer(L, 'kml')}>KML</button>
                      </div>
                    </li>
                  ))}
                </ul>
                {errors && errors.length > 0 && (
                  <div className="tpa-card">
                    <h4>تقرير الأخطاء</h4>
                    <div className="tpa-row"><button className="tpa-btn ghost" onClick={() => exportErrors('csv')}>CSV</button><button className="tpa-btn ghost" onClick={() => exportErrors('geojson')}>GeoJSON</button></div>
                  </div>
                )}
                <p className="tpa-muted small">التصدير بنظام WGS84 (EPSG:4326) مع الحفاظ على كلّ الخصائص. لا يُرسل أيّ ملفٍّ لأيّ خادم، وعند إغلاق الصفحة تُمحى البيانات من الذاكرة.</p>
              </section>
            )}
          </div>
        </aside>

        <main className="tpa-map">
          <div ref={mapEl} className="tpa-map-el" />
          {!hasData && (
            <div className="tpa-hero">
              <img src="/topology-app-icon.svg" alt="" width="84" height="84" />
              <h1 lang="en" dir="ltr">PalNovaa <i>Topology</i></h1>
              <p>افحص طوبولوجيا المساحات والخطوط بقواعد ArcGIS، أصلح الأخطاء، وصدّر بياناتك نظيفة — مجّاناً وبلا حساب.</p>
              <button className="tpa-run" onClick={() => fileRef.current?.click()}>ارفع ملفّاً للبدء</button>
              <small>🔒 لا يُرفع ملفّك لأيّ مكان — كلّ شيء يجري في متصفّحك</small>
            </div>
          )}
          {selErr && (
            <div className="tpa-pop">
              <b>{selErr.kind}</b><span>{selErr.msg}</span>
              <button onClick={() => setSel(null)} aria-label="إغلاق">×</button>
            </div>
          )}
          {hasData && (
            <div className="tpa-legend">
              {layers.map((L) => <span key={L.id}><i style={{ background: L.color }} />{L.name}</span>)}
              {errors && <span><i style={{ background: ERR }} />خطأ</span>}
              {excCount > 0 && <span><i style={{ background: EXC }} />استثناء</span>}
            </div>
          )}
          {dragging && <div className="tpa-dropmask"><div>أفلت الملفّات لإضافتها</div></div>}
        </main>
      </div>

      {busy && (
        <div className="tpa-busy"><div className="tpa-busy-c"><span className="tpa-spin" /><b>{busy.label}</b><i><span style={{ width: `${Math.max(4, busy.pct || 0)}%` }} /></i></div></div>
      )}
      {toast && <div key={toast.t} className={`tpa-toast ${toast.kind}`}>{toast.text}</div>}
    </div>
  );
}
