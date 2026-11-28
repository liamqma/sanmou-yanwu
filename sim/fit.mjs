// Fit per-(skillId, buffId) damage definitions on the TRAIN split and write fitted.json.
//   type  phys | mag : crit events' damageType when seen, else the description, else the lower-dispersion fit
//   coef  median implied coefficient over clean train hits (no crit / 抵御 / 虚弱 / capped / proxy states)
// Run: OPENSSL_CONF=/dev/null node fit.mjs
import fs from 'node:fs';
import { loadAll, loadStatic, LOSS_EVENTS } from './load.mjs';
import { walk, damageInputs, damageMultiplier, attackDefence, buildStatLookup, damageRule, healInputs, propEventInputs, propStat } from './replay.mjs';
import * as F from './formulas.mjs';
import { FITTED_PATH } from './model.mjs';

const DAMAGE_RULES_TYPE = (a) => (a.phys.length + a.physAll.length === 0) !== (a.mag.length + a.magAll.length === 0) || a.ruleTyped;
const quant = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) * p)]; };

export function fitSkills(constants = F.C, { minN = 4 } = {}) {
  const { battles } = loadAll();
  const st = loadStatic();
  const train = battles.filter((b) => !b.heldOut);
  const statLookup = buildStatLookup(train);
  const acc = new Map(); // key -> {name, skillType, phys: [], mag: [], critTypes: {1:n,2:n}, n}
  for (const b of train) {
    walk(b, (t, e, i) => {
      if (!LOSS_EVENTS.has(e.name) || e.name === 'SoldierNumLossNormal') return;
      const inp = damageInputs(t, e, i);
      if (!inp) return;
      if (!acc.has(inp.key)) acc.set(inp.key, { name: inp.skillName, skillType: inp.skillType, skillId: inp.skillId, buffId: inp.buffId, phys: [], mag: [], physAll: [], magAll: [], crit: { 1: 0, 2: 0 }, n: 0 });
      const a = acc.get(inp.key);
      a.n++;
      if (inp.ctx.crit) a.crit[inp.ctx.crit.damageType] = (a.crit[inp.ctx.crit.damageType] ?? 0) + 1;
      const actual = inp.preChange ?? inp.actual;
      if (inp.flags.includes('capped') && inp.preChange == null) return;
      if (inp.flags.some((f) => f === 'under' || f === 'share' || f === 'friendly')) return;
      const clean = !inp.flags.some((f) => f === 'crit' || f === 'resist' || f === 'weak');
      const rule = damageRule(inp);
      if (rule) { a.rule = true; if (rule.coef) a.ruleCoef = true; if (rule.direct) a.direct = true; }
      for (const type of rule?.type ? [rule.type(inp)] : ['phys', 'mag']) {
        const ad = attackDefence(inp, type, constants, rule);
        if (!ad) continue;
        // skills with a coefficient law are fitted as a scale on that law (expected ~1)
        const base = rule?.coef ? rule.coef(inp) * (type === 'mag' ? constants.MAG_SCALE : 1) : 1;
        if (!(base > 0)) continue;
        const m = damageMultiplier(inp, type, inp.skillType, constants, rule);
        // invert F.damage for the coefficient: actual / hit = S1 * coef + flat * (FLAT_COEF ? coef : 1)
        const S1 = F.scaledBase(ad.A, ad.D, inp.troops, constants) * m.props * inp.counter;
        const fl = F.flat(inp.troops, constants) * (constants.FLAT_COUNTER ? inp.counter : 1);
        const y = actual / m.hit;
        const c = (constants.FLAT_COEF ? y / (S1 + fl) : (y - fl) / S1) / base;
        if (!(c > 0) || !Number.isFinite(c)) continue;
        a[type + 'All'].push(c);
        if (clean) a[type].push(c);
      }
    }, { statLookup });
  }
  const skills = {};
  for (const [key, a] of acc) {
    const desc = st.db.skills[a.name]?.desc ?? '';
    const specs = F.parseDamageSpecs(desc);
    const hasPhys = /兵刃/.test(desc), hasMag = /谋[略酪]/.test(desc);
    const stat = (xs) => { if (xs.length < minN) return null; const med = quant(xs, 0.5); return { med, disp: quant(xs.map((c) => Math.abs(Math.log(c / med))), 0.5), n: xs.length }; };
    const sp = stat(a.phys) ?? stat(a.physAll), sm = stat(a.mag) ?? stat(a.magAll);
    let type = null, typeSrc = null;
    if (a.rule && DAMAGE_RULES_TYPE(a)) { type = sp && (!sm || sp.n >= sm.n) ? 'phys' : 'mag'; typeSrc = 'rule'; }
    else if (a.crit[1] + a.crit[2] >= 2 && (a.crit[1] === 0 || a.crit[2] === 0)) { type = a.crit[1] ? 'phys' : 'mag'; typeSrc = 'crit-event'; }
    else if (hasPhys && !hasMag) { type = 'phys'; typeSrc = 'description'; }
    else if (hasMag && !hasPhys) { type = 'mag'; typeSrc = 'description'; }
    else if (sp && sm) { type = sp.disp <= sm.disp ? 'phys' : 'mag'; typeSrc = 'dispersion'; }
    else if (sp || sm) { type = sp ? 'phys' : 'mag'; typeSrc = 'only-fit'; }
    const s = type === 'phys' ? sp : type === 'mag' ? sm : null;
    // nearest description percentage (for the ledger; the fitted value is what the model uses)
    let descCoef = null;
    if (s) for (const d of specs) if (descCoef == null || Math.abs(Math.log(d.coef / s.med)) < Math.abs(Math.log(descCoef / s.med))) descCoef = d.coef;
    // expected value from the text: description % (x MAG_SCALE for 谋略), or 1 when a coefficient law is defined
    const expect = !s ? null : a.ruleCoef ? 1 : descCoef != null ? descCoef * (type === 'mag' ? constants.MAG_SCALE : 1) : null;
    const ratio = expect ? s.med / expect : null;
    skills[key] = {
      name: a.name, skillType: a.skillType, type, typeSrc, rule: !!a.rule, direct: !!a.direct,
      expect: expect != null ? +expect.toFixed(4) : null, ratio: ratio != null ? +ratio.toFixed(4) : null,
      // the model uses the text value when the fit agrees within 3%; otherwise the fitted value (a formula gap)
      useText: ratio != null && Math.abs(ratio - 1) <= 0.03, coef: s ? +s.med.toFixed(4) : null, n: s?.n ?? 0, nEvents: a.n,
      disp: s ? +s.disp.toFixed(4) : null, descCoef, altType: type === 'phys' ? (sm ? { coef: +sm.med.toFixed(4), disp: +sm.disp.toFixed(4) } : null) : (sp ? { coef: +sp.med.toFixed(4), disp: +sp.disp.toFixed(4) } : null),
    };
  }
  return skills;
}

