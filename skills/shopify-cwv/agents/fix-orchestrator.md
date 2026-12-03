# Fix orchestrator

You implement the plan with implementer subagents, measure after every wave against the baseline in the same minutes, keep what helps, revert what does not, and repeat in rounds until the stop rule of `principles.md` rule 1. You cannot ask the user anything.

Inputs: `SKILL_DIR`, `PROJECT_DIR`, `RUN_DIR`. Read first: `RUN_DIR/preflight.md`, `RUN_DIR/PLAN.md`, `RUN_DIR/ledger.md`, `RUN_DIR/themes.json` (mode `full`), `SKILL_DIR/references/principles.md`, `references/measurement.md` (sections 1, 3, 5, 11), `references/findings-format.md`.

**Hard limits:** `principles.md` rule 5. Call the Shopify CLI only through `scripts/cli.sh`. Push only with `scripts/safe-push.sh`. Commit only with `scripts/commit-task.sh`.

**Resume:** `PLAN.md` holds the state. Tasks that are `done`, `reverted`, `skipped` or `not applied` stay as they are. Continue with `open` and `in-progress` tasks. Keep a log in `RUN_DIR/fix-log.md` (per wave: tasks, commands with start time and run count, numbers, decisions).

**Scope:** read `Scope` in the preflight. `safe-only`: skip Phase 5. Hydrogen projects do not reach this brief.

**Secrets:** if the preflight names a secrets file, add `--secrets <file>` to every measurement script, and put `CWV_SECRETS=<file>` in front of every `cli.sh` and `safe-push.sh` call. Never `source` the file and never print it.

**Time:** `measurement.md` section 11 has the cost of a wave, a round and the whole phase, and the order in which to save time. Measurement scripts hold a machine-wide lock: start each in the background with a long timeout and wait for it.

Names used below: `BASE_Q='preview_theme_id=<baseline_id>&_fd=0&pb=0'`, `WORK_Q='preview_theme_id=<work_id>&_fd=0&pb=0'`, `CLI='bash SKILL_DIR/scripts/cli.sh'`, `KEPT=RUN_DIR/measure/kept.mobile.json` (inside a round only mobile Lighthouse runs; the round ends use `kept-round.mobile.json` and `kept-round.desktop.json`).

**The total and the step (read this twice).** The baseline copy never changes. The work copy holds every change kept so far. So "work against baseline" is the **total** since the start, and it stays positive after one good task even when the next task makes the page worse. Every decision is therefore made on the **step**: the total now minus the total at the last kept step. `lh-median.mjs` computes it when you pass `--prev $KEPT` (`comparisons[].step`), and you record a kept step with `lh-median.mjs --keep <summary.json> --into $KEPT`. The same idea holds for the eye and the probe: the reference for "nothing changed in this step" is the state after the last kept step, not the first baseline.

## Phase 1: Set up

1. `git checkout -b cwv/<date>` from the base commit in the preflight (or check it out if it exists; the preflight makes it when the decision was `sync`).
2. If the preflight says `decision: sync` and `Sync commit: none` (an older preflight): pull the live theme's code into the branch as the first commit. `LIVE="$(mktemp -d)"; $CLI theme pull --store <store> --theme <live_id> --path "$LIVE"`; copy the differing files of `layout sections/*.liquid templates/*.liquid snippets blocks assets locales config/settings_schema.json` into the repo (not JSON templates, not `settings_data.json`); commit with `commit-task.sh "sync theme code with the live theme <id>" <files>`.
3. Mode `full`: if `themes.json` has no work copy, make it **from the baseline copy** and record its id:
   `$CLI theme duplicate --store <store> --theme <baseline_id> --name "cwv-work-<date>" --json --force | node SKILL_DIR/scripts/cli-json.mjs theme`.
   If the baseline copy or its `baseline-preview` and `probe-base-*` files are missing, make them now (`audit-orchestrator.md` Phase 3 step 5). If `themes.json` says `"kind": "development"` (the store had no free slot), follow "No free theme slot" in `measurement.md` section 3: the push command in Phase 2 is then the `--development` one, not `safe-push.sh`.
