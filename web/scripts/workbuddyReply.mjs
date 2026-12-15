import teacher from '../../data/lineup_teacher.json';
import { database } from './draftData.mjs';

function table(teams, support) {
  const planned = new Set([support.hero, ...support.skills]);
  const mark = name => planned.has(name) ? name + '〔援〕' : name;
  const rows = teams.map(({ heroes, skills }, i) => {
    const cells = heroes.map((hero, j) => {
      if (!hero) return '—';
      const tactics = skills.slice(2 * j, 2 * j + 2).filter(Boolean).map(mark);
      return '**' + mark(hero) + '**' + (tactics.length ? '（' + tactics.join('、') + '）' : '');
    });
    return '| ' + ['第' + (i + 1) + '队', ...cells].join(' | ') + ' |';
  });
  return ['| 队伍 | 武将一 | 武将二 | 武将三 |', '| --- | --- | --- | --- |', ...rows].join('\n');
}

function ratings(teams, scores) {
  const strengths = teams.map(({ strength }, i) =>
    '第' + (i + 1) + '队 ' + (strength == null ? '—' : Math.round(strength * 100) + '分'));
  const lines = ['**算法**　队伍强度（满分100）' + strengths.join('，')];
  if (scores) {
    const best = Math.max(...scores);
    lines.push('选牌比较　' + scores.map((score, i) =>
      '第' + (i + 1) + '组' + (best - score < 0.05 ? '最优' : '低' + (best - score).toFixed(1) + '分')).join('，'));
  }
  return lines.join('  \n');
}

function review(teams) {
  const tags = { heal: '治疗', damage: '伤害', magic: '谋略', physical: '兵刃', normal_attack: '依赖普攻' };
  const used = new Set();
  function skill(name) {
    used.add(name);
    const card = database.skills[name];
    const info = teacher.cards[name];
    const traits = info?.text === card.desc ? info.tags.map(tag => tags[tag]) : [];
    return name + '(' + [card.type, ...traits].join('/') + ')';
  }
  const lines = teams.map(({ heroes, skills }, i) => {
    const players = heroes.flatMap((name, j) => {
      if (!name) return [];
      const innate = database.heroes[name].skill;
      const equipped = skills.slice(2 * j, 2 * j + 2).filter(Boolean);
      return [name + '自带' + [innate, ...equipped].map(skill).join('+')];
    });
    return '第' + (i + 1) + '队 ' + players.join('，');
  });
  for (const { skill, why } of teacher.conditions) {
    if (used.has(skill) && teacher.cards[skill].text === database.skills[skill].desc) lines.push(skill + '：' + why);
  }
  return lines.join('\n');
}

function continuation(state) {
  state.special = Object.fromEntries(state.skills.filter(name => YANWU_SIGNATURES.includes(name))
    .map(name => [name, database.skills[name].season]));
  const json = JSON.stringify(state).replaceAll('<', '\\u003c');
  return YANWU_PANEL.replace('__STATE__', () => json);
}

export function chatReply(result, state) {
  const { recommendedIndex, teams, unknown, descriptions } = result;
  const picking = recommendedIndex !== undefined;
  const parts = picking
    ? ['**推荐第 ' + (recommendedIndex + 1) + ' 组 · ' + state.options[recommendedIndex].join('、') + '**', '**预排三队**']
    : ['**最终三队**'];
  parts.push(table(teams, state.support));
  parts.push(ratings(teams, result.scores));
  if (picking) {
    const shares = result.preference.percentages;
    parts.push(shares
      ? '**玩家选择**　' + shares.map((value, i) => '第' + (i + 1) + '组 ' + value + '%').join('，')
      : '**玩家选择**　暂无可用数据。');
  }
  const unseen = unknown.heroes.concat(unknown.skills);
  if (unseen.length) parts.push('模型对' + unseen.join('、') + '了解有限，本次搭配仅供参考。');
  parts.push('【内部核对，不展示】\n' + review(teams));
  const ready = teams.flatMap(({ heroes, skills }, i) =>
    heroes.length === 3 && heroes.every(Boolean) ? [{ team: i + 1, heroes, skills }] : []);
  if (picking) {
    state.teams = ready;
    const panel = '【回复末尾用 show_widget 展示】\n' + continuation(state);
    if (descriptions && [...parts, descriptions, panel].join('\n\n').length < 9800) parts.push(descriptions);
    parts.push(panel);
  } else if (ready.length) {
    parts.push('【按需模拟数据，不展示】\n' + JSON.stringify({ teams: ready }));
  }
  return parts.join('\n\n');
}
