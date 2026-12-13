# AMS Works Database Migration Guide

Status: schema bootstrap exists; legacy-data import has not been implemented or
run.

## Existing source stores

- Web: browser `localStorage` key `ams-local-v1`, state properties
  `lang`, `theme`, `bills`, `parties`, `products`, `payments`, `setup`.
- Android: `SharedPreferences` file `ams`, JSON keys `bills` and `catalog`.
- These stores are separate and may contain different records.

## Safe migration sequence

1. Keep the existing app and storage unchanged.
2. Have the authorized owner export JSON from each device/app that contains
   records. Source exports must be retained securely and unmodified.
3. Record source counts and totals; identify the source device and export date.
4. Create a staging database using `npm run db:migrate` with a staging
   `DATABASE_PATH`.
5. Implement and review an importer before using it. It must validate file
   shape, type, IDs, money ranges, party relationships, and line totals.
6. Preserve ambiguous legacy records for manual review. In particular, do not
   translate current supplier-payment synthetic `items` rows into purchased
   goods.
7. Reconcile counts, invoice totals, payments, customer/supplier balances, and
   stock against the original exports.
8. Back up staging and restore that backup into a second test database.
9. Obtain owner approval before switching a client to the API.
10. Retain the original export and rollback path until post-switch verification
    and owner acceptance.

## Not performed

No real data export, importer, staging import, database backup, restore, or
production migration was performed in this phase. Do not run a destructive
migration or clear browser/device storage.
