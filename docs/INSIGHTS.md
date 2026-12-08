# Insights: fertile window and PMS

The Insights page (`/insights`) shows a cycle timeline, an estimated fertile window and PMS days, plus a PMS pattern from the user's own daily logs. Everything is calculated in the browser from IndexedDB records. Nothing new is stored and nothing is sent anywhere.

Code: `frontend/src/features/insights/cycleInsights.ts` (pure functions, tested in `cycleInsights.test.ts`) and `frontend/src/pages/InsightsPage.tsx`.

## Method

All dates start from the next-period estimate in [PREDICTIONS.md](PREDICTIONS.md). If there is no estimate, or the period is overdue, both windows say "Not available yet" and explain why.

| Insight             | Rule                                                               | Range shown                                                                                             |
| ------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Estimated ovulation | 14 days before the most likely next start (a typical luteal phase) | One date                                                                                                |
| Fertile window      | The 6 days ending on estimated ovulation day                       | Likely: from the most likely start. Possible: widened by the estimate's earliest and latest start dates |
| PMS days            | The 5 days before the most likely next start                       | Likely, plus the earliest possible start                                                                |

The fertile window card adds a caution when the estimated cycle is shorter than 21 days, or when the estimate's confidence is low.

### PMS pattern

The page compares the user's daily logs from the 5 days before each recorded period start with logs from other days outside a period. Period days are left out of both groups, and logs dated after today are ignored.

- **Average pain:** mean of logged pain levels.
- **Days with a low mood:** share of logs with any mood that include sad, anxious or irritable.
- **Days with low energy:** share of logs with energy recorded that say low.
- **Common moods:** up to three moods logged most often before a period.

The comparison appears only with at least 3 logged days before at least 2 different periods, and at least 3 other days. Until then, the page says how many more are needed.

## Limits

- These are calendar estimates based on population averages. Real ovulation timing varies between people and cycles, and nothing here measures it.
- The page says the fertile window is **not birth control** and can't confirm fertility, and that the PMS pattern is **not a diagnosis**. Keep that wording if the page changes.
- Irregular or short cycles make every estimate less reliable.
