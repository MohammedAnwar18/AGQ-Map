/* ============================================================================
   PalNovaa Data Hub — لوحة ترحيل البيانات الجغرافيّة
   تصفّحُ خادمٍ خارجيّ ← اختيارُ طبقة ← معاينةُ حقولها وعددها ← ترحيلٌ إلى
   PostGIS مع متابعةٍ حيّةٍ للتقدّم. السحبُ ينفّذه العامل على الخادم، فاللوحة
   تضيف المهمّة وتراقبها فقط — لا تنتظرها.
   ============================================================================ */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';

/* خادم البيانات منفصل (Hetzner) لأنّ PostGIS يعيش بجواره. يُضبَط بـVITE_DATA_API،
   وإن غاب عدنا للمسار المحلّيّ فتعمل التطوير والنشر الموحّد كما هما. */
const DATA_API = import.meta.env.VITE_DATA_API || '/api';
const api = axios.create({ baseURL: DATA_API, timeout: 25000 });
api.interceptors.request.use((c) => {
    const t = localStorage.getItem('token');
    if (t) c.headers.Authorization = `Bearer ${t}`;
    return c;
});
import './DataHub.css';

const GEOMOLG = 'https://orthophotos.geomolg.ps/adaptor/rest/services';
const OCHA = 'https://gis.unocha.org/server/rest/services';

const CATEGORIES = ['إداريّ', 'دينيّ', 'تعليميّ', 'صحّيّ', 'نقل', 'بيئة', 'مياه', 'زراعة', 'تخطيط', 'سكّان', 'أخرى'];
const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('en'));
const err = (e) => e?.response?.data?.reason || e?.message || 'خطأٌ غير متوقّع';

