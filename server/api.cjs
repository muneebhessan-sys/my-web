'use strict';

const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes, randomUUID } = require('node:crypto');
const {
  createCsrfToken,
  createSession,
  findSession,
  hashPassword,
  normalizeEmail,
  readCookie,
  safeEqualText,
  sha256,
  verifyPassword
} = require('./auth.cjs');

const RATE_WINDOW_SECONDS = 15 * 60;
const RATE_LIMIT_FAILURES = 5;
const MAX_BODY_BYTES = 1024 * 1024;
const SESSION_COOKIE = 'ams_session';
const PAYMENT_METHODS = new Set(['JazzCash', 'Bank Transfer', 'Easypaisa', 'Cash']);
const WEB_ROOT = path.resolve(__dirname, '..');
const STATIC_FILES = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['styles.css', 'text/css; charset=utf-8'],
  ['app.js', 'text/javascript; charset=utf-8'],
  ['sw.js', 'text/javascript; charset=utf-8'],
  ['manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
  ['ams_company_logo.png', 'image/png']
]);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function createApiServer({ database, config, clock = () => Math.floor(Date.now() / 1000) }) {
  const dummyPasswordHash = hashPassword(randomBytes(32).toString('hex'));
  return http.createServer((request, response) => {
    routeRequest(request, response).catch(error => {
      if (error instanceof HttpError) {
        sendJson(response, error.status, { error: error.message });
        return;
      }
      console.error('[ams-api] request failed:', error && error.name ? error.name : 'Error');
      sendJson(response, 500, { error: 'The request could not be completed.' });
    });
  });

  async function routeRequest(request, response) {
    const url = new URL(request.url, config.publicOrigin);
    applySecurityHeaders(response, !url.pathname.startsWith('/api/'));
    const nowSeconds = clock();

    if (request.method === 'GET' && url.pathname === '/api/health') {
      sendJson(response, 200, { status: 'ok' });
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/auth/login') {
      assertSameOrigin(request, config);
      const body = await readJsonBody(request);
      const email = normalizeEmail(body.email);
      const password = body.password;
      if (!email || email.length > 254 || typeof password !== 'string' || password.length > 1024) {
        sendJson(response, 400, { error: 'Enter valid sign-in details.' });
        return;
      }

      const attemptKeys = createAttemptKeys(request, email);
      if (isRateLimited(database, attemptKeys, nowSeconds)) {
        sendJson(response, 429, { error: 'Too many sign-in attempts. Try again later.' });
        return;
      }

      const owner = database.prepare('SELECT id, email, password_hash FROM owners WHERE email = ? COLLATE NOCASE').get(email);
      const passwordValid = owner
        ? await verifyPassword(password, owner.password_hash)
        : await verifyPassword(password, await dummyPasswordHash);
      if (!owner || !passwordValid) {
        const blocked = recordFailure(database, attemptKeys, nowSeconds);
        sendJson(response, blocked ? 429 : 401, {
          error: blocked ? 'Too many sign-in attempts. Try again later.' : 'Invalid email or password.'
        });
        return;
      }

      clearAttempts(database, attemptKeys);
      const session = createSession(database, owner.id, config, nowSeconds);
      response.setHeader('Set-Cookie', session.cookie);
      sendJson(response, 200, {
        authenticated: true,
        owner: { email: owner.email },
        csrfToken: session.csrfToken,
        expiresAt: session.expiresAt
      });
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/auth/session') {
      const session = findSession(database, request, nowSeconds);
      if (!session) {
        sendJson(response, 200, { authenticated: false });
        return;
      }
      sendJson(response, 200, {
        authenticated: true,
        owner: { email: session.email },
        csrfToken: createCsrfToken(session.token, config.sessionSecret)
      });
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/owner/profile') {
      const session = findSession(database, request, nowSeconds);
      if (!session) {
        sendJson(response, 401, { error: 'Authentication required.' });
        return;
      }
      sendJson(response, 200, { owner: { email: session.email } });
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/owner/state') {
      const session = findSession(database, request, nowSeconds);
      if (!session) {
        sendJson(response, 401, { error: 'Authentication required.' });
        return;
      }
      const row = database.prepare(`
        SELECT revision, state_json, updated_at
        FROM owner_app_state
        WHERE owner_id = ?
      `).get(session.ownerId);
      sendJson(response, 200, row
        ? { revision: row.revision, state: JSON.parse(row.state_json), updatedAt: row.updated_at }
        : { revision: 0, state: null, updatedAt: null });
      return;
    }

    if (request.method === 'PUT' && url.pathname === '/api/owner/state') {
      assertSameOrigin(request, config);
      const session = findSession(database, request, nowSeconds);
      if (!session) {
        sendJson(response, 401, { error: 'Authentication required.' });
        return;
      }
      const csrfToken = createCsrfToken(session.token, config.sessionSecret);
      if (!safeEqualText(request.headers['x-csrf-token'], csrfToken)) {
        sendJson(response, 403, { error: 'Request verification failed.' });
        return;
      }

      const body = await readJsonBody(request);
      if (!Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0) {
        throw new HttpError(400, 'expectedRevision must be a non-negative integer.');
      }
      const stateJson = JSON.stringify(normalizeOwnerAppState(body.state));
      database.exec('BEGIN IMMEDIATE');
      let result;
      try {
        const row = database.prepare(`
          SELECT revision FROM owner_app_state WHERE owner_id = ?
        `).get(session.ownerId);
        const currentRevision = row?.revision || 0;
        if (body.expectedRevision !== currentRevision) {
          result = { status: 409, body: { error: 'Owner data changed on another device.', revision: currentRevision } };
        } else {
          const revision = currentRevision + 1;
          const updatedAt = new Date(nowSeconds * 1000).toISOString();
          database.prepare(`
            INSERT INTO owner_app_state (owner_id, revision, state_json, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(owner_id) DO UPDATE SET
              revision = excluded.revision,
              state_json = excluded.state_json,
              updated_at = excluded.updated_at
          `).run(session.ownerId, revision, stateJson, updatedAt);
          result = { status: 200, body: { revision, updatedAt } };
        }
        database.exec('COMMIT');
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
      sendJson(response, result.status, result.body);
      return;
    }

    if (request.method === 'POST' && (
      url.pathname === '/api/owner/customer-payments' ||
      url.pathname === '/api/owner/supplier-payments'
    )) {
      assertSameOrigin(request, config);
      const session = findSession(database, request, nowSeconds);
      if (!session) {
        sendJson(response, 401, { error: 'Authentication required.' });
        return;
      }
      const csrfToken = createCsrfToken(session.token, config.sessionSecret);
      if (!safeEqualText(request.headers['x-csrf-token'], csrfToken)) {
        sendJson(response, 403, { error: 'Request verification failed.' });
        return;
      }

      const body = await readJsonBody(request);
      const isCustomerPayment = url.pathname.endsWith('/customer-payments');
      const payment = normalizePayment(body, isCustomerPayment);
      const operation = isCustomerPayment ? 'customer-payment' : 'supplier-payment';
      const requestHash = sha256(JSON.stringify(payment));
      const responseBody = postPayment(database, {
        ownerId: session.ownerId,
        operation,
        payment,
        requestHash,
        nowSeconds
      });
      sendJson(response, responseBody.status, responseBody.body);
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/owner/sales-invoices') {
      assertSameOrigin(request, config);
      const session = findSession(database, request, nowSeconds);
      if (!session) {
        sendJson(response, 401, { error: 'Authentication required.' });
        return;
      }
      const csrfToken = createCsrfToken(session.token, config.sessionSecret);
      if (!safeEqualText(request.headers['x-csrf-token'], csrfToken)) {
        sendJson(response, 403, { error: 'Request verification failed.' });
        return;
      }

      const invoice = normalizeSalesInvoice(await readJsonBody(request));
      const result = postSalesInvoice(database, {
        ownerId: session.ownerId,
        invoice,
        requestHash: sha256(JSON.stringify(invoice)),
        nowSeconds
      });
      sendJson(response, result.status, result.body);
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/owner/purchase-bills') {
      assertSameOrigin(request, config);
      const session = findSession(database, request, nowSeconds);
      if (!session) {
        sendJson(response, 401, { error: 'Authentication required.' });
        return;
      }
      const csrfToken = createCsrfToken(session.token, config.sessionSecret);
      if (!safeEqualText(request.headers['x-csrf-token'], csrfToken)) {
        sendJson(response, 403, { error: 'Request verification failed.' });
        return;
      }

      const purchase = normalizePurchaseBill(await readJsonBody(request));
      const result = postPurchaseBill(database, {
        ownerId: session.ownerId,
        purchase,
        requestHash: sha256(JSON.stringify(purchase)),
        nowSeconds
      });
      sendJson(response, result.status, result.body);
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/auth/logout') {
      assertSameOrigin(request, config);
      const session = findSession(database, request, nowSeconds);
      response.setHeader('Set-Cookie', expiredSessionCookie(config));
      if (!session) {
        response.writeHead(204);
        response.end();
        return;
      }
      const suppliedToken = request.headers['x-csrf-token'];
      const expectedToken = createCsrfToken(session.token, config.sessionSecret);
      if (!safeEqualText(suppliedToken, expectedToken)) {
        sendJson(response, 403, { error: 'Request verification failed.' });
        return;
      }
      database.prepare('UPDATE sessions SET revoked_at = ? WHERE session_hash = ? AND revoked_at IS NULL')
        .run(nowSeconds, session.sessionHash);
      response.writeHead(204);
      response.end();
      return;
    }

    if (url.pathname.startsWith('/api/')) {
      sendJson(response, 404, { error: 'API route not found.' });
      return;
    }

    if (await serveStaticFile(request, response, url.pathname)) return;
    sendJson(response, 404, { error: 'Route not found.' });
  }
}

function normalizeOwnerAppState(value) {
  if (!value || Array.isArray(value) || typeof value !== 'object') {
    throw new HttpError(400, 'state must be an object.');
  }
  for (const collection of ['bills', 'parties', 'products', 'payments']) {
    if (!Array.isArray(value[collection])) {
      throw new HttpError(400, `state.${collection} must be an array.`);
    }
    if (value[collection].length > 10000) {
      throw new HttpError(400, `state.${collection} has too many records.`);
    }
    if (value[collection].some(record => !record || Array.isArray(record) || typeof record !== 'object')) {
      throw new HttpError(400, `state.${collection} must contain objects.`);
    }
  }
  return value;
}

function normalizePayment(body, isCustomerPayment) {
  const partyId = requiredText(
    body[isCustomerPayment ? 'customerId' : 'supplierId'],
    isCustomerPayment ? 'customerId' : 'supplierId',
    100
  );
  const documentNumber = requiredText(body.documentNumber, 'documentNumber', 64);
  const paymentDate = requiredDate(body.paymentDate, 'paymentDate');
  const amountPaisa = requiredPositiveInteger(body.amountPaisa, 'amountPaisa');
  if (!PAYMENT_METHODS.has(body.paymentMethod)) {
    throw new HttpError(400, 'Payment method is not supported.');
  }

  const idempotencyKey = requiredText(body.idempotencyKey, 'idempotencyKey', 128);
  const referenceNumber = optionalText(body.referenceNumber, 'referenceNumber', 128);
  const notes = optionalText(body.notes, 'notes', 2000);
  const rawAllocations = body.allocations === undefined ? [] : body.allocations;
  if (!Array.isArray(rawAllocations) || rawAllocations.length > 100) {
    throw new HttpError(400, 'allocations must be an array of at most 100 entries.');
  }

  const targetIdKey = isCustomerPayment ? 'invoiceId' : 'purchaseBillId';
  const allocations = rawAllocations.map((allocation, index) => {
    if (!allocation || typeof allocation !== 'object' || Array.isArray(allocation)) {
      throw new HttpError(400, `allocations[${index}] must be an object.`);
    }
    return {
      targetId: requiredText(allocation[targetIdKey], `allocations[${index}].${targetIdKey}`, 100),
      amountPaisa: requiredPositiveInteger(allocation.amountPaisa, `allocations[${index}].amountPaisa`)
    };
  });
  if (new Set(allocations.map(allocation => allocation.targetId)).size !== allocations.length) {
    throw new HttpError(400, 'An allocation target may appear only once.');
  }
  const amountAllocatedPaisa = allocations.reduce((sum, allocation) => sum + allocation.amountPaisa, 0);
  if (!Number.isSafeInteger(amountAllocatedPaisa) || amountAllocatedPaisa > amountPaisa) {
    throw new HttpError(400, 'Allocations cannot exceed the payment amount.');
  }

  return {
    partyId,
    documentNumber,
    paymentDate,
    amountPaisa,
    paymentMethod: body.paymentMethod,
    idempotencyKey,
    referenceNumber,
    notes,
    allocations,
    amountAllocatedPaisa
  };
}

function normalizeSalesInvoice(body) {
  const customerId = requiredText(body.customerId, 'customerId', 100);
  const documentNumber = requiredText(body.documentNumber, 'documentNumber', 64);
  const invoiceDate = requiredDate(body.invoiceDate, 'invoiceDate');
  const dueDate = body.dueDate === undefined || body.dueDate === null || body.dueDate === ''
    ? null
    : requiredDate(body.dueDate, 'dueDate');
  if (dueDate && dueDate < invoiceDate) {
    throw new HttpError(400, 'dueDate cannot be earlier than invoiceDate.');
  }
  const idempotencyKey = requiredText(body.idempotencyKey, 'idempotencyKey', 128);
  const notes = optionalText(body.notes, 'notes', 2000);
  const lines = normalizeDocumentLines(body.lines, false);
  const totals = calculateDocumentTotals(body, lines, 'Invoice');

  return {
    customerId,
    documentNumber,
    invoiceDate,
    dueDate,
    idempotencyKey,
    notes,
    lines,
    ...totals
  };
}

function normalizePurchaseBill(body) {
  const supplierId = requiredText(body.supplierId, 'supplierId', 100);
  const documentNumber = requiredText(body.documentNumber, 'documentNumber', 64);
  const purchaseDate = requiredDate(body.purchaseDate, 'purchaseDate');
  const dueDate = body.dueDate === undefined || body.dueDate === null || body.dueDate === ''
    ? null
    : requiredDate(body.dueDate, 'dueDate');
  if (dueDate && dueDate < purchaseDate) {
    throw new HttpError(400, 'dueDate cannot be earlier than purchaseDate.');
  }
  const idempotencyKey = requiredText(body.idempotencyKey, 'idempotencyKey', 128);
  const notes = optionalText(body.notes, 'notes', 2000);
  const lines = normalizeDocumentLines(body.lines, true);
  const totals = calculateDocumentTotals(body, lines, 'Purchase');

  return {
    supplierId,
    documentNumber,
    purchaseDate,
    dueDate,
    idempotencyKey,
    notes,
    lines,
    ...totals
  };
}

function normalizeDocumentLines(rawLines, productRequired) {
  if (!Array.isArray(rawLines) || rawLines.length === 0 || rawLines.length > 100) {
    throw new HttpError(400, 'lines must contain between 1 and 100 entries.');
  }

  return rawLines.map((line, index) => {
    if (!line || typeof line !== 'object' || Array.isArray(line)) {
      throw new HttpError(400, `lines[${index}] must be an object.`);
    }
    const quantityMilli = requiredPositiveInteger(line.quantityMilli, `lines[${index}].quantityMilli`);
    const unitRatePaisa = requiredNonNegativeInteger(line.unitRatePaisa, `lines[${index}].unitRatePaisa`);
    const lineAmountMilliPaisa = BigInt(quantityMilli) * BigInt(unitRatePaisa);
    const lineTotalPaisaBigInt = (lineAmountMilliPaisa + 500n) / 1000n;
    if (lineTotalPaisaBigInt > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new HttpError(400, `lines[${index}] total is too large.`);
    }
    return {
      productId: productRequired
        ? requiredText(line.productId, `lines[${index}].productId`, 100)
        : optionalText(line.productId, `lines[${index}].productId`, 100),
      description: requiredText(line.description, `lines[${index}].description`, 500),
      quantityMilli,
      unit: requiredText(line.unit, `lines[${index}].unit`, 32),
      unitRatePaisa,
      lineTotalPaisa: Number(lineTotalPaisaBigInt)
    };
  });
}

function calculateDocumentTotals(body, lines, label) {
  const subtotalPaisa = lines.reduce((sum, line) => sum + line.lineTotalPaisa, 0);
  if (!Number.isSafeInteger(subtotalPaisa)) {
    throw new HttpError(400, `${label} subtotal is too large.`);
  }
  const discountPaisa = body.discountPaisa === undefined
    ? 0
    : requiredNonNegativeInteger(body.discountPaisa, 'discountPaisa');
  const additionalChargesPaisa = body.additionalChargesPaisa === undefined
    ? 0
    : requiredNonNegativeInteger(body.additionalChargesPaisa, 'additionalChargesPaisa');
  if (discountPaisa > subtotalPaisa) {
    throw new HttpError(400, 'discountPaisa cannot exceed the document subtotal.');
  }
  const totalPaisa = subtotalPaisa - discountPaisa + additionalChargesPaisa;
  if (!Number.isSafeInteger(totalPaisa) || totalPaisa <= 0) {
    throw new HttpError(400, `${label} total must be a positive safe integer in paisa.`);
  }
  return { subtotalPaisa, discountPaisa, additionalChargesPaisa, totalPaisa };
}

function postSalesInvoice(database, { ownerId, invoice, requestHash, nowSeconds }) {
  const operation = 'sales-invoice';
  database.exec('BEGIN IMMEDIATE');
  try {
    const existing = database.prepare(`
      SELECT request_hash, response_json
      FROM idempotency_keys
      WHERE owner_id = ? AND operation = ? AND idempotency_key = ?
    `).get(ownerId, operation, invoice.idempotencyKey);
    if (existing) {
      if (existing.request_hash !== requestHash) {
        throw new HttpError(409, 'Idempotency key was already used for a different request.');
      }
      database.exec('COMMIT');
      return JSON.parse(existing.response_json);
    }

    const customer = database.prepare(`
      SELECT id FROM customers WHERE owner_id = ? AND id = ? AND is_archived = 0
    `).get(ownerId, invoice.customerId);
    if (!customer) throw new HttpError(404, 'The selected customer was not found or is archived.');

    const duplicateDocument = database.prepare(`
      SELECT 1 FROM sales_invoices WHERE owner_id = ? AND document_number = ?
    `).get(ownerId, invoice.documentNumber);
    if (duplicateDocument) throw new HttpError(409, 'Document number is already in use.');

    const productExists = database.prepare(`
      SELECT 1 FROM products WHERE owner_id = ? AND id = ? AND is_archived = 0
    `);
    for (const line of invoice.lines) {
      if (line.productId && !productExists.get(ownerId, line.productId)) {
        throw new HttpError(400, 'An invoice line references a product that was not found or is archived.');
      }
    }

    const invoiceId = `invoice_${randomUUID()}`;
    const createdAt = new Date(nowSeconds * 1000).toISOString();
    database.prepare(`
      INSERT INTO sales_invoices
        (id, owner_id, customer_id, document_number, invoice_date, due_date, status,
         subtotal_paisa, discount_paisa, additional_charges_paisa, total_paisa,
         notes, idempotency_key, created_at, posted_at)
      VALUES (?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      invoiceId, ownerId, invoice.customerId, invoice.documentNumber, invoice.invoiceDate,
      invoice.dueDate, invoice.subtotalPaisa, invoice.discountPaisa,
      invoice.additionalChargesPaisa, invoice.totalPaisa, invoice.notes,
      invoice.idempotencyKey, createdAt, createdAt
    );

    const insertLine = database.prepare(`
      INSERT INTO sales_invoice_lines
        (id, owner_id, invoice_id, product_id, description, quantity_milli, unit,
         unit_rate_paisa, line_total_paisa)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const line of invoice.lines) {
      insertLine.run(
        randomUUID(), ownerId, invoiceId, line.productId, line.description,
        line.quantityMilli, line.unit, line.unitRatePaisa, line.lineTotalPaisa
      );
    }

    database.prepare(`
      INSERT INTO customer_ledger_entries
        (id, owner_id, customer_id, occurred_at, entry_type, debit_paisa,
         credit_paisa, source_type, source_id, description, created_at)
      VALUES (?, ?, ?, ?, 'invoice', ?, 0, 'sales-invoice', ?, ?, ?)
    `).run(
      randomUUID(), ownerId, invoice.customerId, invoice.invoiceDate,
      invoice.totalPaisa, invoiceId, `Invoice ${invoice.documentNumber}`, createdAt
    );
    database.prepare(`
      INSERT INTO audit_events (id, owner_id, operation, record_type, record_id, occurred_at)
      VALUES (?, ?, ?, 'sales-invoice', ?, ?)
    `).run(randomUUID(), ownerId, `${operation}.posted`, invoiceId, createdAt);

    const result = {
      status: 201,
      body: {
        invoice: {
          id: invoiceId,
          documentNumber: invoice.documentNumber,
          customerId: invoice.customerId,
          invoiceDate: invoice.invoiceDate,
          dueDate: invoice.dueDate,
          subtotalPaisa: invoice.subtotalPaisa,
          discountPaisa: invoice.discountPaisa,
          additionalChargesPaisa: invoice.additionalChargesPaisa,
          totalPaisa: invoice.totalPaisa,
          status: 'posted'
        }
      }
    };
    database.prepare(`
      INSERT INTO idempotency_keys
        (owner_id, operation, idempotency_key, request_hash, response_json,
         record_type, record_id, created_at)
      VALUES (?, ?, ?, ?, ?, 'sales-invoice', ?, ?)
    `).run(
      ownerId, operation, invoice.idempotencyKey, requestHash,
      JSON.stringify(result), invoiceId, createdAt
    );
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function postPurchaseBill(database, { ownerId, purchase, requestHash, nowSeconds }) {
  const operation = 'purchase-bill';
  database.exec('BEGIN IMMEDIATE');
  try {
    const existing = database.prepare(`
      SELECT request_hash, response_json
      FROM idempotency_keys
      WHERE owner_id = ? AND operation = ? AND idempotency_key = ?
    `).get(ownerId, operation, purchase.idempotencyKey);
    if (existing) {
      if (existing.request_hash !== requestHash) {
        throw new HttpError(409, 'Idempotency key was already used for a different request.');
      }
      database.exec('COMMIT');
      return JSON.parse(existing.response_json);
    }

    const supplier = database.prepare(`
      SELECT id FROM suppliers WHERE owner_id = ? AND id = ? AND is_archived = 0
    `).get(ownerId, purchase.supplierId);
    if (!supplier) throw new HttpError(404, 'The selected supplier was not found or is archived.');

    const duplicateDocument = database.prepare(`
      SELECT 1 FROM purchase_bills WHERE owner_id = ? AND document_number = ?
    `).get(ownerId, purchase.documentNumber);
    if (duplicateDocument) throw new HttpError(409, 'Document number is already in use.');

    const productExists = database.prepare(`
      SELECT 1 FROM products WHERE owner_id = ? AND id = ? AND is_archived = 0
    `);
    for (const line of purchase.lines) {
      if (!productExists.get(ownerId, line.productId)) {
        throw new HttpError(400, 'A purchase line references a product that was not found or is archived.');
      }
    }

    const purchaseBillId = `purchase_${randomUUID()}`;
    const createdAt = new Date(nowSeconds * 1000).toISOString();
    database.prepare(`
      INSERT INTO purchase_bills
        (id, owner_id, supplier_id, document_number, purchase_date, due_date, status,
         subtotal_paisa, discount_paisa, additional_charges_paisa, total_paisa,
         notes, idempotency_key, created_at, posted_at)
      VALUES (?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      purchaseBillId, ownerId, purchase.supplierId, purchase.documentNumber,
      purchase.purchaseDate, purchase.dueDate, purchase.subtotalPaisa,
      purchase.discountPaisa, purchase.additionalChargesPaisa, purchase.totalPaisa,
      purchase.notes, purchase.idempotencyKey, createdAt, createdAt
    );

    const insertLine = database.prepare(`
      INSERT INTO purchase_bill_lines
        (id, owner_id, purchase_bill_id, product_id, description, quantity_milli,
         unit, unit_rate_paisa, line_total_paisa)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const line of purchase.lines) {
      insertLine.run(
        randomUUID(), ownerId, purchaseBillId, line.productId, line.description,
        line.quantityMilli, line.unit, line.unitRatePaisa, line.lineTotalPaisa
      );
    }

    database.prepare(`
      INSERT INTO supplier_ledger_entries
        (id, owner_id, supplier_id, occurred_at, entry_type, debit_paisa,
         credit_paisa, source_type, source_id, description, created_at)
      VALUES (?, ?, ?, ?, 'purchase', 0, ?, 'purchase-bill', ?, ?, ?)
    `).run(
      randomUUID(), ownerId, purchase.supplierId, purchase.purchaseDate,
      purchase.totalPaisa, purchaseBillId, `Purchase ${purchase.documentNumber}`, createdAt
    );
    database.prepare(`
      INSERT INTO audit_events (id, owner_id, operation, record_type, record_id, occurred_at)
      VALUES (?, ?, ?, 'purchase-bill', ?, ?)
    `).run(randomUUID(), ownerId, `${operation}.posted`, purchaseBillId, createdAt);

    const result = {
      status: 201,
      body: {
        purchaseBill: {
          id: purchaseBillId,
          documentNumber: purchase.documentNumber,
          supplierId: purchase.supplierId,
          purchaseDate: purchase.purchaseDate,
          dueDate: purchase.dueDate,
          subtotalPaisa: purchase.subtotalPaisa,
          discountPaisa: purchase.discountPaisa,
          additionalChargesPaisa: purchase.additionalChargesPaisa,
          totalPaisa: purchase.totalPaisa,
          status: 'posted',
          receivedAt: null
        }
      }
    };
    database.prepare(`
      INSERT INTO idempotency_keys
        (owner_id, operation, idempotency_key, request_hash, response_json,
         record_type, record_id, created_at)
      VALUES (?, ?, ?, ?, ?, 'purchase-bill', ?, ?)
    `).run(
      ownerId, operation, purchase.idempotencyKey, requestHash,
      JSON.stringify(result), purchaseBillId, createdAt
    );
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function postPayment(database, { ownerId, operation, payment, requestHash, nowSeconds }) {
  database.exec('BEGIN IMMEDIATE');
  try {
    const existing = database.prepare(`
      SELECT request_hash, response_json
      FROM idempotency_keys
      WHERE owner_id = ? AND operation = ? AND idempotency_key = ?
    `).get(ownerId, operation, payment.idempotencyKey);
    if (existing) {
      if (existing.request_hash !== requestHash) {
        throw new HttpError(409, 'Idempotency key was already used for a different request.');
      }
      database.exec('COMMIT');
      return JSON.parse(existing.response_json);
    }

    const isCustomerPayment = operation === 'customer-payment';
    const partyTable = isCustomerPayment ? 'customers' : 'suppliers';
    const partyColumn = isCustomerPayment ? 'customer_id' : 'supplier_id';
    const party = database.prepare(
      `SELECT id FROM ${partyTable} WHERE owner_id = ? AND id = ?`
    ).get(ownerId, payment.partyId);
    if (!party) throw new HttpError(404, 'The selected account was not found.');

    const duplicateDocument = database.prepare(
      `SELECT 1 FROM ${isCustomerPayment ? 'customer_payments' : 'supplier_payments'}
       WHERE owner_id = ? AND document_number = ?`
    ).get(ownerId, payment.documentNumber);
    if (duplicateDocument) throw new HttpError(409, 'Document number is already in use.');

    const paymentId = `${isCustomerPayment ? 'receipt' : 'voucher'}_${randomUUID()}`;
    const createdAt = new Date(nowSeconds * 1000).toISOString();
    const table = isCustomerPayment ? 'customer_payments' : 'supplier_payments';
    const ledgerTable = isCustomerPayment ? 'customer_ledger_entries' : 'supplier_ledger_entries';
    const ledgerPartyColumn = isCustomerPayment ? 'customer_id' : 'supplier_id';
    const ledgerEntryType = 'payment';
    const debitPaisa = isCustomerPayment ? 0 : payment.amountPaisa;
    const creditPaisa = isCustomerPayment ? payment.amountPaisa : 0;
    const paymentPartyColumn = isCustomerPayment ? 'customer_id' : 'supplier_id';

    database.prepare(`
      INSERT INTO ${table}
        (id, owner_id, ${paymentPartyColumn}, document_number, payment_date,
         amount_paisa, payment_method, reference_number, notes, status,
         idempotency_key, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?)
    `).run(
      paymentId, ownerId, payment.partyId, payment.documentNumber, payment.paymentDate,
      payment.amountPaisa, payment.paymentMethod, payment.referenceNumber, payment.notes,
      payment.idempotencyKey, createdAt
    );

    const targetTable = isCustomerPayment ? 'sales_invoices' : 'purchase_bills';
    const targetIdColumn = isCustomerPayment ? 'invoice_id' : 'purchase_bill_id';
    const allocationTable = isCustomerPayment
      ? 'customer_payment_allocations'
      : 'supplier_payment_allocations';
    const targetPartyColumn = isCustomerPayment ? 'customer_id' : 'supplier_id';
    const outstandingSql = isCustomerPayment
      ? `SELECT d.total_paisa - COALESCE((
           SELECT SUM(a.amount_paisa)
           FROM customer_payment_allocations a
           JOIN customer_payments p ON p.owner_id = a.owner_id AND p.id = a.payment_id
           WHERE a.owner_id = d.owner_id AND a.invoice_id = d.id AND p.status = 'posted'
         ), 0) AS outstanding_paisa
         FROM sales_invoices d
         WHERE d.owner_id = ? AND d.id = ? AND d.customer_id = ? AND d.status = 'posted'`
      : `SELECT d.total_paisa - COALESCE((
           SELECT SUM(a.amount_paisa)
           FROM supplier_payment_allocations a
           JOIN supplier_payments p ON p.owner_id = a.owner_id AND p.id = a.payment_id
           WHERE a.owner_id = d.owner_id AND a.purchase_bill_id = d.id AND p.status = 'posted'
         ), 0) AS outstanding_paisa
         FROM purchase_bills d
         WHERE d.owner_id = ? AND d.id = ? AND d.supplier_id = ? AND d.status = 'posted'`;
    const targetLookup = database.prepare(outstandingSql);
    const allocationInsert = database.prepare(`
      INSERT INTO ${allocationTable}
        (id, owner_id, payment_id, ${targetIdColumn}, amount_paisa, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const allocation of payment.allocations) {
      const target = targetLookup.get(ownerId, allocation.targetId, payment.partyId);
      if (!target) throw new HttpError(400, 'An allocation must reference a posted document for the same account.');
      if (allocation.amountPaisa > target.outstanding_paisa) {
        throw new HttpError(409, 'An allocation exceeds the document outstanding amount.');
      }
      allocationInsert.run(
        randomUUID(), ownerId, paymentId, allocation.targetId, allocation.amountPaisa, createdAt
      );
    }

    database.prepare(`
      INSERT INTO ${ledgerTable}
        (id, owner_id, ${ledgerPartyColumn}, occurred_at, entry_type, debit_paisa,
         credit_paisa, source_type, source_id, description, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(), ownerId, payment.partyId, payment.paymentDate, ledgerEntryType,
      debitPaisa, creditPaisa, operation, paymentId,
      isCustomerPayment ? `Receipt ${payment.documentNumber}` : `Payment voucher ${payment.documentNumber}`,
      createdAt
    );

    database.prepare(`
      INSERT INTO audit_events (id, owner_id, operation, record_type, record_id, occurred_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(randomUUID(), ownerId, `${operation}.posted`, operation, paymentId, createdAt);

    const body = {
      payment: {
        id: paymentId,
        documentNumber: payment.documentNumber,
        amountPaisa: payment.amountPaisa,
        amountAllocatedPaisa: payment.amountAllocatedPaisa,
        amountUnallocatedPaisa: payment.amountPaisa - payment.amountAllocatedPaisa,
        status: 'posted'
      }
    };
    const result = { status: 201, body };
    database.prepare(`
      INSERT INTO idempotency_keys
        (owner_id, operation, idempotency_key, request_hash, response_json,
         record_type, record_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      ownerId, operation, payment.idempotencyKey, requestHash, JSON.stringify(result),
      operation, paymentId, createdAt
    );
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function requiredText(value, field, maxLength) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > maxLength) {
    throw new HttpError(400, `${field} is invalid.`);
  }
  return value.trim();
}

function optionalText(value, field, maxLength) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.trim().length > maxLength) {
    throw new HttpError(400, `${field} is invalid.`);
  }
  return value.trim() || null;
}

function requiredPositiveInteger(value, field) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new HttpError(400, `${field} must be a positive integer in paisa.`);
  }
  return value;
}

function requiredNonNegativeInteger(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new HttpError(400, `${field} must be a non-negative integer in paisa.`);
  }
  return value;
}

function requiredDate(value, field) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new HttpError(400, `${field} must be a valid YYYY-MM-DD date.`);
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, `${field} must be a valid YYYY-MM-DD date.`);
  }
  return value;
}

