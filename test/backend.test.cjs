'use strict';

const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');
const { createServer } = require('node:http');
const { openDatabase } = require('../server/db.cjs');
const { createApiServer } = require('../server/api.cjs');
const { provisionOwner, verifyPassword } = require('../server/auth.cjs');
const { loadConfig } = require('../server/config.cjs');

const resources = [];

afterEach(() => {
  while (resources.length) {
    const resource = resources.pop();
    if (resource.server) resource.server.close();
    if (resource.database) resource.database.close();
  }
});

function testConfig(overrides = {}) {
  return {
    appEnv: 'test',
    host: '127.0.0.1',
    port: 0,
    publicOrigin: 'http://127.0.0.1',
    databasePath: ':memory:',
    sessionSecret: 'test-secret-with-more-than-thirty-two-bytes',
    sessionTtlSeconds: 3600,
    secureCookies: false,
    ...overrides
  };
}

async function makeApi({ clock, config = testConfig() } = {}) {
  const database = openDatabase(':memory:');
  const server = createApiServer({ database, config, clock });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  resources.push({ database, server });
  const address = server.address();
  const origin = `http://127.0.0.1:${address.port}`;
  config.publicOrigin = origin;
  return { database, server, origin };
}

async function request(origin, route, options = {}) {
  return fetch(`${origin}${route}`, options);
}

async function createOwner(database, email = 'owner@example.com', password = 'correct-horse-battery-staple') {
  await provisionOwner(database, email, password);
}

async function loginOwner(origin) {
  const response = await request(origin, '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ email: 'owner@example.com', password: 'correct-horse-battery-staple' })
  });
  const body = await response.json();
  return {
    cookie: response.headers.get('set-cookie').split(';')[0],
    csrfToken: body.csrfToken
  };
}

function paymentHeaders(origin, session) {
  return {
    'content-type': 'application/json',
    origin,
    cookie: session.cookie,
    'x-csrf-token': session.csrfToken
  };
}

test('initial migration creates constrained business schema with foreign keys', () => {
  const database = openDatabase(':memory:');
  resources.push({ database });

  assert.equal(database.prepare('PRAGMA user_version').get().user_version, 2);
  assert.equal(database.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  const tables = new Set(database.prepare(`
    SELECT name FROM sqlite_master WHERE type = 'table'
  `).all().map(row => row.name));
  for (const name of [
    'owners', 'sessions', 'customers', 'suppliers', 'products',
    'sales_invoices', 'sales_invoice_lines', 'purchase_bills',
    'customer_payments', 'supplier_payments',
    'customer_payment_allocations', 'supplier_payment_allocations',
    'customer_ledger_entries', 'supplier_ledger_entries',
    'production_records', 'stock_movements', 'orders', 'order_lines',
    'document_sequences', 'idempotency_keys', 'reversals', 'audit_events',
    'owner_app_state'
  ]) {
    assert.ok(tables.has(name), `expected table ${name}`);
  }
});

test('owner provisioning hashes passwords and refuses a second owner', async () => {
  const database = openDatabase(':memory:');
  resources.push({ database });

  await createOwner(database);
  const stored = database.prepare('SELECT email, password_hash FROM owners').get();
  assert.equal(stored.email, 'owner@example.com');
  assert.notEqual(stored.password_hash, 'correct-horse-battery-staple');
  assert.equal(await verifyPassword('correct-horse-battery-staple', stored.password_hash), true);
  assert.equal(await verifyPassword('wrong-password', stored.password_hash), false);
  await assert.rejects(
    provisionOwner(database, 'another@example.com', 'another-secure-password'),
    error => error.code === 'OWNER_ALREADY_PROVISIONED'
  );
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM owners').get().count, 1);
});

test('payment schema accepts only the four approved methods and stores minor units', async () => {
  const database = openDatabase(':memory:');
  resources.push({ database });
  await createOwner(database);
  database.prepare(`
    INSERT INTO customers (id, owner_id, name, created_at, updated_at)
    VALUES ('customer-1', 1, 'Test customer', '2026-12-13T00:00:00Z', '2026-12-13T00:00:00Z')
  `).run();

  const insertPayment = database.prepare(`
    INSERT INTO customer_payments
      (id, owner_id, customer_id, document_number, payment_date, amount_paisa,
       payment_method, status, idempotency_key, created_at)
    VALUES (?, 1, 'customer-1', ?, '2026-12-13', 100, ?, 'posted', ?, '2026-12-13T00:00:00Z')
  `);
  for (const [index, method] of ['JazzCash', 'Bank Transfer', 'Easypaisa', 'Cash'].entries()) {
    insertPayment.run(`pay-${index}`, `REC-${index}`, method, `key-${index}`);
  }
  assert.throws(
    () => insertPayment.run('pay-invalid', 'REC-invalid', 'Cheque', 'key-invalid'),
    /CHECK constraint failed/
  );
  assert.equal(database.prepare('SELECT SUM(amount_paisa) AS total FROM customer_payments').get().total, 400);
});

test('owner routes require a valid authenticated session and logout revokes it', async () => {
  const { database, origin } = await makeApi();
  await createOwner(database);

  const blocked = await request(origin, '/api/owner/profile');
  assert.equal(blocked.status, 401);
  assert.equal(blocked.headers.get('cache-control'), 'no-store');

  const login = await request(origin, '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ email: 'OWNER@example.com', password: 'correct-horse-battery-staple' })
  });
  assert.equal(login.status, 200);
  const loginBody = await login.json();
  assert.equal(loginBody.authenticated, true);
  assert.equal(loginBody.owner.email, 'owner@example.com');
  assert.match(login.headers.get('set-cookie'), /HttpOnly/);
  assert.match(login.headers.get('set-cookie'), /SameSite=Strict/);
  const cookie = login.headers.get('set-cookie').split(';')[0];

  const profile = await request(origin, '/api/owner/profile', { headers: { cookie } });
  assert.equal(profile.status, 200);
  assert.deepEqual(await profile.json(), { owner: { email: 'owner@example.com' } });

  const badLogout = await request(origin, '/api/auth/logout', {
    method: 'POST',
    headers: { cookie, origin }
  });
  assert.equal(badLogout.status, 403);

  const logout = await request(origin, '/api/auth/logout', {
    method: 'POST',
    headers: { cookie, origin, 'x-csrf-token': loginBody.csrfToken }
  });
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);

  const revoked = await request(origin, '/api/owner/profile', { headers: { cookie } });
  assert.equal(revoked.status, 401);
});

