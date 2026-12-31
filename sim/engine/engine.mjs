import * as F from './formulas.mjs';
import { FORMATIONS, FRONT_POS } from './formations.mjs';
import { DAMAGE_BONDS, skillDef, PROB_FIX, statusBondRate, hasActiveStatus } from './skills.mjs';

export { FORMATIONS, FRONT_POS };
const P = F.PROP;
const specialLoss = (h, amount) => h.specialLossFactor == null ? amount : Math.round(amount * h.specialLossFactor);
const DAMAGE_HOOKS = ['onEachDealt', 'onAnyEachDealt', 'onDamaged', 'onDealt', 'onAnyDealt', 'onAnyDamaged', 'onEachDamaged'];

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

const TROOP_BONUS = {
  1: [[P.DMG_TAKEN, -0.035, -0.05]],
  2: [[P.DMG_DEALT, 0.035, 0.05]],
  3: [[P.DMG_DEALT, 0.021, 0.03], [P.DMG_TAKEN, -0.014, -0.02]],
  4: [[P.DMG_DEALT, 0.014, 0.02], [P.DMG_TAKEN, -0.021, -0.03]],
};

const STAT_ID = { 武力: 1, 智力: 2, 统率: 3, 先攻: 4 };
const BOND_PROPS = [
  [/受到伤害降低(\d+)%/, [P.DMG_TAKEN], -1], [/受到谋略伤害降低(\d+)%/, [P.MAG_TAKEN], -1], [/受到兵刃伤害降低(\d+)%/, [P.PHYS_TAKEN], -1],
  [/受到普通攻击伤害降低(\d+)%/, [P.NORMAL_TAKEN], -1], [/受到主动战法伤害降低(\d+)%/, [P.ACTIVE_TAKEN], -1],
  [/造成伤害提升(\d+)%/, [P.DMG_DEALT], 1], [/谋略伤害提升(\d+)%/, [P.MAG_DEALT], 1], [/兵刃伤害提升(\d+)%/, [P.PHYS_DEALT], 1],
  [/普通攻击伤害提升(\d+)%/, [P.NORMAL_DMG], 1], [/追击战法伤害提升(\d+)%/, [P.PURSUIT_DMG], 1], [/规避率?提升(\d+)%/, [P.EVADE], 1],
  [/普通攻击伤害和追击战法伤害降低(\d+)%/, [P.NORMAL_TAKEN, P.PURSUIT_TAKEN], -1],
  [/倒戈和攻心提升(\d+)%/, [P.LIFESTEAL_PHYS, P.LIFESTEAL_MAG], 1],
  [/会心几率提升(\d+)%/, [P.CRIT_RATE], 1], [/主动战法发动率提升(\d+)%/, [P.ACTIVE_RATE], 1], [/获得(\d+)%攻心/, [P.LIFESTEAL_MAG], 1],
  [/治疗效果提升(\d+)%/, [P.HEAL_TAKEN], 1], [/破甲和看破提升(\d+)%/, [P.ARMOR_PEN, P.MAG_PEN], 1], [/(?<!和)看破提升(\d+)%/, [P.MAG_PEN], 1], [/破甲提升(\d+)%/, [P.ARMOR_PEN], 1],
];
export function parseBond(content) {
  const text = String(content).replace(/\s/g, '');
  if (text.includes('对持有')) {
    const v = statusBondRate(text);
    return v ? { effects: [{ kind: 'vsStatus', v }], from: 0, rounds: 0, perMember: false } : null;
  }
  const preparation = text.match(/前(\d+)回合，部队中缘分武将发动准备战法时，有(\d+)%概率跳过1回合/);
  if (preparation) return { effects: [{ kind: 'skipPreparation', v: Number(preparation[2]) / 100 }], from: 0, rounds: Number(preparation[1]), perMember: false };
  if (/概率|首次|驱散/.test(text)) return null;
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
  SPEED_RANGE: 70,
  DMG_NOISE: 0.02,
  FULL_WEIGHT_RATIO: 0.88,
  MIN_TARGET_WEIGHT: 12.5,
  MARK_SHARE: 0.85,
  RESIST_MIN: 0.7, RESIST_MAX: 0.9,
  WEAK: 0.7,
  CRIT_DMG: 1.5,
};

const TAKEN_PROPS = new Set([13, 14, 15]);
const HARM_UP = new Set([13, 14, 15, 27, 28, 29, 122, 191]);
const STATUS_EFFECT = { 畏惧: [P.DMG_TAKEN, 0.1], 洪水: [P.TS, -20], 火攻: [P.ZL, -15], 风暴: [P.XG, -30], 妖术: [P.CRIT_DMG, -0.15] };

class Hero {
  constructor(side, m, sideIdx) {
    this.side = sideIdx; this.teamId = side.teamId; this.heroId = m.heroId; this.name = m.name; this.dbName = m.dbName ?? m.name; this.key = `${side.teamId}_${m.heroId}`;
    this.slot = m.slot; this.position = m.position; this.front = FRONT_POS.has(m.position); this.troopType = m.troopType; this.camp = m.camp; this.red = m.red ?? 0; this.grade = m.grade ?? 0;
    const formation = FORMATIONS[side.formationId];
    this.formationWeight = formation?.weights[formation.positions.indexOf(m.position)] ?? 100 / 3;
    this.maxTroops = m.maxTroops ?? 10000; this.troops = m.troops; this.wounded = 0; this.dead = 0;
    this.baseStats = m.stats;
    this.stat = { 1: m.stats[0], 2: m.stats[1], 3: m.stats[2], 4: m.stats[3] };
    this.prop = new Map(); this.exposure = 0; this.dealtBonus = 0;
    this.buffs = []; this.states = new Map(); this.given = []; this.statDowns = 0;
    this.ambush = 0;
    this.skills = m.skills.map((s) => ({ ...s, prob: PROB_FIX[s.name] ?? s.prob, def: skillDef(s), prepared: false, counters: {} }));
    this.totals = { damage: 0, healing: 0, healRecv: 0, launches: {}, normalAttacks: 0, bySkill: {}, hitsBySkill: {}, healBySkill: {} };
  }
  get alive() { return this.troops > 0; }
  controlled(state) {
    if (!this.states.has(state) || this.states.has('清醒') || this.layouts?.has('清醒')) return false;
    return state !== '技穷' || !this.buffs.some((b) => b.tag === '免疫技穷');
  }
  disarmed() { return this.states.has('无法普攻') || this.controlled('缴械'); }
  lockForRounds(name, rounds) {
    this.states.set(name, { rounds: Math.max(rounds, this.states.get(name)?.rounds ?? 0) });
  }
  removeState(name) {
    const state = this.states.get(name);
    this.states.delete(name);
    state?.undo?.();
  }
  tickBuffs(clock) {
    for (const buff of [...this.buffs]) {
      if (!buff[clock] || --buff[clock] !== 0) continue;
      const index = this.buffs.indexOf(buff);
      if (index < 0) continue;
      this.buffs.splice(index, 1);
      buff.undo?.();
    }
  }
  tickStates(clock) {
    for (const [name, state] of this.states) if (state[clock] && --state[clock] === 0) this.removeState(name);
  }
  p(id) { return this.prop.get(id) ?? 0; }
}

