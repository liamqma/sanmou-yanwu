import { loadStatic, LOSS_EVENTS } from './load.mjs';
import * as F from './engine/formulas.mjs';
import { DAMAGE_RULES, TAKEN_RULES, UNDER_RULES, DEALT_BUFF_RULES, TAKEN_BUFF_RULES, SHARE_BUFF_RULES, HEAL_RULES, isFemale, statusBondRate, hasStatusBuff, wentaoBonus, yunshenFactor, baojingFactor, xionghuScale } from './engine/skills.mjs';

export const hkey = (teamId, heroId) => `${Number(teamId)}_${heroId}`;

const PROP_EVENTS = new Set(['HeroPorpertyIncrease', 'HeroPorpertyDecrease', 'HeroPorpertySetIncrease', 'HeroPorpertySetDecrease']);
const sign = (name) => (name.endsWith('Increase') ? 1 : -1);

export function prescanInitialProps(b) {
  const init = new Map();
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
        const k3 = `${k2}|${h.red ?? 0}`;
        if (!byHero.has(k3)) byHero.set(k3, new Map());
        byHero.get(k3).set(v, (byHero.get(k3).get(v) ?? 0) + 1);
      }
    }
  }
  const mode = (m) => [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return {
    get(teamId, heroId, p, red) {
      const a = byTeamHero.get(`${teamId}_${heroId}|${p}`); if (a) return { v: mode(a), src: 'same-player' };
      const c = byHero.get(red == null ? `${heroId}|${p}` : `${heroId}|${p}|${red}`); if (c) return { v: mode(c), src: 'same-hero' };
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
    this.issues = [];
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
    this.stack = [];
    this.roundBlocks = new Map();
    this.blockHits = new Map();
    this.teamHeal = [0, 0];
    this.teamHealingDone = [0, 0];
    this.lastLossBy = new Map();
    this.lossByTarget = new Map();
    this.chainTransfers = new Map();
    this.drainHits = new Map();
  }

  hero(teamId, heroId) { return this.heroes.get(hkey(teamId, heroId)); }

  prop(h, id, dflt = 0) {
    if (h.prop.has(id)) return h.prop.get(id);
    const k = `${h.key}|${id}`;
    if (this.initProps.has(k)) return this.initProps.get(k);
    return dflt;
  }
  propObserved(h, id) { return h.prop.has(id) || this.initProps.has(`${h.key}|${id}`); }

  stat(h, id) {
    if (this.propObserved(h, id)) { h.statSrc[id] = 'battle'; return this.prop(h, id) / 10000; }
    const l = this.statLookup?.get(h.teamId, h.heroId, id, h.meta.red ?? 0);
    if (l) { h.statSrc[id] = l.src; return l.v / 10000; }
    const db = h.meta.dbStats;
    if (db?.[DB_STAT[id]] != null) {
      const top = [1, 2, 3, 4].reduce((a, k) => (db[DB_STAT[k]] > db[DB_STAT[a]] ? k : a), 1);
      h.statSrc[id] = 'db';
      return db[DB_STAT[id]] + (id === top ? 50 + F.C.RED_ALLOC * (h.meta.red ?? 0) : 0);
    }
    h.statSrc[id] = 'none';
    return null;
  }

  parent() { return this.stack[this.stack.length - 1] ?? null; }

  drainKey(h) { return `${this.parent()?.i ?? 0}|${h.key}`; }

  apply(e) {
    const f = e.f;
    this.ambushDebit = null;
    switch (e.name) {
      case 'BattleHeroSpeedReady':
        if (!this.openingOrder) {
          this.openingOrder = new Map();
          for (let i = 0; i < e.ints.length; i += 2) this.openingOrder.set(hkey(e.ints[i], e.ints[i + 1]), i);
        }
        break;
      case 'BattleRound': this.round = f.round; this.actor = null; this.roundBlocks.clear(); this.blockHits.clear(); this.lossByTarget.clear(); this.chainTransfers.clear(); break;
      case 'BattleStartAct': { this.actor = this.hero(f.teamId, f.heroId); if (this.actor) this.actor.acted++; break; }
      case 'BattleRoundActionEnd': this.actor = null; break;
      case 'HeroPorpertyIncrease': case 'HeroPorpertyDecrease': case 'HeroPorpertySetIncrease': case 'HeroPorpertySetDecrease': {
        const h = this.hero(f.teamId, f.heroId); if (!h) break;
        const prev = this.prop(h, f.propertyId);
        const exp = prev + sign(e.name) * f.changePropertyValue;
        if (Math.abs(exp - f.resultPropertyValue) > 1) this.issues.push({ i: e.i, kind: 'prop-chain', hero: h.name, prop: f.propertyId, prev, change: sign(e.name) * f.changePropertyValue, result: f.resultPropertyValue });
        h.prop.set(f.propertyId, f.resultPropertyValue);
        if (f.propertyId === F.PROP.DMG_DEALT && this.parent()?.f.skillId === 201401) h.wudang = sign(e.name) > 0;
        if (e.name === 'HeroPorpertySetDecrease' && f.propertyId === 42 && this.parent()?.f.skillId === 102501) h.shiceReduction = f.changePropertyValue / 10000;
        if (f.propertyId <= 4 && sign(e.name) > 0 && h.statUpRound !== this.round) {
          h.statUpRound = this.round;
          h.firstStatUp = f.propertyId;
        }
        if (f.propertyId <= 4 && sign(e.name) < 0) h.statDownRound = this.round;
        break;
      }
      case 'DoTargetSkillTargetBuff': {
        if (f.skillId !== 200401 || f.buffId !== 2004012) break;
        const holder = this.hero(f.teamId, f.heroId), caster = this.hero(f.srcTeamId, f.srcHeroId);
        const loss = holder && this.lossByTarget.get(this.drainKey(holder));
        if (loss != null && caster) this.chainTransfers.set(e.i, { loss, zl: this.stat(caster, 2) });
        break;
      }
      case 'HeroPropertyUnChanged': { const h = this.hero(f.teamId, f.heroId); if (h) h.prop.set(f.propertyId, f.resultPropertyValue); break; }
      case 'SoldierNumLossNormal': case 'SoldierNumLossByHeroSkill': case 'SoldierNumLossByBuff': {
        const h = this.hero(f.teamId, e.name === 'SoldierNumLossNormal' ? f.heroId : f.targetHeroId); if (!h) break;
        if (h.troops - f.changeSoldierNum !== f.resultSoldierNum) this.issues.push({ i: e.i, kind: 'troop-chain', hero: h.name, prev: h.troops, change: -f.changeSoldierNum, result: f.resultSoldierNum });
        h.troops = f.resultSoldierNum; h.wounded = f.woundSoldierNum;
        { const src = e.name === 'SoldierNumLossNormal' ? hkey(f.srcTeamId, f.srcHeroId) : e.name === 'SoldierNumLossByHeroSkill' ? hkey(f.team2Id, f.heroId) : hkey(f.damageSourceTeamId, f.damageSourceHeroId); this.lastLossBy.set(src, f.changeSoldierNum); }
        this.lossByTarget.set(this.drainKey(h), f.changeSoldierNum);
        break;
      }
      case 'RecoverHeroSoldierNum': {
        const h = this.hero(f.teamId, f.heroId); if (!h) break;
        if (h.troops + f.changeSoldierNum !== f.resultSoldierNum) this.issues.push({ i: e.i, kind: 'troop-chain', hero: h.name, prev: h.troops, change: f.changeSoldierNum, result: f.resultSoldierNum });
        h.troops = f.resultSoldierNum; h.wounded = f.woundSoldierNum;
        this.teamHeal[h.side] += f.changeSoldierNum;
        const src = this.hero(f.srcTeamId, f.srcHeroId);
        if (src) this.teamHealingDone[src.side] += f.changeSoldierNum;
        break;
      }
      case 'TroopNumAdd': case 'TroopNumReduce': { const h = this.hero(f.teamId, f.heroId); if (h) h.troops = f.resultNum; break; }
      case 'BattleHeroSolderNumToZero': { const h = this.hero(f.teamId, f.heroId); if (h) { h.alive = false; h.deadRound = this.round; } break; }
      case 'BuffAdd': { const h = this.hero(f.teamId, f.heroId); if (h) h.buffs.set(f.buffId, { src: hkey(f.srcTeamId, f.srcHeroId), skillId: f.skillId, stacks: 1, round: this.round }); break; }
      case 'BuffRefresh': { const h = this.hero(f.teamId, f.heroId); if (h) { const x = h.buffs.get(f.buffId); if (x) x.round = this.round; else h.buffs.set(f.buffId, { src: hkey(f.srcTeamId, f.srcHeroId), skillId: null, stacks: 1, round: this.round }); } break; }
      case 'BuffMerge': {
        const h = this.hero(f.teamId, f.heroId);
        if (!h) break;
        const parent = this.parent();
        const grant = parent?.f;
        const source = grant && (this.hero(grant.srcTeamId, grant.srcHeroId) ?? this.hero(grant.teamId, grant.heroId));
        const x = h.buffs.get(f.buffId) ?? { src: source?.key ?? null, skillId: grant?.skillId ?? null, round: this.round };
        x.stacks = f.curNum;
        x.max = f.totalNum;
        h.buffs.set(f.buffId, x);
        break;
      }
      case 'BuffGone': { const h = this.hero(f.teamId, f.heroId); if (h) { h.buffs.delete(f.buffId); if (f.buffId === 2014010) h.wudang = false; if (h.ambushBuff === f.buffId) h.ambush = 0; } break; }
      case 'EvadeDamageSuccess': {
        const h = this.hero(f.teamId, f.heroId);
        if (h && f.skillId > 0) {
          const parent = this.parent()?.i ?? 0, key = skillKey(f.skillId, f.buffId > 0 ? f.buffId : null);
          const target = `${parent}|${h.key}|${key}|target`, evaded = `${parent}||${key}|evaded`;
          this.blockHits.set(target, (this.blockHits.get(target) ?? 0) + 1);
          this.blockHits.set(evaded, (this.blockHits.get(evaded) ?? 0) + 1);
        }
        break;
      }
      case 'BuffAttrChange': {
        const h = this.hero(f.teamId, f.heroId);
        if (!h || f.fightPropId !== 6) break;
        if (f.changeValue < 0) {
          this.ambushDebit = { hero: h, pool: h.ambush };
          h.lastAbsorb = -f.changeValue / 10000;
        }
        h.ambush = f.resultValue / 10000;
        h.ambushBuff = f.buffId;
        break;
      }
      default: break;
    }
  }

  enter(e) { while (this.stack.length && this.stack[this.stack.length - 1].tab >= e.tab) this.stack.pop(); }
  leave(e) { this.stack.push(e); }
}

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

const MOD_EVENTS = new Set(['FatalEffect', 'ResistEffect', 'DamageChange', 'ForbidDamage', 'UnderDamage', 'DoShareDamage', 'CauseFuncProp', 'EvadeDamageSuccess']);

const lossSource = (e) => [e.name, e.f.skillId, e.f.buffId, e.f.srcTeamId ?? e.f.team2Id, e.name === 'SoldierNumLossNormal' ? e.f.srcHeroId : e.f.heroId, e.f.damageSourceHeroId].join('|');
const lossTarget = (e) => (e.name === 'SoldierNumLossNormal' ? e.f.heroId : e.f.targetHeroId);

export function shareSplit(ev, i) {
  const e = ev[i], tab = e.tab, src = lossSource(e);
  const prev = (k) => { let s = k - 1; while (s >= 0 && ev[s].tab > tab) s--; return s >= 0 && ev[s].tab === tab ? s : -1; };
  const marker = (k) => { let s = prev(k); while (s >= 0 && ev[s].name === 'BuffAttrChange') s = prev(s); return s >= 0 && ev[s].name === 'DoShareDamage' ? s : -1; };
  const own = marker(i);
  const sharers = own >= 0 ? [lossTarget(e)] : [];
  let start = own, before = 0;
  for (let k = own >= 0 ? own : i; ;) {
    let s = prev(k);
    while (s >= 0 && !LOSS_EVENTS.has(ev[s].name)) s = prev(s);
    const m = s >= 0 && lossSource(ev[s]) === src ? marker(s) : -1;
    if (m < 0) break;
    before++; start = m; k = m; sharers.push(lossTarget(ev[s]));
  }
  if (start < 0) return null;
  let rest = own >= 0 ? -1 : i;
  for (let k = i + 1; rest < 0 && k < ev.length && ev[k].tab >= tab; k++) {
    if (ev[k].tab > tab || !LOSS_EVENTS.has(ev[k].name)) continue;
    if (lossSource(ev[k]) !== src) break;
    if (marker(k) < 0) rest = k; else sharers.push(lossTarget(ev[k]));
  }
  if (rest < 0 || ev[rest].f.teamId !== e.f.teamId || sharers.includes(lossTarget(ev[rest]))) return null;
  return { start, before, rest: own < 0, owner: ev[rest] };
}

export function damageContext(b, i) {
  const ev = b.events; const e = ev[i];
  const ctx = { crit: null, resist: null, damageChange: [], forbidDamage: null, underDamage: null, share: false, split: shareSplit(ev, i) };
  let j = i - 1;
  if (ctx.split) { ctx.share = !ctx.split.rest; j = ctx.split.start - 1; }
  while (j >= 0) {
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
    else if ((p.name === 'HeroPorpertyDecrease' || p.name === 'HeroPropertyUnChanged') && p.f.propertyId === 71) { }
    else if (p.name === 'BuffGone' && p.f.buffId === 1025011) {
      let k = s - 1;
      while (k >= 0 && ev[k].tab > e.tab) k--;
      const trigger = ev[k];
      if (trigger?.tab === e.tab && trigger.name === 'DoTargetSkillTargetBuff' && trigger.f.buffId === 1025011) {
        ctx.wentao = trigger.f;
        while (k > 0) {
          k--;
          while (k >= 0 && ev[k].tab > e.tab) k--;
          const cover = ev[k];
          if (cover?.tab !== e.tab || cover.name !== 'DoTargetSkillTargetBuff' || ![4012010, 210500].includes(cover.f.buffId)) break;
          if (ev[k + 1].name === 'DamageChange' && ev[k + 1].tab === e.tab + 1) (ctx.wentaoCover ??= []).push(cover.f);
        }
      }
      break;
    }
    else if (p.name === 'BuffAttrChange') { }
    else if (ctx.split && p.name === 'DoTargetSkillTargetBuff' && sub.some((x) => x.name === 'BuffAdd' && SHARE_BUFF_RULES.some((r) => r.buff === x.f.buffId))) { }
    else if (p.name === 'DoTargetSkillTargetBuff' && sub.some((x) => x.name === 'DamageChange')) {
      for (const x of sub) if (x.name === 'DamageChange') ctx.damageChange.unshift({ ...x.f, skillId: p.f.skillId, buffId: p.f.buffId, source: hkey(p.f.srcTeamId, p.f.srcHeroId) });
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
export const skillRed = (h, skillId) => h?.skills.find((k) => k.id === skillId)?.red ?? 0;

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
  if (ctx.share || ctx.split) flags.push('share');
  if (ctx.damageChange.length) flags.push('dmgchange');
  if (attacker.side === victim.side) flags.push('friendly');
  if (attacker !== credited) flags.push('proxy');
  const pool = t.ambushDebit?.hero === victim ? t.ambushDebit.pool : victim.ambush;
  const ambush = e.f.damageSourceHeroId === -1 ? 0 : pool ?? 0;
  if (ambush > 0) flags.push('ambush');
  const actual = e.f.changeSoldierNum;
  if (actual >= victim.troops) flags.push('capped');
  const owner = ctx.split && !ctx.damageChange.length ? damageParties(t, ctx.split.owner).victim : null;
  const shareRule = owner && SHARE_BUFF_RULES.find((r) => owner.buffs.has(r.buff));
  const share = shareRule ? { owner, rate: shareRule.rate, before: ctx.split.before, rest: ctx.split.rest, troops: owner.troops } : null;
  const defender = (ctx.underDamage && t.hero(ctx.underDamage.applyTeamId, ctx.underDamage.applyHeroId)) || share?.owner || victim;
  const preChange = ctx.damageChange.length ? (ctx.damageChange[0].resultNum - ctx.damageChange[0].changeNum) / 1000 : null;
  const key0 = kind === 'normal' ? 'normal' : skillKey(skillId, buffId);
  const desertKey = kind === 'buff' && e.f.damageSourceHeroId === -1 ? `${key0}|逃兵` : null;
  const parIdx = t.parent()?.i ?? 0;
  const bk = `${attacker.key}|${key0}`;
  if (!t.roundBlocks.has(bk)) t.roundBlocks.set(bk, []);
  const blocks = t.roundBlocks.get(bk);
  if (!blocks.includes(parIdx)) blocks.push(parIdx);
  const hk = `${parIdx}|${(share?.owner ?? victim).key}|${key0}`;
  const hitIndex = t.blockHits.get(hk) ?? 0;
  const sk = `${parIdx}||${key0}`;
  const seq = t.blockHits.get(sk) ?? 0;
  const attemptIndex = seq + (t.blockHits.get(`${sk}|evaded`) ?? 0);
  const tk = `${parIdx}|${defender.key}|${key0}|target`;
  const targetHit = t.blockHits.get(tk) ?? 0;
  if (!share || share.rest) { t.blockHits.set(hk, hitIndex + 1); t.blockHits.set(sk, seq + 1); t.blockHits.set(tk, targetHit + 1); }
  return {
    t, trigIndex: blocks.indexOf(parIdx), hitIndex, seq, targetHit, attemptIndex, red: skillRed(credited, skillId),
    kind, skillId, buffId, key: desertKey && DAMAGE_RULES[desertKey] ? desertKey : key0, skillName: info.name, skillType: info.type,
    attacker, credited, victim, ctx, flags, actual, preChange, share, ambush,
    lossBeforeAbsorb: actual + (ambush > 0 ? ambush - victim.ambush : 0),
    troops: attacker.troops, victimTroops: victim.troops, defenderTroops: defender.troops,
    a: { wl: t.stat(attacker, 1), zl: t.stat(attacker, 2), ts: t.stat(attacker, 3), xg: t.stat(attacker, 4) },
    defender,
    v: { wl: t.stat(defender, 1), zl: t.stat(defender, 2), ts: t.stat(defender, 3), xg: t.stat(defender, 4) },
    ap: (id) => P(attacker, id), vp: (id) => P(defender, id), op: (id) => P(credited ?? attacker, id),
    counter: F.counter(attacker.troopType, defender.troopType, F.C, attacker.wudang, defender.wudang),
    round: t.round,
  };
}

export function propInputs(inp, type, cat, c = F.C) {
  const { ap, vp } = inp;
  const PR = F.PROP;
  return {
    dealt: ap(PR.DMG_DEALT), dealtType: type === 'phys' ? ap(PR.PHYS_DEALT) : ap(PR.MAG_DEALT),
    dealtCat: F.dealtCategory(cat, ap, inp.op),
    taken: vp(PR.DMG_TAKEN), takenType: type === 'phys' ? vp(PR.PHYS_TAKEN) : vp(PR.MAG_TAKEN),
    takenCat: F.takenCategory(cat, vp),
    levelDealt: F.levelDealt(inp.attacker.meta, c), levelTaken: F.levelTaken(inp.defender.meta, c),
  };
}

function applyHitEffects(hit, ctx, c) {
  if (ctx.crit) hit *= ctx.crit.fatal / 1000;
  if (ctx.resist) hit *= 1 - (ctx.resist.resistRate - c.RESIST_ROUND) / 100;
  if (ctx.forbidDamage) hit *= 1 - ctx.forbidDamage.weakRatio / 100;
  return hit;
}

export function hitMultiplier(inp, c = F.C) {
  const ctx = inp.ctx;
  let hit = 1;
  if (inp.attacker.buffs.has(91910) && hasStatusBuff(inp.defender)) hit *= 1 + statusBondRate(inp.t.st.db.bonds.柱石之臣?.content);
  if (inp.preChange == null) {
    const w = ctx.wentao;
    if (w && inp.t.hero(w.teamId, w.heroId) === inp.attacker) {
      const src = inp.t.hero(w.srcTeamId, w.srcHeroId);
      const ts = src && inp.t.stat(src, F.PROP.TS);
      if (ts != null) hit *= 1 + wentaoBonus(ts, inp.ap(538), skillRed(src, w.skillId));
      for (const cover of ctx.wentaoCover ?? []) {
        if (inp.t.hero(cover.teamId, cover.heroId) !== inp.defender) continue;
        const owner = inp.t.hero(cover.srcTeamId, cover.srcHeroId);
        const zl = owner && inp.t.stat(owner, F.PROP.ZL);
        if (zl == null) continue;
        const red = skillRed(owner, cover.skillId);
        hit *= cover.buffId === 4012010 ? yunshenFactor(zl, inp.t.prop(owner, 173) / 10000, red, c) : baojingFactor(zl, red);
      }
    }
    hit = applyHitEffects(hit, ctx, c);
  }
  for (const rule of DEALT_BUFF_RULES) {
    const buff = inp.attacker.buffs.get(rule.buff);
    if (!buff || !rule.when(inp)) continue;
    const order = inp.t.openingOrder;
    if (!ctx.damageChange.length || order?.get(buff.src) < order?.get(ctx.damageChange[0].source)) hit *= rule.factor;
  }
  const opp = inp.vp(F.PROP.OPP_SEX_TAKEN);
  if (opp && isFemale(inp.attacker.name) !== isFemale(inp.defender.name)) hit *= 1 - opp;
  for (const sk of inp.defender.skills) { const r = TAKEN_RULES[sk.name]; if (r) hit *= r(inp); }
  for (const r of TAKEN_BUFF_RULES) if (inp.defender.buffs.has(r.buff) && r.when(inp)) hit *= r.factor(inp);
  if (inp.ctx.underDamage && inp.victim !== inp.defender) for (const sk of inp.victim.skills) { const r = UNDER_RULES[sk.name]; if (r) { hit *= r(inp); break; } }
  return hit;
}

export function damageMultiplier(inp, type, cat, c = F.C, rule = null) {
  const pi = propInputs(inp, type, cat, c);
  if (rule?.takenScale != null) { if (pi.taken < 0) pi.taken *= rule.takenScale; if (pi.takenType < 0) pi.takenType *= rule.takenScale; if (pi.takenCat < 0) pi.takenCat *= rule.takenScale; }
  const props = F.propMultiplier(pi, c);
  return { props, takenCat: pi.takenCat, hit: hitMultiplier(inp, c) };
}

export function attackDefence(inp, type, c = F.C, rule = null) {
  const A = rule?.attack ? rule.attack(inp) : type === 'phys' ? inp.a.wl : inp.a.zl;
  if (A == null || inp.v.ts == null || (type !== 'phys' && inp.v.zl == null)) return null;
  const pen = inp.ap(type === 'phys' ? F.PROP.ARMOR_PEN : F.PROP.MAG_PEN);
  const D = rule?.defence ? rule.defence(inp) : F.defence(type, inp.v.zl, inp.v.ts, pen, c);
  return { A, D, type, attackRed: inp.attacker.meta.red, defenceRed: inp.defender.meta.red };
}

export function damageRule(inp) {
  return DAMAGE_RULES[inp.key] ?? DAMAGE_RULES[inp.skillName] ?? null;
}

export function ruleBase(inp, def, c = F.C) {
  const rule = damageRule(inp);
  const type = rule?.type ? rule.type(inp) : def?.type;
  if (!type) return null;
  let base = 1;
  if (rule?.coef) { const v = rule.coef(inp); if (v == null) return null; base = v * (type === 'mag' ? c.MAG_SCALE : 1); }
  return { type, base, rule };
}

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

export function predictDamage(inp, model) {
  const sh = inp.share;
  const p = predictHit(sh ? { ...inp, share: null, victim: sh.owner, victimTroops: sh.troops } : inp, model);
  if (!p) return null;
  if (sh) {
    const total = Math.ceil(p.pred), part = Math.ceil(sh.rate * total);
    p.pred = sh.rest ? Math.max(0, total - sh.before * part) : part;
  }
  if (inp.ambush > 0 && inp.preChange == null && !p.direct) {
    const damage = Math.ceil(p.pred);
    p.beforeAbsorb = damage;
    p.pred = damage - F.ambushAbsorption(damage, inp.ambush, model.C);
  }
  return p;
}

function predictHit(inp, model) {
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
    const k = def.useText ? (rb.rule?.coef ? 1 : def.expect) : def.coef;
    type = rb.type; coef = rb.base * k * (rb.rule?.ownRed ? 1 : def.red?.[inp.red] ?? F.redScale(inp.red, model.C)); cat = inp.skillType; rule = rb.rule;
  }
  const ad = attackDefence(inp, type, model.C, rule);
  if (!ad) return null;
  const m = damageMultiplier(inp, type, cat, model.C, rule);
  const hit = { troops: inp.troops, ...ad, coef, mult: m.props, takenCat: m.takenCat, counter: inp.counter };
  let raw = F.damage(hit, model.C);
  if (rule?.also) { const A2 = rule.also.attack(inp); if (A2 == null) return null; raw += F.damage({ ...hit, A: A2, coef: coef * rule.also.share }, model.C); }
  const pred = F.resolveHit(raw, m.hit, inp.preChange != null);
  return { pred, type, coef, mult: m.props, hit: m.hit, A: ad.A, D: ad.D };
}

function recordDrainHit(inp, e, p, c, chained = false) {
  if (e.f.damageSourceHeroId === -1) return;
  let amount = inp.lossBeforeAbsorb;
  if (chained || inp.flags.includes('capped')) {
    let hit = p?.beforeAbsorb ?? p?.pred ?? amount;
    const change = inp.ctx.damageChange.at(-1);
    if (change) {
      const scale = chained && p && inp.preChange > 0 ? p.pred / inp.preChange : 1;
      hit = applyHitEffects(change.resultNum / 1000 * scale, inp.ctx, c);
    }
    amount = Math.max(chained ? 0 : amount, Math.ceil(hit));
  }
  inp.t.drainHits.set(inp.t.drainKey(inp.attacker), amount);
  inp.attacker.beforeCap = Math.max(0, amount - (inp.lossBeforeAbsorb - inp.actual));
}

export function healInputs(t, e, i) {
  const f = e.f; const tgt = t.hero(f.teamId, f.heroId), src = t.hero(f.srcTeamId, f.srcHeroId);
  if (!tgt || !src) return null;
  const ev = t.b.events;
  let forbid = null, func = null, double = false;
  for (let j = i - 1; j >= 0 && ev[j].tab >= e.tab; j--) {
    if (ev[j].tab !== e.tab) { if (ev[j].name === 'BuffAdd' && t.st.skillInfo(ev[j].f.skillId)?.name === '建计举人') double = true; continue; }
    if (ev[j].name === 'ForbidHeal') forbid = ev[j].f; else if (ev[j].name === 'CauseFuncProp') func = ev[j].f; else break;
  }
  const lifesteal = f.sourceReason === 11;
  const st = t.st;
  const info = lifesteal ? { name: func?.propId === 57 ? '攻心' : '倒戈', desc: null } : st.skillInfo(f.skillId);
  const statHero = /治疗率[^）)。；]*受目标/.test(info.desc) ? tgt : src;
  const key = lifesteal ? 'lifesteal' : skillKey(f.skillId, f.buffId);
  const bk = `heal|${src.key}|${key}`, parIdx = t.parent()?.i ?? 0;
  if (!t.roundBlocks.has(bk)) t.roundBlocks.set(bk, []);
  const blocks = t.roundBlocks.get(bk);
  if (!blocks.includes(parIdx)) blocks.push(parIdx);
  return {
    t, tgt, src, forbid, func, double, lifesteal, key, trigIndex: blocks.indexOf(parIdx), skillName: info.name, desc: info.desc, buffId: f.buffId,
    actual: f.changeSoldierNum, wounded: tgt.wounded, statHero, troops: statHero.troops, red: lifesteal ? 0 : skillRed(src, f.skillId),
    stats: { wl: t.stat(statHero, 1), zl: t.stat(statHero, 2), ts: t.stat(statHero, 3), xg: t.stat(statHero, 4) },
    healTaken: t.prop(tgt, F.PROP.HEAL_TAKEN) / 10000,
  };
}

export function predictHeal(inp, model) {
  let v;
  const rule = inp.lifesteal ? null : HEAL_RULES[inp.key];
  if (inp.lifesteal) {
    const last = inp.t.drainHits.get(inp.t.drainKey(inp.src)) ?? inp.t.lastLossBy.get(inp.src.key);
    const pid = inp.func?.propId ?? F.PROP.LIFESTEAL_PHYS;
    if (last == null) return null;
    v = Math.ceil(last * inp.t.prop(inp.src, pid) / 10000);
  } else {
    let def = model.heals?.get(inp.key);
    if (rule?.share) { const s = rule.share(inp); def = s == null ? null : { rate: s, mode: 'share' }; }
    else if (rule) def = rule.rateOf ? { rate: rule.rateOf(inp), mode: rule.mode } : rule;
    else if (!def || def.rate == null) { const s = F.parseHealSpecs(inp.desc)[0]; def = s ? { rate: s.rate, mode: s.mode } : null; }
    if (!def) return null;
    const rate = def.rate * (rule?.ownRed ? 1 : F.redScale(inp.red, model.C));
    if (def.mode === 'share') {
      const last = rule?.beforeCap ? inp.src.beforeCap : inp.t.lastLossBy.get(inp.src.key);
      if (last == null) return null;
      v = rate * last;
    }
    else {
      if (Object.values(inp.stats).some((x) => x == null)) return null;
      v = F.heal({ rate, stats: inp.stats, mode: def.mode, healTaken: inp.healTaken, troops: inp.troops }, model.C);
      return Math.ceil(v * (inp.forbid ? inp.forbid.badlyHurtRatio / 100 : 1) * (inp.double ? 2 : 1));
    }
  }
  if (inp.forbid) v *= inp.forbid.badlyHurtRatio / 100;
  return (rule || inp.lifesteal ? Math.ceil(v) : v) * (inp.double ? 2 : 1);
}

const MULT_DISPLAY = new Set([13, 14, 15]);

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
  let unit = MULT_DISPLAY.has(p) && sgn < 0 ? 1 + before / 10000 : 1;
  if (anc.f.skillId === 400501 && p === F.PROP.PHYS_TAKEN && sgn < 0) unit *= xionghuScale(t.st.db.bonds, tgt.meta.dbName);
  if (!(unit > 0.02)) return null;
  const rel = src === tgt ? 'self' : src.side === tgt.side ? 'ally' : 'enemy';
  const stats = [1, 2, 3, 4].map((k) => t.stat(src, k));
  const red = F.redScale(skillRed(src, anc.f.skillId));
  return { key: `${anc.f.skillId}|${p}|${sgn > 0 ? '+' : '-'}|${rel}`, skillId: anc.f.skillId, prop: p, sgn, src, tgt, unit, red, value: e.f.changePropertyValue / unit / red, actual: e.f.changePropertyValue, stats };
}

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

