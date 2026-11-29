// Teacher-forced replay: walk a report's events, maintain the battle state, and at every point where the
// outcome is deterministic given (state, observed random choices) predict it and compare with the report.
//
// State tracking uses only what the game logged (property events carry absolute results; troop events carry
// result troop counts). A prediction never reads the value it predicts.
import { loadStatic, LOSS_EVENTS } from './load.mjs';
import * as F from '../web/src/sim/formulas.mjs';
import { DAMAGE_RULES, TAKEN_RULES, UNDER_RULES, DEALT_BUFF_RULES, TAKEN_BUFF_RULES, isFemale } from '../web/src/sim/skills.mjs';

export const hkey = (teamId, heroId) => `${Number(teamId)}_${heroId}`;

const PROP_EVENTS = new Set(['HeroPorpertyIncrease', 'HeroPorpertyDecrease', 'HeroPorpertySetIncrease', 'HeroPorpertySetDecrease']);
const sign = (name) => (name.endsWith('Increase') ? 1 : -1);

/** First-event prescan: initial value of every (hero, property) = result -/+ change of its first event. */
export function prescanInitialProps(b) {
  const init = new Map(); // `${hkey}|${prop}` -> value
  for (const e of b.events) {
    if (PROP_EVENTS.has(e.name)) {
      const k = `${hkey(e.f.teamId, e.f.heroId)}|${e.f.propertyId}`;
      if (!init.has(k)) init.set(k, e.f.resultPropertyValue - sign(e.name) * e.f.changePropertyValue);
    } else if (e.name === 'HeroPropertyUnChanged') {
      const k = `${hkey(e.f.teamId, e.f.heroId)}|${e.f.propertyId}`;
      if (!init.has(k)) init.set(k, e.f.resultPropertyValue);
    }
  }
  return init;
}

/**
 * Base-stat lookup for stats a battle never logs (no country buff and no stat event for that hero).
 * Built from the given battles' own setup data (lineup inputs, not outcomes).
 */