async function serveStaticFile(request, response, pathname) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  const filename = pathname === '/' ? 'index.html' : pathname.slice(1);
  const contentType = STATIC_FILES.get(filename);
  if (!contentType || filename.includes('/') || filename.includes('\\')) return false;

  const content = await fs.readFile(path.join(WEB_ROOT, filename));
  response.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': content.length,
    'Cache-Control': 'no-cache'
  });
  response.end(request.method === 'HEAD' ? undefined : content);
  return true;
}

function applySecurityHeaders(response, isStatic = false) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.setHeader(
    'Content-Security-Policy',
    isStatic
      ? "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'"
      : "default-src 'none'; frame-ancestors 'none'"
  );
}

function sendJson(response, status, value) {
  if (response.headersSent) return;
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function assertSameOrigin(request, config) {
  const origin = request.headers.origin;
  if (!origin) return;
  let requestOrigin;
  try {
    requestOrigin = new URL(origin).origin;
  } catch {
    throw new HttpError(403, 'Request origin is not allowed.');
  }
  if (requestOrigin !== config.publicOrigin) {
    throw new HttpError(403, 'Request origin is not allowed.');
  }
}

async function readJsonBody(request) {
  if (!String(request.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'A JSON request body is required.');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Request body is too large.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('Invalid object');
    return value;
  } catch {
    throw new HttpError(400, 'Request body is not valid JSON.');
  }
}

function createAttemptKeys(request, email) {
  const ip = request.socket.remoteAddress || 'unknown';
  return [
    sha256(`ip:${ip}`),
    sha256(`ip-email:${ip}\u0000${email}`)
  ];
}

function isRateLimited(database, keys, nowSeconds) {
  const query = database.prepare('SELECT blocked_until FROM auth_attempts WHERE key_hash = ?');
  return keys.some(key => {
    const row = query.get(key);
    return row && row.blocked_until !== null && row.blocked_until > nowSeconds;
  });
}

function recordFailure(database, keys, nowSeconds) {
  let blocked = false;
  const query = database.prepare('SELECT window_started_at, failure_count FROM auth_attempts WHERE key_hash = ?');
  const write = database.prepare(`
    INSERT INTO auth_attempts (key_hash, window_started_at, failure_count, blocked_until)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(key_hash) DO UPDATE SET
      window_started_at = excluded.window_started_at,
      failure_count = excluded.failure_count,
      blocked_until = excluded.blocked_until
  `);
  for (const key of keys) {
    const row = query.get(key);
    const expired = !row || nowSeconds - row.window_started_at >= RATE_WINDOW_SECONDS;
    const count = expired ? 1 : row.failure_count + 1;
    const windowStartedAt = expired ? nowSeconds : row.window_started_at;
    const blockedUntil = count >= RATE_LIMIT_FAILURES ? nowSeconds + RATE_WINDOW_SECONDS : null;
    write.run(key, windowStartedAt, count, blockedUntil);
    if (blockedUntil !== null) blocked = true;
  }
  return blocked;
}

function clearAttempts(database, keys) {
  const remove = database.prepare('DELETE FROM auth_attempts WHERE key_hash = ?');
  for (const key of keys) remove.run(key);
}

function expiredSessionCookie(config) {
  const secure = config.secureCookies ? '; Secure' : '';
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}

module.exports = { createApiServer };
