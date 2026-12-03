# Measurement on Shopify

Contents: 1 Tools · 2 Page set · 3 Live and preview themes · 4 The score arithmetic and budgets · 5 Validity checks · 6 Field data · 7 The experiments · 8 Liquid profile and Server-Timing · 9 Chrome DevTools MCP (optional) · 10 Conditions record · 11 Run budget and store traffic

All scripts are in `<SKILL_DIR>/scripts/`. With `--out`, each writes the full data to the file and prints a **short summary** to stdout (safe to read). Read parts of the data files with `jq` (or `node -e` when `jq` is not there); never print a whole file. If preflight has a secrets file, add `--secrets <file>` to every `lh-median`, `probe`, `shot-diff` and `field` command.

## 1. Tools

| Need | Command |
|---|---|
| Score, metrics, points lost, LCP subparts, script CPU by owner, bfcache blockers | `node scripts/lh-median.mjs --out <dir> --label <name> --runs 5 [--form desktop] [--query '<qs>'] [--expect-theme <id>] [--block '<pattern>']... <url>...` |
| **Before/after of two themes (use this for every comparison)** | `node scripts/lh-median.mjs --out <dir> --label <name> --runs 3 --query '<qs of A>' --vs-query '<qs of B>' --expect-theme <A id> --vs-expect-theme <B id> [--prev <kept.json>] <url>...` → `comparisons[].verdict` (B against A: the total; "not decided" when a side has fewer than 3 valid runs) and `comparisons[].step` (what changed since the last kept step: `score_delta`, `noise`, `verdict`, `worse_metrics`) |
| Record a kept step (no measurement) | `node scripts/lh-median.mjs --keep <paired summary.json> --into <kept.json>` (refuses a "not decided" page; `--decided-only` at a round end records the decided pages); pass `<kept.json>` as `--prev` on the next step |
| All four Lighthouse categories | add `--categories all` (slower; baseline and final only) |
| Element, section, app, script attribution; CLS by phase; interactions and their effect; JS errors | `node scripts/probe.mjs --url <url> --out <file> [--query '<qs>'] [--expect-theme <id>] [--form desktop] [--interactions auto\|none\|<file>] [--consent accept] [--block ...]` |
| Did the page change for the eye? | `node scripts/shot-diff.mjs --url <page url> --query-a '<qs of A>' --query-b '<qs of B>' --out <dir> --name <page> [--form desktop]` → `verdict: same \| different`, `bands`, a diff image. `--a-png <earlier .b.png>` in place of `--query-a` uses an earlier screenshot as A |
| Template → sections → files map, app inventory, static issues | `node scripts/theme-scan.mjs --theme <PROJECT_DIR> --out <file>` |
| Real-user data and 40-week history | `node scripts/field.mjs --origin https://<store> --out <file> <url>...` |
| Liquid render profile | `bash scripts/cli.sh theme profile --url <path> --store <store> --json` |
| Theme lint | `bash scripts/cli.sh theme check --path <PROJECT_DIR> --output json` |

Every Shopify CLI call goes through `scripts/cli.sh` (same arguments as `shopify`). With a secrets file: `CWV_SECRETS=<file> bash scripts/cli.sh …`. Never `source` the secrets file: it is not shell code.

**`lh-median.mjs`** writes `<label>.<form>.summary.json`. Per page: `score {median,min,max,all}`, `metric_medians`, `metric_ranges`, `points_lost` (largest first), `usable` (false when too few runs are valid: do not use that median), `unstable` (range above 8 points), `warnings`, and `median_run` with `lcp {selector, subparts_observed_ms, subpart_share}`, `script_cpu` and `long_tasks` by owner kind (`theme`, `platform`, `pixels`, `app-extension`, `third-party`, `document-inline`), `render_blocking`, `bfcache_blockers`, `third_parties`, `categories`, `other_category_failures`. Lighthouse does not give the section of the LCP element: **the section comes from the probe**. Lighthouse's LCP subparts come from the unthrottled trace, while its LCP value is simulated for slow 4G: the subpart milliseconds are small and do not add up to the LCP. Use `subpart_share` from Lighthouse and the throttled milliseconds from the probe.

**`probe.mjs`** uses applied throttling (mobile: CPU 4x and Slow 4G; desktop: no CPU slowdown, 10 Mbps / 40 ms), not Lighthouse's simulated throttling. Its times are not comparable with Lighthouse times. Use it to learn *what* and *who*, and Lighthouse to learn *how many points*. It gives:

- `lcp` with `selector`, `section`, `app_block`, `subparts`; `cls.by_phase` (`load`, `scroll`, `interaction`, `idle`; `null` = that phase did not run, `0` = it ran with no shift); `interactions` with the three INP phases; `loaf.by_owner`; `network_by_owner`; `sections`; `app_blocks`; `issues[]` with codes;
- `document.theme_id` (the theme that rendered the page) and the public `Server-Timing` entries;
- `interaction_replay[]`: one row per step with `status` and `effect`. Status values: `done`, `no effect` (the control is there but nothing happened), `not found on this page`, `skipped: …`, `error: …`. `effect` has `dom_mutations`, `requests` (fetch and XHR, telemetry removed), `state_changed` (`aria-expanded`, `<details open>`, `checked`), `url_changed_in_place` and **`signature`**, one string to compare between two themes;
- `cart.item_count_before` and `item_count_after`: the proof that add-to-cart worked.

The scroll-phase CLS is an upper limit: the probe scrolls faster than a person, so late content (recommendations, lazy sections) moves more of the screen. Find the cause, then confirm with field CLS.

**The interaction file.** `--interactions auto` tries the selectors of the common themes (Dawn family, Horizon). When a step that the page has shows `not found`, write `RUN_DIR/measure/interactions.json` with the theme's real selectors and use it for every later probe (audit, waves, Skeptic). Absent file = `auto`. Format: an array of steps, in order, steps that can leave the page last:

```json
[{ "name": "open-menu", "click": "button.nav-toggle" },
 { "name": "close-menu", "key": "Escape", "after": "open-menu" },
 { "name": "search-type", "type": "input[name=q]", "text": "sh", "after": "open-search" },
 { "name": "add-to-cart", "click": "form[action*='/cart/add'] [type=submit]", "may_navigate": true }]
```

The probe blocks the collection endpoints of analytics and ad tags during the replay, so the test add-to-cart does not reach the merchant's reports. The tag scripts still load and run.

## 2. Page set

Always: **home, one product, one collection.** Shopify weights them 17 % / 40 % / 43 % for its own theme score; use the same weights for one summary number.

Add when they exist and matter: cart page, search results, a content page, a blog article, and the top landing pages by traffic. Add any URL the user gave.

Choose real URLs, not empty ones:

- Product: the one with the most traffic if you have field data. Else take two: one with many variants and media (worst case) and one typical. `https://<store>/products.json?limit=250` lists handles, variants and images (it can be turned off; then read the sitemap).
- Collection: the largest one that is in the main menu, not `/collections/all`.
- If ShopifyQL is available (section 6), take the top `page_path` rows by `page_loads` for each `page_type`.

Each template has its own JSON file, so two products can use different templates (`product.json`, `product.bundle.json`). Check the template in the page source (`Shopify.theme`, `template` classes) and cover each product template that has traffic.

## 3. Live and preview themes

| Run on | Use for | Limits |
|---|---|---|
| Live URL | absolute numbers, streaming and Early Hints checks, the ledger, the experiments | cannot show unpublished fixes |
| Preview of an unpublished theme | before/after comparison of code | not streamed; no cached Early Hints; colder cache; so it is slower than live for the same code |

So compare **preview against preview**: a baseline copy of the live theme against a work copy with the fixes, measured in turn in the same minutes.

```sh
# The live theme id (cli.sh = the shopify command with guards)
bash scripts/cli.sh theme list --store "$STORE" --json | node scripts/cli-json.mjs live     # → {id, name, role}
# Baseline copy = the live theme as it is now (content and settings included)
bash scripts/cli.sh theme duplicate --store "$STORE" --theme <live_id> --name "cwv-baseline-<date>" --json --force | node scripts/cli-json.mjs theme
# Work copy = a copy of the BASELINE copy, not of live. Live can change between the two commands
# (the merchant edits, an app updates). Then the only difference between A and B is our code.
bash scripts/cli.sh theme duplicate --store "$STORE" --theme <baseline_id> --name "cwv-work-<date>" --json --force | node scripts/cli-json.mjs theme
# Push changed code files to the work copy. This is the only push command agents use.
bash scripts/safe-push.sh "$STORE" <work_id> <PROJECT_DIR> <file> [<file> ...]
```

Record every copy in `RUN_DIR/themes.json` (`{ "live": id, "baseline": id, "work": id, "moonshot": id }`) as soon as it exists.

Check a CLI command with `--help` when it fails; flags change between CLI versions.

