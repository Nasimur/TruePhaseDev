"""TruePhase next-period predictor: learn from the Kaggle data, predict in the app's format.

Two commands (run from research/):
    python predictor.py train                      # fit on data/raw/*.csv, write results/prediction_model.json
    python predictor.py predict --input FILE|-     # PeriodRecord JSON in, PredictionResult JSON out

Input and output match frontend/src/models/types.ts (PeriodRecord) and docs/PREDICTIONS.md
(PredictionResult). Training turns the Kaggle cycles into PeriodRecord histories first, so the
model is fitted and evaluated through exactly the same code path the app's data goes through.
See PREDICTOR.md for the method, the model file and how to add new inputs.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path
from statistics import median
from typing import Any, Callable, Mapping, Sequence

import numpy as np
import pandas as pd

from load_data import RESEARCH_DIR, find_csv, load_csv

MODEL_PATH = RESEARCH_DIR / "results" / "prediction_model.json"

# Policy for the open decisions in docs/PREDICTIONS.md. Change here only; everything reads these.
MIN_CYCLE_DAYS, MAX_CYCLE_DAYS = 15, 90  # cycle lengths outside this range are excluded
MIN_CYCLES = 2  # N: valid cycles needed before estimating
RECENT_CYCLES = 6  # K: how many recent cycles the estimate looks at
MIN_HALF_WIDTH_DAYS = 2  # the window is never narrower than +/- this
WINDOW_QUANTILE = 0.8  # window covers this share of past errors in similar histories
CONFIDENCE_TOLERANCE_DAYS = 2  # confidence = chance the start lands within +/- this many days
CONFIDENCE_LEVELS = ((0.75, "high"), (0.55, "medium"), (0.0, "low"))
MIN_CALIBRATION_ROWS = 30  # smaller groups fall back to a broader group
MIN_IMPROVEMENT_DAYS = 0.05  # the weighted model must beat the median by this to be selected
# Missed logs: a gap of about 2x or 3x the usual cycle, in an otherwise steady history, is treated as
# periods that were never logged and left out (see "Missed logs and personal ranges" in PREDICTOR.md).
MISSED_LOG_MIN_OTHER_CYCLES = 3  # need this many other cycles to know what "usual" is
MISSED_LOG_MAX_SPREAD_DAYS = 4  # only for steady histories; irregular ones keep every gap
MISSED_LOG_TOLERANCE_DAYS = 3  # |gap - m x usual| must be within this + m x spread
# Personal ranges: when someone's cycles vary a lot, the window is at least this x their own spread.
LONG_WINDOW_CYCLES = 12  # cycles used to measure a person's longer-term variability
VARIABLE_SPREAD_DAYS = 4  # above this spread the history counts as variable ("high" band)
PERSONAL_RANGE_FACTOR = 1.2
FOLDS, PERMUTATION_REPEATS, SEED = 5, 10, 42
SYNTHETIC_ANCHOR = date(2000, 1, 1)  # Kaggle rows have lengths, not dates; histories start here

DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")
RESERVED_INPUT_KEYS = {"history", "today"}
RESERVED_RECORD_KEYS = {"id", "startDate", "endDate"}


# --------------------------------------------------------------------------- input


class InconsistentRecords(ValueError):
    """The history breaks a PeriodRecord rule; maps to reason "inconsistent-records"."""


@dataclass(frozen=True)
class Period:
    start: date
    end: date | None  # None = ongoing
    extra: Mapping[str, Any] = field(default_factory=dict)  # any future per-period fields


@dataclass(frozen=True)
class PredictionInput:
    periods: tuple[Period, ...]  # sorted by start
    today: date
    optional: Mapping[str, Any] = field(default_factory=dict)  # any future top-level inputs


def parse_date(value: Any) -> date:
    if not isinstance(value, str) or not DATE_PATTERN.match(value):
        raise InconsistentRecords(f"Not a YYYY-MM-DD date: {value!r}")
    try:
        return date.fromisoformat(value)
    except ValueError as error:
        raise InconsistentRecords(f"Not a real date: {value!r}") from error


def parse_period(record: Mapping[str, Any]) -> Period:
    if not isinstance(record, Mapping) or "startDate" not in record:
        raise InconsistentRecords(f"Not a PeriodRecord: {record!r}")
    start = parse_date(record["startDate"])
    end = None if record.get("endDate") is None else parse_date(record["endDate"])
    if end is not None and end < start:
        raise InconsistentRecords(f"End before start: {record!r}")
    extra = {k: v for k, v in record.items() if k not in RESERVED_RECORD_KEYS}
    return Period(start, end, extra)


def parse_input(payload: Any, today: str | None = None) -> PredictionInput:
    """Accept a bare PeriodRecord[] or {"history": [...], "today": ..., <optional inputs>}.

    The `today` argument, when given, overrides "today" in the payload.
    """
    if isinstance(payload, list):
        payload = {"history": payload}
    if not isinstance(payload, Mapping) or not isinstance(payload.get("history", []), list):
        raise InconsistentRecords("Expected a list of PeriodRecord or an object with 'history'.")
    today_value = today or payload.get("today")
    if today_value is None:
        raise ValueError("'today' is required (YYYY-MM-DD, the user's local date).")

    periods = tuple(sorted((parse_period(r) for r in payload.get("history", [])), key=lambda p: p.start))
    for earlier, later in zip(periods, periods[1:]):
        if earlier.end is None or later.start <= earlier.end:
            raise InconsistentRecords("Periods overlap, or an ongoing period is not the most recent.")
    optional = {k: v for k, v in payload.items() if k not in RESERVED_INPUT_KEYS}
    return PredictionInput(periods, parse_date(today_value), optional)


# --------------------------------------------------------------------------- history summary


@dataclass(frozen=True)
class CycleHistory:
    valid_cycles: tuple[int, ...]  # oldest -> newest, within the plausible range, likely missed logs removed
    excluded_cycles: int  # gaps outside the plausible range
    period_lengths: tuple[int, ...]  # completed periods only, inclusive day counts
    last_start: date
    missed_logs: int = 0  # gaps left out because they look like 2-3 cycles with periods not logged

    @property
    def recent(self) -> tuple[int, ...]:
        return self.valid_cycles[-RECENT_CYCLES:]

    @property
    def spread(self) -> float:
        return float(np.std(self.recent, ddof=1)) if len(self.recent) > 1 else 0.0

    @property
    def long_spread(self) -> float:
        """Standard deviation of the last LONG_WINDOW_CYCLES cycles: a steadier view of variability."""
        window = self.valid_cycles[-LONG_WINDOW_CYCLES:]
        return float(np.std(window, ddof=1)) if len(window) > 1 else 0.0

    @property
    def personal_spread(self) -> float:
        return max(self.spread, self.long_spread)


def round_half_up(value: float) -> int:
    """Python's round() rounds halves to even; Math.round in TypeScript rounds them up. Match TypeScript."""
    return math.floor(value + 0.5)


