/* ═══════════════════════════════════════════════════════════════════════════
   PalNovaa Engine — تطبيقُ سطح المكتب (Windows)
   ─────────────────────────────────────────────────────────────────────────────
   النافذةُ الرئيسيّة تفتح المحرّكَ نفسَه من palnovaa.com — فيبقى دائماً بآخر نسخة، بالحساب
   نفسِه والمشاريع نفسِها. ما يضيفه سطحُ المكتب يصل للصفحة عبر جسرٍ ضيّق (preload.js):
       • local     — قراءةُ ملفّات القرص الضخمة ومعالجتها بـDuckDB/GDAL على جهاز المستخدم
       • projects  — حفظُ التطبيقات على الجهاز وتشغيلُها، وتجهيزُها للعمل دون اتّصال
       • app       — النسخة، التحديثات، مجلّدُ البيانات
   دون اتّصال: إن تعذّر الوصولُ إلى palnovaa.com تُعرض واجهةٌ محلّيّة تشغّل المشاريع المحفوظة.

   حدودُ الأمان:
       • الجسرُ يُجيب فقط الإطارَ الرئيسيّ من palnovaa.com أو الواجهةَ المحلّيّة — لا إطاراتِ
         المعاينة (تطبيقاتُ المستخدمين المولَّدة) ولا أيَّ موقعٍ آخر.
       • لا مسارات ولا SQL من الصفحة؛ الملفّاتُ تُختار وتُحفظ بحوارات النظام.
       • التطبيقاتُ المحلّيّة تعمل في جلسةٍ معزولة، بلا جسرٍ وبلا Node، ولا تتنقّل خارج مشروعها.
   ═══════════════════════════════════════════════════════════════════════════ */
