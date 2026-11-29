#!/usr/bin/env node
// User-facing entry point of the simulator.
//
//   Two lineups by name (three heroes each, innate skill is automatic, two carried skills per hero):
//     OPENSSL_CONF=/dev/null node cli.mjs \
//       --a "曹仁:同舟共济,步步为营; 孙坚:十面埋伏,如有神助; 于吉:上智为间,出其不意" --af 箕形阵 \
//       --b "姜维:胜敌益强,文武双全; 周泰:蹈锋饮血,挫锐折锋; 蒋钦2:疾行侧击,文治武功" --bf 雁形阵 \
//       [--seeds 200] [--seed 1] [--log] [--alloc 50]
//     hero spec:  名字[@盾|弓|枪|骑][+武力|智力|统率|先攻]:战法1,战法2
//       名字   database name; heroes with two versions are told apart by the suffix ("孙坚" = 武烈破虏, "孙坚2" =
//              诛凶殄逆). The --battle view prints these same names, so a real lineup can be copied and varied.
//       @兵种  troop type (default: the hero's type in the database)
//       +属性  where the allocated points go (default: the hero's highest stat; --alloc points, default 50)
//     --af / --bf formation (default 一字阵)
//
//   A captured battle, simulated distribution next to the real per-hero totals:
//     OPENSSL_CONF=/dev/null node cli.mjs --battle <battleID> [--seeds 200] [--log]
//
// Output: win / draw / loss probabilities, average rounds, per-hero average damage, healing and troops left,
// skills that have no engine definition (they do nothing in the simulation), and with --log one sample battle
// in the report's event vocabulary.
import { loadAll, loadStatic, fmtEvent } from './load.mjs';
import { loadModel } from './model.mjs';
import { simulate, lineupFromBattle } from './engine.mjs';
import { HAND, skillDef } from './skills.mjs';
import { calibrate } from './forward.mjs';
import { replayBattle, chainedReplay } from './replay.mjs';

const argv = process.argv.slice(2);
const arg = (n, d = null) => { const i = argv.indexOf(n); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d; };
const has = (n) => argv.includes(n);
const TROOP = { 盾: 1, 弓: 2, 枪: 3, 骑: 4 };
const TROOP_NAME = { 1: '盾', 2: '弓', 3: '枪', 4: '骑' };
const STAT = { 武力: 0, 智力: 1, 统率: 2, 先攻: 3 };
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const quant = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) * p)] : 0; };
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const pad = (s, n) => { const w = [...String(s)].reduce((a, ch) => a + (ch.charCodeAt(0) > 255 ? 2 : 1), 0); return String(s) + ' '.repeat(Math.max(0, n - w)); };

function fail(msg) { console.error(`error: ${msg}`); process.exit(1); }

/** "名字@兵种+属性:战法,战法; ..." -> side for the engine. */
function parseSide(spec, formationName, idx, alloc) {
  const st = loadStatic();
  const idOf = (name, table) => { const hit = Object.entries(table).find(([, v]) => v.name === name); return hit ? Number(hit[0]) : null; };
  const fid = idOf(formationName, st.catalog.formations);
  if (fid == null) fail(`unknown formation "${formationName}" (known: ${Object.values(st.catalog.formations).map((f) => f.name).join(' ')})`);
  const positions = st.catalog.formations[fid].positions;
  const parts = spec.split(/[;；]/).map((x) => x.trim()).filter(Boolean);
  if (parts.length < 1 || parts.length > 3) fail(`a side needs 1 to 3 heroes, got ${parts.length}: "${spec}"`);
  const heroes = parts.map((p, j) => {
    const [head, skillsPart = ''] = p.split(/[:：]/);
    const m = head.trim().match(/^([^@+]+)(?:@([盾弓枪骑]))?(?:\+(武力|智力|统率|先攻))?$/);
    if (!m) fail(`cannot read hero spec "${head}"`);
    const typed = m[1].trim();
    const db = st.dbHeroFor(typed);
    if (!db) fail(`unknown hero "${typed}"`);
    if (!db.stats) fail(`hero "${typed}" has no stats in the database`);
    const name = db.dbName;
    const stats = [db.stats.wl, db.stats.zl, db.stats.ts, db.stats.xg];
    const k = m[3] ? STAT[m[3]] : stats.indexOf(Math.max(...stats));
    stats[k] += alloc;
    const carried = skillsPart.split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
    if (carried.length > 2) fail(`"${name}" carries ${carried.length} skills; the limit is two`);
    const skills = [db.skill, ...carried].map((n) => {
      const info = st.db.skills[n];
      if (!info) fail(`unknown skill "${n}"`);
      // the id the reports use for this name (the fitted tables are keyed by it), else the first catalogue id
      return { id: st.skillIdByName(n) ?? 0, name: n, type: info.type, prob: info.prob, desc: info.desc };
    });
    const ident = st.heroIdByDbName(name);
    return { heroId: ident.heroId ?? 900000 + idx * 10 + j, name: ident.name ?? name, dbName: name, slot: j + 1, position: positions[j], troopType: m[2] ? TROOP[m[2]] : TROOP[db.troop] ?? 1, camp: db.camp, troops: 10000, stats, skills };
  });
  return { teamId: idx + 1, role: idx === 0 ? 'attacker' : 'defensive', formationId: fid, formationName, heroes };
}

