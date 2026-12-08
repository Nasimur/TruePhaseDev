"""Build the app's presentation demo profile from one synthetic person.

    python build_demo_profile.py                      # default person, writes the app's demo file
    python build_demo_profile.py --person syn-regular-015

Periods come unchanged from data/synthetic/histories.json (Kaggle-shaped, entirely made up).
That dataset has no daily logs, so this script adds fictional ones around each period:
period days, a few days before most periods (for the Insights PMS pattern) and some ordinary
days. The output is deterministic for a given person and --seed.

Pick a person whose next estimated period falls after the presentation date; otherwise the
app shows the estimate as overdue and the Insights windows are unavailable.
"""

from __future__ import annotations

import argparse
import json
import random
from datetime import date, timedelta
from pathlib import Path

RESEARCH_DIR = Path(__file__).resolve().parent
HISTORIES = RESEARCH_DIR / "data" / "synthetic" / "histories.json"
OUTPUT = RESEARCH_DIR.parent / "frontend" / "src" / "demo" / "demoData.json"

DEFAULT_PERSON = "syn-regular-050"
DEFAULT_LAST_LOG = "2026-12-06"
PMS_DAYS = 5

PERIOD_DAYS = [
    # (day offset from period start, pain range, energy, flow, notes)
    (0, (5, 7), "low", "heavy", ["First day cramps; resting and staying hydrated.", "Heavy cramps this morning; used a heat pad."]),
    (1, (3, 5), "medium", "medium", ["Symptoms are easing today.", "Cramps lighter than yesterday."]),
    (3, (0, 2), "high", "light", ["Feeling more comfortable and energetic.", "Nearly back to normal."]),
]
PERIOD_MOODS = [["anxious"], ["irritable"], ["calm"], ["sad"], ["neutral"], ["happy", "calm"]]

PRE_PERIOD_NOTES = [
    "Bloated and a bit short-tempered.",
    "Lower back ache; tired by mid-afternoon.",
    "Craving salty snacks.",
    "Tender breasts and low mood.",
    "Headache and trouble sleeping.",
    "Bloating and mild cramps starting.",
    "Feeling a bit flat.",
    "Restless sleep.",
]
PRE_PERIOD_MOODS = [["irritable"], ["anxious"], ["sad"], ["irritable", "sad"], ["anxious", "irritable"], ["calm"], ["neutral"]]

ORDINARY_NOTES = [
    ("Great run this morning.", ["happy"]),
    ("Relaxed weekend.", ["calm"]),
    ("Productive day, felt good.", ["happy", "calm"]),
    ("Slept well, lots of energy.", ["happy"]),
    ("Quiet day at home.", ["neutral"]),
    ("Stressful day at work.", ["anxious"]),
    ("Long week; a bit worn out.", ["sad"]),
]


def day(value: str) -> date:
    return date.fromisoformat(value)


def build(person_id: str, seed: int, last_log: date) -> dict:
    data = json.loads(HISTORIES.read_text(encoding="utf-8"))
    person = next((p for p in data["people"] if p["id"] == person_id), None)
    if person is None:
        raise SystemExit(f"No person {person_id!r} in {HISTORIES}")
    history = person["history"]
    if any(p["endDate"] is None for p in history):
        raise SystemExit("Pick a person whose latest period has ended (no ongoing period).")

    rng = random.Random(f"{person_id}:{seed}")
    periods = [
        {"id": f"truephase-demo-period-{i:02d}", "startDate": p["startDate"], "endDate": p["endDate"]}
        for i, p in enumerate(history, start=1)
    ]
    period_days = {
        day(p["startDate"]) + timedelta(n)
        for p in periods
        for n in range((day(p["endDate"]) - day(p["startDate"])).days + 1)
    }

    logs: dict[date, dict] = {}

    def add(when: date, pain: int, moods: list[str], energy: str, flow: str, notes: str) -> None:
        if when <= last_log and when not in logs:
            logs[when] = {
                "date": when.isoformat(),
                "painLevel": pain,
                "moods": moods,
                "energy": energy,
                "flow": flow,
                "notes": notes,
            }

    for index, period in enumerate(periods):
        start, end = day(period["startDate"]), day(period["endDate"])
        for offset, (low, high), energy, flow, notes in PERIOD_DAYS:
            when = start + timedelta(offset)
            if when <= end:
                add(when, rng.randint(low, high), rng.choice(PERIOD_MOODS), energy, flow, rng.choice(notes))

        # Two logs in the days before most periods, so Insights can show a PMS pattern.
        if index > 0 and rng.random() < 0.85:
            candidates = [start - timedelta(n) for n in range(1, PMS_DAYS + 1)]
            for when in sorted(rng.sample([d for d in candidates if d not in period_days], 2)):
                add(
                    when,
                    rng.randint(2, 4),
                    rng.choice(PRE_PERIOD_MOODS),
                    rng.choice(["low", "low", "medium"]),
                    "none",
                    rng.choice(PRE_PERIOD_NOTES),
                )

        # An ordinary mid-cycle day every other cycle.
        if index % 2 == 0:
            when = end + timedelta(rng.randint(6, 12))
            if when not in period_days:
                notes, moods = rng.choice(ORDINARY_NOTES)
                add(when, rng.randint(0, 2), moods, rng.choice(["high", "medium", "medium", "low"]), "none", notes)

    # A few ordinary days after the latest period, so the calendar has recent entries.
    latest_end = day(periods[-1]["endDate"])
    for offset in (2, 5):
        notes, moods = rng.choice(ORDINARY_NOTES)
        add(latest_end + timedelta(offset), rng.randint(0, 2), moods, rng.choice(["high", "medium"]), "none", notes)

    return {
        "datasetId": f"truephase-presentation-demo-{person_id}",
        "label": "Sample Profile — Synthetic Demo",
        "disclaimer": "Fictional data for presentation and testing only; not a real person or medical record.",
        "source": {
            "periods": f"research/data/synthetic/histories.json, person {person_id} ({person['scenario']})",
            "dailyLogs": f"fictional, generated by research/build_demo_profile.py (seed {seed})",
            "snapshotDate": person["today"],
            "hiddenNextStartDate": person["truth"]["nextStartDate"],
        },
        "periods": periods,
        "dailyLogs": [logs[d] for d in sorted(logs)],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--person", default=DEFAULT_PERSON)
    parser.add_argument("--seed", type=int, default=8)
    parser.add_argument("--last-log", default=DEFAULT_LAST_LOG, help="no daily logs after this date (YYYY-MM-DD)")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()

    profile = build(args.person, args.seed, day(args.last_log))
    args.output.write_text(json.dumps(profile, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {len(profile['periods'])} periods and {len(profile['dailyLogs'])} daily logs to {args.output}")


if __name__ == "__main__":
    main()
