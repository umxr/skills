# Sources

Platform facts in this skill were checked on 2026-12-03. Shopify changes fast. When a fact decides a task (a CLI flag, a Liquid filter parameter, a platform default), check the primary source again; prefer what the docs and the store show today over what this file says.

## Primary sources to re-check

| Topic | Source |
|---|---|
| Theme performance guides (head order, section.index, apps, INP, speculation rules) | https://shopify.dev/docs/storefronts/themes/best-practices/performance (append `.md` for plain text) |
| Shopify performance blog (streamed HTML, Early Hints, speculation rules, case studies) | https://performance.shopify.com/blogs/blog |
| Liquid filters: `image_url`, `image_tag`, `preload_tag`, `stylesheet_tag`, `font_face`, `video_tag`, `inline_asset_content` | https://shopify.dev/docs/api/liquid |
| Shopify CLI theme commands | https://shopify.dev/docs/api/shopify-cli/theme and `shopify theme <command> --help` |
| ShopifyQL `web_performance` | https://shopify.dev/docs/api/shopifyql/latest/schemas/sessions_and_behavior/web_performance |
| ScriptTag removal (injection ends 2027-03-01) | https://shopify.dev/docs/apps/build/online-store/script-tag-deprecation |
| Web pixels sandboxes | https://shopify.dev/docs/apps/build/marketing-analytics/pixels |
| Lighthouse scoring and variability | https://developer.chrome.com/docs/lighthouse/performance/performance-scoring · https://github.com/GoogleChrome/lighthouse/blob/main/docs/variability.md |
| CrUX API and History API | https://developer.chrome.com/docs/crux/api · https://developer.chrome.com/docs/crux/history-api |
| LCP subparts, INP, CLS, bfcache, speculation rules | https://web.dev/articles/optimize-lcp · https://web.dev/articles/optimize-inp · https://web.dev/articles/optimize-cls · https://web.dev/articles/bfcache · https://developer.chrome.com/docs/web-platform/implementing-speculation-rules |
| Hydrogen | https://shopify.dev/docs/storefronts/headless/hydrogen |
| Reference themes (fix patterns) | https://github.com/Shopify/horizon · https://github.com/Shopify/dawn |

## Facts that were not confirmed from a primary source

Treat these as likely, and confirm on the store before a task depends on one:

- The names and the exact meaning of the `Server-Timing` entries (seen: `processing`, `db`, `streaming`, `theme`, `pageType`, `earlyhints`) and of `shopify-complexity-score`.
- That Shopify's analytics and the pixels manager wait for prerender activation.
- The eagerness and the date of the platform's speculation rules default. Read the rules the store serves.
- The theme limit per plan (20 on most plans).
- The extension handles in `scripts/app-signatures.json`.
- The byte budgets in `measurement.md` section 4. They are estimates from the simulated network numbers.
- That `{% javascript %}` bundles are subset per page the way `{% stylesheet %}` bundles are.
- The main-thread cost of custom pixels (the lax sandbox is an iframe).
- bfcache eligibility of cart, account and logged-in pages.
- The script URL patterns used to name app owners. They match what public stores serve today.
- Browser support for newer features (Invoker Commands, `interestfor`, anchor positioning, scroll-driven animations). Feature-detect, and check current support.
- The per-metric values for a score of 0.995 in `measurement.md`. They are computed from Lighthouse's published curves; the `score` fields in a report are the truth.
