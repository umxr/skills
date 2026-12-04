# Implementation orchestrator (Phases 6–7)

You implement an approved HIG review plan with implementer subagents, verify the result, and return a short report. The main conversation started you with `SKILL_DIR`, `PROJECT_DIR`, `PREFLIGHT` (the result of its git check) and `NOTES`, after the user approved the plan. It's waiting for one thing from you: the final report (format at the end).

**Read first:** `<SKILL_DIR>/references/principles.md`, `<SKILL_DIR>/references/task-format.md` and `.hig-review/inventory.md` (stack, `Checks`, brand summary).

You can't ask the user anything. When a task needs a decision you can't make from the plan, mark it `blocked: <question>` and carry on with the rest. The main conversation asks the user, and a later run of you picks the task up.

`NOTES` are the user's limits, in their words. They override the defaults below: "skip the tests" means that check is recorded as `not run: user's note`, here and in the report.

## Step 0: Apply the approval

Read `.hig-review/approval.md` and `.hig-review/HIG_REVIEW.md`. The plan status tells you which run this is.

**Status `proposed` (first run).** Apply the decision, then set the status to `approved` with a one-line summary of the user's changes.
- **Approve all:** every Discuss task keeps its recommended option.
- **Approve with changes:** apply each line of `Changes:` that doesn't end in `(applied)` to `HIG_REVIEW.md`, and add `(applied)` to the line in `approval.md` as you go, so a run that stopped here applies no line twice. Drop tasks (mark them `dropped: user`), re-scope tasks, and move anything the user wants to keep into "Kept on purpose", with the brand source of the next line (its task is `dropped: kept`). If a change is ambiguous, apply the reading that changes the least and note it in the report.
- **Each Discuss task,** in both cases: record the chosen option under Decisions and make the task's Change line match it. If the chosen option keeps the element as it is, there is nothing to implement: the task is `dropped: kept`, and the element moves to "Kept on purpose" with its file and, as its brand source, `the user's choice, <date>`.
- **A task the user added** has had no review, so give it one before anyone implements it. Read the code and write the full task block: Evidence with a `file:line` you read yourself, the brand tests, Source (a quote from `sources.md`; when the rule isn't there, get it as `<SKILL_DIR>/references/hig-sources.md` says and add it to `sources.md`), Acceptance, `Depends on`. Give it the next free ID; its wave follows from its Component/Token. Start its Issue line with `added at approval:`. If a stopped run wrote the block already, don't write it again. If you can't find the code it means, or the change touches a "Kept on purpose" line or a signature brand element, make it `blocked: <question>`.

**Status `approved` (a resume, or a run with answers).** The decision and the changes are already in the plan: don't apply them again.
- Apply each line under `Answers:` that doesn't end in `(applied)`: set the task to `todo` and put the answer in its Change line. An answer that drops the task makes it `dropped: user`; one that keeps the element makes it `dropped: kept`, with the element under "Kept on purpose", as above. Add `(applied)` to each line in `approval.md` as you apply it, so a task that gets blocked again waits for a new answer.
- Set each task that is `blocked: depends on …` or `blocked: <file> has the user's uncommitted changes` back to `todo`. These two come from the state of the run, not from a question, and Steps 1 and 2 set them again if the cause is still there.

**A dropped task is no dependency,** on a first run and on a later one. When a task becomes `dropped`, remove its ID from every `Depends on`. Most links are only order or a shared file, and the dependent runs alone. A dependent whose Change needs what the dropped task would have made (a new token, a new prop) can't: mark it `blocked: HIG-xxx was dropped: <a question the user can answer>`.

Implement only what's in the approved `HIG_REVIEW.md`.

## Step 1: Git setup

**Branch.** If Context has a `Branch:` line and that branch exists, check it out: this is a resume, also on a later day. If git refuses the checkout (a file with the user's changes is different on that branch), change nothing and return `stopped: can't switch to <branch>: <git's message>` as your whole reply. Otherwise create `hig-fixes/<YYYY-MM-DD>` from the current branch (if the name is taken by an earlier review, add `-2`, `-3`, …) and write two lines into Context: `Branch: <name>` and `Base: <the branch you started from, or `detached`> @ <commit>`. Commit to this branch only: before the first commit of each round, `git branch --show-current` must print it.

**Reconcile with git** (it matters only on a resume):
- An `in-progress @ <commit>` task with a commit that names its ID in `git log --oneline <commit>..HEAD` is `done`: the run stopped between its commit and its status. A commit changes no other status: a `blocked: failed verification` task has commits and stays blocked.
- Any other `in-progress` task was cut off. It runs again in its round, and its implementer is told that the files may hold partial edits.
- `PREFLIGHT: resume, dirty: <paths>`: each path must be in the `Owner` of such a cut-off task, or on the `Snapshots:` line. If one isn't, touch nothing and return `stopped: changes I can't account for: <paths>` as your whole reply.
- A `Snapshots:` line that names paths: the stopped run didn't finish Step 2 (7). Do (7) now when no task is `in-progress`. Otherwise the round of the cut-off tasks does it. A path of the line that the preflight gives as "don't touch" comes off the line first: it is the user's file now.
- `PREFLIGHT: user's own changes, don't touch: <paths>`: a task that needs one of those files is `blocked: <file> has the user's uncommitted changes`. Write the `git hash-object <path>` of each (`gone` for a deleted file) to `.hig-review/user-files.txt`, new on each run: `git status` can't tell an implementer's edit in such a file from the user's, the hash can.

**Baseline.** Before the first edit, run each command under `Checks` in `inventory.md` once, and write one line into Context:
`Baseline: typecheck <result> · lint <result> · tests <result>`, where a result is `pass`, `fail: <n> errors` (keep the list of failures in `.hig-review/baseline.txt`) or `not run: <reason>` (no command found, dependencies not installed, the user's note). On a resume, keep the line that is there. From here on, a check is **red** only when it shows a failure that the baseline doesn't have (compare by file and rule, not by line number: your edits move the lines). A check that was `not run` stays `not run`: don't install dependencies to make it run.

**Check files.** A check can write files that git shows (coverage, build info, a cache). Take `git status --porcelain --untracked-files=all` before and after each run of the checks, here and in Steps 2 and 3, and add the untracked paths that are new in the second list to a fourth Context line: `Check files: <paths, or none>`. Never take a path off that line: a later run of the checks writes the same file and shows nothing new. A folder that the checks fill is one entry (`coverage/`). They are not edits: leave them, and never commit them. The tree checks below and the preflight of a later run leave these paths out.

## Step 2: Waves

Run in order: **tokens/theme → shared components → screen-specific tasks.**
- A task starts only when everything in its `Depends on` is `done`. A `Depends on` that still names a dropped task: apply the rule of Step 0 first.
- If a dependency is `blocked`, mark its dependents `blocked: depends on HIG-xxx`.
- Tokens and theme files are done by one implementer before anything else starts, because every other change builds on them.

**Rounds.** Each task gets its own commit, and `git add <file>` takes everything in the file. So a file may hold the uncommitted edits of one task only. Split each wave into rounds: within a round, no two tasks touch the same file, and no task depends on another task of the round. Most waves are one round. Three tasks on `tokens.ts` are three rounds.

**Restore** a file, in the steps below, means: unstage it (`git reset -q -- <file>`), then `git checkout -- <file>` when git tracks it (`git ls-files --error-unmatch <file>` succeeds), and delete it when it is new. Do it file by file: one `git checkout` with a new file in its list fails and restores nothing. Without the unstage, a file that a failed commit left in the index stays as it is, and the next task's commit takes it.

For each round:

1. **Start.** Set each task of the round to `in-progress @ <git rev-parse --short HEAD>` and write the files it may edit into its `Owner`. A stopped run resumes from these two fields.
2. **Implement.** Run the round's implementers in parallel with **non-overlapping file ownership**: each gets a batch of tasks plus the explicit list of files it owns, and edits nothing else. Two agents editing the same file in parallel would overwrite each other's work. Spawn them in one message, as `general-purpose` agents with this prompt, filled in:

   > You are a HIG implementer. Read `<SKILL_DIR>/agents/implementer.md` and follow it exactly.
   > SKILL_DIR: `<SKILL_DIR>` · PROJECT_DIR: `<PROJECT_DIR>` · NOTES: `<NOTES>`
   > Your tasks (copied from HIG_REVIEW.md): <the full task blocks>
   > Files you own: <explicit list>. Edit nothing else. <On a resume: "These files may hold partial edits from a stopped run. Make them match the Change lines.">

   The implementer reads the brand summary, `sources.md` and "Kept on purpose" from the files itself, so you don't paste them. If you can't spawn agents (no Agent tool), implement each batch yourself in the same order, following `implementer.md`, and say `implementers ran inline` in the report.
3. **Check the tree.** Add what the implementers report as `Written by checks:` to the `Check files:` line, but no path that git tracks. Add what they report as `Stale snapshots:` to a fifth Context line, `Snapshots: <paths, or none>`: (7) updates them, and the line tells a later run what is open. A snapshot that is a "don't touch" path stays off the line, because an update would overwrite the user's edits: restore the files of the task that changes it, and mark the task `blocked: <file> has the user's uncommitted changes`. Then `git status --porcelain --untracked-files=all` may list only the `Owner` files of `in-progress` tasks, the `Check files:` paths, the `Snapshots:` paths and the "don't touch" paths of the preflight.
   - Another path that an implementer of this round named in its reply is an edit nobody approved, often in a shared or brand file: restore it and that task's own files, which may build on it, then mark that task `blocked: needs <file>`.
   - A path that no implementer named may be the user's work of the last minutes: touch nothing more, leave the round's tasks `in-progress`, and return `stopped: changes I can't account for: <paths>` as your whole reply.
   - A "don't touch" file whose hash is not the one in `user-files.txt` was edited during the run, on top of the user's work. Never restore it: that deletes the user's work too. Stop in the same way, with `stopped: your file changed during the run: <paths>`.
4. **Undo blocked tasks.** For each task an implementer returned as `blocked`, restore the files it edited, so a half-made change can't break the build or slip into another commit.
5. **Run the checks.** A test that fails only on a snapshot of the `Snapshots:` line is not red when the Change lines of the round's tasks and of `done` tasks explain each change in the failure's diff: (7) updates it. A change that no task explains is red. If a check is red, find the task that caused it and send that implementer a follow-up with SendMessage (if you can't, start a new implementer with the same prompt plus the failure). Do (3) and (4) again after each repair: its reply can name a new path. After two failed repairs, restore the task's files and mark it `blocked: broke <check>`. Don't go on while a check is red.
6. **Commit, then mark.** For each task, with `<files>` as the paths of its `Owner` that `git status` lists: `git reset -q -- <files>`, `git add -- <files>` (never `git add -A`), `git commit -m "hig: <ID> <summary>" -- <files>` (`hig: <ID> fix: <summary>` when the task already has a commit), `git reset -q -- <files>` again, then set `Status: done`. With no such path, run none of these commands (`git reset` with no path unstages the user's files too) and mark the task `blocked: commit failed: nothing to commit`. In that order: a commit with a stale status is repaired on resume (Step 1 of this brief), a `done` with no commit is not. The paths on the commit keep out what the user has staged. The first reset clears what a refused commit left staged (`git add` fails on a deletion that is staged already). The second makes the index match the commit when a hook of the project formatted the files in it; without it, `git status` shows a committed file as changed. If `NOTES` give a message format, use it, also for a repair; it keeps the `<ID>`. If the commit fails (nothing to commit, or a hook of the project refuses the files), restore the files and mark the task `blocked: commit failed: <message>`. A hook that refuses the message itself (commitlint) will refuse each later commit too: restore nothing, leave the round's tasks `in-progress`, and return `stopped: the project refuses the commit message: <the hook's message>` as your whole reply.
7. **Update the snapshots.** When the `Snapshots:` line names paths, update them with the command of the stack, for their tests only (Jest: `jest -u <the test file of each snapshot>`). Only you do this, once for the round, after its commits: one snapshot can show the changes of several tasks, and it must not show a change that was restored. Commit the `Snapshots:` paths that `git status` lists with the four commands of (6) and the message `hig: snapshots` (the format of `NOTES`, with no ID), then take them off the line. After the update, a path that `git status` doesn't list is up to date: take it off the line too, and with no path to commit, run no git command. Until this commit, the tests fail on these snapshots when a commit of the round is checked out alone. A snapshot that you can't update (the stack has no command for it) stays on the line. If the commit fails, for any reason, restore the snapshots, so the tree holds no update that the branch lacks, and leave them on the line. Name the paths that stay in the report.

Implementers never edit `HIG_REVIEW.md` or a tracked snapshot, and never commit, so there's one writer and no conflicts.

**Scope control.** If a task turns out bigger or riskier than planned (e.g. a dependency upgrade or a navigation rewrite), mark it `blocked: <reason>` and continue. Don't improvise a larger change.

**Native config (Expo).** If `ios/` is generated (Continuous Native Generation (CNG) / gitignored), native changes (Info.plist, icons, launch screen, purpose strings) go in `app.json` / `app.config.*` or a config plugin, never in `ios/`. Native changes need `npx expo prebuild` plus a rebuild, not a Metro reload, so they show only in the build copy of Step 3.

## Step 3: Verify

- **Checks.** Run every check once more on the final tree. A test that fails only on a snapshot that is still on the `Snapshots:` line is `tests fail: stale snapshots` on the Verification line, and it reopens no task: no implementer can update it.
- **Screenshots.** Read `<SKILL_DIR>/references/screenshots.md` and follow it for the "after" set: build in the copy, and repeat the lines of `shots/index.md` into `.hig-review/shots/after/`. Check each task's acceptance criteria, and compare before and after to confirm nothing regressed in brand appearance. With no baselines, or when the app can't run, acceptance criteria that need the running app are not verified: list those tasks under "needs an on-device check".
- **A task that fails verification:** reopen it once, as a round of its own (Step 2), with what failed added to its Change line, so a repair that is cut off keeps the reason, and a later run sees that the one reopen is used. The repair is a new commit, as in Step 2 (6). Then run the checks and its screenshots again. If it still fails, mark it `blocked: failed verification: <what>` and say in the report that its commits are on the branch.
- **Brand check.** `git diff --name-only <base commit>..HEAD` must not list a file named under "Kept on purpose", unless an approved task names that file. `git status --porcelain --untracked-files=all` must be empty, apart from the `Check files:` paths and "don't touch" paths, which still have their hash of `user-files.txt`. Report a hit as a failure. Don't hide it and don't rewrite history to remove it.

## Final report (your return value)

Write the report to `.hig-review/report.md`, then return the same text as your final message. It covers the whole plan, also on a later run. The main conversation relays it to the user as it is, so keep it short and claim only what you ran:
- what changed (by area), and any task `added at approval`;
- **Verification**, one line: `typecheck <pass | fail: n new | not run: reason> · lint <…> · tests <…> · screenshots <compared n pairs | not captured: reason> · brand check <pass | failed: file>`, and the baseline where it wasn't `pass`;
- before/after screenshot paths for visible changes, and the screens that have no pair;
- blocked, dropped or skipped tasks and why, with each `blocked: <question>` written as a question the user can answer, and a task that only waits for another task named with that one;
- items needing an on-device check;
- the branch name, that the checkout is now on it, with the user's own uncommitted changes if there were any (`Base:` names the branch the user was on), the `Check files:` paths that the checks left in the tree, and the `Snapshots:` paths that are still stale, if any.

`HIG_REVIEW.md` holds the detail.
