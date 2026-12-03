// Shared helpers for the measurement scripts.
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

export const here = dirname(fileURLToPath(import.meta.url));
export const toolsDir = (override) => override || process.env.CWV_TOOLS || join(homedir(), '.cache/shopify-cwv/tools');
export const ensureDirFor = (file) => { if (file) mkdirSync(dirname(file), { recursive: true }); };
export const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
export const signatures = () => JSON.parse(readFileSync(join(here, 'app-signatures.json'), 'utf8'));

export function loadPuppeteer(tools) {
  if (!existsSync(join(tools, 'node_modules/puppeteer-core'))) throw new Error('puppeteer-core not found. Run scripts/setup.sh first.');
  return createRequire(join(tools, 'noop.js'))('puppeteer-core');
}

export function launchOptions(extraArgs = []) {
  return {
    channel: process.env.CHROME_PATH ? undefined : 'chrome',
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
    args: ['--no-first-run', '--disable-extensions', ...extraArgs],
  };
}

// Add query parameters (for example preview_theme_id) to a URL that can already have a query.
export function withQuery(u, query) {
  if (!query) return u;
  const url = new URL(u);
  for (const [k, v] of new URLSearchParams(query)) url.searchParams.set(k, v);
  return url.toString();
}

// File-safe name for a URL. Two URLs with the same path and different queries get different names.
export function slug(u) {
  const url = new URL(u);
  const p = url.pathname.replace(/^\/|\/$/g, '').replace(/[^a-z0-9]+/gi, '-') || 'home';
  const q = [...url.searchParams].filter(([k]) => !['preview_theme_id', '_fd', 'pb'].includes(k));
  return q.length ? `${p}-${createHash('sha1').update(JSON.stringify(q)).digest('hex').slice(0, 6)}` : p;
}

// The storefront password comes from the secrets file (see loadSecrets) or from the
// CWV_STORE_PW environment variable. It is never taken from argv.
export function storePassword() {
  return process.env.CWV_STORE_PW || null;
}

// Unlock a password-protected storefront in this browser profile.
// Dawn and Horizon keep the form in a closed <details>; open it first.
export async function unlockStorefront(page, anyStoreUrl, password) {
  await page.goto(new URL('/password', anyStoreUrl).toString(), { waitUntil: 'domcontentloaded', timeout: 60000 });
  if (!/\/password/.test(page.url())) return { unlocked: true, note: 'the store is not locked' };
  const ok = await page.evaluate((pw) => {
    const input = document.querySelector('form[action*="password"] input[type="password"], input[type="password"][name="password"]');
    if (!input) return false;
    for (let n = input; n; n = n.parentElement) if (n.tagName === 'DETAILS') n.setAttribute('open', '');
    input.value = pw;
    const form = input.closest('form');
    if (!form) return false;
    form.requestSubmit ? form.requestSubmit() : form.submit();
    return true;
  }, password);
  if (!ok) return { unlocked: false, note: 'no password form found on /password' };
  await page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  const unlocked = !/\/password/.test(page.url());
  return { unlocked, note: unlocked ? 'unlocked' : 'the password was not accepted' };
}