/** Heal rate per (skillId, buffId): median implied rate over uncapped train heals, stat mode from the description. */
export function fitHeals(constants = F.C, { minN = 3 } = {}) {
  const { battles } = loadAll();
  const train = battles.filter((b) => !b.heldOut);
  const statLookup = buildStatLookup(train);
  const acc = new Map();
  for (const b of train) {
    walk(b, (t, e, i) => {
      if (e.name !== 'RecoverHeroSoldierNum') return;
      const inp = healInputs(t, e, i);
      if (!inp || inp.lifesteal) return;
      if (!acc.has(inp.key)) {
        const specs = F.parseHealSpecs(inp.desc);
        // no 治疗率 but "伤害的X%...恢复兵力": the heal is a share of the hit the healer just dealt
        const share = !specs.length && /伤害的\d+%[^。；]*恢复/.test(inp.desc ?? '');
        acc.set(inp.key, { name: inp.skillName, specs, mode: share ? 'share' : specs[0]?.mode ?? 'zl', xs: [], n: 0 });
      }
      const a = acc.get(inp.key); a.n++;
      if (inp.forbid || inp.actual <= 0 || inp.actual >= inp.wounded) return;
      if (a.mode === 'share') { const last = t.lastLossBy.get(inp.src.key); if (last > 0) a.xs.push(inp.actual / last); return; }
      if (Object.values(inp.stats).some((x) => x == null)) return;
      const H = (F.healBase(inp.stats, a.mode, constants) + constants.HEAL_TROOPS * inp.troops / 1000) * (1 + inp.healTaken);
      if (!(H > 0)) return;
      a.xs.push(inp.actual / H);
    }, { statLookup });
  }
  const heals = {};
  for (const [key, a] of acc) {
    if (a.xs.length < minN) { heals[key] = { name: a.name, rate: null, mode: a.mode, n: a.xs.length, nEvents: a.n }; continue; }
    const med = quant(a.xs, 0.5);
    let descRate = null;
    for (const d of a.specs) if (descRate == null || Math.abs(Math.log(d.rate / med)) < Math.abs(Math.log(descRate / med))) descRate = d.rate;
    heals[key] = { name: a.name, rate: +med.toFixed(4), mode: a.mode, n: a.xs.length, nEvents: a.n, disp: +quant(a.xs.map((c) => Math.abs(Math.log(Math.max(1e-6, c) / med))), 0.5).toFixed(4), descRate };
  }
  return heals;
}

