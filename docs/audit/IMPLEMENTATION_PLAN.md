# AMS Works Implementation Plan

Updated: 2026-12-13

This plan follows the supplied Master Implementation Prompt and current
`PROJECT_AUDIT.md` / `REQUIREMENTS_AUDIT.md`. Work is phased; a phase is not
complete until its required tests pass. Existing local storage must remain
available until a safe, owner-verified migration is complete.

## Recommended architecture

Use a modular-monolith Node.js API with a transactional SQLite database stored
on a single cloud VM/container with a durable attached volume. The browser and
Android clients call the API; neither connects directly to the database.
Node.js v26.10.0 and built-in `node:sqlite` were verified locally, so the first
development backend can avoid a native third-party database dependency.

Production hosting is not configured. Before deployment, select a provider
that guarantees persistent volume durability, encrypted backups, HTTPS,
monitoring, and verified restore. Do not use an ephemeral serverless filesystem
or run independent SQLite writers on multiple stateless instances. If future
availability/concurrency requirements exceed one writer, re-evaluate a managed
SQLite-compatible/libSQL deployment without moving credentials into the PWA.

The backend must use environment variables for owner provisioning, session
signing, database path/connection, and deployment settings. No real secret is
to be written to this repository.

## Preservation and migration strategy

1. Do not clear or rewrite `ams-local-v1` or Android SharedPreferences.
2. Require owner-generated web JSON and Android JSON exports before importing
   real records; those exports are not present in this workspace.
3. Record source counts and totals; import to a new staging database using
   versioned migrations.
4. Normalize legacy parties, bills, payments, and products; flag ambiguity
   (including synthetic supplier-payment item rows) instead of silently
   converting it to a purchase.
5. Reconcile record counts, invoice totals, party balances, payment totals,
   document references, and stock; test backup and restore on staging.
6. Run old and new reads in comparison mode; switch clients only after
   owner-approved reconciliation.
7. Retain original exports and a rollback path until explicit acceptance.
   Never perform a destructive production migration without a verified backup.

## Phases and execution sequence

### Phase 1 — Audit and baseline — COMPLETE

- Inspect all web and Android source, storage, PWA configuration, document and
  payment flows, and existing tests.
- Record current storage keys and object shape.
- Run JavaScript syntax check; record Android build limitation.
- Create/update the project audit, requirement matrix, and this plan.
- No real data migration, backup, deployment, or destructive operation.

**Exit criteria:** audit and baseline evidence written, risks and preservation
strategy identified.

### Phase 2 — Database, API, and authentication — IN PROGRESS

1. [x] Create a versioned SQLite schema and migration runner with foreign keys,
   constraints, indexes, integer minor-unit money, and quantity precision.
   Transaction-safe business repository operations remain.
2. [x] Add server configuration and `.env.example` with placeholders only.
3. [x] Implement one-time owner provisioning, secure password hashing, login,
   expiring/revocable HttpOnly SameSite sessions, logout, CSRF protection,
   login rate limits, a protected sample endpoint, and a PWA sign-in modal.
   Owner account provisioning and app-wide business-data authorization remain.
4. Implement a separate read-only guest data context; test that guest routes
   cannot query or mutate owner data.
5. [x] Add `/api/health`, auth/session, logout, protected profile,
   sales-invoice/purchase-bill/payment routes, and same-origin static app
   serving; the current legacy UI still reads localStorage without an
   app-wide session gate.
6. Add migration/import tooling that reads only explicit exported files and
   writes to staging; do not switch or delete the current localStorage app.
7. [x] Add in-memory API/schema/auth tests for owner provisioning, constraints,
   rate limits, origin checks, CSRF logout, revocation, expiry, HTTPS
   configuration, static-serving allowlist, and invoice/purchase/receipt/
   voucher posting.
   Guest-isolation, migration-validation, and restore tests remain.

**Exit criteria:** not met. Guest isolation, client integration, staging
import, restore tests, and host selection remain.

### Phase 3 — Accounting and core business workflows — IN PROGRESS

1. [ ] Implement customer/supplier master data and archival. Schema exists;
   API list/create/edit/archive operations remain.
2. [ ] Implement immutable opening entries and transaction-derived ledgers.
   Invoice/purchase/receipt/voucher ledger entries now post atomically; opening
   entries and balance reads remain.
3. [ ] Implement sales invoices and independent customer payment receipts.
   The PWA now has a standalone local receipt form/view that does not create an
   invoice or product and updates the aggregate customer balance. It is not
   connected to the authenticated receipt API; invoice-level allocations,
   server-backed history, oldest-first allocation and reversal remain.
4. [ ] Implement supplier purchase bills and independent supplier payment
   vouchers; remove the synthetic product representation only after legacy
   import rules and rollback are tested. Voucher posting exists in the API;
   purchase-bill/voucher posting APIs are tested; receiving, UI/history, and
   legacy UI replacement remain.
5. Implement payment allocations (selected, oldest-first, partial, advance,
   unallocated), idempotency, reversal, and atomic updates.
6. Implement purchase receiving, production postings, stock movement ledger,
   reservations, dispatch, returns, adjustments, and negative-stock policy.
