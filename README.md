# Data Cleaning Template

A reusable pandas workflow that turns a messy table into analysis-ready data, checks the result, and leaves a before and after quality report every time it runs.

<sub>Python · pandas · Jupyter · Data Quality</sub>

[Open the browser version](https://juliocezarcarneiro.github.io/data-cleaner/): drop in a CSV or Excel file and get a clean copy and a health check back. The file never leaves your computer.

## How to use it on your own data

```bash
git clone https://github.com/juliocezarcarneiro/data-cleaner.git
cd data-cleaner
pip install -r requirements.txt
python src/cleaning.py
```

1. Put your raw file in `data/raw/`.
2. Edit `CONFIG` at the top of `src/cleaning.py`: file paths, column names, money and number columns, and which columns may be blank.
3. Run it. The clean file goes to `data/processed/` and the report to `reports/data_quality_summary.csv`.

If a check fails, the run stops before saving, and the report shows which check failed. To see each step on screen, open `notebooks/data_cleaning_template.ipynb`, edit its settings cell and run all cells.

## What it does

1. Loads the raw file and keeps it untouched
2. Removes duplicate rows
3. Tidies hidden spaces in the headers and renames columns
4. Removes footnote markers like `[2]` or `†` that hide real numbers
5. Converts money and number columns, and tidies text
6. Leaves real blanks blank and lists unexpected ones in a `needs_review` column, instead of guessing a value
7. Removes rows with impossible values, like negative amounts
8. Adds start and end year columns
9. Runs checks: no duplicates, no negative values, numbers stored as numbers, no unexpected blanks

## Demo result

The demo is a 20 row table of the highest grossing concert tours, copied from Wikipedia, with typical web table problems.

![One run recovered 14 values hidden by footnote markers](images/story/footnotes-before-after.png)

| | Before | After |
|---|---:|---:|
| Values hidden by footnote markers | 14 | 0 |
| Numeric columns | 2 | 9 |
| Blank cells | 25 | 25 |

The 25 blanks are tours that never reached a peak ranking. They are real gaps in the source, so they stay blank.

## Folder structure

```text
data-cleaner/
├── data/
│   ├── raw/          # input, never edited
│   └── processed/    # cleaned output
├── src/
│   └── cleaning.py   # the cleaning steps and settings
├── notebooks/        # the same steps, one at a time
├── reports/          # before and after quality report
├── images/           # chart for this README
├── docs/             # browser version on GitHub Pages
└── index.html        # opens the browser version
```

Demo data source: Wikipedia, "List of highest-grossing concert tours" (CC BY-SA).

## Contact

Julio Carneiro · Data Analyst · Toronto, ON
[LinkedIn](https://www.linkedin.com/in/juliocezarcarneiro/) · [Portfolio](https://github.com/juliocezarcarneiro) · [Email](mailto:juliocezarcarneiro@outlook.com)
