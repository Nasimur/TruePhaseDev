# `predictor.py`: next-period prediction

`predictor.py` predicts when a user's next period will start. It does two jobs:

1. **`train`** learns from the Kaggle FedCycleData which parts of a cycle history best predict the next cycle. It saves what it learned to `results/prediction_model.json`.
2. **`predict`** takes a period history in the **same JSON format the frontend uses** and returns a result in the format described in [`docs/PREDICTIONS.md`](../docs/PREDICTIONS.md). The result includes a date range and a confidence score.

It is a Python reference for the TypeScript engine (issue #9, Phase D in [`plan.md`](../plan.md)). Every rule here is meant to be copied into TypeScript, and the TypeScript tests can check their results against this file's output.

## Contents

| Path | What it is |
| --- | --- |
| `predictor.py` | The predictor: input parsing, features, model, calibration, training and the command line |
| `load_data.py` | Finds and reads the Kaggle CSV. `predictor.py` reuses it. |
| `results/prediction_model.json` | The trained model: weights, calibration table, evaluation results and feature importance. It contains only averaged numbers, no individual records. |
| `examples/history.json` | Example input in the frontend format |
| `data/raw/` | Where the Kaggle CSV goes. It is git-ignored and never committed. |

## Quick start

From `research/`:

```powershell
python -m venv .venv
```
```powershell
.venv\Scripts\python -m pip install -r requirements.txt
```
```powershell
.venv\Scripts\python predictor.py train
```
```powershell
.venv\Scripts\python predictor.py predict --input examples/history.json
```

- **`train`** needs the Kaggle CSV in `data/raw/`, or a path given with `--data`.
- **`predict`** needs only the model file.
  - `--input -` reads the input from stdin.
  - `--today YYYY-MM-DD` overrides the date in the input. If neither is given, it uses the computer's local date.
- Both commands take `--model PATH` to use a model file other than the default.

You only need numpy and pandas.

## Input

The input is the same `PeriodRecord` list the app gets from `repository.list()` ([`frontend/src/models/types.ts`](../frontend/src/models/types.ts)):

```json
{
  "today": "2026-11-10",
  "history": [
    { "id": "a1", "startDate": "2026-08-03", "endDate": "2026-08-07" },
    { "id": "d4", "startDate": "2026-10-27", "endDate": null }
  ]
}
```

- A bare array of records is also accepted, with `today` passed separately.
- Dates are `YYYY-MM-DD` local calendar days. An `endDate` of `null` means the period is still going.
- Records can be in any order.
- `id` is ignored.

**Room for future inputs.** Fields the predictor doesn't recognise are kept, not rejected:
- Extra top-level keys, such as a future `"dailyLogs": [...]`, go into `PredictionInput.optional`.
- Extra keys on a record, such as a future `"flow": "heavy"`, go into `Period.extra`.

Nothing uses them yet, but a new feature can read them without any change to how input is parsed (see [Adding a new input](#adding-a-new-input)).

## Output

The output follows `PredictionResult` in `docs/PREDICTIONS.md`, with two proposed additions: `overdue` and `confidence`.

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

When there isn't enough to go on, it returns this instead:

```json
{ "kind": "insufficient-data", "reason": "too-few-cycles", "cyclesNeeded": 1 }
```

`reason` is one of:
- `too-few-cycles`
- `ongoing-only`
- `inconsistent-records`

## How a prediction is made

1. **Parse and check** (`parse_input`). Each record must have real dates and an end date on or after its start date. Periods must not overlap, and only the most recent period can be ongoing. Any problem returns `inconsistent-records`. The app already prevents all of these; this is a safety net.
2. **Summarize the history** (`summarize` → `CycleHistory`).
   - A cycle length is the number of days between consecutive start dates.
   - Lengths outside **15–90 days** are left out as probable missed or mistaken entries, and the result says how many were dropped.
   - Gaps that look like **missed logs** are also left out (`looks_like_missed_log`, see [below](#missed-logs-and-personal-ranges)).
   - "Recent" means the last **6** valid cycles. The last **12** are used to measure longer-term variability.
3. **Minimum history.** At least **2** valid cycles are needed (3 logged periods). Otherwise the result is `too-few-cycles`, or `ongoing-only` if the only record is a period still in progress.
4. **Features** (`FEATURES`). The history is turned into named numbers, such as the last cycle, the recent mean and the recent spread.
5. **Estimate** (`LinearEstimator`). Cycle length = intercept + Σ weight × feature, rounded to whole days with halves rounding up (the same as `Math.round`), and kept between 15 and 90 days.
   - Next start = most recent start date + cycle length.
6. **Range and confidence** (`lookup_calibration`). The history is placed in a group by how many cycles it has (`1-2`, `3-5`, `6+`) and how much they vary (`low` ≤ 2 days, `medium` ≤ 4, `high` > 4). That group's row in the calibration table gives two numbers:
   - `halfWidthDays`: the range is the estimate ± this many days. It is set so the range covers 80% of past errors in that group, and is never less than ±2.
   - `confidence`: the share of similar Kaggle histories whose next period started within **±2 days** of the estimate.
     - It is adjusted slightly so very small groups don't give extreme values (Laplace smoothing).
     - Levels: **high** ≥ 0.75, **medium** ≥ 0.55, otherwise **low**.
     - Groups with fewer than 30 examples fall back to the broader group, for example `1-2|high` falls back to `1-2|*`.
   - **Variable histories get a personal range** (see [below](#missed-logs-and-personal-ranges)).
7. **Overdue.** `overdue` is `true` when the estimated date is before `today`. The date is never moved forward without saying so, as `docs/PREDICTIONS.md` asks.

Everything is calculated from the input and the model file: no clock, no network, no randomness. That's why it can run on the device and gives the same answer every time.

## Missed logs and personal ranges

Two rules use more of the period history than the formula does. Neither changes the estimated date for a regular history; they fix the two weak spots found with the synthetic dataset (see [`data/synthetic/README.md`](data/synthetic/README.md)).

**Missed logs** (`looks_like_missed_log`). A gap is left out when it is about 2 or 3 of the person's usual cycles, meaning 1 or 2 periods were probably not logged. For each gap, compared with all the person's *other* valid cycles:

- there must be at least **3** other cycles, and their spread must be **4 days or less**, so the history is steady enough to know what "usual" is;
- `m` = the gap ÷ the median of the other cycles, rounded half up, must be **2 or more**;
- the gap must be within **3 + m × spread** days of m × the median.

Irregular histories never trigger it, so a genuine long cycle is kept. The result's basis says, for example, `1 likely missed log(s) left out`.

**Personal ranges.** The person's spread is the larger of the last 6 cycles' spread and the last 12 cycles' spread. When it is **over 4 days**:

- the calibration lookup uses the `high` variability group, so the confidence describes variable histories;
- the range is at least **1.2 ×** the spread, rounded half up, on each side. The table alone is too narrow for very irregular people, because Kaggle has few of them.

The basis then ends with `widened for variable cycles`.

**Why rules rather than new model features.** Before adding these, every input the app already stores was tested as an extra feature on held-out Kaggle people: 12-cycle mean and spread, minimum, maximum, trend, average period length, flow totals, heavy-flow days and unusual bleeding. None improved the error by more than 0.006 days (the selection threshold is 0.05), so the formula is unchanged. Flow and spotting from daily logs are therefore not used. An "oracle" that knows each person's true average cycle only reaches 2.04 days against the model's 2.10, so little is left to gain from features built from the same dates.

**Effect** (held-out Kaggle predictions, and the synthetic dataset):

| Data | Mean error before → after | Truth inside range before → after |
| --- | --- | --- |
| Kaggle, all | 2.09 → 2.09 | 85% (±3.2) → 86% (±3.4) |
| Kaggle, high variability | 3.55 → 3.55 | 80% (±4.8) → 88% (±6.4) |
| Synthetic missed-log | 4.70 → **2.17** | 67% → **90%** |
| Synthetic irregular | 8.65 → 8.65 | 38% → **78%** |
| Synthetic regular | 0.97 → 0.97 | 97% → 97% |

No real Kaggle cycle and no clean synthetic history is flagged as a missed log, and retraining gives the same weights and calibration table as before.

## How training works

1. **Kaggle rows become period records** (`kaggle_to_histories`).
   - Each person's `LengthofCycle` values are laid end to end from 1 Jan 2000, a made-up start date, to give start dates.
   - `LengthofMenses` gives each end date.
   - Training then runs through **the same** `summarize` and `FEATURES` code as `predict`, so the model learns from exactly what the app will give it.
2. **One example per moment of prediction** (`build_samples`). For every point in a person's history with at least 2 valid cycles, the features describe the history up to that point. The target is the length of the next cycle.
3. **Evaluation split by person** (`person_folds`). People are split into 5 groups with a fixed seed. Each group is tested on a model trained on the other four, so no one is ever in both training and testing.
4. **Weighted model** (`fit_non_negative`).
   - A least-squares fit in which every weight must be zero or positive. Any feature with a negative weight is dropped and the fit is redone.
   - Positive weights keep it explainable, for example "71% of your recent average".
   - A missing value (for example, no completed period yet) is replaced with the training average.
5. **Simple methods it is compared with:**
   - always 28 days
   - last cycle
   - recent mean
   - recent median (the method `docs/PREDICTIONS.md` recommends)
6. **Feature importance** (`permutation_importance`). In each held-out group, one feature at a time is shuffled 10 times and the increase in error is measured. The bigger the increase, the more the model relies on that feature.
7. **Choosing a method.** The weighted model is used only if it beats the recent median by at least **0.05 days**. Otherwise the model file keeps the median. Errors are always measured on whole-day predictions, as the app would show them.
8. **Calibration** (`build_calibration`) uses the held-out errors of the chosen method, so the range and confidence come from people the model never saw.

### Results on FedCycleData

These are from the current `results/prediction_model.json`: 1,358 predictions from 135 people, 5 groups split by person.

| Method | Average error (days) |
| --- | --- |
| **Weighted (selected)** | **2.095** |
| Recent mean | 2.141 |
| Recent median | 2.166 |
| Last cycle | 2.772 |
| Always 28 | 2.807 |

**What the model relies on most:**

| Feature | Error increase when shuffled (days) | Final weight |
| --- | --- | --- |
| `recent_mean` | 1.028 | 0.712 |
| `last_period_length` | 0.030 | 0.244 |
| `third_last_cycle` | 0.016 | 0.048 |
| `second_last_cycle` | 0.006 | 0.048 |
| `recent_spread` | ≈ 0 | 0.011 |
| `recent_median`, `last_cycle`, `cycles_recorded` | ≈ 0 | 0 (dropped) |

The intercept is 4.27 days.

**What this means:**
- **The recent average carries almost all the weight.** Its weight of 0.71, plus the intercept, pulls each estimate a little toward the typical cycle length of about 29 days. That's why it does better than the median alone.
- **The single most recent cycle adds nothing once the average is known.** On its own it is one of the worst methods.
- **Bleeding length is the only other useful signal, and it's small.** It's worth confirming on more data before relying on it.
- **The weighted model is only about 0.07 days better than the median,** and about 0.05 days better than the plain average. The simple median is still a reasonable first release. Shipping the weighted model costs only 6 numbers in TypeScript.

### Limitations

- **The data is small and specific.** FedCycleData is 159 people from one natural-family-planning study, with fairly regular cycles (18–54 days). Results may not match the wider app population.
- **Missed entries aren't simulated.** Kaggle histories have no gaps, so the 15–90 day exclusion rule isn't really tested here. The synthetic dataset (issue #8) should test it.
- **Confidence is a group rate, not a personal guarantee.** Groups with high variation are small (39–96 examples).
- **Not medical advice.** This is not for contraception, conception timing or diagnosis (ADR-005).

## Settings

All rules are constants at the top of `predictor.py`. Change them there and re-run `train`.

| Constant | Value | Meaning |
| --- | --- | --- |
| `MIN_CYCLE_DAYS`, `MAX_CYCLE_DAYS` | 15, 90 | Cycle lengths outside this range are left out |
| `MIN_CYCLES` | 2 | *N*: valid cycles needed before estimating |
| `RECENT_CYCLES` | 6 | *K*: how many recent cycles to use |
| `MIN_HALF_WIDTH_DAYS` | 2 | The range is never narrower than ±2 days |
| `WINDOW_QUANTILE` | 0.8 | Share of past errors the range must cover |
| `CONFIDENCE_TOLERANCE_DAYS` | 2 | "Correct" means within ±2 days, for the confidence score |
| `CONFIDENCE_LEVELS` | 0.75 / 0.55 | Cut-offs for high / medium |
| `MIN_CALIBRATION_ROWS` | 30 | Smaller groups fall back to a broader one |
| `MIN_IMPROVEMENT_DAYS` | 0.05 | How much the weighted model must beat the median by to be selected |
| `MISSED_LOG_MIN_OTHER_CYCLES`, `MISSED_LOG_MAX_SPREAD_DAYS`, `MISSED_LOG_TOLERANCE_DAYS` | 3, 4, 3 | When a gap counts as a missed log |
| `LONG_WINDOW_CYCLES` | 12 | Cycles used for longer-term variability |
| `VARIABLE_SPREAD_DAYS`, `PERSONAL_RANGE_FACTOR` | 4, 1.2 | When a range is personal, and how wide |
| `FOLDS`, `PERMUTATION_REPEATS`, `SEED` | 5, 10, 42 | Evaluation settings. The fixed seed makes results repeatable. |

## Adding a new input

The input format is designed so that adding a new optional input only means adding one feature:

1. **Send the data.** Add it to the input JSON, for example `"dailyLogs": [...]` at the top level or `"flow"` on each record. Parsing already keeps it.
2. **Add a `Feature`** to `FEATURES` in `predictor.py`:
   ```python
   Feature(
       "heavy_flow_days",
       "Heavy-flow days in the last period",
       lambda history, optional: count_heavy_days(optional.get("dailyLogs")) if "dailyLogs" in optional else None,
   ),
   ```
   Return `None` when the input is missing. The model then uses the training average for it, so users who never enter that data still get a prediction.
3. **Provide training data for it.** Add the value to the training examples. Kaggle has no daily logs, so this needs new data or the synthetic dataset.
4. **Retrain and compare.** Run `train` and check the feature's importance and the error table. Keep the feature only if it clearly lowers the error. This follows ADR-004: collect a field only when it measurably helps users.

`TRAINED_FEATURES` lists the features the model is fitted on. A feature can be added to `FEATURES` for exploration without being used in training.

## Moving it to TypeScript

The engine needs only the `estimators[selectedMethod]` and `calibration` sections of the model file. These are a few numbers, so they can be copied into a TypeScript constant or imported as JSON.

| Python | TypeScript equivalent |
| --- | --- |
| `parse_input` | Validation is already done by `periodValidation.ts`; keep only the sort and overlap check |
| `summarize`, `FEATURES` | Plain array maths. Use the sample standard deviation (divide by n − 1). |
| `round_days` | `Math.min(90, Math.max(15, Math.round(x)))` |
| `lookup_calibration` | Look up `${historyBand}\|${spreadBand}`, then `${historyBand}\|*`, then `*\|*` |
| `looks_like_missed_log`, `personal_spread` | Ported in `predictNextPeriod.ts`. Python's `round()` rounds halves to even, so `round_half_up` is used to match `Math.round`. |

Date maths should use whole calendar days on `YYYY-MM-DD` strings, never timestamps, so a day can't be gained or lost around midnight or daylight saving changes.
