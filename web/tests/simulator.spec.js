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
    await picker.getByRole('button', { name: opponent.join(' · ') }).click();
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

    const field = mine.getByRole('group', { name: '我方站位' });
    await expect(mine.getByText('点两个头像交换站位')).toBeVisible();
    await expect(field.getByRole('button')).toHaveCount(3);
    await expect(field.getByRole('button', { name: /^我方前排左：/ })).toHaveCount(0);
    const front = field.getByRole('button', { name: `我方前排中：${team[0]}` });
    await front.click();
    await expect(front).toHaveAttribute('aria-pressed', 'true');
    await front.click();
    await expect(front).toHaveAttribute('aria-pressed', 'false');
    await front.click();
    await field.getByRole('button', { name: `我方后排中：${team[1]}` }).click();
    await expect(field.getByRole('button', { name: `我方前排中：${team[1]}` })).toHaveAttribute('aria-pressed', 'false');
    await expect(field.getByRole('button', { name: `我方后排中：${team[0]}` })).toBeVisible();
    await expect(field.getByRole('button', { name: `我方后排右：${team[2]}` })).toBeVisible();
    expect(await placedHeroes(mine)).toEqual([team[1], team[0], team[2]]);
    await expect(mine.getByRole('button', { name: `我方第1位武将：${team[1]}` })).toBeVisible();

    await page.getByRole('button', { name: '开始模拟' }).click();
    const result = page.getByRole('region', { name: '模拟结果' });
    await expect(result.getByText('我方胜率', { exact: true })).toBeVisible(SIMULATION);
    await expect(result.getByRole('meter', { name: '我方胜率' })).toBeVisible();
    await expect(result.getByText(/^我方赢 \d+ 场$/)).toBeVisible();
    await expect(result.getByText(/^对手赢 \d+ 场$/)).toBeVisible();
    await expect(result.getByText(/^平均打 \d\.\d 回合$/)).toBeVisible();
    await expect(result.getByTestId('simulator-hero-row')).toHaveCount(6);
    for (const name of [...team, ...opponent]) {
      await expect(result.getByRole('cell', { name, exact: true })).toHaveCount(1);
    }

    await result.getByRole('button', { name: '看一场战报' }).click();
    const report = page.getByRole('dialog', { name: '战报' });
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
      page.getByText(`对淘汰赛里最常见的 ${commonTeams.teams.length} 支队伍各打一遍，大约要 10 秒。`)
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
