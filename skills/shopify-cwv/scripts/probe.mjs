#!/usr/bin/env node
// Load one page in headless Chrome, run page-probe.js, scroll the page, replay
// storefront interactions, and write one JSON file.
// This is for ATTRIBUTION (what element, what section, what app, what script) and
// for the FUNCTION CHECK (does each shopper flow still have its effect).
// Use lh-median.mjs for scores.
//
// Usage:
//   node probe.mjs --url <url> --out <file.json> [--query '<qs>'] [--expect-theme <id>]
//        [--form mobile|desktop] [--cpu <n>] [--network slow4g|fast4g|desktop|none]
//        [--interactions auto|none|<file.json>] [--consent accept [--consent-selector '<css>']]
//        [--block '<pattern>']... [--secrets <file>] [--screenshot <png>]
//        [--no-scroll] [--send-beacons]
//
// Defaults: mobile = CPU 4x + Slow 4G. desktop = CPU 1x + 10 Mbps / 40 ms.
// --expect-theme  the run is invalid when Server-Timing does not name this theme id.
// --consent accept  first accept the consent banner, then load the page again and measure
//                 that load (the state of a returning visitor who accepted tracking).
//                 The accept buttons of the common consent tools are known. For another
//                 tool, give its accept button with --consent-selector.
// --send-beacons  by default the collection endpoints of analytics and ad tags are blocked
//                 during the interaction replay, so test events do not reach the merchant's
//                 reports. The tag scripts still load and run.
//
// Interaction file (RUN_DIR/measure/interactions.json), an array of steps:
//   { "name": "add-to-cart", "click": "button[name=add]", "may_navigate": true }
//   { "name": "search-type", "type": "input[type=search]", "text": "shirt" }
//   { "name": "close-cart", "key": "Escape", "after": "add-to-cart" }
//
// stdout: a short summary. The full data is in --out.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadSecrets, BEACONS, CONSENT_ACCEPT, NETWORK, appFor, isTelemetry, ensureDirFor, here, launchOptions, loadPuppeteer, measureLock, mobileUA, publicServerTiming, signatures, sleep, storePassword, themeOf, toolsDir, unlockStorefront, withQuery } from './lib.mjs';

const args = process.argv.slice(2);
const opt = { form: 'mobile', interactions: 'auto', block: [], scroll: true };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--url') opt.url = args[++i];
  else if (a === '--out') opt.out = args[++i];
  else if (a === '--query') opt.query = args[++i];
  else if (a === '--expect-theme') opt.expectTheme = String(args[++i]);
  else if (a === '--form') opt.form = args[++i];
  else if (a === '--cpu') opt.cpu = Number(args[++i]);
  else if (a === '--network') opt.network = args[++i];
  else if (a === '--interactions') opt.interactions = args[++i];
  else if (a === '--consent') opt.consent = args[++i];
  else if (a === '--consent-selector') opt.consentSelector = args[++i];
  else if (a === '--block') opt.block.push(args[++i]);
  else if (a === '--no-scroll') opt.scroll = false;
  else if (a === '--send-beacons') opt.sendBeacons = true;
  else if (a === '--screenshot') opt.screenshot = args[++i];
  else if (a === '--tools') opt.tools = args[++i];
  else if (a === '--secrets') i++;
  else { console.error(`Unknown argument ${a}`); process.exit(2); }
}
if (!opt.url || !opt.out) { console.error('Usage: probe.mjs --url <url> --out <file.json> [options]'); process.exit(2); }
opt.cpu ??= opt.form === 'desktop' ? 1 : 4;
opt.network ??= opt.form === 'desktop' ? 'desktop' : 'slow4g';
if (opt.network !== 'none' && !NETWORK[opt.network]) { console.error(`Unknown network ${opt.network}`); process.exit(2); }
try { loadSecrets(); } catch (e) { console.error(e.message); process.exit(2); }
const target = withQuery(opt.url, opt.query);

