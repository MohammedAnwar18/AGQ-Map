/* PalNovaa Static Maps — استوديو الخرائط الثابتة (للطباعة والبوسترات)
   المعاينةُ مطابقةٌ للتصدير: حاويةُ الخريطة بقياسها الحقيقيّ على الورق (96dpi) ثمّ تُصغَّر بصريّاً،
   والإطارُ وعناصرُه تُرسم بنفس الدالّة في المعاينة والتصدير. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PAPER, paperMM, computeLayout, drawSheet, CSS_PX_PER_MM, FONTS, ensureFonts, scaleDenominator, zoomForScale,
  STD_SCALES, roundRF, groupNum, NORTH_STYLES, pngWithDpi, jpegWithDpi, legendItems,
} from './carto';
import { PRESETS, loadMapLibre, loadProj4, geocode, countryOutline, fetchOSM, fetchOMTPoints, fetchDataset, fetchPNArea, fetchPNLayer, fetchPNCatalog, ZONE_AR, buildStyle, geomKind, fcBBox, propKeys, distinctValues, QUAL } from './data';
import { clipToAOI, aoiPolygon } from './clip';
import { defaultSpec, applyPlan, heuristicPlan, layerFromPreset, newId, fillClasses } from './spec';
import './StaticMapStudio.css';

const LS_KEY = 'pne_static_map_v1';
const clone = (o) => JSON.parse(JSON.stringify(o));
const BASEMAPS = [
  { id: 'vector', ar: 'خريطة متّجهة', en: 'Vector map', sw: 'linear-gradient(135deg,#f3efe6 0 45%,#cfe3f3 45% 60%,#e9e4d8 60%)' },
  { id: 'light', ar: 'فاتحة هادئة', en: 'Light', sw: 'linear-gradient(135deg,#fafafa 0 50%,#e5e7eb 50%)' },
  { id: 'satellite', ar: 'صورةٌ فضائيّة', en: 'Satellite', sw: 'linear-gradient(135deg,#3f4f2e,#6b6e44 40%,#2c3a2a 70%,#8a7f5a)' },
  { id: 'plain', ar: 'خلفيّةٌ سادة', en: 'Plain color', sw: 'repeating-linear-gradient(45deg,#fff 0 6px,#eef0f3 6px 12px)' },
];
const TABS = [
  ['paper', 'الورقة'], ['map', 'الخريطة'], ['layers', 'الطبقات'], ['grid', 'الإحداثيّات'], ['text', 'النصوص'], ['items', 'العناصر'],
];

export default function StaticMapStudio({ prompt, attached = [], library = [], apiBase, onClose, authHeaders }) {
  const [spec, setSpecRaw] = useState(null);
  const [tab, setTab] = useState('paper');
  const [phase, setPhase] = useState('plan');            // plan | data | ready
  const [status, setStatus] = useState({});              // id → {state, n, err}
  const [layerData, setLayerData] = useState({});
  const [aoiFC, setAoiFC] = useState(null);
  const [inset, setInset] = useState(null);
  const [toast, setToast] = useState('');
  const [exp, setExp] = useState(null);                  // حالةُ التصدير
  const [expOpen, setExpOpen] = useState(false);
  const [areaQ, setAreaQ] = useState('');
  const [areaRes, setAreaRes] = useState(null);
  const [addOpen, setAddOpen] = useState(false);
  const [review, setReview] = useState(null);          // تقريرُ المراجِع الكارتوغرافيّ
  const [pnCat, setPnCat] = useState(null);            // كتالوجُ مكتبة PalNovaa للمنطقة
  const [osmOpen, setOsmOpen] = useState(false);
  const [scaleNow, setScaleNow] = useState(0);
  const [stage, setStage] = useState({ w: 800, h: 600 });

  const stageRef = useRef(null), canvasRef = useRef(null), mapBoxRef = useRef(null), mapRef = useRef(null);
  const mlRef = useRef(null), specRef = useRef(null), dataRef = useRef({}), aoiRef = useRef(null), insetRef = useRef(null);
  const rafRef = useRef(0), styleTimer = useRef(0), fitPending = useRef(false);

  const setSpec = useCallback((fn) => setSpecRaw((cur) => { const n = typeof fn === 'function' ? fn(clone(cur)) : fn; specRef.current = n; return n; }), []);
  const up = (path, val) => setSpec((s) => { const ks = path.split('.'); let o = s; for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]]; o[ks.at(-1)] = val; return s; });
  const flash = (t) => { setToast(t); clearTimeout(flash.t); flash.t = setTimeout(() => setToast(''), 3200); };
  useEffect(() => { dataRef.current = layerData; }, [layerData]);
  useEffect(() => { aoiRef.current = aoiFC; }, [aoiFC]);
  useEffect(() => { insetRef.current = inset; }, [inset]);

  /* ---------- 1) التخطيط: الذكاء الاصطناعيّ أو التحليل المحلّيّ ---------- */
  useEffect(() => {
    let alive = true;
    (async () => {
      await Promise.all([loadMapLibre().then((m) => { mlRef.current = m; }), loadProj4()]);
      let s;
      if (prompt && prompt.trim()) {
        let plan = null;
        try {
          const r = await fetch(`${apiBase}/engine/staticmap/plan`, {
            method: 'POST', headers: authHeaders(),
            body: JSON.stringify({ prompt, datasets: attached.map((d) => ({ slug: d.slug, name: d.name, kind: d.kind, meta: d.meta ? { geometryTypes: d.meta.geometryTypes, propertyKeys: (d.meta.propertyKeys || []).slice(0, 30), featureCount: d.meta.featureCount } : null })) }),
          }).then((x) => x.json());
          if (r?.ok && r.plan) { plan = r.plan; if (r.review) setReview(r.review); }
        } catch { /* احتياطيّ */ }
        if (!plan) plan = heuristicPlan(prompt);
        s = applyPlan(null, plan, attached);
      } else {
        try { s = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch { s = null; }
        if (!s || s.v !== 1) s = applyPlan(null, heuristicPlan(''), attached);
      }
      if (!alive) return;
      fitPending.current = true;
      setSpec(s);
      setAreaQ(s.aoi.query || '');
      setPhase('data');
    })();
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- 2) منطقة الدراسة ---------- */
  const aoiQuery = spec?.aoi.query;
  const aoiPnKey = spec?.aoi.pn ? `${spec.aoi.pn.id || spec.aoi.pn.place}|${spec.aoi.pn.zone || ''}` : '';
  useEffect(() => {
    if (!spec) return;
    let alive = true;
    (async () => {
      if (spec.aoi.geojson) { setAoiFC({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: spec.aoi.geojson }] }); return; }
      // ١) الحدودُ الرسميّة من PalNovaa (وتقاطعُها مع منطقة أوسلو المطلوبة)
      if (spec.aoi.pn) {
        try {
          const a = await fetchPNArea(spec.aoi.pn);
          if (!alive) return;
          const nm = a.zone ? `${a.name} — ${spec.lang === 'en' ? a.zoneName : ZONE_AR[a.zone]}` : a.name;
          setSpec((s) => {
            s.aoi.pn = { ...s.aoi.pn, id: a.id, name: a.name };
            s.aoi.name = nm; s.aoi.geojson = a.geometry; s.aoi.bbox = a.bbox;
            if (!s.aoi.legend) s.aoi.legend = spec.lang === 'en' ? `${nm} boundary` : `حدود ${nm}`;
            return s;
          });
          return;
        } catch (e) {
          if (!alive) return;
          if (spec.aoi.pn.zone) { flash(String(e.message || 'تعذّر جلب حدود المنطقة')); setSpec((s) => { s.aoi.pn = null; return s; }); return; }
          setSpec((s) => { s.aoi.pn = null; return s; });   // بلدةٌ خارج بيانات PalNovaa ⇒ Nominatim
        }
      }
      if (!aoiQuery) { setAoiFC(null); return; }
      try {
        const res = await geocode(aoiQuery, spec.lang);
        if (!alive || !res.length) { if (alive) flash('لم يُعثر على المنطقة — اختر من «الخريطة ← منطقة الدراسة»'); return; }
        const best = res[0];
        setSpec((s) => { s.aoi.name = best.short; s.aoi.geojson = best.geojson; s.aoi.bbox = best.bbox; return s; });
      } catch { if (alive) flash('تعذّر البحث عن المكان الآن'); }
    })();
    return () => { alive = false; };
  }, [aoiQuery, aoiPnKey, spec?.aoi.geojson]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- 3) بياناتُ الطبقات ---------- */
  const dataKey = spec ? spec.layers.map((l) => `${l.id}:${l.source.type}:${l.source.preset || l.source.slug || JSON.stringify(l.source.custom || '')}`).join('|') + `@${(spec.aoi.bbox || []).map((x) => x.toFixed(3)).join(',')}` : '';
  useEffect(() => {
    if (!spec || ((spec.aoi.query || spec.aoi.pn) && !spec.aoi.bbox && !spec.aoi.geojson)) return;
    const ac = new AbortController();
    const bbox = spec.aoi.bbox || viewBBox();
    // كلُّ طبقةٍ تُقصّ بحدود منطقة الدراسة: لا شيء خارجها
    const aoiPoly = spec.aoi.geojson ? aoiPolygon({ features: [{ geometry: spec.aoi.geojson }] }) : null;
    const pnArea = spec.aoi.pn?.id ? { id: spec.aoi.pn.id, zone: spec.aoi.pn.zone } : null;
    for (const ly of spec.layers) {
      if (dataRef.current[ly.id]) continue;
      setStatus((st) => ({ ...st, [ly.id]: { state: 'loading' } }));
      (async () => {
        try {
          let fc;
          if (ly.source.type === 'dataset') fc = await fetchDataset(apiBase, ly.source.slug);
          else if (ly.source.type === 'pn') {
            fc = await fetchPNLayer(ly.source.slug, pnArea, bbox, ac.signal);   // مقصوصةٌ على الخادم
            if (!pnArea && aoiPoly) fc = clipToAOI(fc, aoiPoly);
          } else {
            const pr = PRESETS[ly.source.preset];
            if (pr?.heavy && bbox && (bbox[2] - bbox[0]) * (bbox[3] - bbox[1]) > 0.02) throw new Error('heavy');
            fc = await fetchOSM(ly.source.custom || ly.source.preset, padBBox(bbox, 0.02), ac.signal);
            if (aoiPoly) fc = clipToAOI(fc, aoiPoly);
          }
          if (ac.signal.aborted) return;
          if (ly.kind === 'auto') {
            const kind = geomKind(fc);
            setSpec((s) => { const t = s.layers.find((x) => x.id === ly.id); if (t) t.kind = kind; return s; });
          }
          if (ly.tileMode) setSpec((s) => { const t = s.layers.find((x) => x.id === ly.id); if (t) t.tileMode = false; return s; });
          // «كلّ فئةٍ بلون»: الفئاتُ من القيم الفعليّة للبيانات (بألوان المخطِّط أو المعياريّة)
          const cls = fillClasses(ly, fc);
          if (cls && cls.length) setSpec((s) => { const t = s.layers.find((x) => x.id === ly.id); if (t && t.classify) t.classify.classes = cls; return s; });
          setLayerData((d) => ({ ...d, [ly.id]: fc }));
          setStatus((st) => ({ ...st, [ly.id]: { state: 'ok', n: fc.features.length } }));
        } catch (e) {
          if (ac.signal.aborted) return;
          // بديلٌ أوّل للنقاط: فكُّ بلاطات z14 (كاملة) ضمن المنطقة
          if (ly.source.type === 'osm' && PRESETS[ly.source.preset]?.omt?.layer === 'poi') {
            try {
              let fc = await fetchOMTPoints(ly.source.preset, padBBox(bbox, 0.005));
              if (aoiPoly) fc = clipToAOI(fc, aoiPoly);
              if (ac.signal.aborted) return;
              setLayerData((d) => ({ ...d, [ly.id]: fc }));
              setStatus((st) => ({ ...st, [ly.id]: { state: 'ok', n: fc.features.length, err: 'من بلاطات OpenFreeMap (خوادم Overpass مشغولة)' } }));
              return;
            } catch (e2) {
              if (ac.signal.aborted) return;
              if (e2.message === 'area-too-big') { setStatus((st) => ({ ...st, [ly.id]: { state: 'error', err: 'خوادمُ OSM مشغولة الآن والمنطقةُ واسعةٌ على البديل — أعد المحاولة بعد قليل' } })); return; }
            }
          }
          // بديلٌ للخطوط والمضلّعات: الرسمُ من بلاطات OpenFreeMap المتّجهة مباشرةً (فوريّ، بنفس الترميز والمفتاح)
          if (ly.source.type === 'osm' && PRESETS[ly.source.preset]?.omt && PRESETS[ly.source.preset].omt.layer !== 'poi') {
            setSpec((s) => { const t = s.layers.find((x) => x.id === ly.id); if (t) t.tileMode = true; return s; });
            setStatus((st) => ({ ...st, [ly.id]: { state: 'tiles', err: 'خوادمُ OSM مشغولة — تُرسم الطبقةُ من بلاطات الخريطة المتّجهة (قد تُخفي البلاطاتُ بعض النقاط في المقاييس الصغيرة). «إعادة» لمحاولة الجلب الكامل.' } }));
            return;
          }
          setStatus((st) => ({ ...st, [ly.id]: { state: 'error', err: e.message === 'heavy' ? 'المنطقةُ أكبر من أن تُحمَّل مبانيها — صغّر منطقة الدراسة' : 'تعذّر الجلب — أعد المحاولة' } }));
        }
      })();
    }
    return () => ac.abort();
  }, [dataKey]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- 4) الخريطة الحيّة ---------- */
  const L = useMemo(() => (spec ? computeLayout(spec) : null), [spec]);
  const pxPerMM = useMemo(() => {
    if (!L) return 1;
    return Math.max(0.3, Math.min((stage.w - 48) / L.W, (stage.h - 48) / L.H));
  }, [L, stage]);
  const f = pxPerMM / CSS_PX_PER_MM;                     // معامل التصغير البصريّ للحاوية

  useEffect(() => {
    const el = stageRef.current; if (!el) return undefined;
    const ro = new ResizeObserver(() => setStage({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); return () => ro.disconnect();
  }, [phase]);

  const view = useCallback(() => {
    const map = mapRef.current, Lc = layoutRef.current;
    if (!map || !Lc) return null;
    const project = (lng, lat) => { const p = map.project([lng, lat]); return [Lc.map.x + p.x / CSS_PX_PER_MM, Lc.map.y + p.y / CSS_PX_PER_MM]; };
    const unproject = (x, y) => { const ll = map.unproject([(x - Lc.map.x) * CSS_PX_PER_MM, (y - Lc.map.y) * CSS_PX_PER_MM]); return [ll.lng, ll.lat]; };
    const cs = [[Lc.map.x, Lc.map.y], [Lc.map.x + Lc.map.w, Lc.map.y], [Lc.map.x, Lc.map.y + Lc.map.h], [Lc.map.x + Lc.map.w, Lc.map.y + Lc.map.h]].map(([x, y]) => unproject(x, y));
    const bounds = [Math.min(...cs.map((c) => c[0])), Math.min(...cs.map((c) => c[1])), Math.max(...cs.map((c) => c[0])), Math.max(...cs.map((c) => c[1]))];
    const c = map.getCenter();
    return { project, unproject, bounds, center: [c.lng, c.lat], zoom: map.getZoom(), bearing: map.getBearing() };
  }, []);
  const layoutRef = useRef(null);
  useEffect(() => { layoutRef.current = L; }, [L]);
  function viewBBox() { const v = view(); return v ? v.bounds : [34.2, 31.2, 35.6, 32.6]; }

  const redraw = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const cv = canvasRef.current, s = specRef.current, Lc = layoutRef.current;
      if (!cv || !s || !Lc) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const scale = pxPerRef.current;
      const W = Math.round(Lc.W * scale), H = Math.round(Lc.H * scale);
      if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
      const ctx = cv.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
      const v = view();
      drawSheet(ctx, s, Lc, scale * dpr, v, { insetGeo: insetRef.current });
      if (v) setScaleNow(scaleDenominator(v.center[1], v.zoom));
    });
  }, [view]);
  const pxPerRef = useRef(1);
  useEffect(() => { pxPerRef.current = pxPerMM; redraw(); }, [pxPerMM, redraw]);

  // إنشاءُ الخريطة مرّةً واحدة
  useEffect(() => {
    if (phase === 'plan' || !spec || mapRef.current || !mapBoxRef.current || !mlRef.current) return;
    (async () => {
      const style = await buildStyle(specRef.current, dataRef.current, aoiRef.current);
      const map = new mlRef.current.Map({
        container: mapBoxRef.current, style, center: specRef.current.view.center, zoom: specRef.current.view.zoom,
        bearing: specRef.current.view.bearing || 0, interactive: false, attributionControl: false,
        preserveDrawingBuffer: true, fadeDuration: 0, pixelRatio: previewPR(), maxZoom: 20, canvasContextAttributes: { preserveDrawingBuffer: true },
      });
      mapRef.current = map;
      map.__srcKey = Object.keys(style.sources).sort().join('|');
      window.__pnsm = map;
      map.on('move', redraw);
      map.on('idle', redraw);
      map.on('moveend', () => setSpec((s) => { const c = map.getCenter(); s.view.center = [c.lng, c.lat]; s.view.zoom = map.getZoom(); s.view.bearing = map.getBearing(); return s; }));
      map.once('load', () => { try { map.setPixelRatio(previewPR()); } catch { /* */ } map.resize(); setPhase('ready'); redraw(); applyStyle(map); });   // ما تغيّر أثناء الإنشاء يُطبَّق الآن
    })();
  }, [phase, spec]); // eslint-disable-line react-hooks/exhaustive-deps
  const previewPR = () => Math.max(0.35, Math.min(1.5, (pxPerRef.current / CSS_PX_PER_MM) * (window.devicePixelRatio || 1)));

  // حجمُ الحاوية يتبع الورقة
  useEffect(() => {
    const map = mapRef.current; if (!map || !L) return;
    try { map.setPixelRatio(previewPR()); } catch { /* */ }
    map.resize();
    map.triggerRepaint();
    redraw();
  }, [L?.map.w, L?.map.h, pxPerMM]); // eslint-disable-line react-hooks/exhaustive-deps

  // تطبيقُ النمط بأمان: ننتظر اكتمال النمط السابق، والـ diff فقط إن لم تتغيّر مجموعةُ المصادر
  const styleSeq = useRef(0);
  const applyStyle = async (map) => {
    const my = ++styleSeq.current;
    const st = await buildStyle(specRef.current, dataRef.current, aoiRef.current);
    if (my !== styleSeq.current) return;
    const go = () => {
      if (my !== styleSeq.current) return;
      const key = Object.keys(st.sources).sort().join('|');
      const diff = map.__srcKey === key;
      map.__srcKey = key;
      try { map.setStyle(st, { diff }); } catch { map.__srcKey = ''; }
      map.once('idle', redraw);
    };
    if (map.isStyleLoaded()) go(); else map.once('idle', go);
  };
  // إعادةُ بناء النمط عند تغيّر ما يخصّه (مؤجَّلة قليلاً)
  const styleKey = spec ? JSON.stringify([spec.basemap, spec.layers.map((l) => [l.id, l.kind, l.visible, l.style, l.label, l.classify, l.tileMode]), spec.aoi.mask, spec.aoi.maskColor, spec.aoi.maskOpacity, spec.aoi.outline, spec.aoi.color, spec.aoi.width, spec.lang, Object.keys(layerData).length, !!aoiFC]) : '';
  useEffect(() => {
    const map = mapRef.current; if (!map) return;
    clearTimeout(styleTimer.current);
    styleTimer.current = setTimeout(() => applyStyle(map), 220);
  }, [styleKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // إعادةُ رسم الإطار لكلّ تغيير
  useEffect(() => { redraw(); }, [spec, inset, redraw]);

  // ملاءمةُ منطقة الدراسة/البيانات
  const fitArea = useCallback(() => {
    const map = mapRef.current, s = specRef.current; if (!map || !s) return;
    let bb = s.aoi.bbox || null;
    if (!bb) for (const fc of Object.values(dataRef.current)) { const b = fcBBox(fc); if (b) bb = bb ? [Math.min(bb[0], b[0]), Math.min(bb[1], b[1]), Math.max(bb[2], b[2]), Math.max(bb[3], b[3])] : b; }
    if (!bb) return;
    map.fitBounds([[bb[0], bb[1]], [bb[2], bb[3]]], { padding: 28, duration: 0, bearing: s.view.bearing || 0 });
    if (s.view.scaleLock) map.setZoom(zoomForScale(map.getCenter().lat, s.view.scaleLock));
  }, []);
  useEffect(() => {
    if (phase !== 'ready' || !fitPending.current) return;
    if (spec.aoi.query && !spec.aoi.bbox) return;
    fitPending.current = false;
    setTimeout(fitArea, 60);
  }, [phase, spec?.aoi.bbox, fitArea]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!spec?.aoi.query && phase === 'ready' && fitPending.current) { fitPending.current = false; setTimeout(fitArea, 400); } }, [layerData]); // eslint-disable-line react-hooks/exhaustive-deps

  // الخريطةُ الدالّة
  const insetKey = spec?.aoi.bbox ? spec.aoi.bbox.map((x) => x.toFixed(1)).join(',') : (spec ? spec.view.center.map((x) => x.toFixed(0)).join(',') : '');
  useEffect(() => {
    if (!spec) return;
    const c = spec.aoi.bbox ? [(spec.aoi.bbox[0] + spec.aoi.bbox[2]) / 2, (spec.aoi.bbox[1] + spec.aoi.bbox[3]) / 2] : spec.view.center;
    countryOutline(c[0], c[1]).then(setInset).catch(() => {});
  }, [insetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // قفلُ المقياس
  useEffect(() => {
    const map = mapRef.current; if (!map || !spec?.view.scaleLock) return;
    map.setZoom(zoomForScale(map.getCenter().lat, spec.view.scaleLock));
  }, [spec?.view.scaleLock, L?.map.w]); // eslint-disable-line react-hooks/exhaustive-deps

  // الخطوط
  useEffect(() => {
    if (!spec) return;
    ensureFonts([spec.title.font, spec.style.bodyFont, spec.grid.font]).then(redraw);
  }, [spec?.title.font, spec?.style.bodyFont, spec?.grid.font, redraw]); // eslint-disable-line react-hooks/exhaustive-deps

  // حفظٌ محلّيّ
  useEffect(() => { if (spec) { try { localStorage.setItem(LS_KEY, JSON.stringify(spec)); } catch { /* */ } } }, [spec]);

  /* ---------- التفاعل: سحبٌ وتكبير بحسابنا (الحاويةُ مصغّرةٌ بـ CSS) ---------- */
  const drag = useRef(null);
  const onDown = (e) => { if (!mapRef.current) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY }; };
  const onMove = (e) => {
    if (!drag.current || !mapRef.current) return;
    const dx = (e.clientX - drag.current.x) / f, dy = (e.clientY - drag.current.y) / f;
    drag.current = { x: e.clientX, y: e.clientY };
    mapRef.current.panBy([-dx, -dy], { duration: 0 });
  };
  const onUp = () => { drag.current = null; };
  const onWheel = (e) => {
    const map = mapRef.current; if (!map) return;
    if (specRef.current.view.scaleLock) { flash('المقياسُ مقفل — ألغِ القفل من «الخريطة» لتكبّر بحرّيّة'); return; }
    const r = e.currentTarget.getBoundingClientRect();
    const around = map.unproject([(e.clientX - r.left) / f, (e.clientY - r.top) / f]);
    map.zoomTo(map.getZoom() - e.deltaY * 0.0022, { around, duration: 0 });
  };
  useEffect(() => {
    const el = mapBoxRef.current?.parentElement?.querySelector('.sms-hit');
    if (!el) return undefined;
    const h = (e) => { e.preventDefault(); onWheel(e); };
    el.addEventListener('wheel', h, { passive: false });
    return () => el.removeEventListener('wheel', h);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- التصدير ---------- */
  const doExport = async (fmt) => {
    const map = mapRef.current, s = specRef.current, Lc = layoutRef.current;
    if (!map || !s) return;
    setExpOpen(false);
    if (s.layers.some((l) => l.visible && status[l.id]?.state === 'loading') && !window.confirm('بعضُ الطبقات ما زالت تُحمَّل وقد لا تظهر في الملفّ. التصدير الآن؟')) return;
    setExp({ fmt, step: 'تحضير الدقّة العالية…' });
    try {
      await ensureFonts([s.title.font, s.style.bodyFont, s.grid.font]);
      let dpi = s.paper.dpi;
      // سقوفٌ آمنة للمتصفّح: الورقة ≤ 110 ميغابكسل، والخريطة ≤ حدود WebGL
      const maxArea = 110e6;
      const area = (Lc.W / 25.4 * dpi) * (Lc.H / 25.4 * dpi);
      if (area > maxArea) dpi = Math.floor(dpi * Math.sqrt(maxArea / area));
      const gl = map.painter?.context?.gl || map.getCanvas().getContext('webgl2') || map.getCanvas().getContext('webgl');
      const maxRB = gl ? Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_VIEWPORT_DIMS)[0]) : 8192;
      const cssW = Lc.map.w * CSS_PX_PER_MM, cssH = Lc.map.h * CSS_PX_PER_MM;
      let pr = dpi / 96;
      if (Math.max(cssW, cssH) * pr > maxRB) pr = maxRB / Math.max(cssW, cssH);
      // صورٌ فضائيّة أدقّ: نطلب بلاطاتٍ من زومٍ أعلى بنسبة الدقّة
      const boost = s.basemap.kind === 'satellite' || s.basemap.kind === 'hybrid';
      if (boost) {
        const st = await buildStyle(s, dataRef.current, aoiRef.current);
        const k2 = Math.min(4, 2 ** Math.round(Math.log2(Math.max(1, pr))));
        if (st.sources.sat) st.sources.sat.tileSize = Math.max(64, 256 / k2);
        map.setStyle(st, { diff: false });
      }
      map.setPixelRatio(pr);
      setExp({ fmt, step: 'تحميل البلاطات بالدقّة الكاملة…' });
      await new Promise((ok) => { const t = setTimeout(ok, 45000); map.once('idle', () => { clearTimeout(t); ok(); }); map.triggerRepaint(); });
      await new Promise((r) => setTimeout(r, 120));
      const mc = map.getCanvas();
      const realPR = mc.width / cssW;
      const effDpi = Math.min(dpi, Math.floor(realPR * 96));
      setExp({ fmt, step: 'تركيب الورقة…' });
      const sheet = document.createElement('canvas');
      const pxmm = effDpi / 25.4;
      sheet.width = Math.round(Lc.W * pxmm); sheet.height = Math.round(Lc.H * pxmm);
      const ctx = sheet.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      drawSheet(ctx, s, Lc, pxmm, view(), { mapImage: mc, insetGeo: insetRef.current });
      // إرجاعُ المعاينة
      map.setPixelRatio(previewPR());
      if (boost) map.setStyle(await buildStyle(s, dataRef.current, aoiRef.current), { diff: false });
      setExp({ fmt, step: 'حفظ الملفّ…' });
      const base = (s.title.text || 'PalNovaa-map').replace(/[\\/:*?"<>|\n]+/g, ' ').trim().slice(0, 60) || 'PalNovaa-map';
      const name = `${base} — ${s.paper.size} ${s.paper.orientation === 'landscape' ? 'L' : 'P'} ${effDpi}dpi`;
      if (fmt === 'png') {
        const b = await new Promise((ok) => sheet.toBlob(ok, 'image/png'));
        save(await pngWithDpi(b, effDpi), name + '.png');
      } else if (fmt === 'jpg') {
        const b = await new Promise((ok) => sheet.toBlob(ok, 'image/jpeg', 0.94));
        save(await jpegWithDpi(b, effDpi), name + '.jpg');
      } else {
        const { jsPDF } = await import('jspdf');
        const pdf = new jsPDF({ unit: 'mm', format: [Lc.W, Lc.H], orientation: Lc.W > Lc.H ? 'l' : 'p', compress: true });
        pdf.setProperties({ title: s.title.text || 'PalNovaa Map', subject: s.title.subtitle || '', creator: 'PalNovaa Engine — Static Maps', author: s.texts.author || '' });
        pdf.addImage(sheet.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, Lc.W, Lc.H, undefined, 'FAST');
        save(pdf.output('blob'), name + '.pdf');
      }
      setExp(null);
      flash(effDpi < s.paper.dpi ? `صُدِّرت بدقّة ${effDpi}dpi (أقصى ما يسمح به المتصفّح لهذا المقاس)` : `صُدِّرت بدقّة ${effDpi}dpi ✓`);
    } catch (e) {
      try { mapRef.current.setPixelRatio(previewPR()); } catch { /* */ }
      setExp(null); flash('تعذّر التصدير: ' + (e.message || e));
    }
  };
  const save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };

  /* ---------- أدوات الطبقات ---------- */
  // كتالوجُ المكتبة يُجلب عند فتح «إضافة طبقة» (ولمنطقة الدراسة الحاليّة)
  const catTown = spec?.aoi.pn?.id || null;
  useEffect(() => {
    if (!addOpen) return;
    let alive = true;
    fetchPNCatalog(catTown).then((c) => { if (alive) setPnCat(c); }).catch(() => { if (alive) setPnCat([]); });
    return () => { alive = false; };
  }, [addOpen, catTown]);
  const addPN = (c) => {
    setSpec((s) => { s.layers.push({ id: newId(), name: c.name, kind: c.kind, visible: true, legend: true, source: { type: 'pn', slug: c.slug },
      style: { color: QUAL[s.layers.length % QUAL.length], radius: 4, width: 1.6, opacity: c.kind === 'polygon' ? 0.45 : 1, strokeWidth: 0.5 },
      label: { on: false, field: 'name', size: 9.5, bold: true }, classify: null }); return s; });
    setAddOpen(false);
  };
  const addPreset = (id) => { setSpec((s) => { s.layers.push(layerFromPreset(id, s.lang)); return s; }); setAddOpen(false); };
  const addDataset = (d) => {
    setSpec((s) => { s.layers.push({ id: newId(), name: d.name, kind: 'auto', visible: true, legend: true, source: { type: 'dataset', slug: d.slug }, style: { color: QUAL[s.layers.length % QUAL.length], radius: 4.5, width: 2.2, opacity: 0.55 }, label: { on: false, field: '', size: 10.5, bold: true }, classify: null }); return s; });
    setAddOpen(false);
  };
  const updLayer = (id, fn) => setSpec((s) => { const l = s.layers.find((x) => x.id === id); if (l) fn(l); return s; });
  const rmLayer = (id) => { setSpec((s) => { s.layers = s.layers.filter((x) => x.id !== id); return s; }); setLayerData((d) => { const n = { ...d }; delete n[id]; return n; }); };
  const moveLayer = (id, dir) => setSpec((s) => { const i = s.layers.findIndex((x) => x.id === id); const j = i + dir; if (i < 0 || j < 0 || j >= s.layers.length) return s; [s.layers[i], s.layers[j]] = [s.layers[j], s.layers[i]]; return s; });
  // إعادةُ المحاولة = معرّفٌ جديد للطبقة ⇒ يتغيّر مفتاحُ البيانات فيُعاد الجلب
  const retry = (id) => setSpec((s) => { const l = s.layers.find((x) => x.id === id); if (l) l.id = newId(); return s; });
  const classify = (ly, field) => updLayer(ly.id, (l) => {
    if (!field) { l.classify = null; return; }
    const vals = distinctValues(layerData[ly.id] || { features: [] }, field, 10);
    l.classify = { field, classes: vals.map((v, i) => ({ value: v, label: v, color: QUAL[i % QUAL.length] })) };
  });

  const searchArea = async () => {
    if (!areaQ.trim()) return;
    try { setAreaRes(await geocode(areaQ.trim(), spec.lang)); } catch { flash('تعذّر البحث'); }
  };
  const pickArea = (r) => {
    setAreaRes(null);
    fitPending.current = true;
    setLayerData({});
    setSpec((s) => { s.aoi.pn = null; s.aoi.query = r.name; s.aoi.name = r.short; s.aoi.geojson = r.geojson; s.aoi.bbox = r.bbox; return s; });
  };
  const clearArea = () => { setLayerData({}); setSpec((s) => { s.aoi.pn = null; s.aoi.query = ''; s.aoi.geojson = null; s.aoi.bbox = null; s.aoi.name = ''; return s; }); };

  if (!spec) {
    return (
      <div className="sms sms-loading">
        <div className="sms-plan">
          <span className="sms-orb" />
          <b>الكارتوغرافيُّ يخطّط خريطتك…</b>
          <small>{prompt ? `«${prompt.slice(0, 90)}${prompt.length > 90 ? '…' : ''}»` : 'تحضير الاستوديو'}</small>
          <ol><li>فهمُ الطلب والمنطقة</li><li>اختيارُ الطبقات والترميز</li><li>تجهيزُ الورقة والعناصر</li></ol>
        </div>
      </div>
    );
  }

  const [W, H] = paperMM(spec.paper);
  const loading = spec.layers.filter((l) => status[l.id]?.state === 'loading').length;
  const T = (ar, en) => (spec.lang === 'ar' ? ar : en);

  return (
    <div className="sms" dir="rtl">
      {/* ─── الشريط العلويّ ─── */}
      <header className="sms-top">
        <button className="sms-back" onClick={onClose} title="رجوع إلى المحرّك">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
        </button>
        <div className="sms-id">
          <span className="sms-badge">خريطةٌ ثابتة</span>
          <input className="sms-title-in" value={spec.title.text} onChange={(e) => up('title.text', e.target.value)} aria-label="عنوان الخريطة" />
        </div>
        <div className="sms-meta">
          <span className="sms-pill" dir="ltr">{spec.paper.size} · {spec.paper.orientation === 'landscape' ? T('أفقي', 'Landscape') : T('عمودي', 'Portrait')} · {W}×{H} mm</span>
          <span className="sms-pill" dir="ltr" title="المقياس عند مركز الخريطة">1 : {groupNum(spec.view.scaleLock || roundRF(scaleNow || 1))}</span>
          {loading > 0 && <span className="sms-pill busy"><i /> يجلب {loading} طبقة…</span>}
        </div>
        <div className="sms-exp">
          <button className="sms-btn primary" disabled={!!exp || phase !== 'ready'} onClick={() => setExpOpen((v) => !v)}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>
            {exp ? exp.step : 'تصدير'}
          </button>
          {expOpen && (
            <div className="sms-menu">
              <div className="sms-menu-h">الدقّة</div>
              <div className="sms-seg">{[150, 200, 300, 400].map((d) => <button key={d} className={spec.paper.dpi === d ? 'on' : ''} onClick={() => up('paper.dpi', d)}>{d}<small>dpi</small></button>)}</div>
              <small className="sms-menu-n" dir="ltr">{Math.round(W / 25.4 * spec.paper.dpi)} × {Math.round(H / 25.4 * spec.paper.dpi)} px</small>
              <button onClick={() => doExport('pdf')}><b>PDF</b><span>للطباعة بالمقاس الحقيقيّ</span></button>
              <button onClick={() => doExport('png')}><b>PNG</b><span>بلا فقد · يحمل الـ DPI</span></button>
              <button onClick={() => doExport('jpg')}><b>JPG</b><span>حجمٌ أصغر للمشاركة</span></button>
            </div>
          )}
        </div>
      </header>

      <div className="sms-body">
        {/* ─── لوحة التحكّم ─── */}
        <aside className="sms-side">
          <nav className="sms-tabs">{TABS.map(([id, l]) => <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{l}</button>)}</nav>
          <div className="sms-pane">
            {tab === 'paper' && (<>
              <Sec t="سلسلة الورق">
                <Seg v={spec.paper.series} opts={[['A', 'A — ISO'], ['B', 'B — ISO']]} on={(v) => setSpec((s) => { s.paper.series = v; s.paper.size = v + s.paper.size.slice(1); return s; })} />
              </Sec>
              <Sec t="المقاس">
                <div className="sms-sizes">
                  {Object.entries(PAPER[spec.paper.series]).map(([k, [w, h]]) => (
                    <button key={k} className={spec.paper.size === k ? 'on' : ''} onClick={() => up('paper.size', k)}>
                      <i style={{ aspectRatio: spec.paper.orientation === 'landscape' ? `${h}/${w}` : `${w}/${h}` }} />
                      <b>{k}</b><small dir="ltr">{w}×{h}</small>
                    </button>
                  ))}
                </div>
              </Sec>
              <Sec t="الاتّجاه">
                <Seg v={spec.paper.orientation} opts={[['landscape', 'أفقي'], ['portrait', 'عمودي']]} on={(v) => up('paper.orientation', v)} />
              </Sec>
              <Sec t="تخطيط الصفحة">
                <Seg v={spec.layout.panel} opts={[['auto', 'تلقائي'], ['side', 'لوحةٌ جانبيّة'], ['bottom', 'شريطٌ سفليّ']]} on={(v) => up('layout.panel', v)} />
                {L.side && <Seg v={spec.layout.panelSide} opts={[['auto', 'حسب اللغة'], ['right', 'يمين'], ['left', 'يسار']]} on={(v) => up('layout.panelSide', v)} />}
              </Sec>
              <Sec t="الإطار والهوامش">
                <Seg v={spec.style.frame} opts={[['double', 'مزدوج'], ['single', 'مفرد'], ['none', 'بلا']]} on={(v) => up('style.frame', v)} />
                <Range label="الهامش" unit="mm" min={4} max={40} v={spec.paper.margin ?? Math.round(L.m)} on={(v) => up('paper.margin', v)} />
              </Sec>
            </>)}

            {tab === 'map' && (<>
              <Sec t="منطقة الدراسة">
                <div className="sms-search">
                  <input value={areaQ} onChange={(e) => setAreaQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && searchArea()} placeholder="مدينة، محافظة، بلدة…" />
                  <button onClick={searchArea}>بحث</button>
                </div>
                {areaRes && <div className="sms-results">{areaRes.length ? areaRes.map((r, i) => <button key={i} onClick={() => pickArea(r)}><b>{r.short}</b><small>{r.name}</small>{r.geojson && <em>حدود</em>}</button>) : <small>لا نتائج</small>}</div>}
                {spec.aoi.name && <div className="sms-aoi"><span>{spec.aoi.name}</span><button onClick={clearArea}>إزالة</button></div>}
                {spec.aoi.geojson && (<>
                  <Toggle label="إبراز الحدود" v={spec.aoi.outline} on={(v) => up('aoi.outline', v)} />
                  <Toggle label="تعتيمُ ما خارج المنطقة" v={spec.aoi.mask} on={(v) => up('aoi.mask', v)} />
                  {spec.aoi.mask && <div className="sms-row"><Color v={spec.aoi.maskColor} on={(v) => up('aoi.maskColor', v)} /><Range label="الشفافيّة" min={0.1} max={1} step={0.05} v={spec.aoi.maskOpacity} on={(v) => up('aoi.maskOpacity', v)} /></div>}
                  {spec.aoi.outline && <div className="sms-row"><Color v={spec.aoi.color} on={(v) => up('aoi.color', v)} /><Range label="السماكة" min={0.5} max={6} step={0.25} v={spec.aoi.width} on={(v) => up('aoi.width', v)} /></div>}
                </>)}
                <button className="sms-btn ghost wide" onClick={fitArea}>ملاءمةُ العرض لمنطقة الدراسة</button>
              </Sec>
              <Sec t="المحتوى الأساسيّ">
                <div className="sms-bases">
                  {BASEMAPS.map((b) => (
                    <button key={b.id} className={spec.basemap.kind === b.id ? 'on' : ''} onClick={() => up('basemap.kind', b.id)}>
                      <i style={{ background: b.id === 'plain' ? spec.basemap.color : b.sw }} /><span>{b.ar}</span>
                    </button>
                  ))}
                </div>
                {spec.basemap.kind === 'plain' && (
                  <div className="sms-swatches">
                    {['#ffffff', '#f8f5ee', '#eef2f6', '#111827', '#0b0d10', '#1e293b', '#fef3c7', '#ecfdf5'].map((c) => <button key={c} style={{ background: c }} className={spec.basemap.color === c ? 'on' : ''} onClick={() => up('basemap.color', c)} />)}
                    <Color v={spec.basemap.color} on={(v) => up('basemap.color', v)} />
                  </div>
                )}
                {spec.basemap.kind !== 'plain' && spec.basemap.kind !== 'satellite' && <Toggle label="أسماءُ المعالم من الخريطة الأساسيّة" v={spec.basemap.labels} on={(v) => up('basemap.labels', v)} />}
                {(spec.basemap.kind === 'vector' || spec.basemap.kind === 'light') && <Toggle label="أيقوناتُ الأماكن (POI)" v={spec.basemap.poi} on={(v) => up('basemap.poi', v)} />}
                {spec.basemap.kind !== 'plain' && spec.basemap.kind !== 'satellite' && spec.basemap.labels && <Range label="حجمُ الأسماء" min={0.6} max={1.8} step={0.05} v={spec.basemap.labelScale} on={(v) => up('basemap.labelScale', v)} />}
                {(spec.basemap.kind === 'satellite' || spec.basemap.kind === 'hybrid') && <Range label="تشبّع الألوان" min={-1} max={0.5} step={0.05} v={spec.basemap.satSaturation} on={(v) => up('basemap.satSaturation', v)} />}
              </Sec>
              <Sec t="المقياس والاتّجاه">
                <select className="sms-sel" value={spec.view.scaleLock || ''} onChange={(e) => up('view.scaleLock', e.target.value ? +e.target.value : null)}>
                  <option value="">حرّ — حسب التكبير ({`1:${groupNum(roundRF(scaleNow || 1))}`})</option>
                  {STD_SCALES.map((n) => <option key={n} value={n}>{`مقياسٌ قياسيّ 1 : ${groupNum(n)}`}</option>)}
                </select>
                <Range label="دوران الخريطة" unit="°" min={-180} max={180} step={1} v={Math.round(spec.view.bearing || 0)} on={(v) => { up('view.bearing', v); mapRef.current?.setBearing(v); }} />
              </Sec>
            </>)}

            {tab === 'layers' && (<>
              <div className="sms-layers">
                {spec.layers.map((ly, i) => {
                  const st = status[ly.id] || {};
                  const keys = layerData[ly.id] ? propKeys(layerData[ly.id]) : [];
                  return (
                    <div className={`sms-layer ${ly.visible ? '' : 'off'}`} key={ly.id}>
                      <div className="sms-ly-h">
                        <button className="sms-eye" onClick={() => updLayer(ly.id, (l) => { l.visible = !l.visible; })} title="إظهار/إخفاء">{ly.visible ? '◉' : '○'}</button>
                        <input value={ly.name} onChange={(e) => updLayer(ly.id, (l) => { l.name = e.target.value; })} title="الاسم في مفتاح الخريطة" />
                        <span className={`sms-st ${st.state || ''}`} title={st.err || ''}>{st.state === 'loading' ? '…' : st.state === 'ok' ? groupNum(st.n) : st.state === 'error' ? '!' : st.state === 'tiles' ? 'بلاطات' : ''}</span>
                        <button onClick={() => moveLayer(ly.id, -1)} disabled={i === 0} title="أعلى">↑</button>
                        <button onClick={() => moveLayer(ly.id, 1)} disabled={i === spec.layers.length - 1} title="أسفل">↓</button>
                        <button className="danger" onClick={() => rmLayer(ly.id)} title="حذف">×</button>
                      </div>
                      {(st.state === 'error' || st.state === 'tiles') && <div className={`sms-err ${st.state}`}>{st.err} <button onClick={() => retry(ly.id)}>إعادة</button></div>}
                      <div className="sms-ly-b">
                        {!ly.classify && <Color v={ly.style.color} on={(v) => updLayer(ly.id, (l) => { l.style.color = v; })} />}
                        {ly.kind === 'point' && <Range label="الحجم" min={1.5} max={12} step={0.5} v={ly.style.radius || 4} on={(v) => updLayer(ly.id, (l) => { l.style.radius = v; })} />}
                        {ly.kind === 'line' && <Range label="السماكة" min={0.3} max={8} step={0.1} v={ly.style.width || 2} on={(v) => updLayer(ly.id, (l) => { l.style.width = v; })} />}
                        {ly.kind === 'polygon' && <Range label="التعبئة" min={0} max={1} step={0.05} v={ly.style.opacity ?? 0.55} on={(v) => updLayer(ly.id, (l) => { l.style.opacity = v; })} />}
                      </div>
                      <div className="sms-ly-b">
                        <Toggle label="تسمية" v={!!ly.label?.on} on={(v) => updLayer(ly.id, (l) => { l.label = { ...(l.label || {}), on: v, field: l.label?.field || (keys.includes('name') ? 'name' : keys[0] || '') }; })} />
                        {ly.label?.on && keys.length > 0 && <select className="sms-sel sm" value={ly.label.field} onChange={(e) => updLayer(ly.id, (l) => { l.label.field = e.target.value; })}>{keys.slice(0, 60).map((k) => <option key={k} value={k}>{k}</option>)}</select>}
                        {ly.label?.on && <Range label="حجم" min={7} max={20} step={0.5} v={ly.label.size || 10.5} on={(v) => updLayer(ly.id, (l) => { l.label.size = v; })} />}
                      </div>
                      {keys.length > 0 && (
                        <div className="sms-ly-b">
                          <span className="sms-lbl">تصنيفٌ حسب</span>
                          <select className="sms-sel sm" value={ly.classify?.field || ''} onChange={(e) => classify(ly, e.target.value)}>
                            <option value="">— لونٌ واحد —</option>
                            {keys.slice(0, 60).map((k) => <option key={k} value={k}>{k}</option>)}
                          </select>
                        </div>
                      )}
                      {ly.classify?.classes?.length > 0 && (
                        <div className="sms-classes">
                          {ly.classify.classes.map((c, ci) => (
                            <div key={ci}><Color v={c.color} on={(v) => updLayer(ly.id, (l) => { l.classify.classes[ci].color = v; })} /><input value={c.label} onChange={(e) => updLayer(ly.id, (l) => { l.classify.classes[ci].label = e.target.value; })} /></div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                {spec.layers.length === 0 && <div className="sms-empty">لا طبقات بعد — أضِف من الأسفل.</div>}
              </div>
              <button className="sms-btn wide" onClick={() => setAddOpen((v) => !v)}>+ إضافة طبقة</button>
              {addOpen && (
                <div className="sms-add">
                  <div className="sms-add-h">من مكتبة PalNovaa{spec.aoi.pn?.name ? ` — ${spec.aoi.pn.name}` : ''}</div>
                  <div className="sms-presets">
                    {pnCat === null && <span className="sms-muted">…جارِ التحميل</span>}
                    {pnCat && pnCat.length === 0 && <span className="sms-muted">تعذّر جلب المكتبة</span>}
                    {(pnCat || []).map((c) => (
                      <button key={c.slug} onClick={() => addPN(c)} title={`${c.count} معلم`}><i className={`k-${c.kind}`} style={{ '--c': '#E07B39' }} />{c.name}{c.town && <em className="sms-town">البلدة</em>}</button>
                    ))}
                  </div>
                  <button className="sms-add-h sms-add-toggle" onClick={() => setOsmOpen((v) => !v)}>من OpenStreetMap (خارج المكتبة) {osmOpen ? '▴' : '▾'}</button>
                  {osmOpen && <div className="sms-presets">
                    {Object.entries(PRESETS).map(([id, p]) => (
                      <button key={id} onClick={() => addPreset(id)}><i className={`k-${p.kind}`} style={{ '--c': p.style.color }} />{p[spec.lang] || p.ar}</button>
                    ))}
                  </div>}
                  {library.length > 0 && (<>
                    <div className="sms-add-h">من مكتبة بياناتك</div>
                    <div className="sms-presets">{library.filter((d) => d.kind === 'geojson' || d.kind === 'csv').map((d) => <button key={d.slug} onClick={() => addDataset(d)}><i className="k-ds" />{d.name}</button>)}</div>
                  </>)}
                </div>
              )}
            </>)}

            {tab === 'grid' && (<>
              <Sec t="نظام الإحداثيّات">
                <div className="sms-crs">
                  {[['none', 'بلا شبكة', ''], ['wgs84', 'العالميّ', 'WGS 84 · درجات'], ['pal', 'الفلسطينيّ', 'Palestine Grid · م'], ['both', 'كلاهما', 'العالميّ على الإطار']].map(([id, l, s2]) => (
                    <button key={id} className={spec.grid.crs === id ? 'on' : ''} onClick={() => setSpec((s) => { s.grid.crs = id; s.grid.interval = 0; return s; })}><b>{l}</b>{s2 && <small>{s2}</small>}</button>
                  ))}
                </div>
              </Sec>
              {spec.grid.crs !== 'none' && (<>
                <Sec t="النمط">
                  <Seg v={spec.grid.style} opts={[['lines', 'شبكةٌ كاملة'], ['crosses', 'تقاطعات +'], ['ticks', 'على الإطار فقط']]} on={(v) => up('grid.style', v)} />
                </Sec>
                <Sec t="الفاصل">
                  <select className="sms-sel" value={spec.grid.interval ? `${spec.grid.unit}:${spec.grid.interval}` : ''} onChange={(e) => { const [u, v] = e.target.value.split(':'); setSpec((s) => { s.grid.unit = u || s.grid.unit; s.grid.interval = v ? +v : 0; return s; }); }}>
                    <option value="">تلقائيّ (حسب المقياس)</option>
                    {(spec.grid.crs === 'pal' ? [] : [[1 / 120, "30″"], [1 / 60, "1′"], [2 / 60, "2′"], [5 / 60, "5′"], [10 / 60, "10′"], [15 / 60, "15′"], [30 / 60, "30′"], [1, '1°']]).map(([v, l]) => <option key={'d' + v} value={`deg:${v}`}>{`درجات: ${l}`}</option>)}
                    {(spec.grid.crs === 'wgs84' ? [] : [500, 1000, 2000, 5000, 10000, 20000, 50000]).map((v) => <option key={'m' + v} value={`m:${v}`}>{`أمتار: ${groupNum(v)} م`}</option>)}
                  </select>
                </Sec>
                <Sec t="المظهر">
                  <Toggle label="تسمياتُ الإحداثيّات" v={spec.grid.labels} on={(v) => up('grid.labels', v)} />
                  <div className="sms-row"><Color v={spec.grid.color} on={(v) => up('grid.color', v)} />{spec.grid.crs === 'both' && <Color v={spec.grid.color2} on={(v) => up('grid.color2', v)} />}<Range label="حجم الخطّ" unit="pt" min={4.5} max={12} step={0.5} v={spec.grid.labelSize} on={(v) => up('grid.labelSize', v)} /></div>
                  {spec.grid.style === 'lines' && <Range label="شفافيّة الخطوط" min={0.1} max={1} step={0.05} v={spec.grid.opacity} on={(v) => up('grid.opacity', v)} />}
                  {spec.grid.crs !== 'wgs84' && <Toggle label="الفلسطينيّ بالكيلومتر (170 بدل 170000)" v={spec.grid.kmLabels !== false} on={(v) => up('grid.kmLabels', v)} />}
                </Sec>
              </>)}
            </>)}

            {tab === 'text' && (<>
              <Sec t="لغة الخريطة">
                <Seg v={spec.lang} opts={[['ar', 'العربيّة'], ['en', 'English']]} on={(v) => setSpec((s) => { s.lang = v; if (v === 'en' && FONTS.find((x) => x.id === s.title.font)?.ar) { s.title.font = 'Montserrat'; s.style.bodyFont = 'Inter'; } if (v === 'ar' && !FONTS.find((x) => x.id === s.title.font)?.ar) { s.title.font = 'Cairo'; s.style.bodyFont = 'Cairo'; } return s; })} />
              </Sec>
              <Sec t="العنوان">
                <textarea className="sms-ta" rows={2} value={spec.title.text} onChange={(e) => up('title.text', e.target.value)} placeholder="عنوان الخريطة" />
                <input className="sms-in" value={spec.title.subtitle} onChange={(e) => up('title.subtitle', e.target.value)} placeholder="عنوانٌ فرعيّ (اختياريّ)" />
                <FontSel v={spec.title.font} lang={spec.lang} on={(v) => up('title.font', v)} />
                <div className="sms-row">
                  <Range label="الحجم" unit="pt" min={12} max={140} step={1} v={Math.round(spec.title.size || 24 * L.k)} on={(v) => up('title.size', v)} />
                  <Color v={spec.title.color} on={(v) => up('title.color', v)} />
                </div>
                <Seg v={String(spec.title.weight)} opts={[['500', 'عاديّ'], ['700', 'عريض'], ['800', 'أعرض']]} on={(v) => up('title.weight', +v)} />
                {!L.side && <Seg v={spec.title.align} opts={[['right', 'يمين'], ['center', 'وسط'], ['left', 'يسار']]} on={(v) => up('title.align', v)} />}
              </Sec>
              <Sec t="خطّ النصوص">
                <FontSel v={spec.style.bodyFont} lang={spec.lang} on={(v) => up('style.bodyFont', v)} />
              </Sec>
              <Sec t="المصادر والبيانات الوصفيّة">
                <input className="sms-in" value={spec.texts.author} onChange={(e) => up('texts.author', e.target.value)} placeholder="إعداد (اسمك أو جهتك)" />
                <input className="sms-in" value={spec.texts.source} onChange={(e) => up('texts.source', e.target.value)} placeholder="المصادر (تُملأ تلقائيّاً إن تُركت)" />
                <input className="sms-in" type="date" value={spec.texts.date} onChange={(e) => up('texts.date', e.target.value)} />
                <textarea className="sms-ta" rows={2} value={spec.texts.notes} onChange={(e) => up('texts.notes', e.target.value)} placeholder="ملاحظات (اختياريّ)" />
              </Sec>
            </>)}

            {tab === 'items' && (<>
              <Sec t="مفتاح الخريطة">
                <Toggle label="إظهار المفتاح" v={spec.furniture.legend.on} on={(v) => up('furniture.legend.on', v)} />
                {spec.furniture.legend.on && (<>
                  <input className="sms-in" value={spec.furniture.legend.title} onChange={(e) => up('furniture.legend.title', e.target.value)} placeholder={T('مفتاح الخريطة', 'Legend')} />
                  <Range label="حجم الخطّ" unit="pt" min={6} max={16} step={0.5} v={spec.furniture.legend.size} on={(v) => up('furniture.legend.size', v)} />
                  <small className="sms-hint">{legendItems(spec).filter((x) => !x.header).length} عنصراً — الأسماءُ تُعدَّل من «الطبقات».</small>
                </>)}
              </Sec>
              <Sec t="سهم الشمال">
                <Toggle label="إظهار السهم" v={spec.furniture.north.on} on={(v) => up('furniture.north.on', v)} />
                {spec.furniture.north.on && (<>
                  <div className="sms-norths">{NORTH_STYLES.map((n) => <button key={n} className={spec.furniture.north.style === n ? 'on' : ''} onClick={() => up('furniture.north.style', n)}><NorthIcon s={n} /></button>)}</div>
                  <Seg v={spec.furniture.north.label} opts={[['N', 'N'], ['ش', 'ش'], ['', 'بلا حرف']]} on={(v) => up('furniture.north.label', v)} />
                </>)}
              </Sec>
              <Sec t="مقياس الرسم">
                <Toggle label="المقياسُ الخطّيّ" v={spec.furniture.scalebar.on} on={(v) => up('furniture.scalebar.on', v)} />
                {spec.furniture.scalebar.on && <Seg v={spec.furniture.scalebar.style} opts={[['alternating', 'متناوب'], ['double', 'مزدوج'], ['ticks', 'خطّيّ']]} on={(v) => up('furniture.scalebar.style', v)} />}
                <Toggle label="المقياسُ الكسريّ (1 : N)" v={spec.furniture.rf} on={(v) => up('furniture.rf', v)} />
              </Sec>
              <Sec t="عناصر أخرى">
                <Toggle label="خريطةٌ دالّة (موقع المنطقة)" v={spec.furniture.inset.on} on={(v) => up('furniture.inset.on', v)} />
                <div className="sms-row"><span className="sms-lbl">لونُ التمييز</span><Color v={spec.style.accent} on={(v) => up('style.accent', v)} /><span className="sms-lbl">لونُ النصوص</span><Color v={spec.style.ink} on={(v) => up('style.ink', v)} /></div>
              </Sec>
            </>)}
          </div>
        </aside>

        {/* ─── المعاينة ─── */}
        <main className="sms-stage" ref={stageRef}>
          <div className="sms-sheet" style={{ width: L.W * pxPerMM, height: L.H * pxPerMM }}>
            <div className="sms-mapwrap" style={{ left: L.map.x * pxPerMM, top: L.map.y * pxPerMM, width: L.map.w * pxPerMM, height: L.map.h * pxPerMM }}>
              <div ref={mapBoxRef} className="sms-map" style={{ width: L.map.w * CSS_PX_PER_MM, height: L.map.h * CSS_PX_PER_MM, transform: `scale(${f})` }} />
              <div className="sms-hit" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
                onDoubleClick={(e) => { const map = mapRef.current; if (!map || spec.view.scaleLock) return; const r = e.currentTarget.getBoundingClientRect(); map.zoomTo(map.getZoom() + 1, { around: map.unproject([(e.clientX - r.left) / f, (e.clientY - r.top) / f]), duration: 0 }); }} />
            </div>
            <canvas ref={canvasRef} className="sms-canvas" />
            {phase !== 'ready' && <div className="sms-veil"><span className="sms-orb" />يُجهّز الخريطة…</div>}
          </div>
          <div className="sms-zoom">
            <button onClick={() => !spec.view.scaleLock && mapRef.current?.zoomTo(mapRef.current.getZoom() + 0.5, { duration: 0 })} title="تكبير">+</button>
            <button onClick={() => !spec.view.scaleLock && mapRef.current?.zoomTo(mapRef.current.getZoom() - 0.5, { duration: 0 })} title="تصغير">−</button>
            <button onClick={fitArea} title="ملاءمة">⤢</button>
          </div>
          <div className="sms-tip">اسحب لتحريك الخريطة · العجلة للتكبير · ما تراه هو ما يُطبع</div>
          {review && <ReviewCard r={review} onClose={() => setReview(null)} />}
        </main>
      </div>
      {toast && <div className="sms-toast">{toast}</div>}
    </div>
  );
}

/* ---------- تقريرُ المراجِع الكارتوغرافيّ: ما أُصلح، ومصدرُ كلّ طبقة، وما ليس في المكتبة ---------- */
function ReviewCard({ r, onClose }) {
  const [open, setOpen] = useState(true);
  const fixes = [...(r.issues || []), ...(r.fixes || [])];
  const src = { library: 'مكتبة PalNovaa', user: 'بياناتك', osm: 'OpenStreetMap' };
  return (
    <div className={`sms-review ${open ? 'open' : ''}`}>
      <div className="sms-review-h">
        <button onClick={() => setOpen((v) => !v)}>
          <b>مراجعة الذكاء الاصطناعيّ</b>
          <span>{r.reviewer ? `راجعها ${r.reviewer}` : 'تدقيقٌ آليّ'}{fixes.length ? ` · ${fixes.length} تصحيح` : ' · مطابقةٌ للطلب'}{r.missing?.length ? ` · ${r.missing.length} غير متوفّر` : ''}</span>
        </button>
        <button className="x" onClick={onClose} aria-label="إغلاق">✕</button>
      </div>
      {open && (
        <div className="sms-review-b">
          <div className="row"><small>المنطقة</small><span>{r.town ? `${r.town} — حدودٌ رسميّة من المكتبة` : 'من البحث الجغرافيّ (ليست في المكتبة)'}</span></div>
          <div className="row"><small>الطبقات</small><span>{(r.layers || []).length ? r.layers.map((l, i) => <i key={i} className={`src ${l.source}`}>{l.name} · {src[l.source] || l.source}</i>) : 'حدود المنطقة فقط'}</span></div>
          {r.missing?.length > 0 && <div className="row warn"><small>غير متوفّر في المكتبة</small><span>{r.missing.join('، ')} — لم يُستبدل بمصدرٍ آخر</span></div>}
          {fixes.length > 0 && <ul>{fixes.map((x, i) => <li key={i}>{x}</li>)}</ul>}
        </div>
      )}
    </div>
  );
}

/* ---------- أدوات واجهةٍ صغيرة ---------- */
function Sec({ t, children }) { return <section className="sms-sec"><h4>{t}</h4>{children}</section>; }
function Seg({ v, opts, on }) { return <div className="sms-seg">{opts.map(([k, l]) => <button key={k} className={v === k ? 'on' : ''} onClick={() => on(k)}>{l}</button>)}</div>; }
function Toggle({ label, v, on }) { return <label className="sms-tg"><input type="checkbox" checked={!!v} onChange={(e) => on(e.target.checked)} /><i /><span>{label}</span></label>; }
function Color({ v, on }) { return <label className="sms-color" style={{ background: v }}><input type="color" value={/^#[0-9a-f]{6}$/i.test(v || '') ? v : '#000000'} onChange={(e) => on(e.target.value)} /></label>; }
function Range({ label, v, on, min, max, step = 1, unit = '' }) {
  return (
    <label className="sms-range"><span>{label}</span><input type="range" min={min} max={max} step={step} value={v} onChange={(e) => on(+e.target.value)} /><b dir="ltr">{+(+v).toFixed(step < 1 ? 2 : 0)}{unit}</b></label>
  );
}
function FontSel({ v, lang, on }) {
  return (
    <div className="sms-fonts">
      {FONTS.filter((x) => (lang === 'ar' ? x.ar : true)).map((x) => <button key={x.id} className={v === x.id ? 'on' : ''} style={{ fontFamily: `"${x.id}"` }} onClick={() => on(x.id)}>{lang === 'ar' && x.ar ? 'خريطة' : 'Map'}<small>{x.label}</small></button>)}
    </div>
  );
}
function NorthIcon({ s }) {
  const p = {
    classic: <><path d="M12 2 17 20 12 15.5z" fill="currentColor" /><path d="M12 2 7 20 12 15.5z" fill="none" stroke="currentColor" strokeWidth="1" /></>,
    simple: <path d="M12 2 18 21H6z" fill="currentColor" />,
    compass: <><path d="M12 1 14 12 12 12zM12 23 10 12 12 12zM1 12 12 10 12 12zM23 12 12 14 12 12z" fill="currentColor" /><path d="M12 1 10 12 12 12zM12 23 14 12 12 12zM1 12 12 14 12 12zM23 12 12 10 12 12z" fill="none" stroke="currentColor" strokeWidth=".8" /><circle cx="12" cy="12" r="6" fill="none" stroke="currentColor" strokeWidth=".8" /></>,
    rose: <><path d="M12 1 13.4 12H10.6z" fill="#E07B39" /><path d="M12 23 13.4 12H10.6zM1 12 12 13.4V10.6zM23 12 12 13.4V10.6z" fill="currentColor" /><path d="M4.2 4.2 12.8 11.2 11.2 12.8zM19.8 19.8 11.2 12.8 12.8 11.2zM19.8 4.2 12.8 12.8 11.2 11.2zM4.2 19.8 11.2 11.2 12.8 12.8z" fill="currentColor" opacity=".55" /><circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" strokeWidth=".7" /></>,
  };
  return <svg viewBox="0 0 24 24" width="30" height="30">{p[s]}</svg>;
}
const padBBox = (b, p) => [b[0] - p, b[1] - p, b[2] + p, b[3] + p];
