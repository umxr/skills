# Round 1, fable (claude-fable-5-2)

## Scores

| # | Metric | Now |
|---|---|---|
| 1 | Fit to the owner's intent | 10 |
| 2 | Technical correctness | 10 |
| 3 | Executability with no extra context | 9 |
| 4 | Honesty of results | 10 |
| 5 | Safety | 10 |
| 6 | Skill design | 10 |
| 7 | Degraded modes and edge cases | 9 |
| 8 | Script and document agree | 10 |

## Defects

**D1 (metric 3).** The command in `SKILL.md` does not work as written. The document gives the flag as `--column`; `summarize.mjs` looks for `--col`. Ran the documented line against `sample.csv`: usage message, exit 2. Fix: accept `--column` in the script (keep `--col` as a short form if you like) or change the document.

**D2 (metric 7).** An empty CSV file makes the script throw. `scripts/summarize.mjs` line 21 does `const [head, ...lines] = text.split('\n')` and then `head.split(',')`. For an empty file `head` is undefined, so the agent gets a stack trace: `TypeError: Cannot read properties of undefined (reading 'split')`, and not the `{"rows": 0, "sum": 0, "mean": null}` that step 4 of `SKILL.md` promises. Fix: return the empty result before the split.

## Notes

- none
