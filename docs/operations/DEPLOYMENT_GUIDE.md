# AMS Works Deployment Guide

Status: owner web-state sync is implemented locally; no production deployment
target, GitHub repository, or Netlify site is configured.

## GitHub and Netlify readiness

The web PWA now sends and loads an owner-scoped state snapshot through
authenticated `/api/owner/state` routes. To use one account on laptop and
mobile, the frontend and API must be online and use the same persistent
database. The PWA keeps a local cache; signed-in changes sync to the API, and
revision checks stop an older device from silently overwriting newer cloud
data. Android is not connected.

Netlify can host the frontend, but the existing API uses SQLite and needs one
Node.js server with a durable disk. Do not put this SQLite database on a
serverless/ephemeral filesystem. Host the API on a persistent Node service
(Render with a persistent disk is one option), then add a Netlify same-origin
rewrite from `/api/*` to that API. The rewrite must be configured with the
actual API hostname before deployment. Set `PUBLIC_ORIGIN` to the public
Netlify site origin, use HTTPS, and verify cookies and `/api/health`.

This workspace is not currently connected to a Git repository or a Netlify
site. Before publishing, create a private GitHub repository, review the files
and `.gitignore`, and never commit `.env`, databases, or backups.

## Deploy sequence

1. Create a **private** GitHub repository and push the source after reviewing
   `.gitignore`. Never commit `.env`, a SQLite database, JSON backups, or owner
   credentials.
2. Deploy the API as one Node.js service that supports Node.js 26.10+ and a
   durable persistent disk. Configure:
   - `APP_ENV=production`
   - `HOST=0.0.0.0`
   - `PORT` from the host
   - `PUBLIC_ORIGIN=https://<your-netlify-site>`
   - `DATABASE_PATH` inside the mounted persistent disk
   - a generated `SESSION_SECRET` of at least 32 bytes
3. Before public use, run `npm run db:migrate` against the mounted disk. Run
   `npm run owner:provision` **once** with `OWNER_EMAIL` and `OWNER_PASSWORD`
   set privately; then remove the provisioning password from the service
   environment. Never re-run provisioning to change an existing owner.
4. Connect the private GitHub repository to Netlify. Publish the project root
   as static files (no frontend build command is required). Add a Netlify
   rewrite for `/api/*` to `https://<your-api-host>/api/:splat` with status
   `200`, before any fallback route. This lets browser requests and the
   HttpOnly session cookie stay on the Netlify origin.
5. Test login, `GET /api/health`, owner-state GET/PUT, and sign-in on a second
   device. Confirm that a saved test customer and receipt appear there.
6. Export a JSON backup from each device before the first cloud login. On the
   first login, the first device seeds an empty cloud snapshot. A device with
   its own unlinked local records will ask you to back them up and choose
   whether to load cloud data or explicitly replace cloud data.
7. Configure encrypted database backups and test a restore before recording
   real business transactions.

Netlify's static hosting alone is not enough for account-wide data. Until the
API host, persistent disk, proxy, owner account, and backups are configured,
do not use a public deployment for real business records.

## Local API

Requirements: Node.js 26.10.0 or later. Because this checkout is in OneDrive,
do not place the real `.env` or database in the project folder. Set private
environment values in PowerShell and keep the database outside the synced
folder:

```powershell
$env:APP_ENV = 'development'
$env:HOST = '127.0.0.1'
$env:PORT = '3000'
$env:PUBLIC_ORIGIN = 'http://127.0.0.1:3000'
$env:DATABASE_PATH = 'C:\AMS-data\ams.sqlite'
$env:SESSION_SECRET = $(node -e "process.stdout.write(require('node:crypto').randomBytes(48).toString('base64url'))")
$env:OWNER_EMAIL = 'your-owner-email@example.com'
$securePassword = Read-Host 'Owner password (minimum 12 characters)' -AsSecureString
$env:OWNER_PASSWORD = [System.Net.NetworkCredential]::new('', $securePassword).Password
npm run db:migrate
npm run owner:provision
Remove-Item Env:\OWNER_PASSWORD
npm start
```

Create `C:\AMS-data` first if needed. Provisioning is one-time. Verify
`GET /api/health`, owner login, a saved record, then sign in again after
clearing browser storage to confirm that the API restores that record.

The local API serves the PWA and its authenticated owner-state sync. The
separate relational sales/purchase/payment posting endpoints are not wired into
the legacy forms; this snapshot sync does not make those older accounting
flows a complete ledger.

## Production requirements

Use one API instance with a durable attached volume and encrypted
backup/restore support. Terminate TLS at a trusted HTTPS proxy, use Secure
cookies, restrict network access to the API, monitor disk/backup health, and
test restore before importing real records. No production deployment has been
performed.
