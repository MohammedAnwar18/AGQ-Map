const express = require('express');
const router = express.Router();
const { authenticateToken, optionalAuth, isAdmin } = require('../middleware/auth');
const shopController = require('../controllers/shopController');
const upload = require('../middleware/upload');

// ============================================================
// المسارات التي تتطلب مصادقة إلزامية (كتابة / حساسة)
// ============================================================

// متابعة / إلغاء متابعة محل
router.post('/:id/follow', authenticateToken, shopController.followShop);
router.delete('/:id/follow', authenticateToken, shopController.unfollowShop);

// المحلات المتابَعة (خاصة بالمستخدم)
router.get('/following', authenticateToken, shopController.getFollowedShops);

// مرافق الجامعات المتابَعة (خاصة بالمستخدم)
router.get('/following/facilities', authenticateToken, shopController.getFollowedUniversitiesFacilities);

// المحلات المُدارة (خاصة بالمستخدم)
router.get('/managed/mine', authenticateToken, shopController.getManagedShops);

// إنشاء محل جديد
router.post('/', authenticateToken, shopController.createShop);

/* استيراد دفعة من ‎GeoJSON‎ — الصور بأسماء حقول تحمل ترتيبها،
   فنحتاج ‎any()‎ لا ‎fields()‎. والفحص «أدمن» داخل المتحكّم */
router.post('/bulk', authenticateToken, upload.any(), shopController.bulkCreateShops);

// تعديل / حذف المحل
router.put('/:id', authenticateToken, shopController.updateShopProfile);
router.delete('/:id', authenticateToken, isAdmin, shopController.deleteShop);
router.put('/:id/images', authenticateToken, upload.fields([{ name: 'profile_picture', maxCount: 1 }, { name: 'cover_picture', maxCount: 1 }]), shopController.updateShopImages);

// المنشورات (إنشاء / حذف)
router.post('/:id/posts', authenticateToken, upload.array('images', 5), shopController.createShopPost);
router.delete('/:id/posts/:postId', authenticateToken, shopController.deleteShopPost);

// المنتجات
router.post('/:id/products', authenticateToken, upload.fields([{ name: 'images', maxCount: 5 }, { name: 'table_image', maxCount: 1 }]), shopController.addProduct);
router.put('/:id/products/:productId', authenticateToken, upload.fields([{ name: 'images', maxCount: 5 }, { name: 'table_image', maxCount: 1 }]), shopController.updateProduct);
router.delete('/:id/products/:productId', authenticateToken, shopController.deleteProduct);

// أقسام المنتجات
router.post('/:id/product-categories', authenticateToken, upload.single('image'), shopController.addProductCategory);
router.put('/:id/product-categories/:categoryId', authenticateToken, upload.single('image'), shopController.updateProductCategory);
router.delete('/:id/product-categories/:categoryId', authenticateToken, shopController.deleteProductCategory);

// إدارة الملكية
// الباركود — للمالك أو الأدمن فقط (assertShopAccess داخل المتحكّم)
router.get('/:id/barcodes', authenticateToken, shopController.getShopBarcodes);
router.get('/:id/barcodes/:code', authenticateToken, shopController.lookupShopBarcode);
router.post('/:id/barcodes', authenticateToken, shopController.saveShopBarcode);
router.delete('/:id/barcodes/:code', authenticateToken, shopController.deleteShopBarcode);

// الفواتير — للمالك أو الأدمن فقط (assertShopAccess داخل المتحكّم)
router.get('/:id/invoices', authenticateToken, shopController.getShopInvoices);
router.post('/:id/invoices', authenticateToken, shopController.createShopInvoice);
router.put('/:id/invoices/:invoiceId', authenticateToken, shopController.updateShopInvoice);
router.delete('/:id/invoices/:invoiceId', authenticateToken, shopController.deleteShopInvoice);

router.post('/:id/assign-owner', authenticateToken, shopController.assignShopOwner);
router.delete('/:id/owner', authenticateToken, shopController.removeShopOwner);
router.post('/:id/notify', authenticateToken, shopController.sendNotificationToFollowers);


// التفاعلات (إعجاب / تعليق)
router.post('/posts/:postId/like', authenticateToken, shopController.togglePostLike);
router.post('/posts/:postId/comments', authenticateToken, shopController.addPostComment);

