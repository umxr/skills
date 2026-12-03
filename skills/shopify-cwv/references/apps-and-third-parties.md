# Apps, pixels and third parties

Read this when a non-theme owner has script time, long tasks, render-blocking requests or bytes; when the ceiling run is far above the baseline; or when an app element is the LCP or shifts layout.

Shopify's own figure: one app can add about 100 ms to LCP, ten can add about a second. Shopify's rule for app makers: an app must not lower the Lighthouse score by more than 10 points. Use the same idea per app: measure the price, then decide.

## 1. Name the owner

How code gets onto a storefront, and how to recognise it:

| Kind | Looks like | Controlled by |
|---|---|---|
| Theme asset | `/cdn/shop/t/<n>/assets/…` | theme (includes files an app wrote into the theme once) |
| App embed block | `cdn.shopify.com/extensions/<uuid>/<app-handle>-<n>/assets/…`, injected before `</head>` or `</body>` on **every page** | merchant: Theme editor → App embeds. Listed in `config/settings_data.json` as blocks of type `shopify://apps/<app>/blocks/<block>/<uuid>` with `disabled` |
| App block | same URL shape, inside `.shopify-app-block` / `#shopify-block-<id>` in a section | merchant: placed per template in `templates/*.json` |
| Legacy ScriptTag | listed in an inline `asyncLoad` script inside `content_for_header`, URL has `?shop=<store>` | the app. **Shopify stops injecting these on 2027-03-01.** Anything still loaded this way will vanish; flag it |
| Hardcoded tag | `<script>` in `layout/theme.liquid` or a snippet (GTM, Meta, Hotjar…) | theme code: we can move or remove it |
| App pixel | runs in a web worker (strict sandbox), loaded by the web pixels manager | off the main thread |
| Custom pixel | Settings → Customer events; runs in a sandboxed iframe (lax sandbox) | merchant. Lower main-thread cost than a theme tag, not zero |
| Platform | `/cdn/shopifycloud/…`, `shop-js`, `portable-wallets`, `trekkie`, `perf-kit`, `web-pixels-manager`, privacy banner | Shopify. Not removable; some load only when a feature is rendered |

The scripts already classify owners this way (`owner_kind`). `app-signatures.json` maps hosts and markers to app names and categories; `theme-scan` lists app embeds, app blocks, app code in theme files and remote hosts in theme code. Add a missing app to the notes, not to guesses: an unknown host stays "unknown host <name>".

**Leftover code:** uninstalling an app does not always remove its snippets, assets and `render` calls. `theme-scan` reports `APP-CODE-IN-THEME`, `dead_snippets` and `ASSET-UNREFERENCED`. Confirm the app is gone (no embed, no block, its requests fail or return nothing) before a task removes the code. Removing leftover code is tier A.

## 2. Price each owner

Run the subtraction experiments in `measurement.md`, section 7. For each owner record: points (delta of medians, with the range), TBT delta, LCP delta, transfer bytes, script time in long frames, whether it is render-blocking, whether it owns the LCP element or a layout shift, and the templates where it loads against the templates where it is used.

Shopify's own priority rule is a good gate: an app with 500 ms or more of blocking time must be removed, replaced or tamed; a business-critical app under 100 ms can stay.

## 3. Tame it (in order of preference)

1. **Do not load it where it is not used.** An app embed loads on every page. If the widget shows only on product pages, the fix is an app block on that template (merchant action, or theme data on the moonshot copy), or the app's own "load only on" setting.
2. **Replace it with a native feature or with Liquid.** Shopify's own apps and features cost less or nothing on the main thread: Search & Discovery (search and filters), the Shopify privacy banner (consent), Shopify Forms (email capture), Shopify Inbox (chat), Bundles, Subscriptions, Translate & Adapt. Price the swap by subtraction and put it in the merchant actions with what the store would lose. In Liquid: Review stars and counts: `product.metafields.reviews.rating.value` (`.rating`, `.scale_max`) and `product.metafields.reviews.rating_count` render with no script; load the full widget only when the visitor opens the reviews. Email signup: `{% form 'customer' %}` with `contact[email]`. Payment messaging: static text. Trust badges: inline SVG. Tier C when it replaces what the visitor sees.
3. **Facade.** Show a static button or poster that looks like the widget; load the real script on a clear intent. Chat: a button; load on click, warm the connection on `pointerenter`. Video: poster image plus the iframe in a `<template>`, inserted on click. Maps: static image. Give instant visual feedback on the click so the first interaction is not slow. Tier B.
4. **Reserve its space and keep it out of the first viewport** so it cannot be the LCP or shift layout (`cls.md`).
5. **Move tags to Customer Events.** Meta, TikTok, GA4, GTM and similar tags in theme code move to app pixels (best: worker) or a custom pixel. Limits: a pixel cannot read or change the page DOM, so DOM-triggered tags, heatmaps, A/B tools and chat cannot move. This needs admin access: it is a merchant action (tier M), and the theme-side removal of the old tag is a task that waits for it (`blocked` until the user confirms the pixel is live, so no tracking is lost).
6. **Remove it.** Session replay, a second analytics suite, an unused loyalty widget, a "speed booster" app, an accessibility overlay: propose removal with the price. Tier M.

Never: wrap `content_for_header` to rewrite app scripts; a global delay-all script; a proxy in front of Shopify that rewrites HTML.

## 4. Category notes

- **A/B testing and personalisation:** anti-flicker snippets hide the page (`opacity: 0`) until the tool loads. If no test is running, remove the snippet (it is pure delay). If tests run, the price is a business decision: show it.
- **Page builders:** large CSS and JS on every page plus a deep DOM. The fix is rebuilding the page in native sections: tier C or M, with the measured price.
- **Search and filter apps** that blank and re-render the native grid: turn on the app's "progressive" or "native" mode if it has one.
- **Consent banners:** Lighthouse runs with no consent, so the banner shows on every test and for every first visit. If it is the LCP element or shifts layout, it costs real users too. Prefer the native Shopify privacy banner (an overlay loaded after first paint) to a heavy third-party one.
- **Dynamic checkout buttons and Shop login:** platform scripts that load because the theme renders `{{ form | payment_button }}` or the Shop login button. Rendering them only on templates where they sell (product, cart) removes their cost elsewhere.
- **Fonts and icon fonts from other origins** (Google Fonts, Typekit, Font Awesome): self-host (`delivery.md`).
- **YouTube/Vimeo embeds:** facade, always.

## 5. Two states of the page

Lighthouse sees the first visit: no consent, so many tags do not run. A returning visitor who accepted tracking gets all of them. The audit has a probe of each core template with `--consent accept` (`probe-live-<name>.consent.json`). Compare its `loaf.by_owner` and `network_by_owner` with the first-visit probe: owners that appear only after consent do not cost Lighthouse points, but they cost field INP. Put them in the ledger with the note "field only" and their script time.

## 6. What to report for each owner

`<name> (<kind>, <category>)`: where it loads, what it costs (points with range, TBT, LCP, bytes), the evidence file, who can change it, the action taken on the safe branch (if any), the action applied on the moonshot copy, and the merchant action with its click path.
