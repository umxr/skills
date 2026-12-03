# Findings, tasks, the ledger and the report

## Finding (specialists write these to `<RUN_DIR>/findings/<lens>.md`)

```
### <LENS>-<n>: <verb + the change, one line>
- Templates: home | product | collection | all | <url>
- Metric: LCP (load delay) | LCP (render delay) | TBT | CLS (load | scroll | interaction) | INP (<interaction>) | FCP | SI | TTFB | bytes
- Evidence: <file in .cwv/measure> → <the number>. <second source if any>.
- Cause: <element / section / script / app>, at <file:line> (read and confirmed) | "not in theme code: <owner>"
- Fix: <what to change, with the Liquid/CSS/JS in a fenced block when it is short>
- Files: <every file the fix edits>
- Expected: <metric from X toward Y; points: about N of the M lost on <template>> | "unknown until measured"
- Verify: <the exact command and the field to compare> · Verify-on: preview | live-after-publish
- Tier: A | B | C | M (see below)
- Risk: <what can break and how to check it>
- Confidence: confirmed (measured and read) | likely (one of the two) | hypothesis (static only)
```

A finding with no `Evidence` from a measurement must say `Confidence: hypothesis`. In `static` mode all findings are hypotheses.

`Verify-on: live-after-publish` is for changes whose effect a preview theme cannot show: streamed HTML, Early Hints and `preload` headers, the platform's speculation rules. Such a task is kept on a static proof (for example `theme-scan` shows no `CFH-*` issue) and the report lists it under "takes effect on the live theme".

A specialist that finds nothing wrong in its lens writes `No findings` and one line with the numbers that show the lens is healthy.

## Tiers

