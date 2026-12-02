/**
 * ============================================================================
 * FILE: src/utils/authToken.js
 * VAI TRÒ: Hàm tiện ích băm mật khẩu (scrypt) và ký/xác thực JWT (HS256)
 * sử dụng `node:crypto` thuần chuẩn Node.js (không cần cài thêm thư viện ngoài).
 * // [LAB 5+6 - LOGIN]
 * ============================================================================
 */

import crypto from 'node:crypto';

const DEFAULT_DEV_JWT_SECRET = 'fleure-boutique-jwt-dev-secret-2026';

function getJwtSecret() {
  return process.env.JWT_SECRET || DEFAULT_DEV_JWT_SECRET;
}

/**
 * [LAB 5+6 - LOGIN] Băm mật khẩu bằng scrypt + salt ngẫu nhiên 16 byte (`scrypt$<salt>$<hash>`).
 */
export function hashPassword(plainPassword) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plainPassword), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/**
 * [LAB 5+6 - LOGIN] So sánh mật khẩu nhập vào với chuỗi `passwordHash` theo chuẩn an toàn timing-safe.
 */
export function verifyPassword(plainPassword, storedHash) {
  if (typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;

  const [, salt, originalHex] = parts;
  if (!salt || !originalHex) return false;

  const expectedBuf = Buffer.from(originalHex, 'hex');
  const candidateBuf = crypto.scryptSync(String(plainPassword), salt, 64);
  if (expectedBuf.length !== candidateBuf.length) return false;

  return crypto.timingSafeEqual(expectedBuf, candidateBuf);
}

/**
 * [LAB 5+6 - LOGIN] Ký JWT chuẩn 3 phần (`header.payload.signature`) với thuật toán HMAC-SHA256.
 */
export function signJwt(payload, expiresInSeconds = 7 * 24 * 60 * 60) {
  const nowSec = Math.floor(Date.now() / 1000);
  const fullPayload = {
    ...payload,
    iat: nowSec,
    exp: nowSec + expiresInSeconds,
  };

  const encodedHeader = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString(
    'base64url'
  );
  const encodedPayload = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const unsigned = `${encodedHeader}.${encodedPayload}`;
  const signature = crypto
    .createHmac('sha256', getJwtSecret())
    .update(unsigned)
    .digest('base64url');

  return `${unsigned}.${signature}`;
}

/**
 * [LAB 5+6 - LOGIN] Kiểm tra chữ ký và hạn sử dụng `exp` của JWT; trả về `null` nếu không hợp lệ.
 */
export function verifyJwt(token) {
  if (typeof token !== 'string') return null;
  const segments = token.trim().split('.');
  if (segments.length !== 3) return null;

  const [encodedHeader, encodedPayload, encodedSignature] = segments;
  if (!encodedHeader || !encodedPayload || !encodedSignature) return null;

  try {
    const unsigned = `${encodedHeader}.${encodedPayload}`;
    const expectedSig = crypto
      .createHmac('sha256', getJwtSecret())
      .update(unsigned)
      .digest('base64url');

    const sigBuf = Buffer.from(encodedSignature);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

/**
 * [LAB 5+6 - LOGIN] Chuẩn hóa thông tin User an toàn trước khi trả JSON về Frontend (ẩn `passwordHash`).
 */
export function sanitizeUser(doc) {
  if (!doc) return null;
  return {
    id: String(doc._id),
    fullName: doc.fullName,
    email: doc.email,
    phone: doc.phone || '',
    address: doc.address || '',
    role: doc.role === 'admin' ? 'admin' : 'customer',
    createdAt: doc.createdAt ?? undefined,
  };
}
