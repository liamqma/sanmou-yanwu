// Forward simulator: seeded RNG, round loop, action order, normal attacks, generic skill/buff framework
// driven by per-skill definitions (skills.mjs). Produces a result and an event log that uses the report's
// event names/fields, so load.mjs `fmtEvent` can print it next to a real report.
//
// Rule status (confirmed / hypothesis) is tracked in STATUS.md; anything marked HYP here is a guess.
import * as F from './formulas.mjs';
import { loadStatic } from './load.mjs';
import { prescanInitialProps, hkey } from './replay.mjs';
import { skillDef, PROB_FIX } from './skills.mjs';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const FRONT_POS = new Set([2, 5, 8]); // confirmed from formation effect events (front row = positions 2/5/8)
const P = F.PROP;

// Formation effects (database text; values checked against BattleFormationAffect events)
export const FORMATIONS = {
  101: { front: [[P.DMG_TAKEN, -0.08]] },
  201: { front: [[P.DMG_TAKEN, -0.06]], back: [[P.DMG_DEALT, 0.12]] },
  301: { front: [[P.TS, 20]], back: [[P.DMG_DEALT, 0.15]] },
  401: { front: [[P.EVADE, 0.12]], back: [[P.CRIT_RATE, 0.08], [P.MAGCRIT_RATE, 0.08]] },
  501: { front: [[P.DMG_DEALT, 0.16]], back: [[P.DMG_TAKEN, -0.05]] },
  601: { front: [[P.DMG_TAKEN, -0.05]], back: [[P.DOUBLE_RATE, 0.4]] },
  701: { front: [[P.DMG_TAKEN, -0.08]], back: [[P.DOUBLE_RATE, 0.25]] },
  801: { front: [[P.DMG_DEALT, 0.14]], back: [[P.DMG_TAKEN, -0.05]] },
};
// Team troop-type bonus when two heroes share a basic troop type; it applies to all three heroes
// (observed BattleSoldierType buffs 5002 盾 / 5008 弓 / 5004 枪 / 5006 骑)
const TROOP_PAIR = { 1: [[P.DMG_TAKEN, -0.035]], 2: [[P.DMG_DEALT, 0.035]], 3: [[P.DMG_DEALT, 0.021], [P.DMG_TAKEN, -0.014]], 4: [[P.DMG_DEALT, 0.014], [P.DMG_TAKEN, -0.021]] };

// Bonds (缘分): database text. A bond is active when the lineup holds the required number of its members and it
// applies to the members present. Checked against BattleRelationBuff events (13 bond ids seen in the reports).
const STAT_ID = { 武力: 1, 智力: 2, 统率: 3, 先攻: 4 };
const BOND_PROPS = [
  [/受到伤害降低(\d+)%/, [P.DMG_TAKEN], -1], [/受到谋略伤害降低(\d+)%/, [P.MAG_TAKEN], -1], [/受到兵刃伤害降低(\d+)%/, [P.PHYS_TAKEN], -1],
  [/受到普通攻击伤害降低(\d+)%/, [P.NORMAL_TAKEN], -1], [/受到主动战法伤害降低(\d+)%/, [P.ACTIVE_TAKEN], -1],
  [/造成伤害提升(\d+)%/, [P.DMG_DEALT], 1], [/谋略伤害提升(\d+)%/, [P.MAG_DEALT], 1], [/兵刃伤害提升(\d+)%/, [P.PHYS_DEALT], 1],
  [/普通攻击伤害提升(\d+)%/, [P.NORMAL_DMG], 1], [/追击战法伤害提升(\d+)%/, [P.PURSUIT_DMG], 1], [/规避率提升(\d+)%/, [P.EVADE], 1],
  [/会心几率提升(\d+)%/, [P.CRIT_RATE], 1], [/主动战法发动率提升(\d+)%/, [P.ACTIVE_RATE], 1], [/获得(\d+)%攻心/, [P.LIFESTEAL_MAG], 1],
  [/治疗效果提升(\d+)%/, [P.HEAL_TAKEN], 1], [/破甲和看破提升(\d+)%/, [P.ARMOR_PEN, P.MAG_PEN], 1], [/(?<!和)看破提升(\d+)%/, [P.MAG_PEN], 1], [/破甲提升(\d+)%/, [P.ARMOR_PEN], 1],
];
/** Bond text -> { effects, from (round the effect starts, 0 = setup), rounds (0 = whole battle), perMember } or null if not modelled. */
export function parseBond(content) {
  const text = String(content).replace(/\s/g, '');
  if (/概率|首次|对持有|驱散/.test(text)) return null; // triggered / conditional bonds are not modelled
  const effects = []; let m;
  for (const re of [/((?:武力|智力|统率|先攻)(?:和(?:武力|智力|统率|先攻))*)提升(\d+)(%|点)/g]) for (const x of text.matchAll(re)) for (const n of x[1].split('和')) effects.push({ kind: x[3] === '%' ? 'statPct' : 'stat', stat: STAT_ID[n], v: Number(x[2]) / (x[3] === '%' ? 100 : 1) });
  if ((m = text.match(/最高属性提升(\d+)点/))) effects.push({ kind: 'topStat', v: Number(m[1]) });
  if ((m = text.match(/获得(\d+)层抵御/))) effects.push({ kind: 'prop', id: P.RESIST_LAYERS, v: Number(m[1]) });
  for (const [re, ids, sign] of BOND_PROPS) if ((m = text.match(re))) for (const id of ids) effects.push({ kind: 'prop', id, v: sign * Number(m[1]) / 100 });
  if (!effects.length) return null;
  return { effects, from: (m = text.match(/第(\d)回合开始时/)) ? Number(m[1]) : 0, rounds: (m = text.match(/前(\d)回合/)) ? Number(m[1]) : 0, perMember: /每存在一个/.test(text) };
}

