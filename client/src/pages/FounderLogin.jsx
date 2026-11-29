/* /founder/login — دخولُ صاحب الصفحة.
   بابٌ خاصٌّ بهذه الصفحة بهيئتها نفسِها، يستعمل مصادقةَ الموقع ذاتها
   (نفسُ الحساب ونفسُ التوكِن)، ويدعم رمزَ التحقّق إن طلبه الخادم. */
import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { authFetch } from './FounderEdit';
import './FounderPage.css';

export default function FounderLogin() {
    const nav = useNavigate();
    const [step, setStep] = useState('pass');      // pass | otp
    const [ident, setIdent] = useState('');      // بريدٌ أو اسمُ مستخدم — الخادمُ يقبل الاثنين
    const [otpEmail, setOtpEmail] = useState('');
    const [password, setPassword] = useState('');
    const [otp, setOtp] = useState('');
    const [err, setErr] = useState('');
    const [busy, setBusy] = useState(false);

    const finish = (data) => {
        if (!data?.token) { setErr('لم يصل رمزُ الدخول من الخادم.'); return; }
        localStorage.setItem('token', data.token);
        if (data.user) localStorage.setItem('user', JSON.stringify(data.user));
        if (data.user && data.user.role !== 'admin') {
            setErr('دخلتَ بحسابٍ ليس أدمن — التحريرُ لن يظهر. سجّل بحساب الأدمن.');
            setTimeout(() => nav('/founder'), 2200);
            return;
        }
        nav('/founder');
    };

    const submitPass = async (e) => {
        e.preventDefault(); setErr(''); setBusy(true);
        try {
            // الخادمُ يسمّي الحقلَ username ويطابقه باسم المستخدم أو البريد معاً
            const { ok, data } = await authFetch('/auth/login', { method: 'POST', body: { username: ident.trim(), password } });
            if (!ok) { setErr(data?.error === 'Invalid credentials' ? 'بياناتُ دخولٍ غير صحيحة.' : (data?.error || data?.message || 'تعذّر الدخول.')); return; }
            if (data?.requireOtp) { setOtpEmail(data.email || ident.trim()); setStep('otp'); setErr(''); }
            else finish(data);
        } catch {
            setErr('تعذّر الاتّصال بالخادم.');
        } finally { setBusy(false); }
    };

    const submitOtp = async (e) => {
        e.preventDefault(); setErr(''); setBusy(true);
        try {
            // نستعمل البريدَ الذي ردّه الخادم: قد يكون المُدخَلُ اسمَ مستخدمٍ لا بريداً
            const { ok, data } = await authFetch('/auth/verify-otp', {
                method: 'POST', body: { email: otpEmail, otp: otp.trim() },
            });
            if (!ok) { setErr(data?.error || data?.message || 'رمزٌ غير صحيح أو منتهٍ.'); return; }
            finish(data);
        } catch {
            setErr('تعذّر الاتّصال بالخادم.');
        } finally { setBusy(false); }
    };

    return (
        <div className="fdr">
            <div className="login">
                <div className="lbox">
                    <div className="mono en">MH</div>
                    {step === 'pass' ? (
                        <>
                            <h1>تسجيل الدخول</h1>
                            <p>ادخل بحسابك لتحرير الصفحة والمقالات مباشرةً.</p>
                            {err && <div className="err" style={{ marginBottom: 14 }}>{err}</div>}
                            <form onSubmit={submitPass}>
                                <div className="f">
                                    <label htmlFor="fl-e">البريد الإلكتروني أو اسم المستخدم</label>
                                    <input id="fl-e" type="text" required autoComplete="username"
                                           value={ident} onChange={(e) => setIdent(e.target.value)} />
                                </div>
                                <div className="f">
                                    <label htmlFor="fl-p">كلمة المرور</label>
                                    <input id="fl-p" type="password" required autoComplete="current-password"
                                           value={password} onChange={(e) => setPassword(e.target.value)} />
                                </div>
                                <button className="btn" type="submit" disabled={busy}>
                                    {busy ? 'جارٍ الدخول…' : 'دخول'}
                                </button>
                            </form>
                        </>
                    ) : (
                        <>
                            <h1>رمز التحقّق</h1>
                            <p>أُرسل رمزٌ من ستّ خاناتٍ إلى {otpEmail}.</p>
                            {err && <div className="err" style={{ marginBottom: 14 }}>{err}</div>}
                            <form onSubmit={submitOtp}>
                                <div className="f">
                                    <label htmlFor="fl-o">الرمز</label>
                                    <input id="fl-o" className="otp" inputMode="numeric" maxLength={6} required
                                           value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} />
                                </div>
                                <button className="btn" type="submit" disabled={busy || otp.length < 4}>
                                    {busy ? 'جارٍ التحقّق…' : 'تأكيد'}
                                </button>
                            </form>
                            <button className="lback" type="button" onClick={() => { setStep('pass'); setErr(''); }}>
                                → رجوع
                            </button>
                        </>
                    )}
                    <Link className="lback" to="/founder">→ العودة للصفحة</Link>
                </div>
            </div>
        </div>
    );
}