export class Battle {
  constructor(lineup, { seed = 1, log = false, onAction = null, onDrain = null, constants = F.C, engine = ENGINE, model = null, data = null } = {}) {
    this.season = lineup.season;
    this.onAction = onAction;
    this.onDrain = onDrain;
    this.data = data ?? { bonds: {}, skills: {}, skillId: () => 0 };
    this.rand = mulberry32(seed); this.C = constants; this.E = engine; this.logOn = log; this.log = []; this.round = 0; this.depth = 0; this.model = model; this.bonds = []; this.pending = []; this.cur = null;
    this.sides = lineup.sides.map((s, i) => ({ ...s, idx: i, heroes: s.heroes.map((m) => new Hero(s, m, i)) }));
    this.heroes = this.sides.flatMap((s) => s.heroes);
    this.decided = this.sides.some((s) => s.heroes.every((h) => !h.alive));
    this.result = null;
  }

  emit(name, f, tab = 1) { if (this.logOn) this.log.push({ i: this.log.length + 1, id: -1, tab, name, f, ints: [] }); }

  enemies(h) { return this.sides[1 - h.side].heroes.filter((x) => x.alive); }
  allies(h) { return this.sides[h.side].heroes.filter((x) => x.alive); }
  pick(list) { return list[Math.floor(this.rand() * list.length)]; }
  sample(list, n) { const a = [...list]; const out = []; while (a.length && out.length < n) out.push(a.splice(Math.floor(this.rand() * a.length), 1)[0]); return out; }
  roll(p) { return this.rand() < p; }
  skillRoll(sk, rate, slot = 'rollBias', actor = null) {
    const p = Math.max(0, Math.min(1, rate));
    const adjusted = p + (sk.counters[slot] ?? 0) * Math.min(p, 1 - p);
    const success = actor ? this.chance(adjusted, 'launch', actor, sk) : this.roll(adjusted);
    sk.counters[slot] = 0.22 * (p - Number(success)) / Math.max(p, 1 - p);
    return success;
  }
  chance(p, kind) {
    if (kind === 'crit' || kind === 'evade') return this.roll(p);
    const r = this.cur && p < 1 ? this.model?.engine?.rate?.[this.cur.name] ?? 1 : 1;
    return this.roll(p * r);
  }
  call(o, sk, hook, ...args) { const f = sk.def[hook]; if (!f || (hook !== 'onDeath' && (!o.alive || this.over()))) return undefined; const prev = this.cur, prevOwner = this.curOwner; this.cur = sk; this.curOwner = o; try { return f.call(sk.def, this, o, sk, ...args); } finally { this.cur = prev; this.curOwner = prevOwner; } }
  negative(v, applied = false) {
    const src = this.curOwner;
    if (this.round < 1 || !src || this.inNegative || (!v.alive && !applied)) return;
    this.inNegative = true;
    try {
      if (src.side === v.side) {
        for (const sk of src.skills) this.call(src, sk, 'onNegativeApplied', src, v);
      } else this.fire('negativeApplied', src, v);
    } finally {
      this.inNegative = false;
    }
  }

  harmful(id, delta) { return HARM_UP.has(id) ? delta > 0 : delta < 0; }
  owned(h, revert, harmful = false) {
    const name = harmful && this.cur?.name;
    if (name) {
      h.penalties ??= new Map();
      h.penalties.set(name, (h.penalties.get(name) ?? 0) + 1);
    }
    let done = false;
    const undo = () => {
      if (done) return;
      done = true;
      if (name) {
        const left = h.penalties.get(name) - 1;
        if (left) h.penalties.set(name, left);
        else h.penalties.delete(name);
      }
      revert();
    };
    const o = this.curOwner;
    if (o && o !== h && !this.inDebuff) o.given.push(undo);
    return undo;
  }
  statUp(h, id, delta) {
    if (!h.alive || !h.skills) return;
    for (const sk of h.skills) this.call(h, sk, 'onStatUp', id, delta);
    if (this.inStatUp || this.over()) return;
    this.inStatUp = true;
    this.fire('anyStatUp', h, id, delta);
    this.inStatUp = false;
  }
  statDown(h) {
    const src = this.curOwner;
    if (this.round > 0 && h.alive && src && this.cur === src.skills[0]) this.fire('statDown', h);
  }
  addProp(h, id, delta, mode) {
    if (this.curOwner && !this.curOwner.alive) return () => {};
    if (id >= 1 && id <= 4 && delta < 0) {
      delta = Math.max(delta, -h.stat[id]);
      if (!delta) return () => {};
    }
    const harmful = !this.inDebuff && this.harmful(id, delta);
    if (harmful && mode !== 'grouped') this.negative(h);
    if (id >= 1 && id <= 4) {
      const undo = this.owned(h, () => {
        h.stat[id] = Math.max(0, h.stat[id] - delta);
        if (delta < 0) { h.statDowns--; this.statUp(h, id, -delta); }
      }, harmful);
      h.stat[id] += delta;
      if (delta < 0) {
        h.statDowns++;
        if (!this.inDebuff) this.statDown(h);
      }
      if (delta > 0) this.statUp(h, id, delta);
      return undo;
    }
    const cur = h.p(id);
    const exposure = id === P.DMG_TAKEN && delta > 0 && mode !== 'weaken';
    let d = delta;
    if (id === P.DMG_TAKEN && mode !== 'fixed' && mode !== 'weaken') d *= F.takenUnit(cur, h.exposure, exposure);
    else if (TAKEN_PROPS.has(id) && delta < 0) d *= Math.max(0, 1 + cur);
    else if (id === P.EVADE && delta > 0) d *= Math.max(0, 1 - cur);
    if (id === P.DOUBLE_RATE && d > 0) d = Math.min(d, Math.max(0, 1 - cur));
    if (id === P.DMG_DEALT && d > 0) {
      d = Math.min(d, Math.max(0, 1 - h.dealtBonus));
      h.dealtBonus += d;
    }
    const drain = id === P.LIFESTEAL_PHYS || id === P.LIFESTEAL_MAG;
    const grant = drain && d > 0 ? { id, source: this.curOwner ?? h, skill: this.cur?.isBond ? null : this.cur, weight: Math.round(d * 10000) } : null;
    if (grant) (h.drainGrants ??= new Set()).add(grant);
    if (exposure) h.exposure += d;
    h.prop.set(id, cur + d);
    return this.owned(h, () => {
      if (grant) h.drainGrants.delete(grant);
      if (exposure) h.exposure -= d;
      if (id === P.DMG_DEALT && d > 0) h.dealtBonus -= d;
      h.prop.set(id, h.p(id) - d);
    }, harmful);
  }
  release(d) {
    for (const h of this.heroes) {
      if (h === d) continue;
      const gone = h.buffs.filter((b) => b.owner === d);
      if (gone.length) { h.buffs = h.buffs.filter((b) => b.owner !== d); for (const b of gone) b.undo?.(); }
      for (const [name, state] of h.states) if (state.owner === d) h.removeState(name);
    }
    for (const undo of d.given.splice(0)) undo();
  }
  pval(sk, prop, sign, rel, src, fallback) {
    const fit = this.model?.props?.get(`${sk.id}|${prop}|${sign > 0 ? '+' : '-'}|${rel}`);
    const def = fit?.nominal ?? fit;
    if (!def) return fallback * F.redScale(sk.red, this.C);
    const stats = [src.stat[1], src.stat[2], src.stat[3], src.stat[4]];
    const x = def.mode === 0 ? 0 : def.mode === 5 ? Math.max(...stats) : stats[def.mode - 1];
    const v = (def.a + def.b * x) / 10000 * F.redScale(sk.red, this.C);
    return v > 0 ? v : fallback * F.redScale(sk.red, this.C);
  }
  healSpec(sk, rate, mode = 'zl') {
    if (this.model?.heals) for (const [k, v] of this.model.heals) if (k.startsWith(`${sk.id}|`) && v.rate != null && v.mode !== 'share') return { rate: v.rate, mode: v.mode };
    return { rate, mode };
  }
  applyState(h, name, rounds) {
    const state = h.states.get(name) ?? {};
    if (rounds === 'roundEnd') {
      if (state.actions) return false;
      state.rounds = 1;
    } else {
      if (state.actions > rounds + 1) return false;
      state.actions = rounds + Number(h !== this.actor);
      if (name === '虚弱') delete state.rounds;
    }
    state.owner = this.curOwner;
    h.states.set(name, state);
    if ((name === '震慑' || name === '技穷') && h.controlled(name)) {
      for (const sk of h.skills) if (sk.prepared) {
        sk.prepared = false;
        this.emit('SkillInterrupted', { teamId: h.teamId, heroId: h.heroId, skillId: sk.id, isInterrupted: 1 }, 2);
      }
    }
    return true;
  }
  debuff(v, name, rounds) {
    if (!v.alive || (this.curOwner && !this.curOwner.alive)) return false;
    for (const o of this.allies(v)) for (const sk of o.skills) if (this.call(o, sk, 'preventState', v, name)) return false;
    const fear = name === '畏惧';
    if (!fear) this.negative(v);
    const prior = v.states.get(name);
    if (fear && prior && prior.duration !== rounds) v.removeState(name);
    const fresh = !v.states.has(name);
    if (!this.applyState(v, name, rounds)) return false;
    if (fear) v.states.get(name).duration = rounds;
    const eff = STATUS_EFFECT[name];
    if (fresh && eff) {
      this.inDebuff = true;
      v.states.get(name).undo = this.addProp(v, eff[0], eff[1]);
      this.inDebuff = false;
      if (eff[0] <= 4 && eff[1] < 0) this.statDown(v);
    }
    this.fire('stateApplied', v, name, this.curOwner);
    if (fear && this.curOwner?.alive) this.negative(v, true);
    return true;
  }
  negativeCount(h) {
    let count = h.penalties?.size ?? 0;
    for (const state of h.states.keys()) if (state !== '清醒' && state !== '无法普攻' && state !== '无法主动') count++;
    if (h.buffs.some((b) => b.tag === '连环')) count++;
    if (h.buffs.some((b) => b.tag === '睹事知机')) count++;
    if (h.buffs.some((b) => b.tag === '逐猎')) count++;
    return count;
  }
  hasNegative(h) { return this.negativeCount(h) > 0; }
  addBuff(h, { name, rounds = 0, actions = 0, undo = null, tag = null }) {
    const o = this.curOwner;
    if (o && !o.alive) return;
    h.buffs.push({ name, rounds, actions, undo, tag, owner: o === h ? null : o });
  }

