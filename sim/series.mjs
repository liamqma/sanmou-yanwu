import { parseArgs } from 'node:util';
import { loadEngineModel } from './model.mjs';
import { engineData, lineupFromBattle } from './lineup.mjs';
import { buildLineup, simulateSeries } from './engine/lineup.mjs';
import { loadDatabase } from './load.mjs';
import { cohorts, isDate } from './cohorts.mjs';
import { mulberry32 } from './engine/engine.mjs';
import { ActionBonuses } from './bonuses.mjs';

const { values } = parseArgs({ options: {
  batch: { type: 'string', multiple: true }, through: { type: 'string' }, season: { type: 'string' },
  reserved: { type: 'boolean' }, 'stats-through': { type: 'string' },
  'test-from': { type: 'string' }, seeds: { type: 'string', default: '1000' },
  input: { type: 'string', default: 'opening' }, offset: { type: 'string', default: '0' },
} });
const model = loadEngineModel();
const data = engineData(model);
const through = values.through ?? model.fitted?.trainedThrough;
const testFrom = values['test-from'], statsThrough = values['stats-through'] ?? through;
const seeds = Number(values.seeds), offset = Number(values.offset);
if ((values.season != null && !/^[1-9]\d*$/.test(values.season)) || !isDate(through) || !values.batch?.length || !isDate(statsThrough) || statsThrough > through
  || (testFrom != null && (values.reserved || !isDate(testFrom) || testFrom <= through))
  || !Number.isSafeInteger(seeds) || seeds <= 0 || !Number.isSafeInteger(offset) || !Number.isSafeInteger(seeds * 7919 + Math.abs(offset) + 9999)
  || !['opening', 'reconstructed', 'defaults'].includes(values.input)) {
  throw new Error('Usage: node series.mjs --batch FOLDER [--batch FOLDER] [--season N] [--through YYYY-MM-DD] [--test-from YYYY-MM-DD | --reserved] [--stats-through YYYY-MM-DD] [--seeds N] [--offset N] [--input opening|reconstructed|defaults]');
}
if (model.fitted?.trainedThrough && model.fitted.trainedThrough !== through) throw new Error('Training date differs from the fitted model');
const { counts, sets } = cohorts(model, { ...values, through, testFrom, statsThrough });
const sum = (v) => v.reduce((x, y) => x + y, 0);
const mean = (v) => sum(v) / v.length;
const metrics = ['damage', 'healing', 'troops'];
const majority = ([a, b, c]) => a * b + a * c + b * c - 2 * a * b * c;

function clusterInterval(rows, numerator, denominator = () => 1) {
  const sums = new Map();
  for (const r of rows) {
    if (!sums.has(r.group)) sums.set(r.group, [0, 0]);
    const pair = sums.get(r.group);
    pair[0] += numerator(r);
    pair[1] += denominator(r);
  }
  const groups = [...sums.values()];
  if (groups.length < 2) return null;
  const random = mulberry32(1), ratios = [];
  for (let i = 0; i < 2000; i++) {
    let a = 0, b = 0;
    for (let j = 0; j < groups.length; j++) {
      const [x, y] = groups[Math.floor(random() * groups.length)];
      a += x;
      b += y;
    }
    if (!b) return null;
    ratios.push(a / b);
  }
  ratios.sort((a, b) => a - b);
  return [ratios[49], ratios[1949]];
}

function score(rows) {
  const correct = ({ p, actual }) => p === 0.5 ? 0.5 : Number((p > 0.5) === !!actual);
  const bins = [0, 1, 2, 3, 4].map((i) => {
    const group = rows.filter(({ p }) => Math.min(4, Math.floor(p * 5)) === i);
    if (!group.length) return { n: 0 };
    const actual = sum(group.map((r) => r.actual));
    return {
      n: group.length, groups: new Set(group.map((r) => r.group)).size,
      predicted: mean(group.map((r) => r.p)), actual: actual / group.length,
      actualCluster95: clusterInterval(group, (r) => r.actual),
    };
  });
  return {
    n: rows.length, wins: sum(rows.map((r) => r.actual)), expected: sum(rows.map((r) => r.p)),
    correct: sum(rows.map(correct)), accuracyCluster95: clusterInterval(rows, correct),
    brier: mean(rows.map((r) => (r.p - r.actual) ** 2)),
    brierCluster95: clusterInterval(rows, (r) => (r.p - r.actual) ** 2),
    ece: sum(bins.filter((b) => b.n).map((b) => b.n * Math.abs(b.predicted - b.actual))) / rows.length,
    bins,
  };
}

function distribution(values, actual, group) {
  values.sort((x, y) => x - y);
  const lower = values[Math.floor(0.05 * (values.length - 1))], upper = values[Math.floor(0.95 * (values.length - 1))];
  return { group, actual, predicted: mean(values), inside: Number(actual >= lower && actual <= upper), width: upper - lower };
}

function summarize(rows) {
  const actual = sum(rows.map((x) => x.actual)), predicted = sum(rows.map((x) => x.predicted));
  return {
    n: rows.length, actual, predicted, bias: actual ? predicted / actual - 1 : null,
    biasCluster95: clusterInterval(rows, (x) => x.predicted - x.actual, (x) => x.actual),
    mae: mean(rows.map((x) => Math.abs(x.predicted - x.actual))),
    coverage: mean(rows.map((x) => x.inside)), width: mean(rows.map((x) => x.width)),
  };
}