// المرافق الجامعية (إضافة)
router.post('/:id/facilities', authenticateToken, shopController.addUniversityFacility);
router.post('/facilities/:facilityId/posts', authenticateToken, upload.array('images', 5), shopController.addFacilityPost);
router.post('/facilities/:facilityId/specialties', authenticateToken, shopController.addCollegeSpecialty);
// المرافق الجامعية (حذف وتعديل - للأدمن والمسؤول)
router.delete('/facilities/:facilityId', authenticateToken, shopController.deleteUniversityFacility);
router.put('/facilities/:facilityId', authenticateToken, upload.fields([{ name: 'icon_file', maxCount: 1 }, { name: 'cover_file', maxCount: 1 }]), shopController.updateUniversityFacility);

// عناصر البلدية (إضافة / حذف)
router.post('/:id/municipality-items', authenticateToken, upload.single('image'), shopController.addMunicipalityItem);
router.delete('/municipality-items/:itemId', authenticateToken, shopController.deleteMunicipalityItem);

// البانوراما (إضافة / حذف / ترتيب / نقاط - للأدمن فقط)
router.post('/:id/panoramas', authenticateToken, isAdmin, upload.fields([{ name: 'thumbnail_file', maxCount: 1 }, { name: 'equirect_file', maxCount: 1 }]), shopController.addShopPanorama);
router.delete('/panoramas/:panoramaId', authenticateToken, isAdmin, shopController.deleteShopPanorama);
router.put('/panoramas/reorder', authenticateToken, isAdmin, shopController.reorderShopPanoramas);
router.post('/panoramas/:panoramaId/hotspots', authenticateToken, isAdmin, upload.single('image'), shopController.addPanoramaHotspot);
router.put('/hotspots/:hotspotId', authenticateToken, isAdmin, upload.single('image'), shopController.updatePanoramaHotspot);
router.delete('/hotspots/:hotspotId', authenticateToken, isAdmin, shopController.deletePanoramaHotspot);


// ============================================================
// المسارات العامة (قراءة فقط - auth اختياري)
// ============================================================

// البحث الذكي (محلات + منتجات + فلترة سعر)
router.get('/smart-search', optionalAuth, shopController.smartSearch);

// البحث عن محلات (عام)
router.get('/search', optionalAuth, shopController.searchShops);

// عرض جميع المحلات والمرافق للخريطة (عام)
router.get('/map/all', optionalAuth, shopController.getAllShopsMap);

/* أماكنُ الخريطة كـGeoJSON — يستهلكها محرّكُ بالنوفا والتطبيقاتُ المولَّدة.
   قبل ‎/:id‎ لئلّا تُقرأ «geojson» معرّفاً. */
router.get('/geojson', shopController.getPlacesGeoJSON);
router.get('/vocab', shopController.getPlacesVocab);

/* أقرب المحلّات إلى موضع الصورة — لاختيار وسم المشاركة.
   قبل ‎/:id‎ لئلّا تُقرأ «nearby» معرّفاً */
router.get('/nearby', authenticateToken, shopController.getNearbyShops);

/* المشاركات: القراءة عامّة والمتحكّم يحجب المعلّق عن غير صاحبه،
   والقرار يطلب حساباً */
router.get('/:id/shares', optionalAuth, shopController.getShopShares);
router.patch('/:id/shares/:tagId', authenticateToken, shopController.decideShare);

// ملف المحل (عام)
router.get('/:id', optionalAuth, shopController.getShopProfile);


// المرافق الجامعية (عرض - عام)
router.get('/:id/product-categories', optionalAuth, shopController.getProductCategories);
router.get('/:id/facilities', optionalAuth, shopController.getUniversityFacilities);
router.get('/facilities/:facilityId', optionalAuth, shopController.getFacilityProfile);

// التعليقات (عرض - عام)
router.get('/posts/:postId/comments', optionalAuth, shopController.getPostComments);

// عناصر البلدية (عرض - عام)
router.get('/:id/municipality-items', optionalAuth, shopController.getMunicipalityItems);

// البانوراما (عرض)
router.get('/:id/panoramas', optionalAuth, shopController.getShopPanoramas);


module.exports = router;


