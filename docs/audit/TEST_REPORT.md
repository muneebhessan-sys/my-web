# AMS Works Test Report

Updated: 2026-12-13

## Phase 1 baseline

- `node --check app.js`: passed.
- Android build and `BillingTest.kt`: not run; Gradle wrapper JAR/script and
  system Gradle are unavailable.
- No frontend test suite existed before Phase 2.

## Backend authentication and accounting-posting tests

Command: `npm test`  
Runtime: Node.js v26.10.0, in-memory SQLite databases; no production records.

1. `initial migration creates constrained business schema with foreign keys`
   — passed.
2. `owner provisioning hashes passwords and refuses a second owner` — passed.
3. `payment schema accepts only the four approved methods and stores minor units`
   — passed.
4. `owner routes require a valid authenticated session and logout revokes it`
   — passed.
5. `invalid credentials are generic and login attempts are rate limited`
   — passed.
6. `cross-origin sign-in and public registration are rejected` — passed.
7. `expired sessions do not authorize owner access` — passed.
8. `production configuration requires HTTPS and secure cookies` — passed.
9. `same-origin server serves the app shell and only allowlisted static assets`
   — passed.
10. `sales invoice posts exact totals and ledger debit, then accepts receipt allocation`
   — passed.
11. `customer receipt posts independently, allocates safely, and replays idempotently`
   — passed.
12. `purchase bill posts supplier payable without receiving stock, then accepts voucher allocation`
   — passed.
13. `supplier voucher posts as a separate payable debit with explicit allocation`
    — passed.
14. `payment validation failures roll back all writes and mutation requires CSRF`
    — passed.

Result: 14 passed, 0 failed.

JavaScript syntax: `node --check` passed for the changed API and accounting test
files; baseline checks for `app.js` and backend files also passed earlier.

## Browser and glass UI checks

- Current workspace PWA served with the Node same-origin app/API server at
  `http://127.0.0.1:8767/`.
- Mobile owner button opened the email/password form at a requested 375px
  viewport; browser content and document widths both measured 360px (no
  horizontal overflow). The form was inspected, not submitted.
- No real owner exists in this isolated preview database, so successful
  credential login was not tested.
- Light and dark themes: glass card surface and blur styles present.
- Desktop and mobile owner-button layouts were checked: desktop label visible,
  mobile profile icon visible; content/document widths matched at both sizes.
- Owner account button stayed visible while toggling between light and dark
  themes; preview restored to dark with the sign-in form open.
- Supplier payment form exposes only Cash, Bank Transfer, JazzCash, and
  Easypaisa; dark-theme gold action button has dark text and readable contrast.
- Existing brand logo, company name, phone, and Gujranwala location remained
  unchanged. No business records were created or changed in this visual check.
- This was a spot check only; Android, full form validation, keyboard/focus
  states, screen readers, Urdu RTL, and visual regression remain untested.

## Owner sign-in and standalone customer receipt update

- `node --check app.js`: passed.
- `npm test`: 14 passed, 0 failed.
- Browser sign-in modal: heading is “Owner Sign in”; no intro, local-data
  migration notice, or pre-submit service note is rendered. Validation/server
  errors remain available after submit.
- Browser payment flow: a PKR 12.34 receipt reduced a test customer balance
  from PKR 50.00 to PKR 37.66 and added one `INBOUND` payment. The test
  confirmed bill count remained 0 and product count remained 0. Temporary
  test localStorage data was restored afterward.
- Supplier payment action in dark theme computed to a gold gradient with
  dark text (`rgb(7, 20, 38)`); the customer receipt action is visible.
- At a 375px requested mobile viewport, document width equaled scroll width
  (360px in the browser's effective viewport). Dark/light modal blur and the
  dark modal's translucent gradient were verified.
- No production owner login, database migration, persistent API receipt,
  cross-device sync, or real customer data was used or verified.

## Not tested

- App-wide business data integration, guest isolation, purchase receiving,
  invoice/purchase UI/history, oldest-first allocation, reversals, complete
  accounting sequences, stock/production/order workflows.
- Disk-backed migration/backup/restore, cloud provider, HTTPS deployment,
  multiple-process load, browser/PWA integration, Android build or device.
- Existing owner records were not exported, migrated, or modified.
