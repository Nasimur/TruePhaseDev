# Predictions

> **Status:** on `main` since [PR #24](https://github.com/Nasimur/TruePhaseDev/pull/24). The Calendar shows the estimate, and the Insights page builds on it (see [INSIGHTS.md](INSIGHTS.md)).

TruePhase estimates when the next period is likely to start. The estimate is calculated **in the browser** from the user's own period history and is never sent anywhere (ADR-001 and ADR-003 in [`plan.md`](../plan.md)).

## Scope and wording

- An estimate is a **guide, not medical advice**. It must not be used for contraception, conception timing or diagnosis.
- The UI must:
  - show the predicted dates so they look different from recorded periods,
  - label them as an estimate,
  - show how uncertain the estimate is,
  - and show a clear "not enough history" state instead of guessing.
- Fertile-window and PMS dates are derived from this estimate on the Insights page. They are labelled as estimates, "not birth control" and "not a diagnosis". See [INSIGHTS.md](INSIGHTS.md). Fertility or contraception **guarantees** remain out of scope.

## Engine interface

```ts
type PredictionResult =
  | {
      kind: "estimate";
      nextStartDate: string;          // YYYY-MM-DD
      cycleLengthDays: number;        // estimated typical cycle length
      uncertainty: {
        earliestStartDate: string;    // YYYY-MM-DD
        latestStartDate: string;      // YYYY-MM-DD
        basis: string;                // short explanation of the range
      };
      cyclesUsed: number;
      overdue: boolean;               // nextStartDate is before today
      confidence: {
        score: number;                // 0–1, from the calibration table
        level: "low" | "medium" | "high";
        basis: string;                // e.g. "In similar histories (6+|low), 82% of periods started within 2 days of the estimate"
      };
    }
  | {
      kind: "insufficient-data";
      reason: "too-few-cycles" | "ongoing-only" | "inconsistent-records";
      cyclesNeeded?: number;
    };

function predictNextPeriod(
  history: readonly PeriodRecord[],   // already validated, any order
  today: string,                      // YYYY-MM-DD, local
): PredictionResult;
```

**Constraints:**

- The function must be **pure**: no IndexedDB, no React, no `Date.now()` (pass `today` in), and no network. The UI loads records through the repository and passes them in.
- The same input must always give the same output.
- It must run offline in every supported browser.

## Production algorithm

The TypeScript engine in `frontend/src/features/predictions/predictNextPeriod.ts` ports the deterministic inference rules and aggregate model parameters from the Python reference in [`research/predictor.py`](../research/predictor.py) (see [research/PREDICTOR.md](../research/PREDICTOR.md)). It does not ship Python, participant records, or make network requests.

1. Sort periods by `startDate`. A **cycle length** is the number of days from one period's start to the next period's start.
2. Exclude cycle lengths outside the plausible range of **15–90 days**.
3. If there are fewer than **2** valid cycles (3 period start dates), return `insufficient-data`.
4. **Estimated cycle length:** a small non-negative weighted model combines the recent mean, recent spread, second- and third-most-recent cycle, and latest completed period length. The result is clamped to 15–90 days. The weights were selected only after comparison with constant, last-cycle, mean, and median baselines.
5. **Next start date:** the most recent period's start date plus the estimated cycle length. If that date is already in the past, `overdue` is `true` and the UI says the period is later than estimated, instead of moving the date forward without saying so.
6. **Uncertainty and confidence:** a calibration table, grouped by amount of history and recent variability, gives the start-date window (± days) and the confidence score. Groups with fewer than 30 examples fall back to broader groups.

The current policy uses at least 2 valid cycles, the latest 6 valid cycles, and a 15–90 day plausible range. An ongoing latest period is accepted; an ongoing period earlier in the history is treated as inconsistent data.

## Research results

### Shipped model on FedCycleData

[`research/predictor.py`](../research/predictor.py) trains on Marquette FedCycleData, a real, public, de-identified Kaggle dataset (`nikitabisht/menstrual-cycle-data`). It must be downloaded into `research/data/raw/` and is **never committed**. Results from `research/results/prediction_model.json` (1,358 predictions from 135 people, 5 groups split by person):

| Method | Mean absolute error (days) |
| --- | --- |
| **Weighted (shipped)** | **2.095** |
| Recent mean | 2.141 |
| Recent median | 2.166 |
| Last cycle | 2.772 |
| Always 28 | 2.807 |

The weighted model is only about 0.07 days better than the median, but it costs just a handful of numbers in TypeScript and uses only data TruePhase already collects (ADR-004). See [research/PREDICTOR.md](../research/PREDICTOR.md) for features, weights and limitations.

An earlier random forest on the `Marcus-Algo` branch (MAE 2.213) used profile and clinical fields TruePhase doesn't collect, so it was not pursued.

### Synthetic stress test

The synthetic dataset in [`research/data/synthetic/`](../research/data/synthetic/README.md) (issue #8, PR #28) scores the same model on made-up histories whose next start date is known:

| Scenario | Mean error (days) | Truth inside shown range |
| --- | --- | --- |
| regular | 0.97 | 97% |
| variable | 2.50 | 82% |
| irregular | 8.65 | 38% |
| short-history | 1.47 | 88% |
| missed-log | 4.70 | 67% |
| corrected-entry | 1.80 | 87% |

**Known weaknesses:**

- **The range is far too narrow for irregular cycles.** The calibration comes from Kaggle, whose most variable people are still fairly regular.
- **Missed logs are mostly invisible.** A skipped period usually gives a 47–87 day gap, under the 90-day cut-off, so it counts as a real cycle and pulls the estimate late.

Both are worth fixing before the estimate is shown to people with irregular cycles.

## Tests

`frontend/src/features/predictions/predictNextPeriod.test.ts` covers:

- two reference cases computed by the Python research code (a short history, and one with an excluded 94-day gap), so the TypeScript and Python results agree
- insufficient-data states: no history, an ongoing period only, and overlapping records
- unsorted input, and an estimate that is already overdue

**Not yet covered by fixed cases:** strongly irregular cycles and a missed log inside the 90-day limit. The synthetic evaluation above measures both in Python.

Tests use synthetic records only. Never use real personal data in tests.
