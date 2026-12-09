# Architecture

TruePhase is a local-first progressive web app (PWA). Everything runs in the browser: there is no TruePhase server, no account, and no backend API. Health data is stored on the user's device in IndexedDB, and predictions are calculated on the device.

Everything described here is on `main`. Work that is still planned is listed in [`plan.md`](../plan.md).

## Overview

```
┌──────────────────────────── Browser ────────────────────────────┐
│                                                                 │
│   React UI (pages, calendar, forms)                             │
│        │                         │                              │
│        ▼                         ▼                              │
│   Repositories              Prediction + insights               │
│   (validated CRUD)          pure TypeScript, no I/O             │
│        │                                                        │
│        ▼                                                        │
│   Dexie ──► IndexedDB "TruePhase"   ◄── private user records    │
│                                                                 │
│   Service worker ──► Cache Storage  ◄── static app files only   │
└─────────────────────────────────────────────────────────────────┘
              │
              ▼
     Static host: Cloudflare Workers static assets (HTML, JS, CSS, icons). It never receives health data.
```

## Layers

### UI: React + TypeScript + Vite

| Path | Responsibility |
| --- | --- |
| `frontend/src/main.tsx` | Mounts the app inside `BrowserRouter`. |
| `frontend/src/app/` | Routes (`App.tsx`) and the responsive navigation shell (`AppShell.tsx`). |
| `frontend/src/pages/` | Route components: Overview (`/`), Calendar (`/calendar`), Insights (`/insights`), the unlinked Demo page (`/demo`) and Settings (`/settings`). |
| `frontend/src/features/settings/` | Display preferences in `localStorage` (theme, where estimates appear) and the JSON export. Health records never go in `localStorage`. |
| `frontend/src/features/dailyLogs/` | The daily log form shown under the calendar. |
| `frontend/src/demo/` | The synthetic presentation profile and its opt-in seeding. See [DEMO_SETUP.md](DEMO_SETUP.md). |
| `frontend/src/styles/` | Shared theme and responsive CSS. |

Pages depend on repository **interfaces**, not on Dexie directly. For example, `CalendarPage` takes an optional `repository` prop that defaults to the IndexedDB implementation, so tests and future features can pass in a different one.

### Domain models and validation

- `frontend/src/models/types.ts` defines the shared `PeriodRecord` and `DailyLog` types.
- `frontend/src/models/validation.ts` contains shared validators: `isValidDate`, `isValidPeriodRecord`, `isValidDailyLog` and `canSavePeriod`.
- `frontend/src/features/periods/periodValidation.ts` contains the period validator the calendar uses. It returns error messages for the form.