**No free theme slot.** If `duplicate` fails because the store is at its theme limit (or the preflight chose this path), do not delete anything. Use development themes, which use no slot. Pull the live theme one time into a folder outside the repo (`cli.sh theme pull --store "$STORE" --theme <live_id> --path <live_dir>`). Then:

- baseline: `bash scripts/cli.sh theme push --store "$STORE" --development --development-context cwv-baseline --path <live_dir> --json | node scripts/cli-json.mjs theme`;
- work: copy `<live_dir>` to `<work_dir>`, copy the changed code files of the branch over it, and `bash scripts/cli.sh theme push --store "$STORE" --development --development-context cwv-work --path <work_dir> --json` after each wave.

Record both ids in `themes.json` with `"kind": "development"`. Everything else is the same (preview query, `--expect-theme`). `safe-push.sh` does not push to a development theme (its name is not `cwv-*`); `cli.sh` allows `theme push` only with `--development`. Development themes are removed after some days without use; say so in the report. With no slot there is no moonshot copy unless a third context is made the same way.

Measure a preview with the query string that the official Shopify Lighthouse action uses, and always name the theme you expect:

```sh
node scripts/lh-median.mjs --out .cwv/measure --label r1-w1 --runs 3 \
  --query 'preview_theme_id=<baseline_id>&_fd=0&pb=0' --expect-theme <baseline_id> \
  --vs-query 'preview_theme_id=<work_id>&_fd=0&pb=0' --vs-expect-theme <work_id> \
  https://$STORE/ https://$STORE/products/<handle> https://$STORE/collections/<handle>
```

`pb=0` hides the preview bar. `_fd=0` stops the redirect to the primary domain. `--expect-theme` reads `Server-Timing: theme;desc="<id>"` and stops before the first run when another theme answers (a wrong id or an ignored parameter would otherwise measure the live theme and look valid).

**Locked storefronts.** With `CWV_STORE_PW` in the secrets file, `lh-median` and `probe` unlock `/password` in one Chrome session and run there. A `https://<id>.shopifypreview.com` share link also needs no password, but only a person can make one in the admin.

**Theme data files.** `templates/*.json`, `sections/*.json` and `config/settings_data.json` hold what the merchant built in the theme editor. A theme copy has the store's current version; the repo usually has an older one. Rules:

- Code tasks never touch these files, and `safe-push.sh` refuses them.
- A task that must change one (moonshot: turn an app embed off, remove a section from a template; safe: a section setting) works on the copy's version: `D="$(mktemp -d)"; bash scripts/cli.sh theme pull --store "$STORE" --theme <copy_id> --only <file> --path "$D"`, edit `$D/<file>`, copy it into the repo path, `CWV_PUSH_DATA=1 bash scripts/safe-push.sh …`, and commit it alone with the message prefix `theme data (do not merge):`.
- The report lists these commits. To publish, the merchant makes the same change in the theme editor (give the click path), or publishes the copy itself.

## 4. The score arithmetic and budgets

Lighthouse 10 and later: **TBT 30 %, LCP 25 %, CLS 25 %, FCP 10 %, Speed Index 10 %**. Each metric gets a 0 to 1 score from a log-normal curve; the category score is the weighted mean, times 100, rounded.

`points_lost` in the summary is `weight × (1 − metric score)`. It tells you where the next point is. Work on the largest value first.

Values each metric needs, computed from the Lighthouse curves (mobile control points: FCP 1.8/3.0 s, SI 3.4/5.8 s, LCP 2.5/4.0 s, TBT 200/600 ms, CLS 0.1/0.25). The report's own `score` fields are the truth; check against them.

| Metric score | FCP | Speed Index | LCP | TBT | CLS |
|---|---|---|---|---|---|
| 0.90 (mobile) | 1.80 s | 3.39 s | 2.50 s | 200 ms | 0.100 |
| 0.95 | 1.56 s | 2.91 s | 2.19 s | 146 ms | 0.077 |
| 0.99 | 1.19 s | 2.19 s | 1.70 s | 82 ms | 0.047 |
| **0.995 on every metric (the category shows 100)** | **1.08 s** | **1.97 s** | **1.56 s** | **66 ms** | **0.040** |
| 0.995, desktop preset | 0.54 s | 0.74 s | 0.60 s | 64 ms | 0.040 |

What this means in practice:

- "All Core Web Vitals good" is about 90, not 100. The last 10 points are mostly LCP and TBT.
- A displayed 100 needs a weighted mean of 0.995 or more. One metric at 0.98 (LCP 1.9 s) costs 0.5 of a point and can be carried only if the others are at 1.0.
- TBT counts only the part of each main-thread task beyond 50 ms, between FCP and Time to Interactive. Ten 49 ms tasks cost nothing. One 300 ms task costs 250. Breaking up and deferring work is worth more than shaving bytes.
- A clean theme with no apps still loses 2 to 3 points to LCP on mobile (seen on Shopify's own Dawn demo: TBT 0, CLS 0, LCP 2.4 s, score 97 to 98). The last points are a byte and round-trip problem, so they need a budget.

**The mobile budget (an estimate from the simulated network: 150 ms round trip, 1.6 Mbps ≈ 200 KB per second, CPU 4x).**

```
LCP ≈ connection setup (about 600 ms: DNS, TCP, TLS, request)
    + server time (Server-Timing `processing`)
    + bytes on the critical path ÷ 200 KB/s
    + one round trip for each resource the browser must find and then fetch (150 ms each)
    + render work at 4x CPU (style, layout, decode: 100 to 250 ms)
```

For LCP 1.56 s with 100 ms of server time, about 500 ms is left for bytes: **about 100 KB compressed on the critical path in total.** A split that works:

| Part of the critical path | Budget (compressed) |
|---|---|
| HTML up to and including the LCP element's tag | ≤ 20 KB |
| Render-blocking CSS (all files together; each extra file also costs a round trip) | ≤ 15 KB, in 1 file or inline |
| Render-blocking JavaScript | 0 |
| The LCP image at the mobile width | ≤ 60 KB |
| Web font needed to paint the LCP text | 0 (fallback paints first) |

For FCP 1.08 s there is room for the connection, the server time and about 40 KB before the first paint. So: the first HTML chunk and the CSS it needs must fit in that.

**The desktop budget** (40 ms round trip, 10 Mbps, no CPU slowdown): LCP 0.60 s and FCP 0.54 s leave about 250 ms after connection setup. Bytes matter little here. What matters: server time under about 150 ms, no render-blocking request on a second origin, the LCP image discovered from the HTML (preload scanner) with `fetchpriority="high"`, and no script that runs before first paint.

**Speed Index** (10 points) measures how fast the viewport fills. It is poor when the first paint is early but large areas paint late: a hero that fades in, a carousel that animates on load, a font swap that repaints much text, a consent banner or popup that covers the page late, images above the fold that are lazy. Diagnose with `lcp.md` section "Speed Index".

These budgets are estimates. Calibrate them with the store's own runs: the no-JavaScript run of section 7 shows what HTML, CSS and images alone can reach.

## 5. Validity checks

`lh-median.mjs` and `probe.mjs` mark a run invalid when it lands on `/password`, on a challenge page, or gets a 4xx/5xx document, and stop when `--expect-theme` does not match. Also check yourself:

- Shopify rate-limits automated traffic (HTTP 429, 403 or a challenge page), harder from data-centre addresses. The scripts run in sequence, pause between runs, wait 45 s after a 429, and hold a machine-wide lock so that two scripts never measure at the same time. If a set is not `usable`, wait some minutes and run it again one time.
- The cookie banner: Lighthouse starts with no consent, so the banner renders and many pixels do not fire. That is a valid first-visit state. If the banner is the LCP element or shifts layout, that is a real finding. The **consent-accepted state** (a returning visitor: all pixels run) is a second state: measure it with `probe.mjs --consent accept` on the core templates and compare `loaf.by_owner`.
- Market or currency redirects and geo popups change the page. Record the final URL.
- `unstable: true` (range above 8 points): look at `long_tasks` in each run. One platform script (for example `perf-kit` or the pixels manager) can take 50 ms in one run and 500 ms in the next. Report the range and the cause; do not pick the best run.
- Do not use a score from a machine that is busy. The summary warns when `benchmark_index` changed much between runs.

## 6. Field data

1. **CrUX** (`field.mjs`): origin and URL level, phone and desktop, p75, share of good visits, the stretch targets, LCP subparts for image LCPs, LCP resource type (text or image), navigation types (bfcache and prerender share), RTT, and 40 weeks of history. A step in the history lines up with a theme publish or an app install: ask the user what happened that week. With no `CRUX_API_KEY` the script uses the keyless PageSpeed Insights API, which is often rate limited; then field data is "unavailable".
2. **Shopify Web Performance** (real-user data that Shopify collects for every public store): if a Shopify admin connector or an Admin API token is available in this session, run ShopifyQL through `shopifyqlQuery`. The token needs the `read_reports` scope and Level 2 access to protected customer data; without them the query fails, and that is "unavailable", not an error to fix. It has what CrUX does not: the **target elements**.

```shopifyql
FROM web_performance
  SHOW page_loads, lcp_p75_ms, inp_p75_ms, p75_cls, ttfb_p75_ms
  GROUP BY page_type, device_type SINCE -28d ORDER BY page_loads DESC

FROM web_performance SHOW page_loads, lcp_p75_ms
  GROUP BY page_type, largest_contentful_paint_target SINCE -28d ORDER BY page_loads DESC LIMIT 25
-- the same with interaction_to_next_paint_target (and inp_p75_ms), and cumulative_layout_shift_target (and p75_cls)
```

   Check field names against the `web_performance` schema page before you rely on a query. If no connector is available, tell the user where the same data is: admin → Analytics → Reports → Web performance.
3. No field data at all (small, new or locked store): say "unavailable". Use the lab for diagnosis and recommend a check of the Web Performance report 28 days after the publish.

Read field and lab together:

| Field | Lab | Meaning | Next |
|---|---|---|---|
| poor | poor | reproducible | trace the dominant cause and fix it |
| poor | good | the lab misses real conditions | check: the field LCP element differs from the lab one; logged-in or returning state; consent accepted (pixels run); slow devices; long sessions (post-load CLS, INP) |
| good | poor | the cold throttled case is fragile | fix for the score, but do not tell the user that visitors are failing |
| unavailable | any | lab only | say so |

## 7. The experiments (what makes the ledger)

Run these on the **live** URL of each core template, mobile, 3 runs each, after the baseline. They turn "apps are slow" into a price list.

1. **Theme-only ceiling.** Block everything that is not theme code or first-paint content: every third-party host found by the probe, plus app extensions (`*/extensions/*`), pixels (`*/wpm/*`, `*web-pixels*`) and platform extras (`*/shopifycloud/*`). The score that results is what the theme's own HTML, CSS, JS, fonts and images can reach today. `100 − ceiling` is the theme's own gap. `ceiling − baseline` is the price of apps, pixels and platform together.
2. **Platform floor.** Block only third parties and app extensions, leave platform scripts. `ceiling − this` is the platform's share, which the theme cannot remove (it can only stop rendering features: dynamic checkout buttons, Shop login, and so on).
3. **Per-app subtraction.** For each app or third-party owner with more than about 50 ms of script time, a long task, a render-blocking request or more than 50 KB transferred: one run set with only its patterns blocked. The delta in points and in TBT/LCP is that app's price. Take the bytes from the Lighthouse `third_parties` list (the probe's cross-origin byte counts are a lower limit). Cap at the 8 largest owners per template; list the rest as "not priced".
4. **No-JavaScript run** (for LCP and CLS work): `--block '*.js'` on the same URL shows what HTML, CSS and images do alone. If LCP is still slow with no JS, the cause is discovery, bytes or CSS, not scripts.

