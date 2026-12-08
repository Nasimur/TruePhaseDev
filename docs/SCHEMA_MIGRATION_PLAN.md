# TruePhase — DailyLog Schema Migration Fix (Phase B)

> **Completed — kept for history.** Schema version 2 and the v1 → v2 migration test landed in [PR #19](https://github.com/Nasimur/TruePhaseDev/pull/19) and [PR #25](https://github.com/Nasimur/TruePhaseDev/pull/25). The UI follow-ups listed for Jawmis were done in [PR #26](https://github.com/Nasimur/TruePhaseDev/pull/26). The current state of the project is in [`plan.md`](../plan.md).

**Updated:** December 2, 2026  
**Repository:** https://github.com/Nasimur/TruePhaseDev  
**Owner:** Annifa (`AnnifaGhanie`)  
**Reviewer:** Nasimur  
**UI handoff:** Jawmis  
**Related PRs:** [#19](https://github.com/Nasimur/TruePhaseDev/pull/19), [#20](https://github.com/Nasimur/TruePhaseDev/pull/20), [#21](https://github.com/Nasimur/TruePhaseDev/pull/21)

> **Status (December 2, 2026):** sections 2–4 and the local checks in section 6 are done on branch `schema-fix`, which is `main` plus the `issue-10` → `issue-12` stack and the fix. Remaining: CI on a PR, the PR merge decision (section 5), manual QA (section 7), and the Jawmis items in section 8.

> **Scope:** Focused implementation checklist for the IndexedDB v1→v2 migration. This file supplements the repository's existing root `plan.md`; it should not replace the broader project roadmap.

## 1. Problem

The current production schema on `main` is Dexie version 1, containing only `periods`. PR #19 adds `dailyLogs` to the _existing_ `version(1)` declaration. That may fail to create the store on existing users' devices, since their database has already been initialized at version 1.

**Goal:** Safely upgrade existing databases to version 2 while preserving every saved `PeriodRecord`, and provide a date-keyed `dailyLogs` store.

## 2. Required code change (PR #19)

**File:** `frontend/src/features/periods/periodDatabase.ts`

```ts
import Dexie, { type Table } from "dexie";
import type { DailyLog, PeriodRecord } from "../../models/types";

export class PeriodDatabase extends Dexie {
  periods!: Table<PeriodRecord, string>;
  dailyLogs!: Table<DailyLog, string>;

  constructor(name = "TruePhase") {
    super(name);

    // Keep the original released schema unchanged.
    this.version(1).stores({
      periods: "&id,startDate",
    });

    // Introduce the daily log store in a new schema version.
    this.version(2).stores({
      periods: "&id,startDate",
      dailyLogs: "&date",
    });
  }
}

export const periodDatabase = new PeriodDatabase();
```

- [x] Preserve the original v1 store definition.
- [x] Add schema v2 with `dailyLogs` keyed by unique local `YYYY-MM-DD` date.
- [x] Preserve the existing database name (`TruePhase`) and all period IDs/indexes.
- [x] Do **not** call `delete()`, clear site data, or overwrite periods during migration.
- [x] Do not add an `.upgrade()` data transformation unless actual data transformations become necessary.

## 3. Essential migration regression test

**Owner:** Annifa  
**File:** `frontend/src/features/periods/periodDatabase.test.ts`  
**Tools:** Vitest and `fake-indexeddb/auto`, already in the project.

- [x] Create a uniquely named test database using a separate **legacy v1 Dexie class**, with only `periods: "&id,startDate"`.
- [x] Save two synthetic periods in that v1 database.
- [x] Close the v1 connection.
- [x] Open the _same database name_ through the new v2 `PeriodDatabase` class.
- [x] Verify both period records are unchanged, including IDs and dates.
- [x] Verify `dailyLogs` now exists, and save/read a valid daily log.
- [x] Close and reopen the v2 connection; verify both periods and the daily log survive.
- [x] Verify period CRUD and overlap validation still work after migration.
- [x] Close all connections and delete the test database during cleanup.

**Critical:** Opening a freshly created v2 database is **not** a migration test. We must reproduce a real upgrade from a database originally created under v1.

## 4. Verify existing DailyLog implementation (PRs #20 and #21)

The current branch implementation already defines `getByDate`, `list`, `save`, `remove`, and associated tests. Confirm that these pass with schema v2:

- [x] Same date updates one log; it never creates duplicates.
- [x] `save` preserves omitted fields when patching.
- [x] Explicit `null` clears scalar fields; `[]` clears moods.
- [x] Invalid dates, moods and pain values are rejected without modifying records.
- [x] Corrupt saved logs are not silently overwritten.
- [x] Concurrent partial updates are handled inside the write transaction.
- [x] Saving or deleting a daily log does not change a period record on that date.
- [x] Persistence survives closing and reopening the database.

**Stable UI contract:**

```ts
interface DailyLogRepository {
  list(): Promise<DailyLog[]>;
  getByDate(date: string): Promise<DailyLog | undefined>;
  save(input: DailyLogUpdate): Promise<DailyLog>;
  remove(date: string): Promise<void>;
}
```

Keep the error identifiers `DailyLogValidationError` and `InvalidStoredDailyLogError`, or explicitly coordinate changes with Jawmis before merging.

## 5. Safe merge order for stacked PRs

| Step | PR                  | Current base           | Action                                                              |
| ---- | ------------------- | ---------------------- | ------------------------------------------------------------------- |
| 1    | #19 (`issue-10`)    | `main`                 | Correct schema to v1 + v2; include migration test; review and merge |
| 2    | #20 (`issue-11`)    | `issue-10`             | Update/rebase onto latest `main`; test repository; merge            |
| 3    | #21 (`issue-12`)    | `issue-11`             | Update/rebase onto latest `main`; verify tests/docs; merge          |
| 4    | Phase C integration | New branch from `main` | Swap preview adapter for IndexedDB and validate UI                  |

**Done on `schema-fix`:** instead of fixing #19 and rebasing #20 and #21, `schema-fix` merges the whole stack onto current `main` and adds the fix and migration test in one commit, so no release can carry the schema change without the test. If it is merged, #19, #20 and #21 can be closed as superseded. Alternatively, cherry-pick its fix commit onto `issue-10` and keep the stacked order.

After changing bases, inspect PR diffs to ensure stacked commits aren't duplicated. If the migration test ends up in #21 rather than #19, the team must ensure no release can ship the schema change without that test.

## 6. Run automated checks

From `frontend/`:

```bash
npm ci
npm run typecheck
npm test
npm run build
```

- [x] All commands pass locally on `schema-fix`: typecheck, 43 tests in 6 files, build. A deliberate check confirmed the migration test fails against the old schema (`dailyLogs` inside `version(1)`).
- [ ] All commands pass on the final PR head.
- [ ] GitHub Actions CI passes.
- [ ] Include test results and migration notes in the PR description.

## 7. Manual integration QA

- [ ] Start in a browser profile containing synthetic period records created using v1.
- [ ] Load the updated app; verify those exact records remain.
- [ ] Create, update, delete and reopen daily logs with the real IndexedDB repository.
- [ ] Verify period and daily log coexist on the same date without changing each other.
- [ ] Reload the app online; verify records remain.
- [ ] After initial PWA install/load, repeat the workflow offline.
- [ ] Check that service worker updates do not leave the app on an outdated cached bundle.
- [ ] Do not clear site data during an upgrade test.

Use synthetic test data only; document browsers, versions and results.

## 8. Team handoff

**Annifa**

- [x] Fix schema in PR #19, add true v1→v2 migration test.
- [x] Verify #20 and #21 against the corrected schema and agreed contract.

**Nasimur**

- [ ] Review migration and test evidence; coordinate safe PR merges.
- [ ] Update root `plan.md` after integration. (`docs/ARCHITECTURE.md` and `docs/DATA_MODEL.md` already say schema version 2 on `schema-fix`.)

**Jawmis**

- [ ] Confirm API/error-name compatibility with `DailyLogForm`.
- [ ] After Phase B lands, replace `previewDailyLogRepository` with `indexedDbDailyLogRepository`.
- [ ] Remove preview warning, then test reload/offline behavior and period isolation.

## 9. Acceptance criteria / merge gate

This task is **done** when:

1. Schema v1 remains intact, and schema v2 adds `dailyLogs`.
2. A test proves actual pre-existing v1 periods survive an upgrade to v2.
3. Both period and daily-log repositories pass CRUD/validation tests.
4. Automated CI succeeds on the integrated code.
5. Manual migration/persistence QA is recorded.
6. The real DailyLog repository is ready for Phase C UI integration.

**Do not treat a fresh-v2 test as sufficient evidence of safe migration. Preserving pre-existing health data is the highest priority.**
