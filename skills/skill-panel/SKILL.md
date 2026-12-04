---
name: skill-panel
description: Refine a Claude skill with a panel of three different AI models (Claude Opus, Claude Fable and Google Gemini). The panel builds a scoring rubric for that skill, freezes it, then reviews the skill in rounds; an editor agent verifies and fixes each defect between rounds, until every model gives 10 out of 10 on every metric in one round. Use when asked to harden, stress-test, score or "panel review" a skill folder (SKILL.md with its agents, references, scripts and evals). Not for other kinds of work (application code, documents, plans), not for writing a new skill from nothing (use skill-creator first), and not a replacement for running the skill's evals.
argument-hint: "<path to the skill folder> [max-rounds <n>]"
disable-model-invocation: true
---

# Skill panel (three models, one frozen rubric, rounds until all give 10)

Make one skill as good as three different models can make it. One model reviewing its own kind of work has blind spots. Three models from two vendors find different defects, and a defect that all three find is almost always real. The deliverable is **the improved skill** on a work branch, with a score history that shows how it got there.

**Arguments:** `$ARGUMENTS` = the skill folder, and optionally `max-rounds <n>` (default 8).

## What makes this work (read once)

Four rules carry the method. Each exists because the loop fails without it.

1. **The rubric is frozen before the first scored round.** If the scale can move, a rising score means nothing.
2. **No defect, no deduction.** A score under 10 needs a concrete, verified defect (file, quote, what goes wrong in a realistic run, smallest fix). Taste goes in notes. This is what makes 10 reachable and honest at the same time.
3. **The files do not change while a reviewer reads them.** Fixes happen between rounds, never during one. The final round is a confirmation round: all three models score the same frozen files.
4. **The editor verifies before it fixes.** Reviewers are sometimes wrong. A defect that cannot be reproduced is disputed with evidence, not "fixed".

The panel reads the skill and can run its scripts. It does not run the skill end to end. So a 10 from the panel means "three models found no defect by reading and testing parts". It does not mean the skill was proven in real use; evals and real runs do that (`skill-creator`).

## Who does what

```
Main conversation (you)   preflight, the rubric gate, start each round, run the tally, final report
├─ Reviewers ×3           Opus, Fable, Gemini. Read-only. One review file and one score file each
└─ Editor ×1 per round    merges the rubric (round 0); verifies and fixes defects (rounds 1+); commits
```

The editor is a general-purpose agent on your own model (no `model` override), in the foreground.

You stay light on purpose: you read tallies and short summaries, not the reviews and not the skill. The state is on disk, so a run can stop and resume.

## Paths

- `SKILL_DIR`: this skill's base directory (absolute).
- `TARGET`: the skill folder under review (absolute). It must hold a `SKILL.md`.
- `REPO`: the git root that holds `TARGET`.
- `RUN_DIR`: `REPO/.skill-panel/<target folder name>/`. All state goes here. It is never committed.

## Step 0: Resume

Look at `RUN_DIR` with `ls` only. A run can resume in a session that has lost a route of `panel.json` (most often Gemini). Do the steps that need no reviewer (the tally, the editor), then stop before the next round and tell the user which model is missing. Do not start a round with two reviewers.

| What exists | Go to |
|---|---|
| nothing, or no `preflight.md` | Step 1 |
| `preflight.md`, no `rubric.json` | Step 2 |
| `rubric.json`, no `report.md` | Step 3. `node SKILL_DIR/scripts/tally.mjs RUN_DIR --next` prints the round and the action to continue with (start the reviewers, run the tally, start the editor, or write the report) |
| `report.md` | Step 4 (present it; ask if the user wants more rounds) |

## Step 1: Preflight (the only step that needs the user, with the rubric gate)

