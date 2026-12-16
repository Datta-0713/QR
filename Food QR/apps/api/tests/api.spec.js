import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { Owner } from '../src/models/Owner.js';
import { Order } from '../src/models/Order.js';
import { OrderAuditEvent } from '../src/models/OrderAuditEvent.js';
import { PreparationAuditEvent } from '../src/models/PreparationAuditEvent.js';
import { DailySalesSummary } from '../src/models/DailySalesSummary.js';
import { DailyItemSales } from '../src/models/DailyItemSales.js';
import { DailyPreparation } from '../src/models/DailyPreparation.js';

const FORBIDDEN_MONEY_KEY = /(paise|price|tax|payment|gst|invoice|money|sales|total|subtotal|discount)/i;

function collectKeys(value, keys = new Set()) {
  if (Array.isArray(value)) {
    for (const entry of value) collectKeys(entry, keys);
  } else if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      keys.add(key);
      collectKeys(entry, keys);
    }
  }
  return keys;
}

function expectNoMoneyKeys(payload) {
  const forbidden = [...collectKeys(payload)].filter((key) => FORBIDDEN_MONEY_KEY.test(key));
  expect(forbidden).toEqual([]);
}

function readCookie(setCookie, name) {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  let value = null;
  // Several Set-Cookie headers for the same name can appear (refresh + re-issue): the last one wins.
  for (const line of list) {
    const [pair] = line.split(';');
    const index = pair.indexOf('=');
    if (pair.slice(0, index) === name) value = decodeURIComponent(pair.slice(index + 1));
  }
  return value;
}

function expectError(res, status, code) {
  expect(res.status, `expected ${status} ${code}, got ${res.status} ${JSON.stringify(res.body)}`).toBe(status);
  expect(res.body?.error?.code).toBe(code);
}

function todayIso() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