export const ENGINE = {
  MAX_ROUNDS: 8,
  SPEED_NOISE: 0.15, // each side's 先攻 * U(1-x, 1+x) per round (fitted by likelihood on 575 SpeedReady lists)
  DMG_NOISE: 0.02, // per-hit damage factor U(1-x, 1+x); spread measured on identical-state repeats
  BACK_SHARE: { 1: 0.4, 2: 0.22 }, // P(normal attack goes to the back row) by number of front-row enemies alive
  MARK_SHARE: 0.85, // 受击率固定为85%
  RESIST_MIN: 0.7, RESIST_MAX: 0.9, // 抵御: observed resistRate range 70..90
  WEAK: 0.7, // 虚弱
  CRIT_DMG: 1.5,
};

const TAKEN_PROPS = new Set([13, 14, 15]);
// standard effect of the plain negative states: [property, delta]
const STATUS_EFFECT = { 畏惧: [P.DMG_TAKEN, 0.1], 洪水: [P.TS, -20], 火攻: [P.ZL, -15], 风暴: [P.XG, -30], 妖术: [P.CRIT_DMG, -0.15] };

class Hero {
  constructor(side, m, sideIdx) {
    this.side = sideIdx; this.teamId = side.teamId; this.heroId = m.heroId; this.name = m.name; this.dbName = m.dbName ?? m.name; this.key = `${side.teamId}_${m.heroId}`;
    this.slot = m.slot; this.position = m.position; this.front = FRONT_POS.has(m.position); this.troopType = m.troopType; this.camp = m.camp;
    this.maxTroops = m.maxTroops ?? 10000; this.troops = m.troops; this.wounded = 0; this.dead = 0;
    this.stat = { 1: m.stats[0], 2: m.stats[1], 3: m.stats[2], 4: m.stats[3] };
    this.prop = new Map(); // fractions (0.12 = 12%), 抵御 layers as integer
    this.buffs = []; this.states = new Map(); this.stateUndo = new Map(); // state -> rounds left / undo of its effect
    this.ambush = 0; // 伏兵 pool
    this.skills = m.skills.map((s) => ({ ...s, prob: PROB_FIX[s.name] ?? s.prob, def: skillDef(s), prepared: false, counters: {} }));
    this.totals = { damage: 0, healing: 0, healRecv: 0, launches: {}, normalAttacks: 0, bySkill: {}, hitsBySkill: {}, healBySkill: {} };
  }
  get alive() { return this.troops > 0; }
  p(id) { return this.prop.get(id) ?? 0; }
}

export class Battle {
  constructor(lineup, { seed = 1, log = false, constants = F.C, engine = ENGINE, model = null } = {}) {
    this.rand = mulberry32(seed); this.C = constants; this.E = engine; this.logOn = log; this.log = []; this.round = 0; this.depth = 0; this.model = model; this.bonds = []; this.pending = []; this.cur = null;
    this.sides = lineup.sides.map((s, i) => ({ ...s, idx: i, heroes: s.heroes.map((m) => new Hero(s, m, i)) }));
    this.heroes = this.sides.flatMap((s) => s.heroes);
    this.result = null;
  }

  // ---------- logging (report-compatible event names) ----------
  emit(name, f, tab = 1) { if (this.logOn) this.log.push({ i: this.log.length + 1, id: -1, tab, name, f, ints: [] }); }

  // ---------- helpers ----------
  enemies(h) { return this.sides[1 - h.side].heroes.filter((x) => x.alive); }
  allies(h) { return this.sides[h.side].heroes.filter((x) => x.alive); }
  pick(list) { return list[Math.floor(this.rand() * list.length)]; }
  sample(list, n) { const a = [...list]; const out = []; while (a.length && out.length < n) out.push(a.splice(Math.floor(this.rand() * a.length), 1)[0]); return out; }
  /** Bernoulli roll. Inside a skill hook the chance is scaled by the skill's fitted trigger rate (fitted.json `engine`). */
  chance(p) { const r = this.cur && p < 1 ? this.model?.engine?.rate?.[this.cur.name] ?? 1 : 1; return this.rand() < p * r; }
  /** Run one hook of a skill definition with that skill as the current context. */
  call(o, sk, hook, ...args) { const f = sk.def[hook]; if (!f) return undefined; const prev = this.cur; this.cur = sk; try { return f.call(sk.def, this, o, sk, ...args); } finally { this.cur = prev; } }