export function buildStatLookup(battles) {
  const byTeamHero = new Map(), byHero = new Map();
  for (const b of battles) {
    const init = prescanInitialProps(b);
    for (const s of b.sides) for (const h of s.heroes) {
      for (let p = 1; p <= 4; p++) {
        const v = init.get(`${hkey(s.teamId, h.heroId)}|${p}`);
        if (v == null) continue;
        const k1 = `${s.teamId}_${h.heroId}|${p}`, k2 = `${h.heroId}|${p}`;
        if (!byTeamHero.has(k1)) byTeamHero.set(k1, new Map());
        byTeamHero.get(k1).set(v, (byTeamHero.get(k1).get(v) ?? 0) + 1);
        if (!byHero.has(k2)) byHero.set(k2, new Map());
        byHero.get(k2).set(v, (byHero.get(k2).get(v) ?? 0) + 1);
      }
    }
  }
  const mode = (m) => [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return {
    get(teamId, heroId, p) {
      const a = byTeamHero.get(`${teamId}_${heroId}|${p}`); if (a) return { v: mode(a), src: 'same-player' };
      const c = byHero.get(`${heroId}|${p}`); if (c) return { v: mode(c), src: 'same-hero' };
      return null;
    },
  };
}

const DB_STAT = { 1: 'wl', 2: 'zl', 3: 'ts', 4: 'xg' };

export class Tracker {
  constructor(b, opts = {}) {
    this.b = b;
    this.st = loadStatic();
    this.statLookup = opts.statLookup ?? null;
    this.round = 0;
    this.actor = null;
    this.heroes = new Map();
    this.initProps = prescanInitialProps(b);
    this.issues = []; // state-tracking inconsistencies (not prediction errors)
    const stats = b.statistics?.staticsRecords ?? {};
    b.sides.forEach((s, si) => {
      for (const h of s.heroes) {
        const k = hkey(s.teamId, h.heroId);
        const start = stats[k]?.['0']?.troop_num ?? h.originTroops;
        this.heroes.set(k, {
          key: k, teamId: s.teamId, heroId: h.heroId, name: h.name, side: si, slot: h.slot, position: h.position,
          troopType: h.troopType, camp: h.camp, skills: h.skills, meta: h,
          startTroops: start, troops: start, wounded: 0,
          prop: new Map(), buffs: new Map(), alive: start > 0, acted: 0, statSrc: {},
        });
      }
    });
    this.stack = []; // ancestor chain by tab
    this.roundBlocks = new Map(); // `${attackerKey}|${skillKey}` -> parent event indices this round (trigger order)
    this.blockHits = new Map(); // `${parentIdx}|${victimKey}|${skillKey}` -> hits so far in that block
    this.teamHeal = [0, 0]; // cumulative healing received per side
    this.lastLossBy = new Map(); // attacker key -> size of the last loss it caused (传递伤害 source)
    this.lastLossOf = new Map(); // victim key -> size of the last loss it took
  }

  hero(teamId, heroId) { return this.heroes.get(hkey(teamId, heroId)); }

  /** Property value; falls back to the prescanned initial value, then to dflt. */
  prop(h, id, dflt = 0) {
    if (h.prop.has(id)) return h.prop.get(id);
    const k = `${h.key}|${id}`;
    if (this.initProps.has(k)) return this.initProps.get(k);
    return dflt;
  }
  propObserved(h, id) { return h.prop.has(id) || this.initProps.has(`${h.key}|${id}`); }

  /** Stat (1..4) in game units (e.g. 219.5). Unobserved stats fall back to the lookup, then the database. */
  stat(h, id) {
    if (this.propObserved(h, id)) { h.statSrc[id] = 'battle'; return this.prop(h, id) / 10000; }
    const l = this.statLookup?.get(h.teamId, h.heroId, id);
    if (l) { h.statSrc[id] = l.src; return l.v / 10000; }
    const db = h.meta.dbStats;
    if (db?.[DB_STAT[id]] != null) {
      // never observed anywhere: database value, plus the usual allocation (50 points on the hero's top stat:
      // 136 of 183 observed (player, hero) pairs in train do exactly that)
      const top = [1, 2, 3, 4].reduce((a, k) => (db[DB_STAT[k]] > db[DB_STAT[a]] ? k : a), 1);
      h.statSrc[id] = 'db';
      return db[DB_STAT[id]] + (id === top ? 50 + F.C.RED_ALLOC * (h.meta.red ?? 0) : 0);
    }
    h.statSrc[id] = 'none';
    return null;
  }

  parent() { return this.stack[this.stack.length - 1] ?? null; }

  /** Apply one event to the state. Call AFTER predictions for that event were made. */
  apply(e) {
    const f = e.f;
    switch (e.name) {
      case 'BattleRound': this.round = f.round; this.actor = null; this.roundBlocks.clear(); this.blockHits.clear(); break;
      case 'BattleStartAct': { this.actor = this.hero(f.teamId, f.heroId); if (this.actor) this.actor.acted++; break; }
      case 'BattleRoundActionEnd': this.actor = null; break;
      case 'HeroPorpertyIncrease': case 'HeroPorpertyDecrease': case 'HeroPorpertySetIncrease': case 'HeroPorpertySetDecrease': {
        const h = this.hero(f.teamId, f.heroId); if (!h) break;
        const prev = this.prop(h, f.propertyId);
        const exp = prev + sign(e.name) * f.changePropertyValue;
        if (Math.abs(exp - f.resultPropertyValue) > 1) this.issues.push({ i: e.i, kind: 'prop-chain', hero: h.name, prop: f.propertyId, prev, change: sign(e.name) * f.changePropertyValue, result: f.resultPropertyValue });
        h.prop.set(f.propertyId, f.resultPropertyValue);
        if (f.propertyId <= 4 && sign(e.name) > 0) h.lastStatUp = f.propertyId;
        if (f.propertyId <= 4 && sign(e.name) < 0) h.statDownRound = this.round;
        break;
      }
      case 'HeroPropertyUnChanged': { const h = this.hero(f.teamId, f.heroId); if (h) h.prop.set(f.propertyId, f.resultPropertyValue); break; }
      case 'SoldierNumLossNormal': case 'SoldierNumLossByHeroSkill': case 'SoldierNumLossByBuff': {
        const h = this.hero(f.teamId, e.name === 'SoldierNumLossNormal' ? f.heroId : f.targetHeroId); if (!h) break;
        if (h.troops - f.changeSoldierNum !== f.resultSoldierNum) this.issues.push({ i: e.i, kind: 'troop-chain', hero: h.name, prev: h.troops, change: -f.changeSoldierNum, result: f.resultSoldierNum });
        h.troops = f.resultSoldierNum; h.wounded = f.woundSoldierNum;
        { const src = e.name === 'SoldierNumLossNormal' ? hkey(f.srcTeamId, f.srcHeroId) : e.name === 'SoldierNumLossByHeroSkill' ? hkey(f.team2Id, f.heroId) : hkey(f.damageSourceTeamId, f.damageSourceHeroId); this.lastLossBy.set(src, f.changeSoldierNum); this.lastLossOf.set(h.key, f.changeSoldierNum); }
        break;
      }
      case 'RecoverHeroSoldierNum': {
        const h = this.hero(f.teamId, f.heroId); if (!h) break;
        if (h.troops + f.changeSoldierNum !== f.resultSoldierNum) this.issues.push({ i: e.i, kind: 'troop-chain', hero: h.name, prev: h.troops, change: f.changeSoldierNum, result: f.resultSoldierNum });
        h.troops = f.resultSoldierNum; h.wounded = f.woundSoldierNum;
        this.teamHeal[h.side] += f.changeSoldierNum;
        break;
      }
      case 'TroopNumAdd': case 'TroopNumReduce': { const h = this.hero(f.teamId, f.heroId); if (h) h.troops = f.resultNum; break; }
      case 'BattleHeroSolderNumToZero': { const h = this.hero(f.teamId, f.heroId); if (h) { h.alive = false; h.deadRound = this.round; } break; }
      case 'BuffAdd': { const h = this.hero(f.teamId, f.heroId); if (h) h.buffs.set(f.buffId, { src: hkey(f.srcTeamId, f.srcHeroId), skillId: f.skillId, stacks: 1, round: this.round }); break; }
      case 'BuffRefresh': { const h = this.hero(f.teamId, f.heroId); if (h) { const x = h.buffs.get(f.buffId); if (x) x.round = this.round; else h.buffs.set(f.buffId, { src: hkey(f.srcTeamId, f.srcHeroId), skillId: null, stacks: 1, round: this.round }); } break; }
      case 'BuffMerge': { const h = this.hero(f.teamId, f.heroId); if (h) { const x = h.buffs.get(f.buffId) ?? { src: null, skillId: null, round: this.round }; x.stacks = f.curNum; x.max = f.totalNum; h.buffs.set(f.buffId, x); } break; }
      case 'BuffGone': { const h = this.hero(f.teamId, f.heroId); if (h) { h.buffs.delete(f.buffId); if (h.ambushBuff === f.buffId) h.ambush = 0; } break; }
      // 伏兵 pool (fightPropId 6): remaining amount, and the amount absorbed by the last hit
      case 'BuffAttrChange': { const h = this.hero(f.teamId, f.heroId); if (h && f.fightPropId === 6) { h.ambush = f.resultValue / 10000; h.ambushBuff = f.buffId; if (f.changeValue < 0) h.lastAbsorb = -f.changeValue / 10000; } break; }
      default: break;
    }
  }

  enter(e) { while (this.stack.length && this.stack[this.stack.length - 1].tab >= e.tab) this.stack.pop(); }
  leave(e) { this.stack.push(e); }
}

/** Generic walk: cb(tracker, event, index) is called BEFORE the event is applied. */
export function walk(b, cb, opts) {
  const t = new Tracker(b, opts);
  const ev = b.events;
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i];
    t.enter(e);
    cb(t, e, i);
    t.apply(e);
    t.leave(e);
  }
  return t;
}