const { app, BrowserWindow, ipcMain, dialog, shell, session, protocol, net, Menu, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const { LocalEngine, EXPORT } = require('./local');
const { ProjectStore } = require('./projects');
const { OfflineCache } = require('./offline');

const SITE = process.env.PNE_SITE || 'https://palnovaa.com';
const START = SITE + '/palnovaa-engine';
const SITE_HOSTS = new Set(['palnovaa.com', 'www.palnovaa.com']);
const AUTH_HOSTS = /(^|\.)(accounts\.google\.com|google\.com|gstatic\.com|googleusercontent\.com)$/i;
const NET_ERRORS = new Set([-2, -7, -21, -100, -101, -102, -104, -105, -106, -109, -118, -130, -137, -324]);
const APP_PARTITION = 'persist:pne-apps';
const VERSION = app.getVersion();
const DEV_TEST = !app.isPackaged && !!process.env.PNE_TEST;   // خطّافاتُ اختبارٍ لا تعمل أبداً في النسخة المثبّتة

/* متصفّحٌ عاديّ في نظر المواقع: بلا رمز Electron (جوجل يرفض تسجيل الدخول من المتصفّحات المضمَّنة
   المعلنة)، مع علامةٍ خاصّة يعرف منها موقعُنا أنّه يعمل داخل التطبيق. */
app.userAgentFallback = app.userAgentFallback.replace(/\s*Electron\/\S+/, '').replace(/\s*palnovaa-engine-desktop\/\S+/i, '') + ` PalNovaaDesktop/${VERSION}`;

protocol.registerSchemesAsPrivileged([{ scheme: 'pne-app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

let mainWin = null, offlineMode = false;
let engine, store, cache;
const appWindows = new Map();
const prepJobs = new Map();

const resPath = (...p) => (app.isPackaged ? path.join(process.resourcesPath, ...p) : path.join(__dirname, '..', ...p));
const iconPath = () => path.join(__dirname, 'assets', 'icon.ico');
const offlineShell = path.join(__dirname, 'offline', 'index.html');

/* ─────────────────────────── النافذةُ الرئيسيّة ─────────────────────────── */
function createMain() {
    mainWin = new BrowserWindow({
        width: 1440, height: 900, minWidth: 1024, minHeight: 680,
        backgroundColor: '#0B0C0E', show: false, title: 'PalNovaa Engine',
        icon: fs.existsSync(iconPath()) ? iconPath() : undefined,
        autoHideMenuBar: true,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true, sandbox: true, nodeIntegration: false,
            nodeIntegrationInSubFrames: false, spellcheck: false,
        },
    });
    mainWin.once('ready-to-show', () => mainWin.show());
    mainWin.on('page-title-updated', (e) => { e.preventDefault(); mainWin.setTitle('PalNovaa Engine'); });

    // تعذّر الوصول إلى الموقع ← الواجهةُ المحلّيّة
    mainWin.webContents.on('did-fail-load', (_e, code, _desc, url, isMain) => {
        if (!isMain || !NET_ERRORS.has(code) || url.startsWith('file:')) return;
        offlineMode = true;
        mainWin.loadFile(offlineShell);
    });
    mainWin.webContents.on('did-navigate', (_e, url) => { if (url.startsWith('https:')) offlineMode = false; });

    // التنقّل داخل palnovaa.com فقط؛ وما عداه يُفتح في متصفّح النظام
    mainWin.webContents.on('will-navigate', (e, url) => {
        if (isSite(url) || isAuth(url) || url.startsWith('file:')) return;
        e.preventDefault(); openExternal(url);
    });
    mainWin.webContents.setWindowOpenHandler(({ url }) => {
        if (isAuth(url)) return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 680, autoHideMenuBar: true, parent: mainWin, modal: false, webPreferences: { contextIsolation: true, sandbox: true } } };
        if (isSite(url) && /\/(pe|p)\//.test(new URL(url).pathname)) { openExternal(url); return { action: 'deny' }; }
        openExternal(url); return { action: 'deny' };
    });
    if (DEV_TEST && process.env.PNE_HARNESS) mainWin.loadFile(process.env.PNE_HARNESS);
    else mainWin.loadURL(START);
}

const isSite = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && SITE_HOSTS.has(x.hostname); } catch { return false; } };
const isAuth = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && AUTH_HOSTS.test(x.hostname); } catch { return false; } };
const openExternal = (u) => { try { const x = new URL(u); if (['https:', 'http:', 'mailto:'].includes(x.protocol)) shell.openExternal(u); } catch { /* */ } };

/* ─────────────────────────── الجسر: من يُسمح له ─────────────────────────── */
function trusted(e) {
    const f = e.senderFrame;
    if (!f || f !== e.sender.mainFrame) return false;              // الإطارُ الرئيسيّ فقط — لا إطاراتِ المعاينة
    if (e.sender !== mainWin?.webContents) return false;
    const u = f.url || '';
    if (u.startsWith('file:')) {
        // ويندوز لا يميّز حالة الأحرف في المسارات (c: و C: المسارُ نفسُه)، فالمقارنةُ بلا تمييز
        const norm = (p) => { const n = path.normalize(p); return process.platform === 'win32' ? n.toLowerCase() : n; };
        const { fileURLToPath } = require('url');
        try { const f = norm(fileURLToPath(u)); return f === norm(offlineShell) || (DEV_TEST && !!process.env.PNE_HARNESS && f === norm(process.env.PNE_HARNESS)); } catch { return false; }
    }
    return isSite(u);
}
function handle(channel, fn) {
    ipcMain.handle(channel, async (e, ...args) => {
        if (!trusted(e)) throw new Error('غير مسموح');
        try { return await fn(e, ...args); }
        catch (err) { return { ok: false, reason: String(err && err.message || err).slice(0, 300) }; }
    });
}
const send = (ch, payload) => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send(ch, payload); };

