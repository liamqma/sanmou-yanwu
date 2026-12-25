import { parseArgs } from 'node:util';
import { Battle } from './engine/engine.mjs';
import { skillDef } from './engine/skills.mjs';
import { loadAll, loadStatic } from './load.mjs';
import { loadEngineModel } from './model.mjs';
import { buildStatLookup, hkey } from './replay.mjs';
import { engineData, lineupFromBattle } from './lineup.mjs';
import { dateOf, isDate, oldRules } from './cohorts.mjs';

const states = new Map(Object.entries({
  震慑: [1000, 1012], 缴械: [1002, 1013], 技穷: [1003, 1014], 断粮: [1004, 1015],
  混乱: [1005, 1016], 虚弱: [1006, 1017, 1029], 嘲讽: [1022, 1026], 妖术: [90000],
  畏惧: [90001, 90008], 洪水: [90002], 风暴: [90003, 90010], 火攻: [90004, 90011],
}).flatMap(([name, ids]) => ids.map((id) => [id, name])));
const inc = (counts, key, n = 1) => { counts[key] = (counts[key] ?? 0) + n; };
const row = (table, key) => table[key] ??= {};
const list = (map, key) => {
  if (!map.has(key)) map.set(key, []);
  return map.get(key);
};
const phase = (round, actor) => `${round}|${actor ?? ''}`;
const direct = new Set(['主动', '追击']);

function event(name, f, round, actor) {
  const self = hkey(f.teamId, f.heroId);
  const src = hkey(f.srcTeamId, f.srcHeroId);
  const key = phase(round, actor);
  const skill = f.skillId > 0 ? f.skillId : 0;
  const loss = (attacker, target, id) => ({
    kind: 'loss', key, attacker, target, skill: id, amount: f.changeSoldierNum, crit: f.overHeadInfoType == null ? undefined : f.overHeadInfoType === 1,
  });
  switch (name) {
    case 'BattleStartAct': return { kind: 'act', key, attacker: self };
    case 'SkillLaunch': case 'PrepareSkillInitiate': case 'SkillLaunchFailed':
      if (!direct.has(loadStatic().skillInfo(skill).type)) return;
      return { kind: name, key, attacker: self, skill };
    case 'NormalAttack': return { kind: 'normal', key, attacker: self, target: hkey(f.targetTeamId, f.targetHeroId) };
    case 'FightBack': return { kind: 'counter', key, attacker: self };
    case 'SoldierNumLossNormal': return loss(src, self, 0);
    case 'SoldierNumLossByHeroSkill': return loss(hkey(f.team2Id, f.heroId), hkey(f.teamId, f.targetHeroId), skill);
    case 'SoldierNumLossByBuff': return loss(hkey(f.srcTeamId, f.heroId), hkey(f.teamId, f.targetHeroId), skill);
    case 'EvadeDamageSuccess': return { kind: 'evade', key, attacker: src, target: self, skill };
    case 'RecoverHeroSoldierNum': return { kind: 'heal', key, attacker: src, target: self, skill: f.sourceReason === 11 ? 0 : skill, amount: f.changeSoldierNum };
    case 'BattleHeroSolderNumToZero': return { kind: 'death', key, target: self };
  }
}

const keyOf = (r) => [r.key, r.attacker, r.skill].join('|');
const scope = (r) => [keyOf(r), r.launch].join('|');
const hitKey = (r) => [scope(r), r.target].join('|');
const identity = (r) => [r.kind, hitKey(r)].join('|');
const nameOf = (id) => id == null ? undefined : loadStatic().skillName(id);
const skillOf = (r) => r?.kind === 'heal' && !r.skill ? '倒戈/攻心' : nameOf(r?.skill);
function countEvent(counts, r) {
  if (r.skill == null) return;
  const stats = row(counts, skillOf(r));
  if (r.kind === 'loss' || r.kind === 'heal') inc(stats, r.kind === 'loss' ? 'damage' : 'healing', r.amount);
  inc(stats, r.kind);
}

