# TruePhase — Connect DailyLog UI to IndexedDB (Phase C2)

> **Completed — kept for history.** Carried out in [PR #26](https://github.com/Nasimur/TruePhaseDev/pull/26). Hosted and real-device QA is still open and tracked in `plan.md`. The current state of the project is in [`plan.md`](../plan.md).

**Prepared:** December 7, 2026  
**Target:** Deployable alpha by **December 14, 2026**  
**Repository:** https://github.com/Nasimur/TruePhaseDev  
**Implementation owner:** Jawmis  
**Database support:** Annifa (`AnnifaGhanie`)  
**Integration, PR review & release QA:** Nasimur

> **Scope:** This is a focused implementation plan for Phase C2. Do not replace the repository's root `plan.md`; committed as `docs/DAILY_LOG_INTEG_PLAN.md`. The goal is to switch the existing DailyLog form from temporary in-memory storage to the **already implemented** Dexie/IndexedDB repository, with no loss of period data. This is a demo/alpha milestone, not a public health-app release.

## Status (December 7, 2026)

Steps A–D are done on branch `daily-log-integ`, and the local part of Step E passed (see the QA record at the end). Still open: CI and review on the PR, choosing a host and adding its `/calendar` rewrite, the hosted and real-device QA, and the existing-PWA update check.

**Review notes on this plan:**

- **A real gap was found while doing Step C.** On a date change, the form reset the field values but not `exists`. So the previous date's **Delete daily log** button stayed on screen, disabled, while the next date loaded. It is now reset, and the button is hidden while loading.
- **Step D's UI tests are automated, not manual.** `@testing-library/react`, `@testing-library/dom` and `jsdom` were added as dev dependencies. Each date-switching test was checked by removing the safeguard it covers and confirming it fails.
- **Step E.12 needs a hosting decision.** The repository has no host or hosting config yet, so no rewrite file was added. Offline, the service worker already serves `index.html` for any route; online, the host must do the same.
- **Step E.11 can only be checked after a deployment.** The local run confirmed the service worker takes control and works offline, but not that an already installed PWA picks up a new build.
- **Docs were updated in this PR, not after it.** `plan.md` §4 asks to wait until after integration. Because merging this PR makes daily logs persistent, `PRIVACY.md` and the other docs have to say so at the same time. Items not yet verified on a real device or a hosted build are left unticked or marked open.

## 1. Current state (verified against `main`, commit `8bc7315`)

**Already implemented:**

- `frontend/src/features/dailyLogs/DailyLogForm.tsx`: working form for date, pain, multiple moods, energy, flow & notes; UI validation, save, clear & delete.
- `frontend/src/features/dailyLogs/dailyLogContract.ts`: `DailyLogRepository` interface, error classes & **temporary `Map`-backed** `previewDailyLogRepository`.
- `frontend/src/features/periods/dailyLogRepository.ts`: persistent `indexedDbDailyLogRepository`, compatible `getByDate`, `list`, `save`, `remove` API and patch semantics.
- `frontend/src/features/periods/periodDatabase.ts`: Dexie schema v1 + **v2** with `dailyLogs: "&date"`; migration tests in `periodDatabase.test.ts`.
- `frontend/src/pages/CalendarPage.tsx`: renders `<DailyLogForm>` with the currently selected calendar date, but passes `previewDailyLogRepository`.
- Period storage, local TypeScript prediction, PWA service worker & CI checks are already in `main`.

**Remaining gap:** Daily log entries disappear after full reload because `CalendarPage.tsx` still passes the temporary preview repository. The current form also displays a preview warning that must be removed only after persistence is verified.

## 2. Deliverables and acceptance criteria

- [x] `CalendarPage` passes the real IndexedDB-backed repository to `DailyLogForm`.
- [x] DailyLog and period records coexist on the same calendar date; editing/deleting one never changes the other.
- [x] Saving, viewing, updating and deleting a log works without changing dates or creating duplicates.
- [ ] Records persist after refresh, tab close/reopen and an offline PWA reload. _(Passed in Chromium on a local production build; hosted and installed-PWA checks still open.)_
- [x] Previously saved period records survive; no destructive migrations or storage resets.
- [x] The UI handles loading, validation errors and corrupt stored data safely.
- [x] Preview notices, stale docs and redundant preview code are removed or updated appropriately.
- [x] Typecheck, tests and build pass; manual acceptance tests are recorded in the PR. _(Local run recorded below; hosted run still open.)_

## 3. Implementation steps

### Step A — Swap the repository in `CalendarPage.tsx` (Jawmis)

Replace:

```tsx
import { previewDailyLogRepository } from "../features/dailyLogs/dailyLogContract";
```

With:

```tsx
import { indexedDbDailyLogRepository } from "../features/periods/dailyLogRepository";
```

Update the existing component:

```tsx
<DailyLogForm date={selectedDate} repository={indexedDbDailyLogRepository} />
```

**Do not:** remove the period repository, modify its database name, add a new database instance for each render, or send health data to any API.

### Step B — Consolidate types and errors (Jawmis + Annifa)

- [x] Choose **one source of truth** for the `DailyLogRepository` interface, `DailyLogUpdate`, `DailyLogValidationError` and `InvalidStoredDailyLogError`: prefer `features/periods/dailyLogRepository.ts` for this release, since it contains the real implementation.
- [x] Update `DailyLogForm.tsx` to import its repository type from that source (or re-export it from a thin `dailyLogContract.ts` with **no second definitions**).
- [x] Confirm the signatures remain:

```ts
interface DailyLogRepository {
  list(): Promise<DailyLog[]>;
  getByDate(date: string): Promise<DailyLog | undefined>;
  save(input: DailyLogUpdate): Promise<DailyLog>;
  remove(date: string): Promise<void>;
}
```

- [x] Preserve patch behavior: **omitted / `undefined`** values keep previous fields, explicit **`null`** clears scalar fields, and **`[]`** clears moods. The form sends all fields when saving.
- [x] Keep `DailyLogValidationError` and `InvalidStoredDailyLogError` error names stable; ensure corrupt existing data is never overwritten by the UI.
- [x] Remove or relocate the `Map`-based preview implementation and preview-only tests only after replacing their meaningful test coverage with real-repository tests. Keep a mock only if explicitly used by UI tests or Storybook.

### Step C — Update the UI to reflect real persistence (Jawmis)

- [x] Remove `Preview only: daily logs are held in memory ...` from `DailyLogForm.tsx` and remove unused `.preview-warning` CSS if no longer referenced.
- [x] Replace the Calendar subtitle `preview a daily log` with appropriate saved-log wording.
- [x] Keep user-facing save/delete success messages accurate: saved **on this device**, not to a cloud account.
- [x] Consider a short privacy/storage note explaining that browser data can be cleared and **is not backed up**.
- [x] On date changes, reset the old date's form state before loading the new date; avoid showing an old record's Delete button while the next date is loading.
- [x] Test rapid date switching during loading/saving/deleting; keep the existing stale-result safeguards and check that they cover `exists`, `loading` and error states as well as form values.
- [x] Keep period editing separate from daily logging. Do not combine or overwrite the `PeriodRecord` and `DailyLog` types.

### Step D — Automated tests (Annifa + Jawmis)

Add or extend tests using Vitest and `fake-indexeddb/auto` (already installed). React component tests may require an additional testing dependency; if not adding one before the deadline, document manual UI coverage explicitly.

- [x] Create log for a date, close/reopen the database, then read the identical log.
- [x] Update the same date; assert **one** record exists, not two.
- [x] Clear fields using `null` and `[]`; assert cleared values persist after reopen.
- [x] Save a partial update; assert omitted fields are retained.
- [x] Reject invalid `YYYY-MM-DD` dates, pain outside 0–10, duplicate/unknown moods and overly long notes.
- [x] Verify delete removes only the selected daily log, not its period record or another day's log.
- [x] Inject a corrupt stored record and verify the repository refuses to overwrite it.
- [x] Verify a legacy **schema v1 period database upgrades to v2** with original period records untouched (existing test should continue to pass).
- [x] Verify concurrent writes to the same date behave according to the repository contract.
- [x] Test UI loading/errors/date switching either with component tests or documented manual QA; database unit tests alone cannot prove UI correctness.

### Step E — End-to-end and deployment QA (Nasimur + team)

Use **synthetic data only** for demo & test accounts/browser profiles.

1. Start with a fresh browser profile; open `/calendar`.
2. Select a day; enter pain, two moods, energy, flow and notes; save.
3. Select another day, then return; confirm values reload.
4. Edit values, clear a field, save, refresh; verify only the intended changes persist.
5. Add a period covering the same date; edit/delete the daily log and verify the period is unchanged.
6. Close/reopen the tab or installed PWA; confirm the log remains.
7. Load the PWA online once, disconnect from the internet and repeat read/write/reload.
8. Confirm the app does not upload symptoms or other health data over the network.
9. Test the upgrade on a browser profile with v1 period records. Do not clear site data to make a failing test pass.
10. Verify browser console has no uncaught exceptions; test mobile layout, keyboard interaction and readable validation/error messages.
11. Check a new production deployment updates an **existing installed PWA**, not just a fresh installation: earlier testing showed stale service-worker bundles.
12. Confirm public HTTPS deployment with deep-link `/calendar` refresh, using a hosting SPA rewrite (e.g. Vercel `frontend/vercel.json`).

**Manual QA record:** tester, date, browser/device, deployed URL or commit, steps performed, pass/fail, screenshot with synthetic data, known limitations.

## 4. Branch and PR workflow

**Branch:** `daily-log-integ`, created from `main` at `8bc7315`.

- [x] Implement Steps A–C in a focused PR; avoid unrelated prediction/UI redesigns.
- [x] Add tests and a QA checklist to the same PR.
- [x] Run from `frontend/`:

```sh
npm ci
npm run typecheck
npm test
npm run build
```

- [ ] Verify GitHub Actions CI is green on the final PR head.
- [ ] Get review from Annifa for repository semantics and Nasimur for release readiness.
- [ ] Merge to `main`, deploy staging, run Step E again from the hosted build.
- [x] Update root `plan.md`, `README.md`, `docs/ARCHITECTURE.md`, `docs/DATA_MODEL.md`, `docs/DAILY_LOG_UI_HANDOFF.md` and `PRIVACY.md` to show DailyLogs as **implemented**. _(Done in this PR; see the review notes. `DATA_MODEL.md` already described the store accurately.)_

## 5. Timeline for a December 14 alpha demo

| Date          | Owner           | Milestone                                                              |
| ------------- | --------------- | ---------------------------------------------------------------------- |
| **Dec 7–8**   | Jawmis + Annifa | Repository swap, type consolidation, UI cleanup & tests                |
| **Dec 9**     | Nasimur         | Review PR, merge if checks pass, deploy to staging URL                 |
| **Dec 10–11** | Whole team      | Full hosted persistence, offline, upgrade & mobile QA                  |
| **Dec 12**    | Jawmis + Annifa | Fix any integration blockers or stale PWA update problems              |
| **Dec 13–14** | Nasimur         | Final smoke test, tag/document alpha, demonstrate using synthetic data |

The dates are targets, not evidence that these items are complete.

## 6. Release blockers vs deferrals

**Must fix before sharing the demo:** losing DailyLog entries after reload; data loss on v1→v2 upgrade; saving/deleting the wrong date; broken `/calendar` navigation after refresh; failure of basic offline functionality; accidentally transmitting health data.

**Can defer beyond the demo:** Insights dashboard, cloud sync/accounts, more symptom fields, advanced prediction research, cosmetic redesign, and full public-release onboarding. User-controlled export/import, in-app delete-all, accessibility review and broader privacy/reliability checks remain important **before inviting people to rely on TruePhase for real health records**.

## 7. Definition of done

**Phase C2 is complete when** a user can select a date, save a DailyLog in IndexedDB, revisit/edit/delete it, reload or reopen the installed PWA while offline, and retrieve the correct persisted state—with existing period records untouched, automated checks passing and manual QA documented.

**Current status when this plan was written:** the persistent repository already exists on `main`, but `CalendarPage.tsx` still passes `previewDailyLogRepository`; this plan does not itself modify the GitHub source code.

## QA record: local run

**Tester:** Claude (automated browser script) · **Date:** December 7, 2026 · **Commit:** branch `daily-log-integ` · **Build:** `npm run build` served with `vite preview` on `http://127.0.0.1` · **Browser:** Playwright Chromium (headless), persistent profile · **Data:** synthetic only

**Automated checks** (`frontend/`): `npm run typecheck`, `npm test` (59 tests in 7 files) and `npm run build` pass.

| Step E | Check                                                                                                                                               | Result                       |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| 1–2    | Fresh profile, `/calendar`, save pain, two moods, energy, flow, notes; stored in IndexedDB version 2                                                | Pass                         |
| 3      | Another day opens empty; returning reloads every value                                                                                              | Pass                         |
| 4      | Edit pain, clear notes, untick a mood, save, refresh: only those changes persist, one record                                                        | Pass                         |
| 5      | Period covering the date; editing and deleting the log leaves the period byte-for-byte unchanged                                                    | Pass                         |
| 6      | Close the browser, reopen the profile: log and period remain                                                                                        | Pass                         |
| 7      | Service worker controls the page; offline reload shows the log; offline save survives an offline reload of `/calendar`                              | Pass                         |
| 8      | 36 requests, all same-origin `GET` for app files; none contain health data; no third-party hosts                                                    | Pass                         |
| 9      | Profile with a real v1 database (two periods, one ongoing) opens as version 2; periods identical; a log saves                                       | Pass                         |
| 10     | No console errors or uncaught exceptions; no horizontal scroll at 390 px; Enter saves from the keyboard; out-of-range pain shows a readable message | Pass                         |
| 11     | Existing installed PWA picks up a new deployment                                                                                                    | Not run (needs a deployment) |
| 12     | HTTPS deployment, `/calendar` refresh                                                                                                               | Not run (no host chosen yet) |

**Known limitations:** headless Chromium only; no real phone, Safari or Firefox; no screen-reader pass.
