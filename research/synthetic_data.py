"""Synthetic cycle histories shaped by the Kaggle data, for testing TruePhase predictions (issue #8).

Three commands (run from research/):
    python synthetic_data.py fit         # Kaggle CSV -> results/synthetic_profile.json (summary numbers only)
    python synthetic_data.py generate    # profile -> data/synthetic/ (histories.json, cycles.csv)
    python synthetic_data.py evaluate    # run predictor.py on every history, score against the hidden truth

`fit` reads the real Kaggle data but keeps only population summaries: quantiles of each person's
average cycle length, cycle variability and period length, plus two correlations. No row, person
or sequence of real cycles is copied. `generate` needs only that profile, so the dataset can be
rebuilt without the Kaggle CSV, and the same seed always gives byte-identical files.
See data/synthetic/README.md for the scenarios and file formats.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

import numpy as np
import pandas as pd

from load_data import RESEARCH_DIR, find_csv, load_csv

PROFILE_PATH = RESEARCH_DIR / "results" / "synthetic_profile.json"
OUTPUT_DIR = RESEARCH_DIR / "data" / "synthetic"
EVALUATION_PATH = RESEARCH_DIR / "results" / "synthetic_evaluation.json"

SEED = 8  # issue #8
DATASET_TODAY = date(2026, 12, 1)  # every history is a snapshot taken on this local date
QUANTILES = [round(q, 3) for q in np.linspace(0.02, 0.98, 25)]  # trims the most extreme people

# How many people per scenario. Edit and re-run `generate` to resize the dataset.
SCENARIO_COUNTS = {
    "regular": 60,
    "variable": 60,
    "irregular": 40,
    "short-history": 30,
    "missed-log": 30,
    "corrected-entry": 30,
}

# Which slice of the Kaggle variability distribution each scenario draws a person from.
VARIABILITY_SLICES = {
    "regular": (0.02, 0.45),  # roughly +/-1-2 days cycle to cycle
    "variable": (0.45, 0.85),  # roughly +/-2-4 days
    "irregular": (0.85, 0.98),  # the most variable Kaggle participants, then widened below
}
IRREGULAR_SPREAD_FACTOR = 1.5  # irregular people vary 1.5x more than the most variable Kaggle quantiles
IRREGULAR_LONG_CYCLE_CHANCE = 0.12  # chance any cycle is a long one (an anovulatory-style skip)
IRREGULAR_LONG_CYCLE_EXTRA = (10, 35)  # days added to a long cycle

CYCLE_LIMITS = (18, 60)  # Kaggle range is 18-54; irregular cycles may go up to 90
IRREGULAR_CYCLE_LIMITS = (18, 90)
PERIOD_LIMITS = (2, 10)
HISTORY_CYCLES = (3, 24)  # cycles per long-history person, drawn from the Kaggle count distribution


# --------------------------------------------------------------------------- fit (reads Kaggle)


def person_summaries(df: pd.DataFrame) -> pd.DataFrame:
    """One row per Kaggle participant: averages and spreads of their cycles and periods."""
    data = df[["ClientID", "CycleNumber", "LengthofCycle", "LengthofMenses"]].copy()
    for column in ("CycleNumber", "LengthofCycle", "LengthofMenses"):
        data[column] = pd.to_numeric(data[column], errors="coerce")
    data = data.dropna(subset=["LengthofCycle"]).sort_values(["ClientID", "CycleNumber"])
    groups = data.groupby("ClientID")
    people = pd.DataFrame(
        {
            "cycles": groups.size(),
            "cycle_mean": groups["LengthofCycle"].mean(),
            "cycle_sd": groups["LengthofCycle"].std(),
            "period_mean": groups["LengthofMenses"].mean(),
            "period_sd": groups["LengthofMenses"].std(),
        }
    )
    deviation = data["LengthofCycle"] - groups["LengthofCycle"].transform("mean")
    previous = deviation.groupby(data["ClientID"]).shift()
    people.attrs["lag1"] = float(pd.concat([deviation, previous], axis=1).dropna().corr().iloc[0, 1])
    return people


def quantile_table(values: pd.Series) -> list[float]:
    return [round(float(v), 3) for v in values.dropna().quantile(QUANTILES)]


def fit_profile(csv_path: Path) -> dict:
    people = person_summaries(load_csv(csv_path))
    multi = people[people["cycles"] >= 2]  # a spread needs at least two cycles
    return {
        "about": "Population summaries of the Kaggle FedCycleData, used by synthetic_data.py generate. "
        "Each table holds quantiles across participants, not individual records.",
        "source": {"people": int(len(people)), "cycles": int(people["cycles"].sum())},
        "quantiles": QUANTILES,
        "cycleMean": quantile_table(people["cycle_mean"]),
        "cycleSpread": quantile_table(multi["cycle_sd"]),
        "periodMean": quantile_table(people["period_mean"]),
        "periodSpread": quantile_table(multi["period_sd"]),
        "cyclesPerPerson": quantile_table(people["cycles"]),
        # Spearman's rank correlation (robust to outliers), converted to the normal-copula correlation.
        "cycleMeanPeriodMeanCorrelation": round(
            2 * math.sin(math.pi / 6 * people["cycle_mean"].rank().corr(people["period_mean"].rank())), 3
        ),
        "lag1Autocorrelation": round(people.attrs["lag1"], 3),
    }


# --------------------------------------------------------------------------- generate (profile only)


def normal_cdf(z: float) -> float:
    return 0.5 * (1 + math.erf(z / math.sqrt(2)))


def from_quantiles(profile: Mapping[str, Any], name: str, u: float) -> float:
    """Inverse CDF by linear interpolation in a quantile table (clamped to its ends)."""
    return float(np.interp(u, profile["quantiles"], profile[name]))


def clip(value: float, limits: tuple[int, int]) -> int:
    return int(min(limits[1], max(limits[0], round(value))))


def draw_person(profile: Mapping[str, Any], rng: np.random.Generator, variability: tuple[float, float]) -> dict:
    """A synthetic person's own averages. Cycle and period averages are mildly correlated, as in Kaggle."""
    rho = profile["cycleMeanPeriodMeanCorrelation"]
    z1, z2 = rng.standard_normal(2)
    u_cycle, u_period = normal_cdf(z1), normal_cdf(rho * z1 + math.sqrt(1 - rho**2) * z2)
    return {
        "cycle_mean": from_quantiles(profile, "cycleMean", u_cycle),
        "cycle_sd": from_quantiles(profile, "cycleSpread", rng.uniform(*variability)),
        "period_mean": from_quantiles(profile, "periodMean", u_period),
        "period_sd": from_quantiles(profile, "periodSpread", rng.uniform(0.02, 0.98)),
    }