const clock = (round) => Math.max(1, round);
const nextLaunch = (counts, key) => {
  const n = (counts.get(key) ?? 0) + 1;
  counts.set(key, n);
  return n;
};
const tracked = new Set(states.values());
const outcome = (r) => ['loss', 'evade', 'heal'].includes(r.kind);

function countTargets(actions, table) {
  const groups = new Map();
  for (const r of actions) {
    if (!r.launch) continue;
    if (r.kind === 'SkillLaunch') groups.set(scope(r), { skill: r.skill, targets: new Set() });
    if (outcome(r)) groups.get(scope(r))?.targets.add(r.target);
  }
  for (const { skill, targets } of groups.values()) {
    const counts = row(table, nameOf(skill));
    inc(row(counts, 'targetsPerLaunch'), targets.size);
  }
}

const applied = (e) => e.name === 'BuffAdd' || e.name === 'BuffRefresh';
const tagged = (e) => e.name === 'DoTargetSkillTargetBuff' && (e.f.buffId === 3007010 || e.f.buffId === 3007011);

function reactionSummary(b, counts) {
  const carriers = b.sides.flatMap((s) => s.heroes.filter((h) => h.skills.some((sk) => sk.name === '临机制胜')).map((h) => hkey(s.teamId, h.heroId)));
  if (!carriers.length) return;
  const dead = new Set(), successes = new Map();
  let round = 0;
  for (const [i, e] of b.events.entries()) {
    const target = hkey(e.f.teamId, e.f.heroId);
    if (e.name === 'BattleRound') round = e.f.round;
    if (e.name === 'BattleHeroSolderNumToZero') dead.add(target);
    if (tagged(e)) {
      const owner = hkey(e.f.srcTeamId, e.f.srcHeroId);
      const key = phase(clock(round), owner);
      successes.set(key, (successes.get(key) ?? 0) + 1);
      inc(counts, 'triggered');
      let j = i - 1;
      while (j >= 0 && b.events[j].tab >= e.tab) {
        const prev = b.events[j];
        if (prev.tab === e.tab && applied(prev) && hkey(prev.f.teamId, prev.f.heroId) === target) break;
        j--;
      }
      const parent = b.events[j];
      if (!parent || parent.tab !== e.tab || !states.has(parent.f.buffId)) inc(counts, 'unmatched');
      else inc(row(counts, 'byState'), states.get(parent.f.buffId));
    }
    if (e.name === 'DoTargetSkillTargetBuff' && e.f.buffId === 3007012) inc(counts, 'healGroups');
    if (!applied(e) || !states.has(e.f.buffId)) continue;
    for (const owner of carriers) {
      if (dead.has(owner) || dead.has(target)) inc(counts, 'dead');
      else if (successes.get(phase(clock(round), owner)) >= 4) inc(counts, 'capped');
      else inc(counts, 'eligible');
    }
  }
}

