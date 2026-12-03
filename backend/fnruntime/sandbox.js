/* ============================================================================
   PalNovaa Functions — العازل (Sandbox)
   ----------------------------------------------------------------------------
   يشغّل «دالّة خادم» كتبها المحرّك لتطبيقٍ ما داخل محرّك JavaScript منفصلٍ تماماً
   (QuickJS مُجمَّعاً إلى WebAssembly). العزل حقيقيّ لا تجميليّ:
     • لا require ولا process ولا نظام ملفّات ولا شبكة — لا شيء من Node يصل للكود.
     • ذاكرةٌ مسقوفة (افتراضيّاً 32MB) ومكدّسٌ مسقوف، ومقاطعةٌ آليّة للحلقات اللانهائيّة.
     • كلّ استدعاءٍ في «سياقٍ» جديد يُتلَف بعده — لا حالةَ تتسرّب بين الطلبات ولا بين التطبيقات.
   الكود يرى فقط ما نمرّره صراحةً: الطلب (req) وواجهة pn (بيانات التطبيق، fetch محميّ، log).
   ============================================================================ */
const { newQuickJSWASMModule } = require('quickjs-emscripten');

const LIMITS = {
    memory: 32 * 1024 * 1024,
    stack: 512 * 1024,
    cpuMs: 1500,          // وقتُ تنفيذ الكود نفسه (لا يُحسب انتظار الشبكة)
    wallMs: 15000,        // السقف الكلّيّ للاستدعاء
    outBytes: 1024 * 1024,
    logLines: 60,
};

let modP = null;
const mod = () => (modP ||= newQuickJSWASMModule());

// تمهيدٌ داخل العازل: يبني pn وconsole فوق دالّة مضيفٍ واحدة (__host) تأخذ/تعيد JSON
const PRELUDE = `
"use strict";
const __call = (name, args) => __host(name, JSON.stringify(args)).then((s) => (s === undefined ? undefined : JSON.parse(s)));
const __coll = (kind, c) => ({
  list: (q) => __call('data', [kind, c, 'list', q || {}]),
  get: (id) => __call('data', [kind, c, 'get', id]),
  add: (o) => __call('data', [kind, c, 'add', o || {}]),
  update: (id, o) => __call('data', [kind, c, 'update', id, o || {}]),
  set: (id, o) => __call('data', [kind, c, 'set', id, o || {}]),
  remove: (id) => __call('data', [kind, c, 'remove', id]),
});
const __fmt = (a) => a.map((x) => (typeof x === 'string' ? x : (() => { try { return JSON.stringify(x); } catch (e) { return String(x); } })())).join(' ');
globalThis.console = { log: (...a) => __log('log', __fmt(a)), info: (...a) => __log('log', __fmt(a)), warn: (...a) => __log('warn', __fmt(a)), error: (...a) => __log('error', __fmt(a)) };
globalThis.pn = Object.freeze({
  app: __req.app,
  user: __req.user,
  data: Object.freeze({ shared: (c) => __coll('shared', c), private: (c) => __coll('private', c) }),
  fetch: (url, opts) => __call('fetch', [url, opts || {}]),
  json: (body, status) => ({ status: status || 200, json: body }),
  error: (message, status) => ({ status: status || 400, json: { ok: false, error: String(message) } }),
});
`;

