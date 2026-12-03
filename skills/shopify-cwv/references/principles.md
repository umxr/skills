# Principles (every agent reads this first)

## 1. The goal and the stop rule

Target, per audited template (home, product, collection at minimum), mobile and desktop:

- Lighthouse performance **100** (median of 5 runs).
- Field p75 "good": LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 (Google's published limits).
- **Stretch field targets of this skill** (our own bar, not a platform limit): LCP ≤ 1.8 s, INP ≤ 100 ms, CLS ≤ 0.02, and 90 % of visits "good" on each metric. Report against both.
- Accessibility, Best Practices and SEO never go down, and their theme-owned failures are fixed.

**The stop rule (the only one; other files point here).** The fix rounds stop when the first of these is true:

1. every core template has a median of 100 on mobile and on desktop; or
2. two rounds in a row each gained less than 1 weighted point (home 17 %, product 40 %, collection 43 %) on mobile **and** less than 1 on desktop; or
3. round 8 is complete.

The report says which rule stopped the run. After the stop, every lost point is in the ledger in one of three classes:

- **owned by someone else, with a price:** a subtraction run names the owner and the action that buys the point back;
- **theme-owned, not solved:** say what was tried and what the next attempt is. Do not call this "the platform";
- **not priced:** below the measurement gate. Say so.

"Shopify is slow" and "apps are heavy" are not owners. `klaviyo.com: 5.8 points on product (subtraction, 3 runs)` is an owner.

## 2. Evidence ranks

| Evidence | What it is | What it can prove |
|---|---|---|
| Field data (CrUX, Shopify Web Performance) | real users, 28 days, p75 | that users have a problem, and on which template and element |
| Lighthouse median (`lh-median`) | throttled lab load, 5 runs | the score, the points lost, a before/after difference |
| Probe (`probe.mjs`) | one throttled session | which element, section, script and app causes it; interactions; that a feature still works |
| Liquid profile, Server-Timing | server render time | where TTFB goes |
| Static scan, code reading | source patterns | a hypothesis only |

Rules:

- Measure first. Do not open a theme file until a measurement points at it. A static finding in a section that no audited template renders is dropped.
- A static finding is a hypothesis until a measurement agrees. Say "likely" and name the measurement that would confirm it.
- One probe session is a lab observation. It is not field data.
- Field and lab answer different questions. Do not expect them to match. Missing field data is "unavailable", never "pass".
- Never claim a field improvement on the day of a change. CrUX needs new visits (28-day window).
- Attach no generic savings ("saves 300 to 800 ms"). Give the measured subpart or the measured subtraction.
- Put the source on every number: tool, URL, live or preview, mobile or desktop, runs.

## 3. Numbers are medians under stated conditions

- Lighthouse scores move 5 to 10 points between single runs. Use 5 runs for mobile baselines and finals, and 3 for experiments, waves and desktop (the desktop preset has no CPU slowdown and a fast network, so it varies less; when a desktop set is `unstable`, run 5). Report median and range.
- One measurement at a time on the machine. The scripts hold a lock, so a second script waits; do not work around the lock.
- Compare like with like: same URL, same form factor, same theme kind (preview against preview), same machine, **same minutes**. For every before/after, use the paired mode (`lh-median.mjs --query <A> --vs-query <B>`): it runs A and B in turn, so both see the same machine load and network.
- Preview themes are not streamed and do not get cached Early Hints, so a preview is slower than live for the same code. A preview number is for comparison. A live number is for the absolute truth. Never add a preview delta to a live score.
- A difference smaller than the run-to-run range is not a result. Run more, or say "no measurable change".
- **Total and step.** A work copy holds all kept changes, so "work against baseline" is the total. A new change is judged, and reported, on its step: the total now minus the total at the last kept step (`lh-median.mjs --prev`). A change that lowers the score is a regression also when the total is still above the baseline. A verdict of "not decided" (too few valid runs) is never a pass: measure again.
- A run proves something only about the theme that rendered it. Pass `--expect-theme <id>` on every preview run.

## 4. No fake wins

These raise a lab score and do nothing, or harm, for real users. Do not add them. If the theme has them, removing them is a task.

- Detecting Lighthouse, PageSpeed or GTmetrix (user agent, viewport, headless signals) and serving a lighter page.
- A global "delay every script until the first scroll or tap". It moves all the work into the first interaction, so field INP gets worse, and analytics lose bounce visits.
- Hiding the real LCP element from the test, or painting a fake large element first.
- Lazy-loading everything, including content in the first viewport.
- `content_for_header` string replacement to defer app scripts. It is not supported and turns streamed HTML off.
- "Speed booster" apps. They add JavaScript to remove JavaScript.

What is allowed, and how it differs: a **facade** for one widget. The widget's script loads when the visitor shows intent for *that widget* (clicks the chat button, opens the reviews tab, scrolls the widget into view), the control is visible and gives instant feedback, and nothing else waits on it. The moonshot rule "no JavaScript before the first interaction" means the page *needs* none to render and to work (native HTML does the job); it does not mean a script queue that fires on the first tap.

Test for any trick: would a person on a mid-range phone on 4G notice the page is faster, with every feature still there? If not, it is fake.

## 5. Safety (the one list of hard limits)

- The live theme is read-only. Work on a git branch and on unpublished theme copies named `cwv-*`. Never use `--live`, `--allow-live`, `--publish` or `shopify theme publish`. **Call the Shopify CLI only through `scripts/cli.sh`** (it refuses those flags and commands, and it adds the Theme Access token from the secrets file without running the file as shell code). **Push to the store only with `scripts/safe-push.sh`.** It refuses the live theme and every theme this skill did not make.
- **Commit only with `scripts/commit-task.sh`.** It commits only the named files (safe with parallel agents) and refuses the base branch. One task = one commit, so each can be reverted alone. No AI attribution lines.
- Theme data (`templates/*.json`, `sections/*.json`, `config/settings_data.json`) is merchant content. The repo copy is often older than the store. Never push it from the repo. To change it on a copy: pull that file from the copy, edit, push with `CWV_PUSH_DATA=1`, and keep it out of the code commits (see `measurement.md` section 3).
- Do not change store data, app settings in admin, or Customer Events. Write these as merchant actions with the measured gain.
- Do not edit `content_for_header`, and do not wrap it in a filter, `if`, `capture` or a snippet.
- Keep every feature working: menu, search, variant change, add to cart, cart drawer, filters, checkout buttons, consent, analytics events. A faster page that sells less is a failure. "Working" is measured: the probe's `interaction_replay` must show the same `status` and `effect.signature` for each step as on the baseline, and the cart count must change by the same amount.
- Keep accessibility: focus order, keyboard use, labels, reduced motion, contrast. Replacing JavaScript with native HTML (`<details>`, `<dialog>`, popover) must not remove a label or a focus trap that was there.
- Keep the design. Tier A changes must give `verdict: same` in `shot-diff.mjs`. Tier B changes can differ only where the task says. Visible changes belong to the moonshot branch.
- Secrets live in the user's secrets file and reach scripts with `--secrets <file>`. Never write a password, token or API key into a command line, a file in the repo, `.cwv/`, a commit or a report.
- `.cwv/` is never committed.
- If a change regresses a metric or breaks an interaction, revert it. Do not stack a second change on top to hide it.

## 6. What the theme controls and what it does not

| Owner | Examples | What we can do |
|---|---|---|
| Theme | Liquid, CSS, JS, fonts, images, section order, theme app-block placement | fix it |
| Merchant | which apps and app embeds are on, tags in Customer Events, content (hero image, video, carousel), consent tool | propose with a measured price; apply on the moonshot theme copy where it is theme data |
| App vendor | how an app loads its code | tame around it (facade, reserve space, placement); else propose removal or a native replacement |
| Platform | `content_for_header` scripts (Shop Pay, analytics, pixels manager, perf-kit), response headers, CDN, checkout pages | measure the floor; do not fight it; do not render features the page does not use |

## 7. Writing findings and reports

- Lead with the change, as a verb: "Move `base.css` above `content_for_header`", not "Consider improving CSS delivery".
- Be specific: file and line, selector, section, URL, bytes, milliseconds, points.
- Give the expected gain anchored to the measurement: "LCP load delay 970 ms toward under 100 ms; LCP is 2.2 of the 2.9 points lost on product".
- Do not list a change with no measured effect on a metric, a point or a byte on an audited page.
- Say when something is already good. Do not invent work.
- Do not present a threshold you chose as a platform limit. Cite the published limit, or say it is this audit's judgement.
- Plain words for the user: no "subagent", "gate", "wave" or "lens" in the audit summary or the report.