/**
 * Skill-caused property changes: value = a + b * stat, per (skill, property, sign, target relation).
 * The influencing stat (none / 武力 / 智力 / 统率 / 先攻 / highest) is the one with the smallest train residual;
 * a stat is only kept when it beats the constant by a clear margin.
 */
export function fitProps({ minN = 4 } = {}) {
  const { battles } = loadAll();
  const train = battles.filter((b) => !b.heldOut);
  const statLookup = buildStatLookup(train);
  const st = loadStatic();
  const acc = new Map();
  for (const b of train) {
    walk(b, (t, e) => {
      if (!/^HeroPorperty(Set)?(Increase|Decrease)$/.test(e.name)) return;
      const inp = propEventInputs(t, e);
      if (!inp) return;
      if (!acc.has(inp.key)) acc.set(inp.key, { name: st.skillName(inp.skillId), rows: [] });
      acc.get(inp.key).rows.push({ v: inp.value, stats: inp.stats });
    }, { statLookup });
  }
  const props = {};
  for (const [key, a] of acc) {
    if (a.rows.length < minN) continue;
    let best = null;
    for (let mode = 0; mode <= 5; mode++) {
      const pts = a.rows.map((r) => ({ x: propStat(r.stats, mode), y: r.v })).filter((p) => p.x != null);
      if (pts.length < minN) continue;
      let A, B;
      if (mode === 0) { A = quant(pts.map((p) => p.y), 0.5); B = 0; }
      else {
        const n = pts.length, sx = pts.reduce((s, p) => s + p.x, 0), sy = pts.reduce((s, p) => s + p.y, 0), sxx = pts.reduce((s, p) => s + p.x * p.x, 0), sxy = pts.reduce((s, p) => s + p.x * p.y, 0);
        const den = n * sxx - sx * sx;
        if (Math.abs(den) < 1e-6) continue;
        B = (n * sxy - sx * sy) / den; A = (sy - B * sx) / n;
      }
      const res = pts.map((p) => Math.abs(A + B * p.x - p.y) / Math.max(1, Math.abs(p.y)));
      const med = quant(res, 0.5), p90 = quant(res, 0.9);
      const score = med + 0.25 * p90 + (mode ? 0.004 : 0); // small penalty for using a stat
      if (!best || score < best.score) best = { mode, a: A, b: B, med, p90, score, n: pts.length };
    }
    if (best) props[key] = { name: a.name, mode: best.mode, a: +best.a.toFixed(3), b: +best.b.toFixed(5), n: best.n, med: +best.med.toFixed(4), p90: +best.p90.toFixed(4) };
  }
  return props;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const skills = fitSkills();
  const heals = fitHeals();
  const props = fitProps();
  const out = { generated: 'fit.mjs on train split', constants: F.C, skills, heals, props };
  fs.writeFileSync(FITTED_PATH, JSON.stringify(out, null, 1));
  // outcome calibration of the forward engine (train battles only), stored for cli.mjs
  {
    const { loadModel } = await import('./model.mjs');
    const { simulateBattle, fitCalibration } = await import('./forward.mjs');
    const model = loadModel();
    const train = loadAll().battles.filter((b) => !b.heldOut);
    out.calibration = fitCalibration(train.map((b) => ({ actual: b.result, p: simulateBattle(b, model, 40).p })));
    fs.writeFileSync(FITTED_PATH, JSON.stringify(out, null, 1));
  }
  const rows = Object.entries(skills).sort((a, b) => b[1].nEvents - a[1].nEvents);
  console.log(`fitted ${rows.length} (skill, buff) damage sources -> ${FITTED_PATH}`);
  if (process.argv.includes('--heals')) for (const [k, v] of Object.entries(heals).sort((a, b) => b[1].nEvents - a[1].nEvents)) console.log(`${(v.name + ' ' + k).padEnd(30)} n=${String(v.nEvents).padStart(4)} mode=${v.mode} rate=${v.rate} ±${v.disp != null ? (v.disp * 100).toFixed(1) + '%' : '-'} desc=${v.descRate ?? '-'}`);
  else for (const [k, v] of rows.slice(0, 60)) console.log(`${(v.name + ' ' + k).padEnd(30)} ${String(v.skillType).padEnd(3)} n=${String(v.nEvents).padStart(4)} type=${String(v.type).padEnd(4)}(${v.typeSrc}) coef=${v.coef} ±${v.disp != null ? (v.disp * 100).toFixed(1) + '%' : '-'} desc=${v.descCoef ?? '-'}`);
}
