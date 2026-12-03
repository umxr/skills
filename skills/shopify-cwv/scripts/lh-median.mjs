#!/usr/bin/env node
// Run Lighthouse N times per URL, one run at a time, and report the median run
// with a "points lost" ledger for each metric. With --vs-query it interleaves
// baseline and candidate runs (A B A B ...) and reports the paired difference.
//
// Usage:
//   node lh-median.mjs --out <dir> --label <name> [--runs 5] [--form mobile|desktop]
//        [--query '<qs for A>'] [--vs-query '<qs for B>'] [--block '<pattern>']...
//        [--expect-theme <id>] [--vs-expect-theme <id>] [--categories all]
//        [--secrets <file>] [--pause 4] <url> [<url> ...]
//
// --query      query string added to every URL, for example 'preview_theme_id=123&_fd=0&pb=0'
// --vs-query   a second query string. Each URL is measured as A (--query) and B (--vs-query)
//              in turn, and `comparisons` gives B minus A. Use it for every before/after check:
//              the two sets then share the same minutes, machine load and cache state.
// --block      URL pattern to block (repeat). For subtraction experiments.
// --secrets    file with CWV_STORE_PW=<storefront password> (see lib.mjs loadSecrets). The script
//              unlocks /password in one Chrome and runs every Lighthouse run in that Chrome.
//
// --expect-theme     theme id that must render A (read from Server-Timing `theme;desc`). The script
//              stops before the first run when another theme answers. --vs-expect-theme: the same for B.
// --categories all   also run Accessibility, Best Practices and SEO (slower). Use it for the
//              first baseline and the last check, not inside the wave loop.
//
// stdout: a short summary. The full data (median run, attribution) is in
// <dir>/<label>.<form>.summary.json. stderr: progress.
// Exit code 0 even when a URL has no valid run: read `usable`, `valid_runs` and `warnings`.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { computeStep, loadPuppeteer, loadSecrets, launchOptions, measureLock, median, mobileUA, ownerOf, slug, storePassword, themeOf, toolsDir, unlockStorefront, withQuery } from './lib.mjs';

