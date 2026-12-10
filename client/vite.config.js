import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'

/* صفحةُ المحرّك عند المشاركة.
   وسومُ المشاركة في index.html ثابتةٌ ومشتركةٌ بين كلّ المسارات (تصف خريطة
   المحلّات)، وزواحفُ الروابط (واتساب، فيسبوك، X، لينكدإن) لا تُشغّل JS، فلا
   يستطيع React تغييرها. فبعد البناء ننسخ index.html *المبنيّ* إلى
   palnovaa-engine.html بوسومٍ خاصّة، ويُوجّه vercel.json المسارَ إليه.
   - النسخُ من المخرَج لا من المصدر: الحزمُ المُجزَّأةُ تبقى صحيحةً دائماً،
     ولا نُدخل HTML مصدريّاً ثانياً (يتجنّب سباق html-inline-proxy).
   - الملفُّ يُكتَب دائماً ولو لم يطابق نمطٌ ما — ملفٌّ مفقودٌ خلف إعادة
     التوجيه يعني 404 للمحرّك. النمطُ غيرُ المطابق يُنبَّه عنه فقط.
   النصوصُ في src/pages/engine/shareMeta.json — مصدرٌ واحدٌ تقرؤه الصفحةُ أيضاً. */
function engineShareHtml() {
    let outDir = 'dist';
    const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    return {
        name: 'engine-share-html',
        apply: 'build',
        configResolved(c) { outDir = path.resolve(c.root, c.build.outDir); },
        closeBundle() {
            const src = path.join(outDir, 'index.html');
            if (!fs.existsSync(src)) return;
            const all = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'src/pages/engine/shareMeta.json'), 'utf8'));
            for (const [file, m] of [['palnovaa-engine.html', all], ['mainpage.html', { ...all, ...all.mainpage }]]) {
            let html = fs.readFileSync(src, 'utf8');
            const misses = [];
            const sub = (label, re, rep) => {
                if (re.test(html)) html = html.replace(re, rep); else misses.push(label);
            };
            const meta = (attr, key, val) => sub(`${attr}=${key}`,
                new RegExp('<meta\\s+' + attr + '="' + key.replace(/[.*+?^${}()|[\]\\:]/g, '\\$&') + '"\\s+content="[^"]*"'),
                `<meta ${attr}="${key}" content="${esc(val)}"`);

            sub('title', /<title>[^<]*<\/title>/, `<title>${esc(m.title)}</title>`);
            meta('name', 'description', m.description);
            meta('name', 'keywords', m.keywords);
            meta('property', 'og:locale', m.locale);
            meta('property', 'og:title', m.title);
            meta('property', 'og:description', m.description);
            meta('property', 'og:image', m.image);
            meta('name', 'twitter:title', m.title);
            meta('name', 'twitter:description', m.description);
            meta('name', 'twitter:image', m.image);
            sub('og:url', /<meta\s+property="og:url"\s+content="[^"]*"/, `<meta property="og:url" content="${esc(m.url)}"`);
            sub('canonical', /<link\s+rel="canonical"\s+href="[^"]*"/, `<link rel="canonical" href="${esc(m.url)}"`);
            // أبعادُ الصورة ونصُّها البديل — تُسرّع العرضَ عند فيسبوك ولينكدإن
            sub('og:image extras', /(<meta property="og:image" content="[^"]*"\s*\/?>)/,
                '$1'
                + `\n  <meta property="og:image:width" content="${m.imageWidth}" />`
                + `\n  <meta property="og:image:height" content="${m.imageHeight}" />`
                + `\n  <meta property="og:image:alt" content="${esc(m.imageAlt)}" />`
                + `\n  <meta name="twitter:image:alt" content="${esc(m.imageAlt)}" />`);

            fs.writeFileSync(path.join(outDir, file), html);
            if (misses.length) console.warn(`\n⚠️  engine-share-html: لم تُطابَق: ${misses.join(', ')} — بقيت قيمُ index.html لها.`);
            else console.log('✓ engine-share-html: ' + file);
            }
        },
    };
}

export default defineConfig({
    plugins: [react(), engineShareHtml()],
    // مكتبة fgdb (قراءة File Geodatabase) من حِقبة browserify تفحص
    // process.browser لتختار مسار المتصفّح؛ نُثبّته true عند البناء.
    define: {
        'process.browser': true,
        // polygon-clipping (عبر @turf/intersect) يقرأ process.env — في Electron يوجد process بلا env فينهار
        'process.env.POLYGON_CLIPPING_MAX_QUEUE_SIZE': '1000000',
    },
    build: {
        target: 'esnext',
        minify: 'esbuild',
        chunkSizeWarningLimit: 1500,
        rollupOptions: {
            output: {
                manualChunks(id) {
                    if (id.includes('node_modules')) {
                        if (id.includes('maplibre-gl') || id.includes('react-map-gl')) {
                            return 'vendor-maplibre';
                        }
                        // طبقة React Three Fiber وكل ما تجرّه معها تذهب إلى
                        // حزمة مستقلّة لا يحمّلها إلا محرّر العالم. لولا هذا
                        // لسقطت في vendor-three — لأن أسماءها تحتوي «three» —
                        // فدفع ثمنَها كل من يفتح الواقع المعزّز أو الجولة
                        // الافتراضية. (threebox-plugin القديمة تبقى حيث كانت.)
                        // المسار مُطبَّع لأن ويندوز يعطي شرطات معكوسة.
                        // القائمة صريحة عمداً: هذه الحزم دخلت مع R3F ولا
                        // يستعملها شيء آخر في الموقع. (hls.js مستثناة —
                        // بثّ الكاميرات يستعملها من قبل، وscheduler وbuffer
                        // مشتركتان فتبقيان حيث كانتا.)
                        const R3F_STACK = /node_modules\/(@react-three\/|@react-spring\/|@use-gesture\/|@monogrid\/|@mediapipe\/|react-composer\/|react-reconciler\/|react-use-measure\/|suspend-react\/|its-fine\/|three-stdlib\/|three-mesh-bvh\/|troika-[\w-]+\/|camera-controls\/|maath\/|meshline\/|postprocessing\/|zustand\/|n8ao\/|detect-gpu\/|glsl-noise\/|stats-gl\/|stats\.js\/|tunnel-rat\/)/;
                        // نُعيد undefined عمداً: حزمة مسمّاة هنا تصير استيراداً
                        // ثابتاً من نقطة البدء فيحمّلها كل زائر. تركها لتقسيم
                        // Rollup التلقائي يُبقيها خلف الاستيراد الكسول للمحرّر.
                        if (R3F_STACK.test(id.replace(/\\/g, '/'))) {
                            return;
                        }
                        if (id.includes('three')) {
                            return 'vendor-three';
                        }
                        // react-leaflet MUST come before leaflet check:
                        // it uses React.createContext so it must be in vendor-react
                        // otherwise "Cannot read properties of undefined (reading 'createContext')"
                        if (id.includes('react-leaflet')) {
                            return 'vendor-react';
                        }
                        if (id.includes('leaflet') || id.includes('esri')) {
                            return 'vendor-leaflet';
                        }
                        if (id.includes('react') || id.includes('react-dom') || id.includes('react-router-dom')) {
                            return 'vendor-react';
                        }
                    }
                }
            }
        }
    },
    server: {
        port: 5173,
        proxy: {
            '/api': {
                target: 'http://localhost:5001',
                changeOrigin: true
            },
            '/uploads': {
                target: 'http://localhost:5001',
                changeOrigin: true
            },
            '/socket.io': {
                target: 'http://localhost:5001',
                ws: true,
                changeOrigin: true
            }
        }
    }
})