  setup() {
    const order = this.initiativeOrder();
    for (const s of this.sides) {
      const fm = FORMATIONS[s.formationId];
      let boost = 0; for (const h of s.heroes) for (const sk of h.skills) boost += this.call(h, sk, 'formationBoost') ?? 0;
      if (fm) for (const h of s.heroes) for (const [id, v] of (h.front ? fm.front : fm.back) ?? []) this.addProp(h, id, v * (1 + boost));
      const camps = {}; for (const h of s.opening ?? s.heroes) if (h.camp) camps[h.camp] = (camps[h.camp] ?? 0) + 1;
      const best = Math.max(0, ...Object.values(camps));
      s.countryPct ??= best >= 3 ? 0.1 : best === 2 ? 0.05 : 0;
      if (s.countryPct) for (const h of s.heroes) for (let k = 1; k <= 4; k++) h.stat[k] *= 1 + s.countryPct;
      const types = {}; for (const h of s.heroes) types[h.troopType] = (types[h.troopType] ?? 0) + 1;
      for (const [t, n] of Object.entries(types)) {
        if (n < 2) continue;
        for (const h of s.heroes) for (const [id, pair, trio] of TROOP_BONUS[t] ?? []) this.addProp(h, id, n === 3 ? trio : pair);
      }
    }
    for (const s of this.sides) this.applyBonds(s);
    for (const h of order) for (const sk of h.skills) if (sk.def.onGrant) this.call(h, sk, 'onGrant');
    this.reactions = { innate: [], critical: [], transfer: [], ordinary: [], either: [], late: [], last: [] };
    for (const h of order) {
      h.roundSkills = [...h.skills].sort((a, b) => Number(b.type === '被动') - Number(a.type === '被动'));
      h.actionSkills = h.roundSkills.filter((sk) => sk.def.onAct || sk.def.onAnyAct).sort((a, b) => Number(!!a.def.lateAct) - Number(!!b.def.lateAct));
      for (const sk of h.roundSkills) {
        for (const hook of DAMAGE_HOOKS) {
          if (sk.def[hook]) this.reactions[sk.def.damagePhase ?? 'ordinary'].push({ h, sk, hook });
        }
        this.call(h, sk, 'onSetup');
      }
    }
  }

  applyBonds(s) {
    const bonds = this.data.bonds ?? {};
    let lord;
    for (const [name, bond] of Object.entries(bonds)) {
      const members = s.heroes.filter((h) => bond.members.includes(h.dbName));
      const need = Number(String(bond.condition).match(/(\d)人/)?.[1] ?? 2);
      if (!members.length) continue;
      if (members.length < need && (!s.opening || s.opening.filter((h) => bond.members.includes(h.dbName ?? h.name)).length < need)) continue;
      const camp = bond.content.match(/阵营加成-【(.+?)】效果提升(\d+)%/);
      if (camp) {
        if (this.season != null && this.season < 3) continue;
        const count = (s.opening ?? s.heroes).filter((h) => h.camp === camp[1]).length;
        if (s.countryPct && (count >= 2 || (!s.opening && s.heroes.length === 2))) {
          lord = { name, rate: (count === 3 && s.heroes.length === 3 ? 0.1 : 0.05) * Number(camp[2]) / 100 };
        }
        continue;
      }
      const def = DAMAGE_BONDS[name];
      if (def) {
        this.bonds.push({ side: s.idx, name, members: members.map((h) => h.dbName), text: bond.content, modelled: true });
        for (const h of members) (h.damageBonds ??= []).push({ name, def, isBond: true });
        continue;
      }
      const spec = parseBond(bond.content);
      this.bonds.push({ side: s.heroes[0]?.side ?? 0, name, members: members.map((h) => h.dbName), text: bond.content, modelled: !!spec });
      if (!spec) continue;
      const apply = () => {
        for (const h of members) for (const ef of spec.effects) {
          const v = ef.v * (spec.perMember ? members.length : 1);
          let undo;
          if (ef.kind === 'statPct') undo = this.addProp(h, ef.stat, h.stat[ef.stat] * v);
          else if (ef.kind === 'stat') undo = this.addProp(h, ef.stat, v);
          else if (ef.kind === 'vsStatus') h.vsStatus = v;
          else if (ef.kind === 'skipPreparation') { h.preparationBonus = v; undo = () => { h.preparationBonus = 0; }; }
          else if (ef.kind === 'topStat') undo = this.addProp(h, [1, 2, 3, 4].reduce((a, k) => (h.stat[k] > h.stat[a] ? k : a), 1), v);
          else undo = this.addProp(h, ef.id, v);
          if (spec.rounds) this.addBuff(h, { name, rounds: spec.rounds, undo });
        }
      };
      const from = name === '南疆烽沏' ? 1 : spec.from;
      if (from) this.pending.push({ round: from, run: apply }); else apply();
    }
    if (lord) {
      for (const h of s.heroes) for (let k = 1; k <= 4; k++) h.stat[k] += h.baseStats[k - 1] * lord.rate;
      this.bonds.push({ side: s.idx, name: lord.name, members: s.heroes.map((h) => h.dbName), text: `全队基础属性提升${lord.rate * 100}%`, modelled: true });
    }
  }