def looks_like_missed_log(gap: int, others: Sequence[int]) -> bool:
    """True when `gap` is about 2 or 3 of this person's usual cycles, so 1-2 periods were probably not logged."""
    if len(others) < MISSED_LOG_MIN_OTHER_CYCLES:
        return False
    usual, spread = median(others), float(np.std(others, ddof=1))
    multiple = round_half_up(gap / usual)
    return (
        spread <= MISSED_LOG_MAX_SPREAD_DAYS
        and multiple >= 2
        and abs(gap - multiple * usual) <= MISSED_LOG_TOLERANCE_DAYS + multiple * spread
    )


def summarize(periods: Sequence[Period]) -> CycleHistory:
    starts = [p.start for p in periods]
    lengths = [(b - a).days for a, b in zip(starts, starts[1:])]
    plausible = [n for n in lengths if MIN_CYCLE_DAYS <= n <= MAX_CYCLE_DAYS]
    kept = tuple(n for i, n in enumerate(plausible) if not looks_like_missed_log(n, plausible[:i] + plausible[i + 1 :]))
    period_lengths = tuple((p.end - p.start).days + 1 for p in periods if p.end is not None)
    return CycleHistory(kept, len(lengths) - len(plausible), period_lengths, starts[-1], len(plausible) - len(kept))


# --------------------------------------------------------------------------- features
# A feature turns (history, optional inputs) into a number, or None when it can't be computed.
# None is replaced by the training mean, so a feature can depend on inputs that may be missing.
# To add an input: add a Feature here, list it in TRAINED_FEATURES, retrain. Nothing else changes.