test('owner app state sync requires auth and CSRF, persists snapshots, and rejects stale revisions', async () => {
  const { database, origin } = await makeApi();
  await createOwner(database);

  const unauthenticated = await request(origin, '/api/owner/state');
  assert.equal(unauthenticated.status, 401);

  const session = await loginOwner(origin);
  const empty = await request(origin, '/api/owner/state', { headers: { cookie: session.cookie } });
  assert.equal(empty.status, 200);
  assert.deepEqual(await empty.json(), { revision: 0, state: null, updatedAt: null });

  const state = {
    lang: 'en',
    theme: 'dark',
    bills: [{ id: 'AMS-1', kind: 'sale' }],
    parties: [{ id: 'P-1', name: 'Customer' }],
    products: [{ id: 'I-1', name: 'Item' }],
    payments: [{ id: 'REC-1', amount: 25000 }],
    setup: true
  };
  const headers = paymentHeaders(origin, session);
  const missingCsrf = await request(origin, '/api/owner/state', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', origin, cookie: session.cookie },
    body: JSON.stringify({ expectedRevision: 0, state })
  });
  assert.equal(missingCsrf.status, 403);

  const saved = await request(origin, '/api/owner/state', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ expectedRevision: 0, state })
  });
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).revision, 1);

  const loaded = await request(origin, '/api/owner/state', { headers: { cookie: session.cookie } });
  assert.deepEqual((await loaded.json()).state, state);

  const stale = await request(origin, '/api/owner/state', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ expectedRevision: 0, state: { ...state, bills: [] } })
  });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).revision, 1);
  const unchanged = database.prepare('SELECT revision, state_json FROM owner_app_state WHERE owner_id = 1').get();
  assert.equal(unchanged.revision, 1);
  assert.deepEqual(JSON.parse(unchanged.state_json), state);

  const invalidState = await request(origin, '/api/owner/state', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ expectedRevision: 1, state: { ...state, parties: {} } })
  });
  assert.equal(invalidState.status, 400);
});