def draw_cycles(
    profile: Mapping[str, Any], rng: np.random.Generator, person: Mapping[str, float], count: int, irregular: bool
) -> list[int]:
    """Cycle lengths around the person's average, with the small lag-1 correlation seen in Kaggle."""
    phi = profile["lag1Autocorrelation"]
    sd = person["cycle_sd"] * (IRREGULAR_SPREAD_FACTOR if irregular else 1.0)
    limits = IRREGULAR_CYCLE_LIMITS if irregular else CYCLE_LIMITS
    deviation, lengths = rng.standard_normal() * sd, []
    for _ in range(count):
        length = person["cycle_mean"] + deviation
        if irregular and rng.random() < IRREGULAR_LONG_CYCLE_CHANCE:
            length += rng.integers(*IRREGULAR_LONG_CYCLE_EXTRA, endpoint=True)
        lengths.append(clip(length, limits))
        deviation = phi * deviation + math.sqrt(1 - phi**2) * sd * rng.standard_normal()
    return lengths


def draw_period_length(rng: np.random.Generator, person: Mapping[str, float]) -> int:
    return clip(person["period_mean"] + person["period_sd"] * rng.standard_normal(), PERIOD_LIMITS)


def build_timeline(
    rng: np.random.Generator, person: Mapping[str, float], cycles: Sequence[int], next_cycle: int
) -> tuple[list[dict], dict]:
    """Lay cycles out backwards from DATASET_TODAY. Returns PeriodRecord[] and the hidden truth.

    The snapshot is taken part-way through the last cycle (before the next period starts), so the
    last period is ongoing (endDate null) when today falls inside it.
    """
    days_into_last_cycle = int(rng.integers(0, next_cycle))  # 0 .. next_cycle - 1
    last_start = DATASET_TODAY - timedelta(days=days_into_last_cycle)
    starts = [last_start]
    for length in reversed(cycles):
        starts.insert(0, starts[0] - timedelta(days=length))
    records = []
    for index, start in enumerate(starts):
        length = draw_period_length(rng, person)
        end = start + timedelta(days=length - 1)
        if index < len(starts) - 1:  # a period must end before the next one starts
            end = min(end, starts[index + 1] - timedelta(days=1))
        records.append({"startDate": start.isoformat(), "endDate": None if end >= DATASET_TODAY else end.isoformat()})
    truth = {
        "nextStartDate": (last_start + timedelta(days=next_cycle)).isoformat(),
        "nextCycleLengthDays": next_cycle,
    }
    return records, truth


