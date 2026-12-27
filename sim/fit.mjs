import { trainingSet } from './cohorts.mjs';
import fs from 'node:fs';
import { loadAll, loadStatic, LOSS_EVENTS, playsOldText } from './load.mjs';
import { walk, damageInputs, damageMultiplier, attackDefence, buildStatLookup, damageRule, healInputs, propEventInputs, propStat } from './replay.mjs';
import * as F from './engine/formulas.mjs';
import { FITTED_PATH } from './model.mjs';

const DAMAGE_RULES_TYPE = (a) => (a.phys.length + a.physAll.length === 0) !== (a.mag.length + a.magAll.length === 0) || a.ruleTyped;
const quant = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) * p)]; };
const RED_MIN_N = 8;

export function fitSkills(constants = F.C, { minN = 4 } = {}) {
  const { battles } = loadAll();
  const st = loadStatic();
  const train = battles.filter((b) => b.split === 'train');
  const statLookup = buildStatLookup(train);
  const acc = new Map();
  for (const b of train) {
    walk(b, (t, e, i) => {
      if (!LOSS_EVENTS.has(e.name) || e.name === 'SoldierNumLossNormal') return;
      const inp = damageInputs(t, e, i);
      if (!inp || playsOldText(b, inp.skillName)) return;
      if (!acc.has(inp.key)) acc.set(inp.key, { name: inp.skillName, skillType: inp.skillType, skillId: inp.skillId, buffId: inp.buffId, phys: [], mag: [], physAll: [], magAll: [], crit: { 1: 0, 2: 0 }, n: 0, byRed: { phys: {}, mag: {} } });
      const a = acc.get(inp.key);
      a.n++;
      if (inp.ctx.crit) a.crit[inp.ctx.crit.damageType] = (a.crit[inp.ctx.crit.damageType] ?? 0) + 1;
      const actual = inp.preChange ?? inp.lossBeforeAbsorb;
      if (inp.flags.includes('capped') && inp.preChange == null) return;
      if (inp.flags.some((f) => f === 'under' || f === 'share' || f === 'friendly')) return;
      const clean = !inp.flags.some((f) => f === 'crit' || f === 'resist' || f === 'weak');
      const rule = damageRule(inp);
      if (rule) { a.rule = true; if (rule.coef) a.ruleCoef = true; if (rule.direct) a.direct = true; }
      for (const type of rule?.type ? [rule.type(inp)] : ['phys', 'mag']) {
        const ad = attackDefence(inp, type, constants, rule);
        if (!ad) continue;
        const base = rule?.coef ? rule.coef(inp) * (type === 'mag' ? constants.MAG_SCALE : 1) : 1;
        if (!(base > 0)) continue;
        const m = damageMultiplier(inp, type, inp.skillType, constants, rule);
        const A2 = rule?.also ? rule.also.attack(inp) : null;
        if (rule?.also && A2 == null) continue;
        const sh = rule?.also ? rule.also.share : 0;
        const S1 = (F.scaledBase(ad.A, ad.D, inp.troops, constants, type) + (sh ? sh * F.scaledBase(A2, ad.D, inp.troops, constants, type) : 0)) * m.props * inp.counter;
        const fl = F.flat(inp.troops, constants, m.takenCat) * (constants.FLAT_COUNTER ? inp.counter : 1) * (1 + sh);
        const y = actual / m.hit;
        const raw = (constants.FLAT_COEF ? y / (S1 + fl) : (y - fl) / S1) / base;
        const c = raw / (rule?.ownRed ? 1 : F.redScale(inp.red, constants));
        if (!(c > 0) || !Number.isFinite(c)) continue;
        a[type + 'All'].push(c);
        if (clean) { a[type].push(c); if (!rule?.ownRed) (a.byRed[type][inp.red] ??= []).push(raw); }
      }
    }, { statLookup });
  }
  const skills = {};
  const redAcc = {};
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
    let s = type === 'phys' ? sp : type === 'mag' ? sm : null;
    const lv = type ? a.byRed[type] : {};
    if (s && (lv[0]?.length ?? 0) >= RED_MIN_N) {
      const c0 = quant(lv[0], 0.5);
      s = { ...s, med: c0 };
      for (const [L, xs] of Object.entries(lv)) if (Number(L) > 0) { const o = ((redAcc[a.skillId] ??= {})[L] ??= []); for (const x of xs) o.push(x / c0); }
    }
    let descCoef = null;
    if (s) for (const d of specs) if (descCoef == null || Math.abs(Math.log(d.coef / s.med)) < Math.abs(Math.log(descCoef / s.med))) descCoef = d.coef;
    const expect = !s ? null : a.ruleCoef ? 1 : descCoef != null ? descCoef * (type === 'mag' ? constants.MAG_SCALE : 1) : null;
    const ratio = expect ? s.med / expect : null;
    skills[key] = {
      name: a.name, skillType: a.skillType, type, typeSrc, rule: !!a.rule, direct: !!a.direct,
      expect: expect != null ? +expect.toFixed(4) : null, ratio: ratio != null ? +ratio.toFixed(4) : null,
      useText: ratio != null && Math.abs(ratio - 1) <= 0.03, coef: s ? +s.med.toFixed(4) : null, n: s?.n ?? 0, nEvents: a.n,
      disp: s ? +s.disp.toFixed(4) : null, descCoef, skillId: a.skillId, altType: type === 'phys' ? (sm ? { coef: +sm.med.toFixed(4), disp: +sm.disp.toFixed(4) } : null) : (sp ? { coef: +sp.med.toFixed(4), disp: +sp.disp.toFixed(4) } : null),
    };
  }
  for (const v of Object.values(skills)) {
    const t = redAcc[v.skillId]; if (!t) continue;
    for (const [L, xs] of Object.entries(t)) if (xs.length >= RED_MIN_N) (v.red ??= {})[L] = +quant(xs, 0.5).toFixed(4);
  }
  return skills;
}