export default function DataHub() {
    const [tab, setTab] = useState('import');          // import | catalog
    const [url, setUrl] = useState(GEOMOLG);
    const [node, setNode] = useState(null);            // نتيجة discover
    const [stack, setStack] = useState([]);            // فتات المسار
    const [busy, setBusy] = useState('');
    const [msg, setMsg] = useState(null);              // {kind,text}
    const [filter, setFilter] = useState('');

    const [sel, setSel] = useState(null);              // الطبقة المختارة + وصفها
    const [form, setForm] = useState(null);            // نموذج الترحيل

    const [jobs, setJobs] = useState([]);
    const [layers, setLayers] = useState([]);
    const [edit, setEdit] = useState(null);          // { slug, ...draft }
    const [adv, setAdv] = useState(false);           // «الإعدادات المتقدّمة» مطويّةٌ افتراضاً
    const [areaIx, setAreaIx] = useState(null);      // { indexed, area_layer, areas[], unassigned }
    const [areaBoundary, setAreaBoundary] = useState('');
    /* منتقي الفلتر: حقلٌ ثمّ قيمٌ تُقرأ من الخدمة نفسِها — لا كتابةَ SQL */
    const [fvField, setFvField] = useState('');
    const [fvList, setFvList] = useState(null);     // { values:[{value,count}], method, exact }
    const [fvPick, setFvPick] = useState([]);
    const [fvQ, setFvQ] = useState('');
    const [preCount, setPreCount] = useState(null);   // كم سيُرحَّل بالفلتر الحاليّ
    const [outFields, setOutFields] = useState(null); // null = كلُّ الحقول
    const [gj, setGj] = useState(null);               // نافذةُ رفع GeoJSON
    const [stats, setStats] = useState(null);        // تمايز حقول الطبقة المحرَّرة
    /* قصٌّ بحدودٍ من المكتبة: { layer, list:[{id,name,km2}], picks:[id], q, cut } — null = معطَّل */
    const [clip, setClip] = useState(null);
    const [clipBusy, setClipBusy] = useState(false);
    const poll = useRef(null);

    const toast = (text, kind = 'ok') => { setMsg({ text, kind }); setTimeout(() => setMsg(null), 4500); };

    /* ---------------- التصفّح ---------------- */
    const browse = useCallback(async (target, push = true) => {
        setBusy('browse'); setSel(null); setForm(null);
        try {
            const { data } = await api.get('/data/discover', { params: { url: target }, timeout: 120000 });
            if (!data.ok) throw new Error(data.reason);
            setNode(data);
            setUrl(target);
            setFilter('');
            if (push) setStack((s) => (s[s.length - 1] === target ? s : [...s, target]));
        } catch (e) { toast(err(e), 'err'); }
        setBusy('');
    }, []);

    const goBack = () => {
        const s = [...stack]; s.pop();
        const prev = s[s.length - 1];
        setStack(s);
        setSel(null); setForm(null);
        if (prev) browse(prev, false); else { setNode(null); setUrl(GEOMOLG); }
    };

    /* ---------------- وصفُ طبقة ---------------- */
    const pick = async (layer) => {
        setBusy('describe'); setSel(null); setForm(null);
        setFvField(''); setFvList(null); setFvPick([]); setFvQ('');
        setPreCount(null); setOutFields(null);
        try {
            const { data } = await api.get('/data/describe', { params: { url: node.url, layer: layer.id }, timeout: 120000 });
            if (!data.ok) throw new Error(data.reason);
            const d = data.layer;
            setSel({ ...layer, ...d });
            /* تخمينُ حقل الاسم — الدرس المستفاد: LayerName_Arabic يحمل القيمة
               نفسها لكلّ الصفوف فيُفسد البحث. نستبعد حقول الوصف العامّ ونفضّل
               أسماءَ الكيان (تجمّع/قرية/موقع)، والعربيّة على الإنجليزيّة. */
            const strs = (d.fields || []).filter((f) => /string|text/i.test(f.type || ''));
            const BAN = /^(layer|source|service|dataset|category|class|type|status|created|last_edited|molg|permit)/i;
            const GOOD = /(community|village|town|city|locality|site|place|school|mosque|facility|اسم)/i;
            const score = (f) => {
                if (BAN.test(f.name)) return -10;
                let v = 0;
                if (GOOD.test(f.name)) v += 4;
                if (/name/i.test(f.name)) v += 2;
                if (/_arabic$|_ar$/i.test(f.name)) v += 2;
                if (/_english$|_en$/i.test(f.name)) v -= 1;
                return v;
            };
            const ranked = strs.map((f) => ({ f, v: score(f) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
            const nf = ranked.length ? ranked[0].f : null;
            const svc = String(node.name || '').split('/').pop();
            setClip(null);
            setForm({
                // نُثبّت رابط الخدمة الآن. قراءتُه لاحقاً من node كانت تُرسل رابطاً
                // خاطئاً إن تصفّح المستخدم لمكانٍ آخر قبل الضغط على «رحّل».
                serviceUrl: node.url,
                slug: `${svc}_${layer.id}`.toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 50),
                name_ar: layer.name || d.name, category: '', name_field: nf ? nf.name : '',
                is_boundary: false, where: '', minzoom: 10, license: '', maxFeatures: '',
            });
        } catch (e) { toast(err(e), 'err'); }
        setBusy('');
    };

    /* عدٌّ مسبق: نسأل الخدمةَ كم معلماً يطابق الفلتر قبل أن نبدأ. مؤجَّلٌ
       نصفَ ثانيةٍ حتّى لا نُرسل طلباً مع كلّ نقرةِ اختيار. */
    useEffect(() => {
        if (!sel?.url) { setPreCount(null); return undefined; }
        let dead = false;
        setPreCount(null);
        const clipOn = clip && clip.layer && clip.picks.length;
        const t = setTimeout(async () => {
            try {
                const { data } = await api.get('/data/feature-count', {
                    params: { url: sel.url, where: form?.where || '1=1',
                        ...(clipOn ? { clipLayer: clip.layer, clipIds: clip.picks.join(',') } : {}) },
                    timeout: 120000 });
                if (!dead) setPreCount(data?.ok ? data.count : null);
            } catch { if (!dead) setPreCount(null); }
        }, 500);
        return () => { dead = true; clearTimeout(t); };
    }, [sel?.url, form?.where, clip?.layer, clip?.picks?.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

    /* ───── القصُّ بحدودٍ من المكتبة ───── */
    const polyLayers = layers.filter((l) => /polygon/i.test(l.geometry_type || ''));
    const openClipLayer = async (slug) => {
        if (!slug) { setClip((c) => ({ ...(c || {}), layer: '', list: [], picks: [], q: '' })); return; }
        setClipBusy(true);
        try {
            const { data } = await api.get(`/data/layers/${slug}/names`, { timeout: 60000 });
            if (!data.ok) throw new Error(data.reason);
            setClip((c) => ({ cut: c ? c.cut : true, q: '', layer: slug, layerName: data.layer.name_ar, list: data.features, picks: [] }));
            if (!data.features.length) toast('طبقةُ الحدود بلا معالم', 'err');
        } catch (e) { toast(err(e), 'err'); }
        setClipBusy(false);
    };
    /* الاسمُ والمعرّفُ يتبعان الحدودَ المختارة — طبقةٌ جديدةٌ في المكتبة لا دمجٌ في الأصل */
    const applyClipNaming = (picks, list, layerName) => {
        setForm((f) => {
            if (!f) return f;
            const baseSlug = f._baseSlug || f.slug, baseName = f._baseName || f.name_ar;
            if (!picks.length) return { ...f, slug: baseSlug, name_ar: baseName, _baseSlug: baseSlug, _baseName: baseName };
            const names = list.filter((x) => picks.includes(x.id)).map((x) => x.name);
            const label = names.length <= 3 ? names.join('، ') : `${names.length} مناطق من ${layerName || 'الحدود'}`;
            const tail = picks.length === 1 ? `_in${picks[0]}` : `_in${picks.length}x${Math.min(...picks)}`;
            return { ...f, _baseSlug: baseSlug, _baseName: baseName,
                slug: (baseSlug + tail).slice(0, 60), name_ar: `${baseName} — ${label}` };
        });
    };
    const toggleClipPick = (id) => {
        setClip((c) => {
            const picks = c.picks.includes(id) ? c.picks.filter((x) => x !== id) : [...c.picks, id];
            applyClipNaming(picks, c.list, c.layerName);
            return { ...c, picks };
        });
    };
    const clipOff = () => { if (clip?.picks?.length) applyClipNaming([], [], ''); setClip(null); };

    /* ───── منتقي الفلتر ───── */
    const loadFieldValues = async (fieldName) => {
        setFvField(fieldName); setFvList(null); setFvPick([]); setFvQ('');
        if (!fieldName || !sel?.url) return;
        setBusy('fv');
        try {
            const { data } = await api.get('/data/field-values',
                { params: { url: sel.url, field: fieldName }, timeout: 150000 });
            if (!data.ok) throw new Error(data.reason);
            setFvList(data);
            if (!data.values.length) toast('الحقل بلا قيمٍ قابلةٍ للاختيار', 'err');
        } catch (e) { toast(err(e), 'err'); setFvField(''); }
        setBusy('');
    };

    /* SQL للخدمات الخارجيّة: الاقتباسُ المفرد يُضاعَف، فلا ينكسر «بيت لحم's»
       ولا يُحقَن شيء. والأرقامُ بلا اقتباسٍ وإلّا رفضتها بعضُ الخوادم. */
    const buildWhere = (field, picks) => {
        if (!field || !picks.length) return '';
        const f = (sel?.fields || []).find((x) => x.name === field);
        const isNum = /integer|double|single|smallinteger|oid/i.test(f?.type || '');
        const lit = (v) => (isNum && Number.isFinite(Number(v))
            ? String(Number(v))
            : "'" + String(v).replace(/'/g, "''") + "'");
        return picks.length === 1
            ? `${field}=${lit(picks[0])}`
            : `${field} IN (${picks.map(lit).join(',')})`;
    };
    const togglePick = (v) => {
        const next = fvPick.includes(v) ? fvPick.filter((x) => x !== v) : [...fvPick, v];
        setFvPick(next);
        setForm((p) => ({ ...p, where: buildWhere(fvField, next) }));
    };
    const clearPick = () => { setFvPick([]); setForm((p) => ({ ...p, where: '' })); };

    /* ما سيُرحَّل فعلاً = العدُّ بعد الفلتر، مقصوصاً بالحدّ الأعلى إن وُضِع.
       قبل وصول العدِّ المسبق نعرض عدد الطبقة كلِّها — وهو الصحيح بلا فلتر. */
    const willMigrate = Math.min(
        preCount != null ? preCount : (sel?.count ?? 0),
        form?.maxFeatures && Number(form.maxFeatures) > 0 ? Number(form.maxFeatures) : Infinity,
    );

    /* ---------------- بدء الترحيل ---------------- */
    const migrate = async () => {
        if (!form.slug) return toast('المعرّف (slug) مطلوب', 'err');
        setBusy('migrate');
        try {
            const body = {
                slug: form.slug, serviceUrl: form.serviceUrl, layerId: sel.id,
                name_ar: form.name_ar, category: form.category || null,
                name_field: form.name_field || null, is_boundary: form.is_boundary,
                where: form.where || '1=1', license: form.license || null,
                minzoom: Number(form.minzoom) || 10,
                ...(form.maxFeatures ? { maxFeatures: Number(form.maxFeatures) } : {}),
                ...(outFields && outFields.length ? { outFields } : {}),
                ...(clip && clip.layer && clip.picks.length ? { clip: { layer: clip.layer, ids: clip.picks, cut: clip.cut } } : {}),
            };
            const { data } = await api.post('/data/migrate', body);
            if (!data.ok) throw new Error(data.reason);
            toast(`أُضيفت المهمّة #${data.job.id} — يلتقطها العامل خلال ثوانٍ`);
            setSel(null); setForm(null); setClip(null);
            loadJobs();
        } catch (e) { toast(err(e), 'err'); }
        setBusy('');
    };

    /* ───── رفعُ GeoJSON كطبقة ───── */
    const pickGeojson = async (file) => {
        if (!file) return;
        try {
            const text = await file.text();
            const parsed = JSON.parse(text);
            const feats = Array.isArray(parsed.features) ? parsed.features
                : (parsed.type === 'Feature' ? [parsed] : null);
            if (!feats || !feats.length) throw new Error('لا معالمَ في الملفّ — المتوقّع FeatureCollection');
            /* نقترح الحقولَ وحقلَ الاسم من أوّل معلمٍ له خصائص */
            const sample = feats.find((f) => f && f.properties && Object.keys(f.properties).length) || {};
            const keys = Object.keys(sample.properties || {});
            const guess = keys.find((k) => /(^|_)name|اسم|community|village|town|city/i.test(k)) || '';
            const base = file.name.replace(/\.(geo)?json$/i, '').toLowerCase()
                .replace(/[^a-z0-9_-]/g, '_').slice(0, 40) || 'layer';
            setGj({ file: file.name, geojson: parsed, count: feats.length, keys,
                slug: base, name_ar: file.name.replace(/\.(geo)?json$/i, ''),
                category: '', name_field: guess, is_boundary: false, minzoom: 10, replace: false });
        } catch (e) { toast(e.message || 'ملفٌّ غير صالح', 'err'); }
    };
    const uploadGeojson = async () => {
        if (!gj) return;
        setBusy('gj');
        try {
            const { data } = await api.post('/data/layers/geojson', {
                slug: gj.slug, name_ar: gj.name_ar, category: gj.category || null,
                name_field: gj.name_field || null, is_boundary: gj.is_boundary,
                minzoom: Number(gj.minzoom) || 10, replace: gj.replace,
                filename: gj.file, geojson: gj.geojson,
            }, { timeout: 10 * 60 * 1000 });
            if (!data.ok) throw new Error(data.reason);
            toast(`أُضيفت «${gj.name_ar}» — ${data.inserted.toLocaleString('en')} معلماً`);
            setGj(null); loadLayers(); setTab('catalog');
        } catch (e) { toast(err(e), 'err'); }
        setBusy('');
    };

    /* ---------------- المهامّ والمكتبة ---------------- */
    const loadJobs = useCallback(async () => {
        try { const { data } = await api.get('/data/jobs'); if (data.ok) setJobs(data.jobs); } catch { /* */ }
    }, []);
    const loadLayers = useCallback(async () => {
        try { const { data } = await api.get('/data/layers'); if (data.ok) setLayers(data.layers); } catch { /* */ }
    }, []);

    useEffect(() => { loadJobs(); loadLayers(); }, [loadJobs, loadLayers]);

    // استطلاعٌ حيٌّ ما دامت هناك مهمّةٌ نشطة
    useEffect(() => {
        const active = jobs.some((j) => j.status === 'queued' || j.status === 'running');
        clearInterval(poll.current);
        if (active) poll.current = setInterval(() => { loadJobs(); loadLayers(); }, 2500);
        return () => clearInterval(poll.current);
    }, [jobs, loadJobs, loadLayers]);

    const cancelJob = async (id) => {
        try { await api.post(`/data/jobs/${id}/cancel`); loadJobs(); } catch (e) { toast(err(e), 'err'); }
    };
    /* فتحُ التحرير مع جلب تمايز الحقول — الرقم يكشف الحقل عديم الفائدة فوراً */
    /* فهرسةُ المناطق: تُحسَب مرّةً، ثمّ يصير «قطعُ أراضي محافظةٍ ما»
       مساواةً على فهرسٍ بدل ST_Intersects على مئات الآلاف من المضلّعات. */
    const loadAreas = async (slug) => {
        setAreaIx(null);
        try { const { data } = await api.get(`/data/layers/${slug}/areas`); if (data?.ok) setAreaIx(data); }
        catch { setAreaIx({ indexed: false, areas: [] }); }
    };
    const runIndex = async () => {
        if (!areaBoundary) return;
        setBusy('index');
        try {
            const { data } = await api.post(`/data/layers/${edit.slug}/index-areas`,
                { boundary: areaBoundary }, { timeout: 15 * 60 * 1000 });
            if (data?.ok) {
                setAreaIx({ indexed: true, area_layer: data.area_layer, areas: data.areas,
                    unassigned: data.unassigned, indexed_at: new Date().toISOString() });
                toast(`فُهرِست ${data.matched.toLocaleString('en')} معلماً على ${data.areas.length} منطقة في ${(data.elapsed_ms / 1000).toFixed(1)}ث`);
            } else toast(data?.reason || 'تعذّرت الفهرسة', 'err');
        } catch (e) { toast(e?.response?.data?.reason || 'تعذّرت الفهرسة', 'err'); }
        finally { setBusy(''); }
    };

    const openEdit = async (l) => {
        setAdv(false); setAreaBoundary('');
        loadAreas(l.slug);
        setEdit({ slug: l.slug, name_ar: l.name_ar, category: l.category || '',
            name_field: l.name_field || '', is_boundary: !!l.is_boundary, minzoom: l.minzoom ?? 10,
            fields: l.fields || [] });
        setStats(null);
        try {
            const { data } = await api.get(`/data/layers/${l.slug}/field-stats`, { timeout: 60000 });
            if (data.ok) setStats(data);
        } catch { /* اختياريّ */ }
    };

    const saveEdit = async () => {
        setBusy('edit');
        try {
            const { data } = await api.patch(`/data/layers/${edit.slug}`, {
                name_ar: edit.name_ar, category: edit.category || null,
                name_field: edit.name_field || null, is_boundary: edit.is_boundary,
                minzoom: Number(edit.minzoom) || 10,
            });
            if (!data.ok) throw new Error(data.reason);
            toast(data.renamed ? `حُفظ — وأُعيد اشتقاق الاسم لـ${fmt(data.renamed)} معلماً` : 'حُفظ');
            setEdit(null); setStats(null); loadLayers();
        } catch (e) { toast(err(e), 'err'); }
        setBusy('');
    };

    const delLayer = async (slug) => {
        if (!window.confirm(`حذف الطبقة «${slug}» وكلّ معالمها نهائيّاً؟`)) return;
        try { await api.delete(`/data/layers/${slug}`); toast('حُذفت'); loadLayers(); } catch (e) { toast(err(e), 'err'); }
    };

    /* ---------------- العرض ---------------- */
    const f = filter.trim().toLowerCase();
    const services = (node?.services || []).filter((s) => !f || s.name.toLowerCase().includes(f));
    const folders = (node?.folders || []).filter((s) => !f || s.name.toLowerCase().includes(f));
    const nodeLayers = (node?.layers || []).filter((l) => !f || String(l.name).toLowerCase().includes(f));

    return (
        <div className="dh" dir="rtl">
            <header className="dh-head">
                <div>
                    <h2>مكتبة البيانات الجغرافيّة</h2>
                    <p>رحّل الطبقات من الخوادم الخارجيّة مرّةً واحدة، فتُخدَم بعدها من قاعدتك مباشرةً</p>
                </div>
                <nav className="dh-tabs">
                    <button className={tab === 'import' ? 'on' : ''} onClick={() => setTab('import')}>استيراد</button>
                    <button className={tab === 'catalog' ? 'on' : ''} onClick={() => setTab('catalog')}>
                        المكتبة {layers.length > 0 && <span className="dh-pill">{layers.length}</span>}
                    </button>
                </nav>
            </header>

            {msg && <div className={`dh-msg ${msg.kind}`}>{msg.text}</div>}

            {/* ============ الاستيراد ============ */}
            {tab === 'import' && (<>
                <div className="dh-bar">
                    <input value={url} onChange={(e) => setUrl(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && browse(url.trim())}
                        placeholder="رابط خادم ArcGIS REST…" />
                    <button className="dh-btn primary" disabled={!!busy} onClick={() => browse(url.trim())}>
                        {busy === 'browse' ? <span className="dh-spin" /> : 'تصفّح'}
                    </button>
                    <div className="dh-presets">
                        <button onClick={() => browse(GEOMOLG)}>GeoMOLG</button>
                        <button onClick={() => browse(OCHA)}>OCHA</button>
                    </div>
                </div>

                {node && (
                    <div className="dh-crumbs">
                        {stack.length > 1 && <button className="dh-back" onClick={goBack}>↩ رجوع</button>}
                        <span className="dh-path">{node.kind === 'service' ? node.name : node.url.split('/rest/services')[1] || '/'}</span>
                        {(services.length + folders.length + nodeLayers.length) > 8 && (
                            <input className="dh-filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="تصفية…" />
                        )}
                    </div>
                )}

                <div className="dh-grid">
                    <div className="dh-col">
                        {!node && <div className="dh-empty">اختر خادماً من الأزرار أعلاه أو الصق رابطاً، ثمّ اضغط «تصفّح».</div>}

                        {node?.kind === 'directory' && (<>
                            {folders.map((x) => (
                                <button className="dh-row folder" key={x.url} onClick={() => browse(x.url)}>
                                    <span className="dh-ic">📁</span><b>{x.name}</b>
                                </button>
                            ))}
                            {services.map((x) => (
                                <button className="dh-row" key={x.url} onClick={() => browse(x.url)}>
                                    <span className="dh-ic">🗺</span><b>{x.name}</b><span className="dh-tag">{x.type}</span>
                                </button>
                            ))}
                            {!folders.length && !services.length && <div className="dh-empty">لا نتائج.</div>}
                        </>)}

                        {node?.kind === 'service' && (<>
                            {nodeLayers.map((l) => (
                                <button className={`dh-row ${sel?.id === l.id ? 'on' : ''}`} key={l.id}
                                    disabled={busy === 'describe'} onClick={() => pick(l)}>
                                    <span className="dh-ic">▦</span>
                                    <b>{l.name}</b>
                                    {l.geometryType && <span className="dh-tag">{String(l.geometryType).replace('esriGeometry', '')}</span>}
                                    <span className="dh-id">#{l.id}</span>
                                </button>
                            ))}
                            {!nodeLayers.length && <div className="dh-empty">لا طبقات في هذه الخدمة.</div>}
                        </>)}
                    </div>

                    {/* نموذج الترحيل */}
                    <aside className="dh-side">
                        {busy === 'describe' && <div className="dh-empty"><span className="dh-spin" /> جارٍ قراءة الطبقة…</div>}
                        {!sel && busy !== 'describe' && <div className="dh-empty">اختر طبقةً لتظهر تفاصيلها هنا.</div>}

                        {sel && form && (<>
                            <code className="dh-src" title={form.serviceUrl}>{form.serviceUrl.split('/rest/services')[1] || form.serviceUrl}</code>
                            <div className="dh-stats">
                                <div><b>{fmt(sel.count)}</b><span>معلم</span></div>
                                <div><b>{sel.geometryType || '—'}</b><span>الهندسة</span></div>
                                <div><b>{sel.fields?.length || 0}</b><span>حقل</span></div>
                            </div>

                            <details className="dh-fields">
                                <summary>الحقول ({sel.fields?.length || 0})</summary>
                                <div className="dh-chips">
                                    {(sel.fields || []).map((x) => <span key={x.name} title={x.alias}>{x.name}<i>{x.type}</i></span>)}
                                </div>
                            </details>

                            <div className="dh-f">
                                <label>المعرّف (slug) — لاتينيّ، يُستعمل في الروابط</label>
                                <input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} dir="ltr" />
                            </div>
                            <div className="dh-f">
                                <label>الاسم بالعربيّة</label>
                                <input value={form.name_ar} onChange={(e) => setForm({ ...form, name_ar: e.target.value })} />
                            </div>
                            <div className="dh-f2">
                                <div className="dh-f">
                                    <label>التصنيف</label>
                                    <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                                        <option value="">—</option>
                                        {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                                    </select>
                                </div>
                                <div className="dh-f">
                                    <label>حقل الاسم</label>
                                    <select value={form.name_field} onChange={(e) => setForm({ ...form, name_field: e.target.value })}>
                                        <option value="">—</option>
                                        {(sel.fields || []).map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
                                    </select>
                                </div>
                            </div>

                            <label className="dh-check">
                                <input type="checkbox" checked={form.is_boundary}
                                    onChange={(e) => setForm({ ...form, is_boundary: e.target.checked })} />
                                <span>
                                    <b>طبقةُ حدود</b>
                                    <small>فعّلها للتجمّعات والمحافظات — تصير قاطعاً مكانيّاً، فيصحّ «المساجد في بيتا»</small>
                                </span>
                            </label>

                            {/* ═══ القصُّ بحدودٍ من المكتبة: «داخل محافظة نابلس فقط» ═══ */}
                            <div className={`dh-clip ${clip ? 'on' : ''}`}>
                                <label className="dh-clip-h">
                                    <input type="checkbox" checked={!!clip}
                                        onChange={(e) => (e.target.checked ? setClip({ layer: '', list: [], picks: [], q: '', cut: true }) : clipOff())} />
                                    <span>
                                        <b>ترحيلٌ داخل حدودٍ من المكتبة</b>
                                        <small>اختر طبقةَ حدودٍ (محافظات، بلديّات…) ثمّ منطقةً منها — يُرحَّل ما داخلها فقط ويُحفظ طبقةً جديدةً في المكتبة</small>
                                    </span>
                                </label>
                                {clip && (
                                    <div className="dh-clip-b">
                                        <div className="dh-f">
                                            <label>طبقةُ الحدود</label>
                                            <select value={clip.layer} onChange={(e) => openClipLayer(e.target.value)} disabled={clipBusy}>
                                                <option value="">— اختر طبقةً من المكتبة —</option>
                                                {polyLayers.map((l) => (
                                                    <option key={l.slug} value={l.slug}>{l.is_boundary ? '◆ ' : ''}{l.name_ar} · {fmt(l.feature_count)}</option>
                                                ))}
                                            </select>
                                            {!polyLayers.length && <small className="dh-note">لا طبقاتِ مضلّعاتٍ في المكتبة بعد — رحّل طبقةَ المحافظات أوّلاً.</small>}
                                        </div>
                                        {clipBusy && <div className="dh-fv-wait"><span className="dh-spin" /> يقرأ معالمَ الطبقة…</div>}
                                        {clip.layer && !clipBusy && (
                                            <div className="dh-fv">
                                                <div className="dh-fv-h">
                                                    <b>{clip.list.length} منطقة</b>
                                                    {clip.picks.length > 0 && <span className="dh-clip-sel">اخترتَ {clip.picks.length}</span>}
                                                    {clip.picks.length > 0 && (
                                                        <button className="dh-fv-clr" onClick={() => { applyClipNaming([], [], ''); setClip({ ...clip, picks: [] }); }}>مسح</button>
                                                    )}
                                                </div>
                                                {clip.list.length > 8 && (
                                                    <input className="dh-fv-q" value={clip.q} onChange={(e) => setClip({ ...clip, q: e.target.value })} placeholder="ابحث عن منطقة…" />
                                                )}
                                                <div className="dh-fv-list">
                                                    {clip.list.filter((x) => !clip.q.trim() || x.name.includes(clip.q.trim())).slice(0, 400).map((x) => (
                                                        <label className={`dh-fv-row ${clip.picks.includes(x.id) ? 'on' : ''}`} key={x.id}>
                                                            <input type="checkbox" checked={clip.picks.includes(x.id)} onChange={() => toggleClipPick(x.id)} />
                                                            <span>{x.name}</span>
                                                            {x.km2 != null && <code>{fmt(x.km2)} كم²</code>}
                                                        </label>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                        {clip.picks.length > 0 && (<>
                                            <div className="dh-clip-mode">
                                                <button className={clip.cut ? 'on' : ''} onClick={() => setClip({ ...clip, cut: true })}>
                                                    <b>قصٌّ عند الحدّ</b><small>الخطوط والمضلّعات العابرة تُقطَع على الحدود</small>
                                                </button>
                                                <button className={!clip.cut ? 'on' : ''} onClick={() => setClip({ ...clip, cut: false })}>
                                                    <b>المعالم كاملة</b><small>كلُّ معلمٍ يقاطع الحدود يُرحَّل بهندسته الأصليّة</small>
                                                </button>
                                            </div>
                                            <div className={`dh-pre ${preCount != null ? 'on' : ''}`}>
                                                {preCount == null ? <span className="dh-pre-w">يحسب ما داخل الحدود…</span> : (<>
                                                    <b>≈ {fmt(preCount)}</b><span>معلماً داخل الحدود</span>
                                                    {sel?.count != null && <em>بدل {fmt(sel.count)} · {Math.max(0.1, Math.round((preCount / Math.max(1, sel.count)) * 1000) / 10)}%</em>}
                                                </>)}
                                            </div>
                                            <small className="dh-note">تُحفظ باسم «{form.name_ar}» ومعرّف <code dir="ltr">{form.slug}</code> — يمكنك تعديلهما أعلاه.</small>
                                        </>)}
                                    </div>
                                )}
                            </div>

                            <details className="dh-adv">
                                <summary>خياراتٌ متقدّمة</summary>
                                {/* ═══ ترحيلُ جزءٍ: اختر الحقلَ ثمّ القيم ═══ */}
                                <div className="dh-f">
                                    <label>ترحيلُ جزءٍ فقط — اختر حقلَ التصفية</label>
                                    <select value={fvField} onChange={(e) => loadFieldValues(e.target.value)}>
                                        <option value="">— الكلّ بلا تصفية —</option>
                                        {(sel?.fields || []).map((f) => (
                                            <option key={f.name} value={f.name}>{f.name} · {f.type}</option>
                                        ))}
                                    </select>
                                </div>

                                {busy === 'fv' && (
                                    <div className="dh-fv-wait"><span className="dh-spin" /> يقرأ قيمَ الحقل من الخدمة…</div>
                                )}

                                {fvField && fvList && (
                                    <div className="dh-fv">
                                        <div className="dh-fv-h">
                                            <b>{fvList.values.length} قيمة</b>
                                            {!fvList.exact && <em className="dh-warn">تقريبيّة — من عيّنةٍ لا من كلّ الصفوف</em>}
                                            {fvPick.length > 0 && (
                                                <button className="dh-fv-clr" onClick={clearPick}>مسح الاختيار ({fvPick.length})</button>
                                            )}
                                        </div>
                                        {fvList.values.length > 8 && (
                                            <input className="dh-fv-q" value={fvQ} onChange={(e) => setFvQ(e.target.value)}
                                                placeholder="ابحث في القيم…" />
                                        )}
                                        <div className="dh-fv-list">
                                            {fvList.values
                                                .filter((v) => !fvQ.trim() || String(v.value).includes(fvQ.trim()))
                                                .slice(0, 300)
                                                .map((v) => (
                                                    <label className={`dh-fv-row ${fvPick.includes(v.value) ? 'on' : ''}`} key={String(v.value)}>
                                                        <input type="checkbox" checked={fvPick.includes(v.value)}
                                                            onChange={() => togglePick(v.value)} />
                                                        <span>{String(v.value)}</span>
                                                        {v.count != null && <code>{v.count.toLocaleString('en')}</code>}
                                                    </label>
                                                ))}
                                        </div>
                                    </div>
                                )}

                                <div className="dh-f">
                                    <label>فلتر SQL (where) — يُبنى تلقائيّاً، ويمكن تعديلُه</label>
                                    <input value={form.where} onChange={(e) => setForm({ ...form, where: e.target.value })}
                                        dir="ltr" placeholder="GOV_A='نابلس'" />
                                </div>

                                {/* كم سيُرحَّل فعلاً — يُسأل عنه الخادمُ مع كلّ تغيير */}
                                <div className={`dh-pre ${preCount != null && sel?.count && preCount < sel.count ? 'on' : ''}`}>
                                    {preCount == null ? <span className="dh-pre-w">يحسب العدد…</span> : (
                                        <>
                                            <b>{fmt(preCount)}</b>
                                            <span>معلماً سيُرحَّل</span>
                                            {sel?.count != null && (
                                                <em>من أصل {fmt(sel.count)}
                                                    {preCount < sel.count && ` · ${Math.round(preCount / sel.count * 100)}%`}</em>
                                            )}
                                            {form.maxFeatures && Number(form.maxFeatures) < preCount && (
                                                <em className="dh-warn">حدُّ المعالم يقصُره إلى {fmt(Number(form.maxFeatures))}</em>
                                            )}
                                        </>
                                    )}
                                </div>

                                {/* الحقولُ المرحَّلة — أقلُّ حقولٍ يعني نقلاً أخفّ وتخزيناً أصغر */}
                                <div className="dh-f">
                                    <label>
                                        الحقول المرحَّلة
                                        <button className="dh-mini" onClick={() => setOutFields(
                                            outFields ? null : (sel?.fields || []).map((f) => f.name))}>
                                            {outFields ? 'الكلّ' : 'انتقاء'}
                                        </button>
                                    </label>
                                    {!outFields ? (
                                        <small className="dh-note">كلُّ الحقول ({(sel?.fields || []).length}). انتقِ ما يلزمك فقط للطبقات الضخمة.</small>
                                    ) : (
                                        <>
                                            <div className="dh-of">
                                                {(sel?.fields || []).map((f) => {
                                                    const locked = f.name === form.name_field;
                                                    const on = locked || outFields.includes(f.name);
                                                    return (
                                                        <label className={`dh-of-i ${on ? 'on' : ''} ${locked ? 'lk' : ''}`} key={f.name}>
                                                            <input type="checkbox" checked={on} disabled={locked}
                                                                onChange={() => setOutFields(on
                                                                    ? outFields.filter((x) => x !== f.name)
                                                                    : [...outFields, f.name])} />
                                                            <span>{f.name}</span>
                                                        </label>
                                                    );
                                                })}
                                            </div>
                                            <small className="dh-note">
                                                {outFields.length} محدَّد. حقلُ الاسم ومعرّفُ الكائن يُضمّان دائماً.
                                            </small>
                                        </>
                                    )}
                                </div>
                                <div className="dh-f2">
                                    <div className="dh-f">
                                        <label>أقلّ تكبيرٍ للبلاطات</label>
                                        <input type="number" value={form.minzoom} min="0" max="18"
                                            onChange={(e) => setForm({ ...form, minzoom: e.target.value })} />
                                    </div>
                                    <div className="dh-f">
                                        <label>حدّ المعالم (للتجربة)</label>
                                        <input type="number" value={form.maxFeatures} placeholder="الكلّ"
                                            onChange={(e) => setForm({ ...form, maxFeatures: e.target.value })} />
                                    </div>
                                </div>
                                <div className="dh-f">
                                    <label>الترخيص / المصدر</label>
                                    <input value={form.license} onChange={(e) => setForm({ ...form, license: e.target.value })} />
                                </div>
                            </details>

                            <button className="dh-btn primary wide" disabled={busy === 'migrate'} onClick={migrate}>
                                {busy === 'migrate' ? <span className="dh-spin" />
                                    : `رحّل ${fmt(willMigrate)} معلماً${willMigrate < sel.count ? ` (من ${fmt(sel.count)})` : ''}`}
                            </button>
                            {willMigrate > 200000 && (
                                <p className="dh-warn">طبقةٌ ضخمة — قد يستغرق الترحيل دقائق. استعمل الفلترَ أعلاه لترحيل جزءٍ منها.</p>
                            )}
                        </>)}
                    </aside>
                </div>

                {/* المهامّ */}
                {jobs.length > 0 && (
                    <section className="dh-jobs">
                        <h3>المهامّ</h3>
                        {jobs.slice(0, 8).map((j) => {
                            const pct = j.total ? Math.min(100, Math.round((j.done / j.total) * 100)) : null;
                            return (
                                <div className={`dh-job ${j.status}`} key={j.id}>
                                    <span className="dh-job-slug">{j.layer_slug}</span>
                                    <span className={`dh-job-st ${j.status}`}>
                                        {{ queued: 'في الطابور', running: 'جارٍ', done: 'اكتمل', error: 'خطأ', canceled: 'أُلغيت' }[j.status] || j.status}
                                    </span>
                                    <div className="dh-job-bar">
                                        {pct != null && <span style={{ width: `${pct}%` }} />}
                                    </div>
                                    <span className="dh-job-n">{fmt(j.done)}{j.total ? ` / ${fmt(j.total)}` : ''}</span>
                                    <span className="dh-job-msg" title={j.message}>{j.message}</span>
                                    {(j.status === 'queued' || j.status === 'running') &&
                                        <button className="dh-x" onClick={() => cancelJob(j.id)}>إلغاء</button>}
                                </div>
                            );
                        })}
                    </section>
                )}
            </>)}

            {/* نافذة تصحيح وصف الطبقة */}
            {gj && (
                <div className="dh-modal" onClick={(e) => e.target.classList.contains('dh-modal') && setGj(null)}>
                    <div className="dh-dlg">
                        <h3>طبقةٌ من ملفّ<code>{gj.file}</code></h3>
                        <div className="dh-gj-sum">
                            <b>{fmt(gj.count)}</b> معلماً · {gj.keys.length} حقلاً
                        </div>

                        <div className="dh-f">
                            <label>المعرّف (slug)</label>
                            <input value={gj.slug} dir="ltr"
                                onChange={(e) => setGj({ ...gj, slug: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '_') })} />
                        </div>
                        <div className="dh-f">
                            <label>الاسم بالعربيّة</label>
                            <input value={gj.name_ar} onChange={(e) => setGj({ ...gj, name_ar: e.target.value })} />
                        </div>
                        <div className="dh-f2">
                            <div className="dh-f">
                                <label>حقل الاسم</label>
                                <select value={gj.name_field} onChange={(e) => setGj({ ...gj, name_field: e.target.value })}>
                                    <option value="">— بلا اسم —</option>
                                    {gj.keys.map((k) => <option key={k} value={k}>{k}</option>)}
                                </select>
                            </div>
                            <div className="dh-f">
                                <label>التصنيف</label>
                                <select value={gj.category} onChange={(e) => setGj({ ...gj, category: e.target.value })}>
                                    <option value="">—</option>
                                    {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                                </select>
                            </div>
                        </div>

                        <label className="dh-check">
                            <input type="checkbox" checked={gj.is_boundary}
                                onChange={(e) => setGj({ ...gj, is_boundary: e.target.checked })} />
                            <span><b>طبقةُ حدود</b><small>للمضلّعات فقط — تصير قاطعاً مكانيّاً للبحث والفهرسة.</small></span>
                        </label>
                        <label className="dh-check">
                            <input type="checkbox" checked={gj.replace}
                                onChange={(e) => setGj({ ...gj, replace: e.target.checked })} />
                            <span><b>استبدال</b><small>إن وُجدت طبقةٌ بالمعرّف نفسِه، يُستبدَل محتواها بالكامل.</small></span>
                        </label>

                        <div className="dh-dlg-foot">
                            <button className="dh-btn" onClick={() => setGj(null)}>إلغاء</button>
                            <button className="dh-btn primary" disabled={!gj.slug || busy === 'gj'} onClick={uploadGeojson}>
                                {busy === 'gj' ? <span className="dh-spin" /> : 'أضِف إلى المكتبة'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {edit && (
                <div className="dh-modal" onClick={(e) => e.target.classList.contains('dh-modal') && setEdit(null)}>
                    <div className="dh-dlg">
                        <h3>تعديل «{edit.name_ar}»<code>{edit.slug}</code></h3>

                        <div className="dh-f">
                            <label>الاسم بالعربيّة</label>
                            <input value={edit.name_ar} onChange={(e) => setEdit({ ...edit, name_ar: e.target.value })} />
                        </div>

                        <div className="dh-f">
                            <label>حقل الاسم — المستعمَل للبحث عن المواقع</label>
                            <select value={edit.name_field} onChange={(e) => setEdit({ ...edit, name_field: e.target.value })}>
                                <option value="">—</option>
                                {(stats?.fields || edit.fields.map((f) => ({ name: f.name }))).map((f) => (
                                    <option key={f.name} value={f.name}>
                                        {f.name}{f.distinct != null ? ` — ${f.distinct} قيمة مختلفة` : ''}
                                    </option>
                                ))}
                            </select>
                            {stats && (() => {
                                const cur = stats.fields.find((f) => f.name === edit.name_field);
                                if (!cur) return <small className="dh-hint">اختر حقلاً يحمل اسم كلّ معلم.</small>;
                                if (cur.distinct <= 1) return <small className="dh-hint bad">⚠ هذا الحقل قيمته واحدةٌ لكلّ المعالم — لا يصلح للبحث.</small>;
                                if (cur.ratio < 0.1) return <small className="dh-hint warn">تمايزٌ ضعيف ({cur.distinct} من {fmt(cur.total)}) — تأكّد أنّه المقصود.</small>;
                                return <small className="dh-hint good">✓ {cur.distinct} قيمة مختلفة من {fmt(cur.total)} — مناسب.</small>;
                            })()}
                        </div>

                        <div className="dh-f2">
                            <div className="dh-f">
                                <label>التصنيف</label>
                                <select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>
                                    <option value="">—</option>
                                    {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                                </select>
                            </div>
                            <div className="dh-f">
                                <label>أقلّ تكبير</label>
                                <input type="number" min="0" max="18" value={edit.minzoom}
                                    onChange={(e) => setEdit({ ...edit, minzoom: e.target.value })} />
                            </div>
                        </div>

                        <label className="dh-check">
                            <input type="checkbox" checked={edit.is_boundary}
                                onChange={(e) => setEdit({ ...edit, is_boundary: e.target.checked })} />
                            <span>
                                <b>طبقةُ حدود</b>
                                <small>للمضلّعات فقط. النقاط لا تحتوي شيئاً، فتفعيلها عليها يُفسد نتائج البحث.</small>
                            </span>
                        </label>

                        {/* ══ الإعدادات المتقدّمة: الفهرسة المكانيّة بالمناطق ══ */}
                        <button className="dh-adv-t" onClick={() => setAdv(!adv)} aria-expanded={adv}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                                strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
                                style={{ transform: adv ? 'rotate(90deg)' : 'rotate(180deg)', transition: 'transform .15s' }}>
                                <path d="m15 18-6-6 6-6" />
                            </svg>
                            <span>الإعدادات المتقدّمة</span>
                            {areaIx?.indexed && <em className="dh-adv-b">مفهرسة</em>}
                        </button>

                        {adv && (
                            <div className="dh-adv">
                                <div className="dh-adv-h">
                                    <b>الفهرسة المكانيّة بالمناطق</b>
                                    <small>
                                        انسُب كلّ معلمٍ إلى المنطقة الإداريّة التي يقع فيها — فتصير «قطعُ أراضي
                                        محافظة رام الله» استعلاماً فوريّاً بدل تقاطعٍ هندسيٍّ على كامل الطبقة.
                                    </small>
                                </div>

                                {areaIx === null ? <div className="dh-adv-wait"><span className="dh-spin" /> يقرأ الحالة…</div> : (
                                    <>
                                        <div className="dh-f">
                                            <label>طبقةُ الحدود المرجعيّة</label>
                                            <select value={areaBoundary} onChange={(e) => setAreaBoundary(e.target.value)}>
                                                <option value="">— اختر —</option>
                                                {layers.filter((x) => x.is_boundary && x.slug !== edit.slug)
                                                    .map((x) => <option key={x.slug} value={x.slug}>{x.name_ar}</option>)}
                                            </select>
                                            {!layers.some((x) => x.is_boundary && x.slug !== edit.slug) && (
                                                <small className="dh-warn">
                                                    لا طبقةَ حدودٍ مُعلَّمةٌ بعد. علّم طبقةَ المحافظات أو البلديّات
                                                    بـ«طبقةُ حدود» أوّلاً، وتأكّد أنّ «حقل الاسم» فيها صحيح.
                                                </small>
                                            )}
                                        </div>

                                        <button className="dh-btn primary" disabled={!areaBoundary || busy === 'index'}
                                            onClick={runIndex}>
                                            {busy === 'index' ? <><span className="dh-spin" /> يفهرس…</>
                                                : areaIx.indexed ? 'إعادة الفهرسة' : 'ابدأ الفهرسة'}
                                        </button>

                                        {areaIx.indexed && (
                                            <div className="dh-adv-res">
                                                <div className="dh-adv-sum">
                                                    <span>مفهرسةٌ على <b>{areaIx.area_layer}</b></span>
                                                    <span>{areaIx.areas.length} منطقة</span>
                                                    {areaIx.unassigned > 0 && (
                                                        <span className="dh-warn">{areaIx.unassigned.toLocaleString('en')} بلا منطقة</span>
                                                    )}
                                                </div>
                                                <div className="dh-adv-list">
                                                    {areaIx.areas.slice(0, 40).map((a) => (
                                                        <div className="dh-adv-row" key={a.name}>
                                                            <span>{a.name}</span>
                                                            <code>{a.count.toLocaleString('en')}</code>
                                                        </div>
                                                    ))}
                                                </div>
                                                <div className="dh-adv-api">
                                                    <span>الاستعلام:</span>
                                                    <code>/api/data/query?layer={edit.slug}&amp;area=الاسم</code>
                                                </div>
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                        )}

                        <div className="dh-dlg-foot">
                            <button className="dh-btn" onClick={() => setEdit(null)}>إلغاء</button>
                            <button className="dh-btn primary" disabled={busy === 'edit'} onClick={saveEdit}>
                                {busy === 'edit' ? <span className="dh-spin" /> : 'حفظ'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ============ المكتبة ============ */}
            {tab === 'catalog' && (
                <section className="dh-cat">
                    <div className="dh-cat-bar">
                        <span>{layers.length} طبقة · {fmt(layers.reduce((a, l) => a + (l.feature_count || 0), 0))} معلم</span>
                        <label className="dh-btn primary dh-up">
                            <input type="file" accept=".geojson,.json,application/geo+json,application/json" hidden
                                onChange={(e) => { pickGeojson(e.target.files?.[0]); e.target.value = ''; }} />
                            + أضِف طبقة GeoJSON
                        </label>
                    </div>
                    {!layers.length && <div className="dh-empty">لا طبقاتٍ بعد — رحّل أوّل طبقةٍ من تبويب «استيراد»، أو ارفع ملفّ GeoJSON.</div>}
                    {layers.map((l) => (
                        <div className="dh-cat-row" key={l.slug}>
                            <div className="dh-cat-main">
                                <b>{l.name_ar}</b>
                                {l.is_boundary && <span className="dh-badge">حدود</span>}
                                {l.category && <span className="dh-tag">{l.category}</span>}
                                <code>{l.slug}</code>
                            </div>
                            <div className="dh-cat-meta">
                                <span>{fmt(l.feature_count)} معلم</span>
                                <span>{l.geometry_type || '—'}</span>
                                <span>{(l.fields || []).length} حقل</span>
                                {l.name_field && <span>اسم: {l.name_field}</span>}
                            </div>
                            <button className="dh-x edit" onClick={() => openEdit(l)}>تعديل</button>
                            <button className="dh-x" onClick={() => delLayer(l.slug)}>حذف</button>
                        </div>
                    ))}
                </section>
            )}
        </div>
    );
}