/* ─────────────────────────── المعالجةُ المحلّيّة ─────────────────────────── */
const OPEN_FILTERS = [
    { name: 'بياناتٌ مكانيّة', extensions: ['shp', 'zip', 'gpkg', 'geojson', 'json', 'kml', 'kmz', 'fgb', 'gml', 'csv', 'parquet', 'gpx', 'tab', 'dxf', 'sqlite'] },
    { name: 'كلّ الملفّات', extensions: ['*'] },
];
function registerLocal() {
    handle('local:pick', async (_e, opts = {}) => {
        const r = DEV_TEST && process.env.PNE_PICK ? { canceled: false, filePaths: [process.env.PNE_PICK] } : await dialog.showOpenDialog(mainWin, {
            title: opts.folder ? 'اختر مجلّد File Geodatabase (.gdb)' : 'اختر ملفَّ بياناتٍ مكانيّة',
            properties: opts.folder ? ['openDirectory'] : ['openFile'], filters: opts.folder ? undefined : OPEN_FILTERS,
        });
        if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
        const id = engine.register(r.filePaths[0]);
        return { ok: true, ...(await engine.inspect(id)) };
    });
    handle('local:sample', (_e, id, o) => engine.sample(id, o || {}, 50));
    handle('local:toGeoJSON', (_e, id, o) => engine.toGeoJSON(id, o || {}));
    handle('local:export', async (_e, id, o = {}) => {
        const spec = EXPORT[o.format]; if (!spec) return { ok: false, reason: 'اختر صيغة التصدير' };
        const base = String(o.suggestedName || 'palnovaa-output').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80);
        const r = DEV_TEST && process.env.PNE_SAVE_DIR ? { canceled: false, filePath: path.join(process.env.PNE_SAVE_DIR, `${base}.${spec.ext}`) } : await dialog.showSaveDialog(mainWin, { title: 'حفظ الناتج', defaultPath: path.join(app.getPath('documents'), `${base}.${spec.ext}`), filters: [{ name: o.format.toUpperCase(), extensions: [spec.ext] }] });
        if (r.canceled || !r.filePath) return { ok: false, canceled: true };
        const res = await engine.exportTo(id, o, r.filePath);
        return { ...res, path: undefined, fileName: path.basename(r.filePath), revealToken: rememberReveal(r.filePath) };
    });
    handle('local:reveal', (_e, token) => { const p = reveals.get(token); if (p && fs.existsSync(p)) shell.showItemInFolder(p); return { ok: !!p }; });
}
const reveals = new Map();
const rememberReveal = (p) => { const t = Math.random().toString(36).slice(2); reveals.set(t, p); return t; };

/* ─────────────────────────── المشاريعُ المحلّيّة ─────────────────────────── */
function registerProjects() {
    handle('projects:list', () => ({ ok: true, projects: store.list(), root: path.basename(store.root) }));
    handle('projects:save', (_e, p) => ({ ok: true, project: store.save(p || {}) }));
    handle('projects:remove', (_e, id) => { appWindows.get(id)?.close(); return { ok: store.remove(id) }; });
    handle('projects:reveal', (_e, id) => { shell.openPath(id ? store.dirOf(id) : store.root); return { ok: true }; });
    handle('projects:run', (_e, id) => { openAppWindow(id); return { ok: true }; });
    handle('projects:prepareOffline', (_e, id) => prepareOffline(id));
    handle('projects:cancelPrepare', (_e, id) => { const j = prepJobs.get(id); if (j) j.canceled = true; return { ok: true }; });
    handle('offline:stats', () => ({ ok: true, ...cache.stats() }));
    handle('offline:clear', async () => {
        const r = await dialog.showMessageBox(mainWin, { type: 'warning', buttons: ['مسح', 'إلغاء'], defaultId: 1, cancelId: 1, title: 'مسح الذاكرة دون اتّصال', message: 'ستحتاج التطبيقاتُ المحفوظة إلى الإنترنت حتى تُجهَّز من جديد.' });
        if (r.response !== 0) return { ok: false, canceled: true };
        cache.clear(); return { ok: true };
    });
}

