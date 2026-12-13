# AMS Works Architecture

Status date: 2026-12-13

## Target

```text
Web PWA / Android client
          |
          | HTTPS, same-origin API, secure session cookie
          v
Node.js modular-monolith API
          |
          | parameterized SQL, transactions, foreign keys
          v
SQLite database on a durable attached cloud volume
```

The browser and Android clients must not connect directly to SQLite. The API is
the authorization boundary and the source of truth for owner business records.
The first deployment should be one Node process/instance with a persistent
volume; ephemeral/serverless local filesystems and multiple independent SQLite
writers are not supported.

## Current implementation

- `server/api.cjs`: JSON API and owner/auth routes.
- `server/auth.cjs`: password hashing, owner provisioning, session tokens,
  CSRF token derivation, cookie/session lookup.
- `server/config.cjs`: environment validation.
- `server/db.cjs`: SQLite connection, pragmas, and numbered migration runner.
- `server/migrations/0001_core.sql`: owner/session and business schema.
- `server/migrations/0002_owner_app_state.sql`: owner-scoped, revisioned web
  app-state snapshot used by the current PWA sync bridge.
- `server/index.cjs`: API process entry point.
- `index.html`, `app.js`, and `styles.css`: PWA stores a local cache and
  synchronizes the current app state with the authenticated owner API. Writes
  use revision checks; a stale device copy is not allowed to overwrite newer
  cloud data.
- `android/`: independent Compose app; it is **not yet integrated with the API**
  and still uses SharedPreferences.

## Storage and transaction model

Use integer paisa for money, integer thousandths for quantities, foreign keys
for owner-scoped relationships, unique document/idempotency keys, and SQLite
transactions for every multi-record posting. Posted financial records are
corrected through reversals, not deletion. Schema presence alone does not mean
those workflows are implemented.

The current PWA compatibility sync stores its existing `bills`, `parties`,
`products`, and `payments` arrays as one JSON snapshot in `owner_app_state`.
This makes the current web app available across devices without claiming that
its older local accounting flows have been migrated into the relational
ledger. Concurrent edits are protected with a revision check and require
manual reconciliation rather than silently replacing a newer snapshot.

## Deployment recommendation and limits

Node v26.10.0 and `node:sqlite` were verified locally. Recommend a single
cloud-hosted Node instance backed by a durable, encrypted block volume, with
automated encrypted backups and restore drills. The deployment provider/domain
have not been selected or configured. Before production, verify the provider's
volume durability, access controls, monitoring, HTTPS termination, backup
retention, and restore procedure.

## Current API surface

- `GET /api/health`: public liveness response.
- `POST /api/auth/login`: owner credential verification, rate limited.
- `GET /api/auth/session`: reports the current session and CSRF token.
- `POST /api/auth/logout`: CSRF-protected session revocation.
- `GET /api/owner/profile`: protected owner profile.
- `GET /api/owner/state`, `PUT /api/owner/state`: authenticated web snapshot
  sync with CSRF protection and optimistic revision checks.

The PWA sync bridge is implemented, but the separate relational business
posting APIs are not yet integrated into the legacy accounting screens; Android
is also not connected to this owner-state endpoint.
