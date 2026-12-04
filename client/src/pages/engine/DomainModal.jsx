/* «دومين خاص» — ابحث عن دومين، اشترِه من Porkbun، واربطه بتطبيقك.
   الدومين ملكُ المستخدم بالكامل؛ نحن نعرض البحث والأسعار، ونستضيف التطبيق،
   ونُصدر شهادة HTTPS تلقائيّاً بعد التحقّق من سجلّات DNS. */
import { useCallback, useEffect, useState } from 'react';
import { Ico, jget, jpost, jdel } from './kit';

const GLOBE = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></svg>;
const COPY = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h8" /></svg>;

const STATUS = {
  available: { t: 'متاح', c: 'ok' },
  likely: { t: 'غالباً متاح', c: 'ok' },
  taken: { t: 'محجوز', c: 'off' },
  unknown: { t: 'غير معروف', c: 'off' },
};

export default function DomainModal({ slug, user, onClose, toast }) {
  const [tab, setTab] = useState('search');
  const [q, setQ] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState(null);
  const [err, setErr] = useState('');
  const [mine, setMine] = useState([]);
  const [connectInput, setConnectInput] = useState('');
  const [busy, setBusy] = useState('');
  const [checks, setChecks] = useState({});   // domain → نتيجة آخر فحص

  const loadMine = useCallback(() => {
    if (!user || !slug) return;
    jget(`/engine/domains?slug=${slug}`).then((d) => { if (d?.ok) setMine(d.domains || []); }).catch(() => {});
  }, [user, slug]);
  useEffect(() => { loadMine(); }, [loadMine]);
  useEffect(() => { if (mine.length && tab === 'search' && !results) setTab('connect'); /* لديه دومينات: نبدأ بها */ }, [mine.length]); // eslint-disable-line

  const search = async (e) => {
    e?.preventDefault();
    if (!q.trim()) return;
    setSearching(true); setErr(''); setResults(null);
    try {
      const d = await jget(`/engine/domains/search?q=${encodeURIComponent(q.trim())}`);
      if (d?.ok) setResults(d.results || []); else setErr(d?.reason || 'تعذّر البحث.');
    } catch { setErr('تعذّر الاتّصال — أعد المحاولة.'); }
    setSearching(false);
  };

  const connect = async (domain) => {
    const dm = (domain || connectInput).trim();
    if (!dm) return;
    setBusy('connect'); setErr('');
    try {
      const d = await jpost('/engine/domains', { slug, domain: dm });
      if (d?.ok) { setConnectInput(''); setTab('connect'); loadMine(); toast?.('أُضيف الدومين — أضِف السجلّات الثلاثة ثمّ اضغط «تحقّق»'); }
      else setErr(d?.reason || 'تعذّر الربط.');
    } catch { setErr('تعذّر الاتّصال — أعد المحاولة.'); }
    setBusy('');
  };

  const verify = async (domain) => {
    setBusy('v:' + domain);
    try {
      const d = await jpost(`/engine/domains/${encodeURIComponent(domain)}/verify`, {});
      if (d?.ok) {
        setChecks((c) => ({ ...c, [domain]: { dns: d.dns, https: d.https, at: Date.now() } }));
        setMine((m) => m.map((x) => (x.domain === domain ? d.domain : x)));
        if (d.domain.status === 'active') toast?.(d.https ? 'الدومين يعمل الآن 🎉' : 'تمّ التحقّق — الشهادة تُصدَر خلال دقيقة');
      } else toast?.(d?.reason || 'تعذّر الفحص');
    } catch { toast?.('تعذّر الفحص'); }
    setBusy('');
  };

  const remove = async (domain) => {
    if (!window.confirm(`إزالة ربط ${domain} من هذا التطبيق؟`)) return;
    setBusy('d:' + domain);
    await jdel(`/engine/domains/${encodeURIComponent(domain)}`).catch(() => {});
    setMine((m) => m.filter((x) => x.domain !== domain));
    setBusy('');
  };

  const copy = (v) => { navigator.clipboard?.writeText(v).then(() => toast?.('نُسخ')).catch(() => {}); };

  return (
    <div className="scrim" onClick={(e) => { if (e.target.classList.contains('scrim')) onClose(); }}>
      <div className="modal dm-modal" role="dialog" aria-label="دومين خاص">
        <div className="modal-head">
          <span className="s-ic">{GLOBE}</span>
          <div><b>دومين خاص</b><small>اعرض تطبيقك على اسمك أنت — مثل myshop.com</small></div>
          <button className="icon-btn" onClick={onClose}>{Ico.close}</button>
        </div>

        <div className="dm-tabs">
          <button className={tab === 'search' ? 'on' : ''} onClick={() => setTab('search')}><span>1</span>ابحث واشترِ</button>
          <button className={tab === 'connect' ? 'on' : ''} onClick={() => setTab('connect')}><span>2</span>اربط دومينك{mine.length ? <em>{mine.length}</em> : null}</button>
        </div>

        <div className="modal-body dm-body">
          {tab === 'search' && (<>
            <form className="dm-search" onSubmit={search}>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="اسم الدومين… مثل nablus-parks" dir="ltr" autoFocus spellCheck={false} />
              <button className="btn accent" type="submit" disabled={searching || !q.trim()}>{searching ? <span className="dm-spin" /> : Ico.search}<span>ابحث</span></button>
            </form>
            {err && <div className="dm-err">{err}</div>}
            {!results && !searching && !err && (
              <div className="dm-hint">
                <b>كيف يعمل؟</b>
                <ol>
                  <li>ابحث عن اسمٍ متاح — نعرض الأسعار مباشرةً.</li>
                  <li>اشترِه من <b dir="ltr">Porkbun</b> (من أرخص المسجّلين عالميّاً). الدومين ملكُك بالكامل.</li>
                  <li>ارجع هنا واربطه — تطبيقك يعمل عليه خلال دقائق مع HTTPS مجّاناً.</li>
                </ol>
              </div>
            )}
            {searching && <div className="dm-loading">{[0, 1, 2, 3].map((i) => <i key={i} />)}</div>}
            {results && (
              <div className="dm-results">
                {results.map((r) => {
                  const s = STATUS[r.status] || STATUS.unknown;
                  const can = s.c === 'ok';
                  return (
                    <div className={`dm-row ${can ? '' : 'off'}`} key={r.domain}>
                      <div className="dm-name" dir="ltr"><b>{r.domain.split('.')[0]}</b>.{r.tld}</div>
                      <span className={`dm-badge ${s.c}`}>{s.t}</span>
                      {can && r.price != null && (
                        <div className="dm-price" dir="ltr"><b>${r.price.toFixed(2)}</b><small>{r.renewal && r.renewal !== r.price ? `then $${r.renewal.toFixed(2)}/yr` : '/yr'}</small></div>
                      )}
                      <div className="dm-act">
                        {can ? <a className="btn accent sm" href={r.buyUrl} target="_blank" rel="noopener noreferrer">اشترِ{Ico.ext}</a> : null}
                        {can ? <button className="btn ghost sm" title="اشتريته؟ اربطه بتطبيقك" onClick={() => { setConnectInput(r.domain); setTab('connect'); }}>اشتريته</button> : null}
                      </div>
                    </div>
                  );
                })}
                <p className="dm-note">الأسعار من Porkbun بالدولار، والسعر النهائيّ يظهر عند الدفع. الدومينات المميّزة (Premium) قد يختلف سعرها.</p>
              </div>
            )}
          </>)}

          {tab === 'connect' && (<>
            {!user ? (
              <div className="dm-hint"><b>سجّل الدخول أوّلاً</b>ربطُ الدومين مرتبطٌ بحسابك حتى لا يتحكّم به غيرك.</div>
            ) : !slug ? (
              <div className="dm-hint"><b>انشر التطبيق أوّلاً</b>ابنِ التطبيق واحفظه ليصبح له رابطٌ دائم، ثمّ اربط به دومينك.</div>
            ) : (<>
              <form className="dm-search" onSubmit={(e) => { e.preventDefault(); connect(); }}>
                <input value={connectInput} onChange={(e) => setConnectInput(e.target.value)} placeholder="myshop.com" dir="ltr" spellCheck={false} />
                <button className="btn accent" type="submit" disabled={busy === 'connect' || !connectInput.trim()}>{busy === 'connect' ? <span className="dm-spin" /> : Ico.plus}<span>اربط</span></button>
              </form>
              {err && <div className="dm-err">{err}</div>}
              {!mine.length && <div className="dm-empty">لا دومينات مربوطة بهذا التطبيق بعد. اكتب دومينك أعلاه — أو ابحث واشترِ واحداً من التبويب الأوّل.</div>}
              {mine.map((d) => {
                const ch = checks[d.domain];
                const active = d.status === 'active';
                const rec = (r) => ch ? (r.type === 'A' ? ch.dns.a : r.type === 'TXT' ? ch.dns.txt : ch.dns.www) : null;
                return (
                  <div className={`dm-card ${active ? 'live' : ''}`} key={d.domain}>
                    <div className="dm-card-h">
                      <span className={`dm-dot ${active ? 'on' : ''}`} />
                      <a dir="ltr" href={active ? d.url : undefined} target="_blank" rel="noopener noreferrer" className="dm-card-name">{d.domain}</a>
                      <span className={`dm-badge ${active ? 'ok' : 'wait'}`}>{active ? 'فعّال' : 'بانتظار DNS'}</span>
                      <button className="icon-btn" title="إزالة" disabled={busy === 'd:' + d.domain} onClick={() => remove(d.domain)}>{Ico.trash}</button>
                    </div>
                    {!active && <p className="dm-step">أضِف هذه السجلّات في لوحة DNS عند المسجّل (في Porkbun: Domain Management ← DNS):</p>}
                    {active && <p className="dm-step">تطبيقك يعمل على <a dir="ltr" href={d.url} target="_blank" rel="noopener noreferrer">{d.url}</a>{ch && !ch.https ? ' — الشهادة تُصدَر خلال دقيقة' : ''}. أبقِ السجلّات كما هي.</p>}
                    <div className="dm-recs" dir="ltr">
                      <div className="dm-rec h"><span>Type</span><span>Host</span><span>Value</span><span /></div>
                      {d.records.map((r) => {
                        const ok = rec(r);
                        return (
                          <div className="dm-rec" key={r.type}>
                            <span className="t">{r.type}</span>
                            <span className="n">{r.name}</span>
                            <code title={r.note}>{r.value}</code>
                            <span className="dm-rec-act">
                              {ok === true && <i className="dm-ok">{Ico.check}</i>}
                              {ok === false && <i className="dm-no">!</i>}
                              <button className="icon-btn" title="نسخ" onClick={() => copy(r.value)}>{COPY}</button>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <div className="dm-card-f">
                      <span className="dm-note">{ch ? `آخر فحص: ${new Date(ch.at).toLocaleTimeString('ar')}` : 'تغييرات DNS تأخذ عادةً من دقائق حتى ساعة.'}</span>
                      <button className="btn sm" disabled={busy === 'v:' + d.domain} onClick={() => verify(d.domain)}>{busy === 'v:' + d.domain ? <span className="dm-spin" /> : null}تحقّق الآن</button>
                    </div>
                  </div>
                );
              })}
            </>)}
          </>)}
        </div>
      </div>
    </div>
  );
}
