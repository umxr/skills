# skills

Claude skills by [@umxr](https://github.com/umxr).

| Skill | What it does |
|---|---|
| [`hig-review`](skills/hig-review/SKILL.md) | Reviews an iOS app's entire UI and interactions against Apple's Human Interface Guidelines, proposes brand-preserving changes for your approval, then implements them with subagents. |
| [`inspect`](skills/inspect/SKILL.md) | Inspects a whole codebase — single project, monorepo or polyglot. Writes a reusable `CONTEXT.md` (layout, how the pieces connect, build/run/test, config, gotchas) and a complete, evidence-backed `CODEBASE_REPORT.md` of what looks wrong. |
| [`ios-splash`](skills/ios-splash/SKILL.md) | Designs and builds an iOS launch experience: a compliant static launch screen plus a short animated splash that hands off seamlessly into the first screen. SwiftUI and UIKit first, with recipes for Expo, bare React Native, Flutter and Capacitor. |
| [`shopify-cwv`](skills/shopify-cwv/SKILL.md) | Audits a Shopify theme store for Core Web Vitals with real measurements (Lighthouse medians, an in-page probe, field data), prices every app by subtraction, then implements the fixes with subagents on unpublished theme copies and re-measures in rounds toward a Lighthouse score of 100. |
| [`skill-panel`](skills/skill-panel/SKILL.md) | Refines one skill with a panel of three models (Claude Opus, Claude Fable, Google Gemini): the panel builds a scoring rubric for that skill and freezes it, then reviews in rounds while an editor agent verifies and fixes each defect, until every model gives 10 out of 10 on every metric in one round. |
| [`security-audit`](https://github.com/cloudflare/security-audit-skill/tree/main/skills/security-audit) | Cloudflare's source-first security audit: recon, coverage-led hunting, independent validation, and structured findings. Pulled from upstream (see [Upstream skills](#upstream-skills)). |

## Install

**Claude Code (all projects):**

```sh
git clone --recurse-submodules https://github.com/umxr/skills ~/src/umxr-skills
mkdir -p ~/.claude/skills
cp -RL ~/src/umxr-skills/skills/hig-review ~/.claude/skills/
```

Replace `hig-review` with any skill name from the table. Use `-L` so `cp` follows the symlinks that upstream skills use.

**Claude Code (one project):** copy `skills/<skill-name>` into the project's `.claude/skills/` directory.

**Claude apps:** zip the `skills/<skill-name>` folder and upload it under Settings → Capabilities → Skills.

## Usage

```
/hig-review                     # whole app
/hig-review onboarding checkout # specific flows
```

```
/inspect                        # whole repo, general inspection
/inspect services/api           # one path
/inspect reconciliation logic   # whole repo, deep-dive on a focus
```

```
/ios-splash                     # inspect the app and propose a concept
/ios-splash logo draw-on        # build a specific concept
```

```
/shopify-cwv my-store.myshopify.com              # audit, fix, re-measure
/shopify-cwv my-store.myshopify.com audit-only   # audit and plan, no code change
/shopify-cwv my-store.myshopify.com safe-only    # no moonshot branch
/shopify-cwv verify                              # after you publish: live store against the run's budget
```

```
/skill-panel skills/my-skill                 # rounds until all three models give 10 on every metric
/skill-panel skills/my-skill max-rounds 4    # stop after four scored rounds
```

`hig-review`, `shopify-cwv` and `skill-panel` only run when you invoke them (`disable-model-invocation: true`), because a full run is long and expensive.

### Flow

The heavy work runs in agents, so your main conversation stays light. It only coordinates and asks for your approval.

1. **Review.** A review orchestrator agent inventories every screen, fetches the current HIG and takes simulator screenshots. Then it sends five area specialists in parallel (structure, interaction, visual, accessibility, platform), and each one reviews the whole app through its lens. The orchestrator merges their findings into one plan. All working state goes to `.hig-review/`, so a run can resume if interrupted.
2. **Propose.** The main conversation presents the planned changes, any brand decisions it needs from you, and what it's deliberately leaving alone. Then it waits. This step stays in the main conversation because subagents can't ask you questions.
3. **Implement.** After you approve (or amend the plan), an implementation orchestrator creates a `hig-fixes/<date>` branch and implements in waves (tokens → components → screens), with parallel implementers that each own separate files.
4. **Verify.** The implementation orchestrator runs typecheck, lint and tests, and compares before and after simulator screenshots when the app can run. The main conversation relays its short report.

Nested agents need Claude Code's default spawn depth (`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` of 2 or more). With nesting turned off, the orchestrators do the specialist and implementer work themselves, one step at a time.

### How `/inspect` works

1. **Inventory.** A bundled, standard-library-only script (`scripts/inventory.py`) maps the repo in seconds. It finds languages and size, workspaces (pnpm/npm/yarn/bun, Turborepo, Nx, Lerna, Rush, Cargo, Go, uv, Gradle, Maven, Bazel), every package, and the internal dependency graph. It flags cycles, workspace globs that match nothing, crates or modules left out of their workspace, version drift, build/ship risks (missing lockfiles, `tsc` with no tsconfig, Docker `COPY . .` with no `.dockerignore`, CI that skips a language), possible secrets (masked) and git churn.
2. **Inspect.** Claude reads each unit: purpose, entry points, dependencies, env vars, tests. On large repos, parallel subagents do this (`agents/unit-inspector.md`).
3. **Connect.** A cross-cutting pass traces real request paths and checks the contracts between units. It also checks whether the repo actually builds as committed, sometimes by running a build in a throwaway copy. Apart from the files below, the repo is never modified.
4. **Write it down.** Two files at the repo root, neither committed:
   - **`CONTEXT.md`** holds the durable understanding: layout and dependency graph, how requests flow, build/run/test commands and whether they work, env vars, conventions and gotchas, a glossary, a reading order, and a dated "Known issues" snapshot linking to the findings. Larger monorepos also get a `CONTEXT.md` in each substantive package, with the root file as the map. Keep it, commit it, or point your `CLAUDE.md`/`AGENTS.md` at it so future sessions start with the context. Claude offers to add that pointer.
   - **`CODEBASE_REPORT.md`** holds the complete findings, not abridged. It has a TL;DR ending in "Fix first", then one entry per finding with location, evidence (including what was confirmed by running in a throwaway copy) and a fix, plus the focus deep-dive and anything not covered. Secret values are always masked, and a bundled check (`scripts/check_secrets.py`) verifies no file leaks any part of one before Claude replies.

   The chat reply stays short: the TL;DR, what to fix first, and the file paths.

### How `/ios-splash` works

It treats the launch as two layers. The **launch screen** is drawn by the system before the app runs: static, cached, and per Apple's guidelines plain and near-identical to what comes next. The **splash** is the app's own first second, where the animation lives. The skill makes the last frame of the first match the first frame of the second, then ends the animation on the real first screen.

1. **Inspect.** Stack, deployment target, current launch config, the first screen, brand assets and startup work.
2. **Choose one concept** from the brand (settle and reveal, shape reveal, travel to place, draw-on, assemble, symbol effect, bloom), or build only the launch screen when a splash wouldn't suit the app.
3. **Build both layers.** `UILaunchScreen` or a storyboard, then the splash: cold launch only, dismissed when the intro has played and the app is ready (with a cap), Reduce Motion and dark mode handled, hidden from VoiceOver.
4. **Verify** on a simulator when there is one (fresh install, frame-by-frame recording, dark mode, Reduce Motion) and report what still needs a device.

Unlike `hig-review`, Claude can pick this skill up without the slash command when you ask for a splash or launch screen.

## Upstream skills

Some skills come from other repos. This repo does not keep a copy of them. Each upstream repo is a git submodule in `vendor/`, and `skills/<skill-name>` is a symlink into it.

| Skill | Source |
|---|---|
| `security-audit` | [cloudflare/security-audit-skill](https://github.com/cloudflare/security-audit-skill) (MIT) |

Dependabot checks the submodules each week and opens a PR when an upstream skill changes. To pull the latest versions by hand:

```sh
git submodule update --init --remote
git add vendor && git commit -m "Update upstream skills"
```

## Layout

```
skills/<skill-name>/
  SKILL.md          # core instructions (loaded when the skill runs)
  references/       # detail loaded only when needed
  agents/           # subagent briefs
  scripts/          # bundled helpers
evals/<skill-name>/ # test cases, kept outside the skill so installs stay clean
evals/run.sh        # runs a skill's evals with `claude plugin eval`
```

See [evals/README.md](evals/README.md) for running the tests.