function skillNotes(lineup) {
  const none = [], generic = [];
  for (const s of lineup.sides) for (const h of s.heroes) for (const k of h.skills) {
    const d = skillDef(k);
    if (HAND[k.name]) continue;
    (d.noop ? none : generic).push(`${k.name}(${h.name})`);
  }
  return { none, generic };
}

function run(lineup, model, seeds, seed0) {
  const runs = [];
  for (let s = 0; s < seeds; s++) runs.push(simulate(lineup, { seed: seed0 + s * 7919, constants: model.C, model }));
  const p = { attacker: 0, defensive: 0, draw: 0 };
  for (const r of runs) p[r.winner] += 1 / runs.length;
  const dbNames = new Map(lineup.sides.flatMap((s) => s.heroes.map((h) => [`${s.teamId}_${h.heroId}`, h.dbName ?? h.name])));
  const heroes = runs[0].heroes.map((h, i) => ({
    key: h.key, name: dbNames.get(h.key) ?? h.name, side: h.side,
    damage: runs.map((r) => r.heroes[i].damage), healing: runs.map((r) => r.heroes[i].healing), troops: runs.map((r) => r.heroes[i].troops),
    dead: mean(runs.map((r) => (r.heroes[i].troops <= 0 ? 1 : 0))),
  }));
  return { p, rounds: mean(runs.map((r) => r.rounds)), heroes, n: runs.length, bonds: runs[0].bonds ?? [] };
}

function printLineup(lineup, fmName) {
  const st = loadStatic();
  lineup.sides.forEach((s, i) => {
    console.log(`${i === 0 ? 'A (attacker)' : 'B (defender)'}  ${fmName(s)}`);
    for (const h of s.heroes) console.log(`   ${pad(h.dbName ?? h.name, 10)} ${TROOP_NAME[h.troopType] ?? h.troopType}  troops ${String(h.troops).padStart(5)}  武${h.stats[0].toFixed(0)} 智${h.stats[1].toFixed(0)} 统${h.stats[2].toFixed(0)} 先${h.stats[3].toFixed(0)}  ${h.skills.map((k) => k.name ?? st.skillName(k.id)).join(' / ')}`);
  });
}

/** The lineup as --a / --b arguments (innate skill left out: it is added automatically). */
function specLine(lineup, fmName) {
  return lineup.sides.map((s, i) => `--${i === 0 ? 'a' : 'b'} "${s.heroes.map((h) => `${h.dbName ?? h.name}@${TROOP_NAME[h.troopType] ?? '盾'}:${h.skills.slice(1).map((k) => k.name).join(',')}`).join('; ')}" --${i === 0 ? 'af' : 'bf'} ${fmName(s)}`).join(' ');
}

function printBonds(res) {
  if (!res.bonds.length) return;
  const f = (b) => `${b.side === 0 ? 'A' : 'B'} ${b.name}(${b.members.join(',')})`;
  const on = res.bonds.filter((b) => b.modelled), off = res.bonds.filter((b) => !b.modelled);
  if (on.length) console.log(`bonds applied: ${on.map(f).join('  ')}`);
  if (off.length) console.log(`bonds active in the game but NOT modelled (triggered effects): ${off.map(f).join('  ')}`);
}

