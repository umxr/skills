# Navigation speed: speculation rules, bfcache, view transitions

Read this for the navigation lens. These changes do nothing for a Lighthouse cold load. They change **field** LCP and TTFB, because most page views in a store are navigations from another page of the store. They are how a store gets field LCP far below what any cold-load tuning can reach.

## 1. What is there already

- Shopify sends a `Speculation-Rules` response header on Liquid storefronts that points to a JSON rule set. Seen on live stores: `prefetch` of same-site documents with eagerness `moderate`. The probe saves the header (`document.headers`) and the fetched rules (`platform_speculation_rules`). Read them on this store; do not assume.
- Cart endpoints answer with `Clear-Site-Data: "prefetchCache", "prerenderCache"`, so cart changes drop stale speculative pages.
- CrUX `navigation_types` (from `field.mjs`) shows the share of `prerender` and `back_forward_cache` navigations today. That is the baseline for this lens.

## 2. Prerender (the big field lever)

Prefetch fetches the HTML. **Prerender** loads and renders the whole page in the background; when the visitor clicks, LCP is near zero. Themes may add their own rules; the browser treats them as separate from the platform's.

```liquid
{%- comment -%} routes.root_url is "/" or the locale or market prefix ("/fr", "/en-ca"). Build every pattern from it. {%- endcomment -%}
{%- assign root = routes.root_url | remove_last: '/' -%}
<script type="speculationrules">
{
  "prerender": [{
    "where": { "and": [
      { "href_matches": ["{{ root }}/", "{{ root }}/products/*", "{{ root }}/collections/*"] },
      { "not": { "href_matches": [
        "{{ routes.cart_url }}*", "{{ routes.account_url }}*", "{{ root }}/customer_authentication/*", "{{ root }}/checkouts/*", "/checkouts/*",
        "{{ root }}/discount/*", "/discount/*", "{{ root }}/localization*", "/localization*", "{{ routes.search_url }}*",
        "/*logout*", "/*\\?*variant=*", "/*\\?*add-to-cart*", "/*\\?*preview_theme_id=*"
      ] } },
      { "not": { "selector_matches": "[rel~=nofollow], [data-no-prerender], [target=_blank], [download]" } }
    ]},
    "eagerness": "moderate"
  }]
}
</script>
```

Check the rendered JSON in the page source on a store with a locale prefix. `/discount/<code>` links apply a discount and set a cookie; `/localization` changes market or language; both must never be speculated.

Rules for doing this on a store:

- **Side effects fire early.** A prerendered page runs its scripts before the visitor sees it: tags pasted into the theme, app scripts, legacy ScriptTags. A "viewed product" event, a recommendation or review API call, or an A/B test assignment can fire for a page the visitor never sees. Whether Shopify's own analytics and the pixels manager wait for activation is **not confirmed** from a primary source: test it on the store (a prerendered navigation in DevTools, then the Network panel) before any prerender rule ships. Theme-owned tags can be wrapped:

```js
const whenActivated = (cb) => document.prerendering
  ? document.addEventListener('prerenderingchange', cb, { once: true }) : cb();
```

- **State.** Cart state is handled by the platform header. Login state, currency or market, and "recently viewed" are the theme's job: refresh them on activation.
- **Cost.** Each prerender is close to a full page load on the visitor's device and one more HTML request to the store. `moderate` means hover for about 200 ms on desktop and viewport heuristics on mobile. Chrome caps concurrent prerenders. Do not use `eager` or `immediate` on lists of links.
- Browsers without the Speculation Rules API ignore the rules; nothing breaks. Support moves (Chromium first; check the current state for Safari and Firefox before you state coverage).
- Never prerender URLs that change state (add to cart links, logout, locale switch).
- **Tier C (moonshot branch) by default.** It changes what the merchant's marketing tools record, and it adds requests to the store. It can be tier B only when both are true: the probe shows no script owner on product and collection pages other than `theme` and `platform` (no third party, no app extension, no pixels beyond the platform's), and the user notes in the preflight accept prerender. The price to report: field LCP for in-store navigations, not Lighthouse points.
- **Origin trial to watch:** `prerender_until_script` (the browser prerenders the page but pauses at the first script, so no side effect runs). If Chrome ships it or the store can join the trial, it removes the tag problem. Check its current status before you propose it.
- Measure: in the lab, navigate from page A to B by click in Chrome DevTools (MCP) and read `activationStart` and LCP for B. In the field, the `prerender` share in CrUX `navigation_types` and LCP p75 after 28 days. The probe's `speculation.prerendered` is true when a load was activated from a prerender; subtract `activation_start_ms` from other timings.

Remove JS prefetch libraries (instant.page, Quicklink): they duplicate the platform rules on Chromium and add script.

## 3. Back/forward cache

A page restored from bfcache shows at once, with no load. `lh-median` reports `bfcache_blockers` from Lighthouse's own test for each page.

- The platform document header is `Cache-Control: private, max-age=0, must-revalidate`, not `no-store`, so the platform does not block bfcache. Check cart, account and logged-in pages on their own.
- Usual blockers come from theme and app code: `unload` or `beforeunload` listeners (old app scripts, chat widgets), open WebSocket or WebRTC connections (chat), `BroadcastChannel`, in-flight requests at navigation time.
- Fix in theme code: replace `unload` with `pagehide`; close connections on `pagehide`. Blockers owned by an app go to the ledger as a merchant action.
- After a restore, the page state is old. Refresh what can be stale, without changing sizes:

```js
window.addEventListener('pageshow', (event) => {
  if (event.persisted) refreshCartFromServer();   // cart count, drawer contents, login state
});
```

## 4. Cross-document view transitions

```css
@media (prefers-reduced-motion: no-preference) {
  @view-transition { navigation: auto; }
}
```

They make a navigation look smooth. They do not make it faster, and with `<link rel="expect" blocking="render">` they hold first paint until the target element is parsed, which can cost FCP on a slow or non-streamed page. If the theme has this (Horizon does, behind a setting), measure FCP with it on and off. Add view transitions only together with prerender, where the next page is already painted. Tier B.

## 5. Report

For this lens, state plainly: "no change to the Lighthouse score expected; field LCP for in-store navigations is expected to drop; confirm in CrUX navigation types and the Web Performance report after 28 days."
