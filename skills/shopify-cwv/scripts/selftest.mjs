#!/usr/bin/env node
// Self-test for the scripts. No network by default (about 2 seconds).
// Run it after setup and after any edit to a script.
//
// Usage: node selftest.mjs [--live <storefront url>]
//   --live  also run the probe one time on that URL (no interactions) and check the output.

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { computeStep, appFor, here, isTelemetry, median, ownerOf, publicServerTiming, signatures, slug, themeOf, withQuery } from './lib.mjs';

let failed = 0;
const ok = (name, cond, detail = '') => { if (!cond) failed++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond ? '' : ' ' + detail}`); };
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

// 1. Every script parses.
for (const f of readdirSync(here).filter((x) => /\.m?js$/.test(x))) {
  const r = spawnSync(process.execPath, ['--check', join(here, f)], { encoding: 'utf8' });
  ok(`syntax ${f}`, r.status === 0, r.stderr);
}
for (const f of readdirSync(here).filter((x) => /\.sh$/.test(x))) ok(`syntax ${f}`, spawnSync('bash', ['-n', join(here, f)]).status === 0);

// 2. Owner classifier: the library copy and the in-page copy give the same answer.
const page = 'https://shop.example.com/products/a';
const table = [
  ['https://shop.example.com/cdn/shop/t/12/assets/global.js?v=1', 'theme'],
  ['https://shop.example.com/cdn/shop/files/hero.jpg', 'merchant-file'],
  ['https://cdn.shopify.com/extensions/019a1b2c-aaaa-bbbb-cccc-1234567890ab/judge-me-reviews-123/assets/loader.js', 'app-extension'],
  ['https://shop.example.com/cdn/shopifycloud/portable-wallets/latest/x.js', 'platform'],
  ['https://shop.example.com/cdn/wpm/b123.js', 'pixels'],
  ['https://shop.example.com/cdn/fonts/inter/inter_n4.woff2', 'shopify-font'],
  ['https://static.klaviyo.com/onsite/js/klaviyo.js', 'third-party'],
  ['https://shop.example.com/products/a', 'document-inline'],
  ['https://shop.example.com/cart.js', 'first-party'],
  ['https://cdn.shopify.com/s/files/1/0001/0002/t/5/assets/theme.css', 'theme'],
];
const probeText = readFileSync(join(here, 'page-probe.js'), 'utf8');
const fnText = (probeText.match(/function ownerOf\(u\) \{[\s\S]*?\n  \}/) || [])[0];
ok('page-probe.js has ownerOf', !!fnText);
const inPage = vm.runInNewContext(`(${fnText})`, { URL, location: new URL(page) });
for (const [u, want] of table) {
  eq(`owner ${want}: ${u.slice(0, 60)}`, ownerOf(u, page).kind, want);
  eq(`  in-page copy agrees`, inPage(u), ownerOf(u, page));
}
ok('page-probe.js parses as a script', (() => { try { new vm.Script(probeText); return true; } catch { return false; } })());

// 3. Helpers.
const sig = signatures();
eq('appFor host', appFor(sig, 'static.klaviyo.com')?.app, 'Klaviyo');
eq('appFor extension handle', appFor(sig, 'judge-me-reviews')?.app, 'Judge.me');
eq('appFor unknown', appFor(sig, 'unknown.example'), null);
eq('withQuery keeps the old query', withQuery('https://s.example/p?variant=1', 'preview_theme_id=9&_fd=0'), 'https://s.example/p?variant=1&preview_theme_id=9&_fd=0');
ok('slug: same path, different query, different name', slug('https://s.example/search?q=a') !== slug('https://s.example/search?q=b'));
eq('slug ignores preview parameters', slug('https://s.example/products/x?preview_theme_id=1&_fd=0&pb=0'), 'products-x');
eq('themeOf', themeOf('processing;dur=30, theme;desc="129690763353", pageType;desc="product"'), '129690763353');
eq('themeOf missing', themeOf('chlray;desc="abc"'), null);
eq('publicServerTiming drops unknown entries', publicServerTiming('processing;dur=30, _y;desc="secret", theme;desc="1"'), 'processing;dur=30, theme;desc="1"');
eq('median odd', median([5, 1, 3]), 3);
eq('median even', median([4, 1, 3, 2]), 2.5);
ok('isTelemetry', isTelemetry('POST /api/collect 200') && !isTelemetry('POST /cart/add 200'));
ok('signature file: every app has match strings', sig.apps.every((a) => a.app && a.category && Array.isArray(a.match)));

// 4. Theme scan on a small theme with planted problems.
const t = mkdtempSync(join(tmpdir(), 'cwv-selftest-'));
for (const d of ['layout', 'sections', 'snippets', 'templates', 'assets', 'config']) mkdirSync(join(t, d));
writeFileSync(join(t, 'layout/theme.liquid'), `<html><head>
{% render 'meta' %}
<script src="{{ 'vendor.js' | asset_url }}"></script>
{% if settings.x %}{{ content_for_header }}{% endif %}
{{ 'base.css' | asset_url | stylesheet_tag }}
</head><body>{% sections 'header-group' %}{{ content_for_layout }}{% section 'footer' %}</body></html>`);
writeFileSync(join(t, 'snippets/meta.liquid'), '<meta name="viewport" content="width=device-width">');
writeFileSync(join(t, 'sections/hero.liquid'), `{% comment %}<img src="x">{% endcomment %}
{{ section.settings.image | image_url: width: 2000 | image_tag: loading: 'lazy', fetchpriority: 'high' }}
<img src="{{ a | image_url }}" {% if a.width > 100 %}class="big"{% endif %} width="10" height="10">
<script>for (const x of collections) {}</script>`);
writeFileSync(join(t, 'sections/footer.liquid'), `{% liquid
  for c in collections
    echo c.title
  endfor
%}`);
writeFileSync(join(t, 'templates/index.json'), JSON.stringify({ sections: { off: { type: 'hero', disabled: true }, hero: { type: 'hero', blocks: { a: { type: 'group', blocks: { b: { type: 'shopify://apps/reviews/blocks/stars/123' } } } } } }, order: ['off', 'hero'] }));
writeFileSync(join(t, 'templates/page.liquid'), '{{ page.content }}');
writeFileSync(join(t, 'config/settings_data.json'), JSON.stringify({ current: { blocks: { 1: { type: 'shopify://apps/popup/blocks/embed/9', disabled: false } } } }));
const out = join(t, 'out', 'scan.json');
const run = spawnSync(process.execPath, [join(here, 'theme-scan.mjs'), '--theme', t, '--out', out], { encoding: 'utf8' });
ok('theme-scan runs and makes the output folder', run.status === 0, run.stderr);
ok('theme-scan stdout is short', run.stdout.length < 1500, `${run.stdout.length} bytes`);
const scan = JSON.parse(readFileSync(out, 'utf8'));
const has = (code, file) => scan.issues.some((i) => i.code === code && (!file || i.file === file));
ok('finds content_for_header inside if', has('CFH-WRAPPED'));
ok('finds the parser-blocking script', has('SCRIPT-PARSER-BLOCKING', 'layout/theme.liquid'));
ok('finds CSS below content_for_header', has('CSS-BELOW-CFH'));
ok('finds lazy + high priority conflict', has('IMG-PRIORITY-CONFLICT', 'sections/hero.liquid'));
ok('finds the .liquid template', has('TEMPLATE-NOT-JSON', 'templates/page.liquid'));
ok('finds the loop with no limit inside {% liquid %}', has('LIQUID-LOOP-NO-LIMIT', 'sections/footer.liquid'));
ok('finds the app embed', has('APP-EMBED-ON'));
ok('no viewport false positive (tag is in a snippet)', !has('NO-VIEWPORT'));
ok('no image false positive from Liquid ">" or a comment', !has('IMG-NO-DIMENSIONS'));
ok('no loop false positive from JavaScript "for"', !scan.issues.some((i) => i.code === 'LIQUID-LOOP-NO-LIMIT' && i.file === 'sections/hero.liquid'));
eq('nested app block is found', scan.apps.blocks.map((b) => b.app), ['reviews']);
eq('visible_index skips disabled sections', scan.templates.index.sections.map((s) => s.visible_index), [null, 1]);
ok('static section is mapped', scan.layout_sections.some((s) => s.dom_id === 'shopify-section-footer' && s.file === 'sections/footer.liquid'));

// 5. safe-push refuses a non-numeric id before any network call.
const sp = spawnSync('bash', [join(here, 'safe-push.sh'), 'x.myshopify.com', 'live', t, 'layout/theme.liquid'], { encoding: 'utf8' });
ok('safe-push refuses a role name as theme id', sp.status === 3 && /REFUSED/.test(sp.stderr));

// 5b. The CLI wrapper refuses what can touch the live theme (checked before any CLI call).
for (const [name, argv] of [['theme publish', ['theme', 'publish']], ['push to a theme', ['theme', 'push', '--theme', '1']], ['--live', ['theme', 'pull', '--live']], ['--allow-live', ['theme', 'push', '--development', '--allow-live']], ['theme delete', ['theme', 'delete', '--theme', '1']], ['--theme=<id> on a development push', ['theme', 'push', '--development', '--theme=1']], ['a joined short flag (-t1)', ['theme', 'push', '-d', '-t1']], ['--environment on a push', ['theme', 'push', '--development', '--environment', 'prod']], ['joined short flags (-dt 1)', ['theme', 'push', '-dt', '1']]]) {
  const r = spawnSync('bash', [join(here, 'cli.sh'), ...argv], { encoding: 'utf8' });
  ok(`cli.sh refuses ${name}`, r.status === 3 && /REFUSED/.test(r.stderr));
}

// 5c. cli-json reads every JSON shape the Shopify CLI has used.
{
  const { parseCli } = await import('./cli-json.mjs');
  const th = [{ id: 1, name: 'Live', role: 'live' }, { id: '2', name: 'cwv-work', role: 'unpublished' }];
  const shapes = { 'a bare array': JSON.stringify(th), '{themes}': JSON.stringify({ themes: th }), '{result:{themes}}': JSON.stringify({ environment: 'default', result: { themes: th } }), '{environments}': JSON.stringify({ environments: [{ environment: 'default', result: { themes: th } }] }), 'event lines then a result': `{"type":"diagnostic","level":"info","message":"x"}\n${JSON.stringify({ result: { themes: th } })}\n` };
  for (const [n, s] of Object.entries(shapes)) { const r = parseCli(s); ok(`cli-json reads the theme list as ${n}`, r.themes?.length === 2 && r.themes[0].id === '1' && r.themes[0].role === 'live'); }
  ok('cli-json maps the old role "main" to live', parseCli('[{"id":5,"name":"x","role":"main"}]').themes[0].role === 'live');
  ok('cli-json reads a duplicate result', parseCli(JSON.stringify({ result: { status: 'success', changed: true, originalTheme: { id: '1' }, theme: { id: '9', name: 'cwv-baseline', role: 'unpublished' } } })).theme?.id === '9');
  ok('cli-json reports an error', parseCli('{"error":{"message":"no access"}}').errors[0] === 'no access');
}

// 5e. The step: a regression after a win is a regression, also when the total is still positive.
{
  const cmp = (delta, w = 2) => ({ noise: w, verdict: 'x', score: { delta }, metrics: { LCP: { delta: -delta * 100, a_range: [2000, 2200], b_range: [1500, 1700] }, CLS: { delta: 0, a_range: [0, 0], b_range: [0, 0] } } });
  const first = computeStep(cmp(15), null);
  ok('step: the first step is the total', first.score_delta === 15 && first.verdict === 'this step is better' && /baseline/.test(first.against));
  const bad = computeStep(cmp(7), cmp(15), 'r1-w1');
  ok('step: total +7 after a kept +15 is a step of -8 and "worse"', bad.score_delta === -8 && bad.verdict === 'this step is worse' && bad.worse_metrics.includes('LCP'));
  ok('step: a change inside the summed noise is "no measurable change"', computeStep(cmp(16), cmp(15), 'x').verdict === 'no measurable change from this step');
  ok('step: -3 with noise 4 asks for a confirm run', /probably worse/.test(computeStep(cmp(12), cmp(15), 'x').verdict));
  ok('step: "not decided" stays not decided', /^not decided/.test(computeStep({ ...cmp(30), verdict: 'not decided: fewer than 3 valid runs' }, cmp(15), 'x').verdict));
  ok('step: two zero ranges do not make -1 a result', computeStep(cmp(14, 0), cmp(15, 0), 'x').verdict !== 'this step is worse');
  // --keep refuses a summary that was not decided, and a file of the other form factor.
  const kd = mkdtempSync(join(tmpdir(), 'cwv-selftest-keep-'));
  const sum = (form, verdict) => { const f = join(kd, `${form}-${verdict.slice(0, 3)}.json`); writeFileSync(f, JSON.stringify({ label: 'r1-w1', form, comparisons: [{ name: 'home', ...cmp(5), verdict }] })); return f; };
  const keep = (src, into) => spawnSync('node', [join(here, 'lh-median.mjs'), '--keep', src, '--into', join(kd, into)], { encoding: 'utf8' });
  ok('lh-median --keep records a decided step', keep(sum('mobile', 'b is better'), 'kept.mobile.json').status === 0);
  ok('lh-median --keep refuses a "not decided" step', keep(sum('mobile', 'not decided: fewer than 3'), 'kept.mobile.json').status !== 0);
  ok('lh-median --keep refuses a desktop step in the mobile file', keep(sum('desktop', 'b is better'), 'kept.mobile.json').status !== 0);
  { const f = join(kd, 'part.json'); writeFileSync(f, JSON.stringify({ label: 'round-1', form: 'mobile', comparisons: [{ name: 'home', ...cmp(9), verdict: 'b is better' }, { name: 'cart', score: null, metrics: {}, noise: null, verdict: 'not decided: not enough valid runs' }] }));
    ok('lh-median --keep refuses a summary with a page that was not measured', keep(f, 'kept.mobile.json').status !== 0);
    const r = spawnSync('node', [join(here, 'lh-median.mjs'), '--keep', f, '--into', join(kd, 'kept.mobile.json'), '--decided-only'], { encoding: 'utf8' });
    ok('lh-median --keep --decided-only records the decided pages and names the others', r.status === 0 && JSON.parse(r.stdout).not_recorded?.[0] === 'cart' && JSON.parse(readFileSync(join(kd, 'kept.mobile.json'), 'utf8')).comparisons.find((c) => c.name === 'home').score.delta === 9); }
  ok('lh-median --keep reports a missing summary cleanly', /No such summary/.test(keep(join(kd, 'none.json'), 'kept.mobile.json').stderr));
  rmSync(kd, { recursive: true, force: true });
}

// 5d. commit-task prints the sha of its own commit when six commits run together.
{
  const repo = mkdtempSync(join(tmpdir(), 'cwv-selftest-git-'));
  const git = (...a) => spawnSync('git', ['-c', 'user.name=selftest', '-c', 'user.email=selftest@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: repo, encoding: 'utf8' });
  git('init', '-q'); writeFileSync(join(repo, 'base.txt'), 'x'); git('add', '.'); git('commit', '-q', '-m', 'base'); git('checkout', '-q', '-b', 'cwv/selftest');
  const env = { ...process.env, GIT_AUTHOR_NAME: 'selftest', GIT_AUTHOR_EMAIL: 'selftest@example.invalid', GIT_COMMITTER_NAME: 'selftest', GIT_COMMITTER_EMAIL: 'selftest@example.invalid', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'commit.gpgsign', GIT_CONFIG_VALUE_0: 'false' };
  const names = [1, 2, 3, 4, 5, 6].map((n) => `f${n}.txt`);
  names.forEach((f) => writeFileSync(join(repo, f), f));
  const { spawn } = await import('node:child_process');
  const out = await Promise.all(names.map((f) => new Promise((res) => { let o = ''; const c = spawn('bash', [join(here, 'commit-task.sh'), `T ${f}`, f], { cwd: repo, env }); c.stdout.on('data', (d) => (o += d)); c.on('close', (code) => res({ f, code, sha: o.trim() })); })));
  const right = out.every((r) => r.code === 0 && git('show', '--name-only', '--format=', r.sha).stdout.trim() === r.f);
  ok('commit-task: six parallel commits each print their own sha', right && new Set(out.map((r) => r.sha)).size === 6);
  rmSync(repo, { recursive: true, force: true });
}

// 6. Optional live check.
const li = process.argv.indexOf('--live');
if (li > -1) {
  const pf = join(t, 'out', 'probe.json');
  const r = spawnSync(process.execPath, [join(here, 'probe.mjs'), '--url', process.argv[li + 1], '--out', pf, '--interactions', 'none'], { encoding: 'utf8', timeout: 240000 });
  const p = r.status === 0 ? JSON.parse(readFileSync(pf, 'utf8')) : {};
  ok('probe runs on the live URL', r.status === 0, r.stderr?.slice(-300));
  ok('probe output is valid', p.valid === true, JSON.stringify(p.problems));
  ok('probe found the LCP element', !!p.lcp?.selector);
  ok('probe found sections', (p.sections || []).length > 0);
  ok('probe read the theme id', !!p.document?.theme_id);
}

console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
