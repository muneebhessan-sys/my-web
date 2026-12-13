# AMS Works Master Requirements Audit

Audit date: 2026-12-13  
Source: the supplied “MASTER IMPLEMENTATION PROMPT — AMS WORKS”.  
Status key: **Implemented** = evidenced and tested; **Partial** = a limited local
version exists; **Missing** = not implemented; **Unverified** = implementation or
runtime behavior has not been tested.

This is a source-based audit, not a production-readiness claim. No owner records
were migrated and no deployment was performed. Detailed technical evidence is
in [PROJECT_AUDIT.md](./PROJECT_AUDIT.md).

## Requirement-by-requirement checklist

### 1. Product vision and priorities

- [ ] **Partial** — AMS company identity and business billing are present, but
  there is no complete factory-management product.
- [ ] **Missing** — private single-owner system with a restricted guest preview.
- [ ] **Partial** — web PWA is responsive in source; Android has a separate
  Compose prototype. Android-device and desktop acceptance are unverified.
- [x] **Implemented** — existing brand/logo and basic billing foundation are
  preserved.
- [ ] **Missing** — production-grade data integrity, security, reliability,
  accounting, and maintainable layered architecture.

### 2. Existing-project preservation and audit

- [x] **Implemented** — source structure, current web/Android storage, modules,
  flows, PWA files, tests, and key risks inspected; see `PROJECT_AUDIT.md`.
- [ ] **Partial** — backend/auth/schema foundations exist; authoritative
  client data integration, guest isolation, production, purchasing, orders,
  stock movements, allocations, and reports are missing.
- [ ] **Partial** — local JSON backup exists; a recoverable verified backup of
  real owner data has not been created.
- [x] **Implemented** — current browser/device data was not altered during audit.
- [ ] **Unverified** — owner-record counts, actual storage contents, and schema
  migration details cannot be established from source alone.

### 3. Required technical architecture

- [ ] **Partial** — Node.js API, SQLite schema, and migration runner exist under
  `server/`; neither client uses them yet.
- [ ] **Partial** — versioned tables and constraints exist; no production
  database or legacy-data importer is configured.
- [ ] **Partial** — architecture recommendation exists in `PROJECT_AUDIT.md`;
  host/provider and deployment are not configured.
- [x] **Implemented** — configuration uses environment variables and
  `.env.example` contains placeholders only.
- [ ] **Missing** — persistent cloud database deployment, backup, concurrency,
  and restore verification.

### 4. Single-owner authentication

- [ ] **Partial** — server-side sign-in/session/logout routes are tested and
  the PWA has a same-origin email/password sign-in modal; no owner is
  provisioned in the current preview environment and legacy data remains
  accessible from localStorage without a session gate.
- [x] **Implemented** — one-owner constraint, provisioning refusal on an
  existing account, and scrypt password hashes are tested.
- [ ] **Partial** — hashed session token, HttpOnly/SameSite cookie, CSRF,
  origin check, 15-minute lockout after five failures, expiry, logout, and
  revocation are tested; production HTTPS and password recovery/change are
  missing.
- [ ] **Partial** — profile and payment writes verify the session server-side;
  broader protected business endpoints and data-client integration are missing.
- [ ] **Missing** — production secrets/configuration and security tests.

### 5. Guest preview mode

- [ ] **Missing** — guest entry, PREVIEW labeling, synthetic preview dataset,
  isolated namespace/database, and read-only restrictions.
- [ ] **Missing** — server/database tests proving guest cannot read, change, or
  export owner information.
- [ ] **Missing** — guest refresh/logout isolation.

### 6. Optional biometric unlock

- [ ] **Missing** — WebAuthn enrollment, assertion verification, credential
  revocation, session re-verification, and password fallback.
- [ ] **Unverified** — no supported-device biometric testing.
- [x] **Implemented** — raw biometric data is not collected or stored; there is
  no biometric implementation.

### 7. Business dashboard

- [x] **Partial** — Home shows local receivables, payables, total sales,
  collected total, bill count, and recent bills in `app.js`.
- [ ] **Missing** — actual production total, available stock, pending orders,
  recent cross-module transactions, and production/sales/monthly/stock charts.
- [ ] **Missing** — date filters (today/week/month/year/custom) and consistent
  reporting timezone.
- [ ] **Partial** — New Bill, Add Client, Add Item, and a standalone local
  Receive Payment shortcut work in the PWA; production, orders, supplier
  shortcut coverage, and authorized backend data integration are missing.
- [ ] **Unverified** — dashboard statistics are not derived from an authorized
  backend or posted transaction ledger.
- [x] **Implemented** — no fabricated growth percentages are currently shown.

### 8. Customer management and ledger