test('same-origin server serves the app shell and only allowlisted static assets', async () => {
  const { origin } = await makeApi();
  const home = await request(origin, '/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type'), /text\/html/);
  assert.match(home.headers.get('content-security-policy'), /connect-src 'self'/);
  assert.match(await home.text(), /id="ownerAccount"/);

  const stylesheet = await request(origin, '/styles.css?v=42');
  assert.equal(stylesheet.status, 200);
  assert.match(stylesheet.headers.get('content-type'), /text\/css/);
  const serviceWorker = await request(origin, '/sw.js');
  assert.equal(serviceWorker.status, 200);
  assert.match(serviceWorker.headers.get('content-type'), /javascript/);
  assert.match(await stylesheet.text(), /\.owner-login-form/);

  const privateSource = await request(origin, '/server/auth.cjs');
  assert.equal(privateSource.status, 404);
  const companyIcon = await request(origin, '/ams_company_logo.png');
  assert.equal(companyIcon.status, 200);
  const duplicateIcon = await request(origin, '/icon.png');
  assert.equal(duplicateIcon.status, 404);
});

test('sales invoice posts exact totals and ledger debit, then accepts receipt allocation', async () => {
  const { database, origin } = await makeApi();
  await createOwner(database);
  const session = await loginOwner(origin);
  database.prepare(`
    INSERT INTO customers (id, owner_id, name, created_at, updated_at)
    VALUES ('customer-1', 1, 'Customer One', '2026-12-13', '2026-12-13')
  `).run();
  database.prepare(`
    INSERT INTO products (id, owner_id, name, created_at, updated_at)
    VALUES ('product-1', 1, 'Product One', '2026-12-13', '2026-12-13')
  `).run();

  const invoiceBody = {
    customerId: 'customer-1',
    documentNumber: 'INV-POST-1',
    invoiceDate: '2026-12-13',
    dueDate: '2026-12-20',
    discountPaisa: 100,
    additionalChargesPaisa: 50,
    idempotencyKey: 'invoice-key-1',
    lines: [{
      productId: 'product-1',
      description: 'Product One',
      quantityMilli: 1500,
      unit: 'kg',
      unitRatePaisa: 1001
    }]
  };
  const noCsrf = await request(origin, '/api/owner/sales-invoices', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, cookie: session.cookie },
    body: JSON.stringify(invoiceBody)
  });
  assert.equal(noCsrf.status, 403);

  const invalidDiscount = await request(origin, '/api/owner/sales-invoices', {
    method: 'POST',
    headers: paymentHeaders(origin, session),
    body: JSON.stringify({ ...invoiceBody, discountPaisa: 2000 })
  });
  assert.equal(invalidDiscount.status, 400);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM sales_invoices').get().count, 0);

  const missingProduct = await request(origin, '/api/owner/sales-invoices', {
    method: 'POST',
    headers: paymentHeaders(origin, session),
    body: JSON.stringify({
      ...invoiceBody,
      documentNumber: 'INV-MISSING-PRODUCT',
      idempotencyKey: 'invoice-missing-product',
      lines: [{ ...invoiceBody.lines[0], productId: 'missing-product' }]
    })
  });
  assert.equal(missingProduct.status, 400);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM sales_invoices').get().count, 0);

  const response = await request(origin, '/api/owner/sales-invoices', {
    method: 'POST',
    headers: paymentHeaders(origin, session),
    body: JSON.stringify(invoiceBody)
  });
  assert.equal(response.status, 201);
  const posted = await response.json();
  assert.equal(posted.invoice.subtotalPaisa, 1502);
  assert.equal(posted.invoice.totalPaisa, 1452);
  const invoiceId = posted.invoice.id;
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM sales_invoice_lines').get().count, 1);
  const ledger = database.prepare(`
    SELECT debit_paisa, credit_paisa, source_type, source_id
    FROM customer_ledger_entries
  `).get();
  assert.equal(ledger.debit_paisa, 1452);
  assert.equal(ledger.credit_paisa, 0);
  assert.equal(ledger.source_type, 'sales-invoice');
  assert.equal(ledger.source_id, invoiceId);

  const replay = await request(origin, '/api/owner/sales-invoices', {
    method: 'POST',
    headers: paymentHeaders(origin, session),
    body: JSON.stringify(invoiceBody)
  });
  assert.equal(replay.status, 201);
  assert.deepEqual(await replay.json(), posted);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM customer_ledger_entries').get().count, 1);

  const receipt = await request(origin, '/api/owner/customer-payments', {
    method: 'POST',
    headers: paymentHeaders(origin, session),
    body: JSON.stringify({
      customerId: 'customer-1',
      documentNumber: 'REC-INV-1',
      paymentDate: '2026-12-14',
      amountPaisa: 1000,
      paymentMethod: 'Cash',
      idempotencyKey: 'receipt-for-invoice-1',
      allocations: [{ invoiceId, amountPaisa: 1000 }]
    })
  });
  assert.equal(receipt.status, 201);
  assert.equal(
    database.prepare(`
      SELECT total_paisa - (
        SELECT SUM(amount_paisa) FROM customer_payment_allocations
        WHERE owner_id = sales_invoices.owner_id AND invoice_id = sales_invoices.id
      ) AS outstanding
      FROM sales_invoices WHERE id = ?
    `).get(invoiceId).outstanding,
    452
  );
});