  /**
   * Property change; returns an undo closure. A damage-taken reduction (13/14/15) is stored the way the game logs
   * it: delta * (1 + current value), and removing the buff gives back exactly that stored amount.
   */
  addProp(h, id, delta) {
    if (id >= 1 && id <= 4) { h.stat[id] += delta; if (delta > 0 && h.skills) { for (const sk of h.skills) this.call(h, sk, 'onStatUp', id, delta); if (!this.inStatUp) { this.inStatUp = true; this.fire('anyStatUp', h, id, delta); this.inStatUp = false; } } return () => { h.stat[id] -= delta; }; }
    const cur = h.p(id);
    const d = TAKEN_PROPS.has(id) && delta < 0 ? delta * Math.max(0, 1 + cur) : delta;
    h.prop.set(id, cur + d);
    return () => { h.prop.set(id, h.p(id) - d); };
  }
  /** Fitted magnitude of a skill's property effect ("受X影响" laws from fitted.json), else the fallback. */
  pval(sk, prop, sign, rel, src, fallback) {
    const def = this.model?.props?.get(`${sk.id}|${prop}|${sign > 0 ? '+' : '-'}|${rel}`);
    if (!def) return fallback * F.redScale(sk.red, this.C);
    const stats = [src.stat[1], src.stat[2], src.stat[3], src.stat[4]];
    const x = def.mode === 0 ? 0 : def.mode === 5 ? Math.max(...stats) : stats[def.mode - 1];
    const v = (def.a + def.b * x) / 10000 * F.redScale(sk.red, this.C);
    return v > 0 ? v : fallback * F.redScale(sk.red, this.C);
  }
  /** Fitted heal rate / stat mode of a skill (first fitted source of that skill), else the fallback. */
  healSpec(sk, rate, mode = 'zl') {
    if (this.model?.heals) for (const [k, v] of this.model.heals) if (k.startsWith(`${sk.id}|`) && v.rate != null && v.mode !== 'share') return { rate: v.rate, mode: v.mode };
    return { rate, mode };
  }
  /** Named negative state with its standard effect (database debuff list); refreshes the duration if present. */
  debuff(v, name, rounds) {
    if (!v.alive) return false;
    if (v.states.has(name)) v.states.set(name, Math.max(v.states.get(name), rounds));
    else {
      v.states.set(name, rounds);
      const eff = STATUS_EFFECT[name];
      if (eff) { const undo = this.addProp(v, eff[0], eff[1]); v.stateUndo.set(name, undo); }
    }
    if (!this.inState) { this.inState = true; this.fire('stateApplied', v, name); this.inState = false; }
    return true;
  }
  hasNegative(h) { for (const k of h.states.keys()) if (k !== '清醒') return true; return false; }
  /** Timed buff: undo() runs when `rounds` round-ends have passed (rounds=0 -> permanent). */
  addBuff(h, { name, rounds = 0, undo = null, tag = null }) { h.buffs.push({ name, rounds, undo, tag }); }

  // ---------- setup ----------
  setup() {
    for (const s of this.sides) {
      const fm = FORMATIONS[s.formationId];
      let boost = 0; for (const h of s.heroes) for (const sk of h.skills) boost += this.call(h, sk, 'formationBoost') ?? 0;
      if (fm) for (const h of s.heroes) for (const [id, v] of (h.front ? fm.front : fm.back) ?? []) this.addProp(h, id, v * (1 + boost));
      // camp bonus: +5% all stats with two heroes of one camp, +10% with three (applied after the formation's flat stats)
      const camps = {}; for (const h of s.heroes) if (h.camp) camps[h.camp] = (camps[h.camp] ?? 0) + 1;
      const best = Math.max(0, ...Object.values(camps));
      const pct = s.countryPct ?? (best >= 3 ? 0.1 : best === 2 ? 0.05 : 0);
      if (pct) for (const h of s.heroes) for (let k = 1; k <= 4; k++) h.stat[k] *= 1 + pct;
      const types = {}; for (const h of s.heroes) types[h.troopType] = (types[h.troopType] ?? 0) + 1;
      for (const [t, n] of Object.entries(types)) if (n >= 2 && TROOP_PAIR[t]) for (const h of s.heroes) for (const [id, v] of TROOP_PAIR[t]) this.addProp(h, id, v);
    }
    for (const s of this.sides) this.applyBonds(s);
    // setup skills launch hero by hero in 先攻 order (the report's SpeedReady order), not by slot
    const order = [...this.heroes].sort((a, b) => b.stat[4] - a.stat[4] || a.side - b.side || a.slot - b.slot);
    for (const h of order) for (const sk of [...h.skills]) this.call(h, sk, 'onSetup');
  }

  applyBonds(s) {
    const bonds = loadStatic().db.bonds ?? {};
    for (const [name, bond] of Object.entries(bonds)) {
      const members = s.heroes.filter((h) => bond.members.includes(h.dbName));
      const need = Number(String(bond.condition).match(/(\d)人/)?.[1] ?? 2);
      if (members.length < need) continue;
      const spec = parseBond(bond.content);
      this.bonds.push({ side: s.heroes[0]?.side ?? 0, name, members: members.map((h) => h.dbName), text: bond.content, modelled: !!spec });
      if (!spec) continue;
      const apply = () => {
        for (const h of members) for (const ef of spec.effects) {
          const v = ef.v * (spec.perMember ? members.length : 1);
          let undo;
          if (ef.kind === 'statPct') undo = this.addProp(h, ef.stat, h.stat[ef.stat] * v);
          else if (ef.kind === 'stat') undo = this.addProp(h, ef.stat, v);
          else if (ef.kind === 'topStat') undo = this.addProp(h, [1, 2, 3, 4].reduce((a, k) => (h.stat[k] > h.stat[a] ? k : a), 1), v);
          else undo = this.addProp(h, ef.id, v);
          if (spec.rounds) this.addBuff(h, { name, rounds: spec.rounds, undo });
        }
      };
      if (spec.from) this.pending.push({ round: spec.from, run: apply }); else apply();
    }
  }

