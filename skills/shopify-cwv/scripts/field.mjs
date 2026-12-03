#!/usr/bin/env node
// Field data (real Chrome users, 28 days, p75) from the CrUX API, with the CrUX
// History API for the trend. Without a CrUX key it uses the PageSpeed Insights API
// (keyless, rate limited), which carries the same CrUX numbers with less detail.
//
// Usage: node field.mjs --origin https://shop.example.com --out <file.json> [--secrets <file>] [url ...]
// Keys:  CRUX_API_KEY (CrUX API). PSI_API_KEY (optional, PageSpeed Insights API). Both can be in
//        the secrets file. A Google API key with both APIs enabled can be given as both.
//
// This sends the store's public URLs to Google. Missing data is reported as
// "unavailable". It is never a pass.
// stdout: a short summary. The full data is in --out.

import { writeFileSync } from 'node:fs';
import { ensureDirFor, loadSecrets } from './lib.mjs';

const args = process.argv.slice(2);
const opt = { urls: [] };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--origin') opt.origin = args[++i];
  else if (args[i] === '--out') opt.out = args[++i];
  else if (args[i] === '--secrets') i++;
  else opt.urls.push(args[i]);
}
if (!opt.origin) { console.error('Usage: field.mjs --origin https://shop.example.com --out <file.json> [url ...]'); process.exit(2); }
try { loadSecrets(); } catch (e) { console.error(e.message); process.exit(2); }
opt.origin = new URL(opt.origin).origin;
const cruxKey = process.env.CRUX_API_KEY || '';
const psiKey = process.env.PSI_API_KEY || '';
const GOOD = { largest_contentful_paint: 2500, interaction_to_next_paint: 200, cumulative_layout_shift: 0.1, first_contentful_paint: 1800, experimental_time_to_first_byte: 800 };
// This skill's own stretch targets (not a Google or Shopify limit).
const STRETCH = { LCP: 1800, INP: 100, CLS: 0.02 };
const SHORT = { largest_contentful_paint: 'LCP', interaction_to_next_paint: 'INP', cumulative_layout_shift: 'CLS', first_contentful_paint: 'FCP', experimental_time_to_first_byte: 'TTFB', round_trip_time: 'RTT', largest_contentful_paint_image_time_to_first_byte: 'LCP_ttfb', largest_contentful_paint_image_resource_load_delay: 'LCP_load_delay', largest_contentful_paint_image_resource_load_duration: 'LCP_load_duration', largest_contentful_paint_image_element_render_delay: 'LCP_render_delay' };

async function getJson(url, init) {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(60000) });
    if (res.status === 404) return { unavailable: true };
    if (!res.ok) return { error: `${res.status} ${(await res.text()).slice(0, 200)}` };
    return await res.json();
  } catch (e) { return { error: `request failed: ${e.message}` }; }
}
const crux = (path, body) => getJson(`https://chromeuxreport.googleapis.com/v1/records:${path}?key=${cruxKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function normalize(json) {
  if (json.unavailable) return { status: 'unavailable', note: 'CrUX has no data for this key (too few visits). This is not a pass.' };
  if (json.error || !json.record) return { status: 'error', error: json.error || 'no record in the response' };
  const out = { status: 'ok', period: json.record.collectionPeriod, metrics: {}, lcp_subparts: {} };
  for (const [name, m] of Object.entries(json.record.metrics || {})) {
    const short = SHORT[name];
    if (name === 'navigation_types' || name === 'form_factors' || name === 'largest_contentful_paint_resource_type') { out[name] = m.fractions; continue; }
    if (!short || m?.percentiles?.p75 == null) continue;
    const p75 = Number(m.percentiles.p75);
    if (Number.isNaN(p75)) continue;
    if (short.startsWith('LCP_')) { out.lcp_subparts[short.slice(4)] = p75; continue; }
    const good = m.histogram?.[0]?.density;
    out.metrics[short] = { p75, good_share: good == null ? null : Math.round(good * 1000) / 10, rating: GOOD[name] == null ? null : p75 <= GOOD[name] ? 'good' : 'not good', stretch: STRETCH[short] == null ? undefined : p75 <= STRETCH[short] ? 'met' : 'not met' };
  }
  const core = ['LCP', 'INP', 'CLS'].map((k) => out.metrics[k]?.rating);
  out.passes_cwv = core.includes(undefined) ? 'incomplete data' : core.every((x) => x === 'good');
  const sub = out.lcp_subparts;
  const total = (sub.ttfb || 0) + (sub.load_delay || 0) + (sub.load_duration || 0) + (sub.render_delay || 0);
  if (total) out.lcp_subpart_share = Object.fromEntries(Object.entries(sub).map(([k, v]) => [k, Math.round((v / total) * 100)]));
  return out;
}

async function psi(url, strategy) {
  const j = await getJson(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&strategy=${strategy}&category=performance${psiKey ? '&key=' + psiKey : ''}`);
  if (j.unavailable || j.error) return { status: 'error', error: `PSI ${j.error || 404} (keyless calls are rate limited: put CRUX_API_KEY in the secrets file)` };
  const pick = (exp) => (exp?.metrics ? Object.fromEntries(Object.entries(exp.metrics).map(([k, v]) => [k, { p75: k.includes('LAYOUT_SHIFT') ? v.percentile / 100 : v.percentile, category: v.category }])) : 'unavailable');
  return { status: 'ok', url_level: j.loadingExperience?.origin_fallback ? 'unavailable (PSI fell back to the origin)' : pick(j.loadingExperience), origin_level: pick(j.originLoadingExperience) };
}

