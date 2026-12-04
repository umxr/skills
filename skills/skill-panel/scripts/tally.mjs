#!/usr/bin/env node
// Tally for the skill panel. No dependencies.
//
//   tally.mjs <RUN_DIR> <N>         validate the three score files of round N, print the table
//                                   (with all_ten, stalled, falling and the answers to disputes),
//                                   write <RUN_DIR>/round<N>/tally.json
//   tally.mjs <RUN_DIR> --history   the totals of every scored round
//   tally.mjs <RUN_DIR> --next      where a stopped run continues
//   tally.mjs --selftest
//
// Exit code: 0 when the command ran (also when a review is invalid: read the output),
// 2 on a usage error or a missing or broken rubric.

import { readFileSync, writeFileSync, existsSync, readdirSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

export const MODELS = ['opus', 'fable', 'gemini'];

function fail(msg) {
  console.error(`tally: ${msg}`);
  process.exit(2);
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function loadRubric(runDir) {
  const path = join(runDir, 'rubric.json');
  if (!existsSync(path)) throw new Error(`no rubric.json in ${runDir}`);
  const rubric = readJson(path);
  const metrics = rubric.metrics;
  if (!Array.isArray(metrics) || metrics.length === 0) throw new Error('rubric.json has no metrics');
  metrics.forEach((m, i) => {
    if (m.n !== i + 1) throw new Error(`rubric.json: metric ${i + 1} has n=${m.n}; metrics must be numbered 1..n in order`);
    if (!m.name) throw new Error(`rubric.json: metric ${m.n} has no name`);
  });
  return rubric;
}

// Returns the list of rule breaks of one score file. An empty list means valid.
export function validateReview(review, { model, round, metricNumbers, commit }) {
  const errors = [];
  if (review === null || typeof review !== 'object' || Array.isArray(review)) return ['the score file is not a JSON object'];
  if (review.model !== model) errors.push(`"model" is ${JSON.stringify(review.model)}, expected "${model}"`);
  if (review.round !== round) errors.push(`"round" is ${JSON.stringify(review.round)}, expected ${round}`);
  if (typeof review.model_id !== 'string' || !review.model_id.trim()) errors.push('"model_id" is empty');
  if (commit && review.commit !== commit) {
    errors.push(`"commit" is ${JSON.stringify(review.commit)}, but the round is frozen at ${commit}: review the files of that commit`);
  }

  const scores = review.scores;
  if (scores === null || typeof scores !== 'object' || Array.isArray(scores)) {
    errors.push('"scores" is not an object');
    return errors;
  }
  const want = metricNumbers.map(String);
  for (const key of want) {
    if (!(key in scores)) errors.push(`metric ${key} has no score`);
    else if (!Number.isInteger(scores[key]) || scores[key] < 1 || scores[key] > 10) {
      errors.push(`metric ${key}: the score ${JSON.stringify(scores[key])} is not an integer from 1 to 10`);
    }
  }
  for (const key of Object.keys(scores)) {
    if (!want.includes(key)) errors.push(`"scores" has the key ${JSON.stringify(key)}, which is not a metric of the rubric`);
  }

  const defects = review.defects;
  if (!Array.isArray(defects)) {
    errors.push('"defects" is not an array');
    return errors;
  }
  const named = new Set();
  defects.forEach((d, i) => {
    const id = d && typeof d.id === 'string' && d.id ? d.id : `defect ${i + 1}`;
    if (!d || typeof d !== 'object') return errors.push(`${id}: not an object`);
    if (!d.id) errors.push(`${id}: no "id"`);
    if (typeof d.summary !== 'string' || !d.summary.trim()) errors.push(`${id}: no "summary"`);
    if (typeof d.file !== 'string' || !d.file.trim()) errors.push(`${id}: no "file"`);
    if (!Array.isArray(d.metrics) || d.metrics.length === 0) return errors.push(`${id}: names no metric`);
    if (d.metrics.length > 2) errors.push(`${id}: names ${d.metrics.length} metrics; one defect can cost points on at most two`);
    for (const m of d.metrics) {
      if (!want.includes(String(m))) errors.push(`${id}: metric ${JSON.stringify(m)} is not in the rubric`);
      else named.add(String(m));
    }
  });
  if (review.disputes !== undefined) {
    if (!Array.isArray(review.disputes)) errors.push('"disputes" is not an array');
    else {
      review.disputes.forEach((x, i) => {
        if (!x || typeof x.id !== 'string' || !x.id.trim() || typeof x.accepted !== 'boolean') {
          errors.push(`dispute ${i + 1}: needs an "id" (as the brief names it) and "accepted" true or false`);
        }
      });
    }
  }
  for (const key of want) {
    const s = scores[key];
    if (!Number.isInteger(s)) continue;
    if (s < 10 && !named.has(key)) errors.push(`metric ${key} is ${s} but no defect names it: no defect, no deduction`);
    if (s === 10 && named.has(key)) errors.push(`metric ${key} is 10 but a defect names it: lower the score, or move the item to notes`);
  }
  return errors;
}

function roundDir(runDir, n) {
  return join(runDir, `round${n}`);
}

function readCommit(runDir, n) {
  const path = join(roundDir(runDir, n), 'commit');
  return existsSync(path) ? readFileSync(path, 'utf8').trim() : '';
}

export function tallyRound(runDir, n, rubric = loadRubric(runDir)) {
  const metricNumbers = rubric.metrics.map((m) => m.n);
  const commit = readCommit(runDir, n);
  const out = {
    round: n,
    commit,
    max: metricNumbers.length * 10,
    scores: {},
    totals: {},
    defects: {},
    model_ids: {},
    disputes: {},
    invalid: [],
    under_ten: [],
    all_ten: false,
    stalled: false,
    falling: false,
  };
  if (!commit) out.invalid.push({ model: 'round', errors: [`round${n}/commit is missing: record the commit before the reviewers start`] });

  for (const model of MODELS) {
    const path = join(roundDir(runDir, n), `${model}.json`);
    if (!existsSync(path)) {
      out.invalid.push({ model, errors: [`round${n}/${model}.json is missing`] });
      continue;
    }
    let review;
    try {
      review = readJson(path);
    } catch (e) {
      out.invalid.push({ model, errors: [`round${n}/${model}.json is not valid JSON: ${e.message}`] });
      continue;
    }
    const errors = validateReview(review, { model, round: n, metricNumbers, commit });
    if (errors.length) {
      out.invalid.push({ model, errors });
      continue;
    }
    out.scores[model] = review.scores;
    out.totals[model] = metricNumbers.reduce((sum, m) => sum + review.scores[String(m)], 0);
    out.defects[model] = review.defects.length;
    out.model_ids[model] = review.model_id.trim();
    for (const x of review.disputes || []) {
      const id = disputeId(x.id);
      (out.disputes[id] ||= {})[model] = x.accepted;
    }
  }

  // Three score files from one model are not a panel of three.
  const ids = MODELS.map((m) => out.model_ids[m]).filter(Boolean);
  if (ids.length === MODELS.length && new Set(ids.map((s) => s.toLowerCase())).size < MODELS.length) {
    out.invalid.push({ model: 'panel', errors: [`two reviewers report the same model (${ids.join(' · ')}): the panel needs three different models`] });
  }

  const complete = out.invalid.length === 0;
  if (complete) {
    out.under_ten = metricNumbers.filter((m) => MODELS.some((model) => out.scores[model][String(m)] < 10));
    out.all_ten = out.under_ten.length === 0;
    out.total = MODELS.reduce((sum, model) => sum + out.totals[model], 0);
    out.stalled = !out.all_ten && isStalled(runDir, n, out);
    out.falling = !out.all_ten && isFalling(runDir, n, out);
  }
  out.valid = complete;
  return out;
}

// One name for one dispute: "Gemini D4 (second part)" and "gemini D4" are the same dispute.
export function disputeId(raw) {
  const m = /^\s*(\w+)\s+(D\d+)\b/i.exec(raw);
  return m ? `${m[1].toLowerCase()} ${m[2].toUpperCase()}` : raw.trim();
}

function priorTallies(runDir, n) {
  const prior = [n - 2, n - 1].map((r) => {
    const path = join(roundDir(runDir, r), 'tally.json');
    if (!existsSync(path)) return null;
    try {
      return readJson(path);
    } catch {
      return null;
    }
  });
  return prior.some((t) => !t || !t.valid) ? null : prior;
}

// Falling: the total went down two rounds in a row. Fixes add more defects than they close.
function isFalling(runDir, n, current) {
  if (n < 3) return false;
  const prior = priorTallies(runDir, n);
  if (!prior) return false;
  const [a, b] = prior;
  return b.total < a.total && current.total < b.total;
}

// Stalled: three rounds in a row with no gain in the total and the same metrics under 10.
function isStalled(runDir, n, current) {
  if (n < 3) return false;
  const prior = priorTallies(runDir, n);
  if (!prior) return false;
  const [a, b] = prior;
  const same = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);
  return b.total <= a.total && current.total <= a.total && same(a.under_ten, b.under_ten) && same(b.under_ten, current.under_ten);
}

function pad(value, width) {
  return String(value).padEnd(width);
}

export function formatRound(t, rubric) {
  const lines = [];
  lines.push(`Round ${t.round}   commit ${t.commit ? t.commit.slice(0, 10) : '(not recorded)'}`);
  const nameWidth = Math.max(6, ...rubric.metrics.map((m) => `${m.n} ${m.name}`.length));
  lines.push(`${pad('Metric', nameWidth)}  ${MODELS.map((m) => pad(m, 6)).join(' ')}`);
  for (const m of rubric.metrics) {
    const cells = MODELS.map((model) => pad(t.scores[model] ? t.scores[model][String(m.n)] : '-', 6));
    lines.push(`${pad(`${m.n} ${m.name}`, nameWidth)}  ${cells.join(' ')}`);
  }
  lines.push(`${pad(`Total (of ${t.max})`, nameWidth)}  ${MODELS.map((model) => pad(t.totals[model] ?? '-', 6)).join(' ')}`);
  lines.push(`${pad('Defects', nameWidth)}  ${MODELS.map((model) => pad(t.defects[model] ?? '-', 6)).join(' ')}`);
  lines.push('');
  for (const item of t.invalid) {
    for (const e of item.errors) lines.push(`invalid: ${item.model}: ${e}`);
  }
  if (t.valid && t.under_ten.length) lines.push(`under_ten: ${t.under_ten.join(', ')}`);
  lines.push(`all_ten: ${t.all_ten}`);
  lines.push(`stalled: ${t.stalled}`);
  lines.push(`falling: ${Boolean(t.falling)}`);
  for (const [id, by] of Object.entries(t.disputes || {})) {
    const cells = MODELS.map((m) => `${m} ${by[m] === true ? 'accepted' : by[m] === false ? 'not accepted' : 'no answer'}`);
    lines.push(`dispute: ${id}: ${cells.join(' · ')}`);
  }
  return lines.join('\n');
}

export function scoredRounds(runDir) {
  if (!existsSync(runDir)) return [];
  return readdirSync(runDir)
    .map((name) => /^round(\d+)$/.exec(name))
    .filter(Boolean)
    .map((m) => Number(m[1]))
    .filter((n) => n >= 1)
    .sort((a, b) => a - b);
}

export function history(runDir, rubric = loadRubric(runDir)) {
  const max = rubric.metrics.length * 10;
  const lines = [`${pad('Round', 6)} ${pad('commit', 11)} ${MODELS.map((m) => pad(m, 8)).join(' ')} under 10`];
  const tallies = new Map();
  for (const n of scoredRounds(runDir)) {
    const path = join(roundDir(runDir, n), 'tally.json');
    if (existsSync(path)) tallies.set(n, readJson(path));
  }
  // The best round: the highest total; of equal totals the last one, because it has more fixes.
  let best = null;
  for (const [n, t] of tallies) if (t.valid && (best === null || t.total >= tallies.get(best).total)) best = n;
  for (const n of scoredRounds(runDir)) {
    const t = tallies.get(n) || null;
    if (!t) {
      lines.push(`${pad(n, 6)} (no tally yet)`);
      continue;
    }
    const cells = MODELS.map((model) => pad(t.totals[model] !== undefined ? `${t.totals[model]}/${max}` : 'invalid', 8));
    const tail = !t.valid ? 'round not valid' : t.all_ten ? 'none: all 10' : `metrics ${t.under_ten.join(', ')}${t.stalled ? '   stalled' : ''}${t.falling ? '   falling' : ''}`;
    lines.push(`${pad(n, 6)} ${pad((t.commit || '').slice(0, 10), 11)} ${cells.join(' ')} ${tail}${n === best ? '   best' : ''}`);
  }
  return lines.join('\n');
}

// Where a stopped run continues. One line: "round <N>: <stage>".
export function next(runDir) {
  loadRubric(runDir);
  const rounds = scoredRounds(runDir);
  // A round folder that holds only the brief of the editor is a round that has not started.
  const started = rounds.filter((n) => existsSync(join(roundDir(runDir, n), 'commit')) || MODELS.some((m) => existsSync(join(roundDir(runDir, n), `${m}.json`))));
  if (started.length === 0) return 'round 1: start the reviewers';
  const n = started[started.length - 1];
  const dir = roundDir(runDir, n);
  const missing = MODELS.filter((m) => !existsSync(join(dir, `${m}.json`)));
  if (missing.length) return `round ${n}: start the reviewers that have no score file (${missing.join(', ')}); the files must still be at the commit in round${n}/commit`;
  if (!existsSync(join(dir, 'tally.json'))) return `round ${n}: run the tally`;
  const t = readJson(join(dir, 'tally.json'));
  if (!t.valid) return `round ${n}: run the tally again; the last one was not valid`;
  if (t.all_ten) return `round ${n}: all 10, write the report`;
  if (t.stalled) return `round ${n}: stalled, write the report`;
  if (!existsSync(join(dir, 'changes.md'))) return `round ${n}: start the editor${t.falling ? ' (falling: ask the user first, if you have not)' : ''}`;
  return `round ${n + 1}: start the reviewers`;
}

function selftest() {
  const assert = (cond, msg) => {
    if (!cond) {
      console.error(`selftest FAILED: ${msg}`);
      process.exit(1);
    }
  };
  const dir = mkdtempSync(join(tmpdir(), 'skill-panel-tally-'));
  try {
    const rubric = { target: 'demo', metrics: [1, 2, 3].map((n) => ({ n, key: `C${n}`, name: `Metric ${n}` })) };
    writeFileSync(join(dir, 'rubric.json'), JSON.stringify(rubric));
    const write = (n, model, scores, defects, extra = {}) => {
      mkdirSync(roundDir(dir, n), { recursive: true });
      writeFileSync(join(roundDir(dir, n), 'commit'), `c${n}\n`);
      const body = { round: n, model, model_id: `${model}-x`, commit: `c${n}`, scores, defects, notes: 0, ...extra };
      writeFileSync(join(roundDir(dir, n), `${model}.json`), JSON.stringify(body));
    };
    const run = (n) => {
      const t = tallyRound(dir, n);
      writeFileSync(join(roundDir(dir, n), 'tally.json'), JSON.stringify(t));
      return t;
    };
    const ten = { 1: 10, 2: 10, 3: 10 };
    const d = (id, metrics) => ({ id, metrics, file: 'SKILL.md', summary: 's', verified: 'read' });

    assert(next(dir) === 'round 1: start the reviewers', 'next on an empty run');

    // Round 1: one defect on one metric, same shape for three rounds, to test "stalled".
    for (const n of [1, 2, 3]) {
      write(n, 'opus', { 1: 10, 2: 8, 3: 10 }, [d('D1', [2])]);
      write(n, 'fable', ten, []);
      if (n === 1) {
        assert(next(dir).startsWith('round 1: start the reviewers that have no score file (gemini)'), 'next with one reviewer missing');
        const partial = tallyRound(dir, 1);
        assert(!partial.valid && !partial.all_ten, 'a round with a missing review is not valid');
      }
      write(n, 'gemini', ten, []);
      if (n === 1) assert(next(dir) === 'round 1: run the tally', 'next before the tally');
      const t = run(n);
      assert(t.valid && !t.all_ten && t.total === 88 && t.under_ten.join() === '2', `round ${n} totals`);
      assert(t.stalled === (n === 3), `stalled must be true only in round 3 (round ${n}: ${t.stalled})`);
      if (n === 1) {
        assert(next(dir) === 'round 1: start the editor', 'next after the tally');
        writeFileSync(join(roundDir(dir, 1), 'changes.md'), 'x');
        mkdirSync(roundDir(dir, 2), { recursive: true });
        writeFileSync(join(roundDir(dir, 2), 'brief.md'), 'x');
        assert(next(dir) === 'round 2: start the reviewers', 'a round with only a brief has not started');
      }
    }
    assert(next(dir) === 'round 3: stalled, write the report', 'next on a stalled run');

    // Round 4: all 10.
    for (const m of MODELS) write(4, m, ten, []);
    const t4 = run(4);
    assert(t4.valid && t4.all_ten && !t4.stalled && t4.total === 90, 'all ten');
    assert(next(dir) === 'round 4: all 10, write the report', 'next after all ten');
    assert(history(dir).split('\n').length === 5, 'history has one line for each round');

    // Rule breaks.
    const check = (review, expect) => {
      const errors = validateReview(review, { model: 'opus', round: 5, metricNumbers: [1, 2, 3], commit: 'c5' });
      assert(errors.some((e) => e.includes(expect)), `expected an error with "${expect}", got ${JSON.stringify(errors)}`);
    };
    const base = { round: 5, model: 'opus', model_id: 'x', commit: 'c5', scores: ten, defects: [] };
    assert(validateReview(base, { model: 'opus', round: 5, metricNumbers: [1, 2, 3], commit: 'c5' }).length === 0, 'the base review is valid');
    check({ ...base, scores: { 1: 10, 2: 9, 3: 10 } }, 'no defect names it');
    check({ ...base, defects: [d('D1', [2])] }, 'is 10 but a defect names it');
    check({ ...base, scores: { 1: 9, 2: 9, 3: 9 }, defects: [d('D1', [1, 2, 3])] }, 'at most two');
    check({ ...base, scores: { 1: 10, 2: 10 } }, 'metric 3 has no score');
    check({ ...base, scores: { ...ten, 4: 10 } }, 'not a metric of the rubric');
    check({ ...base, scores: { 1: 10, 2: 9.5, 3: 10 } }, 'not an integer');
    check({ ...base, scores: { 1: 0, 2: 10, 3: 10 } }, 'not an integer from 1 to 10');
    check({ ...base, commit: 'other' }, 'frozen at c5');
    check({ ...base, model: 'fable' }, 'expected "opus"');
    check({ ...base, round: 4 }, 'expected 5');
    check({ ...base, model_id: '' }, '"model_id" is empty');
    check({ ...base, scores: { 1: 9, 2: 10, 3: 10 }, defects: [{ id: 'D1', metrics: [1], file: 'a' }] }, 'no "summary"');
    check({ ...base, scores: { 1: 9, 2: 10, 3: 10 }, defects: [d('D1', [7])] }, 'not in the rubric');

    check({ ...base, disputes: [{ id: 'gemini D4' }] }, 'needs an "id"');

    // Falling: the total goes down two rounds in a row. Disputes are listed by id.
    const fdir = mkdtempSync(join(tmpdir(), 'skill-panel-tally-'));
    try {
      writeFileSync(join(fdir, 'rubric.json'), JSON.stringify(rubric));
      const lows = [{ 1: 10, 2: 10, 3: 10 }, { 1: 10, 2: 9, 3: 10 }, { 1: 10, 2: 8, 3: 10 }, { 1: 10, 2: 8, 3: 10 }];
      const seen = [];
      lows.forEach((scores, i) => {
        const n = i + 1;
        const body = (model, s, defects, extra = {}) => ({ round: n, model, model_id: `${model}-x`, commit: `c${n}`, scores: s, defects, notes: 0, ...extra });
        mkdirSync(roundDir(fdir, n), { recursive: true });
        writeFileSync(join(roundDir(fdir, n), 'commit'), `c${n}\n`);
        writeFileSync(join(roundDir(fdir, n), 'opus.json'), JSON.stringify(body('opus', scores, scores[2] < 10 ? [d('D1', [2])] : [], { disputes: [{ id: 'gemini D4', accepted: true }] })));
        writeFileSync(join(roundDir(fdir, n), 'fable.json'), JSON.stringify(body('fable', { 1: 9, 2: 10, 3: 10 }, [d('D1', [1])], { disputes: [{ id: 'gemini D4', accepted: false }] })));
        writeFileSync(join(roundDir(fdir, n), 'gemini.json'), JSON.stringify(body('gemini', ten, [])));
        const t = tallyRound(fdir, n);
        writeFileSync(join(roundDir(fdir, n), 'tally.json'), JSON.stringify(t));
        seen.push(t);
        if (n === 3) assert(next(fdir).startsWith('round 3: start the editor (falling'), 'next names a falling round');
      });
      assert(seen.map((t) => t.falling).join() === 'false,false,true,false', `falling must be true only in round 3 (${seen.map((t) => t.falling).join()})`);
      const hist = history(fdir).split('\n');
      assert(hist[1].endsWith('best') && hist.filter((l) => l.endsWith('best')).length === 1, `the history marks only round 1 as best (${hist.join(' | ')})`);
      assert(disputeId(' Gemini d4 (second part)') === 'gemini D4' && disputeId('note 3') === 'note 3', 'a dispute id has one form');
      const text = formatRound(seen[2], rubric);
      assert(text.includes('falling: true'), 'the table prints falling');
      assert(text.includes('dispute: gemini D4: opus accepted · fable not accepted · gemini no answer'), 'the table prints who accepted a dispute');
    } finally {
      rmSync(fdir, { recursive: true, force: true });
    }

    // Two reviewers that are the same model.
    for (const m of MODELS) write(5, m, ten, [], { model_id: m === 'gemini' ? 'Opus-X' : `${m}-x` });
    const t5 = tallyRound(dir, 5);
    assert(!t5.valid && !t5.all_ten && t5.invalid.some((i) => i.model === 'panel'), 'the same model two times is not valid');

    // A broken score file.
    for (const m of MODELS) write(6, m, ten, []);
    writeFileSync(join(roundDir(dir, 6), 'fable.json'), '{ not json');
    const t6 = tallyRound(dir, 6);
    assert(!t6.valid && t6.invalid[0].model === 'fable', 'broken JSON is reported for that model');
    assert(formatRound(t6, rubric).includes('invalid: fable:'), 'the table prints the invalid line');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log('selftest ok');
}

function main(argv) {
  if (argv[0] === '--selftest') return selftest();
  const [runDir, arg] = argv;
  if (!runDir || !arg) fail('usage: tally.mjs <RUN_DIR> <N> | <RUN_DIR> --history | <RUN_DIR> --next | --selftest');
  try {
    if (arg === '--history') return console.log(history(runDir));
    if (arg === '--next') return console.log(next(runDir));
    if (!/^[1-9]\d*$/.test(arg)) fail(`"${arg}" is not a round number (1 or more); round 0 has no scores`);
    const n = Number(arg);
    if (!existsSync(roundDir(runDir, n))) fail(`no round${n} folder in ${runDir}`);
    const rubric = loadRubric(runDir);
    const t = tallyRound(runDir, n, rubric);
    writeFileSync(join(roundDir(runDir, n), 'tally.json'), `${JSON.stringify(t, null, 2)}\n`);
    console.log(formatRound(t, rubric));
  } catch (e) {
    fail(e.message);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));
