import { simulate } from './engine.mjs';
import { formationList, allocPoints, usualAlloc } from './formations.mjs';
import { C } from './formulas.mjs';
import { HAND, skillDef } from './skills.mjs';

export const TROOP_ID = { 盾: 1, 弓: 2, 枪: 3, 骑: 4 };
export const TROOP_NAME = { 1: '盾', 2: '弓', 3: '枪', 4: '骑' };
export const STAT_KEYS = ['wl', 'zl', 'ts', 'xg'];
export const STAT_NAME = { wl: '武力', zl: '智力', ts: '统率', xg: '先攻' };
export const FULL_TROOPS = 10000;
export { formationList, allocPoints, usualAlloc };

const baseName = (n) => String(n).replace(/\d+$/, '').replace(/(?<=..)夫人$/, '');
export function parseSide(text, formation) {
  const stat = Object.fromEntries(Object.entries(STAT_NAME).map(([key, name]) => [name, key]));
  const heroes = text.split(/[;；]/).map((part) => part.trim()).filter(Boolean).map((part) => {
    const [head, skills = ''] = part.split(/[:：]/);
    const m = head.trim().match(/^([^@+*]+)(?:@([盾弓枪骑]))?(?:\+(武力|智力|统率|先攻))?(?:\*(\d))?(?:\^(\d))?$/);
    if (!m) throw new Error(`cannot read hero spec "${head}"`);
    return { name: m[1].trim(), troop: m[2], alloc: m[3] ? stat[m[3]] : undefined, red: m[4] ? Number(m[4]) : 0, grade: m[5] ? Number(m[5]) : 0, skills: skills.split(/[,，、]/).map((name) => name.trim()).filter(Boolean) };
  });
  return { formation, heroes };
}

export function findHero(db, name) {
  if (db.heroes[name]) return { dbName: name, ...db.heroes[name] };
  const hit = Object.entries(db.heroes).find(([k]) => baseName(k) === baseName(name));
  return hit ? { dbName: hit[0], ...hit[1] } : null;
}

export function buildLineup(spec, db, ids = {}) {
  const sides = spec.sides.map((side, idx) => {
    const fm = formationList().find((f) => f.name === side.formation || f.id === side.formation);
    if (!fm) throw new Error(`未知阵型“${side.formation}”`);
    if (!side.heroes?.length || side.heroes.length > 3) throw new Error('每侧需要 1 到 3 名武将');
    const heroes = side.heroes.map((h, j) => {
      const hero = findHero(db, h.name);
      if (!hero) throw new Error(`未知武将“${h.name}”`);
      const stats = STAT_KEYS.map((k) => hero.stats[k]);
      if (h.spread) h.spread.forEach((v, k) => { stats[k] += v; });
      else stats[STAT_KEYS.indexOf(h.alloc ?? usualAlloc(hero))] += h.points ?? allocPoints(h.red ?? 0);
      const carried = (h.skills ?? []).filter(Boolean);
      if (carried.length > 2) throw new Error(`“${hero.dbName}”最多携带两个战法`);
      const skills = [hero.skill, ...carried].map((n, k) => {
        const info = db.skills[n];
        if (!info) throw new Error(`未知战法“${n}”`);
        return { id: ids.skillId?.(n) ?? 0, name: n, type: info.type, prob: info.prob, desc: info.desc, red: h.skillRed?.[k] ?? (k === 0 ? h.grade ?? 0 : 0) };
      });
      return {
        heroId: ids.heroId?.(hero.dbName) ?? 900000 + idx * 10 + j, name: hero.dbName, dbName: hero.dbName, slot: j + 1, position: fm.positions[j],
        troopType: TROOP_ID[h.troop] ?? TROOP_ID[hero.troop] ?? 1, camp: hero.camp, troops: h.troops ?? FULL_TROOPS, stats, red: h.red ?? 0, grade: h.grade ?? 0, skills,
      };
    });
    return { teamId: idx + 1, role: idx === 0 ? 'attacker' : 'defensive', formationId: fm.id, formationName: fm.name, heroes };
  });
  return { sides, season: spec.season };
}

