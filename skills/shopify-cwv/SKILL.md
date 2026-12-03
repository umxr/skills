---
name: shopify-cwv
description: Run an exhaustive Core Web Vitals audit of a Shopify Liquid theme store, then implement every fix with subagents and re-measure in a loop until Lighthouse performance is 100 on every key template and field LCP, INP and CLS are good, or until every remaining point has a measured owner. Measures first (multi-run Lighthouse medians, an in-page probe, field data), joins each problem to its Liquid section and its app, prices every app by subtraction, and builds a safe branch plus a moonshot branch on unpublished theme copies. Use when asked to audit, fix or maximize Core Web Vitals, Lighthouse, PageSpeed or storefront speed on a Shopify theme. For a Hydrogen store it makes the audit and the plan only. Not for checkout pages, the Shopify admin, app development, or stores that are not on Shopify.
argument-hint: "[store domain] [audit-only | safe-only | verify] [extra URLs]"
disable-model-invocation: true
---

# Shopify Core Web Vitals: audit, fix, ratchet to 100

Take a Shopify storefront to **Lighthouse performance 100 on every key template, mobile and desktop, with field LCP, INP and CLS all good at p75**. The deliverable is **working code on git branches, verified by measurement on unpublished theme copies**, plus a ledger that names the owner of every point that is still lost.

**Arguments:** `$ARGUMENTS` (trimmed). First token that looks like a domain = the store. `audit-only` stops after the audit. `safe-only` skips the moonshot branch. `verify` checks the live store against the last run's budget (Step 6). Other tokens that start with `/` or `http` are extra URLs to audit.

## The stance

Work as if 100 is reachable. Most audits stop at "apps are slow, score 62 is normal for Shopify". This one does not accept a limit until a measurement proves it:

- **"Cannot" needs a number and an owner.** A point is lost for good only when a subtraction run shows what costs it (for example "blocking `klaviyo.com` gives +6 on product") and the owner is outside the theme. Then it goes into the ledger with the action that buys it back.
- **Chase points, not checklists.** The score is arithmetic: TBT 30, LCP 25, CLS 25, FCP 10, Speed Index 10. Each round goes after the metric that loses the most points.
- **No fake wins.** No user-agent sniffing, no "delay all scripts until interaction", no hiding content from the test. The same code must be faster for a person on a slow phone.
- **Honest numbers.** Report the median and the range, say what was measured where (live or preview), and never present a field claim on the day of the change.

`references/principles.md` holds these rules in full. Every agent reads it first.

## Who does what

A full run makes some hundreds of Lighthouse runs, reads the whole theme and edits dozens of files. That does not fit in one context, so agents do the work and the main conversation coordinates:

```
Main conversation (you)      preflight, start orchestrators, relay results, ask the user
├─ Audit orchestrator        measure → attribute → experiments → specialists → plan
│   ├─ Lens specialists ×9   lcp, inp, cls, apps, delivery, server, navigation, quality, moonshot (read-only)
│   └─ Skeptic               attacks the plan before it is final
└─ Fix orchestrator          branch → waves → paired A/B measurement → keep or revert → next round
    ├─ Implementers          one per task batch, each owns separate files
    └─ Skeptic               attacks the diff: broken features, fake wins, accessibility
```

Subagents cannot ask the user anything. So everything that needs the user (store access, secrets, theme slots, a repo that is behind live, uncommitted changes) is settled in Step 1, before the first agent starts.

**Your job in the main conversation is small on purpose:** run the preflight, start the orchestrators, wait, relay. Do not read theme code, run Lighthouse or edit files yourself. The orchestrators keep all working state in `.cwv/`, so a run can resume.

**Different models, when you can choose.** A model is bad at seeing its own mistakes. If the harness lets you pick a model for a subagent (or delegate to another provider), give each Skeptic a different model from the one that wrote the plan or the code, and use the strongest model for the orchestrators and the moonshot specialist. If you cannot choose, run the Skeptic as a fresh agent with no shared context.

## Paths you pass to agents

- `SKILL_DIR`: this skill's base directory (absolute path, shown when the skill loaded).
- `PROJECT_DIR`: the theme repo root (the current working directory).
- `RUN_DIR`: `<PROJECT_DIR>/.cwv`.

## Step 0: Check state and resume

Look at `.cwv/` with `ls` only. If `preflight.md` exists, read it.

| What exists | Go to |
|---|---|
| nothing, or no `preflight.md` | Step 1 |
| `preflight.md`, no `audit.md` | Step 2 (the audit orchestrator resumes from its files) |
| `audit.md`, no `report.md` | Step 3, then Step 4 (the fix orchestrator resumes open tasks) |
| `report.md` | Step 5 (present it; ask if the user wants a new run. A new run moves `.cwv/` to `.cwv-<date>/` first and adds `.cwv-*/` to `.git/info/exclude`) |