function healMix(rows, spec, constants) {
  let xx = 0, xy = 0, yy = 0, xz = 0, yz = 0;
  for (const row of rows) {
    const part = (mode) => F.heal({ ...row, mode, rate: spec.rate * row.redScale }, constants);
    const x = part('zl'), y = part(spec.second), z = (row.actual - 0.5) / row.times;
    xx += x * x; xy += x * y; yy += y * y; xz += x * z; yz += y * z;
  }
  const det = xx * yy - xy * xy;
  if (det <= 0) return null;
  const a = +((xz * yy - yz * xy) / det).toFixed(2), b = +((yz * xx - xz * xy) / det).toFixed(2);
  return a > 0 && b > 0 ? { zl: a, [spec.second]: b } : null;
}

export function fitHeals(constants = F.C, { minN = 3 } = {}) {
  const { battles } = loadAll();
  const train = battles.filter((b) => b.split === 'train');
  const statLookup = buildStatLookup(train);
  const acc = new Map();
  for (const b of train) {
    walk(b, (t, e, i) => {
      if (e.name !== 'RecoverHeroSoldierNum') return;
      const inp = healInputs(t, e, i);
      if (!inp || inp.lifesteal || playsOldText(b, inp.skillName)) return;
      if (!acc.has(inp.key)) {
        const specs = F.parseHealSpecs(inp.desc);
        const share = !specs.length && /伤害的\d+%[^。；]*恢复/.test(inp.desc ?? '');
        acc.set(inp.key, { name: inp.skillName, specs, mode: share ? 'share' : specs[0]?.mode ?? 'zl', xs: [], rows: [], n: 0 });
      }
      const a = acc.get(inp.key); a.n++;
      if (inp.forbid || inp.actual <= 0 || inp.actual >= inp.wounded) return;
      const red = F.redScale(inp.red, constants);
      const actual = inp.actual / (inp.double ? 2 : 1);
      if (a.mode === 'share') { const last = t.lastLossBy.get(inp.src.key); if (last > 0) a.xs.push(actual / last / red); return; }
      if (Object.values(inp.stats).some((x) => x == null)) return;
      const H = F.healBase(inp.stats, a.mode, inp.troops, constants) * (1 + inp.healTaken);
      if (!(H > 0)) return;
      a.xs.push(actual / H / red);
      a.rows.push({ stats: inp.stats, troops: inp.troops, healTaken: inp.healTaken, redScale: red, actual: inp.actual, times: inp.double ? 2 : 1 });
    }, { statLookup });
  }
  const heals = {};
  for (const [key, a] of acc) {
    if (a.xs.length < minN) { heals[key] = { name: a.name, rate: null, mode: a.mode, n: a.xs.length, nEvents: a.n }; continue; }
    const med = quant(a.xs, 0.5);
    for (const spec of a.specs) {
      const mode = spec.second ? healMix(a.rows, spec, constants) : spec.mode;
      if (!mode) continue;
      const exact = a.rows.filter((row) => Math.ceil(row.times * F.heal({ ...row, mode, rate: spec.rate * row.redScale }, constants)) === row.actual).length;
      if (exact > a.rows.length / 2) {
        heals[key] = { name: a.name, rate: spec.rate, mode, n: a.rows.length, nEvents: a.n, exact, descRate: spec.rate };
        break;
      }
    }
    if (heals[key]) continue;
    let descRate = null;
    for (const d of a.specs) if (descRate == null || Math.abs(Math.log(d.rate / med)) < Math.abs(Math.log(descRate / med))) descRate = d.rate;
    heals[key] = { name: a.name, rate: +med.toFixed(4), mode: a.mode, n: a.xs.length, nEvents: a.n, disp: +quant(a.xs.map((c) => Math.abs(Math.log(Math.max(1e-6, c) / med))), 0.5).toFixed(4), descRate };
  }
  return heals;
}

