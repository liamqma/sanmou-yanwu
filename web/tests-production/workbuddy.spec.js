const { test, expect } = require('@playwright/test');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

test('pasting a list fills just the active step and rejects duplicate or incomplete groups', async ({ page, request }) => {
  const prompt = await (await request.get('/mcp/workbuddy.txt')).text();
  await page.setContent(prompt.match(/<style>[\s\S]*<\/script>/)[0]);
  const input = page.getByRole('textbox');
  const add = page.getByRole('button', { name: /加入这/ });
  await input.fill('赵云 赵云 马超 黄忠');
  await expect(add).toHaveCount(0);
  await input.fill('赵云、马超、黄忠、诸葛亮');
  await add.click();
  await page.getByRole('button', { name: /下一步/ }).click();
  await input.fill('破阵驰围 运筹帷幄 铁骑横冲 横扫千军 舍生取义 指点乾坤 水淹七军 出其不意');
  await add.click();
  await page.getByRole('button', { name: '开始对局' }).click();
  await input.fill('赵云，关羽，张飞');
  await expect(add).toHaveCount(0);
  await input.fill('刘备，关羽，张飞');
  await add.click();
  await expect(page.getByRole('button', { name: '关羽 ×' })).toBeVisible();
  await expect(page.getByRole('button', { name: '提交三组，获取推荐' })).toBeDisabled();
});

test('the chat panel collects the opening roster before round one and carries the actual pick into round two', async ({ page, request }) => {
  const prompt = await (await request.get('/mcp/workbuddy.txt')).text();
  const db = await (await request.get('/game-data/database.json')).json();
  const latest = Math.max(...[...Object.values(db.heroes), ...Object.values(db.skills)].map(card => card.season));
  const messages = [];
  await page.exposeFunction('sendPrompt', text => { messages.push(text); });
  await page.setContent(prompt.match(/<style>[\s\S]*<\/script>/)[0]);
  const button = name => page.getByRole('button', { name, exact: true });
  const unavailable = name => expect(page.getByRole('button', { name, exact: true, disabled: false })).toHaveCount(0);
  const choose = async cards => {
    for (const name of cards) await button(name).click();
  };
  const heroes = ['赵云', '马超', '黄忠', '诸葛亮'];
  const skills = ['曲辞谄媚', '任人唯贤', '风助火势', '瞋目横矛', '掠阵破军', '及锋而试', '调和阴阳', '蹈锋饮血'];
  const groups = [['刘备', '关羽', '张飞'], ['曹操', '典韦', '许褚'], ['孙权', '周瑜', '陆逊']];
  const tactics = [['筹策夺锋', '久砺成锋', '保境安民'], ['随机应变', '乐不思蜀', '暗渡阴平'], ['恩威并行', '未雨绸缪', '诱敌深入']];
  const next = button(/下一步/);
  const start = button('开始对局');
  const submit = button('提交三组，获取推荐');
  await expect(page.locator('#season')).toHaveValue(String(latest));
  await page.locator('#season').selectOption('2');
  await expect(button(/第\s*[一1]\s*组/)).toBeHidden();
  await choose(heroes);
  await button('诸葛亮 ×').click();
  await expect(next).toBeDisabled();
  await button('诸葛亮').click();
  await next.click();
  await expect(button(/第\s*[一1]\s*组/)).toBeHidden();
  await button('携民渡江').click();
  await unavailable('曲辞谄媚');
  await button('携民渡江 ×').click();
  await choose(skills.slice(0, 7));
  await unavailable('携民渡江');
  await expect(start).toBeDisabled();
  await button(skills[7]).click();
  await button('上一步').click();
  await next.click();
  await start.click();
  await unavailable(heroes[0]);
  await choose(groups[0]);
  await unavailable(groups[0][0]);
  await choose(groups.flat().slice(3, 8));
  await expect(submit).toBeDisabled();
  await button(groups[2][2]).click();
  expect(messages).toHaveLength(0);
  await submit.click();
  await expect.poll(() => messages.length).toBe(1);
  const payload = index => JSON.parse(messages[index].match(/\{[\s\S]*\}/)[0]);
  expect(payload(0)).toMatchObject({ season: 2, round: 1, kind: 'hero', heroes, skills, options: groups });
  await button('选第2组').click();
  for (const name of ['携民渡江', '穷追不舍', '风助火势']) await unavailable(name);
  await choose(tactics.flat());
  await submit.click();
  await expect.poll(() => messages.length).toBe(2);
  expect(payload(1)).toMatchObject({ season: 2, round: 2, kind: 'skill', heroes: [...heroes, ...groups[1]], skills, options: tactics });
});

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
