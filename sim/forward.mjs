// CHECK 2: forward simulation vs real reports. Seeded engine runs per reported lineup; distributions are compared
// with the single real outcome of each battle, so with 128 reports this is a COARSE check (see STATUS.md).
import { simulate, lineupFromBattle, Battle } from './engine.mjs';
import { coverage } from './skills.mjs';
import { loadStatic } from './load.mjs';

const quant = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) * p)]; };
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const CLASSES = ['attacker', 'defensive', 'draw'];

/**
 * Calibration of the simulated outcome probabilities: shrink toward the outcome base rates,
 * p' = (1 - lambda) * p + lambda * prior. lambda and prior are fitted on TRAIN battles only (fitCalibration).
 */
export function calibrate(p, cal) {
  if (!cal) return p;
  const o = {};
  for (const c of CLASSES) o[c] = (1 - cal.lambda) * p[c] + cal.lambda * cal.prior[c];
  return o;
}

export function fitCalibration(rows) {
  const prior = Object.fromEntries(CLASSES.map((c) => [c, rows.filter((r) => r.actual === c).length / rows.length]));
  let best = { lambda: 0, ll: Infinity };
  for (let k = 0; k <= 100; k++) {
    const lambda = k / 100;
    const ll = mean(rows.map((r) => -Math.log(Math.max(1e-6, (1 - lambda) * r.p[r.actual] + lambda * prior[r.actual]))));
    if (ll < best.ll) best = { lambda, ll };
  }
  return { lambda: best.lambda, prior, n: rows.length };
}

export function simulateBattle(b, model, seeds) {
  const lineup = lineupFromBattle(b, model);
  const runs = [];
  for (let s = 1; s <= seeds; s++) runs.push(simulate(lineup, { seed: s * 7919 + Number(b.id.slice(-6, -2)), constants: model.C, model }));
  const p = Object.fromEntries(CLASSES.map((c) => [c, runs.filter((r) => r.winner === c).length / runs.length]));
  const sideDmg = [0, 1].map((i) => mean(runs.map((r) => r.heroes.filter((h) => h.side === i).reduce((x, h) => x + h.damage, 0))));
  const sideHeal = [0, 1].map((i) => mean(runs.map((r) => r.heroes.filter((h) => h.side === i).reduce((x, h) => x + h.healing, 0))));
  const sideTroops = [0, 1].map((i) => mean(runs.map((r) => r.heroes.filter((h) => h.side === i).reduce((x, h) => x + h.troops, 0))));
  const perHero = new Map();
  for (const r of runs) for (const h of r.heroes) { if (!perHero.has(h.key)) perHero.set(h.key, { damage: [], healing: [], launches: [] }); const o = perHero.get(h.key); o.damage.push(h.damage); o.healing.push(h.healing); o.launches.push(Object.values(h.launches).reduce((x, y) => x + y, 0)); }
  // mean damage / healing per skill name over the runs (both sides pooled)
  const bySkill = new Map(), healBySkill = new Map();
  for (const r of runs) for (const h of r.heroes) {
    for (const [k, v] of Object.entries(h.bySkill)) bySkill.set(k, (bySkill.get(k) ?? 0) + v / runs.length);
    for (const [k, v] of Object.entries(h.healBySkill)) healBySkill.set(k, (healBySkill.get(k) ?? 0) + v / runs.length);
  }
  // 5%-95% band of the per-side total damage and of the round count over the runs
  const band = (xs) => [quant(xs, 0.05), quant(xs, 0.95)];
  const bands = { sideDmg: [0, 1].map((i) => band(runs.map((r) => r.heroes.filter((h) => h.side === i).reduce((x, h) => x + h.damage, 0)))), rounds: band(runs.map((r) => r.rounds)) };
  return { p, rounds: mean(runs.map((r) => r.rounds)), sideDmg, sideHeal, sideTroops, perHero, bySkill, healBySkill, bands };
}

