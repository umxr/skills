# Server time, streaming and Liquid

Read this when the TTFB subpart of LCP is over budget, when `Server-Timing` shows high `processing`, when one template is much slower than the others, or when the theme scan reports `CFH-*` or `TEMPLATE-NOT-JSON`.

## 1. What the platform already does (do not rebuild it)

- Cloudflare-backed CDN, HTTP/3, TLS 1.3, Brotli. Assets are served from the shop domain under `/cdn/…`, so they reuse the HTML connection.
- **Streamed HTML** on the live theme: the layout up to `content_for_header` is flushed before sections render. Shopify measured about 29 % faster p75 TTFB at the median store.
- **Early Hints (103)** for render-blocking CSS and blocking scripts, cached at the edge per URL.
- **Speculation rules** (`prefetch`, eagerness `moderate`) on every Liquid storefront (`navigation.md`).
- Automatic image formats, asset minification (CSS and ES5 JS), `?v=` cache hashes.
- A server-side render cache. The merchant cannot configure it.

A theme cannot set response headers, cache rules or compression. Do not put a caching or rewriting proxy in front of Shopify: it adds a hop, serves stale HTML and breaks bot signals.

## 2. Keep streaming on

A page streams only when all of these hold. Each failure is a fix with a large effect on live TTFB and FCP. A preview cannot show the gain, so these tasks have `Verify-on: live-after-publish`; the proof on the branch is that `theme-scan` reports no `CFH-*` and no `TEMPLATE-NOT-JSON` issue for the template.

- The template is JSON (`templates/*.json`), not `.liquid`.
- `{{ content_for_header }}` is a plain output tag directly inside `<head>` in the layout: no filter, not inside `{% if %}`, `{% capture %}` or `{% liquid %}`, not in a snippet, not assigned to a variable.
- The theme is live. Previews and the editor do not stream, so this cannot be confirmed on a preview: check the code, and check `server-timing` (`streaming`) and `final_headers_ms` on live after publish.

Then make streaming count: first-paint CSS and font preloads above the tag (`delivery.md`), and no heavy Liquid in the `<head>` before it (a meta-tags snippet that loops a collection delays the first chunk).

## 3. Where the server time goes

1. Read `navigation.server_timing` from the probe for each template: `processing` (server time), `db`, and `streaming` when present (the entry names are not documented; read what is there). Compare templates. One probe is one sample, and the first request after a change is cold: for a before/after of server time, take `processing` from 5 probe runs (`--interactions none --no-scroll`) and use the median. A plain `curl` often gets a bot challenge in place of the page.
2. `bash scripts/cli.sh theme profile --store <store> --url <path> --json` for the slow template: sum self time by file.
3. Match with `theme-scan` issues `LIQUID-*` in the files that template renders.

Expensive patterns:

- Nested loops over products × variants × options (Shopify calls this the most common cause of high TTFB).
- Metafield reads inside loops, most of all variant metafields.
- Loading every variant when the first render needs a few. Use `product.options_with_values`; fetch the rest on demand with the Section Rendering API.
- `for` over `collection.products`, `collections` or `linklists` without `limit`; deep pagination; more than about 24 to 48 cards per page.
- A card snippet that renders five snippets, fifty times.
- `all_products[handle]` and `collections[handle].products` lookups in loops.
- `{{ product | json }}` per card.
- Drawer, dialog, quick-view and mega-menu contents rendered on every page instead of on open.
- Many sections on one template, each with its own queries.

Liquid micro-patterns (repeated filters, `append` chains) save 1 to 5 ms each. Do them only when the profile shows the file is hot.

## 4. Fix patterns

- Render once, reuse: `capture` an expensive block that repeats, or pass values into `render` instead of recomputing inside.
- Limit and paginate: `{% for product in collection.products limit: 8 %}`; `{% paginate collection.products by 24 %}`.
- Defer the invisible: render the cart drawer, mega-menu panels, quick view and recommendations on first intent with the Section Rendering API (`/?sections=<id>` or `?section_id=<id>`), or with `<template>` plus a small script.
- Cut variant work: render the selected variant; build option state from `product.options_with_values`.
- Trim JSON: print only the fields the script reads.
- Convert `.liquid` templates to JSON templates (this cannot be tested on a theme copy: the push keeps the old `.liquid` file, and Shopify does not accept two templates with one name; the task is `Verify-on: live-after-publish`) with one main section.

## 5. What you cannot fix in the theme

Network latency to the edge, cold render cache after a publish, slow store-level queries, checkout pages. Report server time as measured, name the template, and move on to what the theme controls. For field TTFB and LCP on navigations inside the store, speculation rules do more than any Liquid tuning (`navigation.md`).

## 6. Verify

Server changes do not show reliably in Lighthouse (simulated network dominates). Compare the median `Server-Timing` `processing` of 5 warm probe loads before and after on the preview themes, and the Liquid profile self time for the edited file. Streaming is confirmed only on a live theme: put "confirm streaming after publish" in the report's next steps.
