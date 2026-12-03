#!/usr/bin/env node
// Compare two versions of one page as full-page screenshots (for example the
// baseline preview and the work preview). It answers "did this change alter what
// the shopper sees?" without a person looking at two images.
//
// Usage: node shot-diff.mjs --url <page url> --query-a <qs A> --query-b <qs B> --out <dir> [--name <page>] [--form desktop]
//        node shot-diff.mjs --a-png <earlier .b.png> --url <page url> --query-b <qs B> --out <dir> …   (A = an earlier screenshot)
//        node shot-diff.mjs --a <full url A> --b <full url B> --out <dir> …
//        [--form mobile|desktop] [--threshold 0.5] [--secrets <file>]
//
// Animations are stopped and reduced motion is on, lazy images are loaded by a scroll.
// Output: <dir>/<name>.<form>.a.png, .b.png, .diff.png (changed pixels in red) and
// <name>.<form>.shots.json. stdout: the verdict.
//   changed_share  percent of pixels that differ (colour distance above a small tolerance)
//   bands          vertical ranges (px from the top) that changed: look there in the diff image
// Carousels, countdown timers, "recently viewed" and random recommendations differ between
// two loads of the SAME theme. Run A against A one time to learn that noise floor.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { withQuery, launchOptions, loadPuppeteer, loadSecrets, measureLock, mobileUA, sleep, storePassword, toolsDir, unlockStorefront } from './lib.mjs';

const args = process.argv.slice(2);
const opt = { form: 'mobile', threshold: 0.5, name: 'page' };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--a') opt.a = args[++i];
  else if (a === '--b') opt.b = args[++i];
  else if (a === '--url') opt.url = args[++i];
  else if (a === '--query-a') opt.qa = args[++i];
  else if (a === '--query-b') opt.qb = args[++i];
  else if (a === '--a-png') opt.aPng = args[++i];
  else if (a === '--out') opt.out = args[++i];
  else if (a === '--name') opt.name = args[++i];
  else if (a === '--form') opt.form = args[++i];
  else if (a === '--threshold') opt.threshold = Number(args[++i]);
  else if (a === '--tools') opt.tools = args[++i];
  else if (a === '--secrets') i++;
  else { console.error(`Unknown argument ${a}`); process.exit(2); }
}
// --url with --query-a / --query-b builds both URLs safely (the page URL can have its own query string).
if (opt.url) { try { opt.a = withQuery(opt.url, opt.qa); opt.b = withQuery(opt.url, opt.qb); } catch { console.error(`Not a URL: ${opt.url}`); process.exit(2); } }
if (opt.aPng && !existsSync(opt.aPng)) { console.error(`No such file: ${opt.aPng}`); process.exit(2); }
if (opt.aPng) opt.a = opt.a || 'file';
if (!opt.a || !opt.b || !opt.out) { console.error('Usage: shot-diff.mjs --url <page url> --query-a <query A> --query-b <query B> --out <dir> [--name <page>] [--form mobile|desktop] [--a-png <earlier .b.png to use as A>]\n   or: shot-diff.mjs --a <full url A> --b <full url B> --out <dir> …'); process.exit(2); }
let puppeteer;
try { loadSecrets(); puppeteer = loadPuppeteer(toolsDir(opt.tools)); } catch (e) { console.error(e.message); process.exit(2); }
const base = join(opt.out, `${opt.name}.${opt.form}`);
mkdirSync(opt.out, { recursive: true });

