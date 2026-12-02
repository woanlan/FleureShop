/**
 * ============================================================================
 * FILE: src/routes/shopRoutes.js
 * VAI TRÒ TRONG KIẾN TRÚC MVC: Tầng Định tuyến API (`Route`).
 * Làm bản đồ ánh xạ từng đường dẫn URL + phương thức HTTP (GET / POST) sang đúng hàm
 * xử lý nghiệp vụ tương ứng ở tầng `Controller`. Được gắn vào tiền tố `/api` ở `app.js`.
 * ============================================================================
 */

import { Router } from 'express';
import { getMe, login, register } from '../controllers/authController.js';
import { getBanners } from '../controllers/bannerController.js';
import { getCategories, getCategoryDetail } from '../controllers/categoryController.js';
import { getExperienceDetail, getExperiences } from '../controllers/experienceController.js';
import { getHealth, getHomeData } from '../controllers/homeController.js';
import {
  cancelMyOrder,
  createOrder,
  getMyOrders,
  getOrders,
  updateOrderStatus,
} from '../controllers/orderController.js';
import { getPostDetail, getPosts } from '../controllers/postController.js';
import {
  createProduct,
  deleteProduct,
  getProductDetail,
  getProducts,
  updateProduct,
} from '../controllers/productController.js';
import {
  attachOptionalAuth,
  requireAdmin,
  requireAuth,
} from '../middleware/authMiddleware.js';

// Khởi tạo bộ định tuyến Express Router cho toàn bộ phân hệ cửa hàng hoa FLEURÉ
export const shopRouter = Router();

// --- [LAB 5+6 - LOGIN] Nhóm API Xác thực tài khoản & JWT ---
shopRouter.post('/auth/register', register);
shopRouter.post('/auth/login', login);
shopRouter.get('/auth/me', requireAuth, getMe);

// --- Nhóm API Kiểm tra hệ thống & Trang chủ tổng hợp ---
shopRouter.get('/health', getHealth); // Kiểm tra tình trạng kết nối MongoDB và số lượng bản ghi các bảng
shopRouter.get('/home', getHomeData); // Trả về trọn gói 6 khối dữ liệu cho Trang chủ chỉ trong 1 lần gọi

// --- Nhóm API Danh mục hoa (Categories) ---
shopRouter.get('/categories', getCategories); // Lấy toàn bộ danh mục hoa sắp xếp theo thứ tự hiển thị
shopRouter.get('/categories/:slugOrId', getCategoryDetail); // Xem chi tiết 1 danh mục theo slug SEO hoặc id số

// --- Nhóm API Banner trình chiếu đầu trang (Hero Banners) ---
shopRouter.get('/banners', getBanners); // Lấy danh sách banner đang bật (isActive: true)

// --- [LAB 7+8 - CRUD SAN PHAM] Nhóm API Sản phẩm hoa tươi (Products) ---
shopRouter.get('/products', getProducts); // Lọc theo danh mục, tìm kiếm từ khóa, sắp xếp giá & giới hạn số lượng
shopRouter.get('/products/:slugOrId', getProductDetail); // Lấy chi tiết 1 bó hoa theo đường dẫn slug hoặc id
shopRouter.post('/products', requireAuth, requireAdmin, createProduct); // Thêm sản phẩm mới (chỉ Admin)
shopRouter.put('/products/:slugOrId', requireAuth, requireAdmin, updateProduct); // Cập nhật sản phẩm (chỉ Admin)
shopRouter.delete('/products/:slugOrId', requireAuth, requireAdmin, deleteProduct); // Xóa sản phẩm (chỉ Admin)

// --- Nhóm API Bài viết cẩm nang & Blog hoa (Posts) ---
shopRouter.get('/posts', getPosts); // Lấy danh sách bài viết mới nhất (hỗ trợ lọc theo chủ đề)
shopRouter.get('/posts/:slugOrId', getPostDetail); // Đọc nội dung chi tiết 1 bài viết theo slug hoặc id

// --- Nhóm API Video trải nghiệm & Workshop cắm hoa (Experiences) ---
shopRouter.get('/experiences', getExperiences); // Lấy danh sách video hướng dẫn bó hoa / chăm hoa
shopRouter.get('/experiences/:slugOrId', getExperienceDetail); // Xem chi tiết 1 video trải nghiệm theo slug hoặc id

// --- [LAB 5+6 - TAO DON HANG] & [LAB 5+6 - QUAN LY DON HANG CUA TOI] Nhóm API Đơn đặt hoa ---
shopRouter.get('/orders/my', requireAuth, getMyOrders); // Đơn hàng riêng của tài khoản đang đăng nhập
shopRouter.patch('/orders/:id/cancel', requireAuth, cancelMyOrder); // Khách tự hủy đơn khi đang "Đã tiếp nhận"
shopRouter.patch('/orders/:id/status', requireAuth, requireAdmin, updateOrderStatus); // Admin cập nhật trạng thái đơn
shopRouter.get('/orders', requireAuth, requireAdmin, getOrders); // Chỉ Admin được xem danh sách tổng hợp 20 đơn gần nhất
shopRouter.post('/orders', attachOptionalAuth, createOrder); // Tạo đơn đặt hoa mới (gắn userId nếu đã đăng nhập)
