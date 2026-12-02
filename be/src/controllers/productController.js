/**
 * ============================================================================
 * FILE: src/controllers/productController.js
 * VAI TRÒ TRONG KIẾN TRÚC MVC: Tầng Điều khiển Nghiệp vụ (`Controller`).
 * // [LAB 7+8 - CRUD SAN PHAM]
 * Đầy đủ nghiệp vụ CRUD (Create, Read, Update, Delete) trên collection `products`:
 * - Read: Lọc danh mục (`categorySlug`), Tìm kiếm (`?search=`), Sắp xếp (`?sort=`), Chi tiết (`:slugOrId`).
 * - Create / Update / Delete (bảo vệ bởi JWT + quyền Admin): Quản trị danh mục bó hoa FLEURÉ.
 * ============================================================================
 */

import { CategoryModel } from '../models/Category.js';
import { ProductModel } from '../models/Product.js';
import { findBySlugOrId } from '../utils/lookup.js';
import { toSlug } from '../utils/slugify.js';

function formatVnd(amount) {
  const safeNumber = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return `${safeNumber.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}đ`;
}

async function resolveCategoryDoc(payload) {
  const slugCandidate =
    typeof payload?.categorySlug === 'string' ? payload.categorySlug.trim().toLowerCase() : '';
  if (slugCandidate) {
    const bySlug = await CategoryModel.findOne({ slug: slugCandidate }).lean();
    if (bySlug) return bySlug;
  }

  const numId = Number(payload?.categoryId);
  if (Number.isInteger(numId) && numId > 0) {
    const byId = await CategoryModel.findOne({ id: numId }).lean();
    if (byId) return byId;
  }

  const nameCandidate = typeof payload?.category === 'string' ? payload.category.trim() : '';
  if (nameCandidate) {
    return CategoryModel.findOne({ name: nameCandidate }).lean();
  }

  return null;
}

async function buildUniqueProductSlug(name, excludeDocId = null, suffixId = Date.now()) {
  const base = toSlug(name) || `bo-hoa-${suffixId}`;
  const conflictFilter = excludeDocId
    ? { slug: base, _id: { $ne: excludeDocId } }
    : { slug: base };
  const exists = await ProductModel.findOne(conflictFilter).select('_id').lean();
  if (!exists) {
    return base;
  }
  return `${base}-${suffixId}`;
}

async function findProductDoc(rawSlugOrId) {
  const key = String(rawSlugOrId ?? '').trim();
  if (!key) return null;

  const bySlug = await ProductModel.findOne({ slug: key.toLowerCase() });
  if (bySlug) return bySlug;

  const numId = Number(key);
  if (Number.isInteger(numId) && numId > 0) {
    return ProductModel.findOne({ id: numId });
  }

  return null;
}

function normalizePricePricing(rawPriceValue, rawOldPriceValue, rawBadge) {
  const priceValue = Math.round(Number(rawPriceValue));
  if (!Number.isFinite(priceValue) || priceValue <= 0) {
    return { error: 'Giá bán phải là số dương hợp lệ (VNĐ).' };
  }

  const parsedOld = Number(rawOldPriceValue);
  const hasDiscount = Number.isFinite(parsedOld) && parsedOld > priceValue;
  const oldPriceValue = hasDiscount ? Math.round(parsedOld) : priceValue;
  const discount = hasDiscount
    ? Math.min(99, Math.round(((oldPriceValue - priceValue) / oldPriceValue) * 100))
    : 0;

  const cleanBadge = typeof rawBadge === 'string' ? rawBadge.trim() : '';
  const badge = cleanBadge || (discount > 0 ? `-${discount}%` : 'NEW');
  const badgeClass = discount > 0 ? 'badge-sale' : 'badge-new';

  return {
    priceValue,
    oldPriceValue,
    price: formatVnd(priceValue),
    oldPrice: hasDiscount ? formatVnd(oldPriceValue) : '',
    discount,
    badge,
    badgeClass,
  };
}

// Bảng ánh xạ từ khóa sắp xếp trên URL sang quy tắc sort tương ứng của MongoDB
// (1 = tăng dần, -1 = giảm dần; dùng `priceValue` kiểu số để so sánh giá chính xác tuyệt đối)
const SORT_MAP = {
  newest: { id: -1 }, // Mới nhất lên đầu
  bestseller: { sold: -1, id: -1 }, // Bán chạy nhất lên đầu
  promotion: { discount: -1, id: -1 }, // Ưu đãi giảm sâu nhất lên đầu
  'price-asc': { priceValue: 1, id: -1 }, // Giá thấp đến cao
  'price-desc': { priceValue: -1, id: -1 }, // Giá cao xuống thấp
};