function ledger(b, summary) {
  const order = new Map(), attacks = new Map(), targets = new Map(), attempts = new Map(), hits = new Map();
  const actions = [], active = new Map(), prepared = new Set(), stack = [], launches = new Map();
  const frame = (r) => stack.findLast((a) => a.key === keyOf(r))?.launch;
  const record = (r, kind) => {
    const slot = scope({ ...r, launch: frame(r) });
    if (!targets.has(slot)) targets.set(slot, new Map());
    list(targets.get(slot), kind).push(r.target);
  };
  reactionSummary(b, summary.reaction.observed);
  let actor, round = 0;
  for (const e of b.events) {
    const { f, name } = e;
    const self = hkey(f.teamId, f.heroId);
    if (name === 'BattleRound') { round = f.round; actor = null; }
    if (name === 'BattleRoundActionEnd') actor = null;
    if (name === 'BattleStartAct') {
      actor = self;
      list(order, round).push(self);
      for (const state of active.get(self)?.keys() ?? []) inc(row(summary.states.observed, state), 'actionStart');
    }
    if (states.has(f.buffId)) {
      if (!active.has(self)) active.set(self, new Map());
      const held = active.get(self), state = states.get(f.buffId);
      if (applied(e)) {
        inc(row(summary.states.observed, state), held.has(state) ? 'refreshed' : 'applied');
        held.set(state, f.buffId);
      }
      if (name === 'BuffGone' && held.get(state) === f.buffId) held.delete(state);
    }
    while (stack.length && stack.at(-1).tab >= e.tab) stack.pop();
    if (f.skillId > 0 && ['SkillInterrupted', 'SkillNoTargets', 'BuffTakeEffectFailedByProb'].includes(name)) {
      inc(row(summary.observed, nameOf(f.skillId)), name);
    }
    if (applied(e) && f.skillId > 0 && states.has(f.buffId)) {
      record({ key: phase(round, actor), attacker: hkey(f.srcTeamId, f.srcHeroId), skill: f.skillId, target: self }, 'state');
    }
    const r = event(name, f, round, actor);
    if (!r) continue;
    countEvent(summary.observed, r);
    if (r.kind === 'normal') list(attacks, keyOf(r)).push(r.target);
    if (r.kind === 'SkillLaunch' || r.kind === 'SkillLaunchFailed' || r.kind === 'PrepareSkillInitiate') {
      const id = `${r.attacker}|${r.skill}`;
      const ready = r.kind === 'SkillLaunch' && prepared.delete(id);
      const nested = stack.some((a) => a.id === id);
      if (!ready && !nested) {
        list(attempts, keyOf(r)).push(r.kind !== 'SkillLaunchFailed');
        inc(row(summary.observed, nameOf(r.skill)), 'launchTrials');
        if (r.kind !== 'SkillLaunchFailed') inc(row(summary.observed, nameOf(r.skill)), 'trialSuccesses');
      }
      if (r.kind === 'PrepareSkillInitiate') prepared.add(id);
      if (r.kind === 'SkillLaunch') {
        const key = keyOf(r);
        stack.push({ tab: e.tab, id, key, launch: nextLaunch(launches, key) });
      }
    }
    r.launch = frame(r);
    actions.push({ ...r, index: e.i });
    if ((r.kind === 'loss' && f.damageSourceHeroId !== -1) || r.kind === 'evade') list(hits, hitKey(r)).push(r);
    if (r.skill && outcome(r)) record(r, r.kind === 'heal' ? 'heal' : 'attack');
  }
  countTargets(actions, summary.observed);
  return { order, attacks, attempts, targets, hits, actions };
}