const release = await measureLock('shot-diff');
const browser = await puppeteer.launch(launchOptions());
let result;
try {
  const password = storePassword();
  const shoot = async (url, file) => {
    const page = await browser.newPage();
    if (opt.form === 'mobile') { await page.setViewport({ width: 412, height: 823, deviceScaleFactor: 1, isMobile: true, hasTouch: true }); await page.setUserAgent(mobileUA(await browser.userAgent())); }
    else await page.setViewport({ width: 1350, height: 940, deviceScaleFactor: 1 });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    if (password) await unlockStorefront(page, url, password);
    const res = await page.goto(url, { waitUntil: 'load', timeout: 120000 });
    await page.waitForNetworkIdle({ idleTime: 1000, timeout: 20000 }).catch(() => {});
    await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}' });
    await page.evaluate(async () => {
      for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight * 0.8) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 200)); }
      scrollTo(0, 0);
      await Promise.all([...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 4000); })));
      document.querySelectorAll('video').forEach((v) => { v.pause(); try { v.currentTime = 0; } catch { /* not seekable */ } });
    });
    await sleep(800);
    const height = Math.min(15000, await page.evaluate(() => document.documentElement.scrollHeight));
    const width = await page.evaluate(() => innerWidth);
    await page.screenshot({ path: file, clip: { x: 0, y: 0, width, height } });
    const info = { url: page.url(), status: res?.status() ?? null, height, locked: /\/password/.test(page.url()) };
    await page.close();
    return info;
  };
  // --a-png: A is a screenshot from an earlier run (the page as it was after the last kept step).
  if (opt.aPng) copyFileSync(opt.aPng, `${base}.a.png`);
  const a = opt.aPng ? { url: `file: ${opt.aPng}`, status: null, height: null, locked: false } : await shoot(opt.a, `${base}.a.png`);
  const b = await shoot(opt.b, `${base}.b.png`);

  const page = await browser.newPage();
  const cmp = await page.evaluate(async (A, B) => {
    const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const [ia, ib] = await Promise.all([load(A), load(B)]);
    const w = Math.max(ia.width, ib.width), h = Math.max(ia.height, ib.height);
    const ctx = (img) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0); return x; };
    const ca = ctx(ia), cb = ctx(ib);
    const da = ca.getImageData(0, 0, w, h).data, out = cb.getImageData(0, 0, w, h), db = out.data;
    let changed = 0; const rows = new Uint32Array(h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 48) { changed++; rows[y]++; db[i] = 255; db[i + 1] = 0; db[i + 2] = 0; }
    }
    cb.putImageData(out, 0, 0);
    // Bands: runs of rows where more than 1% of the row changed, joined when under 24 px apart.
    const bands = []; let start = -1, last = -1;
    for (let y = 0; y < h; y++) if (rows[y] > w * 0.01) { if (start < 0) start = y; else if (y - last > 24) { bands.push([start, last]); start = y; } last = y; }
    if (start >= 0) bands.push([start, last]);
    return { a_height: ia.height, width: w, height: h, changed_share: Math.round((changed / (w * h)) * 10000) / 100, bands: bands.slice(0, 12), diff: cb.canvas.toDataURL('image/png') };
  }, 'data:image/png;base64,' + readFileSync(`${base}.a.png`).toString('base64'), 'data:image/png;base64,' + readFileSync(`${base}.b.png`).toString('base64'));
  writeFileSync(`${base}.diff.png`, Buffer.from(cmp.diff.split(',')[1], 'base64'));
  delete cmp.diff;
  if (a.height == null) a.height = Math.min(cmp.a_height, 15000);
  delete cmp.a_height;
  const problems = [a, b].filter((x) => x.locked || (x.status ?? 200) >= 400).map((x) => `${x.url}: ${x.locked ? 'password page' : 'status ' + x.status}`);
  result = { tool: 'shopify-cwv/shot-diff', name: opt.name, form: opt.form, a, b, ...cmp, height_delta_px: b.height - a.height, threshold: opt.threshold, valid: problems.length === 0, problems,
    verdict: problems.length ? 'invalid' : cmp.changed_share <= opt.threshold && a.height === b.height ? 'same' : 'different',
    files: { a: `${base}.a.png`, b: `${base}.b.png`, diff: `${base}.diff.png` } };
} catch (e) {
  result = { tool: 'shopify-cwv/shot-diff', valid: false, verdict: 'invalid', problems: [String(e.message || e)] };
} finally {
  await browser.close();
  release();
}
writeFileSync(`${base}.shots.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ out: `${base}.shots.json`, verdict: result.verdict, changed_share: result.changed_share, height_delta_px: result.height_delta_px, bands: result.bands, problems: result.problems?.length ? result.problems : undefined, diff: result.files?.diff }));
