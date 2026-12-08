# Plan: Merge predictor and daily log UI into `main`

> **Completed — kept for history.** Carried out in [PR #23](https://github.com/Nasimur/TruePhaseDev/pull/23) (with [PR #22](https://github.com/Nasimur/TruePhaseDev/pull/22)), followed by [PR #24](https://github.com/Nasimur/TruePhaseDev/pull/24) and [PR #25](https://github.com/Nasimur/TruePhaseDev/pull/25). The current state of the project is in [`plan.md`](../plan.md).

**Date:** December 2, 2026
**Repository:** [Nasimur/TruePhaseDev](https://github.com/Nasimur/TruePhaseDev)
**Base:** `main` at `ee13997` (Merge pull request #18, `chore/docs-ci`)
**Working branch:** `claude/eager-knuth-fdn4zf`

## Goal

1. Merge `Marcus-algo-2` (next-period predictor) and `codex/daily-log-ui` (daily log form preview) into `main`.
2. Apply the suggestions in `docs/DAILY_LOG_UI_HANDOFF.md` that don't depend on unmerged work.
3. Leave a clear list of what Annifa and Jawmis still need to confirm or deliver before daily logs persist.

## Status at a glance

| Step                                           | Owner            | Status                               |
| ---------------------------------------------- | ---------------- | ------------------------------------ |
| 1. Review `Marcus-algo-2`                      | Claude           | Done                                 |
| 2. Review `codex/daily-log-ui`                 | Claude           | Done                                 |
| 3. Merge both into a working branch            | Claude           | Done                                 |
| 4. Apply handoff contract changes              | Claude           | Done                                 |
| 5. Push branch and open PR                     | Claude / Nasimur | Branch pushed; PR to open            |
| 6. Run frontend checks                         | Claude           | Done (typecheck, 30 tests, build)    |
| 7. Fix schema version on `issue-12`            | Annifa           | Done on `schema-fix`; awaiting merge |
| 8. Confirm repository error names and messages | Annifa, Jawmis   | To do                                |
| 9. Swap preview repository for IndexedDB       | Annifa or Jawmis | To do, after 7 and 8                 |
| 10. Integration QA                             | Team             | To do                                |

## Branches involved

| Branch               | Head      | Contents                                        | Relation to `main`         |
| -------------------- | --------- | ----------------------------------------------- | -------------------------- |
| `Marcus-algo-2`      | `17e1341` | `research/` predictor, model file, examples     | 2 commits ahead, 0 behind  |
| `codex/daily-log-ui` | `ea41b4b` | Daily log form, preview repository, handoff doc | 1 commit ahead, 0 behind   |
| `issue-12` (Annifa)  | `66c601f` | IndexedDB daily log repository and tests        | Not merged; reference only |

The two branches being merged touch different files, so they merge without conflicts.

## Completed work

### 1. Review of `Marcus-algo-2`

- **Files:** `research/predictor.py`, `research/load_data.py`, `research/PREDICTOR.md`, `research/results/prediction_model.json`, `research/examples/`.
- **Input and output:** input is `PeriodRecord[]` (or `{ today, history }`), and output is the `PredictionResult` shape in `docs/PREDICTIONS.md`.
- **Checks run:**
  - `examples/history.json`: estimate, 28-day cycle, ±3 days, high confidence.
  - `examples/synthetic_case.json`: estimate, 29-day cycle, ±2 days, one unusual gap excluded.
  - Empty history: `too-few-cycles`, `cyclesNeeded: 2`.
  - Ongoing period that isn't the most recent: `inconsistent-records`.
  - Single completed period: `too-few-cycles`.
- **Data privacy:** the Kaggle CSV is excluded by `research/.gitignore`. The model file holds only aggregate parameters.
- **Verdict:** ready to merge.

### 2. Review of `codex/daily-log-ui`

- **Files:** `DailyLogForm.tsx`, `dailyLogContract.ts`, `CalendarPage.tsx`, `global.css`, `docs/DAILY_LOG_UI_HANDOFF.md`.
- **Behaviour:** the form is in-memory only and is labelled as a preview in the UI.
- **Bug found:** if the user selected another date while a save or delete was still running, the result was written into the new date's form. A later save could then store it under the wrong date. Fixed in step 4.
- **Verdict:** ready to merge with the fix.

### 3. Merge

```
git checkout -B claude/eager-knuth-fdn4zf origin/main
git merge --no-ff origin/Marcus-algo-2
git merge --no-ff origin/codex/daily-log-ui
```

### 4. Handoff contract changes

| Handoff point                                                                    | Action                                                                                                                                                                 |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A calendar day selects its own `YYYY-MM-DD` log, even inside a period            | Already implemented; confirmed                                                                                                                                         |
| Repository has `getByDate`, `list`, `save`, `remove`; the form sends every field | Already implemented; confirmed                                                                                                                                         |
| `DailyLogValidationError` and `InvalidStoredDailyLogError`                       | Added to `dailyLogContract.ts`, matching `issue-12` names and messages. The preview repository now throws them                                                         |
| Form must not overwrite corrupt stored data                                      | The form now locks and shows a specific message on `InvalidStoredDailyLogError`. It shows the field rules on `DailyLogValidationError` and a generic message otherwise |
| One record per date; periods untouched                                           | Confirmed. The form never calls the period repository                                                                                                                  |
| Stale save or delete result                                                      | Fixed with a current-date guard in `DailyLogForm.tsx`                                                                                                                  |
| Handoff doc                                                                      | Added a "Status of the proposed contract" section                                                                                                                      |

The form checks errors by `name` rather than `instanceof`. It therefore works unchanged with either the preview's classes or the IndexedDB repository's.

## Remaining work

### 5. Push and open the PR

The branch `claude/eager-knuth-fdn4zf` is pushed. Open a PR from it into `main`.

### 6. Frontend checks

Run from `frontend/` on the merged branch:

- [x] `npm ci`
- [x] `npm run typecheck`
- [x] `npm test`: 30 passed (28 baseline plus 2 new preview repository tests in `dailyLogContract.test.ts`)
- [x] `npm run build`

The predictor examples and the empty-history case were also re-run and match step 1.

### 7. Fix the schema version on `issue-12` (Annifa): blocking

> Done on branch `schema-fix`; see [SCHEMA_MIGRATION_PLAN.md](SCHEMA_MIGRATION_PLAN.md). The checklist below is kept for reference until it merges.

`periodDatabase.ts` on `issue-12` adds `dailyLogs: "&date"` inside `this.version(1)`. Existing installs already have version 1, so they may not get the new store.

- [ ] Keep `version(1)` as `{ periods: "&id,startDate" }`.
- [ ] Add `this.version(2).stores({ periods: "&id,startDate", dailyLogs: "&date" })`.
- [ ] Add an upgrade test with these steps:
  1. Create a version 1 database holding a period.
  2. Open it with the version 2 class.
  3. Confirm the period is unchanged and `dailyLogs` is usable.
- [ ] Update `docs/ARCHITECTURE.md` and `docs/DATA_MODEL.md` to say schema version 2.
- [ ] Merge `issue-12` into `main`.

### 8. Confirm the contract (Annifa, Jawmis)

- [ ] Error class names stay `DailyLogValidationError` and `InvalidStoredDailyLogError`. The form depends on the `name` values.
- [ ] Error messages stay as they are, or tell the UI owner if they change.
- [ ] `save` keeps patch semantics: omitted fields are preserved, `null` clears, and `[]` clears moods.

### 9. Swap to real persistence (after 7 and 8)

- [ ] In `CalendarPage.tsx`, replace `previewDailyLogRepository` with `indexedDbDailyLogRepository`.
- [ ] Make `dailyLogContract.ts` re-export the types and error classes from `features/periods/dailyLogRepository.ts`, and delete the preview implementation.
- [ ] Remove the "Preview only" notice and its CSS from `DailyLogForm.tsx` and `global.css`.
- [ ] Update the calendar subtitle ("preview a daily log").

### 10. Integration QA (team)

From the handoff doc, still open:

- [ ] Daily log persists across reload and works offline in the installed PWA.
- [ ] Saving or deleting a daily log leaves a period on the same date unchanged, with the real repository.
- [ ] Service worker update and activation on a fresh origin: the offline app showed an older cached bundle.
- [ ] Real phone install, offline reload, and full period create, edit and delete on a deployed `main` build.
- [ ] Keyboard and screen-reader pass on the daily log form.
- [ ] Keep issues #6 and #7 open until these are recorded.

## Risks

| Risk                                     | Effect                                                              | Mitigation                   |
| ---------------------------------------- | ------------------------------------------------------------------- | ---------------------------- |
| Schema stays at version 1 on `issue-12`  | Existing users can't save daily logs, or the database fails to open | Step 7 before step 9         |
| Error names change in `issue-12`         | The form shows generic errors and may not lock on corrupt data      | Step 8                       |
| Old service worker serves a stale bundle | Users don't see the daily log form after update                     | Step 10 service worker check |

## Notes

- `research/` is a Python research tool. The app still needs a TypeScript port of the predictor for in-browser estimates; this is tracked in the main `plan.md`.
- This file is `docs/MERGE_PLAN.md` rather than a root `Plan.md`, which would collide with the existing `plan.md` on macOS and Windows.
