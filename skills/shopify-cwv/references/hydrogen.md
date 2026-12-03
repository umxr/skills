# Hydrogen and Oxygen

Read this when the project has `@shopify/hydrogen` in `package.json`.

**Scope: audit and plan only.** This skill does not run its fix loop on a Hydrogen app. The loop depends on Shopify theme copies, the theme CLI and Liquid file ownership, and none of that exists here; a Hydrogen loop needs build, type-check and deployment gates that are not built or tested in this skill. So: the audit orchestrator measures production, writes the findings and the plan, and stops. The summary must say this in its first lines. The plan is written so that a developer (or a later agent session with the project's own test commands) can do it task by task.

The measurement scripts work on any URL. What changes against a theme: there are no sections or Liquid files to join to, the app controls the server and its headers, and hydration is the main INP and TBT risk.

Read the Hydrogen version and the router in `package.json` first (Hydrogen 2026-10 works with more than one framework; the starter uses React Router). Check current docs for that version before you cite an API: `https://shopify.dev/docs/storefronts/headless/hydrogen`.

## Phase map (in place of Phases 1 to 5 of the audit brief)

| Audit phase | On Hydrogen |
|---|---|
| 1 Page set and map | No `theme-scan`. Write `measure/routes.json`: URL → route file → the components that render the first viewport (read `app/routes/`). |
| 2 Field | The same (`field.mjs`). |
| 3 Baseline | Live only: `lh-median` 5 runs mobile, 3 desktop; probe with an `interactions.json` written for this app's selectors. No theme copies, no `--expect-theme`. The probe's `section` fields are empty; use `selector`. |
| 4 Experiments | The same block-pattern experiments. Owner kinds are `first-party` (the app's bundles) and `third-party`. |
| 5 Specialists | The same lenses. Each reads this file with its own reference. The `server` lens covers loaders, caching and streaming; the `apps` lens covers third-party scripts. Liquid-specific fixes do not apply. |
| 6 to 8 | The same. Every task has `Verify-on: preview deployment` and names the project's own test, type-check and build commands. |

## What differs

- Join measured elements to route files and components by reading the route for the URL (`app/routes/…`).
- A developer verifies a fix on an Oxygen preview deployment, or on a local production build (`npx shopify hydrogen build`, then `preview`), with `lh-median` against the same routes on a build of the base commit. Check the command flags with `--help`. Nothing in this skill deploys.
- The Shopify Web Performance report gets data from Hydrogen only when analytics is set up. If it is not, say so and recommend it.
- Platform speculation rules, Early Hints and streamed Liquid do not apply. You own all of it.

## Levers, in the usual order of effect

1. **Loader strategy (TTFB, LCP).** Run Storefront API queries in parallel (`Promise.all`), not one after another. Return critical data awaited and non-critical data as promises, rendered with `<Suspense>` + `<Await>` so the shell streams. The Subrequest Profiler in the dev server shows the waterfall per route.
2. **Sub-request cache.** Every `storefront.query` gets a `cache:` option: long for menus and shop data, short for products and collections, none for anything per customer. The helper names depend on the Hydrogen version (`storefront.CacheLong()` in many versions; check the installed version's docs and the project's own code before you write one). A query without a cache option is a finding.
3. **Full-page cache on Oxygen** is opt-in with the `Oxygen-Cache-Control` response header (with `stale-while-revalidate`). Use it for anonymous pages. Never cache a response that has `Set-Cookie` or customer data: a caching mistake can show one customer's data to another. If in doubt, do not cache the page.
4. **LCP image.** The Hydrogen `Image` component (check the import path for the installed version) with a real `sizes`, explicit `aspectRatio`, `loading="eager"` and `fetchPriority="high"` for the one LCP image; lazy for the rest. Preload it from the route's `links`/meta when it is discovered late.
5. **Hydration (TBT, INP).** Less JavaScript in the root and in every route: split by route, lazy-load below-the-fold components and heavy widgets, keep interactive islands small. Measure interactions during hydration; that is where INP fails.
6. **Third-party scripts.** Load through the framework's script component with the CSP nonce, after hydration, or on intent. Analytics through Hydrogen's `Analytics` components.
7. **Navigation.** `<Link prefetch="intent">` (or `viewport`), optimistic UI for cart and variant (`useOptimisticCart`, `useOptimisticVariant`), your own speculation rules for document navigations if the app is not a full SPA, and bfcache checks as in `navigation.md`. Soft navigations are not measured by Lighthouse; CrUX has experimental soft-navigation metrics.
8. **Headers you control here** (and not on Liquid): `Cache-Control`, `Link` preloads, `Speculation-Rules`, `No-Vary-Search`. Check that bots get a complete response (streaming should wait for all data for crawlers).
9. **Bundle.** The build prints a bundle report. Look for duplicated libraries and large client-only dependencies.

## Plan format

The same task format. Group the tasks in this order, so a developer can stop after any group: 1 root layout, entry server, headers and cache; 2 shared components (Image wrapper, product card, header, cart); 3 routes; 4 interactions and navigation. Each task's `Verify` line: the project's type check, lint, unit tests and build pass; `lh-median` paired between a build of the base commit and a build of the change.