function printResult(res, real = null, calibration = null) {
  const cal = calibrate(res.p, calibration);
  console.log(`\nresult over ${res.n} seeds:  A wins ${pct(res.p.attacker)}   draw ${pct(res.p.draw)}   B wins ${pct(res.p.defensive)}   | average rounds ${res.rounds.toFixed(2)}`);
  if (calibration) console.log(`calibrated (shrunk ${pct(calibration.lambda)} toward the train base rates):  A wins ${pct(cal.attacker)}   draw ${pct(cal.draw)}   B wins ${pct(cal.defensive)}`);
  if (real) console.log(`real battle: ${real.result === 'attacker' ? 'A won' : real.result === 'defensive' ? 'B won' : 'draw'} in ${real.rounds} rounds`);
  console.log(`\n${pad('hero', 14)}${'sim damage'.padStart(11)}${'(p10-p90)'.padStart(15)}${real ? 'real'.padStart(8) : ''}${'sim heal'.padStart(10)}${real ? 'real'.padStart(8) : ''}${'sim troops'.padStart(12)}${real ? 'real'.padStart(8) : ''}${'dies'.padStart(8)}`);
  for (const h of res.heroes) {
    const r = real?.heroes.get(h.key);
    console.log(`${pad(`${h.side === 0 ? 'A' : 'B'} ${h.name}`, 14)}${String(Math.round(mean(h.damage))).padStart(11)}${`${Math.round(quant(h.damage, 0.1))}-${Math.round(quant(h.damage, 0.9))}`.padStart(15)}${real ? String(r?.damage ?? '-').padStart(8) : ''}${String(Math.round(mean(h.healing))).padStart(10)}${real ? String(r?.healing ?? '-').padStart(8) : ''}${String(Math.round(mean(h.troops))).padStart(12)}${real ? String(r?.troops ?? '-').padStart(8) : ''}${pct(h.dead).padStart(8)}`);
  }
}

function printNotes(lineup) {
  const { none, generic } = skillNotes(lineup);
  if (none.length) console.log(`\nNO ENGINE DEFINITION (these skills do nothing in the simulation): ${[...new Set(none)].join(', ')}`);
  if (generic.length) console.log(`generic definition parsed from the description (damage / heal / state clauses only): ${[...new Set(generic)].join(', ')}`);
  if (!none.length && !generic.length) console.log('\nall skills in these lineups have a hand-written engine definition');
}

function printLog(lineup, model, seed) {
  const r = simulate(lineup, { seed, constants: model.C, model, log: true });
  const b = { sides: lineup.sides.map((s) => ({ teamId: s.teamId })) };
  console.log(`\n--- sample battle (seed ${seed}): ${r.winner === 'attacker' ? 'A wins' : r.winner === 'defensive' ? 'B wins' : 'draw'} after ${r.rounds} rounds (event log uses the report's hero names) ---`);
  for (const e of r.log) console.log(fmtEvent(e, b));
}