class GuidedBattle extends Battle {
  constructor(lineup, options, tape, summary) {
    super(lineup, options);
    this.tape = tape;
    this.summary = summary;
    this.actions = [];
    this.byKey = new Map(this.heroes.map((h) => [h.key, h]));
    this.launches = new Map();
    this.frames = [];
  }
  choice(kind, value, fallback) {
    inc(row(this.summary.decisions, kind), value == null ? 'unknown' : 'observed');
    return value ?? fallback;
  }
  actionOrder() {
    const order = super.actionOrder();
    const keys = this.tape.order.get(this.round) ?? [];
    const priority = (h) => keys.includes(h.key) ? keys.indexOf(h.key) : Infinity;
    return order.sort((a, b) => priority(a) - priority(b));
  }
  context(h, sk) {
    const r = { key: phase(this.round, this.actor?.key), attacker: h.key, skill: sk?.id };
    r.launch = this.frame(r);
    return r;
  }
  frame(r) {
    return this.frames.findLast((a) => a.key === keyOf(r))?.launch;
  }
  launch(h, sk, cat, repeat) {
    const key = keyOf(this.context(h, sk));
    this.frames.push({ key, launch: nextLaunch(this.launches, key) });
    try {
      return super.launch(h, sk, cat, repeat);
    } finally {
      this.frames.pop();
    }
  }
  normalTarget(h) {
    const fallback = super.normalTarget(h);
    const source = this.tape.attacks.get(keyOf(this.context(h)));
    const target = this.byKey.get(source?.shift());
    const locked = !h.controlled('混乱') && h.taunter?.alive && h.controlled('嘲讽');
    const valid = target?.alive && target !== h && (h.controlled('混乱') || h.side !== target.side) && (!locked || target === h.taunter);
    return this.choice('normalTarget', valid ? target : null, fallback);
  }
  guided(pool, proposed) {
    if (!this.curOwner || !this.cur || !proposed?.length || pool.length < 2 || this.curOwner.controlled('混乱')) return proposed;
    const groups = this.tape.targets.get(scope(this.context(this.curOwner, this.cur)));
    const candidates = new Map(pool.map((h) => [h.key, h]));
    const kinds = pool[0].side === this.curOwner.side ? ['heal'] : ['attack', 'state'];
    for (const kind of kinds) {
      const keys = groups?.get(kind);
      if (!keys?.length) continue;
      const chosen = [];
      for (const [i, key] of keys.entries()) {
        const hero = candidates.get(key);
        if (!hero?.alive) break;
        if (chosen.includes(hero)) continue;
        chosen.push(hero);
        if (chosen.length === proposed.length) {
          keys.splice(0, i + 1);
          return this.choice('skillTargets', chosen, proposed);
        }
      }
      break;
    }
    return this.choice('skillTargets', null, proposed);
  }
  sampleByRow(pool, n) {
    return this.guided(pool, super.sampleByRow(pool, n));
  }
  sampleFormation(h, team, n, pool = team) {
    return this.guided(pool, super.sampleFormation(h, team, n, [...pool]));
  }
  sample(pool, n) {
    const selected = super.sample(pool, n);
    return pool.some((h) => !this.byKey.has(h?.key)) ? selected : this.guided(pool, selected);
  }
  applyState(h, name, rounds) {
    const prior = h.states.has(name);
    const ok = super.applyState(h, name, rounds);
    if (ok && tracked.has(name)) inc(row(this.summary.states.computed, name), prior ? 'refreshed' : 'applied');
    return ok;
  }
  hit(h, target, options) {
    if (!h.alive || !target.alive) return 0;
    const prev = this.strike;
    const r = { ...this.context(options.credit ?? h, options.skill), skill: options.skill?.id ?? 0, target: target.key };
    this.strike = { expected: this.tape.hits.get(hitKey(r))?.shift(), skill: r.skill };
    try { return super.hit(h, target, options); } finally { this.strike = prev; }
  }
  roll(p) {
    const result = super.roll(p);
    if (!this.calibrated && this.cur && p > 0 && p < 1) inc(row(this.summary.unknownRolls, this.cur.name), 'unscaled');
    if (!this.calibrated && this.cur?.name === '临机制胜') {
      const counts = this.summary.reaction.computed;
      inc(counts, 'eligible');
      if (result) inc(counts, 'triggered');
    }
    return result;
  }
  chance(p, kind, h, sk) {
    this.calibrated = true;
    const sampled = super.chance(p);
    this.calibrated = false;
    if (kind === 'launch') {
      const counts = row(this.summary.computed, sk.name);
      inc(counts, 'launchTrials');
      const result = this.choice(kind, this.tape.attempts.get(keyOf(this.context(h, sk)))?.shift(), sampled);
      if (result) inc(counts, 'trialSuccesses');
      return result;
    }
    const hit = this.strike?.expected;
    if (kind === 'evade') return this.choice(kind, hit ? hit.kind === 'evade' : null, sampled);
    if (kind === 'crit') return this.choice(kind, hit?.crit, sampled);
    if (this.cur && p > 0 && p < 1) {
      const rate = this.model?.engine?.rate?.[this.cur.name] ?? 1;
      const counts = row(this.summary.unknownRolls, this.cur.name);
      inc(counts, 'attempts');
      if (p * rate >= 1) inc(counts, 'saturated');
    }
    return sampled;
  }
  emit(name, fields) {
    if (name === 'BattleStartAct') {
      for (const key of this.actor.states.keys()) if (tracked.has(key)) inc(row(this.summary.states.computed, key), 'actionStart');
    }
    const f = name === 'EvadeDamageSuccess' ? { ...fields, skillId: this.strike?.skill } : fields;
    const r = event(name, f, this.round, this.actor?.key);
    if (!r) return;
    r.launch = this.frame(r);
    this.actions.push(r);
    countEvent(this.summary.computed, r);
  }
}

