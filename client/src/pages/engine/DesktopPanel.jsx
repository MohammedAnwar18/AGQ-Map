import React, { useEffect, useMemo, useRef, useState } from 'react';

/* ============================================================================
   لوحةُ سطح المكتب — تظهر فقط داخل تطبيق PalNovaa Engine لويندوز (window.palnovaaDesktop).
   في المتصفّح لا يُعرض منها شيء.
     • معالجةٌ محلّيّة: ملفّاتٌ ضخمة من القرص تُقرأ وتُعالج بـDuckDB/GDAL على جهاز المستخدم
       (إسقاط، ترشيح، تبسيط، اختيار حقول) ثمّ تُضاف للمشروع أو تُصدَّر ملفّاً.
     • مشاريعي على الجهاز: حفظُ التطبيق الحاليّ، تشغيلُ المحفوظ، وتجهيزُه للعمل دون اتّصال.
   الجسرُ لا يقبل مسارات ولا SQL — الملفّاتُ تُختار وتُحفظ بحوارات ويندوز نفسِها.
   ============================================================================ */

export const DESKTOP = typeof window !== 'undefined' && window.palnovaaDesktop && window.palnovaaDesktop.isDesktop ? window.palnovaaDesktop : null;

const OPS = [
  ['=', 'يساوي'], ['!=', 'لا يساوي'], ['>', 'أكبر من'], ['<', 'أصغر من'], ['>=', 'أكبر أو يساوي'], ['<=', 'أصغر أو يساوي'],
  ['contains', 'يحتوي'], ['starts', 'يبدأ بـ'], ['in', 'أحد القيم (بفواصل)'], ['notnull', 'له قيمة'], ['null', 'فارغ'],
];
const SIMPLIFY = [[0, 'بلا تبسيط'], [0.00001, 'خفيف (~1م)'], [0.0001, 'متوسّط (~10م)'], [0.001, 'قويّ (~100م)']];
const FORMATS = [['gpkg', 'GeoPackage'], ['geojson', 'GeoJSON'], ['shp', 'Shapefile'], ['fgb', 'FlatGeobuf'], ['parquet', 'GeoParquet'], ['csv', 'CSV (WKT)'], ['kml', 'KML']];
const fmtBytes = (n) => (n == null ? '—' : n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' GB' : n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
// نوعُ الهندسة كما يسمّيه GDAL ← بالعربيّة؛ المجهولُ يُخفى
const geomAr = (t) => { const s = String(t || '').toLowerCase(); return s.includes('polygon') ? 'مضلّعات' : s.includes('line') ? 'خطوط' : s.includes('point') ? 'نقاط' : ''; };
const fmtN = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));
const fmtMs = (ms) => (ms >= 1000 ? (ms / 1000).toFixed(1) + ' ث' : ms + ' مل.ث');
const fmtDate = (t) => { try { return new Intl.DateTimeFormat('ar-u-nu-latn', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(t)); } catch { return ''; } };
const XIcon = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>;
const PCIcon = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></svg>;

export default function DesktopPanel({ open, initialTab = 'local', onClose, project, onAddLayer, toast }) {
  const [tab, setTab] = useState(initialTab);
  const [sys, setSys] = useState(null);
  useEffect(() => { if (open) setTab(initialTab); }, [open, initialTab]);
  useEffect(() => { if (open && DESKTOP) DESKTOP.app.info().then(setSys).catch(() => {}); }, [open]);
  if (!open || !DESKTOP) return null;
  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal dk" role="dialog" aria-modal="true" aria-label="سطح المكتب">
        <div className="modal-head">
          <div className="s-ic dk-ic">{PCIcon}</div>
          <div>
            <b>PalNovaa Engine لسطح المكتب</b>
            <small>{sys ? `قدرةُ جهازك: ${sys.cores} نواة · ${sys.memoryGB}GB ذاكرة · النسخة ${sys.version}` : 'قدرةُ جهازك في خدمة المحرّك'}</small>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="إغلاق">{XIcon}</button>
        </div>
        <div className="dk-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'local'} className={tab === 'local' ? 'on' : ''} onClick={() => setTab('local')}>معالجةٌ محلّيّة</button>
          <button role="tab" aria-selected={tab === 'projects'} className={tab === 'projects' ? 'on' : ''} onClick={() => setTab('projects')}>مشاريعي على الجهاز</button>
        </div>
        {tab === 'local' ? <LocalTab onAddLayer={onAddLayer} toast={toast} /> : <ProjectsTab project={project} toast={toast} />}
      </div>
    </div>
  );
}

