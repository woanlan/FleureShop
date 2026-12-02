import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { seedDatabase } from '../src/seed.js';
import { createApp } from '../src/app.js';
import { OrderModel } from '../src/models/Order.js';

const TEST_DB_URI = 'mongodb://127.0.0.1:27017/fleure_shop_test';

describe('FLEURE MVC MongoDB REST API', () => {
  let server;
  let baseUrl = '';

  before(async () => {
    await connectDb(TEST_DB_URI);
    await mongoose.connection.dropDatabase();
    await seedDatabase(TEST_DB_URI);

    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}/api`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });

  it('serves health check with counts across all seeded collections', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.counts.categories, 5);
    assert.equal(body.counts.banners, 3);
    assert.equal(body.counts.products, 12);
    assert.equal(body.counts.posts, 6);
    assert.equal(body.counts.experiences, 4);
  });

  it('serves GET /api/home with 3 newest banners, product sections, and 3 posts', async () => {
    const res = await fetch(`${baseUrl}/home`);
    assert.equal(res.status, 200);
    const home = await res.json();
    assert.equal(home.banners.length, 3);
    assert.equal(home.categories.length, 5);
    assert.equal(home.newProducts.length, 4);
    assert.equal(home.bestSellingProducts.length, 4);
    assert.equal(home.saleProducts.length, 4);
    assert.equal(home.latestPosts.length, 3);
    assert.ok(home.banners[0].slug);
    assert.ok(home.newProducts[0].slug);
  });

  it('lists categories, banners, products, posts, experiences with SEO slugs', async () => {
    const [catRes, bannerRes, prodRes, postRes, expRes] = await Promise.all([
      fetch(`${baseUrl}/categories`),
      fetch(`${baseUrl}/banners?limit=3`),
      fetch(`${baseUrl}/products`),
      fetch(`${baseUrl}/posts`),
      fetch(`${baseUrl}/experiences`),
    ]);

    assert.equal(catRes.status, 200);
    assert.equal(bannerRes.status, 200);
    assert.equal(prodRes.status, 200);
    assert.equal(postRes.status, 200);
    assert.equal(expRes.status, 200);

    const [cats, banners, products, posts, experiences] = await Promise.all([
      catRes.json(),
      bannerRes.json(),
      prodRes.json(),
      postRes.json(),
      expRes.json(),
    ]);

    assert.equal(cats.length, 5);
    assert.equal(cats[0].slug, 'hoa-sinh-nhat');
    assert.equal(banners.length, 3);
    assert.equal(products.length, 12);
    assert.ok(products.every((p) => typeof p.slug === 'string' && p.slug.length > 0));
    assert.ok(posts.every((p) => typeof p.slug === 'string' && p.slug.length > 0));
    assert.ok(experiences.every((e) => typeof e.slug === 'string' && e.slug.length > 0));
  });

  it('filters products by categorySlug and ?search= query', async () => {
    const catRes = await fetch(`${baseUrl}/products?categorySlug=hoa-tinh-yeu`);
    assert.equal(catRes.status, 200);
    const catItems = await catRes.json();
    assert.ok(catItems.length > 0);
    assert.ok(catItems.every((p) => p.categorySlug === 'hoa-tinh-yeu'));

    const searchRes = await fetch(`${baseUrl}/products?search=${encodeURIComponent('Tulip')}`);
    assert.equal(searchRes.status, 200);
    const searchItems = await searchRes.json();
    assert.ok(searchItems.length >= 2);
    assert.ok(
      searchItems.every((p) =>
        `${p.name} ${p.description} ${p.category}`.toLowerCase().includes('tulip')
      )
    );
  });

  it('fetches product and post by SEO slug or numeric id and returns 404 when missing', async () => {
    const bySlug = await fetch(`${baseUrl}/products/bo-hoa-diu-ngot-pastel-fleure`);
    assert.equal(bySlug.status, 200);
    const prod = await bySlug.json();
    assert.equal(prod.id, 12);

    const byId = await fetch(`${baseUrl}/products/1`);
    assert.equal(byId.status, 200);
    assert.equal((await byId.json()).id, 1);

    const missing = await fetch(`${baseUrl}/products/khong-ton-tai-999`);
    assert.equal(missing.status, 404);

    const postBySlug = await fetch(
      `${baseUrl}/posts/5-bi-quyet-giu-hoa-tuoi-lau-gap-doi-ngay-nang-nong`
    );
    assert.equal(postBySlug.status, 200);
    assert.equal((await postBySlug.json()).id, 1);
  });

  it('creates verified orders in MongoDB with slug and server-side totals', async () => {
    const res = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: {
          fullName: 'Nguyễn Minh Thư',
          phone: '0909123456',
          address: '45 Nguyễn Huệ, Quận 1, TP.HCM',
          note: 'Giao trước 17h',
        },
        items: [{ productId: 12, quantity: 2 }],
        voucherCode: 'FLEURE20',
      }),
    });

    assert.equal(res.status, 201);
    const created = await res.json();
    assert.match(created.orderCode, /^FL-\d{6}$/);
    assert.equal(created.slug, created.orderCode.toLowerCase());
    assert.equal(created.subtotal, 780000);
    assert.equal(created.discountAmount, 156000);
    assert.equal(created.shippingFee, 0);
    assert.equal(created.grandTotal, 624000);

    const savedInDb = await OrderModel.findOne({ orderCode: created.orderCode }).lean();
    assert.ok(savedInDb);
    assert.equal(savedInDb.items[0].name, 'Bó Hoa Dịu Ngọt Pastel FLEURÉ');
  });

  it('rejects orders with missing customer details or empty items', async () => {
    const missingCustomer = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: { fullName: '', phone: '', address: '' },
        items: [{ productId: 12, quantity: 1 }],
      }),
    });
    assert.equal(missingCustomer.status, 400);

    const emptyCart = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: {
          fullName: 'Test User',
          phone: '0909000111',
          address: 'TP.HCM',
        },
        items: [],
      }),
    });
    assert.equal(emptyCart.status, 400);
  });

  it('[LAB 5+6 - LOGIN] supports register, duplicate 409 check, seeded login, and GET /api/auth/me', async () => {
    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Phạm Thảo Vy',
        email: 'vy@fleure.vn',
        password: 'Password123',
        phone: '0909111222',
        address: '88 Đồng Khởi, Quận 1, TP.HCM',
      }),
    });
    assert.equal(regRes.status, 201);
    const regBody = await regRes.json();
    assert.ok(regBody.token);
    assert.equal(regBody.user.role, 'customer');
    assert.equal(regBody.user.email, 'vy@fleure.vn');
    assert.equal(regBody.user.passwordHash, undefined);

    const dupRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Duplicate User',
        email: 'vy@fleure.vn',
        password: 'Password123',
      }),
    });
    assert.equal(dupRes.status, 409);

    const unauthMe = await fetch(`${baseUrl}/auth/me`);
    assert.equal(unauthMe.status, 401);

    const meRes = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${regBody.token}` },
    });
    assert.equal(meRes.status, 200);
    const meBody = await meRes.json();
    assert.equal(meBody.user.fullName, 'Phạm Thảo Vy');

    const badLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'khach@fleure.vn', password: 'WrongPassword' }),
    });
    assert.equal(badLogin.status, 401);

    const okLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'khach@fleure.vn', password: 'Khach@123' }),
    });
    assert.equal(okLogin.status, 200);
    const loginBody = await okLogin.json();
    assert.equal(loginBody.user.role, 'customer');
  });

  it('[LAB 5+6 - QUAN LY DON HANG CUA TOI] isolates per-user orders and enforces owner cancellation', async () => {
    const custLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'khach@fleure.vn', password: 'Khach@123' }),
    });
    const { token: custToken } = await custLogin.json();

    const otherReg = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Trần Hoàng Nam',
        email: 'nam@fleure.vn',
        password: 'Password123',
      }),
    });
    const { token: otherToken } = await otherReg.json();

    const orderRes = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
      },
      body: JSON.stringify({
        customer: {
          fullName: 'Nguyễn Minh Thư',
          phone: '0909888777',
          address: '12 Lê Lợi, Quận 1, TP.HCM',
        },
        items: [{ productId: 12, quantity: 1 }],
      }),
    });
    assert.equal(orderRes.status, 201);
    const createdOrder = await orderRes.json();
    assert.ok(createdOrder.userId);
    assert.equal(createdOrder.userEmail, 'khach@fleure.vn');

    const myRes = await fetch(`${baseUrl}/orders/my`, {
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(myRes.status, 200);
    const myList = await myRes.json();
    assert.equal(myList.length, 1);
    assert.equal(myList[0].orderCode, createdOrder.orderCode);

    const otherListRes = await fetch(`${baseUrl}/orders/my`, {
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    assert.equal(otherListRes.status, 200);
    assert.equal((await otherListRes.json()).length, 0);

    const publicOrdersRes = await fetch(`${baseUrl}/orders`, {
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(publicOrdersRes.status, 403);

    const crossCancel = await fetch(`${baseUrl}/orders/${createdOrder._id}/cancel`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    assert.equal(crossCancel.status, 403);

    const ownCancel = await fetch(`${baseUrl}/orders/${createdOrder._id}/cancel`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(ownCancel.status, 200);
    assert.equal((await ownCancel.json()).status, 'Đã hủy');

    const doubleCancel = await fetch(`${baseUrl}/orders/${createdOrder._id}/cancel`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(doubleCancel.status, 400);
  });

  it('[LAB 7+8 - CRUD SAN PHAM] enforces admin RBAC and supports create, update, and delete', async () => {
    const custLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'khach@fleure.vn', password: 'Khach@123' }),
    });
    const { token: custToken } = await custLogin.json();

    const adminLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@fleure.vn', password: 'Admin@123' }),
    });
    assert.equal(adminLogin.status, 200);
    const { token: adminToken, user: adminUser } = await adminLogin.json();
    assert.equal(adminUser.role, 'admin');

    const newPayload = {
      name: 'Bó Hoa Mẫu Test Lab 78',
      categorySlug: 'hoa-sinh-nhat',
      priceValue: 420000,
      oldPriceValue: 500000,
      description: 'Bó hoa hồng nhập khẩu phối giấy lụa pastel cao cấp FLEURÉ.',
      image: 'assets/hasfarm/bo-hoa-diu-ngot-597.jpg',
    };

    const unauthCreate = await fetch(`${baseUrl}/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newPayload),
    });
    assert.equal(unauthCreate.status, 401);

    const custCreate = await fetch(`${baseUrl}/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
      },
      body: JSON.stringify(newPayload),
    });
    assert.equal(custCreate.status, 403);

    const createRes = await fetch(`${baseUrl}/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify(newPayload),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.name, newPayload.name);
    assert.equal(created.price, '420.000đ');
    assert.equal(created.discount, 16);

    const updateRes = await fetch(`${baseUrl}/products/${created.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Bó Hoa Mẫu Test Lab 78 (Đã sửa)',
        priceValue: 350000,
        oldPriceValue: 500000,
      }),
    });
    assert.equal(updateRes.status, 200);
    const updated = await updateRes.json();
    assert.equal(updated.price, '350.000đ');
    assert.equal(updated.discount, 30);

    const deleteRes = await fetch(`${baseUrl}/products/${updated.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(deleteRes.status, 200);
    assert.equal((await deleteRes.json()).deleted, true);

    const afterDelete = await fetch(`${baseUrl}/products/${updated.id}`);
    assert.equal(afterDelete.status, 404);
  });
});