function setupAppSession() {
    const ses = session.fromPartition(APP_PARTITION);
    ses.setUserAgent(app.userAgentFallback);
    ses.protocol.handle('pne-app', (req) => {
        const u = new URL(req.url);
        const file = store.resolveFile(u.hostname, u.pathname.replace(/^\/+/, '') || 'index.html');
        if (!file) return new Response('not found', { status: 404 });
        const type = /\.html?$/i.test(file) ? 'text/html; charset=utf-8' : /\.js$/i.test(file) ? 'text/javascript' : /\.css$/i.test(file) ? 'text/css' : /\.json$/i.test(file) ? 'application/json' : 'application/octet-stream';
        return new Response(fs.readFileSync(file), { headers: { 'content-type': type } });
    });
    ses.protocol.handle('https', (req) => cache.handle(req));
    ses.protocol.handle('http', (req) => cache.handle(req));
    ses.setPermissionRequestHandler((_wc, perm, cb) => cb(['geolocation', 'fullscreen', 'clipboard-sanitized-write'].includes(perm)));
    return ses;
}

function appWindowOptions(show = true) {
    return {
        width: 1320, height: 860, minWidth: 720, minHeight: 520, show, backgroundColor: '#0B0C0E', autoHideMenuBar: true,
        icon: fs.existsSync(iconPath()) ? iconPath() : undefined,
        webPreferences: { partition: APP_PARTITION, contextIsolation: true, sandbox: true, nodeIntegration: false },
    };
}
function lockAppWindow(w, id) {
    w.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(`pne-app://${id}/`)) { e.preventDefault(); openExternal(url); } });
    w.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
}
function openAppWindow(id) {
    const meta = store.readMeta(id); if (!meta) throw new Error('المشروع غير موجود');
    const existing = appWindows.get(id);
    if (existing && !existing.isDestroyed()) { existing.focus(); return; }
    const w = new BrowserWindow({ ...appWindowOptions(true), title: `${meta.title} — PalNovaa Engine` });
    lockAppWindow(w, id);
    w.on('page-title-updated', (e) => e.preventDefault());
    w.on('closed', () => appWindows.delete(id));
    appWindows.set(id, w);
    w.loadURL(`pne-app://${id}/index.html`);
}

/* تجهيزٌ للعمل دون اتّصال: تحميلٌ كاملٌ في نافذةٍ مخفيّة ← رصدُ البلاطات ← تنزيلُها لمنطقة العرض */
async function prepareOffline(id) {
    if (!store.readMeta(id)) throw new Error('المشروع غير موجود');
    if (prepJobs.has(id)) return { ok: false, reason: 'التجهيزُ جارٍ بالفعل' };
    const job = { canceled: false }; prepJobs.set(id, job);
    const progress = (stage, done = 0, total = 0) => send('projects:prepareProgress', { id, stage, done, total });
    let w;
    try {
        progress('load');
        cache.beginObservation(id);
        w = new BrowserWindow(appWindowOptions(false));
        lockAppWindow(w, id);
        w.webContents.setAudioMuted(true);
        await w.loadURL(`pne-app://${id}/index.html`);
        await waitIdle(w, 9000);                           // وقتٌ للطلبات المتأخّرة (بيانات، بلاطات العرض الأوّل)
        const obs = cache.endObservation();
        w.destroy(); w = null;
        if (job.canceled) return { ok: false, canceled: true };
        progress('tiles', 0, 0);
        const r = await cache.prefetchTiles(obs, (d, t) => progress('tiles', d, t), () => job.canceled);
        if (job.canceled) return { ok: false, canceled: true };
        const info = { tiles: r.tiles, failed: r.failed, layers: obs.tiles.size };
        store.setOffline(id, info);
        progress('done', r.tiles, r.tiles);
        cache.trim();
        return { ok: true, ...info };
    } finally {
        if (w && !w.isDestroyed()) w.destroy();
        if (cache.observing?.appId === id) cache.endObservation();
        prepJobs.delete(id);
    }
}
function waitIdle(w, ms) { return new Promise((ok) => { const t = setTimeout(ok, ms); w.once('closed', () => { clearTimeout(t); ok(); }); }); }

