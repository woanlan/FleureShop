/**
 * ============================================================================
 * FILE: api/index.js
 * VAI TRÒ: Điểm vào Serverless Function cho Vercel (`woanlan/FleureShop` -> `be/`).
 * // [LAB 7+8 - UPDATE GO LIVE]
 * Đảm bảo CORS (bao gồm PUT/PATCH/DELETE & Authorization) chạy trước bước kết nối MongoDB Atlas,
 * tái sử dụng kết nối Mongoose giữa các lần gọi ấm và tự seed dữ liệu + tài khoản mẫu nếu cần.
 * ============================================================================
 */

import cors from 'cors';
import express from 'express';
import { createApp } from '../src/app.js';
import { connectDb } from '../src/config/db.js';
import { ensureSeeded } from '../src/seed.js';

let readyPromise = null;

/**
 * Khởi tạo kết nối MongoDB Atlas và kiểm tra dữ liệu mẫu một lần cho mỗi instance ấm;
 * nếu lỗi thì xóa cache Promise để request kế tiếp có thể thử kết nối lại ngay.
 */
function ensureReady() {
  if (!readyPromise) {
    readyPromise = (async () => {
      await connectDb();
      await ensureSeeded();
    })().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

const vercelApp = express();

const corsOptions = {
  origin: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
};

// Bật CORS đầu tiên trên mọi phản hồi (bao gồm cả OPTIONS và lỗi 503 DB)
vercelApp.use(cors(corsOptions));
vercelApp.options('*', cors(corsOptions));

// Đảm bảo kết nối MongoDB Atlas sẵn sàng trước khi đi vào Express Router của ứng dụng
vercelApp.use(async (req, res, next) => {
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }

  try {
    await ensureReady();
    next();
  } catch (err) {
    console.error('MongoDB Atlas connection failed on Vercel:', err);
    res.status(503).json({
      ok: false,
      message:
        'Không thể kết nối cơ sở dữ liệu MongoDB Atlas. Vui lòng kiểm tra biến môi trường MONGODB_URI và bật quyền Network Access 0.0.0.0/0 trên MongoDB Atlas.',
    });
  }
});

vercelApp.use(createApp());

export default function handler(req, res) {
  return vercelApp(req, res);
}