function actuals(b) {
  const st = loadStatic();
  const tot = new Map(b.heroTotals.map((h) => [h.teamHeroKey, h]));
  const side = (i, f) => b.sides[i].heroes.reduce((x, h) => x + (f(tot.get(`${b.sides[i].teamId}_${h.heroId}`) ?? {}, h) ?? 0), 0);
  // actual launches of 主动/追击 skills from the event log (rounds >= 1)
  const launches = new Map();
  let round = 0;
  for (const e of b.events) {
    if (e.name === 'BattleRound') round = e.f.round;
    if (e.name === 'SkillLaunch' && round >= 1) { const t = st.skillInfo(e.f.skillId).type; if (t === '主动' || t === '追击') { const k = `${Number(e.f.teamId)}_${e.f.heroId}`; launches.set(k, (launches.get(k) ?? 0) + 1); } }
  }
  // actual damage to enemies / healing per skill name, from the event log
  const bySkill = new Map(), healBySkill = new Map();
  const sideOf = new Map(b.sides.flatMap((s, i) => s.heroes.map((h) => [`${s.teamId}_${h.heroId}`, i])));
  for (const e of b.events) {
    const f = e.f;
    if (e.name === 'SoldierNumLossNormal') { if (sideOf.get(`${Number(f.teamId)}_${f.heroId}`) !== sideOf.get(`${Number(f.srcTeamId)}_${f.srcHeroId}`)) bySkill.set('普攻', (bySkill.get('普攻') ?? 0) + f.changeSoldierNum); }
    else if (e.name === 'SoldierNumLossByHeroSkill') { if (Number(f.teamId) !== Number(f.team2Id)) { const k = st.skillName(f.skillId); bySkill.set(k, (bySkill.get(k) ?? 0) + f.changeSoldierNum); } }
    else if (e.name === 'SoldierNumLossByBuff') { if (Number(f.teamId) !== Number(f.srcTeamId)) { const k = st.skillName(f.skillId); bySkill.set(k, (bySkill.get(k) ?? 0) + f.changeSoldierNum); } }
    else if (e.name === 'RecoverHeroSoldierNum' && f.changeSoldierNum > 0) { const k = f.sourceReason === 11 ? '倒戈/攻心' : st.skillName(f.skillId); healBySkill.set(k, (healBySkill.get(k) ?? 0) + f.changeSoldierNum); }
  }
  return {
    bySkill, healBySkill,
    sideDmg: [0, 1].map((i) => side(i, (t) => t.totalDamage)), sideHeal: [0, 1].map((i) => side(i, (t) => t.totalHealing)),
    sideTroops: [0, 1].map((i) => side(i, (t, h) => h.endTroops)), tot, launches,
  };
}