const log = (m) => console.error(`[probe] ${m}`);
let puppeteer;
try { puppeteer = loadPuppeteer(toolsDir(opt.tools)); } catch (e) { console.error(e.message); process.exit(2); }
const probeSource = readFileSync(join(here, 'page-probe.js'), 'utf8');
const sig = signatures();
ensureDirFor(opt.out);
if (opt.screenshot) ensureDirFor(opt.screenshot);

// Standard storefront interactions. Each one has candidate selectors for the common
// themes (Dawn family, Horizon, older themes). The first visible match is used.
// `after`: run only when that step was done. `may_navigate`: the step can leave the page,
// so the data is saved before it. Steps that can navigate are last.
const AUTO = [
  { name: 'open-menu', selectors: ['header-drawer summary', '.header__icon--menu', 'button[aria-controls*="menu" i]', 'button[aria-label*="menu" i]', '.mobile-nav-toggle', '[data-drawer-toggle*="menu" i]'] },
  { name: 'close-menu', key: 'Escape', after: 'open-menu' },
  { name: 'open-search', selectors: ['details-modal.header__search summary', 'search-button button', 'button[aria-label*="search" i]', 'summary[aria-label*="search" i]'] },
  { name: 'search-type', type: ['predictive-search input[type="search"]', 'input[type="search"]', 'input[name="q"]'], text: 'sh', after: 'open-search' },
  { name: 'close-search', key: 'Escape', after: 'open-search' },
  { name: 'open-accordion', selectors: ['main .product__accordion details:not([open]) > summary', 'main .accordion details:not([open]) > summary', 'main accordion-custom details:not([open]) > summary', 'main .collapsible-content details:not([open]) > summary', '.collapsible-trigger'] },
  { name: 'slider-next', selectors: ['slideshow-component button[name="next"]', 'slider-component button[name="next"]', '.slider-button--next', '.swiper-button-next', '.flickity-button.next', '.slick-next'] },
  { name: 'change-variant', selectors: ['variant-selects input[type="radio"]:not(:checked):not(.disabled) + label', 'variant-radios input:not(:checked) + label', 'variant-picker input[type="radio"]:not(:checked) + label', '.swatch input:not(:checked) + label', 'fieldset input[type="radio"][name*="option" i]:not(:checked) + label'] },
  { name: 'quantity-plus', selectors: ['quantity-input button[name="plus"]', 'button[name="plus"]', '.quantity__button[name="plus"]', '.js-qty__adjust--plus'] },
  { name: 'open-filter', selectors: ['menu-drawer.mobile-facets__wrapper > details > summary', '.mobile-facets__open', 'facet-filters-form details > summary', '.facets__summary', 'button[aria-controls*="filter" i]', '[data-filter-toggle]'] },
  { name: 'open-filter-group', selectors: ['details.mobile-facets__details:not([open]) > summary', 'facets-form-component details:not([open]) > summary', '.facets details:not([open]) > summary'], after: 'open-filter' },
  { name: 'apply-filter', may_navigate: true, selectors: ['label.mobile-facets__label:has(input[type="checkbox"]:not(:checked):not(:disabled))', 'label.facet-checkbox:has(input[type="checkbox"]:not(:checked):not(:disabled))', '.mobile-facets__list input[type="checkbox"]:not(:checked) + *', 'facet-filters-form input[type="checkbox"]:not(:checked) + *', 'label:has(input[name^="filter."]:not(:checked):not(:disabled))', 'input[name^="filter."]:not(:checked) + label'] },
  { name: 'add-to-cart', may_navigate: true, selectors: ['product-form button[type="submit"][name="add"]', 'form[action*="/cart/add"] button[type="submit"]', 'button[name="add"]', 'add-to-cart-component button'] },
  { name: 'close-cart', key: 'Escape', after: 'add-to-cart' },
];

