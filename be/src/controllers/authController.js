/**
 * ============================================================================
 * FILE: src/controllers/authController.js
 * VAI TRÒ TRONG KIẾN TRÚC MVC: Tầng Điều khiển Xác thực (`Controller`).
 * // [LAB 5+6 - LOGIN]
 * Xử lý Đăng ký (`POST /api/auth/register`), Đăng nhập (`POST /api/auth/login`)
 * và lấy thông tin tài khoản hiện tại (`GET /api/auth/me`).
 * ============================================================================
 */

import { UserModel } from '../models/User.js';
import { hashPassword, sanitizeUser, signJwt, verifyPassword } from '../utils/authToken.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function buildTokenForUser(userDoc) {
  return signJwt({
    userId: String(userDoc._id),
    email: userDoc.email,
    role: userDoc.role,
    fullName: userDoc.fullName,
  });
}

/**
 * [LAB 5+6 - LOGIN]
 * API: POST /api/auth/register
 * Tạo tài khoản khách hàng mới trong MongoDB (`role: 'customer'`) và trả về JWT Token.
 */
export async function register(req, res, next) {
  try {
    const fullName = String(req.body?.fullName ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const phone = String(req.body?.phone ?? '').trim();
    const address = String(req.body?.address ?? '').trim();

    if (fullName.length < 2) {
      res.status(400).json({ message: 'Họ tên phải có ít nhất 2 ký tự.' });
      return;
    }

    if (!EMAIL_REGEX.test(email)) {
      res.status(400).json({ message: 'Vui lòng nhập địa chỉ email hợp lệ.' });
      return;
    }

    if (password.length < 6) {
      res.status(400).json({ message: 'Mật khẩu phải có tối thiểu 6 ký tự.' });
      return;
    }

    const existing = await UserModel.findOne({ email }).lean();
    if (existing) {
      res.status(409).json({ message: 'Email này đã được đăng ký tài khoản tại FLEURÉ.' });
      return;
    }

    const created = await UserModel.create({
      fullName,
      email,
      phone,
      address,
      passwordHash: hashPassword(password),
      role: 'customer',
    });

    const token = buildTokenForUser(created);
    res.status(201).json({
      token,
      user: sanitizeUser(created),
    });
  } catch (err) {
    if (err?.code === 11000) {
      res.status(409).json({ message: 'Email này đã được đăng ký tài khoản tại FLEURÉ.' });
      return;
    }
    next(err);
  }
}

/**
 * [LAB 5+6 - LOGIN]
 * API: POST /api/auth/login
 * Kiểm tra email + mật khẩu trên MongoDB, cấp JWT Token (hiệu lực 7 ngày) và trả hồ sơ User.
 */
export async function login(req, res, next) {
  try {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');

    if (!EMAIL_REGEX.test(email) || !password) {
      res.status(400).json({ message: 'Vui lòng nhập đầy đủ email và mật khẩu.' });
      return;
    }

    const user = await UserModel.findOne({ email }).select('+passwordHash');
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ message: 'Email hoặc mật khẩu không chính xác.' });
      return;
    }

    const token = buildTokenForUser(user);
    res.json({
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * [LAB 5+6 - LOGIN]
 * API: GET /api/auth/me
 * Trả về thông tin tài khoản hiện tại đang đăng nhập dựa vào JWT Bearer Token.
 */
export async function getMe(req, res, next) {
  try {
    const user = await UserModel.findById(req.user.userId).lean();
    if (!user) {
      res.status(401).json({ message: 'Không tìm thấy tài khoản tương ứng với phiên đăng nhập.' });
      return;
    }

    res.json({ user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
}
