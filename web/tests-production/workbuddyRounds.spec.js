const { test, expect } = require('@playwright/test');
const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');

const scorer = resolve(__dirname, '../build/mcp/score.mjs');
const opening = {
  season: 18, round: 1, kind: 'hero',
  heroes: ['赵云', '马超', '黄忠', '诸葛亮'],
  skills: ['破阵驰围', '运筹帷幄', '铁骑横冲', '横扫千军', '舍生取义', '指点乾坤', '水淹七军', '出其不意'],
  options: [['刘备', '关羽', '张飞'], ['曹操', '典韦', '许褚'], ['孙权', '周瑜', '陆逊']],
};
const support = { hero: '吕布', skills: ['久砺成锋', '筹策夺锋'] };
const invoke = (body, ...args) => spawnSync(process.execPath, [scorer, ...args], {
  input: JSON.stringify(body), encoding: 'utf8',
});
const run = (body, ...args) => {
  const result = invoke(body, ...args);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout);
};

for (const planned of [undefined, support]) {
  test(`automatic round scoring matches the MCP scorer ${planned ? 'with planned support' : 'without support'}`, () => {
    const { kind, heroes, skills, options } = opening;
    const input = {
      kind, options,
      heroes: planned ? [...heroes, planned.hero] : heroes,
      skills: planned ? [...skills, ...planned.skills] : skills,
    };
    const original = run({ result: { structuredContent: { requiresLocalScoring: true, input } } });
    const round = run({ ...opening, support: planned, locks: [[], [], []] }, '--round');
    expect(round.scores).toEqual(original.scores);
    expect(round.recommendedIndex).toBe(original.recommendedIndex);
    expect(round.teams.flatMap(team => team.heroes).filter(Boolean).sort())
      .toEqual([...input.heroes, ...options[round.recommendedIndex]].sort());
    for (const team of round.teams) {
      team.skills.forEach((skill, index) => {
        if (skill) expect(team.heroes[Math.floor(index / 2)]).toBeTruthy();
      });
    }
  });
}

test('the proposed team constrains the option score and survives the actual pick', () => {
  const locks = [[], ['赵云', '吕布'], []];
  const pick = run({ ...opening, support, locks }, '--round');
  expect(pick.scores[pick.recommendedIndex]).toBe(Math.max(...pick.scores));
  expect(pick.teams[1].heroes.slice(0, 2)).toEqual(locks[1]);
  const heroes = [...opening.heroes, ...opening.options[pick.recommendedIndex]];
  const lineup = run({ heroes, skills: opening.skills, support, locks }, '--lineup');
  expect(lineup.score).toBe(pick.scores[pick.recommendedIndex]);
  expect(lineup.teams).toEqual(pick.teams);
  expect(lineup.teams.flatMap(team => team.heroes).filter(Boolean).sort()).toEqual([...heroes, support.hero].sort());
});

test('invalid support and team plans are rejected before a recommendation is given', () => {
  for (const invalid of [
    { support: { hero: '赵云', skills: [] } },
    { support: { hero: '刘备', skills: [] } },
    { support: { hero: '', skills: ['久砺成锋', '久砺成锋'] } },
    { support: { hero: '', skills: ['携民渡江'] } },
    { support: { hero: '', skills: ['曲辞谄媚'] } },
    { locks: [['马超'], ['马超'], []] },
    { locks: [['吕布'], [], []] },
  ]) {
    const result = invoke({ ...opening, ...invalid }, '--round');
    expect(result.status, JSON.stringify(invalid)).toBe(1);
    expect(result.stdout).toBe('');
  }
});