// ---------- damage-event context ----------
const MOD_EVENTS = new Set(['FatalEffect', 'ResistEffect', 'DamageChange', 'ForbidDamage', 'UnderDamage', 'DoShareDamage', 'CauseFuncProp', 'EvadeDamageSuccess']);

/**
 * Modifier events the game logs immediately before a damage event: previous siblings (same tab) that are
 * modifier events, 抵御-layer bookkeeping, or skill blocks whose only content is a DamageChange.
 */
export function damageContext(b, i) {
  const ev = b.events; const e = ev[i];
  const ctx = { crit: null, resist: null, damageChange: [], forbidDamage: null, underDamage: null, share: false };
  let j = i - 1;
  while (j >= 0) {
    // find previous sibling s (same tab); events between are its subtree
    let s = j;
    while (s >= 0 && ev[s].tab > e.tab) s--;
    if (s < 0 || ev[s].tab < e.tab) break;
    const p = ev[s];
    const sub = ev.slice(s + 1, j + 1);
    if (p.name === 'FatalEffect') ctx.crit = p.f;
    else if (p.name === 'ResistEffect') ctx.resist = p.f;
    else if (p.name === 'DamageChange') ctx.damageChange.unshift({ ...p.f, skillId: null });
    else if (p.name === 'ForbidDamage') ctx.forbidDamage = p.f;
    else if (p.name === 'UnderDamage') ctx.underDamage = p.f;
    else if (p.name === 'DoShareDamage') ctx.share = true;
    else if ((p.name === 'HeroPorpertyDecrease' || p.name === 'HeroPropertyUnChanged') && p.f.propertyId === 71) { /* 抵御 layer consumed */ }
    else if (p.name === 'BuffAttrChange') { /* 伏兵 pool bookkeeping (tracked in the state, not read here) */ }
    else if (p.name === 'DoTargetSkillTargetBuff' && sub.some((x) => x.name === 'DamageChange')) {
      for (const x of sub) if (x.name === 'DamageChange') ctx.damageChange.unshift({ ...x.f, skillId: p.f.skillId, buffId: p.f.buffId });
    } else break;
    j = s - 1;
  }
  return ctx;
}

