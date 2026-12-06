/* ============================================================================
   «بيانات ناسا» — نافذةُ إرفاق بيانات ناسا الحقيقيّة لطلب البناء
   ----------------------------------------------------------------------------
   رأسُ النافذة صورةُ قمرٍ صناعيٍّ حقيقيّة لفلسطين وما حولها (GIBS · آخرُ يومٍ
   متاح) وفوقها بؤرُ الحرائق النشطة الآن (FIRMS). أربعُ بطاقاتٍ قابلةٌ للاختيار
   لكلٍّ منها مؤشّرٌ حيّ، فيرى المستخدمُ أنّ البيانات حقيقيّة قبل أن يبني.
   كلُّ الطلبات تمرّ بخادمنا (data.palnovaa.com/api/nasa) — لا مفاتيح في المتصفّح.
   ملاحظة: لا نستعمل شعار ناسا (إرشاداتُ ناسا تمنعه بلا إذن) — الإسنادُ نصّيّ.
   ============================================================================ */
import { useEffect, useMemo, useState } from 'react';

const DATA_BASE = String(import.meta.env.VITE_DATA_API || '');
const API = (/^https?:\/\//.test(DATA_BASE) ? DATA_BASE.replace(/\/+$/, '') : 'https://data.palnovaa.com/api') + '/nasa';

// رأسٌ عريض: من شرق المتوسّط إلى الأردن (إسقاطٌ متساوي المسافات ⇒ تحويلٌ خطّيٌّ للنقاط)
const HB = { w: 31.6, e: 38.8, s: 30.2, n: 33.4 };
const PERIODS = [[1, '24 ساعة'], [3, '3 أيام'], [7, '7 أيام']];


const I = {
  fire: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22c4 0 7-2.7 7-6.6 0-3.4-2.3-5.6-3.6-7.4-.4 1.9-1.4 3-2.6 3.5.2-3.2-1.2-6.3-4.3-8.5.3 3.5-1.7 5.6-3 7.6C4.6 12.2 5 13.6 5 15.4 5 19.3 8 22 12 22Z" /><path d="M12 22c-1.7 0-3-1.2-3-2.9 0-1.9 1.6-2.9 2.4-4.6.9 1.4 3.6 2.6 3.6 4.6 0 1.7-1.3 2.9-3 2.9Z" /></svg>,
  sat: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="m13.5 6.5 4 4" /><rect x="9.2" y="7.7" width="5.6" height="8.6" rx="1" transform="rotate(45 12 12)" /><path d="m4.5 13.5 3-3M13.5 4.5l-3 3M19.5 10.5l-3 3M10.5 19.5l3-3" /><path d="M3 21a5 5 0 0 1 4-4" /></svg>,
  sun: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" /></svg>,
  storm: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M17.5 16a4.5 4.5 0 0 0-.9-8.9A6 6 0 0 0 5 9a4 4 0 0 0 .5 7.97" /><path d="m13 12-3 5h4l-3 5" /></svg>,
  check: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>,
  close: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>,
};

const IDEAS = [
  { t: 'مراقب الحرائق', k: ['firms', 'gibs'], p: 'ابنِ مراقب حرائق حيّاً لفلسطين: بؤرُ الحرائق النشطة من ناسا FIRMS على خريطةٍ فوق صورة القمر الصناعيّ اليوميّة، بحجمٍ حسب قدرة الحريق ولونٍ حسب درجة الثقة، مع منتقي فترة (24 ساعة / 3 أيام / 7 أيام)، وعدّاد، وقائمةٍ جانبيّةٍ بالأحدث، ومخطّطٍ يوميّ للعدد.' },
  { t: 'حاسبة الطاقة الشمسيّة', k: ['power'], p: 'ابنِ حاسبة طاقة شمسيّة: ينقر المستخدم أيّ موقعٍ في فلسطين فتُجلب بيانات الإشعاع الشمسيّ من ناسا POWER (المعدّلات الشهريّة طويلة الأمد)، ويُدخل مساحة الألواح وكفاءتها، فيظهر الإنتاج الشهريّ والسنويّ المتوقّع بالكيلوواط ساعة في مخطّط أعمدة، مع بطاقات KPI وتوفيرٍ تقديريّ بالشيكل.' },
  { t: 'مستكشف صور الأقمار', k: ['gibs'], p: 'ابنِ مستكشف صور أقمار صناعيّة يوميّة من ناسا GIBS: منتقي تاريخ، وتبديلٌ بين الصورة الحقيقيّة والألوان الكاذبة والغطاء النباتيّ NDVI وأضواء المدن ليلاً وحرارة السطح، ومنزلقُ شفافيّة، وشريطُ مقارنة بين تاريخين.' },
  { t: 'لوحة مناخ مدينة', k: ['power'], p: 'ابنِ لوحة مناخ لمدن فلسطين من بيانات ناسا POWER: اختر مدينة فتظهر الحرارة العظمى والصغرى والهطول والرطوبة شهرياً لآخر 10 سنوات، مع مخطّطاتٍ تفاعليّة ومقارنة بين مدينتين.' },
];

const fmtN = (n) => (n == null ? '—' : new Intl.NumberFormat('ar-u-nu-latn').format(n));
const fmtDay = (d) => { try { return new Intl.DateTimeFormat('ar-u-nu-latn', { day: 'numeric', month: 'long' }).format(new Date(d + 'T12:00:00Z')); } catch { return d || ''; } };

export default function NasaModal({ onClose, onAttach, onIdea }) {
  const [sel, setSel] = useState(['firms']);
  const [days, setDays] = useState(3);
  const [fires, setFires] = useState(null);       // { count, points:[[lon,lat,frp]] } للرأس (المنطقة الواسعة)
  const [palFires, setPalFires] = useState(null); // عددُ فلسطين للفترة المختارة
  const [gibs, setGibs] = useState(null);
  const [solar, setSolar] = useState(null);       // { ann, months:[12] }
  const [events, setEvents] = useState(null);
  const [imgOk, setImgOk] = useState(true);
  const [err, setErr] = useState('');

  const get = (p) => fetch(API + p).then((r) => r.json());

  useEffect(() => {
    get('/gibs').then((d) => setGibs(d?.ok ? d : { layers: [] })).catch(() => setGibs({ layers: [] }));
    get('/power?lat=32.22&lon=35.25&temporal=climatology&params=ALLSKY_SFC_SW_DWN').then((d) => {
      const v = d?.series?.ALLSKY_SFC_SW_DWN?.values; if (!v) return setSolar({});
      setSolar({ ann: v.ANN, months: ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'].map((m) => v[m] || 0) });
    }).catch(() => setSolar({}));
    get('/events?days=30').then((d) => setEvents(d?.ok ? d.meta.count : null)).catch(() => setEvents(null));
    get(`/firms?days=3&bbox=${HB.w},${HB.s},${HB.e},${HB.n}`).then((d) => {
      if (!d?.ok) { setFires({ count: null, points: [] }); if (d?.reason) setErr(d.reason); return; }
      setFires({ count: d.meta.count, points: d.features.slice(0, 400).map((f) => [...f.geometry.coordinates, f.properties.frp_mw]) });
    }).catch(() => setFires({ count: null, points: [] }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setPalFires(null);
    get(`/firms?days=${days}`).then((d) => setPalFires(d?.ok ? d.meta.count : null)).catch(() => setPalFires(null));
  }, [days]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { const k = (e) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);

  const truecolor = gibs?.layers?.find((l) => l.key === 'truecolor');
  const imgDate = truecolor?.latest;
  const headImg = useMemo(() => {
    if (!truecolor || !imgDate) return '';
    const q = new URLSearchParams({ SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: '1.3.0', LAYERS: truecolor.id, STYLES: '', CRS: 'EPSG:4326',
      BBOX: `${HB.s},${HB.w},${HB.n},${HB.e}`, WIDTH: '1080', HEIGHT: '480', FORMAT: 'image/jpeg', TIME: imgDate });
    return `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?${q}`;
  }, [truecolor, imgDate]);

  const toggle = (k) => setSel((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));
  const attach = () => { if (sel.length) onAttach(sel, { days }); };
  const solarMax = solar?.months ? Math.max(...solar.months) : 1;

  const CARDS = [
    { k: 'firms', ic: I.fire, c: '#ef6b3a', t: 'الحرائق النشطة', s: 'FIRMS · بؤرٌ حراريّة من 3 أقمار، تتحدّث كلّ بضع ساعات',
      stat: palFires == null ? null : palFires === 0 ? 'لا حرائق نشطة في فلسطين' : `${fmtN(palFires)} بؤرة في فلسطين`,
      extra: (
        <div className="nasa-seg" onClick={(e) => e.stopPropagation()}>
          {PERIODS.map(([d, n]) => <button type="button" key={d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>{n}</button>)}
        </div>) },
    { k: 'gibs', ic: I.sat, c: '#4c9be8', t: 'صور الأقمار اليوميّة', s: 'GIBS · صورة حقيقيّة، NDVI، حرارة السطح، أضواء ليليّة، غبار',
      stat: gibs == null ? null : gibs.layers.length ? `${fmtN(gibs.layers.length)} طبقات · آخر صورة ${fmtDay(imgDate)}` : 'غير متاحة الآن' },
    { k: 'power', ic: I.sun, c: '#e8b23c', t: 'المناخ والطاقة الشمسيّة', s: 'POWER · حرارة، هطول، رياح، إشعاع — يوميّ منذ 1981',
      stat: solar == null ? null : solar.ann ? `إشعاع نابلس ${solar.ann.toFixed(1)} kWh/m² يومياً` : 'غير متاح الآن',
      extra: solar?.months ? (
        <div className="nasa-spark" aria-hidden="true">{solar.months.map((v, i) => <i key={i} style={{ height: `${Math.max(8, (v / solarMax) * 100)}%` }} />)}</div>) : null },
    { k: 'events', ic: I.storm, c: '#a77be8', t: 'الأحداث الطبيعيّة', s: 'EONET · عواصف، فيضانات، غبار، حرائق كبرى في المنطقة',
      stat: events == null ? null : `${fmtN(events)} حدثاً في المنطقة خلال 30 يوماً` },
  ];

  return (
    <div className="scrim" onClick={(e) => { if (e.target.classList.contains('scrim')) onClose(); }}>
      <div className="modal nasa-modal" role="dialog" aria-modal="true" aria-labelledby="nasa-h">
        <div className="nasa-hero">
          {headImg && imgOk && <img src={headImg} alt="" onError={() => setImgOk(false)} />}
          <svg className="nasa-dots" viewBox="0 0 1080 480" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
            {(fires?.points || []).map(([lon, lat, frp], i) => {
              const x = ((lon - HB.w) / (HB.e - HB.w)) * 1080, y = ((HB.n - lat) / (HB.n - HB.s)) * 480;
              return <circle key={i} cx={x} cy={y} r={Math.min(9, 3 + Math.sqrt(frp || 1))} />;
            })}
          </svg>
          <div className="nasa-hero-fade" />
          <button className="icon-btn nasa-x" onClick={onClose} aria-label="إغلاق">{I.close}</button>
          <div className="nasa-hero-txt">
            <span className="nasa-live"><i />بثٌّ من الأقمار{imgDate ? ` · صورة ${fmtDay(imgDate)}` : ''}</span>
            <h3 id="nasa-h">بيانات ناسا</h3>
            <p>بياناتٌ حقيقيّةٌ من أقمار ناسا الصناعيّة، جاهزةٌ لتطبيقك — بلا مفاتيح ولا إعداد.</p>
            {fires && fires.count != null && <span className="nasa-chip">{I.fire}{fmtN(fires.count)} بؤرة حراريّة في المنطقة · آخر 3 أيام</span>}
          </div>
        </div>

        <div className="modal-body nasa-body">
          <div className="nasa-grid">
            {CARDS.map((c) => {
              const on = sel.includes(c.k);
              return (
                <div key={c.k} role="checkbox" aria-checked={on} tabIndex={0} className={`nasa-card ${on ? 'on' : ''}`} style={{ '--nc': c.c }}
                  onClick={() => toggle(c.k)} onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(c.k); } }}>
                  <div className="nasa-card-top">
                    <span className="nasa-ic">{c.ic}</span>
                    <span className="nasa-tick">{on && I.check}</span>
                  </div>
                  <b>{c.t}</b>
                  <small>{c.s}</small>
                  <span className={`nasa-stat ${c.stat == null ? 'sk' : ''}`}>{c.stat ?? ' '}</span>
                  {c.extra}
                </div>
              );
            })}
          </div>

          <div className="nasa-ideas">
            <span>أفكارٌ جاهزة:</span>
            {IDEAS.map((x) => <button type="button" key={x.t} onClick={() => onIdea(x.p, x.k, { days })}>{x.t}</button>)}
          </div>
          {err && <div className="nasa-err">{err}</div>}
        </div>

        <div className="modal-foot">
          <span className="note">البيانات: NASA FIRMS · GIBS · POWER · EONET — عبر خوادم PalNovaa</span>
          <span className="sp" />
          <button className="btn accent" disabled={!sel.length} onClick={attach}>أرفِق للطلب{sel.length ? ` (${sel.length})` : ''}</button>
        </div>
      </div>
    </div>
  );
}
