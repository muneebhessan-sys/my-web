# AMS Works API

Status: authentication, sales-invoice, and first payment-posting APIs exist;
client integration and most business APIs are pending.

## Base

Local default: `http://127.0.0.1:3000`. Production must use HTTPS. JSON
responses use `Cache-Control: no-store`; no CORS headers are sent.

## Endpoints

### `GET /api/health`

Public liveness response:

```json
{"status":"ok"}
```

### `POST /api/auth/login`

JSON body: `{"email":"owner@example.com","password":"..."}`. On success, sets
the `ams_session` HttpOnly cookie and returns the owner email, expiry, and
session-bound CSRF token. Invalid credentials are generic; excessive failures
return 429.

### `GET /api/auth/session`

Returns `{"authenticated":false}` without a valid session, or the authenticated
owner email and a CSRF token for a valid session.

### `POST /api/auth/logout`

Requires the session cookie and matching `X-CSRF-Token` header. Revokes the
server session and expires the cookie. Logout without a valid session is
idempotent.

### `GET /api/owner/profile`

Protected sample endpoint. Returns the owner email or 401.

### `GET /api/owner/state`

Requires a valid owner session. Returns the owner's current web app snapshot:

```json
{"revision":2,"state":{"bills":[],"parties":[],"products":[],"payments":[]},"updatedAt":"2026-12-13T00:00:00.000Z"}
```

When no snapshot has been saved, `revision` is `0` and `state` is `null`.
Responses are private and non-cacheable.

### `PUT /api/owner/state`

Requires the owner session cookie, same-origin request, and `X-CSRF-Token`.
JSON body: `{"expectedRevision":2,"state":{...}}`. The state must contain
`bills`, `parties`, `products`, and `payments` arrays. A write succeeds only if
`expectedRevision` equals the stored revision; the server increments the
revision atomically. A stale write returns `409` with the current revision and
does not replace the stored data. Request bodies are limited to 1 MiB.

This compatibility endpoint stores the current PWA state as JSON; it is not a
replacement for the relational invoice/payment APIs or a full accounting
ledger.

### `POST /api/owner/sales-invoices`

Requires the owner session cookie, same-origin request, and `X-CSRF-Token`.
JSON fields: `customerId`, `documentNumber`, `invoiceDate` (`YYYY-MM-DD`),
optional `dueDate`, `idempotencyKey`, optional `discountPaisa`,
`additionalChargesPaisa`, and `notes`, plus `lines` (1–100 entries). Each line
has `description`, `quantityMilli` (positive thousandths), `unit`,
`unitRatePaisa` (non-negative integer), and optional `productId`.

The server calculates each line total from integer inputs, rounding to the
nearest paisa with half-paisa ties rounded up. It derives subtotal and total;
client-supplied totals are not accepted. The customer and any linked products
must belong to the owner and be active. Posting creates the invoice lines and
one customer-ledger debit atomically. It does not receive or dispatch stock.
Same-key replay returns the original response; changed content with that key
returns 409. Returns 201 with the posted invoice values in paisa.

### `POST /api/owner/purchase-bills`

Uses the same session, same-origin, CSRF, integer-paisa totals, and idempotency
rules as sales-invoice posting. JSON fields: `supplierId`, `documentNumber`,
`purchaseDate` (`YYYY-MM-DD`), optional `dueDate`, `idempotencyKey`,
`discountPaisa`, `additionalChargesPaisa`, `notes`, and `lines`. Each line
requires an active `productId`, `description`, `quantityMilli`, `unit`, and
`unitRatePaisa`.

Posting creates a purchase bill, lines, and one supplier-ledger credit
atomically. It does not create a payment or receive stock; `receivedAt` remains
null until a separate receiving workflow is implemented. Returns 201 with the
posted purchase-bill values in paisa.

### `POST /api/owner/customer-payments`

Requires the owner session cookie, same-origin request, and `X-CSRF-Token`.
JSON fields: `customerId`, `documentNumber`, `paymentDate` (`YYYY-MM-DD`),
`amountPaisa` (positive safe integer), `paymentMethod` (JazzCash, Bank
Transfer, Easypaisa, or Cash), `idempotencyKey`, and optional
`referenceNumber`, `notes`, and `allocations`. Each allocation is
`{"invoiceId":"...","amountPaisa":123}` and must target a posted invoice for
that customer with enough outstanding balance.

Posts an independent receipt, customer-ledger credit, optional allocations,
and an audit event atomically. Partial/unallocated amounts remain on the
receipt. Replaying the same owner/operation/idempotency key and request returns
the original response; reusing the key for different content returns 409.
Returns 201 with receipt ID and allocated/unallocated paisa amounts.

### `POST /api/owner/supplier-payments`

Same security and common fields as customer payments, using `supplierId`.
Each optional allocation is
`{"purchaseBillId":"...","amountPaisa":123}` and must target a posted purchase
bill for that supplier with sufficient outstanding balance.

Posts a separate supplier payment voucher, supplier-ledger debit, optional
allocations, and an audit event atomically. It does not create an item or
purchase bill.

## Not available yet

Customer/supplier CRUD and history, opening balances, purchase receiving,
oldest-first allocation, reversals, production, stock, orders, reports, backup,
guest mode, and web/Android business-client integration do not exist. The
legacy browser UI still uses localStorage and its existing workflows. Do not
treat the available posting endpoints as complete accounting workflows.
