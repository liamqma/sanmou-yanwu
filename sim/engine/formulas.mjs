export const C = {
  K0: 2.61,
  C: 171,
  EXC: 0.111,
  EXC_DEF: 0.6,
  EXC_OFFSET: 16,
  MAG_EXC_OFFSET: 26,
  EXC_RAMP: 191,
  TROOP_CAP: 9025,
  F0: 8.65,
  F1: 1.61,
  COUNTER_ADV: 1.152,
  COUNTER_DIS: 0.853,
  MAG_DEF_ZL: 0.5,
  MAG_SCALE: 1.2,
  PEN_K: 1,
  FLAT_COEF: 1,
  FLAT_COUNTER: 0,
  DEALT_MODE: 'catmul',
  DEALT_FLOOR: 0.05,
  TAKEN_MODE: 'typeadd',
  HEAL2_ZL: 0.698, HEAL2_TS: 0.898, HEAL2_B: -51.1,
  HEAL_TROOPS: 1.28,
  FORBID_HEAL: 0.3,
  RESIST_ROUND: 0.5,
  AMBUSH_SHARE: 0.5,
  WOUND_RATE: 0.85,
  STAT_K: 0.0011,
  RED_STEP: 0.03,
  RED_ALLOC: 10,
  GRADE_DEALT: 0.01, GRADE_TAKEN: 0.01,
  RED_ATTACK: 3, RED_DEFENCE: 6,
  LEVEL_MODE: 'mul',
};

export function redScale(red, c = C) {
  return 1 + c.RED_STEP * (red ?? 0);
}

export function levelDealt(h, c = C) {
  return c.GRADE_DEALT * (h?.grade ?? 0);
}

export function levelTaken(h, c = C) {
  return c.GRADE_TAKEN * (h?.grade ?? 0);
}

export const PROP = {
  WL: 1, ZL: 2, TS: 3, XG: 4,
  DMG_DEALT: 10, PHYS_DEALT: 11, MAG_DEALT: 12,
  DMG_TAKEN: 13, PHYS_TAKEN: 14, MAG_TAKEN: 15,
  NORMAL_TAKEN: 27, PURSUIT_TAKEN: 28, ACTIVE_TAKEN: 29,
  HEAL_TAKEN: 31,
  CRIT_RATE: 35, MAGCRIT_RATE: 36, CRIT_DMG: 37, MAGCRIT_DMG: 38,
  EVADE: 42, ARMOR_PEN: 48, MAG_PEN: 49,
  ACTIVE_RATE: 52, LIFESTEAL_PHYS: 56, LIFESTEAL_MAG: 57,
  ACTIVE_DMG: 63, PURSUIT_DMG: 64, PURSUIT_RATE: 65,
  NORMAL_DMG: 70, RESIST_LAYERS: 71, COUNTER_DMG: 72, COUNTER_RATE: 73, DOUBLE_RATE: 74, OPP_SEX_TAKEN: 122, COMMAND_DMG: 184, PASSIVE_DMG: 190, HIT_RATE: 191,
};

export function takenUnit(net, exposure, positive) {
  return Math.max(0, positive ? 1 - exposure : 1 + net - exposure);
}

export function dealtCategory(cat, executor, owner) {
  if (cat === 'normal') return executor(PROP.NORMAL_DMG);
  if (cat === '主动') return executor(PROP.ACTIVE_DMG);
  if (cat === '追击') return executor(PROP.PURSUIT_DMG);
  if (cat === '指挥') return owner(PROP.COMMAND_DMG);
  if (cat === '被动') return owner(PROP.PASSIVE_DMG);
  return 0;
}

export function takenCategory(cat, victim) {
  if (cat === 'normal') return victim(PROP.NORMAL_TAKEN);
  if (cat === '主动') return victim(PROP.ACTIVE_TAKEN);
  if (cat === '追击') return victim(PROP.PURSUIT_TAKEN);
  return 0;
}

export function statRatio(A, D, c = C, { attackRed = 0, defenceRed = 0 } = {}) {
  return c.K0 * (A + c.C + c.RED_ATTACK * attackRed) / (D + c.C + c.RED_DEFENCE * defenceRed);
}

export function troopTerm(A, D, troops, c = C, type = 'phys') {
  const offset = type === 'mag' ? c.MAG_EXC_OFFSET : c.EXC_OFFSET;
  const excess = Math.max(0, A - c.EXC_DEF * D - offset);
  const bonus = c.EXC * excess * Math.min(1, excess / c.EXC_RAMP);
  return Math.sqrt(Math.max(0, Math.min(troops, c.TROOP_CAP))) + bonus;
}

export function scaledBase(A, D, troops, c = C, hit = {}) {
  return statRatio(A, D, c, hit) * troopTerm(A, D, troops, c, hit.type);
}

export function flat(troops, c = C, takenCat = 0) {
  return (c.F0 + c.F1 * troops / 1000) * (1 + takenCat);
}

export function ambushAbsorption(damage, pool, c = C) {
  return Math.min(pool, Math.floor(damage * c.AMBUSH_SHARE));
}