const release = await measureLock('probe');
const browser = await puppeteer.launch(launchOptions());
const result = {
  tool: 'shopify-cwv/probe', requested_url: target,
  conditions: { form: opt.form, cpu_slowdown: opt.cpu, network: opt.network, blocked: opt.block, beacons_blocked_in_replay: !opt.sendBeacons, consent: opt.consent || 'untouched (first visit)', chrome: await browser.version(), time: new Date().toISOString(), throttling_method: 'applied (not Lighthouse simulate): do not compare these times with Lighthouse times' },
  valid: false, problems: [],
};

try {
  const page = await browser.newPage();
  if (opt.form === 'mobile') {
    await page.setViewport({ width: 412, height: 823, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true });
    await page.setUserAgent(mobileUA(await browser.userAgent()));
  } else {
    await page.setViewport({ width: 1350, height: 940, deviceScaleFactor: 1 });
    await page.setUserAgent((await browser.userAgent()).replace('HeadlessChrome', 'Chrome'));
  }
  const cdp = await page.createCDPSession();
  await cdp.send('Network.enable');
  const jsErrors = [];
  page.on('pageerror', (e) => jsErrors.push(String(e.message || e).slice(0, 200)));
  // A blocked request is this script's own doing, not a page error.
  // The same holds for the platform's metrics exporter, which fails only because the replay blocks beacons.
  const ownDoing = (s) => /ERR_BLOCKED_BY_CLIENT/.test(s) || (!opt.sendBeacons && /Failed to fetch/i.test(s) && /metrics|beacon|\/collect\b|monorail|otlp|analytics|telemetry/i.test(s));
  page.on('console', (m) => { if (m.type() === 'error' && !ownDoing(m.text())) jsErrors.push(('console: ' + m.text()).slice(0, 200)); });
  result.js_errors = jsErrors;

  // Request log for the effect of each interaction step (fetch and XHR only).
  const reqLog = [];
  page.on('request', (rq) => { if (['fetch', 'xhr'].includes(rq.resourceType())) reqLog.push({ rq, t: Date.now() }); });
  const requestsSince = (t) => [...new Set(reqLog.filter((x) => x.t >= t).map(({ rq }) => {
    let path; try { const u = new URL(rq.url()); path = (u.origin === new URL(target).origin ? '' : u.hostname) + u.pathname; } catch { path = rq.url().slice(0, 80); }
    return `${rq.method()} ${path} ${rq.failure() ? 'blocked-or-failed' : rq.response()?.status() ?? 'pending'}`;
  }))].slice(0, 10);

  const password = storePassword();
  if (password) { const res = await unlockStorefront(page, target, password); log(`storefront password: ${res.note}`); }

  if (opt.consent === 'accept') {
    await page.goto(target, { waitUntil: 'load', timeout: 120000 });
    await sleep(2500);
    const clicked = await page.evaluate((sels) => { for (const s of sels) { const b = document.querySelector(s); if (b && b.getBoundingClientRect().height > 0) { b.click(); return s; } } return null; }, opt.consentSelector ? [opt.consentSelector] : CONSENT_ACCEPT);
    await sleep(1500);
    result.conditions.consent = clicked ? `accepted (${clicked})` : 'NOT accepted: no accept button was found (give it with --consent-selector). This file shows the first-visit state.';
    result.consent_accepted = !!clicked;
    log(`consent: ${result.conditions.consent}`);
  }

  if (opt.block.length) await cdp.send('Network.setBlockedURLs', { urls: opt.block });
  await page.evaluateOnNewDocument(probeSource);
  if (opt.network !== 'none') { const n = NETWORK[opt.network]; await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: n.latency, downloadThroughput: n.download, uploadThroughput: n.upload }); }
  if (opt.cpu > 1) await page.emulateCPUThrottling(opt.cpu);

  log(`loading ${target}`);
  const response = await page.goto(target, { waitUntil: 'load', timeout: 120000 });
  await page.waitForNetworkIdle({ idleTime: 1500, timeout: 30000 }).catch(() => {});
  await sleep(2000);

  const headers = response?.headers() || {};
  const keep = ['cache-control', 'content-encoding', 'link', 'speculation-rules', 'x-cache', 'cf-cache-status', 'alt-svc'];
  result.document = {
    status: response?.status() ?? null, final_url: page.url(), theme_id: themeOf(headers['server-timing']),
    headers: { ...Object.fromEntries(keep.filter((h) => headers[h]).map((h) => [h, headers[h].slice(0, 1500)])), 'server-timing': publicServerTiming(headers['server-timing']) },
  };
  const problems = result.problems;
  if (/\/password(\?|$|\/)/.test(page.url())) problems.push('landed on the storefront password page (put CWV_STORE_PW in the secrets file and pass --secrets, or use a shopifypreview.com link)');
  if (/\/challenge|\/cdn-cgi\/challenge/.test(page.url())) problems.push('landed on a bot challenge page: wait some minutes, then run again');
  if ((response?.status() ?? 200) >= 400) problems.push(`document status ${response.status()} (429 or 403 = bot protection: wait, then run again)`);
  if (opt.expectTheme && result.document.theme_id !== opt.expectTheme) problems.push(`expected theme ${opt.expectTheme}, but the server rendered theme ${result.document.theme_id ?? '(unknown)'}: the preview parameter was ignored or is wrong`);
  result.valid = problems.length === 0;

  if (result.valid) {
    const specHeader = headers['speculation-rules'];
    if (specHeader) {
      const specUrl = (specHeader.match(/"([^"]+)"/) || [])[1];
      if (specUrl) result.platform_speculation_rules = await page.evaluate(async (u) => { try { return await (await fetch(u)).json(); } catch (e) { return { error: String(e) }; } }, new URL(specUrl, page.url()).toString());
    }
    if (opt.screenshot) await page.screenshot({ path: opt.screenshot });

    // Snapshot 1: the page as it loaded. It goes into the result now, so nothing that
    // happens later can remove it.
    const loadData = await page.evaluate(() => __cwv.collect());
    const nameApps = (o) => { if (o && ['third-party', 'app-extension'].includes(o.owner_kind || o.kind)) { const hit = appFor(sig, o.owner || o.name); if (hit) Object.assign(o, hit); } };
    loadData.network_by_owner.forEach(nameApps);
    loadData.scripts.third_party_and_apps.forEach((s) => nameApps(s.owner));
    const html = await page.content();
    loadData.apps_detected = sig.apps.filter((a) => a.match.some((m) => html.includes(m))).map((a) => ({ app: a.app, category: a.category }));
    loadData.platform_features = sig.platform.filter((p) => p.match.some((m) => html.includes(m))).map((p) => p.feature);
    Object.assign(result, loadData);

    const lateCodes = /^(CLS-|INP-|OWNER-|THEME-MAIN|FORCED-)/;
    const takeLate = async () => {
      const late = await page.evaluate(() => __cwv.collect());
      late.loaf.by_owner.forEach(nameApps);
      result.cls = late.cls; result.interactions = late.interactions; result.loaf = late.loaf;
      result.issues = [...loadData.issues.filter((i) => !lateCodes.test(i.code)), ...late.issues.filter((i) => lateCodes.test(i.code))];
    };
    const docId = () => page.evaluate(() => performance.timeOrigin).catch(() => null);
    const firstDoc = await docId();

    if (opt.scroll) {
      log('scrolling to the end of the page (post-load layout shifts)');
      await page.evaluate(async () => {
        __cwv.mark('scroll');
        const step = innerHeight * 0.8;
        for (let y = 0; y < document.documentElement.scrollHeight; y += step) { scrollTo(0, y); await new Promise((res) => setTimeout(res, 250)); }
        await new Promise((res) => setTimeout(res, 800));
        scrollTo(0, 0);
        await new Promise((res) => setTimeout(res, 500));
      });
      await takeLate();
    }

    // ---- Interaction replay
    let steps = [];
    if (opt.interactions === 'auto') steps = AUTO;
    else if (opt.interactions !== 'none') steps = JSON.parse(readFileSync(opt.interactions, 'utf8')).map((s) => ({ name: s.name, selectors: s.click ? [s.click] : undefined, type: s.type ? [s.type] : undefined, text: s.text, key: s.key, after: s.after, may_navigate: s.may_navigate }));
    const replay = [];
    const cartCount = () => page.evaluate(async () => { try { return (await (await fetch('/cart.js', { headers: { accept: 'application/json' } })).json()).item_count; } catch { return null; } }).catch(() => null);
    if (steps.length) {
      if (!opt.sendBeacons) await cdp.send('Network.setBlockedURLs', { urls: [...opt.block, ...BEACONS] });
      result.cart = { item_count_before: await cartCount() };
      // Count DOM changes per step (child lists and the state attributes of drawers and accordions).
      await page.evaluate(() => { window.__cwvFx = { m: 0 }; new MutationObserver((l) => { window.__cwvFx.m += l.length; }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'hidden', 'aria-expanded', 'aria-hidden', 'class'] }); });
    }
    let left = false;
    for (const step of steps) {
      if (left) { replay.push({ name: step.name, status: 'skipped: an earlier step left the page' }); continue; }
      if (step.after && replay.find((x) => x.name === step.after)?.status !== 'done') { replay.push({ name: step.name, status: `skipped: ${step.after} was not done` }); continue; }
      try {
        if (step.may_navigate) await takeLate();
        const t = Date.now();
        const m0 = await page.evaluate(() => window.__cwvFx?.m ?? 0);
        let found = null, before = null;
        if (step.key) {
          await page.evaluate((n) => __cwv.mark('interaction:' + n), step.name);
          await page.keyboard.press(step.key);
        } else {
          const hit = await page.evaluate((sels) => {
            const state = (el) => ({ expanded: el.closest('[aria-expanded]')?.getAttribute('aria-expanded') ?? null, details_open: el.closest('details') ? el.closest('details').open : null, checked: (el.matches('input') ? el : el.querySelector('input') || el.control || el.previousElementSibling)?.checked ?? null });
            window.__cwvState = state;
            for (const sel of sels) {
              let list; try { list = document.querySelectorAll(sel); } catch { continue; }
              for (const el of list) {
                const b = el.getBoundingClientRect();
                const st = getComputedStyle(el);
                if (b.width > 4 && b.height > 4 && st.visibility !== 'hidden' && st.display !== 'none' && !el.disabled) {
                  el.scrollIntoView({ block: 'center' });
                  // One marked element at a time: a marker left by a step that failed must not be clicked by this step.
                  document.querySelectorAll('[data-cwv-target]').forEach((n) => n.removeAttribute('data-cwv-target'));
                  el.setAttribute('data-cwv-target', '1');
                  return { sel, before: state(el) };
                }
              }
            }
            return null;
          }, step.selectors || step.type);
          if (!hit) { replay.push({ name: step.name, status: 'not found on this page' }); continue; }
          found = hit.sel; before = hit.before;
          await sleep(400);
          await page.evaluate((n) => __cwv.mark('interaction:' + n), step.name);
          const handle = await page.$('[data-cwv-target]');
          if (step.type) { await handle.click(); await page.keyboard.type(step.text || 'a', { delay: 120 }); }
          else if (opt.form === 'mobile') await handle.tap();
          else await handle.click();
        }
        await page.waitForNetworkIdle({ idleTime: 600, timeout: 6000 }).catch(() => {});
        await sleep(900);
        const now = await docId();
        if (now !== firstDoc) {
          left = true;
          await page.waitForNetworkIdle({ idleTime: 600, timeout: 8000 }).catch(() => {});
          replay.push({ name: step.name, status: 'done', selector: found, effect: { navigated_to: page.url(), requests: requestsSince(t).filter((x) => !isTelemetry(x)), had_effect: true, signature: `navigated: ${(() => { try { const u = new URL(page.url()); return u.pathname.replace(/\/variants\/\d+/, '/variants/<id>') + ([...u.searchParams.keys()].filter((k) => !/^(preview_theme_id|_fd|pb|_pos|_sid|_ss|_psq|variant)$/.test(k)).sort().map((k) => ` ?${k}`).join('')); } catch { return page.url(); } })()} · http ${await page.evaluate(() => performance.getEntriesByType('navigation')[0]?.responseStatus ?? 0).catch(() => 0)}` } });
          continue;
        }
        const after = found ? await page.evaluate(() => { const el = document.querySelector('[data-cwv-target]'); const s = el ? window.__cwvState(el) : null; document.querySelectorAll('[data-cwv-target]').forEach((n) => n.removeAttribute('data-cwv-target')); return s; }) : null;
        const mutations = (await page.evaluate(() => window.__cwvFx?.m ?? 0)) - m0;
        const requests = requestsSince(t).filter((x) => !isTelemetry(x));
        const stateChanged = before && after ? Object.keys(before).filter((k) => before[k] !== after[k]).map((k) => `${k}: ${before[k]} -> ${after[k]}`) : [];
        const urlNow = page.url();
        const effect = { dom_mutations: mutations, requests, state_changed: stateChanged, url_changed_in_place: urlNow !== (replay.lastUrl ?? result.document.final_url) ? urlNow : null, had_effect: mutations > 0 || requests.length > 0 || stateChanged.length > 0 };
        replay.lastUrl = urlNow;
        // `signature` is what the keep test compares between the baseline and the work copy.
        effect.signature = [...requests.map((x) => x.replace(/\/variants\/\d+\//, '/variants/<id>/')), ...stateChanged].sort().join(' | ') || (mutations > 0 ? 'dom only' : 'none');
        // A step that did nothing is not "done": the control is there, but the feature did not respond.
        replay.push({ name: step.name, status: effect.had_effect ? 'done' : 'no effect', selector: found || undefined, key: step.key, effect });
      } catch (e) {
        await page.evaluate(() => document.querySelectorAll('[data-cwv-target]').forEach((n) => n.removeAttribute('data-cwv-target'))).catch(() => {});
        replay.push({ name: step.name, status: `error: ${String(e.message || e).slice(0, 120)}` });
      }
    }
    delete replay.lastUrl;
    result.interaction_replay = replay;
    if (steps.length) {
      result.cart.item_count_after = await cartCount();
      const add = replay.find((x) => x.name === 'add-to-cart');
      if (add?.status === 'done') add.effect.cart_item_count = `${result.cart.item_count_before} -> ${result.cart.item_count_after}`;
    }
    if (!left) { await page.evaluate(() => __cwv.mark('idle')); await takeLate(); }
    else result.notes = ['a step navigated to a new page: cls, interactions and loaf are from before that step'];
  }
} catch (e) {
  result.valid = false;
  result.problems.push(String(e.message || e));
} finally {
  await browser.close();
  release();
}

writeFileSync(opt.out, JSON.stringify(result, null, 2));
log(`wrote ${opt.out}${result.valid ? '' : ' (INVALID: ' + result.problems.join('; ') + ')'}`);
console.log(JSON.stringify({
  out: opt.out, valid: result.valid, problems: result.problems, theme_id: result.document?.theme_id ?? null, consent: opt.consent ? result.conditions.consent : undefined,
  lcp: result.lcp && { time_ms: result.lcp.time_ms, selector: result.lcp.selector, section: result.lcp.section, subparts: result.lcp.subparts },
  cls: result.cls && { total: result.cls.total, by_phase: result.cls.by_phase },
  slowest_interactions: (result.interactions || []).slice(0, 4).map((i) => `${i.phase.replace('interaction:', '')} ${i.duration_ms} ms`),
  replay: Object.fromEntries((result.interaction_replay || []).map((s) => [s.name, s.status])),
  scroll_note: result.cls?.by_phase?.scroll > 0.05 ? 'scroll-phase CLS is an upper limit: the probe scrolls faster than a person. Find the cause, then confirm with field CLS.' : undefined,
  cart: result.cart, js_errors: (result.js_errors || []).length, issue_codes: (result.issues || []).map((i) => i.code),
}));
