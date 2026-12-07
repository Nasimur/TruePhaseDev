# TruePhase presentation demo — setup

## Goal

Show real app behavior with **fictional data**: period entries, daily symptoms, local IndexedDB storage, and the next-period estimate. This is **not an account or real patient profile**.

## Files to add

Copy the four files from `frontend/src/demo/` into that same path in your repository:

- `demoData.json` — 10 completed periods (Mar–Dec 2026) and 36 daily symptom records. The final period starts November 30, 2026; the estimate should land approximately at the end of December.
- `seedDemoData.ts` — validated, transaction-safe, opt-in seeding; refuses to run when **either table already has data**.
- `PresentationDemoButton.tsx` — UI button and status/error message.
- `seedDemoData.test.ts` — validates atomic seeding and protection against existing data.

Add the following import near the top of `frontend/src/pages/OverviewPage.tsx`:

```tsx
import { PresentationDemoButton } from "../demo/PresentationDemoButton";
```

Add `<PresentationDemoButton />` inside the returned main `<div className="page overview-page">`, preferably **just before** the existing `<div className="privacy-note">` block.

Then run from `frontend/`:

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run preview
```

## Presenter walkthrough

1. Open TruePhase in a **dedicated, fresh browser profile** (do not use the browser containing anyone's real data).
2. On Overview, click **Load synthetic demo data**.
3. The app navigates to Calendar, showing ten synthetic periods.
4. Show November 30–December 4 period dates, and select December 1 to view a saved DailyLog.
5. Show the predicted next period in late December, including its uncertainty range.
6. Edit December 1's DailyLog, save, refresh and check it persisted.
7. Close the app and reopen offline after visiting online once; verify records remain.
8. To reset the entire demo safely, discard that **dedicated demo browser profile**, not an ordinary browser containing personal data. A future reset-demo-only button could remove IDs prefixed `truephase-demo-period-`, but daily logs currently have no demo marker, so avoid selective automated deletion for now.

## Safety and limitations

- Records are automatically seeded **only after a deliberate button click**.
- The seed is atomic (both tables committed together) and **refuses to operate when any existing records exist**.
- The data is completely fictional and should be clearly labeled as such in the presentation.
- No network requests or cloud backend are required for seeding/predictions.
- Since this isn't an account system, each team member loads their own independent local copy on their own device/browser.
- Do not use a shared browser with personal health records for the demo.
- For a public alpha, consider hiding the demo button behind an explicitly enabled demo flag, or moving it to a separate demo route.
