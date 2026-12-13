# AMS Works PWA Guide

## Current assets

- Shell: `index.html`.
- Manifest: `manifest.webmanifest`.
- Service worker: `sw.js`.
- App: `app.js`.
- Styles: `styles.css`.

The manifest requests standalone display and provides the app icon. Real
installability, Android home-screen launch, and update behavior have not been
verified on a physical device.

The service worker caches the application shell and static assets. It bypasses
same-origin `/api` requests so private API responses are not stored in Cache
Storage. When signed in, the web PWA loads and saves its owner-scoped state
snapshot through the API. Local changes remain in the browser if offline and
are retried after connectivity returns; they are not posted to the relational
accounting ledger while offline.

Next PWA work: show persistent online/offline and last-sync status, verify
service-worker updates against the deployed Netlify/API proxy, test Android
install/launch, and ensure session handling on app restart.
