import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import useEngineBranding from '../hooks/useEngineBranding';
import './PalNovaaEngine.css';

/* ============================================================================
   PalNovaa Engine — إدارة الدفع (للأدمن)  (/palnovaa-engine/payments)
   أعلاها طلباتُ التحويل المحلّيّ (Reflect / iBuraq): طابِق الرقمَ المحوِّل مع التحويل الواصل
   ثمّ «تفعيل Pro» — تُفعَّل الخطّة فوراً ويصل المشترك بريدُ تأكيد. تحتها كلُّ المشتركين وتفاصيلهم.
   محميّة بـAdminRoute + تحقّق أدمن على الخادم.
   ============================================================================ */

const API = import.meta.env.VITE_API_URL || '/api';

const fmtDate = (d) => {
  if (!d) return '—';
  try { return new Date(d).toLocaleString('ar', { dateStyle: 'medium', timeStyle: 'short' }); }
  catch { return '—'; }
};
const money = (v, c) => (v == null ? '—' : (c === 'ILS' ? `${v.toFixed(2)} ₪` : `${v.toFixed(2)} ${c || 'USD'}`));
const PROVIDER = { reflect: 'Reflect', iburaq: 'iBuraq', gumroad: 'Gumroad', paddle: 'Paddle' };
const STATUS = { pending: ['wait', 'بانتظار المطابقة'], approved: ['on', 'فُعِّل'], rejected: ['rej', 'مرفوض'] };
const authH = () => { const t = localStorage.getItem('token'); return t ? { Authorization: `Bearer ${t}` } : {}; };
const jfetch = async (url, opts = {}) => {
  const r = await fetch(url, { ...opts, headers: { 'Content-Type': 'application/json', ...authH(), ...(opts.headers || {}) } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d?.ok) throw new Error(d?.reason || d?.error || `خطأ ${r.status}`);
  return d;
};
const fmtDay = (d) => { if (!d) return '—'; try { return new Date(d).toLocaleDateString('ar', { dateStyle: 'medium' }); } catch { return '—'; } };
const GRANT_METHODS = [
  ['reflect', 'Reflect'], ['iburaq', 'iBuraq'], ['cash', 'نقداً'], ['bank', 'تحويل بنكيّ'], ['admin', 'منحة مجّانيّة'],
];

/* ---------- معاينة الفاتورة كما تصل للبريد (iframe معزول: بلا سكربتات ولا same-origin) ---------- */
function InvoicePreview({ reqId, onClose, onSend }) {
  const [st, setSt] = useState({ loading: true, html: '', subject: '', error: '' });
  useEffect(() => {
    jfetch(`${API}/engine/admin/pay-requests/${reqId}/invoice-preview`)
      .then((d) => setSt({ loading: false, html: d.html, subject: d.subject, error: '' }))
      .catch((e) => setSt({ loading: false, html: '', subject: '', error: String(e.message || e) }));
  }, [reqId]);
  return (
    <div className="pu-modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="pu-modal wide" role="dialog" aria-label="معاينة الفاتورة">
        <div className="pu-modal-head">
          <div><b>معاينة الفاتورة</b>{st.subject && <small>{st.subject}</small>}</div>
          <button className="btn" onClick={onClose} aria-label="إغلاق">✕</button>
        </div>
        {st.loading && <div className="pay-msg">…جارِ التحميل</div>}
        {st.error && <div className="pay-msg err">{st.error}</div>}
        {st.html && <iframe className="pu-inv-frame" title="الفاتورة" sandbox="" srcDoc={st.html} />}
        <div className="pu-modal-foot">
          <button className="btn" onClick={onClose}>إغلاق</button>
          {onSend && <button className="btn ok" onClick={onSend}>إرسال للمستخدم</button>}
        </div>
      </div>
    </div>
  );
}

/* ---------- منح Pro: المبلغ وطريقة الدفع وإرسال الفاتورة ---------- */
function GrantDialog({ user, price, pro, onClose, onDone }) {
  const [amount, setAmount] = useState(String(price ?? 25));
  const [method, setMethod] = useState('reflect');
  const [note, setNote] = useState('');
  const [send, setSend] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const free = method === 'admin';
  const submit = async () => {
    setBusy(true); setErr('');
    try {
      const d = await jfetch(`${API}/engine/admin/users/${user.id}/grant-pro`, {
        method: 'POST', body: JSON.stringify({ amount: free ? 0 : Number(amount), method, note, sendInvoice: send }),
      });
      onDone(d);
    } catch (e) { setErr(String(e.message || e)); setBusy(false); }
  };
  return (
    <div className="pu-modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="pu-modal" role="dialog" aria-label="منح باقة Pro">
        <div className="pu-modal-head">
          <div><b>منح باقة Pro</b><small>{user.name} · <span dir="ltr">{user.email}</span></small></div>
          <button className="btn" onClick={onClose} disabled={busy} aria-label="إغلاق">✕</button>
        </div>
        <div className="pu-modal-body">
          <div className="pu-pack">
            <span className="pay-kind">Pro</span>
            <span>+{pro?.projects ?? 6} مشاريع · +{pro?.edits ?? 18} تعديلاً — تُضاف فوق رصيده الحاليّ ولا تنتهي بمدّة</span>
          </div>
          <label className="pu-field"><span>طريقة الدفع</span>
            <select value={method} onChange={(e) => setMethod(e.target.value)}>
              {GRANT_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className="pu-field"><span>المبلغ (₪)</span>
            <input type="number" min="0" step="0.5" dir="ltr" value={free ? '0' : amount} disabled={free} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label className="pu-field"><span>ملاحظة داخليّة (اختياريّ)</span>
            <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="مثلاً: دفع نقداً في المكتب" />
          </label>
          <label className="pu-check">
            <input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} />
            <span>إرسال فاتورة إلكترونيّة إلى بريده (باسمه، برقم فاتورة فريد، وشعار PalNovaa)</span>
          </label>
          {err && <div className="pay-msg err" style={{ padding: 8 }}>{err}</div>}
        </div>
        <div className="pu-modal-foot">
          <button className="btn" onClick={onClose} disabled={busy}>إلغاء</button>
          <button className="btn ok" onClick={submit} disabled={busy || (!free && !(Number(amount) >= 0))}>{busy ? '…جارِ التفعيل' : 'تفعيل Pro'}</button>
        </div>
      </div>
    </div>
  );
}

/* ---------- كلُّ مستخدمي الموقع ---------- */
function UsersPanel({ onChanged }) {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [st, setSt] = useState({ loading: true, error: '', rows: [], total: 0, limit: 50, proCount: 0, pro: null, price: 25 });
  const [grant, setGrant] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(null);
  const [toast, setToast] = useState(null);
  const say = (text, bad) => { setToast({ text, bad }); setTimeout(() => setToast(null), 5000); };

  const load = (pg = page, qq = q) => {
    setSt((x) => ({ ...x, loading: true, error: '' }));
    jfetch(`${API}/engine/admin/users?page=${pg}&limit=50&q=${encodeURIComponent(qq.trim())}`)
      .then((d) => setSt({ loading: false, error: '', rows: d.rows || [], total: d.total || 0, limit: d.limit || 50, proCount: d.proCount || 0, pro: d.pro, price: d.priceIls }))
      .catch((e) => setSt((x) => ({ ...x, loading: false, error: String(e.message || e) })));
  };
  // بحثٌ على الخادم بعد توقّف الكتابة
  useEffect(() => { const t = setTimeout(() => { setPage(1); load(1, q); }, 300); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const sendInvoice = async (reqId, email) => {
    setBusy(reqId);
    try { const d = await jfetch(`${API}/engine/admin/pay-requests/${reqId}/invoice`, { method: 'POST', body: '{}' }); say(`أُرسلت الفاتورة ${d.invoiceNo} إلى ${d.to || email}`); load(); }
    catch (e) { say(String(e.message || e), true); }
    finally { setBusy(null); }
  };
  const pages = Math.max(1, Math.ceil(st.total / st.limit));

  return (
    <>
      <div className="pay-tools">
        <input className="pay-search" placeholder="ابحث بالاسم أو البريد أو اسم المستخدم أو الرقم…" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="pay-count">{st.total} مستخدم · {st.proCount} على Pro</span>
      </div>
      {toast && <div className={`pu-toast ${toast.bad ? 'bad' : ''}`}>{toast.text}</div>}
      {st.error && <div className="pay-msg err">تعذّر جلب المستخدمين: {st.error}</div>}
      <div className="pay-table-wrap">
        <table className="pay-table pu-table">
          <thead><tr><th>المستخدم</th><th>البريد</th><th>الخطّة والرصيد</th><th>انضمّ</th><th>آخر فاتورة</th><th style={{ textAlign: 'end' }}>إجراءات</th></tr></thead>
          <tbody>
            {st.loading && !st.rows.length && <tr><td colSpan={6} className="pay-empty">…جارِ التحميل</td></tr>}
            {!st.loading && !st.rows.length && <tr><td colSpan={6} className="pay-empty">لا نتائج.</td></tr>}
            {st.rows.map((u) => (
              <tr key={u.id} className={st.loading ? 'dim' : ''}>
                <td><div className="pay-user">{u.name || '—'}</div><div className="pay-ident">#{u.id} · @{u.username}</div></td>
                <td className="pay-mono">{u.email || '—'}</td>
                <td>
                  <span className={`pay-badge ${u.pro ? 'on' : 'off'}`}>{u.pro ? 'Pro' : 'مجّانيّة'}</span>
                  <div className="pay-ident" style={{ direction: 'rtl' }}>{u.credits ? `${u.credits.projects} مشاريع · ${u.credits.edits} تعديلات` : 'لم يستخدم المحرّك بعد'}</div>
                </td>
                <td>{fmtDay(u.createdAt)}</td>
                <td>{u.lastInvoice
                  ? (<><div className="pay-mono pu-inv-no">{u.lastInvoice.no || 'بلا رقم بعد'}</div><div className="pay-ident" style={{ direction: 'rtl' }}>{fmtDay(u.lastInvoice.at)}</div></>)
                  : <span className="pay-ident">—</span>}</td>
                <td>
                  <div className="pu-act">
                    {u.lastInvoice && <button className="btn sm" onClick={() => setPreview(u.lastInvoice.requestId)}>معاينة</button>}
                    {u.lastInvoice && <button className="btn sm" disabled={busy === u.lastInvoice.requestId} onClick={() => sendInvoice(u.lastInvoice.requestId, u.email)}>{busy === u.lastInvoice.requestId ? '…' : 'إرسال الفاتورة'}</button>}
                    <button className="btn sm ok" onClick={() => setGrant(u)}>منح Pro</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="pu-pager">
          <button className="btn sm" disabled={page <= 1 || st.loading} onClick={() => { setPage(page - 1); load(page - 1); }}>السابق</button>
          <span>صفحة {page} من {pages}</span>
          <button className="btn sm" disabled={page >= pages || st.loading} onClick={() => { setPage(page + 1); load(page + 1); }}>التالي</button>
        </div>
      )}
      {grant && (
        <GrantDialog user={grant} price={st.price} pro={st.pro} onClose={() => setGrant(null)}
          onDone={(d) => {
            const who = grant.name || grant.email;
            setGrant(null);
            say(`فُعِّلت Pro لـ ${who} — فاتورة ${d.invoiceNo}${d.emailed ? ' أُرسلت لبريده' : ' (لم تُرسَل بالبريد)'}`, false);
            load(); onChanged && onChanged();
          }} />
      )}
      {preview && <InvoicePreview reqId={preview} onClose={() => setPreview(null)}
        onSend={() => { const id = preview; setPreview(null); sendInvoice(id); }} />}
    </>
  );
}

export default function PalNovaaPayments() {
  const navigate = useNavigate();
  useEngineBranding();
  const [state, setState] = useState({ loading: true, error: '', data: null });
  const [q, setQ] = useState('');
  const [reqs, setReqs] = useState({ loading: true, error: '', rows: [], pending: 0 });
  const [tab, setTab] = useState('pending');
  const [acting, setActing] = useState(null);
  const [view, setView] = useState('requests');
  const [preview, setPreview] = useState(null);
  const resend = async (x) => {
    setActing(x.id);
    try { const d = await jfetch(`${API}/engine/admin/pay-requests/${x.id}/invoice`, { method: 'POST', body: '{}' }); window.alert(`أُرسلت الفاتورة ${d.invoiceNo} إلى ${d.to}`); }
    catch (e) { window.alert(String(e.message || e)); }
    finally { setActing(null); loadReqs(); }
  };

  const loadReqs = () => {
    fetch(`${API}/engine/admin/pay-requests`, { headers: authH() })
      .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok || !d?.ok) throw new Error(d?.reason || d?.error || `خطأ ${r.status}`); return d; })
      .then((d) => setReqs({ loading: false, error: '', rows: d.rows || [], pending: d.pending || 0 }))
      .catch((e) => setReqs((x) => ({ ...x, loading: false, error: String(e.message || e) })));
  };
  const act = async (x, kind) => {
    let body = {};
    if (kind === 'approve') {
      const what = x.kind === 'topup' ? `شحن ${x.edits} تعديلات` : `باقة Pro (${x.projects} مشاريع · ${x.edits} تعديلاً)`;
      if (!window.confirm(`إضافة ${what} لـ ${x.email}؟\nتأكّد أنّ تحويل ${x.amountIls}₪ وصل من الرقم ${x.phone} عبر ${x.methodName}.`)) return;
    } else {
      const reason = window.prompt('سبب الرفض (يصل للمشترك في البريد — اختياريّ):', 'لم يصلنا تحويلٌ من هذا الرقم.');
      if (reason === null) return;
      body = { reason };
    }
    setActing(x.id);
    try {
      const r = await fetch(`${API}/engine/admin/pay-requests/${x.id}/${kind}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...authH() }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d?.ok) window.alert(d?.reason || `تعذّر التنفيذ (${r.status})`);
    } catch { window.alert('تعذّر الاتّصال'); }
    finally { setActing(null); loadReqs(); load(); }
  };

  const load = () => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    const token = localStorage.getItem('token');
    fetch(`${API}/engine/admin/payments`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d?.ok) throw new Error(d?.reason || d?.error || `خطأ ${r.status}`);
        return d;
      })
      .then((d) => setState({ loading: false, error: '', data: d }))
      .catch((e) => setState({ loading: false, error: String(e.message || e), data: null }));
  };

  useEffect(() => { load(); loadReqs(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const d = state.data;
  const rows = (d?.rows || []).filter((x) => {
    if (!q.trim()) return true;
    const s = `${x.name || ''} ${x.email || ''} ${x.ident || ''}`.toLowerCase();
    return s.includes(q.trim().toLowerCase());
  });

  return (
    <div className="pne-root" dir="rtl">
      <div className="app" style={{ gridTemplateColumns: '1fr' }}>
        <main className="main">
          <header className="topbar">
            <div className="crumbs" style={{ cursor: 'pointer' }} onClick={() => navigate('/palnovaa-engine')}>
              <div className="brand-mark" style={{ width: 24, height: 24 }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#1A0D04" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2 3 7l9 5 9-5-9-5Z" /><path d="m3 12 9 5 9-5" /><path d="m3 17 9 5 9-5" /></svg></div>
              <b style={{ color: 'var(--text)' }}>PalNovaa Engine</b><span className="sep">/</span><span>إدارة الدفع</span>
            </div>
            <div className="top-actions">
              <button className="btn" onClick={() => { load(); loadReqs(); }}>تحديث</button>
              <button className="btn" onClick={() => navigate('/palnovaa-engine')}>العودة للمحرّك</button>
            </div>
          </header>

          <section className="pay-wrap">
            <div className="pay-inner">
              <div className="peyebrow"><span>لوحة الأدمن</span></div>
              <h1 style={{ marginBottom: 6 }}>المشتركون والمدفوعات</h1>
              <p className="sub" style={{ marginBottom: 20 }}>طلباتُ التحويل بانتظار المطابقة، وكلُّ مستخدمي الموقع — امنح أيّاً منهم Pro وأرسل له فاتورةً باسمه.</p>

              {/* ملخّص */}
              <div className="pay-stats">
                <div className="pay-stat"><b>{d ? d.activeCount : '—'}</b><span>اشتراكات فعّالة</span></div>
                <div className="pay-stat"><b>{d ? d.count : '—'}</b><span>إجمالي السجلّات</span></div>
                <div className="pay-stat"><b>{reqs.loading ? '—' : reqs.pending}</b><span>طلبات بانتظار المطابقة</span></div>
                <div className="pay-stat"><b>{d ? `${(d.revenueIls || 0).toFixed(0)} ₪` : '—'}</b><span>المحصّل بالتحويل المحلّيّ{d && d.revenueUsd ? ` · ${d.revenueUsd.toFixed(2)} عبر مزوّدين` : ''}</span></div>
              </div>

              <div className="pu-views" role="tablist">
                <button role="tab" className={view === 'requests' ? 'on' : ''} onClick={() => setView('requests')}>طلبات الاشتراك{reqs.pending > 0 && <i>{reqs.pending}</i>}</button>
                <button role="tab" className={view === 'users' ? 'on' : ''} onClick={() => setView('users')}>كلّ المستخدمين</button>
                <button role="tab" className={view === 'subs' ? 'on' : ''} onClick={() => setView('subs')}>المشتركون</button>
              </div>

              {view === 'users' && <UsersPanel onChanged={() => { load(); loadReqs(); }} />}

              {view === 'requests' && (<>
              {/* طلبات التحويل المحلّيّ */}
              <div className="preq-head">
                <h2>طلبات الاشتراك</h2>
                {reqs.pending > 0 && <span className="preq-count">{reqs.pending} بانتظارك</span>}
                <div className="preq-tabs">
                  <button className={tab === 'pending' ? 'on' : ''} onClick={() => setTab('pending')}>المعلّقة</button>
                  <button className={tab === 'all' ? 'on' : ''} onClick={() => setTab('all')}>الكلّ</button>
                </div>
              </div>
              <div className="preq-list">
                {reqs.loading && <div className="pay-msg">…جارِ التحميل</div>}
                {reqs.error && <div className="pay-msg err">تعذّر جلب الطلبات: {reqs.error}</div>}
                {!reqs.loading && !reqs.error && reqs.rows.filter((x) => tab === 'all' || x.status === 'pending').length === 0 && (
                  <div className="pay-table-wrap"><div className="pay-empty">{tab === 'pending' ? 'لا طلبات بانتظار المطابقة.' : 'لا طلبات بعد.'}</div></div>
                )}
                {reqs.rows.filter((x) => tab === 'all' || x.status === 'pending').map((x) => {
                  const [cls, label] = STATUS[x.status] || ['off', x.status];
                  const mismatch = x.accountEmail && x.accountEmail.toLowerCase() !== String(x.email).toLowerCase();
                  return (
                    <div className={`preq ${x.status}`} key={x.id}>
                      <div className="preq-main">
                        <div><small>الرقم المحوِّل</small><b className="big" dir="ltr">{x.phone}</b></div>
                        <div><small>البريد</small><b dir="ltr" title={x.email}>{x.email}</b></div>
                        <div><small>الطلب</small><b><span className={`pay-kind ${x.kind}`}>{x.kind === 'topup' ? `شحن +${x.edits} تعديلات` : `Pro · ${x.projects} مشاريع + ${x.edits} تعديلاً`}</span></b></div>
                        <div><small>الطريقة · المبلغ</small><b>{x.methodName} · {x.amountIls}₪</b></div>
                        <div><small>الحالة</small><b><span className={`pay-badge ${cls}`}>{label}</span></b></div>
                      </div>
                      <div className="preq-act">
                        {x.status === 'pending' ? (
                          <>
                            <button className="btn no" disabled={acting === x.id} onClick={() => act(x, 'reject')}>رفض</button>
                            <button className="btn ok" disabled={acting === x.id} onClick={() => act(x, 'approve')}>{acting === x.id ? '…' : (x.kind === 'topup' ? 'إضافة التعديلات' : 'تفعيل Pro')}</button>
                          </>
                        ) : x.status === 'rejected' ? (
                          <button className="btn" disabled={acting === x.id} onClick={() => act(x, 'approve')}>تفعيل رغم ذلك</button>
                        ) : (
                          <>
                            <button className="btn" onClick={() => setPreview(x.id)}>معاينة الفاتورة</button>
                            <button className="btn" disabled={acting === x.id} onClick={() => resend(x)}>{acting === x.id ? '…' : 'إرسال الفاتورة'}</button>
                          </>
                        )}
                      </div>
                      <div className="preq-sub">
                        <span>#{x.id} · {fmtDate(x.createdAt)}</span>
                        <span>الحساب: {x.name || '—'}{x.userId ? ` (#${x.userId})` : ''}</span>
                        {mismatch && <span className="warn">بريد الحساب مختلف: <span dir="ltr">{x.accountEmail}</span></span>}
                        {x.reference && <span>رقم العمليّة: <span dir="ltr">{x.reference}</span></span>}
                        <span>{x.proActive ? 'الخطّة: Pro' : 'الخطّة: مجانيّة'}{x.credits ? ` · الرصيد الآن: ${x.credits.projects} مشاريع، ${x.credits.edits} تعديلات` : ''}</span>
                        {x.decidedAt && <span>حُسم {fmtDate(x.decidedAt)}{x.adminNote ? ` — ${x.adminNote}` : ''}</span>}
                        {x.invoiceNo && <span>الفاتورة: <span dir="ltr">{x.invoiceNo}</span></span>}
                      </div>
                    </div>
                  );
                })}
              </div>

              </>)}

              {view === 'subs' && (<>
              <div className="preq-head"><h2>المشتركون</h2></div>
              <div className="pay-tools">
                <input className="pay-search" placeholder="بحث بالاسم أو البريد…" value={q} onChange={(e) => setQ(e.target.value)} />
                <span className="pay-count">{rows.length} نتيجة</span>
              </div>

              {state.loading && <div className="pay-msg">…جارِ التحميل</div>}
              {state.error && <div className="pay-msg err">تعذّر الجلب: {state.error}</div>}

              {!state.loading && !state.error && (
                <div className="pay-table-wrap">
                  <table className="pay-table">
                    <thead>
                      <tr>
                        <th>المستخدم</th><th>البريد</th><th>الحالة</th><th>المزوّد</th>
                        <th>المبلغ</th><th>آخر دفعة</th><th>ينتهي في</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.length === 0 && <tr><td colSpan={7} className="pay-empty">لا مدفوعات بعد.</td></tr>}
                      {rows.map((x) => (
                        <tr key={x.ident}>
                          <td>
                            <div className="pay-user">{x.name || '—'}</div>
                            <div className="pay-ident">{x.userId ? `#${x.userId}` : x.ident}</div>
                          </td>
                          <td className="pay-mono">{x.email || '—'}</td>
                          <td>
                            <span className={`pay-badge ${x.active ? 'on' : 'off'}`}>{x.active ? 'فعّال' : 'منتهٍ'}</span>
                          </td>
                          <td>{PROVIDER[x.provider] || x.provider || '—'}</td>
                          <td className="pay-mono">{money(x.amount, x.currency)}</td>
                          <td>{fmtDate(x.lastSaleAt)}</td>
                          <td>{fmtDate(x.periodEnd)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              </>)}
              {preview && <InvoicePreview reqId={preview} onClose={() => setPreview(null)}
                onSend={() => { const id = preview; setPreview(null); resend({ id }); }} />}
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