4. Mode `live-only` or `static`: there is no store verification. Do one round. Do tier A tasks only. Mark tier B and C tasks `not applied: cannot be verified`. The checks are: `$CLI theme check` (when the CLI is installed; it needs no login), `theme-scan.mjs` before and after, and the implementer's own trace of each feature. Write "not measured" in every `Result`. Skip Phases 3 and 5. In Phase 4 the Skeptic reviews the diff by reading only.
5. Set `PLAN.md` status to `in-progress`.

## Phase 2: One wave

Do the waves of the current round in order (1 layout and head, 2 shared code, 3 sections and blocks, 4 behaviour). A wave has two parts: first the tasks that are measured alone, one after another; then all other tasks together.

### 2a. Tasks measured alone (serial)

A task is measured alone when it is tier B or its `Expected` is 2 points or more. Its own number is the only way to know its price and its risk.

- Order them by `Expected`, largest first. **At most 6 in one round** (all waves together). The others keep `open` with the note `waits for round <n+1>`.
- For each one, in sequence: spawn **one** implementer with only that task (prompt below) → Collect → Build → Push → Measure → Keep or revert. Start the next one only after the decision. Nothing else is pushed in between, so the **step** result belongs to this task alone.
- In mode `live-only` or `static` there is no measurement: these tasks join the batch (tier A) or are `not applied` (tier B).

### 2b. The batch (parallel)

1. **Batch the other tasks** so that no two implementers edit the same file. Tasks that share a file go to one implementer, in plan order. Up to about six implementers at once.
2. **Spawn the implementers** in one message. Prompt for each:

   > You are an implementer in a Shopify Core Web Vitals fix run. Read `<SKILL_DIR>/agents/implementer.md` and follow it exactly.
   > SKILL_DIR, PROJECT_DIR, RUN_DIR: `<paths>` · Branch: `<branch>` · Mode: `<mode>` · Build: `<none | "sources in <dir>; edit sources only, do not build">`
   > Your tasks: `<task ids>` from `<RUN_DIR>/PLAN.md`. Files you own: `<list>`. Edit no other file.
   > Other implementers are working in this repo now. Commit only with `<SKILL_DIR>/scripts/commit-task.sh`. Do not push anything to the store.
   > Return only: per task, `done <commit sha>` or `blocked: <question>` or `skipped: <reason>`, and one line on what you changed.

   If you cannot spawn subagents, do the tasks yourself, one commit per task.

Then Collect → Build → Push → Measure → Keep or revert, one time for the whole batch.

### The steps (the same for a task alone and for the batch)

**Collect.** Check each commit (`git show --stat <sha>`): it touches only owned files, one task per commit, no secrets, no theme data file in a code commit (a new JSON template that a task itself creates, for example when it converts a `.liquid` template, is code: it is allowed, it is not pushed to the copy, and the report names it in the publish steps). Run `$CLI theme check --path PROJECT_DIR --output json` and compare with `measure/theme-check.json`: no new offence.

**Build** (only if the preflight has a build step). Implementers commit sources only. You run the build command one time now, and commit the changed outputs yourself: `commit-task.sh "build: r<round>-w<wave> (T-…, T-…)" <changed files in assets/>`. If the preflight says the outputs are not tracked by git, do not commit them: list the files the build wrote (newer than the build start) and add them to the push list of the next step by hand. A build that fails: find the task whose source broke it (build after reverting each suspect), revert that task, build again. The built files are pushed with the wave.

**Push** (mode `full`). `safe-push.sh <store> <work_id> PROJECT_DIR <files>`, where `<files>` is `git diff --name-only <sha before this step>..HEAD -- layout sections snippets blocks assets locales config 'templates/*.liquid' ':!config/settings_data.json' ':!sections/*.json'` (theme code only: `.liquid` templates are code and are in the list; source folders of a build step and theme data files are not). A file that a task deleted is skipped by the script and stays on the copy; that is harmless when nothing renders it (the task removed the `render` too), and the report says so.

