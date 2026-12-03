# INP and TBT on Shopify

Read this when TBT loses points, when field INP is not good, or when the probe shows a slow interaction.

TBT (lab, 30 % of the score) and INP (field) share one cause: long tasks on the main thread. TBT counts them during load. INP counts the worst interaction of the visit. Lighthouse does not measure INP; the probe replays interactions under 4x CPU, and field data tells the truth.

## 1. The interactions to test

`probe.mjs --interactions auto` tries these on each page and reports the ones it finds: open menu, open search, type in search, open accordion, slider next, change variant, quantity plus, open filter, open a filter group, apply filter, add to cart, close cart. Each step in `interaction_replay` has a `status` and an `effect` (requests, DOM changes, state changes, a `signature`). `not found on this page` or `no effect` for an interaction that the page has means the theme uses other selectors: the orchestrator writes `RUN_DIR/measure/interactions.json` (`measurement.md` section 1) and runs again. An untested interaction is reported as untested, not as fast.

Also take the field targets: `interaction_to_next_paint_target` from Shopify Web Performance names the real slow elements.

Interactions during load matter most: real users tap before the page is idle. If the probe's interactions are all fast but field INP is poor, run the Chrome DevTools trace with the click 1 to 2 seconds after navigation starts.

## 2. Diagnose by phase

Each interaction in the probe has `input_delay_ms`, `processing_ms`, `presentation_ms`. Do not touch a handler until you know which phase is large.

| Phase | Trigger | Usual cause on a storefront | Fix |
|---|---|---|---|
| Input delay | > 50 ms | another script is running: app scripts, pixels, a theme script that starts late, hydration | cut or defer the script (`loaf.by_owner`); break up theme startup work; fewer third parties |
| Processing | > 100 ms | the handler: re-rendering a whole section with `innerHTML`, a sync loop over all variants, analytics listeners that run first | feedback first, then yield, then work; replace small nodes; one request, not three |
| Presentation delay | > 50 ms | style and layout: large DOM, many stylesheets, broad `:has()` selectors, layout thrash, animating `width`/`top` | smaller DOM, `content-visibility`, scoped selectors, `transform`/`opacity` animations |

`loaf.by_owner` gives script time in long frames by owner (`theme`, `platform`, `pixels`, `app-extension`, `third-party`) with `forced_layout_ms`. `loaf.worst_frames` names the function and the invoker.

## 3. Fix patterns

**Feedback first, then yield, then work.**

```js
const yieldToMain = () => globalThis.scheduler?.yield?.() ?? new Promise((r) => setTimeout(r, 0));

button.addEventListener('click', async (event) => {
  event.preventDefault();
  button.setAttribute('aria-busy', 'true');   // 1. visible state change in this frame
  await yieldToMain();                         // 2. let the browser paint
  const res = await fetch(cartAddUrl, { method: 'POST', body: formData });           // 3. work
  // ...
});
```

`cartAddUrl` must come from Liquid (`{{ routes.cart_add_url }}` in a `data-` attribute or the form's `action`), so that locale prefixes work. A global `window.routes` object exists only in Dawn-family themes; do not assume it.

Yielding helps only if the paint can happen before the rest. Check the next frame in the probe.

**Add to cart:** one request. Send `sections` (ids of the cart drawer and the bubble) and `sections_url` in the `/cart/add.js` body, and replace only those nodes from the response. Do not fetch `/cart.js` again. Do not re-render the product section.

**Variant change:** update the price, the button state and the media by replacing small nodes. Read all DOM values first, then write. Do not loop over every variant on each change; build a lookup once. Use `product.options_with_values`; load a variant's data with the Section Rendering API when the product has hundreds of variants.

**Cart drawer, menu drawer, mega menu, filter panel:** animate `transform`, never `width`, `left` or `height`. Build heavy contents on first open (or fetch with the Section Rendering API on `pointerenter` / `focusin`), not on every page load. One menu for mobile and desktop, not two copies in the DOM.

**Filters and predictive search:** debounce input (about 200 to 300 ms), cancel the old request with `AbortController`, replace only the product grid and the active-filter list.

**Quantity inputs:** update the number at once, debounce the `/cart/change.js` call.

**Native elements delete handler code:** `<details>` and `<details name="group">` for accordions; `<dialog>` with `commandfor`/`command` buttons or the Popover API for drawers and modals (feature-detect; keep a small fallback); CSS scroll snap for carousels. Less JavaScript on the page is less input delay everywhere. These are tier B: check focus handling, Escape and screen-reader labels.

**CSS that costs each interaction:** many stylesheets and broad selectors make every style recalculation slow. A rule like `.tab:has(.item.active) > .header *` can restyle most of the DOM on a tap; Shopify measured a 20 % INP improvement from replacing one such rule with a data attribute. Search the CSS for `:has(` with a wide subject and for `*` at the end of long selectors.

**DOM size:** above about 1,400 elements, style and layout cost shows. Probe `sections[].elements` names the largest sections. Usual bulk: repeated inline SVG icons (use one sprite with `<use href>`), duplicate menus, hidden mega-menu content, 48 product cards with full markup, product JSON printed per card. `content-visibility: auto` with `contain-intrinsic-size: auto <height>` on sections below the first viewport skips their layout until needed.

**Theme startup work (TBT):** TBT counts only the part of each task above 50 ms, so the aim is no long task, not less total work. Break the theme's startup into steps and yield between them (`await yieldToMain()` between section initialisers, between batches of `customElements.define`, inside long `DOMContentLoaded` handlers); start the components of the first viewport first and the others in idle time. Then: `defer` or `type="module"` on every theme script; no work at `DOMContentLoaded` that can wait for first use; dynamic `import()` inside the first interaction or an IntersectionObserver for below-the-fold components; remove jQuery and its plugins where a few lines of DOM code do the job; split one large "theme.js" by template with `{% if template.name == 'product' %}`.

**Third parties:** `apps-and-third-parties.md`.

## 4. Traps

- A "delay everything until the first interaction" script makes the first tap pay for every script at once. See `principles.md`, rule 4.
- Do not report INP from a session with no interaction.
- Hover is not an interaction for INP. The probe filters on `interactionId`.
- Moving a tag into a custom pixel removes most of its main-thread cost, not all: the lax sandbox is an iframe. App pixels run in a worker.
- Passive listeners, memoization and `requestIdleCallback` help only when a measurement shows the cost they remove.

## 5. Verify

Run the probe with the same interaction file before and after: compare `duration_ms` and the three phases for the same step. For TBT: `metric_medians.TBT`, `points_lost.TBT` and `script_cpu` by owner from `lh-median`. Then the function check: every step's `status` and `effect.signature` equal the baseline probe's (`probe-base-<name>.json`), `cart.item_count_after` rises by the same amount, and `js_errors` did not grow. A faster handler that no longer sends `POST /cart/add` is a broken feature, and the signature shows it.