export function skillNotes(lineup) {
  const none = new Set(), generic = new Set();
  for (const s of lineup.sides) for (const h of s.heroes) for (const k of h.skills) {
    if (HAND[k.name]) continue;
    (skillDef(k).noop ? none : generic).add(k.name);
  }
  return { none: [...none], generic: [...generic] };
}

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const quant = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) * p)] : 0; };
const CLASSES = ['attacker', 'defensive', 'draw'];

export function calibrate(p, cal) {
  if (!cal) return p;
  return Object.fromEntries(CLASSES.map((c) => [c, (1 - cal.lambda) * p[c] + cal.lambda * cal.prior[c]]));
}

export function simulateMany(lineup, { seeds = 200, seed = 1, model = null, data = null, constants = C, onProgress = null } = {}) {
  const runs = [];
  for (let s = 0; s < seeds; s++) {
    runs.push(simulate(lineup, { seed: seed + s * 7919, constants, model, data }));
    if (onProgress && (s + 1) % 20 === 0) onProgress(s + 1, seeds);
  }
  const p = Object.fromEntries(CLASSES.map((c) => [c, runs.filter((r) => r.winner === c).length / runs.length]));
  const names = new Map(lineup.sides.flatMap((s) => s.heroes.map((h) => [`${s.teamId}_${h.heroId}`, h.dbName ?? h.name])));
  const heroes = runs[0].heroes.map((h, i) => {
    const col = (f) => runs.map((r) => f(r.heroes[i]));
    const dmg = col((x) => x.damage), troops = col((x) => x.troops);
    const bySkill = {};
    for (const r of runs) for (const [k, v] of Object.entries(r.heroes[i].bySkill)) bySkill[k] = (bySkill[k] ?? 0) + v / runs.length;
    return {
      key: h.key, name: names.get(h.key) ?? h.name, side: h.side,
      damage: { mean: mean(dmg), p10: quant(dmg, 0.1), p90: quant(dmg, 0.9) }, healing: mean(col((x) => x.healing)),
      troops: { mean: mean(troops), p10: quant(troops, 0.1), p90: quant(troops, 0.9) }, dead: mean(troops.map((t) => (t <= 0 ? 1 : 0))),
      bySkill: Object.entries(bySkill).sort((a, b) => b[1] - a[1]).map(([name, damage]) => ({ name, damage })),
    };
  });
  const rounds = runs.map((r) => r.rounds);
  const sideDamage = [0, 1].map((i) => { const xs = runs.map((r) => r.heroes.filter((h) => h.side === i).reduce((x, h) => x + h.damage, 0)); return { mean: mean(xs), p5: quant(xs, 0.05), p95: quant(xs, 0.95) }; });
  return {
    n: runs.length, p, calibrated: calibrate(p, model?.calibration), rounds: mean(rounds),
    roundsDist: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((r) => [r, rounds.filter((x) => x === r).length / rounds.length])),
    heroes, sideDamage, bonds: runs[0].bonds ?? [], notes: skillNotes(lineup),
  };
}

