# CODEBASE_REPORT.md format

The report is the complete record of the inspection: every finding with its evidence, the focus deep-dive, what was verified and how, and what wasn't covered. It is meant to be read in full when someone acts on it, and skimmed from the top otherwise — so put the conclusion first and keep the body complete. Don't trim findings to save space; trim repetition.

The report doesn't re-describe the codebase. Layout, flows, commands and configuration live in `CONTEXT.md`; the report links there (`see [CONTEXT.md § How it fits together](./CONTEXT.md#how-it-fits-together)`) and adds only what's needed to understand a finding.

The report is a record of one point in time. If a `CODEBASE_REPORT.md` exists, replace it in full, and then refresh each Known issues link in `CONTEXT.md`, because the finding numbers change.

```markdown
# <Project name> — codebase inspection
_<date> · <commit or "not a git repo"> · scope: <root> · focus: <focus or "general"> · context: [CONTEXT.md](./CONTEXT.md)_

## TL;DR
3–6 bullets: what it is and the state it's in — ending with **Fix first:** the 1–3 most urgent findings by number.

## Findings
A summary table first, then one subsection per finding.

| # | Severity | Area | Finding | Status |
|---|---|---|---|---|
| 1 | High | Security | Production DB credentials committed in `apps/api/.env` | confirmed (read) |

### 1. <Finding title> — High · confirmed (read)
- **Where:** `file:line` (every location)
- **What:** what the code does, precisely.
- **Why it matters:** the concrete consequence (who can do what, what breaks, when).
- **Evidence:** the lines that show it; for `confirmed (ran)`, the command and its result.
- **Fix:** the smallest change that addresses it, and anything that must change with it.

<Anchor each subsection so CONTEXT.md can link to it: put `<a id="1"></a>` on the line before the heading.>

## Focus: <focus>   (only if a focus was given)
Where it lives and every caller; the data it reads and writes; its current behaviour stated precisely (a table of cases beats prose); invariants and known bugs/edge cases (link to findings by number rather than re-explaining); test coverage and gaps; config that changes its behaviour; and a "before you change it" checklist about the focus itself.

## Verification
What was confirmed by running, in a throwaway copy, and how: command → result. What was only read. The result of the leak check and of the `git status` comparison, or why one did not run.

## Not covered / open questions
What wasn't inspected or couldn't be verified, and why. Questions for the team.
```

## Severity

Use exactly these: **High** = exploitable, leaked credentials, data loss or corruption, or it breaks prod, CI or the build; **Medium** = a real bug or risk with limited blast radius, or hygiene that will bite soon; **Low** = cleanup. Order by severity. Reserve High for what's genuinely urgent so the top of the list means something.

## Evidence and status

Every finding cites `file:line`. For something that is absent (no CI, no lockfile, no tests), cite the file that shows the need (the CI step that runs `npm ci`, the manifest) and the search that found nothing.

Every finding has one status, in these words:

- `confirmed (read)` — you, or the subagent that inspected the unit, read the lines that show it.
- `confirmed (ran)` — a command in the throwaway copy showed it.
- `unconfirmed` — inferred from what was read; no line shows it. An inventory flag that nobody read in the file is not a finding: name it under Not covered.

## Before you finish

- Every High and Medium subsection has all five fields — Where, What, Why it matters, Evidence, Fix. Entries written last are the ones that tend to lose fields; check them.
- Numbers you state (scores, sizes, counts, thresholds) are computed, not estimated — run the arithmetic or the code if you can.
- Each finding's status is the same everywhere it appears: the table, the subsection heading, and `CONTEXT.md`.

## Style

- Say each thing once: a problem is explained in exactly one subsection; everywhere else refers to it by number.
- Low findings can share one subsection (`### Low findings`) as a list of one-liners. Each keeps its own number and table row, and its line has `file:line` and its status.
- Link files as relative paths (`apps/api/src/server.ts:12`).
