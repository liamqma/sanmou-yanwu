const { test, expect } = require('@playwright/test');
const { execFileSync, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { resolve } = require('node:path');
const sharp = require('sharp');
const manifest = require('../public/game-assets/manifest.json');
const { database } = require('../tests/helpers');

const scorer = resolve(__dirname, '../build/mcp/score.mjs');
const run = (input, ...args) => execFileSync(process.execPath, [scorer, ...args], {
  input: JSON.stringify(input), encoding: 'utf8',
});
const opening = {
  season: 18, round: 1, kind: 'hero',
  heroes: ['赵云', '马超', '黄忠', '诸葛亮'],
  skills: ['破阵驰围', '运筹帷幄', '铁骑横冲', '横扫千军', '舍生取义', '指点乾坤', '水淹七军', '出其不意'],
  options: [['刘备', '关羽', '张飞'], ['曹操', '典韦', '许褚'], ['孙权', '周瑜', '陆逊']],
  support: { hero: '吕布', skills: ['久砺成锋', '筹策夺锋'] },
  locks: [[], ['赵云', '吕布'], []],
};

function checkReply(text, result) {
  expect(text).not.toMatch(/三组分数|越高越好|模型版本|计算用时|战法原文|warnings|unknown|scoreMs|lookupMs|recommendedIndex|-?\d+\.\d{4}/i);
  expect(text).not.toMatch(/[-−]\d|神经网络|历史预估|\d+胜|\d+平|\d+负|simulationMs/);
  expect(result).not.toHaveProperty('simulation');
  expect(result).not.toHaveProperty('simulationMs');
  expect(result).not.toHaveProperty('timing.simulationMs');
}

const rating = strength => strength == null ? '—' : Math.round(strength * 100) + '分';

function checkTable(text, result) {
  checkReply(text, result);
  const neural = text.indexOf('**算法**');
  expect(neural).toBeGreaterThan(text.lastIndexOf('|'));
  expect(text).not.toContain('玩家选择');
  const rows = text.split('\n').map(line => line.trim()).filter(line => line.startsWith('|'));
  expect(rows).toHaveLength(5);
  expect(rows[1]).toMatch(/^\|[ |:-]+\|$/);
  result.teams.forEach(({ heroes, skills, strength }, team) => {
    expect(text.slice(neural).split('\n')[0]).toContain('第' + (team + 1) + '队 ' + rating(strength));
    const cells = rows[team + 2].split('|').slice(1, -1).map(cell => cell.trim());
    expect(cells).toHaveLength(4);
    heroes.forEach((hero, slot) => {
      const cell = cells[slot + 1];
      if (!hero) return expect(cell).toBe('—');
      expect(cell).toContain(hero);
      for (const tactic of skills.slice(slot * 2, slot * 2 + 2).filter(Boolean)) {
        expect(cell).toContain(tactic);
      }
    });
  });
}

function checkPreference({ percentages, eventCount, source }) {
  expect(['mcp', 'snapshot']).toContain(source);
  if (source === 'snapshot') expect(eventCount).toBe(require('../build/mcp/preference.json').eventCount);
  if (percentages === null) {
    expect(eventCount).toBe(0);
  } else {
    expect(eventCount).toBeGreaterThan(0);
    expect(percentages).toHaveLength(3);
    expect(percentages.every(value => Number.isInteger(value) && value >= 0)).toBe(true);
    expect(percentages.reduce((sum, value) => sum + value, 0)).toBe(100);
  }
}

async function checkTeams(article, teams, input, option) {
  const { support, locks, kind } = input;
  const planned = [support.hero, ...support.skills].filter(Boolean);
  const allowedHeroes = input.heroes.concat(support.hero, kind === 'hero' ? option : []).filter(Boolean);
  const allowedSkills = input.skills.concat(support.skills, kind === 'skill' ? option : []);
  const usedHeroes = teams.flatMap(team => team.heroes).filter(Boolean);
  const usedSkills = teams.flatMap(team => team.skills).filter(Boolean);
  expect(new Set(usedHeroes).size).toBe(Math.min(9, allowedHeroes.length));
  expect(usedHeroes).toHaveLength(new Set(usedHeroes).size);
  expect(usedSkills).toHaveLength(new Set(usedSkills).size);
  expect(allowedHeroes).toEqual(expect.arrayContaining(usedHeroes));
  expect(allowedSkills).toEqual(expect.arrayContaining(usedSkills));
  const sections = article.locator('section');
  expect(teams).toHaveLength(3);
  await expect(sections).toHaveCount(3);
  for (const [index, { heroes, skills, strength }] of teams.entries()) {
    expect(heroes).toHaveLength(3);
    expect(skills).toHaveLength(6);
    expect(heroes.slice(0, locks[index].length)).toEqual(locks[index]);
    const section = sections.nth(index);
    await expect(section).toContainText('第' + (index + 1) + '队');
    await expect(section).toContainText(rating(strength));
    const cells = section.locator('div');
    await expect(cells).toHaveCount(3);
    for (const [slot, hero] of heroes.entries()) {
      const cell = cells.nth(slot);
      const equipped = skills.slice(slot * 2, slot * 2 + 2).filter(Boolean);
      if (!hero) {
        expect(equipped).toEqual([]);
        await expect(cell).toContainText('—');
        continue;
      }
      expect(equipped).not.toContain(database.heroes[hero].skill);
      const names = [hero, ...equipped];
      const text = await cell.innerText();
      for (const name of names) expect(text).toContain(name + (planned.includes(name) ? '〔援〕' : ''));
      expect(await cell.locator('mark').allInnerTexts()).toEqual(names.filter(name => option.includes(name)));
    }
  }
}

function compactPick(message, next, previous, result, choice) {
  const prefix = next.round === 11 ? '演武结束 ' : '演武选牌 ';
  expect(message.startsWith(prefix)).toBe(true);
  expect(message.length).toBeLessThanOrEqual(500);
  const payload = JSON.parse(message.slice(prefix.length));
  const { season, round, heroes, skills, support, locks, options = [] } = next;
  const list = names => names.join(' ');
  expect(payload).toEqual({
    season, round,
    draft: [list(heroes), list(skills), support.hero, list(support.skills), ...locks.map(list), ...options.map(list)].join('/'),
    previous: expect.any(String),
  });
  const preference = result.preference.percentages ? require('../build/mcp/preference.json').preference_model.version : null;
  const tag = createHash('sha256').update(JSON.stringify([result.version, preference])).digest('hex').slice(0, 12);
  const parts = payload.previous.split('/');
  expect(parts).toEqual([
    expect.stringMatching(/^[a-f0-9-]{36}$/), expect.stringMatching(/^[\w-]{32}$/), tag,
    expect.stringMatching(/^\d{13}$/), String(previous.season), String(choice),
    previous.support.hero, list(previous.support.skills), ...previous.options.map(list),
  ]);
  const bytes = Buffer.from(parts[1], 'base64url');
  expect([0, 8, 16].map(offset => bytes.readDoubleLE(offset))).toEqual(result.scores);
  return payload;
}

async function showRound(page, input, submitted = input) {
  const result = JSON.parse(run(input, '--round'));
  const reply = run(submitted, '--round', '--chat');
  const widget = reply.match(/<style>[\s\S]*<\/script>/)[0];
  const [text, internal] = reply.slice(0, reply.indexOf(widget)).split('【内部');
  const { scores, recommendedIndex, lineups, preference } = result;
  expect(scores).toHaveLength(3);
  expect(recommendedIndex).toBe(scores.indexOf(Math.max(...scores)));
  expect(lineups).toHaveLength(3);
  expect(result.teams).toEqual(lineups[recommendedIndex]);
  expect(text.trim()).toBe('');
  const heading = '推荐第 ' + (recommendedIndex + 1) + ' 组 · ' + input.options[recommendedIndex].join('、');
  expect(internal).toContain('**' + heading + '**');
  expect(reply.trimEnd().endsWith(widget)).toBe(true);
  checkPreference(preference);

  await page.setViewportSize({ width: 360, height: 750 });
  const articles = page.locator('#rows > article');
  await page.setContent('<meta http-equiv="Content-Security-Policy" content="img-src \'none\'">' + widget);
  await expect(articles).toHaveCount(3);
  await expect(articles.locator('img:visible')).toHaveCount(0);
  for (const [i, option] of input.options.entries()) {
    const article = articles.nth(i);
    const content = await article.innerText();
    for (const name of option) expect(content).toContain(name);
    await expect(article.getByRole('button', { name: '选第' + (i + 1) + '组' })).toBeEnabled();
  }

  await page.goto('/');
  await page.setContent(widget);
  await expect(page.locator('#title')).toBeVisible();
  await expect(page.locator('#title')).toContainText(heading);
  const visible = await page.locator('#yw').innerText();
  checkReply(visible, result);
  expect(visible).not.toMatch(/选牌比较|最优|预排三队|【内部/);
  await expect(articles).toHaveCount(3);
  await expect(page.locator('#rows > article.best')).toHaveCount(1);
  await expect(articles.nth(recommendedIndex)).toHaveClass(/\bbest\b/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const assets = input.kind === 'hero' ? manifest.heroes : manifest.tactics;
  for (const [i, option] of input.options.entries()) {
    const article = articles.nth(i);
    const content = await article.innerText();
    expect(content).toContain('第' + (i + 1) + '组');
    expect(content.includes('推荐')).toBe(i === recommendedIndex);
    const share = preference.percentages ? preference.percentages[i] + '%' : '暂无可用数据';
    expect(content).toMatch(new RegExp('玩家选择\\s*' + share));
    if (!preference.percentages) expect(content).not.toContain('%');
    for (const name of option) {
      expect(content).toContain(name);
      const image = article.getByAltText(name, { exact: true });
      await expect(image).toBeVisible();
      const thumbnail = await sharp(resolve(__dirname, '../public' + assets[name].path))
        .resize(40, 62).webp({ quality: 20 }).toBuffer();
      await expect(image).toHaveAttribute('src', 'data:image/webp;base64,' + thumbnail.toString('base64'));
      expect(await image.evaluate(img => [img.naturalWidth, img.naturalHeight])).toEqual([40, 62]);
    }
    await checkTeams(article, lineups[i], input, option);
  }
  return result;
}

const completeTeams = teams => teams.flatMap(({ heroes, skills }, i) =>
  heroes.filter(Boolean).length === 3 ? [{ team: i + 1, heroes, skills }] : []);

function checkSimulation(request) {
  const [confirmation, data] = run(request, '--prepare', '--chat').split('【确认用数据，不展示】\n');
  expect(confirmation).toContain('确认');
  expect(confirmation).not.toMatch(/\d+胜|\d+平|\d+负/);
  const prepared = JSON.parse(data);
  expect(prepared.teams).toMatchObject(request.teams);
  for (const { team, heroes, skills, formation } of prepared.teams) {
    const line = confirmation.split('\n').find(row => row.startsWith('第' + team + '队'));
    expect(line).toContain(formation);
    for (const [i, name] of heroes.entries()) {
      const tactics = skills.slice(i * 2, i * 2 + 2).map(value => value || '空位');
      expect(line).toContain(name + '（' + tactics.join('、') + '）');
    }
  }
  const confirmed = { ...prepared, confirmed: true };
  const simulation = JSON.parse(run(confirmed, '--simulate'));
  const text = run(confirmed, '--simulate', '--chat');
  expect(simulation.rows.map(row => row.team)).toEqual(request.teams.map(row => row.team));
  expect(simulation.opponents).toHaveLength(3);
  for (const opponent of simulation.opponents) {
    expect(confirmation).toContain(opponent);
    expect(text).toContain(opponent);
  }
  expect(text.match(/第\d队 \d+胜\d+平\d+负/g)).toEqual(
    simulation.rows.map(({ team, formation, wins, draws, losses, battles, emptySlots }, i) => {
      expect(formation).toBe(prepared.teams[i].formation);
      expect(text).toContain(formation);
      expect(battles).toBe(60);
      expect(wins + draws + losses).toBe(battles);
      expect(emptySlots).toBe(6 - request.teams[i].skills.filter(Boolean).length);
      return '第' + team + '队 ' + wins + '胜' + draws + '平' + losses + '负';
    }));
}

test('simulation requires explicit confirmation and a valid formation for every team', () => {
  const teams = completeTeams([{
    heroes: opening.heroes.slice(0, 3), skills: opening.skills.slice(0, 6),
  }]);
  const confirmed = { confirmed: true, teams: [{ ...teams[0], formation: '锥形阵' }] };
  for (const invalid of [
    { teams: confirmed.teams },
    { ...confirmed, confirmed: false },
    { confirmed: true, teams },
    { confirmed: true, teams: [{ ...teams[0], formation: '不存在的阵' }] },
  ]) {
    const outcome = spawnSync(process.execPath, [scorer, '--simulate'], {
      input: JSON.stringify(invalid), encoding: 'utf8',
    });
    expect(outcome.status).toBe(1);
    expect(outcome.stdout).toBe('');
  }
  checkSimulation({ teams: confirmed.teams });
});

test('three hero options continue from the actual pick and the next message resumes with support and locks', async ({ page, request }) => {
  const messages = [];
  await page.exposeFunction('sendPrompt', message => { messages.push(message); });
  const result = await showRound(page, opening);
  const button = name => page.getByRole('button', { name, exact: true });
  const simulation = { teams: completeTeams(result.teams) };
  expect(simulation.teams).toHaveLength(2);
  await button('模拟').click();
  await expect.poll(() => messages.slice()).toEqual(['演武模拟请求 ' + JSON.stringify(simulation)]);
  expect(messages[0].length).toBeLessThanOrEqual(500);
  checkSimulation(simulation);
  messages.length = 0;
  const actual = (result.recommendedIndex + 1) % 3;
  const season = page.getByRole('combobox', { name: '当前赛季' });
  await expect(season).toBeEnabled();
  await expect(season).toHaveValue('18');
  await season.selectOption('16');
  await expect(page.getByText(/已选的后续赛季卡仍保留/)).toContainText('久砺成锋');
  await button('选第' + (actual + 1) + '组').click();
  await expect(season).toHaveValue('16');
  await expect(button('保境安民')).toHaveCount(0);
  await expect(button('乐不思蜀')).toBeVisible();
  const search = page.getByRole('textbox');
  await search.fill('poZhenChiWei');
  await expect(button('破阵驰围')).toHaveCount(0);
  await search.fill('bJaM');
  await expect(button('保境安民')).toHaveCount(0);
  await expect(button('乐不思蜀')).toHaveCount(0);
  await button('下一赛季').click();
  await expect(search).toHaveValue('bJaM');
  await expect(button('保境安民')).toBeVisible();
  const submit = button('提交三组，获取推荐');
  await expect(submit).toBeDisabled();
  const options = [['保境安民', '随机应变', '乐不思蜀'], ['暗渡阴平', '未雨绸缪', '诱敌深入'], ['恩威并行', '风助火势', '瞋目横矛']];
  for (const skill of options.flat()) await button(skill).click();
  expect(messages).toHaveLength(0);
  await submit.click();
  await expect.poll(() => messages.length).toBe(1);
  const next = {
    ...opening, season: 17, kind: 'skill', round: 2, heroes: opening.heroes.concat(opening.options[actual]), options,
  };
  const compact = compactPick(messages[0], next, { ...opening, season: 16 }, result, actual);
  await showRound(page, next, compact);

  const prompt = await (await request.get('/mcp/workbuddy.txt')).text();
  await page.setContent(prompt.match(/<style>[\s\S]*<\/script>/)[0]);
  await search.fill(messages[0]);
  await expect(season).toHaveValue('17');
  await expect(page.locator('#title')).toContainText('第 2 轮');
  await expect(page.locator('#rows .chip')).toHaveText(options.flat());
  await button('修改候选').click();
  await expect(button('支援武将 吕布')).toBeVisible();
  await expect(button('支援战法 久砺成锋、筹策夺锋')).toBeVisible();
  await expect(button('预排阵容 · 已固定 2 将')).toBeVisible();
  await button('诱敌深入 ×').click();
  await button('掠阵破军').click();
  await submit.click();
  await expect.poll(() => messages.length).toBe(2);
  expect(messages[1].length).toBeLessThanOrEqual(500);
  expect(messages[1]).toMatch(/^演武选牌 /);
  expect(JSON.parse(messages[1].slice('演武选牌 '.length))).toEqual({
    ...next, session: compact.previous.split('/')[0],
    options: [options[0], ['暗渡阴平', '未雨绸缪', '掠阵破军'], options[2]],
  });
});

test('three tactic options show their own teams and the last choice submits the actual roster once', async ({ page, request }) => {
  const db = await (await request.get('/game-data/database.json')).json();
  const signature = new Set(Object.values(db.heroes).map(hero => hero.skill));
  const normal = Object.keys(db.skills).filter(name =>
    db.skills[name].color === 'orange' && !db.skills[name].shadow && !signature.has(name));
  const heroes = Object.keys(db.heroes).slice(0, 14);
  const skills = normal.slice(0, 23);
  const options = [normal.slice(23, 26), normal.slice(26, 29), normal.slice(29, 32)];
  const support = { hero: '', skills: [] };
  const locks = [[], [], []];
  const messages = [];
  await page.exposeFunction('sendPrompt', message => { messages.push(message); });
  const last = { season: 18, round: 10, kind: 'skill', heroes, skills, options, support, locks };
  const scored = await showRound(page, last);
  await page.getByRole('button', { name: '选第3组', exact: true }).click();
  await expect(page.getByText('十轮选牌完成')).toBeVisible();
  await expect.poll(() => messages.length).toBe(1);
  const pool = compactPick(messages[0], {
    season: last.season, round: 11, heroes, skills: skills.concat(options[2]), support, locks,
  }, last, scored, 2);
  const reply = run(pool, '--lineup', '--chat');
  const result = JSON.parse(run(pool, '--lineup'));
  const text = reply.split('【内部')[0];
  checkTable(text, result);
  const teams = completeTeams(result.teams);
  expect(teams).toHaveLength(3);
  checkSimulation({ teams });
  expect(reply).not.toMatch(/<script|show_widget|sendPrompt|选第\s*\d+\s*组/);
});

test('no battle record is shown when all three teams are short of heroes', () => {
  const pool = { heroes: opening.heroes, skills: [], locks: [['赵云', '马超'], ['黄忠'], ['诸葛亮']] };
  const result = JSON.parse(run(pool, '--lineup'));
  const text = run(pool, '--lineup', '--chat').split('【内部')[0];
  expect(completeTeams(result.teams)).toEqual([]);
  expect(text).not.toContain('模拟');
  checkTable(text, result);
});

test('a carried restriction and the innate active tactics on its team reach the private review only', () => {
  const heroes = ['关羽', '张飞', '吕布'];
  const pool = { heroes, skills: ['空城计'], locks: [heroes, [], []] };
  const [visible, review] = run(pool, '--lineup', '--chat').split('【内部核对，不展示】');
  expect(visible).toContain('空城计');
  expect(visible).not.toMatch(/敌我全体|发动率降低|搭配提醒|威震华夏/);
  const first = review.split('第2队')[0];
  expect(first).toContain('关羽自带威震华夏(主动');
  expect(first).toContain('张飞自带万人之敌(主动');
  expect(first).toContain('吕布自带骁勇无前(主动');
  expect(first).toContain('空城计(指挥)');
  expect(review).toContain('敌我全体主动战法发动率降低');
});
