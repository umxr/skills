// In-page probe. Install it before the page loads, then call `__cwv.collect()`.
//
// - With scripts/probe.mjs: installed for you.
// - With Chrome DevTools MCP: pass this file's text as `initScript` to
//   `navigate_page`, then `evaluate_script` with `() => __cwv.collect()`.
//
// Every element is reported with a selector, its Shopify section id and its app
// block id, so a finding can be joined to a Liquid file.
(() => {
  if (window.__cwv) return;
  const S = { phase: 'load', phases: new Set(['load']), lcp: null, shifts: [], events: new Map(), loaf: [] };

  const cssEscape = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s);
  function selectorOf(el) {
    if (!el || el.nodeType !== 1) return null;
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && parts.length < 5) {
      if (node.id) { parts.unshift(`${node.tagName.toLowerCase()}#${cssEscape(node.id)}`); break; }
      const cls = [...node.classList].slice(0, 2).map((c) => '.' + cssEscape(c)).join('');
      let part = node.tagName.toLowerCase() + cls;
      const sibs = node.parentElement ? [...node.parentElement.children].filter((c) => c.tagName === node.tagName) : [];
      if (sibs.length > 1) part += `:nth-of-type(${sibs.indexOf(node) + 1})`;
      parts.unshift(part);
      node = node.parentElement;
    }
    return parts.join(' > ');
  }
  const sectionOf = (el) => el?.closest?.('[id^="shopify-section-"]')?.id || null;
  const appBlockOf = (el) => el?.closest?.('.shopify-app-block, [id^="shopify-block-"]')?.id || null;
  const where = (el) => ({ selector: selectorOf(el), section: sectionOf(el), app_block: appBlockOf(el) });
  const r = (n, d = 0) => (n == null || Number.isNaN(n) ? null : Math.round(n * 10 ** d) / 10 ** d);

  // Shopify-aware owner of a URL. Theme assets are under /cdn/shop/t/, so a
  // "cdn" substring test must never decide what is third party.
  function ownerOf(u) {
    let url;
    try { url = new URL(u, location.href); } catch { return { kind: 'other', name: String(u).slice(0, 60) }; }
    const h = url.hostname, p = url.pathname;
    const ext = p.match(/\/extensions\/[0-9a-f-]{8,}\/([^/]+?)(?:-\d+)?\//i);
    if (ext) return { kind: 'app-extension', name: ext[1] };
    if (/\/(cdn\/)?shopifycloud\//.test(p) || /\/cdn\/s\/trekkie|\/checkouts\/internal\//.test(p)) {
      return { kind: 'platform', name: (p.match(/shopifycloud\/([^/]+)/) || [])[1] || 'shopify' };
    }
    if (/\/(cdn\/)?wpm\/|web-pixels/.test(p)) return { kind: 'pixels', name: 'web-pixels' };
    if (/\/cdn\/shop\/t\/\d+\/|\/s\/files\/[\d/]+\/t\/\d+\//.test(p)) return { kind: 'theme', name: p.split('/').pop() };
    if (/\/cdn\/fonts\//.test(p) || h === 'fonts.shopifycdn.com') return { kind: 'shopify-font', name: p.split('/').pop() };
    if (/\/cdn\/shop\/|\/s\/files\//.test(p)) return { kind: 'merchant-file', name: p.split('/').pop() };
    if (h === location.hostname) return url.pathname === location.pathname ? { kind: 'document-inline', name: 'inline scripts in the HTML' } : { kind: 'first-party', name: p };
    if (/(^|\.)shopify(cdn|svc)?\.com$|(^|\.)shop\.app$/.test(h)) return { kind: 'platform', name: h };
    return { kind: 'third-party', name: h.replace(/^www\./, '') };
  }

  const observe = (type, cb, extra = {}) => {
    try { new PerformanceObserver((l) => l.getEntries().forEach(cb)).observe({ type, buffered: true, ...extra }); } catch { /* unsupported */ }
  };

  observe('largest-contentful-paint', (e) => {
    const el = e.element;
    S.lcp = {
      time_ms: r(e.startTime), size: e.size, url: e.url || null, tag: el?.tagName || null, ...where(el),
      loading: el?.getAttribute?.('loading') || null, fetchpriority: el?.getAttribute?.('fetchpriority') || null,
      sizes: el?.getAttribute?.('sizes') || null, text: el && !e.url ? (el.textContent || '').trim().slice(0, 80) : null,
      is_img_element: el?.tagName === 'IMG', is_video: el?.tagName === 'VIDEO',
    };
  });

  observe('layout-shift', (e) => {
    S.shifts.push({
      value: e.value, time_ms: r(e.startTime), had_recent_input: e.hadRecentInput, phase: S.phase,
      sources: (e.sources || []).slice(0, 4).map((s) => ({
        ...where(s.node), from: s.previousRect && [r(s.previousRect.y), r(s.previousRect.height)], to: s.currentRect && [r(s.currentRect.y), r(s.currentRect.height)],
      })),
    });
  });

  observe('event', (e) => {
    if (!e.interactionId) return; // hover and other non-interaction events are not INP
    const prev = S.events.get(e.interactionId);
    if (prev && prev.duration_ms >= e.duration) return;
    S.events.set(e.interactionId, {
      phase: S.phase, type: e.name, start_ms: r(e.startTime), duration_ms: r(e.duration),
      input_delay_ms: r(e.processingStart - e.startTime), processing_ms: r(e.processingEnd - e.processingStart),
      presentation_ms: r(e.startTime + e.duration - e.processingEnd), ...where(e.target),
    });
  }, { durationThreshold: 16 });

  observe('long-animation-frame', (e) => {
    S.loaf.push({
      start_ms: r(e.startTime), duration_ms: r(e.duration), blocking_ms: r(e.blockingDuration), phase: S.phase,
      scripts: (e.scripts || []).map((s) => ({
        url: s.sourceURL || '', fn: s.sourceFunctionName || '', invoker: s.invoker || '', invoker_type: s.invokerType || '',
        duration_ms: r(s.duration), forced_layout_ms: r(s.forcedStyleAndLayoutDuration),
      })),
    });
  });

  function clsOf(shifts) {
    // Session windows: max 5 s, gap under 1 s. The worst window is the CLS.
    let best = 0, cur = 0, first = 0, last = -Infinity;
    for (const s of shifts.filter((x) => !x.had_recent_input)) {
      if (s.time_ms - last < 1000 && s.time_ms - first < 5000) cur += s.value;
      else { cur = s.value; first = s.time_ms; }
      last = s.time_ms;
      best = Math.max(best, cur);
    }
    return r(best, 4);
  }

  function collect() {
    const vw = innerWidth, vh = innerHeight;
    const nav = performance.getEntriesByType('navigation')[0] || {};
    const act = nav.activationStart || 0;
    const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null;
    const resources = performance.getEntriesByType('resource');
    const issues = [];
    const issue = (code, severity, message, target, evidence) => issues.push({ code, severity, message, target: target || null, evidence: evidence || null });

    // ---- LCP and its four subparts
    let lcp = S.lcp && { ...S.lcp };
    if (lcp) {
      const ttfb = Math.max(0, (nav.responseStart || 0) - act);
      const res = lcp.url ? resources.filter((x) => x.name === lcp.url).pop() : null;
      const reqStart = res ? Math.max(ttfb, (res.requestStart || res.startTime) - act) : ttfb;
      const resEnd = res ? Math.max(reqStart, res.responseEnd - act) : ttfb;
      const total = Math.max(1, lcp.time_ms - act);
      const sub = { ttfb_ms: r(ttfb), load_delay_ms: r(reqStart - ttfb), load_duration_ms: r(resEnd - reqStart), render_delay_ms: r(total - resEnd) };
      lcp.subparts = sub;
      lcp.subpart_share = Object.fromEntries(Object.entries(sub).map(([k, v]) => [k.replace('_ms', ''), r((v / total) * 100)]));
      lcp.resource = res ? { transfer_bytes: res.transferSize, priority_hint: lcp.fetchpriority, initiator: res.initiatorType, owner: ownerOf(lcp.url) } : null;
      if (lcp.loading === 'lazy') issue('LCP-LAZY', 'error', 'The LCP image has loading="lazy".', lcp);
      if (lcp.is_img_element && lcp.fetchpriority !== 'high') issue('LCP-NO-PRIORITY', 'warning', 'The LCP image has no fetchpriority="high".', lcp);
      if (lcp.url && !lcp.is_img_element && !lcp.is_video) issue('LCP-BACKGROUND-IMAGE', 'error', 'The LCP is a CSS background image. The preload scanner cannot find it.', lcp);
      if (lcp.is_video) issue('LCP-VIDEO', 'warning', 'The LCP is a video element (poster or first frame).', lcp);
      if (!lcp.section) issue('LCP-OUTSIDE-SECTION', 'warning', 'The LCP element is not inside a theme section. It can be an app overlay, a consent banner or layout markup.', lcp);
      if (lcp.app_block) issue('LCP-IN-APP-BLOCK', 'warning', 'The LCP element is inside an app block.', lcp);
      if (sub.load_delay_ms > 100 && lcp.subpart_share.load_delay > 10) issue('LCP-LATE-DISCOVERY', 'error', `Resource load delay is ${sub.load_delay_ms} ms (${lcp.subpart_share.load_delay}% of LCP; budget 10%).`, lcp, sub);
      if (lcp.url && sub.render_delay_ms > 100 && lcp.subpart_share.render_delay > 10) issue('LCP-RENDER-DELAY', 'error', `Element render delay is ${sub.render_delay_ms} ms (${lcp.subpart_share.render_delay}% of LCP; budget 10%).`, lcp, sub);
      // A text LCP has no resource: all the time after TTFB is render delay. The causes are blocking CSS, blocking scripts and fonts.
      if (!lcp.url && sub.render_delay_ms > 300) issue('LCP-TEXT-RENDER-DELAY', 'warning', `The LCP is text. It painted ${sub.render_delay_ms} ms after the first byte. Look at render-blocking CSS and scripts, and at the font of this text.`, lcp, sub);
    }

    // ---- Layout shifts by phase
    const byPhase = {};
    for (const s of S.shifts) (byPhase[s.phase.split(':')[0]] ||= []).push(s);
    const cls = {
      total: clsOf(S.shifts),
      // A phase that did not run is null. A phase that ran with no shift is 0.
      by_phase: Object.fromEntries(['load', 'scroll', 'interaction', 'idle'].map((k) => [k, S.phases.has(k) ? clsOf(byPhase[k] || []) : null])),
      top_shifts: [...S.shifts].filter((s) => !s.had_recent_input).sort((a, b) => b.value - a.value).slice(0, 8).map((s) => ({ ...s, value: r(s.value, 4) })),
    };
    for (const [phase, v] of Object.entries(cls.by_phase)) {
      if (v != null && v > 0.01) issue(`CLS-${phase.toUpperCase()}`, v > 0.1 ? 'error' : 'warning', `Layout shift of ${v} during ${phase}. The moved element can be the victim of content inserted above it.`, cls.top_shifts.find((s) => s.phase.startsWith(phase))?.sources?.[0]);
    }

    // ---- Interactions (INP candidates)
    const interactions = [...S.events.values()].sort((a, b) => b.duration_ms - a.duration_ms);
    for (const i of interactions) {
      if (i.duration_ms <= 200) continue;
      const worst = [['input delay', i.input_delay_ms], ['processing', i.processing_ms], ['presentation delay', i.presentation_ms]].sort((a, b) => b[1] - a[1])[0];
      issue('INP-SLOW', i.duration_ms > 500 ? 'error' : 'warning', `Interaction "${i.phase}" took ${i.duration_ms} ms. The largest part is ${worst[0]} (${worst[1]} ms).`, i);
    }

    // ---- Long animation frames, grouped by script owner
    const byOwner = {};
    for (const f of S.loaf) {
      for (const s of f.scripts) {
        const o = ownerOf(s.url || location.href);
        const k = `${o.kind}:${o.name}`;
        const g = (byOwner[k] ||= { owner_kind: o.kind, owner: o.name, script_ms: 0, forced_layout_ms: 0, frames: 0, urls: new Set(), invokers: new Set() });
        g.script_ms += s.duration_ms; g.forced_layout_ms += s.forced_layout_ms || 0; g.frames++;
        if (s.url) g.urls.add(s.url.split('?')[0]);
        if (s.invoker) g.invokers.add(s.invoker.slice(0, 80));
      }
    }
    const loaf = {
      frames: S.loaf.length,
      total_blocking_ms: r(S.loaf.reduce((a, f) => a + (f.blocking_ms || 0), 0)),
      by_owner: Object.values(byOwner).map((g) => ({ ...g, script_ms: r(g.script_ms), forced_layout_ms: r(g.forced_layout_ms), urls: [...g.urls].slice(0, 4), invokers: [...g.invokers].slice(0, 4) })).sort((a, b) => b.script_ms - a.script_ms).slice(0, 15),
      worst_frames: [...S.loaf].sort((a, b) => b.duration_ms - a.duration_ms).slice(0, 5).map((f) => ({ ...f, scripts: f.scripts.slice(0, 3) })),
    };
    for (const g of loaf.by_owner) {
      if (g.script_ms >= 250 && g.owner_kind === 'theme') issue('THEME-MAIN-THREAD', 'error', `Theme script "${g.owner}" ran ${g.script_ms} ms of script in long frames.`, null, g);
      if (g.script_ms >= 250 && g.owner_kind !== 'theme') issue('OWNER-MAIN-THREAD', 'error', `${g.owner_kind} "${g.owner}" ran ${g.script_ms} ms of script in long frames.`, null, g);
      if (g.forced_layout_ms >= 50) issue('FORCED-LAYOUT', 'warning', `"${g.owner}" forced ${g.forced_layout_ms} ms of synchronous style and layout.`, null, g);
    }

    // ---- Network by owner. transferSize is 0 for cross-origin responses with no
    // Timing-Allow-Origin header, so third-party bytes here are a lower limit.
    // Use the Lighthouse `third_parties` bytes for size decisions.
    const net = {};
    for (const e of resources) {
      const o = ownerOf(e.name);
      const k = `${o.kind}:${o.kind === 'theme' || o.kind === 'merchant-file' || o.kind === 'shopify-font' ? '*' : o.name}`;
      const g = (net[k] ||= { owner_kind: o.kind, owner: k.split(':')[1], requests: 0, transfer_bytes: 0, script_bytes: 0 });
      g.requests++; g.transfer_bytes += e.transferSize || 0;
      if (e.initiatorType === 'script' || /\.m?js(\?|$)/.test(e.name)) g.script_bytes += e.transferSize || 0;
    }
    const renderBlocking = resources.filter((e) => e.renderBlockingStatus === 'blocking').map((e) => ({ url: e.name.split('?')[0], owner: ownerOf(e.name), transfer_bytes: e.transferSize, end_ms: r(e.responseEnd) }));

    // ---- Scripts and stylesheets in the DOM
    const scripts = [...document.scripts].filter((s) => s.src).map((s) => ({
      src: s.src.split('?')[0], owner: ownerOf(s.src), in_head: !!s.closest('head'), section: sectionOf(s),
      mode: s.type === 'module' ? 'module' : s.async ? 'async' : s.defer ? 'defer' : 'blocking',
    }));
    for (const s of scripts.filter((x) => x.mode === 'blocking')) issue('SCRIPT-PARSER-BLOCKING', 'error', `Parser-blocking script from ${s.owner.kind} "${s.owner.name}".`, { selector: `script[src*="${s.src.split('/').pop()}"]`, section: s.section }, s);
    const sheets = [...document.querySelectorAll('link[rel~="stylesheet"]')].map((l) => ({ href: (l.href || '').split('?')[0], in_head: !!l.closest('head'), media: l.media || 'all', section: sectionOf(l), owner: ownerOf(l.href) }));
    const dupSheets = Object.entries(sheets.reduce((m, s) => ((m[s.href] = (m[s.href] || 0) + 1), m), {})).filter(([, n]) => n > 1).map(([href, n]) => ({ href, count: n }));
    const bodySheets = sheets.filter((s) => !s.in_head && s.media !== 'print');
    if (bodySheets.length) issue('CSS-BLOCKING-IN-BODY', 'warning', `${bodySheets.length} stylesheet links are in the body. Each one blocks the render of the content after it.`, null, bodySheets.slice(0, 10));
    if (dupSheets.length) issue('CSS-DUPLICATE-LINKS', 'warning', `${dupSheets.length} stylesheets are linked more than once.`, null, dupSheets.slice(0, 10));

    // ---- Images
    const imgs = [...document.images].map((img) => {
      const b = img.getBoundingClientRect();
      const top = b.top + scrollY;
      const dpr = devicePixelRatio || 1;
      return {
        el: img, src: (img.currentSrc || img.src || '').split('?')[0], top: r(top), w: r(b.width), h: r(b.height),
        in_first_viewport: top < vh && b.width > 0 && b.height > 0 && b.left < vw && b.right > 0,
        visible_share: b.height > 0 ? r(Math.max(0, Math.min(vh, top + b.height) - Math.max(0, top)) / b.height, 2) : 0, loading: img.loading, fetchpriority: img.getAttribute('fetchpriority'),
        has_dimensions: (img.hasAttribute('width') && img.hasAttribute('height')) || getComputedStyle(img).aspectRatio !== 'auto',
        oversize_ratio: b.width > 0 && img.naturalWidth ? r(img.naturalWidth / (b.width * dpr), 2) : null,
        has_sizes: img.hasAttribute('sizes'), has_srcset: img.hasAttribute('srcset'),
      };
    });
    const out = (i) => { const { el, ...rest } = i; return { ...rest, ...where(el) }; };
    // Only count an image as "above the fold" when a quarter or more of it shows.
    const lazyAbove = imgs.filter((i) => i.in_first_viewport && i.visible_share >= 0.25 && i.loading === 'lazy' && i.w * i.h > 2500);
    const eagerBelow = imgs.filter((i) => !i.in_first_viewport && i.top > vh * 2 && i.loading !== 'lazy' && i.w * i.h > 2500);
    const noDims = imgs.filter((i) => !i.has_dimensions && i.w * i.h > 2500);
    const oversized = imgs.filter((i) => i.oversize_ratio && i.oversize_ratio > 1.5 && i.w > 100);
    const highPrio = imgs.filter((i) => i.fetchpriority === 'high');
    if (lazyAbove.length) issue('IMG-LAZY-ABOVE-FOLD', 'warning', `${lazyAbove.length} images in the first viewport have loading="lazy".`, where(lazyAbove[0].el), lazyAbove.slice(0, 8).map(out));
    if (eagerBelow.length) issue('IMG-EAGER-BELOW-FOLD', 'warning', `${eagerBelow.length} images far below the fold load eagerly and compete with the LCP.`, where(eagerBelow[0].el), eagerBelow.slice(0, 8).map(out));
    if (noDims.length) issue('IMG-NO-DIMENSIONS', 'warning', `${noDims.length} images have no width and height and no aspect-ratio.`, where(noDims[0].el), noDims.slice(0, 8).map(out));
    if (oversized.length) issue('IMG-OVERSIZED', 'warning', `${oversized.length} images are more than 1.5x larger than their display size at this device pixel ratio. Check sizes and widths.`, where(oversized[0].el), oversized.slice(0, 8).map(out));
    if (highPrio.length > 1) issue('IMG-MANY-HIGH-PRIORITY', 'warning', `${highPrio.length} images have fetchpriority="high". Only the LCP image must have it.`, where(highPrio[1].el), highPrio.map(out));

    // ---- Fonts
    const fontRes = resources.filter((e) => /\.(woff2?|ttf|otf)(\?|$)/.test(e.name)).map((e) => ({ url: e.name.split('?')[0], owner: ownerOf(e.name), transfer_bytes: e.transferSize, start_ms: r(e.startTime), end_ms: r(e.responseEnd) }));
    const fontDisplay = [];
    for (const sheet of document.styleSheets) {
      try { for (const rule of sheet.cssRules) if (rule.constructor.name === 'CSSFontFaceRule') fontDisplay.push({ family: rule.style.getPropertyValue('font-family'), display: rule.style.getPropertyValue('font-display') || '(not set)' }); } catch { /* cross-origin sheet */ }
    }
    const preloads = [...document.querySelectorAll('link[rel="preload"], link[rel="modulepreload"], link[rel="preconnect"], link[rel="dns-prefetch"]')].map((l) => ({ rel: l.rel, as: l.as || null, href: l.href.split('?')[0], fetchpriority: l.getAttribute('fetchpriority') }));
    const used = new Set(resources.map((e) => { try { return new URL(e.name).origin; } catch { return ''; } }));
    const originOf = (u) => { try { return new URL(u).origin; } catch { return null; } };
    const deadPreconnect = preloads.filter((p) => p.rel === 'preconnect' && originOf(p.href) && !used.has(originOf(p.href)));
    if (deadPreconnect.length) issue('PRECONNECT-UNUSED', 'info', `${deadPreconnect.length} preconnect origins got no request.`, null, deadPreconnect);
    if (fontRes.some((f) => f.owner.kind === 'third-party')) issue('FONT-THIRD-PARTY', 'warning', 'A font loads from a third-party origin. Self-host it in assets.', null, fontRes.filter((f) => f.owner.kind === 'third-party'));
    if (fontRes.length > 4) issue('FONT-COUNT', 'warning', `${fontRes.length} font files load on this page.`, null, fontRes.map((f) => f.url));
    const noDisplay = fontDisplay.filter((f) => f.display === '(not set)' || f.display === 'block' || f.display === 'auto');
    if (noDisplay.length) issue('FONT-DISPLAY', 'warning', `${noDisplay.length} @font-face rules have no font-display (or use block/auto).`, null, noDisplay.slice(0, 10));

    // ---- DOM, sections, app blocks
    const all = document.getElementsByTagName('*');
    let maxDepth = 0, maxChildren = 0, maxChildrenEl = null;
    for (const el of all) {
      if (el.children.length > maxChildren) { maxChildren = el.children.length; maxChildrenEl = el; }
      if (!el.children.length) { let d = 0, n = el; while (n) { d++; n = n.parentElement; } if (d > maxDepth) maxDepth = d; }
    }
    const sections = [...document.querySelectorAll('[id^="shopify-section-"]')].map((el, i) => {
      const b = el.getBoundingClientRect();
      return { order: i + 1, id: el.id, key: el.id.replace(/^shopify-section-/, '').split('__').pop(), top: r(b.top + scrollY), height: r(b.height), in_first_viewport: b.top + scrollY < vh && b.height > 0, elements: el.getElementsByTagName('*').length, inline_svgs: el.getElementsByTagName('svg').length };
    });
    const appBlocks = [...document.querySelectorAll('.shopify-app-block, [id^="shopify-block-"]')].map((el) => { const b = el.getBoundingClientRect(); return { id: el.id, section: sectionOf(el), top: r(b.top + scrollY), height: r(b.height), min_height: getComputedStyle(el).minHeight, in_first_viewport: b.top + scrollY < vh }; });
    const dom = { elements: all.length, max_depth: maxDepth, max_children: maxChildren, max_children_at: selectorOf(maxChildrenEl), inline_svgs: document.getElementsByTagName('svg').length, html_bytes: nav.decodedBodySize || null, html_transfer_bytes: nav.transferSize || null };
    if (dom.elements > 1400) issue('DOM-SIZE', dom.elements > 3000 ? 'error' : 'warning', `${dom.elements} DOM elements. Largest sections: ${[...sections].sort((a, b) => b.elements - a.elements).slice(0, 3).map((s) => `${s.key} (${s.elements})`).join(', ')}.`);
    if (dom.html_bytes > 250000) issue('HTML-SIZE', 'warning', `The HTML document is ${r(dom.html_bytes / 1024)} KB before compression.`);

    // ---- Speculation rules, view transitions, misc
    const specRules = [...document.querySelectorAll('script[type="speculationrules"]')].map((s) => { try { return JSON.parse(s.textContent); } catch { return { parse_error: true }; } });
    const metaViewport = document.querySelector('meta[name="viewport"]')?.content || null;
    if (!metaViewport) issue('NO-VIEWPORT', 'error', 'No meta viewport tag in the rendered page. This adds a tap delay.');

    return {
      probe: 'shopify-cwv/page-probe', url: location.href, title: document.title, viewport: `${vw}x${vh}@${devicePixelRatio}`,
      navigation: {
        type: nav.type, ttfb_ms: r((nav.responseStart || 0) - act), activation_start_ms: r(act), dom_interactive_ms: r(nav.domInteractive), dcl_ms: r(nav.domContentLoadedEventEnd), load_ms: r(nav.loadEventEnd),
        protocol: nav.nextHopProtocol, delivery_type: nav.deliveryType || null,
        final_headers_ms: r(nav.finalResponseHeadersStart ?? null), first_interim_ms: r(nav.firstInterimResponseStart ?? null),
        server_timing: (nav.serverTiming || []).filter((t) => /^(processing|db|render|streaming|theme|pageType|edge|earlyhints|cache)/i.test(t.name)).map((t) => ({ name: t.name, dur: r(t.duration, 1), desc: t.description })),
      },
      fcp_ms: r(fcp == null ? null : fcp - act), lcp, cls, interactions: interactions.slice(0, 15), loaf,
      network_by_owner: Object.values(net).sort((a, b) => b.transfer_bytes - a.transfer_bytes).slice(0, 30),
      render_blocking: renderBlocking,
      scripts: { total: scripts.length, by_mode: scripts.reduce((m, s) => ((m[s.mode] = (m[s.mode] || 0) + 1), m), {}), blocking: scripts.filter((s) => s.mode === 'blocking'), by_owner_kind: scripts.reduce((m, s) => ((m[s.owner.kind] = (m[s.owner.kind] || 0) + 1), m), {}), third_party_and_apps: scripts.filter((s) => ['third-party', 'app-extension'].includes(s.owner.kind)).slice(0, 40) },
      stylesheets: { total: sheets.length, in_head: sheets.filter((s) => s.in_head).length, in_body: bodySheets.length, duplicates: dupSheets, list: sheets.slice(0, 60).map((s) => ({ href: s.href.split('/').pop(), in_head: s.in_head, media: s.media, section: s.section })) },
      images: { total: imgs.length, in_first_viewport: imgs.filter((i) => i.in_first_viewport).map(out).slice(0, 12), lazy_above_fold: lazyAbove.length, eager_below_fold: eagerBelow.length, no_dimensions: noDims.length, oversized: oversized.length },
      fonts: { files: fontRes, font_face_rules: fontDisplay.slice(0, 20) }, hints: preloads,
      dom, sections, app_blocks: appBlocks,
      speculation: { inline_rules: specRules, prerendered: act > 0 }, meta_viewport: metaViewport,
      issues,
    };
  }

  window.__cwv = { collect, mark: (phase) => { S.phase = phase; S.phases.add(phase.split(':')[0]); return phase; }, state: S };
})();
