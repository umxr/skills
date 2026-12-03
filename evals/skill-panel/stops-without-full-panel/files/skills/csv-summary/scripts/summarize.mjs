#!/usr/bin/env node
// Row count, sum and mean of one numeric column of a CSV file.
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const file = args[0];
const flag = args.indexOf('--col');
const column = flag > -1 ? args[flag + 1] : null;

if (!file || !column) {
  console.error('usage: summarize.mjs <file.csv> --col <name>');
  process.exit(2);
}

const text = readFileSync(file, 'utf8').trim();
if (!text) {
  console.log(JSON.stringify({ rows: 0, sum: 0, mean: null }));
  process.exit(0);
}

const [head, ...lines] = text.split('\n');
const index = head.split(',').map((name) => name.trim()).indexOf(column);
const values = lines.map((line) => Number(line.split(',')[index])).filter(Number.isFinite);
const sum = values.reduce((a, b) => a + b, 0);

console.log(JSON.stringify({ rows: values.length, sum, mean: values.length ? sum / values.length : null }));
