/* PalNovaa Engine — ما يراه المستخدم أثناء البناء:
   1) parseLive: يحوّل بثّ الموديل الخام إلى ملفّاتٍ حقيقيّة مرتّبة (===FILE: …===)، أو إلى
      «تعديلات» (كتل SEARCH/REPLACE) تُعرض كفروقاتٍ واضحة — بدل كتلةٍ واحدة من النصّ الخام.
   2) BuildEta: الوقتُ المتوقّع — يبدأ من وسيط بناءاتٍ حقيقيّة مشابهة (الخادم /eta) ثمّ يتحسّن
      لحظيّاً من سرعة الكتابة الفعليّة وحجم الناتج المتوقّع. لا أرقامَ سالبة ولا وعودٌ كاذبة. */
import React, { useEffect, useState } from 'react';

const stripFence = (t) => t.replace(/^\s*```[\w-]*[ \t]*\n?/, '').replace(/\n?```\s*$/, '');

// كتلُ التعديل التفاضليّ (قد تكون ناقصةً أثناء البثّ)
function parseHunks(text) {
  const out = [];
  const re = /<<<<<<< SEARCH\n?([\s\S]*?)(?:\n?=======\n?([\s\S]*?)(?:\n?>>>>>>> REPLACE|$)|$)/g;
  let m;
  while ((m = re.exec(text))) {
    if (m.index === re.lastIndex) re.lastIndex++;
    out.push({ search: m[1] || '', replace: m[2] ?? null, done: /\n?>>>>>>> REPLACE/.test(m[0]) });
  }
  return out;
}

export function parseLive(raw) {
  const text = String(raw || '');
  if (!text) return { files: [], current: null, diff: false };
  const diff = text.includes('<<<<<<< SEARCH');
  if (/^===FILE:\s*.+?\s*===\s*$/m.test(text)) {
    const parts = text.split(/^===FILE:\s*(.+?)\s*===\s*$/m);   // [قبل، اسم، محتوى، اسم، محتوى…]
    const files = [];
    for (let i = 1; i < parts.length; i += 2) {
      const name = parts[i].trim();
      const body = stripFence((parts[i + 1] || '').replace(/^\n/, ''));
      const ex = files.find((f) => f.name === name);
      const f = { name, code: body.replace(/\s+$/, ''), done: i + 2 < parts.length, hunks: body.includes('<<<<<<< SEARCH') ? parseHunks(body) : null };
      if (ex) Object.assign(ex, f); else files.push(f);
    }
    return { files, current: files.length ? files[files.length - 1].name : null, diff };
  }
  if (diff) {
    return { files: [{ name: 'index.html', code: text, done: false, hunks: parseHunks(text) }], current: 'index.html', diff: true };
  }
  // ملفٌّ واحد: نُسقط أيّ تمهيدٍ أو سياجِ Markdown قبل المستند
  let body = stripFence(text);
  const at = body.search(/<!doctype|<html/i);
  if (at > 0) body = body.slice(at);
  return { files: [{ name: 'index.html', code: body, done: false }], current: 'index.html', diff: false };
}

export const langOf = (n) => (/\.css$/i.test(n) ? 'css' : /\.(m?js|cjs)$/i.test(n) ? 'javascript' : /\.json$|\.geojson$/i.test(n) ? 'json' : /\.md$/i.test(n) ? 'markdown' : 'xml');

/* ---------- الوقت ---------- */
export const fmtDur = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// تقديرُ الإجماليّ: خطٌّ أساسيّ من الخادم، يُصحَّح بسرعة الكتابة الحقيقيّة كلّما تقدّم الكود
export function projectTotal({ eta, startAt, codeAt, queueMs = 0, streamLen = 0, now = Date.now() }) {
  const base = eta?.ms || 60000;
  if (!codeAt || streamLen < 200 || !eta?.chars) return base;
  const codeElapsed = Math.max(1, now - codeAt);
  const rate = streamLen / codeElapsed;                                 // حرف/ms
  const leftChars = Math.max(0, eta.chars * 1.02 - streamLen);
  const projected = (codeAt - startAt - queueMs) + codeElapsed + leftChars / rate + 2500;   // + الفحص والمعاينة
  const w = Math.min(0.85, streamLen / (eta.chars * 0.6));              // الثقةُ بالقياس تزداد مع التقدّم
  return Math.round(base * (1 - w) + projected * w);
}

export function BuildEta({ m, streamLen }) {
  const [, tick] = useState(0);
  const running = m.state === 'running';
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [running]);
  if (!m.startAt) return null;
  if (m.state === 'done' && m.totalMs) {
    return <div className="pn-eta done"><span className="pn-eta-ic">⏱</span>اكتمل في <b>{fmtDur(m.totalMs)}</b>{m.eta?.ms ? <small>· المتوقّع كان {fmtDur(m.eta.ms)}</small> : null}</div>;
  }
  if (!running) return null;
  const now = Date.now();
  const queued = m.queue > 0;
  const queueMs = (m.queueMs || 0) + (m.queueSince ? now - m.queueSince : 0);
  const elapsed = Math.max(0, now - m.startAt - queueMs);
  if (queued) {
    return <div className="pn-eta wait"><span className="pn-eta-ic">⏳</span>بانتظار دورك — يبدأ العدّ حين يبدأ البناء{m.eta?.ms ? <small>· مدّة البناء المتوقّعة {fmtDur(m.eta.ms)}</small> : null}</div>;
  }
  if (!m.eta) return <div className="pn-eta"><span className="pn-eta-ic">⏱</span>مرّ <b>{fmtDur(elapsed)}</b><small>· نحسب الوقت المتوقّع…</small></div>;
  const total = projectTotal({ eta: m.eta, startAt: m.startAt, codeAt: m.codeAt, queueMs, streamLen, now });
  const left = total - elapsed;
  const pct = Math.min(97, Math.round((elapsed / Math.max(total, 1)) * 100));
  const over = left < -5000;
  return (
    <div className={`pn-eta ${over ? 'over' : ''}`} title={m.eta.samples ? `مبنيٌّ على ${m.eta.samples} بناءً مشابهاً` : 'تقديرٌ مبدئيّ'}>
      <span className="pn-eta-ic">⏱</span>
      {over
        ? <>يستغرق أطول قليلاً من المعتاد — مرّ <b>{fmtDur(elapsed)}</b></>
        : <>متبقٍّ تقريباً <b>{left < 8000 ? 'ثوانٍ' : fmtDur(left)}</b><small>· المتوقّع {fmtDur(total)} · مرّ {fmtDur(elapsed)}</small></>}
      <i className="pn-eta-bar"><span style={{ width: `${over ? 100 : pct}%` }} /></i>
    </div>
  );
}
