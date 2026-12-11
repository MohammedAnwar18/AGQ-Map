/* تبويب «التصميم» — PalNovaa Design Intelligence
   يُفتح عند وصول البناء إلى مرحلة التصميم: يعرض مواصفةَ المشروع (الشخصيّة، الخطوط، الألوان، السلالم، المكوّنات)
   ثمّ تقريرَ الفحص بعد البناء. لمشروعٍ محفوظ يجلب المواصفةَ والتقرير من /engine/design/audit (حتميٌّ بلا كلفة). */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { jpost } from './kit';
import './DesignPanel.css';

const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];
const AREA = { method: 'المنهج', hierarchy: 'التسلسل', layout: 'التخطيط', type: 'الخطوط', color: 'الألوان', depth: 'العمق', imagery: 'الصور', finish: 'اللمسات', component: 'المكوّنات', a11y: 'الوصول' };
const lum = (h) => { const n = parseInt(String(h).slice(1, 7), 16); if (Number.isNaN(n)) return 1; const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ink = (h) => (lum(h) > 0.4 ? '#111418' : '#ffffff');

function useFonts(href) {
  useEffect(() => {
    if (!href || !/^https:\/\/fonts\.googleapis\.com\//.test(href)) return;
    let l = document.getElementById('pn-di-fonts');
    if (!l) { l = document.createElement('link'); l.id = 'pn-di-fonts'; l.rel = 'stylesheet'; document.head.appendChild(l); }
    if (l.href !== href) l.href = href;
  }, [href]);
}

function Section({ n, title, sub, children, wide }) {
  return (
    <section className={`di-sec ${wide ? 'wide' : ''}`}>
      <header><span className="di-n">{n}</span><div><h3>{title}</h3>{sub && <p>{sub}</p>}</div></header>
      {children}
    </section>
  );
}

export default function DesignPanel({ spec: liveSpec, report: liveReport, busy, html, files, onFix }) {
  const [fetched, setFetched] = useState(null);   // { spec, report } لمشروعٍ محفوظ أو بعد «أعد الفحص»
  const [state, setState] = useState('');          // '' | loading | error
  const asked = useRef('');
  const key = html ? `${html.length}:${html.slice(-200)}` : '';

  const audit = async (force) => {
    if (!html || busy) return;
    if (!force && asked.current === key) return;
    asked.current = key; setState('loading');
    try {
      const d = await jpost('/engine/design/audit', files && Object.keys(files).length ? { files } : { html });
      if (!d?.ok) throw new Error(d?.reason || '');
      setFetched({ key, forced: !!force, spec: d.spec, report: { score: d.score, grade: d.grade, issues: d.issues || [], checked: d.checked, fix: d.fix } });
      setState('');
    } catch { setState('error'); }
  };
  // مشروعٌ مفتوح بلا مواصفةٍ حيّة ⇒ نفحصه مرّةً عند فتح التبويب
  useEffect(() => { if (html && !busy && !(liveSpec && liveReport)) audit(false); }, [key, busy]); // eslint-disable-line react-hooks/exhaustive-deps

  const fresh = fetched && fetched.key === key ? fetched : null;
  const spec = liveSpec || fresh?.spec || null;
  const report = (fresh?.forced && fresh.report) || liveReport || fresh?.report || null;
  useFonts(spec?.fonts?.href);

  const scale = useMemo(() => {
    if (!spec) return [];
    const t = spec.type || {}, b = t.base || 16, r = t.ratio || 1.25, s = t.scale || {};
    const px = (k, n) => s[k] || Math.round(b * r ** n);
    return [['العرضُ الكبير', '5xl', px('5xl', 6), 'head'], ['عنوانٌ رئيسيّ h1', '4xl', px('4xl', 5), 'head'], ['عنوانُ قسم h2', '3xl', px('3xl', 4), 'head'], ['عنوانٌ فرعيّ h3', 'xl', px('xl', 2), 'head'], ['المتن', 'md', s.md || b, 'body'], ['نصٌّ ثانويّ', 'sm', s.sm || Math.max(13, Math.round(b * 0.88)), 'body'], ['تسمية', 'xs', s.xs || Math.max(12, Math.round(b * 0.78)), 'body']];
  }, [spec]);

  if (!spec && !report) {
    return (
      <div className="di di-empty" dir="rtl">
        <div>
          <span className="di-kick">PalNovaa Design Intelligence</span>
          {busy ? <><h2>يحلّل المحرّك مشروعك…</h2><p>تظهر هنا مواصفةُ التصميم عند الوصول إلى مرحلة التصميم: الشخصيّة، الخطوط، الألوان، والقواعد التي سيلتزم بها الكود.</p></>
            : state === 'loading' ? <><h2>أفحص تصميم التطبيق…</h2><p>فحصٌ برمجيٌّ سريع بلا أيّ تكلفة.</p></>
            : html ? <><h2>تعذّر الفحص</h2><p>أعد المحاولة بعد لحظة.</p><button type="button" className="di-btn" onClick={() => audit(true)}>أعد الفحص</button></>
            : <><h2>لا تصميمَ بعد</h2><p>ابدأ بناءً جديداً، وستُبنى مواصفةُ تصميمٍ خاصّة بمشروعك قبل كتابة سطرٍ من الكود.</p></>}
        </div>
      </div>
    );
  }

  const c = spec?.colors || {}, roles = c.roles || {}, con = c.contrast || {};
  const font = (k) => (spec?.fonts?.[k] ? `"${spec.fonts[k]}", system-ui, sans-serif` : undefined);
  /* معاينةُ المكوّنات برموز المشروع نفسها */
  const R = spec?.radius || {};
  const vars = spec ? {
    '--d-bg': roles.bg || '#fff', '--d-sf': roles.surface || '#fff', '--d-sf2': roles['surface-2'] || roles.surface, '--d-line': roles.line || '#e5e7eb', '--d-tx': roles.text || '#111', '--d-tx2': roles['text-2'] || '#555', '--d-tx3': roles['text-3'] || '#777',
    '--d-ac': roles.accent || '#333', '--d-on': roles['on-accent'] || '#fff', '--d-acs': roles['accent-soft'] || 'transparent', '--d-act': roles['accent-text'] || roles.accent, '--d-r': `${R.md ?? 8}px`, '--d-rl': `${R.lg ?? R.md ?? 8}px`, '--d-pill': `${R.pill ?? R.md ?? 8}px`,
    '--d-sh': spec.shadow?.[1] || 'none', '--d-sh3': spec.shadow?.[2] || 'none', '--d-h': font('head'), '--d-b': font('body'), '--d-hw': spec.type?.headWeight || 700, '--d-ctl': `${spec.density?.ctl || 42}px`,
  } : {};
  const sc = report?.score;
  const tone = sc == null ? '' : sc >= 90 ? 'ok' : sc >= 75 ? 'good' : sc >= 55 ? 'mid' : 'low';

  return (
    <div className="di" dir="rtl">
      <div className="di-in">
        <header className="di-top">
          <span className="di-kick">PalNovaa Design Intelligence{spec?.saved ? ' · مواصفةٌ محفوظة في المشروع' : ''}</span>
          {spec ? <>
            <h2>شخصيّةٌ {spec.personality?.name}{spec.profile?.kind && spec.composition ? <small> · {spec.composition.name}</small> : null}</h2>
            <p className="di-mood">{spec.personality?.mood}{spec.direction ? ` — ${spec.direction}` : ''}</p>
            <div className="di-tags">
              {[spec.colors?.theme && (spec.colors.theme === 'dark' ? 'سمةٌ داكنة' : 'سمةٌ فاتحة'), spec.density?.name && `كثافةٌ ${spec.density.name}`, spec.motion?.name && `حركةٌ ${spec.motion.name}`, spec.fonts && `${spec.fonts.head} / ${spec.fonts.body}`, spec.colors?.source === 'brand' ? 'من هويّتك' : spec.colors?.source === 'decision' ? 'ألوانٌ من اختيارك' : null].filter(Boolean).map((t) => <span key={t}>{t}</span>)}
            </div>
          </> : <h2>فحصُ التصميم</h2>}
          {busy && <p className="di-live"><i />المحرّك يكتب الكود الآن وفق هذه المواصفة، ويفحصه بعد الانتهاء.</p>}
        </header>

        {report && (
          <section className={`di-score ${tone}`}>
            <div className="di-ring" style={{ '--p': `${sc}` }}><b>{sc}</b><small>من 100</small></div>
            <div className="di-sc-t">
              <h3>فحصُ التصميم: {report.grade}</h3>
              <p>{report.issues?.length ? `${report.issues.length} ملاحظة` : 'لا ملاحظات'} — فحصٌ برمجيٌّ لـ{report.checked || 40} قاعدة{report.visual?.length ? '، ونظرةٌ على لقطة الشاشة' : ''}.</p>
              <div className="di-acts">
                {!!report.issues?.length && onFix && <button type="button" className="di-btn" disabled={busy} onClick={() => onFix(report.fix || ('أصلح ملاحظات التصميم هذه فقط، بأصغر تعديلٍ ممكن وبرموز المشروع نفسها:\n' + report.issues.slice(0, 8).map((x) => `• [${x.rule}] ${x.msg} ⇐ ${x.fix}`).join('\n')))}>أصلح الملاحظات</button>}
                <button type="button" className="di-btn ghost" disabled={busy || state === 'loading'} onClick={() => audit(true)}>{state === 'loading' ? 'يفحص…' : 'أعد الفحص'}</button>
              </div>
            </div>
            {!!report.issues?.length && (
              <ul className="di-issues">
                {report.issues.map((x, i) => (
                  <li key={i} className={x.gate ? 'gate' : ''}>
                    <span className="di-rule" title={AREA[x.area] || ''}>{x.rule}</span>
                    <div><b>{x.msg}</b><small>{x.fix}</small></div>
                  </li>
                ))}
                {(report.visual || []).map((x, i) => (
                  <li key={`v${i}`}><span className="di-rule eye">لقطة</span><div><b>{x.what}</b>{x.fix && <small>{x.fix}</small>}</div></li>
                ))}
              </ul>
            )}
          </section>
        )}

        {spec && (
          <div className="di-grid">
            <Section n="01" title="الخطوط" sub={[spec.fonts?.headFeel && `العناوين: ${spec.fonts.headFeel}`, spec.fonts?.bodyFeel && `المتن: ${spec.fonts.bodyFeel}`].filter(Boolean).join(' · ')} wide>
              <div className="di-specimen">
                <div className="di-sp-h" style={{ fontFamily: font('head'), fontWeight: spec.type?.headWeight || 700 }}>أبجد هوّز<span style={{ fontFamily: font('latin') || font('head') }}> Aa 123</span></div>
                <div className="di-sp-n"><b>{spec.fonts?.head}</b><span>{spec.fonts?.body}{spec.fonts?.latin ? ` · ${spec.fonts.latin}` : ''}</span></div>
              </div>
              <ol className="di-scale">
                {scale.map(([label, k, px, fam]) => (
                  <li key={k}>
                    <span className="di-sc-l">{label}<em className="mono">--fs-{k} · {px}px</em></span>
                    <span className="di-sc-s" style={{ fontFamily: font(fam === 'head' ? 'head' : 'body'), '--fz': `${px}px`, fontWeight: fam === 'head' ? spec.type?.headWeight || 700 : 400 }}>{fam === 'head' ? 'تصميمٌ أنيق' : 'نصٌّ مريحٌ للقراءة بطولِ سطرٍ محدود.'}</span>
                  </li>
                ))}
              </ol>
            </Section>

            <Section n="02" title="الألوان" sub="درجاتٌ مشتقّة من لونٍ أساسيّ، ورماديّاتٌ بالحرارة نفسها، وتباينٌ مضمون">
              {c.primary?.length > 0 && <div className="di-ramp">{c.primary.map((x, i) => <span key={x + i} style={{ background: x, color: ink(x) }} title={`--primary-${STEPS[i]} ${x}`}>{STEPS[i]}</span>)}</div>}
              {c.gray?.length > 0 && <div className="di-ramp">{c.gray.map((x, i) => <span key={x + i} style={{ background: x, color: ink(x) }} title={`--gray-${STEPS[i]} ${x}`}>{STEPS[i]}</span>)}</div>}
              <div className="di-roles">
                {[['الخلفيّة', 'bg'], ['السطح', 'surface'], ['النصّ', 'text', con.text], ['الثانويّ', 'text-2', con.text2], ['المساعد', 'text-3', con.text3], ['التمييز', 'accent', con.onAccent]].filter(([, k]) => roles[k]).map(([t, k, ratio]) => (
                  <div key={k}><i style={{ background: roles[k] }} /><b>{t}</b><span className="mono">{roles[k]}</span>{ratio ? <em className={ratio >= 4.5 ? 'aa' : 'no'}>{ratio}:1{ratio >= 7 ? ' AAA' : ratio >= 4.5 ? ' AA' : ''}</em> : null}</div>
                ))}
              </div>
              {c.semantic && <div className="di-sem">{Object.entries(c.semantic).map(([k, x]) => <span key={k}><i style={{ background: x }} />{({ success: 'نجاح', warning: 'تحذير', danger: 'خطأ', info: 'معلومة' })[k] || k}</span>)}</div>}
            </Section>

            <Section n="03" title="المكوّنات" sub="معاينةٌ حيّة برموز مشروعك">
              <div className="di-demo" style={vars}>
                <div className="di-d-card">
                  <small>عنوانٌ صغير</small>
                  <h4>الإجراءُ الأهمّ واضحٌ من النظرة الأولى</h4>
                  <p>نصٌّ ثانويٌّ هادئ يشرح الفكرة، بلونٍ أخفّ لا يصعب قراءته.</p>
                  <label>البريد الإلكترونيّ<input readOnly value="" placeholder="name@example.com" /></label>
                  <div className="di-d-btns"><button type="button" className="p">الفعلُ الرئيسيّ</button><button type="button" className="s">ثانويّ</button><button type="button" className="t">رابطٌ ثالثيّ</button></div>
                </div>
              </div>
              {spec.components?.button && <ul className="di-list">
                <li><b>الرئيسيّ</b>{spec.components.button.primary}</li><li><b>الثانويّ</b>{spec.components.button.secondary}</li><li><b>البطاقات</b>{spec.components.card}</li>
              </ul>}
            </Section>

            {(spec.space || spec.shadow) && (
              <Section n="04" title="المسافات والعمق" sub={`حوافّ ${R.md ?? '—'}px · ظلالٌ بخمسة مستويات بحسب الارتفاع`}>
                {spec.space && <div className="di-space">{spec.space.slice(0, 10).map((x, i) => <span key={x}><i style={{ width: Math.min(x, 128) }} /><em className="mono">--sp-{i + 1} · {x}</em></span>)}</div>}
                {spec.shadow && <div className="di-shadows" style={vars}>{spec.shadow.map((s, i) => <span key={i} style={{ boxShadow: s }}>{i + 1}</span>)}</div>}
              </Section>
            )}

            <Section n="05" title="قرارات التصميم" wide>
              <ul className="di-list cols">
                {spec.composition && <li><b>التكوين</b>{spec.composition.desc}</li>}
                {spec.signature && <li><b>التوقيع البصريّ</b>{spec.signature}</li>}
                {spec.imagery && <li><b>الصور</b>{spec.imagery}</li>}
                {spec.personality?.voice && <li><b>نبرةُ النصوص</b>{spec.personality.voice}</li>}
                {spec.avoid?.length > 0 && <li><b>يتجنّبه</b>{spec.avoid.join('، ')}</li>}
                {spec.responsive?.length > 0 && <li><b>الشاشات</b>{spec.responsive.join('، ')}</li>}
                {spec.rtl?.length > 0 && <li><b>الاتّجاه</b>{spec.rtl.join('، ')}</li>}
                {spec.a11y?.length > 0 && <li><b>الوصول</b>{spec.a11y.join('، ')}</li>}
              </ul>
              {spec.rules?.length > 0 && <p className="di-rules">قواعدُ مختارة لهذا المشروع من قاعدة المعرفة التصميميّة: {spec.rules.map((r) => <span key={r} className="di-rule">{r}</span>)}</p>}
            </Section>
          </div>
        )}
      </div>
    </div>
  );
}