```sh
node scripts/lh-median.mjs --out .cwv/measure --label ceiling-product --runs 3 \
  --block '*/extensions/*' --block '*/wpm/*' --block '*web-pixels*' --block '*/shopifycloud/*' \
  --block '*klaviyo.com*' --block '*judge.me*' https://$STORE/products/<handle>
```

Rules: a blocked script can break the page in a way that also changes the score (a missing dependency throws early and stops other work). Run the probe one time with the same block list and read `js_errors` before you trust a large delta. A delta inside the run-to-run range is "no measurable cost". The experiments run at a different time from the baseline, so compare each with the baseline's range, not only its median.

## 8. Liquid profile and Server-Timing

- Every storefront HTML response has a `Server-Timing` header. Seen on live stores: `processing` (server time in ms), `db`, `streaming`, `theme;desc="<id>"`, `pageType;desc="<type>"`, `earlyhints`. The names are not documented and can change: read what the probe saved in `document.headers` and `navigation.server_timing`, and do not assume an entry exists. It separates server render time from network time without a login.
- `bash scripts/cli.sh theme profile --store "$STORE" --url /products/<handle> --json` gives a Liquid flame profile (Speedscope format). Sum self time by file to find the section or snippet that costs the most. Use it when server time is above about 200 ms or when one template is slower than the others.
- On a streamed page, plain TTFB says less. Read `final_headers_ms` and the document's total download time too.