test('customer receipt posts independently, allocates safely, and replays idempotently', async () => {
  const { database, origin } = await makeApi();
  await createOwner(database);
  const session = await loginOwner(origin);
  database.prepare(`
    INSERT INTO customers (id, owner_id, name, created_at, updated_at)
    VALUES ('customer-1', 1, 'Customer One', '2026-12-13', '2026-12-13')
  `).run();
  database.prepare(`
    INSERT INTO sales_invoices
      (id, owner_id, customer_id, document_number, invoice_date, status,
       subtotal_paisa, total_paisa, created_at, posted_at)
    VALUES ('invoice-1', 1, 'customer-1', 'INV-1', '2026-12-13', 'posted',
            700, 700, '2026-12-13T00:00:00Z', '2026-12-13T00:00:00Z')
  `).run();

  const body = {
    customerId: 'customer-1',
    documentNumber: 'REC-1',
    paymentDate: '2026-12-13',
    amountPaisa: 1000,
    paymentMethod: 'Cash',
    idempotencyKey: 'receipt-key-1',
    allocations: [{ invoiceId: 'invoice-1', amountPaisa: 600 }]
  };
  const first = await request(origin, '/api/owner/customer-payments', {
    method: 'POST', headers: paymentHeaders(origin, session), body: JSON.stringify(body)
  });
  assert.equal(first.status, 201);
  const firstResult = await first.json();
  assert.equal(firstResult.payment.amountAllocatedPaisa, 600);
  assert.equal(firstResult.payment.amountUnallocatedPaisa, 400);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM customer_payments').get().count, 1);
  assert.equal(database.prepare('SELECT amount_paisa FROM customer_payment_allocations').get().amount_paisa, 600);
  const customerLedgerEntry = database.prepare(
    'SELECT debit_paisa, credit_paisa FROM customer_ledger_entries'
  ).get();
  assert.equal(customerLedgerEntry.debit_paisa, 0);
  assert.equal(customerLedgerEntry.credit_paisa, 1000);

  const replay = await request(origin, '/api/owner/customer-payments', {
    method: 'POST', headers: paymentHeaders(origin, session), body: JSON.stringify(body)
  });
  assert.equal(replay.status, 201);
  assert.deepEqual(await replay.json(), firstResult);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM customer_ledger_entries').get().count, 1);

  const changedRequest = await request(origin, '/api/owner/customer-payments', {
    method: 'POST',
    headers: paymentHeaders(origin, session),
    body: JSON.stringify({ ...body, amountPaisa: 1100 })
  });
  assert.equal(changedRequest.status, 409);
});

