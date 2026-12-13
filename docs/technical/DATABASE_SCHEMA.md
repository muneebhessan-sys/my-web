# AMS Works Database Schema

Status date: 2026-12-13

## Schema version 2

The initial schema is `server/migrations/0001_core.sql`; migration 2 adds the
owner-scoped web state snapshot in `server/migrations/0002_owner_app_state.sql`.
The version is tracked by SQLite `PRAGMA user_version`. `server/db.cjs` enables
foreign keys, WAL, full synchronous writes, and a five-second busy timeout.

Tables created:

- Identity and sessions: `owners`, `sessions`, `auth_attempts`.
- Parties/catalog: `customers`, `suppliers`, `products`.
- Sales: `sales_invoices`, `sales_invoice_lines`.
- Purchasing: `purchase_bills`, `purchase_bill_lines`.
- Payments and allocations: `customer_payments`,
  `supplier_payments`, `customer_payment_allocations`,
  `supplier_payment_allocations`.
- Ledgers: `customer_ledger_entries`, `supplier_ledger_entries`.
- Operations: `production_records`, `stock_movements`, `orders`, `order_lines`.
- Integrity/audit: `document_sequences`, `idempotency_keys`, `reversals`,
  `audit_events`.
- PWA compatibility sync: `owner_app_state` stores a revisioned JSON snapshot
  for the authenticated web client.

## Data conventions

- `owners.id` is constrained to one owner record (`id = 1`).
- Business rows have an `owner_id` foreign key; cross-record relations use
  composite owner-and-record foreign keys.
- Monetary values use integer paisa columns ending in `_paisa`.
- Quantities use integer thousandths ending in `_milli`.
- Payment method checks permit only JazzCash, Bank Transfer, Easypaisa, and
  Cash.
- Documents have owner-scoped unique numbers; financial writes have
  idempotency keys.
- Ledger entries carry separate debit and credit minor-unit fields and a
  source-document reference.
- SQLite `STRICT` tables and `CHECK` constraints reject invalid types/ranges.

## Important implementation boundary

The relational schema is still separate from the compatibility PWA snapshot.
Customer/supplier posting logic,
allocation arithmetic, stock projections, reversals, reports, and audit-event
creation are not yet implemented. Never write directly to these tables from the
browser. Add each business operation in the API inside an explicit transaction
and test rollback and idempotency before using it.

## Applying schema locally

With Node v26.10.0 and `DATABASE_PATH` set:

```powershell
npm run db:migrate
npm test
```

Migration creates a database if absent and does not import, update, or delete
existing browser/Android records.
