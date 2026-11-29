// One command, both checks, one scoreboard.
//   OPENSSL_CONF=/dev/null node compare.mjs            human-readable
//   OPENSSL_CONF=/dev/null node compare.mjs --json     machine-readable
//   options: --seeds N (forward sims per battle, default 40)  --no-forward  --top N (residual rows, default 25)
//            --residuals train|heldOut|others|new (which split the residual tables rank, default train)
// Check 1 (teacher-forced replay): per-event predictions vs the report, train / held-out side by side.
// Check 2 (forward simulation): seeded engine runs per reported lineup vs the real outcome distribution.
import { loadAll } from './load.mjs';
import { loadModel } from './model.mjs';
import { replayBattle, chainedReplay } from './replay.mjs';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? Number(args[i + 1]) : d; };

const quant = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) * p)]; };
const relErr = (r) => Math.abs(r.pred - r.actual) / Math.max(1, Math.abs(r.actual));

export function summarize(recs) {
  const pr = recs.filter((r) => r.pred != null);
  const errs = pr.map(relErr);
  const signed = pr.map((r) => (r.pred - r.actual) / Math.max(1, Math.abs(r.actual)));
  return {
    events: recs.length,
    predicted: pr.length,
    coverage: recs.length ? pr.length / recs.length : null,
    within1: errs.length ? errs.filter((e) => e <= 0.01).length / errs.length : null,
    within5: errs.length ? errs.filter((e) => e <= 0.05).length / errs.length : null,
    exact: pr.length ? pr.filter((r) => Math.round(r.pred) === r.actual).length / pr.length : null,
    median: quant(errs, 0.5),
    p90: quant(errs, 0.9),
    bias: quant(signed, 0.5),
  };
}

export const SPLITS = [['train', 'train'], ['heldOut', 'held-out'], ['others', 'others'], ['new', 'new']];
function split(recs) {
  return Object.fromEntries(SPLITS.map(([k]) => [k, summarize(recs.filter((r) => r.split === k))]));
}

/** Residual ranking: categories by total excess error mass (sum of rel err beyond 2%) on one split (train by default). */
const RESIDUAL_SPLIT = (() => { const i = args.indexOf('--residuals'); return i >= 0 ? args[i + 1] : 'train'; })();
function residuals(recs, keyf, top) {
  const m = new Map();
  for (const r of recs) {
    if (r.split !== RESIDUAL_SPLIT) continue;
    for (const k of [].concat(keyf(r))) {
      if (!m.has(k)) m.set(k, { cat: k, n: 0, unpredicted: 0, errs: [], signed: [] });
      const o = m.get(k);
      o.n++;
      if (r.pred == null) { o.unpredicted++; continue; }
      o.errs.push(relErr(r)); o.signed.push((r.pred - r.actual) / Math.max(1, Math.abs(r.actual)));
    }
  }
  const rows = [...m.values()].map((o) => ({
    cat: o.cat, n: o.n, unpredicted: o.unpredicted,
    median: quant(o.errs, 0.5), p90: quant(o.errs, 0.9), bias: quant(o.signed, 0.5),
    within5: o.errs.length ? o.errs.filter((e) => e <= 0.05).length / o.errs.length : null,
    // excess: how much error this category contributes beyond the ±2% noise floor (unpredicted events count 1 each)
    excess: o.errs.reduce((s, e) => s + Math.min(1, Math.max(0, e - 0.02)), 0) + o.unpredicted,
  }));
  rows.sort((a, b) => b.excess - a.excess);
  return rows.slice(0, top);
}

export function runReplay(model, battles) {
  const all = [];
  let issues = 0;
  for (const b of battles) {
    const { recs, issues: iss } = replayBattle(b, model);
    for (const r of recs) all.push(r);
    issues += iss.filter((x) => x.kind === 'troop-chain' || (x.kind === 'prop-chain' && x.prop !== 174)).length;
  }
  return { recs: all, trackingIssues: issues };
}

/** Chained replay: share of heroes whose predicted end troops are within 5% of full strength (500 soldiers) of the report. */
export function chainedScoreboard(model, battles, full = 10000) {
  const rows = battles.flatMap((b) => chainedReplay(b, model).heroes);
  const one = (xs) => { const err = xs.map((r) => Math.abs(r.pred - r.actual)); return { heroes: xs.length, within5: xs.length ? err.filter((x) => x <= 0.05 * full).length / xs.length : null, within10: xs.length ? err.filter((x) => x <= 0.1 * full).length / xs.length : null, medianAbs: quant(err, 0.5), p90Abs: quant(err, 0.9), bias: xs.length ? xs.reduce((a, r) => a + r.pred - r.actual, 0) / xs.length : null }; };
  return { rows, ...Object.fromEntries(SPLITS.map(([k]) => [k, one(rows.filter((r) => r.split === k))])) };
}

