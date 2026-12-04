const { test, expect } = require('@playwright/test');
const { seedGame, makeGameState, fixtureHeroes, anySkills } = require('./helpers');

async function seedFirstRound(page, offeredCount) {
  const offered = fixtureHeroes.slice(4, 4 + offeredCount);
  await seedGame(
    page,
    makeGameState({ roundNumber: 1, heroes: fixtureHeroes.slice(0, 4), skills: anySkills(8) }),
    { set1: offered.slice(0, 3), set2: offered.slice(3, 6), set3: offered.slice(6) }
  );
}

async function chooseFirstSetAndContinue(page) {
  await expect(page.getByTestId('option-score-0')).toBeVisible({ timeout: 60000 });
  await page.getByRole('button', { name: '选择本组' }).first().click();
  await page.getByRole('button', { name: '确认选择并进入下一轮' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '第 2 轮：选择战法' })).toHaveCount(1);
}

test('a phone enters the three sets through one search box and gets the analysis by itself', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const others = fixtureHeroes.filter((hero) => hero !== '关羽');
  const offered = others.slice(4, 13);
  await seedGame(
    page,
    makeGameState({ roundNumber: 1, heroes: others.slice(0, 4), skills: anySkills(8) }),
    { set1: [], set2: [], set3: [] }
  );

  const section = page.getByRole('region', { name: '本轮三组选项' });
  const search = section.getByLabel('输入武将名或拼音搜索武将');
  const cards = section.getByTestId('analysis-set-card');
  await expect(search).toHaveCount(1);
  await expect(section.getByText('第 1 组', { exact: true })).toBeVisible();
  await expect(page.getByText('还差 9 张，录完自动分析')).toBeVisible();

  const teams = page.getByRole('region', { name: '队伍编排' });
  const tops = async () => [(await cards.nth(0).boundingBox()).y, (await teams.boundingBox()).y];
  const before = await tops();
  await search.fill('gy');
  await expect(page.getByRole('option', { name: '关羽', exact: true })).toBeVisible();
  expect(await tops()).toEqual(before);

  const panel = page.getByRole('listbox');
  const panelBox = await panel.boundingBox();
  const searchBox = await search.boundingBox();
  expect(await page.getByRole('option').count()).toBeLessThanOrEqual(5);
  expect(panelBox.y).toBeGreaterThanOrEqual(searchBox.y + searchBox.height);
  expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(844 * 0.55);
  expect(
    await panel.evaluate((list) => {
      const box = list.getBoundingClientRect();
      return list.contains(document.elementFromPoint(box.left + box.width / 2, box.bottom - 6));
    })
  ).toBe(true);

  const first = await page.getByRole('option').first().getAttribute('aria-label');
  await search.press('Enter');
  await expect(cards.nth(0).getByTestId(`game-card-hero-${first}`)).toBeVisible();
  await expect(panel).toHaveCount(0);
  expect(await tops()).toEqual(before);
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();

  const rest = offered.filter((hero) => hero !== first);
  for (const hero of rest.slice(0, 2)) {
    await search.fill(hero);
    await page.getByRole('option', { name: hero, exact: true }).click();
  }
  await expect(cards.nth(0).locator('[data-testid^="game-card-hero-"]')).toHaveCount(3);
  await expect(section.getByText('第 2 组', { exact: true })).toBeVisible();

  await cards.nth(2).getByRole('button', { name: '第 3 组空位' }).first().click();
  await search.fill(rest[2]);
  await page.getByRole('option', { name: rest[2], exact: true }).click();
  await expect(cards.nth(2).getByTestId(`game-card-hero-${rest[2]}`)).toBeVisible();

  for (const hero of rest.slice(3, 8)) {
    await search.fill(hero);
    await page.getByRole('option', { name: hero, exact: true }).click();
  }

  await expect(search).toHaveCount(0);
  await expect(page.getByRole('button', { name: '获取 AI 推荐' })).toHaveCount(0);
  await expect(page.getByTestId('option-score-0')).toBeVisible({ timeout: 60000 });
  await expect(page.getByText('推荐：第')).toBeVisible();

  const confirm = page.getByRole('button', { name: '确认选择并进入下一轮' });
  await expect(confirm).toBeInViewport();
  await expect(confirm).toBeDisabled();
  await page.getByRole('button', { name: '选择本组' }).first().click();
  await expect(confirm).toBeEnabled();

  await cards.nth(1).getByRole('button', { name: /^移除/ }).first().click();
  await expect(search).toBeVisible();
  await expect(section.getByText('第 2 组', { exact: true })).toBeVisible();
  await expect(page.getByText('推荐：第')).toHaveCount(0);
  await expect(confirm).toBeDisabled();

  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
});

