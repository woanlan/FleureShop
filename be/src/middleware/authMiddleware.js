/**
 * ============================================================================
 * FILE: src/middleware/authMiddleware.js
 * VAI TRÒ: Middleware xác thực JWT và kiểm tra quyền Quản trị (RBAC).
 * // [LAB 5+6 - LOGIN] & // [LAB 7+8 - CRUD SAN PHAM]
 * ============================================================================
 */

import { verifyJwt } from '../utils/authToken.js';

function extractBearerToken(req) {
  const authHeader = req.headers?.authorization;
  if (typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/**
 * [LAB 5+6 - LOGIN] Gắn `req.user` nếu trình duyệt gửi kèm Bearer Token hợp lệ,
 * nhưng vẫn cho đi tiếp nếu là khách đặt hàng vãng lai (`req.user = null`).
 */
export function attachOptionalAuth(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    req.user = null;
    next();
    return;
  }

  const decoded = verifyJwt(token);
  req.user = decoded && decoded.userId ? decoded : null;
  next();
}

/**
 * [LAB 5+6 - LOGIN] Bắt buộc người dùng đã đăng nhập với JWT hợp lệ (HTTP 401 nếu thiếu/hết hạn).
 */
export function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ message: 'Vui lòng đăng nhập để sử dụng tính năng này.' });
    return;
  }

  const decoded = verifyJwt(token);
  if (!decoded || !decoded.userId) {
    res.status(401).json({ message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
    return;
  }

  req.user = decoded;
  next();
}

/**
 * [LAB 7+8 - CRUD SAN PHAM] Chặn tài khoản thường (`customer`), chỉ cho phép `role === 'admin'`.
 */
export function requireAdmin(req, res, next) {
  if (!req.user) {
    res.status(401).json({ message: 'Vui lòng đăng nhập tài khoản quản trị.' });
    return;
  }

  if (req.user.role !== 'admin') {
    res.status(403).json({
      message: 'Chỉ tài khoản quản trị (Admin) mới có quyền thực hiện thao tác này.',
    });
    return;
  }

  next();
}