export function damageParties(t, e) {
  const f = e.f;
  if (e.name === 'SoldierNumLossNormal') { const a = t.hero(f.srcTeamId, f.srcHeroId); return { victim: t.hero(f.teamId, f.heroId), attacker: a, credited: a, skillId: 0, buffId: null }; }
  if (e.name === 'SoldierNumLossByHeroSkill') { const a = t.hero(f.team2Id, f.heroId); return { victim: t.hero(f.teamId, f.targetHeroId), attacker: a, credited: a, skillId: f.skillId, buffId: null }; }
  const credited = t.hero(f.srcTeamId, f.heroId);
  return { victim: t.hero(f.teamId, f.targetHeroId), attacker: t.hero(f.damageSourceTeamId, f.damageSourceHeroId) ?? credited, credited, skillId: f.skillId, buffId: f.buffId };
}

export const skillKey = (skillId, buffId) => `${skillId}|${buffId ?? ''}`;
/** 红度 of the skill card a hero carries (0 when the hero does not carry it, e.g. a granted skill). */
export const skillRed = (h, skillId) => h?.skills.find((k) => k.id === skillId)?.red ?? 0;

/**
 * Everything the damage formula needs for one loss event, from tracked state + observed random outcomes.
 * Returns null when a party is unknown.
 */
export function damageInputs(t, e, i) {
  const { victim, attacker, credited, skillId, buffId } = damageParties(t, e);
  if (!victim || !attacker) return null;
  const ctx = damageContext(t.b, i);
  const st = t.st;
  const kind = e.name === 'SoldierNumLossNormal' ? 'normal' : e.name === 'SoldierNumLossByHeroSkill' ? 'skill' : 'buff';
  const info = kind === 'normal' ? { name: '普攻', type: null } : st.skillInfo(skillId);
  const P = (h, id) => t.prop(h, id) / 10000;
  const flags = [];
  if (ctx.crit) flags.push('crit');
  if (ctx.resist) flags.push('resist');
  if (ctx.forbidDamage) flags.push('weak');
  if (ctx.underDamage) flags.push('under');
  if (ctx.share) flags.push('share');
  if (ctx.damageChange.length) flags.push('dmgchange');
  if (attacker.side === victim.side) flags.push('friendly');
  if (attacker !== credited) flags.push('proxy');
  if ((victim.ambush ?? 0) > 0 && attacker.side !== victim.side) flags.push('ambush');
  const actual = e.f.changeSoldierNum;
  if (actual >= victim.troops) flags.push('capped');
  // 援护 (UnderDamage): the hit is computed against the ORIGINAL target, then the protector takes it (reduced)
  const defender = (ctx.underDamage && t.hero(ctx.underDamage.applyTeamId, ctx.underDamage.applyHeroId)) || victim;
  // actual value to compare with: the pre-DamageChange integer when the game logged one
  const preChange = ctx.damageChange.length ? (ctx.damageChange[0].resultNum - ctx.damageChange[0].changeNum) / 1000 : null;
  const key0 = kind === 'normal' ? 'normal' : skillKey(skillId, buffId);
  // trigger index: how many earlier blocks (parent events) of this skill the attacker had this round;
  // hit index: how many earlier hits this victim took inside the current block
  const parIdx = t.parent()?.i ?? 0;
  const bk = `${attacker.key}|${key0}`;
  if (!t.roundBlocks.has(bk)) t.roundBlocks.set(bk, []);
  const blocks = t.roundBlocks.get(bk);
  if (!blocks.includes(parIdx)) blocks.push(parIdx);
  const hk = `${parIdx}|${victim.key}|${key0}`;
  const hitIndex = t.blockHits.get(hk) ?? 0;
  t.blockHits.set(hk, hitIndex + 1);
  // seq: how many earlier hits of this source the block already holds, on any victim
  const sk = `${parIdx}||${key0}`;
  const seq = t.blockHits.get(sk) ?? 0;
  t.blockHits.set(sk, seq + 1);
  return {
    t, trigIndex: blocks.indexOf(parIdx), hitIndex, seq, red: skillRed(credited, skillId),
    kind, skillId, buffId, key: kind === 'normal' ? 'normal' : skillKey(skillId, buffId), skillName: info.name, skillType: info.type,
    attacker, credited, victim, ctx, flags, actual, preChange,
    troops: attacker.troops, victimTroops: victim.troops,
    a: { wl: t.stat(attacker, 1), zl: t.stat(attacker, 2), ts: t.stat(attacker, 3), xg: t.stat(attacker, 4) },
    defender,
    v: { wl: t.stat(defender, 1), zl: t.stat(defender, 2), ts: t.stat(defender, 3), xg: t.stat(defender, 4) },
    ap: (id) => P(attacker, id), vp: (id) => P(defender, id),
    counter: F.counter(attacker.troopType, defender.troopType),
    round: t.round,
  };
}

/**
 * Damage multipliers from tracked properties and observed per-hit outcomes.
 *   props: M = dealt * taken (property modifiers; scale only the stat-driven part of the damage)
 *   hit:   crit * 抵御 * 虚弱 (observed per-hit outcomes; scale the whole damage including the flat part)
 * type: 'phys' | 'mag'. cat: 'normal' | '主动' | '追击' | '指挥' | '被动' | null
 */
