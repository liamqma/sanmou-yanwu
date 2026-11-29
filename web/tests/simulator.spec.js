const { test, expect } = require('@playwright/test');

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const group = (page, name) => page.getByRole('group', { name });
const side = (page, name) => page.getByRole('region', { name, exact: true });

test.describe('Battle simulator', () => {
  test('simulates the example lineup and states how accurate the estimate is', async ({ page }) => {
    await page.goto('/simulator');
    await expect(page.getByRole('heading', { level: 1, name: '战斗模拟' })).toBeVisible();
    const run = page.getByRole('button', { name: '开始模拟' });
    await expect(run).toBeDisabled();
    await expect(page.getByText('我方至少需要一名武将')).toBeVisible();

    await page.getByRole('button', { name: '填入示例阵容' }).click();
    await expect(group(page, '我方一号位').getByLabel('武将')).toHaveValue('姜维');
    await expect(side(page, '对方').getByLabel('阵型')).toHaveText('箕形阵');
    await run.click();

    const heading = page.getByRole('heading', { level: 2, name: '模拟结果' });
    await expect(heading).toBeVisible();
    await expect(heading).toBeFocused();
    const outcome = await page.getByRole('img', { name: /我方胜 \d+%，平局 \d+%，对方胜 \d+%/ }).getAttribute('aria-label');
    const shares = outcome.match(/\d+/g).map(Number);
    expect(shares.reduce((sum, value) => sum + value, 0)).toBeGreaterThanOrEqual(99);
    expect(shares.reduce((sum, value) => sum + value, 0)).toBeLessThanOrEqual(101);
    // The real battle this lineup comes from was won by the first side in four rounds.
    expect(shares[0]).toBeGreaterThan(50);

    const mine = page.getByRole('table', { name: '我方武将' });
    await expect(mine.getByRole('rowheader')).toHaveText(['姜维', '钟会', '甄洛']);
    await expect(page.getByRole('table', { name: '对方武将' }).getByRole('rowheader')).toHaveText(['貂蝉', '祝融', '朱儁']);
    await expect(page.getByText(/这是估算，不是游戏里的结算。在 \d+ 份没有参与拟合的真实战报上/)).toBeVisible();

    await page.getByRole('button', { name: '展开一场示例战斗' }).click();
    await expect(page.getByRole('heading', { level: 3, name: '第 1 回合' })).toBeVisible();
    await expect(page.getByRole('region', { name: /示例战斗过程/ }).getByText(/普通攻击/).first()).toBeVisible();
  });

  test('a hero is picked by pinyin, its skills unlock, and the draft survives a reload', async ({ page }) => {
    await page.goto('/simulator');
    const first = group(page, '我方一号位');
    const hero = first.getByLabel('武将');
    await expect(first.getByLabel('战法一')).toBeDisabled();
    await hero.fill('jiangwei');
    await page.getByRole('option', { name: '姜维' }).click();
    await expect(hero).toHaveValue('姜维');
    await expect(page.getByText('一号位 · 前排 · 自带 九伐中原')).toBeVisible();

    const skill = first.getByLabel('战法一');
    await skill.fill('胜敌');
    await page.getByRole('option', { name: '胜敌益强' }).click();
    await side(page, '我方').getByLabel('阵型').click();
    await page.getByRole('option', { name: '雁形阵' }).click();
    await expect(page.getByText('一号位 · 后排 · 自带 九伐中原')).toBeVisible();

    await page.getByRole('button', { name: '设置我方的兵种、加点、红度' }).click();
    await expect(first.getByLabel('兵种')).toHaveText('武将自带');
    await expect(first.getByLabel('加点（50 点）')).toHaveText('最高属性');
    await first.getByLabel('武将红度').click();
    await page.getByRole('option', { name: '5' }).click();
    await expect(first.getByLabel('加点（100 点）')).toBeVisible();
    await expect(page.getByText('对方至少需要一名武将')).toBeVisible();

    await page.reload();
    await expect(group(page, '我方一号位').getByLabel('武将')).toHaveValue('姜维');
    await expect(group(page, '我方一号位').getByLabel('战法一')).toHaveValue('胜敌益强');
    await expect(side(page, '我方').getByLabel('阵型')).toHaveText('雁形阵');
  });

  test('brings in a team from 队伍编排', async ({ page }) => {
    const slot = (hero, skills = [null, null]) => ({ hero, skills });
    await page.addInitScript((layout) => {
      localStorage.setItem('teamBuilder', JSON.stringify({ version: 4, mode: 'manual', poolKey: 'x', layout }));
    }, [[slot('姜维', ['胜敌益强', null]), slot('钟会'), slot(null)], [slot(null), slot(null), slot(null)], [slot(null), slot(null), slot(null)]]);
    await page.goto('/simulator');
    await page.getByRole('button', { name: '带入队伍编排' }).click();
    await page.getByRole('menuitem', { name: '队伍一：姜维、钟会' }).click();
    await expect(group(page, '我方一号位').getByLabel('武将')).toHaveValue('姜维');
    await expect(group(page, '我方一号位').getByLabel('战法一')).toHaveValue('胜敌益强');
    await expect(group(page, '我方二号位').getByLabel('武将')).toHaveValue('钟会');
  });

  test('fits a phone: no sideways scroll, reachable from the menu, results readable', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await page.getByRole('button', { name: '菜单' }).click();
    await page.getByRole('menuitem', { name: '战斗模拟' }).click();
    await expect(page).toHaveURL(/\/simulator$/);
    await expect(page.getByRole('heading', { level: 1, name: '战斗模拟' })).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(1);

    await page.getByRole('button', { name: '填入示例阵容' }).click();
    await page.getByRole('button', { name: '设置我方的兵种、加点、红度' }).click();
    expect(await overflow(page)).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: '开始模拟' }).click();
    await expect(page.getByRole('heading', { level: 2, name: '模拟结果' })).toBeVisible();
    await expect(page.getByRole('table', { name: '我方武将' })).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(1);
    const table = await page.getByRole('table', { name: '我方武将' }).boundingBox();
    expect(table.x + table.width).toBeLessThanOrEqual(375);
  });
});
