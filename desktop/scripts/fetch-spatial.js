/* يجلب امتدادَ DuckDB المكانيّ (spatial — وفي داخله GDAL/PROJ/GEOS) المطابقَ لنسخة DuckDB المثبّتة،
   ويضعه في vendor/duckdb ليُشحن داخل المثبّت. هكذا يعمل التحليلُ المحلّيّ من أوّل تشغيل ودون إنترنت. */
const fs = require('fs');
const path = require('path');
const https = require('https');
const zlib = require('zlib');

const { version } = require('@duckdb/node-api');
const v = version().replace(/^v?/, 'v');
const url = `https://extensions.duckdb.org/${v}/windows_amd64/spatial.duckdb_extension.gz`;
const dir = path.join(__dirname, '..', 'vendor', 'duckdb');
const out = path.join(dir, 'spatial.duckdb_extension');
const stamp = path.join(dir, 'VERSION');

if (fs.existsSync(out) && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8').trim() === v) {
    console.log(`spatial ${v} موجودٌ مسبقاً`); process.exit(0);
}
fs.mkdirSync(dir, { recursive: true });
const get = (u, n = 0) => new Promise((ok, no) => https.get(u, { headers: { 'User-Agent': 'PalNovaaEngine-Build' } }, (r) => {
    if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location && n < 5) { r.resume(); return ok(get(r.headers.location, n + 1)); }
    if (r.statusCode !== 200) { r.resume(); return no(new Error(`HTTP ${r.statusCode} ${u}`)); }
    ok(r);
}).on('error', no));

(async () => {
    console.log('جلب', url);
    const res = await get(url);
    await new Promise((ok, no) => res.pipe(zlib.createGunzip()).pipe(fs.createWriteStream(out)).on('finish', ok).on('error', no));
    fs.writeFileSync(stamp, v);
    console.log(`✓ ${out} (${(fs.statSync(out).size / 1048576).toFixed(1)}MB)`);
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