describe('Food QR API (integration)', () => {
  const ctx = { csrf: '' };
  let ownerAgent;

  const ownerGet = (path) => ownerAgent.get(`/api/v1/owner${path}`);
  const ownerSend = (method, path, body) => {
    const req = ownerAgent[method](`/api/v1/owner${path}`).set('X-CSRF-Token', ctx.csrf);
    return body === undefined ? req : req.send(body);
  };
  const ownerAuth = (method, path, body) => {
    const req = ownerAgent[method](`/api/v1/auth${path}`).set('X-CSRF-Token', ctx.csrf);
    return body === undefined ? req : req.send(body);
  };

  function captureCsrf(res) {
    const token = readCookie(res.headers['set-cookie'], 'fq_csrf');
    if (token) ctx.csrf = token;
    return token;
  }

  async function staffLogin(employeeCode, pin, role) {
    return request(app).post('/api/v1/auth/employee/login').send({ employeeCode, pin, role });
  }

  async function ownerGetBinary(path) {
    return new Promise((resolve, reject) => {
      ownerAgent
        .get(`/api/v1/owner${path}`)
        .buffer(true)
        .parse((res, callback) => {
          const chunks = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => callback(null, Buffer.concat(chunks)));
        })
        .then(resolve, reject);
    });
  }

  async function ownerOrderById(id) {
    const res = await ownerGet('/orders/today');
    expect(res.status).toBe(200);
    return res.body.orders.find((order) => order.id === id);
  }

  async function prepItem(menuItemId) {
    const res = await ownerGet('/daily-preparation');
    expect(res.status).toBe(200);
    return res.body.items.find((item) => item.menuItemId === menuItemId);
  }

  beforeAll(async () => {
    // The CSRF origin allowlist reads process.env.WEB_ORIGIN dynamically.
    process.env.WEB_ORIGIN = 'http://localhost:5173';
    await connectDatabase();
    const collections = await mongoose.connection.db.collections();
    for (const collection of collections) await collection.deleteMany({});
    ownerAgent = request.agent(app);
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  /* ---------------------------------------------------------------------- */
  /*  Health & routing                                                       */
  /* ---------------------------------------------------------------------- */

  it('reports health and returns a structured 404 for unknown API routes', async () => {
    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ status: 'ok', service: 'food-qr-api', database: 'connected' });

    const missing = await request(app).get('/api/v1/does-not-exist');
    expectError(missing, 404, 'ROUTE_NOT_FOUND');

    const badJson = await request(app).post('/api/v1/auth/owner/login').set('Content-Type', 'application/json').send('{bad json');
    expectError(badJson, 400, 'INVALID_JSON');
  });

  /* ---------------------------------------------------------------------- */
  /*  Owner first-run setup, sessions and CSRF                               */
  /* ---------------------------------------------------------------------- */

  describe('owner auth & first-run setup', () => {
    it('reports no owner before setup and rejects weak or malformed setup payloads', async () => {
      const status = await request(app).get('/api/v1/auth/owner/status');
      expect(status.status).toBe(200);
      expect(status.body).toEqual({ ownerExists: false, bootstrapSecretRequired: false });

      const weak = await request(app).post('/api/v1/auth/owner/setup').send({
        name: 'Asha Kapoor',
        email: 'owner@example.com',
        password: 'short',
        restaurantName: 'Test Rasoi',
      });
      expectError(weak, 400, 'VALIDATION_ERROR');

      const extra = await request(app).post('/api/v1/auth/owner/setup').send({
        name: 'Asha Kapoor',
        email: 'owner@example.com',
        password: 'OwnerPass!2345',
        restaurantName: 'Test Rasoi',
        role: 'SUPER_ADMIN',
      });
      expectError(extra, 400, 'VALIDATION_ERROR');
    });

    it('creates the single owner with an HttpOnly cookie session and a CSRF cookie', async () => {
      const res = await ownerAgent.post('/api/v1/auth/owner/setup').send({
        name: 'Asha Kapoor',
        email: 'Owner@Example.com',
        password: 'OwnerPass!2345',
        restaurantName: 'Test Rasoi',
      });
      expect(res.status).toBe(201);
      expect(res.body.owner).toMatchObject({ email: 'owner@example.com', name: 'Asha Kapoor', active: true });
      expect(res.body.owner.passwordHash).toBeUndefined();

      const setCookie = res.headers['set-cookie'];
      expect(setCookie.some((line) => line.startsWith('fq_owner_session=') && /HttpOnly/i.test(line) && /SameSite=Lax/i.test(line))).toBe(true);
      expect(setCookie.some((line) => line.startsWith('fq_csrf=') && !/HttpOnly/i.test(line))).toBe(true);
      expect(readCookie(setCookie, 'fq_owner_session')).toBeTruthy();
      expect(captureCsrf(res)).toBeTruthy();

      const again = await request(app).post('/api/v1/auth/owner/setup').send({
        name: 'Someone Else',
        email: 'second@example.com',
        password: 'OwnerPass!2345',
        restaurantName: 'Second',
      });
      expectError(again, 409, 'OWNER_ALREADY_EXISTS');

      const status = await request(app).get('/api/v1/auth/owner/status');
      expect(status.body.ownerExists).toBe(true);

      expect(await Owner.countDocuments({})).toBe(1);
    });

    it('requires the session cookie for /me and the CSRF header for owner mutations', async () => {
      const anonymous = await request(app).get('/api/v1/auth/owner/me');
      expectError(anonymous, 401, 'UNAUTHORIZED');

      const me = await ownerAgent.get('/api/v1/auth/owner/me');
      expect(me.status).toBe(200);
      expect(me.body.owner.email).toBe('owner@example.com');
      captureCsrf(me);

      const noCsrf = await ownerAgent.put('/api/v1/owner/settings').send({ address: 'Somewhere' });
      expectError(noCsrf, 403, 'FORBIDDEN');

      const badCsrf = await ownerAgent.put('/api/v1/owner/settings').set('X-CSRF-Token', 'not-a-real-token').send({ address: 'Somewhere' });
      expectError(badCsrf, 403, 'FORBIDDEN');

      const evilOrigin = await ownerAgent
        .put('/api/v1/owner/settings')
        .set('X-CSRF-Token', ctx.csrf)
        .set('Origin', 'https://evil.example')
        .send({ address: 'Somewhere' });
      expectError(evilOrigin, 403, 'FORBIDDEN');

      const goodOrigin = await ownerAgent
        .put('/api/v1/owner/settings')
        .set('X-CSRF-Token', ctx.csrf)
        .set('Origin', 'http://localhost:5173')
        .send({ address: '14, Test Lane' });
      expect(goodOrigin.status).toBe(200);
      captureCsrf(goodOrigin);
      expect(goodOrigin.body.settings.address).toBe('14, Test Lane');
      expect(goodOrigin.body.settings.name).toBe('Test Rasoi');
      expect(goodOrigin.body.settings.tax.enabled).toBe(false);
    });

    it('rejects invalid login credentials without revealing whether the email exists', async () => {
      const wrongPassword = await request(app).post('/api/v1/auth/owner/login').send({ email: 'owner@example.com', password: 'WrongPassword1' });
      expectError(wrongPassword, 401, 'UNAUTHORIZED');

      const unknownEmail = await request(app).post('/api/v1/auth/owner/login').send({ email: 'nobody@example.com', password: 'WrongPassword1' });
      expectError(unknownEmail, 401, 'UNAUTHORIZED');
      expect(wrongPassword.body.error.message).toBe(unknownEmail.body.error.message);
    });
  });

  /* ---------------------------------------------------------------------- */
  /*  Tables & QR                                                            */
  /* ---------------------------------------------------------------------- */

  describe('tables & QR', () => {
    it('creates tables with QR payloads and rejects duplicate labels case-insensitively', async () => {
      const created = await ownerSend('post', '/tables', { label: 'Table 1' });
      expect(created.status).toBe(201);
      const table = created.body.table;
      expect(table.label).toBe('Table 1');
      expect(table.active).toBe(true);
      expect(table.publicUrl).toMatch(/\/q\/[A-Za-z0-9_-]{16,}$/);
      expect(table.qrSvg).toContain('<svg');
      expect(table.qrDataUrl.startsWith('data:image/svg+xml;base64,')).toBe(true);
      expect(table.qrTokenHash).toBeUndefined();
      expect(table.qrTokenEncrypted).toBeUndefined();
      ctx.table1 = table;
      ctx.token1 = table.publicUrl.split('/q/').pop();

      const duplicate = await ownerSend('post', '/tables', { label: 'table 1' });
      expectError(duplicate, 409, 'TABLE_LABEL_TAKEN');

      const second = await ownerSend('post', '/tables', { label: 'Table 2' });
      expect(second.status).toBe(201);
      ctx.table2 = second.body.table;
      ctx.token2 = ctx.table2.publicUrl.split('/q/').pop();

      const list = await ownerGet('/tables');
      expect(list.status).toBe(200);
      expect(list.body.tables.map((entry) => entry.label)).toEqual(expect.arrayContaining(['Table 1', 'Table 2']));

      const invalid = await ownerSend('post', '/tables', { label: '   ' });
      expectError(invalid, 400, 'VALIDATION_ERROR');
    });

    it('serves the public menu for an active QR token and rejects invalid tokens', async () => {
      const menu = await request(app).get(`/api/v1/public/qr/${ctx.token1}/menu`);
      expect(menu.status).toBe(200);
      expect(menu.body.restaurant.name).toBe('Test Rasoi');
      expect(menu.body.table).toEqual({ id: ctx.table1.id, label: 'Table 1' });
      expect(menu.body.businessDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(menu.body.categories).toEqual([]);
      expect(menu.headers['cache-control']).toBe('no-store');

      expectError(await request(app).get('/api/v1/public/qr/not-a-real-token-value/menu'), 404, 'QR_INVALID');
      expectError(await request(app).get('/api/v1/public/qr/short/menu'), 404, 'QR_INVALID');
    });

    it('rotates QR tokens, invalidating the old token immediately', async () => {
      const rotated = await ownerSend('post', `/tables/${ctx.table1.id}/qr/regenerate`);
      expect(rotated.status).toBe(200);
      const newToken = rotated.body.table.publicUrl.split('/q/').pop();
      expect(newToken).not.toBe(ctx.token1);
      expect(rotated.body.table.qrRotatedAt).toBeTruthy();

      expectError(await request(app).get(`/api/v1/public/qr/${ctx.token1}/menu`), 404, 'QR_INVALID');
      expect((await request(app).get(`/api/v1/public/qr/${newToken}/menu`)).status).toBe(200);
      ctx.token1 = newToken;
      ctx.table1 = rotated.body.table;
    });

    it('deactivating a table closes its QR and reactivating restores it; unused tables can be deleted', async () => {
      const created = await ownerSend('post', '/tables', { label: 'Temp Table' });
      expect(created.status).toBe(201);
      const temp = created.body.table;
      const token = temp.publicUrl.split('/q/').pop();

      const deactivated = await ownerSend('patch', `/tables/${temp.id}`, { active: false });
      expect(deactivated.status).toBe(200);
      expect(deactivated.body.table.active).toBe(false);
      expect(deactivated.body.table.publicUrl).toBe('');
      expectError(await request(app).get(`/api/v1/public/qr/${token}/menu`), 404, 'QR_INVALID');

      const activated = await ownerSend('patch', `/tables/${temp.id}`, { active: true });
      expect(activated.status).toBe(200);
      expect((await request(app).get(`/api/v1/public/qr/${token}/menu`)).status).toBe(200);

      const removed = await ownerSend('delete', `/tables/${temp.id}`);
      expect(removed.status).toBe(200);
      expect(removed.body.ok).toBe(true);
      expectError(await ownerSend('delete', `/tables/${temp.id}`), 404, 'NOT_FOUND');
      expectError(await ownerSend('patch', '/tables/not-an-id', { label: 'X' }), 400, 'VALIDATION_ERROR');
    });
  });

  /* ---------------------------------------------------------------------- */
  /*  Menu                                                                   */
  /* ---------------------------------------------------------------------- */

  describe('menu management', () => {
    it('creates categories with unique names and removes empty ones', async () => {
      const category = await ownerSend('post', '/categories', { name: 'Test Kitchen' });
      expect(category.status).toBe(201);
      ctx.categoryId = category.body.category.id;

      expectError(await ownerSend('post', '/categories', { name: 'test kitchen' }), 409, 'CATEGORY_NAME_TAKEN');

      const empty = await ownerSend('post', '/categories', { name: 'Empty Cat' });
      expect(empty.status).toBe(201);
      const removed = await ownerSend('delete', `/categories/${empty.body.category.id}`);
      expect(removed.status).toBe(200);

      const renamed = await ownerSend('patch', `/categories/${ctx.categoryId}`, { name: 'Test Kitchen' });
      expect(renamed.status).toBe(200);
      expect(renamed.body.category.name).toBe('Test Kitchen');
    });

    it('creates dishes, validates strict inputs and enforces active variants', async () => {
      const paneer = await ownerSend('post', '/menu-items', {
        name: 'Paneer Tikka',
        description: 'Charred cottage cheese',
        category: ctx.categoryId,
        foodType: 'VEG',
        stockUnit: 'pcs',
        standardDailyPreparedQuantity: 5,
        variants: [
          { name: 'Half', pricePaise: 16000, consumptionAmount: 1 },
          { name: 'Full', pricePaise: 30000, consumptionAmount: 2 },
        ],
      });
      expect(paneer.status).toBe(201);
      ctx.paneer = paneer.body.item;
      expect(ctx.paneer.variants).toHaveLength(2);
      expect(ctx.paneer.categoryName).toBe('Test Kitchen');
      ctx.paneerHalf = ctx.paneer.variants.find((variant) => variant.name === 'Half');
      ctx.paneerFull = ctx.paneer.variants.find((variant) => variant.name === 'Full');

      const dal = await ownerSend('post', '/menu-items', {
        name: 'Dal Makhani',
        category: ctx.categoryId,
        stockUnit: 'pcs',
        standardDailyPreparedQuantity: 4,
        variants: [{ name: 'Regular', pricePaise: 22000, consumptionAmount: 1 }],
      });
      expect(dal.status).toBe(201);
      ctx.dal = dal.body.item;

      const papad = await ownerSend('post', '/menu-items', {
        name: 'Masala Papad',
        category: ctx.categoryId,
        stockUnit: 'pcs',
        standardDailyPreparedQuantity: 0,
        variants: [{ name: 'Regular', pricePaise: 6000, consumptionAmount: 0 }],
      });
      expect(papad.status).toBe(201);
      ctx.papad = papad.body.item;

      const kheer = await ownerSend('post', '/menu-items', {
        name: 'Kheer',
        category: ctx.categoryId,
        stockUnit: 'pcs',
        standardDailyPreparedQuantity: 10,
        variants: [{ name: 'Regular', pricePaise: 9000, consumptionAmount: 1 }],
      });
      expect(kheer.status).toBe(201);
      ctx.kheer = kheer.body.item;

      const nimbu = await ownerSend('post', '/menu-items', {
        name: 'Nimbu Pani',
        category: ctx.categoryId,
        stockUnit: 'pcs',
        standardDailyPreparedQuantity: 20,
        variants: [{ name: 'Regular', pricePaise: 5000, consumptionAmount: 0 }],
      });
      expect(nimbu.status).toBe(201);
      ctx.nimbu = nimbu.body.item;

      // Strict payloads: unknown fields, float prices, missing variants are refused.
      expectError(
        await ownerSend('post', '/menu-items', { name: 'Bad', category: ctx.categoryId, bogus: true, variants: [{ name: 'X', pricePaise: 100, consumptionAmount: 1 }] }),
        400,
        'VALIDATION_ERROR',
      );
      expectError(
        await ownerSend('post', '/menu-items', { name: 'Bad', category: ctx.categoryId, variants: [{ name: 'X', pricePaise: 100.5, consumptionAmount: 1 }] }),
        400,
        'VALIDATION_ERROR',
      );
      expectError(await ownerSend('post', '/menu-items', { name: 'Bad', category: ctx.categoryId }), 400, 'VALIDATION_ERROR');
      expectError(
        await ownerSend('post', '/menu-items', {
          name: 'Inactive only',
          category: ctx.categoryId,
          variants: [{ name: 'X', pricePaise: 100, consumptionAmount: 1, active: false }],
        }),
        409,
        'VARIANTS_REQUIRED',
      );
      expectError(
        await ownerSend('post', '/menu-items', {
          name: 'Missing category',
          category: new mongoose.Types.ObjectId().toString(),
          variants: [{ name: 'X', pricePaise: 100, consumptionAmount: 1 }],
        }),
        404,
        'NOT_FOUND',
      );

      // Updating keeps existing variant ids when supplied.
      const patched = await ownerSend('patch', `/menu-items/${ctx.dal.id}`, {
        description: 'Slow cooked overnight',
        variants: [{ id: ctx.dal.variants[0].id, name: 'Regular', pricePaise: 23000, consumptionAmount: 1 }],
      });
      expect(patched.status).toBe(200);
      expect(patched.body.item.variants[0].id).toBe(ctx.dal.variants[0].id);
      expect(patched.body.item.variants[0].pricePaise).toBe(23000);
      ctx.dal = patched.body.item;

      // Non-empty category cannot be deleted.
      expectError(await ownerSend('delete', `/categories/${ctx.categoryId}`), 409, 'CATEGORY_NOT_EMPTY');

      const menu = await ownerGet('/menu-items');
      expect(menu.status).toBe(200);
      expect(menu.body.categories.some((category) => category.id === ctx.categoryId)).toBe(true);
      expect(menu.body.items).toHaveLength(5);
      const listedPaneer = menu.body.items.find((item) => item.id === ctx.paneer.id);
      expect(listedPaneer.variants.map((variant) => variant.pricePaise)).toEqual([16000, 30000]);
    });
  });

  /* ---------------------------------------------------------------------- */
  /*  Staff management & employee auth                                       */
  /* ---------------------------------------------------------------------- */

  describe('staff management & employee login', () => {
    it('creates employees with unique codes and validates PIN/role inputs', async () => {
      const chef = await ownerSend('post', '/staff', { name: 'Imran Qureshi', employeeCode: 'chef01', role: 'CHEF', pin: '246810' });
      expect(chef.status).toBe(201);
      expect(chef.body.staff).toMatchObject({ name: 'Imran Qureshi', employeeCode: 'CHEF01', role: 'CHEF', active: true });
      expect(chef.body.staff.pinHash).toBeUndefined();
      ctx.chefStaff = chef.body.staff;

      expectError(await ownerSend('post', '/staff', { name: 'Duplicate', employeeCode: 'CHEF01', role: 'CHEF', pin: '246810' }), 409, 'EMPLOYEE_CODE_TAKEN');
      expectError(await ownerSend('post', '/staff', { name: 'Bad Pin', employeeCode: 'BAD01', role: 'CHEF', pin: '12345' }), 400, 'VALIDATION_ERROR');
      expectError(await ownerSend('post', '/staff', { name: 'Bad Role', employeeCode: 'BAD02', role: 'OWNER', pin: '123456' }), 400, 'VALIDATION_ERROR');

      const waiter = await ownerSend('post', '/staff', { name: 'Priya Nair', employeeCode: 'WAIT01', role: 'WAITER', pin: '135790' });
      expect(waiter.status).toBe(201);
      ctx.waiterStaff = waiter.body.staff;

      const waiter2 = await ownerSend('post', '/staff', { name: 'Rohit Verma', employeeCode: 'WAIT02', role: 'WAITER', pin: '135791' });
      expect(waiter2.status).toBe(201);
      ctx.waiter2Staff = waiter2.body.staff;

      const list = await ownerGet('/staff');
      expect(list.status).toBe(200);
      expect(list.body.staff).toHaveLength(3);
      expect(collectKeys(list.body).has('pinHash')).toBe(false);
    });

    it('logs employees in with code + PIN + role and refuses role elevation', async () => {
      const good = await staffLogin('chef01', '246810', 'CHEF');
      expect(good.status).toBe(200);
      expect(good.body.token).toBeTruthy();
      expect(good.body.staff).toMatchObject({ employeeCode: 'CHEF01', role: 'CHEF', active: true });
      expect(good.body.staff.pinHash).toBeUndefined();
      expect(good.body.expiresInSeconds).toBe(12 * 60 * 60);

      const me = await request(app).get('/api/v1/auth/employee/me').set('Authorization', `Bearer ${good.body.token}`);
      expect(me.status).toBe(200);
      expect(me.body.staff.role).toBe('CHEF');

      // The same PIN with the other role is refused and counts as a failed attempt.
      expectError(await staffLogin('CHEF01', '246810', 'WAITER'), 401, 'UNAUTHORIZED');
      expectError(await staffLogin('CHEF01', '000000', 'CHEF'), 401, 'UNAUTHORIZED');
      expectError(await staffLogin('NOPE99', '246810', 'CHEF'), 401, 'UNAUTHORIZED');

      // After the failed attempts, the right credentials still work and reset the counter.
      expect((await staffLogin('CHEF01', '246810', 'CHEF')).status).toBe(200);
      const logout = await request(app).post('/api/v1/auth/employee/logout').set('Authorization', `Bearer ${good.body.token}`);
      expect(logout.status).toBe(200);
    });

    it('revokes sessions on deactivation and role change', async () => {
      const login = await staffLogin('WAIT02', '135791', 'WAITER');
      expect(login.status).toBe(200);
      const token = login.body.token;
      expect((await request(app).get('/api/v1/auth/employee/me').set('Authorization', `Bearer ${token}`)).status).toBe(200);

      const renamed = await ownerSend('patch', `/staff/${ctx.waiter2Staff.id}`, { name: 'Rohit V' });
      expect(renamed.status).toBe(200);
      expect((await request(app).get('/api/v1/auth/employee/me').set('Authorization', `Bearer ${token}`)).status).toBe(200);

      const deactivated = await ownerSend('patch', `/staff/${ctx.waiter2Staff.id}`, { active: false });
      expect(deactivated.status).toBe(200);
      expectError(await request(app).get('/api/v1/auth/employee/me').set('Authorization', `Bearer ${token}`), 401, 'UNAUTHORIZED');
      const blocked = await staffLogin('WAIT02', '135791', 'WAITER');
      expectError(blocked, 403, 'ACCOUNT_DISABLED');

      expect((await ownerSend('patch', `/staff/${ctx.waiter2Staff.id}`, { active: true })).status).toBe(200);
      const relogin = await staffLogin('WAIT02', '135791', 'WAITER');
      expect(relogin.status).toBe(200);
      const secondToken = relogin.body.token;

      const roleChanged = await ownerSend('patch', `/staff/${ctx.waiter2Staff.id}`, { role: 'CHEF' });
      expect(roleChanged.status).toBe(200);
      expectError(await request(app).get('/api/v1/auth/employee/me').set('Authorization', `Bearer ${secondToken}`), 401, 'UNAUTHORIZED');
      expect((await staffLogin('WAIT02', '135791', 'CHEF')).status).toBe(200);

      // Restore the original role for subsequent tests.
      expect((await ownerSend('patch', `/staff/${ctx.waiter2Staff.id}`, { role: 'WAITER' })).status).toBe(200);
      expect((await staffLogin('WAIT02', '135791', 'WAITER')).status).toBe(200);
    });

    it('locks an employee after five wrong PINs, unlocks from the owner, and resets PINs', async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        expectError(await staffLogin('WAIT02', '999999', 'WAITER'), 401, 'UNAUTHORIZED');
      }
      const locked = await staffLogin('WAIT02', '135791', 'WAITER');
      expectError(locked, 423, 'ACCOUNT_LOCKED');

      const unlock = await ownerSend('post', `/staff/${ctx.waiter2Staff.id}/unlock`);
      expect(unlock.status).toBe(200);
      expect(unlock.body.staff.lockedUntil).toBeNull();

      const unlockedLogin = await staffLogin('WAIT02', '135791', 'WAITER');
      expect(unlockedLogin.status).toBe(200);
      const oldToken = unlockedLogin.body.token;

      const reset = await ownerSend('post', `/staff/${ctx.waiter2Staff.id}/reset-pin`, { pin: '222333' });
      expect(reset.status).toBe(200);
      expectError(await request(app).get('/api/v1/auth/employee/me').set('Authorization', `Bearer ${oldToken}`), 401, 'UNAUTHORIZED');
      expectError(await staffLogin('WAIT02', '135791', 'WAITER'), 401, 'UNAUTHORIZED');
      expect((await staffLogin('WAIT02', '222333', 'WAITER')).status).toBe(200);

      expectError(await ownerSend('post', `/staff/${ctx.waiter2Staff.id}/reset-pin`, { pin: '12' }), 400, 'VALIDATION_ERROR');
    });
  });

  /* ---------------------------------------------------------------------- */
  /*  Daily preparation (owner)                                              */
  /* ---------------------------------------------------------------------- */

  describe('daily preparation', () => {
    it("shows today's board with standard defaults and untracked variants as unlimited", async () => {
      const res = await ownerGet('/daily-preparation');
      expect(res.status).toBe(200);
      expect(res.body.businessDate).toBe(todayIso());
      expect(res.body.items).toHaveLength(5);
      const paneer = res.body.items.find((item) => item.menuItemId === ctx.paneer.id);
      expect(paneer).toMatchObject({
        preparedQuantity: 5,
        reservedQuantity: 0,
        remainingQuantity: 5,
        standardDailyPreparedQuantity: 5,
        isOverridden: false,
        manualOutOfStock: false,
        dishAvailable: true,
      });
      expect(paneer.variants.find((variant) => variant.id === ctx.paneerFull.id)).toMatchObject({ available: true, availableQuantity: 2, pricePaise: 30000 });
      const papad = res.body.items.find((item) => item.menuItemId === ctx.papad.id);
      expect(papad.variants[0]).toMatchObject({ available: true, availableQuantity: null, consumptionAmount: 0 });
    });

    it('overrides prepared quantity for today only, records an audit event and ignores no-op saves', async () => {
      const changed = await ownerSend('patch', `/daily-preparation/${ctx.paneer.id}`, { preparedQuantity: 6 });
      expect(changed.status).toBe(200);
      expect(changed.body.changed).toBe(true);
      expect(changed.body.item).toMatchObject({ preparedQuantity: 6, remainingQuantity: 6, isOverridden: true });
      expect(changed.body.item.adjustedBy).toMatchObject({ actorType: 'OWNER', name: 'Asha Kapoor' });
      expect(changed.body.item.adjustedAt).toBeTruthy();

      const noop = await ownerSend('patch', `/daily-preparation/${ctx.paneer.id}`, { preparedQuantity: 6 });
      expect(noop.status).toBe(200);
      expect(noop.body.changed).toBe(false);

      const audits = await PreparationAuditEvent.find({ type: 'PREPARED_QTY_OVERRIDE', actorType: 'OWNER' }).lean();
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({ oldPreparedQuantity: 5, newPreparedQuantity: 6, actorName: 'Asha Kapoor' });

      const reset = await ownerSend('patch', `/daily-preparation/${ctx.paneer.id}`, { preparedQuantity: 5 });
      expect(reset.status).toBe(200);
      expect(reset.body.item).toMatchObject({ preparedQuantity: 5, remainingQuantity: 5, isOverridden: false });
      expect(await PreparationAuditEvent.countDocuments({ type: 'PREPARED_QTY_OVERRIDE' })).toBe(2);

      expectError(await ownerSend('patch', `/daily-preparation/${ctx.paneer.id}`, {}), 400, 'VALIDATION_ERROR');
      expectError(await ownerSend('patch', `/daily-preparation/${ctx.paneer.id}`, { preparedQuantity: 1.5 }), 400, 'VALIDATION_ERROR');
      expectError(await ownerSend('patch', '/daily-preparation/not-an-id', { preparedQuantity: 1 }), 400, 'VALIDATION_ERROR');
    });

    it('manual out-of-stock hides the dish from the QR menu and stops ordering', async () => {
      const out = await ownerSend('patch', `/daily-preparation/${ctx.paneer.id}`, { manualOutOfStock: true, reason: 'Paneer ran out' });
      expect(out.status).toBe(200);
      expect(out.body.item).toMatchObject({ manualOutOfStock: true, outOfStockReason: 'Paneer ran out', dishAvailable: false });
      expect(out.body.item.variants.every((variant) => variant.available === false && variant.availableQuantity === 0)).toBe(true);

      const menu = await request(app).get(`/api/v1/public/qr/${ctx.token1}/menu`);
      const item = menu.body.categories[0].items.find((entry) => entry.id === ctx.paneer.id);
      expect(item.manualOutOfStock).toBe(true);
      expect(item.dishAvailable).toBe(false);

      const blocked = await request(app).post(`/api/v1/public/qr/${ctx.token1}/orders`).send({
        idempotencyKey: 'blocked-by-oos-1',
        items: [{ menuItemId: ctx.paneer.id, variantId: ctx.paneerHalf.id, quantity: 1 }],
      });
      expectError(blocked, 409, 'ITEM_UNAVAILABLE');

      const back = await ownerSend('patch', `/daily-preparation/${ctx.paneer.id}`, { manualOutOfStock: false });
      expect(back.status).toBe(200);
      expect(back.body.item).toMatchObject({ manualOutOfStock: false, outOfStockReason: '', dishAvailable: true });

      const auditTypes = (await PreparationAuditEvent.find({ menuItem: ctx.paneer.id }).lean()).map((event) => event.type);
      expect(auditTypes).toContain('OUT_OF_STOCK_SET');
      expect(auditTypes).toContain('OUT_OF_STOCK_CLEARED');
    });
  });

  /* ---------------------------------------------------------------------- */
  /*  Public QR ordering, stock reservation, idempotency                     */
  /* ---------------------------------------------------------------------- */

  describe('public QR ordering', () => {
    it('serves live availability and prices on the public menu', async () => {
      const res = await request(app).get(`/api/v1/public/qr/${ctx.token1}/menu`);
      expect(res.status).toBe(200);
      expect(res.body.tax).toEqual({ enabled: false, gstRegistered: false, pricesIncludeTax: false });
      expect(res.body.categories).toHaveLength(1);
      const items = res.body.categories[0].items;
      expect(items.map((item) => item.name)).toEqual(expect.arrayContaining(['Paneer Tikka', 'Dal Makhani', 'Masala Papad', 'Kheer', 'Nimbu Pani']));
      const paneer = items.find((item) => item.id === ctx.paneer.id);
      expect(paneer.variants.find((variant) => variant.id === ctx.paneerHalf.id)).toMatchObject({ pricePaise: 16000, available: true, availableQuantity: 5 });
      expect(paneer.variants.find((variant) => variant.id === ctx.paneerFull.id)).toMatchObject({ pricePaise: 30000, available: true, availableQuantity: 2 });
      const papad = items.find((item) => item.id === ctx.papad.id);
      expect(papad.variants[0]).toMatchObject({ pricePaise: 6000, available: true, availableQuantity: null });
    });

    it('strictly refuses price, payment, customer and unknown fields in guest orders', async () => {
      const baseItem = { menuItemId: ctx.kheer.id, variantId: ctx.kheer.variants[0].id, quantity: 1 };
      const cases = [
        { idempotencyKey: 'strict-check-001', items: [baseItem], phone: '9999999999' },
        { idempotencyKey: 'strict-check-002', items: [baseItem], email: 'guest@example.com' },
        { idempotencyKey: 'strict-check-003', items: [baseItem], totalPaise: 1 },
        { idempotencyKey: 'strict-check-004', items: [baseItem], isComp: true },
        { idempotencyKey: 'strict-check-005', items: [{ ...baseItem, pricePaise: 1 }] },
        { idempotencyKey: 'strict-check-006', items: [{ ...baseItem, state: 'SERVED' }] },
        { idempotencyKey: 'strict-check-007', items: [] },
        { idempotencyKey: 'strict-check-008', items: [{ ...baseItem, quantity: 0 }] },
        { idempotencyKey: 'strict-check-009', items: [{ ...baseItem, quantity: 100 }] },
        { idempotencyKey: 'short', items: [baseItem] },
        { idempotencyKey: 'strict-check-010', items: [{ ...baseItem, menuItemId: 'not-an-id' }] },
      ];
      for (const body of cases) {
        const res = await request(app).post(`/api/v1/public/qr/${ctx.token1}/orders`).send(body);
        expectError(res, 400, 'VALIDATION_ERROR');
      }
      expect(await Order.countDocuments({})).toBe(0);
    });

    it('places a guest order, reserves daily stock atomically and is idempotent on retry', async () => {
      const payload = {
        idempotencyKey: 'guest-order-0001',
        items: [{ menuItemId: ctx.paneer.id, variantId: ctx.paneerFull.id, quantity: 2, note: 'Less smoky' }],
        note: 'Table by the window',
      };
      const first = await request(app).post(`/api/v1/public/qr/${ctx.token1}/orders`).send(payload);
      expect(first.status).toBe(201);
      expect(first.body.reused).toBe(false);
      const order = first.body.order;
      expect(order).toMatchObject({ tableLabel: 'Table 1', totalPaise: 60000, taxPaise: 0, note: 'Table by the window' });
      expect(order.orderNumber).toMatch(/^FQ-\d{6}-\d{4}$/);
      expect(order.lines).toEqual([
        { name: 'Paneer Tikka', variantName: 'Full', quantity: 2, totalPaise: 60000, note: 'Less smoky' },
      ]);
      expect(Object.keys(first.body.order).sort()).toEqual(['createdAt', 'lines', 'note', 'orderId', 'orderNumber', 'tableLabel', 'taxPaise', 'totalPaise']);
      ctx.guestA = { id: order.orderId, orderNumber: order.orderNumber };

      const prep = await DailyPreparation.findOne({ businessDate: todayIso(), menuItem: ctx.paneer.id }).lean();
      expect(prep).toMatchObject({ preparedQuantity: 5, reservedQuantity: 4, remainingQuantity: 1 });

      const menu = await request(app).get(`/api/v1/public/qr/${ctx.token1}/menu`);
      const paneer = menu.body.categories[0].items.find((item) => item.id === ctx.paneer.id);
      expect(paneer.variants.find((variant) => variant.id === ctx.paneerFull.id)).toMatchObject({ available: false, availableQuantity: 0 });
      expect(paneer.variants.find((variant) => variant.id === ctx.paneerHalf.id)).toMatchObject({ available: true, availableQuantity: 1 });
      expect(paneer.dishAvailable).toBe(true);

      const retry = await request(app).post(`/api/v1/public/qr/${ctx.token1}/orders`).send(payload);
      expect(retry.status).toBe(200);
      expect(retry.body.reused).toBe(true);
      expect(retry.body.order.orderId).toBe(order.orderId);
      expect(retry.body.order.orderNumber).toBe(order.orderNumber);
      const afterRetry = await DailyPreparation.findOne({ businessDate: todayIso(), menuItem: ctx.paneer.id }).lean();
      expect(afterRetry).toMatchObject({ reservedQuantity: 4, remainingQuantity: 1 });
      expect(await Order.countDocuments({})).toBe(1);

      const reuseElsewhere = await request(app).post(`/api/v1/public/qr/${ctx.token2}/orders`).send(payload);
      expectError(reuseElsewhere, 409, 'IDEMPOTENCY_KEY_REUSED');
    });

    it('refuses orders beyond the remaining prepared quantity with a helpful message', async () => {
      const res = await request(app).post(`/api/v1/public/qr/${ctx.token1}/orders`).send({
        idempotencyKey: 'guest-order-0002',
        items: [{ menuItemId: ctx.paneer.id, variantId: ctx.paneerFull.id, quantity: 1 }],
      });
      expectError(res, 409, 'ITEM_UNAVAILABLE');
      expect(res.body.error.details).toMatchObject({ menuItemId: ctx.paneer.id, variantId: ctx.paneerFull.id });

      const half = await request(app).post(`/api/v1/public/qr/${ctx.token1}/orders`).send({
        idempotencyKey: 'guest-order-0002b',
        items: [{ menuItemId: ctx.paneer.id, variantId: ctx.paneerFull.id, quantity: 2 }],
      });
      expectError(half, 409, 'ITEM_UNAVAILABLE');
      expect(half.body.error.message).toMatch(/remain today|sold out/i);

      const unknownDish = await request(app).post(`/api/v1/public/qr/${ctx.token1}/orders`).send({
        idempotencyKey: 'guest-order-0002c',
        items: [{ menuItemId: new mongoose.Types.ObjectId().toString(), variantId: new mongoose.Types.ObjectId().toString(), quantity: 1 }],
      });
      expectError(unknownDish, 409, 'ITEM_UNAVAILABLE');

      expect(await Order.countDocuments({})).toBe(1);
      const prep = await DailyPreparation.findOne({ businessDate: todayIso(), menuItem: ctx.paneer.id }).lean();
      expect(prep).toMatchObject({ reservedQuantity: 4, remainingQuantity: 1 });
    });

    it('allows ordering untracked variants without touching stock', async () => {
      const res = await request(app).post(`/api/v1/public/qr/${ctx.token1}/orders`).send({
        idempotencyKey: 'guest-order-0003',
        items: [{ menuItemId: ctx.papad.id, variantId: ctx.papad.variants[0].id, quantity: 3 }],
      });
      expect(res.status).toBe(201);
      expect(res.body.order.totalPaise).toBe(18000);
      ctx.guestU = { id: res.body.order.orderId, orderNumber: res.body.order.orderNumber };
      const prep = await DailyPreparation.findOne({ businessDate: todayIso(), menuItem: ctx.papad.id }).lean();
      expect(prep).toMatchObject({ preparedQuantity: 0, reservedQuantity: 0, remainingQuantity: 0 });
      expect((await prepItem(ctx.papad.id)).variants[0]).toMatchObject({ available: true, availableQuantity: null });
    });

    it('never lets prepared quantity drop below what orders have reserved', async () => {
      const below = await ownerSend('patch', `/daily-preparation/${ctx.paneer.id}`, { preparedQuantity: 3 });
      expectError(below, 409, 'PREPARED_BELOW_RESERVED');
      expect(below.body.error.details).toMatchObject({ reservedQuantity: 4, stockUnit: 'pcs' });

      const atReserved = await ownerSend('patch', `/daily-preparation/${ctx.paneer.id}`, { preparedQuantity: 4 });
      expect(atReserved.status).toBe(200);
      expect(atReserved.body.item).toMatchObject({ preparedQuantity: 4, reservedQuantity: 4, remainingQuantity: 0, isOverridden: true });
      expect(atReserved.body.item.dishAvailable).toBe(false);

      const restored = await ownerSend('patch', `/daily-preparation/${ctx.paneer.id}`, { preparedQuantity: 5 });
      expect(restored.status).toBe(200);
      expect(restored.body.item).toMatchObject({ preparedQuantity: 5, reservedQuantity: 4, remainingQuantity: 1, dishAvailable: true });
    });

    it('refuses to delete a table that still has open tickets', async () => {
      const res = await ownerSend('delete', `/tables/${ctx.table1.id}`);
      expectError(res, 409, 'TABLE_HAS_OPEN_ORDERS');
    });
  });

  /* ---------------------------------------------------------------------- */
  /*  Employee API: roles, money-free payloads                               */
  /* ---------------------------------------------------------------------- */

  describe('employee API boundaries', () => {
    beforeAll(async () => {
      ctx.chef = (await staffLogin('CHEF01', '246810', 'CHEF')).body.token;
      ctx.waiter = (await staffLogin('WAIT01', '135790', 'WAITER')).body.token;
    });

    it('requires a valid employee bearer token (the owner cookie is not accepted)', async () => {
      expectError(await request(app).get('/api/v1/employee/orders/today'), 401, 'UNAUTHORIZED');
      expectError(await request(app).get('/api/v1/employee/orders/today').set('Authorization', 'Bearer garbage'), 401, 'UNAUTHORIZED');
      expectError(await ownerAgent.get('/api/v1/employee/orders/today'), 401, 'UNAUTHORIZED');
    });

    it('returns the waiter menu without any money, tax or payment fields', async () => {
      const res = await request(app).get('/api/v1/employee/menu').set('Authorization', `Bearer ${ctx.waiter}`);
      expect(res.status).toBe(200);
      expectNoMoneyKeys(res.body);
      expect(res.body.tax).toBeUndefined();
      expect(res.body.categories[0].items.length).toBe(5);
      const papad = res.body.categories[0].items.find((item) => item.id === ctx.papad.id);
      expect(papad.variants[0]).toEqual({
        id: ctx.papad.variants[0].id,
        name: 'Regular',
        consumptionAmount: 0,
        available: true,
        availableQuantity: null,
      });
      const paneer = res.body.categories[0].items.find((item) => item.id === ctx.paneer.id);
      expect(paneer.variants.find((variant) => variant.id === ctx.paneerFull.id)).toMatchObject({ available: false, availableQuantity: 0 });

      expectError(await request(app).get('/api/v1/employee/menu').set('Authorization', `Bearer ${ctx.chef}`), 403, 'FORBIDDEN');
    });

    it('returns money-free tickets and tables to both roles', async () => {
      for (const token of [ctx.waiter, ctx.chef]) {
        const orders = await request(app).get('/api/v1/employee/orders/today').set('Authorization', `Bearer ${token}`);
        expect(orders.status).toBe(200);
        expectNoMoneyKeys(orders.body);
        expect(orders.body.businessDate).toBe(todayIso());
        expect(orders.body.orders.length).toBe(2);
        const guestA = orders.body.orders.find((entry) => entry.id === ctx.guestA.id);
        expect(guestA).toMatchObject({ orderNumber: ctx.guestA.orderNumber, tableLabel: 'Table 1', kitchenStatus: 'NEW', source: 'QR_CUSTOMER' });
        expect(guestA.paymentStatus).toBeUndefined();
        expect(guestA.totals).toBeUndefined();
        expect(guestA.lines[0]).toMatchObject({ name: 'Paneer Tikka', variantName: 'Full', quantity: 2, state: 'NEW', note: 'Less smoky' });
        expect(guestA.lines[0].unitPricePaise).toBeUndefined();

        const tables = await request(app).get('/api/v1/employee/tables').set('Authorization', `Bearer ${token}`);
        expect(tables.status).toBe(200);
        expect(tables.body.tables.map((table) => table.label)).toEqual(['Table 1', 'Table 2']);
        expect(collectKeys(tables.body).has('publicUrl')).toBe(false);
        expect(collectKeys(tables.body).has('qrSvg')).toBe(false);
      }
    });

    it("returns the chef's preparation board without prices and lets only the chef adjust it", async () => {
      expectError(await request(app).get('/api/v1/employee/daily-preparation').set('Authorization', `Bearer ${ctx.waiter}`), 403, 'FORBIDDEN');
      expectError(await request(app).patch(`/api/v1/employee/daily-preparation/${ctx.kheer.id}`).set('Authorization', `Bearer ${ctx.waiter}`).send({ preparedQuantity: 8 }), 403, 'FORBIDDEN');

      const board = await request(app).get('/api/v1/employee/daily-preparation').set('Authorization', `Bearer ${ctx.chef}`);
      expect(board.status).toBe(200);
      expectNoMoneyKeys(board.body);
      expect(board.body.allowChefStockControl).toBe(true);
      const paneer = board.body.items.find((item) => item.menuItemId === ctx.paneer.id);
      expect(paneer.variants.find((variant) => variant.id === ctx.paneerFull.id)).toEqual({
        id: ctx.paneerFull.id,
        name: 'Full',
        consumptionAmount: 2,
        active: true,
        available: false,
        availableQuantity: 0,
      });

      const adjusted = await request(app)
        .patch(`/api/v1/employee/daily-preparation/${ctx.kheer.id}`)
        .set('Authorization', `Bearer ${ctx.chef}`)
        .send({ preparedQuantity: 9 });
      expect(adjusted.status).toBe(200);
      expectNoMoneyKeys(adjusted.body);
      expect(adjusted.body.changed).toBe(true);
      expect(adjusted.body.item).toMatchObject({ menuItemId: ctx.kheer.id, preparedQuantity: 9, remainingQuantity: 9, isOverridden: true });
      const audit = await PreparationAuditEvent.findOne({ menuItem: ctx.kheer.id, type: 'PREPARED_QTY_OVERRIDE' }).lean();
      expect(audit).toMatchObject({ actorType: 'STAFF', actorName: 'Imran Qureshi', newPreparedQuantity: 9 });

      // The owner can switch off chef stock control.
      expect((await ownerSend('put', '/settings', { allowChefStockControl: false })).status).toBe(200);
      const boardOff = await request(app).get('/api/v1/employee/daily-preparation').set('Authorization', `Bearer ${ctx.chef}`);
      expect(boardOff.body.allowChefStockControl).toBe(false);
      expectError(
        await request(app).patch(`/api/v1/employee/daily-preparation/${ctx.kheer.id}`).set('Authorization', `Bearer ${ctx.chef}`).send({ preparedQuantity: 10 }),
        403,
        'FORBIDDEN',
      );
      expect((await ownerSend('put', '/settings', { allowChefStockControl: true })).status).toBe(200);
      expect((await ownerSend('patch', `/daily-preparation/${ctx.kheer.id}`, { preparedQuantity: 10 })).status).toBe(200);
    });

    it('enforces role separation on manual orders, line edits and kitchen state changes', async () => {
      const manualBody = { tableId: ctx.table2.id, items: [{ menuItemId: ctx.kheer.id, variantId: ctx.kheer.variants[0].id, quantity: 1 }] };
      expectError(await request(app).post('/api/v1/employee/orders/manual').set('Authorization', `Bearer ${ctx.chef}`).send(manualBody), 403, 'FORBIDDEN');
      expectError(
        await request(app)
          .post('/api/v1/employee/orders/manual')
          .set('Authorization', `Bearer ${ctx.waiter}`)
          .send({ ...manualBody, totalPaise: 1 }),
        400,
        'VALIDATION_ERROR',
      );

      const order = await Order.findById(ctx.guestA.id);
      const line = order.lines[0];
      expectError(
        await request(app)
          .patch(`/api/v1/employee/orders/${order._id}/items/${line._id}/quantity`)
          .set('Authorization', `Bearer ${ctx.chef}`)
          .send({ quantity: 1 }),
        403,
        'FORBIDDEN',
      );
      expectError(
        await request(app)
          .patch(`/api/v1/employee/orders/${order._id}/items/${line._id}/status`)
          .set('Authorization', `Bearer ${ctx.waiter}`)
          .send({ state: 'PREPARING' }),
        409,
        'INVALID_STATE_TRANSITION',
      );
      expectError(
        await request(app)
          .patch(`/api/v1/employee/orders/${order._id}/items/${line._id}/status`)
          .set('Authorization', `Bearer ${ctx.chef}`)
          .send({ state: 'SERVED' }),
        409,
        'INVALID_STATE_TRANSITION',
      );
      expectError(
        await request(app)
          .patch(`/api/v1/employee/orders/${order._id}/items/${line._id}/status`)
          .set('Authorization', `Bearer ${ctx.chef}`)
          .send({ state: 'CANCELLED' }),
        400,
        'VALIDATION_ERROR',
      );
    });
  });

  /* ---------------------------------------------------------------------- */
  /*  Waiter manual order, pre-prep edit/cancel, audit + stock release       */
  /* ---------------------------------------------------------------------- */

  describe('waiter manual orders and pre-preparation edits', () => {
    it('places a waiter ticket on the shared pipeline', async () => {
      const payload = {
        tableId: ctx.table2.id,
        idempotencyKey: 'waiter-order-0001',
        items: [
          { menuItemId: ctx.dal.id, variantId: ctx.dal.variants[0].id, quantity: 2 },
          { menuItemId: ctx.paneer.id, variantId: ctx.paneerHalf.id, quantity: 1, note: 'Extra chutney' },
        ],
        note: 'Serve together',
      };
      const res = await request(app).post('/api/v1/employee/orders/manual').set('Authorization', `Bearer ${ctx.waiter}`).send(payload);
      expect(res.status).toBe(201);
      expectNoMoneyKeys(res.body);
      expect(res.body.reused).toBe(false);
      const order = res.body.order;
      expect(order).toMatchObject({ source: 'WAITER_MANUAL', tableLabel: 'Table 2', createdByName: 'Priya Nair', kitchenStatus: 'NEW', note: 'Serve together' });
      expect(order.lines).toHaveLength(2);
      ctx.waiterOrderId = order.id;
      ctx.dalLineId = order.lines.find((line) => line.menuItemId === ctx.dal.id).id;
      ctx.paneerLineId = order.lines.find((line) => line.menuItemId === ctx.paneer.id).id;

      const retry = await request(app).post('/api/v1/employee/orders/manual').set('Authorization', `Bearer ${ctx.waiter}`).send(payload);
      expect(retry.status).toBe(200);
      expect(retry.body.reused).toBe(true);
      expect(retry.body.order.id).toBe(order.id);

      const dalPrep = await DailyPreparation.findOne({ businessDate: todayIso(), menuItem: ctx.dal.id }).lean();
      expect(dalPrep).toMatchObject({ reservedQuantity: 2, remainingQuantity: 2 });
      const paneerPrep = await DailyPreparation.findOne({ businessDate: todayIso(), menuItem: ctx.paneer.id }).lean();
      expect(paneerPrep).toMatchObject({ reservedQuantity: 5, remainingQuantity: 0 });

      const ownerView = await ownerOrderById(order.id);
      expect(ownerView).toMatchObject({ source: 'WAITER_MANUAL', paymentStatus: 'UNPAID' });
      expect(ownerView.totals.totalPaise).toBe(62000); // 2 × 23000 + 1 × 16000
      expect(ownerView.createdByName).toBe('Priya Nair');

      // Inactive tables cannot receive manual orders.
      const created = await ownerSend('post', '/tables', { label: 'Inactive Table' });
      await ownerSend('patch', `/tables/${created.body.table.id}`, { active: false });
      const inactive = await request(app).post('/api/v1/employee/orders/manual').set('Authorization', `Bearer ${ctx.waiter}`).send({
        tableId: created.body.table.id,
        items: [{ menuItemId: ctx.kheer.id, variantId: ctx.kheer.variants[0].id, quantity: 1 }],
      });
      expect(inactive.status).toBe(409);
      expect(inactive.body.error.code).toBe('TABLE_UNAVAILABLE');
    });

    it('increases quantity within remaining stock, updates totals and writes an audit trail', async () => {
      const res = await request(app)
        .patch(`/api/v1/employee/orders/${ctx.waiterOrderId}/items/${ctx.dalLineId}/quantity`)
        .set('Authorization', `Bearer ${ctx.waiter}`)
        .send({ quantity: 3, reason: 'Guest is hungry' });
      expect(res.status).toBe(200);
      expectNoMoneyKeys(res.body);
      expect(res.body.changed).toBe(true);
      expect(res.body.order.lines.find((line) => line.id === ctx.dalLineId).quantity).toBe(3);

      const dalPrep = await DailyPreparation.findOne({ businessDate: todayIso(), menuItem: ctx.dal.id }).lean();
      expect(dalPrep).toMatchObject({ reservedQuantity: 3, remainingQuantity: 1 });
      const ownerView = await ownerOrderById(ctx.waiterOrderId);
      expect(ownerView.totals.totalPaise).toBe(85000); // 3 × 23000 + 16000
      const audit = await OrderAuditEvent.findOne({ order: ctx.waiterOrderId, type: 'ITEM_QTY_CHANGED' }).lean();
      expect(audit).toMatchObject({
        oldQuantity: 2,
        newQuantity: 3,
        removedQuantity: -1,
        originalQuantity: 2,
        actorType: 'STAFF',
        actorName: 'Priya Nair',
        reason: 'Guest is hungry',
      });
      expect(String(audit.itemLineId)).toBe(ctx.dalLineId);

      const noop = await request(app)
        .patch(`/api/v1/employee/orders/${ctx.waiterOrderId}/items/${ctx.dalLineId}/quantity`)
        .set('Authorization', `Bearer ${ctx.waiter}`)
        .send({ quantity: 3 });
      expect(noop.status).toBe(200);
      expect(noop.body.changed).toBe(false);
      expect(await OrderAuditEvent.countDocuments({ order: ctx.waiterOrderId, type: 'ITEM_QTY_CHANGED' })).toBe(1);
    });

    it('refuses an increase when stock has run out, leaving the ticket untouched', async () => {
      const res = await request(app)
        .patch(`/api/v1/employee/orders/${ctx.waiterOrderId}/items/${ctx.paneerLineId}/quantity`)
        .set('Authorization', `Bearer ${ctx.waiter}`)
        .send({ quantity: 2 });
      expectError(res, 409, 'ITEM_UNAVAILABLE');
      const paneerPrep = await DailyPreparation.findOne({ businessDate: todayIso(), menuItem: ctx.paneer.id }).lean();
      expect(paneerPrep).toMatchObject({ reservedQuantity: 5, remainingQuantity: 0 });
      expect((await ownerOrderById(ctx.waiterOrderId)).totals.totalPaise).toBe(85000);

      expectError(
        await request(app)
          .patch(`/api/v1/employee/orders/${ctx.waiterOrderId}/items/${ctx.dalLineId}/quantity`)
          .set('Authorization', `Bearer ${ctx.waiter}`)
          .send({ quantity: 100 }),
        400,
        'VALIDATION_ERROR',
      );
    });

    it('cancels a line once, releases stock once, records the cancellation and refuses repeats', async () => {
      const res = await request(app)
        .post(`/api/v1/employee/orders/${ctx.waiterOrderId}/items/${ctx.paneerLineId}/cancel`)
        .set('Authorization', `Bearer ${ctx.waiter}`)
        .send({ reason: 'Guest changed mind' });
      expect(res.status).toBe(200);
      expectNoMoneyKeys(res.body);
      expect(res.body.changed).toBe(true);
      const line = res.body.order.lines.find((entry) => entry.id === ctx.paneerLineId);
      expect(line.state).toBe('CANCELLED');
      expect(line.cancelledAt).toBeTruthy();
      expect(line.cancellation).toMatchObject({
        originalQuantity: 1,
        removedQuantity: 1,
        remainingQuantity: 0,
        byName: 'Priya Nair',
        reason: 'Guest changed mind',
      });

      const paneerPrep = await DailyPreparation.findOne({ businessDate: todayIso(), menuItem: ctx.paneer.id }).lean();
      expect(paneerPrep).toMatchObject({ reservedQuantity: 4, remainingQuantity: 1 });

      const ownerView = await ownerOrderById(ctx.waiterOrderId);
      expect(ownerView.totals.totalPaise).toBe(69000); // only 3 × 23000 remains
      expect(ownerView.lines.find((entry) => entry.id === ctx.paneerLineId).state).toBe('CANCELLED');

      const audit = await OrderAuditEvent.findOne({ order: ctx.waiterOrderId, type: 'ITEM_CANCELLED' }).lean();
      expect(audit).toMatchObject({ oldQuantity: 1, newQuantity: 0, removedQuantity: 1, actorName: 'Priya Nair', reason: 'Guest changed mind' });

      const repeat = await request(app)
        .post(`/api/v1/employee/orders/${ctx.waiterOrderId}/items/${ctx.paneerLineId}/cancel`)
        .set('Authorization', `Bearer ${ctx.waiter}`)
        .send({});
      expectError(repeat, 409, 'LINE_ALREADY_CANCELLED');
      const prepAfterRepeat = await DailyPreparation.findOne({ businessDate: todayIso(), menuItem: ctx.paneer.id }).lean();
      expect(prepAfterRepeat).toMatchObject({ reservedQuantity: 4, remainingQuantity: 1 });

      const editCancelled = await request(app)
        .patch(`/api/v1/employee/orders/${ctx.waiterOrderId}/items/${ctx.paneerLineId}/quantity`)
        .set('Authorization', `Bearer ${ctx.waiter}`)
        .send({ quantity: 2 });
      expectError(editCancelled, 409, 'LINE_ALREADY_CANCELLED');
    });
  });

  /* ---------------------------------------------------------------------- */
  /*  Kitchen / serving transitions                                          */
  /* ---------------------------------------------------------------------- */

  describe('kitchen and serving state machine', () => {
    it('runs NEW → PREPARING → READY (chef) → SERVED (waiter) with locks after preparation starts', async () => {
      const path = `/api/v1/employee/orders/${ctx.waiterOrderId}/items/${ctx.dalLineId}/status`;
      const send = (token, state) => request(app).patch(path).set('Authorization', `Bearer ${token}`).send({ state });

      const started = await send(ctx.chef, 'PREPARING');
      expect(started.status).toBe(200);
      expectNoMoneyKeys(started.body);
      expect(started.body.order.lines.find((line) => line.id === ctx.dalLineId)).toMatchObject({ state: 'PREPARING' });
      expect(started.body.order.kitchenStatus).toBe('PREPARING');

      // Waiter can no longer edit or cancel once the kitchen has started.
      expectError(
        await request(app)
          .patch(`/api/v1/employee/orders/${ctx.waiterOrderId}/items/${ctx.dalLineId}/quantity`)
          .set('Authorization', `Bearer ${ctx.waiter}`)
          .send({ quantity: 2 }),
        409,
        'KITCHEN_STARTED',
      );
      expectError(
        await request(app).post(`/api/v1/employee/orders/${ctx.waiterOrderId}/items/${ctx.dalLineId}/cancel`).set('Authorization', `Bearer ${ctx.waiter}`).send({}),
        409,
        'KITCHEN_STARTED',
      );

      // Separation of duties in both directions.
      expectError(await send(ctx.waiter, 'READY'), 409, 'INVALID_STATE_TRANSITION');
      expectError(await send(ctx.chef, 'SERVED'), 409, 'INVALID_STATE_TRANSITION');
      expectError(await send(ctx.chef, 'PREPARING'), 409, 'INVALID_STATE_TRANSITION');

      const ready = await send(ctx.chef, 'READY');
      expect(ready.status).toBe(200);
      expect(ready.body.order.kitchenStatus).toBe('READY');
      expectError(await send(ctx.chef, 'READY'), 409, 'INVALID_STATE_TRANSITION');

      const served = await send(ctx.waiter, 'SERVED');
      expect(served.status).toBe(200);
      expect(served.body.order.kitchenStatus).toBe('SERVED');
      expectNoMoneyKeys(served.body);
      expectError(await send(ctx.waiter, 'SERVED'), 409, 'INVALID_STATE_TRANSITION');
      expectError(await send(ctx.chef, 'READY'), 409, 'INVALID_STATE_TRANSITION');

      const audits = await OrderAuditEvent.find({ order: ctx.waiterOrderId, type: 'ITEM_STATUS_CHANGED' }).sort({ at: 1 }).lean();
      expect(audits.map((event) => [event.oldState, event.newState])).toEqual([
        ['NEW', 'PREPARING'],
        ['PREPARING', 'READY'],
        ['READY', 'SERVED'],
      ]);
      expect(audits[0]).toMatchObject({ actorName: 'Imran Qureshi' });
      expect(audits[2]).toMatchObject({ actorName: 'Priya Nair' });
    });
  });

  /* ---------------------------------------------------------------------- */
  /*  Owner settlement, sales, PDFs, overview                                */
  /* ---------------------------------------------------------------------- */

  describe('settlement, sales reports and PDFs', () => {
    it('creates owner manual tickets and validates strict payloads', async () => {
      const table3 = await ownerSend('post', '/tables', { label: 'Table 3' });
      expect(table3.status).toBe(201);
      ctx.table3 = table3.body.table;

      const c1 = await ownerSend('post', '/orders/manual', {
        tableId: ctx.table3.id,
        idempotencyKey: 'owner-order-0001',
        items: [{ menuItemId: ctx.dal.id, variantId: ctx.dal.variants[0].id, quantity: 1 }],
      });
      expect(c1.status).toBe(201);
      expect(c1.body.reused).toBe(false);
      expect(c1.body.order).toMatchObject({ source: 'OWNER_MANUAL', tableLabel: 'Table 3', createdByName: 'Asha Kapoor', paymentStatus: 'UNPAID' });
      expect(c1.body.order.totals.totalPaise).toBe(23000);
      ctx.ownerOrderC1 = c1.body.order;

      const replay = await ownerSend('post', '/orders/manual', {
        tableId: ctx.table3.id,
        idempotencyKey: 'owner-order-0001',
        items: [{ menuItemId: ctx.dal.id, variantId: ctx.dal.variants[0].id, quantity: 1 }],
      });
      expect(replay.status).toBe(200);
      expect(replay.body.reused).toBe(true);
      expect(replay.body.order.id).toBe(ctx.ownerOrderC1.id);

      expectError(
        await ownerSend('post', '/orders/manual', {
          tableId: ctx.table3.id,
          idempotencyKey: 'owner-order-bad',
          items: [{ menuItemId: ctx.dal.id, variantId: ctx.dal.variants[0].id, quantity: 1 }],
          paymentStatus: 'PAID',
        }),
        400,
        'VALIDATION_ERROR',
      );

      const c2 = await ownerSend('post', '/orders/manual', {
        tableId: ctx.table3.id,
        idempotencyKey: 'owner-order-0002',
        items: [{ menuItemId: ctx.kheer.id, variantId: ctx.kheer.variants[0].id, quantity: 2 }],
      });
      expect(c2.status).toBe(201);
      ctx.ownerOrderC2 = c2.body.order;
      expect(ctx.ownerOrderC2.totals.totalPaise).toBe(18000);

      const dalPrep = await DailyPreparation.findOne({ businessDate: todayIso(), menuItem: ctx.dal.id }).lean();
      expect(dalPrep).toMatchObject({ reservedQuantity: 4, remainingQuantity: 0 });
    });

    it('settles only the selected unpaid ticket IDs, atomically and idempotently', async () => {
      // Wrong table for the selected tickets.
      const mismatch = await ownerSend('post', '/orders/mark-paid', {
        tableId: ctx.table1.id,
        orderIds: [ctx.ownerOrderC1.id],
        paymentMethod: 'UPI',
      });
      expectError(mismatch, 409, 'ORDER_TABLE_MISMATCH');

      // Invalid inputs.
      expectError(await ownerSend('post', '/orders/mark-paid', { tableId: ctx.table3.id, orderIds: [], paymentMethod: 'UPI' }), 400, 'VALIDATION_ERROR');
      expectError(await ownerSend('post', '/orders/mark-paid', { tableId: ctx.table3.id, orderIds: [ctx.ownerOrderC1.id], paymentMethod: 'BITCOIN' }), 400, 'VALIDATION_ERROR');

      // Select only C1; C2 must stay unpaid and unchanged.
      const first = await ownerSend('post', '/orders/mark-paid', {
        tableId: ctx.table3.id,
        orderIds: [ctx.ownerOrderC1.id],
        paymentMethod: 'UPI',
      });
      expect(first.status).toBe(200);
      expect(first.body.alreadyPaid).toBe(false);
      expect(first.body.totalPaise).toBe(23000);
      expect(first.body.orders).toHaveLength(1);
      expect(first.body.orders[0]).toMatchObject({ id: ctx.ownerOrderC1.id, paymentStatus: 'PAID', paymentMethod: 'UPI' });
      expect(first.body.orders[0].paidAt).toBeTruthy();

      const c2After = await ownerOrderById(ctx.ownerOrderC2.id);
      expect(c2After.paymentStatus).toBe('UNPAID');
      expect(c2After.paymentMethod).toBeNull();

      let summary = await DailySalesSummary.findOne({ businessDate: todayIso() }).lean();
      expect(summary).toMatchObject({ collectedTotalPaise: 23000, paidOrderCount: 1, taxCollectedPaise: 0 });
      expect(summary.paymentTotals).toMatchObject({ UPI: 23000, CASH: 0, CARD: 0, OTHER: 0 });

      // Idempotent retry: same success shape, no double counting.
      const retry = await ownerSend('post', '/orders/mark-paid', {
        tableId: ctx.table3.id,
        orderIds: [ctx.ownerOrderC1.id],
        paymentMethod: 'UPI',
      });
      expect(retry.status).toBe(200);
      expect(retry.body.alreadyPaid).toBe(true);
      expect(retry.body.totalPaise).toBe(23000);
      summary = await DailySalesSummary.findOne({ businessDate: todayIso() }).lean();
      expect(summary).toMatchObject({ collectedTotalPaise: 23000, paidOrderCount: 1 });
      const dalSales = await DailyItemSales.findOne({ businessDate: todayIso(), itemKey: String(ctx.dal.id) }).lean();
      expect(dalSales).toMatchObject({ quantitySold: 1, salesPaise: 23000, itemNameSnapshot: 'Dal Makhani' });
      expect(await OrderAuditEvent.countDocuments({ order: ctx.ownerOrderC1.id, type: 'ORDER_PAID' })).toBe(1);

      // Mixed paid + unpaid selection is rejected entirely.
      const mixed = await ownerSend('post', '/orders/mark-paid', {
        tableId: ctx.table3.id,
        orderIds: [ctx.ownerOrderC1.id, ctx.ownerOrderC2.id],
        paymentMethod: 'CASH',
      });
      expectError(mixed, 409, 'ORDER_NOT_UNPAID');
      expect((await ownerOrderById(ctx.ownerOrderC2.id)).paymentStatus).toBe('UNPAID');

      // Another table's ticket cannot be added to the selection.
      const crossTable = await ownerSend('post', '/orders/mark-paid', {
        tableId: ctx.table1.id,
        orderIds: [ctx.guestA.id, ctx.ownerOrderC2.id],
        paymentMethod: 'CASH',
      });
      expectError(crossTable, 409, 'ORDER_TABLE_MISMATCH');

      // Paid tickets can no longer be edited or cancelled by staff.
      const c1 = await Order.findById(ctx.ownerOrderC1.id);
      expectError(
        await request(app)
          .patch(`/api/v1/employee/orders/${c1._id}/items/${c1.lines[0]._id}/quantity`)
          .set('Authorization', `Bearer ${ctx.waiter}`)
          .send({ quantity: 2 }),
        409,
        'ORDER_ALREADY_PAID',
      );
      expectError(
        await request(app)
          .post(`/api/v1/employee/orders/${c1._id}/items/${c1.lines[0]._id}/cancel`)
          .set('Authorization', `Bearer ${ctx.waiter}`)
          .send({}),
        409,
        'ORDER_ALREADY_PAID',
      );
    });

    it('keeps receipts behind payment and returns real PDFs', async () => {
      const unpaid = await ownerGetBinary(`/orders/${ctx.guestA.id}/receipt.pdf`);
      expect(unpaid.status).toBe(409);
      expect(JSON.parse(unpaid.body.toString('utf8')).error.code).toBe('RECEIPT_REQUIRES_PAYMENT');

      const paid = await ownerGetBinary(`/orders/${ctx.ownerOrderC1.id}/receipt.pdf`);
      expect(paid.status).toBe(200);
      expect(paid.headers['content-type']).toMatch(/application\/pdf/);
      expect(paid.headers['content-disposition']).toMatch(/attachment; filename="food-qr-receipt-FQ-/);
      expect(paid.body.subarray(0, 5).toString('utf8')).toBe('%PDF-');

      expect(await OrderAuditEvent.countDocuments({ order: ctx.ownerOrderC1.id, type: 'ORDER_PAID' })).toBe(1);
    });

    it('settles the remaining tickets and builds the correct TODAY sales picture', async () => {
      const settle = async (table, orderIds, paymentMethod) => {
        const res = await ownerSend('post', '/orders/mark-paid', { tableId: table.id, orderIds, paymentMethod });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        return res.body;
      };

      const c2 = await settle(ctx.table3, [ctx.ownerOrderC2.id], 'CASH');
      expect(c2.totalPaise).toBe(18000);

      const waiterTicket = await settle(ctx.table2, [ctx.waiterOrderId], 'CARD');
      expect(waiterTicket.totalPaise).toBe(69000);
      expect(waiterTicket.orders[0].totals.totalPaise).toBe(69000);

      const table1 = await settle(ctx.table1, [ctx.guestA.id, ctx.guestU.id], 'CASH');
      expect(table1.totalPaise).toBe(78000);
      expect(table1.orders).toHaveLength(2);
      expect(table1.orders.every((order) => order.paymentStatus === 'PAID' && order.paymentMethod === 'CASH')).toBe(true);

      const summary = await DailySalesSummary.findOne({ businessDate: todayIso() }).lean();
      expect(summary).toMatchObject({ collectedTotalPaise: 188000, paidOrderCount: 5, taxCollectedPaise: 0, discountTotalPaise: 0 });
      expect(summary.paymentTotals).toEqual({ CASH: 96000, UPI: 23000, CARD: 69000, OTHER: 0 });

      const dalSales = await DailyItemSales.findOne({ businessDate: todayIso(), itemKey: String(ctx.dal.id) }).lean();
      expect(dalSales).toMatchObject({ quantitySold: 4, salesPaise: 92000 }); // 1×23000 + 3×23000
      const paneerSales = await DailyItemSales.findOne({ businessDate: todayIso(), itemKey: String(ctx.paneer.id) }).lean();
      expect(paneerSales).toMatchObject({ quantitySold: 2, salesPaise: 60000 });
      const papadSales = await DailyItemSales.findOne({ businessDate: todayIso(), itemKey: String(ctx.papad.id) }).lean();
      expect(papadSales).toMatchObject({ quantitySold: 3, salesPaise: 18000 });
      const kheerSales = await DailyItemSales.findOne({ businessDate: todayIso(), itemKey: String(ctx.kheer.id) }).lean();
      expect(kheerSales).toMatchObject({ quantitySold: 2, salesPaise: 18000 });
    });

    it('serves the sales report with shares, Top 3 and Lowest 3 (including zero-sale dishes)', async () => {
      const res = await ownerGet('/sales?period=TODAY');
      expect(res.status).toBe(200);
      const report = res.body;
      expect(report).toMatchObject({ businessDate: todayIso(), period: 'TODAY', from: todayIso(), to: todayIso() });
      expect(report.totals).toEqual({
        collectedTotalPaise: 188000,
        paidOrderCount: 5,
        taxCollectedPaise: 0,
        discountTotalPaise: 0,
        totalUnits: 11,
        soldDishCount: 4,
        hasSales: true,
      });
      expect(report.paymentBreakdown).toEqual({ CASH: 96000, UPI: 23000, CARD: 69000, OTHER: 0 });
      expect(report.daily).toHaveLength(1);
      expect(report.daily[0]).toMatchObject({ businessDate: todayIso(), collectedTotalPaise: 188000, paidOrderCount: 5 });

      // Shares are percentages of total dish units (11): 2, 4, 3, 2 and an unsold active dish.
      const byName = Object.fromEntries(report.items.map((item) => [item.name, item]));
      expect(byName['Paneer Tikka']).toMatchObject({ quantitySold: 2, salesPaise: 60000, sharePercent: 18.18, zeroSales: false });
      expect(byName['Dal Makhani']).toMatchObject({ quantitySold: 4, salesPaise: 92000, sharePercent: 36.36 });
      expect(byName['Masala Papad']).toMatchObject({ quantitySold: 3, salesPaise: 18000, sharePercent: 27.27 });
      expect(byName['Kheer']).toMatchObject({ quantitySold: 2, salesPaise: 18000, sharePercent: 18.18 });
      expect(byName['Nimbu Pani']).toMatchObject({ quantitySold: 0, salesPaise: 0, sharePercent: 0, sold: false, zeroSales: true });
      expect(byName['Nimbu Pani'].active).toBe(true);

      expect(report.topSellers.map((item) => item.name)).toEqual(['Dal Makhani', 'Masala Papad', 'Paneer Tikka']);
      expect(report.lowestSellers.map((item) => item.name)).toEqual(['Nimbu Pani', 'Kheer', 'Paneer Tikka']);
      expect(report.lowestSellers[0]).toMatchObject({ quantitySold: 0, zeroSales: true });
      // A cancelled line never appears in sold quantities.
      expect(report.items.every((item) => item.name !== 'cancelled')).toBe(true);

      const shareSum = report.items.reduce((sum, item) => sum + item.sharePercent, 0);
      expect(shareSum).toBeGreaterThan(99.9);
      expect(shareSum).toBeLessThan(100.1);
      expect(report.notes.chart).toMatch(/percentage of total dish units/i);
      expect(report.notes.lowest).toMatch(/zero sales/i);
      expect(report.notes.collected).toMatch(/paid tickets only/i);
    });

    it('resolves every sales period and validates custom ranges', async () => {
      const today = todayIso();
      const [year, month, day] = today.split('-').map(Number);
      const pad = (value) => String(value).padStart(2, '0');
      const expectedFrom = {
        WEEKLY: (() => {
          const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
          const dt = new Date(Date.UTC(year, month - 1, day - ((dow + 6) % 7)));
          return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
        })(),
        MONTHLY: `${year}-${pad(month)}-01`,
        QUARTERLY: `${year}-${pad(Math.floor((month - 1) / 3) * 3 + 1)}-01`,
        HALF_YEARLY: `${year}-${month <= 6 ? '01' : '07'}-01`,
        YEARLY: `${year}-01-01`,
        LIFETIME: today,
      };
      for (const [period, from] of Object.entries(expectedFrom)) {
        const res = await ownerGet(`/sales?period=${period}`);
        expect(res.status, period).toBe(200);
        expect(res.body).toMatchObject({ period, from, to: today });
        expect(res.body.totals.collectedTotalPaise).toBe(188000);
      }

      const customToday = await ownerGet(`/sales?period=CUSTOM&from=${today}&to=${today}`);
      expect(customToday.status).toBe(200);
      expect(customToday.body).toMatchObject({ period: 'CUSTOM', from: today, to: today });
      expect(customToday.body.totals.collectedTotalPaise).toBe(188000);

      expectError(await ownerGet(`/sales?period=CUSTOM&from=${today}&to=${today}`.replace(today, '2020-01-01')), 200, undefined);
      const inverted = await ownerGet(`/sales?period=CUSTOM&from=2026-12-31&to=2026-01-01`);
      expectError(inverted, 400, 'INVALID_DATE_RANGE');
      const future = await ownerGet('/sales?period=CUSTOM&from=2026-01-01&to=2999-01-01');
      expectError(future, 400, 'FUTURE_DATE_RANGE');
      expectError(await ownerGet('/sales?period=CUSTOM&from=2026-01-01'), 400, 'INVALID_DATE_RANGE');
      expectError(await ownerGet('/sales?period=BOGUS'), 400, 'VALIDATION_ERROR');
    });

    it('renders the sales report PDF for the active range', async () => {
      const res = await ownerGetBinary('/sales/report.pdf?period=TODAY');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/application\/pdf/);
      expect(res.headers['content-disposition']).toMatch(/attachment; filename="food-qr-sales-.*\.pdf"/);
      expect(res.body.subarray(0, 5).toString('utf8')).toBe('%PDF-');

      const custom = await ownerGetBinary(`/sales/report.pdf?period=CUSTOM&from=${todayIso()}&to=${todayIso()}`);
      expect(custom.status).toBe(200);
      expect(custom.body.subarray(0, 5).toString('utf8')).toBe('%PDF-');

      const invalid = await ownerGetBinary('/sales/report.pdf?period=CUSTOM&from=2026-12-31&to=2026-01-01');
      expect(invalid.status).toBe(400);
    });

    it('reports a consistent overview for the business day', async () => {
      const res = await ownerGet('/overview');
      expect(res.status).toBe(200);
      expect(res.body.businessDate).toBe(todayIso());
      expect(res.body.sales).toEqual({
        collectedTotalPaise: 188000,
        outstandingTotalPaise: 0,
        paidOrderCount: 5,
        unpaidOrderCount: 0,
        orderCount: 5,
      });
      expect(res.body.kitchenCounts).toEqual({ NEW: 4, PREPARING: 0, READY: 0, SERVED: 1, CANCELLED: 0 });
      expect(res.body.unpaidOrders).toEqual([]);
      const tables = Object.fromEntries(res.body.tables.map((table) => [table.tableLabel, table]));
      expect(tables['Table 1']).toMatchObject({ paidCount: 2, unpaidCount: 0, paidTotalPaise: 78000, unpaidTotalPaise: 0, ticketCount: 2 });
      expect(tables['Table 2']).toMatchObject({ paidCount: 1, unpaidCount: 0, paidTotalPaise: 69000, ticketCount: 1 });
      expect(tables['Table 3']).toMatchObject({ paidCount: 2, unpaidCount: 0, paidTotalPaise: 41000, ticketCount: 2 });
      expect(res.body.preparation.totalActiveDishes).toBe(5);
      expect(res.body.preparation.soldOutCount).toBe(1);
      expect(res.body.preparation.lowStockCount).toBe(1);
      expect(res.body.preparation.lowStock[0]).toMatchObject({ menuItemId: ctx.paneer.id, name: 'Paneer Tikka', stockUnit: 'pcs', remainingQuantity: 1 });
    });
  });

  /* ---------------------------------------------------------------------- */
  /*  Realtime token, uploads, settings                                      */
  /* ---------------------------------------------------------------------- */

  describe('realtime tokens, uploads and settings', () => {
    it('issues role-scoped realtime channels and reports Ably as unconfigured in demo mode', async () => {
      const settings = await ownerGet('/settings');
      expect(settings.status).toBe(200);
      expect(settings.body.storage).toEqual({ configured: false, provider: 'cloudinary', demoPlaceholders: true });
      expect(settings.body.settings.features).toEqual({ ably: false, cloudinary: false });
      const settingsId = settings.body.settings.id;

      const ownerToken = await ownerAgent.post('/api/v1/realtime/token').send({});
      expect(ownerToken.status).toBe(200);
      expect(ownerToken.body).toEqual({ configured: false, tokenRequest: null, channel: `fq:${settingsId}:owner` });

      // The client cannot ask for a different role or channel.
      const spoofed = await request(app)
        .post('/api/v1/realtime/token')
        .set('Authorization', `Bearer ${ctx.waiter}`)
        .send({ channel: `fq:${settingsId}:owner`, capability: '{"*":["*"]}' });
      expect(spoofed.status).toBe(200);
      expect(spoofed.body.channel).toBe(`fq:${settingsId}:waiter`);

      const chefToken = await request(app).post('/api/v1/realtime/token').set('Authorization', `Bearer ${ctx.chef}`).send({});
      expect(chefToken.body.channel).toBe(`fq:${settingsId}:chef`);

      expectError(await request(app).post('/api/v1/realtime/token').send({}), 401, 'UNAUTHORIZED');
      expectError(await request(app).post('/api/v1/realtime/token').set('Authorization', 'Bearer nope').send({}), 401, 'UNAUTHORIZED');
    });

    it('explains that uploads need Cloudinary and only deletes inside the app folder prefix', async () => {
      expectError(await ownerSend('post', '/uploads/sign', { purpose: 'menu' }), 503, 'STORAGE_NOT_CONFIGURED');
      expectError(await ownerSend('post', '/uploads/sign', { purpose: 'evil' }), 400, 'VALIDATION_ERROR');
      expectError(await ownerSend('post', '/uploads/delete', { publicId: 'someone-else/image' }), 400, 'VALIDATION_ERROR');
      const demo = await ownerSend('post', '/uploads/delete', { publicId: 'food-qr/menu/demo' });
      expect(demo.status).toBe(200);
      expect(demo.body).toEqual({ deleted: false, demoMode: true });
    });

    it('rejects invalid settings values such as unknown fields or bad timezones', async () => {
      expectError(await ownerSend('put', '/settings', { timezone: 'Mars/Olympus' }), 400, 'VALIDATION_ERROR');
      expectError(await ownerSend('put', '/settings', { businessDayStartTime: '25:00' }), 400, 'VALIDATION_ERROR');
      expectError(await ownerSend('put', '/settings', { featureFlags: { anything: true } }), 400, 'VALIDATION_ERROR');
    });
  });

  /* ---------------------------------------------------------------------- */
  /*  GST / tax maths through the live API                                   */
  /* ---------------------------------------------------------------------- */

  describe('GST settings and tax snapshots', () => {
    it('validates GST settings before allowing them', async () => {
      expectError(await ownerSend('put', '/settings', { tax: { enabled: true, gstRegistered: false } }), 400, 'GST_NOT_REGISTERED');
      expectError(await ownerSend('put', '/settings', { tax: { enabled: true, gstRegistered: true, gstin: '' } }), 400, 'GSTIN_REQUIRED');
      expectError(await ownerSend('put', '/settings', { tax: { enabled: true, gstRegistered: true, gstin: 'NOTAGSTIN' } }), 400, 'VALIDATION_ERROR');
      // GST may be configured as "not registered" while disabled.
      const disabled = await ownerSend('put', '/settings', { tax: { enabled: false, gstRegistered: true } });
      expect(disabled.status).toBe(200);
      expect(disabled.body.settings.tax).toMatchObject({ enabled: false, gstRegistered: true });
    });

    it('adds GST extra when configured, freezes the snapshot per order and switches to inclusive cleanly', async () => {
      const enabled = await ownerSend('put', '/settings', {
        tax: { enabled: true, gstRegistered: true, gstin: '07abcde1234f1z5', pricesIncludeTax: false, taxType: 'CGST_SGST', defaultRateBps: 500 },
      });
      expect(enabled.status).toBe(200);
      expect(enabled.body.settings.tax).toMatchObject({ enabled: true, gstRegistered: true, gstin: '07ABCDE1234F1Z5', pricesIncludeTax: false, defaultRateBps: 500 });

      const gstCategory = await ownerSend('post', '/categories', { name: 'GST Dishes' });
      expect(gstCategory.status).toBe(201);
      const thali = await ownerSend('post', '/menu-items', {
        name: 'Special Thali',
        category: gstCategory.body.category.id,
        stockUnit: 'pcs',
        standardDailyPreparedQuantity: 10,
        variants: [{ name: 'Regular', pricePaise: 20000, consumptionAmount: 1 }],
      });
      expect(thali.status).toBe(201);
      ctx.thali = thali.body.item;

      const table4 = await ownerSend('post', '/tables', { label: 'Table 4' });
      expect(table4.status).toBe(201);
      ctx.table4 = table4.body.table;
      const token4 = ctx.table4.publicUrl.split('/q/').pop();

      // Public menu advertises tax treatment (prices are tax-exclusive).
      const publicMenu = await request(app).get(`/api/v1/public/qr/${token4}/menu`);
      expect(publicMenu.body.tax).toEqual({ enabled: true, gstRegistered: true, pricesIncludeTax: false });

      const exclusiveOrder = await request(app).post(`/api/v1/public/qr/${token4}/orders`).send({
        idempotencyKey: 'gst-order-0001',
        items: [{ menuItemId: ctx.thali.id, variantId: ctx.thali.variants[0].id, quantity: 2 }],
      });
      expect(exclusiveOrder.status).toBe(201);
      expect(exclusiveOrder.body.order).toMatchObject({ totalPaise: 42000, taxPaise: 2000 });
      const gId = exclusiveOrder.body.order.orderId;
      const gView = await ownerOrderById(gId);
      expect(gView.totals).toMatchObject({ subtotalPaise: 40000, taxablePaise: 40000, taxPaise: 2000, totalPaise: 42000 });
      expect(gView.taxSnapshot).toMatchObject({
        enabled: true,
        gstRegistered: true,
        gstin: '07ABCDE1234F1Z5',
        pricesIncludeTax: false,
        taxType: 'CGST_SGST',
        defaultRateBps: 500,
        label: 'GST extra (CGST + SGST)',
      });
      expect(gView.lines[0]).toMatchObject({ unitPricePaise: 20000, taxRateBps: 500, taxablePaise: 40000, taxPaise: 2000, totalPaise: 42000 });

      const paid = await ownerSend('post', '/orders/mark-paid', { tableId: ctx.table4.id, orderIds: [gId], paymentMethod: 'CASH' });
      expect(paid.status).toBe(200);
      const summary = await DailySalesSummary.findOne({ businessDate: todayIso() }).lean();
      expect(summary).toMatchObject({ collectedTotalPaise: 230000, paidOrderCount: 6, taxCollectedPaise: 2000 });

      const receipt = await ownerGetBinary(`/orders/${gId}/receipt.pdf`);
      expect(receipt.status).toBe(200);
      expect(receipt.body.subarray(0, 5).toString('utf8')).toBe('%PDF-');

      // Switch to tax-inclusive prices: tax is back-calculated out of the menu price.
      const inclusive = await ownerSend('put', '/settings', { tax: { pricesIncludeTax: true } });
      expect(inclusive.status).toBe(200);
      const inclusiveOrder = await request(app).post(`/api/v1/public/qr/${token4}/orders`).send({
        idempotencyKey: 'gst-order-0002',
        items: [{ menuItemId: ctx.thali.id, variantId: ctx.thali.variants[0].id, quantity: 2 }],
      });
      expect(inclusiveOrder.status).toBe(201);
      expect(inclusiveOrder.body.order).toMatchObject({ totalPaise: 40000, taxPaise: 1905 });
      const hView = await ownerOrderById(inclusiveOrder.body.order.orderId);
      expect(hView.totals).toMatchObject({ taxablePaise: 38095, taxPaise: 1905, totalPaise: 40000 });
      expect(hView.taxSnapshot).toMatchObject({ pricesIncludeTax: true, label: 'GST included (CGST + SGST)' });
      expect(hView.lines[0]).toMatchObject({ taxRateBps: 500, taxablePaise: 38095, taxPaise: 1905, totalPaise: 40000 });

      // Turning GST off does not rewrite existing orders; new orders are tax-free.
      expect((await ownerSend('put', '/settings', { tax: { enabled: false } })).status).toBe(200);
      const stillFrozen = await ownerOrderById(gId);
      expect(stillFrozen.totals.totalPaise).toBe(42000);
      expect(stillFrozen.taxSnapshot.enabled).toBe(true);

      const taxFree = await request(app).post(`/api/v1/public/qr/${token4}/orders`).send({
        idempotencyKey: 'gst-order-0003',
        items: [{ menuItemId: ctx.thali.id, variantId: ctx.thali.variants[0].id, quantity: 1 }],
      });
      expect(taxFree.status).toBe(201);
      expect(taxFree.body.order).toMatchObject({ totalPaise: 20000, taxPaise: 0 });
      const iView = await ownerOrderById(taxFree.body.order.orderId);
      expect(iView.taxSnapshot.enabled).toBe(false);
      expect(iView.lines[0]).toMatchObject({ taxRateBps: 0, taxPaise: 0, taxablePaise: 20000, totalPaise: 20000 });

      // An untaxed receipt title is chosen from the order snapshot, not current settings.
      const untaxedReceipt = await ownerGetBinary(`/orders/${gId}/receipt.pdf`);
      expect(untaxedReceipt.status).toBe(200);
    });
  });

  /* ---------------------------------------------------------------------- */
  /*  Owner password change, lockout and logout                              */
  /* ---------------------------------------------------------------------- */

  describe('owner password, lockout and logout', () => {
    it('changes the password, revokes other sessions and re-issues the current one', async () => {
      const otherAgent = request.agent(app);
      const otherLogin = await otherAgent.post('/api/v1/auth/owner/login').send({ email: 'owner@example.com', password: 'OwnerPass!2345' });
      expect(otherLogin.status).toBe(200);
      expect((await otherAgent.get('/api/v1/auth/owner/me')).status).toBe(200);

      const wrong = await ownerAuth('post', '/owner/password', { currentPassword: 'NopeNope!2345', newPassword: 'NewOwnerPass!3456' });
      expectError(wrong, 400, 'INVALID_CURRENT_PASSWORD');

      const changed = await ownerAuth('post', '/owner/password', { currentPassword: 'OwnerPass!2345', newPassword: 'NewOwnerPass!3456' });
      expect(changed.status).toBe(200);
      expect(changed.body.owner.email).toBe('owner@example.com');
      captureCsrf(changed);

      // Other browsers holding the old session are signed out.
      expectError(await otherAgent.get('/api/v1/auth/owner/me'), 401, 'UNAUTHORIZED');
      // This browser has a fresh valid session.
      expect((await ownerAgent.get('/api/v1/auth/owner/me')).status).toBe(200);
      // Old password no longer works, new one does.
      expectError(await request(app).post('/api/v1/auth/owner/login').send({ email: 'owner@example.com', password: 'OwnerPass!2345' }), 401, 'UNAUTHORIZED');
      expect((await request(app).post('/api/v1/auth/owner/login').send({ email: 'owner@example.com', password: 'NewOwnerPass!3456' })).status).toBe(200);

      // A fresh session still needs the refreshed CSRF token for mutations.
      expect((await ownerSend('put', '/settings', { phone: '011-4000-1000' })).status).toBe(200);
    });

    it('locks the owner after repeated failures and recovers after the lock expires', async () => {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const res = await request(app).post('/api/v1/auth/owner/login').send({ email: 'owner@example.com', password: 'WrongPassword!9' });
        expectError(res, 401, 'UNAUTHORIZED');
      }
      const locked = await request(app).post('/api/v1/auth/owner/login').send({ email: 'owner@example.com', password: 'NewOwnerPass!3456' });
      expectError(locked, 423, 'ACCOUNT_LOCKED');

      // Simulate the 15 minute lock passing.
      await Owner.updateOne({ email: 'owner@example.com' }, { $set: { failedAttempts: 0, lockedUntil: null } });
      expect((await request(app).post('/api/v1/auth/owner/login').send({ email: 'owner@example.com', password: 'NewOwnerPass!3456' })).status).toBe(200);
    });

    it('logs out by clearing the session cookies', async () => {
      const logout = await ownerAuth('post', '/owner/logout');
      expect(logout.status).toBe(200);
      expect(logout.body.ok).toBe(true);
      expectError(await ownerAgent.get('/api/v1/auth/owner/me'), 401, 'UNAUTHORIZED');
      expectError(await ownerGet('/settings'), 401, 'UNAUTHORIZED');
    });
  });
});
