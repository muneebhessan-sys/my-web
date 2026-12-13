# AMS Works Authentication and Security

Status date: 2026-12-13

## Implemented backend foundation

- The PWA top-right owner button opens an email/password form and uses the
  same-origin `/api/auth/session`, `/api/auth/login`, and `/api/auth/logout`
  endpoints. The session token remains in memory; the server session cookie is
  HttpOnly.
- The Node server now serves only an explicit allowlist of PWA assets alongside
  the API, so same-origin login works without CORS.
- Exactly one owner row is allowed by `owners.id = 1`; provisioning refuses to
  replace an existing owner.
- Owner passwords are hashed with Node.js `scrypt` (`N=32768`, `r=8`, `p=1`,
  64-byte derived key, random 16-byte salt).
- Login responses are generic for invalid credentials.
- Failure limits are persisted in SQLite per source IP and IP/email hash:
  five failures block for 15 minutes.
- Sessions use 32 random bytes; only a SHA-256 token hash is stored.
- Session cookies are HttpOnly, SameSite=Strict, path-scoped, time-limited, and
  Secure in production configuration.
- Owner profile requires a valid, unexpired, unrevoked server-side session.
- Sales-invoice and customer/supplier payment writes require that session and
  its CSRF token; those routes are not integrated into the business UI.
- Logout requires the session-bound HMAC CSRF token and revokes the session.
- Login/logout reject a mismatched Origin when one is supplied.
- API responses are `Cache-Control: no-store`; no CORS access is granted.
- No public registration route exists.

## Provisioning

Copy `.env.example` to a private `.env`, replace every placeholder, then run:

```powershell
npm run db:migrate
npm run owner:provision
```

`OWNER_EMAIL` and `OWNER_PASSWORD` are consumed only by the provisioning
command. Remove/rotate the plaintext password value after provisioning and
protect the `.env` file. No real credentials are present in this repository.

## Not yet implemented or verified

- The current PWA dashboard still reads localStorage and is not gated by the
  owner session. Signing in does not migrate or authorize those old records.
  Android does not use this auth API.
- No owner account is provisioned in the current workspace preview database;
  the UI cannot successfully sign in until the owner is provisioned.
- Password change/recovery, guest isolation,
  biometric/WebAuthn, persistent audit events, production HTTPS deployment,
  proxy/IP configuration, and security headers at the hosting layer remain.
- Rate limiting and session behavior have not been tested under multi-process
  production load.
- This is a development foundation, not a production security certification.
