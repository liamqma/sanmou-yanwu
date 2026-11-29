// Fit the global damage constants on the TRAIN split (loop tool; prints constants to paste into formulas.mjs).
//   OPENSSL_CONF=/dev/null node tune.mjs [--variants]
// Samples: normal attacks + "calibration" skills whose coefficient is taken from the description
// (single damage figure, low dispersion in fitted.json), so constants are not fitted against per-skill fits.
import { loadAll, LOSS_EVENTS } from './load.mjs';
import { loadModel } from './model.mjs';
import { walk, damageInputs, propInputs, hitMultiplier, damageMultiplier } from './replay.mjs';
import * as F from '../web/src/sim/formulas.mjs';

const quant = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) * p)]; };

export function nelderMead(f, x0, { iters = 3000, step = 0.1 } = {}) {
  const n = x0.length;
  let simplex = [x0.slice()];
  for (let i = 0; i < n; i++) { const x = x0.slice(); x[i] += Math.abs(x[i]) > 1e-9 ? Math.abs(x[i]) * step : step; simplex.push(x); }
  let vals = simplex.map(f);
  for (let it = 0; it < iters; it++) {
    const idx = vals.map((v, i) => i).sort((a, b) => vals[a] - vals[b]);
    simplex = idx.map((i) => simplex[i]); vals = idx.map((i) => vals[i]);
    const c = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += simplex[i][j] / n;
    const worst = simplex[n];
    const refl = c.map((cj, j) => cj + (cj - worst[j]));
    const fr = f(refl);
    if (fr < vals[0]) { const ex = c.map((cj, j) => cj + 2 * (cj - worst[j])); const fe = f(ex); if (fe < fr) { simplex[n] = ex; vals[n] = fe; } else { simplex[n] = refl; vals[n] = fr; } }
    else if (fr < vals[n - 1]) { simplex[n] = refl; vals[n] = fr; }
    else {
      const con = c.map((cj, j) => cj + 0.5 * (worst[j] - cj)); const fc = f(con);
      if (fc < vals[n]) { simplex[n] = con; vals[n] = fc; }
      else for (let i = 1; i <= n; i++) { simplex[i] = simplex[i].map((x, j) => simplex[0][j] + 0.5 * (x - simplex[0][j])); vals[i] = f(simplex[i]); }
    }
  }
  const best = vals.indexOf(Math.min(...vals));
  return { x: simplex[best], f: vals[best] };
}

export function calibrationSkills(model) {
  const out = new Map();
  for (const [key, d] of model.skills) {
    if (d.rule || !d.descCoef || d.disp == null || d.disp > 0.06 || d.n < 8) continue;
    if (d.typeSrc !== 'description' && d.typeSrc !== 'crit-event') continue;
    const ratio = d.coef / (d.descCoef * (d.type === 'mag' ? model.C.MAG_SCALE : 1));
    if (Math.abs(Math.log(ratio)) > 0.08) continue;
    out.set(key, d);
  }
  return out;
}

export function collectSamples(model) {
  const { battles } = loadAll();
  const calib = calibrationSkills(model);
  const rows = [];
  for (const b of battles) {
    if (b.split !== 'train') continue;
    walk(b, (t, e, i) => {
      if (!LOSS_EVENTS.has(e.name)) return;
      const inp = damageInputs(t, e, i);
      if (!inp) return;
      if (inp.flags.some((f) => ['under', 'share', 'friendly', 'proxy', 'ambush'].includes(f))) return;
      if (inp.flags.includes('capped') && inp.preChange == null) return;
      let type = 'phys', coef = 1, cat = 'normal';
      if (inp.kind !== 'normal') { const d = calib.get(inp.key); if (!d) return; type = d.type; coef = d.descCoef; cat = inp.skillType; }
      const A = type === 'phys' ? inp.a.wl : inp.a.zl;
      if (A == null || inp.v.ts == null || inp.v.zl == null) return;
      const d = ((inp.victim.troopType - inp.attacker.troopType) % 4 + 4) % 4;
      const pi = propInputs(inp, type, cat);
      // rule-based factors outside the property system (passive taken laws, opposite-sex reduction)
      const extra = damageMultiplier(inp, type, cat, model.C).props / Math.max(1e-9, F.propMultiplier(pi, model.C));
      rows.push({ type, A, vts: inp.v.ts, vzl: inp.v.zl, troops: inp.troops, coef, pi, extra, hit: hitMultiplier(inp, model.C), adv: d === 1 ? 1 : d === 3 ? -1 : 0,
        pen: inp.ap(type === 'phys' ? F.PROP.ARMOR_PEN : F.PROP.MAG_PEN), actual: inp.preChange ?? inp.actual, kind: inp.kind, key: inp.key, flags: inp.flags });
    }, { statLookup: model.statLookup });
  }
  return { rows, calib };
}

