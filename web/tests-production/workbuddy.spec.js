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

test('letters find names and Enter prefers a complete abbreviation over a prefix', async ({ page, request }) => {
  const prompt = await (await request.get('/mcp/workbuddy.txt')).text();
  await page.setContent(prompt.match(/<style>[\s\S]*<\/script>/)[0]);
  const search = page.getByRole('textbox');
  const results = page.locator('#pool button');
  await search.fill('LB');
  await expect(results).toHaveText(['刘备', '吕布']);
  for (const key of ['lvbu', 'LÜBU']) {
    await search.fill(key);
    await expect(results).toHaveText(['吕布']);
  }
  await search.fill('GY');
  await expect(results.first()).toHaveText('关羽');
  await expect(page.getByRole('button', { name: '关银屏', exact: true })).toBeVisible();
  await search.press('Enter');
  await expect(page.getByRole('button', { name: '关羽 ×' })).toBeVisible();
  await expect(search).toHaveValue('');
  await search.fill('赵云 马超 黄忠');
  await search.press('Enter');
  await page.getByRole('button', { name: /下一步/ }).click();
  for (const key of ['wycm', 'weiyuchoumou']) {
    await search.fill(key);
    await expect(results).toHaveText(['未雨绸缪']);
  }
  await search.fill('kcj');
  await search.press('Enter');
  await expect(page.getByRole('button', { name: '空城计 ×' })).toBeVisible();
});

test('the opening lists match the published cards for every season', async ({ page, request }) => {
  const prompt = await (await request.get('/mcp/workbuddy.txt')).text();
  const { heroes, skills } = await (await request.get('/game-data/database.json')).json();
  const latest = Math.max(...Object.values(heroes).concat(Object.values(skills)).map(card => card.season));
  await page.setContent(prompt.match(/<style>[\s\S]*<\/script>/)[0]);
  const season = page.getByLabel('当前赛季');
  const check = async cards => {
    for (let n = 1; n <= latest; n++) {
      await season.selectOption(String(n));
      const available = Object.keys(cards).filter(name => cards[name].season <= n);
      expect((await page.locator('#pool button').allTextContents()).sort()).toEqual(available.sort());
    }
  };
  await check(heroes);
  for (const name of ['赵云', '马超', '黄忠', '诸葛亮']) {
    await page.getByRole('button', { name, exact: true }).click();
  }
  await page.getByRole('button', { name: /下一步/ }).click();
  await check(skills);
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
  const skills = ['曲辞谄媚', '任人唯贤', '破阵驰围', '运筹帷幄', '铁骑横冲', '横扫千军', '水淹七军', '出其不意'];
  const groups = [['刘备', '关羽', '张飞'], ['曹操', '典韦', '许褚'], ['孙权', '周瑜', '陆逊']];
  const tactics = [['摧坚克难', '胜敌益强', '知人善任'], ['三军夺气', '乘间投隙', '韬光养晦'], ['奇正相生', '固若金汤', '清风驱疾']];
  const next = button(/下一步/);
  const start = button('开始对局');
  const submit = button('提交三组，获取推荐');
  await expect(page.locator('#season')).toHaveValue(String(latest));
  await expect(button('南华老仙')).toBeVisible();
  await page.locator('#season').selectOption('2');
  await unavailable('南华老仙');
  await expect(button('陆逊')).toBeVisible();
  const search = page.getByRole('textbox');
  await search.fill('LuXuN');
  await expect(page.locator('#pool button')).toHaveText(['陆逊']);
  await button('上一赛季').click();
  await expect(search).toHaveValue('LuXuN');
  await unavailable('陆逊');
  await button('下一赛季').click();
  await expect(search).toHaveValue('LuXuN');
  await expect(button('陆逊')).toBeVisible();
  await search.fill('南华老仙 赵云');
  await expect(button('加入这2张')).toHaveCount(0);
  await expect(page.getByText(/南华老仙 从赛季 18 开放/)).toBeVisible();
  await page.locator('#season').selectOption('18');
  await expect(button('加入这2张')).toBeVisible();
  await expect(page.getByText(/南华老仙 从赛季 18 开放/)).toHaveCount(0);
  await page.locator('#season').selectOption('2');
  await expect(button('加入这2张')).toHaveCount(0);
  await search.fill('');
  await expect(button(/第\s*[一1]\s*组/)).toBeHidden();
  await search.fill('ZhaoYun');
  await choose(heroes);
  await button('诸葛亮 ×').click();
  await expect(next).toBeDisabled();
  await search.fill('gl');
  await unavailable('诸葛亮');
  for (const query of ['zhuGeLiang', 'geliang', '  ZgL  ']) {
    await search.fill(query);
    await expect(page.locator('#pool button')).toHaveText(['诸葛亮']);
  }
  await button('诸葛亮').click();
  await next.click();
  await expect(button(/第\s*[一1]\s*组/)).toBeHidden();
  await unavailable('太平授道');
  await unavailable('风助火势');
  await expect(button('火烧连营')).toBeVisible();
  await button('携民渡江').click();
  await unavailable('曲辞谄媚');
  await button('携民渡江 ×').click();
  await choose(skills.slice(0, 2));
  await search.fill('pZcW');
  await expect(page.locator('#pool button')).toHaveText(['破阵驰围']);
  await choose(skills.slice(2, 7));
  await unavailable('携民渡江');
  await expect(start).toBeDisabled();
  await button(skills[7]).click();
  await button('上一步').click();
  await next.click();
  await start.click();
  await expect(page.locator('#season')).toBeEnabled();
  await unavailable('南华老仙');
  await button('支援武将 0/1').click();
  await unavailable('南华老仙');
  await page.locator('#season').selectOption('18');
  await expect(button('南华老仙')).toBeVisible();
  await page.locator('#season').selectOption('2');
  await button('返回选牌').click();
  await button('支援战法 0/2').click();
  await unavailable('久砺成锋');
  await expect(button('穷追不舍')).toBeVisible();
  await button('返回选牌').click();
  await unavailable(heroes[0]);
  await search.fill('zhaoyun');
  await unavailable(heroes[0]);
  await search.fill('LiuBei');
  await expect(page.locator('#pool button')).toHaveText(['刘备']);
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
  for (const name of ['携民渡江', '穷追不舍', '风助火势', '破阵驰围', '筹策夺锋']) await unavailable(name);
  await search.fill('CJKN');
  await expect(button('胜敌益强')).toHaveCount(0);
  await choose(tactics.flat());
  await submit.click();
  await expect.poll(() => messages.length).toBe(2);
  expect(payload(1)).toMatchObject({ season: 2, round: 2, kind: 'skill', heroes: [...heroes, ...groups[1]], skills, options: tactics });
});