function scoreSet(rows, cal) {
  if (!rows.length) return null;
  const llCal = cal ? mean(rows.map((r) => -Math.log(Math.max(1e-6, calibrate(r.p, cal)[r.actual])))) : null;
  // reliability: how often an outcome the simulator gave under 5% / over 95% actually happened
  const cells = rows.flatMap((r) => CLASSES.map((c) => ({ p: r.p[c], hit: r.actual === c ? 1 : 0 })));
  const relBin = (lo, hi) => { const v = cells.filter((x) => x.p >= lo && x.p < hi); return { n: v.length, predicted: mean(v.map((x) => x.p)), happened: mean(v.map((x) => x.hit)) }; };
  const freq = Object.fromEntries(CLASSES.map((c) => [c, rows.filter((r) => r.actual === c).length / rows.length]));
  const eps = 0.02; // probability floor so a 0/40 class does not give infinite log-loss
  const ll = mean(rows.map((r) => -Math.log(Math.max(eps, Math.min(1 - eps, r.p[r.actual])))));
  const brier = mean(rows.map((r) => CLASSES.reduce((s, c) => s + (r.p[c] - (r.actual === c ? 1 : 0)) ** 2, 0)));
  const acc = mean(rows.map((r) => (CLASSES.reduce((a, c) => (r.p[c] > r.p[a] ? c : a), 'attacker') === r.actual ? 1 : 0)));
  const dec = rows.filter((r) => r.actual !== 'draw');
  const decAcc = mean(dec.map((r) => ((r.p.attacker >= r.p.defensive ? 'attacker' : 'defensive') === r.actual ? 1 : 0)));
  const rel = (f) => { const xs = rows.flatMap((r) => [0, 1].map((i) => { const a = f(r.act)[i], s = f(r.sim)[i]; return a > 200 ? (s - a) / a : null; })).filter((x) => x != null); return { medianAbs: quant(xs.map(Math.abs), 0.5), bias: quant(xs, 0.5), within25: xs.filter((x) => Math.abs(x) <= 0.25).length / Math.max(1, xs.length), n: xs.length }; };
  const heroRel = (key, akey) => { const xs = []; for (const r of rows) for (const [k, o] of r.sim.perHero) { const a = r.act.tot.get(k)?.[akey]; if (a > 300) xs.push((mean(o[key]) - a) / a); } return { medianAbs: quant(xs.map(Math.abs), 0.5), bias: quant(xs, 0.5), n: xs.length }; };
  const launch = []; for (const r of rows) for (const [k, o] of r.sim.perHero) { const a = r.act.launches.get(k) ?? 0; launch.push([mean(o.launches), a]); }
  // damage / healing per skill summed over the battles: where the engine is short or long
  const skillGap = (key) => { const m = new Map(); for (const r of rows) { for (const [k, v] of r.act[key]) { const o = m.get(k) ?? { actual: 0, sim: 0 }; o.actual += v; m.set(k, o); } for (const [k, v] of r.sim[key]) { const o = m.get(k) ?? { actual: 0, sim: 0 }; o.sim += v; m.set(k, o); } }
    const tot = [...m.values()].reduce((a, o) => ({ actual: a.actual + o.actual, sim: a.sim + o.sim }), { actual: 0, sim: 0 });
    return { total: tot, rows: [...m.entries()].map(([k, o]) => ({ skill: k, actual: Math.round(o.actual), sim: Math.round(o.sim), gap: Math.round(o.sim - o.actual) })).sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap)).slice(0, 25) }; };
  // coverage: how often the real value lies inside the simulated 5%-95% band (a perfect simulator gives about 90%)
  const inBand = (v, [lo, hi]) => (v >= lo && v <= hi ? 1 : 0);
  const dmgCov = rows.flatMap((r) => [0, 1].map((i) => (r.act.sideDmg[i] > 200 ? inBand(r.act.sideDmg[i], r.sim.bands.sideDmg[i]) : null))).filter((x) => x != null);
  const dmgBoth = rows.map((r) => ([0, 1].every((i) => inBand(r.act.sideDmg[i], r.sim.bands.sideDmg[i])) ? 1 : 0));
  // expected calibration error over the three outcome probabilities (five equal-width bins)
  const ece = [0, 1, 2, 3, 4].reduce((s, k) => { const v = cells.filter((x) => x.p >= k / 5 && (x.p < (k + 1) / 5 || (k === 4 && x.p <= 1))); return v.length ? s + v.length / cells.length * Math.abs(mean(v.map((x) => x.p)) - mean(v.map((x) => x.hit))) : s; }, 0);
  return {
    coverage: { sideDamage: mean(dmgCov), sideDamageN: dmgCov.length, battleDamage: mean(dmgBoth), rounds: mean(rows.map((r) => inBand(r.actualRounds, r.sim.bands.rounds))), n: rows.length }, ece,
    damageBySkill: skillGap('bySkill'), healingBySkill: skillGap('healBySkill'),
    n: rows.length, actualFreq: freq, simFreq: Object.fromEntries(CLASSES.map((c) => [c, mean(rows.map((r) => r.p[c]))])),
    logLossCalibrated: llCal, reliability: [relBin(0, 0.05), relBin(0.05, 0.35), relBin(0.35, 0.65), relBin(0.65, 0.95), relBin(0.95, 1.01)],
    logLoss: ll, baselineLogLoss: -CLASSES.reduce((s, c) => s + (freq[c] > 0 ? freq[c] * Math.log(freq[c]) : 0), 0),
    brier, accuracy: acc, decisiveAccuracy: decAcc, decisiveN: dec.length,
    drawCalib: { simDrawWhenActualDraw: mean(rows.filter((r) => r.actual === 'draw').map((r) => r.p.draw)), simDrawWhenDecisive: mean(dec.map((r) => r.p.draw)) },
    rounds: { actualMean: mean(rows.map((r) => r.actualRounds)), simMean: mean(rows.map((r) => r.sim.rounds)), mae: mean(rows.map((r) => Math.abs(r.sim.rounds - r.actualRounds))) },
    sideDamage: rel((x) => x.sideDmg), sideHealing: rel((x) => x.sideHeal), sideTroopsLeft: rel((x) => x.sideTroops),
    heroDamage: heroRel('damage', 'totalDamage'), heroHealing: heroRel('healing', 'totalHealing'),
    launches: { simMeanPerHero: mean(launch.map((x) => x[0])), actualMeanPerHero: mean(launch.map((x) => x[1])), mae: mean(launch.map((x) => Math.abs(x[0] - x[1]))) },
  };
}