test('on a wide screen the matches also float over the sets', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedGame(
    page,
    makeGameState({ roundNumber: 1, heroes: fixtureHeroes.slice(0, 4), skills: anySkills(8) }),
    { set1: [], set2: [], set3: [] }
  );

  const search = page.getByLabel('输入武将名或拼音搜索武将');
  const sets = page.getByTestId('three-option-grid');
  await expect(search).toBeVisible();
  const before = (await sets.boundingBox()).y;

  await search.fill('z');
  const panel = page.getByRole('listbox');
  await expect(panel).toBeVisible();
  expect(await page.getByRole('option').count()).toBeGreaterThan(5);
  expect((await sets.boundingBox()).y).toBe(before);
  const panelBox = await panel.boundingBox();
  expect(panelBox.y + panelBox.height).toBeGreaterThan(before);

  await search.press('Escape');
  await expect(panel).toHaveCount(0);
  expect((await sets.boundingBox()).y).toBe(before);
});

test('the left and right arrow keys move the highlighted match and Enter adds it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedGame(
    page,
    makeGameState({ roundNumber: 1, heroes: fixtureHeroes.slice(0, 4), skills: anySkills(8) }),
    { set1: [], set2: [], set3: [] }
  );

  const search = page.getByLabel('输入武将名或拼音搜索武将');
  const options = page.getByRole('option');
  const highlighted = () =>
    search.evaluate((input) =>
      document.getElementById(input.getAttribute('aria-activedescendant'))?.getAttribute('aria-label')
    );

  await search.fill('z');
  await expect(options.nth(2)).toBeVisible();
  const names = await options.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')));
  await expect.poll(highlighted).toBe(names[0]);

  await search.press('ArrowRight');
  await search.press('ArrowRight');
  await expect.poll(highlighted).toBe(names[2]);
  await search.press('ArrowLeft');
  await expect.poll(highlighted).toBe(names[1]);

  await search.press('Enter');
  await expect(
    page.getByTestId('analysis-set-card').first().getByTestId(`game-card-hero-${names[1]}`)
  ).toBeVisible();
  await expect(search).toHaveValue('');
});

test('with a mouse the next round opens with the search focused', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedFirstRound(page, 9);
  await chooseFirstSetAndContinue(page);
  await expect(page.getByLabel('输入战法名或拼音搜索战法')).toBeFocused();
});

test.describe('on a touch phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the search moves to the top when tapped and the next round leaves it unfocused', async ({ page }) => {
    await seedFirstRound(page, 8);
    const search = page.getByLabel('输入武将名或拼音搜索武将');
    await expect(search).toBeVisible();
    expect((await search.boundingBox()).y).toBeGreaterThan(120);

    await search.tap();
    await expect.poll(async () => (await search.boundingBox()).y).toBeLessThan(40);
    await search.fill('z');
    const options = page.getByRole('option');
    await expect(options).toHaveCount(5);
    const rows = await options.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top));
    expect(new Set(rows).size).toBe(1);
    const panel = await page.getByRole('listbox').boundingBox();
    expect(panel.y + panel.height).toBeLessThan(844 / 2);

    await search.fill(fixtureHeroes[12]);
    await page.getByRole('option', { name: fixtureHeroes[12], exact: true }).tap();
    await chooseFirstSetAndContinue(page);
    const next = page.getByLabel('输入战法名或拼音搜索战法');
    await expect(next).toBeVisible();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(next).not.toBeFocused();
  });
});
