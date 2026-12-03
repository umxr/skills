# LCP on Shopify

Read this when LCP, FCP or Speed Index loses points, or when field LCP is not good.

## 1. Find the element and its Liquid

1. `probe` → `lcp`: `selector`, **`section`** (the join key), `app_block`, `loading`, `fetchpriority`, `sizes`, `subparts`, `subpart_share`, the resource owner. `lh-median` → `median_run.lcp.selector`, `.subpart_share` and `.subparts_observed_ms` (it has no section). Lighthouse's subparts are **observed on the unthrottled load**; its LCP value is simulated for slow 4G. So read Lighthouse's subparts as shares only, and take throttled milliseconds from the probe's `lcp.subparts`. Check that both tools name the same element; if not, say so (the two throttling methods can pick different candidates).
2. Field: the LCP target element from Shopify Web Performance (`largest_contentful_paint_target`) and CrUX `largest_contentful_paint_resource_type`. If the field element is not the lab element, fix both. Usual reasons: the consent banner or a popup is the LCP for first visits; the mobile and desktop heroes differ; a slideshow shows another slide.
3. Join to code. The section id is `shopify-section-template--<id>__<key>` or `shopify-section-sections--<id>__<key>` (section group). `<key>` is the key in `templates/<template>.json` (or `sections/<group>.json`); its `type` is the file `sections/<type>.liquid`. `theme-scan` output has this map under `templates` and `section_groups`. An id with no `__` (`shopify-section-header`) is a static section included with `{% section 'header' %}`: it maps to `sections/header.liquid` (`layout_sections` in the scan). Then follow `render` calls to the snippet that prints the tag.
4. The LCP candidates: `<img>`, `<image>` in SVG, a video poster or first frame, a CSS background image, a block of text.

## 2. Diagnose by subpart

Budget (web.dev): TTFB about 40 %, resource load delay under 10 %, load duration about 40 %, render delay under 10 %. The subpart most over budget picks the fix. Do not apply fixes from another row.

| Subpart over budget | Evidence to confirm | Fix on Shopify |
|---|---|---|
| **TTFB** | `Server-Timing` `processing` high; Liquid profile; `document-latency-insight` | `server-and-liquid.md`: restore streaming, cut Liquid cost. Field only: speculation rules (`navigation.md`) |
| **Load delay** (found late) | probe issue `LCP-LATE-DISCOVERY`, `LCP-LAZY`, `LCP-BACKGROUND-IMAGE`; image not in the HTML; requested after CSS/JS | make it an `<img>` in the HTML with `loading: 'eager'`, `fetchpriority: 'high'`; `preload: true` so the hint rides the 103 response; no JS-inserted hero; no slider that swaps `data-src` |
| **Load duration** (too many bytes or contention) | image transfer size; `image-delivery-insight`; `IMG-OVERSIZED`; many eager images | correct `sizes`; realistic `widths`; `quality`; cap high-DPR; lazy-load everything below; `fetchpriority: 'low'` on slides 2+ |
| **Render delay** | image arrives early but paints late; render-blocking CSS or sync JS; `opacity: 0` reveal; font wait for a text LCP | move/trim blocking CSS; remove fade-in on the hero; no anti-flicker; for text LCP: `font-display` and a matched fallback |

## 3. The hero image pattern

```liquid
{%- liquid
  assign is_lcp = false
  if section.index == 1 and section.location == 'template'
    assign is_lcp = true
  endif
-%}
{%- if is_lcp -%}
  {{ section.settings.image | image_url: width: 3840 | image_tag:
      widths: '375, 550, 750, 1100, 1500, 1780, 2000',
      sizes: '100vw',
      loading: 'eager', fetchpriority: 'high', preload: true }}
{%- elsif section.index > 3 -%}
  {{ section.settings.image | image_url: width: 3840 | image_tag:
      widths: '375, 550, 750, 1100, 1500', sizes: '100vw', loading: 'lazy', decoding: 'async' }}
{%- else -%}
  {{ section.settings.image | image_url: width: 3840 | image_tag:
      widths: '375, 550, 750, 1100, 1500', sizes: '100vw', loading: 'eager' }}
{%- endif -%}
```

Facts to respect:

- `section.index` starts at 1 in each location and is `nil` for static sections, in the editor and in Section Rendering API responses. `nil > 3` is false, so write the lazy branch as a positive test.
- `image_tag` adds `width`, `height`, a default `srcset`, the focal point and the image's own alt text (escaped). Do not write `alt: x | escape` inside the tag call: a filter after the last parameter applies to the whole tag and prints the HTML as text. To set another alt, assign it to a variable first. Without `preload`, `image_tag` adds `loading="lazy"` itself for lower sections.
- `preload: true` sends a `Link: rel=preload; as=image` **header** with `imagesrcset` and `imagesizes`. It does not change the tag. On a streamed page the headers go out before Liquid runs, so the hint cannot ride the first response; it helps through Early Hints on later visits to the same URL. That is why the `<img>` itself must be eager, high priority and early in the HTML: the header is a bonus, not the fix. `Verify-on: live-after-publish` for the header part.
- One `fetchpriority="high"` per page. Never together with `loading="lazy"`.
- The index does not know the fold. On a product page the main product section is index 1 and the first gallery item is the LCP: give `fetchpriority: 'high'` to `forloop.first` only, and `loading: 'lazy'` to the other media.
- The CDN picks AVIF or WebP from the `Accept` header. You cannot force a format: `format` accepts only `jpg` and `pjpg`. `format: 'pjpg'` on a PNG photo allows lossy output.
- `image_url` takes `quality` (10 to 90). Automatic quality is safe; 60 to 75 on a large hero is a real byte saving on high-DPR phones. Check for banding in the screenshot (tier B).
- `sizes` must describe the real slot. A product card in a 2-column mobile grid is `(min-width: 990px) 25vw, 50vw`, not `100vw`. Wrong `sizes` is the most common cause of oversized images.
- A DPR-3 phone picks a 1100 to 1500 px file for a 100vw hero. To cap it, use `<picture>` with a mobile `<source media="(max-width: 749px)">` whose `srcset` stops near 2 × 430 px.
- Art direction (different mobile and desktop images): one `<picture>` with `<source media>`. Two `<img>` with one hidden by CSS download both.

## 4. Specific cases

- **CSS background hero:** rewrite as `<img>` with `object-fit: cover` in a positioned wrapper. If the markup must stay, add a preload with `imagesrcset` and `fetchpriority="high"`.
- **Slideshow first slide:** only slide 1 is eager and high priority. Slides 2+ get `loading: 'lazy'` and `fetchpriority: 'low'`. The slider script must not hide slide 1 until it starts. Better: remove the carousel (`moonshot.md`).
- **Video hero:** put a responsive `<picture>` built from the video preview image behind the `<video>`, give that `<img>` `fetchpriority="high"`, and leave out the `poster` attribute. `video_tag` lazy-loads videos in lower sections by default; set `loading: 'eager'` only on a first-section video.
- **Reveal animations:** a hero that starts at `opacity: 0` or off-screen and waits for JS or a scroll observer paints late. Exclude the first section from reveal effects.
- **Popups and banners:** a cookie banner or newsletter dialog with more painted area than the hero becomes the LCP. Keep overlays small, or show them after an interaction. If an app owns it, see `apps-and-third-parties.md`.
- **Text LCP:** no resource to load, so LCP is close to FCP. It needs the font ready: system font, or one preloaded woff2 with `font_display: 'swap'` and a metric-matched fallback (`delivery.md`).
- **App block is the LCP:** move the block below the first viewport, or reserve its space and make the theme's own element the larger one.

## 5. Speed Index (10 points of the score)

Speed Index is the average time at which the visible page is painted. It is poor when the page paints early but changes much later. `points_lost.SI` above 0.5 with a good FCP means one of these:

| Evidence | Cause | Fix |
|---|---|---|
| probe: images in the first viewport with `loading="lazy"` (`IMG-LAZY-ABOVE-FOLD`) | they start after layout, and paint late | eager for the first viewport; `sizes` so they are small |
| hero or header starts at `opacity: 0`, slides in, or a reveal class is on first-viewport sections | the area counts as unpainted until the animation ends | no reveal effect in the first viewport; `scroll-trigger` classes only from section 2 down |
| a carousel advances or a video starts during load | large repaints after FCP | static first slide; video after first paint |
| font swap repaints most of the text (`FONT-DISPLAY`, late woff2 in `fonts.files`) | text paints twice | metric-matched fallback, preload of the one font file, or a system font |
| a consent banner, popup or chat bubble paints late over the page | late large paint | render the banner in the first chunk, small; popups after an interaction |
| LCP much later than FCP | the hero is the gap | section 2 of this file |

Verify: `metric_medians.SI` and `points_lost.SI`, paired.

## 6. False positives (do not flag)

- `loading="lazy"` on images below the first viewport.
- A missing preload when the image is already an eager `<img>` with `fetchpriority="high"` near the top of the HTML and load delay is within budget.
- "Not WebP/AVIF" in theme code: the CDN negotiates the format.
- A low-quality inline placeholder as an LCP fix: Chrome ignores low-entropy images as candidates; the full image is still the LCP.

## 7. Verify

Same template, paired runs (baseline preview against work preview), 3 or more: the probe's `lcp.subparts` for the subpart you worked on (throttled milliseconds; the median of 3 probe loads with `--interactions none --no-scroll`), `median_run.lcp.subpart_share` from Lighthouse, `metric_medians.LCP`, and `points_lost.LCP`. The LCP element must still be the intended one. A subpart can shrink while LCP stays the same because another subpart grew; report both.
