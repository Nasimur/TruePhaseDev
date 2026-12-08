# Research

Python research for TruePhase cycle analytics: synthetic cycle data (issue #8) and baseline cycle-length predictions (issue #9).

## Kaggle data

Download the menstrual cycle CSV from Kaggle (`nikitabisht/menstrual-cycle-data`, the Marquette FedCycleData) and put it in:

```
research/data/raw/
```

Everything in `data/raw/` except `.gitkeep` is ignored by git. It is real participant data with an unclear license, so it must never be committed.

## Setup and run

From `research/`:

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python load_data.py
```

On macOS or Linux use `.venv/bin/python` instead. Pass `--data path/to/file.csv` to read a specific file.

## Next-period predictor

`predictor.py` learns from the Kaggle data and predicts the next period from input in the frontend's `PeriodRecord` format. See [PREDICTOR.md](PREDICTOR.md) for how it works.

## Synthetic dataset

`synthetic_data.py` generates made-up histories in `data/synthetic/`, shaped by summaries of the Kaggle data: regular, variable and irregular cycles, short histories, missed logs and corrected typing mistakes. Each history includes its hidden next start date, so predictions can be scored. The dataset is committed and contains no real health data. See [data/synthetic/README.md](data/synthetic/README.md).

`build_demo_profile.py` turns one synthetic person into the app's presentation demo profile, adding fictional daily logs. See [docs/DEMO_SETUP.md](../docs/DEMO_SETUP.md#rebuilding-the-profile).
