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

function ratings(teams) {
  const strengths = teams.map(({ strength }, i) =>
    '第' + (i + 1) + '队 ' + (strength == null ? '—' : Math.round(strength * 100) + '分'));
  return '**算法**　队伍强度（满分100）' + strengths.join('，');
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
  const unseen = unknown.heroes.concat(unknown.skills);
  const note = unseen.length ? '模型对' + unseen.join('、') + '了解有限，本次搭配仅供参考。' : '';
  const parts = picking ? [] : ['**最终三队**', table(teams, state.support), ratings(teams)];
  if (!picking && note) parts.push(note);
  parts.push('【内部核对，不展示】');
  const ready = teams.flatMap(({ heroes, skills }, i) =>
    heroes.length === 3 && heroes.every(Boolean) ? [{ team: i + 1, heroes, skills }] : []);
  if (picking) {
    state.best = recommendedIndex;
    state.heading = '推荐第 ' + (recommendedIndex + 1) + ' 组 · ' + state.options[recommendedIndex].join('、');
    state.note = note;
    state.shares = result.preference.percentages;
    state.lineups = result.lineups.map(group => group.map(({ strength, heroes, skills }) =>
      [strength == null ? null : Math.round(strength * 100), heroes, skills]));
    state.images = state.options.map(group => group.map(name => YANWU_THUMBNAILS[name]));
    state.teams = ready;
    parts.push('**' + state.heading + '**');
  }
  parts.push(review(teams));
  if (picking) {
    if (descriptions && descriptions.length < 1600) parts.push(descriptions);
    parts.push('【仅用一次 show_widget 展示以下面板】\n' + continuation(state));
  } else if (ready.length) {
    parts.push('【按需模拟数据，不展示】\n' + JSON.stringify({ teams: ready }));
  }
  return parts.join('\n\n');
}