/** Event-by-event replay of one report: dice from the report, amounts from the model; lists the largest deviations. */
function printReplay(b, model, top) {
  const { recs } = replayBattle(b, model);
  const ev = recs.filter((r) => r.check === 'damage' || r.check === 'heal');
  const rel = (r) => Math.abs(r.pred - r.actual) / Math.max(1, Math.abs(r.actual));
  const line = (name, xs) => { const p = xs.filter((r) => r.pred != null); const ok = p.filter((r) => rel(r) <= 0.05).length; return `${name}: ${xs.length} events, ${pct(ok / Math.max(1, xs.length))} within ±5%, ${xs.length - p.length} not predicted`; };
  console.log(`\nreplay (dice from the report, amounts from the model)\n  ${line('damage', ev.filter((r) => r.check === 'damage'))}\n  ${line('heal', ev.filter((r) => r.check === 'heal'))}`);
  const ch = chainedReplay(b, model);
  console.log(`\n${pad('troops at the end', 16)}${'replayed'.padStart(10)}${'real'.padStart(8)}${'diff'.padStart(8)}`);
  for (const h of ch.heroes) console.log(`${pad(`${h.side === 0 ? 'A' : 'B'} ${h.name}`, 16)}${String(h.pred).padStart(10)}${String(h.actual).padStart(8)}${String(h.pred - h.actual).padStart(8)}`);
  const worst = ev.map((r) => ({ ...r, err: r.pred == null ? Infinity : rel(r) })).sort((x, y) => y.err - x.err || Math.abs((y.pred ?? 0) - y.actual) - Math.abs((x.pred ?? 0) - x.actual)).slice(0, top);
  console.log(`\nlargest deviations (event index as in \`node load.mjs --dump ${b.id}\`)`);
  console.log(`${'event'.padStart(6)} ${'rd'.padStart(2)}  ${pad('kind', 6)}${pad('source', 22)}${pad('by -> on', 26)}${'model'.padStart(7)}${'real'.padStart(7)}${'err'.padStart(8)}  flags`);
  for (const r of worst) console.log(`${String(r.i).padStart(6)} ${String(r.round).padStart(2)}  ${pad(r.check, 6)}${pad(r.cat, 22)}${pad(`${r.attacker} -> ${r.victim}`, 26)}${(r.pred == null ? '-' : String(Math.round(r.pred))).padStart(7)}${String(r.actual).padStart(7)}${(r.pred == null ? 'none' : pct(r.err)).padStart(8)}  ${[...r.flags, r.capped ? 'capped' : ''].filter(Boolean).join(',')}`);
}

function main() {
  const seeds = Number(arg('--seeds', 200)), seed = Number(arg('--seed', 1));
  const model = loadModel();
  const st = loadStatic();
  const { battles } = loadAll(); // also fills the name -> report id tables used for lineups typed by name
  if (has('--battle')) {
    const b = battles.find((x) => x.id === arg('--battle'));
    if (!b) fail(`unknown battle id "${arg('--battle')}"`);
    const lineup = lineupFromBattle(b, model);
    console.log(`battle ${b.id} (${b.folder})${b.split === 'train' ? '' : `  [${b.split} battle]`}`);
    printLineup(lineup, (s) => st.catalog.formations[s.formationId]?.name ?? s.formationId);
    if (has('--replay')) { printReplay(b, model, Number(arg('--top', 20))); return; }
    const real = { result: b.result, rounds: b.endRound, heroes: new Map() };
    for (const s of b.sides) for (const h of s.heroes) { const t = b.heroTotals.find((x) => x.teamHeroKey === `${s.teamId}_${h.heroId}`); real.heroes.set(`${s.teamId}_${h.heroId}`, { damage: t?.totalDamage ?? 0, healing: t?.totalHealing ?? 0, troops: h.endTroops }); }
    console.log(`same lineup as arguments (stats then come from the database + --alloc, not from the report):\n   ${specLine(lineup, (s) => st.catalog.formations[s.formationId]?.name ?? s.formationId)}`);
    const res = run(lineup, model, seeds, seed);
    printBonds(res);
    printResult(res, real, model.fitted?.calibration);
    printNotes(lineup);
    if (has('--log')) printLog(lineup, model, seed);
    return;
  }
  const a = arg('--a'), bb = arg('--b');
  if (!a || !bb) {
    console.log('usage:\n  node cli.mjs --a "名字:战法,战法; 名字:战法,战法; 名字:战法,战法" [--af 阵型] --b "..." [--bf 阵型] [--seeds 200] [--seed 1] [--alloc 50] [--log]\n  node cli.mjs --battle <battleID> [--seeds 200] [--log]\n  hero spec: 名字[@盾|弓|枪|骑][+武力|智力|统率|先攻]:战法1,战法2   (innate skill is added automatically)');
    process.exit(a || bb ? 1 : 0);
  }
  const alloc = Number(arg('--alloc', 50));
  const lineup = { sides: [parseSide(a, arg('--af', '一字阵'), 0, alloc), parseSide(bb, arg('--bf', '一字阵'), 1, alloc)] };
  printLineup(lineup, (s) => s.formationName);
  const res = run(lineup, model, seeds, seed);
  printBonds(res);
  printResult(res, null, model.fitted?.calibration);
  printNotes(lineup);
  if (has('--log')) printLog(lineup, model, seed);
}

main();