function opening(b) {
  if (values.input === 'defaults') {
    const sides = b.sides.map((s) => ({
      formation: s.formationId, heroes: s.heroes.map((h) => ({
        name: h.dbName, red: h.red, grade: h.grade, skills: h.skills.slice(1).map((k) => k.name), skillRed: h.skills.map((k) => k.red),
      })),
    }));
    return buildLineup({ sides, season: b.season }, loadDatabase(), { skillId: data.skillId });
  }
  return lineupFromBattle({ ...b, events: values.input === 'opening' ? b.setup : b.events, statistics: null }, model);
}

function forecast(entry, stats, group) {
  const { side, b } = entry;
  const lineup = opening(b), win = b.sides[side].role;
  let wins = 0, draws = 0, capped = 0;
  const samples = { first: [], final: [] };
  const states = () => [new ActionBonuses(), new ActionBonuses()];
  const bonuses = { first: states(), final: states() };
  for (let k = 1; k <= seeds; k++) {
    const seed = k * 7919 + Number(b.id.slice(-6, -2)) + offset;
    if (!Number.isSafeInteger(seed)) throw new Error('Expected numeric report identifiers');
    const totals = [0, 1].map(() => ({ damage: 0, healing: 0, troops: 0 }));
    let rounds = 0;
    const onAction = (actorSide, prop) => {
      const i = Number(actorSide !== side);
      if (!rounds) bonuses.first[i].record(prop);
      bonuses.final[i].record(prop);
    };
    const run = simulateSeries(lineup, { model, data, seed, onAction, onSegment(segment, index) {
      rounds += segment.rounds;
      for (const t of totals) t.troops = 0;
      for (const h of segment.heroes) {
        const row = totals[Number(h.side !== side)];
        for (const m of metrics) row[m] += h[m];
      }
      if (index === 0) samples.first.push({ totals: totals.map((row) => ({ ...row })), rounds });
    } });
    samples.final.push({ totals, rounds });
    draws += Number(run.first.winner === 'draw');
    capped += Number(run.draws >= 5);
    wins += run.winner === 'draw' ? 0.5 : Number(run.winner === win);
  }
  for (const stage of ['first', 'final']) {
    const s = samples[stage], target = stats[stage];
    target.rounds.push(distribution(s.map((x) => x.rounds), stage === 'first' ? b.endRound : entry.turns, group));
    for (const m of metrics) for (const i of [0, 1]) {
      target[m].push(distribution(s.map((x) => x.totals[i][m]), entry[stage][i][m], group));
    }
    for (const i of [0, 1]) {
      const actual = entry.bonuses[stage][i], predicted = bonuses[stage][i].mean();
      if (actual && predicted) target.bonuses.push({ group, actual, predicted });
    }
  }
  return { group, actual: entry.won, p: wins / seeds, segments: entry.segments, draws: draws / seeds, capped };
}

function summarizeBonuses(rows) {
  if (!rows.length) return null;
  const summarizeKind = (kind) => Object.fromEntries(['all', 'physical', 'magic'].map((type, i) => {
    const error = (row) => 100 * (row.predicted[kind][i] - row.actual[kind][i]);
    return [type, {
      actualPct: 100 * mean(rows.map((row) => row.actual[kind][i])),
      predictedPct: 100 * mean(rows.map((row) => row.predicted[kind][i])),
      maePoints: mean(rows.map((row) => Math.abs(error(row)))),
      biasPointsCluster95: clusterInterval(rows, error),
    }];
  }));
  return { sides: rows.length, dealt: summarizeKind('dealt'), reduction: summarizeKind('reduction') };
}

function evaluate(groups) {
  const empty = () => ({ damage: [], healing: [], troops: [], rounds: [], bonuses: [] });
  const stats = { first: empty(), final: empty() };
  const games = groups.flatMap((same, group) => same.map((g) => g.teams.map((team) => forecast(team, stats, group))));
  const teams = games.flat();
  const totals = ({ bonuses, ...s }) => ({
    ...Object.fromEntries(Object.entries(s).map(([k, v]) => [k, summarize(v)])),
    bonuses: summarizeBonuses(bonuses),
  });
  return {
    groups: groups.length, segments: sum(teams.map((t) => t.segments)), capped: sum(teams.map((t) => t.capped)),
    games: score(games.map((rows) => ({ group: rows[0].group, actual: majority(rows.map((r) => r.actual)), p: majority(rows.map((r) => r.p)) }))),
    teams: score(teams), firstDraws: { actual: teams.filter((t) => t.segments > 1).length, expected: sum(teams.map((t) => t.draws)) },
    first: totals(stats.first), final: totals(stats.final),
  };
}

const results = Object.fromEntries([...sets].map(([key, groups]) => [key, evaluate(groups)]));
console.log(JSON.stringify({ through, statsThrough, seeds, offset, input: values.input, counts, results }, null, 2));
if (!sets.size) process.exitCode = 1;