  // ---------- damage / heal ----------
  /** type 'phys'|'mag', cat 'normal'|'主动'|'追击'|'指挥'|'被动'. Returns damage dealt (0 if evaded). */
  hit(att, vic, { coef = 1, type = 'phys', cat = 'normal', skill = null, noEvade = false, tab = 2, attackStat = null, credit = null, ignoreDef = false, noCrit = false, noRed = false }) {
    if (!vic.alive || !att.alive) return 0;
    const E = this.E;
    for (const o of this.heroes) if (o.alive) for (const sk of o.skills) if (sk.def.onBeforeHit) this.call(o, sk, 'onBeforeHit', att, vic, type, skill);
    coef *= (noRed ? 1 : F.redScale(skill?.red, this.C)) * (skill ? this.model?.engine?.dmg?.[skill.name] ?? 1 : 1);
    if (!noEvade && vic.p(P.EVADE) > 0 && this.chance(vic.p(P.EVADE))) { this.emit('EvadeDamageSuccess', { teamId: vic.teamId, heroId: vic.heroId, srcTeamId: att.teamId, srcHeroId: att.heroId }, tab); for (const sk of vic.skills) this.call(vic, sk, 'onEvade', att); return 0; }
    const A = attackStat ? att.stat[attackStat] : type === 'phys' ? att.stat[1] : att.stat[2];
    const D = ignoreDef ? 0 : F.defence(type, vic.stat[2], vic.stat[3], att.p(type === 'phys' ? P.ARMOR_PEN : P.MAG_PEN), this.C);
    let extraDealt = 0;
    for (const o of this.sides[att.side].heroes) if (o.alive) for (const sk of o.skills) extraDealt += this.call(o, sk, 'dealtBonus', att, vic, type) ?? 0;
    const mult = F.propMultiplier({
      dealt: att.p(P.DMG_DEALT) + extraDealt, dealtType: att.p(type === 'phys' ? P.PHYS_DEALT : P.MAG_DEALT),
      dealtCat: cat === 'normal' ? att.p(P.NORMAL_DMG) : cat === '主动' ? att.p(P.ACTIVE_DMG) : cat === '追击' ? att.p(P.PURSUIT_DMG) : 0,
      taken: vic.p(P.DMG_TAKEN), takenType: vic.p(type === 'phys' ? P.PHYS_TAKEN : P.MAG_TAKEN),
      takenCat: cat === 'normal' ? vic.p(P.NORMAL_TAKEN) : cat === '主动' ? vic.p(P.ACTIVE_TAKEN) : cat === '追击' ? vic.p(P.PURSUIT_TAKEN) : 0,
    }, this.C);
    let hitMul = 1 + (this.rand() * 2 - 1) * E.DMG_NOISE;
    for (const sk of vic.skills) hitMul *= this.call(vic, sk, 'takenFactor', att) ?? 1;
    for (const o of this.sides[vic.side].heroes) if (o.alive) for (const sk of o.skills) hitMul *= this.call(o, sk, 'takenFactorFor', vic, att, skill) ?? 1;
    let crit = false;
    let critRate = att.p(type === 'phys' ? P.CRIT_RATE : P.MAGCRIT_RATE);
    for (const sk of att.skills) critRate += this.call(att, sk, 'critBonus', vic, type, cat) ?? 0;
    if (!noCrit && critRate > 0 && this.chance(critRate)) { crit = true; hitMul *= E.CRIT_DMG + att.p(type === 'phys' ? P.CRIT_DMG : P.MAGCRIT_DMG); this.emit('FatalEffect', { teamId: att.teamId, heroId: att.heroId, damageType: type === 'phys' ? 1 : 2, fatal: 1500 }, tab); }
    if (vic.p(P.RESIST_LAYERS) >= 1) { const r = E.RESIST_MIN + this.rand() * (E.RESIST_MAX - E.RESIST_MIN); hitMul *= 1 - r; vic.prop.set(P.RESIST_LAYERS, vic.p(P.RESIST_LAYERS) - 1); this.emit('ResistEffect', { teamId: vic.teamId, heroId: vic.heroId, resist: 1, resistRate: Math.round(r * 100) }, tab); this.fire('resistUsed', vic); }
    if (att.states.has('虚弱')) hitMul *= 1 - E.WEAK;
    const raw = F.damage({ troops: att.troops, A, D, coef, mult, hit: hitMul, counter: att.noCounter >= this.round ? 1 : F.counter(att.troopType, vic.troopType, this.C) }, this.C);
    let dmg = Math.max(1, Math.ceil(raw));
    // 援护: the hit is computed against the original target, then a protector takes it (reduced)
    const orig = vic;
    let prot = null;
    for (const sk of vic.skills) if (!prot) prot = this.call(vic, sk, 'redirect', att, dmg) ?? null;
    if (!prot) for (const o of this.allies(vic)) { if (o === vic || prot) continue; for (const sk of o.skills) if (!prot) prot = this.call(o, sk, 'redirectAlly', vic, att, dmg) ?? null; }
    if (prot && prot.to.alive) { vic = prot.to; dmg = Math.max(1, Math.ceil(dmg * prot.factor)); this.emit('UnderDamage', { applyTeamId: orig.teamId, applyHeroId: orig.heroId, provideTeamId: vic.teamId, provideHeroId: vic.heroId }, tab); }
    dmg = Math.min(vic.troops, dmg);
    // 伏兵: the pool absorbs half of the hit and the attacker loses the same amount as 逃兵
    if (vic.ambush > 0 && att.side !== vic.side) {
      const absorbed = Math.min(vic.ambush, Math.floor(dmg * this.C.AMBUSH_SHARE));
      vic.ambush -= absorbed; dmg -= absorbed;
      if (absorbed > 0) this.lose(att, absorbed, vic, vic.ambushSkill ?? null, '被动', tab + 1);
    }
    this.lose(vic, dmg, credit ?? att, skill, cat, tab, crit);
    if (crit) for (const sk of att.skills) this.call(att, sk, 'onCrit', vic, dmg, { type, cat });
    // 倒戈 / 攻心
    const ls = att.p(type === 'phys' ? P.LIFESTEAL_PHYS : P.LIFESTEAL_MAG);
    if (ls > 0 && att.alive) this.recover(att, Math.round(dmg * ls), att, null, tab, 11);
    // reactive hooks; depth guards against trigger chains feeding each other
    this.depth++;
    if (this.depth <= 3) {
      const info = { type, cat, skill };
      for (const sk of vic.skills) if (vic.alive) this.call(vic, sk, 'onDamaged', att, dmg, info);
      for (const sk of att.skills) if (att.alive) this.call(att, sk, 'onDealt', vic, dmg, info);
      for (const o of this.heroes) if (o.alive) for (const sk of o.skills) { this.call(o, sk, 'onAnyDealt', att, vic, dmg, info); this.call(o, sk, 'onAnyDamaged', vic, att, dmg, info); }
    }
    this.depth--;
    return dmg;
  }

