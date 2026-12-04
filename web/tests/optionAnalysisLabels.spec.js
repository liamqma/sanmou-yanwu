const { test, expect } = require('@playwright/test');
const { seedGame, makeGameState, fixtureHeroes, anySkills } = require('./helpers');
const lineupModel = require('../public/game-data/lineup_model.json');

async function serveModelThatScoresByHandicapAlone(page, handicap) {
  await page.route('**/game-data/lineup_model.json', (route) =>
    route.fulfill({
      json: {
        ...lineupModel,
        layers: 1,
        references: lineupModel.references.slice(0, 1),
        hero_prior: lineupModel.heroes.map((hero) => (handicap[hero] ?? 0) / lineupModel.prior_weight),
      },
    })
  );
  await page.route('**/game-data/lineup_model.bin*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: Buffer.alloc((await response.body()).length) });
  });
}

test.describe('选项分析', () => {
  test('desktop: all three option sets share one horizontal row', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const team = fixtureHeroes.slice(0, 4);
    const candidates = fixtureHeroes.slice(4, 13);

    await seedGame(
      page,
      makeGameState({ roundNumber: 1, heroes: team, skills: anySkills(8) }),
      { set1: candidates.slice(0, 3), set2: candidates.slice(3, 6), set3: candidates.slice(6, 9) },
    );

    const cards = page.getByTestId('analysis-set-card');
    await expect(cards).toHaveCount(3, { timeout: 15000 });
    const boxes = await cards.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect()));

    expect(Math.max(...boxes.map(({ y }) => y)) - Math.min(...boxes.map(({ y }) => y))).toBeLessThan(2);
    expect(boxes[0].x).toBeLessThan(boxes[1].x);
    expect(boxes[1].x).toBeLessThan(boxes[2].x);
  });

  test('each option shows its gap to the best set and the lineup it leads to', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const team = fixtureHeroes.slice(0, 4);
    const candidates = fixtureHeroes.slice(4, 13);

    await seedGame(
      page,
      makeGameState({ roundNumber: 1, heroes: team, skills: anySkills(8) }),
      { set1: candidates.slice(0, 3), set2: candidates.slice(3, 6), set3: candidates.slice(6, 9) },
    );

    const cards = page.getByTestId('analysis-set-card');
    await expect(page.getByTestId('option-score-0')).toBeVisible({ timeout: 60000 });

    const recommended = page.locator('[data-testid="analysis-set-card"][data-ai-recommended="true"]');
    await expect(recommended).toHaveCount(1);
    await expect(recommended.locator('[data-testid^="option-score-"]')).toHaveText('最优');
    for (const i of [0, 1, 2]) {
      await expect(page.getByTestId(`option-score-${i}`)).toHaveText(/^(最优|比最优低\d+\.\d)$/);
      await expect(page.getByTestId(`option-preference-${i}`)).toHaveText(
        /^玩家选择 \d+%$/
      );
      const lineup = cards.nth(i).getByTestId('option-lineup');
      await expect(lineup).toContainText('队伍一');
      await expect(lineup.getByTestId('option-team-score').first()).toHaveText(/^评分 \d+$/);
      const offered = candidates.slice(3 * i, 3 * i + 3);
      const bold = await lineup.locator('strong').allTextContents();
      expect(bold.length).toBeGreaterThan(0);
      expect(bold.every((name) => offered.includes(name))).toBe(true);
    }

    await expect(page.getByTestId('current-roster-score')).toHaveCount(0);
    await expect(page.getByText(/单项|玩家选择最高/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: '复制 AI 分析提示词' })).toHaveCount(0);
    await expect(page.getByText(/[SABCD]档/)).toHaveCount(0);
  });

  test('a set less than 0.05 behind the best is a tie and one further behind shows its gap', async ({ page }) => {
    const seen = fixtureHeroes.filter((hero) => lineupModel.heroes.includes(hero));
    const team = seen.slice(0, 4);
    const candidates = seen.slice(4, 13);
    await serveModelThatScoresByHandicapAlone(page, { [candidates[3]]: 0.049, [candidates[6]]: 0.051 });
    await seedGame(
      page,
      makeGameState({ roundNumber: 1, heroes: team, skills: anySkills(8) }),
      { set1: candidates.slice(0, 3), set2: candidates.slice(3, 6), set3: candidates.slice(6, 9) },
    );

    await expect(page.getByTestId('option-score-0')).toHaveText('最优', { timeout: 60000 });
    await expect(page.getByTestId('option-score-1')).toHaveText('最优');
    await expect(page.getByTestId('option-score-2')).toHaveText('比最优低0.1');
    const recommended = page.locator('[data-testid="analysis-set-card"][data-ai-recommended="true"]');
    await expect(recommended).toHaveCount(1);
    await expect(recommended.getByTestId('option-score-0')).toBeVisible();
  });
});
