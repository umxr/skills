#!/usr/bin/env node
// Reads the --json output of a Shopify CLI theme command on stdin and prints one stable shape.
// The CLI changed its JSON between versions: a bare array (CLI 3), {"themes": [...]},
// {"environments": [{"result": {...}}]}, and lines of events before the result (CLI 5).
// This file hides that, so no brief depends on one CLI version.
//
// Usage: cli.sh theme list --store <store> --json      | node cli-json.mjs themes   -> [{id, name, role}]
//        cli.sh theme list --store <store> --json      | node cli-json.mjs live     -> {id, name, role}
//        cli.sh theme duplicate ... --json --force     | node cli-json.mjs theme    -> {id, name, role}
//        (push --development ... --json                | node cli-json.mjs theme)
// Exit 1 with a message on stderr when the output has an error or no result.
import { fileURLToPath } from 'node:url';

export function parseCli(text) {
  const docs = [];
  try { docs.push(JSON.parse(text)); } catch {
    for (const line of text.split('\n')) { const s = line.trim(); if (!s.startsWith('{') && !s.startsWith('[')) continue; try { docs.push(JSON.parse(s)); } catch { /* not JSON */ } }
  }
  const results = []; const errors = [];
  const visit = (d) => {
    if (Array.isArray(d)) { results.push({ themes: d }); return; }
    if (!d || typeof d !== 'object') return;
    if (d.error) errors.push(typeof d.error === 'string' ? d.error : d.error.message || JSON.stringify(d.error));
    if (Array.isArray(d.environments)) { d.environments.forEach(visit); return; }
    if (d.result) { visit(d.result); return; }
    if (Array.isArray(d.themes) || d.theme || d.status) results.push(d);
  };
  docs.forEach(visit);
  const norm = (t) => (t && t.id != null ? { id: String(t.id), name: t.name ?? null, role: t.role === 'main' ? 'live' : t.role ?? null } : null);
  const list = results.find((r) => Array.isArray(r.themes));
  const one = results.find((r) => r.theme);
  return { themes: list ? list.themes.map(norm).filter(Boolean) : null, theme: one ? norm(one.theme) : null, status: results.find((r) => r.status)?.status ?? null, errors };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  let s = '';
  process.stdin.on('data', (d) => (s += d)).on('end', () => {
    const r = parseCli(s);
    const fail = (m) => { console.error(m + (r.errors.length ? `: ${r.errors.join('; ')}` : '')); process.exit(1); };
    if (mode === 'themes') { if (!r.themes) fail('No theme list in the CLI output'); console.log(JSON.stringify(r.themes)); }
    else if (mode === 'live') { const t = r.themes?.find((x) => x.role === 'live'); if (!t) fail('No live theme in the CLI output'); console.log(JSON.stringify(t)); }
    else if (mode === 'theme') { if (!r.theme) fail(`No theme in the CLI output (status: ${r.status})`); console.log(JSON.stringify(r.theme)); }
    else { console.error('Usage: cli-json.mjs themes|live|theme   (CLI --json output on stdin)'); process.exit(2); }
  });
}
