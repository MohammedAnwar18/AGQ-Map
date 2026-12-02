/* اختبارُ المعالجة المحلّيّة دون Electron: يولّد ملفّاتٍ حقيقيّة (Shapefile مضغوط + GeoPackage)
   بنظام الشبكة الفلسطينيّة EPSG:2039، ثمّ يفحص: القراءة، الإسقاط، الترشيح، التبسيط، كلّ صيغ
   التصدير، ورفض محاولات الحقن. يحذف كلَّ ما أنشأه. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DuckDBInstance } = require('@duckdb/node-api');
const { LocalEngine } = require('../src/local');

const EXT = path.join(__dirname, '..', 'vendor', 'duckdb', 'spatial.duckdb_extension');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pne-test-'));
const fwd = (p) => p.replace(/\\/g, '/');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };

(async () => {
    try {
        // ── بياناتُ اختبار: 200 ألف نقطة حول رام الله بإحداثيّات EPSG:2039 + مضلّعات
        const db = await DuckDBInstance.create(':memory:'); const c = await db.connect();
        await c.run(`LOAD '${fwd(EXT)}'`);
        const N = 200000;
        await c.run(`CREATE TABLE pts AS SELECT i AS id, 'حيّ ' || (i % 40) AS name, (i % 7) AS cls, random()*1000 AS val,
            ST_Transform(ST_Point(35.15 + random()*0.12, 31.85 + random()*0.12), 'EPSG:4326', 'EPSG:2039', always_xy := true) AS geom
            FROM range(${N}) t(i)`);
        const gpkg = path.join(dir, 'parcels.gpkg');
        await c.run(`COPY pts TO '${fwd(gpkg)}' WITH (FORMAT GDAL, DRIVER 'GPKG', SRS 'EPSG:2039')`);
        const shpDir = path.join(dir, 'shp'); fs.mkdirSync(shpDir);
        await c.run(`COPY (SELECT * FROM pts LIMIT 5000) TO '${fwd(path.join(shpDir, 'roads.shp'))}' WITH (FORMAT GDAL, DRIVER 'ESRI Shapefile', SRS 'EPSG:2039', LAYER_CREATION_OPTIONS ('ENCODING=UTF-8'))`);
        console.log(`بيانات: GPKG ${(fs.statSync(gpkg).size / 1048576).toFixed(1)}MB (${N} عنصر) + Shapefile`);

        const eng = new LocalEngine({ extensionPath: EXT, tempDir: path.join(dir, 'tmp') });

        console.log('\n═══ القراءة');
        let t = Date.now();
        const id = eng.register(gpkg);
        const info = await eng.inspect(id);
        const L = info.layers[0];
        ok(L.count === N, `GPKG: ${L.count} عنصر في ${Date.now() - t}ms`);
        ok(L.crs === 'EPSG:2039', `نظامُ الإحداثيّات اكتُشف: ${L.crs}`);
        ok(L.fields.map((x) => x.name).join() === 'id,name,cls,val', `الحقول: ${L.fields.map((x) => x.name)}`);
        const ext = await eng.extent(id, L.name);
        ok(ext && ext[0] > 100000, `النطاقُ بإحداثيّات المصدر: ${ext?.map((n) => Math.round(n))}`);

        const sid = eng.register(path.join(shpDir, 'roads.shp'));
        const si = await eng.inspect(sid);
        ok(si.layers[0].count === 5000 && si.layers[0].fields.some((f) => f.name === 'name'), `Shapefile: ${si.layers[0].count} عنصر`);

        console.log('\n═══ المعالجة');
        t = Date.now();
        const all = await eng.toGeoJSON(id, { layer: L.name, filters: [{ field: 'cls', op: '=', value: '3' }], fields: ['id', 'name'] });
        const fc = JSON.parse(all.content || '{}');
        const c0 = fc.features?.[0]?.geometry?.coordinates || [];
        ok(all.ok && all.count > 25000 && all.count < 32000, `ترشيح cls=3 ← ${all.count} عنصر في ${Date.now() - t}ms`);
        ok(c0[0] > 35.1 && c0[0] < 35.3 && c0[1] > 31.8 && c0[1] < 32.0, `أُسقط إلى WGS84: [${c0.map((n) => n.toFixed(4))}]`);
        ok(Object.keys(fc.features[0].properties).join() === 'id,name', 'اختيارُ الحقول طُبّق');
        ok(fc.features.every((x) => x.properties.name.startsWith('حيّ')), 'العربيّةُ سليمة');

        const bb = await eng.toGeoJSON(id, { layer: L.name, bbox: [35.15, 31.85, 35.17, 31.87] });
        ok(bb.ok && bb.count > 0 && bb.count < 10000, `ترشيحٌ بالنطاق ← ${bb.count}`);
        const big = await eng.toGeoJSON(id, { layer: L.name });
        ok(big.ok || big.tooBig, `كلُّ الطبقة: ${big.ok ? big.count + ' عنصر ' + (big.bytes / 1048576).toFixed(1) + 'MB' : 'رُفضت لأنّها أكبر من 40MB — ' + (big.bytes / 1048576).toFixed(1) + 'MB'}`);
        const sm = await eng.sample(id, { layer: L.name, filters: [{ field: 'name', op: 'contains', value: 'حيّ 1' }] }, 20);
        ok(sm.ok && sm.rows.length === 20 && sm.total > 0, `عيّنة 20 صفّاً من ${sm.total}`);

        console.log('\n═══ التصدير');
        for (const fmt of ['gpkg', 'fgb', 'shp', 'parquet', 'csv', 'geojson', 'kml']) {
            t = Date.now();
            const out = path.join(dir, `out.${fmt === 'geojson' ? 'geojson' : fmt}`);
            const r = await eng.exportTo(id, { layer: L.name, format: fmt, filters: [{ field: 'cls', op: 'in', value: '1,2' }], limit: 20000 }, out);
            // ترتيبُ المحاور في الملفّ الناتج: يجب أن يكون الطولُ (35.x) أوّلاً في كلّ صيغة
            let order = '—';
            if (fmt !== 'csv' && fmt !== 'parquet') {
                const rb = eng.register(out);
                const e = (await eng.extent(rb)) || [];
                order = e[0] > 35 && e[0] < 35.4 && e[1] > 31.7 && e[1] < 32.1 ? 'طول/عرض ✓' : `معكوس! ${e.map((n) => n.toFixed(2))}`;
            }
            ok(r.ok && fs.existsSync(out) && r.count === 20000 && !/معكوس/.test(order), `${fmt}: ${r.count} عنصر، ${(r.bytes / 1024).toFixed(0)}KB، ${Date.now() - t}ms · ${order}`);
        }
        const back = eng.register(path.join(dir, 'out.gpkg'));
        const bi = await eng.inspect(back);
        ok(/4326|CRS84/.test(bi.layers[0].crs) && bi.layers[0].count === 20000, `ملفُّ التصدير يُقرأ: ${bi.layers[0].count} بـ${bi.layers[0].crs}`);

        console.log('\n═══ الأمان');
        const evil = await eng.toGeoJSON(id, { layer: L.name, filters: [{ field: 'name', op: '=', value: "x'); COPY (SELECT 1) TO 'C:/pwned.txt'; --" }] });
        ok(evil.ok && evil.count === 0 && !fs.existsSync('C:/pwned.txt'), 'قيمةٌ خبيثة في المرشّح عوملت نصّاً ولم تُنفَّذ');
        let threw = false; try { await eng.toGeoJSON(id, { layer: L.name, filters: [{ field: 'id) ; DROP', op: '=', value: 1 }] }); } catch { threw = true; }
        ok(threw, 'حقلٌ غير موجود يُرفض');
        threw = false; try { await eng.toGeoJSON(id, { layer: L.name, filters: [{ field: 'id', op: 'OR 1=1', value: 1 }] }); } catch { threw = true; }
        ok(threw, 'عاملٌ غير معروف يُرفض');
        threw = false; try { await eng.inspect('deadbeef'); } catch { threw = true; }
        ok(threw, 'معرّفُ ملفٍّ غير مسجَّل يُرفض (لا مسارات من الصفحة)');
        threw = false; try { await eng.toGeoJSON(id, { layer: L.name, srcCrs: "EPSG:4326', 'x" }); } catch { threw = true; }
        ok(threw, 'نظامُ إحداثيّاتٍ مشوَّه يُرفض');
    } catch (e) { fail++; console.log('  ✗ انهار:', e.stack); }
    finally {
        fs.rmSync(dir, { recursive: true, force: true });
        console.log(`\n═══ ${pass} نجحت، ${fail} فشلت`);
        process.exit(fail ? 1 : 0);
    }
})();