export function sampleBattle(lineup, { seed = 1, model = null, data = null, constants = C, sideNames = ['A', 'B'] } = {}) {
  const r = simulate(lineup, { seed, constants, model, data, log: true });
  const name = new Map(lineup.sides.flatMap((s, i) => s.heroes.map((h) => [`${s.teamId}_${h.heroId}`, `${sideNames[i]}·${h.dbName ?? h.name}`])));
  const N = (team, hero) => name.get(`${Number(team)}_${hero}`) ?? '?';
  const rounds = []; let cur = { round: 0, lines: [] };
  const push = (text, kind) => cur.lines.push({ text, kind });
  for (const e of r.log) {
    const f = e.f;
    switch (e.name) {
      case 'BattleRound': if (cur.lines.length) rounds.push(cur); cur = { round: f.round, lines: [] }; break;
      case 'TroopNumAdd': case 'TroopNumReduce': push(`${N(f.teamId, f.heroId)} ${e.name === 'TroopNumAdd' ? '转入' : '转出'} ${f.changeNum} 兵力（现 ${f.resultNum}）`, 'info'); break;
      case 'BattleHeroGrantedSkill': push(`${N(f.teamId, f.giverHeroId)} 向 ${N(f.teamId, f.targetHeroId)} 传授【${f.skillName}】`, 'info'); break;
      case 'SkillLaunch': push(`${N(f.teamId, f.heroId)} 发动【${f.skillName ?? '战法'}】`, 'launch'); break;
      case 'PrepareSkillInitiate': push(`${N(f.teamId, f.heroId)} 开始准备【${f.skillName ?? '战法'}】`, 'launch'); break;
      case 'NormalAttack': push(`${N(f.teamId, f.heroId)} 普通攻击 ${N(f.targetTeamId, f.targetHeroId)}`, 'attack'); break;
      case 'FightBack': push(`${N(f.teamId, f.heroId)} 反击 ${N(f.targetTeamId, f.targetHeroId)}`, 'attack'); break;
      case 'SoldierNumLossNormal': push(`${N(f.teamId, f.heroId)} 损失 ${f.changeSoldierNum}（剩 ${f.resultSoldierNum}）${f.overHeadInfoType ? ' 会心' : ''}`, 'loss'); break;
      case 'SoldierNumLossByHeroSkill': push(`${N(f.teamId, f.targetHeroId)} 损失 ${f.changeSoldierNum}（剩 ${f.resultSoldierNum}）${f.skillName ? `【${f.skillName}】` : ''}${f.overHeadInfoType ? ' 会心' : ''}`, 'loss'); break;
      case 'RecoverHeroSoldierNum': if (f.changeSoldierNum > 0) push(`${N(f.teamId, f.heroId)} 恢复 ${f.changeSoldierNum}（现 ${f.resultSoldierNum}）${f.skillName ? `【${f.skillName}】` : ''}`, 'heal'); break;
      case 'EvadeDamageSuccess': push(`${N(f.teamId, f.heroId)} 规避了伤害`, 'info'); break;
      case 'BattleHeroSolderNumToZero': push(`${N(f.teamId, f.heroId)} 兵力归零`, 'dead'); break;
      default: break;
    }
  }
  if (cur.lines.length) rounds.push(cur);
  return { winner: r.winner, rounds: r.rounds, log: rounds, heroes: r.heroes };
}

const LINE_KIND = {
  TroopNumAdd: 'transferIn', TroopNumReduce: 'transferOut',
  BattleHeroGrantedSkill: 'grant', BattleStartAct: 'act', SkillLaunch: 'launch', PrepareSkillInitiate: 'prepare', NormalAttack: 'attack', NormalAttackDouble: 'double', FightBack: 'counter',
  SoldierNumLossNormal: 'loss', SoldierNumLossByHeroSkill: 'loss', RecoverHeroSoldierNum: 'heal', EvadeDamageSuccess: 'evade',
  ResistEffect: 'resist', UnderDamage: 'cover', DoShareDamage: 'share', BattleHeroSolderNumToZero: 'zero',
};