  grantAmbush(holder, src, sk, amount, duration) {
    const pool = { src, sk, left: Math.min(1500 - holder.ambush, amount) };
    if (pool.left <= 0) return;
    holder.ambush += pool.left;
    (holder.ambushes ??= []).push(pool);
    this.addBuff(holder, { name: sk.name, ...duration, undo() {
      holder.ambush -= pool.left;
      holder.ambushes.splice(holder.ambushes.indexOf(pool), 1);
    } });
  }

  bondDamaged(h, source) {
    if (h.alive && h.damageBonds) for (const bond of h.damageBonds) this.call(h, bond, 'onDamaged', source);
  }

  consumeResist(vic, tab) {
    const layers = vic.p(P.RESIST_LAYERS);
    if (layers < 1) return 0;
    const rate = this.E.RESIST_MIN + this.rand() * (this.E.RESIST_MAX - this.E.RESIST_MIN);
    vic.prop.set(P.RESIST_LAYERS, layers - 1);
    this.emit('ResistEffect', { teamId: vic.teamId, heroId: vic.heroId, resist: 1, resistRate: Math.ceil(rate * 100) }, tab);
    return rate;
  }

  incoming(vic) {
    for (const sk of vic.skills) if (sk.def.onIncoming) this.call(vic, sk, 'onIncoming');
  }

  evade(att, vic, tab = 2) {
    const rate = vic.p(P.EVADE);
    if (rate <= 0 || !this.chance(rate, 'evade')) return false;
    this.emit('EvadeDamageSuccess', { teamId: vic.teamId, heroId: vic.heroId, srcTeamId: att.teamId, srcHeroId: att.heroId }, tab);
    for (const sk of vic.skills) this.call(vic, sk, 'onEvade', att);
    return true;
  }

  hit(att, vic, { coef = 1, type = 'phys', cat = 'normal', skill = null, noEvade = false, tab = 2, attackStat = null, extraAttack = null, credit = null, ignoreDef = false, noCrit = false, noRed = false, takenScale = 1, afterLoss = null }) {
    if (this.over() || !vic.alive || !att.alive || (credit && !credit.alive)) return 0;
    const E = this.E;
    let hitBonus = 0;
    for (const o of this.heroes) if (o.alive) for (const sk of o.skills) if (sk.def.onBeforeHit) hitBonus += this.call(o, sk, 'onBeforeHit', att, vic, type, skill) ?? 0;
    if (this.over() || !vic.alive || !att.alive || (credit && !credit.alive)) return 0;
    coef *= (noRed ? 1 : F.redScale(skill?.red, this.C)) * (skill ? this.model?.engine?.dmg?.[skill.name] ?? 1 : 1);
    this.incoming(vic);
    if (!noEvade && this.evade(att, vic, tab)) return 0;
    const A = attackStat ? att.stat[attackStat] : type === 'phys' ? att.stat[1] : att.stat[2];
    const D = ignoreDef ? 0 : F.defence(type, vic.stat[2], vic.stat[3], att.p(type === 'phys' ? P.ARMOR_PEN : P.MAG_PEN), this.C);
    const scaleTaken = (rate) => rate < 0 ? rate * takenScale : rate;
    const takenCat = scaleTaken(F.takenCategory(cat, (id) => vic.p(id)));
    const mult = F.propMultiplier({
      dealt: att.p(P.DMG_DEALT), dealtType: att.p(type === 'phys' ? P.PHYS_DEALT : P.MAG_DEALT),
      dealtCat: F.dealtCategory(cat, (id) => att.p(id), (id) => (credit ?? att).p(id)),
      taken: scaleTaken(vic.p(P.DMG_TAKEN)), takenType: scaleTaken(vic.p(type === 'phys' ? P.PHYS_TAKEN : P.MAG_TAKEN)),
      takenCat,
      levelDealt: F.levelDealt(att, this.C), levelTaken: F.levelTaken(vic, this.C),
    }, this.C);
    const noise = 1 + (this.rand() * 2 - 1) * E.DMG_NOISE;
    let hitMul = 1 + hitBonus;
    if (att.vsStatus && hasActiveStatus(vic)) hitMul *= 1 + att.vsStatus;
    for (const o of this.sides[att.side].heroes) if (o.alive) for (const sk of o.skills) {
      if (sk.def.dealtFactor) hitMul *= this.call(o, sk, 'dealtFactor', att, vic, type);
    }
    for (const sk of vic.skills) hitMul *= this.call(vic, sk, 'takenFactor', att) ?? 1;
    for (const o of this.sides[vic.side].heroes) if (o.alive) for (const sk of o.skills) {
      hitMul *= this.call(o, sk, 'takenFactorFor', vic, att, skill, credit ?? att) ?? 1;
      if (sk.def.onThreat) this.call(o, sk, 'onThreat', vic);
    }
    let crit = false, forced = null;
    const critRate = att.p(type === 'phys' ? P.CRIT_RATE : P.MAGCRIT_RATE);
    for (const sk of att.skills) if (sk.def.critRoll && this.call(att, sk, 'critRoll', vic, type, cat)) forced = sk;
    const gift = noCrit || cat === 'normal' ? -1 : att.buffs.findIndex((b) => b.tag === '洛神');
    if (gift >= 0) att.buffs.splice(gift, 1);
    if (!noCrit && (forced || gift >= 0 || (critRate > 0 && this.chance(critRate, 'crit')))) {
      crit = true;
      const factor = E.CRIT_DMG + att.p(type === 'phys' ? P.CRIT_DMG : P.MAGCRIT_DMG);
      hitMul *= factor;
      this.emit('FatalEffect', { teamId: att.teamId, heroId: att.heroId, damageType: type === 'phys' ? 1 : 2, fatal: Math.trunc(factor * 1000) }, tab);
    }
    const resisted = this.consumeResist(vic, tab);
    hitMul *= 1 - resisted;
    if (att.controlled('虚弱')) hitMul *= 1 - E.WEAK;
    const input = { troops: att.troops, A, D, type, attackRed: att.red, defenceRed: vic.red, coef, mult, takenCat, hit: noise, counter: F.counter(att.troopType, vic.troopType, this.C, !!att.wudang, !!vic.wudang) };
    let raw = F.damage(input, this.C);
    if (extraAttack) raw += F.damage({ ...input, A: att.stat[extraAttack.stat], coef: coef * extraAttack.share }, this.C);
    let dmg = Math.max(1, F.resolveHit(raw, hitMul));
    const orig = vic;
    let prot = null;
    for (const sk of vic.skills) if (!prot) prot = this.call(vic, sk, 'redirect', att, dmg) ?? null;
    if (!prot) for (const o of this.allies(vic)) { if (o === vic || prot) continue; for (const sk of o.skills) if (!prot) prot = this.call(o, sk, 'redirectAlly', vic, att, dmg) ?? null; }
    if (prot && prot.to.alive) {
      vic = prot.to;
      dmg = Math.max(1, Math.ceil(dmg * prot.factor));
      this.emit('UnderDamage', { applyTeamId: orig.teamId, applyHeroId: orig.heroId, provideTeamId: vic.teamId, provideHeroId: vic.heroId }, tab);
      if (prot.canEvade && !noEvade && this.evade(att, vic, tab)) {
        if (resisted) this.fire('resistUsed', orig);
        return 0;
      }
    }
    let beforeCap = 0;
    const land = (to, n) => {
      const absorbed = F.ambushAbsorption(n, to.ambush, this.C);
      const spent = absorbed ? [] : null;
      if (absorbed) {
        to.ambush -= absorbed;
        let left = absorbed;
        for (const pool of to.ambushes) {
          const used = Math.min(left, pool.left);
          if (!used) continue;
          pool.left -= used;
          left -= used;
          spent.push({ pool, used });
          if (!left) break;
        }
      }
      if (to === vic) beforeCap = n - absorbed;
      n = Math.min(to.troops, n - absorbed);
      if (n === to.troops && to.skills.some((sk) => sk.def.preventLethal && this.call(to, sk, 'preventLethal'))) n = 0;
      this.lose(to, n, credit ?? att, skill, cat, tab, crit);
      if (spent) for (const { pool, used } of spent) {
        if (!to.alive || !att.alive) break;
        this.desert(att, used, pool.src, pool.sk, '被动', tab + 1);
      }
      return n;
    };
    let opened = null;
    if (!vic.sharing && att.side !== vic.side) for (const o of this.allies(vic)) for (const sk of o.skills) if (!opened) { const rate = this.call(o, sk, 'shareRate', vic, dmg); if (rate) opened = vic.sharing = { rate }; }
    if (vic.sharing && att.side !== vic.side) {
      dmg = Math.min(vic.troops, dmg);
      const part = Math.ceil(vic.sharing.rate * dmg);
      for (const o of this.allies(vic)) if (o !== vic && dmg > part) {
        dmg -= part;
        this.emit('DoShareDamage', { applyTeamId: o.teamId, applyHeroId: o.heroId }, tab);
        const lost = land(o, part);
        afterLoss?.(o, lost);
      }
    }
    const drainBase = dmg;
    dmg = land(vic, dmg);
    if (this.over()) return dmg;
    if (resisted) this.fire('resistUsed', orig);
    if (forced) this.call(att, forced, 'onForcedCrit', dmg ? beforeCap : 0);
    if (crit) for (const sk of att.skills) this.call(att, sk, 'onCrit', vic, dmg, { type, cat, skill });
    const info = { type, cat, skill, crit };
    this.react(this.reactions.innate, att, vic, dmg, info);
    afterLoss?.(vic, dmg);
    if (crit) this.react(this.reactions.critical, att, vic, dmg, info);
    const drainId = type === 'phys' ? P.LIFESTEAL_PHYS : P.LIFESTEAL_MAG;
    const ls = att.p(drainId);
    if (ls > 0 && att.alive && dmg > 0) {
      const healed = this.recover(att, Math.ceil(drainBase * ls), att, null, tab, 11, Math.ceil);
      if (healed) this.creditDrain(att, drainId, healed);
    }
    this.afterDamage(att, vic, dmg, info);
    if (opened) vic.sharing = null;
    return dmg;
  }

