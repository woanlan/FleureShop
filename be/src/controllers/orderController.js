/**
 * ============================================================================
 * FILE: src/controllers/orderController.js
 * VAI TRÒ TRONG KIẾN TRÚC MVC: Tầng Điều khiển Nghiệp vụ (`Controller`).
 * Xử lý luồng Đặt hàng & Tra cứu đơn hàng: Kiểm tra hợp lệ thông tin người nhận,
 * truy vấn lại giá gốc sản phẩm từ MongoDB (chống gian lận sửa giá ở Client),
 * tính toán mã giảm giá / phí giao hàng trên Server rồi lưu vào bảng `orders`.
 * ============================================================================
 */

import mongoose from 'mongoose';
import { OrderModel } from '../models/Order.js';
import { ProductModel } from '../models/Product.js';
import { calculateOrderTotals, createOrderCode } from '../utils/orderPricing.js';
import { toSlug } from '../utils/slugify.js';

const VALID_ORDER_STATUSES = [
  'Đã tiếp nhận',
  'Đang chuẩn bị hoa',
  'Đang giao hỏa tốc',
  'Hoàn thành',
  'Đã hủy',
];

/**
 * [LAB 5+6 - QUAN LY DON HANG CUA TOI]
 * API: GET /api/orders/my (cần JWT)
 * Chỉ trả về danh sách đơn hàng thuộc về chính tài khoản đang đăng nhập (`req.user.userId`).
 */
export async function getMyOrders(req, res, next) {
  try {
    const orders = await OrderModel.find({ userId: req.user.userId })
      .sort({ createdAt: -1 })
      .lean();
    res.json(orders);
  } catch (err) {
    next(err);
  }
}

/**
 * [LAB 5+6 - QUAN LY DON HANG CUA TOI]
 * API: PATCH /api/orders/:id/cancel (cần JWT)
 * Cho phép chủ đơn tự hủy đơn hàng của mình khi trạng thái vẫn là "Đã tiếp nhận".
 */
export async function cancelMyOrder(req, res, next) {
  try {
    const rawKey = String(req.params.id ?? '').trim();
    if (!rawKey) {
      res.status(400).json({ message: 'Thiếu mã đơn hàng cần hủy.' });
      return;
    }

    const lookupOr = [{ orderCode: rawKey.toUpperCase() }, { slug: rawKey.toLowerCase() }];
    if (mongoose.isValidObjectId(rawKey)) {
      lookupOr.unshift({ _id: rawKey });
    }

    const order = await OrderModel.findOne({ $or: lookupOr });
    if (!order) {
      res.status(404).json({ message: 'Không tìm thấy đơn hàng.' });
      return;
    }

    const isOwner = order.userId && String(order.userId) === String(req.user.userId);
    if (req.user.role !== 'admin' && !isOwner) {
      res.status(403).json({ message: 'Bạn không có quyền hủy đơn hàng của người khác.' });
      return;
    }

    if (order.status !== 'Đã tiếp nhận') {
      res.status(400).json({
        message: 'Chỉ có thể hủy đơn khi ở trạng thái "Đã tiếp nhận".',
      });
      return;
    }

    order.status = 'Đã hủy';
    await order.save();
    res.json(order.toObject());
  } catch (err) {
    next(err);
  }
}

/**
 * API: PATCH /api/orders/:id/status (chỉ Admin)
 * Cập nhật trạng thái xử lý đơn hàng.
 */
export async function updateOrderStatus(req, res, next) {
  try {
    const rawKey = String(req.params.id ?? '').trim();
    const nextStatus = String(req.body?.status ?? '').trim();

    if (!VALID_ORDER_STATUSES.includes(nextStatus)) {
      res.status(400).json({ message: 'Trạng thái đơn hàng không hợp lệ.' });
      return;
    }

    const lookupOr = [{ orderCode: rawKey.toUpperCase() }, { slug: rawKey.toLowerCase() }];
    if (mongoose.isValidObjectId(rawKey)) {
      lookupOr.unshift({ _id: rawKey });
    }

    const order = await OrderModel.findOneAndUpdate(
      { $or: lookupOr },
      { $set: { status: nextStatus } },
      { new: true }
    ).lean();

    if (!order) {
      res.status(404).json({ message: 'Không tìm thấy đơn hàng.' });
      return;
    }

    res.json(order);
  } catch (err) {
    next(err);
  }
}

/**
 * API: GET /api/orders (chỉ Admin)
 * Lấy danh sách 20 đơn đặt hoa mới nhất từ MongoDB phục vụ quản trị viên đối soát.
 */
