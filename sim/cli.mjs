#!/usr/bin/env node
// User-facing entry point of the simulator (run in sim/, OPENSSL_CONF=/dev/null node cli.mjs ...).
//
//   --battle <battleID> [--seeds 200] [--log]     a captured report: simulated distribution next to the real totals
//   --battle <battleID> --replay [--top 20]       event-by-event replay of that report, largest deviations listed
//   --summary [--seeds 200]                       match rates of the whole corpus against the criteria
//   --a "<side>" [--af 阵型] --b "<side>" [--bf 阵型] [--seeds 200] [--seed 1] [--log]     two lineups by name
//     side:  名字[@盾|弓|枪|骑][+武力|智力|统率|先攻][*红度]:战法1,战法2; ...   (innate skill is automatic)
// Only the first three need the captured reports; lineups by name run on fitted.json and the game database.
import { loadAll, loadDatabase, fmtEvent } from './load.mjs';
import { loadModel, loadEngineModel } from './model.mjs';
import { simulate, lineupFromBattle, engineData } from './lineup.mjs';
import { replayBattle, chainedReplay } from './replay.mjs';
import { buildLineup, simulateMany, sampleBattle, TROOP_NAME } from './engine/lineup.mjs';
import { FORMATIONS } from './engine/engine.mjs';

const argv = process.argv.slice(2);
const arg = (n, d = null) => { const i = argv.indexOf(n); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d; };
const has = (n) => argv.includes(n);
const STAT = { 武力: 'wl', 智力: 'zl', 统率: 'ts', 先攻: 'xg' };
const pct = (x) => (x == null ? '-' : `${(x * 100).toFixed(1)}%`);
const pad = (s, n) => { const w = [...String(s)].reduce((a, ch) => a + (ch.charCodeAt(0) > 255 ? 2 : 1), 0); return String(s) + ' '.repeat(Math.max(0, n - w)); };
const fail = (msg) => { console.error(`error: ${msg}`); process.exit(1); };

/** "名字@兵种+属性*红度:战法,战法; ..." -> side spec for buildLineup. */
function parseSide(text, formation) {
  const heroes = text.split(/[;；]/).map((x) => x.trim()).filter(Boolean).map((p) => {
    const [head, skills = ''] = p.split(/[:：]/);
    const m = head.trim().match(/^([^@+*]+)(?:@([盾弓枪骑]))?(?:\+(武力|智力|统率|先攻))?(?:\*(\d))?$/);
    if (!m) fail(`cannot read hero spec "${head}"`);
    return { name: m[1].trim(), troop: m[2], alloc: m[3] ? STAT[m[3]] : undefined, red: m[4] ? Number(m[4]) : 0, skills: skills.split(/[,，、]/).map((x) => x.trim()).filter(Boolean) };
  });
  return { formation, heroes };
}

function printLineup(lineup) {
  lineup.sides.forEach((s, i) => {
    console.log(`${i === 0 ? 'A (attacker)' : 'B (defender)'}  ${FORMATIONS[s.formationId]?.name ?? s.formationId}`);
    for (const h of s.heroes) console.log(`   ${pad(h.dbName ?? h.name, 10)} ${TROOP_NAME[h.troopType] ?? h.troopType}  troops ${String(h.troops).padStart(5)}  武${h.stats[0].toFixed(0)} 智${h.stats[1].toFixed(0)} 统${h.stats[2].toFixed(0)} 先${h.stats[3].toFixed(0)}${h.red ? `  红${h.red}` : ''}  ${h.skills.map((k) => `${k.name}${k.red ? `(红${k.red})` : ''}`).join(' / ')}`);
  });
}

