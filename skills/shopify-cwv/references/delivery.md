# Delivery: CSS, JavaScript, fonts, images, HTML

Read this when FCP, Speed Index or TBT loses points to theme code, when the render-blocking list is long, or when bytes are high.

## 1. Head order (the cheapest FCP win on most themes)

Shopify streams the HTML: it sends the layout up to `{{ content_for_header }}` first, before the sections render. Everything above that tag reaches the browser early. Everything below arrives with the second chunk.

Target order in `<head>`:

1. `charset`, `viewport`
2. first-paint CSS (one small file, or inlined) and the one or two font preloads
3. the import map and `modulepreload` links with `fetchpriority="low"`
4. settings-driven CSS variables (`{% style %}`)
5. `{{ content_for_header }}` (plain, no filter, not inside `if`/`capture`/a snippet)
6. everything else

Dawn-based themes put CSS below the tag; Horizon puts it above. Moving it is **tier B, measured alone**: the order of stylesheets changes, so rules that tie on specificity with the platform's `styles.css` or `.shopify-payment-button` styles can flip (wrap theme base rules in `@layer` if needed), and inline scripts that read `Shopify.*` must stay below the tag. `shot-diff` on all core templates, mobile and desktop, decides. The gain shows fully only on the live theme (previews do not stream): `Verify-on: live-after-publish` for the streaming part, preview for the no-regression part.

Shopify sends Early Hints (103) automatically for render-blocking stylesheets and blocking scripts, and preconnects for up to three third-party origins that host blocking resources. So `stylesheet_tag: preload: true` on a head stylesheet is mostly redundant. Theme preloads (`preload_tag`, `image_tag: preload: true`) are sent as `Link` headers and share the same header space: keep them to one or two things that the first paint needs. On a streamed page the response headers leave before the sections render, so a preload that a section asks for can reach the browser only through Early Hints on a later request for that URL. Do not count on a preload header for the first visit; put the tag early in the HTML.

## 2. CSS