/**
 * API: GET /api/products
 * Lọc danh sách hoa theo `categorySlug` (hoặc tên `category`), tìm kiếm theo `?search=`,
 * sắp xếp theo `?sort=` và giới hạn kết quả với `?limit=`.
 */
export async function getProducts(req, res, next) {
  try {
    const filter = {};

    // Đọc và chuẩn hóa các tham số lọc từ URL Query Parameters
    const categorySlug =
      typeof req.query.categorySlug === 'string' ? req.query.categorySlug.trim().toLowerCase() : '';
    const category =
      typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    // Bước 1: Lọc theo danh mục — ưu tiên khóa ngoại chuẩn SEO `categorySlug` (bỏ qua nếu chọn 'tat-ca')
    if (categorySlug && categorySlug !== 'tat-ca') {
      filter.categorySlug = categorySlug;
    } else if (category && category !== 'Tất cả') {
      filter.category = category;
    }

    // Bước 2: Tìm kiếm theo từ khóa `?search=` (hỗ trợ cả tiếng Việt có dấu lẫn chuỗi không dấu nhờ đối chiếu cả trường `slug`)
    if (search) {
      // Escape các ký tự đặc biệt của Regex (như +, *, ?, (, )...) để tránh lỗi cú pháp RegExp hoặc tấn công ReDoS
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // Cờ 'i' giúp tìm kiếm không phân biệt chữ hoa / chữ thường
      const regex = new RegExp(escaped, 'i');
      // Toán tử $or khớp từ khóa trên bất kỳ 1 trong 4 trường: tên hoa, danh mục, mô tả hoặc slug
      filter.$or = [
        { name: regex },
        { category: regex },
        { description: regex },
        { slug: regex },
      ];
    }

    // Bước 3: Chọn tiêu chí sắp xếp từ SORT_MAP (nếu truyền sai khóa thì mặc định quay về 'newest')
    const sortKey = typeof req.query.sort === 'string' ? req.query.sort.trim() : 'newest';
    const sortSpec = SORT_MAP[sortKey] ?? SORT_MAP.newest;

    // Bước 4: Khởi tạo câu truy vấn và áp dụng giới hạn số lượng `?limit=` nếu có
    const query = ProductModel.find(filter).sort(sortSpec);
    const limitNum = Number(req.query.limit);
    if (Number.isInteger(limitNum) && limitNum > 0) {
      query.limit(limitNum);
    }

    // Thực thi truy vấn với .lean() để trả về mảng JSON tốc độ cao
    const items = await query.lean();
    res.json(items);
  } catch (err) {
    next(err);
  }
}

/**
 * [LAB 7+8 - CRUD SAN PHAM]
 * API: GET /api/products/:slugOrId
 * Lấy chi tiết 1 mẫu hoa cụ thể dựa vào đường dẫn tĩnh SEO (`slug`) hoặc mã số (`id`).
 */
export async function getProductDetail(req, res, next) {
  try {
    const doc = await findBySlugOrId(ProductModel, req.params.slugOrId);
    if (!doc) {
      res.status(404).json({ message: 'Không tìm thấy sản phẩm trong MongoDB.' });
      return;
    }
    res.json(doc);
  } catch (err) {
    next(err);
  }
}

/**
 * [LAB 7+8 - CRUD SAN PHAM]
 * API: POST /api/products (chỉ Admin)
 * Tạo mới một mẫu bó hoa vào MongoDB `products`, tự sinh `id`, `slug` SEO và tính khuyến mãi.
 */
export async function createProduct(req, res, next) {
  try {
    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    const meaning = String(req.body?.meaning ?? '').trim() || description;
    const image = String(req.body?.image ?? '').trim() || '/images/bouquet-juliet-peony.png';

    if (name.length < 2) {
      res.status(400).json({ message: 'Tên sản phẩm phải có ít nhất 2 ký tự.' });
      return;
    }

    if (description.length < 5) {
      res.status(400).json({ message: 'Mô tả sản phẩm phải có ít nhất 5 ký tự.' });
      return;
    }

    const categoryDoc = await resolveCategoryDoc(req.body);
    if (!categoryDoc) {
      res.status(400).json({ message: 'Vui lòng chọn danh mục hoa hợp lệ.' });
      return;
    }

    const pricing = normalizePricePricing(
      req.body?.priceValue,
      req.body?.oldPriceValue,
      req.body?.badge
    );
    if (pricing.error) {
      res.status(400).json({ message: pricing.error });
      return;
    }

    const latest = await ProductModel.findOne({}).sort({ id: -1 }).select('id').lean();
    const nextId = (latest?.id ?? 0) + 1;
    const slug = await buildUniqueProductSlug(name, null, nextId);
    const createdAt = new Date().toISOString().slice(0, 10);

    const created = await ProductModel.create({
      id: nextId,
      name,
      slug,
      categoryId: categoryDoc.id,
      category: categoryDoc.name,
      categorySlug: categoryDoc.slug,
      ...pricing,
      image,
      description,
      meaning,
      sold: 0,
      createdAt,
    });

    res.status(201).json(created.toObject());
  } catch (err) {
    next(err);
  }
}

