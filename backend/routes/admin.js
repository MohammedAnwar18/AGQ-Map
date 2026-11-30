const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middleware/auth');
const { isAdmin } = require('../middleware/adminAuth');
const {
    getDashboardStats,
    getAllUsers,
    getUserDetails,
    deleteUser,
    toggleUserStatus,
    getAllPosts,
    deletePost,
    createAdminPost,
    getAllShops,
    deleteShop,
    toggleShopStatus,
    toggleShopLock,
    setShopCoverVideo,
    sendAdminNotification,
    getOrganizationItems,
    updateOrganizationItem,
    getAllEventPhotos,
    deleteEventPhoto
} = require('../controllers/adminController');

const upload = require('../middleware/upload');


// جميع الـ routes محمية بـ authenticateToken و isAdmin
router.use(authenticateToken);
router.use(isAdmin);

/* حالةُ بِركة الاتّصالات — للتحقّق من أثر التحويل إلى مُجمِّع Supabase.
   لا يكشف كلمةَ مرورٍ ولا سلسلةَ اتّصال، فقط المضيفَ والمنفذَ والعدّادات. */
router.get('/db-pool', (_req, res) => {
    const pool = require('../config/database');
    const info = typeof pool.poolInfo === 'function' ? pool.poolInfo() : null;
    if (!info) return res.status(500).json({ ok: false, reason: 'poolInfo غير متاح' });
    return res.json({
        ok: true,
        ...info,
        hint: info.pooled
            ? 'متّصلٌ عبر المُجمِّع ✓'
            : 'اتّصالٌ مباشر — حوّلْ DATABASE_URL إلى مُجمِّع Supabase (منفذ 6543).',
    });
});

// Dashboard Stats
router.get('/stats', getDashboardStats);

// User Management
router.get('/users', getAllUsers);
router.get('/users/:userId', getUserDetails);
router.delete('/users/:userId', deleteUser);
router.patch('/users/:userId/status', toggleUserStatus);

// Post Management
router.get('/posts', getAllPosts);
router.delete('/posts/:postId', deletePost);
router.post('/posts', upload.single('image'), createAdminPost);

// Shop Management
router.get('/shops', getAllShops);
router.delete('/shops/:shopId', deleteShop);
router.patch('/shops/:shopId/status', toggleShopStatus);
router.patch('/shops/:shopId/lock', toggleShopLock);
router.patch('/shops/:shopId/cover-video', setShopCoverVideo);

// Organization Management (Size, Zoom Controls)
router.get('/organization-items', getOrganizationItems);
router.put('/organization-items/:type/:id', updateOrganizationItem);

// Event Photo Gallery Management
router.get('/event-photos', getAllEventPhotos);
router.delete('/event-photos/:photoId', deleteEventPhoto);

// Admin Notifications
router.post('/notifications/send', sendAdminNotification);




module.exports = router;
