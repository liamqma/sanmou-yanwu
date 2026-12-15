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
  const unseen = unknown.heroes.concat(unknown.skills);
  if (unseen.length) parts.push('模型对' + unseen.join('、') + '了解有限，本次搭配仅供参考。');
  if (picking) {
    if (descriptions) parts.push('【内部查卡资料，仅供核对，禁止展示】\n' + descriptions);
    parts.push('【表格下方用 show_widget 展示】\n' + continuation(state));
  }
  return parts.join('\n\n');
}