- [ ] **Partial** — customer creation, basic search, balance display, and a
  basic transaction view exist in `app.js`.
- [ ] **Missing** — complete profile fields (secondary phone, notes, dependable
  opening transaction), edit/archive, sorting, date filters, transaction
  history, and safe deactivation.
- [ ] **Partial** — a standalone local customer receipt updates the aggregate
  customer balance, appears in the local ledger, and is saved as a numbered
  receipt document with image/PDF output; opening entries, invoice-level
  allocations, debit/credit classification, and running balances are not a
  complete ledger.
- [ ] **Missing** — server-side source-of-truth balances and deletion/reversal
  controls.

### 9. Supplier management and ledger

- [ ] **Partial** — supplier creation, basic payable display, and a local
  supplier payment form exist in `app.js`.
- [ ] **Partial** — full supplier profile, edit/archive, supplier history,
  adjustment/reversal history, and running balance are missing; authenticated
  purchase and voucher posting now create separate supplier-ledger entries.
- [ ] **Broken** — `openSupplierPayment` stores a synthetic `items` row and puts
  the payment in the bill list; it is not a clean voucher-only transaction.
- [ ] **Partial** — authenticated purchase-bill posting is distinct from
  supplier payments; web workflow, receiving, and history remain missing.

### 10. Three distinct financial document workflows

- [ ] **Partial** — sales invoice entry exists locally; an authenticated API
  now posts validated line items, calculated integer-paisa totals, and a
  customer-ledger debit. Client integration, invoice UI/history, and stock
  linkage remain absent.
- [ ] **Partial** — authenticated backend receipt posting creates a separate
  payment and customer-ledger entry with optional explicit allocations. The
  PWA has a standalone Receive Payment flow and saved, shareable receipt
  document; signed-in web state syncs to the owner snapshot endpoint, but this
  local receipt UI does not call the relational payment-posting route or
  allocate to specific invoices. The legacy `paid now` flow remains.
- [ ] **Partial** — authenticated backend supplier voucher posting creates a
  separate payment and supplier-ledger entry with optional explicit
  allocations; the legacy UI still represents payment with a fake item line
  and shares the bills workflow.
- [ ] **Partial** — active web selectors now offer only the four approved
  methods; old local records are not normalized and the PWA is not connected
  to the validated backend posting routes.
- [ ] **Partial** — local print/PNG code exists; permanent database documents
  and reliable PDF/PNG/historical reopen tests are missing.

### 11. Payment allocation

- [ ] **Partial** — explicit selected-document partial allocations and
  unallocated/advance amounts are supported in the new payment routes.
  Oldest-first allocation and allocation-history APIs are missing.
- [ ] **Partial** — server checks payment total, posted-document/account match,
  outstanding amount, and writes payment/allocations/ledger atomically;
  allocation reversal is missing.
- [ ] **Partial** — posting, idempotent replay, over-allocation rejection,
  rollback, and ledger sign tests pass; oldest-first and reversal tests are
  missing.

### 12. Accounting engine and integrity

- [ ] **Partial** — versioned relational schema and atomic invoice, purchase,
  receipt, and voucher posting exist; balance-read services are missing.
- [ ] **Partial** — schema uses integer paisa/thousandths, foreign keys,
  constraints, and indexes; document posting and payment/allocation/ledger
  writes are transactional, while other business workflows are not implemented.
- [ ] **Partial** — payment idempotency replay, duplicate-document rejection,
  and audit-event writing are implemented; reversal and broader concurrency
  handling are missing.
- [ ] **Partial** — receipt and voucher ledger signs, allocation, idempotency,
  over-allocation, and rollback are tested; full accounting sequences and
  concurrency tests remain.
- [ ] **Broken/partial** — most web accounting still uses JavaScript `Number`
  and mutable local party balances; the new receipt input is rounded to paisa
  but is not yet a server-posted ledger transaction.

### 13. Purchase management

- [ ] **Missing** — purchase bills/lines, receiving, due dates, status, history,
  and stock receipt linkage.
- [ ] **Missing** — workflow guarantees that a purchase does not automatically
  mean payment and supplier payment does not mean received goods.

### 14. Factory production

- [ ] **Missing** — production form, batches, posted production records,
  history, reports, duplicate prevention, reversals, and stock movement linkage.
- [ ] **Missing** — production integration tests.

### 15. Inventory and stock management

- [ ] **Partial** — products have a mutable stock field and bill posting can
  deduct it.
- [ ] **Missing** — opening stock, receiving, production, dispatch, returns,
  adjustments, damage, reservations, movements, low-stock alerts, reports, and
  controlled valuation.
- [ ] **Broken** — active `openBill` can make stock negative; legacy flow has
  different stock semantics.