const result = { tool: 'shopify-cwv/field', source: 'CrUX API', window: '28 days, p75, real Chrome users', origin: opt.origin, stretch_targets: STRETCH, note: 'Field data cannot confirm a change made today. It needs new visits.' };
if (!cruxKey) {
  result.source = 'PageSpeed Insights API (no CRUX_API_KEY): no history, no LCP subparts, no navigation types';
  result.psi = {};
  for (const url of [opt.origin + '/', ...opt.urls.filter((u) => new URL(u).pathname !== '/')].slice(0, 4)) {
    result.psi[url] = {};
    for (const strategy of ['mobile', 'desktop']) result.psi[url][strategy] = await psi(url, strategy);
  }
} else {
  result.origin_data = {};
  for (const ff of ['PHONE', 'DESKTOP']) result.origin_data[ff] = normalize(await crux('queryRecord', { origin: opt.origin, formFactor: ff }));
  result.pages = {};
  for (const url of opt.urls) {
    result.pages[url] = {};
    for (const ff of ['PHONE', 'DESKTOP']) result.pages[url][ff] = normalize(await crux('queryRecord', { url, formFactor: ff }));
  }
  const hist = await crux('queryHistoryRecord', { origin: opt.origin, formFactor: 'PHONE', collectionPeriodCount: 40, metrics: ['largest_contentful_paint', 'interaction_to_next_paint', 'cumulative_layout_shift'] });
  if (hist.record?.collectionPeriods && hist.record.metrics) {
    const ends = hist.record.collectionPeriods.map((p) => `${p.lastDate.year}-${String(p.lastDate.month).padStart(2, '0')}-${String(p.lastDate.day).padStart(2, '0')}`);
    result.history_phone = { note: 'Weekly p75. null = no data that week. A step change points to a theme publish or an app install on that date.', weeks: ends, ...Object.fromEntries(Object.entries(hist.record.metrics).map(([k, v]) => [SHORT[k], (v.percentileTimeseries?.p75s || []).map((x) => (x == null || x === 'NaN' ? null : Number(x)))])) };
  } else result.history_phone = hist.unavailable ? 'unavailable' : { status: 'error', error: hist.error || 'no record' };
}
const text = JSON.stringify(result, null, 2);
if (opt.out) {
  ensureDirFor(opt.out);
  writeFileSync(opt.out, text);
  const phone = result.origin_data?.PHONE;
  console.log(JSON.stringify({ out: opt.out, source: result.source, origin_phone: phone ? (phone.status === 'ok' ? { passes_cwv: phone.passes_cwv, ...Object.fromEntries(Object.entries(phone.metrics).map(([k, v]) => [k, v.p75])) } : phone.status) : (Object.values(result.psi || {})[0]?.mobile?.origin_level ?? Object.values(result.psi || {})[0]?.mobile?.error ?? 'unavailable') }));
} else console.log(text);