export async function getOrders(_req, res, next) {
  try {
    const orders = await OrderModel.find({}).sort({ createdAt: -1 }).limit(20).lean();
    res.json(orders);
  } catch (err) {
    next(err);
  }
}

/**
 * [LAB 5+6 - TAO DON HANG]
 * API: POST /api/orders
 * Tiếp nhận yêu cầu đặt hoa từ Checkout/Ngăn kéo, tự động gắn `userId` & `userEmail` nếu đã đăng nhập,
 * xác thực lại giá chuẩn từ MongoDB và lưu hóa đơn vào collection `orders`.
 */
export async function createOrder(req, res, next) {
  try {
    // Bước 1: Đọc danh sách sản phẩm đặt mua và làm sạch chuỗi thông tin người nhận từ req.body
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const rawCustomer = req.body?.customer ?? {};
    const fullName = String(rawCustomer.fullName ?? '').trim();
    const phone = String(rawCustomer.phone ?? '').trim();
    const address = String(rawCustomer.address ?? '').trim();
    const note = String(rawCustomer.note ?? '').trim();

    // Bước 2: Kiểm tra bắt buộc phải có đủ Họ tên, Số điện thoại và Địa chỉ giao hoa
    if (!fullName || !phone || !address) {
      res.status(400).json({
        message: 'Vui lòng nhập đầy đủ họ tên, số điện thoại và địa chỉ giao hoa.',
      });
      return;
    }

    // Không cho phép tạo đơn nếu mảng giỏ hàng gửi lên bị rỗng
    if (rawItems.length === 0) {
      res.status(400).json({ message: 'Giỏ hàng trống, không thể tạo đơn hàng.' });
      return;
    }

    // Bước 3: Kiểm tra tính hợp lệ của từng productId & số lượng, đồng thời cộng dồn nếu trùng mã sản phẩm
    const normalizedQuantities = new Map();
    for (const entry of rawItems) {
      const productId = Number(entry?.productId);
      const qty = Math.floor(Number(entry?.quantity));
      if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(qty) || qty <= 0) {
        res.status(400).json({ message: 'Dữ liệu sản phẩm trong đơn hàng không hợp lệ.' });
        return;
      }
      normalizedQuantities.set(productId, (normalizedQuantities.get(productId) ?? 0) + qty);
    }

    // Bước 4: BẢO MẬT GIÁ TIỀN — Truy vấn lại thông tin & đơn giá thật từ bảng Products trong MongoDB
    // Tuyệt đối KHÔNG tin tưởng đơn giá hay tổng tiền do phía trình duyệt (Client) gửi lên!
    const requestedIds = [...normalizedQuantities.keys()];
    const dbProducts = await ProductModel.find({ id: { $in: requestedIds } }).lean();
    const productById = new Map(dbProducts.map((p) => [p.id, p]));

    // Nếu số sản phẩm tìm thấy trong DB ít hơn số mã khách gửi -> có mã sản phẩm ảo hoặc đã ngừng bán
    if (productById.size !== requestedIds.length) {
      res.status(400).json({ message: 'Có sản phẩm không còn tồn tại trong cơ sở dữ liệu.' });
      return;
    }

    // Bước 5: Tính tổng tiền hàng tạm tính (subtotal) bằng giá chuẩn `p.priceValue` từ MongoDB
    let subtotal = 0;
    const verifiedItems = requestedIds.map((productId) => {
      const p = productById.get(productId);
      const quantity = normalizedQuantities.get(productId);
      subtotal += p.priceValue * quantity;
      return {
        productId: p.id,
        name: p.name,
        price: p.price,
        priceValue: p.priceValue,
        image: p.image,
        quantity,
      };
    });

    // Bước 6: Áp dụng mã giảm giá (voucher), tính phí vận chuyển và tổng thanh toán qua hàm tiện ích
    const totals = calculateOrderTotals(subtotal, req.body?.voucherCode);

    // Bước 7: [LAB 5+6 - TAO DON HANG] Sinh mã vận đơn duy nhất (VD: FL-123456), gắn chủ đơn (nếu đã login) và lưu vào MongoDB
    const orderCode = createOrderCode();
    const created = await OrderModel.create({
      orderCode,
      slug: toSlug(orderCode),
      userId: req.user?.userId ?? null,
      userEmail: req.user?.email ?? '',
      customer: { fullName, phone, address, note },
      items: verifiedItems,
      ...totals,
    });

    // Trả mã HTTP 201 (Created) kèm toàn bộ thông tin hóa đơn vừa lưu để Frontend hiển thị màn hình Đặt hàng thành công
    res.status(201).json(created.toObject());
  } catch (err) {
    next(err);
  }
}