  lend(from, to, amount) {
    if (!amount) return;
    from.troops -= amount;
    to.troops += amount;
    (this.loans ??= []).push({ from: from.key, to: to.key, amount, total: to.troops });
    this.emit('TroopNumAdd', { teamId: to.teamId, heroId: to.heroId, changeNum: amount, resultNum: to.troops }, 1);
    this.emit('TroopNumReduce', { teamId: from.teamId, heroId: from.heroId, changeNum: amount, resultNum: from.troops }, 1);
  }

  settleLoans(heroes) {
    const units = new Map(heroes.map((h) => [h.key, h]));
    for (const loan of this.loans) {
      const from = units.get(loan.from), to = units.get(loan.to);
      const returned = Math.floor(to.troops * loan.amount / loan.total);
      if (!returned) continue;
      to.beforeReturn = to.troops;
      to.troops -= returned;
      if (from.troops > 0) {
        from.beforeReturn = from.troops;
        from.troops += returned;
      }
    }
  }

  transfer(att, vic, amount, skill, cat) {
    if (!att.alive || !vic.alive || this.over()) return;
    this.incoming(vic);
    if (this.evade(att, vic)) return;
    const dmg = Math.min(vic.troops, specialLoss(vic, amount));
    this.lose(vic, dmg, att, skill, cat);
    if (this.over()) return;
    const info = { type: 'transfer', cat, skill, crit: false };
    this.react(this.reactions.innate, att, vic, dmg, info);
    this.afterDamage(att, vic, dmg, info);
  }

  afterDamage(att, vic, dmg, info) {
    this.bondDamaged(vic, att);
    if (info.type !== 'transfer') this.react(this.reactions.transfer, att, vic, dmg, info);
    this.react(this.reactions.ordinary, att, vic, dmg, info);
    this.react(this.reactions.either, att, vic, dmg, info);
    this.react(this.reactions.late, att, vic, dmg, info);
    this.depth++;
    if (att.alive && att.damageBonds) for (const bond of att.damageBonds) this.call(att, bond, 'onDealt', info.type);
    this.depth--;
    this.react(this.reactions.last, att, vic, dmg, info);
  }

  react(effects, att, vic, dmg, info) {
    for (const { h, sk, hook } of effects) {
      if (!h.alive) continue;
      if (hook === 'onEachDealt') {
        if (h === att) this.call(h, sk, hook, vic, dmg, info);
      } else if (hook === 'onAnyEachDealt') {
        this.call(h, sk, hook, att, vic, dmg, info);
      } else if (hook === 'onEachDamaged') {
        if (h !== vic || !dmg) continue;
        this.depth++;
        this.call(h, sk, hook, att, dmg, info);
        this.depth--;
      } else {
        this.depth++;
        if (hook === 'onDamaged' && h === vic) this.call(h, sk, hook, att, dmg, info);
        if (hook === 'onDealt' && h === att) this.call(h, sk, hook, vic, dmg, info);
        if (hook === 'onAnyDealt') this.call(h, sk, hook, att, vic, dmg, info);
        if (hook === 'onAnyDamaged') this.call(h, sk, hook, vic, att, dmg, info);
        this.depth--;
      }
    }
  }

  desert(vic, dmg, att, skill, cat, tab = 2) {
    if (this.over()) return;
    if (!vic.alive || !att.alive) return;
    const resisted = this.consumeResist(vic, tab);
    this.lose(vic, specialLoss(vic, dmg), att, skill, cat, tab);
    if (resisted) this.fire('resistUsed', vic);
  }

  lose(vic, dmg, att, skill, cat, tab = 2, crit = false) {
    if (this.over()) return;
    dmg = Math.min(vic.troops, dmg);
    const wounded = Math.floor(dmg * this.C.WOUND_RATE);
    vic.troops -= dmg; vic.wounded += wounded; vic.dead += dmg - wounded;
    if (att && att.side !== vic.side) { att.totals.damage += dmg; const k = cat === 'normal' ? '普攻' : skill?.name ?? '?'; att.totals.bySkill[k] = (att.totals.bySkill[k] ?? 0) + dmg; att.totals.hitsBySkill[k] = (att.totals.hitsBySkill[k] ?? 0) + 1; }
    if (cat === 'normal') this.emit('SoldierNumLossNormal', { teamId: vic.teamId, heroId: vic.heroId, changeSoldierNum: dmg, resultSoldierNum: vic.troops, srcTeamId: att.teamId, woundSoldierNum: vic.wounded, overHeadInfoType: crit ? 1 : 0, srcHeroId: att.heroId }, tab);
    else this.emit('SoldierNumLossByHeroSkill', { teamId: vic.teamId, targetHeroId: vic.heroId, heroId: att?.heroId, skillId: skill?.id ?? 0, skillName: skill?.name, changeSoldierNum: dmg, resultSoldierNum: vic.troops, team2Id: att?.teamId, woundSoldierNum: vic.wounded, overHeadInfoType: crit ? 1 : 0 }, tab);
    if (vic.troops <= 0) {
      this.decided = this.sides[vic.side].heroes.every((h) => !h.alive);
      this.emit('BattleHeroSolderNumToZero', { teamId: vic.teamId, heroId: vic.heroId }, tab);
      vic.deadRound = this.round;
      for (const sk of vic.skills) this.call(vic, sk, 'onDeath');
      this.release(vic);
    }
  }

