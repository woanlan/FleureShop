/**
 * ============================================================================
 * FILE: src/models/User.js
 * VAI TRÒ TRONG KIẾN TRÚC MVC: Tầng Mô hình Dữ liệu (`Model`).
 * // [LAB 5+6 - LOGIN]
 * Định nghĩa cấu trúc bảng Tài khoản người dùng (collection `users`) trong MongoDB
 * phục vụ Đăng ký, Đăng nhập JWT và phân quyền Khách hàng (`customer`) / Quản trị (`admin`).
 * ============================================================================
 */

import mongoose from 'mongoose';

// [LAB 5+6 - LOGIN] Schema User lưu mật khẩu dạng hash an toàn (`select: false` để không bao giờ lộ ra API)
const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    phone: { type: String, default: '', trim: true },
    address: { type: String, default: '', trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: {
      type: String,
      enum: ['customer', 'admin'],
      default: 'customer',
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

export const UserModel = mongoose.model('User', userSchema);
