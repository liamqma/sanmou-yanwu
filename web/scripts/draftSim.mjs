import fitted from '../../sim/fitted.json';
import { formationList } from '../../sim/engine/formations.mjs';
import { database } from './draftData.mjs';
import { createSimulator } from '../src/services/simulation';

const formations = new Map(formationList().map(item => [item.name, item]));
const columns = { 2: '左', 5: '中', 8: '右', 4: '左', 6: '中', 10: '右' };
const seedsPerSide = 10;

function checkedTeams(input, run) {
  if (run && input?.confirmed !== true) throw new Error('请先确认阵型和站位。');
  if (!Array.isArray(input?.teams) || input.teams.length < 1 || input.teams.length > 3) {
    throw new Error('请选择一至三支武将齐全的队伍。');
  }
  const numbers = new Set();
  const usedHeroes = new Set();
  const usedSkills = new Set();
  return input.teams.map(entry => {
    const { team, heroes, skills, formation = run ? undefined : '箕形阵' } = entry ?? {};
    if (![1, 2, 3].includes(team) || numbers.has(team)) throw new Error('队号必须为 1 至 3，不能重复。');
    numbers.add(team);
    if (!formations.has(formation)) throw new Error('请为第' + team + '队指定有效阵型。');
    if (!Array.isArray(heroes) || heroes.length !== 3) throw new Error('每队需要三名武将。');
    if (!Array.isArray(skills) || skills.length !== 6) throw new Error('每队需要六个战法栏，空位填空字符串。');
    for (const name of heroes) {
      if (typeof name !== 'string' || !Object.hasOwn(database.heroes, name) || usedHeroes.has(name)) {
        throw new Error('武将未收录或重复。');
      }
      usedHeroes.add(name);
    }
    for (const [index, skill] of skills.entries()) {
      if (skill === '') continue;
      if (typeof skill !== 'string' || !Object.hasOwn(database.skills, skill) || usedSkills.has(skill)) {
        throw new Error('战法未收录或重复。');
      }
      if (skill === database.heroes[heroes[Math.floor(index / 2)]].skill) {
        throw new Error('武将不能额外携带自己的自带战法。');
      }
      usedSkills.add(skill);
    }
    return { team, heroes, skills, formation };
  });
}

function preview({ team, heroes, skills, formation }) {
  const { front, positions } = formations.get(formation);
  const slots = heroes.map((name, i) => {
    const where = (front[i] ? '前排' : '后排') + columns[positions[i]];
    const equipped = skills.slice(2 * i, 2 * i + 2).map(skill => skill || '空位');
    return where + ' ' + name + '（' + equipped.join('、') + '）';
  });
  return '第' + team + '队 · ' + formation + '　' + slots.join('，');
}

function simulate(simulator, opponents, { team, heroes, skills, formation }) {
  const mine = {
    formation,
    heroes: heroes.map((name, i) => ({ name, skills: skills.slice(2 * i, 2 * i + 2).filter(Boolean), red: 0 })),
  };
  let battles = 0;
  let wins = 0;
  let losses = 0;
  for (const opponent of opponents) {
    const result = simulator.pair(mine, opponent, seedsPerSide);
    battles += result.battles;
    wins += result.wins;
    losses += result.losses;
  }
  return { team, formation, battles, wins, draws: battles - wins - losses, losses, emptySlots: skills.filter(s => !s).length };
}

export function battleReply(input, run, chat) {
  const teams = checkedTeams(input, run);
  const builds = [...YANWU_COMMON_TEAMS.teams]
    .sort((a, b) => b.players - a.players)
    .slice(0, 3)
    .map(team => team.builds[0]);
  const opponents = builds.map(build => build.heroes.map(hero => hero.name).join('/') + '（' + build.formation + '）');
  const against = '常见对手为' + opponents.join('、') + '。';
  if (!run) {
    const names = [...formations.keys()];
    if (!chat) return { teams, opponents, formations: names };
    return [
      ...teams.map(preview),
      '可选阵型有' + names.join('、') + '。',
      against,
      '我方按零红计算。请回复「确认模拟」，或告诉我想修改哪一队的阵型和站位。',
      '【确认用数据，不展示】',
      JSON.stringify({ teams }),
    ].join('\n');
  }
  const simulator = createSimulator(fitted, database);
  const rows = teams.map(team => simulate(simulator, builds, team));
  if (!chat) return { opponents, rows };
  return [
    ...rows.map(({ team, formation, wins, draws, losses, emptySlots }) =>
      '第' + team + '队 ' + wins + '胜' + draws + '平' + losses + '负 · ' + formation +
      (emptySlots ? '（缺' + emptySlots + '个战法）' : '')),
    '我方零红，每队攻守互换共' + rows[0].battles + '场。' + against,
  ].join('\n');
}