test('purchase bill posts supplier payable without receiving stock, then accepts voucher allocation', async () => {
  const { database, origin } = await makeApi();
  await createOwner(database);
  const session = await loginOwner(origin);
  database.prepare(`
    INSERT INTO suppliers (id, owner_id, name, created_at, updated_at)
    VALUES ('supplier-1', 1, 'Supplier One', '2026-12-13', '2026-12-13')
  `).run();
  database.prepare(`
    INSERT INTO products (id, owner_id, name, created_at, updated_at)
    VALUES ('product-1', 1, 'Product One', '2026-12-13', '2026-12-13')
  `).run();

  const purchaseBody = {
    supplierId: 'supplier-1',
    documentNumber: 'PUR-POST-1',
    purchaseDate: '2026-12-13',
    dueDate: '2026-12-20',
    discountPaisa: 100,
    additionalChargesPaisa: 50,
    idempotencyKey: 'purchase-key-1',
    lines: [{
      productId: 'product-1',
      description: 'Product One',
      quantityMilli: 1500,
      unit: 'kg',
      unitRatePaisa: 1001
    }]
  };
  const noCsrf = await request(origin, '/api/owner/purchase-bills', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, cookie: session.cookie },
    body: JSON.stringify(purchaseBody)
  });
  assert.equal(noCsrf.status, 403);

  const response = await request(origin, '/api/owner/purchase-bills', {
    method: 'POST',
    headers: paymentHeaders(origin, session),
    body: JSON.stringify(purchaseBody)
  });
  assert.equal(response.status, 201);
  const posted = await response.json();
  assert.equal(posted.purchaseBill.subtotalPaisa, 1502);
  assert.equal(posted.purchaseBill.totalPaisa, 1452);
  assert.equal(posted.purchaseBill.receivedAt, null);
  const purchaseBillId = posted.purchaseBill.id;
  const ledger = database.prepare(`
    SELECT debit_paisa, credit_paisa, source_type, source_id
    FROM supplier_ledger_entries
  `).get();
  assert.equal(ledger.debit_paisa, 0);
  assert.equal(ledger.credit_paisa, 1452);
  assert.equal(ledger.source_type, 'purchase-bill');
  assert.equal(ledger.source_id, purchaseBillId);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM stock_movements').get().count, 0);

  const replay = await request(origin, '/api/owner/purchase-bills', {
    method: 'POST',
    headers: paymentHeaders(origin, session),
    body: JSON.stringify(purchaseBody)
  });
  assert.equal(replay.status, 201);
  assert.deepEqual(await replay.json(), posted);

  const voucher = await request(origin, '/api/owner/supplier-payments', {
    method: 'POST',
    headers: paymentHeaders(origin, session),
    body: JSON.stringify({
      supplierId: 'supplier-1',
      documentNumber: 'VCH-PUR-1',
      paymentDate: '2026-12-14',
      amountPaisa: 600,
      paymentMethod: 'Bank Transfer',
      idempotencyKey: 'voucher-for-purchase-1',
      allocations: [{ purchaseBillId, amountPaisa: 500 }]
    })
  });
  assert.equal(voucher.status, 201);
  assert.equal(
    database.prepare(`
      SELECT total_paisa - (
        SELECT SUM(amount_paisa) FROM supplier_payment_allocations
        WHERE owner_id = purchase_bills.owner_id
          AND purchase_bill_id = purchase_bills.id
      ) AS outstanding
      FROM purchase_bills WHERE id = ?
    `).get(purchaseBillId).outstanding,
    952
  );
});

test('supplier voucher posts as a separate payable debit with explicit allocation', async () => {
  const { database, origin } = await makeApi();
  await createOwner(database);
  const session = await loginOwner(origin);
  database.prepare(`
    INSERT INTO suppliers (id, owner_id, name, created_at, updated_at)
    VALUES ('supplier-1', 1, 'Supplier One', '2026-12-13', '2026-12-13')
  `).run();
  database.prepare(`
    INSERT INTO purchase_bills
      (id, owner_id, supplier_id, document_number, purchase_date, status,
       subtotal_paisa, total_paisa, created_at, posted_at)
    VALUES ('purchase-1', 1, 'supplier-1', 'PUR-1', '2026-12-13', 'posted',
            1500, 1500, '2026-12-13T00:00:00Z', '2026-12-13T00:00:00Z')
  `).run();

  const response = await request(origin, '/api/owner/supplier-payments', {
    method: 'POST',
    headers: paymentHeaders(origin, session),
    body: JSON.stringify({
      supplierId: 'supplier-1',
      documentNumber: 'VCH-1',
      paymentDate: '2026-12-13',
      amountPaisa: 1000,
      paymentMethod: 'Bank Transfer',
      idempotencyKey: 'voucher-key-1',
      allocations: [{ purchaseBillId: 'purchase-1', amountPaisa: 800 }]
    })
  });
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.equal(result.payment.amountUnallocatedPaisa, 200);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM supplier_payments').get().count, 1);
  assert.equal(database.prepare('SELECT amount_paisa FROM supplier_payment_allocations').get().amount_paisa, 800);
  const supplierLedgerEntry = database.prepare(
    'SELECT debit_paisa, credit_paisa FROM supplier_ledger_entries'
  ).get();
  assert.equal(supplierLedgerEntry.debit_paisa, 1000);
  assert.equal(supplierLedgerEntry.credit_paisa, 0);
});

