// Game formulas shared by replay.mjs (teacher-forced checks) and engine.mjs (forward simulation).
// Every constant is fitted on the TRAIN split only (see fit.mjs / STATUS.md for evidence and status).
//
// Damage (兵刃 / 谋略), status: structure confirmed on normal attacks, constants fitted:
//   dmg = ( K0*(A+C)/(D+C) * [sqrt(min(troops, TROOP_CAP)) + EXC*max(0, A-D)] * coef * M * counter + coef * FLAT ) * hit
//   兵刃: A = 武力(attacker), D = 统率(victim)
//   谋略: A = 智力(attacker), D = MAG_DEF_ZL * 智力(victim) + (1 - MAG_DEF_ZL) * 统率(victim)
//   M     = (1 + p10 + p11|p12 [+ category bonus]) * (1 + p13 + p14|p15) * (1 + category taken)   (property ids, /10000)
//   FLAT  = F0 + F1 * troops / 1000   (not scaled by M)
//   hit   = crit * 抵御 * 虚弱 (observed per-hit outcomes)

export const C = {
  K0: 2.66,
  C: 167.4,
  EXC: 0.1242, // troop-independent term per point of attack above defence (replaces the old (1 + (A-D)/E) factor)
  TROOP_CAP: 9100, // troops above this add nothing to the sqrt term (absolute, not relative to starting troops)
  F0: 9.06,
  F1: 1.415,
  COUNTER_ADV: 1.152, // attacker troop type counters victim's (1>2>3>4>1)
  COUNTER_DIS: 0.853,
  MAG_DEF_ZL: 0.5,
  MAG_SCALE: 1.191, // 谋略 coefficient scale relative to the description percentage (兵刃 = 1)
  PEN_K: 1, // 破甲 / 看破: defence * (1 - PEN_K * pen)
  FLAT_COEF: 1, // 1 if the flat part is multiplied by the skill coefficient
  FLAT_COUNTER: 0, // 1 if the flat part is multiplied by the troop-type counter
  DEALT_MODE: 'catmul', // (1 + p10 + p11|p12) * (1 + category bonus p70|p63|p64); alternatives 'add' | 'mul'
  TAKEN_MODE: 'typeadd', // how p13 / p14|p15 / category reduction combine: 'typeadd' = (1+p13+p14)(1+cat) | 'semi' | 'add' | 'mul'
  // healing: amount = rate * (H(stats) + HEAL_TROOPS * healerTroops / 1000) * (1 + 受到治疗 p31), capped by the wounded pool
  HEAL_A: 1.41, HEAL_B: -71, // H = A * 智力 + B                          ("受智力影响")
  HEAL2_ZL: 0.698, HEAL2_TS: 0.898, HEAL2_B: -51.1, // H = ZL*智力 + TS*统率 + B ("受智力和统率影响")
  HEAL_TROOPS: 1.28,
  FORBID_HEAL: 0.3, // 断粮: heal * 0.3 (observed badlyHurtRatio 30)
  RESIST_ROUND: 0.75, // logged 抵御 rate minus this = mean real rate (the log rounds up)
  AMBUSH_SHARE: 0.5, // 伏兵 absorbs this share of a hit
  WOUND_RATE: 0.85, // share of each loss that becomes wounded (recoverable)
  STAT_K: 0.0011, // default "受X影响" law where no fit exists: text value * (1 + STAT_K * stat) (median slope of the fitted laws)
  RED_STEP: 0.03, // every 红度 level of a skill card raises its values (damage, heal, property amounts) by this share
  RED_ALLOC: 10, // every 红度 level of a hero adds this many allocation points to the base 50
};

/** Value scale of a skill card at a 红度 level. */
export function redScale(red, c = C) {
  return 1 + c.RED_STEP * (red ?? 0);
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
  NORMAL_DMG: 70, RESIST_LAYERS: 71, DOUBLE_RATE: 74, OPP_SEX_TAKEN: 122, HIT_RATE: 191,
};

/** Attack/defence ratio K0 * (A + C) / (D + C). */
export function statRatio(A, D, c = C) {
  return c.K0 * (A + c.C) / (D + c.C);
}

/**
 * Troop term: sqrt of the attacker's troops (flat above TROOP_CAP) plus a troop-independent bonus for attack
 * exceeding defence, EXC per point of (A - D).
 */
export function troopTerm(A, D, troops, c = C) {
  return Math.sqrt(Math.max(0, Math.min(troops, c.TROOP_CAP))) + c.EXC * Math.max(0, A - D);
}

/** Stat- and troop-driven part of a hit before coefficient and modifiers. */
export function scaledBase(A, D, troops, c = C) {
  return statRatio(A, D, c) * troopTerm(A, D, troops, c);
}

export function flat(troops, c = C) {
  return c.F0 + c.F1 * troops / 1000;
}

/** Troop-type counter: basicArmsId cycle 1>2>3>4>1. */
export function counter(attType, vicType, c = C) {
  const d = ((vicType - attType) % 4 + 4) % 4;
  return d === 1 ? c.COUNTER_ADV : d === 3 ? c.COUNTER_DIS : 1;
}

