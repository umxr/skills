# CLS on Shopify

Read this when CLS loses points, when field CLS is not good, or when the probe reports a shift in any phase.

## 1. What to measure

- CLS is the worst **session window** of shifts (up to 5 s long, gaps under 1 s). Shifts within 500 ms of a tap or key press do not count.
- Lighthouse sees the load only. Field CLS covers the whole visit. "Lab good, field poor" for CLS almost always means shifts after load: while scrolling, after an interaction, or when late content arrives.
- The probe reports `cls.by_phase`: `load`, `scroll` (it scrolls the whole page) and `interaction` (during the replay), with `top_shifts[].sources` (selector, section, app block, old and new position).
- **The element that moved is often the victim.** Look for what was inserted or resized above it at that time: compare `sources[].from` and `.to`, and look at which element starts where the moved one used to be.
- A CLS of 0 on one run can be luck. Confirm over the runs in `lh-median` (`metric_ranges.CLS`).
- Field: `cumulative_layout_shift_target` from Shopify Web Performance names the real elements.

For a displayed 100, CLS must be about 0.04 or less. Aim for 0.

## 2. Sources and fixes

| Source | Fix |
|---|---|
| Images without dimensions (rich text, blog content, app content, raw `<img>`) | `image_tag` (adds `width`/`height`), or `aspect-ratio` on the wrapper from `image.aspect_ratio` |
| Web font swap | `size-adjust` fallback face (`delivery.md`), unitless `line-height`; or `font_display: 'optional'`; or system fonts (tier C) |
| Announcement bar | render it in Liquid with a fixed block size; a rotating bar keeps one height (stack all messages in one grid cell); no JS-inserted bar |
| Sticky or transparent header | no "measure the header after paint, then pad `main`" code. Use `position: sticky`. If a CSS variable must hold the header height, set it with a tiny inline script right after the header markup, before `<main>` is parsed |
| App blocks (reviews, badges, upsells) | reserve the space: `.shopify-app-block { min-height: … }` scoped to the section, or `#shopify-block-<id>`. Measure the rendered height in the probe (`app_blocks[].height`) per breakpoint |
| App embeds, cookie banner, chat bubble | must be `position: fixed` overlays. An in-flow insert at the top of `<body>` pushes the whole page: move it, or reserve its space, or ask the vendor setting for overlay mode (tier M) |
| Product media gallery | `aspect-ratio` on the gallery from the first media item; fixed thumbnail size; slider script must not change the height on start |
| Dynamic checkout buttons | reserve `min-height` on `.shopify-payment-button` (the button plus the "More payment options" line) |
| Price, badges, stock text on variant change | fixed-height rows; update in place |
| Lazy-loaded sections and "load more" | reserve height; with `content-visibility: auto` always give `contain-intrinsic-size` |
| Late CSS | a stylesheet `<link>` in the body for a section in the first viewport reflows it when it arrives: move that CSS to the head |
| Slider or carousel start | size the track in CSS, not in JS after load; or CSS scroll snap |
| Cart count badge, wishlist count, "recently viewed" | reserve the badge space; fill it without changing size |
| Animations | animate `transform` and `opacity` only. `non-composited-animations` in the report lists the others |
| bfcache restore and prerender activation | code on `pageshow` that re-renders the header or cart must not change sizes |

## 3. Method

1. Take the largest shift in the worst phase. Find the cause above it.
2. Join to code through `section` and `app_block`, as for LCP (`lcp.md`, section 1).
3. Fix the cause (reserve space or stop the late insert), not the victim.
4. A placeholder that later collapses also shifts. Reserve the final size, per breakpoint.
5. Do the scroll and interaction phases too, not only the load.

## 4. False positives (do not flag)

- Shifts that follow a tap within 500 ms (accordion opens, drawer pushes content): they are expected and excluded.
- A shift far below the fold during load that the user cannot see has the same weight in the metric, but check that it is real and not the probe's own scroll.

## 5. Verify

`metric_ranges.CLS` over all runs (not only the median), and the probe's `cls.by_phase` for load, scroll and interaction, before and after, same viewport. `null` in a phase means the phase did not run; do not read it as zero. The scroll phase is an upper limit (the probe scrolls faster than a person): a scroll-phase shift from late content (product recommendations, a lazy section that pushes the footer) is real, but its size in the field is smaller; fix the cause (reserve the space) and confirm with field CLS. Check both mobile and desktop: reserved sizes differ by breakpoint.
