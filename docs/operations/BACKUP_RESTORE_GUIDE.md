# AMS Works Backup and Restore Guide

## Current state

The web PWA offers manual JSON export/import from localStorage. The Android app
offers JSON export/import from SharedPreferences. Neither is a secure server
backup, and restore has not been verified. The backend database has no
automated backup/restore job yet.

## Safe current handling

- Export source records from each device before migration.
- Keep original export files private and unchanged.
- Do not upload backups into a public web directory or share them with guests.
- Do not restore into production; the current import flows do not provide
  staged validation or reconciliation.
- Retain a separate copy before any manual restore.

## Future acceptance

Implement encrypted timestamped backups, integrity verification, off-host
retention, migration snapshots, and restore drills into an isolated test
database. A created file alone is not a verified backup.
