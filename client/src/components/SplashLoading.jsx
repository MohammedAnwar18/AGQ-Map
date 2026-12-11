import React, { useEffect } from 'react';
import './SplashLoading.css';

/*
 * سنة الحقوق.
 *
 * تُقرأ من الساعة لا تُكتب رقماً: إشعارُ حقوقٍ بسنة ماضية يبدو
 * موقعاً مهجوراً. و‎2026‎ حدٌّ أدنى لأنّ جهازاً بساعة خاطئة قد
 * يُعطي سنةً أقدم، وأن تتأخّر السنة أهون من أن ترتدّ.
 */
const RIGHTS_YEAR = Math.max(2026, new Date().getFullYear());

const SplashLoading = () => {
    useEffect(() => {
        // Safety net: if this component is shown for too long (e.g., failed chunk load),
        // force reload the page so the user doesn't see a permanent black screen.
        const timer = setTimeout(() => {
            if ('serviceWorker' in navigator) {
                navigator.serviceWorker.getRegistrations().then((registrations) => {
                    for (let registration of registrations) {
                        registration.unregister();
                    }
                    window.location.reload(true);
                });
            } else {
                window.location.reload(true);
            }
        }, 12000);
        return () => clearTimeout(timer);
    }, []);

    return (
        <div className="splash-screen">
            <div className="splash-glow" aria-hidden="true"></div>
            <div className="splash-grid" aria-hidden="true"></div>

            <div className="splash-content">
                <div className="splash-ring" aria-hidden="true"></div>
                <div className="splash-ring" aria-hidden="true"></div>
                <div className="splash-ring" aria-hidden="true"></div>

                <div className="splash-logo-tile">
                    <svg viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="PalNovaa">
                        <g transform="translate(79.2 89.6) scale(5.2)" fill="none" stroke="#1A0D04" strokeWidth="5" strokeLinecap="round">
                            <path d="M14 58V6h19a20 20 0 0 1 0 40H14" strokeLinejoin="round" />
                            <path d="M23 15.5h10a10.5 10.5 0 0 1 0 21H23" />
                            <circle cx="33" cy="26" r="2.8" fill="#1A0D04" stroke="none" />
                        </g>
                    </svg>
                </div>
            </div>

            <div className="splash-footer">
                <div className="splash-progress">
                    <div className="splash-progress-bar"></div>
                </div>

                {/* إشعار الحقوق أسفل شريط التحميل — لاتينيّ كلّه،
                    فاتّجاهه ‎ltr‎ ويرتّبه المتصفّح طبيعياً */}
                <p className="splash-rights">
                    <span className="splash-rights-mark">© {RIGHTS_YEAR}</span>
                    <span className="splash-rights-brand">PalNovaa</span>
                    <span className="splash-rights-text">All rights reserved</span>
                </p>
            </div>
        </div>
    );
};

export default SplashLoading;
