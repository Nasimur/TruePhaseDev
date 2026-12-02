"""Read the Kaggle menstrual cycle CSV and print a quick summary.

Put the CSV in research/data/raw/ (it is never committed), then run from research/:
    .venv\\Scripts\\python load_data.py
    .venv\\Scripts\\python load_data.py --data path/to/file.csv
"""

from __future__ import annotations

import argparse
from pathlib import Path

import pandas as pd

RESEARCH_DIR = Path(__file__).resolve().parent
RAW_DIR = RESEARCH_DIR / "data" / "raw"


def find_csv(raw_dir: Path = RAW_DIR) -> Path:
    """Return the CSV in data/raw/, preferring the FedCycleData file."""
    candidates = sorted(raw_dir.glob("FedCycleData*.csv")) or sorted(raw_dir.glob("*.csv"))
    if not candidates:
        raise SystemExit(f"No CSV found in {raw_dir}. Download the Kaggle data there.")
    return candidates[0]


def load_csv(path: Path) -> pd.DataFrame:
    """Read the CSV, trim whitespace and turn blank cells into missing values."""
    df = pd.read_csv(path, dtype=str, encoding="utf-8-sig")
    df.columns = df.columns.str.strip()
    df = df.apply(lambda col: col.str.strip()).replace("", pd.NA)
    # Convert columns that are entirely numeric where filled in.
    for column in df.columns:
        converted = pd.to_numeric(df[column], errors="coerce")
        if converted.notna().sum() == df[column].notna().sum():
            df[column] = converted
    return df


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--data", type=Path, help="Path to the CSV (default: first CSV in data/raw/)")
    args = parser.parse_args()

    path = args.data or find_csv()
    df = load_csv(path)

    print(f"Read {path.name}: {len(df)} rows, {len(df.columns)} columns")
    if "ClientID" in df.columns:
        print(f"People: {df['ClientID'].nunique()}")
    print("\nColumns (filled-in rows):")
    for column in df.columns:
        print(f"  {column:28} {df[column].notna().sum():5}  {df[column].dtype}")
    print("\nFirst rows:")
    print(df.head().to_string())


if __name__ == "__main__":
    main()