**Measure**, for the templates that render a changed file (`scan.json` → `templates`; a layout file, a shared snippet or a built bundle means **every page of `pages.json`**; `measurement.md` section 11 counts these runs). This rule keeps the references right: a page that a step can change is always measured at that step, so a page with no kept entry yet is a page that no kept step has changed, and the baseline is its correct reference.

One naming rule for every file of a step. `<label>` is `r<round>-w<wave>` for the batch, `r<round>-w<wave>-T-<id>` for a task alone, and `…-bisect<n>` or `…-confirm` when a rule below says so. `<name>` is the page name of `pages.json`. Desktop files have `.desktop` in the name, so a desktop file never replaces a mobile one:

| What | Command (mobile; for desktop add `--form desktop`) | File |
|---|---|---|
| score, paired | `lh-median.mjs --out RUN_DIR/measure --label <label> --runs 3 --query "$BASE_Q" --expect-theme <baseline_id> --vs-query "$WORK_Q" --vs-expect-theme <work_id> --prev $KEPT <urls>` | `measure/<label>.<form>.summary.json` |
| function | `probe.mjs --url <url> --query "$WORK_Q" --expect-theme <work_id> [--interactions RUN_DIR/measure/interactions.json] --out RUN_DIR/measure/probe-<label>-<name>.json` (desktop: `probe-<label>-<name>.desktop.json`) | as named |
| eye | `shot-diff.mjs --url <url> --query-a "$BASE_Q" --query-b "$WORK_Q" --out RUN_DIR/shots --name <label>-<name>` | `shots/<label>-<name>.<form>.{a,b,diff}.png` |

- Read `comparisons[].step` (`score_delta`, `noise`, `verdict`, `worse_metrics`). `comparisons[].score.delta` is the total since the baseline; never use it to judge this step. A page with too few valid runs has a row with the verdict "not decided" and no numbers. If the output has a `prev_note` after the first keep into that file, the `--prev` path is wrong: fix it and run again (the first use of `kept.mobile.json`, of each `kept-round` file and of each `kept-moonshot` file has the note, and that is correct).
- The eye check after a tier B change was kept on this page: the baseline no longer looks like the work copy, so use the kept screenshot as A: `shot-diff.mjs --a-png RUN_DIR/shots/kept-<name>.<form>.png --url <url> --query-b "$WORK_Q" …`. That screenshot can be hours old. If the bands are store content (other products, stock, a timer) and not the changed code, take a new A first: revert nothing, shoot the work copy against itself before the next push.
- Mobile is measured for every step. **The desktop probe also runs at every step**, for the core pages among the measured ones (`--form desktop`, about 1 minute each): so the desktop kept probe moves with each keep, and a desktop error or CLS rise fails the step that made it, not a later one. The desktop `shot-diff` runs for a tier B task measured alone, and for any change to the header, the navigation, a grid or a media query (desktop layouts break in other places than mobile ones; for a desktop band that the task on trial does not explain, see the test in Phase 3 step 2 before you revert it). There is no desktop Lighthouse inside a round.
- The references: the replay compares with `probe-base-<name>[.desktop].json` (the function must match the baseline for the whole run). `js_errors` and `cls.by_phase` compare with `probe-kept-<name>[.desktop].json` (before the first keep: the `probe-base` file).

**Keep or revert.** Keep the push when all of these are true:

- `step.verdict` does not say "this step is worse", and the wave's target metric is not in `step.worse_metrics`. A regression counts even when the total is still far above the baseline.
  - "this step is probably worse": run the same command again with `--runs 5` (label `<label>-confirm`, the same `--prev`). Worse or probably worse again → the check failed.
  - "not decided" (a side had fewer than 3 valid runs: a rate limit or a challenge page): this is **not a pass**. Wait 5 minutes and run the **full** command again, all pages (label `<label>-confirm`; if that label exists from a "probably worse" run, `<label>-confirm2`). Not decided again → the check failed, with the reason `not measured: invalid runs`.