  creditDrain(h, id, healed) {
    if (!h.drainGrants?.size) return;
    const weights = new Map();
    let total = 0;
    for (const grant of h.drainGrants) {
      if (grant.id !== id) continue;
      const key = grant.skill ?? grant.source;
      const part = weights.get(key) ?? { source: grant.source, skill: grant.skill, weight: 0 };
      part.weight += grant.weight;
      weights.set(key, part);
      total += grant.weight;
    }
    if (!total) return;
    const portions = [...weights.values()].sort((a, b) => a.weight - b.weight);
    let remaining = healed;
    for (const part of portions) {
      const { source, skill, weight } = part;
      const share = part === portions.at(-1) ? remaining : Math.floor(healed * weight / total);
      remaining -= share;
      if (skill && share) this.onDrain?.(source.key, skill.name, share);
      if (source === h) continue;
      source.drainCredit = (source.drainCredit ?? 0) + share;
      h.drainCredit = (h.drainCredit ?? 0) - share;
    }
  }

  recover(tgt, amount, src, skill, tab = 2, reason = 6, round = Math.round, actor = src) {
    if (this.over() || !tgt.alive || (src && !src.alive)) return 0;
    if (reason !== 11 && actor?.alive && actor.skills.some((sk) => sk.def.doubleHeal && this.call(actor, sk, 'doubleHeal'))) amount *= 2;
    if (tgt.controlled('断粮')) amount *= this.C.FORBID_HEAL;
    const amt = Math.max(0, Math.min(tgt.wounded, round(amount)));
    tgt.troops += amt; tgt.wounded -= amt; tgt.totals.healRecv += amt;
    if (src) { src.totals.healing += amt; const k = reason === 11 ? '倒戈/攻心' : skill?.name ?? '?'; src.totals.healBySkill[k] = (src.totals.healBySkill[k] ?? 0) + amt; }
    this.emit('RecoverHeroSoldierNum', { teamId: tgt.teamId, heroId: tgt.heroId, changeSoldierNum: amt, resultSoldierNum: tgt.troops, srcTeamId: src?.teamId, woundSoldierNum: tgt.wounded, srcHeroId: src?.heroId, sourceReason: reason, skillId: skill?.id ?? 0, skillName: reason === 11 ? '倒戈/攻心' : skill?.name, buffId: 0 }, tab);
    if (reason !== 11 && skill && src?.alive && skill === src.skills[0]) {
      for (const sk of src.skills) this.call(src, sk, 'onInnateHeal', tgt);
    }
    return amt;
  }

  heal(src, tgt, rate, mode = 'zl', skill = null, tab = 2) {
    const actor = skill?.def?.selfRecovery ? tgt : src;
    const amount = F.heal({ rate: rate * F.redScale(skill?.red, this.C) * (skill ? this.model?.engine?.heal?.[skill.name] ?? 1 : 1), stats: { wl: actor.stat[1], zl: actor.stat[2], ts: actor.stat[3], xg: actor.stat[4] }, mode, healTaken: tgt.p(P.HEAL_TAKEN), troops: actor.troops }, this.C);
    return this.recover(tgt, amount, src, skill, tab, 6, Math.ceil, actor);
  }

  control(tgt, state, rounds) {
    return this.debuff(tgt, state, rounds);
  }

  grantSkill(h, name) {
    const info = this.data.skills[name];
    if (!info || h.skills.some((k) => k.name === name)) return null;
    const sk = { id: this.data.skillId(name) ?? 0, name, type: info.type, prob: info.prob, desc: info.desc, granted: true };
    const obj = { ...sk, def: skillDef(sk), prepared: false, counters: {} };
    h.skills.push(obj);
    return obj;
  }

  fire(event, ...args) {
    const hook = `on${event[0].toUpperCase()}${event.slice(1)}`;
    for (const o of this.heroes) if (o.alive) for (const sk of o.skills) this.call(o, sk, hook, ...args);
  }

  targetWeight(h) {
    const start = h.troops + h.wounded + h.dead;
    const share = Math.min(1, h.troops / (start * this.E.FULL_WEIGHT_RATIO));
    return Math.max(this.E.MIN_TARGET_WEIGHT, h.formationWeight * share);
  }

  weightSum(pool) { return pool.reduce((sum, h) => sum + this.targetWeight(h), 0); }

  pickWeighted(pool) {
    let pick = this.rand() * this.weightSum(pool);
    for (const h of pool) {
      pick -= this.targetWeight(h);
      if (pick < 0) return h;
    }
    return pool.at(-1);
  }

  pickByRow(en) {
    if (!en.length) return null;
    const marked = en.filter((x) => x.p(P.HIT_RATE) > 0);
    if (marked.length && en.length > 1) {
      if (this.roll(this.E.MARK_SHARE)) return this.pick(marked);
      if (marked.length === 1) en = en.filter((h) => h !== marked[0]);
    }
    const fr = en.filter((x) => x.front), bk = en.filter((x) => !x.front);
    if (!fr.length || !bk.length) return this.pickWeighted(en);
    const back = this.weightSum(bk);
    return this.pickWeighted(this.roll(back / (back + this.weightSum(fr))) ? bk : fr);
  }
  sampleByRow(en, n) { const left = [...en]; const out = []; while (left.length && out.length < n) { const v = this.pickByRow(left); out.push(v); left.splice(left.indexOf(v), 1); } return out; }

  targetOrder(pool) { return pool.length > 1 ? this.sampleByRow(pool, pool.length) : pool; }

  sampleAllies(h, n, skipSelf = false) {
    const team = this.allies(h);
    const pool = skipSelf ? team.filter((v) => v !== h) : team;
    return this.sampleFormation(h, team, n, pool) ?? this.sample(pool, n);
  }

  sampleFormation(h, team, n, pool = team) {
    if (team.length !== 3 || pool.length <= n || h.controlled('混乱') || team.some((v) => v.p(P.HIT_RATE) !== 0)) return null;
    const out = [];
    while (out.length < n) {
      const v = this.pickWeighted(pool);
      out.push(v);
      pool.splice(pool.indexOf(v), 1);
    }
    return out;
  }

  randomTarget(h, allowSelf = false) {
    const pool = this.heroes.filter((x) => x.alive && (allowSelf || x !== h));
    return pool.length ? this.pick(pool) : null;
  }

  normalTarget(h) {
    if (h.controlled('混乱')) return this.randomTarget(h);
    const en = this.enemies(h);
    if (!en.length) return null;
    if (h.taunter && h.controlled('嘲讽') && h.taunter.alive) return h.taunter;
    return this.pickByRow(en);
  }

  castTarget(h, original, allowSelf = false) {
    return original?.alive && h.controlled('混乱') ? this.randomTarget(h, allowSelf) : original;
  }