export function propInputs(inp, type, cat) {
  const { ap, vp } = inp;
  const PR = F.PROP;
  let dealt = ap(PR.DMG_DEALT);
  // conditional damage-dealt bonuses carried by a buff on the attacker (not logged as a property)
  for (const r of DEALT_BUFF_RULES) if (inp.attacker.buffs.has(r.buff) && r.when(inp)) dealt += r.add;
  return {
    dealt, dealtType: type === 'phys' ? ap(PR.PHYS_DEALT) : ap(PR.MAG_DEALT),
    dealtCat: cat === 'normal' ? ap(PR.NORMAL_DMG) : cat === '主动' ? ap(PR.ACTIVE_DMG) : cat === '追击' ? ap(PR.PURSUIT_DMG) : 0,
    taken: vp(PR.DMG_TAKEN), takenType: type === 'phys' ? vp(PR.PHYS_TAKEN) : vp(PR.MAG_TAKEN),
    takenCat: cat === 'normal' ? vp(PR.NORMAL_TAKEN) : cat === '主动' ? vp(PR.ACTIVE_TAKEN) : cat === '追击' ? vp(PR.PURSUIT_TAKEN) : 0,
  };
}

/**
 * Multipliers on the WHOLE hit (flat part included): observed per-hit outcomes (crit, 抵御, 虚弱) and
 * property 122 (闭月: damage from the opposite sex).
 */
export function hitMultiplier(inp, c = F.C) {
  const ctx = inp.ctx;
  let hit = 1;
  if (ctx.crit) hit *= ctx.crit.fatal / 1000;
  // the logged 抵御 rate is rounded up: on average the real rate is RESIST_ROUND lower (fitted)
  if (ctx.resist) hit *= 1 - (ctx.resist.resistRate - c.RESIST_ROUND) / 100;
  if (ctx.forbidDamage) hit *= 1 - ctx.forbidDamage.weakRatio / 100;
  const opp = inp.vp(F.PROP.OPP_SEX_TAKEN);
  if (opp && isFemale(inp.attacker.name) !== isFemale(inp.defender.name)) hit *= 1 - opp;
  // passive damage-taken laws of the defender's skills (not logged as properties) also act on the whole hit
  for (const sk of inp.defender.skills) { const r = TAKEN_RULES[sk.name]; if (r) hit *= r(inp); }
  for (const r of TAKEN_BUFF_RULES) if (inp.defender.buffs.has(r.buff) && r.when(inp)) hit *= r.factor;
  return hit;
}

export function damageMultiplier(inp, type, cat, c = F.C, rule = null) {
  const pi = propInputs(inp, type, cat);
  // "无视X%减伤": only that share of the victim's damage reductions is ignored
  if (rule?.takenScale != null) { if (pi.taken < 0) pi.taken *= rule.takenScale; if (pi.takenType < 0) pi.takenType *= rule.takenScale; if (pi.takenCat < 0) pi.takenCat *= rule.takenScale; }
  let props = F.propMultiplier(pi, c);
  if (inp.ctx.underDamage && inp.victim !== inp.defender) for (const sk of inp.victim.skills) { const r = UNDER_RULES[sk.name]; if (r) { props *= r(inp); break; } }
  return { props, hit: hitMultiplier(inp, c) };
}

/** Attack / defence stats for a damage type, including 破甲 / 看破 (ignore part of the defence). */
export function attackDefence(inp, type, c = F.C, rule = null) {
  const A = rule?.attack ? rule.attack(inp) : type === 'phys' ? inp.a.wl : inp.a.zl;
  if (A == null || inp.v.ts == null || (type !== 'phys' && inp.v.zl == null)) return null;
  const pen = inp.ap(type === 'phys' ? F.PROP.ARMOR_PEN : F.PROP.MAG_PEN);
  // rule.defence: e.g. "无视统率" -> defence 0
  return { A, D: rule?.defence ? rule.defence(inp) : F.defence(type, inp.v.zl, inp.v.ts, pen, c) };
}

/** Rule for a skill's damage (type / coefficient law), by skill name then by "skillId|buffId". */
export function damageRule(inp) {
  return DAMAGE_RULES[inp.key] ?? DAMAGE_RULES[inp.skillName] ?? null;
}

/** Type and rule-base coefficient of one event: {type, base} (base = 1 when the skill has no coefficient law). */
export function ruleBase(inp, def, c = F.C) {
  const rule = damageRule(inp);
  const type = rule?.type ? rule.type(inp) : def?.type;
  if (!type) return null;
  let base = 1;
  if (rule?.coef) { const v = rule.coef(inp); if (v == null) return null; base = v * (type === 'mag' ? c.MAG_SCALE : 1); }
  return { type, base, rule };
}

/**
 * Definition from the description for a damage source the train split never fitted: the first damage clause
 * (type from the hit's crit event when there is one, alternating for "兵刃和谋略"), marked `text`.
 */