1. **Target.** `TARGET/SKILL.md` exists. If the folder has no `SKILL.md`, stop: this skill refines skills only.
2. **Git.** `TARGET` is in a git repo. `git status --porcelain` (ignore `.skill-panel/`): if there are uncommitted changes, stop and ask. Do not stash or commit them yourself. Git does not show empty folders, so also run `find TARGET -type d -empty`: tell the user about each one and leave it (an old `evals/` folder in the target can stop the repo's eval runner). Add `.skill-panel/` to `.git/info/exclude` if it is not there. Do not make a branch yet: if the preflight stops, the repo must be as the user left it.
3. **The panel.** Read `SKILL_DIR/references/panel.md` and run its check. All three models are required: Opus, Fable and Gemini. If one cannot be reached, stop and tell the user which one and what would make it available. Do not replace a model with another one, and do not run with two.
4. **The owner's intent.** Reviewers score against what the owner wanted, so they need it in the owner's words. Take it from the user's message if it is there. Else draft three to six lines from the target's description and README row, show them, and ask the user to confirm or correct (go on with items 5 and 3 while you wait; an async panel check and this question can share one turn). Mark each line that is your interpretation and not the owner's words. Write the result to `RUN_DIR/intent.md`. Include what the skill must never do, if the owner said so.
5. **Checks.** Find how the target can be tested without a full run: a self-test script, unit tests, `--help` of its scripts, a lint. Record the commands. When the target has none, the checks are this fixed set, so that each round runs the same ones: a syntax check of each script (`bash -n`, `node --check`, `PYTHONPYCACHEPREFIX=RUN_DIR/scratch/pycache python3 -m py_compile`; without the prefix Python writes `__pycache__` into the target), the self-test of each script that has one, and a search that each path the target's files name exists. Write `none` only for a target with no scripts and no paths. Record also the commands that no agent may run (a billed eval runner, a deploy, a command that writes into `TARGET`) and where the eval cases are when they are outside `TARGET`. If the target needs outside resources to be tested in part (a public test URL, a sample project), ask the user for one and record it with the limits ("read-only", "at most N runs"). None is a valid answer.
6. **Cost.** Tell the user in two lines: each round is three full reviews plus one editing pass; a skill with scripts and many references usually needs 4 to 8 rounds; the run can take hours. Ask to go on, unless the user's message already said to.
7. **Work branch.** Make the branch `panel/<target name>` from the current commit (or check it out if it exists). The editor commits there, one commit for each round. Nothing is pushed.

Write `RUN_DIR/preflight.md`:

```
Target: <TARGET>            Branch: panel/<name>     Start commit: <sha>
Max rounds: <n>
Panel: opus=<how reached, model id> · fable=<…> · gemini=<…>     (detail in panel.json)
Checks: <commands, one per line, or none>
Do not run: <commands that no reviewer or editor may run, with the reason, or none>
Eval cases: <path, when they are outside the target; they are read-only for reviewers>
Test resources: <what reviewers may use, with limits, or none>
House style: <path of a sibling skill that shows the repo's conventions, or none>
Date: <YYYY-MM-DD>
```

## Step 2: Round 0, the rubric

The rubric has two parts: the core metrics that hold for every skill, and metrics for what this skill in particular must do well. The panel proposes the second part, so the scale fits the skill and no single model owns it.

1. Start the three reviewers together (one message), each with the prompt of Step 3 and `ROUND: 0`. In round 0 a reviewer proposes metrics and gives a first critique (`agents/reviewer.md`, "Round 0").
2. When all three have returned, spawn the editor:

   > You are the editor of a skill review panel. Read `<SKILL_DIR>/agents/editor.md`, section "Round 0", and follow it.
   > SKILL_DIR: `<SKILL_DIR>` · TARGET: `<TARGET>` · RUN_DIR: `<RUN_DIR>` · ROUND: 0
   > Return only: the metric names of the merged rubric, one line each; each proposed metric that you left out, with where its content went; the count of first-critique defects you fixed, disputed and did not fix; the items for the owner.

3. **Gate.** Show the user the metric names (core and specific) and the path of `RUN_DIR/rubric.md`. Ask: approve, or change. Apply changes by sending them to the editor. A specific metric that scores open-ended detection (secrets, bugs or risks found by patterns) must have its scope as a fixed list in its 10 (`references/rubric.md`); if it has none, send it back. The intent is frozen with the rubric: if the user corrects the intent here, write it to `intent.md` and add one line to `RUN_DIR/round1/brief.md` that names the changed line. Show also the editor's items for the owner (see Step 3.6). After the approval the rubric is frozen: no agent edits `rubric.md` or `rubric.json` again, and you refuse requests to change it mid-run (a new run can have a new rubric).

## Step 3: A scored round (repeat)

`N` starts at 1.

1. **Freeze.** From here until all three reviews are in, nothing writes to `TARGET`. Record `git rev-parse HEAD` as the round's commit in `RUN_DIR/round<N>/commit`.
2. **Start the three reviewers together**, each by its route from `panel.json`, with this prompt (fill in the values):

   > You are the `<MODEL>` reviewer in a three-model review panel for a Claude skill. Read `<SKILL_DIR>/agents/reviewer.md` and follow it exactly.
   > SKILL_DIR: `<SKILL_DIR>` · TARGET: `<TARGET>` · RUN_DIR: `<RUN_DIR>` · ROUND: `<N>` · MODEL: `<opus|fable|gemini>`
   > Do not edit any file of the target or the repo. Do not start subagents. Write only your review file, your score file, and files in your scratch folder. Reply with only what `reviewer.md` asks for in your round.

3. **Wait for all three.** The routes differ: a reviewer in the foreground returns in the same call, and a reviewer on an async route (most often Gemini) reports later and wakes the conversation. So a round usually takes two turns. When the foreground reviewers are back and one is still at work, give the user one short status and end your turn; continue with the tally when the last one reports. You may show the scores of the reviewers that are done, marked as not final; the tally is the official table. Do not poll, and do not start the editor early. A reviewer that fails or returns nothing: start it one more time. If it fails again, or it stopped on a usage limit that has not reset, stop the run and tell the user (the panel needs three); the run resumes by Step 0 when the model is there again.
4. **Tally:** `node <SKILL_DIR>/scripts/tally.mjs <RUN_DIR> <N>`. It checks each score file against the rubric and the scoring rules, and prints the table.
   - `invalid`: a review broke a rule (a score under 10 with no defect, a defect counted on three metrics, a missing metric). Start that reviewer again one time with the tally's message added to its prompt.
   - `all_ten: true`: go to Step 4.
   - `stalled: true`: stop rule, see item 5. It comes before `falling` when the two are true.
   - `falling: true` (and not `stalled`): the total went down two rounds in a row. Fixes are adding more defects than they close, most often because one fix added a new mechanism. Show the table, name the metric that keeps coming back, and ask the user: go on, or stop here.
   - Else show the user the table in one short message, and go on.
5. **Stop rules.** Stop and go to Step 4 when the first of these is true: every model gave 10 on every metric in this round; round `N` equals max rounds; the tally says `stalled` (three rounds in a row with no gain in the total and the same metrics under 10); the tally says `falling` and the user chose to stop. On `stalled`, the remaining defects are usually a design choice that reviewers disagree with, or a metric that scores open-ended detection, where each fix opens the next defect: say which, write the report, and let the user decide there about more rounds. The editor does not run after the round that stops the run: the head stays the commit that this round scored, and its defects are the `Still open` list of the report.
6. **Edit.** Spawn the editor:

   > You are the editor of a skill review panel. Read `<SKILL_DIR>/agents/editor.md`, section "A scored round", and follow it.
   > SKILL_DIR: `<SKILL_DIR>` · TARGET: `<TARGET>` · RUN_DIR: `<RUN_DIR>` · ROUND: `<N>`
   > Return only: defects fixed, defects disputed, defects not fixed, items for the owner, notes fixed, limits that the fixes open, the result of the checks of the preflight, your own tests (how many fixes you ran, how many you only traced), the size of the target before and after, and the commit id.

   If the checks failed and the editor could not repair them, stop and tell the user. **Items for the owner** (a defect whose fix is outside the editor's limits, or needs a new file in the target): show them to the user with the round's table, and do not wait. Write each answer to `RUN_DIR/owner.md` (date, the item, the decision); the next editor reads it. Until the answer is there, the item costs no points (`agents/reviewer.md`). Then `N = N + 1` and start the next round.

A round where one model gives all 10 is not the end: the other two must agree in the **same** round, on the same commit. A model that gave 120 in an earlier round can find a new defect later, because fixes add new text. That is normal.

## Step 4: Report

Run `node <SKILL_DIR>/scripts/tally.mjs <RUN_DIR> --history` and write `RUN_DIR/report.md`, then give it to the user in short form:

1. **Result:** which stop rule ended the run. The score table by round and model. When the run did not reach all 10: the head commit with its total, and the round the history marks `best` with its commit when that is a different one. Recommend one of the two, with the defects that each still has.
2. **What changed:** the largest defects, by theme, in a few lines (from the `changes.md` files). The commit range on `panel/<name>`.
3. **Disputed:** defects the editor rejected, each with its evidence (from the `changes.md` files), and whether each reviewer accepted that in the next round (the `dispute:` lines of that round's tally; you do not need to read the reviews).
4. **Still open** (when the run did not reach all 10): each defect that is left, with the reviewer's proof, and each item for the owner that has no answer.
5. **What this does not prove:** the panel did not run the skill end to end. Name the paths that no check covered, the limits that the fixes opened (the `Limits opened` sections), the eval cases that the editor added or changed and nobody ran (the `Not run` sections of the `changes.md` files), and how much the target grew. Recommend the skill's evals (`skill-creator`) and one real run.
6. **Next:** the branch is local. The user merges or opens a pull request. `.skill-panel/` can be deleted.

Report the numbers as they are. If files changed after the last scores (they must not, see rule 3), say so.

## Files in this skill

- `agents/reviewer.md`: the brief for each of the three reviewers (round 0 and scored rounds), with the output formats.
- `agents/editor.md`: the brief for the editor (merge the rubric; verify, fix or dispute; run the checks; commit).
- `references/rubric.md`: the scoring rules and the core metrics. The source for every rubric.
- `references/panel.md`: how to reach each model, and the check that proves all three are there.
- `scripts/tally.mjs`: validates the score files, prints the round table and the history (with the `best` round), decides `all_ten`, `stalled` and `falling`, and lists who accepted each dispute.