  castTargets(h, spec) {
    const original = Array.isArray(spec) ? spec : this.targets(h, spec);
    if (spec === 'self' || !h.controlled('混乱')) return original;
    return this.confusedTargets(h, original, spec);
  }

  *confusedTargets(h, original, spec) {
    const allowSelf = typeof spec === 'string' && spec.startsWith('ally_');
    for (const v of original) {
      if (!h.alive || this.over()) return;
      if (spec === 'self_and_ally' && v === h) yield h;
      else if (h.controlled('混乱')) yield this.randomTarget(h, allowSelf);
      else if (v.alive) yield v;
      else {
        const candidates = this.targets(h, Array.isArray(spec) ? 'enemy_1' : spec);
        const replacement = candidates.find((x) => spec !== 'self_and_ally' || x !== h);
        if (replacement) yield replacement;
      }
    }
  }

  targets(h, spec) {
    const en = this.enemies(h), al = this.allies(h);
    switch (spec) {
      case 'enemy_all': return this.targetOrder(en);
      case 'enemy_1': return this.sampleByRow(en, 1);
      case 'enemy_2': return this.sampleFormation(h, en, 2) ?? this.sampleByRow(en, 2);
      case 'enemy_3': return this.sampleByRow(en, 3);
      case 'enemy_lowest': return en.length ? [en.reduce((a, b) => (b.troops < a.troops ? b : a))] : [];
      case 'enemy_stat_1_min': case 'enemy_stat_2_min': case 'enemy_stat_3_min': case 'enemy_stat_4_min': { const k = Number(spec[11]); return en.length ? [en.reduce((a, b) => (b.stat[k] < a.stat[k] ? b : a))] : []; }
      case 'enemy_stat_1_max': case 'enemy_stat_2_max': case 'enemy_stat_3_max': case 'enemy_stat_4_max': { const k = Number(spec[11]); return en.length ? [en.reduce((a, b) => (b.stat[k] > a.stat[k] ? b : a))] : []; }
      case 'self': return [h];
      case 'attack_target': return h.lastTarget?.alive ? [h.lastTarget] : this.sampleByRow(en, 1);
      case 'ally_all': return this.targetOrder(al);
      case 'ally_1': return this.sample(al, 1);
      case 'ally_2': return this.sampleAllies(h, 2);
      case 'ally_lowest': return al.length ? [al.reduce((a, b) => (b.troops < a.troops ? b : a))] : [];
      case 'self_and_ally': return [h, ...(this.cur?.def.generic ? this.sample(al.filter((x) => x !== h), 1) : this.sampleAllies(h, 1, true))];
      case 'allies_2_other': return this.sample(al.filter((x) => x !== h), 2);
      default: return [];
    }
  }

  runEffects(h, sk, effects, cat) {
    let last = null, leadingControl = null;
    const had = new Map(this.heroes.map((x) => [x, new Set(x.states.keys())]));
    const applyControl = (v, ef) => {
      if (!v.alive || (ef.requires && !had.get(v)?.has(ef.requires))) return;
      if (ef.each != null && !this.chance(ef.each)) return;
      if (this.control(v, ef.state, ef.rounds) && ef.state === '嘲讽') v.taunter = h;
    };
    for (let i = 0; i < effects.length; i++) {
      const ef = effects[i];
      if (this.over() || !h.alive) return;
      if (ef.chance != null && !this.chance(ef.chance)) continue;
      const reuse = last && (ef.sameTargets || (ef.kind === 'damage' && ef.target === leadingControl));
      const tg = reuse ? last.filter((x) => x.alive) : this.castTargets(h, ef.target);
      leadingControl = !reuse && ef.kind === 'control' && ef.sameTargets && h.controlled('混乱') ? ef.target : null;
      if (ef.kind === 'custom') { last = [...tg]; ef.run(this, h, sk, last); continue; }
      const next = effects[i + 1];
      const paired = ef.kind === 'damage' && !ef.sameTargets && next?.kind === 'control' && next.sameTargets && next.target === ef.target && next.chance == null;
      if (paired) i++;
      last = [];
      for (const v of tg) {
        last.push(v);
        if (ef.kind === 'damage') {
          this.hit(h, v, { coef: ef.coef * (ef.type === 'mag' ? this.C.MAG_SCALE : 1), type: ef.type, cat, skill: sk, tab: 3 });
          if (paired && h.alive) applyControl(v, next);
        } else if (ef.kind === 'heal') this.heal(h, v, ef.rate, ef.mode, sk, 3);
        else if (ef.kind === 'control') applyControl(v, ef);
        else if (ef.kind === 'prop') { const undo = this.addProp(v, ef.prop, ef.value); this.addBuff(v, { name: sk.name, rounds: ef.rounds ?? 0, undo }); }
      }
    }
  }

  launch(h, sk, cat, repeat = false) {
    if (this.over()) return;
    h.totals.launches[sk.name] = (h.totals.launches[sk.name] ?? 0) + 1;
    this.emit('SkillLaunch', { teamId: h.teamId, heroId: h.heroId, skillId: sk.id, skillName: sk.name }, 2);
    if (sk.def.onLaunch) this.call(h, sk, 'onLaunch');
    else { const prev = this.cur, prevOwner = this.curOwner; this.cur = sk; this.curOwner = h; this.runEffects(h, sk, sk.def.effects ?? [], cat); this.cur = prev; this.curOwner = prevOwner; }
    if (cat === '追击') {
      for (const s2 of h.skills) this.call(h, s2, 'afterPursuit', sk);
      if (h.alive && !this.over()) this.fire('pursuitLaunched', h, sk);
    }
    if (cat === '主动' && !this.over()) this.fire('activeLaunched', h, sk);
    if (repeat || !h.alive || this.over()) return;
    if (this.call(h, sk, 'repeat')) this.launch(h, sk, cat, true);
    if (cat === '主动' && h.alive && !this.over() && h.skills.some((s) => this.call(h, s, 'repeatActive', sk))) {
      this.emit('SkillDoubleLaunch', { teamId: h.teamId, heroId: h.heroId, skillId: sk.id }, 2);
      this.launch(h, sk, cat, true);
    }
  }

  normalAttack(h, allowPursuit = true, counterTarget = null) {
    if (this.over()) return;
    const v = counterTarget ? this.castTarget(h, counterTarget) : this.normalTarget(h);
    if (!v) return;
    for (const sk of h.skills) this.call(h, sk, 'beforeNormal', v);
    h.totals.normalAttacks++; h.lastTarget = v;
    this.emit(counterTarget ? 'FightBack' : 'NormalAttack', {
      teamId: h.teamId, heroId: h.heroId, targetHeroId: v.heroId, targetTeamId: v.teamId,
    }, counterTarget ? 3 : 2);
    const damage = this.hit(h, v, { coef: counterTarget ? 1.5 + h.p(P.COUNTER_DMG) : 1, type: 'phys', cat: 'normal', tab: 3 });
    for (const sk of h.skills) this.call(h, sk, 'afterNormal', v, damage);
    for (const o of this.heroes) if (o.alive) for (const sk of o.skills) this.call(o, sk, 'onAnyNormal', h, v, damage);
    if (allowPursuit) for (const sk of h.skills) {
      if (this.over()) return;
      if (sk.type !== '追击' || !h.alive) continue;
      const p = (sk.prob ?? 0) / 100 + h.p(P.PURSUIT_RATE);
      if (this.skillRoll(sk, p, 'launch', h)) this.launch(h, sk, '追击');
      else this.emit('SkillLaunchFailed', { teamId: h.teamId, heroId: h.heroId, skillId: sk.id }, 3);
    }
    if (counterTarget || !damage || !h.alive || !v.alive || v.side === h.side) return;
    const rate = v.p(P.COUNTER_RATE);
    if (rate > 0 && v.countersThisRound < 5 && !v.disarmed() && !v.controlled('震慑') && this.roll(rate)) {
      v.countersThisRound++;
      this.normalAttack(v, false, h);
    }
  }

