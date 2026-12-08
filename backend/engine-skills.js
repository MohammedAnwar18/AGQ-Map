/* ============================================================================
   PalNovaa Engine — مكتبة المهارات (Skills Library)
   ----------------------------------------------------------------------------
   أنماط مُختبَرة + مكتبات CDN + كشف ذكيّ + قوالب جاهزة.
   تُحقن ديناميكيّاً في سياق التوليد حسب طلب المستخدم.
   ============================================================================ */

const PN_RASTER = ((process.env.PALNOVAA_KIT_BASE || 'https://palnovaa.com/kit').trim()).replace(/\/+$/, '') + '/pn-raster-1.0.js';

const CDN = {
  chartjs:       'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js',
  leafletDraw:   'https://cdnjs.cloudflare.com/ajax/libs/leaflet.draw/1.0.4/leaflet.draw.js',
  leafletDrawCSS:'https://cdnjs.cloudflare.com/ajax/libs/leaflet.draw/1.0.4/leaflet.draw.css',
  markerCluster: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/leaflet.markercluster.js',
  clusterCSS:    'https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/MarkerCluster.css',
  clusterDefCSS: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/MarkerCluster.Default.css',
  leafletHeat:   'https://cdnjs.cloudflare.com/ajax/libs/leaflet.heat/0.2.0/leaflet-heat.js',
  html2canvas:   'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
  jspdf:         'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  papaparse:     'https://cdnjs.cloudflare.com/ajax/libs/PapaParse/5.4.1/papaparse.min.js',
  sortablejs:    'https://cdnjs.cloudflare.com/ajax/libs/Sortable/1.15.0/Sortable.min.js',
  flatpickr:     'https://cdnjs.cloudflare.com/ajax/libs/flatpickr/4.6.13/flatpickr.min.js',
  flatpickrCSS:  'https://cdnjs.cloudflare.com/ajax/libs/flatpickr/4.6.13/flatpickr.min.css',
  animateCSS:    'https://cdnjs.cloudflare.com/ajax/libs/animate.css/4.1.1/animate.min.css',
  confetti:      'https://cdnjs.cloudflare.com/ajax/libs/canvas-confetti/1.9.2/confetti.browser.min.js',
  esriLeaflet:   'https://cdnjs.cloudflare.com/ajax/libs/esri-leaflet/3.0.12/esri-leaflet.js',
  echarts:       'https://cdnjs.cloudflare.com/ajax/libs/echarts/5.5.0/echarts.min.js',
  maplibre:      'https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/4.7.1/maplibre-gl.js',
  maplibreCSS:   'https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/4.7.1/maplibre-gl.css',
  three:         'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
  gsap:          'https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js',
  jsts:          'https://cdnjs.cloudflare.com/ajax/libs/jsts/2.12.1/jsts.min.js',
  d3:            'https://cdnjs.cloudflare.com/ajax/libs/d3/7.9.0/d3.min.js',
  georaster:     'https://cdn.jsdelivr.net/npm/georaster@1.6.0/dist/georaster.browser.bundle.min.js',
};

