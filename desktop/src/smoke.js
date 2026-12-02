/* اختبارُ دخانٍ داخل Electron نفسِه — يُشغَّل بـ PNE_SMOKE=1 فقط، ولا يدخل في استعمال المستخدم.
   يتحقّق من: تحميل المحرّك والجسر، عزل إطارات المعاينة عن الجسر، DuckDB داخل Electron،
   حفظ مشروع وتشغيله، تجهيزه دون اتّصال، ثمّ تشغيله والشبكةُ مقطوعة، والواجهة المحلّيّة. */
const path = require('path');
const fs = require('fs');
const os = require('os');

const SAMPLE = `<!doctype html><html><head><meta charset="utf-8"><title>اختبار</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>html,body,#m{height:100%;margin:0}</style></head><body><div id="m"></div><script>
var m=L.map('m').setView([31.9038,35.2034],14);
L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:19}).addTo(m);
</script></body></html>`;

async function run({ app, mainWin, engine, store, cache, openAppWindow, prepareOffline }) {
    let pass = 0, fail = 0;
    const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const loaded = (wc) => new Promise((r) => { if (!wc.isLoading()) return r(); wc.once('did-stop-loading', r); });
    let pid = null;
    try {
        console.log('\n═══ النافذةُ الرئيسيّة');
        await loaded(mainWin.webContents); await wait(2500);
        const url = mainWin.webContents.getURL();
        ok(/palnovaa\.com\/(palnovaa-engine|login)/.test(url), `المحرّكُ مُحمَّل: ${url}`);
        const t = await mainWin.webContents.executeJavaScript('typeof window.palnovaaDesktop + "|" + (window.palnovaaDesktop && window.palnovaaDesktop.version)');
        ok(t.startsWith('object|1.'), `الجسرُ متاحٌ للصفحة: ${t}`);
        const ua = await mainWin.webContents.executeJavaScript('navigator.userAgent');
        ok(!/Electron/.test(ua) && /PalNovaaDesktop\//.test(ua), 'وكيلُ المستخدم بلا Electron ومعه علامةُ التطبيق');
        const info = await mainWin.webContents.executeJavaScript('window.palnovaaDesktop.app.info()');
        ok(info && info.ok && info.cores > 0, `app.info: ${info.cores} نواة · ${info.memoryGB}GB`);

        // إطارُ معاينةٍ معزول (كتطبيقات المستخدمين) لا يرى الجسر
        const frameSees = await mainWin.webContents.executeJavaScript(`new Promise((res) => {
            const f = document.createElement('iframe'); f.setAttribute('sandbox', 'allow-scripts');
            f.srcdoc = '<script>parent.postMessage({pne: typeof window.palnovaaDesktop}, "*")<\\/script>';
            addEventListener('message', function h(e) { if (e.data && e.data.pne) { removeEventListener('message', h); f.remove(); res(e.data.pne); } });
            document.body.appendChild(f); setTimeout(() => res('timeout'), 5000);
        })`);
        ok(frameSees === 'undefined', `إطارُ المعاينة لا يرى الجسر (${frameSees})`);

        console.log('\n═══ DuckDB داخل Electron');
        await engine.init();
        const c = await engine.conn();
        const r = (await c.runAndReadAll(`SELECT ST_AsText(ST_Transform(ST_Point(216000, 645000), 'EPSG:2039', 'EPSG:4326', always_xy := true)) p`)).getRowObjects()[0].p;
        ok(/POINT \(35\.\d+ 31\.\d+\)/.test(r), `إسقاطٌ محلّيّ يعمل: ${r}`);

        console.log('\n═══ مشروعٌ محلّيّ');
        const saved = store.save({ slug: 'smoketest', title: 'اختبار الدخان', html: SAMPLE });
        pid = saved.id;
        ok(fs.existsSync(path.join(store.root, pid, 'index.html')), `حُفظ في ${path.join(path.basename(store.root), pid)}`);
        const again = store.save({ slug: 'smoketest', title: 'اختبار الدخان', html: SAMPLE });
        ok(again.id === pid && again.updated, 'الحفظُ الثاني يُحدِّث لا يكرّر');

        const prep = await prepareOffline(pid);
        ok(prep.ok && prep.tiles > 20, `التجهيز دون اتّصال: ${prep.tiles} بلاطة (فشل ${prep.failed})`);
        ok(!!store.readMeta(pid).offline, 'حُفظت حالةُ الجاهزيّة');

        // قطعُ الشبكة عن جلسة التطبيقات: كلُّ جلبٍ يفشل
        const realFetch = cache.net.fetch.bind(cache.net);
        cache.net = { fetch: async (req, o) => { const u = typeof req === 'string' ? req : req.url; if (/^https?:/.test(u)) throw new Error('offline'); return realFetch(req, o); } };
        openAppWindow(pid);
        const { BrowserWindow } = require('electron');
        const w = BrowserWindow.getAllWindows().find((x) => x !== mainWin && /pne-app:/.test(x.webContents.getURL() || '') || x.getTitle().includes('اختبار'));
        await loaded(w.webContents); await wait(3500);
        const st = await w.webContents.executeJavaScript(`({ leaflet: typeof L, tiles: document.querySelectorAll('img.leaflet-tile-loaded').length })`);
        ok(st.leaflet === 'object', `دون شبكة: Leaflet حُمِّل من الذاكرة (${st.leaflet})`);
        ok(st.tiles >= 6, `دون شبكة: ${st.tiles} بلاطة خريطة ظاهرة`);
        // التكبيرُ مستوىً واحداً — ضمن ما نُزِّل مسبقاً
        await w.webContents.executeJavaScript(`(function(){ var mm; for (var k in window) { try { if (window[k] && window[k]._zoom != null && window[k].setZoom) mm = window[k]; } catch(e){} } mm && mm.setZoom(15); })()`);
        await wait(2500);
        const z = await w.webContents.executeJavaScript(`document.querySelectorAll('img.leaflet-tile-loaded').length`);
        ok(z >= 6, `دون شبكة بعد التكبير: ${z} بلاطة`);
        w.destroy();
        cache.net = { fetch: realFetch };

        console.log('\n═══ الواجهةُ المحلّيّة');
        await mainWin.loadFile(path.join(__dirname, 'offline', 'index.html'));
        await wait(800);
        const shell = await mainWin.webContents.executeJavaScript(`window.palnovaaDesktop.projects.list().then(r => r.projects.map(p => p.title))`);
        ok(Array.isArray(shell) && shell.includes('اختبار الدخان'), `الواجهةُ المحلّيّة ترى المشاريع: ${shell}`);
        const cards = await mainWin.webContents.executeJavaScript(`document.querySelectorAll('.card').length`);
        ok(cards >= 1, `بطاقاتٌ معروضة: ${cards}`);
    } catch (e) { fail++; console.log('  ✗ انهار:', e.stack); }
    finally {
        if (pid) store.remove(pid);
        console.log(`\n═══ ${pass} نجحت، ${fail} فشلت`);
        app.exit(fail ? 1 : 0);
    }
}
/* اختبارُ الواجهة: لوحةُ سطح المكتب الحقيقيّة (مبنيّةً من شيفرة الموقع) تُقاد بالنقر كما يفعل المستخدم،
   مع لقطات شاشة في PNE_SHOTS. يعمل في التطوير فقط (PNE_TEST + PNE_UI). */
async function runUi({ app, mainWin, store }) {
    let pass = 0, fail = 0;
    const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const js = (code) => mainWin.webContents.executeJavaScript(code);
    const until = async (code, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(code)) return true; await wait(150); } return false; };
    const shot = async (name) => { const img = await mainWin.webContents.capturePage(); fs.writeFileSync(path.join(process.env.PNE_SHOTS, name + '.png'), img.toPNG()); };
    const click = (text) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)} && !x.disabled); if (!b) return false; b.click(); return true; })()`);
    // تعديلُ حقلٍ يتحكّم به React يحتاج المُعيِّن الأصليّ ثمّ حدث input/change
    const setVal = (sel, idx, v, ev = 'input') => js(`(() => { const el = document.querySelectorAll(${JSON.stringify(sel)})[${idx}]; if (!el) return false;
        const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event(${JSON.stringify(ev)}, { bubbles: true })); return true; })()`);
    let pid = null;
    try {
        mainWin.setSize(1280, 900);
        await until(`!!document.querySelector('.modal.dk')`);
        await wait(400);
        await shot('1-empty');
        ok(await click('اختر ملفّاً'), 'نقرُ «اختر ملفّاً»');
        ok(await until(`!!document.querySelector('.dk-file')`), 'وصفُ الملفّ ظهر');
        const desc = await js(`document.querySelector('.dk-file').innerText + ' | ' + document.querySelector('.dk-v').innerText + ' | ' + document.querySelectorAll('.dk-f input')[0].value`);
        ok(/200,000/.test(desc) && /EPSG:2039/.test(desc), `الوصف: ${desc.replace(/\n/g, ' ')}`);
        await shot('2-file');

        // شرطُ ترشيح: cls = 3
        await click('+ شرط'); await wait(200);
        await setVal('.dk-filter select', 0, 'cls', 'change');
        await setVal('.dk-filter input', 0, '3');
        await wait(200);
        ok(await click('معاينة'), 'نقرُ «معاينة»');
        ok(await until(`!!document.querySelector('.dk-table tbody tr')`, 30000), 'جدولُ المعاينة ظهر');
        const prev = await js(`document.querySelector('.dk-sample .dk-muted').innerText`);
        ok(/28,57\d/.test(prev), `المعاينة: ${prev}`);
        await shot('3-preview');

        ok(await click('أضف إلى المشروع'), 'نقرُ «أضف إلى المشروع»');
        ok(await until(`!!window.__added`, 60000), 'وصلت الطبقةُ لدالّة الإضافة');
        const added = await js('window.__added');
        ok(added.count > 28000 && added.count < 29000, `طبقةٌ مضافة: «${added.n}» ${added.count} عنصر`);
        await until(`!!document.querySelector('.dk-ok')`); await shot('4-added');

        await setVal('.dk-split select', 0, 'gpkg', 'change');
        ok(await click('تصدير ملفّ'), 'نقرُ «تصدير ملفّ»');
        ok(await until(`/حُفظ/.test(document.querySelector('.dk-ok')?.innerText || '')`, 60000), 'رسالةُ نجاح التصدير');
        const outs = fs.readdirSync(process.env.PNE_SAVE_DIR).filter((f) => f.endsWith('.gpkg'));
        ok(outs.length === 1 && fs.statSync(path.join(process.env.PNE_SAVE_DIR, outs[0])).size > 100000, `ملفُّ التصدير على القرص: ${outs[0]}`);

        // تبويبُ المشاريع
        ok(await click('مشاريعي على الجهاز'), 'تبويبُ المشاريع');
        await wait(400);
        ok(await click('حفظ على الجهاز'), 'نقرُ «حفظ على الجهاز»');
        ok(await until(`[...document.querySelectorAll('.dk-proj b')].some((b) => b.textContent === 'تطبيقٌ تجريبيّ')`), 'المشروعُ ظهر في القائمة');
        pid = (store.list().find((p) => p.title === 'تطبيقٌ تجريبيّ') || {}).id;
        await wait(300); await shot('5-projects');
    } catch (e) { fail++; console.log('  ✗ انهار:', e.stack); }
    finally {
        if (pid) store.remove(pid);
        console.log(`\n═══ ${pass} نجحت، ${fail} فشلت`);
        app.exit(fail ? 1 : 0);
    }
}
module.exports = { run, runUi };
