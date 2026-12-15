const { test, expect } = require('@playwright/test');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

test('the player prompt pins a standalone model that scores a real second round and builds teams', async ({ request }) => {
  const prompt = await (await request.get('/mcp/workbuddy.txt')).text();
  const script = resolve(__dirname, '../build/mcp/score.mjs');
  expect(prompt).toContain(createHash('sha256').update(readFileSync(script)).digest('hex'));
  expect(prompt).toContain('sendPrompt');
  expect(prompt).toContain('刘备');
  expect(prompt).toContain('久砺成锋');
  expect(prompt).not.toContain('__ORIGIN__');
  const input = {
    kind: 'skill',
    heroes: ['赵云', '马超', '黄忠', '诸葛亮', '刘备', '关羽', '张飞'],
    skills: ['破阵驰围', '运筹帷幄', '铁骑横冲', '横扫千军', '舍生取义', '指点乾坤', '水淹七军', '出其不意'],
    options: [['筹策夺锋', '久砺成锋', '保境安民'], ['随机应变', '乐不思蜀', '暗渡阴平'], ['恩威并行', '未雨绸缪', '诱敌深入']],
  };
  const run = (body, ...args) => JSON.parse(execFileSync(process.execPath, [script, ...args], {
    input: JSON.stringify(body), encoding: 'utf8',
  }));
  const pick = run({ result: { structuredContent: { requiresLocalScoring: true, input } } });
  expect(pick.scores).toHaveLength(3);
  expect(pick.scores.every(Number.isFinite)).toBe(true);
  expect(pick.scores[pick.recommendedIndex]).toBe(Math.max(...pick.scores));
  const lineup = run({ heroes: input.heroes, skills: input.skills }, '--lineup');
  expect(lineup.version).toBe(pick.version);
  expect(lineup.teams).toHaveLength(3);
  expect(lineup.teams.flatMap(team => team.heroes).filter(Boolean).sort()).toEqual(input.heroes.sort());
});
