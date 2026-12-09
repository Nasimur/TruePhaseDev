# TruePhase

**A calm, private place to understand your cycle, one day at a time.**

TruePhase is a local-first menstrual cycle tracker built as an installable progressive web app (PWA). Record period dates and daily symptoms, review your calendar, and explore estimates derived from your own history. Your health records stay in your browser on your device.

> **Development status:** Alpha. Features and data-management options are still evolving. Read [Privacy and data](#privacy-and-data) before entering sensitive information.

<p align="center">
  <img src="docs/images/readme/overview-dark.png" alt="TruePhase overview in dark mode, showing cycle summary and daily check-in" width="900">
</p>

## What you can do

- **Track periods** by selecting dates on a monthly calendar or entering a date range.
- **Keep daily notes** about mood, energy, flow, pain and symptoms.
- **See a cycle overview** with recorded dates and a personalized next-period estimate when enough history is available.
- **Explore insights** such as estimated fertile-window dates, ovulation timing and PMS days or patterns.
- **Use light or dark mode** across a responsive desktop and mobile interface.
- **Install the PWA and use it offline** after its first successful online visit.

Estimates are calculated in the browser from the records you enter. They are informational only, not medical advice, diagnosis, or contraception.

## Screenshots

### Calendar

The calendar combines recorded period dates, daily logging and the next-period estimate.

| Light mode | Dark mode |
| --- | --- |
| ![Calendar page in light mode](docs/images/readme/calendar-light.png) | ![Calendar page in dark mode](docs/images/readme/calendar-dark.png) |

### Insights and overview

| Insights | Overview |
| --- | --- |
| ![Cycle insights page in dark mode](docs/images/readme/insights-dark.png) | ![Overview page in dark mode](docs/images/readme/overview-dark.png) |

## Run locally

### Requirements

- Node.js **20.19+** or **22.12+**
- npm

### Start the development server

```sh
git clone https://github.com/Nasimur/TruePhaseDev.git
cd TruePhaseDev/frontend
npm ci
npm run dev
```

Open the local URL printed by Vite. The development server does not register the service worker; use the production preview to check PWA and offline behavior.

### Available commands

Run these from `frontend/`:

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite development server |
| `npm run typecheck` | Run the TypeScript project checks |
| `npm test` | Run the Vitest test suite |
| `npm run build` | Type-check and create the production build in `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run format` | Format the frontend source and configuration |

### Try the production PWA locally

```sh
npm run build
npm run preview
```

Visit the preview on `localhost` or `127.0.0.1`, let the app load once while online, then use your browser's install option. After the initial visit, the cached app shell can load offline. Service workers and PWA installation on a deployed site require HTTPS.

## Features and routes

| Route | Description |
| --- | --- |
| `/` | Cycle overview and daily check-in |
| `/calendar` | Monthly calendar, period entry and daily logs |
| `/insights` | Cycle timeline, fertile-window estimate and PMS insights |
| `/demo` | Optional synthetic presentation profile; see [Demo setup](docs/DEMO_SETUP.md) |
| `/settings` | Theme, where estimates appear, and a JSON export of your records |

The app is built with React, TypeScript and Vite. Dexie provides a typed interface over IndexedDB; the prediction and insights logic is implemented as browser-side TypeScript. The service worker caches static app files only.

## Privacy and data

- Period records and daily logs are stored in IndexedDB in the browser profile you use.
- TruePhase has no account or backend API; it does not upload your cycle records.
- The app does not include analytics, advertising, telemetry or third-party content requests.
- Data is **not encrypted by TruePhase and is not backed up**. Clearing browser site data deletes it, and records do not sync to other browsers or devices.
- Anyone with access to your browser profile can view its records. Avoid entering sensitive information on a shared device.

See [PRIVACY.md](PRIVACY.md) for the full data-handling details and limitations. Predictions and fertile-window estimates are not suitable for contraception, pregnancy planning or avoidance, or diagnosis. Discuss health concerns with a healthcare professional.

## Deploy

Build the static site from `frontend/` with `npm run build`, then publish the generated `frontend/dist/` directory on a static host. Configure HTTPS and a single-page-app fallback that serves `index.html` for app routes such as `/calendar` and `/insights`. No backend service is required. It is hosted on Cloudflare Workers static assets (`frontend/wrangler.jsonc`), with security headers in `frontend/public/_headers`.

See [frontend/README.md](frontend/README.md#deploying) for PWA behavior, hosting details, browser limitations and recovery steps.

## Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md) for setup, branch conventions, code expectations and the pull request checklist. Because this app handles sensitive health information, changes to storage, network behavior or prediction claims should be reviewed carefully.

## Project documentation

| Document | Description |
| --- | --- |
| [Privacy](PRIVACY.md) | Data stored, network behavior, limits and user controls |
| [Architecture](docs/ARCHITECTURE.md) | UI, storage, service worker and data flow |
| [Data model](docs/DATA_MODEL.md) | Fields, validation, date handling and migrations |
| [Predictions](docs/PREDICTIONS.md) | Estimate method, research and limitations |
| [Insights](docs/INSIGHTS.md) | Fertile-window and PMS methods and limitations |
| [Demo setup](docs/DEMO_SETUP.md) | Synthetic presentation data |
| [Research](research/README.md) | Research code and synthetic dataset |
| [Contributing](CONTRIBUTING.md) | Development workflow and contribution guidance |
| [Frontend guide](frontend/README.md) | Frontend setup, routes, PWA and deployment |

## License

No license file is currently included. Unless a license is added, the project is not offered under an open-source license; contact the maintainers before reusing or redistributing it.
