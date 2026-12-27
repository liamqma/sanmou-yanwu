const { test, expect } = require('@playwright/test');
const { seedGame, makeGameState } = require('./helpers');
const commonTeams = require('../public/game-data/common_teams.json');

const HEROES = ['刘备', '关羽', '张飞', '诸葛亮', '赵云', '马超', '曹操', '司马懿', '夏侯惇', '孙权', '周瑜', '陆逊', '吕布', '张辽', '貂蝉'];
const SKILLS = [
  '乐不思蜀', '暗渡阴平', '恩威并行', '未雨绸缪', '诱敌深入', '风助火势', '瞋目横矛', '掠阵破军',
  '及锋而试', '调和阴阳', '蹈锋饮血', '践墨随敌', '机变无穷', '潜龙在渊', '御敌临前', '虎步连环',
  '神略制变', '惩前毖后', '万军辟易', '谋而后动', '黄天惑心', '断戈夺锋', '空城计', '步步为营',
  '智破千军', '挫锐折锋', '运智铺谋', '十面埋伏',
];
const SIMULATION = { timeout: 90000 };
const heroNames = (team) => team.builds[0].heroes.map((hero) => hero.name);
const placedHeroes = (region) =>
  region.locator('[data-testid^="team-slot-card-hero-"]').evaluateAll((nodes) =>
    nodes.map((node) => node.dataset.testid.replace('team-slot-card-hero-', ''))
  );

async function drag(page, source, target) {
  await source.scrollIntoViewIfNeeded();
  await target.scrollIntoViewIfNeeded();
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 + 10, { steps: 5 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 });
  await page.mouse.up();
  await page.waitForFunction(() => !document.querySelector('[data-dnd-dragging]'));
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