const _textDefs = new Map();
export function textDef(inp, model) {
  const specs = F.parseDamageSpecs(inp.t.st.skillInfo(inp.skillId).desc);
  const rule = damageRule(inp);
  if (!specs.length && !rule?.coef) return null;
  const s = specs[0] ?? { coef: 1, type: 'auto' };
  let type = rule?.type ? rule.type(inp) : s.type === 'both' ? (inp.hitIndex % 2 === 0 ? 'phys' : 'mag') : s.type;
  if (inp.ctx.crit) type = inp.ctx.crit.damageType === 2 ? 'mag' : 'phys';
  if (type === 'auto') type = (inp.a.wl ?? 0) >= (inp.a.zl ?? 0) ? 'phys' : 'mag';
  const k = `${inp.key}|${type}`;
  if (!_textDefs.has(k)) _textDefs.set(k, { type, coef: rule?.coef ? 1 : s.coef * (type === 'mag' ? model.C.MAG_SCALE : 1), useText: false, text: true });
  return _textDefs.get(k);
}

/** Predict one damage event. model.skills: Map(key -> {type, coef}); returns {pred, type, coef} or null. */
export function predictDamage(inp, model) {
  let type, coef, cat, rule = null;
  if (inp.kind === 'normal') { type = 'phys'; coef = 1; cat = 'normal'; }
  else {
    const r0 = damageRule(inp);
    if (r0?.direct) { const v = r0.direct(inp); return v == null ? null : { pred: v, type: 'direct', coef: null, direct: true }; }
    let def = model.skills.get(inp.key);
    if (!def || def.coef == null) def = textDef(inp, model);
    if (!def) return null;
    const rb = ruleBase(inp, def, model.C);
    if (!rb) return null;
    // text value (description % or law) when the train fit agrees with it, else the fitted coefficient
    const k = def.useText ? (rb.rule?.coef ? 1 : def.expect) : def.coef;
    type = rb.type; coef = rb.base * k * (rb.rule?.ownRed ? 1 : def.red?.[inp.red] ?? F.redScale(inp.red, model.C)); cat = inp.skillType; rule = rb.rule;
  }
  const ad = attackDefence(inp, type, model.C, rule);
  if (!ad) return null;
  const m = damageMultiplier(inp, type, cat, model.C, rule);
  let pred = F.damage({ troops: inp.troops, A: ad.A, D: ad.D, coef, mult: m.props, hit: m.hit, counter: inp.counter }, model.C);
  // 伏兵: the pool absorbs half of the hit (up to what is left); the logged loss is the rest
  if (inp.flags.includes('ambush')) pred -= Math.min(inp.victim.ambush, model.C.AMBUSH_SHARE * pred);
  return { pred, type, coef, mult: m.props, hit: m.hit, A: ad.A, D: ad.D };
}

// ---------- healing ----------
/** Inputs for one RecoverHeroSoldierNum event. */
export function healInputs(t, e, i) {
  const f = e.f; const tgt = t.hero(f.teamId, f.heroId), src = t.hero(f.srcTeamId, f.srcHeroId);
  if (!tgt || !src) return null;
  const ev = t.b.events;
  let forbid = null, func = null;
  for (let j = i - 1; j >= 0 && ev[j].tab >= e.tab; j--) {
    if (ev[j].tab !== e.tab) continue;
    if (ev[j].name === 'ForbidHeal') forbid = ev[j].f; else if (ev[j].name === 'CauseFuncProp') func = ev[j].f; else break;
  }
  const lifesteal = f.sourceReason === 11;
  const st = t.st;
  const info = lifesteal ? { name: func?.propId === 57 ? '攻心' : '倒戈', desc: null } : st.skillInfo(f.skillId);
  return {
    t, tgt, src, forbid, func, lifesteal, key: lifesteal ? 'lifesteal' : skillKey(f.skillId, f.buffId), skillName: info.name, desc: info.desc, buffId: f.buffId,
    actual: f.changeSoldierNum, wounded: tgt.wounded, troops: src.troops, red: lifesteal ? 0 : skillRed(src, f.skillId),
    stats: { wl: t.stat(src, 1), zl: t.stat(src, 2), ts: t.stat(src, 3), xg: t.stat(src, 4) },
    healTaken: t.prop(tgt, F.PROP.HEAL_TAKEN) / 10000,
  };
}

