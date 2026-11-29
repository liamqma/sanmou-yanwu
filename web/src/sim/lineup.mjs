// Lineups typed by name, many-seed summaries and a readable battle log. Shared by sim/cli.mjs and the web worker.
import { FORMATIONS, FRONT_POS, simulate } from './engine.mjs';
import { C } from './formulas.mjs';
import { HAND, skillDef } from './skills.mjs';

export const TROOP_ID = { 盾: 1, 弓: 2, 枪: 3, 骑: 4 };
export const TROOP_NAME = { 1: '盾', 2: '弓', 3: '枪', 4: '骑' };
export const STAT_KEYS = ['wl', 'zl', 'ts', 'xg'];
export const STAT_NAME = { wl: '武力', zl: '智力', ts: '统率', xg: '先攻' };
export const FULL_TROOPS = 10000;
export const formationList = () => Object.entries(FORMATIONS).map(([id, f]) => ({ id: Number(id), name: f.name, positions: f.positions, front: f.positions.map((p) => FRONT_POS.has(p)) }));
/** Allocation points of a hero: 50, plus RED_ALLOC per 红度 level. */
export const allocPoints = (red = 0) => 50 + C.RED_ALLOC * red;

const baseName = (n) => String(n).replace(/\d+$/, '').replace(/(?<=..)夫人$/, '');
/** Database hero by the typed name ("孙坚2" is the second version; "祝融夫人" is "祝融"). */
export function findHero(db, name) {
  if (db.heroes[name]) return { dbName: name, ...db.heroes[name] };
  const hit = Object.entries(db.heroes).find(([k]) => baseName(k) === baseName(name));
  return hit ? { dbName: hit[0], ...hit[1] } : null;
}

/**
 * Engine lineup from names.
 * spec.sides[i]: { formation: name, heroes: [{ name, skills: [carried names], troop?: '盾'|'弓'|'枪'|'骑',
 *   alloc?: 'wl'|'zl'|'ts'|'xg' (where the points go; default the highest stat), points?: number,
 *   red?: 0..5 (hero), skillRed?: [innate, first, second], troops?: number }] }
 * ids: { skillId(name), heroId(dbName) } map names to the ids the fitted tables use (optional).
 * Throws an Error with a readable message on unknown names.
 */
export function buildLineup(spec, db, ids = {}) {
  const sides = spec.sides.map((side, idx) => {
    const fm = formationList().find((f) => f.name === side.formation || f.id === side.formation);
    if (!fm) throw new Error(`未知阵型“${side.formation}”`);
    if (!side.heroes?.length || side.heroes.length > 3) throw new Error('每侧需要 1 到 3 名武将');
    const heroes = side.heroes.map((h, j) => {
      const hero = findHero(db, h.name);
      if (!hero) throw new Error(`未知武将“${h.name}”`);
      const stats = STAT_KEYS.map((k) => hero.stats[k]);
      const top = stats.indexOf(Math.max(...stats));
      stats[h.alloc ? STAT_KEYS.indexOf(h.alloc) : top] += h.points ?? allocPoints(h.red ?? 0);
      const carried = (h.skills ?? []).filter(Boolean);
      if (carried.length > 2) throw new Error(`“${hero.dbName}”最多携带两个战法`);
      const skills = [hero.skill, ...carried].map((n, k) => {
        const info = db.skills[n];
        if (!info) throw new Error(`未知战法“${n}”`);
        return { id: ids.skillId?.(n) ?? 0, name: n, type: info.type, prob: info.prob, desc: info.desc, red: h.skillRed?.[k] ?? 0 };
      });
      return {
        heroId: ids.heroId?.(hero.dbName) ?? 900000 + idx * 10 + j, name: hero.dbName, dbName: hero.dbName, slot: j + 1, position: fm.positions[j],
        troopType: TROOP_ID[h.troop] ?? TROOP_ID[hero.troop] ?? 1, camp: hero.camp, troops: h.troops ?? FULL_TROOPS, stats, red: h.red ?? 0, skills,
      };
    });
    return { teamId: idx + 1, role: idx === 0 ? 'attacker' : 'defensive', formationId: fm.id, formationName: fm.name, heroes };
  });
  return { sides };
}

/** Skills of a lineup without a hand-written engine definition: `none` do nothing, `generic` are parsed from the text. */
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

/** Shrink the simulated outcome probabilities toward the base rates (lambda and prior fitted on train battles). */
export function calibrate(p, cal) {
  if (!cal) return p;
  return Object.fromEntries(CLASSES.map((c) => [c, (1 - cal.lambda) * p[c] + cal.lambda * cal.prior[c]]));
}

/** Run `seeds` battles and summarise them. opts: { seeds, seed, model, data, constants, onProgress(done, total) }. */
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

/** One sample battle as readable lines per round: [{ round, lines: [{ text, kind }] }], plus the winner. */
export function sampleBattle(lineup, { seed = 1, model = null, data = null, constants = C } = {}) {
  const r = simulate(lineup, { seed, constants, model, data, log: true });
  const name = new Map(lineup.sides.flatMap((s, i) => s.heroes.map((h) => [`${s.teamId}_${h.heroId}`, `${i === 0 ? '甲' : '乙'}·${h.dbName ?? h.name}`])));
  const N = (team, hero) => name.get(`${Number(team)}_${hero}`) ?? '?';
  const rounds = []; let cur = { round: 0, lines: [] };
  const push = (text, kind) => cur.lines.push({ text, kind });
  for (const e of r.log) {
    const f = e.f;
    switch (e.name) {
      case 'BattleRound': if (cur.lines.length) rounds.push(cur); cur = { round: f.round, lines: [] }; break;
      case 'SkillLaunch': push(`${N(f.teamId, f.heroId)} 发动【${f.skillName ?? '战法'}】`, 'launch'); break;
      case 'PrepareSkillInitiate': push(`${N(f.teamId, f.heroId)} 开始准备【${f.skillName ?? '战法'}】`, 'launch'); break;
      case 'NormalAttack': push(`${N(f.teamId, f.heroId)} 普通攻击 ${N(f.targetTeamId, f.targetHeroId)}`, 'attack'); break;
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