const SKILLS = {
  charts: {
    name: 'الرسوم البيانيّة',
    keywords: ['رسم بياني','مخطط','chart','graph','pie','bar','line','radar','doughnut','إحصائ','scatter','bubble','polar','تحليل بيان','إنفوجرافيك','infographic'],
    instructions: [
      '— مهارة: الرسوم البيانيّة (Chart.js 4) —',
      `ضمّن: <script src="${CDN.chartjs}"></script>`,
      'أنشئ <canvas id="myChart"> لكلّ مخطّط. أنواع: bar, line, pie, doughnut, radar, scatter, polarArea, bubble.',
      'مخطّط مزدوج: type:"bar" مع datasets أحدها type:"line". محور Y ثانويّ: yAxisID:"y2".',
      'ألوان: مصفوفة COLORS متناسقة مع التصميم. backgroundColor بشفافيّة rgba. شبكة خفيفة borderColor:"rgba(255,255,255,0.06)".',
      'تفاعل: tooltip مفصّل (callbacks.label)، legend onClick لإخفاء السلسلة، responsive:true, maintainAspectRatio:false.',
      'تحديث حيّ: chart.data.datasets[0].data=newArr; chart.update("none");',
    ].join('\n'),
  },

  tables: {
    name: 'الجداول التفاعليّة',
    keywords: ['جدول','table','قائمة','list','grid','ترتيب','sort','فلتر','filter','صفوف','rows','بيانات مجدول','spreadsheet','صفحة بيانات'],
    instructions: [
      '— مهارة: الجداول التفاعليّة —',
      'ابنِ <table> أصليّ مع: <thead> ثابت (position:sticky;top:0)، نقر العمود → ترتيب تصاعدي/تنازلي (مؤشّر ▲▼).',
      'فلترة فوريّة: <input oninput="filterTable()"> يُخفي الصفوف غير المطابقة. ترقيم صفحات: أزرار 1 2 3 + سابق/تالي، pageSize قابل للتغيير.',
      'تصدير CSV: Papa.unparse||يدوي → Blob("text/csv;charset=utf-8",{BOM}) → a.download. زرّ طباعة: window.print() مع @media print مناسب.',
      'تجاوب: wrapper div بـoverflow-x:auto. ألوان صفوف متناوبة: tr:nth-child(even). تظليل hover.',
    ].join('\n'),
  },

  forms: {
    name: 'النماذج والإدخال',
    keywords: ['نموذج','form','إدخال','input','استبيان','survey','تسجيل','registration','اتصل','contact','بحث متقدم','استمارة','طلب','application form'],
    instructions: [
      '— مهارة: النماذج والإدخال —',
      'تحقّق: required + pattern + minlength. رسائل خطأ عربيّة أسفل الحقل (أحمر، تُخفى عند التصحيح). عطّل الزرّ حتى الصحّة.',
      'أنواع: text, email, tel, number, select (مع خيار فارغ), checkbox, radio, textarea, file (مع معاينة صورة/اسم الملف), range.',
      `منتقي تاريخ: اختياريّاً ضمّن <link rel="stylesheet" href="${CDN.flatpickrCSS}"><script src="${CDN.flatpickr}"></script> واستدعِ flatpickr(".date-input",{locale:"ar"}).`,
      'نموذج متعدّد الخطوات: شريط تقدّم أعلى (step indicators)، أزرار السابق/التالي، خطوة مراجعة أخيرة تعرض كلّ القيم قبل الإرسال.',
      'الإرسال: new FormData(form) → Object.fromEntries → حفظ localStorage أو عرض ملخّص نجاح.',
    ].join('\n'),
  },

  dashboard: {
    name: 'لوحات المعلومات',
    keywords: ['لوحة','dashboard','مؤشر','KPI','إحصائيات','statistics','ملخص','summary','تقرير','report','monitor','مراقبة','نظرة عامة','overview','scorecard','metrics'],
    instructions: [
      '— مهارة: لوحات المعلومات —',
      `ضمّن: <script src="${CDN.chartjs}"></script>`,
      'بطاقات KPI: CSS Grid (repeat(auto-fit,minmax(220px,1fr))). كلّ بطاقة: أيقونة SVG ملوّنة + اسم المؤشّر (font-size:0.85rem) + قيمة كبيرة (2rem bold) + نسبة تغيّر (↑ أخضر / ↓ أحمر) + sparkline صغير اختياريّ.',
      'تخطيط: KPIs أعلى → صفّ مخطّطات (grid 2 عمود) → جدول بيانات. شريط فلترة علويّ (dropdown فئة + نطاق تاريخ). شريط جانبي طيّ اختياريّ.',
      'طباعة التقرير: زرّ → @media print{ .no-print{display:none!important} body{background:#fff;color:#000} }.',
      'تحديث محاكاة: setInterval كلّ 5 ثوانٍ يُحدّث القيم بتذبذب واقعيّ (±Math.random()*5%). badge "مباشر 🟢".',
    ].join('\n'),
  },

  mapsAdvanced: {
    name: 'خرائط متقدّمة',
    keywords: ['رسم على الخريطة','draw','قياس','measure','تجميع','cluster','حراري','heatmap','مسار','route','routing','تتبع','track','geofence','كثافة','density','marker cluster','خطوط متساوية','طبقات','layers','مفتاح الطبقات','تبديل الطبقات','layer control','معلومات الطبقة'],
    instructions: [
      '— مهارة: خرائط متقدّمة —',
      `رسم أشكال: ضمّن <link href="${CDN.leafletDrawCSS}" rel="stylesheet"><script src="${CDN.leafletDraw}"></script>. new L.Control.Draw({draw:{polygon:true,polyline:true,rectangle:true,circle:true,marker:true},edit:{featureGroup:drawnItems}}). حساب turf.area + turf.length.`,
      `تجميع العلامات: ضمّن <link href="${CDN.clusterCSS}" rel="stylesheet"><link href="${CDN.clusterDefCSS}" rel="stylesheet"><script src="${CDN.markerCluster}"></script>. var markers=L.markerClusterGroup(); markers.addLayers(pointArray); map.addLayer(markers).`,
      `خريطة حراريّة «بصريّة» فقط (حين يطلب المستخدم صراحةً تأثيراً حراريّاً للعرض لا تحليلاً): ضمّن <script src="${CDN.leafletHeat}"></script>. L.heatLayer(latlngs,{radius:25,blur:15,maxZoom:17}).addTo(map). أمّا الكثافة/الاستيفاء/المسافة/الملاءمة كتحليل فبمُصيِّرٍ نقطيّ حقيقيّ: PNRaster.surface (مهارة «التحليل النقطيّ»)، لا L.heatLayer.`,
      'أدوات قياس: بوليلاين → turf.length(line,{units:"kilometers"}).toFixed(2)+" كم". بوليغون → (turf.area(poly)/1e6).toFixed(3)+" كم²".',
      'طبقات أساس: var layerControl=L.control.layers({"خرائط Google":googleStreets,"أقمار صناعيّة":googleSat},{"طبقتي":overlay}).addTo(map).',
      'مهمّ — واجهة عنصر الطبقات (L.control.layers): الدوالّ المتاحة فقط هي addBaseLayer(layer,name) و addOverlay(layer,name) و removeLayer(layer). لا توجد دالّة refresh()/update()/reload() — لا تستدعِها أبداً. لتحديث الطبقات: أضِف/أزِل الطبقة من العنصر بهذه الدوالّ، أو اعرض/أخفِ الطبقة بـ map.addLayer/removeLayer مباشرةً. وعموماً لا تستدعِ أيّ دالّة لست متأكّداً من وجودها في Leaflet.',
    ].join('\n'),
  },

  exportPrint: {
    name: 'التصدير والطباعة',
    keywords: ['تصدير','export','PDF','طباعة','print','تحميل','download','صورة','image','CSV','Excel','ملف','مشاركة','share','GeoJSON','screenshot'],
    instructions: [
      '— مهارة: التصدير والطباعة —',
      `CSV: إن توفّر Papa ← Papa.unparse(data)، وإلّا يدوي: cols.join(",")+rows.map(r=>vals.join(",")).join("\\n"). → new Blob(["\\uFEFF"+csv],{type:"text/csv"}) → URL.createObjectURL → a.click(). ضمّن: <script src="${CDN.papaparse}"></script>.`,
      `صورة PNG: ضمّن <script src="${CDN.html2canvas}"></script>. html2canvas(document.querySelector("#target")).then(c=>{const a=document.createElement("a");a.download="export.png";a.href=c.toDataURL();a.click()}).`,
      `PDF: ضمّن أيضاً <script src="${CDN.jspdf}"></script>. html2canvas(el).then(c=>{const pdf=new jspdf.jsPDF();pdf.addImage(c.toDataURL("image/jpeg"),0,0,210,c.height*210/c.width);pdf.save("report.pdf")}).`,
      'GeoJSON: JSON.stringify(featureCollection,null,2) → Blob("application/json") → a.download="data.geojson".',
      'طباعة: @media print { .no-print{display:none!important} body{background:#fff!important;color:#000!important} }. زرّ window.print().',
    ].join('\n'),
  },

  crud: {
    name: 'إدارة السجلات',
    keywords: ['حفظ','save','تعديل','edit','حذف','delete','إدارة','manage','سجل','record','قاعدة','database','CRUD','إضافة','add','مخزون','inventory','أرشيف','archive','عملاء','customers','موظفين','employees','منتجات','products','مشترك','shared','سحاب','cloud','backend','خلفية','يحفظ','تخزين','نموذج تسجيل','طلبات','اشتراك','حجز','booking','يبقى','persist'],
    instructions: [
      '— مهارة: إدارة السجلات (تخزينٌ سحابيّ مشترك + تراجعٌ محلّيّ تلقائيّ) —',
      'لكلّ تطبيقٍ منشورٍ خلفيّةٌ خاصّةٌ ومعزولةٌ على نطاقه عبر REST على /__pn/data (مجموعات = جداول، ووثائق JSON بمعرّفات). استعملها لحفظ أيّ سجلّات/طلبات/نماذج فتبقى محفوظةً ومشتركةً بين كلّ الزوّار (لا على جهازٍ واحد).',
      'ضع طبقة الوصول هذه حرفيّاً — تستعمل الخلفيّة، وتتراجع تلقائيّاً إلى localStorage أثناء المعاينة (حيث الخلفيّة غير متاحة) فيعمل التطبيق في الحالتين دون كسر:',
      "const pn=(c)=>{const B='/__pn/data/'+c,LS='pn_'+c;let mem=null;const ls=()=>{try{return JSON.parse(localStorage.getItem(LS)||'[]')}catch{return mem||(mem=[])}};const sv=a=>{mem=a;try{localStorage.setItem(LS,JSON.stringify(a))}catch{}};return{async list(){try{const r=await fetch(B);if(!r.ok)throw 0;return (await r.json()).items||[]}catch{return ls()}},async get(id){try{const r=await fetch(B+'/'+id);if(!r.ok)throw 0;return (await r.json()).item}catch{return ls().find(x=>x.id===id)}},async add(o){try{const r=await fetch(B,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(o)});if(!r.ok)throw 0;return (await r.json()).item}catch{const a=ls();const it=Object.assign({id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),created:Date.now()},o);a.unshift(it);sv(a);return it}},async update(id,o){try{const r=await fetch(B+'/'+id,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(o)});if(!r.ok)throw 0;return (await r.json()).item}catch{const a=ls();const i=a.findIndex(x=>x.id===id);if(i>-1){a[i]=Object.assign({},a[i],o);sv(a);return a[i]}}},async remove(id){try{const r=await fetch(B+'/'+id,{method:'DELETE'});if(!r.ok)throw 0}catch{const a=ls().filter(x=>x.id!==id);sv(a)}}};};",
      'الاستعمال: const tasks=pn("tasks"); await tasks.add({title:"...",done:false}); const all=await tasks.list(); await tasks.update(id,{done:true}); await tasks.remove(id). كلّ عنصرٍ يأخذ id وcreated تلقائيّاً. استعمل اسم مجموعةٍ وصفيّاً لكلّ نوعِ سجلّ (tasks/clients/orders…).',
      'ملاحظة: داخل معاينة المحرّك الحفظ مؤقّتٌ للجلسة (البيئة معزولة)؛ الحفظ الدائم والمشترك يعمل بعد نشر التطبيق على رابطه. لا تعطّل الأزرار إن فشل الحفظ — الطبقة أعلاه تتكفّل بذلك.',
      'اجعل كلّ العمليّات async/await وحدّث الواجهة بعد كلٍّ منها (renderList). أظهر "لا توجد سجلات" عند الفراغ، مع بحثٍ فوريّ وترتيبٍ وعدّادٍ إجماليّ، وconfirm قبل الحذف.',
      'نسخة احتياطيّة: زرّ تصدير JSON (Blob+download)، وزرّ استيراد (input[type=file]→FileReader→JSON.parse→إضافة عبر pn.add).',
    ].join('\n'),
  },

  layout: {
    name: 'التخطيط المتقدّم',
    keywords: ['تبويب','tab','قائمة جانب','sidebar','modal','نافذة منبثقة','accordion','drawer','بطاقات','cards','wizard','steps','خطوات','تبويبات','أقسام','sections','شريط جانبي'],
    instructions: [
      '— مهارة: التخطيط المتقدّم —',
      'تبويبات: أزرار [data-tab] → document.querySelectorAll(".tab-content").forEach(el=>el.hidden=el.id!==activeId). مؤشّر نشط: border-bottom 2px solid accent.',
      'شريط جانبي: width:280px + transform:translateX(100%) + transition:0.3s. زرّ ☰ لفتح/إغلاق. overlay شفّاف للإغلاق بالنقر خارجه.',
      'Modal: position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,0.5). محتوى centered بـmax-width:500px. إغلاق: نقر الخلفيّة أو Escape أو زرّ ✕.',
      'Accordion: details/summary أو div+click toggle maxHeight. أيقونة ▸ تدور 90° عند الفتح. transition:0.3s.',
      'بطاقات: display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(280px,1fr)). border-radius:12px;box-shadow;padding:20px. hover: translateY(-2px).',
      'Toast: position:fixed;bottom:24px;left:50%;transform:translateX(-50%);. fadeIn→wait 3s→fadeOut→remove.',
    ].join('\n'),
  },

  realtime: {
    name: 'بيانات حيّة',
    keywords: ['حي','live','realtime','تحديث تلقائي','auto refresh','مباشر','polling','ساعة','clock','مؤقت','timer','countdown','عداد'],
    instructions: [
      '— مهارة: بيانات حيّة ومحاكاة —',
      'محاكاة: setInterval(()=>{values=values.map(v=>v*(1+(Math.random()-0.5)*0.1)); updateUI()},3000). badge "🟢 مباشر".',
      'ساعة: setInterval(()=>{el.textContent=new Date().toLocaleTimeString("ar-PS")},1000). عداد تنازلي: const end=Date.now()+ms; raf loop → remaining=end-Date.now(); format MM:SS.',
      'حالة اتصال: نقطة خضراء/حمراء + "متصل"/"غير متصل". addEventListener("online/offline").',
      'Skeleton loading: .skeleton{background:linear-gradient(90deg,#1a1e24 25%,#2b3038 50%,#1a1e24 75%);background-size:200%;animation:shimmer 1.5s infinite} @keyframes shimmer{to{background-position:-200%}}',
    ].join('\n'),
  },

  media: {
    name: 'الوسائط',
    keywords: ['صورة','image','gallery','معرض','فيديو','video','صوت','audio','سحب وإفلات','drag drop','رفع','upload','كاميرا','camera','QR','باركود'],
    instructions: [
      '— مهارة: الوسائط —',
      'معرض صور: grid auto-fill minmax(180px,1fr). نقر → lightbox modal (img بحجم كبير + أسهم سابق/تالي + Escape).',
      'رفع بالسحب: div.dropzone {border:2px dashed var(--border);padding:40px;text-align:center}. ondragover→e.preventDefault()+highlight. ondrop→Array.from(e.dataTransfer.files).forEach(processFile). معاينة: FileReader.readAsDataURL→img.src.',
      'QR: img.src=`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(url)}`. أو canvas-based مع مكتبة.',
      'فيديو مخصّص: <video> + أزرار play/pause + input[type=range] للتقدّم + عرض currentTime/duration.',
    ].join('\n'),
  },

  dataConnectors: {
    name: 'موصّلات البيانات (MCP)',
    keywords: ['API','بيانات خارجية','external data','overpass','OSM','طقس','weather','ارتفاع','elevation','geocode','ترميز جغرافي','REST','endpoint','open data','بيانات مفتوحة','حكومي','census','سكان','population'],
    instructions: [
      '— مهارة: موصّلات البيانات (MCP-style، بلا مفاتيح) —',
      'OpenStreetMap Overpass: const query=`[out:json][timeout:25];(node["amenity"="hospital"](31.5,34.8,32.6,35.6););out body;`; fetch(`https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`).then(r=>r.json()).then(d=>{const fc={type:"FeatureCollection",features:d.elements.filter(e=>e.lat).map(e=>({type:"Feature",geometry:{type:"Point",coordinates:[e.lon,e.lat]},properties:{name:e.tags?.name||"",type:e.tags?.amenity||""}}))}; /* use fc */ }).',
      'طقس Open-Meteo (مجّاني): fetch(`https://api.open-meteo.com/v1/forecast?latitude=31.9&longitude=35.2&current=temperature_2m,relative_humidity_2m,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=Asia/Hebron&forecast_days=7`)',
      'ارتفاع Open-Elevation: fetch(`https://api.open-elevation.com/api/v1/lookup?locations=31.95,35.23|32.22,35.26`)',
      'ترميز جغرافيّ Nominatim: fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(text)}&format=json&limit=5&accept-language=ar`). حدّ: طلب/ثانية.',
      'معالجة الفشل: try/catch حول كلّ fetch. رسالة "⚠ تعذّر تحميل البيانات" مع زرّ "إعادة المحاولة". بيانات بديلة محلّيّة.',
    ].join('\n'),
  },

  arcgis: {
    name: 'موصّل ArcGIS REST',
    keywords: ['arcgis','esri','mapserver','featureserver','imageserver','rest services','rest/services','geomolg','orthophoto','أورثوفوتو','أورثو','خدمة طبقات','خادم طبقات','قسائم','قطع أراضي','مخطط هيكلي','طبقات حكومية'],
    instructions: [
      '— مهارة: موصّل ArcGIS REST (طبقات جغرافيّة حيّة) —',
      'الطريقة الموثوقة والافتراضيّة: جلب كلّ طبقة كـGeoJSON عبر نقطة query (تدعم CORS وتعيد الإسقاط إلى 4326) ورسمها بـLeaflet العاديّ. لا تعتمد على esri featureLayer ولا dynamicMapLayer الافتراضيّ لأنّ نقطة export في خوادم مثل GeoMOLG بلا CORS فتظهر الطبقة فارغة.',
      'لكلّ طبقة: fetch("<serviceUrl>/<MapServer|FeatureServer>/<layerId>/query?where=1%3D1&outFields=*&outSR=4326&returnGeometry=true&f=geojson&resultRecordCount=4000").then(r=>r.json()).then(gj=>{ const lyr=L.geoJSON(gj,{ style:{color:"#E07B39",weight:1.5,fillColor:"#E07B39",fillOpacity:0.2}, pointToLayer:(f,ll)=>L.circleMarker(ll,{radius:5,color:"#E07B39",fillColor:"#F0954F",fillOpacity:0.85,weight:1}), onEachFeature:(f,l)=>{ if(f.properties) l.bindPopup(Object.entries(f.properties).slice(0,12).map(([k,v])=>"<b>"+k+"</b>: "+v).join("<br>")); } }).addTo(map); try{ map.fitBounds(lyr.getBounds()); }catch(e){} });',
      'طبقات نقطيّة/مُبلّطة لا تدعم query (أورثوفوتو صور): استعمل صورة ديناميكيّة فقط: L.esri.dynamicMapLayer({url:"<serviceUrl>/MapServer", f:"image", useCors:false, opacity:0.9}).addTo(map) — f:"image" يحمّلها كصورة مباشرة بلا حاجة CORS.',
      'الإسناد يُدار خادميّاً: outSR=4326 في الاستعلام و f:"image" في الصورة يعيدان الإسقاط تلقائياً من PG1923 (wkid 28191) إلى Web Mercator — لا تحوّل يدويّاً.',
      'عدّة طبقات: ارسم كلّ معرّف بنداء مستقلّ، وأضِف L.control.layers لتبديل الظهور. عالِج فشل الجلب برسالةٍ واضحة وزرّ إعادة. استخدم رابط الخدمة ومعرّفات الطبقات حرفيّاً كما تُعطى.',
    ].join('\n'),
  },

  accessibility: {
    name: 'إمكانيّة الوصول',
    keywords: ['a11y','accessibility','إمكانية الوصول','قارئ شاشة','screen reader','تباين','contrast','لوحة مفاتيح','keyboard','aria','ذوي الاحتياجات'],
    instructions: [
      '— مهارة: إمكانيّة الوصول (a11y) —',
      'دلالات: استخدم <nav>,<main>,<section>,<article>,<aside>,<header>,<footer> بدل <div> أينما ناسب. <button> للأفعال لا <div onclick>.',
      'ARIA: aria-label لأزرار الأيقونات، aria-live="polite" للتحديثات الحيّة، role="alert" للأخطاء، aria-expanded للقوائم.',
      'لوحة المفاتيح: tabindex="0" للعناصر التفاعليّة. مفتاح Escape يغلق modals. Enter/Space يُفعّل الأزرار. focus-visible outline.',
      'تباين: نصّ #C8CDD4 على خلفيّة #0A0B0D = نسبة >7:1. أزرار accent كبيرة بما يكفي. حجم خطّ ≥14px.',
    ].join('\n'),
  },

  // مهارة التصميم المميّز — مقتبسة ومُكيَّفة من Anthropic frontend-design
  design: {
    name: 'التصميم المميّز',
    keywords: ['تصميم','design','واجهة','ui','ux','عصري','modern','أنيق','احترافي','هوية','identity','جمالي','جميل','شكل','لوك','look','aesthetic','landing','صفحة هبوط','بورتفوليو','portfolio','ستايل','style','ثيم'],
    instructions: [
      '— مهارة: التصميم المميّز (هوية بصريّة لا تبدو مُولّدة آليّاً) —',
      'اعمل كمدير تصميم: اتّخذ قراراتٍ مقصودةً خاصّةً بموضوع التطبيق (صناعته ومفرداته البصريّة) بدل القوالب العامّة. «اصرف جرأتك في مكانٍ واحد»: أبرِز عنصراً واحداً مميّزاً وأبقِ ما حوله هادئاً منضبطاً، واحذف أيّ زينةٍ لا تخدم الهدف.',
      'تجنّب أكثر الأنماط التي تفضح التوليد الآليّ: خلفيّة كريميّة (#F4F1EA) مع لمسة طينيّة (#D97757)؛ أسود شبه تامّ مع لمسةٍ أخضر/أحمر فاقعٍ واحد؛ تقطيع كلّ المحتوى إلى بطاقاتٍ متطابقةٍ بنفس نصف القطر ونفس الظلّ الرماديّ الناعم؛ أوشحة تدرّجٍ كزينة؛ إيبرو ALL-CAPS متباعدٌ فوق كلّ عنوان؛ ربط ميتا بنقاطٍ وسطيّة («أ · ب · ج»)؛ علامة «→» في نهاية الأزرار؛ أرقام 01/02/03 إلّا إن كان المحتوى تسلسلاً فعليّاً.',
      'الطباعة تحمل الشخصيّة: عائلةٌ واحدة أو اثنتان واضحتا التمييز، ومقياسٌ طباعيّ متعمّد بأوزانٍ مقصودة؛ ولا تُبرِز كلمةً واحدةً في العنوان بلونٍ أو مائل. اجعل طول السطر أقلّ من 80 محرفاً.',
      'البنية معلومةٌ لا زينة: الحدود والفواصل والترقيم تُستعمَل فقط حين تنقل معنى. الحركة باعتدال: لحظةٌ واحدةٌ منسّقةٌ عند التحميل أفضل من تأثيراتٍ مبعثرة، والحركة التي تستجيب لفعل المستخدم مُرحَّبٌ بها؛ احترم prefers-reduced-motion.',
      'الكتابة جزءٌ من التصميم: صوتٌ فعّال، وأسماء بلغة المستخدم، وأزرارٌ تقول ما سيحدث بالضبط («احفظ التغييرات» لا «إرسال»)، وحالات الفراغ/الخطأ توجيهٌ لا مزاج.',
      'قبل الكود: ضع لوحةً مختصرة (4–6 ألوانٍ مسمّاة + الخطوط + مفهوم تخطيط) ثمّ راجِعها — لو أيّ جزءٍ يشبه ما ستنتجه لأيّ طلبٍ مشابه، غيّره واجعله خاصّاً بهذا الطلب.',
      'مفرداتُ أنماطٍ بصريّة — اختَر نمطاً واحداً يناسب موضوع التطبيق والتزِم بسماته (ألوان/حواف/ظلال/حركة) بثباتٍ عبر الواجهة: Swiss/Minimalism (لوحات ووثائق مؤسّسيّة) · Glassmorphism زجاجيّ (SaaS ولوحات فاخرة) · Neubrutalism جريء (علامات شبابيّة/إبداعيّة) · Bento Grid (لوحات وصفحات منتج) · Aurora/تدرّجات (إبداع وعلامات) · Dark OLED (برمجة/ترفيه) · Data-Dense (ذكاء أعمال/تحليلات) · Editorial/Swiss Modernism (مؤسّسيّ وتحريريّ) · Flat (تطبيقات عابرة للمنصّات) · 3D/Hyperrealism (عرض منتجات/ألعاب) · Claymorphism (تعليم/أطفال) · Kinetic Typography (أبطال تسويقيّة) · Parallax Storytelling (قصص علامة) · Cyberpunk/Retro-Futurism (ألعاب/كريبتو/تقنية) · Organic Biophilic (صحّة/استدامة) · Micro-interactions (موبايل/إنتاجيّة). ضمن ذلك: تباين WCAG AA ودعم RTL كاملاً.',
    ].join('\n'),
  },

  // مهارة الثيمات — لوحات ألوان احترافيّة جاهزة (مقتبسة من Anthropic theme-factory)
  themes: {
    name: 'ثيمات الألوان',
    keywords: ['ثيم','theme','ألوان','palette','لون','colors','تدرج','داكن','dark','فاتح','light','هوية بصرية','نمط ألوان','لوحة ألوان','scheme','خطوط','fonts'],
    instructions: [
      '— مهارة: ثيمات ألوانٍ احترافيّة جاهزة —',
      'اختر لوحةً تناسب موضوع التطبيق وعرّفها كمتغيّرات CSS في :root (خلفيّة/سطح/نصّ/تمييز/دلالات) والتزم بها في كلّ مكان. لوحاتٌ جاهزة (الأساس · التمييز · داكن · فاتح):',
      '• ابتكار تقنيّ: #0066FF · #00FFFF · #1E1E1E · #FFFFFF — للتقنية والذكاء الاصطناعيّ.',
      '• أعماق المحيط: #1A2332 · #2D8B8B · #A8DADC · #F1FAEE — هادئٌ احترافيّ.',
      '• ساعة ذهبيّة: #F4A900 · #C1666B · #4A403A · #D4B896 — دافئٌ راقٍ.',
      '• غروب بوليفارد: #E76F51 · #F4A261 · #264653 · #E9C46A — نابضٌ ودود.',
      '• مجرّة منتصف الليل: #4A4E8F · #A490C2 · #2B1E3E · #E6E6FA — عصريٌّ أنيق.',
      '• مظلّة الغابة: #2D4A2B · #A4AC86 · #FAF9F6 · #7D8471 — طبيعيٌّ هادئ.',
      '• حديقة نباتيّة: #4A7C59 · #F9A620 · #B7472A · #F5F3ED — حيويٌّ عضويّ.',
      '• بساطةٌ حديثة: #36454F · #708090 · #FFFFFF · #D3D3D3 — رسميٌّ نظيف.',
      '• صقيع قطبيّ: #4A6FA5 · #D4E4F7 · #FAFAFA · #C0C0C0 — خفيفٌ أنيق.',
      '• وردة الصحراء: #B87D6D · #D4A5A5 · #5D2E46 · #E8D5C4 — ناعمٌ راقٍ.',
      'خطوط مقترحة (Google Fonts): عناوين Tajawal/Cairo للعربيّة، وInter/Manrope للّاتينيّة. يمكنك توليد لوحةٍ مخصّصةٍ متناسقةٍ إن لم تناسب أيٌّ منها، مع ضمان تباين WCAG AA.',
    ].join('\n'),
  },

  // مهارة الحركة — أنيميشن واعٍ ومنضبط
  motion: {
    name: 'الحركة والانتقالات',
    keywords: ['حركة','انيميشن','أنيميشن','animation','transition','انتقال','تأثير','effect','تمرير','scroll','parallax','بارالاكس','reveal','ظهور متدرج','micro','hover','تحريك','motion'],
    instructions: [
      '— مهارة: الحركة والانتقالات (بذوقٍ واعتدال) —',
      'المبدأ: لحظةٌ واحدةٌ منسّقةٌ عند التحميل، أو كشفٌ واحدٌ، أفضل من تأثيراتٍ مبعثرة. الحركة التي تستجيب لفعل المستخدم (فتح/تأكيد/توسيع) مُرحَّبٌ بها. التزِم دائماً: @media (prefers-reduced-motion: reduce){*{animation:none!important;transition:none!important}}.',
      'CSS أوّلاً: transition:transform .2s, opacity .2s للأزرار والبطاقات؛ و@keyframes للظهور (fade/slide/scale) بمنحنى cubic-bezier لطيف. حرّك transform وopacity فقط للأداء (تجنّب تحريك left/top/width).',
      'كشفٌ عند التمرير بلا مكتبة: const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add("in");io.unobserve(e.target)}}),{threshold:.15}); document.querySelectorAll(".reveal").forEach(el=>io.observe(el)); مع .reveal{opacity:0;transform:translateY(16px);transition:.6s} .reveal.in{opacity:1;transform:none}.',
      `جاهز (اختياريّ): animate.css عبر <link rel="stylesheet" href="${CDN.animateCSS}"> ثمّ class="animate__animated animate__fadeInUp".`,
      `تتابعٌ متقدّم لمشهدٍ واحدٍ مهمّ فقط (اختياريّ): GSAP عبر <script src="${CDN.gsap}"></script> ثمّ gsap.from(".item",{y:24,opacity:0,stagger:.08,duration:.6,ease:"power2.out"}).`,
      `احتفاءٌ بنجاحٍ مهمّ: <script src="${CDN.confetti}"></script> ثمّ confetti({particleCount:120,spread:70}).`,
    ].join('\n'),
  },

  // مهارة 3D — خرائط تضاريس ومجسّمات (بلا مفاتيح)
  map3d: {
    name: 'خرائط ومجسّمات 3D',
    keywords: ['3d','ثلاثي الأبعاد','ثلاثيّ الأبعاد','تضاريس','terrain','مجسم','مجسّم','كرة أرضية','globe','مبانٍ','مباني','extrusion','بثق','dem','ارتفاعات','ثري دي','three','maplibre','منظور','pitch','tilt','ميلان'],
    instructions: [
      '— مهارة: خرائط ومجسّمات ثلاثيّة الأبعاد (بلا مفاتيح) —',
      `خريطة 3D بتضاريس حقيقيّة (MapLibre GL): ضمّن <link href="${CDN.maplibreCSS}" rel="stylesheet"><script src="${CDN.maplibre}"></script>. ثمّ:`,
      'const map=new maplibregl.Map({container:"map",center:[35.23,31.95],zoom:11,pitch:62,bearing:-18,maxPitch:85,style:{version:8,sources:{osm:{type:"raster",tiles:["https://a.tile.openstreetmap.org/{z}/{x}/{y}.png","https://b.tile.openstreetmap.org/{z}/{x}/{y}.png"],tileSize:256,attribution:"© OpenStreetMap"},dem:{type:"raster-dem",tiles:["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],encoding:"terrarium",tileSize:256,maxzoom:13}},layers:[{id:"osm",type:"raster",source:"osm"},{id:"hills",type:"hillshade",source:"dem"}],terrain:{source:"dem",exaggeration:1.5},sky:{}}}); map.addControl(new maplibregl.NavigationControl({visualizePitch:true}));',
      'طبقات/مبانٍ مبثوقة (fill-extrusion) من GeoJSON فيه خاصيّة ارتفاع: map.on("load",()=>{map.addSource("b",{type:"geojson",data:fc}); map.addLayer({id:"b3d",type:"fill-extrusion",source:"b",paint:{"fill-extrusion-color":"#E07B39","fill-extrusion-height":["get","height"],"fill-extrusion-base":0,"fill-extrusion-opacity":.85}})});',
      `مشاهد 3D عامّة (Three.js r128 — كرة أرضيّة/تصوّر بيانات): ضمّن <script src="${CDN.three}"></script>. أنشئ scene + PerspectiveCamera + WebGLRenderer({antialias:true})؛ أضِف AmbientLight + DirectionalLight؛ ادفع الرسم بـrequestAnimationFrame مع mesh.rotation.y+=0.003؛ وعالِج تغيّر الحجم (camera.aspect=w/h; camera.updateProjectionMatrix(); renderer.setSize(w,h)). للكرة: SphereGeometry + MeshPhongMaterial بخامة.`,
      'أداء: حمّل maplibre/three فقط عند الحاجة الفعليّة لـ3D؛ وللخرائط ثنائيّة الأبعاد العاديّة استعمل Leaflet كالمعتاد.',
    ].join('\n'),
  },

  // مهارة الرسوم المتقدّمة — ECharts لما يعجز Chart.js
  chartsAdvanced: {
    name: 'رسوم بيانيّة متقدّمة',
    keywords: ['echarts','حراري','heatmap','treemap','شجري','sankey','تدفق','سانكي','gauge','عداد قياس','جيدج','قمع','funnel','candlestick','شمعة','شموع','شبكة علاقات','graph','network','مبعثر ضخم','مخطط متقدم','تريماب','sunburst','boxplot'],
    instructions: [
      '— مهارة: رسوم بيانيّة متقدّمة (Apache ECharts 5) —',
      `استعملها لما تعجز Chart.js. ضمّن <script src="${CDN.echarts}"></script>. ثمّ const chart=echarts.init(document.getElementById("c"),null,{renderer:"canvas"}); chart.setOption(option); window.addEventListener("resize",()=>chart.resize());`,
      'أنواعٌ قويّة: heatmap (+visualMap)، treemap، sankey (nodes+links)، gauge (عدّادات)، funnel (قمع)، graph (شبكة علاقات force)، candlestick (شموع ماليّة)، sunburst، boxplot، scatter ضخم.',
      'Sankey: {series:[{type:"sankey",data:[{name:"أ"},{name:"ب"},{name:"ج"}],links:[{source:"أ",target:"ب",value:10},{source:"ب",target:"ج",value:6}],emphasis:{focus:"adjacency"}}]}.',
      'Gauge: {series:[{type:"gauge",progress:{show:true},max:100,data:[{value:72,name:"الإنجاز"}]}]}.',
      'Heatmap: {tooltip:{},grid:{height:"60%"},xAxis:{type:"category",data:xs},yAxis:{type:"category",data:ys},visualMap:{min:0,max:100,calculable:true,orient:"horizontal",left:"center",bottom:"2%"},series:[{type:"heatmap",data:[[0,0,45],[1,0,80]]}]}.',
      'التصميم: color:[ألوان التطبيق]، backgroundColor:"transparent"، textStyle:{color:"#C8CDD4"}، ومحاور خافتة. تحديثٌ حيّ: chart.setOption({series:[{data:newData}]}).',
    ].join('\n'),
  },

  // مهارة الطوبولوجيا المتقدّمة — JSTS (منفذ JTS) لعمليّاتٍ هندسيّةٍ قويّة يصعب على Turf ضمانها
  topology: {
    name: 'التحليل المكانيّ المتقدّم (JSTS)',
    keywords: ['اتحاد','union','تقاطع','intersection','فرق هندسي','difference','symmetric','طوبولوجيا','topology','تبسيط مضلع','simplify','تصحيح هندسة','صلاحية هندسة','geometry valid','دمج مضلعات','merge polygons','علاقة مكانية','spatial relation','مغلف محدب','convex hull','overlay','jsts','طبقات متراكبة','تراكب'],
    instructions: [
      '— مهارة: التحليل المكانيّ المتقدّم والطوبولوجيا (JSTS) —',
      `استعملها للعمليّات الهندسيّة القويّة التي يصعب على Turf ضمانها على المضلّعات المعقّدة/المتعدّدة. ضمّن <script src="${CDN.jsts}"></script> (المتغيّر العامّ jsts). حوّل بين GeoJSON وهندسة JSTS:`,
      'const reader=new jsts.io.GeoJSONReader(), writer=new jsts.io.GeoJSONWriter(); const a=reader.read(geojsonA.geometry), b=reader.read(geojsonB.geometry);',
      'عمليّات التراكب: a.union(b) اتحاد · a.intersection(b) تقاطع · a.difference(b) فرق · a.symDifference(b). النتيجة → writer.write(result) تُعيد هندسة GeoJSON ترسمها بـL.geoJSON({type:"Feature",geometry:result}).',
      'اتحاد طبقةٍ كاملةٍ بثبات: const geoms=features.map(f=>reader.read(f.geometry)); const merged=new jsts.operation.union.UnaryUnionOp(new jsts.geom.GeometryFactory().createGeometryCollection(geoms)).union();',
      'تصحيح هندسة غير صالحة: if(!g.isValid()) g=g.buffer(0);. تبسيطٌ يحفظ الطوبولوجيا: jsts.simplify.TopologyPreservingSimplifier.simplify(g, tolerance).',
      'علاقات مكانيّة دقيقة: a.contains(b) · within · crosses · overlaps · touches · intersects · disjoint. ومغلّف محدب: g.convexHull().',
      'ملاحظة مهمّة: buffer/المسافات في JSTS بوحدات إحداثيّات المدخل (درجات لـlat/lon) — للقياسات المتريّة (مساحة/مسافة/محيط بالمتر) ابقَ على Turf؛ واستعمل JSTS للطوبولوجيا والـoverlay القويّ وتصحيح الهندسة.',
    ].join('\n'),
  },

  // مهارة تحليل التضاريس بالمتصفّح — بديلٌ خفيف لـWhiteboxTools بلا خادم
  terrain: {
    name: 'تحليل التضاريس (DEM)',
    keywords: ['تضاريس','terrain','ارتفاع رقمي','نموذج ارتفاع','dem','hillshade','تظليل تضاريسي','ميل','slope','انحدار','اتجاه المنحدر','aspect','كنتور','contour','خطوط كنتور','منحنيات تسوية','isolines','تحليل تضاريس','استواء'],
    instructions: [
      '— مهارة: تحليل التضاريس بالمتصفّح (DEM → hillshade/slope/aspect/كنتور) —',
      'إن كان الـDEM صورةً من مكتبة PalNovaa (مرفقاً بمعرّف) — وهو الغالب — فاستعمل PNRaster ولا تقرأ الملفّ الخام: const r=await PNRaster.open(slug,{status:"#s"}); r.addTo(map); ثمّ const a=await r.analyze("hillshade"|"slope"|"aspect",{azimuth,altitude,zFactor}); a.addTo(map); وضع a.legend({title:"الميل",unit:"درجة"}) في الواجهة واعرض a.stats (min/max/mean). الحساب بدقّة الشاشة من نسخٍ مصغّرة فهو فوريّ، وحجم الخليّة متريٌّ مصحَّح تلقائيّاً. مقطعٌ طوليّ: await r.profile(latlngs) ⇒ [{d,v}] وارسمه بـChart.js. فئات الميل: r.analyze("slope") ثمّ classify على a.values أو r.analyze("classify",{breaks:[5,15,30],colors:[...]}) على الارتفاع.',
      'لملفّ DEM خارجيّ صغير فقط (ليس من المكتبة): نقرأ الشبكة ونحسب بنافذة 3×3 (Horn) ونرسمها طبقة.',
      `قراءة DEM خارجيّ: ضمّن <script src="${CDN.georaster}"></script> ثمّ fetch(demUrl).then(r=>r.arrayBuffer()).then(parseGeoraster).then(g=>{ const z=g.values[0]; const W=g.width,H=g.height,cs=g.pixelWidth; const bounds=[[g.ymin,g.xmin],[g.ymax,g.xmax]]; const nd=g.noDataValue; /* احسب ثمّ ارسم */ });`,
      'جوار آمن: const at=(r,c)=>{const v=z[Math.min(H-1,Math.max(0,r))][Math.min(W-1,Math.max(0,c))]; return v===nd?0:v;};',
      'المشتقّات (Horn): dzdx=((at(r-1,c+1)+2*at(r,c+1)+at(r+1,c+1))-(at(r-1,c-1)+2*at(r,c-1)+at(r+1,c-1)))/(8*cs); dzdy=((at(r+1,c-1)+2*at(r+1,c)+at(r+1,c+1))-(at(r-1,c-1)+2*at(r-1,c)+at(r-1,c+1)))/(8*cs);',
      'الميل: slopeDeg=Math.atan(Math.hypot(dzdx,dzdy))*180/Math.PI. الاتّجاه: let a=Math.atan2(dzdy,-dzdx)*180/Math.PI; const aspect=(a<0?a+360:a). التظليل: const AZ=(360-315+90)*Math.PI/180,ALT=45*Math.PI/180,s=Math.atan(Math.hypot(dzdx,dzdy)),asp=Math.atan2(dzdy,-dzdx); const hs=255*Math.max(0,Math.sin(ALT)*Math.cos(s)+Math.cos(ALT)*Math.sin(s)*Math.cos(AZ-asp));',
      'العرض: أنشئ <canvas> بحجم W×H، املأ ImageData (رماديّ hs للتظليل، تدرّج لونيّ للميل/الاتّجاه)، ثمّ L.imageOverlay(canvas.toDataURL(),bounds,{opacity:0.85}).addTo(map); map.fitBounds(bounds). زرّ لتبديل الطبقة (تظليل/ميل/اتّجاه).',
      `الكنتور: ضمّن <script src="${CDN.d3}"></script>. مع PNRaster: const g=await r.read({maxSize:600}); flat=g.bands[0] (NaN = لا بيانات)، وW=g.width,H=g.height والإحداثيّات من g.bounds [[s,w],[n,e]]. وللخارجيّ: flat=[].concat(...z); const lines=d3.contours().size([W,H]).thresholds(d3.range(min,max,step))(flat). حوّل إحداثيّات الشبكة إلى جغرافيّة: lng=g.xmin+col*g.pixelWidth, lat=g.ymax-row*g.pixelHeight، ثمّ ارسمها L.geoJSON(reprojected,{style:{color:"#E07B39",weight:1}}).addTo(map) مع label للارتفاع.`,
      'دقّة متريّة: إن كان الـDEM بالدرجات (lat/lon) فحجم الخليّة بالأمتار ≈ g.pixelWidth*111320*cos(خط العرض) لنتائج ميلٍ واقعيّة؛ للتظليل البصريّ القيمة التقريبيّة تكفي. أداء: للشبكات الكبيرة احسب مرّةً وخزّن، أو صغّر العيّنة.',
    ].join('\n'),
  },

  // مهارة التحليل النقطيّ (Raster) — أسطحٌ حقيقيّة بقيم خلايا بدل «الهيتماب» البصريّ
  rasterAnalysis: {
    name: 'التحليل النقطيّ (Raster)',
    keywords: ['راستر','raster','نقطي','نقطيّ','استيفاء','interpolation','interpolate','idw','kriging','كريغ','سطح','surface','كثافة النواة','kernel density','kde','كثافة','density','hotspot','بؤر','مسافة إقليدية','euclidean','proximity','قرب','بعد عن','المسافة عن','ملاءمة','suitability','تراكب موزون','weighted overlay','إعادة تصنيف','reclass','reclassify','جبر الخرائط','map algebra','raster calculator','خلايا','grid','شبكة خلايا','تحليل مكاني متقدم','خريطة حرارية','حراري','heatmap','heat map','geotiff'],
    instructions: [
      '— مهارة: التحليل النقطيّ بمُصيِّرٍ حقيقيّ (PNRaster) —',
      'قاعدةٌ إلزاميّة: أيّ نتيجة تحليلٍ «سطحيّة» (استيفاء قيم، كثافة، مسافة/قرب، ملاءمة، جبر خرائط، إعادة تصنيف) تُبنى شبكةَ خلايا حقيقيّة بقيمٍ فعليّة عبر PNRaster — لا L.heatLayer ولا دوائر شفّافة ولا تدرّجات وهميّة. L.heatLayer مسموحٌ فقط لتأثيرٍ بصريّ يطلبه المستخدم صراحةً.',
      `التضمين: <script src="${PN_RASTER}"></script> بعد leaflet.js. كلّ دوالّه غير متزامنة (await) والحساب الثقيل في Web Worker تلقائيّاً.`,
      'السطح من بيانات متّجهة (GeoJSON FeatureCollection أو [{lat,lng,value}]):',
      '  const s=await PNRaster.surface(fc,{method:"idw", field:"اسم_الحقل_الرقمي", cellSize:100, power:2, neighbors:12, mask:boundaryGeoJSON, title:"تركيز النترات", unit:"ملغ/لتر", status:"#status"});',
      '  الطرق: "idw" استيفاء بالمسافة العكسيّة (يحتاج field) · "nearest" أقرب جار · "kde" كثافة نواة رباعيّة (لكلّ كم²؛ radius بالمتر اختياريّ — تلقائيّ إن غاب؛ field اختياريّ كوزن) · "count" عدد النقاط في كلّ خليّة · "distance" مسافة إقليديّة بالمتر إلى نقاط/خطوط/مضلّعات (maxDist اختياريّ).',
      '  الدقّة: cellSize بالمتر (اختر حسب النطاق: 25–100 م لمدينة، 100–500 م لمحافظة) أو maxSize (عدد الخلايا في أكبر بُعد، الافتراضيّ 400). mask = مضلّع حدود يقصّ السطح عليه (محافظة/بلديّة) — استعمله دائماً إن توفّرت حدود منطقة الدراسة.',
      'النتيجة s (نفس الواجهة لكلّ تحليل، ومنها نتائج r.analyze على صور GeoTIFF):',
      '  s.addTo(map); layerControl.addOverlay(s.layer,"اسم الطبقة"); map.fitBounds(s.grid.bounds);',
      '  s.legend() → عنصر DOM لأسطورةٍ متدرّجة (ضعه في لوحة ثابتة على الخريطة) · s.stats → {min,max,mean,std,count,area_km2,histogram[]} اعرضها في لوحة + مدرّجاً بـChart.js من s.stats.histogram.',
      '  s.inspect(map) → النقر يُظهر قيمة الخليّة الفعليّة · s.valueAt(latlng) · s.format(v) نصٌّ منسّق بالوحدة.',
      '  s.setStyle({ramp:"viridis"|"magma"|"density"|"distance"|"suitability"|"rdylgn"|"terrain"|"blues"|"heat", range:[lo,hi], opacity}) يعيد التلوين بلا إعادة حساب — وفّر قائمة تدرّجات + منزلق شفافيّة.',
      '  تصنيف: const c=s.classify(5,{method:"quantile"|"equal"}) أو s.classify([10,20,40],{labels:["منخفض","متوسّط","مرتفع","مرتفع جداً"],colors:[…]}) → c.addTo(map); c.classes=[{label,color,count,area_km2,pct}] اعرضها جدولاً (المساحة كم² والنسبة %). احذف الطبقة السابقة قبل إضافة الجديدة: s.remove().',
      '  تصدير: s.toGeoTIFF("اسم") ينزّل GeoTIFF حقيقيّاً (Float32، EPSG:3857) يفتح في QGIS/ArcGIS — أضِف زرّ «تنزيل GeoTIFF» دائماً لنتائج التحليل.',
      'جبر الخرائط: const d=PNRaster.calc([a,b],(x,y)=>x-y,{title:"الفرق",unit:"م"}) (تُواءَم الشبكات تلقائيّاً على شبكة الأولى؛ لنتائج متطابقة مرّر نفس الشبكة: const g=PNRaster.grid(bounds,{cellSize:100}) ثمّ {grid:g} لكلّ surface).',
      'الملاءمة (تراكب موزون 0–100): const roads=await PNRaster.surface(roadsFC,{method:"distance",grid:g}); const slope=await dem.analyze("slope"); const suit=PNRaster.overlay([{r:roads,weight:2,invert:true},{r:slope,weight:3,invert:true},{r:pop,weight:1}],{title:"ملاءمة الموقع"}); suit.addTo(map); ثمّ suit.classify([40,60,80],{labels:["غير ملائم","ضعيف","جيّد","ممتاز"]}). invert:true حين تكون القيمة الأقلّ أفضل.',
      'الواجهة: اعرض أثناء الحساب حالةً (status) ولا تجمّد الصفحة؛ لوحةُ تحكّمٍ للطريقة/الحقل/حجم الخليّة/نصف القطر مع زرّ «احسب»؛ عند الخطأ (حقلٌ غير رقميّ مثلاً) اعرض رسالة الخطأ لا تفشل بصمت.',
    ].join('\n'),
  },

  // مهارة تطبيق متعدّد الصفحات — توجيهٌ داخليّ في ملفٍّ واحد
  multipage: {
    name: 'تطبيق متعدّد الصفحات',
    keywords: ['صفحات','متعدد الصفحات','multi-page','multipage','صفحة فرعية','صفحات فرعية','روابط داخلية','تنقل بين','توجيه','routing','router','قائمة تنقل','ربط صفحات','عدة صفحات','أقسام الموقع','موقع من صفحات'],
    instructions: [
      '— مهارة: تطبيقٌ متعدّد الصفحات (توجيهٌ داخليّ في ملفٍّ واحد) —',
      'المحرّك يبني ملفّاً واحداً، لكن يمكن أن يحوي عدّة «صفحات» مترابطة عبر توجيهٍ بالـhash — يعمل على الرابط الدائم /pe دون أيّ خادم.',
      'البنية: اجعل كلّ صفحة <section data-route="home"> ... </section> (home/map/reports/about…)، وأخفِ كلّ الأقسام إلّا المطابقة للمسار. شريط تنقّل ثابت (header أو sidebar) ظاهرٌ في كلّ الصفحات بروابط <a href="#/about">.',
      'الراوتر: function render(){const r=location.hash.replace("#/","")||"home"; document.querySelectorAll("[data-route]").forEach(s=>s.hidden=s.dataset.route!==r); document.querySelectorAll("nav a").forEach(a=>a.classList.toggle("active",a.getAttribute("href")==="#/"+r)); window.scrollTo(0,0); onRoute&&onRoute(r);} window.addEventListener("hashchange",render); render();',
      'كلّ صفحة لها عنوانها ومحتواها المستقلّ (خريطة/جدول/نموذج/لوحة…)، والروابط بينها عبر href="#/<route>". أضِف عنوان المستند حسب الصفحة إن أردت.',
      'الخرائط داخل الصفحات: هيّئ خريطة الصفحة عند أوّل دخولٍ لها (lazy) أو استدعِ map.invalidateSize() بعد إظهار قسمها، وإلّا تظهر رماديّةً لأنّها هُيّئت وهي مخفيّة.',
    ].join('\n'),
  },

  // الحسابات — حساباتٌ خاصّة بكلّ تطبيق (شاشته وهويّته) أو الدخول بحساب PalNovaa + بياناتٌ بصلاحيّات
  auth: {
    name: 'تسجيل الدخول والحسابات (حساباتٌ خاصّة بالتطبيق)',
    keywords: ['تسجيل دخول','تسجيل الدخول','دخول','login','log in','sign in','signin','حساب','حسابات','مستخدم','مستخدمين','users','user','auth','عضوية','أعضاء','اشتراك','تسجيل','register','signup','ملفي','الملف الشخصي','profile','لوحة المستخدم','بياناتي','خاص بكل مستخدم','صلاحيات','permissions','منشوراتي','طلباتي','حجوزاتي','مفضلتي','favorites','بوابة','portal','كلمة مرور','كلمة المرور'],
    instructions: [
      '— مهارة: تسجيل الدخول والحسابات —',
      'إن قالت «قرارات المستخدم» «بلا تسجيل دخول» فتجاهل هذه المهارة كلّها.',
      'التحميل (مرّةً واحدة في <head>):  <script src="https://palnovaa.com/pn-auth.js"></script>  ← يعرّف window.PN. لا تبنِ تخزين كلمات مرورٍ بنفسك ولا Firebase/Supabase: الحساباتُ تُحفَظ مشفّرةً على الخادم عبر PN.',
      'الوضع الافتراضيّ (ما لم تقل «قرارات المستخدم» «الدخول بحساب PalNovaa»): حساباتٌ خاصّة بالتطبيق بشاشة دخولٍ يرسمها التطبيق نفسه — باسمه وشعاره وألوانه. ممنوعٌ ذكرُ «PalNovaa» في أيّ نصٍّ أو زرٍّ أو شعارٍ في الواجهة.',
      'الواجهة (كلّها async، والأخطاء تحمل e.code وe.message عربيّةً جاهزة للعرض تحت النموذج):',
      '  const me = await PN.auth.ready;                     // {id,name,email,role,profile} أو null — انتظره قبل رسم الواجهة',
      '  await PN.auth.signUp({ email, password, name, profile:{ phone, city, org, … } })   // حقولُ التسجيل الإضافيّة = ما اختاره المستخدم في قراراته',
      '  await PN.auth.signIn({ email, password }) · PN.auth.logout() · PN.auth.onChange(u=>render(u))',
      '  await PN.auth.requestReset(email) ثمّ await PN.auth.confirmReset({ email, code, password })   // «نسيت كلمة المرور»: رمزٌ من 6 أرقام يصل البريد باسم التطبيق',
      '  await PN.auth.updateProfile({ name, profile })      // صفحة «حسابي»',
      '  الأدوار: me.role — أوّلُ حسابٍ في التطبيق "admin". للمدير: await PN.auth.admin.listUsers() · PN.auth.admin.setRole(id,"admin"|"user"|"<دور>") · PN.auth.admin.setDisabled(id,true)',
      'شاشة الدخول (إلزاميّ حين يُطلب الدخول): بطاقةٌ أنيقة في منتصف الشاشة أو نصفٌ بصريّ + نصفُ نموذج، بشعار التطبيق واسمه، وتبويبان «تسجيل الدخول / حسابٌ جديد»، وحقولٌ بـlabel واضح، وإظهار/إخفاء كلمة المرور، وزرٌّ يعرض حالة التحميل ويمنع النقر المزدوج، ورسالةُ الخطأ e.message تحت النموذج، ورابط «نسيت كلمة المرور؟» يفتح خطوتين (البريد ← الرمز وكلمة المرور الجديدة). Enter يرسل النموذج.',
      'البيانات (سحابيّة دائمة، معزولةٌ لكلّ تطبيق):',
      '  PN.data.private("notes")  ← لكلّ مستخدمٍ وحده (طلباتي، مفضّلتي، مسوّداتي) — تتطلّب دخولاً.',
      '  PN.data.shared("posts")   ← مشتركة يراها الجميع؛ ما يُنشئه مستخدمٌ مسجَّل يُوسَم بمالكه فلا يعدّله غيرُه (العنصر يحمل _owner و_mine).',
      '  الدوالّ: list({mine:true?}) · get(id) · add(obj) · update(id,patch) · set(id,obj) · remove(id). الأخطاء e.code: unauthenticated | forbidden.',
      'أنماطٌ إلزاميّة:',
      '  • الشريط العلويّ: اسمُ المستخدم (وأوّل حرفٍ منه دائرةً) + قائمة «حسابي / خروج» حين يكون مسجَّلاً، وزرّ «تسجيل الدخول» حين لا يكون.',
      '  • الصفحات المحميّة: if(!PN.auth.user){ showAuth(); return; } — شاشةُ الدخول نفسها لا تحويلٌ مفاجئ؛ وبعد الدخول عُد للصفحة المطلوبة.',
      '  • واجهاتُ المدير (لوحة الإدارة، إدارة المستخدمين) تظهر فقط إن me.role==="admin" — وتذكّر أنّ هذا إخفاءٌ في الواجهة؛ حمايةُ الكتابة الحقيقيّة هي ملكيّةُ العناصر في PN.data.',
      '  • أظهر أزرار التعديل/الحذف فقط حيث item._mine، وتعامل مع forbidden برسالةٍ ودّيّة. حدّث الواجهة عبر PN.auth.onChange دون إعادة تحميل.',
      '  • في معاينة المحرّك كلُّ هذا يعمل فوراً بحساباتٍ في الذاكرة (ورمزُ الاستعادة فيها 123456) — لا تضع أيّ شرطٍ خاصٍّ بالمعاينة.',
      'فقط إن اختار المستخدم «الدخول بحساب PalNovaa»: زرٌّ واحد يستدعي PN.auth.login() (يحوّل ويعود) بدل النموذج، والمستخدم {id,name,picture} بلا بريد.',
      'مثال مختصر:',
      '  const me=await PN.auth.ready; me?showApp(me):showAuth(); PN.auth.onChange(u=>u?showApp(u):showAuth());',
      '  form.onsubmit=async e=>{e.preventDefault();btn.disabled=true;err.textContent="";try{ mode==="up"?await PN.auth.signUp({email:f.email.value,password:f.password.value,name:f.name.value,profile:{phone:f.phone.value}}):await PN.auth.signIn({email:f.email.value,password:f.password.value}); }catch(x){err.textContent=x.message}finally{btn.disabled=false}};',
    ].join('\n'),
  },

  // PalNovaa Functions — كودُ خادمٍ معزولٌ لكلّ تطبيق
  serverFunctions: {
    name: 'دوالّ الخادم (PalNovaa Functions)',
    keywords: ['خادم','سيرفر','server','backend','باك اند','باكند','api','واجهة برمجية','endpoint','webhook','منطق الخادم','حساب على الخادم','تحقق من','validation','التحقق','خوارزمية','معالجة على الخادم','تجميع','إحصائيات المستخدمين','لوحة الإدارة','admin','حجز','حجوزات','طلبات','orders','booking','دفع وهمي','كوبون','نقاط','leaderboard','ترتيب المتصدرين','تقييم','reviews','proxy','وسيط'],
    instructions: [
      '— مهارة: دوالّ الخادم (PalNovaa Functions) —',
      'حين يحتاج التطبيق منطقاً لا يصحّ تركه في المتصفّح (تحقّقٌ من المدخلات قبل الحفظ، حساباتٌ وتجميعات، قواعد عمل، دمجُ بياناتٍ من مصادر خارجيّة، وسيطٌ لخدمةٍ ترفض CORS) اكتب «دالّة خادم».',
      'الملفّ: server/<name>.js (name بحروفٍ لاتينيّة وأرقام و-_). يُنفَّذ معزولاً على خادم PalNovaa (محرّك JS منفصل: لا Node ولا require ولا ملفّات، 32MB، 1.5ث معالجة، 15ث مهلة).',
      'الصيغة الإلزاميّة:',
      '  export default async function (req, pn) {',
      '    // req: { method, path, query, headers, body, user /* {id,name,picture} أو null */, app }',
      '    if (!req.user) return pn.error("سجّل الدخول أولاً", 401);',
      '    const orders = pn.data.private("orders");          // بيانات المستخدم وحده (كما في PN.data)',
      '    const all = pn.data.shared("posts");               // المشتركة (الملكيّة محميّة)',
      '    const r = await pn.fetch("https://api.example.com/x", { method: "GET" });  // r = {status, ok, json|text}',
      '    console.log("…");                                  // يظهر في سجلّ المتصفّح أثناء المعاينة',
      '    return pn.json({ ok: true, total }, 200);          // أو أعِد كائناً عاديّاً ⇒ JSON 200',
      '  }',
      'الاستدعاء من الواجهة (pn-auth.js محمَّل):  const res = await PN.fn("orders", { item, qty });  ·  GET: PN.fn("stats", undefined, { method: "GET", query: { y: 2026 } })',
      'قواعد:',
      '  • الدالّة تعمل «باسم المستخدم» — صلاحيّاتها صلاحيّاته؛ pn.data.private تتطلّب دخوله. لا أسرار ولا مفاتيح API داخل الكود (يُرى الكودُ للمالك).',
      '  • حدود الاستدعاء الواحد: 50 عمليّة بيانات و10 طلبات pn.fetch (لا عناوين داخليّة). أعِد ردوداً صغيرة (<1MB).',
      '  • تحقّق دائماً من req.body (النوع، الطول، القيم المسموحة) وأعِد pn.error برسالةٍ عربيّةٍ واضحة.',
      '  • في الواجهة: عالج الخطأ (e.message) بلطف وأظهر حالة التحميل أثناء الاستدعاء.',
      '  • المعاينة تشغّل الدالّة فعلاً (بياناتٌ مؤقّتة)؛ وبعد النشر تعمل ببياناتٍ دائمة — دائماً عبر PN.fn (لا تكتب روابط الخادم يدويّاً).',
    ].join('\n'),
  },

  // مهارة خدمات الخرائط المفتوحة OGC
  ogc: {
    name: 'خدمات الخرائط المفتوحة (WMS/WMTS/WFS)',
    keywords: ['wms','wmts','wfs','ogc','خدمة خرائط','geoserver','mapserver','طبقة حكومية','خدمة طبقات مفتوحة','capabilities','getmap','getfeature','قمر صناعي مفتوح','طبقة رسمية'],
    instructions: [
      '— مهارة: خدمات الخرائط المفتوحة OGC (WMS/WMTS/WFS، بلا مفاتيح) —',
      'WMS كطبقة صور (لا تحتاج CORS لأنّها تُحمَّل كـ<img>): L.tileLayer.wms("<baseUrl>",{layers:"<layerName>",format:"image/png",transparent:true,version:"1.3.0",attribution:"..."}).addTo(map). عدّة طبقات: افصلها بفاصلة في layers، وأضِفها في L.control.layers للتبديل.',
      'WMTS كـXYZ (إن توفّر قالب تبليط RESTful): L.tileLayer("<template>/{z}/{y}/{x}.jpg",{maxZoom}). مثالٌ مفتوحٌ لصور الأقمار (NASA GIBS، يدعم CORS): L.tileLayer("https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_CorrectedReflectance_TrueColor/default/{time}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg",{time:"2024-06-01",maxZoom:9,attribution:"NASA EOSDIS GIBS"}).addTo(map).',
      'WFS كـGeoJSON: fetch("<base>?service=WFS&version=2.0.0&request=GetFeature&typeName=<type>&outputFormat=application/json&srsName=EPSG:4326&count=4000").then(r=>r.json()).then(gj=>L.geoJSON(gj,{onEachFeature:(f,l)=>l.bindPopup(Object.entries(f.properties||{}).slice(0,10).map(([k,v])=>`<b>${k}</b>: ${v}`).join("<br>"))}).addTo(map)). ملاحظة: WFS يتطلّب دعم CORS من الخادم؛ إن فشل فاعرض رسالةً وبديلاً (WMS للعرض البصريّ).',
      'الاستكشاف: GetCapabilities (<base>?service=WMS&request=GetCapabilities) يكشف أسماء الطبقات. عالِج فشل التحميل برسالةٍ واضحة وزرّ إعادة.',
    ].join('\n'),
  },

  // مهارة كتالوجات صور الأقمار STAC
  stac: {
    name: 'كتالوجات صور الأقمار (STAC)',
    keywords: ['stac','sentinel','سنتينل','landsat','صور أقمار','أقمار صناعية','imagery','مرئيات','cog','earth search','planetary computer','صور فضائية','غطاء سحابي','باند','ndvi','مؤشر نباتي'],
    instructions: [
      '— مهارة: البحث في صور الأقمار عبر STAC (Earth Search، بلا مفاتيح، يدعم CORS) —',
      'بحث مشاهد Sentinel-2/Landsat: POST https://earth-search.aws.element84.com/v1/search بجسم JSON: {"collections":["sentinel-2-l2a"],"bbox":[minLon,minLat,maxLon,maxLat],"datetime":"2024-01-01/2024-12-31","query":{"eo:cloud_cover":{"lt":20}},"limit":12}.',
      'fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(q)}).then(r=>r.json()).then(fc=>{ /* fc.features = عناصر STAC */ }). ارسم مساحات التغطية L.geoJSON(fc). لكلّ عنصر: f.properties (التاريخ datetime، الغطاء السحابيّ eo:cloud_cover)، والأصول f.assets (مثل assets.visual.href = COG، assets.thumbnail.href = معاينة سريعة، assets.red/nir لحساب NDVI).',
      'العرض السريع: L.imageOverlay(f.assets.thumbnail.href, [[f.bbox[1],f.bbox[0]],[f.bbox[3],f.bbox[2]]], {opacity:0.9}). العرض الحقيقيّ: COG عبر georaster-layer (قراءة نطاقات). NDVI = (nir-red)/(nir+red) من باندَي الأصول.',
      'واجهة: منتقي تاريخ + شريط غطاء سحابيّ + قائمة نتائج بمصغّرات، والنقر يعرض المشهد على الخريطة. عالِج الفشل بلطف.',
    ].join('\n'),
  },

  // مهارة البحث والتوجيه
  geocodeRoute: {
    name: 'البحث والتوجيه (Geocoding/Routing)',
    keywords: ['بحث عن موقع','ترميز جغرافي','geocode','geocoding','nominatim','عنوان','توجيه','routing','مسار','route','اتجاهات','directions','أقرب','nearest','osrm','وصول','navigation','ابحث عنوان','حدد موقع من اسم','طريق','كيف أصل'],
    instructions: [
      '— مهارة: البحث عن المواقع والتوجيه (Nominatim + OSRM، بلا مفاتيح، يدعمان CORS) —',
      'بحث عنوان → إحداثيّات (Nominatim، التزِم حدّ طلب/ثانية): fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=5&accept-language=ar`).then(r=>r.json()).then(a=>a.map(x=>({name:x.display_name,lat:+x.lat,lon:+x.lon}))). عكسيّ: `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=jsonv2&accept-language=ar`.',
      'توجيه بين نقطتين (OSRM): fetch(`https://router.project-osrm.org/route/v1/driving/${lon1},${lat1};${lon2},${lat2}?overview=full&geometries=geojson&steps=true`).then(r=>r.json()).then(d=>{const route=d.routes[0]; L.geoJSON(route.geometry,{style:{color:"#E07B39",weight:5,opacity:.85}}).addTo(map); map.fitBounds(L.geoJSON(route.geometry).getBounds()); /* route.distance متر · route.duration ثانية · route.legs[0].steps خطوات */}).',
      'أقرب منشأة («وجّهني لأقرب مستشفى»): 1) اجلب المستشفيات من Overpass. 2) رتّبها بالقرب (turf.distance) أو استعمل OSRM table للأزمنة: `https://router.project-osrm.org/table/v1/driving/${lonLatList}?sources=0&annotations=duration`. 3) وجّه للأقرب عبر OSRM route وارسم المسار + بطاقة (المسافة/الزمن).',
      'واجهة: صندوق بحثٍ بإكمالٍ تلقائيّ، علامات بداية/نهاية قابلة للسحب (أعِد الحساب عند السحب)، ولوحة اتّجاهاتٍ بالخطوات. عالِج الفشل برسالةٍ واضحة.',
    ].join('\n'),
  },

  // مهارة تحديد موقع المستخدم (المتصفّح)
  geolocation: {
    name: 'تحديد الموقع (المتصفّح)',
    keywords: ['موقعي','تحديد الموقع','geolocation','gps','أين أنا','locate me','موقع المستخدم','تتبع الموقع','watchposition','موقع حالي','current location','حدد موقعي','بوصلة'],
    instructions: [
      '— مهارة: تحديد موقع المستخدم من المتصفّح (navigator.geolocation) —',
      'طلبٌ لمرّة: navigator.geolocation.getCurrentPosition(pos=>{const{latitude:lat,longitude:lon,accuracy:acc}=pos.coords; L.marker([lat,lon]).addTo(map).bindPopup("موقعك"); L.circle([lat,lon],{radius:acc,color:"#E07B39",fillOpacity:.1}).addTo(map); map.setView([lat,lon],15);}, err=>onGeoError(err.code), {enableHighAccuracy:true,timeout:10000,maximumAge:0}).',
      'تتبّعٌ حيّ: const id=navigator.geolocation.watchPosition(pos=>onPositionUpdate(pos.coords), onGeoError, {enableHighAccuracy:true}); وأوقِفه بـnavigator.geolocation.clearWatch(id). زرّ «موقعي 📍» يبدّل التشغيل/الإيقاف.',
      'أخطاء بوضوح: err.code (1=رُفض الإذن، 2=غير متاح، 3=انتهى الوقت) → رسالةٌ عربيّةٌ مناسبة. تعمل الخدمة على HTTPS فقط (رابط /pe آمن).',
      'دوالّ قابلة للتعديل: افصل منطق الموقع في دوالّ واضحة ومسمّاة (locateUser / startTracking / stopTracking / onPositionUpdate) ليسهل تعديلها لاحقاً — مثل: حساب المسافة للوجهة، تنبيهٌ عند الاقتراب من نقطة، أو مشاركة الموقع.',
      'دمجٌ قويّ: اجمعها مع التوجيه (موقعي → أقرب منشأة) أو مع الترميز العكسيّ لعرض عنواني الحاليّ تلقائياً.',
    ].join('\n'),
  },

  symbols: {
    name: 'مكتبة رموز PalNovaa',
    keywords: ['رمز','رموز','أيقونة','أيقونات','symbol','symbols','PNSymbols','ليجند','legend','دليل الخريطة','نمط خط','تعبئة','نسيج','pattern','ثيم خريطة','تدرّج ألوان','ramp','شبكة مياه','صرف صحي','خط غاز','كهرباء','سكة','محبس','حنفية','منهل','خط كنتور','استعمالات الأراضي','point.','line.','fill.','theme.','ramp.'],
    instructions: [
      '— مهارة: مكتبة رموز PalNovaa الخرائطيّة (جاهزة، 102 رمزاً) —',
      'تتوفّر مكتبة رموزٍ موحّدة على نفس النطاق تُحمَّل كسكربت: <script src="https://palnovaa.com/palnovaa-symbols.js" crossorigin="anonymous"></script> فتُتيح window.PNSymbols. إن أعطاك المستخدم معرّف رمزٍ (مثل point.hospital أو line.water-main أو fill.flood-zone أو theme.night أو ramp.risk) فاستعمله بهذه المكتبة بدل رسم أيقوناتٍ من الصفر.',
      'نقاط على Leaflet (الافتراضيّ): L.marker([lat,lon],{icon:L.divIcon({html:PNSymbols.toSVG("point.hospital",{size:32}),className:"",iconSize:[32,32],iconAnchor:[16,16]})}).addTo(map). استعمل toSVG لأيّ أيقونةٍ نقطيّة.',
      'خطوط/مساحات على Leaflet: اقرأ ألوان الرمز من PNSymbols.get(id) (strokes/outline/bg) وطبّقها في style: مثال خط L.geoJSON(data,{style:()=>({color:PNSymbols.get("line.water-main").strokes[0].c,weight:3.5})}). للتعبئات استعمل bg وoutline.',
      'خرائط MapLibre (إن كان التطبيق MapLibre): await PNSymbols.addToMap(map, "line.water-main", { source:"pipes" }) — يضيف الصور والطبقات جاهزةً. وللثيمات: PNSymbols.toMapLibre("theme.night",{source:"openmaptiles"}).layers. وللتدرّجات: PNSymbols.toMapLibre("ramp.risk",{field:"value",min:0,max:100}).expression.',
      'ليجند تلقائيّ: استعمل PNSymbols.toSVG(id) لعرض عيّنة كلّ طبقةٍ في مفتاح الخريطة. عالِج فشل تحميل المكتبة بلطفٍ (رمزٌ بديلٌ بسيط).',
      'اختر المعرّف الأنسب تلقائيّاً من هذا الكتالوج (معرّف=الاسم) حسب نوع الطبقة — ولا تخترع معرّفات:',
      'نقاط: point.hospital=مستشفى، point.pharmacy=صيدلية، point.school=مدرسة، point.university=جامعة، point.mosque=مسجد، point.church=كنيسة، point.police=شرطة، point.fire-station=دفاع مدني، point.bus-stop=موقف حافلات، point.train-station=محطة قطار، point.airport=مطار، point.parking=موقف سيارات، point.fuel=محطة وقود، point.well=بئر مياه، point.reservoir=خزان مياه، point.valve=محبس، point.hydrant=حنفية حريق، point.manhole=منهل صرف، point.transformer=محوّل كهرباء، point.telecom-tower=برج اتصالات، point.control-point=نقطة ضبط، point.benchmark=روبير، point.tree=شجرة/حديقة، point.viewpoint=إطلالة، point.heritage=موقع أثري، point.restaurant=مطعم، point.shop=متجر، point.hotel=فندق، point.sports=منشأة رياضية، point.municipality=مبنى حكومي، point.factory=مصنع، point.waste=نفايات، point.cctv=كاميرا مراقبة، point.hazard=خطر، point.info=معلومات، point.location=موقع محدد.',
      'خطوط: line.water-main=مياه رئيسي، line.water-distribution=مياه فرعي، line.sewer=صرف صحي، line.storm-drain=تصريف أمطار، line.gas=غاز، line.power-hv=ضغط عالٍ، line.power-lv=ضغط منخفض، line.telecom=اتصالات/ألياف، line.railway=سكة حديد، line.railway-ties=سكة (عوارض)، line.tram=ترام/مترو، line.motorway=طريق سريع، line.primary-road=طريق رئيسي، line.local-road=شارع محلي، line.track=طريق ترابي، line.footpath=ممر مشاة، line.cycleway=مسار دراجات، line.route=مسار مقترح، line.river=نهر، line.stream=وادٍ موسمي، line.canal=قناة، line.shoreline=ساحل، line.border-intl=حدود دولية، line.border-admin=حدود إدارية، line.border-municipal=حدود بلدية، line.parcel=حد قطعة، line.contour-index=كنتور رئيسي، line.contour=كنتور ثانوي، line.fence=سياج، line.wall=جدار، line.cliff=جرف.',
      'تعبئات: fill.residential=سكني، fill.commercial=تجاري، fill.industrial=صناعي، fill.civic=خدمات عامة، fill.mixed-use=مختلط، fill.cemetery=مقبرة، fill.park=حديقة، fill.forest=غابة، fill.olive-grove=زيتون، fill.farmland=زراعي، fill.vineyard=كروم، fill.wetland=أراضٍ رطبة، fill.sand=رمل، fill.rock=صخري، fill.water=مسطح مائي، fill.flood-zone=فيضان، fill.restricted=محظورة، fill.construction=إنشاءات، fill.buffer=نطاق تأثير، fill.study-area=منطقة دراسة، fill.cross-hatch=تظليل، fill.parcel-fill=قطعة (حدود).',
      'ثيمات خريطة: theme.night/daylight/topographic/blueprint/mono/olive. تدرّجات: ramp.copper/blues/greens/elevation/blue-copper/risk/categorical.',
    ].join('\n'),
  },

  routing: {
    name: 'التوجيه وتحليل الوصول',
    keywords: ['توجيه','اتجاهات','directions','أقصر طريق','اقصر طريق','مسار بين','أفضل طريق','افضل طريق',
      'مسافة بالطريق','زمن الوصول','وقت الوصول','كم يبعد','كم تبعد','كم دقيقة','بالسيارة','سيراً','سيرا','مشياً','مشيا','على الأقدام',
      'نطاق وصول','نطاق الوصول','منطقة خدمة','منطقة الخدمة','service area','isochrone','أيزوكرون','ايزوكرون','خطوط زمن',
      'مصفوفة مسافات','مصفوفة المسافات','matrix','travel time','زمن الرحلة','أقرب','اقرب','nearest',
      'ترتيب الزيارات','جولة','بائع متجول','توصيل','delivery','شاحنة','إسعاف','اسعاف','ambulance','إخلاء','اخلاء',
      'تغطية الخدمة','وصولية','إمكانية الوصول للخدمات','طرق','شبكة الطرق','valhalla'],
    instructions: [
      '— مهارة: التوجيه وتحليل الوصول (محرّك PalNovaa على شبكة طرق OSM لفلسطين) —',
      'خدمةٌ على خوادمنا: https://data.palnovaa.com/api/route — بلا مفاتيح، CORS مفتوح، كلُّ المسارات POST بجسم JSON.',
      'استعملها متى طُلِب طريقٌ أو زمنُ وصولٍ أو نطاقُ خدمةٍ أو «الأقرب». ممنوع استبدالُها بتقديرات:',
      '  ✗ لا تحسب المسافةَ بخطٍّ مستقيم (Turf.distance / haversine) وتُسمّيها «المسافة» — تلك مسافةُ الطائر لا الطريق.',
      '  ✗ لا ترسم دائرةً نصفُ قطرها كذا وتُسمّيها «نطاق الخدمة» — النطاقُ الحقيقيُّ يتبع الطرق، وهذا ما تُعطيه /isochrone.',
      '',
      '1) مسارٌ بين نقاط ← POST /route',
      "   body: { locations:[{lat,lon},{lat,lon}], costing:'auto' }",
      '   returns: { ok, distance_km, duration_min, geometry:{type:"LineString",coordinates:[[lon,lat],…]}, legs:[…], steps:[{instruction,distance_km,street}] }',
      '   الهندسةُ GeoJSON جاهزةٌ تماماً — ارسمها مباشرةً: L.geoJSON(d.geometry,{style:{weight:5}}).addTo(map)',
      '   التعليماتُ في steps عربيّةٌ مضبوطةٌ أصلاً — اعرضها كما هي في لوحةٍ جانبيّة.',
      '',
      '2) نطاقُ الوصول ← POST /isochrone',
      "   body: { location:{lat,lon}, contours:[5,10,15], costing:'pedestrian' }   // دقائق",
      '   returns: FeatureCollection من مضلّعات، لكلّ معلم properties.value و properties.label (مثل «10 دقيقة»).',
      '   المعالمُ تعود مرتّبةً من الأكبر إلى الأصغر — وهو ترتيبُ الرسم الصحيح (الصغيرُ يعلو الكبير). لا تُعِد ترتيبها.',
      '   لوّنها حسب value لا بلونٍ واحد، وابنِ المفتاحَ من properties.label.',
      "   للمسافة بدل الزمن: { by:'distance', contours:[1,3,5] }   // كيلومترات",
      '',
      '3) مصفوفةُ المسافات والأزمنة ← POST /matrix',
      "   body: { sources:[{lat,lon},…], targets:[{lat,lon},…], costing:'auto' }",
      '   returns: { distances:[[كم]], durations:[[دقيقة]], nearest:[{source,target,distance_km,duration_min}] }',
      '   الحقل nearest محسوبٌ لك: أقربُ هدفٍ لكلّ مصدر — هو جوابُ «أقربُ مدرسةٍ لكلّ حوض» مباشرةً.',
      '',
      '4) أفضلُ ترتيبٍ لزيارة مواقع ← POST /optimize',
      '   body: { locations:[{lat,lon},… ] }  ← returns: { order:[فهارسُ الترتيب الأمثل], geometry, distance_km, duration_min }',
      '',
      "أنماطُ التنقّل (costing): 'auto' سيّارة (الافتراضيّ) · 'pedestrian' مشياً · 'bicycle' دراجة · 'truck' شاحنة · 'motorcycle' · 'bus' · 'taxi'.",
      'سقوفٌ على الخادم — التزِمْ بها وإلّا رُدَّ الطلبُ بـ400: /route حتّى 10 نقاط · /optimize حتّى 20 · /matrix حتّى 625 خليّة (25×25) · /isochrone حتّى 4 حلقاتٍ وحتّى 60 دقيقة (أو 40 كم).',
      'التغطية: فلسطين وما جاورها (عرض 29.2–33.6، طول 33.9–36.1). نقطةٌ خارجها تُردُّ برسالةٍ واضحة.',
      '',
      'إلزاميّ: لُفَّ كلَّ نداءٍ بـtry/catch واقرأ الحقلَ reason عند الفشل واعرضه للمستخدم بلطف (قد يكون 429 تجاوزَ حدّ الطلبات، أو نقطةً خارج التغطية). لا تترك الواجهةَ صامتةً.',
      'مثالٌ كامل:',
      "  const r = await fetch('https://data.palnovaa.com/api/route/isochrone',{",
      "    method:'POST', headers:{'Content-Type':'application/json'},",
      "    body: JSON.stringify({ location:{lat:32.2211,lon:35.2544}, contours:[5,10,15], costing:'pedestrian' }) });",
      '  const d = await r.json();',
      "  if (!d.ok) throw new Error(d.reason);",
      '  L.geoJSON(d, { style: f => ({ color:"#1d4ed8", weight:1, fillOpacity:0.15 }) }).addTo(map);',
    ].join('\n'),
  },
  nasaData: {
    name: 'بيانات ناسا (حرائق · مناخ · أحداث · صور أقمار)',
    keywords: ['ناسا','nasa','firms','حرائق','حريق','حرائق نشطة','بؤر حرارية','wildfire','fire','eonet','أحداث طبيعية','كوارث طبيعية',
      'عواصف','فيضانات','غبار','عاصفة رملية','power','إشعاع شمسي','الإشعاع الشمسي','طاقة شمسية','solar','ألواح شمسية','مناخ','climate',
      'هطول','أمطار تاريخية','حرارة تاريخية','gibs','صور يومية','صورة الأرض','أضواء ليلية','أضواء المدن','night lights','ndvi','غطاء نباتي',
      'حرارة سطح الأرض','land surface temperature','ثلوج','modis','viirs','قمر صناعي','أقمار صناعية'],
    instructions: [
      '— مهارة: بيانات ناسا عبر خوادم PalNovaa —',
      'القاعدة: https://data.palnovaa.com/api/nasa — GET فقط، بلا مفاتيح في كودك (المفاتيح على خادمنا)، CORS مفتوح.',
      'ممنوعٌ استدعاءُ firms.modaps.eosdis.nasa.gov أو power.larc.nasa.gov أو eonet مباشرةً، وممنوعٌ وضعُ أيّ MAP_KEY أو api_key في الكود.',
      'كلُّ جوابٍ فيه ok؛ عند ok:false اعرض reason للمستخدم بلطف. لُفَّ كلَّ نداءٍ بـtry/catch مع حالة تحميل.',
      '',
      '1) الحرائق النشطة (FIRMS) ← GET /firms?days=1..10&source=viirs|modis&bbox=غرب,جنوب,شرق,شمال&confidence=low|nominal|high',
      '   الافتراضيّ: فلسطين، يومٌ واحد، viirs (ثلاثة أقمار معاً). يعيد FeatureCollection نقاطٍ جاهزةً لـL.geoJSON.',
      '   properties: date, time_utc, datetime, satellite, instrument, confidence(low|nominal|high), frp_mw (قدرة الحريق ميغاواط), brightness_k, daynight(day|night)',
      '   meta: { count, days, bbox }. العددُ قد يكون صفراً — اعرض حالةً فارغةً مطمئنة («لا حرائق نشطة في آخر N أيام») لا خطأ.',
      '   ارسمها L.circleMarker بنصف قطرٍ يتناسب مع frp_mw ولونٍ حسب confidence (أصفر←برتقاليّ←أحمر)، popup بالعربيّة بالتاريخ والوقت والقمر والقدرة.',
      '   أضِف منتقي فترة (24 ساعة / 3 أيام / 7 أيام) يعيد الجلب، وعدّاداً، ومخطّطاً يوميّاً للعدد إن ناسب.',
      '',
      '2) المناخ والطاقة الشمسيّة لنقطة (POWER) ← GET /power?lat=&lon=&params=..&temporal=daily|monthly|climatology&start=&end=',
      '   params (حتّى 8، بفواصل): T2M T2M_MAX T2M_MIN PRECTOTCORR RH2M WS2M WS10M ALLSKY_SFC_SW_DWN CLRSKY_SFC_SW_DWN ALLSKY_KT T2MDEW PS',
      '   daily: start/end = YYYYMMDD (الافتراضيّ آخرُ 30 يوماً متاحة) · monthly: start/end = YYYY (حتّى 20 سنة) · climatology: معدّلاتٌ شهريّةٌ طويلة الأمد بلا تواريخ.',
      '   returns: { series: { T2M: { label, unit, values: { "2024-01": 12.3, … } } } } — المفاتيح: يوميّ YYYY-MM-DD، شهريّ YYYY-MM، مناخيّ JAN..DEC و ANN.',
      '   الإشعاع ALLSKY_SFC_SW_DWN بوحدة kWh/m²/يوم: إنتاجُ لوحٍ شمسيّ تقريبيّ = الإشعاع × مساحة الألواح م² × الكفاءة (≈0.2) × 0.8 (خسائر).',
      '   النمط الصحيح: انقر على الخريطة ← اجلب للنقطة ← اعرض مخطّطاً (Chart.js) + بطاقات KPI. القيمُ المفقودة محذوفةٌ مسبقاً.',
      '',
      '3) الأحداث الطبيعيّة الجارية (EONET) ← GET /events?category=wildfires|severeStorms|floods|dustHaze|volcanoes|drought|earthquakes|landslides&days=30&status=open|closed|all&bbox=',
      '   الافتراضيّ: الشرق الأوسط، 30 يوماً. FeatureCollection؛ properties: title, category, category_title, date, open, magnitude, magnitude_unit, source (رابط).',
      '',
      '4) صور الأقمار اليوميّة (GIBS) ← GET /gibs ← { layers:[{ key, title, kind, url, template, latest, maxNativeZoom }] }',
      '   keys: truecolor (صورة حقيقيّة) · falsecolor (7-2-1 للحروق) · ndvi · lst (حرارة السطح) · nightlights · aerosol (غبار) · precipitation · snow',
      '   الاستعمال: const L0=d.layers.find(l=>l.key==="truecolor"); L.tileLayer(L0.url,{maxNativeZoom:L0.maxNativeZoom,maxZoom:18,attribution:"NASA GIBS"}).addTo(map)',
      '   لمنتقي تاريخ: L0.template.replace("{time}", "YYYY-MM-DD") بتاريخٍ لا يتجاوز L0.latest. لا تخمّن تاريخاً ولا تكتب أسماءَ طبقاتٍ من عندك — خذ url من الجواب.',
      '   الطبقاتُ overlay شفّافة فوق خريطة أساس؛ imagery تحلّ محلّ الأساس.',
      '',
      'الإسناد إلزاميّ في التذييل أو زاوية الخريطة: «البيانات: NASA FIRMS / POWER / EONET / GIBS» حسب ما استُعمل. لا تستعمل شعار ناسا ولا توحِ بأنّ ناسا تتبنّى التطبيق.',
    ].join('\n'),
  },
};

