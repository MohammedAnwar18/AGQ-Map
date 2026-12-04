/* PalNovaa Topology — العامل: كلّ التحليل هنا كي تبقى الواجهة سلسة. لا شبكة ولا تخزين. */
import * as E from './engine.js';

const CMDS = new Set(['addLayers', 'removeLayer', 'renameLayer', 'validate', 'fix', 'fixAll', 'undo', 'setException', 'exportLayer', 'errorReport', 'reset', 'canUndo', 'ping']);
self.onmessage = (ev) => {
  const { id, cmd, args } = ev.data || {};
  if (!CMDS.has(cmd)) { self.postMessage({ id, ok: false, error: 'أمرٌ غير معروف' }); return; }
  const progress = (p) => self.postMessage({ id, type: 'progress', ...p });
  try {
    const result = E[cmd](args || {}, progress);
    self.postMessage({ id, ok: true, result, canUndo: E.canUndo() });
  } catch (e) {
    self.postMessage({ id, ok: false, error: e?.message || String(e), canUndo: E.canUndo() });
  }
};
