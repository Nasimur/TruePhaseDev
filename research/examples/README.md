# Prediction examples

This folder holds example inputs for `research/predictor.py`. Each file is a period history in the same format the TruePhase frontend uses. This README explains how to run an example, what goes in and what comes out.

For how the predictor works inside, see [../PREDICTOR.md](../PREDICTOR.md).

## How to run

From the `research/` folder:

```powershell
python predictor.py predict --input examples/history.json
```

```powershell
python predictor.py predict --input examples/synthetic_case.json
```

- **macOS or Linux, or a virtual environment:** use `.venv/bin/python` (macOS or Linux) or `.venv\Scripts\python` (Windows) in place of `python`.
- **A different "today":** add `--today YYYY-MM-DD`. This overrides the `today` in the file.
- **Input without a file:** use `--input -` and pipe the JSON in:
  ```powershell
  '[{"id":"x","startDate":"2026-10-01","endDate":"2026-10-05"}]' | python predictor.py predict --input - --today 2026-12-02
  ```
- **No model file yet:** `predict` needs `results/prediction_model.json`, which is committed. If it's missing, run `python predictor.py train` first. Training needs the Kaggle CSV in `data/raw/`.

## Input

A JSON object with the date to predict from and the user's period history:

```json
{
  "today": "2026-11-10",
  "history": [
    { "id": "a1", "startDate": "2026-08-03", "endDate": "2026-08-07" },
    { "id": "d4", "startDate": "2026-10-27", "endDate": null }
  ]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `today` | `"YYYY-MM-DD"` | The user's local date. It is used only to decide `overdue`. |
| `history` | array | One record per logged period. Records can be in any order. |
| `history[].id` | string | The record's ID from the app. The predictor ignores it. |
| `history[].startDate` | `"YYYY-MM-DD"` | First day of the period |
| `history[].endDate` | `"YYYY-MM-DD"` or `null` | Last day of the period, or `null` if it's still going |

- **The same shape as the app:** each record matches `PeriodRecord` in `frontend/src/models/types.ts`.
- **A bare array also works:** you can pass just the array of records, with `today` given by `--today`.
- **Extra fields are allowed:** any other fields, such as a future `"dailyLogs"` or `"flow"`, are kept for future features and don't cause errors.

**Rules the history must follow.** If any is broken, the result is `inconsistent-records`.
- Dates are real calendar dates.
- `endDate` is on or after `startDate`.
- Periods don't overlap.
- Only the most recent period can have `endDate: null`.

## Output

When there is enough history, the result is an **estimate**:

```json
{
  "kind": "estimate",
  "nextStartDate": "2026-11-24",
  "cycleLengthDays": 28,
  "uncertainty": {
    "earliestStartDate": "2026-11-21",
    "latestStartDate": "2026-11-27",
    "basis": "3 recent cycles, +/-3 days"
  },
  "cyclesUsed": 3,
  "overdue": false,
  "confidence": {
    "score": 0.775,
    "level": "high",
    "basis": "In similar histories (3-5|low), 78% of periods started within 2 days of the estimate"
  }
}
```

| Field | Meaning |
| --- | --- |
| `kind` | `"estimate"` |
| `nextStartDate` | Predicted first day of the next period |
| `cycleLengthDays` | Predicted cycle length in whole days |
| `uncertainty.earliestStartDate` / `latestStartDate` | The likely range for the next start |
| `uncertainty.basis` | Plain-English explanation of the range, including any unusual gaps that were left out |
| `cyclesUsed` | How many recent cycles were used (at most 6) |
| `overdue` | `true` if `nextStartDate` is before `today` and no new period has been logged |
| `confidence.score` | 0 to 1: how often the start date landed within ±2 days of the estimate in similar Kaggle histories |
| `confidence.level` | `"high"` (≥ 0.75), `"medium"` (≥ 0.55) or `"low"` |
| `confidence.basis` | Plain-English explanation of the score |

`overdue` and `confidence` are additions proposed beyond `docs/PREDICTIONS.md`.

When there **isn't enough history**, the result explains why instead:

| Situation | Output |
| --- | --- |
| No periods, or 1 completed period (0 cycles) | `{ "kind": "insufficient-data", "reason": "too-few-cycles", "cyclesNeeded": 2 }` |
| 2 periods (1 cycle) | `{ "kind": "insufficient-data", "reason": "too-few-cycles", "cyclesNeeded": 1 }` |
| Only one period, still in progress | `{ "kind": "insufficient-data", "reason": "ongoing-only" }` |
| A broken rule, such as overlapping periods | `{ "kind": "insufficient-data", "reason": "inconsistent-records" }` |

## The examples

### `history.json`: short, regular history

4 periods, with the last one still going. Today is 10 Nov 2026.

- **Cycle lengths:** 28, 29 and 28 days.
- **Expected output:** the estimate shown in [Output](#output) above.
  - Next start: **24 Nov 2026**
  - Likely range: 21–27 Nov
  - Confidence: 0.775 (high)
  - Not overdue

### `synthetic_case.json`: regular cycles with a missed log

8 periods. The user forgot to log over the summer, and the last period is still going. Today is 2 Dec 2026.

- **Cycle lengths:** 29, 27, 30, **94**, 29, 28 and 29 days.
- **The 94-day gap is over the 90-day limit,** so it's treated as a missed log and left out.
- **Expected output:**

```json
{
  "kind": "estimate",
  "nextStartDate": "2026-12-22",
  "cycleLengthDays": 29,
  "uncertainty": {
    "earliestStartDate": "2026-12-20",
    "latestStartDate": "2026-12-24",
    "basis": "6 recent cycles, +/-2 days; 1 unusual gap(s) left out"
  },
  "cyclesUsed": 6,
  "overdue": false,
  "confidence": {
    "score": 0.823,
    "level": "high",
    "basis": "In similar histories (6+|low), 82% of periods started within 2 days of the estimate"
  }
}
```

**How the estimate is built** (weights from `results/prediction_model.json`):
- 4.27
- \+ 0.712 × 28.67 (average of the 6 kept cycles)
- \+ 0.244 × 6 (days in the last completed period)
- \+ 0.048 × 28 (second-last cycle)
- \+ 0.048 × 29 (third-last cycle)
- \+ 0.011 × 1.0 (how much the cycles vary)
- = 28.88, rounded to **29 days**.

The current period started on 23 Nov, so 23 Nov + 29 days = **22 Dec**.

## Adding your own example

1. Copy one of the files and change the dates. Keep them in `YYYY-MM-DD` format, and use made-up data only, never real health records.
2. Run it with `python predictor.py predict --input examples/<your-file>.json`.
3. If the expected outputs above change after retraining the model, update them here.
