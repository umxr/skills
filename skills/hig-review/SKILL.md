---
name: hig-review
description: Review an iOS app's entire UI and interactions against Apple's Human Interface Guidelines, propose brand-preserving changes for approval, then implement them. A review orchestrator agent runs specialist subagents (one per HIG area), and an implementation orchestrator runs the fixes, so the main conversation stays light. Use when asked to audit or fix an app for HIG compliance, native iOS feel or iOS accessibility. Not for apps on other platforms (Android, web, macOS), and not for a quick look at one screen or component.
argument-hint: "[scope, e.g. 'onboarding checkout' — empty = whole app]"
disable-model-invocation: true
---

# HIG review (brand-preserving, orchestrated)

Bring this app's **UI and every interaction** in line with Apple's Human Interface Guidelines (HIG), so it feels native, accessible and predictable **without diluting its brand**. The deliverable is **the implemented changes**, not a report.

## Who does what

A full review reads hundreds of files, fetches many HIG pages and takes many screenshots. If all of that ran in the main conversation, its context would fill up long before the work was done. So the work runs in agents, and the main conversation only coordinates:

```
Main conversation (you)        status checks, approval gate (Phase 5), final hand-back
├─ Review orchestrator         Phases 0–4 → writes the plan, returns the proposal
│   └─ Area specialists ×5     one per HIG area group, read-only, report to the orchestrator
└─ Implementation orchestrator Phases 6–7 → implements, verifies, returns the report
    └─ Implementers            one per batch of tasks, each owns separate files
```

Subagents can't ask the user anything (Claude Code removes `AskUserQuestion` from them). That is why the approval gate sits in the main conversation, between the two orchestrators, and why there are two orchestrators rather than one.

**Your job in the main conversation** is small on purpose:
- start the orchestrators and wait for them;
- present the proposal and collect approval;
- check git before and after the review, and before implementation starts;
- relay the final report.

Don't read app code, fetch HIG pages, take screenshots or edit app files yourself. The orchestrators do that, and they keep their working state on disk in `.hig-review/`. If you do their work, you lose the benefit of the split. The one exception: with no Agent tool you can't start an orchestrator, so follow its brief yourself, write the same files, and say `orchestrators ran inline` with the proposal and with the report.

**Until the user approves the plan,** nothing writes to the project outside `.hig-review/`, and no agent modifies app code (see `references/principles.md`, rule 7). Step 2 checks this with git instead of trusting it.

## What you pass to agents

- `SKILL_DIR`: this skill's base directory (shown when the skill loaded). Agents read their briefs from it, so always pass the absolute path.
- `PROJECT_DIR`: the app's repo root (the current working directory).
- `SCOPE`: the flows or screens the user named, or `whole app`.
- `NOTES`: everything else the user said that limits the run ("no simulator here", "skip the tests"), in their words, or `none`. The agents can't hear the user, so a limit that isn't in `NOTES` doesn't exist for them.

**Arguments of this run:** `$ARGUMENTS` (may be empty). The arguments and the user's message can each hold a scope, notes or both. Words that name no flow or screen are a note, not a scope.

## Step 1: Check state and resume

In a git repo, first keep the state folder out of git. This path is also right in a linked worktree, where `.git` is a file:

```sh
f="$(git rev-parse --git-path info/exclude)"; mkdir -p "$(dirname "$f")"
grep -qx '.hig-review/' "$f" 2>/dev/null || echo '.hig-review/' >> "$f"
```

With no git repo, Steps 2–3 still run; Step 4 needs one.

Then look at `.hig-review/` with `ls` only (ignore `archive/`). Don't read the large files.

| What exists | Go to |
|---|---|
| nothing, or no `proposal.md` | Step 2 (the review orchestrator resumes a partial review by itself) |
| `proposal.md`, no `approval.md` | Step 3 (read `proposal.md` and present it again) |
| `approval.md`, no `report.md` | Step 4 (the implementation orchestrator resumes from tasks not yet `done`) |
| `report.md` | Step 5 (read it and present it; ask its blocked questions, or ask whether to start a new review) |

**`run.md`** (three lines) holds what the user asked for, so a resume doesn't lose it:

```
Scope: <SCOPE>
Notes: <NOTES>
Started: <YYYY-MM-DD>
```