- [ ] **Missing** — stock-policy and movement tests.

### 16. Order management

- [ ] **Missing** — orders, required fields/statuses, stock reservation policy,
  dispatch movements, duplicate-dispatch prevention, and history.

### 17. Billing and document design

- [ ] **Partial** — established company invoice styling, logo, browser print,
  and PNG canvas generation exist.
- [ ] **Missing** — independent receipt/voucher/purchase documents without
  irrelevant product tables.
- [ ] **Unverified** — A4, multi-page, repeated headings, row splitting, large
  values, long text, Urdu print, PNG/PDF export, and historical reopen.
- [ ] **Broken/partial** — supplier voucher uses a synthetic product row;
  document rendering functions are repeatedly wrapped/reassigned.

### 18. Global money privacy

- [x] **Partial** — shared visibility state masks Home dashboard amounts;
  browser checks passed for Home.
- [ ] **Missing** — apply same controller to customer/supplier lists, ledgers,
  reports, stock valuation, and payment histories.
- [x] **Implemented** — official documents are not masked by the Home-only
  visibility controller.
- [ ] **Partial** — payment API writes require an owner session and CSRF, but
  there are no dashboard read routes or client integration; the UI toggle is
  not an authorization boundary.

### 19. Premium UI/UX

- [ ] **Partial** — ivory/navy glass surfaces and refined cards/navigation now
  exist in the web PWA; light/dark responsive acceptance is only spot-checked.
- [ ] **Partial** — actual shell backgrounds and abstract treatments exist but
  styles are layered with repeated overrides; complete design-system audit is
  outstanding.
- [ ] **Partial** — button hover/focus/theme rules exist; all controls do not
  share a verified default/hover/active/focus/disabled/loading system.
- [ ] **Unverified** — full-screen, Android, desktop, dropdown, modal, chart,
  and form design acceptance.
- [x] **Implemented** — no factory-building photographic background is used.
- [x] **Implemented** — the reference styling did not replace the owner's
  existing logo, ASHFAQ MUGHAL & SONS name, phone, or Gujranwala location.

### 20. English and Urdu

- [ ] **Partial** — basic language toggle and root `lang`/`dir` changes exist.
- [ ] **Missing** — centralized translation coverage for forms, errors,
  dialogs, reports, documents, notifications, and all operational labels.
- [ ] **Unverified** — full RTL, number formatting, table, and print behavior.

### 21. Search, filters, and reports

- [ ] **Partial** — party-list text search and bill CSV export exist.
- [ ] **Missing** — global search across all named record types, date filters,
  and eight required reports (sales, purchases, production, stock, receivables,
  payables, collections, disbursements).
- [ ] **Missing** — server-authorized query scope, report pagination, and report
  export verification.

### 22. Backup, restore, and data safety

- [ ] **Partial** — manual JSON export/import exists in the web app and native
  Android app.
- [ ] **Missing** — automated secure backups, timestamp/verification, recovery
  procedure, migration backups, and tested restore.
- [ ] **Broken/unsafe** — web restore merges into live state without staging or
  a pre-restore recoverable snapshot.
- [ ] **Unverified** — guest backup restrictions; there is no guest mode.

### 23. PWA and offline

- [ ] **Partial** — AMS Works manifest label, icons, app-shell cache, standalone display, and
  install prompt exist.
- [ ] **Partial** — owner dialog reports sync state and the PWA syncs on
  sign-in/change; a persistent online/offline indicator and last successful
  sync timestamp are missing.
- [x] **Implemented** — service worker bypasses same-origin `/api` requests;
  deployed API cache behavior remains unverified.
- [ ] **Unverified** — installability, real Android launch, service-worker
  update, cache invalidation on deployed host, and offline recovery.
- [x] **Implemented** — no claim of safe offline financial transaction queuing
  is made; current local-only behavior is not a secure multi-device offline
  system.

### 24. Performance and reliability

- [ ] **Partial** — app shell is small and no large chart library exists.
- [ ] **Partial** — owner snapshot writes are revision-checked, stale writes
  stop instead of overwriting cloud data, and offline changes retry on return
  online; data pagination, indexed API queries, debounced global search, and
  systematic performance testing remain missing.
- [ ] **Unverified** — ordinary Android device and limited-network performance.

### 25. Error handling and audit trail

- [ ] **Partial** — some local validation toasts and document-export errors
  exist; backend has generic auth errors and safe unexpected-error responses.
- [ ] **Partial** — invoice/payment routes return validation/conflict errors
  and write limited audit events; comprehensive database/stock errors,
  reversal history, and structured operational logs are missing.
- [ ] **Broken/unsafe** — some legacy parse/import failures are swallowed or
  shown as generic messages; there is not yet a business audit trail.