FeatureFn = Callable[[CycleHistory, Mapping[str, Any]], float | None]


@dataclass(frozen=True)
class Feature:
    name: str
    description: str
    compute: FeatureFn


def nth_last_cycle(n: int) -> FeatureFn:
    """The nth most recent cycle; falls back to the recent median when history is shorter."""
    return lambda h, _: h.valid_cycles[-n] if len(h.valid_cycles) >= n else median(h.recent)


FEATURES: dict[str, Feature] = {
    f.name: f
    for f in (
        Feature("last_cycle", "Most recent cycle length", nth_last_cycle(1)),
        Feature("second_last_cycle", "Second most recent cycle length", nth_last_cycle(2)),
        Feature("third_last_cycle", "Third most recent cycle length", nth_last_cycle(3)),
        Feature("recent_median", f"Median of the last {RECENT_CYCLES} cycles", lambda h, _: median(h.recent)),
        Feature("recent_mean", f"Mean of the last {RECENT_CYCLES} cycles", lambda h, _: float(np.mean(h.recent))),
        Feature("recent_spread", "Standard deviation of recent cycles", lambda h, _: h.spread),
        Feature("cycles_recorded", "Number of valid cycles recorded", lambda h, _: len(h.valid_cycles)),
        Feature(
            "last_period_length",
            "Days of bleeding in the last completed period",
            lambda h, _: h.period_lengths[-1] if h.period_lengths else None,
        ),
    )
}
TRAINED_FEATURES = list(FEATURES)


def feature_vector(history: CycleHistory, optional: Mapping[str, Any], names: Sequence[str]) -> list[float]:
    return [np.nan if (v := FEATURES[n].compute(history, optional)) is None else float(v) for n in names]


# --------------------------------------------------------------------------- estimator


@dataclass(frozen=True)
class LinearEstimator:
    """cycle length = intercept + sum(weight * feature). The median baseline is {recent_median: 1}."""

    weights: dict[str, float]
    intercept: float = 0.0
    impute: dict[str, float] = field(default_factory=dict)

    def predict_matrix(self, X: pd.DataFrame) -> np.ndarray:
        values = X[list(self.weights)].fillna(self.impute)
        return self.intercept + values.to_numpy() @ np.array(list(self.weights.values()))

    def predict(self, history: CycleHistory, optional: Mapping[str, Any]) -> float:
        row = pd.DataFrame([feature_vector(history, optional, list(self.weights))], columns=list(self.weights))
        return float(self.predict_matrix(row)[0])

    def to_json(self) -> dict:
        return {"intercept": self.intercept, "weights": self.weights, "impute": self.impute}

    @classmethod
    def from_json(cls, data: Mapping[str, Any]) -> "LinearEstimator":
        return cls(dict(data["weights"]), data["intercept"], dict(data["impute"]))


MEDIAN_ESTIMATOR = LinearEstimator({"recent_median": 1.0})


def fit_non_negative(X: pd.DataFrame, y: np.ndarray) -> LinearEstimator:
    """Least squares with every weight >= 0: drop the most negative feature and refit until none are.

    Non-negative weights keep the model explainable ("x% of your last cycle, y% of your median").
    """
    impute = X.mean().to_dict()
    names = list(X.columns)
    while names:
        A = np.column_stack([np.ones(len(X)), X[names].fillna(impute).to_numpy()])
        coef = np.linalg.lstsq(A, y, rcond=None)[0]
        if (coef[1:] >= 0).all():
            return LinearEstimator(dict(zip(names, map(float, coef[1:]))), float(coef[0]), {n: impute[n] for n in names})
        names.pop(int(np.argmin(coef[1:])))
    return LinearEstimator({}, float(y.mean()))


def round_days(value: float | np.ndarray) -> float | np.ndarray:
    """Whole days, half up (the same as Math.round in TypeScript), kept in the plausible range."""
    return np.clip(np.floor(np.asarray(value) + 0.5), MIN_CYCLE_DAYS, MAX_CYCLE_DAYS)


# --------------------------------------------------------------------------- calibration


def history_band(cycles: int) -> str:
    return "1-2" if cycles <= 2 else "3-5" if cycles <= 5 else "6+"


def spread_band(spread: float) -> str:
    return "low" if spread <= 2 else "medium" if spread <= 4 else "high"


