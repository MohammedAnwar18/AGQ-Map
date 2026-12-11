import React, { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
const Login = React.lazy(() => import('./pages/Login'));
const Map = React.lazy(() => import('./pages/Map'));
const StreetMap = React.lazy(() => import('./pages/StreetMap'));
const AdminDashboard = React.lazy(() => import('./pages/AdminDashboard'));
const AdminUserDetails = React.lazy(() => import('./pages/AdminUserDetails'));
const LegalPages = React.lazy(() => import('./pages/LegalPages'));
const Support = React.lazy(() => import('./pages/Support'));
const PublishedView = React.lazy(() => import('./pages/PublishedView'));
const DigitalLetterView = React.lazy(() => import('./pages/DigitalLetterView'));
const GraduationEvent = React.lazy(() => import('./pages/GraduationEvent'));
const FounderPage = React.lazy(() => import('./pages/FounderPage'));
const FounderLogin = React.lazy(() => import('./pages/FounderLogin'));
const GeoportalDesigner = React.lazy(() => import('./pages/GeoportalDesigner'));
const GeoportalViewer = React.lazy(() => import('./pages/GeoportalViewer'));
const PalNovaaForesightPage = React.lazy(() => import('./pages/PalNovaaForesightPage'));
const PalNovaaEnginePage = React.lazy(() => import('./pages/PalNovaaEnginePage'));
const MainPage = React.lazy(() => import('./pages/platform/MainPage'));   // الصفحة الرسميّة للمنصّة
const PalNovaaDataBuilderPage = React.lazy(() => import('./pages/PalNovaaDataBuilderPage'));
const PalNovaaEnginePricing = React.lazy(() => import('./pages/PalNovaaEnginePricing'));
const PalNovaaEnginePrivacy = React.lazy(() => import('./pages/PalNovaaEnginePrivacy'));
const PalNovaaEngineView = React.lazy(() => import('./pages/PalNovaaEngineView'));
const PalNovaaPayments = React.lazy(() => import('./pages/PalNovaaPayments'));
const PalNovaaCommunity = React.lazy(() => import('./pages/PalNovaaCommunity'));
const AppLogin = React.lazy(() => import('./pages/AppLogin'));   // PalNovaa Auth — دخول زوّار تطبيقات المحرّك
const TopologyApp = React.lazy(() => import('./pages/TopologyApp'));   // تطبيقٌ مفتوح بُني بالمحرّك — بلا حساب ولا حفظ

// تحميلٌ مسبقٌ هادئ للصفحات الأكثر زيارةً بعد اكتمال الصفحة — فيصير الانتقالُ إليها فوريّاً بلا انتظار تنزيل.
if (typeof window !== 'undefined' && !navigator.connection?.saveData) {
    const prefetch = () => {
        const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1800));
        idle(() => { import('./pages/Login'); import('./pages/PalNovaaEnginePage'); import('./pages/PalNovaaCommunity'); }, { timeout: 5000 });
    };
    if (document.readyState === 'complete') prefetch(); else window.addEventListener('load', prefetch, { once: true });
}
import WeddingInvite from './pages/WeddingInvite';

import OfflinePage from './components/OfflinePage';
import PushNotificationManager from './components/PushNotificationManager';
import SplashLoading from './components/SplashLoading';
import ProfileSetupModal from './components/ProfileSetupModal';
import './index.css';

const OnboardingManager = () => {
    const { user, isAuthenticated } = useAuth();
    const [show, setShow] = useState(false);

    useEffect(() => {
        if (isAuthenticated && user && !user.profile_picture) {
            const seen = localStorage.getItem(`profile_setup_shown_${user.id}`);
            if (!seen && !sessionStorage.getItem('pn_idea_run') && !['', '/mainpage'].includes(window.location.pathname.replace(/\/+$/, ''))) setShow(true);   // من جاء ليبني فكرته لا تقاطعه نافذة
        }
    }, [isAuthenticated, user]);

    const handleClose = () => {
        if (user && user.id) {
            localStorage.setItem(`profile_setup_shown_${user.id}`, '1');
        }
        setShow(false);
    };

    if (!show) return null;
    return <ProfileSetupModal onClose={handleClose} />;
};

const ProtectedRoute = ({ children }) => {
    const { isAuthenticated, loading } = useAuth();
    const location = useLocation();

    const searchParams = new URLSearchParams(window.location.search);
    const hasSharedItem = searchParams.has('shopId') || searchParams.has('facilityId');

    if (hasSharedItem) {
        return children;
    }

    if (loading) return <SplashLoading />;

    return isAuthenticated ? children : <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
};

// خريطةُ المحلّات موقوفة: بياناتُها محفوظةٌ كما هي، والأدمن وحده يفتحها؛ غيرُه إلى صفحة المنصّة.
const PausedMapRoute = ({ children }) => {
    const { user, loading } = useAuth();
    if (loading) return <SplashLoading />;
    return user?.role === 'admin' ? children : <Navigate to="/" replace />;
};