/* ───────────────────────────── المعالجةُ المحلّيّة ───────────────────────────── */
function LocalTab({ onAddLayer, toast }) {
  const [file, setFile] = useState(null);         // نتيجةُ local.pick
  const [layer, setLayer] = useState('');
  const [srcCrs, setSrcCrs] = useState('');
  const [fields, setFields] = useState([]);
  const [filters, setFilters] = useState([]);
  const [simplify, setSimplify] = useState(0);
  const [format, setFormat] = useState('gpkg');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [sample, setSample] = useState(null);
  const [result, setResult] = useState(null);
  const [showFields, setShowFields] = useState(false);

  const L = useMemo(() => (file?.layers || []).find((x) => x.name === layer) || file?.layers?.[0], [file, layer]);
  useEffect(() => {
    if (!L) return;
    setSrcCrs(L.crs && L.crs !== 'custom' ? L.crs : (L.crs === 'custom' ? 'custom' : ''));
    setFields((L.fields || []).map((f) => f.name));
    setFilters([]); setSample(null); setResult(null);
  }, [L]);

  const opts = () => ({
    layer: L?.name, srcCrs: srcCrs || undefined, fields, simplify: Number(simplify) || 0,
    filters: filters.filter((f) => f.field && (f.op === 'null' || f.op === 'notnull' || String(f.value).trim() !== '')),
  });
  const run = async (label, fn) => {
    setBusy(label); setErr(''); setResult(null);
    try { return await fn(); } catch (e) { setErr(String(e?.message || e)); return null; } finally { setBusy(''); }
  };
  const pick = (folder) => run('جارٍ قراءة الملفّ…', async () => {
    const r = await DESKTOP.local.pick({ folder });
    if (r?.canceled) return;
    if (!r?.ok) throw new Error(r?.reason || 'تعذّرت قراءة الملفّ');
    setFile(r); setLayer(r.layers?.[0]?.name || '');
  });
  const preview = () => run('جارٍ المعاينة…', async () => {
    const r = await DESKTOP.local.sample(file.id, opts());
    if (!r?.ok) throw new Error(r?.reason || 'تعذّرت المعاينة');
    setSample(r);
  });
  const addToProject = () => run('جارٍ المعالجة على جهازك…', async () => {
    const r = await DESKTOP.local.toGeoJSON(file.id, opts());
    if (!r?.ok) throw new Error(r?.reason || 'تعذّرت المعالجة');
    setBusy('جارٍ إضافة الطبقة إلى المشروع…');
    await onAddLayer(r.name || L.name, r.content);
    setResult({ kind: 'added', text: `أُضيفت «${r.name || L.name}» — ${fmtN(r.count)} عنصر (${fmtBytes(r.bytes)}) عولجت محلّيّاً في ${fmtMs(r.ms)}` });
    toast?.(`أُضيفت ${fmtN(r.count)} عنصر إلى المشروع`);
  });
  const doExport = () => run('جارٍ التصدير…', async () => {
    const base = (file.name || 'layer').replace(/\.[^.]+$/, '') + (L && file.layers.length > 1 ? '-' + L.name : '');
    const r = await DESKTOP.local.export(file.id, { ...opts(), format, suggestedName: base });
    if (r?.canceled) return;
    if (!r?.ok) throw new Error(r?.reason || 'تعذّر التصدير');
    setResult({ kind: 'exported', text: `حُفظ «${r.fileName}» — ${fmtN(r.count)} عنصر، ${fmtBytes(r.bytes)}، في ${fmtMs(r.ms)}`, token: r.revealToken });
  });

  const needsCrs = L && !L.crs;
  return (
    <div className="modal-body dk-body">
      {!file ? (
        <div className="dk-empty">
          <p>افتح ملفّاً من جهازك مهما كان حجمه — يُقرأ ويُعالَج هنا على معالجك، دون رفع الملفّ الخام.</p>
          <div className="dk-row">
            <button className="btn accent" onClick={() => pick(false)} disabled={!!busy}>اختر ملفّاً</button>
            <button className="btn" onClick={() => pick(true)} disabled={!!busy}>مجلّد File Geodatabase</button>
          </div>
          <small>Shapefile (‎.shp أو ‎.zip) · GeoPackage · File Geodatabase · GeoJSON · KML/KMZ · FlatGeobuf · GML · GPX · DXF · CSV · Parquet</small>
        </div>
      ) : (
        <>
          <div className="dk-file">
            <div><b>{file.name}</b><small><bdi>{fmtBytes(file.size)}</bdi> · قُرئ في {fmtMs(file.ms)} · {file.layers.length} طبقة</small></div>
            <button className="btn" onClick={() => { setFile(null); setSample(null); setResult(null); }} disabled={!!busy}>ملفٌّ آخر</button>
          </div>

          <div className="dk-grid">
            {file.layers.length > 1 && (
              <label className="dk-f"><span>الطبقة</span>
                <select value={L?.name || ''} onChange={(e) => setLayer(e.target.value)}>
                  {file.layers.map((x) => <option key={x.name} value={x.name}>{x.name} ({fmtN(x.count)})</option>)}
                </select>
              </label>
            )}
            <div className="dk-f"><span>العناصر</span><b className="dk-v">{fmtN(L?.count)}{geomAr(L?.geomType) ? ` · ${geomAr(L.geomType)}` : ''}</b></div>
            <label className="dk-f"><span>نظامُ إحداثيّات المصدر {needsCrs && <em>غير معروف — حدّده</em>}</span>
              <input dir="ltr" value={srcCrs === 'custom' ? 'مخصّص (من الملفّ)' : srcCrs} disabled={srcCrs === 'custom'} placeholder="EPSG:2039 أو EPSG:28191"
                onChange={(e) => setSrcCrs(e.target.value.trim())} />
            </label>
            <label className="dk-f"><span>التبسيط</span>
              <select value={simplify} onChange={(e) => setSimplify(e.target.value)}>
                {SIMPLIFY.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </label>
          </div>
          <small className="dk-hint">الناتجُ يُسقَط دائماً إلى WGS84 (EPSG:4326) — ما تحتاجه الخرائط على الويب.</small>

          <div className="dk-sec">
            <div className="dk-sec-h"><b>الترشيح</b><button className="dk-link" onClick={() => setFilters((a) => [...a, { field: L?.fields?.[0]?.name || '', op: '=', value: '' }])} disabled={!L?.fields?.length}>+ شرط</button></div>
            {filters.length === 0 && <small className="dk-hint">كلُّ العناصر. أضف شرطاً لتأخذ جزءاً — مثل مجتمعٍ واحد أو نوعٍ محدّد.</small>}
            {filters.map((f, i) => (
              <div className="dk-filter" key={i}>
                <select value={f.field} onChange={(e) => setFilters((a) => a.map((x, j) => (j === i ? { ...x, field: e.target.value } : x)))}>
                  {(L?.fields || []).map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
                </select>
                <select value={f.op} onChange={(e) => setFilters((a) => a.map((x, j) => (j === i ? { ...x, op: e.target.value } : x)))}>
                  {OPS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
                {f.op !== 'null' && f.op !== 'notnull'
                  ? <input value={f.value} placeholder="القيمة" onChange={(e) => setFilters((a) => a.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                  : <span />}
                <button className="icon-btn" aria-label="حذف الشرط" onClick={() => setFilters((a) => a.filter((_, j) => j !== i))}>{XIcon}</button>
              </div>
            ))}
          </div>

          <div className="dk-sec">
            <div className="dk-sec-h"><b>الحقول</b><span className="dk-muted">{fields.length} من {L?.fields?.length || 0}</span>
              <button className="dk-link" onClick={() => setShowFields((s) => !s)}>{showFields ? 'إخفاء' : 'اختيار'}</button></div>
            {showFields && (
              <div className="dk-fields">
                {(L?.fields || []).map((x) => (
                  <label key={x.name}><input type="checkbox" checked={fields.includes(x.name)}
                    onChange={(e) => setFields((a) => (e.target.checked ? [...a, x.name] : a.filter((n) => n !== x.name)))} />
                    <span dir="auto">{x.name}</span><small>{x.type}</small></label>
                ))}
              </div>
            )}
          </div>

          {sample && (
            <div className="dk-sample">
              <div className="dk-sec-h"><b>معاينة</b><span className="dk-muted">{fmtN(sample.total)} عنصراً يطابق — أوّل {sample.rows.length}</span></div>
              <div className="dk-table-wrap">
                <table className="dk-table">
                  <thead><tr>{Object.keys(sample.rows[0] || {}).map((k) => <th key={k}>{k}</th>)}</tr></thead>
                  <tbody>{sample.rows.map((r, i) => <tr key={i}>{Object.values(r).map((v, j) => <td key={j} dir="auto">{v == null ? '—' : String(v)}</td>)}</tr>)}</tbody>
                </table>
              </div>
            </div>
          )}

          {err && <div className="dk-err" role="alert">{err}</div>}
          {result && (
            <div className="dk-ok" role="status">{result.text}
              {result.token && <button className="dk-link" onClick={() => DESKTOP.local.reveal(result.token)}>إظهار في المجلّد</button>}
            </div>
          )}
        </>
      )}
      {file && (
        <div className="dk-actions">
          <span className="dk-busy">{busy && <><i />{busy}</>}</span>
          <button className="btn" onClick={preview} disabled={!!busy || needsCrs && !srcCrs}>معاينة</button>
          <span className="dk-split">
            <select value={format} onChange={(e) => setFormat(e.target.value)} disabled={!!busy} aria-label="صيغة التصدير">
              {FORMATS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
            <button className="btn" onClick={doExport} disabled={!!busy || needsCrs && !srcCrs}>تصدير ملفّ</button>
          </span>
          <button className="btn accent" onClick={addToProject} disabled={!!busy || needsCrs && !srcCrs}>أضف إلى المشروع</button>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────────── المشاريعُ على الجهاز ───────────────────────────── */
function ProjectsTab({ project, toast }) {
  const [list, setList] = useState(null);
  const [prep, setPrep] = useState({});             // id → { stage, done, total }
  const [stats, setStats] = useState(null);
  const [err, setErr] = useState('');
  const alive = useRef(true);

  const load = () => {
    DESKTOP.projects.list().then((r) => { if (alive.current) setList(r?.projects || []); });
    DESKTOP.offline.stats().then((r) => { if (alive.current) setStats(r); });
  };
  useEffect(() => {
    alive.current = true; load();
    const off = DESKTOP.projects.onPrepareProgress((p) => setPrep((s) => ({ ...s, [p.id]: p })));
    return () => { alive.current = false; off?.(); };
  }, []);

  const saveCurrent = async () => {
    setErr('');
    const r = await DESKTOP.projects.save({ slug: project?.slug, title: project?.title, html: project?.html });
    if (!r?.ok) { setErr(r?.reason || 'تعذّر الحفظ'); return; }
    toast?.(r.project.updated ? 'حُدّثت النسخةُ على جهازك' : 'حُفظ التطبيقُ على جهازك');
    load();
  };
  const prepare = async (p) => {
    setErr('');
    setPrep((s) => ({ ...s, [p.id]: { stage: 'load', done: 0, total: 0 } }));
    const r = await DESKTOP.projects.prepareOffline(p.id);
    setPrep((s) => { const n = { ...s }; delete n[p.id]; return n; });
    if (r?.canceled) return;
    if (!r?.ok) { setErr(r?.reason || 'تعذّر التجهيز'); return; }
    toast?.(`«${p.title}» جاهزٌ للعمل دون اتّصال (${fmtN(r.tiles)} بلاطة خريطة)`);
    load();
  };
  const remove = async (p) => {
    if (!window.confirm(`حذف «${p.title}» من جهازك؟ (لا يمسّ نسخته على palnovaa.com)`)) return;
    await DESKTOP.projects.remove(p.id); load();
  };
  const canSave = !!(project && /<html[\s>]/i.test(project.html || ''));

  return (
    <div className="modal-body dk-body">
      <div className="dk-file">
        <div><b>{project?.title || 'المشروع الحاليّ'}</b><small>{canSave ? 'احفظه على جهازك ليعمل حتى دون إنترنت' : 'ابنِ تطبيقاً أوّلاً ثمّ احفظه هنا'}</small></div>
        <button className="btn accent" onClick={saveCurrent} disabled={!canSave}>حفظ على الجهاز</button>
      </div>
      {err && <div className="dk-err" role="alert">{err}</div>}

      <div className="dk-sec-h"><b>المحفوظ على هذا الجهاز</b>
        <button className="dk-link" onClick={() => DESKTOP.projects.reveal()}>فتح المجلّد</button></div>
      {list === null && <small className="dk-hint">…جارٍ التحميل</small>}
      {list && list.length === 0 && <div className="dk-empty sm"><p>لا مشاريع محفوظة بعد.</p></div>}
      <div className="dk-projects">
        {(list || []).map((p) => {
          const pg = prep[p.id];
          return (
            <div className="dk-proj" key={p.id}>
              <div className="dk-proj-main">
                <b dir="auto">{p.title}</b>
                <small>حُفظ {fmtDate(p.savedAt)} · <bdi>{fmtBytes(p.bytes)}</bdi> · {p.offline
                  ? <span className="dk-good">جاهزٌ دون اتّصال</span>
                  : <span className="dk-warn">يحتاج الإنترنت</span>}</small>
                {pg && (
                  <div className="dk-prog">
                    <div className="dk-bar"><i style={{ width: pg.total ? `${Math.round(pg.done / pg.total * 100)}%` : '12%' }} /></div>
                    <small>{pg.stage === 'load' ? 'تحميلُ التطبيق وبياناته…' : pg.total ? `بلاطاتُ الخريطة ${fmtN(pg.done)} / ${fmtN(pg.total)}` : 'حسابُ منطقة الخريطة…'}</small>
                  </div>
                )}
              </div>
              <div className="dk-proj-act">
                <button className="btn accent" onClick={() => DESKTOP.projects.run(p.id)}>تشغيل</button>
                {pg
                  ? <button className="btn" onClick={() => DESKTOP.projects.cancelPrepare(p.id)}>إيقاف</button>
                  : <button className="btn" onClick={() => prepare(p)} title="ينزّل كلَّ ما يلزم التطبيق، وخرائطَ منطقة العرض">{p.offline ? 'تحديث التجهيز' : 'تجهيز دون اتّصال'}</button>}
                <button className="icon-btn" title="المجلّد" onClick={() => DESKTOP.projects.reveal(p.id)}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /></svg>
                </button>
                <button className="icon-btn" title="حذف من الجهاز" onClick={() => remove(p)}>{XIcon}</button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="dk-foot">
        <span>ذاكرةُ العمل دون اتّصال: {stats ? <><bdi>{fmtBytes(stats.bytes)}</bdi> · {fmtN(stats.files)} ملفّ</> : '—'}</span>
        <button className="dk-link" onClick={async () => { const r = await DESKTOP.offline.clear(); if (r?.ok) load(); }}>مسح</button>
      </div>
    </div>
  );
}
