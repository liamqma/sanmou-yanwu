import teacher from '../../data/lineup_teacher.json';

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
  const lines = ['**神经网络**　队伍强度（满分100）' + strengths.join('，')];
  if (scores) {
    const best = Math.max(...scores);
    lines.push('选牌比较　' + scores.map((score, i) =>
      '第' + (i + 1) + '组' + (best - score < 0.05 ? '最优' : '低' + (best - score).toFixed(1) + '分')).join('，'));
  }
  return lines.join('  \n');
}

function battles(simulation) {
  if (!simulation) return '**模拟**　暂时无法完成模拟。';
  const { formation, opponents, rows } = simulation;
  if (!rows.length) return '';
  const records = rows.map(({ team, wins, draws, losses, emptySlots }) =>
    '第' + team + '队 ' + wins + '胜' + draws + '平' + losses + '负' + (emptySlots ? '（缺' + emptySlots + '个战法）' : ''));
  return '**模拟**　' + records.join('，') + '  \n我方零红' + formation + '，每队攻守互换共' + rows[0].battles +
    '场。对手为常见成型队（' + opponents.join('、') + '）。';
}

function review(teams) {
  const tags = { heal: '治疗', damage: '伤害', magic: '谋略', physical: '兵刃', normal_attack: '依赖普攻' };
  const used = new Set();
  function skill(name) {
    used.add(name);
    const card = YANWU_DATABASE.skills[name];
    const info = teacher.cards[name];
    const traits = info?.text === card.desc ? info.tags.map(tag => tags[tag]) : [];
    return name + '(' + [card.type, ...traits].join('/') + ')';
  }
  const lines = teams.map(({ heroes, skills }, i) => {
    const players = heroes.flatMap((name, j) => {
      if (!name) return [];
      const innate = YANWU_DATABASE.heroes[name].skill;
      const equipped = skills.slice(2 * j, 2 * j + 2).filter(Boolean);
      return [name + '自带' + [innate, ...equipped].map(skill).join('+')];
    });
    return '第' + (i + 1) + '队 ' + players.join('，');
  });
  for (const { skill, why } of teacher.conditions) {
    if (used.has(skill) && teacher.cards[skill].text === YANWU_DATABASE.skills[skill].desc) lines.push(skill + '：' + why);
  }
  return lines.join('\n');
}

function continuation(state) {
  const json = JSON.stringify(state).replaceAll('<', '\\u003c');
  const setup = [
    'const X=[],current=' + json + ';',
    "season.add(new Option('赛季 '+current.season,current.season));",
    'heroes=current.heroes;skills=current.skills;round=current.round;g=current.options;',
    'sh=current.support.hero?[current.support.hero]:[];ss=current.support.skills;locks=current.locks;sent=true;',
  ].join('\n');
  return YANWU_PANEL.replace('__SETUP__', () => setup);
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
      ? '**玩家选择（历史预估）**　' + shares.map((value, i) => '第' + (i + 1) + '组 ' + value + '%').join('，')
      : '**玩家选择**　暂无可用数据。');
  }
  const simulation = battles(result.simulation);
  if (simulation) parts.push(simulation);
  const unseen = unknown.heroes.concat(unknown.skills);
  if (unseen.length) parts.push('模型对' + unseen.join('、') + '了解有限，本次搭配仅供参考。');
  parts.push('【内部核对，不展示】\n' + review(teams));
  if (picking) {
    if (descriptions) parts.push(descriptions);
    parts.push('【回复末尾用 show_widget 展示】\n' + continuation(state));
  }
  return parts.join('\n\n');
}
