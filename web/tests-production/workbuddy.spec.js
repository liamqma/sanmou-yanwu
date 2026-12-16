const { test, expect } = require('@playwright/test');
const { execFileSync } = require('node:child_process');
const { resolve } = require('node:path');
const { runInNewContext } = require('node:vm');

test('the existing prompt URL leads to a local simulation using only published site files', async ({ request }) => {
  const get = async (path) => (await request.get(path, { failOnStatusCode: true })).text();
  const prompt = await get('/mcp/workbuddy.txt');
  expect(prompt.match(/https?:\/\/\S+/g)).toEqual(['https://sanmouyanwu.com']);
  expect(prompt).not.toMatch(/sendPrompt|__ORIGIN__|\/api\/mcp/);
  const load = (path) => {
    expect(prompt).toContain(path);
    return get(path);
  };
  let source = await load('/simulate');
  for (const name of ['index', 'Simulator', 'simulator.worker']) {
    expect(prompt).toContain(name + '-*.js');
    const pattern = new RegExp(name.replace('.', '\\.') + '-[\\w-]+\\.js');
    expect(source).toMatch(pattern);
    source = await get('/assets/' + source.match(pattern)[0]);
  }
  const database = await load('/game-data/database.json');
  const { teams } = JSON.parse(await load('/game-data/common_teams.json'));
  const { promise, resolve, reject } = Promise.withResolvers();
  let dispatch;
  runInNewContext(source, {
    self: {
      addEventListener(type, handler) {
        if (type === 'message') dispatch = handler;
      },
      postMessage({ output, error }) {
        if (error) reject(new Error(error));
        if (output) resolve(output);
      },
    },
    fetch(path) {
      expect(path).toBe('/game-data/database.json');
      return new Response(database);
    },
  });
  const input = { mine: teams[0].builds[0], theirs: teams[1].builds[0] };
  dispatch({ data: { id: 1, task: 'pair', input } });
  const { battles, wins, losses, winRate } = await promise;
  expect(battles).toBeGreaterThan(0);
  expect(winRate).toBeCloseTo((wins + (battles - wins - losses) / 2) / battles);
});

test('the standalone model scores a real second round and builds teams', () => {
  const script = resolve(__dirname, '../build/mcp/score.mjs');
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
