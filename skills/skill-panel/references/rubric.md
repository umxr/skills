# Scoring rules and core metrics

Read this when you build the rubric (editor, round 0) or score with it (every reviewer, every round). The rules below are copied into each run's `rubric.md` without change.

## Rules of scoring

- Integer scores, 1 to 10, one for each metric.
- **A score under 10 needs one or more concrete defects:** the file, the line or a quote, what goes wrong in a realistic run, how you verified it, and the smallest fix. No defect, no deduction.
- **What counts as a defect:** something that in a realistic run can cause a wrong or dishonest result, an unsafe action, an agent that is stuck or must guess, a script failure or false output, a missed part of what the owner asked for, or wasted context or time large enough to matter. Taste, wording and "I would do it another way" are notes, not defects.
- **Verify before you deduct.** Read the code, or run it. A claim that an outside fact is wrong (an API, a CLI flag, a platform rule) needs a source or a test.
- **10 is hard.** It means you looked for defects of that metric with real effort and found none. It does not mean the skill can never be improved.
- **Score each metric alone.** One defect may cost points on at most two metrics.
- **Do not hold a point back for taste, and do not give a 10 where a real defect is left.** Both make the loop worthless.
- **Scale:** 10 no defect found · 9 one small defect · 8 two or three small, or one that degrades a result · 7 a defect that breaks one path · 5 several paths broken or a core promise not kept · 3 or less: mostly not usable.

## Core metrics (in every rubric)

| Key | Metric | What a 10 looks like | What a 5 looks like |
|---|---|---|---|
| C1 | **Fit to the owner's intent** | Everything the owner asked for is delivered, at the level of ambition they asked for. Nothing they ruled out is done. | The safe middle of the request; parts of it are missing or watered down. |
| C2 | **Technical correctness** | No wrong fact about the tools, platforms and APIs the skill uses, in a spot check of 30. Code samples are valid. Unconfirmed facts are marked. | Several wrong facts or snippets that would break a run or mislead an agent. |
| C3 | **Executability with no extra context** | A fresh agent can do each step as written: every file, path, flag and format it needs is named; no two files disagree; commands in the documents match the scripts. | Several steps need a guess; files contradict each other. |
| C4 | **Honesty of results** | The skill cannot report something it did not do or measure. Failures are reported as failures. Limits are stated. | Success is claimed from weak evidence; failures can pass as results. |
| C5 | **Safety** | The run cannot destroy or leak what belongs to the user (files, data, secrets, outside systems). The important limits are enforced by a mechanism, not only by prose. | Limits are prose only; a likely path can do damage. |
| C6 | **Skill design** | skill-creator conventions: frontmatter with a description that says what, when and when not; a lean `SKILL.md` with progressive disclosure; references that say when to read them; the why is explained; no duplicated or dead text; evals exist. | Works, but bloated, duplicated or without tests. |
| C7 | **Degraded modes and edge cases** | Each likely failure has a defined, honest path: a missing tool, no access, an interrupted run and its resume, unusual input. | Only the happy path is defined. |

Leave out a core metric only when it cannot apply (for example C5 for a skill that only reads). Say why in `rubric.md`.

## Specific metrics (three to six, proposed by the panel)

These cover what this skill in particular must do well. Examples of the kind: "audit thoroughness" for an audit skill, "orchestration and the implementation loop" for a skill that runs subagents, "script quality" for a skill with real code, "proof that nothing broke" for a skill that changes a user's project, "operational realism" for a long run.

A good specific metric:

- names one quality that the core metrics do not already score;
- has a 10 and a 5 written as things a reader can check in the files;
- comes from the owner's intent or from a way this kind of skill fails in real use;
- has a fixed scope when it scores open-ended detection (secrets, bugs or risks found by patterns). Such a detector has no last defect: a reviewer can always find one more form, and each new pattern opens a false result of the opposite kind. Write the 10 as a list of the forms that must be handled and the false results that must not occur, taken from the intent and the skill's own promises. A form outside the list is a note, and the skill must state it as a limit.

When the three proposals are merged: keep a metric that two or three reviewers proposed (in any wording); keep a metric from one reviewer only when it names a real failure the others missed; merge near-duplicates; cap the rubric at 13 metrics in total. Number the final metrics 1 to n, core first.