function reportLine(e, ref) {
  const f = e.f;
  const line = { indent: Math.max(0, e.tab - 1), kind: LINE_KIND[e.name] };
  const set = (key, value) => { if (value != null) line[key] = value; };
  switch (e.name) {
    case 'TroopNumAdd': case 'TroopNumReduce': set('actor', ref(f.teamId, f.heroId)); line.amount = f.changeNum; line.left = f.resultNum; break;
    case 'BattleHeroGrantedSkill': set('actor', ref(f.teamId, f.giverHeroId)); set('target', ref(f.teamId, f.targetHeroId)); set('skill', f.skillName); break;
    case 'NormalAttack': case 'FightBack': set('actor', ref(f.teamId, f.heroId)); set('target', ref(f.targetTeamId, f.targetHeroId)); break;
    case 'SoldierNumLossNormal': set('actor', ref(f.srcTeamId, f.srcHeroId)); set('target', ref(f.teamId, f.heroId)); break;
    case 'SoldierNumLossByHeroSkill': set('actor', ref(f.team2Id, f.heroId)); set('target', ref(f.teamId, f.targetHeroId)); set('skill', f.skillName); break;
    case 'RecoverHeroSoldierNum': set('actor', ref(f.srcTeamId, f.srcHeroId)); set('target', ref(f.teamId, f.heroId)); set('skill', f.skillName); break;
    case 'EvadeDamageSuccess': set('actor', ref(f.srcTeamId, f.srcHeroId)); set('target', ref(f.teamId, f.heroId)); break;
    case 'ResistEffect': case 'BattleHeroSolderNumToZero': set('target', ref(f.teamId, f.heroId)); break;
    case 'UnderDamage': set('actor', ref(f.provideTeamId, f.provideHeroId)); set('target', ref(f.applyTeamId, f.applyHeroId)); break;
    case 'DoShareDamage': set('actor', ref(f.applyTeamId, f.applyHeroId)); break;
    default: set('actor', ref(f.teamId, f.heroId)); set('skill', f.skillName);
  }
  if (line.kind === 'loss' || line.kind === 'heal') { line.amount = f.changeSoldierNum; line.left = f.resultSoldierNum; }
  if (line.kind === 'loss' && f.overHeadInfoType) line.crit = true;
  return line;
}

const same = (a, b) => Boolean(a && b && a.side === b.side && a.slot === b.slot);

function withEffects(turn, known) {
  const lines = [];
  let cause = null, depth = null, last = null, held = [];
  const release = (indent) => { for (const item of held) lines.push(indent == null ? item : { ...item, indent }); held = []; };
  for (const line of turn.lines) {
    if (line.kind === 'evade' || line.kind === 'resist') { held.push(line); continue; }
    if (line.kind === 'zero' && last && same(last.target, line.target)) { release(depth); lines.push({ ...line, indent: last.indent }); continue; }
    if ((line.kind === 'loss' || line.kind === 'heal') && line.skill && known.has(line.skill)) {
      const own = turn.actor && (same(turn.actor, line.actor) || same(turn.actor, line.target)) ? turn.actor : null;
      const executor = own ?? line.actor ?? line.target;
      const covered = cause && cause.skill === line.skill && (same(cause.actor, line.actor) || same(cause.actor, executor));
      if (!covered && executor) {
        const early = held.filter((item) => !(item.kind === 'resist' ? same(item.target, line.target) : same(item.actor, line.actor)));
        held = held.filter((item) => !early.includes(item));
        for (const item of early) lines.push(depth == null ? item : { ...item, indent: depth });
        cause = { indent: Math.max(1, line.indent - 1), kind: 'effect', actor: executor, skill: line.skill };
        lines.push(cause);
      }
      depth = cause?.kind === 'effect' ? cause.indent + 1 : null;
      release(depth);
      last = depth == null ? line : { ...line, indent: depth };
      lines.push(last);
      continue;
    }
    release(depth);
    depth = null; last = null;
    if (line.kind === 'launch' || line.kind === 'prepare') cause = line;
    lines.push(line);
  }
  release(depth);
  return lines;
}