const args = process.argv.slice(2);
const opt = { runs: 5, form: 'mobile', label: 'run', pause: 4, block: [], urls: [] };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--out') opt.out = args[++i];
  else if (a === '--label') opt.label = args[++i];
  else if (a === '--runs') opt.runs = Number(args[++i]);
  else if (a === '--form') opt.form = args[++i];
  else if (a === '--block') opt.block.push(args[++i]);
  else if (a === '--pause') opt.pause = Number(args[++i]);
  else if (a === '--query') opt.query = args[++i];
  else if (a === '--vs-query') opt.vsQuery = args[++i];
  else if (a === '--prev') opt.prev = args[++i];
  else if (a === '--keep') opt.keep = args[++i];
  else if (a === '--into') opt.into = args[++i];
  else if (a === '--decided-only') opt.decidedOnly = true;
  else if (a === '--expect-theme') opt.expectTheme = String(args[++i]);
  else if (a === '--vs-expect-theme') opt.vsExpectTheme = String(args[++i]);
  else if (a === '--categories') opt.categories = args[++i];
  else if (a === '--tools') opt.tools = args[++i];
  else if (a === '--secrets') i++;
  else if (a.startsWith('--')) fail(`Unknown flag ${a}`);
  else opt.urls.push(a);
}
// Keep mode: record a paired summary as "the last kept step" for its pages. No measurement.
//   lh-median.mjs --keep <summary.json> --into <kept.json>
// The kept file holds, per page, the newest kept comparison. Pass it as --prev on the next step.
if (opt.keep) {
  if (!opt.into) fail('Usage: lh-median.mjs --keep <paired summary.json> --into <kept.json>');
  if (!existsSync(opt.keep)) fail(`No such summary: ${opt.keep}`);
  const src = JSON.parse(readFileSync(opt.keep, 'utf8'));
  if (!src.comparisons?.length) fail(`${opt.keep} has no comparisons (it is not a paired run, or no page was usable).`);
  const open = src.comparisons.filter((c) => c.verdict.startsWith('not decided'));
  if (open.length && !opt.decidedOnly) fail(`REFUSED: ${open.map((c) => c.name).join(', ')} in ${opt.keep} is "not decided" (too few valid runs on a side). Measure again; do not keep a step that was not measured. (At a round end only: --decided-only records the decided pages and leaves the others as they were.)`);
  src.comparisons = src.comparisons.filter((c) => !c.verdict.startsWith('not decided'));
  if (!src.comparisons.length) fail(`REFUSED: no page in ${opt.keep} was decided.`);
  if (existsSync(opt.into)) { const k = JSON.parse(readFileSync(opt.into, 'utf8')); if (k.form && k.form !== src.form) fail(`REFUSED: ${opt.into} holds ${k.form} steps, and ${opt.keep} is ${src.form}. Use one kept file for each form factor.`); }
  const kept = existsSync(opt.into) ? JSON.parse(readFileSync(opt.into, 'utf8')) : { tool: 'shopify-cwv/lh-median', kind: 'kept', comparisons: [] };
  for (const c of src.comparisons) { const { step, ...rest } = c; kept.comparisons = kept.comparisons.filter((x) => x.name !== c.name).concat({ ...rest, kept_from: src.label }); }
  kept.label = src.label; kept.form = src.form;
  writeFileSync(opt.into, JSON.stringify(kept, null, 2));
  console.log(JSON.stringify({ kept: opt.into, from: src.label, not_recorded: open.length ? open.map((c) => c.name) : undefined, pages: kept.comparisons.map((c) => ({ name: c.name, total_since_baseline: c.score.delta, kept_from: c.kept_from })) }));
  process.exit(0);
}
if (!opt.out || opt.urls.length === 0) fail('Usage: lh-median.mjs --out <dir> --label <name> [--runs 5] [--form mobile|desktop] [--query <qs>] [--vs-query <qs> [--prev <kept.json>]] [--block <pattern>] <url>...\n   or: lh-median.mjs --keep <paired summary.json> --into <kept.json>');
try { loadSecrets(); } catch (e) { fail(e.message); }
const tools = toolsDir(opt.tools);
const lhBin = join(tools, 'node_modules/.bin/lighthouse');
if (!existsSync(lhBin)) fail(`Lighthouse not found at ${lhBin}. Run scripts/setup.sh first.`);
mkdirSync(opt.out, { recursive: true });

function fail(msg) { console.error(msg); process.exit(2); }
const log = (m) => console.error(`[lh-median] ${m}`);
const nap = (s) => spawnSync('sleep', [String(s)]);
const round = (n, d = 0) => (n == null || Number.isNaN(n) ? null : Math.round(n * 10 ** d) / 10 ** d);

