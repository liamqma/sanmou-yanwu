const { test, expect } = require('@playwright/test');
const { seedGame, makeGameState, fixtureHeroes, anySkills } = require('./helpers');

// Entering a round on a phone: one search box, sets filled in turn, and an
// analysis that needs no button.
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

  // Initials are enough. The matches float over the page: nothing below the box moves.
  const teams = page.getByRole('region', { name: '队伍编排' });
  const tops = async () => [(await cards.nth(0).boundingBox()).y, (await teams.boundingBox()).y];
  const before = await tops();
  await search.fill('gy');
  await expect(page.getByRole('option', { name: '关羽', exact: true })).toBeVisible();
  expect(await tops()).toEqual(before);

  // One row of matches, right under the box, clear of the keyboard and drawn over the confirm bar.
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

  // Enter takes the first match, and the page is where it was when the matches go.
  const first = await page.getByRole('option').first().getAttribute('aria-label');
  await search.press('Enter');
  await expect(cards.nth(0).getByTestId(`game-card-hero-${first}`)).toBeVisible();
  await expect(panel).toHaveCount(0);
  expect(await tops()).toEqual(before);
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();

  // The box moves on to the next set when one is full.
  const rest = offered.filter((hero) => hero !== first);
  for (const hero of rest.slice(0, 2)) {
    await search.fill(hero);
    await page.getByRole('option', { name: hero, exact: true }).click();
  }
  await expect(cards.nth(0).locator('[data-testid^="game-card-hero-"]')).toHaveCount(3);
  await expect(section.getByText('第 2 组', { exact: true })).toBeVisible();

  // A tap on a set sends the next card there.
  await cards.nth(2).getByRole('button', { name: '第 3 组空位' }).first().click();
  await search.fill(rest[2]);
  await page.getByRole('option', { name: rest[2], exact: true }).click();
  await expect(cards.nth(2).getByTestId(`game-card-hero-${rest[2]}`)).toBeVisible();

  for (const hero of rest.slice(3, 8)) {
    await search.fill(hero);
    await page.getByRole('option', { name: hero, exact: true }).click();
  }

  // Nine cards in: the search steps aside and the analysis is already running.
  await expect(search).toHaveCount(0);
  await expect(page.getByRole('button', { name: '获取 AI 推荐' })).toHaveCount(0);
  await expect(page.getByTestId('option-score-0')).toBeVisible({ timeout: 60000 });
  await expect(page.getByText('推荐：第')).toBeVisible();

  // The confirmation waits at the bottom of the screen for a choice.
  const confirm = page.getByRole('button', { name: '确认选择并进入下一轮' });
  await expect(confirm).toBeInViewport();
  await expect(confirm).toBeDisabled();
  await page.getByRole('button', { name: '选择本组' }).first().click();
  await expect(confirm).toBeEnabled();

  // Taking a card back reopens the search for that set and drops the verdict.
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
  // The panel is as wide as the box and covers the top of the sets.
  const panelBox = await panel.boundingBox();
  expect(panelBox.y + panelBox.height).toBeGreaterThan(before);

  await search.press('Escape');
  await expect(panel).toHaveCount(0);
  expect((await sets.boundingBox()).y).toBe(before);
});