/* ─────────────────────────── التطبيق والتحديثات ─────────────────────────── */
let updater = null, updateState = { status: 'idle' };
/* التحديثُ يُنزَّل في الخلفيّة مرّةً واحدة، ثمّ يُسأل المستخدم: الآن أم لاحقاً.
   «لاحقاً» يعني التثبيتَ عند الإغلاق. ما دام تحديثٌ جاهزاً لا نعيد الفحص
   (كان الفحصُ اليدويّ يعيد مرحلةَ «التنزيل» على الملفّ المخزَّن ويُظهر السؤالَ مرّتين). */
let prompting = false, manualCheck = false;
async function promptRestart(version) {
    if (prompting) return;
    prompting = true;
    try {
        const r = await dialog.showMessageBox(mainWin, {
            type: 'info', buttons: ['إعادة التشغيل الآن', 'لاحقاً'], defaultId: 0, cancelId: 1,
            title: 'تحديثٌ جاهز', message: `نسخةٌ جديدة من PalNovaa Engine (${version}) جاهزة.`,
            detail: 'نُزِّل التحديث. يُثبَّت عند إعادة التشغيل — أو تلقائياً حين تغلق التطبيق.\nقد يطلب ويندوز الموافقة إن كان التطبيقُ مثبّتاً لكلّ المستخدمين.',
        });
        if (r.response === 0) setImmediate(() => updater.quitAndInstall(false, true));
    } finally { prompting = false; }
}
function checkUpdates(manual) {
    if (!updater) {
        if (manual) dialog.showMessageBox(mainWin, { message: 'التحديثُ يعمل في النسخة المثبّتة فقط' });
        return Promise.resolve();
    }
    if (updateState.status === 'ready') { if (manual) promptRestart(updateState.version); return Promise.resolve(); }
    if (updateState.status === 'downloading' || updateState.status === 'checking') {
        if (manual) dialog.showMessageBox(mainWin, { type: 'info', title: 'التحديث', message: `يجري تنزيلُ التحديث${updateState.percent ? ` (${updateState.percent}%)` : ''} — سنُعلمك حين يجهز.` });
        return Promise.resolve();
    }
    manualCheck = !!manual;
    return updater.checkForUpdates().catch(() => {});
}
function setupUpdates() {
    if (!app.isPackaged) return;
    try { updater = require('electron-updater').autoUpdater; } catch { return; }
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    const set = (s) => { updateState = s; send('app:update', s); };
    updater.on('checking-for-update', () => set({ status: 'checking' }));
    updater.on('update-not-available', () => {
        set({ status: 'latest', version: VERSION });
        if (manualCheck) dialog.showMessageBox(mainWin, { type: 'info', title: 'التحديث', message: `لديك أحدثُ نسخة (${VERSION}).` });
        manualCheck = false;
    });
    updater.on('update-available', (i) => set({ status: 'downloading', version: i.version, percent: 0 }));
    updater.on('download-progress', (p) => set({ status: 'downloading', version: updateState.version, percent: Math.round(p.percent) }));
    updater.on('error', (e) => {
        set({ status: 'error', reason: String(e && e.message || e).slice(0, 160) });
        if (manualCheck) dialog.showMessageBox(mainWin, { type: 'warning', title: 'التحديث', message: 'تعذّر التحقّق من التحديثات الآن.', detail: 'تحقّق من اتّصالك ثمّ أعد المحاولة.' });
        manualCheck = false;
    });
    updater.on('update-downloaded', (i) => {
        manualCheck = false;
        set({ status: 'ready', version: i.version });
        promptRestart(i.version);
    });
    setTimeout(() => checkUpdates(false), 4000);
    setInterval(() => checkUpdates(false), 6 * 3600 * 1000);
}
function registerApp() {
    handle('app:info', () => ({ ok: true, version: VERSION, platform: process.platform, arch: process.arch, offline: offlineMode, update: updateState, cores: require('os').cpus().length, memoryGB: Math.round(require('os').totalmem() / 1073741824) }));
    handle('app:checkUpdates', async () => { if (!updater) return { ok: false, reason: 'التحديثُ يعمل في النسخة المثبّتة فقط' }; await checkUpdates(true); return { ok: true, update: updateState }; });
    handle('app:retryOnline', () => { mainWin.loadURL(START); return { ok: true }; });
    handle('app:openData', () => { shell.openPath(store.root); return { ok: true }; });
}