test('payment validation failures roll back all writes and mutation requires CSRF', async () => {
  const { database, origin } = await makeApi();
  await createOwner(database);
  const session = await loginOwner(origin);
  database.prepare(`
    INSERT INTO customers (id, owner_id, name, created_at, updated_at)
    VALUES ('customer-1', 1, 'Customer One', '2026-12-13', '2026-12-13')
  `).run();
  database.prepare(`
    INSERT INTO sales_invoices
      (id, owner_id, customer_id, document_number, invoice_date, status,
       subtotal_paisa, total_paisa, created_at, posted_at)
    VALUES ('invoice-1', 1, 'customer-1', 'INV-1', '2026-12-13', 'posted',
            500, 500, '2026-12-13T00:00:00Z', '2026-12-13T00:00:00Z')
  `).run();
  const body = {
    customerId: 'customer-1',
    documentNumber: 'REC-OVER',
    paymentDate: '2026-12-13',
    amountPaisa: 1000,
    paymentMethod: 'JazzCash',
    idempotencyKey: 'receipt-over',
    allocations: [{ invoiceId: 'invoice-1', amountPaisa: 600 }]
  };
  const noCsrf = await request(origin, '/api/owner/customer-payments', {
    method: 'POST',
    headers: { ...paymentHeaders(origin, session), 'x-csrf-token': '' },
    body: JSON.stringify(body)
  });
  assert.equal(noCsrf.status, 403);

  const overAllocation = await request(origin, '/api/owner/customer-payments', {
    method: 'POST', headers: paymentHeaders(origin, session), body: JSON.stringify(body)
  });
  assert.equal(overAllocation.status, 409);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM customer_payments').get().count, 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM customer_ledger_entries').get().count, 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM idempotency_keys').get().count, 0);
});

test('invalid credentials are generic and login attempts are rate limited', async () => {
  const { database, origin } = await makeApi({ clock: () => 1_800_000_000 });
  await createOwner(database);
  let lastResponse;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    lastResponse = await request(origin, '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email: 'owner@example.com', password: 'not-the-password' })
    });
  }

  assert.equal(lastResponse.status, 429);
  assert.match((await lastResponse.json()).error, /Too many/);
  const blocked = await request(origin, '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ email: 'owner@example.com', password: 'correct-horse-battery-staple' })
  });
  assert.equal(blocked.status, 429);
});

test('cross-origin sign-in and public registration are rejected', async () => {
  const { database, origin } = await makeApi();
  await createOwner(database);
  const crossOrigin = await request(origin, '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://attacker.invalid' },
    body: JSON.stringify({ email: 'owner@example.com', password: 'correct-horse-battery-staple' })
  });
  assert.equal(crossOrigin.status, 403);
  const registration = await request(origin, '/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({})
  });
  assert.equal(registration.status, 404);
});

test('expired sessions do not authorize owner access', async () => {
  let now = 1_800_000_000;
  const { database, origin } = await makeApi({ clock: () => now });
  await createOwner(database);
  const login = await request(origin, '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ email: 'owner@example.com', password: 'correct-horse-battery-staple' })
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  now += 3601;
  const expired = await request(origin, '/api/owner/profile', { headers: { cookie } });
  assert.equal(expired.status, 401);
});

test('production configuration requires HTTPS and secure cookies', () => {
  assert.throws(() => loadConfig({
    APP_ENV: 'production',
    PUBLIC_ORIGIN: 'http://business.example',
    SESSION_SECRET: 'test-secret-with-more-than-thirty-two-bytes'
  }), /HTTPS/);

  const config = loadConfig({
    APP_ENV: 'production',
    PUBLIC_ORIGIN: 'https://business.example',
    SESSION_SECRET: 'test-secret-with-more-than-thirty-two-bytes'
  });
  assert.equal(config.secureCookies, true);
});
