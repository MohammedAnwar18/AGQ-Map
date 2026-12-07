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

export default function PalNovaaPayments() {
  const navigate = useNavigate();
  useEngineBranding();
  const [state, setState] = useState({ loading: true, error: '', data: null });
  const [q, setQ] = useState('');
  const [reqs, setReqs] = useState({ loading: true, error: '', rows: [], pending: 0 });
  const [tab, setTab] = useState('pending');
  const [acting, setActing] = useState(null);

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
              <p className="sub" style={{ marginBottom: 20 }}>طلباتُ التحويل بانتظار المطابقة، وكلّ من فعّل خطّة Pro مع تفاصيله.</p>

              {/* ملخّص */}
              <div className="pay-stats">
                <div className="pay-stat"><b>{d ? d.activeCount : '—'}</b><span>اشتراكات فعّالة</span></div>
                <div className="pay-stat"><b>{d ? d.count : '—'}</b><span>إجمالي السجلّات</span></div>
                <div className="pay-stat"><b>{reqs.loading ? '—' : reqs.pending}</b><span>طلبات بانتظار المطابقة</span></div>
                <div className="pay-stat"><b>{d ? `${(d.revenueIls || 0).toFixed(0)} ₪` : '—'}</b><span>المحصّل بالتحويل المحلّيّ{d && d.revenueUsd ? ` · ${d.revenueUsd.toFixed(2)} عبر مزوّدين` : ''}</span></div>
              </div>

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
                        ) : null}
                      </div>
                      <div className="preq-sub">
                        <span>#{x.id} · {fmtDate(x.createdAt)}</span>
                        <span>الحساب: {x.name || '—'}{x.userId ? ` (#${x.userId})` : ''}</span>
                        {mismatch && <span className="warn">بريد الحساب مختلف: <span dir="ltr">{x.accountEmail}</span></span>}
                        {x.reference && <span>رقم العمليّة: <span dir="ltr">{x.reference}</span></span>}
                        <span>{x.proActive ? 'الخطّة: Pro' : 'الخطّة: مجانيّة'}{x.credits ? ` · الرصيد الآن: ${x.credits.projects} مشاريع، ${x.credits.edits} تعديلات` : ''}</span>
                        {x.decidedAt && <span>حُسم {fmtDate(x.decidedAt)}{x.adminNote ? ` — ${x.adminNote}` : ''}</span>}
                      </div>
                    </div>
                  );
                })}
              </div>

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
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