Rules for a resume:

- **New arguments replace the old scope.** If this call has `audit-only`, `safe-only` or neither, write that into the `Scope` line of `preflight.md` before you continue. A run that stopped as `audit-only` and is called again with no scope word goes on to Step 4.
- **The scope in the file is the law.** `audit-only` in `preflight.md` and no new argument: stop after Step 3, also on a resume.
- If `PLAN.md` has `blocked: <question>` tasks, ask those questions now. Write each answer under `User notes` and set the task back to `open`.
- If the preflight is more than a day old, run its checks 3, 5 and 8 again (tools, access, git state). Sessions and theme lists change.
- Argument `verify`: go to Step 6.

## Step 1: Preflight (the only step that can need the user)

Do these checks yourself. They are quick, and each one can end in a question. Ask all open questions in one message.

1. **Project type.**
   - `layout/theme.liquid` + `sections/` = Liquid theme.
   - `@shopify/hydrogen` in `package.json` = Hydrogen. This skill makes the audit and the plan for Hydrogen and stops (scope becomes `audit-only`; tell the user). Agents follow `references/hydrogen.md`.
   - Neither: ask if you must pull the live theme into this folder (`shopify theme pull`).
   - No `.git`: ask to run `git init` and make a first commit of the files as they are. Without git there is no fix phase.
   - **Build step.** If `package.json` has a build script that writes into `assets/` (Vite, webpack, Tailwind, esbuild), record the command and the source folder. Implementers then edit and commit the sources only, and the fix orchestrator runs the build one time after each wave and commits the outputs.
2. **Store.** Take the domain from the arguments, else from `shopify.theme.toml`, else ask.
3. **Tools.** Run `bash <SKILL_DIR>/scripts/setup.sh`. It needs Node 22.19 or later and Chrome. It installs Lighthouse and puppeteer-core into `~/.cache/shopify-cwv/tools` (not into the repo) and starts Chrome one time as a check. Then run `node <SKILL_DIR>/scripts/selftest.mjs`. Both must pass for a measured run. If setup cannot pass (no network for the install, no Chrome) and the user wants a code-only audit, continue in mode `static`: `theme-scan.mjs` needs only Node. Write `Tools dir: none` and the reason.
4. **Secrets file.** Secrets never go into the chat, a command line or a file in the repo. If the run needs one (a locked storefront, a CrUX key, a Theme Access token), give the user this to run in their own terminal, then pass the path to every script as `--secrets <file>`:
   ```sh
   mkdir -p ~/.config/shopify-cwv && cd ~/.config/shopify-cwv
   printf 'CWV_STORE_PW=<storefront password>\nCRUX_API_KEY=<key>\n' > <store>.env && chmod 600 <store>.env
   ```
   If the user pastes a secret into the chat anyway, write it to that file yourself, set mode 600, and do not repeat the value.
5. **Access.** Run `bash <SKILL_DIR>/scripts/cli.sh theme list --store <store> --json` (with `CWV_SECRETS=<file>` in front when there is a secrets file) with a 30-second timeout (with no session it opens a login prompt and waits; a timeout means "not logged in"). Set the mode:
   - `full`: the CLI lists themes. Agents can duplicate the live theme and push to unpublished copies.
   - `live-only`: no CLI access, but the storefront URL opens. The audit is complete. The fix phase is limited (see the table below).
   - `static`: no URL opens. Code-only audit. Every finding stays a hypothesis.

   Not logged in: ask the user to run `shopify auth login` in their terminal and wait (then run the list command again as the check), or to put a Theme Access password in the secrets file as `SHOPIFY_CLI_THEME_TOKEN` (collaborators without a staff login use this). Do not ask for a token in chat.