function printResult(res, real = null) {
  const c = res.calibrated;
  console.log(`\nresult over ${res.n} seeds:  A wins ${pct(res.p.attacker)}   draw ${pct(res.p.draw)}   B wins ${pct(res.p.defensive)}   | average rounds ${res.rounds.toFixed(2)}`);
  console.log(`calibrated (shrunk toward the train base rates):  A wins ${pct(c.attacker)}   draw ${pct(c.draw)}   B wins ${pct(c.defensive)}`);
  if (real) console.log(`real battle: ${real.result === 'attacker' ? 'A won' : real.result === 'defensive' ? 'B won' : 'draw'} in ${real.rounds} rounds`);
  const on = res.bonds.filter((b) => b.modelled), off = res.bonds.filter((b) => !b.modelled);
  const bf = (b) => `${b.side === 0 ? 'A' : 'B'} ${b.name}(${b.members.join(',')})`;
  if (on.length) console.log(`bonds applied: ${on.map(bf).join('  ')}`);
  if (off.length) console.log(`bonds active in the game but NOT modelled (triggered effects): ${off.map(bf).join('  ')}`);
  console.log(`\n${pad('hero', 14)}${'sim damage'.padStart(11)}${'(p10-p90)'.padStart(15)}${real ? 'real'.padStart(8) : ''}${'sim heal'.padStart(10)}${real ? 'real'.padStart(8) : ''}${'sim troops'.padStart(12)}${real ? 'real'.padStart(8) : ''}${'dies'.padStart(8)}`);
  for (const h of res.heroes) {
    const r = real?.heroes.get(h.key);
    console.log(`${pad(`${h.side === 0 ? 'A' : 'B'} ${h.name}`, 14)}${String(Math.round(h.damage.mean)).padStart(11)}${`${Math.round(h.damage.p10)}-${Math.round(h.damage.p90)}`.padStart(15)}${real ? String(r?.damage ?? '-').padStart(8) : ''}${String(Math.round(h.healing)).padStart(10)}${real ? String(r?.healing ?? '-').padStart(8) : ''}${String(Math.round(h.troops.mean)).padStart(12)}${real ? String(r?.troops ?? '-').padStart(8) : ''}${pct(h.dead).padStart(8)}`);
  }
  if (real) console.log(`side damage  A: real ${real.side[0]}, simulated 5%-95% ${Math.round(res.sideDamage[0].p5)}-${Math.round(res.sideDamage[0].p95)}   B: real ${real.side[1]}, simulated ${Math.round(res.sideDamage[1].p5)}-${Math.round(res.sideDamage[1].p95)}`);
  if (res.notes.none.length) console.log(`\nNO ENGINE DEFINITION (these skills do nothing in the simulation): ${res.notes.none.join(', ')}`);
  if (res.notes.generic.length) console.log(`definition parsed from the description only (damage / heal / state clauses): ${res.notes.generic.join(', ')}`);
}

const outcome = (winner) => (winner === 'attacker' ? 'A wins' : winner === 'defensive' ? 'B wins' : 'draw');

/** One sample battle of a report lineup in the report's event vocabulary (compare with `load.mjs --dump`). */
function printLog(lineup, model, seed) {
  const r = simulate(lineup, { seed, constants: model.C, model, log: true });
  const b = { sides: lineup.sides.map((s) => ({ teamId: s.teamId })) };
  console.log(`\n--- sample battle (seed ${seed}): ${outcome(r.winner)} after ${r.rounds} rounds ---`);
  for (const e of r.log) console.log(fmtEvent(e, b));
}

/** One sample battle of a lineup typed by name, as readable lines. */
function printSample(lineup, model, seed) {
  const r = sampleBattle(lineup, { seed, constants: model.C, model, data: engineData(model) });
  console.log(`\n--- sample battle (seed ${seed}): ${outcome(r.winner)} after ${r.rounds} rounds ---`);
  for (const { round, lines } of r.log) {
    console.log(round ? `round ${round}` : 'setup');
    for (const line of lines) console.log(`  ${line.text}`);
  }
}

/** Event-by-event replay of one report: dice from the report, amounts from the model; lists the largest deviations. */
function printReplay(b, model, top) {
  const { recs } = replayBattle(b, model);
  const ev = recs.filter((r) => r.check === 'damage' || r.check === 'heal');
  const rel = (r) => Math.abs(r.pred - r.actual) / Math.max(1, Math.abs(r.actual));
  const line = (name, xs) => { const p = xs.filter((r) => r.pred != null); const ok = p.filter((r) => rel(r) <= 0.05).length; return `${name}: ${xs.length} events, ${pct(ok / Math.max(1, xs.length))} within ±5%, ${xs.length - p.length} not predicted`; };
  console.log(`\nreplay (dice from the report, amounts from the model)\n  ${line('damage', ev.filter((r) => r.check === 'damage'))}\n  ${line('heal', ev.filter((r) => r.check === 'heal'))}`);
  const ch = chainedReplay(b, model);
  console.log(`\n${pad('troops at the end', 18)}${'replayed'.padStart(10)}${'real'.padStart(8)}${'diff'.padStart(8)}`);
  for (const h of ch.heroes) console.log(`${pad(`${h.side === 0 ? 'A' : 'B'} ${h.name}`, 18)}${String(h.pred).padStart(10)}${String(h.actual).padStart(8)}${String(h.pred - h.actual).padStart(8)}`);
  const worst = ev.map((r) => ({ ...r, err: r.pred == null ? Infinity : rel(r) })).sort((x, y) => y.err - x.err || Math.abs((y.pred ?? 0) - y.actual) - Math.abs((x.pred ?? 0) - x.actual)).slice(0, top);
  console.log(`\nlargest deviations (event index as in \`node load.mjs --dump ${b.id}\`)`);
  console.log(`${'event'.padStart(6)} ${'rd'.padStart(2)}  ${pad('kind', 7)}${pad('source', 22)}${pad('by -> on', 26)}${'model'.padStart(7)}${'real'.padStart(7)}${'err'.padStart(8)}  flags`);
  for (const r of worst) console.log(`${String(r.i).padStart(6)} ${String(r.round).padStart(2)}  ${pad(r.check, 7)}${pad(r.cat, 22)}${pad(`${r.attacker} -> ${r.victim}`, 26)}${(r.pred == null ? '-' : String(Math.round(r.pred))).padStart(7)}${String(r.actual).padStart(7)}${(r.pred == null ? 'none' : pct(r.err)).padStart(8)}  ${[...r.flags, r.capped ? 'capped' : ''].filter(Boolean).join(',')}`);
}