// مفتوحٌ للجميع: نحن ننتظر انتهاء التحقق من الجلسة فقط،
// حتى يعرف التطبيق إن كان الزائر مسجّلاً أم لا، ثم نعرضها في الحالتين.
const PublicMapRoute = ({ children }) => {
    const { loading } = useAuth();

    if (loading) return <SplashLoading />;

    return children;
};

const AdminRoute = ({ children }) => {
    const { isAuthenticated, user, loading } = useAuth();

    if (loading) return <SplashLoading />;

    if (!isAuthenticated) {
        return <Navigate to="/login" />;
    }

    if (user?.role !== 'admin') {
        alert('Access Denied: Admin privileges required');
        return <Navigate to="/" />;
    }

    return children;
};

const PublicRoute = ({ children }) => {
    const { isAuthenticated, loading } = useAuth();
    const from = useLocation().state?.from;

    if (loading) return <SplashLoading />;

    return isAuthenticated ? <Navigate to={from || '/palnovaa-engine'} replace /> : children;
};

function App() {
    const [isOnline, setIsOnline] = useState(navigator.onLine);

    useEffect(() => {
        const handleOnline = () => setIsOnline(true);
        const handleOffline = () => setIsOnline(false);

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);

        const isCustomInvitePath = window.location.pathname === '/walid-sheikha';
        const isGeoportalPath = window.location.pathname.startsWith('/geoportal') || window.location.pathname.startsWith('/topologyapp') || ['/', '/mainpage', '/login', '/support'].includes(window.location.pathname.replace(/\/+$/, '') || '/');
        const delay = (isCustomInvitePath || isGeoportalPath) ? 0 : 3000;

        // صفحة المحرّك: لا نُخفي الشاشة الافتتاحيّة قبل أن تصل المشاريع والبيانات المحفوظة
        // (حدّ أدنى 3 ثوانٍ كالمعتاد، وحدّ أقصى 9 — قبل مهلة الأمان 10 ثوانٍ في index.html)
        const isEnginePath = window.location.pathname.startsWith('/palnovaa-engine');
        const hideSplash = () => {
            const splash = document.getElementById('splash-screen');
            if (splash) {
                if (isCustomInvitePath || isGeoportalPath) {
                    splash.style.display = 'none';
                    document.body.classList.remove('splash-active');
                } else {
                    splash.classList.add('fade-out');
                    document.body.classList.remove('splash-active');
                    setTimeout(() => {
                        splash.style.display = 'none';
                    }, 600);
                }
            }
        };
        let timer, capTimer, onReady;
        if (isEnginePath) {
            const t0 = Date.now();
            let done = false;
            const finish = () => {
                if (done) return; done = true;
                clearTimeout(capTimer); window.removeEventListener('pne:ready', onReady);
                timer = setTimeout(hideSplash, Math.max(0, 3000 - (Date.now() - t0)));
            };
            onReady = finish;
            if (window.__pneReady) finish();
            else {
                window.addEventListener('pne:ready', onReady);
                capTimer = setTimeout(finish, 9000);
            }
        } else {
            timer = setTimeout(hideSplash, delay);
        }

        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
            clearTimeout(timer);
            clearTimeout(capTimer);
            if (onReady) window.removeEventListener('pne:ready', onReady);
        };
    }, []);

    const isGeoportalPath = window.location.pathname.startsWith('/geoportal');
    const suspenseFallback = isGeoportalPath ? (
        <div style={{ position: 'fixed', inset: 0, background: '#ffffff', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ width: 48, height: 48, border: '4px solid #e2e8f0', borderTopColor: '#1d4ed8', borderRadius: '50%', animation: 'spin 0.75s linear infinite' }}></div>
        </div>
    ) : <SplashLoading />;

        const isBirzeitDomain = window.location.hostname.includes('birzeit') || window.location.hostname.includes('municipality.ps');

        return (
            <BrowserRouter>
                <React.Suspense fallback={suspenseFallback}>
                    <Routes>
                        {/* 🌐 Custom Municipality Domain Direct Root Route */}
                        {isBirzeitDomain && <Route path="/" element={<GeoportalViewer />} />}

                        {/* 🌐 Public Geoportal Viewer routes */}
                        <Route path="/geoportal/:slug" element={<GeoportalViewer />} />
                        <Route path="/geoportal" element={<GeoportalViewer />} />
                        <Route path="/p/:slug" element={<PublishedView />} />
                        {/* عارض مشاريع محرّك بالنوفا — رابطٌ دائم عامّ، بلا حساب */}
                        <Route path="/pe/:slug" element={<PalNovaaEngineView />} />
                        {/* PalNovaa Topology — تطبيقٌ عامّ بُني بمحرّك بالنوفا: فحصُ الطوبولوجيا وتصحيحها في المتصفّح */}
                        <Route path="/topologyapp" element={<TopologyApp />} />
                        <Route path="/l/:slug" element={<DigitalLetterView />} />
                        <Route path="/enas-graduation" element={<GraduationEvent />} />
                        <Route path="/walid-sheikha" element={<WeddingInvite />} />
                        {/* صفحة المؤسِّس ومدوّنتها — خارج هيكل التطبيق، لها شريطُها وتذييلُها */}
                        <Route path="/founder" element={<FounderPage />} />
                        <Route path="/founder/login" element={<FounderLogin />} />
                        <Route path="/founder/blog" element={<FounderPage />} />
                        <Route path="/founder/blog/:slug" element={<FounderPage />} />

                    {/* All other routes inside AuthProvider */}
                    <Route path="*" element={
                        <AuthProvider>
                            <div className="bg-blob blob-primary"></div>
                            <div className="bg-blob blob-secondary"></div>
                            <PushNotificationManager />
                            <OnboardingManager />
                            <Routes>
                                <Route path="/login" element={<PublicRoute><Login /></PublicRoute>} />
                                <Route path="/map" element={<PausedMapRoute><Map /></PausedMapRoute>} />
                                {/* رابط مشاركة المحل: يفتح الخريطة على صفحة المحل مباشرة */}
                                <Route path="/shop/:shopId" element={<PausedMapRoute><Map /></PausedMapRoute>} />
                                <Route path="/streets" element={<PausedMapRoute><StreetMap /></PausedMapRoute>} />
                                <Route path="/admin" element={<AdminRoute><AdminDashboard /></AdminRoute>} />
                                <Route path="/admin/geoportal" element={<AdminRoute><GeoportalDesigner /></AdminRoute>} />
                                <Route path="/admin/users/:userId" element={<AdminRoute><AdminUserDetails /></AdminRoute>} />
                                <Route path="/terms" element={<LegalPages type="terms" />} />
                                <Route path="/privacy" element={<LegalPages type="privacy" />} />
                                <Route path="/refund" element={<LegalPages type="refund" />} />
                                <Route path="/support" element={<Support />} />
                                {/* PalNovaa Foresight — سبلاش البداية ثم الاستوديو، على رابطٍ نظيفٍ واحد
                                    (سبلاش الموقع العامّة مكتومة لهذا المسار عبر pn-foresight في index.html) */}
                                <Route path="/palnovaa-foresight" element={<PalNovaaForesightPage />} />
                                <Route path="/foresight" element={<Navigate to="/palnovaa-foresight" replace />} />
                                {/* محرّك بالنوفا — يبني تطبيقات GIS من وصفٍ نصّيّ بموديل PalNovaa 1.0 */}
                                <Route path="/palnovaa-engine" element={<ProtectedRoute><PalNovaaEnginePage /></ProtectedRoute>} />
                                {/* أقسامُ المحرّك غير المكانيّة */}
                                {['web', 'business', 'analytics', 'agents', 'education'].map((d) => (
                                    <Route key={d} path={`/palnovaa-engine/${d}`} element={<ProtectedRoute><PalNovaaEnginePage key={d} division={d} /></ProtectedRoute>} />
                                ))}
                                <Route path="/mainpage" element={<MainPage />} />
                                <Route path="/palnovaa-engine/data" element={<ProtectedRoute><PalNovaaDataBuilderPage /></ProtectedRoute>} />
                                <Route path="/palnovaa-engine/pricing" element={<PalNovaaEnginePricing />} />
                                <Route path="/palnovaa-engine/privacy" element={<PalNovaaEnginePrivacy />} />
                                <Route path="/palnovaa-engine/payments" element={<AdminRoute><PalNovaaPayments /></AdminRoute>} />
                                <Route path="/pricing" element={<Navigate to="/palnovaa-engine/pricing" replace />} />
                                <Route path="/engine" element={<Navigate to="/palnovaa-engine" replace />} />
                                {/* PalNovaa Community — مفتوحٌ للتصفّح، والنشرُ بحساب */}
                                <Route path="/app-login" element={<AppLogin />} />
                                <Route path="/palnovaa-community" element={window.palnovaaDesktop ? <Navigate to="/palnovaa-engine" replace /> : <PublicMapRoute><PalNovaaCommunity /></PublicMapRoute>} />
                                <Route path="/planovaa-community" element={<Navigate to="/palnovaa-community" replace />} />
                                <Route path="/community" element={<Navigate to="/palnovaa-community" replace />} />
                                <Route path="/" element={<MainPage />} />
                                <Route path="*" element={<OfflinePage />} />
                            </Routes>
                        </AuthProvider>
                    } />
                </Routes>
            </React.Suspense>
        </BrowserRouter>
    );
}

export default App;