export function replayScoreboard(recs, top = 25) {
  const dmg = recs.filter((r) => r.check === 'damage');
  const clean = (r) => !r.capped && !r.flags.some((f) => f === 'under' || f === 'share' || f === 'friendly');
  const dmgClean = dmg.filter(clean);
  const out = {
    damage: {
      all: split(dmg),
      normalAttack: split(dmgClean.filter((r) => r.cat === '普攻')),
      skill: split(dmgClean.filter((r) => r.cat !== '普攻')),
      plain: split(dmgClean.filter((r) => !r.flags.some((f) => f === 'crit' || f === 'resist' || f === 'weak' || f === 'dmgchange'))),
      crit: split(dmgClean.filter((r) => r.flags.includes('crit'))),
      resist: split(dmgClean.filter((r) => r.flags.includes('resist'))),
      weak: split(dmgClean.filter((r) => r.flags.includes('weak'))),
      capped: split(dmg.filter((r) => r.capped)),
    },
    wound: split(recs.filter((r) => r.check === 'wound')),
    heal: {
      all: split(recs.filter((r) => r.check === 'heal')),
      skillUncapped: split(recs.filter((r) => r.check === 'heal' && !r.capped && r.cat !== '倒戈' && r.cat !== '攻心')),
      lifestealUncapped: split(recs.filter((r) => r.check === 'heal' && !r.capped && (r.cat === '倒戈' || r.cat === '攻心'))),
      poolCapped: split(recs.filter((r) => r.check === 'heal' && r.capped)),
    },
    residuals: {
      bySkill: residuals(dmg, (r) => r.cat, top),
      byState: residuals(dmg, (r) => (r.flags.length ? r.flags : ['plain']).concat(r.capped ? ['capped(kill)'] : []), top),
      byAttacker: residuals(dmg.filter((r) => r.cat === '普攻'), (r) => `普攻 by ${r.attacker}`, 10),
      byVictim: residuals(dmg, (r) => `vs ${r.victim}`, 10),
      healBySkill: residuals(recs.filter((r) => r.check === 'heal' && !r.capped), (r) => r.cat, 12),
      propBySkill: residuals(recs.filter((r) => r.check === 'prop'), (r) => r.cat, 15),
    },
  };
  for (const name of Object.keys(recs.reduce((s, r) => { s[r.check] = 1; return s; }, {}))) {
    if (name === 'damage' || name === 'wound' || name === 'heal') continue;
    out[name] = split(recs.filter((r) => r.check === name));
  }
  return out;
}

/**
 * The reproduction criteria (STATUS.md) per split. Replay: dice from the report, amounts from the model.
 * Forward: only the opening is given. rows: [{ name, target, values: {split: number}, pass(v), fmt(v) }].
 */
export async function criteria(model, battles, seeds = 200) {
  const { forwardScoreboard } = await import('./forward.mjs');
  const sb = replayScoreboard(runReplay(model, battles).recs, 1);
  const ch = chainedScoreboard(model, battles);
  const fw = forwardScoreboard(model, battles, { seeds });
  const keys = SPLITS.map(([k]) => k).filter((k) => battles.some((b) => b.split === k));
  const per = (f) => Object.fromEntries(keys.map((k) => [k, f(k)]));
  const p1 = (v) => (v == null ? '-' : `${(v * 100).toFixed(1)}%`), f3 = (v) => (v == null ? '-' : v.toFixed(3));
  const within = (o) => (o.events ? o.predicted * o.within5 / o.events : null); // unpredicted events count as misses
  return {
    counts: per((k) => battles.filter((b) => b.split === k).length),
    rows: [
      { name: 'replay: damage events within ±5%', target: '>= 95%', values: per((k) => within(sb.damage.all[k])), pass: (v) => v >= 0.95, fmt: p1 },
      { name: 'replay: heal events within ±5%', target: '>= 95%', values: per((k) => within(sb.heal.all[k])), pass: (v) => v >= 0.95, fmt: p1 },
      { name: 'chained replay: end troops within 500 of the report', target: '>= 95%', values: per((k) => ch[k].within5), pass: (v) => v >= 0.95, fmt: p1 },
      { name: 'forward: side damage inside the simulated 5%-95%', target: '>= 85%', values: per((k) => fw[k]?.coverage.sideDamage), pass: (v) => v >= 0.85, fmt: p1 },
      { name: 'forward: rounds inside the simulated 5%-95%', target: '>= 90%', values: per((k) => fw[k]?.coverage.rounds), pass: (v) => v >= 0.9, fmt: p1 },
      { name: 'forward: log-loss gain over the base rates', target: '>= 0.15', values: per((k) => (fw[k] ? fw[k].baselineLogLoss - fw[k].logLoss : null)), pass: (v) => v >= 0.15, fmt: f3 },
      { name: 'forward: calibration error (ECE)', target: '<= 0.08', values: per((k) => fw[k]?.ece), pass: (v) => v <= 0.08, fmt: f3 },
      { name: 'forward: winner right in decisive battles (info)', target: '', values: per((k) => fw[k]?.decisiveAccuracy), pass: () => false, fmt: p1 },
    ],
  };
}