export function predictRow(r, c) {
  const D = F.defence(r.type, r.vzl, r.vts, r.pen, c);
  const counter = r.adv === 1 ? c.COUNTER_ADV : r.adv === -1 ? c.COUNTER_DIS : 1;
  const coef = r.coef * (r.type === 'mag' ? c.MAG_SCALE : 1);
  return F.damage({ troops: r.troops, A: r.A, D, coef, mult: F.propMultiplier(r.pi, c) * r.extra, hit: r.hit, counter }, c);
}

const NAMES = ['K0', 'C', 'EXC', 'F0', 'F1', 'COUNTER_ADV', 'COUNTER_DIS', 'MAG_SCALE', 'TROOP_CAP'];

export function tune(rows, base = F.C, names = NAMES) {
  const toC = (x) => { const c = { ...base }; names.forEach((n, i) => { c[n] = x[i]; }); return c; };
  const loss = (x) => { const c = toC(x); let s = 0; for (const r of rows) { const p = predictRow(r, c); if (!(p > 0)) { s += 1; continue; } const d = Math.log(p / r.actual); s += Math.min(d * d, 0.0025); } return s; };
  let best = { x: names.map((n) => base[n]) };
  for (let k = 0; k < 6; k++) best = nelderMead(loss, best.x, { iters: 2500, step: 0.05 });
  return { c: toC(best.x), loss: best.f };
}

export function report(rows, c, label) {
  const errs = rows.map((r) => Math.abs(predictRow(r, c) - r.actual) / Math.max(1, r.actual));
  const s = (sel) => { const e = rows.map((r, i) => [r, errs[i]]).filter(([r]) => sel(r)).map(([, x]) => x); return e.length ? `n=${e.length} med ${(quant(e, 0.5) * 100).toFixed(2)}% p90 ${(quant(e, 0.9) * 100).toFixed(1)}% ±5% ${(e.filter((x) => x <= 0.05).length / e.length * 100).toFixed(1)}%` : 'n=0'; };
  console.log(`${label}: all ${s(() => true)} | normal ${s((r) => r.kind === 'normal')} | phys skill ${s((r) => r.kind !== 'normal' && r.type === 'phys')} | mag skill ${s((r) => r.type === 'mag')}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const model = loadModel();
  const { rows, calib } = collectSamples(model);
  console.log(`samples ${rows.length} (normal ${rows.filter((r) => r.kind === 'normal').length}, calibration skills ${calib.size}: ${[...calib.values()].map((d) => d.name + '×' + d.descCoef).join(' ')})`);
  report(rows, F.C, 'current constants');
  if (process.argv.includes('--variants')) {
    // structural variants: each is re-tuned, lower loss = better
    const variants = [];
    for (const fc of [0, 1]) for (const fk of [0, 1]) variants.push({ FLAT_COEF: fc, FLAT_COUNTER: fk });
    for (const dm of ['add', 'catmul', 'mul']) for (const tm of ['typeadd', 'semi', 'add', 'mul']) variants.push({ DEALT_MODE: dm, TAKEN_MODE: tm });
    for (const v of variants) {
      const r = tune(rows, { ...F.C, ...v });
      console.log(`${JSON.stringify(v)} loss=${r.loss.toFixed(4)}`, JSON.stringify(Object.fromEntries(NAMES.map((n) => [n, +r.c[n].toPrecision(4)]))));
      report(rows, r.c, '   tuned');
    }
  } else {
    const r = tune(rows);
    console.log(`loss=${r.loss.toFixed(4)}`, JSON.stringify(Object.fromEntries(NAMES.map((n) => [n, +r.c[n].toPrecision(4)]))));
    report(rows, r.c, 'tuned');
  }
}