/** Uncapped heal prediction (before the wounded-pool cap); null when the model has no rule for the source. */
export function predictHeal(inp, model) {
  let v;
  if (inp.lifesteal) {
    // 倒戈 / 攻心: share (property 56 / 57) of the hit the hero just dealt
    const last = inp.t.lastLossBy.get(inp.src.key);
    const pid = inp.func?.propId ?? F.PROP.LIFESTEAL_PHYS;
    if (last == null) return null;
    v = Math.ceil(last * inp.t.prop(inp.src, pid) / 10000);
  } else {
    let def = model.heals?.get(inp.key);
    // never fitted on train: the description's first heal clause
    if (!def || def.rate == null) { const s = F.parseHealSpecs(inp.desc)[0]; def = s ? { rate: s.rate, mode: s.mode } : null; }
    if (!def) return null;
    const rate = def.rate * F.redScale(inp.red, model.C);
    if (def.mode === 'share') { const last = inp.t.lastLossBy.get(inp.src.key); if (last == null) return null; v = rate * last; }
    else {
      if (Object.values(inp.stats).some((x) => x == null)) return null;
      v = F.heal({ rate, stats: inp.stats, mode: def.mode, healTaken: inp.healTaken, troops: inp.troops }, model.C);
    }
  }
  if (inp.forbid) v *= inp.forbid.badlyHurtRatio / 100;
  return v;
}

// ---------- skill-caused property changes ("受X影响" scaling) ----------
const MULT_DISPLAY = new Set([13, 14, 15]); // reductions of these are logged as r * (1 + current value)

/**
 * Inputs for one property event caused by a skill: the skill (nearest ancestor with a skill id), its source hero,
 * the target, and the logged change converted to the skill's own value (undoing the multiplicative display).
 * Returns null for setup effects and removals (no skill ancestor).
 */
export function propEventInputs(t, e) {
  let anc = null;
  for (let k = t.stack.length - 1; k >= 0; k--) {
    const a = t.stack[k];
    if (/^Battle(Formation|Country|Relation|SoldierType)/.test(a.name)) return null;
    if (a.f.skillId != null && a.f.skillId > 0) { anc = a; break; }
  }
  if (!anc) return null;
  const tgt = t.hero(e.f.teamId, e.f.heroId);
  const src = anc.name === 'SkillLaunch' || anc.f.srcHeroId == null ? t.hero(anc.f.teamId, anc.f.heroId) : t.hero(anc.f.srcTeamId, anc.f.srcHeroId);
  if (!tgt || !src) return null;
  const p = e.f.propertyId, sgn = e.name.endsWith('Increase') ? 1 : -1;
  const before = t.prop(tgt, p);
  const unit = MULT_DISPLAY.has(p) && sgn < 0 ? 1 + before / 10000 : 1;
  if (!(unit > 0.02)) return null;
  const rel = src === tgt ? 'self' : src.side === tgt.side ? 'ally' : 'enemy';
  const stats = [1, 2, 3, 4].map((k) => t.stat(src, k));
  const red = F.redScale(skillRed(src, anc.f.skillId));
  return { key: `${anc.f.skillId}|${p}|${sgn > 0 ? '+' : '-'}|${rel}`, skillId: anc.f.skillId, prop: p, sgn, src, tgt, unit, red, value: e.f.changePropertyValue / unit / red, actual: e.f.changePropertyValue, stats };
}

/** Value of the influencing stat for a fitted mode: 0 none, 1..4 source stat, 5 source's highest stat. */
export function propStat(stats, mode) {
  if (mode === 0) return 0;
  if (mode === 5) return Math.max(...stats.map((x) => x ?? 0));
  return stats[mode - 1];
}

export function predictPropChange(inp, model) {
  const def = model.props?.get(inp.key);
  if (!def) return null;
  const x = propStat(inp.stats, def.mode);
  if (x == null) return null;
  return (def.a + def.b * x) * inp.unit * inp.red;
}

/**
 * Replay one battle; returns prediction records {check, cat, pred, actual, flags, ...}.
 * Checks: 'damage' (all loss events with a known coefficient), 'wound' (wounded after each loss).
 */