/**
 * Core damage formula (before integer rounding).
 * @param o.troops attacker troops, o.A attack stat, o.D defence stat, o.coef skill coefficient (1 = 100%),
 *        o.mult property modifiers (dealt * taken), o.counter troop-type factor,
 *        o.hit per-hit outcome multipliers (crit, 抵御, 虚弱) applied to the whole damage
 */
export function damage(o, c = C) {
  const scaled = scaledBase(o.A, o.D, o.troops, c) * o.coef * o.mult * (o.counter ?? 1);
  const fl = flat(o.troops, c) * (c.FLAT_COEF ? o.coef : 1) * (c.FLAT_COUNTER ? (o.counter ?? 1) : 1);
  return (scaled + fl) * (o.hit ?? 1);
}

/**
 * Property-modifier part of the damage multiplier.
 * m: { dealt: p10, dealtType: p11|p12, dealtCat: p70|p63|p64, taken: p13, takenType: p14|p15, takenCat: p27|p29|p28 } (fractions)
 * Composition (see STATUS.md): additive inside the damage-type group (general + 兵刃|谋略), multiplicative with the
 * skill-category group. Fitted for the taken side on normal attacks; the dealt-side category bonus is a hypothesis.
 */
export function propMultiplier(m, c = C) {
  const dealt = c.DEALT_MODE === 'mul' ? (1 + m.dealt) * (1 + m.dealtType) * (1 + m.dealtCat) : c.DEALT_MODE === 'catmul' ? (1 + m.dealt + m.dealtType) * (1 + m.dealtCat) : 1 + m.dealt + m.dealtType + m.dealtCat;
  const taken = c.TAKEN_MODE === 'mul' ? (1 + m.taken) * (1 + m.takenType) * (1 + m.takenCat) : c.TAKEN_MODE === 'add' ? 1 + m.taken + m.takenType + m.takenCat
    : c.TAKEN_MODE === 'semi' ? (1 + m.taken) * (1 + m.takenType + m.takenCat) : (1 + m.taken + m.takenType) * (1 + m.takenCat);
  return Math.max(0, dealt) * Math.max(0, taken);
}

export function magDefence(zl, ts, c = C) {
  return c.MAG_DEF_ZL * zl + (1 - c.MAG_DEF_ZL) * ts;
}

/**
 * Defence stat for a damage type. 破甲 (pen on 兵刃) ignores that share of 统率; 看破 (pen on 谋略) ignores that share
 * of 智力 only, the 统率 half of the 谋略 defence is untouched.
 */
export function defence(type, zl, ts, pen = 0, c = C) {
  const k = 1 - c.PEN_K * Math.min(1, Math.max(0, pen));
  return type === 'phys' ? ts * k : magDefence(zl * k, ts, c);
}

/** Parse "造成X%兵刃/谋略伤害" from a description: list of {coef, type}. Used as fallback and by the engine. */
export function parseDamageSpecs(desc) {
  const out = [];
  if (!desc) return out;
  const re = /(\d+(?:\.\d+)?)%\s*(?:的)?(?:无视统率的|无视智力的)?(兵刃和谋[略酪]|兵刃|谋[略酪])?伤害(?!降低|提升|减少)/g;
  let m;
  while ((m = re.exec(desc))) {
    // skip "伤害提升X%" style matches preceded by 提升/降低
    const before = desc.slice(Math.max(0, m.index - 6), m.index);
    if (/(提升|降低|减少|增加)$/.test(before)) continue;
    const type = !m[2] ? 'auto' : m[2].startsWith('兵刃和') ? 'both' : m[2] === '兵刃' ? 'phys' : 'mag';
    out.push({ coef: Number(m[1]) / 100, type });
  }
  return out;
}

/** Healing base H(stats) for a stat mode: 'zl' | 'zlts' | 'max' (highest of the four stats, same law as 智力). */
export function healBase(stats, mode, c = C) {
  if (mode === 'zlts') return c.HEAL2_ZL * stats.zl + c.HEAL2_TS * stats.ts + c.HEAL2_B;
  const x = mode === 'max' ? Math.max(stats.wl, stats.zl, stats.ts, stats.xg) : stats.zl;
  return c.HEAL_A * x + c.HEAL_B;
}

export function heal({ rate, stats, mode, healTaken = 0, troops }, c = C) {
  return rate * Math.max(0, healBase(stats, mode, c) + c.HEAL_TROOPS * troops / 1000) * (1 + healTaken);
}

/** Parse heal clauses "治疗率X%，受…影响" from a description: [{rate, mode}]. */
export function parseHealSpecs(desc) {
  const out = [];
  if (!desc) return out;
  const re = /治疗率(?:为)?[:：]?(\d+(?:\.\d+)?)%[，,]?\s*受?([^）)。；]*)/g;
  let m;
  while ((m = re.exec(desc))) out.push({ rate: Number(m[1]) / 100, mode: /统率/.test(m[2]) && /智力/.test(m[2]) ? 'zlts' : /最高属性/.test(m[2]) ? 'max' : 'zl' });
  return out;
}