function buildMenu() {
    const tpl = [
        { label: 'ملف', submenu: [
            { label: 'المحرّك', accelerator: 'CmdOrCtrl+H', click: () => mainWin?.loadURL(START) },
            { label: 'مجلّد المشاريع المحلّيّة', click: () => shell.openPath(store.root) },
            { type: 'separator' }, { role: 'quit', label: 'خروج' } ] },
        { label: 'عرض', submenu: [
            { role: 'reload', label: 'إعادة تحميل' }, { role: 'forceReload', label: 'إعادة تحميلٍ كاملة' },
            { type: 'separator' }, { role: 'resetZoom', label: 'الحجم الأصليّ' }, { role: 'zoomIn', label: 'تكبير' }, { role: 'zoomOut', label: 'تصغير' },
            { type: 'separator' }, { role: 'togglefullscreen', label: 'ملء الشاشة' },
            ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }]) ] },
        { label: 'مساعدة', submenu: [
            { label: 'التحقّق من التحديثات', click: () => checkUpdates(true) },
            { label: 'palnovaa.com', click: () => shell.openExternal(SITE) },
            { label: `عن PalNovaa Engine ${VERSION}`, click: () => dialog.showMessageBox(mainWin, { title: 'PalNovaa Engine', message: `PalNovaa Engine ${VERSION}`, detail: `Electron ${process.versions.electron} · Chromium ${process.versions.chrome}\n© PalNovaa` }) } ] },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

app.on('second-instance', () => { if (mainWin) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus(); } });
app.on('window-all-closed', () => app.quit());

app.whenReady().then(() => {
    nativeTheme.themeSource = 'dark';
    const data = app.getPath('userData');
    engine = new LocalEngine({ extensionPath: resPath('vendor', 'duckdb', 'spatial.duckdb_extension'), tempDir: path.join(data, 'tmp') });
    store = new ProjectStore(path.join(app.getPath('documents'), 'PalNovaa Engine', 'Projects'));
    cache = new OfflineCache({ dir: path.join(data, 'offline-cache'), net, userAgent: `PalNovaaEngine-Desktop/${VERSION} (+https://palnovaa.com)` });
    setupAppSession();
    registerLocal(); registerProjects(); registerApp();
    buildMenu();
    createMain();
    setupUpdates();
    // تسخينُ DuckDB والامتداد المكانيّ في الخلفيّة — فلا ينتظر المستخدمُ ثانيتين عند أوّل ملفّ
    setTimeout(() => { engine.init().catch(() => {}); }, 3000);
    setTimeout(() => { try { cache.trim(); } catch { /* */ } }, 30000);
    // اختباراتُ الدخان لا تُشحن في المثبّت (مستثناةٌ من الحزمة) — تعمل من شجرة المصدر فقط
    if (DEV_TEST && process.env.PNE_UI) require('./smoke').runUi({ app, mainWin, store });
    else if (!app.isPackaged && process.env.PNE_SMOKE) require('./smoke').run({ app, mainWin, engine, store, cache, openAppWindow, prepareOffline });
});