  beginPreparation(h, sk) {
    if (!sk.def.prepare || (this.round === 1 && sk.def.skipFirstPreparation)) return false;
    this.emit('PrepareSkillInitiate', { teamId: h.teamId, heroId: h.heroId, skillId: sk.id, skillName: sk.name }, 2);
    if (h.preparationSkips > 0) { h.preparationSkips--; return false; }
    const chance = (h.preparationBonus ?? 0) + (this.round <= h.huangTianUntil ? 0.5 : 0);
    return !chance || !this.roll(chance);
  }

  attemptActive(h, sk, retry = false) {
    const p = (sk.prob ?? 0) / 100 + h.p(P.ACTIVE_RATE) + (sk.rateBonus ?? 0);
    const ok = retry ? this.chance(p, 'launch', h, sk) : this.skillRoll(sk, p, 'launch', h);
    this.fire('activeAttempt', h, sk);
    if (!h.alive || this.over()) return;
    if (ok) {
      if (this.beginPreparation(h, sk)) sk.prepared = true;
      else this.launch(h, sk, '主动');
      return;
    }
    this.emit('SkillLaunchFailed', { teamId: h.teamId, heroId: h.heroId, skillId: sk.id }, 2);
    if (retry) return;
    for (const o of this.allies(h)) {
      if (o === h) continue;
      for (const s of o.skills) {
        const spend = this.call(o, s, 'reroll', h, sk);
        if (!spend) continue;
        this.attemptActive(h, sk, true);
        spend();
        return;
      }
    }
  }

  act(h, order) {
    this.emit('BattleStartAct', { teamId: h.teamId, heroId: h.heroId }, 1);
    this.onAction?.(h.side, (id) => h.p(id));
    h.tickBuffs('actions');
    h.tickStates('actions');
    for (const o of order) for (const sk of o.actionSkills) {
      if (!o.alive) break;
      if (o === h && sk.def.onAct) this.call(o, sk, 'onAct');
      else if (sk.def.onAnyAct) this.call(o, sk, 'onAnyAct', h);
      else continue;
      if (!h.alive || this.over()) return;
    }
    if (!h.alive || this.over()) return;
    if (h.controlled('震慑')) return;
    if (!h.states.has('无法主动') && !h.controlled('技穷')) {
      for (const sk of h.skills) {
        if (sk.type !== '主动' || !h.alive) continue;
        if (sk.prepared) {
          sk.prepared = false;
          this.fire('activeAttempt', h, sk);
          if (!h.alive || this.over()) return;
          this.launch(h, sk, '主动');
          if (this.over()) return;
          continue;
        }
        this.attemptActive(h, sk);
        if (this.over()) return;
      }
    }
    if (!h.alive) return;
    if (h.disarmed()) {
      for (const sk of h.skills) this.call(h, sk, 'onBlockedNormal');
      return;
    }
    this.normalAttack(h);
    if (!this.over() && h.alive && h.p(P.DOUBLE_RATE) > 0 && this.chance(h.p(P.DOUBLE_RATE))) { this.emit('NormalAttackDouble', { teamId: h.teamId, heroId: h.heroId }, 2); this.normalAttack(h); }
  }

  turn(h, order) {
    this.actor = h;
    this.act(h, order);
    if (!this.over()) for (const o of this.heroes) if (o.alive) for (const sk of o.skills) this.call(o, sk, 'onAnyActEnd', h);
    this.actor = null;
  }

  over() { return this.decided; }

  roundEffects(order, hook) {
    for (const h of order) for (const sk of h.roundSkills) {
      if (!h.alive) break;
      if (!sk.def[hook]) continue;
      this.call(h, sk, hook);
      if (this.over()) return;
    }
  }

  endRound(order) {
    this.roundEffects(order, 'onRoundEnd');
    for (const h of this.heroes) {
      h.tickBuffs('rounds');
      h.tickStates('rounds');
    }
  }

  initiativeOrder() {
    const [left, right] = this.sides.map((s) => s.heroes.filter((h) => h.alive).sort((a, b) => b.stat[4] - a.stat[4] || a.slot - b.slot));
    const order = [];
    let i = 0, j = 0;
    while (i < left.length && j < right.length) {
      const lead = left[i].stat[4] - right[j].stat[4];
      const swing = (this.rand() - this.rand()) * this.E.SPEED_RANGE;
      order.push(lead + swing >= 0 ? left[i++] : right[j++]);
    }
    while (i < left.length) order.push(left[i++]);
    while (j < right.length) order.push(right[j++]);
    return order;
  }

  actionOrder() { return this.initiativeOrder(); }

  run() {
    for (const h of this.heroes) h.maxStart = h.troops;
    this.emit('BattleTeamFormat', {}, 0);
    this.setup();
    for (this.round = 1; this.round <= this.E.MAX_ROUNDS; this.round++) {
      this.emit('BattleRound', { round: this.round }, 0);
      for (const h of this.heroes) h.countersThisRound = 0;
      const order = this.actionOrder();
      for (const p of this.pending) if (p.round === this.round) p.run();
      this.roundEffects(order, 'onRoundStart');
      if (this.over()) break;
      for (const h of order) { if (h.alive) this.turn(h, order); if (this.over()) break; }
      this.emit('BattleRoundActionEnd', { round: this.round }, 1);
      if (!this.over()) this.endRound(order);
      if (this.over()) break;
    }
    const aAlive = this.sides[0].heroes.some((h) => h.alive), dAlive = this.sides[1].heroes.some((h) => h.alive);
    const winner = aAlive && dAlive ? 'draw' : aAlive ? 'attacker' : dAlive ? 'defensive' : 'draw';
    if (winner === 'draw') this.emit('BattleDraw', {}, 0);
    else this.emit('BattleResult', { teamId: this.sides[winner === 'attacker' ? 0 : 1].teamId, loseTeamId: this.sides[winner === 'attacker' ? 1 : 0].teamId }, 0);
    for (const h of this.heroes) if (h.drainCredit) {
      h.totals.healing += h.drainCredit;
      const heals = h.totals.healBySkill;
      heals['倒戈/攻心'] = (heals['倒戈/攻心'] ?? 0) + h.drainCredit;
    }
    this.result = {
      winner, rounds: Math.min(this.round, this.E.MAX_ROUNDS), bonds: this.bonds,
      heroes: this.heroes.map((h) => ({ key: h.key, name: h.name, side: h.side, troops: h.troops, wounded: h.wounded, damage: h.totals.damage, healing: h.totals.healing, bySkill: h.totals.bySkill, hitsBySkill: h.totals.hitsBySkill, healBySkill: h.totals.healBySkill, launches: h.totals.launches, normalAttacks: h.totals.normalAttacks, deadRound: h.deadRound ?? null })),
    };
    if (this.loans) this.settleLoans(this.result.heroes);
    return this.result;
  }
}

export function simulate(lineup, opts = {}) {
  const bt = new Battle(lineup, opts);
  const result = bt.run();
  return opts.log ? { ...result, log: bt.log } : result;
}
