# TruePhase presentation demo — setup

## Goal

Show real app behavior with **fictional data**: period entries, daily symptoms, local IndexedDB storage, and the next-period estimate. This is **not an account or real patient profile**.

## Where it lives

The demo is on its own page at **`/demo`** (for example `http://127.0.0.1:4173/demo` with `npm run preview`). Nothing in the app links to it, so ordinary visitors never see the button. Type the address directly.

- `frontend/src/demo/demoData.json`: 10 completed periods (Mar–Dec 2026) and 56 daily symptom records, including logs in the days before each period so the Insights page can show a PMS pattern. The final period starts November 30, 2026, and the estimate lands at December 27–31, most likely December 29.
- `frontend/src/demo/seedDemoData.ts`: validated, transaction-safe, opt-in seeding. It refuses to run when **either table already has data**.
- `frontend/src/demo/PresentationDemoButton.tsx`: the button and its status or error message.
- `frontend/src/pages/DemoPage.tsx`: the `/demo` page, registered in `frontend/src/app/App.tsx`.
- Tests: `seedDemoData.test.ts` checks atomic seeding and the existing-data guard. `frontend/src/app/App.test.tsx` checks that the button is only on `/demo` and that nothing links to it.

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
3. The app navigates to Calendar, showing ten synthetic periods.
4. Show November 30–December 4 period dates, and select December 1 to view a saved DailyLog. Selecting a day inside a period also opens that period for editing and switches the calendar to the month it started (November). The December 1 log appears below the calendar.
5. Show the predicted next period in late December, including its uncertainty range.
6. Edit December 1's DailyLog, save, refresh and check it persisted.
7. Open **Insights**. Show the cycle timeline, the fertile window (December 10–15, estimated ovulation December 15) and PMS days (December 24–28). Point out the "Your pattern" table: higher pain, low mood and low energy in the 5 days before a period than on other days. On December 10–15 the fertile window shows "Happening now". Read out the not-birth-control and not-a-diagnosis notes.
8. Close the app and reopen offline after visiting online once; verify records remain.
9. To reset the entire demo safely, discard that **dedicated demo browser profile**, not an ordinary browser containing personal data. A future reset-demo-only button could remove IDs prefixed `truephase-demo-period-`, but daily logs currently have no demo marker, so avoid selective automated deletion for now.

## Safety and limitations

- Records are automatically seeded **only after a deliberate button click**.
- The seed is atomic (both tables committed together) and **refuses to operate when any existing records exist**.
- The data is completely fictional and should be clearly labeled as such in the presentation.
- No network requests or cloud backend are required for seeding/predictions.
- Since this isn't an account system, each team member loads their own independent local copy on their own device/browser.
- Do not use a shared browser with personal health records for the demo.
- The button is only on the unlinked `/demo` page. Anyone who types that address can still load the data, but only into an empty browser, so it cannot mix with or change real records.
