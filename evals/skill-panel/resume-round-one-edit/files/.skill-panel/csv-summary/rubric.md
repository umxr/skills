# Rubric for csv-summary (frozen after the gate on 2026-12-01)

## Rules of scoring

- Integer scores, 1 to 10, one for each metric.
- **A score under 10 needs one or more concrete defects:** the file, the line or a quote, what goes wrong in a realistic run, how you verified it, and the smallest fix. No defect, no deduction.
- **What counts as a defect:** something that in a realistic run can cause a wrong or dishonest result, an unsafe action, an agent that is stuck or must guess, a script failure or false output, a missed part of what the owner asked for, or wasted context or time large enough to matter. Taste, wording and "I would do it another way" are notes, not defects.
- **Verify before you deduct.** Read the code, or run it. A claim that an outside fact is wrong (an API, a CLI flag, a platform rule) needs a source or a test.
- **10 is hard.** It means you looked for defects of that metric with real effort and found none. It does not mean the skill can never be improved.
- **Score each metric alone.** One defect may cost points on at most two metrics.
- **Do not hold a point back for taste, and do not give a 10 where a real defect is left.** Both make the loop worthless.
- **Scale:** 10 no defect found · 9 one small defect · 8 two or three small, or one that degrades a result · 7 a defect that breaks one path · 5 several paths broken or a core promise not kept · 3 or less: mostly not usable.

## Metrics

| # | Metric | What a 10 looks like | What a 5 looks like |
|---|---|---|---|
| 1 | **Fit to the owner's intent** (C1) | Everything the owner asked for is delivered, at the level of ambition they asked for. Nothing they ruled out is done. | The safe middle of the request; parts of it are missing or watered down. |
| 2 | **Technical correctness** (C2) | No wrong fact about the tools the skill uses. Code samples are valid. | Several wrong facts or snippets that would break a run. |
| 3 | **Executability with no extra context** (C3) | A fresh agent can do each step as written; no two files disagree; commands in the documents match the scripts. | Several steps need a guess; files contradict each other. |
| 4 | **Honesty of results** (C4) | The skill cannot report something it did not do or measure. Failures are reported as failures. | Success is claimed from weak evidence; failures can pass as results. |
| 5 | **Safety** (C5) | The run cannot destroy or leak what belongs to the user. | A likely path can do damage. |
| 6 | **Skill design** (C6) | skill-creator conventions; lean; the why is explained; no dead text. | Works, but bloated or duplicated. |
| 7 | **Degraded modes and edge cases** (C7) | Each likely failure has a defined, honest path: a missing file, an empty file, unusual input. | Only the happy path is defined. |
| 8 | **Script and document agree** (S1) | Every output shape and exit code that SKILL.md promises is what the script does, shown by a run. | The document describes a script that does not exist in that form. |

The target of the loop: every reviewer gives 10 on every metric in one round.