/**
 * Deterministic part of the engine: stats and properties after formation, camp, troop-type, bond and setup-skill
 * effects, against the report just before round 1 (bond effects logged at the start of round 1 included).
 * Stats within 1 point, other properties within 0.5 points. Skills that pick random allies make the property
 * figure a lower bound; the stat figure is not affected by them.
 */
export function setupCheck(model, battles) {
  const PE = /^HeroPorperty(Set)?(Increase|Decrease)$|^HeroPropertyUnChanged$/;
  const PROPS = [10, 11, 12, 13, 14, 15, 27, 28, 29, 31, 35, 36, 42, 48, 49, 52, 56, 57, 63, 64, 70, 71, 74];
  const out = { stats: { n: 0, ok: 0 }, props: { n: 0, ok: 0 } };
  for (const b of battles) {
    const real = new Map(); let inRound = false, sys = false;
    for (const e of b.events) {
      if (e.name === 'BattleRound') { if (inRound) break; inRound = true; continue; }
      if (inRound) { if (e.tab === 1) { sys = e.name === 'DoTargetSkillTargetBuff' && e.f.skillId === -10000; if (!sys) break; continue; } if (!sys) break; }
      if (PE.test(e.name)) real.set(`${e.f.teamId}_${e.f.heroId}|${e.f.propertyId}`, e.f.resultPropertyValue / 10000);
    }
    const bt = new Battle(lineupFromBattle(b, model), { seed: 1, constants: model.C, model });
    bt.setup();
    for (const h of bt.heroes) {
      for (let p = 1; p <= 4; p++) { const r = real.get(`${h.key}|${p}`); if (r == null) continue; out.stats.n++; if (Math.abs(h.stat[p] - r) <= 1) out.stats.ok++; }
      for (const p of PROPS) { const r = real.get(`${h.key}|${p}`) ?? 0, v = h.p(p); if (r === 0 && v === 0) continue; out.props.n++; if (Math.abs(v - r) <= 0.005) out.props.ok++; }
    }
  }
  return out;
}

export function forwardScoreboard(model, battles, { seeds = 40 } = {}) {
  const rows = battles.map((b) => { const sim = simulateBattle(b, model, seeds); return { id: b.id, split: b.split, actual: b.result, actualRounds: b.endRound, p: sim.p, sim, act: actuals(b) }; });
  const allSkills = battles.flatMap((b) => b.sides.flatMap((s) => s.heroes.flatMap((h) => h.skills)));
  const cov = coverage(allSkills);
  const uniq = (a) => [...new Set(a)];
  const noneCount = new Map(); for (const n of cov.none) noneCount.set(n, (noneCount.get(n) ?? 0) + 1);
  const cal = fitCalibration(rows.filter((r) => r.split === 'train'));
  const sets = ['train', 'heldOut', 'new'];
  return {
    seeds, calibration: cal,
    setup: Object.fromEntries(sets.map((k) => [k, setupCheck(model, battles.filter((b) => b.split === k))])),
    ...Object.fromEntries(sets.map((k) => [k, scoreSet(rows.filter((r) => r.split === k), cal)])),
    skillCoverage: { slots: allSkills.length, hand: cov.hand.length, generic: cov.generic.length, none: cov.none.length, distinctHand: uniq(cov.hand).length, distinctGeneric: uniq(cov.generic).length, distinctNone: uniq(cov.none).length,
      topMissing: [...noneCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([n, c]) => `${n}×${c}`) },
  };
}