## 9. Chrome DevTools MCP (optional)

If the `chrome-devtools` MCP tools are available, use them for what the scripts cannot do: a full trace of one interaction, and the built-in insights.

```
emulate { networkConditions: "Slow 4G", cpuThrottlingRate: 4, viewport: "412x823x1.75,mobile,touch" }   # one call: each call replaces all settings
performance_start_trace { reload: true, autoStop: true, filePath: "<RUN_DIR>/measure/home.trace.json.gz" }
performance_analyze_insight { insightSetId, insightName: "LCPBreakdown" }   # also LCPDiscovery, RenderBlocking, DocumentLatency, CLSCulprits, ThirdParties, ForcedReflow, INPBreakdown
# One interaction: start_trace { reload:false, autoStop:false } → click → stop_trace
navigate_page { initScript: <text of scripts/page-probe.js> } → evaluate_script { function: "() => __cwv.collect()" }
```

Its `lighthouse_audit` tool leaves out the performance category: use `lh-median.mjs` for scores. Save traces to files; do not print them. Start the server with `--no-performance-crux` if the store URL must not go to Google. Do not use it while a measurement script runs.

## 10. Conditions record

Write this next to every number that goes into the audit or the report:

`<tool> · <live | preview:<theme name>> · <mobile | desktop> · <N> runs · median (min to max) · Lighthouse <version> · <date>`

A later measurement is comparable only if every field but the date matches.

## 11. Run budget and store traffic

One Lighthouse run takes about 30 to 45 s with the pause. Plan with these counts (3 core templates; add 5 live + 6 paired runs for each extra page):

| Step | Runs | About |
|---|---|---|
| Live baseline: mobile 5 × 3, desktop 3 × 3 | 24 | 15 min |
| All-category run: 1 × 3 templates × 2 form factors | 6 | 5 min |
| Preview baseline: mobile 5 × 3, desktop 3 × 3 | 24 | 15 min |
| Experiments: (ceiling 3 + floor 3 + no-JS 3 + up to 8 apps × 3) × 3 templates | up to 99 | up to 65 min |
| Desktop experiments: (ceiling 3 + floor 3) for each core template under 100 on desktop | up to 18 | up to 12 min |
| Probes: live and baseline preview, 3 templates, mobile and desktop, consent state | about 18 | 20 min |
| **Audit total** | **up to about 190** | **about 2 to 2.5 hours** |
| One wave (paired): 3 templates × 3 runs × 2 themes, plus mobile and desktop probes and shot-diffs | 18 | 18 min |
| One task measured alone (paired, as a wave) | 18 | 18 min |
| End of round (paired): mobile 5 × 3 × 2, desktop 3 × 3 × 2, probes, desktop shot-diffs | 48 | 35 min |
| **One round:** 4 waves + up to 6 tasks alone + the round end | 140 to 230 | **1.5 to 3.5 hours** |
| **Fix phase:** usually 2 to 4 rounds; the stop rule allows 8 | 300 to 900 (max about 1,800) | **3 to 14 hours (max about 28)** |
| Moonshot: one paired set for each tier C change | 18 each | 15 min each |

When the store rate-limits (invalid runs repeat) or time is short, cut in this order, and say in the audit what was cut: (1) per-app subtraction from 8 owners to the 4 largest; (2) the no-JavaScript run; (3) desktop on extra pages; (4) extra pages. Never cut: the 5-run live baseline, the preview baseline, the ceiling run, the paired wave measurement.

In the fix phase, save time in this order: (1) measure a wave only on the templates whose files it changed (the `templates` map of `scan.json` says which templates render a file; a layout or shared snippet change means all); (2) a template that is at 100 on both form factors leaves the wave measurements and is checked only at the end of each round; (3) at most 6 tasks are measured alone in one round, the largest `Expected` first; the others wait for the next round. Never save time by dropping the baseline half of a pair.

**What the store sees.** The audit loads storefront pages about 200 to 250 times (the desktop experiments are in that number; about 35 of these loads are on the unpublished baseline copy, the others on the live theme). Each fix round adds 150 to 250 loads, on the unpublished copies (a typical full run: 600 to 1,200 loads in total; the maximum is about 2,000). The probe adds a product to a test cart about 10 times in the audit and a few times in each wave (each in a fresh browser profile; no checkout, no order, no customer). Page loads can count as sessions in analytics, and tags that fire on page view do fire, also on preview URLs. The audit summary and the final report give the count and the time window, so the merchant can explain a small bump in sessions.