// Shopify-aware owner of a URL. Theme assets are under /cdn/shop/t/, so a "cdn"
// substring test must never decide what is third party. page-probe.js has a copy
// of this function (it runs in the page); selftest.mjs checks that they agree.
export function ownerOf(u, pageUrl) {
  let url, page;
  try { url = new URL(u, pageUrl); page = new URL(pageUrl); } catch { return { kind: 'other', name: String(u).slice(0, 60) }; }
  const h = url.hostname, p = url.pathname;
  const ext = p.match(/\/extensions\/[0-9a-f-]{8,}\/([^/]+?)(?:-\d+)?\//i);
  if (ext) return { kind: 'app-extension', name: ext[1] };
  if (/\/(cdn\/)?shopifycloud\//.test(p) || /\/cdn\/s\/trekkie|\/checkouts\/internal\//.test(p)) return { kind: 'platform', name: (p.match(/shopifycloud\/([^/]+)/) || [])[1] || 'shopify' };
  if (/\/(cdn\/)?wpm\/|web-pixels/.test(p)) return { kind: 'pixels', name: 'web-pixels' };
  if (/\/cdn\/shop\/t\/\d+\/|\/s\/files\/[\d/]+\/t\/\d+\//.test(p)) return { kind: 'theme', name: p.split('/').pop() };
  if (/\/cdn\/fonts\//.test(p) || h === 'fonts.shopifycdn.com') return { kind: 'shopify-font', name: p.split('/').pop() };
  if (/\/cdn\/shop\/|\/s\/files\//.test(p)) return { kind: 'merchant-file', name: p.split('/').pop() };
  if (h === page.hostname) return p === page.pathname ? { kind: 'document-inline', name: 'inline scripts in the HTML' } : { kind: 'first-party', name: p };
  if (/(^|\.)shopify(cdn|svc)?\.com$|(^|\.)shop\.app$/.test(h)) return { kind: 'platform', name: h };
  return { kind: 'third-party', name: h.replace(/^www\./, '') };
}

// Name the app behind a third-party host or an app-extension handle.
export function appFor(sig, name) {
  const n = String(name || '').toLowerCase();
  const hit = sig.apps.find((a) => a.match.some((m) => n.includes(m.toLowerCase())) || (a.handles || []).some((hd) => n.includes(hd)));
  return hit ? { app: hit.app, category: hit.category } : null;
}

// Collection endpoints of analytics and ad tags. The probe blocks these during the
// interaction replay so that test add-to-cart and search events do not reach the
// merchant's analytics and ad accounts. The tag scripts still load and run, so their
// main-thread cost is still measured.
export const BEACONS = [
  '*monorail-edge.shopifysvc.com*', '*otlp-http-production.shopifysvc.com*', '*/api/collect*', '*/.well-known/shopify/monorail*',
  '*google-analytics.com/*collect*', '*analytics.google.com/*collect*', '*googleadservices.com/pagead/conversion*', '*doubleclick.net/*',
  '*facebook.com/tr*', '*analytics.tiktok.com/api/*', '*ct.pinterest.com/*', '*bat.bing.com/action*', '*tr.snapchat.com/*',
  '*a.klaviyo.com/api/*', '*klaviyo.com/onsite/track*', '*hotjar.com/api/*', '*hotjar.io/*', '*clarity.ms/collect*', '*api.segment.io/*', '*triplewhale.com/*',
];

// Applied throttling presets (the DevTools equivalents of Lighthouse's settings).
export const NETWORK = {
  slow4g: { download: (1.6 * 1024 * 1024) / 8 * 0.9, upload: (750 * 1024) / 8 * 0.9, latency: 150 * 3.75 },
  fast4g: { download: (9 * 1024 * 1024) / 8 * 0.9, upload: (1.5 * 1024 * 1024) / 8 * 0.9, latency: 60 * 2.75 },
};

// Lighthouse lab conditions as applied (not simulated) desktop numbers.
NETWORK.desktop = { download: (10 * 1024 * 1024) / 8, upload: (10 * 1024 * 1024) / 8, latency: 40 };

// One measurement at a time on this machine. Two throttled Chromes at once give
// wrong timings and can trigger the store's bot protection. The lock is a
// directory; a lock whose owner process is gone is removed.
export async function measureLock(name) {
  if (process.env.CWV_NO_LOCK) return () => {};
  const dir = join(homedir(), '.cache/shopify-cwv/measure.lock');
  mkdirSync(dirname(dir), { recursive: true });
  const started = Date.now();
  let told = false;
  for (;;) {
    try { mkdirSync(dir); writeFileSync(join(dir, 'owner'), `${process.pid} ${name}`); break; } catch { /* held */ }
    let stale = false;
    try {
      const pid = Number(readFileSync(join(dir, 'owner'), 'utf8').split(' ')[0]);
      try { process.kill(pid, 0); } catch (e) { stale = e.code === 'ESRCH'; }
    } catch { try { stale = Date.now() - statSync(dir).mtimeMs > 10000; } catch { /* gone: try again */ } }
    if (stale) { rmSync(dir, { recursive: true, force: true }); continue; }
    if (!told) { console.error(`[${name}] another measurement is running; waiting for it to end`); told = true; }
    if (Date.now() - started > 60 * 60 * 1000) throw new Error('timed out after 60 minutes waiting for the measurement lock');
    await sleep(3000);
  }
  let released = false;
  const release = () => { if (!released) { released = true; rmSync(dir, { recursive: true, force: true }); } };
  process.on('exit', release);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { release(); process.exit(130); });
  return release;
}

// The id of the theme that rendered a response, from the Server-Timing header
// (`theme;desc="123"`). This is the proof that a preview URL showed the intended theme.
export const themeOf = (serverTiming) => (String(serverTiming || '').match(/theme;desc="?(\d+)/) || [])[1] || null;

// Server-Timing entries that are safe and useful to keep in output files.
export const publicServerTiming = (h) => String(h || '').split(',').map((x) => x.trim()).filter((x) => /^(processing|db|streaming|render|theme|pageType|earlyhints|edge|cache|fetch|servedBy|cfRequestDuration)\b/i.test(x)).join(', ');

export const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
};

export const mobileUA = (ua) => ua.replace(/\(.*?\)/, '(Linux; Android 11; moto g power (2022))').replace('HeadlessChrome', 'Chrome').replace(/Safari/, 'Mobile Safari');

// Consent banners: "accept all" buttons of the common tools. Used by --consent accept.
export const CONSENT_ACCEPT = [
  '#shopify-pc__banner__btn-accept', '#onetrust-accept-btn-handler', '#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll', '#CybotCookiebotDialogBodyButtonAccept',
  '.pd-cp-ui-acceptAll', '.iubenda-cs-accept-btn', '.cc-allow', '.cky-btn-accept', '#truste-consent-button', '.cmplz-accept', '[data-cookie-accept]', 'button[id*="cookie" i][id*="accept" i]', '.termly-styles-button-accept',
];

// Telemetry requests say nothing about whether a storefront feature worked.
export const isTelemetry = (line) => /\/api\/collect|monorail|otlp-http|shopifysvc\.com|google-analytics|analytics\.google|googleadservices|doubleclick|facebook\.com\/tr|klaviyo|hotjar|clarity\.ms|tiktok|pinterest|bing\.com|snapchat|segment\.io|triplewhale|sentry|bugsnag|datadog/i.test(line);

// Secrets (storefront password, CrUX key, Theme Access token) live in one file that the
// USER makes, outside the repo, mode 600:  ~/.config/shopify-cwv/<store>.env
//   CWV_STORE_PW=...
//   CRUX_API_KEY=...
//   SHOPIFY_CLI_THEME_TOKEN=...
// Every script loads it from `--secrets <file>` or from the CWV_SECRETS variable. A value
// never goes on a command line, into the chat or into RUN_DIR.
export function loadSecrets(argv = process.argv) {
  const i = argv.indexOf('--secrets');
  const file = i > -1 ? argv[i + 1] : process.env.CWV_SECRETS;
  if (!file) return null;
  if (!existsSync(file)) throw new Error(`secrets file not found: ${file}`);
  if (process.platform !== 'win32' && (statSync(file).mode & 0o077)) console.error(`[secrets] ${file} can be read by other users. Run: chmod 600 ${file}`);
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith('#')) process.env[m[1]] ??= m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return file;
}

// The step: what one push changed. `c` is a paired comparison (work copy against baseline = the total
// since the start); `p` is the same comparison at the last kept step, or null before the first keep.
// step = total now − total then. Both totals are paired, so drift cancels inside each; the noise of
// the difference is the sum of both. Lower is better for every metric.
export function computeStep(c, p, prevLabel) {
  const width = (r) => (Array.isArray(r) ? r[1] - r[0] : 0);
  const r = (n, d) => { const f = 10 ** d; return Math.round(n * f) / f; };
  const noise = Math.max(1, c.noise + (p?.noise ?? 0));   // a floor: two zero ranges do not make one point a result
  const d = r(c.score.delta - (p?.score.delta ?? 0), 1);
  const metrics = {}; const worse = [];
  for (const [k, m] of Object.entries(c.metrics)) {
    const dec = k === 'CLS' ? 3 : 0;
    const md = r(m.delta - (p?.metrics?.[k]?.delta ?? 0), dec);
    const mn = r(Math.max(width(m.a_range), width(m.b_range)) + (p ? Math.max(width(p.metrics?.[k]?.a_range), width(p.metrics?.[k]?.b_range)) : 0), dec);
    metrics[k] = { delta: md, noise: mn };
    if (md > Math.max(mn, k === 'CLS' ? 0.01 : 50)) worse.push(k);
  }
  const verdict = c.verdict.startsWith('not decided') ? c.verdict
    : d < -noise || (d < 0 && !p && c.verdict.startsWith('b is worse')) ? 'this step is worse'
    : d < -noise / 2 ? 'this step is probably worse (run the pair again with --runs 5)'
    : d > noise ? 'this step is better'
    : d > noise / 2 ? 'this step is probably better'
    : 'no measurable change from this step';
  return { against: p ? `the last kept step (${prevLabel})` : 'the baseline (first step)', total_before: p?.score.delta ?? 0, total_now: c.score.delta, score_delta: d, noise, metrics, worse_metrics: worse, verdict };
}