test.describe('simulated battles', () => {
  test('a team from 队伍编排 is simulated against a common team', async ({ page }) => {
    await seedGame(page, makeGameState({ roundNumber: 10, heroes: HEROES, skills: SKILLS }), {
      set1: [],
      set2: [],
      set3: [],
    });
    const builder = page.getByRole('region', { name: '队伍编排' });
    const firstTeam = builder.getByTestId('team-builder-team-1');
    await expect(firstTeam.locator('[data-testid^="team-slot-card-hero-"]')).toHaveCount(3);
    await expect(firstTeam.locator('[data-testid^="team-slot-skill-"]')).toHaveCount(6);
    const team = await placedHeroes(firstTeam);
    const simulateTeam = firstTeam.getByRole('button', { name: '模拟队伍一' });
    await expect(simulateTeam).toBeVisible();

    const carried = firstTeam.getByRole('button', { name: new RegExp(`^队伍一${team[0]}战法1：`) });
    const skill = (await carried.getAttribute('aria-label')).split('：')[1];
    await carried.click();
    await page.getByRole('dialog').getByRole('button', { name: '移回当前阵容' }).click();
    await expect(firstTeam.getByRole('button', { name: `队伍一${team[0]}战法1：空` })).toBeVisible();
    await expect(firstTeam.locator('[data-testid^="team-slot-card-hero-"]')).toHaveCount(3);
    await expect(simulateTeam).toHaveCount(0);
    await firstTeam.getByRole('button', { name: `队伍一${team[0]}战法1：空` }).click();
    await page.getByRole('dialog').getByRole('button', { name: `选择${skill}` }).click();
    await expect(firstTeam.getByRole('button', { name: `队伍一${team[0]}战法1：${skill}` })).toBeVisible();
    await expect(simulateTeam).toBeVisible();

    await simulateTeam.click();
    await expect(page).toHaveURL(/\/simulate$/);
    await expect(page.getByRole('heading', { level: 1, name: '模拟对战' })).toBeVisible();
    const mine = page.getByRole('region', { name: '我方', exact: true });
    await expect(mine.locator('[data-testid^="team-slot-card-hero-"]')).toHaveCount(3);
    expect(await placedHeroes(mine)).toEqual(team);
    await expect(mine.getByRole('combobox', { name: '我方阵型' })).toHaveText('箕形阵');
    await expect(page.getByRole('button', { name: '开始模拟' })).toBeDisabled();

    await page.getByRole('button', { name: '从常见队伍里选 ›' }).click();
    const picker = page.getByRole('dialog', { name: '从常见队伍里选' });
    await expect(picker.getByRole('button')).toHaveCount(commonTeams.teams.length + 1);
    const opponent = heroNames(commonTeams.teams[0]);
    const row = picker.getByRole('button', { name: opponent.join(' · ') });
    await expect(row.getByTestId('common-team-hero')).toHaveCount(3);
    await expect(row.locator('img')).toHaveCount(3);
    await expect(row.getByTestId('common-team-skill')).toHaveText(
      commonTeams.teams[0].builds[0].heroes.flatMap((hero) => hero.skills)
    );
    await row.click();
    const theirs = page.getByRole('region', { name: '对手', exact: true });
    await expect(theirs.locator('[data-testid^="team-slot-card-hero-"]')).toHaveCount(3);
    expect(await placedHeroes(theirs)).toEqual(opponent);
    await expect(theirs.getByRole('combobox', { name: '对手阵型' })).toHaveText(commonTeams.teams[0].builds[0].formation);

    await mine.getByRole('button', { name: `我方第1位武将：${team[0]}` }).click();
    const points = page.getByRole('dialog', { name: team[0] });
    const free = points.getByTestId('simulator-free-points');
    await expect(free).toHaveText('0');
    await expect(points.getByLabel('推荐加点的属性')).toBeVisible();
    const red = Number(await points.getByTestId('simulator-value-红度').textContent());
    const total = 50 + 10 * red;
    await points.getByRole('button', { name: '洗点' }).click();
    await expect(free).toHaveText(String(total));
    await expect(points.getByTestId('simulator-value-武力')).not.toContainText('(+');
    await points.getByRole('button', { name: '增加武力' }).click();
    await points.getByRole('button', { name: '增加武力' }).click();
    await expect(free).toHaveText(String(total - 2));
    await expect(points.getByTestId('simulator-value-武力')).toContainText('(+2)');
    await expect(points.getByRole('button', { name: '减少智力' })).toBeDisabled();
    await points.getByRole('button', { name: '推荐加点' }).click();
    await expect(free).toHaveText('0');
    await expect(points.getByRole('button', { name: '增加武力' })).toBeDisabled();
    await expect(points.getByTestId(/^simulator-stat-/).filter({ hasText: `(+${total})` })).toHaveCount(1);
    await points.getByRole('button', { name: '完成' }).click();
    await expect(points).toBeHidden();

    const grid = mine.getByRole('img', { name: '我方站位' });
    const initial = (name) => [...name][0];
    await expect(mine.getByText('拖动头像可交换站位')).toBeVisible();
    await expect(grid.locator('[data-occupied="true"]')).toHaveCount(3);
    await expect(grid.locator('[data-position="5"]')).toHaveText(initial(team[0]));
    await expect(grid.locator('[data-position="6"]')).toHaveText(initial(team[1]));
    await drag(
      page,
      mine.getByRole('button', { name: `我方第1位武将：${team[0]}` }),
      mine.getByRole('button', { name: `我方第2位武将：${team[1]}` })
    );
    await expect(mine.getByRole('button', { name: `我方第1位武将：${team[1]}` })).toBeVisible();
    expect(await placedHeroes(mine)).toEqual([team[1], team[0], team[2]]);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(grid.locator('[data-position="5"]')).toHaveText(initial(team[1]));
    await expect(grid.locator('[data-position="6"]')).toHaveText(initial(team[0]));
    await expect(grid.locator('[data-position="10"]')).toHaveText(initial(team[2]));
    await mine.getByRole('button', { name: `我方第1位武将：${team[1]}` }).click();
    const moved = page.getByRole('dialog', { name: team[1] });
    await expect(moved).toBeVisible();
    await moved.getByRole('button', { name: '完成' }).click();
    await expect(moved).toBeHidden();

    await page.getByRole('button', { name: '开始模拟' }).click();
    const result = page.getByRole('region', { name: '模拟结果' });
    await expect(result.getByText('我方胜率', { exact: true })).toBeVisible(SIMULATION);
    await expect(result.getByRole('meter', { name: '我方胜率' })).toBeVisible();
    await expect(result.getByText(/^我方赢 \d+ 场$/)).toBeVisible();
    await expect(result.getByText(/^对手赢 \d+ 场$/)).toBeVisible();
    await expect(result.getByText(/^平均打 \d+\.\d 回合$/)).toBeVisible();
    await expect(result.getByText('含续战 · 攻守各 500 场')).toBeVisible();
    const terminal = async () => (await result.getByText(/^(?:我方赢|对手赢|平) \d+ 场$/).allTextContents())
      .reduce((sum, text) => sum + Number(text.match(/\d+/)[0]), 0);
    expect(await terminal()).toBe(1000);
    const opening = await result.getByText(/^首战 \d+ 胜/).textContent();
    expect(opening.match(/\d+/g).map(Number).reduce((a, b) => a + b)).toBe(1000);
    const interval = await result.getByText(/胜率的 95% 抽样区间/).textContent();
    const [low, high] = interval.match(/\d+(?:\.\d+)?(?=%)/g).slice(1).map(Number);
    const rate = Number(await result.getByRole('meter').getAttribute('aria-valuenow'));
    expect(low).toBeLessThanOrEqual(rate);
    expect(high).toBeGreaterThanOrEqual(rate);
    await expect(result.getByRole('button', { name: '含续战' })).toHaveAttribute('aria-pressed', 'true');
    const summaries = result.getByTestId('simulator-team-row');
    await expect(summaries).toHaveCount(2);
    const stats = async () => {
      const totals = [];
      for (let side = 0; side < 2; side++) {
        const numbers = summaries.nth(side).locator('td');
        const row = [];
        for (let metric = 0; metric < 3; metric++) {
          const mean = Number((await numbers.nth(metric).locator('strong').innerText()).replaceAll(',', ''));
          const [min, max] = (await numbers.nth(metric).locator('span').innerText()).replaceAll(',', '').split('–').map(Number);
          expect(max).toBeGreaterThanOrEqual(min);
          const heroes = await result.getByTestId('simulator-hero-row').locator(`td:nth-child(${metric + 2})`).allTextContents();
          const sum = heroes.slice(side * 3, side * 3 + 3).reduce((n, text) => n + Number(text.replaceAll(',', '')), 0);
          expect(Math.abs(sum - mean)).toBeLessThanOrEqual(2);
          row.push(mean);
        }
        totals.push(row);
      }
      return totals;
    };
    const final = await stats();
    await result.getByText('查看双方增伤和减伤').click();
    const bonuses = result.getByRole('table', { name: '行动开始时的平均增伤和减伤' });
    await expect(bonuses.getByRole('rowheader')).toHaveText(['我方增伤', '我方减伤', '对手增伤', '对手减伤']);
    await expect(bonuses.getByRole('columnheader')).toHaveText(['状态均值', '通用', '兵刃', '谋略']);
    const bonusValues = () => bonuses.getByRole('cell').allTextContents();
    const finalBonuses = await bonusValues();
    expect(finalBonuses).toHaveLength(12);
    for (const value of finalBonuses) expect(value).toMatch(/^-?\d+(\.\d+)?%$/);
    await result.getByRole('button', { name: '只看首战' }).click();
    expect(await bonusValues()).not.toEqual(finalBonuses);
    const first = await stats();
    for (let side = 0; side < 2; side++) {
      expect(final[side][0]).toBeGreaterThanOrEqual(first[side][0]);
      expect(final[side][1]).toBeGreaterThanOrEqual(first[side][1]);
      expect(final[side][2]).toBeLessThanOrEqual(first[side][2]);
    }
    expect(final).not.toEqual(first);
    await result.getByRole('button', { name: '含续战' }).click();
    expect(await stats()).toEqual(final);
    expect(await bonusValues()).toEqual(finalBonuses);
    await expect(result.getByTestId('simulator-hero-row')).toHaveCount(6);
    for (const name of [...team, ...opponent]) {
      await expect(result.getByRole('cell', { name, exact: true })).toHaveCount(1);
    }

    await result.getByRole('button', { name: '看一场战报' }).click();
    const report = page.getByRole('dialog', { name: '战报' });
    await expect(report.getByText('首战示例 · 不含续战')).toBeVisible();
    const tabs = report.getByRole('tablist', { name: '战报内容' });
    await expect(tabs.getByRole('tab')).toHaveText(['战果', '统计', '详情']);
    await expect(tabs.getByRole('tab', { name: '战果' })).toHaveAttribute('aria-selected', 'true');
    await expect(report.getByTestId('report-hero')).toHaveCount(6, SIMULATION);
    const troops = report.getByTestId('report-troops');
    await expect(troops).toHaveCount(6);
    for (const figure of await troops.allTextContents()) expect(figure).toMatch(/^\d+\/10000$/);
    await expect(report.getByTestId('report-outcome')).toHaveText(/^(胜|败|平)$/);
    await expect(report.getByText(/^打了 \d 回合$/)).toBeVisible();
    const sides = report.getByTestId('report-side-troops');
    await expect(sides).toHaveCount(2);
    for (const figure of await sides.allTextContents()) expect(figure).toMatch(/^\d+\/30000$/);
    await expect(report.getByTestId('report-side').first()).toContainText(/损失 [\d,]+/);
    await expect(report.getByTestId('report-skill')).toHaveCount(18);

    await tabs.getByRole('tab', { name: '统计' }).click();
    await expect(report.getByTestId('report-stat-row')).toHaveCount(6);
    for (const header of ['总杀敌', '损失兵力', '总治疗', '战法杀敌', '普攻杀敌']) {
      await expect(report.getByRole('columnheader', { name: header })).toBeVisible();
    }

    await tabs.getByRole('tab', { name: '详情' }).click();
    const rail = report.getByRole('navigation', { name: '回合' });
    await expect(rail.getByRole('button', { name: '布阵' })).toHaveAttribute('aria-current', 'true');
    await rail.getByRole('button', { name: '一', exact: true }).click();
    await expect(rail.getByRole('button', { name: '一', exact: true })).toHaveAttribute('aria-current', 'true');
    await expect(report.getByRole('region', { name: '列队布阵' })).toContainText('强化效果');
    const firstRound = report.getByRole('region', { name: '第一回合' });
    const block = firstRound.getByTestId('report-block').filter({ has: page.getByTestId('report-turn-chip') }).first();
    const chip = block.getByTestId('report-turn-chip');
    await expect(chip).toHaveText(/行动回合$/);
    await expect(block.getByTestId('report-line').first()).toHaveText(/开始行动$/);
    await chip.click();
    await expect(chip).toHaveAttribute('aria-expanded', 'false');
    await expect(block.getByTestId('report-line')).toHaveCount(0);
    await chip.click();
    await expect(block.getByTestId('report-line').first()).toBeVisible();
    const order = await report.getByTestId('report-block').evaluateAll((blocks) =>
      blocks.map((block) =>
        [...block.querySelectorAll('[data-testid="report-line"]')].map((line) => ({
          text: line.textContent,
          indent: parseFloat(line.style.paddingLeft) || 0,
        }))
      )
    );
    const consequence = /损失了兵力|恢复了兵力/;
    for (const lines of order) {
      lines.forEach((line, index) => {
        if (index && /开始行动$/.test(lines[index - 1].text)) expect(line.text).not.toMatch(consequence);
        if (/执行来自【.+】的效果$/.test(line.text)) {
          const under = [];
          for (let next = index + 1; next < lines.length && lines[next].indent > line.indent; next += 1) under.push(lines[next].text);
          expect(under.some((text) => consequence.test(text))).toBe(true);
        }
      });
    }
    await report.getByRole('checkbox', { name: '全部折叠' }).check();
    await expect(report.locator('[data-testid="report-turn-chip"][aria-expanded="true"]')).toHaveCount(0);
    await expect(report.getByTestId('report-final')).toHaveText(
      /^(对手全部武将兵力为0，无法再战，我方胜利！|我方全部武将兵力为0，无法再战，对手胜利！|打满 \d 回合未分胜负，平局。)$/
    );

    await report.getByRole('button', { name: '再看一场' }).click();
    await expect(report.getByTestId('report-final')).toBeVisible(SIMULATION);
    await tabs.getByRole('tab', { name: '战果' }).click();
    await expect(report.getByTestId('report-troops')).toHaveCount(6);
    await report.getByRole('button', { name: '关闭' }).click();
    await expect(report).toBeHidden();

    await result.getByRole('button', { name: '改阵容再试' }).click();
    await expect(page.getByRole('region', { name: '对手', exact: true }).locator('[data-testid^="team-slot-card-hero-"]')).toHaveCount(3);
  });

  test('old builds keep their empty slot and saved levels follow the hero', async ({ page }) => {
    const from = commonTeams.teams[0].builds[0];
    const heroes = from.heroes.map(({ name, skills, red }) => ({ name, skills: [...skills], red }));
    heroes[0].skills[0] = null;
    const { name, skills, red } = heroes[0];
    await page.goto('/simulate');
    await page.evaluate((raw) => localStorage.setItem('simulator', JSON.stringify(raw)), {
      version: 2, mine: { formation: from.formation, heroes }, mode: 'one',
    });
    await page.reload();
    const mine = page.getByRole('region', { name: '我方', exact: true });
    const slot = (n, hero) => mine.getByRole('button', { name: `我方第${n}位武将：${hero}` });
    await slot(1, name).click();
    const dialog = page.getByRole('dialog', { name });
    await expect(dialog.getByTestId('simulator-value-红度')).toHaveText(String(red));
    await expect(dialog.getByTestId('simulator-value-品级')).toHaveText('0');
    const level = dialog.getByTestId(`simulator-value-${skills[1]}红度`);
    await expect(level).toHaveText('0');
    for (let n = 0; n < 5; n++) {
      await dialog.getByRole('button', { name: '增加品级' }).click();
      await dialog.getByRole('button', { name: `增加${skills[1]}红度` }).click();
    }
    await expect(level).toHaveText('5');
    await expect(dialog.getByRole('button', { name: '增加品级' })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: `增加${skills[1]}红度` })).toBeDisabled();
    await expect(dialog.getByTestId('simulator-free-points')).toHaveText('0');
    await dialog.getByRole('button', { name: '完成' }).click();
    await expect(dialog).toBeHidden();
    await drag(page, slot(1, name), slot(2, heroes[1].name));
    await expect(slot(2, name)).toBeVisible();
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('simulator')).mine.heroes[1]);
    await expect.poll(saved).toMatchObject({ name, red, grade: 5, skills, carriedRed: [0, 5] });
    await page.reload();
    await slot(2, name).click();
    await expect(dialog.getByTestId('simulator-value-品级')).toHaveText('5');
    await expect(level).toHaveText('5');
    await dialog.getByRole('button', { name: '完成' }).click();
    await mine.getByRole('button', { name: `我方${name}战法2：${skills[1]}` }).click();
    const picker = page.getByRole('dialog', { name: `${name}：选择战法` });
    await picker.getByRole('button', { name: /移除|清空|卸下/ }).click();
    await expect.poll(saved).toMatchObject({ grade: 5, skills: [null, null], carriedRed: [0, 0] });
  });

  test('search and saved lineups share one card for the two spellings of 弦无虚发', async ({ page }) => {
    await page.goto('/simulate');
    const mine = commonTeams.teams[0].builds[0];
    const hero = mine.heroes[0];
    const key = '弦无虛发';
    const label = '弦无虚发';
    await page.evaluate((raw) => localStorage.setItem('simulator', JSON.stringify(raw)), { version: 3, mine, mode: 'one' });
    await page.reload();
    const tile = page.getByRole('button', { name: new RegExp(`^我方${hero.name}战法1：`) });
    await tile.click();
    const dialog = page.getByRole('dialog', { name: `${hero.name}：选择战法` });
    const search = dialog.getByRole('combobox', { name: '搜索战法' });
    for (const query of [key, 'xwxf', label]) {
      await search.fill(query);
      await expect(page.getByRole('option', { name: label })).toBeVisible();
    }
    await search.press('Enter');
    await expect(tile).toHaveText(label);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('simulator')).mine.heroes[0].skills[0])).toBe(key);
    await page.reload();
    await expect(tile).toHaveText(label);
    await page.getByRole('button', { name: `我方第1位武将：${hero.name}` }).click();
    await expect(page.getByRole('button', { name: `增加${label}红度` })).toBeVisible();
  });

  for (const { allocation, spread, transfer } of [
    { allocation: 'default 统率', spread: null, transfer: 5685 },
    { allocation: '智力', spread: [0, 50, 0, 0], transfer: 5358 },
  ]) {
    test(`troops transferred in setup are excluded from losses with 刘禅's ${allocation} allocation`, async ({ page }) => {
      const team = (...names) => ({ formation: '鱼鳞阵', heroes: names.map((name) => ({ name, skills: [] })) });
      const setup = {
        version: 3, mode: 'one', mine: team('徐盛', '赵云', '刘禅'), theirs: team('刘备', '马腾', '田丰'),
      };
      setup.mine.heroes[2].spread = spread;
      await page.goto('/simulate');
      await page.evaluate((stored) => localStorage.setItem('simulator', JSON.stringify(stored)), setup);
      await page.reload();
      await page.getByRole('button', { name: '开始模拟' }).click();
      await page.getByRole('button', { name: '看一场战报' }).click(SIMULATION);
      const report = page.getByRole('dialog', { name: '战报' });
      const heroes = report.getByTestId('report-hero');
      const amount = transfer.toLocaleString('en-US');
      await expect(heroes.nth(0)).toContainText(`开局转入 ${amount}`);
      await expect(heroes.nth(2)).toContainText(`开局转出 ${amount}`);
      const troops = (await report.getByTestId('report-troops').allTextContents()).slice(0, 3).map((line) => line.split('/').map(Number));
      expect(troops.map(([, start]) => start)).toEqual([10000 + transfer, 10000, 10000 - transfer]);
      await report.getByRole('tab', { name: '统计' }).click();
      for (const [slot, [left, start]] of troops.entries()) {
        const cells = report.getByTestId('report-stat-row').nth(slot).getByRole('cell');
        expect(left).toBeLessThanOrEqual(start);
        expect(Number((await cells.nth(1).textContent()).replaceAll(',', ''))).toBe(start - left);
      }
      await report.getByRole('tab', { name: '详情' }).click();
      const formation = report.getByRole('region', { name: '列队布阵' });
      await expect(formation).toContainText(`[徐盛]转入 ${amount} 兵力，现有 ${(10000 + transfer).toLocaleString('en-US')}`);
      await expect(formation).toContainText(`[刘禅]转出 ${amount} 兵力，现有 ${(10000 - transfer).toLocaleString('en-US')}`);
    });
  }

  test('temporary skills and their damage follow the recipient when the sides swap', async ({ page }) => {
    const team = (...names) => ({ formation: '箕形阵', heroes: names.map((name) => ({ name, skills: [] })) });
    const setup = {
      version: 3, season: 3, mode: 'one', mine: team('南华老仙', '诸葛亮', '关羽'), theirs: team('曹操', '夏侯惇', '周瑜'),
    };
    await page.goto('/simulate');
    await page.evaluate((stored) => localStorage.setItem('simulator', JSON.stringify(stored)), setup);
    await page.reload();
    await page.getByRole('button', { name: '开始模拟' }).click();
    await page.getByRole('button', { name: '看一场战报' }).click(SIMULATION);
    const report = page.getByRole('dialog', { name: '战报' });
    for (const [index, role] of ['进攻', '防守'].entries()) {
      if (index) await report.getByRole('button', { name: '再看一场' }).click();
      await expect(report.getByText(`第 ${index + 1} 场 · 我方${role}`)).toBeVisible(SIMULATION);
      await report.getByRole('tab', { name: '战果' }).click();
      const heroes = report.getByTestId('report-hero');
      await expect(heroes).toHaveCount(6);
      await expect(heroes.first()).not.toContainText('临时');
      await expect(report.getByTestId('report-skill').filter({ hasText: '临时' })).toHaveCount(2);
      await expect(heroes.nth(1)).toContainText('临时·黄天惑心');
      await expect(heroes.nth(2)).toContainText('临时·斩将夺旗');
      const total = async (slot) => (await heroes.nth(slot).getByTestId('report-skill').allTextContents())
        .reduce((sum, line) => sum + Number((line.match(/伤害 ([\d,]+)/)?.[1] ?? '0').replaceAll(',', '')), 0);
      const damage = await Promise.all([total(1), total(2)]);
      await report.getByRole('tab', { name: '统计' }).click();
      for (const slot of [1, 2]) {
        const cells = report.getByTestId('report-stat-row').nth(slot).getByRole('cell');
        const actual = (await cells.nth(3).textContent()).replaceAll(',', '');
        expect(Number(actual)).toBe(damage[slot - 1]);
      }
      await report.getByRole('tab', { name: '详情' }).click();
      const setupLines = report.getByRole('region', { name: '列队布阵' });
      await expect(setupLines).toContainText('[南华老仙]向[诸葛亮]传授【黄天惑心】');
      await expect(setupLines).toContainText('[南华老仙]向[关羽]传授【斩将夺旗】');
    }
  });

  test('season three enables matching lord bonuses for both sides and the season survives a reload', async ({ page }) => {
    const team = (...names) => ({ formation: '箕形阵', heroes: names.map((name) => ({ name, skills: [] })) });
    await page.goto('/simulate');
    await page.evaluate((stored) => {
      document.cookie = 'selectedSeason=2; path=/';
      localStorage.setItem('simulator', JSON.stringify(stored));
    }, { version: 3, mine: team('刘备', '关羽', '张飞'), theirs: team('曹操', '夏侯惇', '周瑜'), mode: 'one' });
    await page.reload();
    const season = page.getByRole('combobox', { name: '模拟赛季' });
    const simulate = async () => {
      await page.getByRole('button', { name: '开始模拟' }).click();
      await expect(page.getByRole('meter', { name: '我方胜率' })).toBeVisible(SIMULATION);
      return page.getByTestId('simulator-team-row').allTextContents();
    };
    await expect(season).toHaveText('S2');
    await expect(page.getByText(/切换赛季只影响主公缘分，仍可选全部卡牌/)).toBeVisible();
    await expect(page.getByText(/双方各进攻 500 场，共模拟 1,000 场/)).toBeVisible();
    const second = await simulate();
    await expect(page.getByText('S2 · 本赛季尚未开放主公缘分。')).toBeVisible();
    await expect(page.getByText('我方「桃园结义」的缘分效果未计入模拟。')).toBeVisible();
    await page.getByText('模拟 1,000 场有多准？').click();
    await expect(page.getByText(/其中 269 组两局赢家不同/)).toBeVisible();
    await expect(page.getByText(/仁义昭烈|魏武雄姿/)).toHaveCount(0);
    await page.getByRole('button', { name: '改阵容再试' }).click();
    await season.click();
    await page.getByRole('option', { name: 'S1', exact: true }).click();
    await expect(season).toHaveText('S1');
    expect(await simulate()).toEqual(second);
    await page.getByRole('button', { name: '改阵容再试' }).click();
    await season.click();
    await page.getByRole('option', { name: 'S3', exact: true }).click();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('simulator')).season)).toBe(3);
    await page.reload();
    await expect(season).toHaveText('S3');
    expect(await simulate()).not.toEqual(second);
    await expect(page.getByText(/S3 · 我方「仁义昭烈」全队基础属性提升5%，对手「魏武雄姿」全队基础属性提升2.5%/)).toBeVisible();
  });

  test('changing my lineup compares the two runs only against the same opponent', async ({ page }) => {
    const [mine, theirs] = commonTeams.teams.slice(0, 2).map((team) => team.builds[0]);
    await page.goto('/simulate');
    await page.evaluate((stored) => localStorage.setItem('simulator', JSON.stringify(stored)), {
      version: 3, mine, theirs, mode: 'one',
    });
    await page.reload();
    const simulate = async () => {
      await page.getByRole('button', { name: '开始模拟' }).click();
      const meter = page.getByRole('meter', { name: '我方胜率' });
      await expect(meter).toBeVisible(SIMULATION);
      return meter.getAttribute('aria-valuenow');
    };
    const change = async (side, hero) => {
      await page.getByRole('button', { name: '改阵容再试' }).click();
      await page.getByRole('button', { name: `${side}第1位武将：${hero.name}` }).click();
      const dialog = page.getByRole('dialog', { name: hero.name });
      const step = hero.grade === 5 ? '减少' : '增加';
      await dialog.getByRole('button', { name: `${step}品级` }).click();
      await dialog.getByRole('button', { name: '完成' }).click();
      await expect(dialog).toBeHidden();
    };
    const compare = page.getByRole('table', { name: '同一对手两次模拟对比' });
    const first = await simulate();
    await expect(compare).toHaveCount(0);
    await change('我方', mine.heroes[0]);
    const second = await simulate();
    await expect(compare).toBeVisible();
    await expect(page.getByText(`对手相同，含续战胜率从 ${first}% 到 ${second}%`)).toBeVisible();
    await expect(compare.getByText('我方含续战')).toBeVisible();
    await page.getByRole('button', { name: '只看首战' }).click();
    await expect(compare.getByText('我方首战')).toBeVisible();
    await page.getByText(`上次阵容 · ${mine.formation}`).click();
    await expect(page.locator('details').getByText(mine.heroes[0].name, { exact: true })).toBeVisible();
    await change('对手', theirs.heroes[0]);
    await simulate();
    await expect(compare).toHaveCount(0);
  });

  test('a team is simulated against every common team', async ({ page }) => {
    const build = commonTeams.teams[1].builds[0];
    await page.addInitScript((stored) => {
      localStorage.setItem('simulator', stored);
    }, JSON.stringify({
      version: 2,
      mine: { formation: build.formation, heroes: build.heroes.map((hero) => ({ ...hero, spread: null })) },
      theirs: { formation: '箕形阵', heroes: [] },
      mode: 'one',
    }));
    await page.goto('/simulate');
    const mine = page.getByRole('region', { name: '我方', exact: true });
    await expect(mine.locator('[data-testid^="team-slot-card-hero-"]')).toHaveCount(3);
    await expect(page.getByRole('button', { name: '开始模拟' })).toBeDisabled();

    await page.getByRole('button', { name: '所有常见队伍' }).click();
    await expect(
      page.getByText(`对战淘汰赛中最常见的 ${commonTeams.teams.length} 支队伍。每种配法双方各进攻 60 场，共模拟 120 场。`)
    ).toBeVisible();
    await page.getByRole('button', { name: '开始模拟' }).click();

    const result = page.getByRole('region', { name: '模拟结果' });
    await expect(result.getByText('平均胜率', { exact: true })).toBeVisible(SIMULATION);
    await expect(
      result.getByText(`对 ${commonTeams.teams.length} 支常见队伍，每支按用它的玩家各自的配法取平均`)
    ).toBeVisible();
    const rows = result.getByTestId('simulator-common-team-row');
    await expect(rows).toHaveCount(7);
    await expect(rows.first()).toContainText(heroNames(commonTeams.teams[0]).join(' · '));
    await expect(rows.first()).toContainText(/\d+%/);
    await result.getByRole('button', { name: `其余 ${commonTeams.teams.length - 7} 支 ›` }).click();
    await expect(rows).toHaveCount(commonTeams.teams.length);

    await rows.nth(2).click();
    await expect(result.getByText('我方胜率', { exact: true })).toBeVisible(SIMULATION);
    await expect(result.getByTestId('simulator-hero-row')).toHaveCount(6);
    await result.getByRole('button', { name: '改阵容再试' }).click();
    const theirs = page.getByRole('region', { name: '对手', exact: true });
    expect(await placedHeroes(theirs)).toEqual(heroNames(commonTeams.teams[2]));
  });
});