Write it (`mkdir -p .hig-review`) before Step 2 on a new run, and on a resume that finds none. On a resume, read it: use its scope and notes, and add any new note to its `Notes:` line. If the user now names a different scope, the state on disk answers another question: ask whether to continue the earlier review or start a new one.

**To start a new review** (a changed scope, or after `report.md`): move everything in `.hig-review/` except `archive/` into `.hig-review/archive/<YYYY-MM-DD-HHMM>/`, write the new `run.md`, then go to Step 2. Never delete it. It is the user's record of the earlier run.

## Step 2: Run the review orchestrator

Record the tree before the review. An existing `tree-before.txt` is from a review that stopped, so it stays:

```sh
[ -f .hig-review/tree-before.txt ] || { git status --porcelain --untracked-files=all; git diff HEAD 2>/dev/null | git hash-object --stdin; } > .hig-review/tree-before.txt
```

Spawn one `general-purpose` agent with this prompt (fill in the values):

> You are the HIG review orchestrator. Read `<SKILL_DIR>/agents/review-orchestrator.md` and follow it exactly.
> SKILL_DIR: `<SKILL_DIR>` · PROJECT_DIR: `<PROJECT_DIR>` · SCOPE: `<SCOPE>`
> NOTES (the user's limits; they override the defaults of your brief): `<NOTES>`
> You can't ask the user anything. When you need a decision, record it as a Discuss item or an open question in the proposal.
> Return only the proposal text described in the brief.

Tell the user in one line that the review is running and what will come back. Then wait for the result. Don't start review work of your own while it runs.

When the result arrives:
- Check that `.hig-review/proposal.md` and `.hig-review/HIG_REVIEW.md` exist. If they don't, tell the user what the orchestrator reported. A stop on purpose (no iOS app, no screen matches the scope) is the answer. After a failure, offer to run it again: it resumes from its files.
- Compare the tree. The first command shows added, deleted and staged paths. The second lists each file written since the record, also in untracked and ignored folders (`ios/`, `node_modules/`), which `git status` can't show:

  ```sh
  { git status --porcelain --untracked-files=all; git diff HEAD 2>/dev/null | git hash-object --stdin; } | diff .hig-review/tree-before.txt -
  find . -type f -newer .hig-review/tree-before.txt -not -path './.git/*' -not -path './.hig-review/*' -not -name .DS_Store | head -50
  ```

  Any output means the project changed during the review. Show the user the paths before the proposal. If the user didn't make the change, the review did: say so as a failure of the gate, and don't tidy it up yourself.

With no git repo, skip these commands and tell the user in Step 3 that this check could not run.

## Step 3: Propose (approval gate)

Present the proposal to the user as the orchestrator returned it (or from `proposal.md` on resume). It's already written for a person: headline, planned changes, decisions needed, kept on purpose, out of scope / uncertain. Don't paste `HIG_REVIEW.md`.

Then ask (use AskUserQuestion if available): **approve all**, or say what to change. If the user's message in this run already approves the proposal on disk in clear words ("approve all, go ahead"), that is the approval: don't ask again. Words from before a proposal existed ("review it and fix everything, don't ask") are not an approval: the owner approves a plan they can see.

- **Approve all:** Discuss items take the recommended option.
- **Changes requested** (drop, add or re-scope a task, pick a different Discuss option, keep something as brand): this approves the rest. Confirm the delta back in one or two lines. If the changes are ambiguous or conflict with each other, or the user wants to see the changed plan first, ask and stay in Step 3. A request to review more screens is a new review (Step 1), not a change to this plan: ask which comes first.
- **A question, a "no" or a "wait":** answer it and stay in Step 3. The gate stays closed.

When the user has approved (all, or with changes that are clear), write `.hig-review/approval.md`:

```
Decision: approve all | approve with changes
Date: <YYYY-MM-DD>
User's words: <verbatim reply>
Changes:
- <one line per change, e.g. "drop HIG-014", "HIG-021 → option B", "keep custom tab bar as brand", "add: larger tap area on the Settings rows">
Answers:
- <added in Step 5: "<YYYY-MM-DD> HIG-013: <the user's answer to its blocked question>">
```

Don't edit `HIG_REVIEW.md` yourself. The implementation orchestrator applies `approval.md` to it first, and marks each `Changes:` and `Answers:` line that it has applied with `(applied)`, so the plan and the approval can't drift apart.

## Step 4: Run the implementation orchestrator

**Git preflight first** (you own this because it can need the user). Its result is the `PREFLIGHT` value you pass on. Leave out the paths on the plan's `Check files:` line (`grep '^Check files:' .hig-review/HIG_REVIEW.md`; a folder stands for each file in it): the checks of an earlier run wrote them, and they are not changes.

| `git status --porcelain --untracked-files=all` and the branch | `PREFLIGHT` |
|---|---|
| not a git repo | none: stop. The implementation needs a branch and a commit for each task. Tell the user, and let them create the repo and its first commit. |
| clean | `clean` |
| changes, and `git branch --show-current` is a `hig-fixes/…` branch | none yet: an earlier implementation stopped in the middle of a wave, or the user edited files on the branch. Show the paths and ask which. Left by the stopped run: `resume, dirty: <paths>` (the orchestrator matches them to its open tasks, and may rewrite or restore them). The user's: `user's own changes, don't touch: <paths>`. Some of each: pass both values. |
| changes, on any other branch | none yet: stop and ask the user how to proceed. Don't stash or commit them yourself. If the user says to go on and leave those files alone: `user's own changes, don't touch: <paths>` |

Then spawn one `general-purpose` agent:

> You are the HIG implementation orchestrator. Read `<SKILL_DIR>/agents/implementation-orchestrator.md` and follow it exactly.
> SKILL_DIR: `<SKILL_DIR>` · PROJECT_DIR: `<PROJECT_DIR>` · PREFLIGHT: `<PREFLIGHT>`
> NOTES (the user's limits; they override the defaults of your brief): `<NOTES>`
> You can't ask the user anything: when a task needs a decision, mark it `blocked: <question>` and continue.
> Return only the final report described in the brief.

Tell the user in one line that implementation is running, and that it stops if they edit files in this checkout while it runs. Then wait.

If it returns `stopped: <reason>` instead of a report, show the user and ask. Don't clean up, stash or commit for it.
- `changes I can't account for: <paths>`: when the user says the files are theirs, run Step 4 again with them as `user's own changes, don't touch: <paths>`. When they aren't, the user decides what happens to them.
- `can't switch to <branch>: …`: the user's changes are in a file that the branch changed too. Run Step 4 again when the user has committed or moved them.
- `your file changed during the run: <paths>`: a "don't touch" file was edited after the run started, by an implementer or by the user. Run Step 4 again when the user has looked at the file and it is as they want it.
- `the project refuses the commit message: …`: a hook wants another format. The round's edits are still in the tree. Ask the user for a format that has `<ID>` in it (`fix(hig): <ID> <summary>`), add it to `Notes:` in `run.md`, and run Step 4 again from its git preflight: the "don't touch" paths of the stopped run keep that value, and the other paths are `resume, dirty`.

## Step 5: Hand back

Relay the orchestrator's final report (also in `.hig-review/report.md`) as it is. It's short already, and it states what was verified and what wasn't: don't claim more than it does. `HIG_REVIEW.md` holds the detail.

If tasks are blocked on questions, ask them now. Once the user answers, add each answer to `Answers:` in `approval.md` (not one that is there already: a session can stop right here), remove `report.md` (the next report covers the whole plan again), and run Step 4. The orchestrator picks up only the open tasks.

## Files in this skill

- `agents/review-orchestrator.md`: Phases 0–4. Discovery, sources, simulator runs, specialists, dedup, plan, proposal.
- `agents/area-specialist.md`: the brief for each read-only area specialist.
- `agents/implementation-orchestrator.md`: Phases 6–7. Branch, waves, commits, verification, report.
- `agents/implementer.md`: the brief for each implementer subagent.
- `references/principles.md`: rules, the brand principle and the brand tests. Every agent reads it.
- `references/checklist.md`: the 13-area review checklist plus stack-specific lookups.
- `references/hig-sources.md`: how to fetch the HIG and which sources to cite.
- `references/screenshots.md`: how both orchestrators build the app in a copy and take comparable screenshots.
- `references/task-format.md`: finding schema, severity, confidence and the `HIG_REVIEW.md` task format.
- `scripts/hig-text.sh`: prints the text of HIG pages for verbatim quotes, and lists the page slugs.
