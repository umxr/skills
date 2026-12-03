#!/usr/bin/env node
// Static scan of a Liquid theme. It gives (1) the map from template to ordered
// sections to files, (2) the app inventory, (3) asset sizes, and (4) issues with
// file:line. A static issue is a HYPOTHESIS until a measurement confirms it.
//
// Usage: node theme-scan.mjs [--theme <dir>] [--out <file.json>]
// stdout: with --out, only the counts and the path. Without --out, the full JSON.

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
let root = process.cwd(), outFile = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--theme') root = args[++i];
  else if (args[i] === '--out') outFile = args[++i];
}
if (!existsSync(join(root, 'layout')) || !existsSync(join(root, 'sections'))) {
  console.error(`No Liquid theme at ${root} (layout/ and sections/ are necessary).`);
  process.exit(2);
}
const sig = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'app-signatures.json'), 'utf8'));

const list = (dir, re) => (existsSync(join(root, dir)) ? readdirSync(join(root, dir), { recursive: true }).map(String).filter((f) => re.test(f)).map((f) => join(dir, f)) : []);
const read = (f) => readFileSync(join(root, f), 'utf8');
const lineOf = (text, idx) => text.slice(0, idx).split('\n').length;
const stripComments = (s) => s.replace(/\{%-?\s*(comment|doc)\s*-?%\}[\s\S]*?\{%-?\s*end\1\s*-?%\}/g, (m) => m.replace(/[^\n]/g, ' '));
const parseJson = (f) => { try { return JSON.parse(read(f).replace(/^\s*\/\*[\s\S]*?\*\//, '')); } catch { return null; } };

const issues = [];
const add = (code, severity, file, line, message, evidence) => issues.push({ code, severity, source: 'static', file, line, message, evidence: evidence ? String(evidence).trim().slice(0, 200) : null });
function each(file, text, re, fn) {
  for (const m of text.matchAll(re)) fn(m, lineOf(text, m.index));
}

const liquidFiles = [...list('layout', /\.liquid$/), ...list('sections', /\.liquid$/), ...list('snippets', /\.liquid$/), ...list('blocks', /\.liquid$/), ...list('templates', /\.liquid$/)];
const src = Object.fromEntries(liquidFiles.map((f) => [f, stripComments(read(f))]));
// The same text with every Liquid tag and output blanked (same length, same lines).
// HTML tag regexes use it, so a `>` inside Liquid cannot end a tag early.
const blankLiquid = (t) => t.replace(/\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}/g, (m) => m.replace(/[^\n]/g, '_'));

// ---------- 1. Layout: streaming and head order
for (const f of list('layout', /\.liquid$/)) {
  const t = src[f];
  const cfh = [...t.matchAll(/\{\{-?\s*content_for_header([^}]*)\}\}/g)];
  if (!cfh.length && /theme\.liquid$/.test(f)) add('CFH-NOT-PLAIN', 'error', f, 1, 'No plain {{ content_for_header }} output tag in the layout. Streamed HTML is off.', '');
  for (const m of cfh) {
    const line = lineOf(t, m.index);
    if (m[1].includes('|')) add('CFH-MODIFIED', 'error', f, line, 'content_for_header has a filter. This turns streamed HTML off and is not supported.', m[0]);
    const before = t.slice(0, m.index);
    const opens = (re) => (before.match(re) || []).length;
    if (['if', 'unless', 'case', 'capture', 'for'].some((k) => opens(new RegExp(`\\{%-?\\s*${k}\\b`, 'g')) > opens(new RegExp(`\\{%-?\\s*end${k}\\b`, 'g')))) add('CFH-WRAPPED', 'error', f, line, 'content_for_header is inside an if, unless, case, for or capture block. This turns streamed HTML off.', m[0]);
    const headEnd = t.indexOf('</head>');
    const after = t.slice(m.index, headEnd > m.index ? headEnd : t.length);
    each(f, after, /\{\{[^}]*\|\s*(stylesheet_tag|preload_tag)[^}]*\}\}|<link[^>]+rel=["'](?:stylesheet|preload|modulepreload)["'][^>]*>/g, (mm, l) => !/media=["']print["']|as=["']?(script|image)/.test(mm[0]) && !/password|gift_card/.test(f) && add('CSS-BELOW-CFH', 'warning', f, line + l - 1, 'A first-paint stylesheet or preload is below content_for_header. On a streamed page it arrives with the second chunk. Move it above.', mm[0]));
  }
  each(f, t, /content_for_header\s*\|\s*(replace|remove|split)|capture\s+\w+\s*-?%\}\s*\{\{-?\s*content_for_header/g, (m, l) => add('CFH-MODIFIED', 'error', f, l, 'content_for_header is captured or rewritten (an old "defer app scripts" trick). It costs streamed HTML.', m[0]));
  each(f, t, /\becho\s+content_for_header|assign\s+\w+\s*=\s*content_for_header/g, (m, l) => add('CFH-NOT-PLAIN', 'error', f, l, 'content_for_header is printed with echo or assigned to a variable. Only a plain {{ content_for_header }} tag keeps streamed HTML on.', m[0]));
  if (!/name=["']viewport["']/i.test(t) && /<head/.test(t) && !Object.entries(src).some(([sf, st]) => /^snippets\//.test(sf) && /name=["']viewport["']/i.test(st))) add('NO-VIEWPORT', 'info', f, 1, 'No meta viewport tag found in the layout or in a snippet. Confirm on the rendered page (probe issue NO-VIEWPORT).', '');
  each(f, t, /rel=["']expect["'][^>]*blocking=["']render["']/g, (m, l) => add('RENDER-BLOCKER-EXPECT', 'info', f, l, 'link rel="expect" blocking="render" holds first paint. Measure FCP with it off.', m[0]));
}
for (const f of list('templates', /\.liquid$/)) if (!/gift_card|robots/.test(f)) add('TEMPLATE-NOT-JSON', 'warning', f, 1, 'A .liquid template is not streamed. Convert it to a JSON template with a section.', '');

// ---------- 2. Scripts, styles, images, fonts in every Liquid file
const remoteHosts = {};
for (const [f, t] of Object.entries(src)) {
  each(f, t, /<script\b([^>]*?)\bsrc=([^>]*)>/g, (m, l) => {
    const tag = m[0];
    if (!/\b(defer|async)\b|type=["']module["']/.test(tag)) add('SCRIPT-PARSER-BLOCKING', 'error', f, l, 'Parser-blocking script tag. Use defer or type="module".', tag);
    const host = (tag.match(/src=["']?(?:https?:)?\/\/([a-z0-9.-]+)/i) || [])[1];
    if (host && !/shopify/.test(host)) (remoteHosts[host] ||= []).push(`${f}:${l}`);
  });
  each(f, t, /\{\{[^}]*\|\s*script_tag\s*\}\}/g, (m, l) => add('SCRIPT-PARSER-BLOCKING', 'error', f, l, 'The script_tag filter makes a parser-blocking script. Write a <script defer> tag.', m[0]));
  each(f, t, /<link[^>]+href=["'](?:https?:)?\/\/([a-z0-9.-]+)[^>]*>/gi, (m, l) => {
    if (/shopify/.test(m[1]) || /rel=["'](canonical|alternate|preconnect|dns-prefetch|icon)/.test(m[0])) return;
    (remoteHosts[m[1]] ||= []).push(`${f}:${l}`);
    if (/fonts\.googleapis|typekit|fontawesome/.test(m[1])) add('FONT-THIRD-PARTY', 'warning', f, l, 'A font or icon font loads from a third-party origin. Self-host it in assets or use the Shopify font library.', m[0]);
  });
  each(f, t, /document\.write\s*\(/g, (m, l) => add('DOCUMENT-WRITE', 'error', f, l, 'document.write blocks the parser.', m[0]));
  each(f, t, /navigator\.userAgent[^\n;]{0,80}(Lighthouse|PageSpeed|GTmetrix|Chrome-Lighthouse|Speed Insights)|(Lighthouse|PageSpeed|GTmetrix)[^\n;]{0,80}navigator\.userAgent/gi, (m, l) => add('CHEAT-UA-SNIFF', 'error', f, l, 'Code detects a test tool by user agent. This fakes the score and does nothing for real users. Remove it.', m[0]));
  each(f, t, /type=["']text\/(lazyload|lazyscript|delayed|javascript-lazy)["']|data-(?:lazy-)?src=[^>]*>\s*<\/script>|["'](mousemove|touchstart|scroll|keydown)["'][^\n]{0,120}["'](mousemove|touchstart|scroll|keydown)["'][^\n]{0,200}(createElement\(["']script|\.src\s*=)/g, (m, l) => add('CHEAT-DELAY-ALL', 'warning', f, l, 'Looks like a "delay all scripts until first interaction" hack. It moves the work into the first interaction (worse INP) and hides it from the lab.', m[0]));
  each(f, t, /async-hide|\.async-hide|opacity\s*:\s*0\s*!important[^\n]{0,80}(body|html)|(body|html)[^{\n]{0,40}\{[^}\n]{0,80}(opacity\s*:\s*0|visibility\s*:\s*hidden)/g, (m, l) => add('ANTI-FLICKER', 'warning', f, l, 'Anti-flicker or page-hide style. It delays FCP and LCP for every visitor.', m[0]));

  // Images
  each(f, blankLiquid(t), /<img\b[^>]*>/g, (m, l) => {
    const tag = m[0];
    if (!/\bwidth=/.test(tag) || !/\bheight=/.test(tag)) add('IMG-NO-DIMENSIONS', 'warning', f, l, 'Raw <img> without width and height. Use image_tag or add both attributes.', t.slice(m.index, m.index + tag.length));
    if (/fetchpriority=["']high["']/.test(tag) && /loading=["']lazy["']/.test(tag)) add('IMG-PRIORITY-CONFLICT', 'error', f, l, 'fetchpriority="high" together with loading="lazy".', tag);
  });
  each(f, t, /\|\s*img_url\b/g, (m, l) => add('IMG-DEPRECATED-FILTER', 'warning', f, l, 'img_url is deprecated. Use image_url with image_tag, widths and sizes.', t.split('\n')[l - 1]));
  each(f, t, /\|\s*image_tag\b([^}%]*)/g, (m, l) => {
    const a = m[1];
    // `sizes` has no effect on a srcset with density descriptors (1x, 2x): a custom `srcset:` argument is skipped.
    // A small image_url width with no `widths:` gives one small file: `sizes` cannot change what loads.
    const pre = t.slice(Math.max(0, m.index - 240), m.index); const k = pre.lastIndexOf('image_url'); const seg = k >= 0 ? pre.slice(k) : '';
    const ws = (a.match(/widths\s*:\s*['"]([\d,\s]+)['"]/) || [])[1];
    const small = ws ? Math.max(...ws.split(',').map(Number)) < 400 : !/widths\s*:/.test(a) && !/\}\}|%\}/.test(seg) && Number((seg.match(/width:\s*(\d+)/) || [])[1] || 9999) < 400;
    if (!/sizes\s*:/.test(a) && !/srcset\s*:/.test(a) && !small) add('IMG-NO-SIZES', 'warning', f, l, 'image_tag without sizes. The browser assumes 100vw and can pick a file that is too large.', t.split('\n')[l - 1]);
    if (/fetchpriority\s*:\s*['"]high/.test(a) && /loading\s*:\s*['"]lazy/.test(a)) add('IMG-PRIORITY-CONFLICT', 'error', f, l, 'fetchpriority high together with loading lazy.', t.split('\n')[l - 1]);
  });
  // Small images (icons, flags: width under 200) cannot be the LCP element. They are skipped.
  each(f, t, /background(?:-image)?\s*:\s*[^;{}]*url\(\s*['"]?\s*\{\{[^}]*(image_url|img_url|asset_url|file_url)[^}]*/g, (m, l) => !(Number((m[0].match(/width:\s*(\d+)/) || [])[1] || 9999) < 200) && add('IMG-CSS-BACKGROUND', 'warning', f, l, 'A Liquid image is set as a CSS background. The preload scanner cannot find it, and it has no srcset. If it can be the LCP, use <img> with object-fit.', t.split('\n')[l - 1]));
  if (/^sections\//.test(f) && /image_tag|<img\b/.test(t) && !/section\.index|section\.location/.test(t) && !/loading\s*[:=]\s*['"]?eager/.test(t)) {
    add('IMG-NO-SECTION-INDEX', 'info', f, 1, 'This section renders images but never reads section.index. It cannot give the first section an eager, high-priority image and lower sections a lazy one.', '');
  }

  // Fonts
  each(f, t, /\|\s*font_face\b([^}%\n]*)/g, (m, l) => { if (!/font_display/.test(m[1])) add('FONT-DISPLAY', 'warning', f, l, 'font_face without font_display. Text can stay invisible while the font loads.', t.split('\n')[l - 1]); });
  each(f, t, /@font-face\s*\{[^}]*\}/g, (m, l) => { if (!/font-display/.test(m[0])) add('FONT-DISPLAY', 'warning', f, l, '@font-face rule without font-display.', m[0]); });

  // Liquid render cost (TTFB)
  const lines = t.split('\n');
  const stack = [];
  let inLiquidTag = false;
  lines.forEach((ln, i) => {
    // A bare `for` line is Liquid only inside a {% liquid %} tag. Elsewhere it is JavaScript.
    const bare = inLiquidTag;
    if (/\{%-?\s*liquid\b/.test(ln)) inLiquidTag = !/\{%-?\s*liquid\b[^%]*%\}/.test(ln);
    else if (inLiquidTag && /%\}/.test(ln)) inLiquidTag = false;
    for (const tok of ln.matchAll(bare ? /^\s*(?:\{%-?\s*liquid\s+)?(for|endfor|paginate|endpaginate)\b(.*)$/g : /\{%-?\s*(for|endfor|paginate|endpaginate)\b([^%]*)%\}/g)) {
      const kw = tok[1] || tok[3], rest = tok[2] || tok[4] || '';
      if (kw === 'for') {
        if (stack.length >= 1 && /products|variants|(^|[^.\w])collections|linklists|links|blocks|options|images|media/.test(rest) && /products|variants|(^|[^.\w])collections|options/.test(stack[stack.length - 1])) add('LIQUID-NESTED-LOOP', 'warning', f, i + 1, `Nested loop: "${rest.trim()}" inside "${stack[stack.length - 1].trim()}". Check the Liquid profile for this section.`, ln);
        if (/(^|[^.\w])(collections|collection\.products|all_products)\b/.test(rest) && !/limit\s*:/.test(rest) && !stack.includes('__paginate')) add('LIQUID-LOOP-NO-LIMIT', 'info', f, i + 1, 'Loop over a store-wide list without limit or paginate.', ln);
        stack.push(rest);
      } else if (kw === 'endfor') stack.pop();
      else if (kw === 'paginate') stack.push('__paginate');
      else if (kw === 'endpaginate') stack.pop();
    }
    if (stack.some((s) => s !== '__paginate')) {
      if (/all_products\[|collections\[[^\]]+\]\.products/.test(ln)) add('LIQUID-LOOKUP-IN-LOOP', 'warning', f, i + 1, 'Handle lookup inside a loop. Each one can be a new fetch.', ln);
      if (/\|\s*json\b/.test(ln) && /\bproduct\b\s*\|/.test(ln)) add('LIQUID-JSON-IN-LOOP', 'warning', f, i + 1, 'Full product JSON printed inside a loop. It grows the HTML and loads all variants.', ln);
    }
  });
  each(f, t, /\{%-?\s*include\s/g, (m, l) => add('LIQUID-INCLUDE', 'info', f, l, 'include is deprecated and slower to reason about. Use render.', lines[l - 1]));
  each(f, t, /type=["']speculationrules["']/g, (m, l) => add('SPECULATION-THEME-RULES', 'info', f, l, 'The theme has its own speculation rules. Check them against the platform rules and the cart, account and checkout exclusions.', ''));
}

// ---------- 3. Libraries and third-party tags in theme code
const assets = list('assets', /\.(js|css|liquid|woff2?|ttf|otf|svg)$/i);
const everything = Object.entries(src);
for (const lib of sig.theme_libraries) {
  const inAssets = assets.filter((a) => lib.match.some((m) => a.toLowerCase().includes(m.toLowerCase())));
  const refs = everything.flatMap(([f, t]) => lib.match.flatMap((m) => [...t.matchAll(new RegExp(m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^"\'\\s]*\\.(?:js|css)', 'gi'))].map((x) => `${f}:${lineOf(t, x.index)}`)));
  if (inAssets.length || refs.length) add('LIBRARY', 'warning', inAssets[0] || refs[0].split(':')[0], Number((refs[0] || ':1').split(':')[1]), `${lib.lib} is in the theme.`, [...inAssets, ...refs].slice(0, 6).join(', '));
}
const hardcoded = [];
const lower = Object.fromEntries(everything.map(([f, t]) => [f, t.toLowerCase()]));
for (const app of sig.apps) {
  const hits = everything.flatMap(([f, t]) => app.match.flatMap((m) => { const i = lower[f].indexOf(m.toLowerCase()); return i >= 0 ? [`${f}:${lineOf(t, i)}`] : []; }));
  if (hits.length) {
    const [f, l] = hits[0].split(':');
    // A video or font embed in the theme's own section is a third-party resource, not leftover app code.
    // The same holds for a platform element that the theme only styles (for example shopify-payment-terms).
    if (['video', 'fonts', 'embed', 'maps'].includes(app.category) || app.platform_element) { add('THIRD-PARTY-EMBED', 'info', f, Number(l), `${app.app} (${app.category}) is referenced in theme code. It costs requests only on pages that render it. ${app.platform_element ? 'It is the platform\'s own element: no action, unless the page does not need the feature.' : 'Check that it loads on interaction (facade).'}`, hits.slice(0, 5).join(', ')); continue; }
    hardcoded.push({ app: app.app, category: app.category, where: [...new Set(hits)].slice(0, 8) });
    add(app.category === 'fake-performance' ? 'CHEAT-SPEED-APP' : 'APP-CODE-IN-THEME', app.category === 'analytics' || app.category === 'fake-performance' ? 'warning' : 'info', f, Number(l), `${app.app} (${app.category}) code is in the theme files. If the app is uninstalled, this is leftover code. If it is a tag, move it to Customer Events.`, hits.slice(0, 5).join(', '));
  }
}

// ---------- 4. Render graph: which snippets are dead
const rendered = new Set();
for (const t of Object.values(src)) for (const m of t.matchAll(/\b(?:render|include)\s+['"]([^'"]+)['"]/g)) rendered.add(m[1]);
const deadSnippets = list('snippets', /\.liquid$/).map((f) => f.replace(/^snippets\/|\.liquid$/g, '')).filter((n) => !rendered.has(n) && !Object.values(src).some((t) => t.includes(`'${n}'`) || t.includes(`"${n}"`)));

// ---------- 5. Templates -> ordered sections -> files (the join for measured elements)
const templates = {};
const sectionGroups = {};
for (const f of list('sections', /\.json$/)) {
  const j = parseJson(f);
  if (j?.sections) sectionGroups[f.replace(/^sections\/|\.json$/g, '')] = (j.order || Object.keys(j.sections)).map((k) => ({ key: k, type: j.sections[k]?.type, file: `sections/${j.sections[k]?.type}.liquid`, disabled: !!j.sections[k]?.disabled }));
}
const appBlocks = [];
for (const f of list('templates', /\.json$/)) {
  const j = parseJson(f);
  if (!j?.sections) continue;
  let visible = 0;
  templates[f.replace(/^templates\/|\.json$/g, '')] = {
    file: f, layout: j.layout ?? 'theme',
    // visible_index counts only enabled sections of this template. section.index in Liquid also counts the
    // sections of the header group above it: add them (see section_groups and layout_sections).
    sections: (j.order || Object.keys(j.sections)).map((k, i) => {
      const s = j.sections[k] || {};
      // Horizon nests blocks inside blocks: read them all.
      const flat = (bs) => Object.values(bs || {}).flatMap((b) => [b, ...flat(b.blocks)]);
      const blocks = flat(s.blocks);
      for (const b of blocks) if (String(b.type).startsWith('shopify://apps/')) appBlocks.push({ template: f, section_key: k, app: b.type.split('/')[3], block: b.type.split('/')[5], disabled: !!b.disabled });
      if (String(s.type).startsWith('shopify://apps/')) appBlocks.push({ template: f, section_key: k, app: s.type.split('/')[3], block: 'section', disabled: !!s.disabled });
      return { index: i + 1, visible_index: s.disabled ? null : ++visible, key: k, dom_id_suffix: `__${k}`, type: s.type, file: existsSync(join(root, `sections/${s.type}.liquid`)) ? `sections/${s.type}.liquid` : null, disabled: !!s.disabled, blocks: blocks.length };
    }),
  };
}
// Static sections and section groups named in the layouts. A static section has the DOM id
// `shopify-section-<name>` and maps to sections/<name>.liquid. A group section has the id
// `shopify-section-sections--<group id>__<key>`.
const layoutSections = [];
for (const f of list('layout', /\.liquid$/)) {
  for (const m of src[f].matchAll(/\b(sections?)\s+['"]([^'"]+)['"]/g)) layoutSections.push(m[1] === 'section' ? { layout: f, line: lineOf(src[f], m.index), kind: 'static section', dom_id: `shopify-section-${m[2]}`, file: `sections/${m[2]}.liquid` } : { layout: f, line: lineOf(src[f], m.index), kind: 'section group', group: m[2], file: `sections/${m[2]}.json` });
}
const settingsData = existsSync(join(root, 'config/settings_data.json')) ? parseJson('config/settings_data.json') : null;
const current = settingsData && (typeof settingsData.current === 'object' ? settingsData.current : settingsData.presets?.[settingsData.current]);
const appEmbeds = Object.entries(current?.blocks || {}).filter(([, b]) => String(b.type).startsWith('shopify://apps/')).map(([id, b]) => ({ id, app: b.type.split('/')[3], block: b.type.split('/')[5], disabled: !!b.disabled }));
for (const e of appEmbeds.filter((x) => !x.disabled)) add('APP-EMBED-ON', 'info', 'config/settings_data.json', 1, `App embed "${e.app}" (${e.block}) is on. It loads on every page. Measure its cost by subtraction.`, e.id);

// ---------- 6. Assets
const sized = assets.filter((a) => /\.(js|css)(\.liquid)?$/.test(a)).map((a) => { const buf = readFileSync(join(root, a)); return { file: a, bytes: buf.length, gzip_bytes: gzipSync(buf).length, referenced: Object.values(src).some((t) => t.includes(a.replace(/^assets\//, '').replace(/\.liquid$/, ''))) }; });
for (const a of sized) {
  if (/\.js/.test(a.file) && a.gzip_bytes > 30000) add('ASSET-LARGE-JS', 'warning', a.file, 1, `${Math.round(a.gzip_bytes / 1024)} KB of JavaScript after gzip. Find what loads it and on which templates.`, '');
  if (/\.css/.test(a.file) && a.gzip_bytes > 20000) add('ASSET-LARGE-CSS', 'warning', a.file, 1, `${Math.round(a.gzip_bytes / 1024)} KB of CSS after gzip. If it is render-blocking, split it.`, '');
  if (/\.css$/.test(a.file) && /@import\s/.test(readFileSync(join(root, a.file), 'utf8'))) add('CSS-IMPORT', 'warning', a.file, 1, '@import in CSS makes a serial request chain.', '');
  if (!a.referenced && a.bytes > 2000) add('ASSET-UNREFERENCED', 'info', a.file, 1, 'No Liquid file names this asset. It can be dead code (or it is loaded by another script).', '');
}
const fontFiles = assets.filter((a) => /\.(woff2?|ttf|otf)$/i.test(a)).map((a) => ({ file: a, bytes: statSync(join(root, a)).size }));
for (const ff of fontFiles) if (!/woff2$/i.test(ff.file)) add('FONT-FORMAT', 'warning', ff.file, 1, 'A self-hosted font is not woff2.', '');

const layoutHead = (() => {
  const f = 'layout/theme.liquid';
  if (!src[f]) return null;
  const head = src[f].slice(0, src[f].indexOf('</head>') > 0 ? src[f].indexOf('</head>') : 4000);
  return [...head.matchAll(/\{\{-?\s*content_for_header[^}]*\}\}|\{%-?\s*render\s+['"][^'"]+['"][^%]*%\}|\{%-?\s*sections?\s+['"][^'"]+['"][^%]*%\}|\{\{[^}]*\|\s*(?:stylesheet_tag|preload_tag|script_tag)[^}]*\}\}|<script\b[^>]*>|<link\b[^>]*>|\{%-?\s*style\s*-?%\}/g)].map((m) => `${lineOf(head, m.index)}: ${m[0].replace(/\s+/g, ' ').slice(0, 110)}`);
})();

const bySeverity = { error: 0, warning: 0, info: 0 };
issues.forEach((i) => bySeverity[i.severity]++);
const result = {
  tool: 'shopify-cwv/theme-scan', theme_root: root,
  note: 'Static findings are hypotheses. Join them with a measurement (lh-median, probe) before you call one a cause.',
  counts: { liquid_files: liquidFiles.length, templates_json: Object.keys(templates).length, sections: list('sections', /\.liquid$/).length, snippets: list('snippets', /\.liquid$/).length, issues: bySeverity },
  layout_head_order: layoutHead,
  templates, section_groups: sectionGroups, layout_sections: layoutSections,
  apps: { embeds: appEmbeds, blocks: appBlocks, code_in_theme: hardcoded, remote_hosts_in_theme: Object.entries(remoteHosts).map(([host, where]) => ({ host, where: where.slice(0, 5) })) },
  assets: { scripts_and_styles: sized.sort((a, b) => b.gzip_bytes - a.gzip_bytes).slice(0, 25), fonts: fontFiles, total_js_gzip: sized.filter((a) => /\.js/.test(a.file)).reduce((s, a) => s + a.gzip_bytes, 0), total_css_gzip: sized.filter((a) => /\.css/.test(a.file)).reduce((s, a) => s + a.gzip_bytes, 0) },
  dead_snippets: deadSnippets,
  issues: issues.sort((a, b) => ['error', 'warning', 'info'].indexOf(a.severity) - ['error', 'warning', 'info'].indexOf(b.severity)),
};
if (outFile) {
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, JSON.stringify(result, null, 2));
  const codes = {};
  for (const i of issues) codes[i.code] = (codes[i.code] || 0) + 1;
  console.log(JSON.stringify({ out: outFile, counts: result.counts, issue_codes: codes, app_embeds_on: appEmbeds.filter((e) => !e.disabled).length, app_blocks: appBlocks.length }));
} else console.log(JSON.stringify(result, null, 2));