def calibration_keys(history: CycleHistory, spread: float | None = None) -> list[str]:
    """Most specific group first; lookups fall back to broader groups."""
    h, s = history_band(len(history.valid_cycles)), spread_band(history.spread if spread is None else spread)
    return [f"{h}|{s}", f"{h}|*", "*|*"]


def build_calibration(keys: Sequence[list[str]], errors: np.ndarray) -> dict[str, dict]:
    """For each group: how wide the window must be, and how often the start lands within tolerance."""
    groups: dict[str, list[float]] = {}
    for row_keys, error in zip(keys, np.abs(errors)):
        for key in row_keys:
            groups.setdefault(key, []).append(error)
    table = {}
    for key, values in sorted(groups.items()):
        values_arr = np.array(values)
        hits = int((values_arr <= CONFIDENCE_TOLERANCE_DAYS).sum())
        table[key] = {
            "rows": len(values),
            "halfWidthDays": max(MIN_HALF_WIDTH_DAYS, math.ceil(np.quantile(values_arr, WINDOW_QUANTILE))),
            "confidence": round((hits + 1) / (len(values) + 2), 3),  # Laplace-smoothed hit rate
        }
    return table


def lookup_calibration(table: Mapping[str, dict], history: CycleHistory, spread: float | None = None) -> tuple[str, dict]:
    for key in calibration_keys(history, spread):
        if key in table and (table[key]["rows"] >= MIN_CALIBRATION_ROWS or key == "*|*"):
            return key, table[key]
    raise KeyError("Calibration table has no '*|*' entry; retrain the model.")


# --------------------------------------------------------------------------- prediction


def insufficient(reason: str, cycles_needed: int | None = None) -> dict:
    result: dict[str, Any] = {"kind": "insufficient-data", "reason": reason}
    if cycles_needed is not None:
        result["cyclesNeeded"] = cycles_needed
    return result


def predict_next_period(payload: Any, model: Mapping[str, Any], today: str | None = None) -> dict:
    """PeriodRecord[] (+ today) -> PredictionResult, as specified in docs/PREDICTIONS.md."""
    try:
        data = parse_input(payload, today)
    except InconsistentRecords:
        return insufficient("inconsistent-records")

    if not data.periods:
        return insufficient("too-few-cycles", MIN_CYCLES)
    if len(data.periods) == 1 and data.periods[0].end is None:
        return insufficient("ongoing-only")
    history = summarize(data.periods)
    if len(history.valid_cycles) < MIN_CYCLES:
        return insufficient("too-few-cycles", MIN_CYCLES - len(history.valid_cycles))

    estimator = LinearEstimator.from_json(model["estimators"][model["selectedMethod"]])
    length = int(round_days(estimator.predict(history, data.optional)))
    next_start = history.last_start + timedelta(days=length)
    # A variable history (recent or over the last 12 cycles) uses the variable calibration group, and its
    # window is widened to cover the person's own spread: the Kaggle table alone is too narrow for them.
    variable = history.personal_spread > VARIABLE_SPREAD_DAYS
    group, calibration = lookup_calibration(
        model["calibration"], history, history.personal_spread if variable else None
    )
    half_width = calibration["halfWidthDays"]
    if variable:
        half_width = max(half_width, round_half_up(PERSONAL_RANGE_FACTOR * history.personal_spread))
    score = calibration["confidence"]

    excluded = f"; {history.excluded_cycles} unusual gap(s) left out" if history.excluded_cycles else ""
    if history.missed_logs:
        excluded += f"; {history.missed_logs} likely missed log(s) left out"
    if variable:
        excluded += "; widened for variable cycles"
    return {
        "kind": "estimate",
        "nextStartDate": next_start.isoformat(),
        "cycleLengthDays": length,
        "uncertainty": {
            "earliestStartDate": (next_start - timedelta(days=half_width)).isoformat(),
            "latestStartDate": (next_start + timedelta(days=half_width)).isoformat(),
            "basis": f"{len(history.recent)} recent cycles, +/-{half_width} days{excluded}",
        },
        "cyclesUsed": len(history.recent),
        "overdue": next_start < data.today,
        "confidence": {
            "score": score,
            "level": next(label for threshold, label in CONFIDENCE_LEVELS if score >= threshold),
            "basis": f"In similar histories ({group}), {score:.0%} of periods started within "
            f"{CONFIDENCE_TOLERANCE_DAYS} days of the estimate",
        },
    }


