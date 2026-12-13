# AMS Works

## Project layout

- `index.html`, `app.js`, `styles.css`, `sw.js`, `manifest.webmanifest`, and
  `ams_company_logo.png`: web PWA shell and assets. These stay at the project
  root because their URLs and the static server are configured for that layout.
- `server/`: Node.js API, SQLite setup, authentication, and migrations.
- `test/`: automated Node.js backend and accounting tests.
- `android/`: separate Android application.
- `docs/audit/`: requirement audit, project audit, implementation plan, and
  test report.
- `docs/technical/`: architecture, database, API, and accounting references.
- `docs/operations/`: authentication, backup, migration, deployment, and PWA
  guides.

## Private owner configuration

The root `.env` file is excluded by `.gitignore`, but Git ignore does not stop
OneDrive from syncing it. This workspace is inside OneDrive and stays here as
requested; keep real credentials, the SQLite database, and backups outside
synced folders or provide credentials through the server host's environment.
Values configure the server but do not create an owner account; migration and
one-time provisioning are still required.

Set `SESSION_SECRET` to a random secret with at least 32 bytes, then set
`OWNER_EMAIL` and `OWNER_PASSWORD` privately in the process environment. Never
paste credentials into chat or commit them.

After Node.js 26.10 or later is available and environment variables are set,
run from the project root:

```powershell
npm run db:migrate
npm run owner:provision
npm start
```

`npm run owner:provision` creates the single owner account once. It refuses to
replace an existing owner. After the API is running, signing in synchronizes
the current web PWA state to the owner-scoped database snapshot. The first
device seeds an empty cloud account from its local records; another device
with no local records downloads the cloud copy. If both copies have unique
data, the app stops and asks you to back up and choose which copy to load.

This is a web-app sync bridge, not yet a full migration of old local records
into the relational accounting ledger. Android is not connected to this sync
endpoint.

## Verification

```powershell
npm test
```

Read `docs/audit/REQUIREMENTS_AUDIT.md` for implemented, partial, missing, and
unverified master requirements.
