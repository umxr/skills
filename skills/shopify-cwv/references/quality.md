# The other three categories: Accessibility, Best Practices, SEO

Read this for the quality lens. "100 across the board" includes these scores, and performance work can lower them (a native `<details>` with no label, an image with no alt, a console error from a deferred script). Two jobs: **fix what the theme owns**, and **let nothing get worse**.

## 1. Evidence

`lh-median --categories all` (label `baseline-all`) gives, per page and form factor: `categories` (`accessibility`, `best-practices`, `seo`) and `other_category_failures` (the audit ids with a score under 1). For the detail of one audit, read it from the raw report file of that run:

```sh
jq '.audits["color-contrast"] | {score, items: [.details.items[]? | {node: .node.selector, snippet: .node.snippet}] | .[:10]}' \
  .cwv/measure/baseline-all.mobile.<page>.1.json
```

Join each node to its section the same way as an LCP element (the selector, then `scan.json`).

## 2. Usual theme-owned failures and the fix

| Audit id | Cause in a theme | Fix | Tier |
|---|---|---|---|
| `image-alt` | raw `<img>` with no `alt`; decorative images with no `alt=""` | `image_tag` (uses the image's alt), or `alt=""` for decoration | A |
| `button-name`, `link-name` | icon-only buttons and links (cart, search, menu, social, slider arrows) | `aria-label` from a locale string, or visually hidden text | A |
| `label`, `select-name` | newsletter and search inputs with a placeholder only; quantity and sort selects | `<label>` (can be visually hidden) | A |
| `color-contrast` | brand colours on buttons, sale badges, placeholder text | this is a design change: propose the nearest passing colour | C (design) or M |
| `heading-order` | sections that use fixed `h2`/`h4` | a heading-level setting, or correct the levels | B |
| `target-size` | small icon links, pagination | padding to 24 × 24 CSS px or more | B |
| `meta-viewport` | `user-scalable=no` or `maximum-scale=1` | remove them | A |
| `html-has-lang`, `document-title`, `meta-description` | missing in a layout or template | `lang="{{ request.locale.iso_code }}"`, `page_title`, `page_description` | A |
| `aria-*`, `duplicate-id-aria` | one snippet rendered twice with a fixed `id` (mobile and desktop menus) | ids from `section.id` or a suffix | A |
| `errors-in-console` | a script that calls a missing element or a removed dependency; a 404 asset | fix or remove the caller | A |
| `deprecations`, `third-party-cookies`, `inspector-issues` | mostly apps and tags | owner in the ledger; merchant action | M |
| `image-size-responsive`, `image-aspect-ratio` | wrong `sizes`, hard-coded dimensions | `lcp.md` section 3 | A |
| `crawlable-anchors`, `link-text` | `href="#"` buttons, "click here" | real URLs, or `<button>`; clear text | A |
| `is-crawlable`, `robots-txt`, `canonical`, `hreflang`, `structured-data` | often the password page, a preview URL, or a real misconfiguration | check on the **live** URL only: preview themes and locked stores fail these by design. Do not flag a preview | — |

## 3. Guards

- A failure that comes from an app's markup or script has the app as its owner: ledger and merchant action, not a theme task.
- Do not add an accessibility overlay or widget. It adds script and fixes nothing in the markup.
- Do not hide content from assistive technology to silence an audit (`aria-hidden` on a failing element).
- Lighthouse checks only a part of accessibility. A score of 100 is not a statement of conformance; say so.
- Best Practices and SEO on a preview theme are lower than on live for platform reasons (preview bar, `noindex`). Compare preview with preview.

## 4. Verify

A paired run, baseline preview against work preview: `lh-median.mjs --label final-all --runs 1 --categories all --query '<baseline qs>' --vs-query '<work qs>'`. Never compare a preview with the live `baseline-all`. Each fixed audit id is gone from `other_category_failures`; no new id appears; no category score is lower.