test('players can resume an old round, plan support and teammates and carry only their actual choice forward', async ({ page, request }) => {
  const prompt = await (await request.get('/mcp/workbuddy.txt')).text();
  const widget = prompt.match(/<style>[\s\S]*<\/script>/)[0];
  const messages = [];
  await page.exposeFunction('sendPrompt', text => { messages.push(text); });
  await page.setViewportSize({ width: 360, height: 750 });
  await page.setContent(widget);
  const button = name => page.getByRole('button', { name, exact: true });
  const click = name => button(name).click();
  const input = page.getByRole('textbox');
  const old = {
    season: 18, round: 1, kind: 'hero',
    heroes: ['赵云', '马超', '黄忠', '诸葛亮'],
    skills: ['破阵驰围', '运筹帷幄', '铁骑横冲', '横扫千军', '舍生取义', '指点乾坤', '水淹七军', '出其不意'],
    options: [['刘备', '关羽', '张飞'], ['曹操', '典韦', '许褚'], ['孙权', '周瑜', '陆逊']],
  };
  const resume = data => input.fill('演武选牌 ' + JSON.stringify(data));
  await resume({ ...old, round: 7 });
  await expect(page.getByText('请粘贴完整的演武选牌消息。')).toBeVisible();
  await resume(old);
  await click('修改候选');
  await click('支援武将 0/1');
  await expect(button('赵云')).toHaveCount(0);
  await expect(button('刘备')).toHaveCount(0);
  await input.fill('zhaoyun');
  await expect(button('赵云')).toHaveCount(0);
  await input.fill('Lb');
  await expect(button('刘备')).toHaveCount(0);
  await expect(button('孙坚')).toHaveCount(0);
  await click('吕布');
  await click('返回选牌');
  await click('支援战法 0/2');
  await expect(button('携民渡江')).toHaveCount(0);
  await expect(button('曲辞谄媚')).toHaveCount(0);
  await input.fill('chengfeng');
  await expect(button('筹策夺锋')).toHaveCount(0);
  await click('久砺成锋');
  await click('筹策夺锋');
  await click('返回选牌');
  await click('预排阵容 · 自动配队');
  await click('第2队');
  await input.fill('ZY');
  await expect(page.locator('#pool button')).toHaveText(['赵云']);
  await click('赵云');
  await input.fill('zhaoyun');
  await expect(button('赵云')).toHaveCount(0);
  await input.fill('lb');
  await expect(page.locator('#pool button')).toHaveText(['吕布']);
  await click('吕布');
  await click('返回选牌');
  await click('支援武将 吕布');
  await click('吕布 ×');
  await click('返回选牌');
  await click('预排阵容 · 已固定 1 将');
  await expect(button('赵云 ×')).toBeVisible();
  await click('自动配队');
  await click('支援武将 0/1');
  await click('吕布');
  await click('返回选牌');
  await click('预排阵容 · 自动配队');
  await click('赵云');
  await click('吕布');
  await click('返回选牌');
  expect(messages).toHaveLength(0);
  await click('提交三组，获取推荐');
  await expect.poll(() => messages.length).toBe(1);
  const payload = index => JSON.parse(messages[index].slice('演武选牌 '.length));
  const support = { hero: '吕布', skills: ['久砺成锋', '筹策夺锋'] };
  const locks = [['赵云', '吕布'], [], []];
  expect(payload(0)).toEqual({ ...old, support, locks });
  await page.setContent(widget);
  await input.fill(messages[0]);
  await click('选第2组');
  await expect(button('久砺成锋')).toHaveCount(0);
  await expect(button('筹策夺锋')).toHaveCount(0);
  await input.fill('JLCF');
  await expect(button('久砺成锋')).toHaveCount(0);
  await input.fill('');
  for (const name of ['保境安民', '随机应变', '乐不思蜀', '暗渡阴平', '未雨绸缪', '诱敌深入', '恩威并行', '风助火势', '瞋目横矛']) {
    await click(name);
  }
  await click('提交三组，获取推荐');
  await expect.poll(() => messages.length).toBe(2);
  expect(payload(1)).toMatchObject({ round: 2, kind: 'skill', heroes: old.heroes.concat(old.options[1]), skills: old.skills, support, locks });
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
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