const startsFear = (event, target) =>
  event?.name === 'BuffAdd' && (event.f.buffId === 90001 || event.f.buffId === 90008)
    && event.f.teamId === target.teamId && event.f.heroId === target.heroId;

function nominalGrant(t, i, inp, totals) {
  if (inp?.prop === F.PROP.EVADE && inp.sgn > 0) {
    const unit = 1 - t.prop(inp.tgt, F.PROP.EVADE) / 10000;
    return unit > 0.02 ? { v: inp.actual / unit / inp.red, stats: inp.stats } : null;
  }
  if (t.b.events[i].f.propertyId !== F.PROP.DMG_TAKEN) return null;
  const events = t.b.events, e = events[i], prev = events[i - 1];
  const h = t.hero(e.f.teamId, e.f.heroId);
  if (!h) return null;
  const positive = e.name.endsWith('Increase');
  const merged = prev?.name === 'BuffMerge' && prev.f.teamId === h.teamId && prev.f.heroId === h.heroId;
  const removed = prev?.name === 'BuffGone' && prev.f.teamId === h.teamId && prev.f.heroId === h.heroId;
  const fear = positive && startsFear(events[i + 1], h);
  const replacing = !positive && events[i + 1]?.f.propertyId === 13 && startsFear(events[i + 2], h);
  const name = inp && t.st.skillName(inp.skillId);
  const applied = positive
    ? fear || (!removed && (merged && ![2023036, 4029012].includes(prev.f.buffId) || ['国色', '决堰倾涛', '划湘分荆', '破阵驰围'].includes(name)))
    : !replacing && !removed && !(merged && prev.f.buffId === 3020012);
  const before = totals.get(h) ?? 0;
  if (positive === applied) totals.set(h, Math.max(0, before + (positive ? 1 : -1) * e.f.changePropertyValue / 10000));
  if (!applied || !inp || fear) return null;
  const unit = name === '国色' ? 1 : F.takenUnit(t.prop(h, 13) / 10000, before, positive);
  return unit > 0.02 ? { v: inp.actual / unit / inp.red, stats: inp.stats } : null;
}

function fitProperty(rows, minN) {
  let best = null;
  for (let mode = 0; mode <= 5; mode++) {
    const pts = rows.map((r) => ({ x: propStat(r.stats, mode), y: r.v })).filter((p) => p.x != null);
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
    const score = med + 0.25 * p90 + (mode ? 0.004 : 0);
    if (!best || score < best.score) best = { mode, a: A, b: B, med, p90, score, n: pts.length };
  }
  if (!best) return null;
  return { mode: best.mode, a: +best.a.toFixed(3), b: +best.b.toFixed(5), n: best.n, med: +best.med.toFixed(4), p90: +best.p90.toFixed(4) };
}