7. Implement orders/statuses and duplicate-dispatch prevention.
8. Add exact customer/supplier sequence tests, overpayment, reversal,
   concurrent-write, rollback, and decimal precision tests.

**Progress:** sales-invoice, purchase-bill, receipt, and voucher posting endpoints enforce
owner session + CSRF and use integer paisa, idempotency, atomic ledger/audit
writes, and allocation limits. Invoice posting derives line and document totals
and neither invoice nor purchase posting mutates stock. Fourteen local backend
tests pass. No business client uses these routes yet.

**Exit criteria:** not met. Complete customer/supplier sequences, purchase
receiving and UI/history integration, allocations/reversals, inventory
workflows, client integration, and migration approval are still required.

### Phase 4 — Client integration, reporting, documents, and PWA — IN PROGRESS

1. Integrate the web PWA with authenticated APIs while retaining a tested
   export/rollback path. Not implemented.
2. Add actual dashboard totals, recent transactions, date filters, and
   data-backed charts with empty states.
3. Add global search and all eight required reports with pagination and
   authorization.
4. Extend the existing shared money-visibility state to lists, ledgers,
   reports, and stock valuation; do not mask official documents.
5. Preserve company identity while stabilizing document renderers and
   implementing receipts, vouchers, purchase documents, A4/multi-page print,
   verified PNG/PDF exports, and historical reopen.
6. Complete English/Urdu translation coverage, RTL/LTR tests, theme/state
   consistency, and mobile/desktop responsive tests.
7. Update PWA caching to cache only the app shell/static resources, never
   private API responses; add online/offline and sync-state messaging without
   claiming offline financial writes.

**Progress:** an ivory/navy glass styling layer and mobile-visible owner login
control have been added to the web shell; the app-shell cache is `v42`. The
customer payment receipt is saved as a shareable document. The web PWA now
loads and writes an owner-scoped state snapshot through authenticated API
routes, with revision checks and an explicit conflict-resolution choice.
Production hosting, cloud backup/restore, full relational ledger integration,
and Android sync are still outstanding.

**Exit criteria:** browser tests, API authorization tests, print/export tests,
responsive and bilingual checks, PWA update/install checks pass.

### Phase 5 — Backup, biometrics, security, and release hardening — NOT STARTED

1. Implement secure automatic/manual backup, timestamps, integrity checks, and
   tested restore/recovery documentation.
2. Add WebAuthn only after password/session authentication is stable; server
   verifies challenges, origin, RP ID, signature, ownership, expiry, and replay.
3. Add credential revocation and password fallback; test on a supported device
   or report biometric behavior as unverified.
4. Review CSP/security headers, cookies, CSRF, rate limits, audit-event
   redaction, dependency footprint, backup confidentiality, and failure paths.
5. Run full regression tests, accessibility checks, performance tests, Android
   device tests, and deployment smoke tests.
6. Deploy only after owner-approved data reconciliation, verified backup, and a
   rollback plan.

**Exit criteria:** critical tests pass, deployment and restore are verified,
remaining device/provider limitations are explicitly reported.

## Existing features to preserve

- Company name, supplied web logo/crest, phone/address, and established bill
  visual identity.
- Existing PWA navigation and installable shell.
- Existing web customer/supplier/product/bill data and export path.
- Existing English/Urdu toggle and light/dark theme while completing their
  coverage.
- Existing browser print/PNG/CSV/JSON backup functions until replacements are
  verified.
- Existing Android app and its native backup/export until cross-platform
  migration is validated.
- Existing Kotlin paisa conversion and bill calculations, with regression
  tests.

## Critical risks and controls

| Risk | Control |
|---|---|
| Browser/device-local records are the only current data source | Preserve exports; use staging migration and reconciliation; do not clear old storage. |
| Mutable floating-point balances can drift | Replace with posted ledger transactions and integer paisa; verify opening balances. |
| Supplier payments look like itemized bills | Preserve legacy record evidence; classify carefully during import; issue new voucher-only records. |
| No authentication or guest boundary | Add server-side authorization before exposing private records through APIs. |
| No deployment target or secrets | Keep deployment unclaimed; require provider selection and secrets outside source control. |
| Service worker can cache future API responses | `/api` requests are now bypassed; verify against the deployed client/API origin before release. |
| Web and Android stores diverge | Define separate source exports and reconcile them; do not merge records silently. |
| No Git history in workspace | Avoid destructive edits; create reviewable changes and retain backup copies before schema/data changes. |
| Android build runner unavailable | Restore/provide Gradle wrapper or install approved Gradle before claiming Android tests. |

## Current execution status

- Phase 1: complete for source audit and local baseline only.
- Phase 2: in progress; database/auth foundation and thirteen local tests pass.
  Existing web/Android storage is untouched. Guest isolation, frontend/API
  integration, data import, and deployment are still required.
- Phase 3: in progress; invoice/purchase/receipt/voucher posting APIs are
  implemented and tested, but not yet used by either client.
- Phase 4: in progress; only the initial glass visual treatment is done.
- Phase 5: not started.