async function printSummary(model, battles, seeds) {
  const { criteria } = await import('./compare.mjs');
  const { rows, counts } = await criteria(model, battles, seeds);
  const cols = Object.keys(counts);
  console.log(`match rates of ${battles.length} reports (${cols.map((c) => `${c} ${counts[c]}`).join(', ')}); forward simulation with ${seeds} seeds per report`);
  console.log(`${pad('criterion', 52)}${pad('target', 9)}${cols.map((c) => c.padStart(10)).join('')}`);
  for (const r of rows) console.log(`${pad(r.name, 52)}${pad(r.target, 9)}${cols.map((c) => `${r.fmt(r.values[c])}${r.values[c] == null ? ' ' : r.pass(r.values[c]) ? '*' : ' '}`.padStart(10)).join('')}`);
  console.log('* = meets the target. The constants are fitted on train; the other columns are held out.');
}

async function main() {
  const seeds = Number(arg('--seeds', 200)), seed = Number(arg('--seed', 1));
  if (has('--summary')) return printSummary(loadModel(), loadAll().battles, seeds);
  if (has('--battle')) {
    const model = loadModel();
    const b = loadAll().battles.find((x) => x.id === arg('--battle'));
    if (!b) fail(`unknown battle id "${arg('--battle')}"`);
    const lineup = lineupFromBattle(b, model);
    console.log(`battle ${b.id} (${b.folder})${b.split === 'train' ? '' : `  [${b.split} battle]`}`);
    printLineup(lineup);
    if (has('--replay')) return printReplay(b, model, Number(arg('--top', 20)));
    const tot = (s, h) => b.heroTotals.find((x) => x.teamHeroKey === `${s.teamId}_${h.heroId}`);
    const real = { result: b.result, rounds: b.endRound, heroes: new Map(), side: b.sides.map((s) => s.heroes.reduce((a, h) => a + (tot(s, h)?.totalDamage ?? 0), 0)) };
    for (const s of b.sides) for (const h of s.heroes) real.heroes.set(`${s.teamId}_${h.heroId}`, { damage: tot(s, h)?.totalDamage ?? 0, healing: tot(s, h)?.totalHealing ?? 0, troops: h.endTroops });
    console.log(`same lineup as arguments (stats then come from the database, not from the report):\n   ${lineup.sides.map((s, i) => `--${i === 0 ? 'a' : 'b'} "${s.heroes.map((h) => `${h.dbName ?? h.name}@${TROOP_NAME[h.troopType] ?? '盾'}${h.red ? `*${h.red}` : ''}:${h.skills.slice(1).map((k) => k.name).join(',')}`).join('; ')}" --${i === 0 ? 'af' : 'bf'} ${FORMATIONS[s.formationId]?.name}`).join(' ')}`);
    printResult(simulateMany(lineup, { seeds, seed, model, data: engineData(model), constants: model.C }), real);
    if (has('--log')) printLog(lineup, model, seed);
    return;
  }
  const a = arg('--a'), bb = arg('--b');
  if (!a || !bb) {
    console.log('usage:\n  node cli.mjs --battle <battleID> [--seeds 200] [--log]\n  node cli.mjs --battle <battleID> --replay [--top 20]\n  node cli.mjs --summary [--seeds 200]\n  node cli.mjs --a "名字:战法,战法; ..." [--af 阵型] --b "..." [--bf 阵型] [--seeds 200] [--seed 1] [--log]\n  hero spec: 名字[@盾|弓|枪|骑][+武力|智力|统率|先攻][*红度]:战法1,战法2   (innate skill is added automatically)');
    process.exit(a || bb ? 1 : 0);
  }
  const model = loadEngineModel();
  const data = engineData(model);
  let lineup;
  try {
    lineup = buildLineup({ sides: [parseSide(a, arg('--af', '一字阵')), parseSide(bb, arg('--bf', '一字阵'))] }, loadDatabase(), { skillId: data.skillId });
  } catch (err) { fail(err.message); }
  printLineup(lineup);
  printResult(simulateMany(lineup, { seeds, seed, model, data, constants: model.C }));
  if (has('--log')) printSample(lineup, model, seed);
}

try {
  await main();
} catch (err) {
  fail(err.message);
}
