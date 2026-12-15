const { test, expect } = require('@playwright/test');
const { execFileSync, spawnSync } = require('node:child_process');
const { resolve } = require('node:path');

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

function checkTable(text, teams) {
  expect(text).not.toMatch(/三组分数|越高越好|模型版本|计算用时|战法原文|warnings|unknown|scoreMs|lookupMs|recommendedIndex|-?\d+\.\d{4}/i);
  const rows = text.split('\n').map(line => line.trim()).filter(line => line.startsWith('|'));
  expect(rows).toHaveLength(5);
  expect(rows[1]).toMatch(/^\|[ |:-]+\|$/);
  teams.forEach(({ heroes, skills }, team) => {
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

function checkEvidence(text, result) {
  const { teams, scores, preference } = result;
  const neural = text.indexOf('**算法**');
  const choices = text.indexOf('**玩家选择**');
  expect(neural).toBeGreaterThan(text.lastIndexOf('|'));
  expect(text).not.toMatch(/[-−]\d|神经网络|历史预估|\d+胜|\d+平|\d+负|simulationMs/);
  expect(result).not.toHaveProperty('simulation');
  expect(result).not.toHaveProperty('simulationMs');
  expect(result).not.toHaveProperty('timing.simulationMs');
  teams.forEach(({ strength }, i) => {
    const rating = strength == null ? '—' : Math.round(strength * 100) + '分';
    expect(text.slice(neural).split('\n')[0]).toContain('第' + (i + 1) + '队 ' + rating);
  });
  if (scores) {
    expect(choices).toBeGreaterThan(neural);
    const best = scores.indexOf(Math.max(...scores)) + 1;
    expect(text.slice(neural, choices)).toContain('第' + best + '组最优');
    const { percentages, eventCount, source } = preference;
    expect(['mcp', 'snapshot']).toContain(source);
    if (source === 'snapshot') expect(eventCount).toBe(require('../build/mcp/preference.json').eventCount);
    if (percentages === null) {
      expect(eventCount).toBe(0);
      expect(text).toContain('暂无可用数据');
      expect(text).not.toContain('%');
    } else {
      expect(eventCount).toBeGreaterThan(0);
      expect(percentages).toHaveLength(3);
      expect(percentages.every(value => Number.isInteger(value) && value >= 0)).toBe(true);
      expect(percentages.reduce((sum, value) => sum + value, 0)).toBe(100);
      expect(text.slice(choices).match(/第\d组 \d+%/g)).toEqual(
        percentages.map((value, i) => '第' + (i + 1) + '组 ' + value + '%'));
    }
  } else {
    expect(choices).toBe(-1);
  }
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

test('the reply pairs each hero with their tactics and continues from the actual pick below the table', async ({ page }) => {
  const result = JSON.parse(run(opening, '--round'));
  const reply = run(opening, '--round', '--chat');
  const widget = reply.match(/<style>[\s\S]*<\/script>/)[0];
  const text = reply.split('【内部')[0];
  expect(text).toMatch(/^\*\*推荐第/);
  expect(text).toMatch(new RegExp('推荐第\\s*' + (result.recommendedIndex + 1) + '\\s*组'));
  for (const hero of opening.options[result.recommendedIndex]) expect(text).toContain(hero);
  checkTable(reply.slice(0, reply.indexOf(widget)), result.teams);
  expect(result.preference).toBeDefined();
  checkEvidence(text, result);

  const messages = [];
  await page.exposeFunction('sendPrompt', message => { messages.push(message); });
  await page.setContent(widget);
  const button = name => page.getByRole('button', { name, exact: true });
  const request = { teams: completeTeams(result.teams) };
  expect(request.teams).toHaveLength(2);
  await button('模拟').click();
  await expect.poll(() => messages.slice()).toEqual(['演武模拟请求 ' + JSON.stringify(request)]);
  checkSimulation(request);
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
  expect(messages[0]).toMatch(/^演武选牌 /);
  expect(JSON.parse(messages[0].slice('演武选牌 '.length))).toEqual({
    ...opening, season: 17, kind: 'skill', round: 2, heroes: opening.heroes.concat(opening.options[actual]), options,
    previous: {
      session: expect.stringMatching(/^[a-f0-9-]{36}$/), at: expect.any(Number),
      model: result.version, scores: expect.any(String), preference: result.preference.percentages ? expect.any(String) : null,
      round: 1, season: 16, choice: actual, options: opening.options, support: opening.support,
    },
  });
});

test('the last choice submits the actual roster once and the final table has no more controls', async ({ page, request }) => {
  const db = await (await request.get('/game-data/database.json')).json();
  const signature = new Set(Object.values(db.heroes).map(hero => hero.skill));
  const normal = Object.keys(db.skills).filter(name =>
    db.skills[name].color === 'orange' && !db.skills[name].shadow && !signature.has(name));
  const heroes = Object.keys(db.heroes).slice(0, 14);
  const skills = normal.slice(0, 23);
  const options = [normal.slice(23, 26), normal.slice(26, 29), normal.slice(29, 32)];
  const support = { hero: '', skills: [] };
  const locks = [[], [], []];
  const last = run({ season: 18, round: 10, kind: 'skill', heroes, skills, options, support, locks }, '--round', '--chat');
  const messages = [];
  await page.exposeFunction('sendPrompt', message => { messages.push(message); });
  await page.setContent(last.match(/<style>[\s\S]*<\/script>/)[0]);
  await page.getByRole('button', { name: '选第3组', exact: true }).click();
  await expect(page.getByText('十轮选牌完成')).toBeVisible();
  await expect.poll(() => messages.length).toBe(1);
  expect(messages[0]).toMatch(/^演武结束 /);
  const pool = JSON.parse(messages[0].slice('演武结束 '.length));
  expect(pool).toMatchObject({ heroes, skills: skills.concat(options[2]), support, locks });
  const reply = run(pool, '--lineup', '--chat');
  const result = JSON.parse(run(pool, '--lineup'));
  const text = reply.split('【内部')[0];
  checkTable(reply, result.teams);
  checkEvidence(text, result);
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
  checkTable(text, result.teams);
  checkEvidence(text, result);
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