export function fitProps({ minN = 4 } = {}) {
  const { battles } = loadAll();
  const train = battles.filter((b) => b.split === 'train');
  const statLookup = buildStatLookup(train);
  const st = loadStatic();
  const acc = new Map();
  for (const b of train) {
    const totals = new Map();
    walk(b, (t, e, i) => {
      if (!/^HeroPorperty(Set)?(Increase|Decrease)$/.test(e.name)) return;
      const inp = propEventInputs(t, e);
      const grant = nominalGrant(t, i, inp, totals);
      if (!inp || playsOldText(b, st.skillName(inp.skillId))) return;
      if (!acc.has(inp.key)) acc.set(inp.key, { name: st.skillName(inp.skillId), rows: [], grants: [] });
      const data = acc.get(inp.key);
      data.rows.push({ v: inp.value, stats: inp.stats });
      if (grant) data.grants.push(grant);
    }, { statLookup });
  }
  const props = {};
  for (const [key, a] of acc) {
    if (a.rows.length < minN) continue;
    const fit = fitProperty(a.rows, minN);
    if (!fit) continue;
    props[key] = { name: a.name, ...fit };
    if (a.grants.length < minN) continue;
    const nominal = fitProperty(a.grants, minN);
    if (nominal && (nominal.mode !== fit.mode || nominal.a !== fit.a || nominal.b !== fit.b)) props[key].nominal = nominal;
  }
  return props;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const skills = fitSkills();
  const heals = fitHeals();
  const props = fitProps();
  const prev = fs.existsSync(FITTED_PATH) ? JSON.parse(fs.readFileSync(FITTED_PATH, 'utf8')) : {};
  const st = loadStatic();
  const counts = new Map(), training = new Map();
  const trainingRanks = { innate: {}, carried: {} };
  let trainedThrough = '';
  const train = loadAll().battles.filter((b) => b.split === 'train');
  for (const b of train) {
    const date = b.folder.slice(0, 10);
    if (date > trainedThrough) trainedThrough = date;
    const names = new Set();
    for (const side of b.sides) for (const hero of side.heroes) for (const skill of hero.skills) {
      if (playsOldText(b, skill.name)) continue;
      names.add(skill.name);
      const table = hero.skills[0] === skill ? trainingRanks.innate : trainingRanks.carried;
      const ranks = table[skill.name] ??= [];
      if (!ranks.includes(skill.red)) ranks.push(skill.red);
      if (!counts.has(skill.name)) counts.set(skill.name, new Map());
      const ids = counts.get(skill.name);
      ids.set(skill.id, (ids.get(skill.id) ?? 0) + 1);
    }
    for (const name of names) training.set(name, (training.get(name) ?? 0) + 1);
  }
  if (!trainedThrough) throw new Error('No training reports');
  for (const table of Object.values(trainingRanks)) for (const ranks of Object.values(table)) ranks.sort((a, b) => a - b);
  const fallback = new Map();
  for (const [id, card] of Object.entries(st.catalog.skills)) if (!fallback.has(card.name)) fallback.set(card.name, Number(id));
  const cardId = (name) => {
    const observed = [...(counts.get(name) ?? [])].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    return observed[0]?.[0] ?? fallback.get(name);
  };
  const skillIds = Object.fromEntries(Object.keys(st.db.skills).map((name) => [name, cardId(name)]).filter(([, id]) => id != null));
  const out = {
    generated: 'fit.mjs + calibrate.mjs on the train split', constants: F.C, skills, heals, props, skillIds,
    trainedThrough, trainingSet: trainingSet(train), training: Object.fromEntries([...training].sort()), trainingRanks,
    engine: prev.engine, calibration: prev.calibration,
  };
  fs.writeFileSync(FITTED_PATH, JSON.stringify(out, null, 1));
  const rows = Object.entries(skills).sort((a, b) => b[1].nEvents - a[1].nEvents);
  console.log(`fitted ${rows.length} (skill, buff) damage sources -> ${FITTED_PATH}`);
  if (process.argv.includes('--heals')) for (const [k, v] of Object.entries(heals).sort((a, b) => b[1].nEvents - a[1].nEvents)) console.log(`${(v.name + ' ' + k).padEnd(30)} n=${String(v.nEvents).padStart(4)} mode=${typeof v.mode === 'string' ? v.mode : JSON.stringify(v.mode)} rate=${v.rate} ${v.exact != null ? 'exact=' + v.exact + '/' + v.n : '±' + (v.disp != null ? (v.disp * 100).toFixed(1) + '%' : '-')} desc=${v.descRate ?? '-'}`);
  else for (const [k, v] of rows.slice(0, 60)) console.log(`${(v.name + ' ' + k).padEnd(30)} ${String(v.skillType).padEnd(3)} n=${String(v.nEvents).padStart(4)} type=${String(v.type).padEnd(4)}(${v.typeSrc}) coef=${v.coef} ±${v.disp != null ? (v.disp * 100).toFixed(1) + '%' : '-'} desc=${v.descCoef ?? '-'}`);
}