export function battleReport(lineup, { seed = 1, model = null, data = null, constants = C } = {}) {
  const drains = new Map();
  const onDrain = (hero, skill, amount) => {
    const key = `${hero}|${skill}`;
    drains.set(key, (drains.get(key) ?? 0) + amount);
  };
  const r = simulate(lineup, { seed, constants, model, data, log: true, onDrain });
  const refs = new Map(lineup.sides.flatMap((s, side) => s.heroes.map((h, slot) => [`${s.teamId}_${h.heroId}`, { side, slot }])));
  const ref = (team, hero) => (team == null || hero == null ? null : refs.get(`${Number(team)}_${hero}`) ?? null);
  const results = new Map(r.heroes.map((h) => [h.key, h]));
  const grants = new Map(), transfers = new Map();
  for (const { name, f } of r.log) {
    if (name === 'BattleRound') break;
    if (name === 'TroopNumAdd' || name === 'TroopNumReduce') {
      const key = `${f.teamId}_${f.heroId}`;
      transfers.set(key, (transfers.get(key) ?? 0) + (name === 'TroopNumAdd' ? f.changeNum : -f.changeNum));
    }
    if (name !== 'BattleHeroGrantedSkill') continue;
    const key = `${f.teamId}_${f.targetHeroId}`;
    if (!grants.has(key)) grants.set(key, []);
    grants.get(key).push({ name: f.skillName, type: f.skillType, granted: true });
  }
  const sides = lineup.sides.map((s) => ({
    formation: s.formationName,
    heroes: s.heroes.map((h) => {
      const x = results.get(`${s.teamId}_${h.heroId}`);
      const normal = x.bySkill['普攻'] ?? 0;
      const skills = [...h.skills, ...(grants.get(x.key) ?? [])];
      const transfer = transfers.get(x.key) ?? 0;
      const start = h.troops + transfer;
      const troops = x.beforeReturn ?? x.troops;
      return {
        name: h.dbName ?? h.name, start, transfer, troops, wounded: x.wounded, dead: start - troops - x.wounded,
        damage: x.damage, skillDamage: x.damage - normal, normalDamage: normal, healing: x.healing,
        skills: skills.map(({ name, type, granted }) => ({
          name, type, granted, launches: x.launches[name] ?? 0, damage: x.bySkill[name] ?? 0, healing: (x.healBySkill[name] ?? 0) + (drains.get(`${x.key}|${name}`) ?? 0),
        })),
      };
    }),
  }));
  const log = [];
  let round = { round: 0, turns: [] }, turn = null;
  const open = (actor) => { turn = { actor, lines: [] }; round.turns.push(turn); };
  for (const e of r.log) {
    if (e.name === 'BattleRound') { log.push(round); round = { round: e.f.round, turns: [] }; turn = null; continue; }
    if (e.name === 'BattleRoundActionEnd') { turn = null; continue; }
    if (!LINE_KIND[e.name]) continue;
    if (e.name === 'RecoverHeroSoldierNum' && !(e.f.changeSoldierNum > 0)) continue;
    if (e.name === 'BattleStartAct') open(ref(e.f.teamId, e.f.heroId));
    else if (!turn) open(null);
    turn.lines.push(reportLine(e, ref));
  }
  log.push(round);
  const known = new Set(sides.flatMap((s) => s.heroes.flatMap((h) => h.skills.map((k) => k.name))));
  for (const item of log) {
    item.turns = item.turns.filter((t) => t.lines.length);
    for (const t of item.turns) t.lines = withEffects(t, known);
  }
  return { winner: r.winner, rounds: r.rounds, sides, log };
}

export function simulateSeries(lineup, { seed = 1, model = null, data = null, constants = C, maxDraws = 5, onSegment = null, onAction = null } = {}) {
  let current = lineup, first = null, draws = 0;
  for (;;) {
    const result = simulate(current, { seed: seed + draws * 104729, constants, model, data, onAction });
    first ??= result;
    onSegment?.(result, draws);
    if (result.winner !== 'draw') return { winner: result.winner, draws, first };
    draws++;
    if (draws >= maxDraws) {
      const [a, d] = [0, 1].map((i) => result.heroes.filter((h) => h.side === i).reduce((sum, h) => sum + Math.max(0, h.troops), 0));
      return { winner: a > d ? 'attacker' : d > a ? 'defensive' : 'draw', draws, first };
    }
    const left = new Map(result.heroes.map((h) => [h.key, h.troops]));
    current = {
      ...current,
      sides: current.sides.map((s) => ({
        ...s,
        opening: s.opening ?? s.heroes,
        heroes: s.heroes.map((h) => ({ ...h, troops: left.get(`${s.teamId}_${h.heroId}`) ?? 0 })).filter((h) => h.troops > 0),
      })),
    };
  }
}
