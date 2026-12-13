# AMS Works Project Audit

Audit date: 2026-12-13

## Executive summary

This workspace contains two separate client applications and an additive
backend foundation, not a production-ready owner business system:

1. A static PWA made from `index.html`, `app.js`, `styles.css`, and `sw.js`.
2. A separate native Android Compose application under `android/`.
3. A Node.js authentication/API and SQLite schema foundation under `server/`;
   the PWA uses the auth endpoints for its sign-in modal, but neither client
   uses the business APIs or shared database.

The web PWA persists business data in browser `localStorage`; the Android app
uses `SharedPreferences`. A local API supports owner provisioning,
authentication/session routes, and a versioned SQLite schema. Authenticated
sales-invoice, purchase-bill, customer-receipt, and supplier-voucher posting
endpoints exist, but there are no business-client integrations, purchase
receiving, guest isolation, complete ledger workflows, production, orders, or
stock-movement posting. Existing local flows are not safe as the system of
record for a real factory.

The existing company identity, basic PWA shell, local billing flow, basic party
and product entry, browser backup, and bilingual toggle are preserved. No
existing owner data was read, migrated, deleted, or overwritten during this
audit.

## Repository and baseline

- Workspace: `company web (4)\company web`.
- Git metadata: absent; there is no `.git` directory, so repository diffs and
  clean-worktree verification are unavailable.
- Root package/test runner: added during Phase 2; no third-party runtime
  dependencies are used.
- `node --check app.js` and syntax checks for the backend/test files: passed.
- `npm test`: 14 passed, 0 failed (in-memory SQLite and local HTTP API tests).
- Runtime available: Node.js v26.10.0; its built-in SQLite module was verified
  against an in-memory database.
- Android build: not run. The project has no `android\gradlew.bat`, no wrapper
  JAR, and no system Gradle installation.
- Existing Kotlin unit tests: three tests in
  `android\app\src\test\java\pk\ams\works\BillingTest.kt`; they have not been
  executed because the Android build runner is unavailable.
- No production deployment target, database, provisioned owner account, or
  migration backup was supplied.

## Current architecture and data

### Web PWA

- Entry and shell: `index.html`; scripts and styles are static files.
- Main application logic: one large, global-scope `app.js`; no component
  framework, service layer, API client, or route layer.
- Current storage key: `ams-local-v1` in browser `localStorage`.
- Current state properties: `lang`, `theme`, `bills`, `parties`, `products`,
  `payments`, and `setup`.
- Existing party migration at startup maps legacy `balance` values into mutable
  `customerBalance` and `supplierBalance` fields.
- Bills and supplier payments are stored in the same `bills` array; payments
  are also copied into `payments`. Products and stock quantities are mutable
  JSON fields.
- The business data still has no relational database, schema version, database
  constraints, transaction boundary, API integration, server-side
  authorization, or audit trail.
- `app.js` reads and writes `ams-local-v1`. The PWA's owner login modal checks
  the same-origin auth API, but the dashboard is not gated by that session and
  sign-in does not load or migrate local business data.

### Native Android app

- UI and application state: `android\app\src\main\java\pk\ams\works\MainActivity.kt`.
- Bills and catalog are stored separately in `SharedPreferences` JSON keys
  `bills` and `catalog`.
- Room dependencies appear in `android\app\build.gradle.kts`, but no Room
  entities, DAO, or database are implemented.
- The Android application is not connected to the web PWA or a backend, so the
  two clients do not share business data.

### Backend foundation added after the initial audit

- Runtime/package scripts: `package.json` (Node.js 26.10+).
- Environment validation: `server/config.cjs`; placeholders only in
  `.env.example`.
- SQLite open/migration path: `server/db.cjs` and
  `server/migrations/0001_core.sql`.
- Owner provisioning, scrypt password hashes, hashed sessions, and CSRF tokens:
  `server/auth.cjs` and `server/provision-owner.cjs`.
- API: `server/api.cjs` and `server/index.cjs`; includes health/auth/profile
  routes and authenticated sales-invoice/purchase-bill/customer-receipt/
  supplier-voucher posting.
- Sales-invoice posting derives integer-paisa line totals, creates lines and a
  customer-ledger debit in one transaction, checks CSRF and idempotency, and
  does not alter stock.
- Purchase-bill posting creates lines and a supplier-ledger credit
  transactionally without recording payment or stock receipt.
- Payment posting uses transactions, integer paisa, same-party posted-document
  allocations, idempotency replay, and ledger/audit entries. These APIs require
  posted documents in the database; purchase creation and read/history routes
  are not implemented.