// تحويلُ صيغ التصدير الشائعة إلى معالجٍ عامّ
function wrapSource(src) {
    let s = String(src || '');
    if (/^\s*export\s+default\s+/m.test(s)) s = s.replace(/^\s*export\s+default\s+/m, 'globalThis.__handler = ');
    else if (/module\.exports\s*=/.test(s)) s = s.replace(/module\.exports\s*=/, 'globalThis.__handler =');
    else if (/\b(async\s+)?function\s+handler\s*\(/.test(s)) s += '\nglobalThis.__handler = handler;';
    // تصديراتٌ مسمّاة أخرى تُعامَل كتصريحاتٍ عاديّة
    s = s.replace(/^\s*export\s+(?=(async\s+)?function|const|let|class)/gm, '');
    return s;
}

/**
 * @param {object} o { source, req, host: { data(kind,col,op,...args), fetch(url,opts) }, limits? }
 * @returns {Promise<{ status, headers, body, logs, ms, error? }>}
 */
async function run(o) {
    const L = { ...LIMITS, ...(o.limits || {}) };
    const QJS = await mod();
    const rt = QJS.newRuntime();
    rt.setMemoryLimit(L.memory);
    rt.setMaxStackSize(L.stack);
    let cpu = 0, segStart = 0;
    const enter = () => { segStart = Date.now(); };
    const leave = () => { if (segStart) cpu += Date.now() - segStart; segStart = 0; };
    rt.setInterruptHandler(() => (segStart ? cpu + (Date.now() - segStart) : cpu) > L.cpuMs);
    const vm = rt.newContext();
    const logs = [];
    const t0 = Date.now();
    let disposed = false;
    const pending = new Set();
    const pump = () => { if (disposed) return; enter(); try { rt.executePendingJobs(); } finally { leave(); } };

    try {
        // __req
        const reqH = vm.unwrapResult(vm.evalCode(`JSON.parse(${JSON.stringify(JSON.stringify(o.req || {}))})`));
        vm.setProp(vm.global, '__req', reqH); reqH.dispose();
        // __log
        const logFn = vm.newFunction('__log', (lvl, msg) => {
            if (logs.length < L.logLines) logs.push({ level: vm.getString(lvl), msg: vm.getString(msg).slice(0, 2000) });
        });
        vm.setProp(vm.global, '__log', logFn); logFn.dispose();
        // __host(name, argsJson) → Promise<json>
        const hostFn = vm.newFunction('__host', (nameH, argsH) => {
            const name = vm.getString(nameH);
            let args = [];
            try { args = JSON.parse(vm.getString(argsH)); } catch { /* */ }
            const d = vm.newPromise();
            const work = (async () => {
                if (name === 'data') return o.host.data(...args);
                if (name === 'fetch') return o.host.fetch(...args);
                throw new Error('unknown host call: ' + name);
            })();
            pending.add(work);
            work.then((v) => {
                pending.delete(work);
                if (disposed) return;
                const s = v === undefined ? vm.undefined : vm.newString(JSON.stringify(v));
                d.resolve(s); if (s !== vm.undefined) s.dispose(); d.dispose(); pump();
            }, (e) => {
                pending.delete(work);
                if (disposed) return;
                const err = vm.newError(String((e && e.message) || e).slice(0, 500));
                d.reject(err); err.dispose(); d.dispose(); pump();
            });
            return d.handle;
        });
        vm.setProp(vm.global, '__host', hostFn); hostFn.dispose();

        enter();
        const pre = vm.evalCode(PRELUDE, 'prelude.js'); leave();
        if (pre.error) { const e = vm.dump(pre.error); pre.error.dispose(); throw new Error('prelude: ' + JSON.stringify(e)); }
        pre.value.dispose();

        enter();
        const user = vm.evalCode(wrapSource(o.source), 'function.js'); leave();
        if (user.error) { const e = vm.dump(user.error); user.error.dispose(); return fail(500, 'خطأٌ في كود الدالّة: ' + errMsg(e), logs, t0); }
        user.value.dispose();

        enter();
        const call = vm.evalCode(`(typeof globalThis.__handler === 'function') ? Promise.resolve(globalThis.__handler(__req, pn)).then((r) => JSON.stringify(r === undefined ? null : r)) : Promise.reject(new Error('الدالّة لا تُصدِّر معالجاً: استعمل export default async function (req, pn) {...}'))`, 'call.js');
        leave();
        if (call.error) { const e = vm.dump(call.error); call.error.dispose(); return fail(500, errMsg(e), logs, t0); }
        const promH = call.value;
        pump();
        const settled = vm.resolvePromise(promH);
        promH.dispose();
        pump();
        const res = await Promise.race([settled, new Promise((r) => setTimeout(() => r({ timeout: true }), L.wallMs))]);
        if (res.timeout) return fail(504, `تجاوزت الدالّة المهلة (${L.wallMs / 1000}ث)`, logs, t0);
        if (res.error) { const e = vm.dump(res.error); res.error.dispose(); return fail(500, errMsg(e), logs, t0); }
        const out = vm.getString(res.value); res.value.dispose();
        if (out.length > L.outBytes) return fail(500, 'ردُّ الدالّة أكبر من 1MB', logs, t0);
        return { ...normalize(JSON.parse(out)), logs, ms: Date.now() - t0, cpuMs: cpu };
    } catch (e) {
        const m = String(e && e.message || e);
        if (/interrupted/i.test(m)) return fail(508, `تجاوزت الدالّة حدّ المعالجة (${L.cpuMs}ms) — حلقةٌ لا تنتهي؟`, logs, t0);
        if (/out of memory/i.test(m)) return fail(507, 'تجاوزت الدالّة حدّ الذاكرة (32MB)', logs, t0);
        return fail(500, m.slice(0, 400), logs, t0);
    } finally {
        disposed = true;
        try { vm.dispose(); } catch { /* */ }
        try { rt.dispose(); } catch { /* */ }
    }

    function errMsg(e) {
        const m = (e && (e.message || e.name)) ? `${e.name && e.name !== 'Error' ? e.name + ': ' : ''}${e.message || ''}` : String(e);
        if (/interrupted/i.test(m)) return `تجاوزت الدالّة حدّ المعالجة (${L.cpuMs}ms) — حلقةٌ لا تنتهي؟`;
        if (/out of memory/i.test(m)) return 'تجاوزت الدالّة حدّ الذاكرة (32MB)';
        return m.slice(0, 400);
    }
}

function fail(status, message, logs, t0) {
    if (status === 500 && /حدّ المعالجة/.test(message)) status = 508;
    if (status === 500 && /حدّ الذاكرة/.test(message)) status = 507;
    return { status, headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ ok: false, error: message }), logs, ms: Date.now() - t0, error: message };
}

// الردّ: {status,json,headers} | {status,body,headers} | قيمةٌ عاديّة ⇒ JSON 200
function normalize(r) {
    const H = (h) => {
        const out = {};
        if (h && typeof h === 'object') for (const [k, v] of Object.entries(h)) {
            const key = String(k).toLowerCase();
            if (/^(content-type|cache-control|x-[a-z0-9-]+)$/.test(key)) out[key] = String(v).slice(0, 300);   // لا set-cookie ولا ترويساتٌ حسّاسة
        }
        return out;
    };
    if (r && typeof r === 'object' && !Array.isArray(r) && ('status' in r || 'json' in r || 'body' in r) && Object.keys(r).every((k) => ['status', 'json', 'body', 'headers'].includes(k))) {
        const status = Math.min(599, Math.max(200, parseInt(r.status, 10) || 200));
        if ('json' in r) return { status, headers: { 'content-type': 'application/json; charset=utf-8', ...H(r.headers) }, body: JSON.stringify(r.json) };
        return { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...H(r.headers) }, body: typeof r.body === 'string' ? r.body : JSON.stringify(r.body) };
    }
    return { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(r) };
}

module.exports = { run, wrapSource, LIMITS };