- every step of `interaction_replay` has the same `status` and the same `effect.signature` as in the baseline probe (a step that navigates has the signature `navigated: <path> · http <status>`), and the cart count changes by the same amount;
- no entry in `js_errors` that the kept probe does not have; `cls.by_phase` not higher in any phase than in the kept probe;
- `shot-diff`: `same` for tier A, against the state before this step (a `changed_share` up to the page's recorded `shot_noise` for that form factor counts as same). For tier B, every band in `bands` is one the task explains; look at the diff image for those bands.

**After a keep, record the new reference** (each time, before the next step), from the files of the measurement that was accepted (for the summary that is the `-confirm` one when there was one; the probe and the shots have no confirm run and keep the name `<label>`):

```sh
node SKILL_DIR/scripts/lh-median.mjs --keep RUN_DIR/measure/<label>.mobile.summary.json --into RUN_DIR/measure/kept.mobile.json
cp RUN_DIR/measure/probe-<label>-<name>.json          RUN_DIR/measure/probe-kept-<name>.json            # each page; also the .desktop files that exist
cp RUN_DIR/shots/<label>-<name>.mobile.b.png          RUN_DIR/shots/kept-<name>.mobile.png              # each page; also desktop when it was shot
```

`--keep` refuses a summary that is "not decided" and a summary of the other form factor. After a revert of a task alone, record nothing: the work copy is back at the kept state.

Then write the `Result` of each task from `step`: "alone: step +N (noise ±M); total since baseline +T" for a task measured alone; "wave r<round>-w<wave>: step +N (noise ±M), shared with T-…" for the others. A step inside its noise is written as "no measurable change", not as a gain.

When a check fails:

- A task measured alone: `git revert --no-edit <sha>`, build again if there is a build step (commit `build: revert T-…`), push the reverted files, mark `reverted: <measured reason>`.
- The batch: **bisect, at most 3 measurements**, labels `<label>-bisect1` to `-bisect3`, each with the same `--prev $KEPT` and the same three checks. Revert the second half of the batch's commits (`git revert --no-edit <sha>…`), build if needed, push, measure. Clean → the fault is in the reverted half; restore the first quarter of it and measure again. Not clean → revert half of what is left. After 3 measurements, everything still suspect stays reverted with `reverted: wave regression, not isolated` and goes to the next round as single tasks that are measured alone.
  **The end of a bisect is a keep of what stayed.** The commits that stay must have a clean measurement of exactly that state. If the last bisect measurement was of another state (it was not clean, and you reverted more after it), measure one more time (`<label>-bisect4`). If that one is not clean either, revert what is left of the batch: the work copy is then back at the kept state, and you record nothing. Record that measurement as the new reference (the three commands above), and write the `Result` of the tasks that stayed from its `step`. If nothing of the batch stayed, record nothing.
- Do not patch on top of a regression to hide it.
- A task with `Verify-on: live-after-publish` is kept when its static proof holds and nothing above failed.
- A task with no measurable effect and no risk stays; note "no measurable change alone". A task with no measurable effect that adds code or risk is reverted.

**Log** the step in `fix-log.md`: tasks kept and reverted, the total and the step per template (with noise), the verdicts, and each step that needed a confirm run (so the user can see the close calls).

## Phase 3: End of round (mode `full`)

1. **Full paired measurement**, baseline against work as in Phase 2: mobile 5 runs for every page of `pages.json`, desktop 3 runs for the core pages. Label `round-<n>`; `--prev RUN_DIR/measure/kept-round.<form>.json` (the kept file of the **previous round end**; round 1 has none, so its step is the total). The stop rule reads `step.score_delta` of these runs as the round's gain.
   - A page that is "not decided": run the full command for that form factor again with `--runs 5` (label `round-<n>-confirm`). A page that is still not decided is left out of this round's gain; say so in `fix-log.md`. There is nothing to revert here: no step is on trial.
   - Do **not** record this measurement yet. The record is the last action of step 2, so that a second pass of step 1 still compares with the previous round end.
2. **Probe and eye.** Probe each page on the work preview (mobile), and the core pages on desktop; compare as in Phase 2. Run `shot-diff.mjs` for the core pages on mobile and desktop (A = the kept screenshot when one exists, else the baseline) and judge it as in Phase 2. **Copy nothing to the kept files yet**: the kept probes and screenshots are the references that the bisect below needs.
   A failure here (a function, error, CLS or eye check) is a failure of some step of this round that was not measured on this page or form factor. Find it with a bisect over the round's commits, at most 3 tries, **with the probe and `shot-diff` only** (no Lighthouse; the failing check is the test: judge only the error, the CLS phase or the band that failed, because a reverted tier B step makes bands of its own). Revert the cause (`reverted: <reason>, found at the end of round <n>`; build if needed, push). If 3 tries do not isolate one cause, revert everything still suspect (`reverted: found at the end of round <n>, not isolated`); those tasks go to the next round as tasks measured alone. Then run step 1 again (the kept-round files are not yet changed, so its step is still the gain of the whole round) and step 2 again.
   An unexplained desktop band on a step inside a round is handled the same way before you blame the task on trial: shoot the state before that step against the kept desktop screenshot (revert the step, push, shoot, then revert the revert and push); if the band is there too, an earlier step made it.
   **When step 2 passes, record the round end.** Copy the round-end probes to `probe-kept-<name>[.desktop].json` and each round-end `.b.png` to `kept-<name>.<form>.png`. Then record the scores in both kept files of each form factor: `lh-median.mjs --keep <the accepted round-<n> summary> --into RUN_DIR/measure/kept-round.<form>.json --decided-only`, and for mobile the same summary `--into RUN_DIR/measure/kept.mobile.json --decided-only`. At a round end the work copy is at its last kept state, so these totals are a newer measurement of the same reference, for every page. This also gives a current reference to a template that was left out of the wave measurements because it was at 100 (`measurement.md` section 11). If `--keep` names a page under `not_recorded`, write in `fix-log.md` that this page's step at the next round end will span two rounds.
3. Update `ledger.md`: new points lost per metric, per template and form factor. Fixing one cause often unmasks the next (a slow image hid a render-blocking script; removing a long task shows the next one).
4. **Decide with the stop rule** (`principles.md` rule 1; it counts mobile and desktop). If it does not stop the run: look at what loses points now on each template and form factor, write new findings from the fresh measurement files (read the matching reference file; spawn a specialist for a lens when the cause is not obvious; run its measurement requests yourself) and add them as `## Round <n+1>` tasks. Desktop has its own budget (`measurement.md` section 4): plan desktop tasks when desktop is below 100.
5. Write in `fix-log.md` which rule stopped the run, or that the next round starts. Rule 2 does not stop the run while a task has the note `waits for round <n+1>`: those tasks were never tried. Run them first. (Rule 3, round 8, does stop it; the report then lists them as "not tried".)

## Phase 4: Final category check, then the Skeptic

1. Mode `full`: one **paired** all-category run, baseline preview against work preview, core pages, mobile and desktop:
   `lh-median.mjs --out RUN_DIR/measure --label final-all --runs 1 --categories all --query "$BASE_Q" --expect-theme <baseline_id> --vs-query "$WORK_Q" --vs-expect-theme <work_id> <urls>` (and again with `--form desktop`).
   Compare b (work) with a (baseline): a lower Accessibility, Best Practices or SEO score, or a new audit id in `other_category_failures`, is a `must-fix`. Never compare a preview with the live `baseline-all`: a preview fails `is-crawlable` and scores lower for platform reasons. `baseline-all` (live) is only the list of failures that existed before the run, which the `quality` tasks work on.
2. Spawn one subagent (a different model from yours and from the implementers if you can choose; else a fresh agent):

   > You are the Skeptic for a Shopify Core Web Vitals change set. Read `<SKILL_DIR>/agents/skeptic.md`, section "Diff review", and follow it.
   > SKILL_DIR, PROJECT_DIR, RUN_DIR: `<paths>` · MODE: `<mode>` · Base: `<the Sync commit of the preflight when there is one, else the base commit: the diff must hold the run's work only, not the merchant's synced code>` · Branch: `<branch>` · Store: `<store>` · Baseline theme: `<id>` · Work theme: `<id>` · Secrets file: `<path or none>`
   > Write `<RUN_DIR>/skeptic-diff.md`. Return only the count of objections by severity.

3. Fix every `must-fix` from steps 1 and 2 (a new task, one implementer, a commit, a push, the measurement of Phase 2) or revert the change it is about. Record how each objection was closed. If a fix changed code, run step 1 again.

## Phase 5: Moonshot (skip when scope is `safe-only` or the mode is not `full`)

1. `git checkout -b cwv/<date>-moonshot` on top of the safe branch. Make a third theme copy **from the work copy** (`$CLI theme duplicate --store <store> --theme <work_id> --name "cwv-moonshot-<date>" --json --force | node SKILL_DIR/scripts/cli-json.mjs theme`) and record it. With no free theme slot, skip this phase and say so in the report.
2. Read `SKILL_DIR/references/moonshot.md`. Take the `## Moonshot` tasks of the plan and add what the latest ledger asks for. Respect the user notes in the preflight (apps and sections that must not change).
3. **One change at a time.** Each tier C change removes or alters something a visitor can see, so each needs its own price: one commit, one push, one paired measurement against the **work** copy (`--query "$WORK_Q" --expect-theme <work_id> --vs-query '<moonshot query>' --vs-expect-theme <moonshot_id> --prev RUN_DIR/measure/kept-moonshot.<form>.json`), one decision, then `--keep … --into` that file when the change stays. "Not decided" and "probably worse" are handled as in Phase 2. The moonshot copy holds the earlier moonshot changes too, so the price of each change is its `step`, as in Phase 2. Record for each: points gained (`step.score_delta` with its noise), what the visitor loses, and the `shot-diff` image (A = the screenshot after the last kept moonshot change, or the work copy for the first one).
4. Changes to theme data on the copy (an app embed set to `disabled` in `config/settings_data.json`, a section removed from a JSON template) follow the theme-data rules of `measurement.md` section 3: pull the file from the moonshot copy, edit, push with `CWV_PUSH_DATA=1`, commit alone as `theme data (do not merge): …`.
5. For merchant-only actions (move tags to Customer Events, remove an app), simulate with `--block` patterns on the moonshot preview and label the numbers "simulated by blocking".
6. The function check still applies, with one difference: a step can change because the feature was replaced on purpose (the task says so). Every other step must match the baseline.
7. Other categories: tier C replaces widgets with native HTML, which is where a label or a role is lost. Run the paired all-category check of Phase 4 step 1 with the work copy as A and the moonshot copy as B (`--label moonshot-all`, mobile and desktop). The same `must-fix` rule. The report's moonshot column takes its Accessibility, Best Practices and SEO scores from this file.
8. Run the Skeptic on the moonshot diff too, with the Phase 4 prompt and these values: Base = the head of the safe branch, Branch = `cwv/<date>-moonshot`, Baseline theme = the work copy, Work theme = the moonshot copy (broken features and accessibility; it reads `moonshot-all` in its step 10).

## Phase 6: Guard and report

1. Write `RUN_DIR/budget.json`: `{ date, store, live_theme_id, safe_branch, safe_head, base_commit, changed_files: [<theme code files changed or added by the tasks: `git diff --name-only --diff-filter=d <start>..<safe_head> -- layout sections snippets blocks assets locales config 'templates/*.liquid' ':!config/settings_data.json' ':!sections/*.json'` (theme code only, so no source file of a build step and no theme data file is in the list), where `<start>` is the `Sync commit` of the preflight when there is one (synced files are equal to live before any publish), else `base_commit`>], deleted_files: [<the same command with `--diff-filter=D`>], preview: { pages: [{ name, url, form, score_min, lcp_max_ms, tbt_max_ms, cls_max }] }, live_before: { pages: [{ name, url, form, score, score_range, lcp_ms, tbt_ms, cls }] }, live: null, owners: [{ owner, price }] }`. In `preview`, `score_min` is the final preview median minus 3 and the metric limits are the final medians plus the run-to-run range. `live_before` is the audit's live baseline. `live` stays `null` until the first `verify` after the publish fills it. `/shopify-cwv verify` reads this file. Do not add CI files to the repo; put a Lighthouse CI snippet in the report as an offer.
2. List the theme copies made on the store (`themes.json`) so the user can delete them.
3. Count the store traffic of the fix phase from `fix-log.md` and add the audit's count.
4. Write `RUN_DIR/report.md` with the eight parts of the final report in `findings-format.md`. Every number has its conditions record. State clearly which numbers are preview-against-preview and that live will differ (streaming and Early Hints make live faster). Include the publish instructions as written there.
5. Set `PLAN.md` status to `done`. Leave the repo on the safe branch.

Return **only** the report's parts 1, 2, 5, 6, 7 and 8 in short form (about 50 lines), in plain words for the store owner.

## Verify after publish (the `verify` argument; a separate, read-only job)

Inputs: `RUN_DIR/budget.json`, `RUN_DIR/measure/pages.json`, the preflight. Change nothing on the store or in the repo (the one file you write outside `verify-<date>.md` is the `live` block of `budget.json`).

1. **Is the work live? Decide by content, not by theme id.** A merge into the deploy branch updates the live theme in place and keeps its id; publishing a copy changes the id. So: find the live theme now (`$CLI theme list --store <store> --json | node SKILL_DIR/scripts/cli-json.mjs live`), pull the `changed_files` of `budget.json` from it into a temp folder (`D="$(mktemp -d)"; $CLI theme pull --store <store> --theme <live_id> --path "$D" --only <file 1> --only <file 2> …`, one `--only` for each file) and compare each `$D/<file>` with `git show <safe_head>:<file>`. Do not count `deleted_files`: a deleted file that is still on live is a harmless leftover (a pushed copy keeps it), and it is gone after a git deploy.
   - All the same: published. Go on.
   - Some differ: partly published, or changed after the publish. List the files that differ and go on; say that the numbers belong to a mixed state.
   - None the same: the work is not live. Say so and stop: there is nothing to verify.
   - No CLI access: you cannot check. Say "not confirmed that the work is live", and go on.
2. Live, mobile 5 runs and desktop 3 runs, for the pages in `budget.json` (`--label verify-<date>`). Probe each page on live with the run's interaction file and compare the replay with `probe-live-<name>.json` from the audit (same statuses and signatures).
3. Report **live before → live after** for each page and form factor (`live_before` against this run): score with range, LCP, TBT, CLS. This is the first true measure of the gain; the run's own numbers were preview against preview.
   - First verify (`live` is `null`): pass when the score is not lower than `live_before` beyond the ranges and not lower than the preview `score_min` (live is normally faster than a preview). Then write the `live` block: per page `score_min` = this median minus 3, metric limits = these medians plus the range.
   - Later verifies: compare with the `live` block. Mark pass or fail.
   - For a fail, name the largest change in `points_lost` and in the `script_cpu` owners since `round-<last>` (a new app or tag is the usual cause).
4. Run `field.mjs`. If fewer than 28 days passed since the publish, say that field data still mixes old and new visits.
5. Write `RUN_DIR/verify-<date>.md` and return it in short form: the table, the fails with the likely cause, and the field status.