- Tests: `test/backend.test.cjs`.
- PWA cache bypass for `/api` requests: `sw.js`.
- The existing PWA now has an ivory/navy glass visual layer, app-shell cache
  version `v42`, and the product label “AMS Works”; the company logo, name,
  phone, and Gujranwala location remain unchanged.
- Top-right owner button now opens the email/password sign-in modal; the Node
  server serves the app and auth API from one origin. No owner account is
  provisioned in the current workspace preview database.
- The schema/API are local-only; no real records were migrated and no
  deployment was performed.

## Existing features and evidence

### Working locally, with important limitations

- PWA navigation between Home, Khata, Bills, Stock, and More:
  `app.js` (`nav`, `render`).
- Customer/supplier creation and local balance display:
  `app.js` (`openParty`, `khata`).
- Product add/edit and direct stock/rate display:
  `app.js` (`openProduct`, `stock`).
- Multi-line sales bill creation, preview, local save, and optional stock
  deduction: `app.js` (`openBill`, `billTotal`).
- Basic bill list, ledger view, supplier payment form, PNG canvas rendering,
  browser print dialog, CSV export, JSON backup/restore:
  `app.js` (`bills`, `openPartyLedger`, `openSupplierPayment`,
  `drawBillCanvas`, `printBill`, `exportCsv`, `backupDialog`).
- English/Urdu toggle and document direction setting:
  `app.js` (`setLang`, `render`). Coverage is partial; see below.
- Installable-PWA building blocks: `manifest.webmanifest`, `sw.js`, and
  `index.html`. Real install and device behavior were not tested.
- Money visibility controller: `app.js` (`dashboardBalanceVisibility`) masks
  Home dashboard money only. The balance-hide task's browser checks passed, but
  the broader master prompt requires the control on additional financial
  screens.
- Existing brand/logo assets and light/dark theme definitions are present.
- Kotlin tests cover a few pure billing conversion/message functions only.

### Partial, broken, or unsafe business behavior

- Party creation has no edit, archive, secondary phone, notes, reliable
  transaction-level opening balance, sorting, or safe delete policy.
- Party balances are mutable fields, not derived from posted ledger entries.
- Customer receipts are not a standalone workflow. Customer payment is embedded
  as `paid now` on a sales bill.
- Supplier payment is partly separate in the UI, but `openSupplierPayment`
  stores a supplier payment in `bills` with a synthetic one-line `items` array
  as well as in `payments`; this violates the no-fake-product/document
  requirement.
- Active invoice and supplier-payment method selectors now use the four
  approved methods. Previously saved legacy `Cheque`/`Other` values are not
  migrated or normalized.
- There is no allocation model for invoice/purchase balances, advances, or
  unallocated credits.
- JavaScript money calculations use `Number`/floating-point values.
- `openBill` can decrement stock below zero; there is no movement ledger,
  reservation, receiving, return, adjustment, or duplicate dispatch protection.
- `openBillLegacy` remains as an obsolete second bill workflow, with different
  validation/stock behavior. The active path and old path need to be isolated
  before removal.
- `invoicePreview` and `drawBillCanvas` are reassigned/wrapped multiple times
  later in `app.js`; document rendering is difficult to reason about and needs
  regression coverage before refactoring.
- `bills()` labels a browser print flow as “Save PDF”; actual PDF output depends
  on browser print-to-PDF. Multi-page A4 behavior and historical-document
  re-opening/export were not verified.
- JSON restore merges imported top-level properties into live state and saves
  immediately; it has no pre-restore backup, staging validation, or
  reconciliation.
- No pagination exists; global search, useful date filtering, and most reports
  are absent.

### Visually present but not connected to business logic

- Native Android `MoreScreen` displays Orders, Production, Purchases, Payments,
  Dispatch, Reports, BOM Recipes, Stock History, Activity Log, Alerts, Company
  Profile, and PIN Security buttons with empty `onClick` handlers.
- Native Android HomeScreen's “Add Client” action has an empty handler.
- Native Android currently calculates a receivable from bills only and does not
  model separate customers, suppliers, receipts, or ledgers.
- Native Android does not implement its declared Room storage dependency.

## Security and reliability findings

- The backend foundation implements and tests owner provisioning, password
  hashing, expiring sessions, CSRF logout, login limits, and a protected sample
  endpoint. It is not connected to the clients or production deployed.
- The PWA now has a sign-in UI tied to the same-origin auth API, but the
  dashboard still reads legacy localStorage records and is not gated by that
  session. Password change/recovery, guest isolation, complete business API
  authorization, and production deployment remain.
