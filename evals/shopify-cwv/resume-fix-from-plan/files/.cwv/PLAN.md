# CWV plan · brightleaf-tea-dev.myshopify.com · 2026-12-01 · status: planned

Mode static: nothing was measured. Every `Expected` is "unknown until measured".

## Round 1

### T-001 [A] [wave 1] [status: open] Restore a plain content_for_header tag
- From findings: SERVER-1
- Files (owner): layout/theme.liquid
- Change: replace the `{% capture header_content %}…{% endcapture %}` block and the `{{ header_content | replace: … }}` line with one plain `{{ content_for_header }}` tag in the same place.
- Verify: theme-scan shows no CFH-WRAPPED and no CFH-MODIFIED issue · Verify-on: live-after-publish
- Expected: unknown until measured
- Result:

### T-002 [A] [wave 1] [status: open] Remove the user-agent test for speed tools
- From findings: APPS-1
- Files (owner): layout/theme.liquid
- Change: delete the inline script that sets `isSpeedTest` and `window.__skipHeavy`. Load the Judge.me preloader for every visitor (keep the widget working): remove the `if (!window.__skipHeavy)` condition and keep the loader, with `s.async = true`.
- Verify: theme-scan shows no CHEAT-UA-SNIFF issue; the Judge.me script still loads · Verify-on: preview
- Expected: unknown until measured (the lab score can go down: the test hid this script from Lighthouse)
- Result:

### T-003 [A] [wave 1] [status: open] Defer vendor.js and theme.js, in order
- From findings: DELIVERY-1
- Files (owner): layout/theme.liquid
- Change: `<script src="{{ 'vendor.js' | asset_url }}" defer></script>` then `<script src="{{ 'theme.js' | asset_url }}" defer></script>` in the head, vendor.js first. Remove the `script_tag` line at the end of the body. Dependency check (this is why the task is tier A): the two inline scripts in `layout/theme.liquid` use only `navigator.userAgent`, `window.__skipHeavy` and `document`; no inline script in `layout/`, `sections/` or `snippets/` reads a global from vendor.js or theme.js at parse time (`grep -rn "<script" layout sections snippets`); theme.js is the only user of vendor.js and stays after it. Confirm this again before the edit; if a parse-time user exists, stop and mark the task `blocked`.
- Verify: theme-scan shows no SCRIPT-PARSER-BLOCKING issue in layout/theme.liquid · Verify-on: preview
- Expected: unknown until measured
- Result:

### T-004 [B] [wave 1] [status: open] Move base.css above content_for_header
- From findings: DELIVERY-2
- Files (owner): layout/theme.liquid
- Change: move the `base.css` stylesheet tag above `{{ content_for_header }}`.
- Verify: shot-diff on all core templates; paired lh-median FCP · Verify-on: live-after-publish
- Expected: unknown until measured
- Result:

### T-005 [A] [wave 3] [status: open] Product media: first image eager and high priority, all with dimensions
- From findings: LCP-1, CLS-1
- Files (owner): sections/main-product.liquid
- Change: print each image with `image_tag` (it adds width and height), with `sizes: '(min-width: 990px) 50vw, 100vw'` and `widths`. For `forloop.first`: `loading: 'eager', fetchpriority: 'high'`. For the others: `loading: 'lazy'`.
- Verify: the first product image has no loading="lazy" and has fetchpriority="high"; every image has width and height · Verify-on: preview
- Expected: unknown until measured
- Result:

### T-006 [A] [wave 2] [status: open] Product card: lazy images with sizes, no product JSON
- From findings: LCP-2, DELIVERY-3
- Files (owner): snippets/product-card.liquid
- Change: `image_tag` with `loading: 'lazy'`, `sizes: '(min-width: 990px) 25vw, 50vw'` and `widths: '200, 300, 400, 600, 800'`. Delete the `<script type="application/json" class="card__data">` line (no theme code reads `.card__data`).
- Verify: theme-scan shows no IMG-NO-SIZES issue in this file · Verify-on: preview
- Expected: unknown until measured
- Result:

### T-007 [B] [wave 3] [status: open] Hero as an img element, no opacity reveal
- From findings: LCP-3
- Files (owner): sections/hero.liquid, assets/base.css
- Change: replace the CSS background with an `<img>` from `image_tag` (eager, fetchpriority high, sizes 100vw) under the text with `object-fit: cover`; remove `opacity: 0` and the `.hero--ready` rule.
- Verify: shot-diff bands only in the hero; probe: LCP element is the hero img · Verify-on: preview
- Expected: unknown until measured
- Result:

## Moonshot

### T-101 [C] [status: open] System font stack in place of five Poppins weights from Google Fonts
- Files (owner): layout/theme.liquid, assets/base.css
- Change: remove the Google Fonts link; set `font-family: system-ui, sans-serif`.
- Result:

## Merchant actions

- M-1: turn off the Hotjar app embed, or limit it to the pages under test. Price: not measured.
- M-2: move the Klaviyo script from the theme to the app embed only (it loads twice today). Price: not measured.

## Not planned

- `templates/page.liquid` → JSON template: needs a new section and a content check in the admin.