/**
 * كشف المهارات المناسبة من وصف المستخدم
 */
function detectSkills(prompt) {
  const p = (prompt || '').toLowerCase();
  const scored = [];
  for (const [id, skill] of Object.entries(SKILLS)) {
    let score = 0;
    for (const kw of skill.keywords) {
      if (p.includes(kw.toLowerCase())) score++;
    }
    if (score > 0) scored.push({ id, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 5).map((s) => s.id);
}

/**
 * بناء سياق المهارات لحقنه في البرومبت
 */
function buildSkillsContext(skillIds) {
  if (!skillIds || !skillIds.length) return '';
  const parts = skillIds.map((id) => SKILLS[id]?.instructions).filter(Boolean);
  if (!parts.length) return '';
  return '\n\n— مهارات مُفعَّلة لهذا الطلب (استخدم المكتبات والأنماط حسب الحاجة) —\n\n' + parts.join('\n\n');
}

/**
 * قوالب تطبيقات جاهزة — نقطة بداية بنقرة واحدة
 */
const TEMPLATES = [
  {
    id: 'population-dashboard',
    title: 'لوحة بيانات السكّان',
    desc: 'خريطة + مخطّطات + مؤشّرات KPI لمدن فلسطين',
    prompt: 'ابنِ لوحة بيانات تفاعليّة لسكّان المدن الفلسطينيّة الرئيسيّة: خريطة ملوّنة حسب عدد السكان (choropleth)، أربع بطاقات KPI (إجمالي السكان، عدد المدن، متوسّط الكثافة، أكبر مدينة)، مخطّط أعمدة لأكبر 10 مدن، ومخطّط دائري لتوزيع السكان بالمحافظات. أضف فلترة بالمحافظة وتصدير CSV.',
  },
  {
    id: 'land-use',
    title: 'مستكشف استعمالات الأراضي',
    desc: 'خريطة تفاعليّة بطبقات وفلاتر وإحصائيّات',
    prompt: 'ابنِ تطبيق مستكشف استعمالات الأراضي: خريطة بطبقات ملوّنة (سكني=أخضر، تجاري=أزرق، زراعي=أصفر، صناعي=أحمر، خدمات=بنفسجي)، لوحة طبقات لتبديل الظهور، مفتاح ألوان، إحصائيّات (مساحة كلّ نوع بالكم²)، ومخطّط دائري للنِّسَب. بيانات تجريبيّة لمدينة نابلس.',
  },
  {
    id: 'field-survey',
    title: 'نموذج مسح ميدانيّ',
    desc: 'استمارة متعدّدة الخطوات + GPS + رفع صور + تصدير',
    prompt: 'ابنِ تطبيق مسح ميدانيّ متعدّد الخطوات: الخطوة 1 (معلومات الموقع: اسم، إحداثيات من GPS أو نقر الخريطة، عنوان)، الخطوة 2 (تفاصيل: نوع المنشأة dropdown، حالة المبنى radio، ملاحظات textarea، رفع صورة مع معاينة)، الخطوة 3 (مراجعة وإرسال). احفظ في localStorage، اعرض جدول السجلات مع بحث وتصدير CSV و GeoJSON.',
  },
  {
    id: 'weather-monitor',
    title: 'لوحة مراقبة الطقس',
    desc: 'بيانات حيّة من Open-Meteo + مخطّطات + خريطة',
    prompt: 'ابنِ لوحة مراقبة طقس تفاعليّة: اجلب بيانات الطقس الحقيقيّة من Open-Meteo API لثلاث مدن فلسطينيّة (نابلس، رام الله، الخليل). اعرض: بطاقات KPI (درجة حرارة حاليّة، رطوبة، سرعة رياح)، مخطّط خطّي لتوقّعات 7 أيام (حرارة عظمى/صغرى)، مخطّط أعمدة للأمطار، وخريطة بعلامات المدن مع popup يعرض الطقس. تحديث تلقائي كلّ 5 دقائق.',
  },
  {
    id: 'facility-manager',
    title: 'مدير المرافق والمنشآت',
    desc: 'CRUD كامل + خريطة + بحث + تصدير',
    prompt: 'ابنِ تطبيق إدارة مرافق: نموذج إضافة (اسم، نوع dropdown، عنوان، إحداثيات بالنقر على الخريطة، هاتف، حالة التشغيل). جدول تفاعلي بكلّ المرافق (بحث، ترتيب، ترقيم صفحات). خريطة بعلامات المرافق ملوّنة حسب النوع مع popup التفاصيل. تعديل وحذف. إحصائيّات: عدد لكلّ نوع + مخطّط دائري. حفظ localStorage + تصدير CSV و GeoJSON.',
  },
  {
    id: 'route-analyzer',
    title: 'محلّل المسارات',
    desc: 'توجيهٌ حقيقيٌّ على الطرق + قياس + تحليل مكاني',
    prompt: 'ابنِ تطبيق تحليل مسارات: المستخدم ينقر نقطتين فأكثر على الخريطة فيُحسَب المسارُ الحقيقيُّ على شبكة الطرق عبر واجهة التوجيه (POST /api/route/route) ويُرسَم، مع لوحةٍ جانبيّةٍ تعرض المسافة بالكم وزمنَ الرحلة وقائمةَ تعليمات الانعطاف خطوةً خطوة. أزرارٌ لتبديل نمط التنقّل (سيّارة / مشياً / دراجة) تُعيد الحساب. أدواتُ رسمٍ إضافيّةٌ للمضلّعات مع حساب المساحة بالكم² (Turf). طبقتا أساس (streets + satellite). تصدير المسار كـGeoJSON.',
  },
  {
    id: 'service-access',
    title: 'تحليل الوصول للخدمات',
    desc: 'نطاقات وصول حقيقيّة على الطرق + أقرب منشأة',
    prompt: 'ابنِ تطبيق تحليل وصوليّة للخدمات في نابلس: اجلب المدارس والمساجد من مكتبة بيانات PalNovaa واعرضها على الخريطة بأيقونات مختلفة. عند النقر على أيّ منشأة احسب نطاقَ الوصول الحقيقيَّ إليها على شبكة الطرق (POST /api/route/isochrone) لثلاث حلقات 5 و10 و15 دقيقة سيراً، وارسمها بتدرّجٍ لونيٍّ مع مفتاحٍ يوضّح الزمن. وعند النقر على أيّ مكانٍ في الخريطة احسب أقربَ ثلاث منشآتٍ بزمن الطريق الفعليّ (POST /api/route/matrix) واعرضها مرتّبةً في لوحةٍ جانبيّة مع زرّ «أرِني الطريق» يرسم المسار. لا تستعمل المسافةَ المستقيمةَ ولا الدوائرَ التقريبيّة إطلاقاً.',
  },
  {
    id: 'interactive-report',
    title: 'تقرير تفاعليّ',
    desc: 'عرض بيانات بمخطّطات + جدول + طباعة PDF',
    prompt: 'ابنِ تقريراً تفاعليّاً عن البنية التحتيّة في المحافظات الفلسطينيّة: قسم مؤشّرات KPI (إجمالي المشاريع، الميزانيّة، نسبة الإنجاز، المتأخّر). قسم مخطّطات (أعمدة: مشاريع لكلّ محافظة، خطّي: تقدّم شهريّ، دائري: توزيع القطاعات). جدول تفصيليّ بالمشاريع (بحث + فلتر + ترتيب). زرّ تصدير PDF وزرّ طباعة بتنسيقٍ نظيف.',
  },
  {
    id: 'city-guide',
    title: 'دليل المدينة التفاعلي',
    desc: 'POIs حقيقيّة من OSM + تصنيف + بحث + توجيه',
    prompt: 'ابنِ دليل مدينة تفاعلي لنابلس: اجلب نقاط الاهتمام الحقيقيّة من OpenStreetMap عبر Overpass API (مطاعم، مساجد، مستشفيات، مدارس، حدائق). اعرضها على خريطة بأيقونات مختلفة حسب النوع مع MarkerCluster. شريط بحث بالاسم، فلتر بالتصنيف (أزرار). بطاقة تفاصيل عند النقر (اسم، نوع، عنوان). عدّاد لكلّ تصنيف. تصميم جوّال أوّلاً.',
  },
];

module.exports = { CDN, SKILLS, detectSkills, buildSkillsContext, TEMPLATES };