| Tier | Meaning | Where it goes |
|---|---|---|
| **A** | No visible or functional change (loading attributes, dimensions, dead code, Liquid render cost, and `defer` on a script **with a recorded dependency check**: the task names every inline script and file that uses the script's globals and shows that none runs at parse time, and the order among the deferred scripts is kept). `shot-diff` must say `same` | safe branch |
| **B** | Equivalent result with a small visible or behavioural difference that a visitor will not notice, or a change that can alter the CSS cascade or the order in which scripts run, where no dependency check proves it safe (CSS moved above `content_for_header`, `defer` or `type="module"` on a script whose users are not all known, metric-matched fallback font, image quality 75 in place of automatic, CSS scroll-snap in place of a slider library, a native `<details>` in place of accordion JS) | safe branch; measured alone; `shot-diff` bands explained |
| **C** | Changes content, a feature, an app or the design (remove the hero carousel, text hero, system fonts, turn off an app embed, replace review widget with metafield stars) | moonshot branch and moonshot theme copy only |
| **M** | Only the merchant can do it (admin setting, Customer Events, uninstall an app, replace a 6 MB video) | report, with the measured price |

When in doubt between A and B, choose B. Between B and C, choose C.

## Task (`<RUN_DIR>/PLAN.md`, written by the audit orchestrator)

```
# CWV plan · <store> · <date> · status: planned | in-progress | done

## Round 1
### T-001 [A] [wave 1] [status: open] Move base.css and font preloads above content_for_header
- From findings: DELIVERY-2, SERVER-1
- Files (owner): layout/theme.liquid
- Change: <precise instruction, with the code>
- Verify: paired lh-median on home/product/collection, FCP and LCP; probe: same replay signatures, no new js_errors, CLS not higher · Verify-on: preview
- Expected: base.css (9.8 KB) now arrives with the first chunk: render delay of the text LCP on home from 610 ms toward 150 ms; about 1.5 of the 3.1 points lost on home
- Result: <filled by the fix orchestrator: commit sha; "alone: step +N (noise ±M); total +T" or "wave r1-w1: step +N (noise ±M), shared with T-002, T-004"; kept | reverted: why>
```

Status values: `open`, `in-progress`, `done`, `reverted: <reason>`, `blocked: <question>`, `skipped: <reason>`, `not applied: cannot be verified` (tier B and C in `live-only` and `static` mode).

A `Result` is honest about what was measured. The number is always the **step**: what the work copy gained over its own state at the last kept step (`comparisons[].step` of `lh-median.mjs --prev`), never the total since the baseline, which holds all earlier work. One measurement covers a wave, so most tasks get the wave's step, marked as shared. Only tasks measured alone (tier B, or `Expected` of 2 points or more) get their own number. A step is a difference of two paired differences, so its noise is the sum of both; a step inside that noise is "no measurable change".

Waves keep parallel implementers out of each other's files:

1. **Wave 1, layout and head:** `layout/*.liquid` and what the head renders. One implementer owns each layout file.
2. **Wave 2, shared code:** snippets and assets that many sections use (image snippet, card snippet, global CSS/JS, fonts).
3. **Wave 3, sections and blocks:** one implementer per section file (or small group of files that belong together).
4. **Wave 4, behaviour:** interaction code (cart, variant picker, filters, search, menus), speculation rules, navigation.

Two tasks that edit the same file go to the same implementer, in order. Order inside a wave: largest `points_lost` first.

## Ledger (`<RUN_DIR>/ledger.md`)

One table per template and form factor. It must add up.

```
## product · mobile · live · lh-median 5 runs · <date>
Score: 71 (68 to 74)   →   after safe branch (preview against preview): +N   →   moonshot: +N

| Metric | Value | Metric score | Points lost |
|---|---|---|---|
| TBT | 540 ms | 0.55 | 13.5 |
| LCP | 3.4 s | 0.66 | 8.5 |
| ...

| Owner | Kind | Evidence | Price (points) | Who can remove it | Action |
|---|---|---|---|---|---|
| Theme code | theme | ceiling run: 88 → theme gap 12 | 12 | this run | tasks T-001…T-014 |
| Klaviyo | app embed | subtraction: +5.8 (3 runs, range 1.5) | 5.8 | merchant | facade on click: T-020 (tier B); or turn the embed off on product |
| Web pixels manager + perf-kit | platform | platform-floor run | 3.1 | nobody (platform) | none; do not render Shop login on product: T-023 |
| Not priced | — | below the 50 ms / 50 KB gate | ≤ 1 | — | — |
```

Prices come from subtraction runs, so they overlap and do not sum exactly; say so under the table and give the measured ceiling as the check.

After the last round, each remaining row gets its class from `principles.md` rule 1: `owned by <owner>, price N`, `theme-owned, not solved: <what was tried, what is next>`, or `not priced`.

## Audit summary (what the audit orchestrator returns, and `<RUN_DIR>/audit.md` starts with)

1. **Headline:** store, date, mode. Weighted score now (home 17 %, product 40 %, collection 43 %), mobile and desktop, median with range. Field status per metric (good / not good / unavailable).
2. **Where the points go:** the ledger in short: theme gap, app prices (top 5), platform floor.
3. **Top causes:** five to eight lines, each "cause → fix → expected gain".
4. **Plan size:** number of tasks by tier and wave; what the safe branch will change; what the moonshot branch will change and what it costs the store (features, apps, design).
5. **Merchant actions:** tier M list with prices.
6. **Open questions and limits:** what could not be measured, what was cut from the run budget, repo and live differences, invalid runs.
7. **What this run did on the store:** theme copies made (names and ids), the number of page loads and test add-to-cart actions, and the time window.

## Final report (`<RUN_DIR>/report.md`, written by the fix orchestrator)

1. **Result table:** per template and form factor: live before · preview baseline → safe → moonshot, median (range), and LCP, TBT, CLS, FCP, SI. State live or preview for each column. The gain is "preview baseline → preview result" from the paired runs. Do not add a preview delta to a live score: the live result comes only from a measurement after the publish. Add the Accessibility, Best Practices and SEO scores before and after.
2. **Did we reach 100?** Yes, or the final ledger with the owner and action for each remaining point.
3. **What changed:** tasks kept, grouped by cause, with commit ids. Tasks reverted and why.
4. **Checks:** per template: the replay table (each step, baseline status and signature against final), the cart count change, JS errors before/after, `shot-diff` verdicts with the diff image paths, theme check result, Skeptic findings and how each was closed.
5. **Merchant actions:** each with its measured price and the click path in admin. Include the `theme data (do not merge)` commits: the same change, as theme editor steps.
6. **Branches and themes:** branch names, preview links, the theme copies to delete later, and what this run did on the store (page loads, test carts, time window).
7. **Not verified:** anything that could not be measured, and why. Tasks with `Verify-on: live-after-publish`. Which stop rule ended the run.
8. **Next:** how to publish (below); `/shopify-cwv verify` after the publish; what to watch in the Web Performance report; field data needs about 28 days; the budget values from `.cwv/budget.json`.

**How to publish (part 8, always these words in substance).** The safe branch holds code only. Merge `cwv/<date>` into the branch that deploys the theme (the live theme keeps its id), or push the changed code files to a copy of the live theme and publish that copy in the admin. Do not push JSON templates or `config/settings_data.json` from the repo: they would replace the merchant's current content. Do not merge commits marked `theme data (do not merge)`; make those changes in the theme editor. Publishing the `cwv-work` copy itself is also correct when the live theme did not change since the run started (the copy has the content of that day).