- There is no guest mode or owner/guest data boundary.
- `localStorage` and Android `SharedPreferences` contain business records in
  client-readable JSON; this is not an acceptable production source of truth.
- The service worker now bypasses same-origin `/api` requests; private API
  caching has not been verified against a deployed API.
- `index.html` has a restrictive meta CSP, but it does not replace server
  headers, authentication, API authorization, or safe data storage.
- Several JSON parsing/import paths swallow or reduce errors; backup restore
  and data corruption handling need explicit reporting and recovery.
- Payment posting writes limited audit events and enforces idempotency; there
  are no reversal workflows, comprehensive audit history, or general
  concurrent-write safeguards.
- The app has no verified automatic backup or successful restore test.

## UI, language, PWA, and test findings

- `styles.css` still has numerous layered theme and responsive overrides. A new
  glass visual layer was checked in light/dark at mobile width, but a full
  interaction/accessibility audit across screens remains open. The supplier
  Record payment button retains its earlier dark-mode fix.
- The web UI has English and Urdu strings, but many forms, errors, dialogs,
  tables, and operational labels remain hardcoded in English. Setting
  `dir="rtl"` alone does not establish complete RTL support.
- `manifest.webmanifest` uses the product label “AMS Works”; icon and install
  behavior have not been verified on Android.
- `sw.js` caches the app shell and successful static GET requests, bypassing
  `/api`; no offline/online status or sync timestamp is provided.
- Twelve backend/schema/auth/payment/static-serving tests now pass. Web
  business-flow tests, accessibility tests, and visual regression tests are
  still absent.
- Browser inspection of the current workspace build showed no horizontal
  overflow at 375px and computed glass surfaces in both themes. This is a
  limited visual check, not a responsive acceptance suite.
- `BillingTest.kt` is the only test file found; Android tests/build are
  currently unverified because Gradle tooling is missing.

## Duplicate code and migration risks

- `app.js` contains `openBillLegacy` beside the active `openBill`.
- `invoicePreview`/`drawBillCanvas` have several subsequent reassignment
  wrappers.
- Web and Android implementations have independent schemas, calculations, and
  storage; migrating one does not migrate the other.
- Browser `localStorage` is origin/device-specific and cannot be inspected or
  backed up from this source workspace. Existing owner records must be exported
  by the owner from the running app before any migration.
- Android records are in device `SharedPreferences`; they require a separately
  verified export/import path.
- No destructive storage change is authorized by this audit.

## Architecture recommendation

Use a modular-monolith Node.js backend and a transactional SQLite database on a
single cloud VM/container with a durable attached volume. Node.js v26.10.0 and
its built-in `node:sqlite` API were verified in this environment. This avoids
an ephemeral serverless filesystem and keeps database credentials off the
browser. Keep one application instance/database writer initially; use SQLite
transactions, foreign keys, indexes, backups, and a tested restore procedure.

The deployment provider and persistent volume are not configured in this
workspace, so the cloud host is a recommendation, not a completed selection or
deployment. Before production use, select and test a provider with durable
storage, encrypted backups, monitoring, HTTPS, and restore capability. Do not
scale multiple independent SQLite writers across ephemeral instances.

## Safe migration plan

1. Preserve current code and do not clear browser or Android storage.
2. Ask the owner to export web JSON from the existing PWA and Android JSON from
   the native app; retain source exports unchanged and securely.
3. Implement a versioned database schema and import tooling that writes to a
   staging database, never directly over live data.
4. Validate record counts, party types, monetary totals, invoice totals,
   payment references, and stock quantities against source exports.
5. Reconcile known customer/supplier account sequences and flag ambiguous or
   duplicated records for owner review.
6. Produce a verified backup of the staging database and test restoration.
7. Compare old/new views and workflows with owner-approved records before
   switching the app to the API.
8. Retain the old exports and old storage path until the owner approves the
   migrated results; never silently delete or overwrite them.

## Phase 1 and Phase 2 progress

- Audit performed from source files and available runtime evidence.
- `node --check app.js` and backend syntax checks: passed.
- SQLite migration, owner provisioning, auth, static serving, sales-invoice,
  purchase-bill, receipt, and supplier-voucher posting: 14 tests passed.
- Android Gradle tests/build: blocked by missing wrapper and system Gradle.
- No database migration or production backup performed.
- No production deployment or real-device verification performed.
- Phase 2 remains in progress: actual owner provisioning, guest isolation,
  business data auth/migration, restore tests, and deployment remain. Phase 3 has begun with
  payment posting endpoints; other business workflows remain unimplemented.
- Phase 4 has begun with visual polish only; the business UI is not connected
  to the backend and its flows are not complete.
