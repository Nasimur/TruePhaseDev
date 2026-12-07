# Daily log UI handoff

> **Integrated (Phase C2, December 7, 2026):** `CalendarPage.tsx` now passes `indexedDbDailyLogRepository`, and the preview repository and its notice are removed. The form imports its types and errors from `features/periods/dailyLogRepository.ts`. See [DAILY_LOG_INTEG_PLAN.md](DAILY_LOG_INTEG_PLAN.md) for status and QA. The rest of this page is the original handoff, kept for history.

The Phase C form was first built on `codex/daily-log-ui` against an in-memory preview repository.

## Proposed contract for Annifa and Jawmis to confirm

- Clicking a calendar day selects its local `YYYY-MM-DD` key. The form calls `getByDate(key)` and opens that day's existing log, or an empty form. A date within a period still selects a separate daily log for that exact day.
- Repository methods match the current `issue-12` branch: `getByDate(date): Promise<DailyLog | undefined>`, `list(): Promise<DailyLog[]>`, `save(input): Promise<DailyLog>`, and `remove(date): Promise<void>`. `save` patches omitted fields, so the form sends every field when saving; `null` clears pain, energy, flow, or notes and `[]` clears moods.
- `DailyLogValidationError` indicates invalid input. `InvalidStoredDailyLogError` indicates corrupt stored data and must not be overwritten. The form currently shows a generic save error and blocks editing if loading fails. Confirm whether these error classes and messages remain stable.
- A daily log has one record per date. The form never calls the period repository. A period on the same date is not changed by saving or deleting a log.

## Status of the proposed contract (December 2, 2026)

- **Day selection, repository methods, full-field saves, one record per date:** implemented as proposed. The form never calls the period repository.
- **Error classes:** `DailyLogValidationError` and `InvalidStoredDailyLogError` now live in `dailyLogContract.ts` with the same names and messages as `issue-12`, and the preview repository throws them. The form checks `error.name`, not `instanceof`, so it works with either implementation.
- **Corrupt stored data:** on `InvalidStoredDailyLogError` (load or save) the form locks and explains why, so it can't overwrite the record. On `DailyLogValidationError` it shows the field rules; anything else gets a generic message.
- **Stale results:** a save or delete that finishes after another date is selected no longer writes into the new date's form.
- **Still to confirm (Annifa, Jawmis):** the error names and messages stay stable, and `save` keeps patch semantics. Persistence still waits on the Dexie version 2 migration on `issue-12`. See `docs/MERGE_PLAN.md`.

## Verification on November 30, 2026

Baseline: local copy of `origin/main` at `ee13997`, with Phase C preview changes. `npm run typecheck`, `npm test` (28 passed), and `npm run build` passed. Google Chrome 158.0.8127.88 on macOS 27.0 (Apple silicon) installed the PWA from `http://127.0.0.1:4173/`. After an online visit, a synthetic period record remained after reload in the installed app. With the local server stopped, the calendar opened, showed that record, and let me remove it; removal remained after another offline reload. The synthetic record was cleaned up.

The offline app showed an older cached calendar bundle rather than the new Phase C preview. Recheck service worker update and activation with a fresh origin before accepting a release. The Chrome installation used localhost, not a deployed `main` build. A real phone install, phone offline and reload checks, and the complete period create/edit/delete acceptance flow on deployed `main` remain open. Keep issues #6 and #7 open until those checks are recorded.

The preview form was exercised in the in-app browser: a selected date accepted pain, mood, and notes, saved, and reopened after reselecting the date. A 390 px viewport had no horizontal overflow. Daily log persistence, offline access, period isolation with the real repository, keyboard and screen-reader testing, and real-device mobile testing remain for integration QA.