const { values } = parseArgs({ options: {
  through: { type: 'string' }, from: { type: 'string' }, details: { type: 'boolean' }, seed: { type: 'string', default: '1' },
} });
if ((values.from != null && !isDate(values.from)) || (values.through != null && !isDate(values.through))
  || (values.from && values.through && values.from > values.through) || !Number.isSafeInteger(Number(values.seed))) {
  throw new Error('Usage: node process.mjs [--from YYYY-MM-DD] [--through YYYY-MM-DD] [--seed N] [--details]');
}
const model = loadEngineModel(), data = engineData(model);
const through = values.through ?? model.fitted?.trainedThrough ?? '9999-12-31';
const train = loadAll().battles.filter((b) => b.split === 'train' && dateOf(b) <= through);
model.statLookup = buildStatLookup(train.filter((b) => dateOf(b) <= (model.fitted?.trainedThrough ?? through)));
const battles = train.filter((b) => dateOf(b) >= (values.from ?? '') && !oldRules(b));
const summary = {
  battles: battles.length, reaction: { name: '临机制胜', observed: {}, computed: {} }, aligned: {}, decisions: {}, firstDifference: {}, matched: {}, observed: {}, computed: {}, unknownRolls: {},
  states: { observed: {}, computed: {} }, inactive: [], calibrationLimits: {}, details: values.details ? [] : undefined,
};
const skills = new Map();
for (const [index, b] of battles.entries()) {
  const lineup = lineupFromBattle({ ...b, events: b.setup, statistics: null }, model);
  for (const s of lineup.sides) for (const h of s.heroes) for (const k of h.skills) skills.set(k.name, k);
  const tape = ledger(b, summary);
  const sim = new GuidedBattle(lineup, { model, data, seed: Number(values.seed), constants: model.C }, tape, summary);
  sim.run();
  countTargets(sim.actions, summary.computed);
  let i = 0;
  while (i < tape.actions.length && i < sim.actions.length && identity(tape.actions[i]) === identity(sim.actions[i])) {
    const a = tape.actions[i], p = sim.actions[i];
    if (a.amount != null) {
      const group = row(summary.matched, a.kind);
      inc(group, 'n');
      if (Math.abs(a.amount - p.amount) <= 0.05 * a.amount) inc(group, 'within5');
    }
    i++;
  }
  const matches = new Map();
  for (const r of tape.actions) if (r.amount != null) list(matches, identity(r)).push(r.amount);
  for (const r of sim.actions) {
    if (r.amount == null) continue;
    const real = matches.get(identity(r))?.shift();
    if (real == null) continue;
    const bucket = row(summary.aligned, r.kind);
    inc(bucket, 'n');
    inc(bucket, 'absoluteError', Math.abs(real - r.amount));
    if (Math.abs(real - r.amount) <= 0.05 * real) inc(bucket, 'within5');
  }
  const actual = tape.actions[i], predicted = sim.actions[i];
  const issue = !actual && !predicted ? 'matched' : `${actual?.kind ?? 'end'} -> ${predicted?.kind ?? 'end'}`;
  inc(summary.firstDifference, issue);
  summary.details?.push({ index, event: actual?.index, matched: i, issue, expected: skillOf(actual), predicted: skillOf(predicted), differentTarget: actual?.target !== predicted?.target });
}
summary.inactive = [...skills.values()].filter((k) => skillDef(k).noop).map((k) => k.name).sort();
for (const [scale, lo, hi] of [['rate', 0.4, 2.5], ['dmg', 0.5, 2], ['heal', 0.6, 1.7]]) {
  summary.calibrationLimits[scale] = Object.entries(model.engine?.[scale] ?? {}).filter(([, x]) => x === lo || x === hi).map(([name]) => name);
}
console.log(JSON.stringify(summary, null, 2));
if (!battles.length) process.exitCode = 1;