- [ ] **Unverified** — sensitive-data log review; no backend logs exist yet.

### 26. Testing requirements

- [ ] **Partial** — fourteen Node backend/schema/auth/accounting/static tests
  pass. Three Kotlin tests exist but have not been run.
- [ ] **Missing** — web tests, guest-isolation tests, accounting sequence and
  allocation tests, stock/purchase/production/order tests, document/export
  tests, reports, backup/restore, and regression suite.
- [ ] **Partial** — API tests cover owner provisioning, duplicate-owner
  refusal, login limits, origin checks, session expiry, CSRF logout and
  revocation, invoice/receipt/voucher posting, allocation limits, idempotency,
  and rollback; guest isolation is not yet implemented/tested.
- [ ] **Unverified** — all real-device, biometric, installability, and production
  tests.

### 27. Required phases

- [x] **Implemented** — Phase 1 source audit and baseline evidence recorded.
- [x] **Implemented** — audit and plan documents were created before backend
  changes; no existing data was modified.
- [ ] **In progress** — Phase 2 database/auth foundation is implemented and
  locally tested; frontend integration, guest isolation, migration, and
  deployment remain.
- [ ] **In progress** — Phase 3 has tested invoice, receipt and voucher posting
  APIs; purchases, complete allocations, client UI and end-to-end accounting
  sequences remain.
- [ ] **In progress** — Phase 4 started with glass UI styling; workflow
  integration, reporting, documents, localization, and PWA acceptance remain.
- [ ] **Missing** — Phase 5 biometrics/hardening.
- [x] **Implemented** — no destructive migration has been attempted.

### 28. Required documentation

- [x] **Implemented** — all requested audit, plan, architecture, schema,
  migration, authentication, accounting, API, PWA, backup/restore, testing, and
  deployment documents now describe current implementation and remaining work.

### 29. Strict rules

- [x] **Implemented** — no Google Sign-In, Supabase, public registration,
  additional owner accounts, or new payment methods have been added.
- [x] **Implemented** — existing company identity and PWA/Android source were
  preserved.
- [ ] **Broken** — current supplier payment is represented with a synthetic
  item row and must be replaced with a voucher-only transaction.
- [ ] **Partial** — local browser cache now syncs to an authenticated,
  owner-scoped snapshot when the API is deployed; relational business records,
  production backup/restore, and deployment hardening are still incomplete.
- [ ] **Partial** — backend authentication and a protected sample endpoint are
  tested; the current localStorage clients remain outside the authorization
  boundary. Business write routes, duplicate protection, and reversal-only
  correction flows remain.
- [x] **Implemented** — current claims are separated from tested, deployed,
  and production-verified status in the audit documents.

### 30. Final acceptance criteria

- [ ] **Partial** — email/password owner sign-in, session API, and revisioned
  web snapshot sync exist; production deployment/migration, app-wide data
  gating, guest isolation, Android sync, and device acceptance remain
  incomplete.
- [ ] **Partial** — basic customer/supplier entry and billing exist locally;
  complete customer/supplier ledgers, receipts, vouchers, allocations, and
  accounting sequences do not.
- [ ] **Partial** — active payment selectors use the approved four methods;
  purchase receiving, production, inventory movements, orders, and real-data
  reports are incomplete.
- [ ] **Partial** — local invoice/PNG/print support exists; reliable documents,
  A4/multi-page output, and verified PDF/PNG export are outstanding.
- [x] **Partial** — Home balance hiding works; global scope is incomplete.
- [ ] **Partial** — light/dark and mobile styling exist; premium full-system
  design, Urdu parity, and responsive acceptance are incomplete.
- [ ] **Partial** — PWA shell exists; deployment/install/offline/update tests
  and safe private API handling are outstanding.
- [ ] **Missing** — verified backup/restore, biometric implementation, and
  full critical security/accounting tests.

### 31. Final report obligations

- [x] **In progress** — current working, broken, improved, missing, and
  unverified behaviors are recorded with file evidence.
- [ ] **Missing** — final database, migration, authentication, business-flow,
  UI, PWA, security, deployment, and test results; these must be updated only
  when the corresponding phases have been performed and verified.

## Immediate priority

1. Establish persistent backend/database and secure owner/guest boundaries.
2. Design a safe export-to-staging migration for existing web/Android records.
3. Replace mutable balances with exact transaction-derived ledger data.
4. Implement independent invoice, customer receipt, supplier voucher, purchase,
   allocation, production, inventory, and order workflows.
5. Add API- and database-level tests before switching existing clients.
6. Complete reports, global money privacy, bilingual UI, backup/restore, PWA,
   document, and device acceptance.