export function replayBattle(b, model) {
  const recs = [];
  const t = walk(b, (t, e, i) => {
    if (LOSS_EVENTS.has(e.name)) {
      const inp = damageInputs(t, e, i);
      if (!inp) return;
      const base = { battle: b.id, split: b.split, i: e.i, round: t.round, attacker: inp.attacker.name, victim: inp.victim.name, flags: inp.flags };
      const p = predictDamage(inp, model);
      const cat = inp.kind === 'normal' ? '普攻' : `${inp.skillName}#${inp.buffId ?? 'S'}`;
      if (!p) recs.push({ ...base, check: 'damage', cat, pred: null, actual: inp.actual, reason: model.skills.has(inp.key) ? 'no-stat' : 'no-coef' });
      else {
        // compare against the pre-DamageChange integer when logged; capped hits (kill shots) are reported apart
        const actual = inp.preChange ?? inp.actual;
        const capped = inp.flags.includes('capped') && inp.preChange == null;
        // a hit cannot remove more troops than the victim has (rule); kill shots are reported apart
        recs.push({ ...base, check: 'damage', cat, pred: inp.preChange == null ? Math.min(p.pred, inp.victimTroops) : p.pred, actual, type: p.type, coef: p.coef, capped });
      }
      // wounded split: wounded' = wounded + floor(loss * WOUND_RATE)
      const w = inp.victim.wounded + Math.floor(e.f.changeSoldierNum * model.C.WOUND_RATE);
      recs.push({ ...base, check: 'wound', cat: `round${t.round}`, pred: w - inp.victim.wounded, actual: e.f.woundSoldierNum - inp.victim.wounded, absolute: true });
    } else if (e.name === 'HeroPorpertyIncrease' || e.name === 'HeroPorpertyDecrease' || e.name === 'HeroPorpertySetIncrease' || e.name === 'HeroPorpertySetDecrease') {
      const inp = propEventInputs(t, e);
      if (!inp) return;
      const v = predictPropChange(inp, model);
      const st = t.st;
      recs.push({ battle: b.id, split: b.split, i: e.i, round: t.round, attacker: inp.src.name, victim: inp.tgt.name, flags: [], check: 'prop', cat: `${st.skillName(inp.skillId)} p${inp.prop}${inp.sgn > 0 ? '+' : '-'}`, pred: v, actual: inp.actual });
    } else if (e.name === 'RecoverHeroSoldierNum') {
      const inp = healInputs(t, e, i);
      if (!inp) return;
      const cat = inp.lifesteal ? inp.skillName : `${inp.skillName}#${inp.buffId}`;
      const base = { battle: b.id, split: b.split, i: e.i, round: t.round, attacker: inp.src.name, victim: inp.tgt.name, flags: inp.forbid ? ['断粮'] : [] };
      const v = predictHeal(inp, model);
      // a heal cannot exceed the wounded pool (rule); pool-capped heals are reported apart
      const capped = inp.actual >= inp.wounded;
      if (v == null) recs.push({ ...base, check: 'heal', cat, pred: null, actual: inp.actual, capped });
      else recs.push({ ...base, check: 'heal', cat, pred: Math.min(v, inp.wounded), actual: inp.actual, capped });
    }
  }, { statLookup: model.statLookup });
  return { recs, issues: t.issues };
}

/**
 * Chained replay: the dice come from the report (who launched, who was hit, crits), the amounts from the model.
 * Troops and wounded evolve by the PREDICTED losses and heals, so errors accumulate to the end of the battle.
 * Returns one row per hero: predicted vs reported troops at the end.
 */
export function chainedReplay(b, model) {
  const sim = new Map();
  let fix = null, unpredicted = 0, events = 0;
  const S = (h) => sim.get(h.key);
  const t = walk(b, (t, e, i) => {
    if (!sim.size) for (const h of t.heroes.values()) sim.set(h.key, { troops: h.startTroops, wounded: 0 });
    if (fix) { t.lastLossBy.set(fix.src, fix.v); fix = null; }
    if (LOSS_EVENTS.has(e.name)) {
      const inp = damageInputs(t, e, i);
      if (!inp) return;
      events++;
      const vs = S(inp.victim);
      inp.troops = S(inp.attacker).troops; inp.victimTroops = vs.troops;
      const p = predictDamage(inp, model);
      let d;
      if (!p) { unpredicted++; d = inp.actual; }
      else d = inp.preChange != null && inp.preChange > 0 ? p.pred * inp.actual / inp.preChange : p.pred;
      d = Math.max(0, Math.min(vs.troops, Math.ceil(d)));
      vs.troops -= d; vs.wounded += Math.floor(d * model.C.WOUND_RATE);
      const f = e.f;
      fix = { src: e.name === 'SoldierNumLossNormal' ? hkey(f.srcTeamId, f.srcHeroId) : e.name === 'SoldierNumLossByHeroSkill' ? hkey(f.team2Id, f.heroId) : hkey(f.damageSourceTeamId, f.damageSourceHeroId), v: d };
    } else if (e.name === 'RecoverHeroSoldierNum') {
      const inp = healInputs(t, e, i);
      if (!inp) return;
      events++;
      const ts = S(inp.tgt);
      inp.troops = S(inp.src).troops;
      let v = predictHeal(inp, model);
      if (v == null) { unpredicted++; v = inp.actual; }
      v = Math.max(0, Math.min(ts.wounded, Math.round(v)));
      ts.troops += v; ts.wounded -= v;
    } else if (e.name === 'TroopNumAdd' || e.name === 'TroopNumReduce') {
      const h = t.hero(e.f.teamId, e.f.heroId);
      if (h) S(h).troops = Math.max(0, S(h).troops + (e.name === 'TroopNumAdd' ? 1 : -1) * e.f.changeNum);
    }
  }, { statLookup: model.statLookup });
  const heroes = [...t.heroes.values()].map((h) => ({ battle: b.id, split: b.split, key: h.key, name: h.name, side: h.side, start: h.startTroops, pred: S(h)?.troops ?? h.startTroops, actual: h.troops }));
  return { heroes, events, unpredicted };
}

export { LOSS_EVENTS, F };