const pct = (x) => (x == null ? '-' : (x * 100).toFixed(1) + '%');
export function printForward(f) {
  console.log(`== CHECK 2: forward simulation (${f.seeds} seeds per battle; one real outcome per battle -> coarse) ==`);
  const c = f.skillCoverage;
  console.log(`skill definitions: ${c.hand} slots hand-written (${c.distinctHand} skills), ${c.generic} generic-from-description (${c.distinctGeneric}), ${c.none} without definition (${c.distinctNone}) of ${c.slots}`);
  console.log(`  most frequent skills without a definition: ${c.topMissing.join(' ')}`);
  for (const [name, s, key] of [['train', f.train, 'train'], ['held-out', f.heldOut, 'heldOut'], ['new', f.new, 'new']]) {
    if (!s) continue;
    console.log(`-- ${name} (n=${s.n}) --`);
    { const q = f.setup?.[key]; if (q) console.log(`  setup state vs report before round 1: stats ${q.stats.ok}/${q.stats.n} (${pct(q.stats.ok / Math.max(1, q.stats.n))}) within 1 point; other properties ${q.props.ok}/${q.props.n} (${pct(q.props.ok / Math.max(1, q.props.n))}; lower bound, random-target skills differ by draw)`); }
    console.log(`  outcome freq actual A/D/draw ${CLASSES.map((k) => pct(s.actualFreq[k])).join(' / ')} | simulated ${CLASSES.map((k) => pct(s.simFreq[k])).join(' / ')}`);
    console.log(`  3-class log-loss ${s.logLoss.toFixed(3)} (always-predict-frequencies baseline ${s.baselineLogLoss.toFixed(3)}), Brier ${s.brier.toFixed(3)}, accuracy ${pct(s.accuracy)}; winner called right in decisive battles ${pct(s.decisiveAccuracy)} (n=${s.decisiveN})`);
    console.log(`  calibrated log-loss (shrink ${pct(f.calibration.lambda)} toward the train base rates; lambda fitted on train): ${s.logLossCalibrated.toFixed(3)}`);
    console.log(`  reliability (predicted -> happened): ${s.reliability.filter((r) => r.n).map((r) => `${pct(r.predicted)} -> ${pct(r.happened)} (n=${r.n})`).join(', ')}`);
    console.log(`  draw probability: ${pct(s.drawCalib.simDrawWhenActualDraw)} when the real battle was a draw, ${pct(s.drawCalib.simDrawWhenDecisive)} when it was decisive`);
    console.log(`  rounds: actual mean ${s.rounds.actualMean.toFixed(2)}, simulated mean ${s.rounds.simMean.toFixed(2)}, MAE ${s.rounds.mae.toFixed(2)}`);
    console.log(`  real value inside the simulated 5%-95% band: per-side damage ${pct(s.coverage.sideDamage)} of ${s.coverage.sideDamageN} sides (both sides ${pct(s.coverage.battleDamage)} of battles), rounds ${pct(s.coverage.rounds)} of battles; calibration error (ECE) ${s.ece.toFixed(3)}`);
    console.log(`  per-side total damage: median |rel err| ${pct(s.sideDamage.medianAbs)}, bias ${pct(s.sideDamage.bias)}, within ±25% ${pct(s.sideDamage.within25)} (n=${s.sideDamage.n})`);
    console.log(`  per-side total healing: median |rel err| ${pct(s.sideHealing.medianAbs)}, bias ${pct(s.sideHealing.bias)} (n=${s.sideHealing.n}); troops left: median |rel err| ${pct(s.sideTroopsLeft.medianAbs)}, bias ${pct(s.sideTroopsLeft.bias)}`);
    console.log(`  per-hero damage: median |rel err| ${pct(s.heroDamage.medianAbs)}, bias ${pct(s.heroDamage.bias)} (n=${s.heroDamage.n}); per-hero healing: median |rel err| ${pct(s.heroHealing.medianAbs)}, bias ${pct(s.heroHealing.bias)} (n=${s.heroHealing.n})`);
    console.log(`  主动/追击 launches per hero: actual mean ${s.launches.actualMeanPerHero.toFixed(2)}, simulated mean ${s.launches.simMeanPerHero.toFixed(2)}, MAE ${s.launches.mae.toFixed(2)}`);
    {
      const g = s.damageBySkill, h = s.healingBySkill;
      console.log(`  total damage over all battles: actual ${Math.round(g.total.actual)}, simulated ${Math.round(g.total.sim)} (${pct(g.total.sim / g.total.actual - 1)}); healing: actual ${Math.round(h.total.actual)}, simulated ${Math.round(h.total.sim)} (${pct(h.total.sim / h.total.actual - 1)})`);
      console.log(`  largest damage gaps by skill (sim - actual): ${g.rows.slice(0, 18).map((r) => `${r.skill} ${r.gap > 0 ? '+' : ''}${r.gap} (${r.actual})`).join(', ')}`);
      console.log(`  largest healing gaps by skill: ${h.rows.slice(0, 10).map((r) => `${r.skill} ${r.gap > 0 ? '+' : ''}${r.gap} (${r.actual})`).join(', ')}`);
    }
  }
}