> **Known duplication:** period-record validation still exists in both `models/validation.ts` and `features/periods/periodValidation.ts`. Daily logs use only `isValidDailyLog`. See [DATA_MODEL.md](DATA_MODEL.md#validation).

### Persistence: Dexie over IndexedDB

- `frontend/src/features/periods/periodDatabase.ts` defines the Dexie database `TruePhase` at **schema version 2**. Version 1 (unchanged, as released) has `periods` (`&id,startDate`). Version 2 adds `dailyLogs` (`&date`). Existing installs upgrade from 1 to 2 when the app opens, keeping all periods.
- `frontend/src/features/periods/periodRepository.ts` defines the `PeriodRepository` interface (`list`, `save`, `remove`) and its IndexedDB implementation.
  - `save` validates the record, then checks for overlaps **inside a read-write transaction**, so two saves can't race past the overlap check.
  - `list` and `save` refuse to continue if stored data fails validation (`InvalidStoredPeriodError`), rather than silently overwriting it.
- `frontend/src/features/periods/dailyLogRepository.ts` defines `DailyLogRepository` (`list`, `getByDate`, `save`, `remove`) and its IndexedDB implementation.
  - `save` runs inside a read-write transaction (`"rw"`) to merge partial updates into any existing record for that `date`, preserving untouched fields without creating duplicate entries.
  - `list`, `getByDate`, and `save` fail closed (`InvalidStoredDailyLogError`) if stored data is malformed.
- `periodDatabase.test.ts` reproduces a real upgrade: it creates a database with a separate version 1 class, adds periods, reopens it with `PeriodDatabase`, and checks that the periods, the `startDate` index and period validation are intact and `dailyLogs` works.
- Automated persistence tests (`periodRepository.test.ts` and `dailyLogRepository.test.ts`) verify CRUD operations, date uniqueness, partial-edit merging, validation rejection, and persistence across database reconnections using synthetic test records (`fake-indexeddb`).

#### Browser storage limitations

- **Origin- and profile-scoped:** IndexedDB is isolated per browser profile and origin; records do not sync across browsers or devices.
- **Volatile under user or OS cleanup:** Clearing browser site data deletes the `TruePhase` database permanently, and private/incognito sessions discard IndexedDB data when closed.
- **Storage eviction:** Browsers may evict non-persistent IndexedDB storage under severe disk pressure or extended inactivity (notably Safari/iOS WebKit).
- **No built-in encryption:** Records are stored unencrypted on disk; device-level encryption and OS user accounts protect physical access. See [PRIVACY.md](../PRIVACY.md#important-limits) for user-facing guidance.

See [DATA_MODEL.md](DATA_MODEL.md) for fields, keys and migration rules.

### Offline shell: service worker

- `frontend/scripts/build-sw.mjs` runs after `vite build` and writes `dist/sw.js`. The worker's cache name is a hash of the list of built files.
- **What it caches:** only the app shell (`/`, manifest, favicon, icons, and the built JS and CSS). It deliberately doesn't cache `/index.html`, because Cloudflare redirects that path to `/`, and a cached redirect can't answer a page load.
- **Page loads:** it tries the network first and falls back to the cached app shell (`/`). Static files come from the cache first.
- **What it leaves alone:** requests to other origins, non-GET requests and `/api/` paths.
- It never reads or writes IndexedDB.
- It is registered only in production builds (`import.meta.env.PROD`). `npm run dev` never registers it.

### Prediction engine

`frontend/src/features/predictions/predictNextPeriod.ts` is a pure TypeScript module. It takes validated `PeriodRecord[]` plus the local date and returns an estimate with a calibrated date range and confidence, or an "insufficient data" result. It does not import React or read IndexedDB itself. The calendar loads history through the repository, passes it to the engine, and displays the estimated start window separately from recorded periods. See [PREDICTIONS.md](PREDICTIONS.md).

### Insights

`frontend/src/features/insights/cycleInsights.ts` is also pure: it takes the prediction result, period records and daily logs and returns the fertile window, PMS days, the user's PMS pattern and a cycle timeline. `InsightsPage` loads periods and daily logs through their repositories and renders the results. Nothing is stored. See [INSIGHTS.md](INSIGHTS.md).

## Data flow

### Saving a period

1. The user selects dates in the `CalendarPage` form.
2. The page validates the form, then calls `repository.save({ id, startDate, endDate })`. New records get their ID from `crypto.randomUUID()`.
3. Inside a Dexie transaction, the repository checks the stored records, rejects overlaps, and writes the record.
4. The page reloads the list from the repository and redraws the calendar.

No network request is made at any step.

### Saving a daily log

1. Selecting a calendar day sets the `DailyLogForm` date to that local `YYYY-MM-DD` key, even inside a period. The form calls `indexedDbDailyLogRepository.getByDate(date)` and shows that log or an empty form.
2. On save, the form validates with `isValidDailyLog` and sends every field to `save`, so `null` and `[]` clear values. The repository merges and writes inside a read-write transaction, keyed by date.
3. Results of a load, save or delete that finish after the user picks another date are ignored. On `InvalidStoredDailyLogError` the form locks rather than overwrite the stored record.
4. The period repository is never called, so a period on the same date is unchanged. `DailyLogForm.test.tsx` covers these UI cases in jsdom.

No network request is made at any step.

### Opening the app offline

1. The first online visit installs the service worker and caches the app shell.
2. Later, while offline, a page load falls back to the cached app shell, and the JS and CSS load from the cache.
3. The app reads records from IndexedDB as usual.

Deep links such as `/calendar` or `/demo` load offline from the cached app shell. On a first online visit, the static host must serve `index.html` for any app path (an SPA rewrite).

### Viewing Insights

1. `InsightsPage` lists periods and daily logs through their repositories.
2. It calls `predictNextPeriod`, then the pure functions in `cycleInsights.ts`, with the local date.
3. It renders the results. Nothing is written and no network request is made.

### Loading the demo profile

1. On `/demo`, the user clicks **Load synthetic demo data**.
2. `seedDemoData` validates the bundled `demoData.json`, then writes all periods and daily logs in one transaction. It refuses if either store already has data, so real records are never mixed with or replaced by demo data.

## Architecture decisions

These summarize ADR-001 to ADR-005 in [`plan.md`](../plan.md#2-architecture-decisions-proposed-for-team-approval):

1. **Local-first health data.** No telemetry, analytics or cloud sync without a privacy review and an explicit opt-in design.
2. **The service worker caches static files only.** IndexedDB is the source of truth for user records.
3. **Predictions run in the browser.** Python is used for research only.
4. **Collect as little data as possible.** Don't add profile fields just because a research model uses them.
5. **Predictions are estimates, not medical advice.**

## Not in scope

This list matches the plan's alpha scope:

- A backend server
- User accounts
- Cloud sync
- Push notifications
- Third-party analytics