export function replayBattle(b, model) {
  const recs = [];
  const t = walk(b, (t, e, i) => {
    if (LOSS_EVENTS.has(e.name)) {
      const inp = damageInputs(t, e, i);
      if (!inp) return;
      const base = { battle: b.id, split: b.split, i: e.i, round: t.round, attacker: inp.attacker.name, victim: inp.victim.name, flags: inp.flags };
      const p = predictDamage(inp, model);
      recordDrainHit(inp, e, p, model.C);
      const cat = inp.kind === 'normal' ? '普攻' : `${inp.skillName}#${inp.buffId ?? 'S'}`;
      if (!p) recs.push({ ...base, check: 'damage', cat, pred: null, actual: inp.actual, reason: model.skills.has(inp.key) ? 'no-stat' : 'no-coef' });
      else {
        const actual = inp.preChange ?? inp.actual;
        const capped = inp.flags.includes('capped') && inp.preChange == null;
        recs.push({ ...base, check: 'damage', cat, pred: inp.preChange == null ? Math.min(p.pred, inp.victimTroops) : p.pred, actual, type: p.type, coef: p.coef, capped });
      }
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
      const capped = inp.actual >= inp.wounded;
      if (v == null) recs.push({ ...base, check: 'heal', cat, pred: null, actual: inp.actual, capped });
      else recs.push({ ...base, check: 'heal', cat, pred: Math.min(v, inp.wounded), actual: inp.actual, capped });
    }
  }, { statLookup: model.statLookup });
  return { recs, issues: t.issues };
}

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
      inp.troops = S(inp.attacker).troops; inp.victimTroops = vs.troops; inp.defenderTroops = S(inp.defender).troops;
      if (inp.share) inp.share.troops = S(inp.share.owner).troops;
      const p = predictDamage(inp, model);
      recordDrainHit(inp, e, p, model.C, true);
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
      inp.troops = S(inp.statHero).troops;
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