def with_ids(person_id: str, records: Sequence[Mapping[str, Any]]) -> list[dict]:
    return [{"id": f"{person_id}-p{i + 1:02d}", **r} for i, r in enumerate(records)]


def history_length(profile: Mapping[str, Any], rng: np.random.Generator, minimum: int = HISTORY_CYCLES[0]) -> int:
    return clip(from_quantiles(profile, "cyclesPerPerson", rng.uniform(0.02, 0.98)), (minimum, HISTORY_CYCLES[1]))


def make_long_history(profile, rng, person_id: str, scenario: str, min_cycles: int = HISTORY_CYCLES[0]) -> dict:
    person = draw_person(profile, rng, VARIABILITY_SLICES[scenario])
    lengths = draw_cycles(profile, rng, person, history_length(profile, rng, min_cycles) + 1, scenario == "irregular")
    records, truth = build_timeline(rng, person, lengths[:-1], lengths[-1])
    return {"history": with_ids(person_id, records), "truth": truth, "allCycles": lengths, "person": person}


def make_short_history(profile, rng, person_id: str) -> dict:
    """1-3 logged periods: covers every insufficient-data case plus the first possible estimate."""
    person = draw_person(profile, rng, VARIABILITY_SLICES["regular"])
    cycles = int(rng.integers(0, 3, endpoint=True))  # 0-3 completed cycles before the hidden one
    lengths = draw_cycles(profile, rng, person, cycles + 1, irregular=False)
    records, truth = build_timeline(rng, person, lengths[:-1], lengths[-1])
    return {"history": with_ids(person_id, records), "truth": truth}


def make_missed_log(profile, rng, person_id: str) -> dict:
    """A regular or variable person who forgot to log one or two periods in the middle of the history.

    Two cycles merged into one gap usually stays under the 90-day limit, so the predictor cannot tell
    it is a missed log. That is the realistic hard case this scenario exists to measure.
    """
    # At least 6 cycles, so 2 cycles still surround the gap after removing up to 2 periods.
    base = make_long_history(profile, rng, person_id, "regular" if rng.random() < 0.5 else "variable", min_cycles=6)
    records = [dict(r) for r in base["history"]]
    missed = 1 if rng.random() < 0.7 else 2
    first = int(rng.integers(1, len(records) - missed))  # never the first or the latest period
    removed = records[first : first + missed]
    kept = records[:first] + records[first + missed :]
    gap = (date.fromisoformat(kept[first]["startDate"]) - date.fromisoformat(kept[first - 1]["startDate"])).days
    return {
        **base,
        "history": kept,
        "missedLogs": [r["startDate"] for r in removed],
        "longestGapDays": gap,
    }


def make_corrected_entry(profile, rng, person_id: str) -> dict:
    """A clean history plus the same history with one typing mistake, as a user might enter it first.

    `history` is the corrected version; `rawHistory` is what was typed before fixing it. The app's
    validation rejects some mistakes outright (overlaps); others slip through as odd cycle lengths.
    """
    base = make_long_history(profile, rng, person_id, "regular" if rng.random() < 0.6 else "variable")
    clean = base["history"]
    raw = [dict(r) for r in clean]
    kind = ["wrong-month", "wrong-year", "duplicate-entry", "end-date-typo"][int(rng.integers(0, 4))]
    target = int(rng.integers(1, len(raw) - 1))  # a completed period that is not the first
    record = raw[target]
    start = date.fromisoformat(record["startDate"])
    end = date.fromisoformat(record["endDate"]) if record["endDate"] else None

    def shift(days: int) -> None:
        record["startDate"] = (start + timedelta(days=days)).isoformat()
        record["endDate"] = (end + timedelta(days=days)).isoformat() if end else None

    if kind == "wrong-month":  # picked the month before or after in the date picker
        shift(int(rng.choice([-1, 1])) * 30)
    elif kind == "wrong-year":  # typed last year
        shift(-365)
    elif kind == "duplicate-entry":  # the same period saved twice, a day apart
        raw.insert(target + 1, {**record, "id": f"{person_id}-dup", "startDate": (start + timedelta(days=1)).isoformat()})
    else:  # end date typed 10 days late, running into the next period or making a long period
        record["endDate"] = (end + timedelta(days=10)).isoformat() if end else None
    raw.sort(key=lambda r: r["startDate"])
    return {**base, "rawHistory": raw, "correction": {"kind": kind, "periodId": record["id"]}}