function parseReport(file) {
  let r;
  try { r = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { return { file, valid: false, problems: [`unreadable report: ${e.message}`] }; }
  const a = r.audits || {};
  const doc = a['network-requests']?.details?.items?.[0] || {};
  const finalUrl = r.finalDisplayedUrl || r.finalUrl || '';
  const problems = [], warnings = [];
  if (r.runtimeError) problems.push(`runtime error: ${r.runtimeError.code}`);
  if (/\/password(\?|$|\/)/.test(finalUrl)) problems.push('landed on the storefront password page');
  if (/\/challenge|\/cdn-cgi\/challenge/.test(finalUrl)) problems.push('landed on a bot challenge page');
  if (doc.statusCode && doc.statusCode >= 400) problems.push(`document status ${doc.statusCode}`);
  if (r.categories?.performance?.score == null) problems.push('no performance score');

  const refs = (r.categories?.performance?.auditRefs || []).filter((x) => x.weight > 0);
  const totalWeight = refs.reduce((s, x) => s + x.weight, 0) || 100;
  const metrics = {};
  for (const ref of refs) {
    const au = a[ref.id] || {};
    metrics[ref.acronym] = {
      value: round(au.numericValue, ref.acronym === 'CLS' ? 3 : 0),
      score: au.score,
      weight: ref.weight,
      points_lost: round(((1 - (au.score ?? 0)) * ref.weight * 100) / totalWeight, 1),
    };
  }

  // Audit ids changed between Lighthouse versions. Read the known ids and warn when the data is missing.
  const lcpB = (a['lcp-breakdown-insight'] || a['lcp-phases-insight'] || a['largest-contentful-paint-element'])?.details?.items || [];
  const subparts = {};
  for (const row of lcpB.find((x) => x.type === 'table')?.items || []) subparts[row.subpart || row.phase || row.label] = round(row.duration ?? row.timing);
  const lcpNode = lcpB.find((x) => x.type === 'node') || lcpB.flatMap((x) => x.items || []).map((x) => x.node).find(Boolean);
  const selector = lcpNode?.selector || '';
  const path = lcpNode?.snippet || '';
  if (problems.length === 0 && !Object.keys(subparts).length) warnings.push('no LCP subparts in this report (audit id or shape changed?): use the probe for subparts');
  if (problems.length === 0 && !lcpNode) warnings.push('no LCP element in this report: use the probe for the element');

  const who = (u) => ownerOf(u, finalUrl);
  const scripts = {};
  for (const it of a['bootup-time']?.details?.items || []) {
    if (!/^https?:/.test(it.url)) continue;
    const o = who(it.url);
    const key = `${o.kind}:${o.name}`;
    scripts[key] ||= { owner_kind: o.kind, owner: o.name, cpu_ms: 0, urls: [] };
    scripts[key].cpu_ms += it.total;
    scripts[key].urls.push(it.url.split('?')[0]);
  }
  const longTasks = (a['long-tasks']?.details?.items || []).map((t) => {
    const o = /^https?:/.test(t.url || '') ? who(t.url) : { kind: 'other', name: t.url || 'unattributable' };
    return { owner_kind: o.kind, owner: o.name, duration_ms: round(t.duration), start_ms: round(t.startTime), url: (t.url || '').split('?')[0] };
  });
  const failing = Object.entries(a)
    .filter(([id, v]) => v.score != null && v.score < 0.9 && v.scoreDisplayMode !== 'informative' && !refs.some((x) => x.id === id))
    .map(([id, v]) => ({ id, score: v.score, display: v.displayValue || '' }));
  const ttfb = a['server-response-time']?.numericValue ?? a['document-latency-insight']?.details?.debugData?.serverResponseTime ?? null;

  return {
    file, valid: problems.length === 0, problems, warnings,
    final_url: finalUrl, status: doc.statusCode ?? null,
    score: r.categories?.performance?.score == null ? null : Math.round(r.categories.performance.score * 100),
    metrics, ttfb_ms: round(ttfb),
    // Lighthouse gives a short selector with no section id. The section comes from the probe (lcp.section).
    // The subparts come from the unthrottled trace (observed), while the LCP metric is simulated for slow 4G.
    // So the milliseconds are small and do not add up to the LCP value. Use the SHARES here, and the probe's
    // subparts for throttled milliseconds.
    lcp: { selector: selector || null, snippet: path || null, subparts_observed_ms: subparts, subpart_share: (() => { const t = Object.values(subparts).reduce((x, y) => x + (y || 0), 0); return t ? Object.fromEntries(Object.entries(subparts).map(([k, v]) => [k, Math.round(((v || 0) / t) * 100)])) : {}; })() },
    categories: Object.fromEntries(Object.entries(r.categories || {}).map(([k, v]) => [k, v.score == null ? null : Math.round(v.score * 100)])),
    other_category_failures: Object.fromEntries(Object.entries(r.categories || {}).filter(([k]) => k !== 'performance').map(([k, v]) => [k, v.auditRefs.filter((x) => a[x.id]?.score != null && a[x.id].score < 1).map((x) => x.id)])),
    cls_culprits: (a['cls-culprits-insight']?.details?.items || []).flatMap((x) => x.items || []).slice(0, 8).map((x) => ({ node: x.node?.selector || x.node?.snippet || null, score: x.score ?? null, extra: x.extra?.value ?? x.subItems?.items?.[0]?.extra?.value ?? null })),
    script_cpu: Object.values(scripts).map((s) => ({ ...s, cpu_ms: round(s.cpu_ms), urls: s.urls.slice(0, 4) })).sort((x, y) => y.cpu_ms - x.cpu_ms).slice(0, 15),
    long_tasks: longTasks.slice(0, 12),
    render_blocking: (a['render-blocking-insight']?.details?.items || []).map((x) => ({ url: (x.url || '').split('?')[0], bytes: x.totalBytes, wasted_ms: x.wastedMs })),
    bfcache_blockers: (a['bf-cache']?.details?.items || []).map((x) => ({ reason: x.reason, type: x.failureType })).slice(0, 10),
    third_parties: (a['third-parties-insight']?.details?.items || []).map((x) => ({ entity: x.entity, main_thread_ms: round(x.mainThreadTime), transfer_bytes: x.transferSize })).slice(0, 15),
    dom_elements: a['dom-size-insight']?.details?.debugData?.totalElements ?? a['dom-size-insight']?.numericValue ?? null,
    total_bytes: a['total-byte-weight']?.numericValue ?? null,
    failing_audits: failing,
    conditions: {
      lighthouse: r.lighthouseVersion, form_factor: r.configSettings?.formFactor, throttling_method: r.configSettings?.throttlingMethod,
      cpu_slowdown: r.configSettings?.throttling?.cpuSlowdownMultiplier, rtt_ms: r.configSettings?.throttling?.rttMs,
      screen: r.configSettings?.screenEmulation && `${r.configSettings.screenEmulation.width}x${r.configSettings.screenEmulation.height}@${r.configSettings.screenEmulation.deviceScaleFactor}`,
      benchmark_index: r.environment?.benchmarkIndex, chrome: (r.environment?.hostUserAgent?.match(/Chrome\/[\d.]+/) || [])[0],
      blocked: opt.block, fetch_time: r.fetchTime,
    },
  };
}

function summarize(url, name, variant, runs) {
  const valid = runs.filter((r) => r.valid);
  // A median of 1 or 2 runs is not a result.
  const need = Math.min(3, Math.ceil(opt.runs * 0.6));
  const page = { url, name, variant, valid_runs: valid.length, usable: valid.length >= need, invalid: runs.filter((r) => !r.valid).map((r) => ({ file: r.file, problems: r.problems })) };
  if (!valid.length) return page;
  const scores = valid.map((r) => r.score);
  const medScore = median(scores);
  const keys = Object.keys(valid[0].metrics);
  const med = Object.fromEntries(keys.map((k) => [k, median(valid.map((r) => r.metrics[k].value))]));
  // Median run: closest to the median score, then to the median LCP and TBT.
  const dist = (r) => Math.abs(r.score - medScore) * 1000 + Math.abs((r.metrics.LCP?.value ?? 0) - (med.LCP ?? 0)) / 100 + Math.abs((r.metrics.TBT?.value ?? 0) - (med.TBT ?? 0)) / 10;
  const pick = [...valid].sort((x, y) => dist(x) - dist(y))[0];
  page.score = { median: medScore, min: Math.min(...scores), max: Math.max(...scores), all: scores };
  page.metric_medians = med;
  page.metric_ranges = Object.fromEntries(keys.map((k) => [k, [Math.min(...valid.map((r) => r.metrics[k].value)), Math.max(...valid.map((r) => r.metrics[k].value))]]));
  page.median_run = pick;
  page.points_lost = Object.fromEntries(Object.entries(pick.metrics).map(([k, v]) => [k, v.points_lost]).sort((x, y) => y[1] - x[1]));
  page.unstable = page.score.max - page.score.min > 8;
  page.categories = Object.fromEntries(Object.keys(pick.categories).map((k) => [k, median(valid.map((r) => r.categories[k]).filter((x) => x != null))]));
  page.warnings = [...new Set(valid.flatMap((r) => r.warnings || []))];
  if (!page.usable) page.warnings.push(`only ${valid.length} of ${opt.runs} runs are valid: do not use this median. Wait, then run again.`);
  const bench = valid.map((r) => r.conditions.benchmark_index).filter(Boolean);
  if (bench.length && Math.max(...bench) / Math.min(...bench) > 1.3) page.warnings.push('the machine speed changed a lot between runs (benchmark_index): something else was using the CPU');
  return page;
}

if (opt.prev && existsSync(opt.prev)) { let pf; try { pf = JSON.parse(readFileSync(opt.prev, 'utf8')).form; } catch { fail(`--prev ${opt.prev} is not a JSON file.`); } if (pf && pf !== opt.form) fail(`--prev ${opt.prev} holds ${pf} steps, and this run is ${opt.form}. Use the kept file of the same form factor.`); }
const release = await measureLock('lh-median');
const variants = opt.vsQuery ? [['a', opt.query, opt.expectTheme], ['b', opt.vsQuery, opt.vsExpectTheme]] : [[null, opt.query, opt.expectTheme]];

// Optional: one Chrome for all runs, with the storefront unlocked. The same Chrome
// does the theme check (a plain HTTP client gets a bot challenge, a browser does not).
let browser = null, port = null;
const password = storePassword();
const themeCheck = {};
if (password || variants.some(([, , t]) => t)) {
  const puppeteer = loadPuppeteer(tools);
  browser = await puppeteer.launch(launchOptions(['--remote-debugging-port=0']));
  const page = await browser.newPage();
  await page.setUserAgent(mobileUA(await browser.userAgent()));
  if (password) {
    const res = await unlockStorefront(page, opt.urls[0], password);
    log(`storefront password: ${res.note}`);
    if (!res.unlocked) { await browser.close(); release(); fail('Cannot unlock the storefront. Check the password, or measure a https://<id>.shopifypreview.com link (it needs no password).'); }
  }
  for (const [v, q, expect] of variants) {
    if (!expect) continue;
    const res = await page.goto(withQuery(opt.urls[0], q), { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => null);
    const got = themeOf(res?.headers()['server-timing']);
    themeCheck[v || 'a'] = { expected: expect, rendered: got };
    log(`theme check${v ? ' [' + v + ']' : ''}: expected ${expect}, the server rendered ${got ?? '(unknown)'}`);
    if (got !== expect) { await browser.close(); release(); fail(`Theme check failed: ${withQuery(opt.urls[0], q)} was rendered by theme ${got ?? '(unknown)'}, not ${expect}. The preview parameter is wrong or was ignored. No run was made.`); }
  }
  await page.close();
  if (password) port = new URL(browser.wsEndpoint()).port; else { await browser.close(); browser = null; }
}

function runOnce(url, file) {
  const lhArgs = [url, ...(opt.categories === 'all' ? [] : ['--only-categories=performance']), '--output=json', `--output-path=${file}`, '--quiet'];
  if (port) lhArgs.push(`--port=${port}`); else lhArgs.push('--chrome-flags=--headless=new --no-first-run');
  if (opt.form === 'desktop') lhArgs.push('--preset=desktop');
  for (const b of opt.block) lhArgs.push(`--blocked-url-patterns=${b}`);
  const res = spawnSync(lhBin, lhArgs, { encoding: 'utf8', timeout: 180000 });
  if (res.status !== 0 || !existsSync(file)) return { file, valid: false, problems: [`lighthouse exited ${res.status}: ${(res.stderr || '').trim().split('\n').pop()}`] };
  return parseReport(file);
}

const summary = { label: opt.label, form: opt.form, runs_requested: opt.runs, blocked: opt.block, query: opt.query || null, vs_query: opt.vsQuery || null, theme_check: themeCheck, time: new Date().toISOString(), pages: [], comparisons: [] };

try {
  for (const raw of opt.urls) {
    const name = slug(raw);
    const runs = Object.fromEntries(variants.map(([v]) => [v, []]));
    for (let i = 1; i <= opt.runs; i++) {
      for (const [v, q] of variants) {
        const url = withQuery(raw, q);
        const file = join(opt.out, `${opt.label}.${opt.form}.${name}${v ? '.' + v : ''}.${i}.json`);
        log(`${name}${v ? ' [' + v + ']' : ''} ${opt.form} run ${i}/${opt.runs}`);
        const parsed = runOnce(url, file);
        runs[v].push(parsed);
        log(`  score ${parsed.score ?? '-'}${parsed.valid ? '' : ' INVALID: ' + parsed.problems.join('; ')}`);
        // Rate limit or challenge: wait longer before the next run.
        if (!parsed.valid && /status 4|challenge/.test(parsed.problems.join(' '))) nap(45);
        nap(opt.pause);
      }
    }
    const pages = variants.map(([v, q]) => summarize(withQuery(raw, q), name, v, runs[v]));
    summary.pages.push(...pages);
    if (opt.vsQuery && pages[0].usable && pages[1].usable) {
      const [A, B] = pages;
      const noise = Math.max(A.score.max - A.score.min, B.score.max - B.score.min);
      const delta = B.score.median - A.score.median;
      summary.comparisons.push({
        name, a: A.url, b: B.url,
        score: { a: A.score.median, b: B.score.median, delta, a_range: [A.score.min, A.score.max], b_range: [B.score.min, B.score.max] },
        metrics: Object.fromEntries(Object.keys(A.metric_medians).map((k) => [k, { a: A.metric_medians[k], b: B.metric_medians[k], delta: round(B.metric_medians[k] - A.metric_medians[k], k === 'CLS' ? 3 : 0), a_range: A.metric_ranges[k], b_range: B.metric_ranges[k] }])),
        // The ranges do not overlap = a clear result. Else the difference is inside the noise.
        noise,
        // A range needs runs. With fewer than 3 valid runs on a side, one noisy run decides: say so.
        verdict: Math.min(A.valid_runs, B.valid_runs) < 3 ? 'not decided: fewer than 3 valid runs on a side (the scores are for reading only)' : B.score.min > A.score.max ? 'b is better (ranges do not overlap)' : B.score.max < A.score.min ? 'b is worse (ranges do not overlap)' : Math.abs(delta) > noise / 2 ? `b is ${delta > 0 ? 'probably better' : 'probably worse'} (ranges overlap; run more to be sure)` : 'no measurable difference (inside the run-to-run noise)',
      });
    }
    else if (opt.vsQuery) {
      // A side with too few valid runs: no numbers, but the page still gets a row, so every rule that
      // reads the verdict sees it. It is "not decided", like a pair with fewer than 3 valid runs.
      summary.comparisons.push({ name, a: pages[0].url, b: pages[1].url, score: null, metrics: {}, noise: null, verdict: `not decided: not enough valid runs (a ${pages[0].valid_runs}, b ${pages[1].valid_runs} of ${opt.runs})` });
    }
  }
} finally {
  if (browser) await browser.close();
  release();
}

// The step result: what THIS push changed. B holds all earlier kept work, so "b against a" is the total
// since the baseline. The step is the total now minus the total at the last kept step (--prev). Both
// totals come from paired runs, so machine and network drift cancel in each. With no --prev file the
// step is the total (the first step).
let prevDoc = null;
if (opt.prev && existsSync(opt.prev)) {
  prevDoc = JSON.parse(readFileSync(opt.prev, 'utf8'));
  if (prevDoc.form && prevDoc.form !== opt.form) fail(`--prev ${opt.prev} holds ${prevDoc.form} steps, and this run is ${opt.form}. Use the kept file of the same form factor.`);
} else if (opt.prev && summary.comparisons.length) {
  // Right before the first keep. Wrong after it (a typo in the path): then every step would be the total.
  summary.prev_note = `No kept file at ${opt.prev}: each step here is judged against the baseline. This is correct only before the first kept step.`;
}
for (const c of summary.comparisons) {
  const p = prevDoc?.comparisons?.find((x) => x.name === c.name) || null;
  c.step = c.score ? computeStep(c, p, p?.kept_from || prevDoc?.label) : { against: null, score_delta: null, noise: null, metrics: {}, worse_metrics: [], verdict: c.verdict };
}

const outFile = join(opt.out, `${opt.label}.${opt.form}.summary.json`);
writeFileSync(outFile, JSON.stringify(summary, null, 2));
log(`wrote ${outFile}`);
console.log(JSON.stringify({
  out: outFile,
  prev_note: summary.prev_note,
  pages: summary.pages.map((p) => ({ name: p.name, variant: p.variant ?? undefined, valid_runs: p.valid_runs, usable: p.usable, score: p.score && `${p.score.median} (${p.score.min}-${p.score.max})`, metric_medians: p.metric_medians, points_lost: p.points_lost, categories: opt.categories === 'all' ? p.categories : undefined, unstable: p.unstable || undefined, warnings: p.warnings?.length ? p.warnings : undefined, invalid: p.invalid.length ? p.invalid.map((x) => x.problems.join('; ')) : undefined })),
  comparisons: summary.comparisons.map((c) => ({ name: c.name, score: c.score, total_verdict: c.verdict, step: c.step && { against: c.step.against, score_delta: c.step.score_delta, noise: c.step.noise, verdict: c.step.verdict, worse_metrics: c.step.worse_metrics } })),
}, null, 1));
