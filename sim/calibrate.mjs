// Engine calibration on the TRAIN split: per-skill trigger-rate, damage and heal scales so that the forward engine
// reproduces each skill's hits per round, damage per hit and healing per round in the reports, then the outcome
// calibration (shrink toward the base rates). Writes the `engine` and `calibration` blocks of fitted.json.
//   OPENSSL_CONF=/dev/null node calibrate.mjs [--seeds 30] [--iters 6] [--print]
import fs from 'node:fs';
import { loadAll, loadStatic } from './load.mjs';
import { loadModel, FITTED_PATH } from './model.mjs';
import { simulate, lineupFromBattle } from './lineup.mjs';
import { simulateBattle, fitCalibration } from './forward.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? Number(process.argv[i + 1]) : d; };
const MIN_HITS = 40, MIN_BATTLES = 3; // a skill needs this much train evidence before it gets its own scale
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

/** Real per-skill tallies of one battle: hits and damage on enemies, healing, by skill name. */
function realTally(b, st) {
  const sideOf = new Map(b.sides.flatMap((s, i) => s.heroes.map((h) => [`${s.teamId}_${h.heroId}`, i])));
  const out = new Map();
  const get = (k) => { if (!out.has(k)) out.set(k, { hits: 0, dmg: 0, heal: 0 }); return out.get(k); };
  for (const e of b.events) {
    const f = e.f;
    if (e.name === 'SoldierNumLossByHeroSkill') { if (Number(f.teamId) !== Number(f.team2Id)) { const o = get(st.skillName(f.skillId)); o.hits++; o.dmg += f.changeSoldierNum; } }
    else if (e.name === 'SoldierNumLossByBuff') { if (Number(f.teamId) !== Number(f.srcTeamId)) { const o = get(st.skillName(f.skillId)); o.hits++; o.dmg += f.changeSoldierNum; } }
    else if (e.name === 'RecoverHeroSoldierNum' && f.sourceReason !== 11) get(st.skillName(f.skillId)).heal += f.changeSoldierNum;
  }
  return { out, sideOf };
}

function tally(battles, model, seeds) {
  const st = loadStatic();
  const T = new Map();
  const get = (k) => { if (!T.has(k)) T.set(k, { battles: 0, rRounds: 0, sRounds: 0, rHits: 0, rDmg: 0, rHeal: 0, sHits: 0, sDmg: 0, sHeal: 0 }); return T.get(k); };
  for (const b of battles) {
    const names = new Set(); for (const s of b.sides) for (const h of s.heroes) for (const k of h.skills) names.add(k.name);
    const real = realTally(b, st).out;
    const lineup = lineupFromBattle(b, model);
    const sim = new Map(); let sRounds = 0;
    for (let s = 1; s <= seeds; s++) {
      const r = simulate(lineup, { seed: s * 7919 + 13, constants: model.C, model });
      sRounds += r.rounds / seeds;
      for (const h of r.heroes) {
        for (const [k, v] of Object.entries(h.bySkill)) { const o = sim.get(k) ?? { hits: 0, dmg: 0, heal: 0 }; o.dmg += v / seeds; o.hits += (h.hitsBySkill[k] ?? 0) / seeds; sim.set(k, o); }
        for (const [k, v] of Object.entries(h.healBySkill)) { const o = sim.get(k) ?? { hits: 0, dmg: 0, heal: 0 }; o.heal += v / seeds; sim.set(k, o); }
      }
    }
    for (const k of names) {
      const o = get(k), r = real.get(k), s = sim.get(k);
      o.battles++; o.rRounds += b.endRound; o.sRounds += sRounds;
      o.rHits += r?.hits ?? 0; o.rDmg += r?.dmg ?? 0; o.rHeal += r?.heal ?? 0; o.sHits += s?.hits ?? 0; o.sDmg += s?.dmg ?? 0; o.sHeal += s?.heal ?? 0;
    }
  }
  return T;
}

export function calibrateEngine({ seeds = 30, iters = 6, print = false } = {}) {
  const { battles } = loadAll();
  const train = battles.filter((b) => b.split === 'train');
  const model = loadModel();
  const cal = { rate: {}, dmg: {}, heal: {} };
  model.engine = cal;
  // which skills react to the trigger rate at all: one pass with every rate at 1.5
  const base = tally(train, model, seeds);
  for (const k of base.keys()) cal.rate[k] = 1.5;
  const probe = tally(train, model, seeds);
  const sensitive = new Set();
  for (const [k, o] of base) { const p = probe.get(k); if (o.sHits > 0 && p.sHits / p.sRounds > 1.08 * o.sHits / o.sRounds) sensitive.add(k); }
  cal.rate = {};
  for (let it = 0; it < iters; it++) {
    const T = tally(train, model, seeds);
    for (const [k, o] of T) {
      if (o.battles < MIN_BATTLES) continue;
      if (o.rHits >= MIN_HITS && o.sHits > 0) {
        const hr = (o.rHits / o.rRounds) / (o.sHits / o.sRounds), dr = (o.rDmg / o.rHits) / (o.sDmg / o.sHits);
        if (sensitive.has(k)) cal.rate[k] = clamp((cal.rate[k] ?? 1) * hr ** 0.7, 0.4, 2.5);
        cal.dmg[k] = clamp((cal.dmg[k] ?? 1) * dr ** 0.7, 0.5, 2);
      }
      if (o.rHeal >= 3000 && o.sHeal > 0) cal.heal[k] = clamp((cal.heal[k] ?? 1) * ((o.rHeal / o.rRounds) / (o.sHeal / o.sRounds)) ** 0.5, 0.6, 1.7);
    }
    if (print) { const tot = [...T.values()].reduce((a, o) => ({ r: a.r + o.rDmg, s: a.s + o.sDmg }), { r: 0, s: 0 }); console.log(`iteration ${it + 1}: skill damage simulated / real = ${(tot.s / tot.r).toFixed(3)}`); }
  }
  const round = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => Math.abs(v - 1) >= 0.02).map(([k, v]) => [k, +v.toFixed(3)]).sort());
  return { rate: round(cal.rate), dmg: round(cal.dmg), heal: round(cal.heal), seeds, iters };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const print = process.argv.includes('--print');
  const engine = calibrateEngine({ seeds: arg('--seeds', 30), iters: arg('--iters', 6), print });
  const out = JSON.parse(fs.readFileSync(FITTED_PATH, 'utf8'));
  out.engine = engine;
  fs.writeFileSync(FITTED_PATH, JSON.stringify(out, null, 1));
  const model = loadModel();
  const train = loadAll().battles.filter((b) => b.split === 'train');
  out.calibration = fitCalibration(train.map((b) => ({ actual: b.result, p: simulateBattle(b, model, 100).p })));
  fs.writeFileSync(FITTED_PATH, JSON.stringify(out, null, 1));
  console.log(`engine scales: ${Object.keys(engine.rate).length} trigger rates, ${Object.keys(engine.dmg).length} damage, ${Object.keys(engine.heal).length} heal; outcome shrink ${out.calibration.lambda}`);
  if (print) for (const k of ['rate', 'dmg', 'heal']) console.log(k, JSON.stringify(engine[k]));
}