  lose(vic, dmg, att, skill, cat, tab = 2, crit = false) {
    dmg = Math.min(vic.troops, dmg);
    vic.troops -= dmg; vic.wounded += Math.floor(dmg * this.C.WOUND_RATE); vic.dead = vic.maxStart - vic.troops - vic.wounded;
    if (att && att.side !== vic.side) { att.totals.damage += dmg; const k = cat === 'normal' ? '普攻' : skill?.name ?? '?'; att.totals.bySkill[k] = (att.totals.bySkill[k] ?? 0) + dmg; att.totals.hitsBySkill[k] = (att.totals.hitsBySkill[k] ?? 0) + 1; }
    if (cat === 'normal') this.emit('SoldierNumLossNormal', { teamId: vic.teamId, heroId: vic.heroId, changeSoldierNum: dmg, resultSoldierNum: vic.troops, srcTeamId: att.teamId, woundSoldierNum: vic.wounded, overHeadInfoType: crit ? 1 : 0, srcHeroId: att.heroId }, tab);
    else this.emit('SoldierNumLossByHeroSkill', { teamId: vic.teamId, targetHeroId: vic.heroId, heroId: att?.heroId, skillId: skill?.id ?? 0, changeSoldierNum: dmg, resultSoldierNum: vic.troops, team2Id: att?.teamId, woundSoldierNum: vic.wounded, overHeadInfoType: crit ? 1 : 0 }, tab);
    if (vic.troops <= 0) { this.emit('BattleHeroSolderNumToZero', { teamId: vic.teamId, heroId: vic.heroId }, tab); vic.deadRound = this.round; }
  }

  recover(tgt, amount, src, skill, tab = 2, reason = 6) {
    if (!tgt.alive) return 0;
    if (tgt.states.has('断粮')) amount *= this.C.FORBID_HEAL;
    const amt = Math.max(0, Math.min(tgt.wounded, Math.round(amount)));
    tgt.troops += amt; tgt.wounded -= amt; tgt.totals.healRecv += amt;
    if (src) { src.totals.healing += amt; const k = reason === 11 ? '倒戈/攻心' : skill?.name ?? '?'; src.totals.healBySkill[k] = (src.totals.healBySkill[k] ?? 0) + amt; }
    this.emit('RecoverHeroSoldierNum', { teamId: tgt.teamId, heroId: tgt.heroId, changeSoldierNum: amt, resultSoldierNum: tgt.troops, srcTeamId: src?.teamId, woundSoldierNum: tgt.wounded, srcHeroId: src?.heroId, sourceReason: reason, skillId: skill?.id ?? 0, buffId: 0 }, tab);
    return amt;
  }

  /** Skill heal: rate from the description, stat mode 'zl' | 'zlts'. */
  heal(src, tgt, rate, mode = 'zl', skill = null, tab = 2) {
    const amount = F.heal({ rate: rate * F.redScale(skill?.red, this.C) * (skill ? this.model?.engine?.heal?.[skill.name] ?? 1 : 1), stats: { wl: src.stat[1], zl: src.stat[2], ts: src.stat[3], xg: src.stat[4] }, mode, healTaken: tgt.p(P.HEAL_TAKEN), troops: src.troops }, this.C);
    return this.recover(tgt, amount, src, skill, tab);
  }

  control(tgt, state, rounds) {
    if (!tgt.alive || tgt.states.has('清醒')) return false;
    if (STATUS_EFFECT[state]) return this.debuff(tgt, state, rounds);
    tgt.states.set(state, Math.max(tgt.states.get(state) ?? 0, rounds));
    return true;
  }

  /** Give a hero an extra skill by name (太平授道); returns the skill object or null if unknown. */
  grantSkill(h, name) {
    const st = loadStatic();
    const info = st.db.skills[name];
    if (!info || h.skills.some((k) => k.name === name)) return null;
    const sk = { id: st.skillIdByName(name) ?? 0, name, type: info.type, prob: info.prob, desc: info.desc, granted: true };
    const obj = { ...sk, def: skillDef(sk), prepared: false, counters: {} };
    h.skills.push(obj);
    this.call(h, obj, 'onSetup');
    return obj;
  }

