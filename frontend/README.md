# TruePhase

TruePhase is a local-first cycle tracking app. The frontend uses React, TypeScript, Vite, and IndexedDB (through Dexie) for period records and daily logs. Next-period estimates and Insights are calculated in the browser.

## Getting started

Install Node.js 20.19+ or 22.12+ and npm. From the repository root, run:

```sh
cd frontend
npm ci
npm run dev
```

Open the local URL printed by Vite. Other commands:

```sh
npm run build
npm run preview
npm run typecheck
npm test
```

## Install and offline use

The production build includes a web app manifest, 192 px and 512 px icons, and a service worker. To check it locally:

```sh
npm run build
npm run preview
```

Open the preview URL on `localhost` or `127.0.0.1`, allow the first visit to finish loading, then use the browser's Install app option. A deployed build needs HTTPS for service workers and installation on supported browsers. The Vite development server does not register the service worker.

After the first successful visit, the app shell and routes can open offline. The worker caches only the generated HTML, JavaScript, CSS, manifest, and app icons. It does not cache API responses or cycle records. Period records and daily logs live in IndexedDB, separately from the service worker cache, so they remain available after online and offline reloads.

### Updates

Each build generates `dist/sw.js` with a cache name derived from the list of built files. When a new version is deployed, the browser installs the new worker in the background, and it takes over once every open TruePhase tab or installed window is closed. Open forms are never reloaded automatically. The new worker deletes older `truephase-shell-*` caches when it activates. It never touches IndexedDB.

### Limitations

- Service workers need HTTPS, or `localhost` during development. `npm run dev` does not register the worker; use `npm run build` and `npm run preview` to test offline behaviour.
- The app works offline only after one complete online visit.
- Install prompts vary by browser. Chromium browsers show an Install option, and iOS Safari uses Share → Add to Home Screen. Firefox desktop does not install PWAs.
- Browsers can evict site data under storage pressure, and private or incognito windows discard it when closed. IndexedDB is not a backup.

### Recovery

If the app shows a stale or broken version, open the browser's site settings or DevTools (Application → Service workers), unregister the worker, and reload. To reset only the app shell, clear the cache storage for the site and keep site data. Clearing all site data also deletes your stored period records and daily logs.

## App structure

| Route | Page |
| --- | --- |
| `/` | Overview |
| `/calendar` | Period entry, daily logs and the next-period estimate |
| `/insights` | Cycle timeline, fertile window, PMS days and PMS pattern |
| `/demo` | Loads the synthetic presentation profile. Nothing links to it; see [docs/DEMO_SETUP.md](../docs/DEMO_SETUP.md). |
| `/settings` | Theme, prediction visibility and JSON export |

- `src/app/` owns routes and the responsive navigation shell.
- `src/pages/` holds the route components above.
- `src/features/periods/` holds calendar date helpers, period form validation, the Dexie database, and the `PeriodRepository` and `DailyLogRepository` contracts with their IndexedDB implementations.
- `src/features/dailyLogs/` holds the daily log form shown under the calendar.
- `src/features/predictions/` holds the pure next-period engine. See [docs/PREDICTIONS.md](../docs/PREDICTIONS.md).
- `src/features/insights/` holds the pure fertile-window, PMS and timeline calculations. See [docs/INSIGHTS.md](../docs/INSIGHTS.md).
- `src/demo/` holds the synthetic demo profile and its opt-in seeding.
- `src/models/` holds the shared `PeriodRecord` and `DailyLog` types and validators. `isValidDailyLog` is used by both the daily log form and its repository.
- `src/styles/` holds the shared theme and responsive styles.

Period records and daily logs are stored in this browser's IndexedDB database and remain available after reloads. Browser storage can be cleared and is not an encrypted backup; avoid using a shared device for sensitive entries. Health data is not sent to a server.

## Deploying

Any static host works: upload `dist/` after `npm run build`. It needs:

- **HTTPS**, so the service worker and installation work.
- **An SPA fallback** that serves `index.html` for app paths, so `/calendar`, `/insights`, `/settings` and `/demo` load on a first visit or a reload.

### Cloudflare Workers

The site is deployed as a Cloudflare Worker that only serves static assets. `wrangler.jsonc` tells Cloudflare to upload `dist/` and to serve `index.html` for app paths (`not_found_handling: "single-page-application"`). No Worker code runs.

In the dashboard, under the Worker's **Settings → Build**:

| Setting | Value |
| --- | --- |
| Root directory | `frontend` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Non-production branch deploy command | `npx wrangler preview` (needs the `previews` block in `wrangler.jsonc`) |
| Environment variable | `NODE_VERSION` = `22` |

The `name` in `wrangler.jsonc` must match the Worker's name (`truephasedev`). `wrangler.jsonc` also runs `npm run build` before every deploy, so `dist/` is always fresh even if the dashboard build command is empty. Without that, Cloudflare would upload the source folder and the site would render blank.

To deploy by hand instead: `npm run build && npx wrangler deploy` (needs `wrangler login` or a `CLOUDFLARE_API_TOKEN`).

- **Headers:** `public/_headers` is copied into `dist/` and applied by Cloudflare:
  - a Content Security Policy that only allows the app's own files, so the browser blocks any third-party request
  - `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, a restrictive `Permissions-Policy`, and no framing
  - long caching for hashed `/assets/*`, and `no-cache` for `sw.js`, `index.html` and the manifest so updates are picked up
- **Keep these Cloudflare features off:** Web Analytics, Rocket Loader, Email Address Obfuscation and anything else that injects scripts. They would break the privacy promise, and the CSP would block them anyway.
- **Preview builds** get their own address. Browser storage is per address, so records (including the demo profile) don't carry between previews and production.

After the first deploy, check:

1. Open `https://<site>/demo` (the `*.workers.dev` address or a preview) directly in a private window. It should load, not 404.
2. In DevTools → Network, the response headers include `content-security-policy`, and the Console shows no CSP errors.
3. Load the app, go offline, and reload `/calendar`. It should still open with your records.