# --------------------------------------------------------------------------- training


def kaggle_to_histories(df: pd.DataFrame) -> dict[str, list[Period]]:
    """Rebuild each person's PeriodRecord history from cycle and menses lengths."""
    histories: dict[str, list[Period]] = {}
    for client, rows in df.sort_values(["ClientID", "CycleNumber"]).groupby("ClientID"):
        start, periods = SYNTHETIC_ANCHOR, []
        for cycle, menses in zip(rows["LengthofCycle"], rows["LengthofMenses"]):
            end = start + timedelta(days=int(menses) - 1) if pd.notna(menses) and menses >= 1 else None
            periods.append(Period(start, end))
            start += timedelta(days=int(cycle))
        periods.append(Period(start, None))  # the period that ends the last recorded cycle
        histories[str(client)] = periods
    return histories


def build_samples(histories: Mapping[str, list[Period]]) -> tuple[pd.DataFrame, np.ndarray, np.ndarray, list]:
    """One sample per 'predict the next start' moment that has enough history."""
    rows, targets, groups, summaries = [], [], [], []
    for client, periods in histories.items():
        for i in range(1, len(periods)):
            history = summarize(periods[:i])
            if len(history.valid_cycles) < MIN_CYCLES:
                continue
            rows.append(feature_vector(history, {}, TRAINED_FEATURES))
            targets.append((periods[i].start - periods[i - 1].start).days)
            groups.append(client)
            summaries.append(history)
    return pd.DataFrame(rows, columns=TRAINED_FEATURES), np.array(targets, float), np.array(groups), summaries


def person_folds(groups: np.ndarray) -> list[np.ndarray]:
    """Split people (not rows) into folds so nobody is in both training and testing."""
    people = np.random.default_rng(SEED).permutation(np.unique(groups))
    return [np.isin(groups, chunk) for chunk in np.array_split(people, FOLDS)]


def mae(y: np.ndarray, prediction: np.ndarray) -> float:
    """Mean absolute error in days, scored on whole-day predictions as the app would show them."""
    return round(float(np.mean(np.abs(y - round_days(prediction)))), 3)


def permutation_importance(est: LinearEstimator, X: pd.DataFrame, y: np.ndarray, rng) -> dict[str, float]:
    """How much the error grows (days) when each feature is shuffled. Bigger = model relies on it more."""
    base = np.mean(np.abs(y - est.predict_matrix(X)))
    result = {}
    for name in X.columns:
        increases = []
        for _ in range(PERMUTATION_REPEATS):
            shuffled = X.copy()
            shuffled[name] = rng.permutation(shuffled[name].to_numpy())
            increases.append(np.mean(np.abs(y - est.predict_matrix(shuffled))) - base)
        result[name] = float(np.mean(increases))
    return result