  /** Broadcast a named event to every living hero's skill hooks: on<Event>(bt, owner, skill, ...args). */
  fire(event, ...args) {
    const hook = `on${event[0].toUpperCase()}${event.slice(1)}`;
    for (const o of this.heroes) if (o.alive) for (const sk of o.skills) this.call(o, sk, hook, ...args);
  }

  // ---------- targeting ----------
  /**
   * Random enemy by row: with both rows alive the back row is picked with BACK_SHARE (by number of front-row
   * enemies), a 受击率 mark takes MARK_SHARE. Fitted on normal attacks (n=2,600); single-target random skills show
   * the same shares (front 56% / 81% with 1 / 2 front-row enemies, n=506), so skills use it too.
   */
  pickByRow(en) {
    if (!en.length) return null;
    const marked = en.filter((x) => x.p(P.HIT_RATE) > 0);
    if (marked.length && en.length > 1 && this.chance(this.E.MARK_SHARE)) return this.pick(marked);
    const fr = en.filter((x) => x.front), bk = en.filter((x) => !x.front);
    if (!fr.length || !bk.length) return this.pick(en);
    return this.chance(this.E.BACK_SHARE[fr.length] ?? 0.4) ? this.pick(bk) : this.pick(fr);
  }
  /** n distinct random enemies, each drawn by row from those left. */
  sampleByRow(en, n) { const left = [...en]; const out = []; while (left.length && out.length < n) { const v = this.pickByRow(left); out.push(v); left.splice(left.indexOf(v), 1); } return out; }

  /** Normal-attack target: 混乱 (anyone), 嘲讽 (the taunter), else a random enemy by row. */
  normalTarget(h) {
    if (h.states.has('混乱')) { const all = this.heroes.filter((x) => x.alive && x !== h); return all.length ? this.pick(all) : null; }
    const en = this.enemies(h);
    if (!en.length) return null;
    if (h.taunter && h.states.has('嘲讽') && h.taunter.alive) return h.taunter;
    return this.pickByRow(en);
  }

  targets(h, spec) {
    const en = this.enemies(h), al = this.allies(h);
    switch (spec) {
      case 'enemy_all': return en;
      case 'enemy_1': return this.sampleByRow(en, 1);
      case 'enemy_2': return this.sampleByRow(en, 2);
      case 'enemy_3': return this.sampleByRow(en, 3);
      case 'enemy_lowest': return en.length ? [en.reduce((a, b) => (b.troops < a.troops ? b : a))] : [];
      case 'enemy_stat_1_min': case 'enemy_stat_2_min': case 'enemy_stat_3_min': case 'enemy_stat_4_min': { const k = Number(spec[11]); return en.length ? [en.reduce((a, b) => (b.stat[k] < a.stat[k] ? b : a))] : []; }
      case 'enemy_stat_1_max': case 'enemy_stat_2_max': case 'enemy_stat_3_max': case 'enemy_stat_4_max': { const k = Number(spec[11]); return en.length ? [en.reduce((a, b) => (b.stat[k] > a.stat[k] ? b : a))] : []; }
      case 'self': return [h];
      case 'attack_target': return h.lastTarget?.alive ? [h.lastTarget] : this.sampleByRow(en, 1);
      case 'ally_all': return al;
      case 'ally_1': return this.sample(al, 1);
      case 'ally_2': return this.sample(al, 2);
      case 'ally_lowest': return al.length ? [al.reduce((a, b) => (b.troops < a.troops ? b : a))] : [];
      case 'self_and_ally': return [h, ...this.sample(al.filter((x) => x !== h), 1)];
      case 'allies_2_other': return this.sample(al.filter((x) => x !== h), 2);
      default: return [];
    }
  }

  /** Run a definition's effect list (generic primitives). */
  runEffects(h, sk, effects, cat) {
    let last = null;
    const had = new Map(this.heroes.map((x) => [x, new Set(x.states.keys())])); // states before this launch
    for (const ef of effects) {
      if (!h.alive) return;
      if (ef.chance != null && !this.chance(ef.chance)) continue;
      const tg = ef.sameTargets && last ? last.filter((x) => x.alive) : this.targets(h, ef.target);
      last = tg;
      if (ef.kind === 'damage') for (const v of tg) this.hit(h, v, { coef: ef.coef * (ef.type === 'mag' ? this.C.MAG_SCALE : 1), type: ef.type, cat, skill: sk, tab: 3 });
      else if (ef.kind === 'heal') for (const v of tg) this.heal(h, v, ef.rate, ef.mode, sk, 3);
      else if (ef.kind === 'control') for (const v of tg) { if (ef.requires && !had.get(v)?.has(ef.requires)) continue; if (ef.each != null && !this.chance(ef.each)) continue; if (this.control(v, ef.state, ef.rounds) && ef.state === '嘲讽') v.taunter = h; }
      else if (ef.kind === 'prop') for (const v of tg) { const undo = this.addProp(v, ef.prop, ef.value); this.addBuff(v, { name: sk.name, rounds: ef.rounds ?? 0, undo }); }
      else if (ef.kind === 'custom') ef.run(this, h, sk, tg);
    }
  }

  launch(h, sk, cat) {
    h.totals.launches[sk.name] = (h.totals.launches[sk.name] ?? 0) + 1;
    this.emit('SkillLaunch', { teamId: h.teamId, heroId: h.heroId, skillId: sk.id }, 2);
    if (sk.def.onLaunch) this.call(h, sk, 'onLaunch');
    else { const prev = this.cur; this.cur = sk; this.runEffects(h, sk, sk.def.effects ?? [], cat); this.cur = prev; }
  }