- **Count and place.** Each `<link rel="stylesheet">` in the head blocks first paint. Each one in the body blocks the content after it. Dawn-style themes link a file per component, often many times (the probe reports `stylesheets.in_body` and `duplicates`).
- **Fix:** one small first-paint file in the head for the header, the first section types of each template and base typography. Everything else either goes in `{% stylesheet %}` tags in its section/block/snippet (Shopify bundles these per page into one file that includes only the CSS of files in that page's render tree) or loads without blocking:

```liquid
<link rel="stylesheet" href="{{ 'component-cart-drawer.css' | asset_url }}" media="print" onload="this.media='all'">
<noscript>{{ 'component-cart-drawer.css' | asset_url | stylesheet_tag }}</noscript>
```

  Use the non-blocking form only for CSS that is not needed in the first viewport, or it causes a layout shift.
- `{% stylesheet %}` facts: one tag per file, no Liquid inside, injected once per file. The bundle is linked from `content_for_header`, so it arrives with the second chunk: do not put first-paint CSS there.
- **Inline critical CSS:** `<style>{{ 'critical.css' | inline_asset_content }}</style>`. It removes a request but grows every HTML response and is not cached. With same-origin HTTP/3 and Early Hints a small blocking file is often as fast. Measure both; keep the faster.
- Settings-driven values go in `{% style %}` as CSS variables, not in `.css.liquid` files.
- No `@import` in CSS (serial requests).
- Unused CSS: the `unused-css-rules` audit and DevTools Coverage give the list. Remove rules for sections that no template uses; split a 100 KB `theme.css` by template with `{% if template.name == … %}`.
- Selector cost: see `inp.md` (broad `:has()`).

## 3. JavaScript

- Every theme script: `defer`, or `type="module"` (deferred by default). `script_tag` makes a parser-blocking script: replace it with a `<script defer>` tag. `async` only for independent third-party scripts.
- Modules without a build step (the Horizon pattern): an import map that maps names to `asset_url` values (this keeps the `?v=` cache hash working), `modulepreload` with `fetchpriority="low"` for the few core modules, feature scripts as `type="module" fetchpriority="low"`, and template gates:

```liquid
<script type="importmap">{ "imports": { "@theme/utilities": "{{ 'utilities.js' | asset_url }}" } }</script>
<link rel="modulepreload" href="{{ 'utilities.js' | asset_url }}" fetchpriority="low">
{%- if template.name == 'product' -%}
  <script src="{{ 'variant-picker.js' | asset_url }}" type="module" fetchpriority="low"></script>
{%- endif -%}
```

- Load on need: dynamic `import()` in the first interaction or an IntersectionObserver for below-the-fold components (reviews, recommendations, maps, 3D models, quick view).
- Remove: jQuery and its plugins when a few lines replace them (check every use first; if the theme depends on it everywhere, the removal is a moonshot task); slider libraries (CSS scroll snap); lazysizes (native `loading`); scroll-animation libraries (CSS `animation-timeline: view()` inside `@supports`, tier B); instant.page-style prefetchers (the platform already sends speculation rules); polyfills for browsers the theme does not support; duplicate copies of a library.
- Shopify minifies CSS and ES5 JS in `assets/` on request, but not modern-syntax JS. Brotli hides most of it; a theme with large unminified modules can gain from a build step (out of scope unless the repo already has one).
- `{% javascript %}` bundles are loaded with `defer` from `content_for_header`.
- Lighthouse `unused-javascript`, `legacy-javascript-insight`, `duplicated-javascript-insight` and `bootup-time` name files. Join them to `script_cpu` by owner so the task targets theme files only.

## 4. Fonts

```liquid
{%- assign body_font = settings.type_body_font -%}
{%- unless body_font.system? -%}
  {{ body_font | font_url | preload_tag: as: 'font', type: 'font/woff2' }}
{%- endunless -%}
{% style %}
  {{ body_font | font_face: font_display: 'swap' }}
  @font-face {
    font-family: "Body Fallback";
    src: local("Arial");
    size-adjust: 107%; ascent-override: 92%; descent-override: 24%; line-gap-override: 0%;
  }
  {%- if body_font.system? -%}
    :root { --font-body-family: {{ body_font.family }}, {{ body_font.fallback_families }}; }
  {%- else -%}
    :root { --font-body-family: "{{ body_font.family }}", "Body Fallback", {{ body_font.fallback_families }}; }
  {%- endif -%}
{% endstyle %}
```

- `font_face` sets no `font-display` by default: pass `font_display: 'swap'` (or `'optional'` for no swap shift).
- `preload_tag` with `as: 'font'` adds `crossorigin` itself. `font_url` and `font_face` return nothing for system fonts: guard with `font.system?`.
- Preload only the one or two files used in the first viewport. Each extra preload competes with the LCP image.
- Quote the web font's family name (names with digits or spaces need it). A system font needs no fallback face and no quotes: its `family` is already a stack.
- The override numbers above are examples. Derive them for the real font pair (measure the fallback and the web font at the same size, or use a metrics tool) and set a unitless `line-height`. Tier B.
- Shopify library fonts are served from the shop domain (`/cdn/fonts/…`): a `preconnect` to `fonts.shopifycdn.com` is then wasted. Check the font URLs in the probe (`fonts.files`) before keeping or removing it.
- Fewer files: each weight and style is a file. Three or four is normal; more than four is a finding. A self-hosted variable woff2 in `assets/` (subset first) can replace several.
- Third-party font hosts (Google Fonts, Typekit) add a connection and a blocking CSS file: self-host with `{{ 'brand.woff2' | asset_url }}`.
- Icon fonts: replace with inline SVG or a sprite.
- System font stack (tier C): zero bytes, zero swap. `font_picker` values such as `system_ui_n4`.

## 5. Images beyond the LCP

- All images through `image_url` + `image_tag` with real `widths` and `sizes` (`lcp.md`, section 3). `img_url` is deprecated.
- Below the first viewport: `loading: 'lazy'`, `decoding: 'async'`. In the first viewport: eager, and only the LCP has high priority.
- Product cards: `sizes` from the grid columns; the hover second image is `loading="lazy"`.
- SVG icons: do not inline the same icon 50 times; one sprite with `<use href>` or a CSS mask.
- External video: facade. Shopify-hosted video: `video_tag` (lazy by default in lower sections). 3D models: load the viewer on click.
- GIFs: replace with video.

## 6. HTML size

A large HTML document delays everything and costs parse time on the phone. Usual bulk: repeated inline SVG, two full menus, hidden mega-menu and drawer contents, full `{{ product | json }}` per card or all variants as JSON, inline scripts with large settings objects, whitespace from Liquid (use `{%- -%}`). The probe reports `dom.html_bytes`, `dom.inline_svgs` and elements per section.

## 7. Lint as a gate

`bash scripts/cli.sh theme check --path <PROJECT_DIR> --output json` flags `ParserBlockingScript`, `ImgWidthAndHeight`, `RemoteAsset`, `ContentForHeaderModification`, `ValidScopedCSSClass` and, when enabled in `.theme-check.yml`, `AssetSizeCSS` and `AssetSizeJavaScript`. Run it on changed files after every task: a fix must not add an offence.