def train(csv_path: Path) -> dict:
    X, y, groups, summaries = build_samples(kaggle_to_histories(load_csv(csv_path)))
    rng = np.random.default_rng(SEED)
    baselines = {
        "constant_28": np.full(len(y), 28.0),
        "last_cycle": X["last_cycle"].to_numpy(),
        "recent_mean": X["recent_mean"].to_numpy(),
        "recent_median": MEDIAN_ESTIMATOR.predict_matrix(X),
    }
    weighted = np.empty(len(y))
    importance = dict.fromkeys(TRAINED_FEATURES, 0.0)
    for test in person_folds(groups):
        fold_model = fit_non_negative(X[~test], y[~test])
        weighted[test] = fold_model.predict_matrix(X[test])
        for name, value in permutation_importance(fold_model, X[test], y[test], rng).items():
            importance[name] += value / FOLDS
    predictions = {**baselines, "weighted": weighted}

    final = fit_non_negative(X, y)
    use_weighted = mae(y, weighted) <= mae(y, baselines["recent_median"]) - MIN_IMPROVEMENT_DAYS
    selected = "weighted" if use_weighted else "median"
    shipped = round_days(predictions["weighted" if use_weighted else "recent_median"])
    keys = [calibration_keys(h) for h in summaries]
    bands = np.array([history_band(len(h.valid_cycles)) for h in summaries])

    return {
        "about": "Aggregate parameters fitted on Kaggle FedCycleData. Contains no individual records.",
        "policy": {
            "minCycleDays": MIN_CYCLE_DAYS,
            "maxCycleDays": MAX_CYCLE_DAYS,
            "minCycles": MIN_CYCLES,
            "recentCycles": RECENT_CYCLES,
            "windowQuantile": WINDOW_QUANTILE,
            "confidenceToleranceDays": CONFIDENCE_TOLERANCE_DAYS,
            "missedLog": {
                "minOtherCycles": MISSED_LOG_MIN_OTHER_CYCLES,
                "maxSpreadDays": MISSED_LOG_MAX_SPREAD_DAYS,
                "toleranceDays": MISSED_LOG_TOLERANCE_DAYS,
            },
            "personalRange": {
                "longWindowCycles": LONG_WINDOW_CYCLES,
                "variableSpreadDays": VARIABLE_SPREAD_DAYS,
                "factor": PERSONAL_RANGE_FACTOR,
            },
        },
        "selectedMethod": selected,
        "estimators": {"median": MEDIAN_ESTIMATOR.to_json(), "weighted": final.to_json()},
        "calibration": build_calibration(keys, y - shipped),
        "evaluation": {
            "samples": len(y),
            "people": int(len(np.unique(groups))),
            "folds": FOLDS,
            "maeDays": {name: mae(y, p) for name, p in sorted(predictions.items(), key=lambda kv: mae(y, kv[1]))},
            "maeDaysByHistoryBand": {
                band: {name: mae(y[bands == band], p[bands == band]) for name, p in predictions.items()}
                for band in ("1-2", "3-5", "6+")
            },
        },
        "featureImportance": {
            name: {
                "description": FEATURES[name].description,
                "permutationMaeIncreaseDays": round(importance[name], 4),
                "finalWeight": round(final.weights.get(name, 0.0), 4),
            }
            for name in sorted(importance, key=importance.get, reverse=True)
        },
    }


# --------------------------------------------------------------------------- CLI


def print_training_report(model: dict) -> None:
    evaluation = model["evaluation"]
    print(f"{evaluation['samples']} predictions from {evaluation['people']} people, {evaluation['folds']}-fold by person\n")
    print("Mean absolute error (days), lower is better:")
    for name, value in evaluation["maeDays"].items():
        print(f"  {name:15} {value:6.3f}")
    print("\nWhat the weighted model relies on (error increase when shuffled, final weight):")
    for name, info in model["featureImportance"].items():
        print(f"  {name:19} {info['permutationMaeIncreaseDays']:8.4f}   w={info['finalWeight']:.4f}")
    print(f"\nSelected method: {model['selectedMethod']}")


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    commands = parser.add_subparsers(dest="command", required=True)
    train_cmd = commands.add_parser("train", help="Fit on the Kaggle CSV and write the model file")
    train_cmd.add_argument("--data", type=Path, help="CSV path (default: first CSV in data/raw/)")
    predict_cmd = commands.add_parser("predict", help="Predict from a PeriodRecord JSON file")
    predict_cmd.add_argument("--input", required=True, help="JSON file, or - for stdin")
    predict_cmd.add_argument("--today", help="YYYY-MM-DD; overrides 'today' in the input (default: local date)")
    for cmd in (train_cmd, predict_cmd):
        cmd.add_argument("--model", type=Path, default=MODEL_PATH, help="Model file path")
    args = parser.parse_args(argv)

    if args.command == "train":
        model = train(args.data or find_csv())
        args.model.parent.mkdir(parents=True, exist_ok=True)
        args.model.write_text(json.dumps(model, indent=2) + "\n")
        print_training_report(model)
        print(f"Saved {args.model}")
        return

    if not args.model.exists():
        raise SystemExit(f"No model at {args.model}. Run: python predictor.py train")
    raw = sys.stdin.buffer.read() if args.input == "-" else Path(args.input).read_bytes()
    payload = json.loads(raw.decode("utf-8-sig"))  # utf-8-sig: PowerShell pipes add a BOM
    payload_today = payload.get("today") if isinstance(payload, dict) else None
    today = args.today or payload_today or date.today().isoformat()
    result = predict_next_period(payload, json.loads(args.model.read_text()), today)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