  // ---------- flow ----------
  normalAttack(h, allowPursuit = true) {
    const v = this.normalTarget(h);
    if (!v) return;
    for (const sk of h.skills) this.call(h, sk, 'beforeNormal', v);
    h.totals.normalAttacks++; h.lastTarget = v;
    this.emit('NormalAttack', { teamId: h.teamId, heroId: h.heroId, targetHeroId: v.heroId, targetTeamId: v.teamId }, 2);
    this.hit(h, v, { coef: 1, type: 'phys', cat: 'normal', tab: 3 });
    for (const sk of h.skills) this.call(h, sk, 'afterNormal', v);
    for (const o of this.heroes) if (o.alive) for (const sk of o.skills) this.call(o, sk, 'onAnyNormal', h, v);
    if (!allowPursuit) return;
    for (const sk of h.skills) {
      if (sk.type !== '追击' || !h.alive) continue;
      const p = (sk.prob ?? 0) / 100 + h.p(P.PURSUIT_RATE);
      if (this.chance(p)) { this.launch(h, sk, '追击'); for (const s2 of h.skills) this.call(h, s2, 'afterPursuit', sk); }
      else this.emit('SkillLaunchFailed', { teamId: h.teamId, heroId: h.heroId, skillId: sk.id }, 3);
    }
  }

  act(h) {
    this.emit('BattleStartAct', { teamId: h.teamId, heroId: h.heroId }, 1);
    for (const sk of h.skills) this.call(h, sk, 'onAct');
    for (const o of this.heroes) if (o.alive) for (const sk of o.skills) this.call(o, sk, 'onAnyAct', h);
    if (!h.alive || this.over()) return;
    if (h.states.has('震慑')) return;
    if (!h.states.has('技穷')) {
      for (const sk of h.skills) {
        if (sk.type !== '主动' || !h.alive) continue;
        if (sk.prepared) { sk.prepared = false; this.launch(h, sk, '主动'); for (const o of this.heroes) if (o.alive) for (const s2 of o.skills) this.call(o, s2, 'onActiveLaunched', h, sk); continue; }
        const p = (sk.prob ?? 0) / 100 + h.p(P.ACTIVE_RATE) + (sk.rateBonus ?? 0);
        const ok = this.chance(p);
        for (const o of this.heroes) if (o.alive) for (const s2 of o.skills) this.call(o, s2, 'onActiveAttempt', h, sk);
        if (!h.alive) return;
        if (ok) {
          if (sk.def.prepare) { sk.prepared = true; this.emit('PrepareSkillInitiate', { teamId: h.teamId, heroId: h.heroId, skillId: sk.id }, 2); }
          else { this.launch(h, sk, '主动'); for (const o of this.heroes) if (o.alive) for (const s2 of o.skills) this.call(o, s2, 'onActiveLaunched', h, sk); }
        } else this.emit('SkillLaunchFailed', { teamId: h.teamId, heroId: h.heroId, skillId: sk.id }, 2);
        if (this.over()) return;
      }
    }
    if (!h.alive || h.states.has('缴械')) return;
    this.normalAttack(h);
    if (h.alive && h.p(P.DOUBLE_RATE) > 0 && this.chance(h.p(P.DOUBLE_RATE))) { this.emit('NormalAttackDouble', { teamId: h.teamId, heroId: h.heroId }, 2); this.normalAttack(h); }
  }

  /** One hero's turn: act() plus the "after the action" hooks of every skill. */
  turn(h) {
    this.act(h);
    if (this.over()) return;
    for (const o of this.heroes) if (o.alive) for (const sk of o.skills) this.call(o, sk, 'onAnyActEnd', h);
  }

  over() { return this.sides.some((s) => s.heroes.every((h) => !h.alive)); }

  endRound() {
    for (const h of this.heroes) for (const sk of h.skills) if (h.alive) this.call(h, sk, 'onRoundEnd');
    for (const h of this.heroes) {
      h.buffs = h.buffs.filter((b) => { if (b.rounds > 0 && --b.rounds === 0) { b.undo?.(); return false; } return true; });
      for (const [k, v] of h.states) { if (v <= 1) { h.states.delete(k); h.stateUndo.get(k)?.(); h.stateUndo.delete(k); } else h.states.set(k, v - 1); }
      h.ambush = h.ambushNext ?? 0; h.ambushNext = 0; // 伏兵 lasts one round
    }
  }

