/* الجسرُ الضيّق بين صفحة المحرّك وسطح المكتب: window.palnovaaDesktop
   يعمل في الإطار الرئيسيّ فقط (لا في إطارات المعاينة)، والعمليّةُ الرئيسيّة تتحقّق من المصدر ثانيةً. */
const { contextBridge, ipcRenderer } = require('electron');

const call = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
const on = (ch) => (cb) => {
    const h = (_e, p) => { try { cb(p); } catch { /* */ } };
    ipcRenderer.on(ch, h);
    return () => ipcRenderer.removeListener(ch, h);
};
const version = (navigator.userAgent.match(/PalNovaaDesktop\/(\S+)/) || [])[1] || '';

contextBridge.exposeInMainWorld('palnovaaDesktop', Object.freeze({
    isDesktop: true,
    version,
    app: Object.freeze({
        info: call('app:info'),
        checkUpdates: call('app:checkUpdates'),
        retryOnline: call('app:retryOnline'),
        openData: call('app:openData'),
        onUpdate: on('app:update'),
    }),
    local: Object.freeze({
        pick: call('local:pick'),               // ({ folder? }) → وصفُ الملفّ وطبقاته
        sample: call('local:sample'),           // (id, options) → { rows, total }
        toGeoJSON: call('local:toGeoJSON'),     // (id, options) → { content, count, bytes }
        export: call('local:export'),           // (id, options+format) → حوارُ حفظ ثمّ { count, bytes, fileName }
        reveal: call('local:reveal'),
    }),
    projects: Object.freeze({
        list: call('projects:list'),
        save: call('projects:save'),            // ({ slug, title, html })
        remove: call('projects:remove'),
        reveal: call('projects:reveal'),
        run: call('projects:run'),
        prepareOffline: call('projects:prepareOffline'),
        cancelPrepare: call('projects:cancelPrepare'),
        onPrepareProgress: on('projects:prepareProgress'),
    }),
    offline: Object.freeze({
        stats: call('offline:stats'),
        clear: call('offline:clear'),
    }),
}));
