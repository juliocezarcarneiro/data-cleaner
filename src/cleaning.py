"""Reusable cleaning steps for one messy table.

Change the settings in CONFIG (or pass your own dict to run), then run:
    python src/cleaning.py
"""
from pathlib import Path
import re

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]

CONFIG = {
    "input": "data/raw/dirty-data-original.csv",
    "output": "data/processed/cleaned_data.csv",
    "report": "reports/data_quality_summary.csv",
    # original column name: clean name
    "rename": {
        "Rank": "rank",
        "Peak": "peak",
        "All Time Peak": "all_time_peak",
        "Actual gross": "actual_gross",
        "Adjusted gross (in 2022 dollars)": "adjusted_gross_2022",
        "Artist": "artist",
        "Tour title": "tour_title",
        "Year(s)": "years",
        "Shows": "shows",
        "Average gross": "average_gross",
        "Ref.": "ref",
    },
    "drop": ["ref"],
    "money_cols": ["actual_gross", "adjusted_gross_2022", "average_gross"],
    "number_cols": ["rank", "peak", "all_time_peak", "shows"],
    "text_cols": ["artist", "tour_title", "years"],
    # blanks here are expected and kept blank, not filled
    "may_be_blank": ["peak", "all_time_peak"],
    "non_negative": ["actual_gross", "adjusted_gross_2022", "average_gross", "shows"],
    "year_col": "years",
}

FOOTNOTE = re.compile(r"\[[^\]]*\]|[†‡*]")


def load(path):
    return pd.read_csv(ROOT / path)


def hidden_by_footnotes(df, cols):
    """Count values that a plain number conversion would lose to markers like [2]."""
    return int(sum(df[c].astype("string").str.contains(FOOTNOTE, na=False).sum() for c in cols if c in df.columns))


def profile(df, number_like):
    """One column of data quality numbers, used for the before and after report."""
    return {
        "rows": len(df),
        "columns": df.shape[1],
        "blank_cells": int(df.isna().sum().sum()),
        "values_hidden_by_footnotes": hidden_by_footnotes(df, number_like),
        "duplicate_rows": int(df.duplicated().sum()),
        "numeric_columns": int(df.select_dtypes(include="number").shape[1]),
        "text_columns": int(df.select_dtypes(exclude="number").shape[1]),
    }


def remove_duplicates(df):
    return df.drop_duplicates().reset_index(drop=True)


def rename_columns(df, rename, drop=()):
    """Tidy hidden spaces in the headers, then apply the clean names."""
    df = df.rename(columns=lambda c: " ".join(str(c).replace("\xa0", " ").split()))
    df = df.rename(columns=rename)
    return df.drop(columns=[c for c in drop if c in df.columns])


def strip_footnotes(df, cols):
    """Remove markers like [2], [a], † and ‡ that hide real values."""
    df = df.copy()
    for col in cols:
        df[col] = df[col].astype("string").str.replace(FOOTNOTE, "", regex=True).str.strip()
    return df


def to_numbers(df, money_cols, number_cols):
    df = df.copy()
    for col in money_cols:
        df[col] = pd.to_numeric(df[col].str.replace(r"[$,]", "", regex=True), errors="coerce")
    for col in number_cols:
        df[col] = pd.to_numeric(df[col], errors="coerce").astype("Int64")
    return df


def clean_text(df, cols):
    """Trim and collapse spaces. Casing is left as the source has it."""
    df = df.copy()
    for col in cols:
        df[col] = df[col].astype("string").str.replace(r"\s+", " ", regex=True).str.strip()
    return df


def flag_missing(df, may_be_blank):
    """Leave blanks blank and list them in a review column, rather than guess a value."""
    df = df.copy()
    others = [c for c in df.columns if c not in may_be_blank]
    df["needs_review"] = df[others].isna().apply(
        lambda row: ", ".join(row.index[row]), axis=1
    )
    return df


def remove_invalid(df, non_negative):
    mask = pd.Series(True, index=df.index)
    for col in non_negative:
        mask &= ~(df[col] < 0)
    return df[mask].reset_index(drop=True)


def add_years(df, year_col):
    """Split a range like 2023 to 2024 into a start and end year."""
    df = df.copy()
    years = df[year_col].str.findall(r"\d{4}")
    df["start_year"] = years.str[0].astype("Int64")
    df["end_year"] = years.str[-1].astype("Int64")
    return df


def run_checks(df, config):
    """Checks that stop the run when the output is not safe to use."""
    checks = {
        "no_duplicate_rows": not df.duplicated().any(),
        "no_negative_values": not any((df[c] < 0).any() for c in config["non_negative"]),
        "numbers_are_numeric": all(
            pd.api.types.is_numeric_dtype(df[c])
            for c in config["money_cols"] + config["number_cols"]
        ),
        "no_unexpected_blanks": not (df["needs_review"] != "").any(),
    }
    return checks


def run(config=CONFIG):
    raw = load(config["input"])
    df = remove_duplicates(raw)
    df = rename_columns(df, config["rename"], config["drop"])
    df = strip_footnotes(df, config["money_cols"] + config["number_cols"] + config["text_cols"])
    df = to_numbers(df, config["money_cols"], config["number_cols"])
    df = clean_text(df, config["text_cols"])
    df = flag_missing(df, config["may_be_blank"])
    df = remove_invalid(df, config["non_negative"])
    df = add_years(df, config["year_col"])

    checks = run_checks(df, config)
    raw_named = rename_columns(raw, config["rename"])
    number_like = config["money_cols"] + config["number_cols"]
    report = pd.DataFrame({"before": profile(raw_named, number_like), "after": profile(df, number_like)})
    for name, passed in checks.items():
        report.loc[f"check_{name}"] = ["", "pass" if passed else "fail"]

    (ROOT / config["report"]).parent.mkdir(parents=True, exist_ok=True)
    report.to_csv(ROOT / config["report"])

    failed = [name for name, passed in checks.items() if not passed]
    if failed:
        raise ValueError(f"Checks failed: {', '.join(failed)}. See {config['report']}.")

    (ROOT / config["output"]).parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(ROOT / config["output"], index=False)
    return df, report


if __name__ == "__main__":
    cleaned, quality = run()
    print(quality.to_string())
    print(f"\nSaved {len(cleaned)} rows to {CONFIG['output']}")
