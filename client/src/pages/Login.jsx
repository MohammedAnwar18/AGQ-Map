import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { authService } from '../services/api';
import useEngineBranding from '../hooks/useEngineBranding';
import CustomCalendar from '../components/CustomCalendar';
import { GoogleLogin } from '@react-oauth/google';
import { STACK_LOGOS } from './engine/stackLogos';

// داخل تطبيق سطح المكتب (الجسرُ من preload) — المجتمعُ للويب فقط
const IN_DESKTOP = typeof window !== 'undefined' && !!window.palnovaaDesktop;
import './Login.css';

// تاريخُ المقال ومدّةُ قراءته — بأرقامٍ لاتينيّة كصفحة المدوّنة
const postDateFmt = new Intl.DateTimeFormat('ar-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
// عرض زرّي Google/GitHub في واجهة المحرّك = عرض الحقول (هوامش النموذج في Login.css: 22px، و16px تحت 380px)
const fitBtnW = () => { const w = window.innerWidth; return w > 900 ? 372 : Math.max(220, Math.min(400, w - (w <= 380 ? 32 : 44))); };
const postDate = (t) => { try { return postDateFmt.format(new Date(t)); } catch { return ''; } };
const postRead = (p) => {
    const w = String(p.body || p.excerpt || '').trim().split(/\s+/).filter(Boolean).length;
    const m = Math.max(1, Math.round(w / 180));
    return (m === 1 ? 'دقيقة واحدة' : m === 2 ? 'دقيقتان' : m + (m <= 10 ? ' دقائق' : ' دقيقة')) + ' قراءة';
};

const Login = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const { login } = useAuth();
    // فتحٌ من رابط محرّك بالنوفا → واجهةٌ وعلامةٌ مخصّصة، تبقى حتى بعد تحديث الصفحة (عبر sessionStorage)
    const stateFrom = location.state?.from || '';
    const fromEngine = (() => {
        const s = stateFrom.startsWith('/palnovaa-engine') || stateFrom.startsWith('/palnovaa-community');
        try { if (s) sessionStorage.setItem('pne_login', '1'); return s || sessionStorage.getItem('pne_login') === '1'; }
        catch { return s; }
    })();
    const redirectTo = stateFrom || (fromEngine ? '/palnovaa-engine' : '/map');   // الرجوع للصفحة المقصودة بعد الدخول
    // عرضُ زرّ Google يتبع الشاشة: مكتبتُه تأخذ رقماً ثابتاً (≤400) فلا تتمدّد بـCSS — على الهاتف يملأ العرض
    const [btnW, setBtnW] = useState(() => (typeof window === 'undefined' ? 372 : fitBtnW()));
    useEffect(() => {
        if (!fromEngine) return undefined;
        const on = () => setBtnW(fitBtnW());
        on(); window.addEventListener('resize', on);
        return () => window.removeEventListener('resize', on);
    }, [fromEngine]);
    // زرّ GitHub يأخذ عرضَ زرّ Google المرسوم فعلاً (إطار Google يقرّب العرض بطريقته) ⇒ حافّتان متطابقتان تماماً
    const gRef = useRef(null);
    const [ghW, setGhW] = useState(0);
    useEffect(() => {
        const el = gRef.current; if (!el || typeof ResizeObserver === 'undefined') return undefined;
        const measure = () => { const f = el.querySelector('iframe'); const w = f ? Math.round(f.getBoundingClientRect().width) : 0; if (w > 100) setGhW(w); };
        const ro = new ResizeObserver(measure); ro.observe(el);
        const mo = new MutationObserver(measure); mo.observe(el, { childList: true, subtree: true });
        measure();
        return () => { ro.disconnect(); mo.disconnect(); };
    }, []);
    useEngineBranding(fromEngine);  // أيقونة وعنوان «PalNovaa Engine» في التبويب
    // تُنظَّف العلامة عند مغادرة صفحة الدخول (تنقّلٌ داخل التطبيق)، فتبقى عبر الـrefresh فقط
    useEffect(() => () => { try { sessionStorage.removeItem('pne_login'); } catch { /* */ } }, []);
    const [isLogin, setIsLogin] = useState(location.state?.mode === 'register' ? false : true);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [isOtpStep, setIsOtpStep] = useState(false);
    const [otpCode, setOtpCode] = useState('');
    const [showCalendar, setShowCalendar] = useState(false);
    const [termsAccepted, setTermsAccepted] = useState(false);

    // Forgot Password State
    const [isForgotPassword, setIsForgotPassword] = useState(false);
    const [resetStep, setResetStep] = useState(1); // 1: Email, 2: OTP & New Password
    const [successMessage, setSuccessMessage] = useState('');

    // قسم الفيديو والبطاقات التعريفيّة أسفل واجهة المحرّك (تظهر عند التمرير)
    const demoRef = useRef(null);
    const cardsRef = useRef(null);
    const [demoIn, setDemoIn] = useState(false);
    const [cardsIn, setCardsIn] = useState(false);
    const dlRef = useRef(null);                       // قسمُ تنزيل تطبيق سطح المكتب
    const [dlIn, setDlIn] = useState(false);
    const comRef = useRef(null);                      // قسمُ PalNovaa Community
    const [comIn, setComIn] = useState(false);
    const appsRef = useRef(null);                     // قسمُ «تطبيقاتٌ بُنيت بالمحرّك»
    const [appsIn, setAppsIn] = useState(false);
    const scrollToDemo = () => demoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    useEffect(() => {
        if (typeof IntersectionObserver === 'undefined') return;
        const mk = (el, set) => { if (!el) return null; const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) set(true); }), { threshold: 0.18 }); io.observe(el); return io; };
        const a = mk(demoRef.current, setDemoIn);
        const b = mk(cardsRef.current, setCardsIn);
        const c = mk(dlRef.current, setDlIn);
        const d = mk(comRef.current, setComIn);
        const e = mk(appsRef.current, setAppsIn);
        return () => { a?.disconnect(); b?.disconnect(); c?.disconnect(); d?.disconnect(); e?.disconnect(); };
    }, [fromEngine]);
    // أحدثُ مقالات المدوّنة أسفل واجهة المحرّك. تُجلب عند الفتح، ثمّ تُعاد كلّما عاد الزائر إلى التبويب —
    // فأيُّ تعديلٍ أو حذفٍ أو إخفاءٍ يجريه الأدمن يظهر دون إعادة تحميل الصفحة. فشلُ إعادة الجلب لا يمسح ما يظهر.
    const [posts, setPosts] = useState(null);   // null = يُحمَّل · [] = لا شيء
    // آخرُ إصدارٍ من تطبيق سطح المكتب (النسخة والحجم) — إن تعذّر الجلبُ يبقى الزرُّ يعمل بلا التفاصيل
    const [desktopRel, setDesktopRel] = useState(null);
    useEffect(() => {
        if (!fromEngine) return;
        fetch('/api/engine/desktop/latest').then((r) => r.json()).then((d) => { if (d?.ok) setDesktopRel(d); }).catch(() => {});
    }, [fromEngine]);
    useEffect(() => {
        if (!fromEngine) return undefined;
        let alive = true;
        const load = (first) => fetch('/api/founder/posts', { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
            .then((j) => { if (alive) setPosts(Array.isArray(j?.posts) ? j.posts.slice(0, 3) : []); })
            .catch(() => { if (alive && first) setPosts([]); });
        load(true);
        const onBack = () => { if (document.visibilityState === 'visible') load(false); };
        document.addEventListener('visibilitychange', onBack);
        window.addEventListener('focus', onBack);
        return () => { alive = false; document.removeEventListener('visibilitychange', onBack); window.removeEventListener('focus', onBack); };
    }, [fromEngine]);

    // زائر عائد أم أول مرة؟ (لإخفاء "مرحباً بعودتك" عن المستخدم الجديد)
    const RETURNING_VISITOR_KEY = 'palnovaa_returning_visitor';
    const [isReturningVisitor] = useState(() => {
        try { return localStorage.getItem(RETURNING_VISITOR_KEY) === '1'; } catch (e) { return false; }
    });
    const markReturningVisitor = () => {
        try { localStorage.setItem(RETURNING_VISITOR_KEY, '1'); } catch (e) { /* ignore */ }
    };

    const handleGoogleSuccess = async (credentialResponse) => {
        try {
            setLoading(true);
            setError('');
            if (!credentialResponse.credential) {
                setError('لم يتم الحصول على توكين جوجل');
                setLoading(false);
                return;
            }
            const response = await authService.googleLogin(credentialResponse.credential);
            if (response.token && response.user) {
                markReturningVisitor();
                login(response.user, response.token);
                navigate(redirectTo, { replace: true });
            } else {
                setError(response.error || 'فشل في تسجيل الدخول من جوجل');
            }
        } catch (err) {
            console.error('Google login error:', err);
            setError(err.response?.data?.error || 'حدث خطأ أثناء الاتصال بجوجل');
        } finally {
            setLoading(false);
        }
    };

    // ـــ GitHub: تدفّق OAuth بالتوجيه — نبدأ من نفس نطاق الموقع (حيث تُضبط كعكة الحماية ويعود GitHub) ـــ
    const githubLogin = () => {
        const base = /(^|\.)palnovaa\.com$/.test(window.location.hostname) ? `${window.location.origin}/api` : (import.meta.env.VITE_API_URL || '/api');
        setLoading(true);
        window.location.href = `${base}/auth/github?from=${encodeURIComponent(redirectTo)}`;
    };
    // يظهر زرّ GitHub فقط إن كان مضبوطاً على الخادم
    const [ghOn, setGhOn] = useState(false);
    useEffect(() => {
        fetch(`${import.meta.env.VITE_API_URL || '/api'}/auth/github/enabled`).then((r) => r.json()).then((d) => setGhOn(!!d.enabled)).catch(() => {});
    }, []);
    // العودة من GitHub: #gh_token=… أو #gh_error=…
    useEffect(() => {
        const h = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
        const token = h.get('gh_token'), err = h.get('gh_error'), from = h.get('from');
        if (!token && !err) return;
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        if (err) { setError(err); return; }
        (async () => {
            try {
                setLoading(true);
                const apiUrl = import.meta.env.VITE_API_URL || '/api';
                const r = await fetch(`${apiUrl}/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
                const d = await r.json();
                if (!r.ok || !d.user) throw new Error();
                markReturningVisitor();
                login(d.user, token);
                navigate((from && from.startsWith('/') && !from.startsWith('//')) ? from : redirectTo, { replace: true });
            } catch {
                setError('تعذّر إكمال الدخول عبر GitHub — حاول مجدّداً.');
            } finally { setLoading(false); }
        })();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const handleGoogleError = () => {
        setError('فشلت عملية تسجيل الدخول بحساب جوجل');
    };

    const [formData, setFormData] = useState({
        username: '',
        email: '',
        password: '',
        full_name: '',
        date_of_birth: '',
        gender: ''
    });

    const handleChange = (e) => {
        const { name, value } = e.target;
        if (name === 'date_of_birth') {
            // تنظيف المدخلات للسماح بالأرقام والفواصل فقط
            let cleanValue = value.replace(/[^0-9/]/g, '');

            const prevVal = formData.date_of_birth || '';
            const isDeleting = cleanValue.length < prevVal.length;

            if (!isDeleting) {
                if (cleanValue.length === 2 && !cleanValue.includes('/')) {
                    cleanValue += '/';
                } else if (cleanValue.length === 5 && cleanValue.split('/').length === 2) {
                    cleanValue += '/';
                }
            }

            setFormData({
                ...formData,
                date_of_birth: cleanValue.substring(0, 10)
            });
        } else {
            setFormData({
                ...formData,
                [name]: value
            });
        }
        setError('');
    };

    const parseDateForServer = (dateStr) => {
        if (!dateStr) return '';
        // إذا كان بالتنسيق الصحيح بالفعل
        if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;

        // محاولة التحويل من DD/MM/YYYY إلى YYYY-MM-DD مع دعم النقاط والشرطات
        const normalized = dateStr.replace(/[-.]/g, '/');
        const parts = normalized.split('/');
        if (parts.length === 3) {
            const [day, month, year] = parts;
            if (day && month && year && year.length === 4) {
                return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
            }
        }
        return dateStr;
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        setError('');

        try {
            let response;
            if (isForgotPassword) {
                if (resetStep === 1) {
                    // طلب استعادة كلمة المرور
                    response = await authService.forgotPassword(formData.email);
                    setResetStep(2);
                    if (response.message) {
                        alert(response.message);
                    }
                } else {
                    // إعادة تعيين كلمة المرور
                    response = await authService.resetPassword({
                        email: formData.email,
                        otp: otpCode,
                        newPassword: formData.password
                    });
                    // العودة لتسجيل الدخول بعد النجاح
                    setIsForgotPassword(false);
                    setResetStep(1);
                    setIsLogin(true);
                    setOtpCode('');
                    setFormData(prev => ({ ...prev, password: '' }));
                    setSuccessMessage('تم تغيير كلمة المرور بنجاح، يرجى تسجيل الدخول');
                }
            } else if (isLogin) {
                if (isOtpStep) {
                    // التحقق من OTP
                    response = await authService.verifyOtp({
                        email: formData.email,
                        otp: otpCode
                    });

                    markReturningVisitor();

                    login(response.user, response.token);
                    navigate(redirectTo, { replace: true });
                } else {
                    // تسجيل الدخول الأولي
                    response = await authService.login({
                        username: formData.username,
                        password: formData.password
                    });

                    if (response.requireOtp) {
                        setIsOtpStep(true);
                        setFormData(prev => ({ ...prev, email: response.email }));
                        if (response.message) {
                            alert(response.message);
                        }
                    } else {
                        markReturningVisitor();
                        login(response.user, response.token);
                        navigate(redirectTo, { replace: true });
                    }
                }
            } else {
                // التحقق من الموافقة على الشروط
                if (!termsAccepted) {
                    setError('يجب الموافقة على شروط الخدمة وسياسة الخصوصية للمتابعة');
                    setLoading(false);
                    return;
                }

                // التحقق من تنسيق تاريخ الميلاد
                const dob = formData.date_of_birth;
                const parsedDob = parseDateForServer(dob);
                if (!/^\d{4}-\d{2}-\d{2}$/.test(parsedDob)) {
                    setError('يرجى إدخال تاريخ ميلاد صحيح بتنسيق يوم/شهر/سنة (مثال: 15/08/1998)');
                    setLoading(false);
                    return;
                }

                // التحقق من منطقية تاريخ الميلاد
                const dobDate = new Date(parsedDob);
                const today = new Date();
                if (isNaN(dobDate.getTime()) || dobDate > today || dobDate.getFullYear() < 1900) {
                    setError('تاريخ الميلاد غير منطقي أو غير صحيح');
                    setLoading(false);
                    return;
                }

                response = await authService.register({
                    username: formData.username,
                    email: formData.email,
                    password: formData.password,
                    full_name: formData.full_name,
                    date_of_birth: parseDateForServer(formData.date_of_birth),
                    gender: formData.gender
                });

                if (response.requireOtp) {
                    setIsLogin(true);
                    setIsOtpStep(true);
                    // formData.email is already correct
                    if (response.message) {
                        alert(response.message);
                    }
                } else {
                    markReturningVisitor();
                    login(response.user, response.token);
                    navigate(redirectTo, { replace: true });
                }
            }
        } catch (error) {
            console.error('Connection Error:', error);
            const status = error.response?.status;
            const dataError = error.response?.data?.error;
            const detail = error.message;

            let errorStr = 'حدث خطأ في الاتصال بالسيرفر';
            if (dataError) {
                if (typeof dataError === 'string') {
                    errorStr = dataError;
                } else if (typeof dataError === 'object' && dataError !== null) {
                    errorStr = dataError.message || dataError.error || dataError.code || JSON.stringify(dataError);
                }
            } else if (detail) {
                errorStr = `حدث خطأ في الاتصال بالسيرفر (${status || ''}) - [${detail}]`;
            }

            setError(String(errorStr));
        } finally {
            setLoading(false);
        }
    };

    const cardTitle = isForgotPassword ? 'استعادة كلمة المرور' : (!isLogin ? 'إنشاء حساب جديد' : 'تسجيل الدخول');
    const cardSubtitle = isForgotPassword ? null : (!isLogin ? 'انضم إلى المجتمع' : (isReturningVisitor ? 'مرحباً بعودتك!' : 'سجّل دخولك للمتابعة'));

    // ===== محتوى النموذج (مشترَكٌ بين الواجهة العاديّة وواجهة المحرّك) =====
    const formBody = (
        <>
            {successMessage && (
                <div style={{ background: 'rgba(16,185,129,0.15)', border: '1px solid #10b981', borderRadius: '10px', padding: '12px 16px', display: 'flex', alignItems: 'center', gap: '10px', color: '#10b981', fontSize: '0.9rem', marginBottom: '10px' }}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
                    {successMessage}
                </div>
            )}
            {error && (
                <div className="error-message">
                    <span className="error-icon">⚠️</span>
                    {typeof error === 'string' ? error : (error.message || JSON.stringify(error))}
                </div>
            )}

            {isForgotPassword ? (
                <>
                    {resetStep === 1 ? (
                        <div className="form-group">
                            <input
                                type="email"
                                id="email"
                                name="email"
                                value={formData.email}
                                onChange={handleChange}
                                className="input"
                                placeholder="البريد الإلكتروني (email@example.com)"
                                required
                                autoFocus
                            />
                        </div>
                    ) : (
                        <>
                            <div className="form-group fade-in">
                                <label htmlFor="otp">رمز التحقق</label>
                                <p className="text-sm text-gray-400 mb-2">
                                    تم إرسال رمز التحقق إلى بريدك الإلكتروني: {formData.email}
                                </p>
                                <input
                                    type="text"
                                    id="otp"
                                    name="otp"
                                    value={otpCode}
                                    onChange={(e) => setOtpCode(e.target.value)}
                                    className="input text-center text-2xl tracking-widest"
                                    placeholder="000000"
                                    required
                                    maxLength={6}
                                    autoFocus
                                />
                            </div>
                            <div className="form-group">
                                <input
                                    type="password"
                                    id="newPassword"
                                    name="password"
                                    value={formData.password}
                                    onChange={handleChange}
                                    className="input"
                                    placeholder="كلمة المرور الجديدة"
                                    required
                                />
                            </div>
                        </>
                    )}
                </>
            ) : (
                <>
                    {!isOtpStep && (
                        <>
                            <div className="form-group">
                                <input
                                    type="text"
                                    id="username"
                                    name="username"
                                    value={formData.username}
                                    onChange={handleChange}
                                    className="input"
                                    placeholder={isLogin ? 'اسم المستخدم أو البريد الإلكتروني' : 'اسم المستخدم للدخول (بالإنجليزي)'}
                                    required
                                    autoFocus
                                />
                            </div>

                            {!isLogin && (
                                <>
                                    <div className="form-group">
                                        <input
                                            type="email"
                                            id="email"
                                            name="email"
                                            value={formData.email}
                                            onChange={handleChange}
                                            className="input"
                                            placeholder="البريد الإلكتروني (email@example.com)"
                                            required
                                        />
                                    </div>

                                    <div className="form-group">
                                        <input
                                            type="text"
                                            id="full_name"
                                            name="full_name"
                                            value={formData.full_name}
                                            onChange={handleChange}
                                            className="input"
                                            placeholder="الاسم الكامل (سيظهر للجميع)"
                                            required
                                        />
                                    </div>
                                    <div className="form-group">
                                        <select
                                            id="gender"
                                            name="gender"
                                            value={formData.gender || ''}
                                            onChange={handleChange}
                                            className="input"
                                            required
                                        >
                                            <option value="">اختر الجنس</option>
                                            <option value="male">ذكر</option>
                                            <option value="female">أنثى</option>
                                        </select>
                                    </div>
                                    <div className="form-group" style={{ position: 'relative' }}>
                                        <div style={{ display: 'flex', gap: '5px' }}>
                                            <input
                                                type="text"
                                                id="date_of_birth"
                                                name="date_of_birth"
                                                value={formData.date_of_birth}
                                                onChange={handleChange}
                                                className="input"
                                                placeholder="تاريخ الميلاد (يوم/شهر/سنة)"
                                                required
                                                style={{ flex: 1 }}
                                                maxLength={10}
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowCalendar(!showCalendar)}
                                                className="input"
                                                style={{ width: '50px', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="#fff">
                                                    <path d="M200-80q-33 0-56.5-23.5T120-160v-560q0-33 23.5-56.5T200-800h40v-80h80v80h320v-80h80v80h40q33 0 56.5 23.5T840-720v560q0 33-23.5 56.5T760-80H200Zm0-80h560v-400H200v400Zm0-480h560v-80H200v80Zm0 0v-80 80Zm280 240q-17 0-28.5-11.5T440-440q0-17 11.5-28.5T480-480q17 0 28.5 11.5T520-440q0 17-11.5 28.5T480-400Zm-160 0q-17 0-28.5-11.5T280-440q0-17 11.5-28.5T320-480q17 0 28.5 11.5T360-440q0 17-11.5 28.5T320-400Zm320 0q-17 0-28.5-11.5T600-440q0-17 11.5-28.5T640-480q17 0 28.5 11.5T680-440q0 17-11.5 28.5T640-400ZM480-240q-17 0-28.5-11.5T440-280q0-17 11.5-28.5T480-320q17 0 28.5 11.5T520-280q0 17-11.5 28.5T480-240Zm-160 0q-17 0-28.5-11.5T280-280q0-17 11.5-28.5T320-320q17 0 28.5 11.5T360-280q0 17-11.5 28.5T320-240Zm320 0q-17 0-28.5-11.5T600-280q0-17 11.5-28.5T640-320q17 0 28.5 11.5T680-280q0 17-11.5 28.5T640-240Z" />
                                                </svg>
                                            </button>
                                        </div>
                                        {showCalendar && (
                                            <div
                                                style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.55)', padding: '16px' }}
                                                onClick={() => setShowCalendar(false)}
                                            >
                                                <div onClick={(e) => e.stopPropagation()}>
                                                    <CustomCalendar
                                                        selectedDate={parseDateForServer(formData.date_of_birth)}
                                                        onChange={(date) => {
                                                            // تحويل YYYY-MM-DD القادم من التقويم إلى DD/MM/YYYY للعرض
                                                            const [y, m, d] = date.split('-');
                                                            setFormData({ ...formData, date_of_birth: `${d}/${m}/${y}` });
                                                        }}
                                                        onClose={() => setShowCalendar(false)}
                                                    />
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </>
                            )}

                            <div className="form-group">
                                <input
                                    type="password"
                                    id="password"
                                    name="password"
                                    value={formData.password}
                                    onChange={handleChange}
                                    className="input"
                                    placeholder="كلمة المرور"
                                    required
                                />
                            </div>

                            {!isLogin && !isOtpStep && (
                                <div className="form-group terms-group" style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', marginTop: '15px', padding: '0 5px' }}>
                                    <input
                                        type="checkbox"
                                        id="terms"
                                        checked={termsAccepted}
                                        onChange={(e) => setTermsAccepted(e.target.checked)}
                                        required
                                        style={{ width: '20px', height: '20px', cursor: 'pointer', accentColor: '#fbab15', marginTop: '3px' }}
                                    />
                                    <label htmlFor="terms" style={{ color: 'rgba(255,255,255,0.9)', fontSize: '0.9rem', cursor: 'pointer', lineHeight: '1.4' }}>
                                        أوافق على <Link to="/terms" state={{ mode: 'register' }} style={{ color: '#fbab15', fontWeight: 'bold', textDecoration: 'none' }}>شروط الخدمة</Link> و <Link to="/privacy" state={{ mode: 'register' }} style={{ color: '#fbab15', fontWeight: 'bold', textDecoration: 'none' }}>سياسة الخصوصية</Link> لنظام بالنوفا.
                                    </label>
                                </div>
                            )}
                        </>
                    )}

                    {isOtpStep && (
                        <div className="form-group fade-in">
                            <label htmlFor="otp">رمز التحقق</label>
                            <p className="text-sm text-gray-400 mb-2">
                                تم إرسال رمز التحقق إلى بريدك الإلكتروني: {formData.email}
                            </p>
                            <input
                                type="text"
                                id="otp"
                                name="otp"
                                value={otpCode}
                                onChange={(e) => setOtpCode(e.target.value)}
                                className="input text-center text-2xl tracking-widest"
                                placeholder="000000"
                                required
                                maxLength={6}
                                autoFocus
                            />
                        </div>
                    )}

                    <button
                        type="submit"
                        className="btn btn-primary btn-submit"
                        disabled={loading}
                    >
                        {loading ? (
                            <>
                                <div className="spinner-small"></div>
                                جاري المعالجة...
                            </>
                        ) : (
                            isLogin ? (isOtpStep ? 'تحقق' : 'دخول') : 'إنشاء الحساب'
                        )}
                    </button>

                    {!isOtpStep && (
                        <div className="google-login-container">
                            <div className="divider">
                                <span>أو</span>
                            </div>
                            <div className="google-btn-wrapper" ref={gRef}>
                                <GoogleLogin
                                    onSuccess={handleGoogleSuccess}
                                    onError={handleGoogleError}
                                    theme={fromEngine ? 'outline' : 'filled_blue'}
                                    shape={fromEngine ? 'rectangular' : 'pill'}
                                    size="large"
                                    text="continue_with"
                                    locale="ar"
                                    width={fromEngine ? String(btnW) : '280'}
                                />
                            </div>
                            {ghOn && <div className="github-btn-wrapper">
                                <button type="button" className={`github-btn ${fromEngine ? 'rect' : 'pill'}`} style={{ width: ghW || (fromEngine ? btnW : 280) }} onClick={githubLogin} disabled={loading}>
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.2.5-2.3 1.2-3.1-.1-.4-.5-1.6.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17.3 4.7 18.3 5 18.3 5c.6 1.6.2 2.8.1 3.2.8.8 1.2 1.9 1.2 3.1 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3" /></svg>
                                    <span>المواصلة باستخدام GitHub</span>
                                </button>
                            </div>}
                        </div>
                    )}
                </>
            )}

            {isForgotPassword && (
                <button
                    type="submit"
                    className="btn btn-primary btn-submit"
                    disabled={loading}
                >
                    {loading ? (
                        <>
                            <div className="spinner-small"></div>
                            جاري المعالجة...
                        </>
                    ) : (
                        resetStep === 1 ? 'إرسال الرمز' : 'تعيين كلمة المرور'
                    )}
                </button>
            )}
        </>
    );

    const footerBody = (
        <div className="card-footer">
            {isForgotPassword ? (
                <p>
                    <button
                        className="toggle-btn"
                        onClick={() => {
                            setIsForgotPassword(false);
                            setResetStep(1);
                            setError('');
                        }}
                    >
                        العودة لتسجيل الدخول
                    </button>
                </p>
            ) : isOtpStep ? (
                <p>
                    <button
                        className="toggle-btn"
                        onClick={() => {
                            setIsOtpStep(false);
                            setError('');
                        }}
                    >
                        العودة لتسجيل الدخول
                    </button>
                </p>
            ) : (
                <>
                    <p>
                        {isLogin ? 'ليس لديك حساب؟' : 'لديك حساب بالفعل؟'}
                        <button
                            className="toggle-btn"
                            onClick={() => setIsLogin(!isLogin)}
                        >
                            {isLogin ? 'إنشاء حساب جديد' : 'تسجيل الدخول'}
                        </button>
                    </p>
                    {isLogin && (
                        <p style={{ marginTop: '10px' }}>
                            <button
                                className="toggle-btn"
                                style={{ fontSize: '0.9em', opacity: 0.8 }}
                                onClick={() => {
                                    setIsForgotPassword(true);
                                    setError('');
                                    setFormData({ ...formData, email: '' });
                                }}
                            >
                                نسيت كلمة المرور؟
                            </button>
                        </p>
                    )}
                </>
            )}
        </div>
    );

    // ===== واجهة المحرّك (بورتفوليو مقسوم) — تظهر فقط عند الفتح من رابط بالنوفا إنجن =====
    if (fromEngine) {
        return (
            <div className="eng-login" dir="rtl">
                <div className="eng-login-split">
                    <div className="eng-form-side">
                        <div className="eng-card-wrap">
                            <div className="eng-card fade-in">
                                <img className="eng-logo-img" src="/palnovaa-engine-lockup.svg" alt="Palnovaa Engine" />
                                <div className="card-header">
                                    <h2>{cardTitle}</h2>
                                    {!isLogin && !isForgotPassword && <p className="subtitle">انضم إلى المجتمع</p>}
                                </div>
                                <form onSubmit={handleSubmit} className="login-form">
                                    {formBody}
                                </form>
                                {footerBody}
                            </div>
                        </div>
                        <div className="eng-legal">
                            <Link to="/terms" state={{ mode: isLogin ? 'login' : 'register' }}>شروط الخدمة</Link>
                            <span className="sep">·</span>
                            <Link to="/privacy" state={{ mode: isLogin ? 'login' : 'register' }}>سياسة الخصوصية</Link>
                            <span className="sep">·</span>
                            <Link to="/founder">المؤسس</Link>
                            <span className="sep">·</span>
                            <span>© {new Date().getFullYear()} PalNovaa</span>
                        </div>
                    </div>
                    <div className="eng-hero-side eng-hero-map-side">
                        <img className="eng-hero-map" src="/engine-login-map.jpg" alt="PalNovaa Engine — خريطة مكانيّة" />
                        <div className="eng-hero-glow" aria-hidden="true" />
                        <div className="eng-hero-vignette" aria-hidden="true" />
                    </div>

                    {/* سهمٌ وحدَه للتمرير نحو الفيديو — بلا نصّ؛ aria-label يبقى لقارئات الشاشة */}
                    <button className="eng-scroll-cue" onClick={scrollToDemo} aria-label="شاهد كيف يعمل">
                        <svg className="eng-cue-arrow" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
                    </button>
                </div>

                {/* قسم الفيديو التعريفيّ */}
                <section className={`eng-demo ${demoIn ? 'in' : ''}`} ref={demoRef}>
                    <div className="eng-demo-head">
                        <span className="eng-demo-kicker">PalNovaa Engine</span>
                    </div>
                    <div className="eng-demo-frame">
                        <iframe
                            className="eng-demo-video"
                            src="https://www.youtube-nocookie.com/embed/X_jbM_JWgnc?rel=0&modestbranding=1"
                            title="PalNovaa Engine"
                            frameBorder="0"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                            allowFullScreen
                        />
                        <div className="eng-demo-glow" aria-hidden="true" />
                    </div>

                </section>

                {/* تطبيقاتٌ بُنيت بمحرّك بالنوفا — مفتوحةٌ للجميع بلا حساب؛ كلّ بطاقةٍ شعارٌ ووصفٌ قصير ودخولٌ مباشر */}
                <section className={`eng-apps ${appsIn ? 'in' : ''}`} ref={appsRef} aria-labelledby="eng-apps-t">
                    <div className="eng-apps-head">
                        <span className="eng-demo-kicker" lang="en" dir="ltr">Built with PalNovaa Engine</span>
                        <h2 id="eng-apps-t">تطبيقاتٌ بُنيت بالمحرّك</h2>
                        <p>أدواتٌ جاهزة ومفتوحة للجميع — بلا حساب وبلا تسجيل دخول.</p>
                    </div>
                    <div className="eng-apps-grid">
                        <Link to="/topologyapp" className="eng-app">
                            <div className="eng-app-body">
                                <img className="eng-app-logo" src="/topology-app-icon.svg" alt="" width="64" height="64" loading="lazy" />
                                <h3 lang="en" dir="ltr">PalNovaa <b>Topology</b></h3>
                                <p>افحص طوبولوجيا المساحات والخطوط بقواعد Esri، أصلح الأخطاء، وصدّر بياناتك.</p>
                            </div>
                            {/* لقطةٌ حقيقيّة من التطبيق داخل إطار متصفّح */}
                            <div className="eng-app-shot" aria-hidden="true">
                                <div className="eng-app-bar"><i /><i /><i /><span dir="ltr">palnovaa.com/topologyapp</span></div>
                                <img src="/topology-app-preview.webp" alt="" width="1400" height="880" loading="lazy" decoding="async" />
                            </div>
                        </Link>
                    </div>
                </section>

                {/* حزمةُ سطح المكتب — قسمٌ مستقلٌّ بنصفين: الهويّةُ والعنوان، وبطاقةُ التنزيل.
                    النسخةُ والحجم والتاريخ من آخر إصدارٍ فعليّ؛ والرابطُ ثابتٌ يحوّل إليه دائماً */}
                <section className={`eng-dl ${dlIn ? 'in' : ''}`} ref={dlRef} aria-labelledby="eng-dl-t">
                    <div className="eng-dl-bg" aria-hidden="true" />
                    <div className="eng-dl-inner">
                        <div className="eng-dl-intro">
                            <img className="eng-dl-logo" src="/palnovaa-engine-icon.svg" alt="PalNovaa Engine" width="76" height="76" />
                            <h2 id="eng-dl-t">حمّل <span dir="ltr">PalNovaa Engine</span></h2>
                            <p>قدرةُ حاسوبك في خدمة المحرّك — المحرّكُ كاملاً بحسابك، وفوقه ما لا يقدر عليه المتصفّح.</p>
                            <ul className="eng-dl-feats">
                                <li><b>معالجةٌ محلّيّة</b> لملفّاتٍ بأيّ حجم، على معالجك</li>
                                <li><b>مشاريعُك</b> محفوظةٌ على جهازك</li>
                                <li><b>تطبيقاتُك</b> تعمل دون إنترنت</li>
                            </ul>
                        </div>

                        <div className="eng-dl-card">
                            <div className="eng-dl-os">
                                <span className="eng-dl-os-ico"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 5.5 10.5 4.4v7.1H3zM11.5 4.3 21 3v8.5h-9.5zM3 12.5h7.5v7.1L3 18.5zM11.5 12.5H21V21l-9.5-1.3z" /></svg></span>
                                <span className="eng-dl-os-txt">
                                    <b>نسخة <span lang="en" dir="ltr">Desktop</span></b>
                                    <small dir="ltr">Windows 10 / 11 · 64-bit</small>
                                </span>
                                <span className="eng-dl-exe" dir="ltr">.exe</span>
                            </div>
                            <div className="eng-dl-rule" />
                            <dl className="eng-dl-meta">
                                <div><dt>الإصدار الحاليّ</dt><dd dir="ltr">{desktopRel ? desktopRel.version : '—'}</dd></div>
                                <div><dt>حجمُ المثبّت</dt><dd dir="ltr">{desktopRel ? `${Math.round(desktopRel.size / 1048576)} MB` : '—'}</dd></div>
                                <div><dt>تاريخُ الإصدار</dt><dd>{(desktopRel && postDate(desktopRel.publishedAt)) || '—'}</dd></div>
                                <div><dt>النظام</dt><dd>ويندوز 10 / 11 <span dir="ltr">(64-bit)</span></dd></div>
                            </dl>
                            <a className="eng-dl-btn" href="/api/engine/desktop/download" rel="noopener">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
                                تنزيل {desktopRel ? <span dir="ltr">{desktopRel.version}</span> : 'لويندوز'}
                            </a>
                            <p className="eng-dl-note">يتحدّث التطبيقُ تلقائياً بعد التثبيت.<br />إن ظهر تنبيهُ ويندوز: اختر «مزيد من المعلومات» ثمّ «تشغيل على أيّ حال».</p>
                        </div>
                    </div>
                </section>

                {/* PalNovaa Community — كرةٌ أرضيّةٌ حيّة بجانب العنوان، ودعوةٌ للدخول */}
                {/* المجتمعُ للويب وحده — لا يظهر داخل تطبيق سطح المكتب */}
                {!IN_DESKTOP && (
                <section className={`eng-com ${comIn ? 'in' : ''}`} ref={comRef} aria-labelledby="eng-com-t">
                    <div className="eng-com-bg" aria-hidden="true"><i /><i /><i /></div>
                    <div className="eng-com-inner">
                        <div className="eng-com-text">
                            <h2 id="eng-com-t"><span className="eng-com-pre">شارك في</span><span className="eng-com-name" lang="en" dir="ltr">PalNovaa <b>Community</b></span></h2>
                            <p className="eng-com-lead">مساحةٌ مفتوحة لمن يبني بالخرائط والكود: شارك مشروعك ومستودعك وتصميمك، واطّلع على ما يصنعه الآخرون، وناقشه في التعليقات.</p>
                            <div className="eng-com-cta">
                                <Link to="/palnovaa-community" className="eng-com-btn">
                                    ادخل المجتمع
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
                                </Link>
                                <small>التصفّحُ مفتوحٌ للجميع · النشرُ والتعليقُ بحسابك نفسِه</small>
                            </div>
                        </div>
                        <div className="eng-com-globe"><img src="/community-earth.webp" alt="" width="900" height="900" loading="lazy" decoding="async" /></div>
                    </div>
                </section>
                )}

                {/* أحدثُ مقالات المدوّنة — كلُّ بطاقةٍ رابطٌ إلى المقال */}
                {(posts === null || posts.length > 0) && (
                <section className={`eng-cards eng-blog ${cardsIn ? 'in' : ''}`} ref={cardsRef} aria-labelledby="eng-blog-h">
                    {/* شريطُ التقنيات المتحرّك — نسختان متطابقتان تتتابعان فيبدو الشريطُ بلا نهاية؛ الثانيةُ مخفيّةٌ عن قارئات الشاشة */}
                    <div className="eng-stack" aria-label="تقنياتٌ نبني بها" role="region">
                        <div className="eng-stack-track">
                            {[0, 1].map((copy) => (
                                <ul className="eng-stack-row" key={copy} aria-hidden={copy === 1 || undefined}>
                                    {STACK_LOGOS.map((l) => (
                                        <li key={l.id} className={`eng-stack-logo ${l.kind}`} title={l.name}
                                            role={copy === 0 ? 'img' : undefined} aria-label={copy === 0 ? l.name : undefined}
                                            dangerouslySetInnerHTML={{ __html: l.svg }} />
                                    ))}
                                </ul>
                            ))}
                        </div>
                    </div>
                    {/* العنوانُ بنمط عنوان الفيديو أعلاه نفسِه (eng-demo-kicker) — حجماً ولوناً وتباعداً، وفي الوسط */}
                    <div className="eng-blog-head">
                        <h2 id="eng-blog-h" className="eng-demo-kicker" lang="en" dir="ltr">PalNovaa Engine Blog</h2>
                    </div>
                    <div className="eng-cards-grid">
                        {(posts || [0, 1, 2]).map((p, i) => (p && p.slug ? (
                            <Link to={`/founder/blog/${encodeURIComponent(p.slug)}`} className="eng-card-item eng-post" key={p.slug} style={{ transitionDelay: `${i * 0.12}s` }}>
                                <div className="eng-ci-media">
                                    {p.img
                                        ? <img src={p.img} alt="" loading="lazy" />
                                        : <div className="eng-post-ph" aria-hidden="true"><img src="/engine-login-map.jpg" alt="" loading="lazy" /></div>}
                                </div>
                                <div className="eng-ci-body">
                                    <h3>{p.title}</h3>
                                    <p className="eng-ci-teaser eng-post-excerpt">{p.excerpt}</p>
                                    <div className="eng-post-foot">
                                        <span className="eng-post-meta">{postDate(p.created)} · {postRead(p)}</span>
                                        <span className="eng-ci-readmore">
                                            اقرأ المقال
                                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M11 18l-6-6 6-6" /></svg>
                                        </span>
                                    </div>
                                </div>
                            </Link>
                        ) : (
                            <div className="eng-card-item eng-post-skel" key={i} aria-hidden="true">
                                <div className="eng-ci-media sk" />
                                <div className="eng-ci-body"><span className="sk sk-t" /><span className="sk sk-l" /><span className="sk sk-l short" /></div>
                            </div>
                        )))}
                    </div>
                    <div className="eng-blog-more">
                        <Link to="/founder/blog" className="eng-blog-all">
                            كلّ المقالات
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M11 18l-6-6 6-6" /></svg>
                        </Link>
                    </div>
                </section>
                )}
            </div>
        );
    }

    // ===== الواجهة العاديّة لبالنوفا (بلا تغيير) =====
    return (
        <div className="login-container">
            <div className="login-background">
                <div className="gradient-orb orb-1"></div>
                <div className="gradient-orb orb-2"></div>
                <div className="gradient-orb orb-3"></div>
            </div>

            <div className="login-content fade-in">
                <div className="login-header">
                    <div className="logo" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: '1.5rem', marginTop: '1rem' }}>
                        <svg width="130" height="130" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ marginBottom: '1rem', overflow: 'visible' }}>
                            <style>
                                {`
                                @keyframes ping-radar {
                                    0% { transform: scale(0.9); opacity: 0.4; stroke-width: 3px; stroke: #ffffff; }
                                    50% { transform: scale(1.8); opacity: 0.3; stroke-width: 2px; stroke: #fbab15; }
                                    100% { transform: scale(2.8); opacity: 0; stroke-width: 0px; stroke: #fbab15; }
                                }
                                @keyframes soft-glow {
                                    0% { transform: scale(0.8); opacity: 0; fill: rgba(255,255,255,0); }
                                    20% { transform: scale(1.1); opacity: 0.3; fill: rgba(255,255,255,0.3); }
                                    60% { transform: scale(1.5); opacity: 0; fill: rgba(251,171,21,0.2); }
                                    100% { transform: scale(1.7); opacity: 0; }
                                }
                                .pulse-circle {
                                    animation: ping-radar 3.5s cubic-bezier(0.4, 0, 0.2, 1) infinite;
                                    transform-origin: center;
                                }
                                .pulse-circle-delayed {
                                    animation: ping-radar 3.5s cubic-bezier(0.4, 0, 0.2, 1) 1.75s infinite;
                                    transform-origin: center;
                                }
                                .smooth-flash {
                                    animation: soft-glow 3.5s ease-out infinite;
                                    transform-origin: center;
                                }
                                `}
                            </style>
                            <circle className="smooth-flash" cx="50" cy="50" r="35" />
                            <circle className="pulse-circle" cx="50" cy="50" r="35" fill="none" />
                            <circle className="pulse-circle-delayed" cx="50" cy="50" r="35" fill="none" />

                            {/* أيقونة الموقع بيضاء لتبدو مريحة للعين */}
                            <path d="M50 15C36.2 15 25 26.2 25 40C25 58.75 50 85 50 85C50 85 75 58.75 75 40C75 26.2 63.8 15 50 15ZM50 48.75C45.175 48.75 41.25 44.825 41.25 40C41.25 35.175 45.175 31.25 50 31.25C54.825 31.25 58.75 35.175 58.75 40C58.75 44.825 54.825 48.75 50 48.75Z" fill="white" />
                        </svg>
                        <h1
                            style={{
                                fontSize: '2.25rem', /* text-4xl */
                                fontWeight: 'bold', /* font-bold */
                                color: 'white', /* text-white */
                                letterSpacing: '0.1em', /* tracking-widest */
                                margin: 0,
                                marginBottom: '0.75rem', /* mb-3 */
                                textShadow: '0 2px 4px rgba(0,0,0,0.4)',
                                zIndex: 1
                            }}
                        >
                            PALNOVAA
                        </h1>
                    </div>
                    <p className="tagline">اكتشف العالم من حولك، شارك لحظاتك المكانية</p>
                </div>

                <div className="login-card glass">
                    <div className="card-header">
                        <h2>{cardTitle}</h2>
                        {cardSubtitle && (
                            <p className="subtitle">{cardSubtitle}</p>
                        )}
                    </div>

                    <form onSubmit={handleSubmit} className="login-form">
                        {formBody}
                    </form>

                    {footerBody}
                </div>

                <div className="features">

                </div>
            </div>

            <div style={{
                textAlign: 'center',
                color: 'rgba(255, 255, 255, 0.6)',
                fontSize: '0.9rem',
                fontFamily: 'Tajawal, sans-serif',
                zIndex: 10,
                marginTop: 'auto',
                paddingBottom: '20px',
                width: '100%',
                flexShrink: 0
            }}>
                <div style={{ marginBottom: '8px', display: 'flex', justifyContent: 'center', gap: '15px' }}>
                    <Link to="/terms" state={{ mode: isLogin ? 'login' : 'register' }} style={{ color: 'rgba(255, 255, 255, 0.7)', textDecoration: 'none', fontWeight: 'bold', fontSize: '0.9rem' }}>شروط الخدمة</Link>
                    <span style={{ opacity: 0.2 }}>|</span>
                    <Link to="/privacy" state={{ mode: isLogin ? 'login' : 'register' }} style={{ color: 'rgba(255, 255, 255, 0.7)', textDecoration: 'none', fontWeight: 'bold', fontSize: '0.9rem' }}>سياسة الخصوصية</Link>
                </div>
                <p style={{ margin: 0, padding: 0, opacity: 0.7 }}>
                    &copy; {new Date().getFullYear()} PalNovaa. جميع الحقوق محفوظة.
                </p>
            </div>
        </div>
    );
};

export default Login;