  run() {
    for (const h of this.heroes) h.maxStart = h.troops;
    this.emit('BattleTeamFormat', {}, 0);
    this.setup();
    for (this.round = 1; this.round <= this.E.MAX_ROUNDS; this.round++) {
      this.emit('BattleRound', { round: this.round }, 0);
      // action order: each SIDE's 先攻 is scaled by one random factor per round; inside a side the order is strict
      // (same-side pairs are sorted in 2896 of 2905 cases; a side-level factor reproduces 80% of rounds exactly)
      const sf = [0, 1].map(() => 1 + (this.rand() * 2 - 1) * this.E.SPEED_NOISE);
      const order = this.heroes.filter((h) => h.alive).map((h) => ({ h, s: h.stat[4] * sf[h.side] })).sort((a, b) => b.s - a.s || a.h.slot - b.h.slot).map((x) => x.h);
      for (const p of this.pending) if (p.round === this.round) p.run();
      for (const h of this.heroes) for (const sk of h.skills) if (h.alive) this.call(h, sk, 'onRoundStart');
      for (const h of order) { if (h.alive) this.turn(h); if (this.over()) break; }
      this.emit('BattleRoundActionEnd', { round: this.round }, 1);
      if (!this.over()) this.endRound();
      if (this.over()) break;
    }
    const aAlive = this.sides[0].heroes.some((h) => h.alive), dAlive = this.sides[1].heroes.some((h) => h.alive);
    const winner = aAlive && dAlive ? 'draw' : aAlive ? 'attacker' : dAlive ? 'defensive' : 'draw';
    if (winner === 'draw') this.emit('BattleDraw', {}, 0);
    else this.emit('BattleResult', { teamId: this.sides[winner === 'attacker' ? 0 : 1].teamId, loseTeamId: this.sides[winner === 'attacker' ? 1 : 0].teamId }, 0);
    this.result = {
      winner, rounds: Math.min(this.round, this.E.MAX_ROUNDS), bonds: this.bonds,
      heroes: this.heroes.map((h) => ({ key: h.key, name: h.name, side: h.side, troops: h.troops, wounded: h.wounded, damage: h.totals.damage, healing: h.totals.healing, bySkill: h.totals.bySkill, hitsBySkill: h.totals.hitsBySkill, healBySkill: h.totals.healBySkill, launches: h.totals.launches, normalAttacks: h.totals.normalAttacks, deadRound: h.deadRound ?? null })),
    };
    return this.result;
  }
}

/**
 * Lineup from a reported battle: heroes, slots, troop types, skills, start troops, and BASE stats
 * (value before the battle's first stat event; unobserved stats fall back to the lookup / database).
 * These are lineup inputs; no outcome of the battle is used.
 */
export function lineupFromBattle(b, model) {
  const init = prescanInitialProps(b);
  const stats0 = b.statistics?.staticsRecords ?? {};
  const DBK = ['wl', 'zl', 'ts', 'xg'];
  // camp bonus as the report states it (a lineup input): a team that lost a hero in an earlier battle of a chain
  // keeps the bonus of its full lineup, which the remaining heroes alone do not show
  const country = new Map();
  for (const e of b.events) { if (e.name === 'BattleRound') break; if (e.name === 'BattleCountryBuff') country.set(e.f.teamId, e.f.countryP / 1000); }
  return {
    battleId: b.id,
    sides: b.sides.map((s) => ({
      teamId: s.teamId, role: s.role, formationId: s.formationId, countryPct: country.get(s.teamId) ?? 0,
      heroes: s.heroes.map((h) => ({
        heroId: h.heroId, name: h.name, dbName: h.dbName, slot: h.slot, position: h.position, troopType: h.troopType, camp: h.camp,
        troops: stats0[hkey(s.teamId, h.heroId)]?.['0']?.troop_num ?? h.originTroops,
        stats: [1, 2, 3, 4].map((p) => {
          const v = init.get(`${hkey(s.teamId, h.heroId)}|${p}`);
          if (v != null) return v / 10000;
          const l = model.statLookup?.get(s.teamId, h.heroId, p);
          if (l) return l.v / 10000;
          const db = h.dbStats; if (!db) return 100;
          const top = [0, 1, 2, 3].reduce((a, k) => (db[DBK[k]] > db[DBK[a]] ? k : a), 0);
          return db[DBK[p - 1]] + (p - 1 === top ? 50 + F.C.RED_ALLOC * (h.red ?? 0) : 0);
        }),
        skills: h.skills,
      })),
    })),
  };
}

/** Lineup from names (database stats + `alloc` points on the highest stat) for "given two teams" queries. */
export function simulate(lineup, opts = {}) {
  const bt = new Battle(lineup, opts);
  const result = bt.run();
  return opts.log ? { ...result, log: bt.log } : result;
}

// CLI: OPENSSL_CONF=/dev/null node engine.mjs --battle <battleID> [--seed N] [--runs N] [--log]
//   simulates the lineup of a captured battle; --runs prints outcome frequencies, --log prints one battle log.
if (import.meta.url === `file://${process.argv[1]}`) {
  const { loadAll, fmtEvent } = await import('./load.mjs');
  const { loadModel } = await import('./model.mjs');
  const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
  const { battles } = loadAll();
  const model = loadModel();
  const b = battles.find((x) => x.id === arg('--battle', battles[0].id));
  if (!b) { console.error('unknown battle id'); process.exit(1); }
  const lineup = lineupFromBattle(b, model);
  const runs = Number(arg('--runs', 200)), seed = Number(arg('--seed', 1));
  const tally = { attacker: 0, defensive: 0, draw: 0 };
  for (let s = 0; s < runs; s++) tally[simulate(lineup, { seed: seed + s, constants: model.C, model }).winner]++;
  console.log(`battle ${b.id}: real result ${b.result} in ${b.endRound} rounds`);
  for (const s of b.sides) console.log(`  ${s.role}: ${s.formationName} ${s.heroes.map((h) => `${h.name}(${h.skills.map((k) => k.name).join('/')})`).join(' + ')}`);
  console.log(`simulated ${runs} runs: attacker ${(tally.attacker / runs * 100).toFixed(1)}%  defender ${(tally.defensive / runs * 100).toFixed(1)}%  draw ${(tally.draw / runs * 100).toFixed(1)}%`);
  if (process.argv.includes('--log')) {
    const r = simulate(lineup, { seed, log: true, constants: model.C, model });
    console.log(`--- log of seed ${seed}: ${r.winner} after ${r.rounds} rounds ---`);
    for (const e of r.log) console.log(fmtEvent(e, b));
  }
}