/**
 * [LAB 7+8 - CRUD SAN PHAM]
 * API: PUT /api/products/:slugOrId (chỉ Admin)
 * Cập nhật thông tin bó hoa trong MongoDB theo `slug` hoặc mã `id`.
 */
export async function updateProduct(req, res, next) {
  try {
    const doc = await findProductDoc(req.params.slugOrId);
    if (!doc) {
      res.status(404).json({ message: 'Không tìm thấy sản phẩm để cập nhật.' });
      return;
    }

    const nextName =
      req.body?.name !== undefined ? String(req.body.name).trim() : doc.name;
    const nextDescription =
      req.body?.description !== undefined
        ? String(req.body.description).trim()
        : doc.description;
    const nextMeaning =
      req.body?.meaning !== undefined
        ? String(req.body.meaning).trim() || nextDescription
        : doc.meaning;
    const nextImage =
      req.body?.image !== undefined
        ? String(req.body.image).trim() || '/images/bouquet-juliet-peony.png'
        : doc.image;

    if (nextName.length < 2) {
      res.status(400).json({ message: 'Tên sản phẩm phải có ít nhất 2 ký tự.' });
      return;
    }
    if (nextDescription.length < 5) {
      res.status(400).json({ message: 'Mô tả sản phẩm phải có ít nhất 5 ký tự.' });
      return;
    }

    let categoryDoc = null;
    if (
      req.body?.categorySlug !== undefined ||
      req.body?.categoryId !== undefined ||
      req.body?.category !== undefined
    ) {
      categoryDoc = await resolveCategoryDoc(req.body);
      if (!categoryDoc) {
        res.status(400).json({ message: 'Danh mục hoa không hợp lệ.' });
        return;
      }
    }

    const pricing = normalizePricePricing(
      req.body?.priceValue !== undefined ? req.body.priceValue : doc.priceValue,
      req.body?.oldPriceValue !== undefined ? req.body.oldPriceValue : doc.oldPriceValue,
      req.body?.badge !== undefined ? req.body.badge : doc.badge
    );
    if (pricing.error) {
      res.status(400).json({ message: pricing.error });
      return;
    }

    if (nextName !== doc.name) {
      doc.slug = await buildUniqueProductSlug(nextName, doc._id, doc.id);
    }
    doc.name = nextName;
    doc.description = nextDescription;
    doc.meaning = nextMeaning;
    doc.image = nextImage;
    if (categoryDoc) {
      doc.categoryId = categoryDoc.id;
      doc.category = categoryDoc.name;
      doc.categorySlug = categoryDoc.slug;
    }
    doc.priceValue = pricing.priceValue;
    doc.oldPriceValue = pricing.oldPriceValue;
    doc.price = pricing.price;
    doc.oldPrice = pricing.oldPrice;
    doc.discount = pricing.discount;
    doc.badge = pricing.badge;
    doc.badgeClass = pricing.badgeClass;

    await doc.save();
    res.json(doc.toObject());
  } catch (err) {
    next(err);
  }
}

/**
 * [LAB 7+8 - CRUD SAN PHAM]
 * API: DELETE /api/products/:slugOrId (chỉ Admin)
 * Xóa một mẫu bó hoa khỏi MongoDB theo `slug` hoặc mã `id`.
 */
export async function deleteProduct(req, res, next) {
  try {
    const doc = await findProductDoc(req.params.slugOrId);
    if (!doc) {
      res.status(404).json({ message: 'Không tìm thấy sản phẩm để xóa.' });
      return;
    }

    const { id, slug, name } = doc;
    await ProductModel.deleteOne({ _id: doc._id });
    res.json({ deleted: true, id, slug, name });
  } catch (err) {
    next(err);
  }
}