const pct = (x) => (x == null ? '   -  ' : (x * 100).toFixed(1).padStart(5) + '%');
function line(label, s) {
  const f = (o) => `n=${String(o.predicted).padStart(5)}/${String(o.events).padEnd(5)} ±1%:${pct(o.within1)} ±5%:${pct(o.within5)} med:${pct(o.median)} p90:${pct(o.p90)} bias:${pct(o.bias)}`;
  return `${label.padEnd(22)} ${SPLITS.filter(([k]) => s[k].events).map(([k, name]) => `${name} ${f(s[k])}`).join(' | ')}`;
}

function printReplay(sb, tracking) {
  console.log('== CHECK 1: teacher-forced replay (relative error of predicted vs reported value) ==');
  console.log(`state-tracking inconsistencies (troop / property chains): ${tracking}`);
  console.log(line('damage: ALL events', sb.damage.all));
  console.log(line('  normal attacks', sb.damage.normalAttack));
  console.log(line('  skill / buff damage', sb.damage.skill));
  console.log(line('  plain state', sb.damage.plain));
  console.log(line('  crit (会心/奇谋)', sb.damage.crit));
  console.log(line('  抵御 consumed', sb.damage.resist));
  console.log(line('  虚弱 attacker', sb.damage.weak));
  console.log(line('  capped (kill shot)', sb.damage.capped));
  console.log(line('wounded split', sb.wound));
  console.log(line('heal: ALL events', sb.heal.all));
  console.log(line('  skill heals (uncapped)', sb.heal.skillUncapped));
  console.log(line('  倒戈/攻心 (uncapped)', sb.heal.lifestealUncapped));
  console.log(line('  capped by wounded pool', sb.heal.poolCapped));
  for (const [k, v] of Object.entries(sb)) if (!['damage', 'residuals', 'wound', 'heal', 'chained'].includes(k)) console.log(line(k === 'prop' ? 'skill property changes' : k, v));
  if (sb.chained) console.log(`chained replay, troops at the end (predicted amounts, reported dice): ${SPLITS.filter(([k]) => sb.chained[k].heroes).map(([k, name]) => `${name} n=${sb.chained[k].heroes} within 500: ${pct(sb.chained[k].within5)} within 1000: ${pct(sb.chained[k].within10)} median |err| ${Math.round(sb.chained[k].medianAbs)} p90 ${Math.round(sb.chained[k].p90Abs)} bias ${Math.round(sb.chained[k].bias)}`).join(' | ')}`);
  const tbl = (title, rows) => {
    console.log(`-- top residuals ${title} (${RESIDUAL_SPLIT} only; excess = Σ max(0, relErr − 2%), unpredicted events count 1) --`);
    for (const r of rows) console.log(`  ${String(r.cat).padEnd(28)} n=${String(r.n).padStart(5)} unpred=${String(r.unpredicted).padStart(4)} med:${pct(r.median)} p90:${pct(r.p90)} bias:${pct(r.bias)} ±5%:${pct(r.within5)} excess=${r.excess.toFixed(1)}`);
  };
  tbl('by skill', sb.residuals.bySkill);
  tbl('by state flag', sb.residuals.byState);
  tbl('normal attack by attacker', sb.residuals.byAttacker);
  tbl('by victim', sb.residuals.byVictim);
  tbl('heals by skill (uncapped)', sb.residuals.healBySkill);
  tbl('property changes by skill', sb.residuals.propBySkill);
}

async function main() {
  const { battles } = loadAll();
  const model = loadModel();
  const { recs, trackingIssues } = runReplay(model, battles);
  const sb = replayScoreboard(recs, opt('--top', 25));
  { const { rows, ...c } = chainedScoreboard(model, battles); sb.chained = c; }
  let forward = null;
  if (!flag('--no-forward')) {
    try {
      const { forwardScoreboard, printForward } = await import('./forward.mjs');
      forward = forwardScoreboard(model, battles, { seeds: opt('--seeds', 40) });
      if (!flag('--json')) { printReplay(sb, trackingIssues); printForward(forward); }
    } catch (err) {
      if (err.code !== 'ERR_MODULE_NOT_FOUND') throw err;
      if (!flag('--json')) { printReplay(sb, trackingIssues); console.log('== CHECK 2: forward simulation == (forward.mjs not present yet)'); }
    }
  } else if (!flag('--json')) printReplay(sb, trackingIssues);
  if (flag('--json')) console.log(JSON.stringify({ battles: { total: battles.length, ...Object.fromEntries(SPLITS.map(([k]) => [k, battles.filter((b) => b.split === k).length])) }, replay: { trackingIssues, ...sb }, forward }, null, 1));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
