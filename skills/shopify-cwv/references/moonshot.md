# The moonshot playbook

Read this for the moonshot lens and for the moonshot branch. The other lenses repair the page that exists. This one asks: **what is the fastest page that still sells this product, and what stands between the current page and that one?**

The safe branch gets every point that costs the store nothing. The moonshot branch shows what 100 looks like and what it costs, as a working preview the merchant can click through. The merchant then decides with real numbers, per change.

## 1. Method

1. Start from the ledger. Take the theme-only ceiling for each template. If the ceiling is under 100, the theme itself must change shape: go to section 2. If the ceiling is near 100 and the baseline is not, the gap is apps and pixels: go to section 3.
2. Write the **zero-cost critical path** for each template: the least that must happen before the first viewport is complete. Usually: HTML (streamed) → one small CSS file → one image (or none). No web font wait, no script, no second image.
3. List everything on the current critical path that is not on that list. Each item is a candidate. Price it (experiment or estimate from the subpart it sits in).
4. Each candidate becomes a task with tier C and one commit, so the merchant can keep some and drop others.
5. Verify on the moonshot theme copy, and with app hosts blocked for the app changes that only the merchant can make real. Label those numbers "simulated by blocking".

## 2. Reshape the theme's own critical path

| Idea | Why it wins | Cost to the store | Notes |
|---|---|---|---|
| **Text or CSS-only hero** | LCP becomes text: no image to find, fetch or decode; LCP ≈ FCP | the hero photo moves below the headline or becomes smaller than the text block | needs the font ready: system font or one preloaded file with a matched fallback |
| **One static hero in place of the carousel** | removes slider JS, 3 to 6 images, and the "which slide is LCP" lottery | slides 2+ go | or CSS scroll snap with slide 1 eager and the rest lazy at low priority (tier B) |
| **Hero image, hard diet** | load duration is often the largest LCP subpart on slow 4G | slightly softer image | mobile `<source>` capped near 2 × 430 px, `quality` 60 to 70, tighter crop; check the screenshot |
| **Poster in place of autoplay video** | video is megabytes and main-thread decode | motion on first view goes; play on tap | or poster as LCP with the video loaded after first paint |
| **System font stack** | zero font bytes, zero swap shift, no font preload competing with the hero | brand typeface goes on body text (keep it for headings as one file) | `font_picker` system handles |
| **First-paint CSS inside the byte budget** (`measurement.md` section 4: ≤ 15 KB compressed, one file or inline) | FCP under 1.08 s on simulated slow 4G needs almost nothing to block | none if done right | build from the header + first section of each template; the rest in `{% stylesheet %}` or non-blocking. **Measure two builds, paired:** (a) one external file above `content_for_header`; (b) the same CSS inline in `<style>` (saves a round trip, costs HTML bytes on every page). Generate the critical set with a tool (coverage from the probe's first viewport, or `critical`/`penthouse` run on the preview URL), not by hand; keep the build that wins |
| **A page that needs no JavaScript to render and to work** | TBT → 0 from theme code | none visible | menu as `<details>`/popover, accordions as `<details name>`, slider and product gallery as CSS scroll snap, dialogs with `<dialog>` + `commandfor`. Each remaining script belongs to one control and loads on intent for that control. This is not a "delay everything until the first tap" queue (`principles.md` rule 4) |
| **Yield in startup code** | TBT counts only the part of a task above 50 ms; ten 40 ms tasks cost nothing | none | split the theme's init into steps with `await scheduler.yield()` (fallback: `setTimeout 0`); define custom elements in idle time, first-viewport ones first |
| **CSS-only product gallery** | removes gallery JS and its layout reads on the page that is 40 % of the weight | zoom or swipe extras load on first use | scroll snap + anchor links or `::scroll-marker` where supported, inside `@supports` |
| **Remove `backdrop-filter`, large `box-shadow` blur and fixed full-screen layers** | paint and compositing cost on 4x CPU; presentation delay in INP | a flat header in place of a blurred one | measure INP presentation delay before and after |
| **Subset the one web font** | 15 to 25 KB in place of 60 to 100 KB when only Latin is used | glyphs outside the subset use the fallback | only for fonts in `assets/` with a licence that allows it; `unicode-range`; keep the full file as a second `@font-face` |
| **Delete jQuery and its plugins** | often 80 to 150 KB and the largest theme long task | none visible if every use is rewritten | list every call site first; do it in slices, one feature per commit |
| **Lazy-render the invisible** | smaller HTML and DOM, less Liquid time | none | cart drawer, mega-menu panels, quick view, filters panel: fetch with the Section Rendering API on `pointerenter`/`focusin`/first tap |
| **`content-visibility: auto` on lower sections** | skips layout and paint for most of the page | none | `contain-intrinsic-size: auto <measured height>` per section; watch anchor links and find-in-page |
| **24 products per page, not 48** | halves the collection DOM and image requests | more pagination | or keep 48 with `content-visibility` on cards past the first rows |
| **Prerender on hover/viewport** | in-store navigations paint in about 0 ms (field) | early-firing tags and app calls; more requests to the store | `navigation.md` section 2: tier C, with the exclusions |
| **Native scroll-driven reveal** (`animation-timeline: view()`) | removes animation JS and its observers | none; older browsers get no animation | inside `@supports`; never on the first section |
| **HTML diet** | parse time and bytes | none | one SVG sprite, one menu, trimmed JSON |

## 3. Reshape the app layer

| Idea | Why | Cost | Notes |
|---|---|---|---|
| **Reviews from metafields** | stars and count with zero script; widget loads when the visitor opens reviews | review list is one tap or scroll away | `apps-and-third-parties.md` section 3 |
| **Facade every widget** | chat, video, maps, quizzes, size guides load on intent | first open takes a moment: give feedback at once | |
| **Embeds → blocks** | an embed loads on every page; a block only where placed | none | on the moonshot copy: set `disabled: true` on the embed in `config/settings_data.json` and add the app block to the one template that needs it, if the app has a block |
| **All tags to Customer Events** | moves tag work off the main thread | DOM-based tags cannot move | merchant action; simulate by blocking |
| **App diet** | every app has a price in the ledger | features | propose the removal list in price order; simulate by turning embeds off on the moonshot copy |
| **Dynamic checkout buttons only on product and cart** | removes `portable-wallets` elsewhere | none | |
| **Product page without the dynamic checkout button** (experiment) | `portable-wallets` and Shop Pay code are often the largest platform cost on the page that is 40 % of the weight | express checkout moves to the cart | measure by blocking first; a conversion risk, so the merchant decides with the price in hand |
| **Native replacements** | Shopify's own features load with the platform or with no script | a different feature set | price each swap by subtraction: Search & Discovery in place of a search/filter app; the Shopify privacy banner in place of a consent app; Shopify Forms in place of a popup app; Shopify Inbox in place of a chat widget; Shop Pay Installments banner in place of a payments-message app; Shopify Bundles, Subscriptions and Translate & Adapt in place of their app equivalents |
| **Consent banner as a small overlay after first paint** | it stops being the LCP and stops shifting layout | none | native Shopify banner or the vendor's overlay mode |

## 4. Ideas that do not work on Shopify (do not spend time)

- Service worker at the root scope: not possible on a Liquid storefront.
- `No-Vary-Search`, compression dictionaries, custom `Cache-Control`: need response headers.
- A CDN or proxy in front of the store.
- Forcing AVIF with `format`: the CDN decides.
- A low-quality inline image placeholder as an LCP fix: Chrome ignores low-entropy candidates.
- Partytown: needs a root service worker; Web Pixels is the supported way off the main thread.
- Anything in `principles.md` rule 4.

## 5. Bigger bets (propose with a price; do not build in this run)

When the theme-only ceiling stays under 95 after Round 2 and the cause is the theme's architecture (jQuery everywhere, a page builder that renders the templates, 300 KB of CSS in one file), say so and price the exits:

- **Re-base on Horizon (or current Dawn).** Shopify's reference themes start near 95 to 100 with no apps (measure the demo store with `lh-median` as the reference). The cost is a rebuild of the customised sections. Give the gap: "this theme's ceiling 84, Horizon's 98: 14 points that no patch reaches".
- **Take the templates out of the page builder.** If `scan.json` shows a page-builder app renders home or product, price it by subtraction and propose native sections for those templates.
- **Headless (Hydrogen).** Only when the merchant needs what Liquid cannot do. It moves the work, it does not remove it; hydration becomes the INP risk. Give this as an option with its cost, never as the default answer.

## 6. How far to go

Go until the moonshot preview scores 100 on every core template, or until the only owners left in the ledger are platform scripts and apps that the merchant marked as untouchable in the preflight notes. Then stop and say so. Do not degrade the page past what a merchant could ship: every moonshot change must leave a page that still shows the product, the price, the buy button, navigation, search, cart and legal consent.

For each moonshot change, the report gives: the points it buys (measured), what the visitor loses, and a screenshot pair. The merchant picks.