export function counter(attType, vicType, c = C, ignoreDisadvantage = false, ignoreAdvantage = false) {
  const d = ((vicType - attType) % 4 + 4) % 4;
  if (d === 1 && !ignoreAdvantage) return c.COUNTER_ADV;
  if (d === 3 && !ignoreDisadvantage) return c.COUNTER_DIS;
  return 1;
}

export function damage(o, c = C) {
  const scaled = scaledBase(o.A, o.D, o.troops, c, o) * o.coef * o.mult * (o.counter ?? 1);
  const fl = flat(o.troops, c, o.takenCat) * (c.FLAT_COEF ? o.coef : 1) * (c.FLAT_COUNTER ? (o.counter ?? 1) : 1);
  return (scaled + fl) * (o.hit ?? 1);
}

export function resolveHit(raw, factor, beforeChange = false) {
  const amount = Math.ceil(raw) * factor;
  return beforeChange ? amount : Math.ceil(amount);
}

export function propMultiplier(m, c = C) {
  const floor = (x) => Math.max(c.DEALT_FLOOR, x);
  const lvD = m.levelDealt ?? 0, lvT = m.levelTaken ?? 0;
  if (c.LEVEL_MODE === 'add') m = { ...m, dealt: m.dealt + lvD, taken: m.taken - lvT };
  const dealt = c.DEALT_MODE === 'mul' ? floor((1 + m.dealt) * (1 + m.dealtType)) * (1 + m.dealtCat) : c.DEALT_MODE === 'catmul' ? floor(1 + m.dealt + m.dealtType) * (1 + m.dealtCat) : floor(1 + m.dealt + m.dealtType + m.dealtCat);
  const combined = 1 + m.taken + m.takenType + 0.4 * m.taken * m.takenType;
  const taken = c.TAKEN_MODE === 'mul' ? (1 + m.taken) * (1 + m.takenType) * (1 + m.takenCat) : c.TAKEN_MODE === 'add' ? 1 + m.taken + m.takenType + m.takenCat
    : c.TAKEN_MODE === 'semi' ? (1 + m.taken) * (1 + m.takenType + m.takenCat) : combined * (1 + m.takenCat);
  const lv = c.LEVEL_MODE === 'add' ? 1 : (1 + lvD) * (1 - lvT);
  return Math.max(0, dealt) * Math.max(0, taken) * lv;
}

export function magDefence(zl, ts, c = C) {
  return c.MAG_DEF_ZL * zl + (1 - c.MAG_DEF_ZL) * ts;
}

export function defence(type, zl, ts, pen = 0, c = C) {
  const k = 1 - c.PEN_K * Math.min(1, Math.max(0, pen));
  return type === 'phys' ? ts * k : magDefence(zl * k, ts, c);
}

export function parseDamageSpecs(desc) {
  const out = [];
  if (!desc) return out;
  const re = /(\d+(?:\.\d+)?)%\s*(?:的)?(?:无视统率的|无视智力的)?(兵刃和谋[略酪]|兵刃|谋[略酪])?伤害(?!降低|提升|减少)/g;
  let m;
  while ((m = re.exec(desc))) {
    const before = desc.slice(Math.max(0, m.index - 6), m.index);
    if (/(提升|降低|减少|增加)$/.test(before)) continue;
    const type = !m[2] ? 'auto' : m[2].startsWith('兵刃和') ? 'both' : m[2] === '兵刃' ? 'phys' : 'mag';
    out.push({ coef: Number(m[1]) / 100, type });
  }
  return out;
}

export function healBase(stats, mode, troops, c = C) {
  if (mode === 'zlts') return Math.max(0, c.HEAL2_ZL * stats.zl + c.HEAL2_TS * stats.ts + c.HEAL2_B + c.HEAL_TROOPS * troops / 1000);
  const x = mode === 'max' ? Math.max(stats.wl, stats.zl, stats.ts, stats.xg) : stats[mode];
  return 90 + 0.0025704 * (Math.max(20, x) + 10) ** 2 + 1.8 * troops ** 0.3;
}

export function heal({ rate, stats, mode, healTaken = 0, troops }, c = C) {
  const part = (stat) => Math.ceil(rate * healBase(stats, stat, troops, c) * (1 + healTaken));
  if (typeof mode === 'object') return Object.entries(mode).reduce((sum, [stat, weight]) => sum + weight * part(stat), 0);
  return part(mode);
}

export const healMode = (text) => /统率/.test(text) && /智力/.test(text) ? 'zlts' : /最高属性/.test(text) ? 'max' : /武力/.test(text) ? 'wl' : 'zl';

export function parseHealSpecs(desc) {
  const out = [];
  if (!desc) return out;
  const re = /治疗率(?:为)?[:：]?(\d+(?:\.\d+)?)%[，,]?\s*受?([^）)。；]*)/g;
  let m;
  while ((m = re.exec(desc))) {
    const mode = healMode(m[2]);
    const second = mode === 'zlts' ? 'ts' : /智力.*先攻/.test(m[2]) ? 'xg' : null;
    out.push({ rate: Number(m[1]) / 100, mode, second });
  }
  return out;
}