6. **Theme slots** (mode `full`). A full run makes three unpublished copies: baseline, work, moonshot (`safe-only`: two; `audit-only`: one). Count the themes in the list (`… theme list --store <store> --json | node <SKILL_DIR>/scripts/cli-json.mjs themes` gives `[{id, name, role}]` on every CLI version). Most plans allow 20 themes. If fewer slots are free than the run needs, ask now: the user deletes old themes, or you lower the scope, or the run uses development themes in place of copies (`references/measurement.md` section 3; they use no slot, but they are removed after some days). Record old `cwv-*` copies from earlier runs and ask if they can go.
7. **Storefront lock** (skip when the tools are not installed or the user says the store is not reachable: mode `static`). Open `https://<store>/` in the probe: `node <SKILL_DIR>/scripts/probe.mjs --url https://<store>/ --out .cwv/measure/preflight-home.json --interactions none`. If `problems` says "password page", the store is locked: the user adds `CWV_STORE_PW` to the secrets file. A locked store has no public visitors, so it has no field data; say so.
8. **Git.** `git status --porcelain` (ignore `.cwv/`). If there are uncommitted changes, stop and ask. Do not stash or commit them yourself. Add `.cwv/` and `.cwv-*/` to `.git/info/exclude`.
9. **Repo against live** (mode `full`). The merchant edits the theme in the admin, so the repo can be behind. Pull the live theme into a temporary folder outside the repo and compare the code folders:
   ```sh
   LIVE="$(mktemp -d)" && bash <SKILL_DIR>/scripts/cli.sh theme pull --store <store> --theme <live_id> --path "$LIVE" && \
   diff -rq "$LIVE" . -x .git -x .cwv -x node_modules | grep -E '(layout|snippets|blocks|assets|locales)[/:]|(sections|templates)[/:].*\.liquid|config(/|: )settings_schema\.json|^Only in [^:]*: (layout|sections|snippets|blocks|assets|locales|customers)$'
   ```
   (This compares the code: Liquid, assets, locale files and the settings schema.) "Only in …" lines are files that exist on one side only; they count. If code files differ, ask: **(a)** `sync`: bring the live code into the first commit of the work branch (recommended: the audit then reads, and the fixes sit on, what visitors get); **(b)** continue with the repo as it is (a later merge will also ship the repo's other differences); **(c)** stop. JSON templates and `config/settings_data.json` always differ (they are merchant content): do not sync them and do not ask about them.
   On answer (a), do the sync **now, before the audit**, so that every later step reads the code that live renders: `git checkout -b cwv/<date>`; copy the differing and the live-only files of `layout sections/*.liquid templates/*.liquid snippets blocks assets locales config/settings_schema.json` from `$LIVE` into the repo; `bash <SKILL_DIR>/scripts/commit-task.sh "sync theme code with the live theme <id>" <files>`. Record the sha as `Sync commit` in the preflight. With a build step, the synced `assets/` outputs can differ from what the sources build: say so to the user and record it under `User notes`.
10. **Tell the user what the run does to the store**, in two lines: it makes unpublished theme copies named `cwv-*`; it loads storefront pages some hundreds of times and adds products to a test cart a few times (no checkout, no order). Page-view events from these loads can show in analytics. The live theme is never changed.

Then write `.cwv/preflight.md`:

```
Store: <domain>            Project: liquid | hydrogen
Mode: full | live-only | static
Scope: full | audit-only | safe-only
Tools dir: <path>          Secrets file: <path> | none     (keys in it: CWV_STORE_PW, CRUX_API_KEY, …: names only)
Storefront locked: yes | no
Live theme: <id> "<name>"  Free theme slots: <n>   Old cwv-* copies: <ids or none>
Build: none | <command> (sources: <dir>; outputs tracked by git: yes | no)
Repo vs live: same | differs: <n files>; decision: sync | keep repo      Sync commit: <sha> | none
Date: <YYYY-MM-DD>         Base branch: <branch>   Base commit: <sha>
User notes: <apps, sections or features that must not change; answers to questions>
```

What each mode gives:

| Mode | Audit | Fix phase |
|---|---|---|
| `full` | complete, with experiments and preview baselines | all tiers, every wave measured A against B on theme copies, rounds until the stop rule |
| `live-only` | complete on live (no preview baselines, no Liquid profile) | one round, tier A tasks only, checked with theme check and code review. Every result says "not measured". Tier B and C stay in the plan as "not applied: cannot be verified" |
| `static` | code only; every finding is a hypothesis | the same as `live-only` |

## Step 2: Run the audit orchestrator

Spawn one `general-purpose` agent (strongest model available):

> You are the Core Web Vitals audit orchestrator. Read `<SKILL_DIR>/agents/audit-orchestrator.md` and follow it exactly.
> SKILL_DIR: `<SKILL_DIR>` · PROJECT_DIR: `<PROJECT_DIR>` · RUN_DIR: `<PROJECT_DIR>/.cwv`
> You cannot ask the user anything. Record open questions in the audit. Change no theme code.
> Return only the audit summary described in the brief.

Tell the user in one line that the audit is running and that it can take one to three hours (Lighthouse runs one at a time). Then wait. Do not start audit work of your own.

When it returns, check that `.cwv/audit.md`, `.cwv/PLAN.md` and `.cwv/ledger.md` exist. If the orchestrator stopped early, say what it reported and start it again; it resumes from its files.

## Step 3: Show the audit and continue

Give the user the audit summary as returned (scores per template, the ledger, the top causes, the plan size, what the moonshot branch will change). Keep it short; `.cwv/audit.md` has the detail.

- Scope `audit-only`: stop here.
- Otherwise **continue to Step 4 in the same turn.** The user asked for the fixes; an approval pause is not necessary because nothing touches the live theme and every change is one revertable commit. Stop only if the audit reports a blocker that needs the user.

## Step 4: Run the fix orchestrator

Check `git status --porcelain` again (ignore `.cwv/`). Then spawn one `general-purpose` agent (strongest model available):

> You are the Core Web Vitals fix orchestrator. Read `<SKILL_DIR>/agents/fix-orchestrator.md` and follow it exactly.
> SKILL_DIR: `<SKILL_DIR>` · PROJECT_DIR: `<PROJECT_DIR>` · RUN_DIR: `<PROJECT_DIR>/.cwv`
> The git working tree was clean when you started. You cannot ask the user anything: when a task needs a decision, mark it `blocked: <question>` and continue with the others.
> Return only the final report described in the brief.

Tell the user that implementation is running and how long it can take, from the plan size and `references/measurement.md` section 11: about 1.5 to 3.5 hours for each round in mode `full` (every wave is measured against the baseline), usually 2 to 4 rounds, 8 at most. Then wait. If it stops early, start it again; it resumes from `PLAN.md`.

## Step 5: Hand back

Relay the final report (`.cwv/report.md`):

- before and after per template: median score with range, and each metric;
- the ledger: every point still lost, its owner, and the action that buys it;
- the branches and the unpublished preview themes (links), safe and moonshot;
- **actions only the merchant can take** (turn off an app embed, move a tag to Customer Events, remove an app), each with its measured gain;
- what was not verified and why;
- how to publish (the user does this), and that field data needs about 28 days of visits to show the change;
- the theme copies to delete, and `/shopify-cwv verify` for the check after the publish.

If tasks are `blocked` on a question, ask now. After the answer, write it under `User notes`, set the tasks to `open` and run Step 4 again; the orchestrator picks up only open tasks.

## Step 6: Verify after the publish (argument `verify`)

Needs `.cwv/budget.json` from a finished run. Spawn one `general-purpose` agent:

> You are the Core Web Vitals verifier. Read `<SKILL_DIR>/agents/fix-orchestrator.md`, section "Verify after publish", and follow it.
> SKILL_DIR, PROJECT_DIR, RUN_DIR as above. Change nothing. Return only the verify summary.

Relay the result: live scores against the budget, each line pass or fail, and field data if 28 days have passed.

## Hard limits

`references/principles.md` rule 5 is the one source. In short: the live theme is read-only; nothing is published; no change to store data, apps or admin settings; no commit on the base branch; `.cwv/` is never committed; secrets stay in the secrets file. Three scripts enforce this: `scripts/cli.sh` is the only way to call the Shopify CLI (it refuses publish, delete and every live flag), `scripts/safe-push.sh` is the only way to push to the store (it refuses the live theme and any theme not named `cwv-*`), and `scripts/commit-task.sh` is the only way to commit (it refuses the base branch).

## Files in this skill

- `agents/audit-orchestrator.md`: measurement, attribution, experiments, specialists, plan.
- `agents/specialist.md`: the brief for each read-only lens specialist.
- `agents/fix-orchestrator.md`: branches, waves, keep-or-revert, rounds, moonshot, report, verify.
- `agents/implementer.md`: the brief for each implementer.
- `agents/skeptic.md`: the brief for the plan review and the diff review.
- `references/principles.md`: rules every agent reads. Evidence, honesty, safety, no fake wins, the stop rule.
- `references/measurement.md`: the tools, live and preview themes, the score arithmetic and budgets, the experiments, the run budget.
- `references/findings-format.md`: finding and task format, tiers, the ledger, the report.
- `references/lcp.md`, `inp.md`, `cls.md`: diagnosis by subpart and the Liquid fixes.
- `references/apps-and-third-parties.md`: naming, pricing and taming apps, pixels and tags.
- `references/delivery.md`: CSS, JavaScript, fonts and images on the Shopify CDN.
- `references/server-and-liquid.md`: TTFB, streamed HTML, Early Hints, Liquid render cost.
- `references/navigation.md`: speculation rules, bfcache, view transitions.
- `references/quality.md`: the other three Lighthouse categories (accessibility, best practices, SEO).
- `references/moonshot.md`: the unconventional playbook for the last points.
- `references/hydrogen.md`: the Hydrogen audit map.
- `references/sources.md`: the primary sources to re-check a fact.
- `scripts/`: `setup.sh`, `selftest.mjs`, `lh-median.mjs` (scores, paired A/B), `probe.mjs` + `page-probe.js` (attribution and the function check), `shot-diff.mjs` (visual check), `theme-scan.mjs`, `field.mjs`, `cli.sh` (the guarded Shopify CLI) + `cli-json.mjs` (reads its JSON on every CLI version), `safe-push.sh`, `commit-task.sh`, `lib.mjs`, `app-signatures.json`. With `--out`, each prints a short summary; the data is in the file.
