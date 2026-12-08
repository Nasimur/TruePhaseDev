# TruePhase presentation demo — setup

## Goal

Show real app behavior with **fictional data**: period entries, daily symptoms, local IndexedDB storage, and the next-period estimate. This is **not an account or real patient profile**.

## Where it lives

The demo is on its own page at **`/demo`** (for example `http://127.0.0.1:4173/demo` with `npm run preview`). Nothing in the app links to it, so ordinary visitors never see the button. Type the address directly.

- `frontend/src/demo/demoData.json`: 14 completed periods (October 2025 – November 2026) and 67 daily logs.
  - **Periods** are synthetic person `syn-regular-050` from the Kaggle-shaped dataset in `research/data/synthetic/` (see its README). It was chosen because its history is regular and long (13 cycles of 30–34 days), its latest period has ended (November 27–30), and its next estimated period falls after the showcase. It is also not one of the near-identical runs that could happen to match a real Kaggle participant.
  - **Daily logs** are fictional and generated around those periods: period days, a few days before most periods (for the Insights PMS pattern) and ordinary days. There are none after December 6, 2026.
  - **The estimate** is December 26–30, most likely December 28, high confidence. The dataset's hidden "true" next start for this person is December 26, inside that range.
- `research/build_demo_profile.py`: rebuilds `demoData.json` from the synthetic dataset (see [Rebuilding the profile](#rebuilding-the-profile)).
- `frontend/src/demo/seedDemoData.ts`: validated, transaction-safe, opt-in seeding. It refuses to run when **either table already has data**.
- `frontend/src/demo/PresentationDemoButton.tsx`: the button and its status or error message.
- `frontend/src/pages/DemoPage.tsx`: the `/demo` page, registered in `frontend/src/app/App.tsx`.
- Tests: `seedDemoData.test.ts` checks atomic seeding and the existing-data guard, that the dataset is valid, and that it stays a non-overdue, high-confidence estimate from December 8 to 20. `frontend/src/app/App.test.tsx` checks that the button is only on `/demo` and that nothing links to it.

To check a build locally, run from `frontend/`:

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run preview
```

## Presenter walkthrough

1. Open TruePhase in a **dedicated, fresh browser profile** (do not use the browser containing anyone's real data).
2. Go to **`/demo`** and click **Load synthetic demo data**. Opening `/demo` on a hosted build needs the host to serve the app for any path, the same as `/calendar`. If it does not, open the app once online and then use `/demo` offline, or test with `npm run preview`.
3. The app navigates to Calendar, showing 14 synthetic periods.
4. Show the November 27–30 period, and select November 28 to view its saved daily log below the calendar. Selecting a day inside a period also opens that period for editing.
5. Show the predicted next period: December 26–30, most likely December 28. Optional talking point: the profile comes from a synthetic dataset where the "real" next start is known (December 26), and it falls inside the range.
6. Edit November 28's daily log, save, refresh and check it persisted.
7. Open **Insights**. Show the cycle timeline, the fertile window (December 9–14, estimated ovulation December 14) and PMS days (December 23–27). Point out the "Your pattern" table: higher pain, low mood and low energy in the 5 days before a period than on other days. On December 9–14 the fertile window shows "Happening now"; from December 15 it shows "Passed this cycle". Read out the not-birth-control and not-a-diagnosis notes.
8. Close the app and reopen offline after visiting online once; verify records remain.
9. To reset the entire demo safely, discard that **dedicated demo browser profile**, not an ordinary browser containing personal data. A future reset-demo-only button could remove IDs prefixed `truephase-demo-period-`, but daily logs currently have no demo marker, so avoid selective automated deletion for now.

## Rebuilding the profile

From the repository root, with Python 3 (standard library only):

```sh
python research/build_demo_profile.py
```

```sh
npx --prefix frontend prettier --write frontend/src/demo/demoData.json
```

- `--person` picks another synthetic person, `--seed` changes the generated logs, and `--last-log` sets the last date a log may have (default `2026-12-06`). The same options always give the same file.
- Choose a person from the `regular` or `variable` scenario whose latest period has ended and whose next estimated start is after the presentation date. Otherwise the app shows the estimate as overdue and the Insights windows are unavailable.
- After rebuilding, update the dates in this walkthrough and in `seedDemoData.test.ts` and `InsightsPage.test.tsx`; the tests fail until you do.

## Safety and limitations

- Records are automatically seeded **only after a deliberate button click**.
- The seed is atomic (both tables committed together) and **refuses to operate when any existing records exist**.
- The data is completely fictional and should be clearly labeled as such in the presentation.
- No network requests or cloud backend are required for seeding/predictions.
- Since this isn't an account system, each team member loads their own independent local copy on their own device/browser.
- Do not use a shared browser with personal health records for the demo.
- The button is only on the unlinked `/demo` page. Anyone who types that address can still load the data, but only into an empty browser, so it cannot mix with or change real records.