def generate(profile: Mapping[str, Any], seed: int = SEED) -> list[dict]:
    rng = np.random.default_rng(seed)
    makers: dict[str, Callable[[str], dict]] = {
        "regular": lambda pid: make_long_history(profile, rng, pid, "regular"),
        "variable": lambda pid: make_long_history(profile, rng, pid, "variable"),
        "irregular": lambda pid: make_long_history(profile, rng, pid, "irregular"),
        "short-history": lambda pid: make_short_history(profile, rng, pid),
        "missed-log": lambda pid: make_missed_log(profile, rng, pid),
        "corrected-entry": lambda pid: make_corrected_entry(profile, rng, pid),
    }
    people = []
    for scenario, count in SCENARIO_COUNTS.items():
        for index in range(count):
            person_id = f"syn-{scenario}-{index + 1:03d}"
            made = makers[scenario](person_id)
            entry = {"id": person_id, "scenario": scenario, "today": DATASET_TODAY.isoformat(), **made}
            entry.pop("person", None)
            people.append(entry)
    return people


def write_dataset(people: Sequence[dict], seed: int, output_dir: Path) -> None:
    output_dir.mkdir(parents=True, exist_ok=True)
    counts = defaultdict(int)
    for person in people:
        counts[person["scenario"]] += 1
    header = {
        "about": "Synthetic TruePhase period histories. Entirely made up: no real person's data. "
        "Generated by research/synthetic_data.py from population summaries of the Kaggle FedCycleData.",
        "seed": seed,
        "today": DATASET_TODAY.isoformat(),
        "scenarios": dict(counts),
    }
    # One person per line keeps the file small and makes regenerated diffs easy to read.
    lines = [json.dumps({k: v for k, v in p.items() if k != "allCycles"}) for p in people]
    text = json.dumps(header, indent=2)[:-2] + ',\n  "people": [\n    ' + ",\n    ".join(lines) + "\n  ]\n}\n"
    (output_dir / "histories.json").write_text(text, encoding="utf-8")

    # Kaggle-shaped cycle table for the long, clean scenarios, so predictor.py can train on it:
    #     python predictor.py train --data data/synthetic/cycles.csv --model results/synthetic_model.json
    with (output_dir / "cycles.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["ClientID", "Scenario", "CycleNumber", "LengthofCycle", "LengthofMenses"])
        for person in people:
            if person["scenario"] not in VARIABILITY_SLICES:
                continue
            completed = [r for r in person["history"] if r["endDate"]]
            menses = [
                (date.fromisoformat(r["endDate"]) - date.fromisoformat(r["startDate"])).days + 1 for r in completed
            ]
            # Cycle n runs from period n to period n + 1; the last one is the hidden truth cycle.
            for number, cycle in enumerate(person["allCycles"], start=1):
                period = menses[number - 1] if number - 1 < len(menses) else ""
                writer.writerow([person["id"], person["scenario"], number, cycle, period])


# --------------------------------------------------------------------------- evaluate


def evaluate(people: Sequence[Mapping[str, Any]], model: Mapping[str, Any]) -> dict:
    """Run the reference predictor on each history and compare with the hidden next start date."""
    from predictor import predict_next_period

    by_scenario: dict[str, dict] = {}
    for person in people:
        stats = by_scenario.setdefault(
            person["scenario"],
            {"people": 0, "estimates": 0, "errors": [], "inRange": 0, "insufficient": defaultdict(int)},
        )
        stats["people"] += 1
        histories = [person["history"]] + ([person["rawHistory"]] if "rawHistory" in person else [])
        for label, history in zip(("history", "rawHistory"), histories):
            result = predict_next_period({"today": person["today"], "history": history}, model)
            key = stats if label == "history" else stats.setdefault("raw", {"insufficient": defaultdict(int), "errors": []})
            if result["kind"] != "estimate":
                key["insufficient"][result["reason"]] += 1
                continue
            error = (date.fromisoformat(result["nextStartDate"]) - date.fromisoformat(person["truth"]["nextStartDate"])).days
            key["errors"].append(error)
            if label == "history":
                stats["estimates"] += 1
                low, high = result["uncertainty"]["earliestStartDate"], result["uncertainty"]["latestStartDate"]
                stats["inRange"] += low <= person["truth"]["nextStartDate"] <= high

    def summary(errors: Sequence[int]) -> dict:
        if not errors:
            return {}
        absolute = np.abs(errors)
        return {
            "meanAbsoluteErrorDays": round(float(absolute.mean()), 3),
            "medianAbsoluteErrorDays": float(np.median(absolute)),
            "withinTwoDays": round(float(np.mean(absolute <= 2)), 3),
            "meanSignedErrorDays": round(float(np.mean(errors)), 3),
        }

    report = {}
    for scenario, stats in by_scenario.items():
        entry = {
            "people": stats["people"],
            "estimates": stats["estimates"],
            "insufficientData": dict(stats["insufficient"]),
            **summary(stats["errors"]),
        }
        if stats["estimates"]:
            entry["truthInsideRange"] = round(stats["inRange"] / stats["estimates"], 3)
        if "raw" in stats:
            entry["beforeCorrection"] = {
                "estimates": len(stats["raw"]["errors"]),
                "insufficientData": dict(stats["raw"]["insufficient"]),
                **summary(stats["raw"]["errors"]),
            }
        report[scenario] = entry
    return report


def print_report(report: Mapping[str, Mapping[str, Any]]) -> None:
    print(f"{'scenario':16} {'people':>6} {'est.':>5} {'MAE':>6} {'<=2d':>6} {'in range':>9}  insufficient")
    for scenario, r in report.items():
        mae = f"{r['meanAbsoluteErrorDays']:.2f}" if "meanAbsoluteErrorDays" in r else "-"
        within = f"{r['withinTwoDays']:.0%}" if "withinTwoDays" in r else "-"
        covered = f"{r['truthInsideRange']:.0%}" if "truthInsideRange" in r else "-"
        print(f"{scenario:16} {r['people']:>6} {r['estimates']:>5} {mae:>6} {within:>6} {covered:>9}  {r['insufficientData'] or ''}")
        if "beforeCorrection" in r:
            b = r["beforeCorrection"]
            raw_mae = f"{b['meanAbsoluteErrorDays']:.2f}" if "meanAbsoluteErrorDays" in b else "-"
            print(f"{'  (before fix)':16} {'':>6} {b['estimates']:>5} {raw_mae:>6} {'':>6} {'':>9}  {b['insufficientData'] or ''}")


# --------------------------------------------------------------------------- command line


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    commands = parser.add_subparsers(dest="command", required=True)
    fit_cmd = commands.add_parser("fit", help="Summarize the Kaggle CSV into the profile file")
    fit_cmd.add_argument("--data", type=Path, help="CSV path (default: first CSV in data/raw/)")
    gen_cmd = commands.add_parser("generate", help="Write the synthetic dataset from the profile")
    gen_cmd.add_argument("--seed", type=int, default=SEED)
    gen_cmd.add_argument("--output", type=Path, default=OUTPUT_DIR)
    eval_cmd = commands.add_parser("evaluate", help="Score predictor.py on the synthetic histories")
    eval_cmd.add_argument("--input", type=Path, default=OUTPUT_DIR / "histories.json")
    eval_cmd.add_argument("--model", type=Path, default=RESEARCH_DIR / "results" / "prediction_model.json")
    for cmd in (fit_cmd, gen_cmd):
        cmd.add_argument("--profile", type=Path, default=PROFILE_PATH)
    args = parser.parse_args(argv)

    if args.command == "fit":
        profile = fit_profile(args.data or find_csv())
        args.profile.parent.mkdir(parents=True, exist_ok=True)
        args.profile.write_text(json.dumps(profile, indent=2) + "\n", encoding="utf-8")
        print(f"Summarized {profile['source']['people']} people. Saved {args.profile}")
    elif args.command == "generate":
        if not args.profile.exists():
            raise SystemExit(f"No profile at {args.profile}. Run: python synthetic_data.py fit")
        people = generate(json.loads(args.profile.read_text(encoding="utf-8")), args.seed)
        write_dataset(people, args.seed, args.output)
        print(f"Wrote {len(people)} synthetic people to {args.output}")
    else:
        people = json.loads(args.input.read_text(encoding="utf-8"))["people"]
        report = evaluate(people, json.loads(args.model.read_text(encoding="utf-8")))
        print_report(report)
        EVALUATION_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(f"Saved {EVALUATION_PATH}")


if __name__ == "__main__":
    main()
