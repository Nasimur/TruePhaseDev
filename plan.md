# TruePhase — Development Plan

**Updated:** December 8, 2026  
**Project:** [Nasimur/TruePhaseDev](https://github.com/Nasimur/TruePhaseDev)  
**Goal:** Deliver a privacy-first, open-source menstrual cycle tracking PWA that works offline, stores user records on-device, and produces appropriately qualified next-period estimates locally.

> **Team review requested:** The owners below are proposed from existing GitHub assignments. Confirm scope, capacity, and dates together before treating them as commitments.

## 1. Where we stand

### On `main`
- React + TypeScript + Vite frontend with a responsive calendar; create, edit and remove period records.
- PWA manifest, icons and a service worker that caches the app shell only ([#17](https://github.com/Nasimur/TruePhaseDev/pull/17)).
- Dexie database `TruePhase` at schema version 2: `periods` plus `dailyLogs` keyed by date, with a tested v1 → v2 upgrade ([#19](https://github.com/Nasimur/TruePhaseDev/pull/19), [#25](https://github.com/Nasimur/TruePhaseDev/pull/25)).
- Daily log form under the calendar (pain, moods, energy, flow, notes), saved to IndexedDB ([#22](https://github.com/Nasimur/TruePhaseDev/pull/22), [#26](https://github.com/Nasimur/TruePhaseDev/pull/26)).
- Browser-local next-period estimate with a range and confidence, shown on the calendar ([#24](https://github.com/Nasimur/TruePhaseDev/pull/24)).
- Insights page: cycle timeline, fertile window, PMS days and the user's PMS pattern ([#29](https://github.com/Nasimur/TruePhaseDev/pull/29)).
- Synthetic, Kaggle-shaped research dataset and evaluation ([#28](https://github.com/Nasimur/TruePhaseDev/pull/28)).
- Unlinked `/demo` page that loads a synthetic presentation profile ([#27](https://github.com/Nasimur/TruePhaseDev/pull/27), [#31](https://github.com/Nasimur/TruePhaseDev/pull/31)).
- Project docs, PR template and CI running typecheck, tests and build on every PR ([#18](https://github.com/Nasimur/TruePhaseDev/pull/18), [#30](https://github.com/Nasimur/TruePhaseDev/pull/30)).

### Remaining gaps
- **Hosting:** deploying to Cloudflare Pages (see [frontend/README.md](frontend/README.md#cloudflare-pages)). Real-device and installation checks follow once it's live.
- **Real-device QA:** installation, offline use and screen-reader checks on phones and other browsers. So far everything has been checked in Chromium only.
- **Prediction weaknesses** found by the synthetic evaluation: the range is too narrow for irregular cycles, and missed logs under 90 days count as real cycles. See [docs/PREDICTIONS.md](docs/PREDICTIONS.md#synthetic-stress-test).
- **Import and delete-all** (required before public release; see [PRIVACY.md](PRIVACY.md)). Export to JSON is on the Settings page.
- Period validation still exists in two places (see [docs/DATA_MODEL.md](docs/DATA_MODEL.md#validation)).
- Issues #6, #7, #9, #11 and #12 are still open on GitHub, although most of their work is merged. Close each once its acceptance criteria are checked on `main`.

## 2. Architecture decisions (proposed for team approval)

**ADR-001 — Local-first health data.** Period records, daily logs and user-entered symptoms stay in the browser's IndexedDB by default. The app should not send them to a prediction server, telemetry service, or third-party API. Do not add analytics or cloud synchronization without an explicit privacy review and clear opt-in design.

**ADR-002 — PWA and IndexedDB are complementary.** The PWA service worker caches **static application assets only** for offline loading. IndexedDB stores private user records and must remain the source of truth. When bringing in the PWA branch, preserve the newer IndexedDB period repository on `main`; do **not** replace it with the older in-memory demo repository.

**ADR-003 — Browser-local predictions.** Research and benchmarking may use Python, but the MVP prediction calculation runs locally in TypeScript, without a backend or requirement to install a native app. Start with transparent history-based baselines (e.g. median/mean). A more complex on-device model is optional only if evaluation justifies it.

**ADR-004 — Minimize sensitive data collection.** Daily logs collect only fields needed for user-facing logging. Do not add BMI, pregnancy history or other personal profile fields solely because the experimental random forest uses them. Any proposed fields require a clear user benefit, schema review and privacy assessment.

**ADR-005 — Predictions are estimates, not medical advice.** Display uncertainty, handle insufficient/irregular history gracefully, and avoid contraception, fertility-certainty or diagnosis claims. The Insights fertile window and PMS pattern follow this: they are labelled "not birth control" and "not a diagnosis" (see [docs/INSIGHTS.md](docs/INSIGHTS.md)).

## 3. Team responsibilities

| Team member | Primary ownership | Review/support duties |
| --- | --- | --- |
| **Nasimur** (project lead) | Integration plan, architecture/documentation, CI and end-to-end QA | Review PRs; coordinate interfaces; pair on TypeScript prediction engine |
| **Annifa** (`AnnifaGhanie`) | Dexie schema version 2, daily-log storage, CRUD and persistence tests | Coordinate database contract with Jawmis; help verify upgrade preserves existing periods |
| **Jawmis** (`Jawmis`) | PWA integration, daily-log UI, calendar integration | Test installation/offline navigation and user experience |
| **snorlaxmc** | Prediction research, evaluation and algorithm specifications | Help implement and test browser-local TypeScript prediction logic with Nasimur |

The team should keep feature PRs small and request at least one peer review before merging into `main`.

## 4. Workstreams and deliverables

### Phase A — Stabilize `main` and integrate PWA (highest priority)
**Owner:** Jawmis  
**Support/reviewer:** Nasimur  
**Related:** [PR #14](https://github.com/Nasimur/TruePhaseDev/pull/14), [PR #15](https://github.com/Nasimur/TruePhaseDev/pull/15), [Issue #6](https://github.com/Nasimur/TruePhaseDev/issues/6), [Issue #7](https://github.com/Nasimur/TruePhaseDev/issues/7)

- [x] Create a fresh integration branch from current `main` (suggested `feat/pwa-integration`).
- [x] Port the manifest, icons, build/service-worker changes and offline shell behavior from the PWA branch.
- [x] **Keep** the IndexedDB-backed `periodRepository.ts`, database file and persistence tests currently on `main`.
- [x] Resolve any calendar/UI conflicts carefully; do not restore mock-only storage.
- [ ] Run build, typecheck and unit tests; test installability in a supported browser. *(Checks pass in PR #17; manual Install click on a real browser/phone still to do.)*
- [x] Load the app online once; then test offline navigation and verify period entries survive a full reload.
- [x] Confirm that the service worker does not cache period/symptom data or API responses.
- [x] Document service-worker update behavior, browser limitations and recovery steps.

**Acceptance criteria:** App can be installed where supported; initial visit enables offline shell loading; create/edit/delete period records remain persistent across reloads; no regressions to `main` period storage; checks pass. Close #6/#7 only once acceptance criteria are verified on `main`.

### Phase B — DailyLog database and repository
**Owner:** Annifa  
**Support/reviewer:** Nasimur  
**Related:** [Issue #10](https://github.com/Nasimur/TruePhaseDev/issues/10), [Issue #11](https://github.com/Nasimur/TruePhaseDev/issues/11), [Issue #12](https://github.com/Nasimur/TruePhaseDev/issues/12)

- [x] Upgrade Dexie schema from version 1 to version 2, preserving existing period records.
- [x] Add `dailyLogs` store with **date as primary key** (`YYYY-MM-DD` local-calendar key); one record per date.
- [x] Reuse the existing `DailyLog` model and shared validators. *(Daily logs use `isValidDailyLog` only; the duplicate **period** validator remains, see section 1.)*
- [x] Implement a typed daily-log repository. *(Shipped as `list()`, `getByDate(date)`, `save(log)` with patch semantics, and `remove(date)`. No range query yet.)*
- [x] Ensure editing a date updates its existing record instead of creating duplicates.
- [x] Reject invalid date keys, out-of-range pain levels, duplicate moods and malformed values.
- [x] For partial updates, preserve unspecified fields; document whether the API is a full replacement or patch operation.
- [x] Add automated tests for CRUD, uniqueness, valid/invalid fields, empty mood arrays, migration from v1, and persistence after reopening the database.
- [x] Confirm existing `PeriodRecord` CRUD/overlap protection still works after migration.

**Status:** done in [#19](https://github.com/Nasimur/TruePhaseDev/pull/19), [#25](https://github.com/Nasimur/TruePhaseDev/pull/25) and [#26](https://github.com/Nasimur/TruePhaseDev/pull/26).

**Acceptance criteria:** Both `periods` and `dailyLogs` stores work in the browser; v1 records survive upgrading; one daily log per date; validated CRUD passes unit/integration tests.

**Contract checkpoint:** Before coding the form, Annifa and Jawmis agree on repository method names, errors, and how a calendar date selects the matching log.

### Phase C — Daily symptom/mood logging UI
**Owner:** Jawmis  
**Support:** Annifa (repository API), Nasimur (QA)

- [x] Add a daily log form from calendar date selection, with existing fields: pain level (0–10 or blank), multiple moods, energy, flow and optional notes (max 500 characters).
- [x] Load a previously saved log when reselecting a date; support edit and delete.
- [x] Show clear save/error feedback and validate before writing.
- [ ] Make the form usable on mobile, keyboard and screen readers. *(Phone width and keyboard save checked in Chromium; screen-reader and real-device checks still open.)*
- [x] Ensure changing a daily log does not inadvertently alter the period record for that date.
- [x] Test that entries remain accessible after reload and offline, with no backend requests. *(Chromium, local production build; hosted check still open. See `docs/DAILY_LOG_INTEG_PLAN.md`.)*

**Acceptance criteria:** A user can create, view, edit and delete daily logs by date; edits do not duplicate records; logs remain on-device across reloads.

### Phase D — Research, evaluate and implement local predictions
**Research owner:** snorlaxmc  
**Browser implementation:** snorlaxmc + Nasimur  
**UI integration:** Jawmis  
**Related:** [Issue #8](https://github.com/Nasimur/TruePhaseDev/issues/8), [Issue #9](https://github.com/Nasimur/TruePhaseDev/issues/9)

**D1 — Research quality**
- [x] Correct `research/README.md`: it now separates the real FedCycleData (never committed) from the synthetic dataset.
- [ ] Document dataset origin/license, permitted use, limitations and reproducibility steps; never commit raw personal health data. *(Origin, limits and steps are documented and raw data is git-ignored; the Kaggle license is still unclear.)*
- [x] Provide a reproducible synthetic dataset for unit tests and edge cases. *([#28](https://github.com/Nasimur/TruePhaseDev/pull/28); seed 8.)*
- [x] Re-evaluate the baselines using grouped holdout and **only features realistically available within TruePhase**. *(Weighted model 2.095 days vs recent median 2.166; see `research/PREDICTOR.md`.)*
- [x] Check short history, missing records, irregular cycles, unusually long/short values, and stability across subgroups where data supports it. *(Synthetic evaluation; irregular cycles and missed logs need follow-up.)*
- [x] Report MAE and uncertainty limitations; do not judge an algorithm only by a tiny change in aggregate MAE. *(See `docs/PREDICTIONS.md`.)*

**D2 — Production engine**
- [x] Define a **pure TypeScript interface** accepting validated historical `PeriodRecord[]` and returning a predicted start date or an insufficient-data result, an estimated cycle length, and an uncertainty descriptor. *(Merged in [#24](https://github.com/Nasimur/TruePhaseDev/pull/24).)*
- [x] Port the explainable weighted model selected in `research/predictor.py`; it does not read directly from IndexedDB or import React.
- [x] Define a clear minimum-history policy and behavior when ongoing periods or inconsistent records exist.
- [x] Add fixed-input TypeScript tests whose expected outputs match the Python research reference cases.
- [x] Compute the estimate locally; never send cycle history to a prediction API.
- [x] Add a predicted-period indicator in the calendar that is visually distinct from recorded periods and labeled as an estimate.
- [x] Explain that predictions are not suitable as contraception or medical diagnosis.

**Acceptance criteria:** Browser works offline and returns reproducible estimates from local period history; users can distinguish recorded from predicted dates; appropriate uncertainty and insufficient-data states are shown.

**Research checkpoint:** The random forest on `Marcus-Algo` (MAE 2.213 days) needed profile fields TruePhase doesn't collect and was dropped. The shipped weighted model uses only period history.

**D3 — Insights (added after the original plan)**
- [x] Fertile window, PMS days, PMS pattern from daily logs and a cycle timeline, all computed on-device with no new stored fields. *([#29](https://github.com/Nasimur/TruePhaseDev/pull/29); see `docs/INSIGHTS.md`.)*

### Phase E — Documentation, CI, privacy and release readiness
**Owner:** Nasimur  
**Reviewers:** entire team

- [ ] Keep this root `plan.md` current as PRs close. *(Last refreshed December 8.)*
- [x] Add `docs/ARCHITECTURE.md` (PWA, service worker, IndexedDB, prediction module, data flow).
- [x] Add `docs/DATA_MODEL.md` (fields, validation, date semantics, schema v1→v2 migration).
- [x] Add `docs/PREDICTIONS.md` (input data, algorithm, evaluation, uncertainty and limitations).
- [x] Add `CONTRIBUTING.md` (setup, branch conventions, tests and PR review expectations).
- [x] Add a concise privacy disclosure: no server-side health-data upload by default; browser storage can be cleared and is **not encrypted backup**. *(See `PRIVACY.md`.)*
- [ ] Plan user-controlled export/import, deletion and data-loss recovery **before public release**; do not imply local storage is permanent or encrypted. *(JSON export is on the Settings page; import and delete-all not started.)*
- [x] Add GitHub Actions CI for `npm ci`, `npm run typecheck`, `npm test` and `npm run build` from `frontend/`.
- [ ] Run cross-browser and mobile testing (including PWA/IndexedDB behavior) and capture the results. *(Waiting on the Cloudflare Pages deploy.)*
- [x] Review dependencies and external requests; avoid inadvertent data transmission. *(Nov 23: `npm audit` 0 vulnerabilities; Google Fonts removed in PR #17, so `main` makes no external requests.)*

**Acceptance criteria:** A contributor can reproduce setup/tests from docs; PRs receive automated checks; app's privacy limits and data-loss risks are transparent.

## 5. What's next

1. **Deploy `main` to Cloudflare Pages** and run the post-deploy checks in `frontend/README.md`.
2. **Run the alpha checklist** (section 7) on the hosted build, on at least one Android and one iOS phone and a desktop browser. Record the results in an issue.
3. **Close the open issues** (#6, #7, #9, #11, #12) whose acceptance criteria pass on `main`.
4. **Improve predictions for irregular cycles and missed logs**, measured with the synthetic evaluation.
5. **Design import and delete-all** before any public release.

## 6. Branch/PR conventions

Create each branch from current `main` and name it by type: `feat/`, `fix/`, `chore/` or `research/` (see [CONTRIBUTING.md](CONTRIBUTING.md#branches)). Open pull requests against `main` and fill in the template in `docs/pull_request_template.md`: linked issue(s), what changed, migration and privacy impact, commands run, screenshots for UI changes, known limitations and docs. A PR merged into another feature branch is not shipped.

## 7. Shared alpha test checklist

Run this on the hosted build, on real phones and at least one desktop browser. Automated tests and Chromium checks already cover most items, but none has been ticked on a real device yet.


- [ ] Fresh install: app loads and calendar works.
- [ ] Enter, edit and remove periods; invalid/overlapping dates rejected.
- [ ] Reload/close/reopen: saved periods remain.
- [ ] Upgrade old v1 database to v2: existing periods remain.
- [ ] Enter, edit and remove daily logs; exactly one log per date.
- [ ] Reload/close/reopen: daily logs remain.
- [ ] After initial online load, app shell and stored records work while offline.
- [ ] Service-worker caches contain static assets only, not health records.
- [ ] Predicted periods use local history and display uncertainty/insufficient data clearly.
- [ ] Insights shows the fertile window, PMS days and pattern with their disclaimers, and a clear "not available yet" state without enough history.
- [ ] No health data is sent to a backend or third-party service during core flows.
- [ ] Automated build, typecheck and tests pass; manual mobile/browser checks documented.

## 8. Definition of done for MVP alpha

A user can install or open TruePhase, record their period, log symptoms for a day, close and reopen the app offline, retrieve their data, and view a distinctly marked, qualified estimate of the next period. All core data and prediction calculations remain on-device. The team has verified the flow end-to-end and documented data-loss, privacy and prediction limitations.

**Out of scope for alpha:** Account creation, cloud sync, fertility/contraception guarantees, medical diagnosis, and collecting extra intimate profile details purely to feed a model.

---

**Next team sync:** Pick a host, assign the real-device checklist, and decide who takes the irregular-cycle and missed-log prediction work. Track progress in linked GitHub issues and PRs rather than duplicating status manually.
