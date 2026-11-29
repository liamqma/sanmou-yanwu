const { test, expect } = require('@playwright/test');
const telemetry = require('../public/game-data/telemetry_data.json');
const { seedGame, makeGameState, fixtureHeroes, anySkills } = require('./helpers');

test('player-choice probabilities are shown for reference and never move the recommendation', async ({
  page,
}) => {
  const team = fixtureHeroes.slice(0, 4);
  const candidates = fixtureHeroes.slice(4, 13);
  // The card the stubbed players go for; none until the model's own pick is known.
  let favourite = null;
  await page.route('**/game-data/telemetry_data.json', (route) => {
    const feature = JSON.stringify(['item', 'hero', favourite ?? candidates[0]]);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ...telemetry,
        preference_model: {
          ...telemetry.preference_model,
          weights: { [feature]: favourite ? 3 : 0 },
          support: { [feature]: 10 },
        },
      }),
    });
  });
  const logged = [];
  await page.route('**/api/telemetry/rounds', async (route) => {
    const body = route.request().postDataJSON();
    logged.push(...body.events);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, accepted: body.events.length, duplicates: 0 }),
    });
  });

  await seedGame(page, makeGameState({ roundNumber: 1, heroes: team, skills: anySkills(8) }), {
    set1: candidates.slice(0, 3),
    set2: candidates.slice(3, 6),
    set3: candidates.slice(6, 9),
  });

  const cards = page.getByTestId('analysis-set-card');
  const recommendedIndex = () =>
    cards.evaluateAll((nodes) => nodes.findIndex((node) => node.dataset.aiRecommended === 'true'));
  // Players with no favourite split evenly.
  await expect(page.getByTestId('option-preference-0')).toHaveText('玩家选择 34%', { timeout: 30000 });
  await expect(page.getByTestId('option-legend')).toContainText('仅供参考');
  const recommended = await recommendedIndex();
  expect(recommended).toBeGreaterThanOrEqual(0);

  // Now they strongly prefer a set the model did not recommend.
  const preferred = (recommended + 1) % 3;
  favourite = candidates[preferred * 3];
  await page.reload();

  const probabilities = [0.045, 0.045, 0.045];
  probabilities[preferred] = 0.91;
  const shown = [4, 4, 4];
  shown[preferred] = 91;
  shown[preferred === 0 ? 1 : 0] = 5;
  for (const index of [0, 1, 2]) {
    await expect(page.getByTestId(`option-preference-${index}`)).toHaveText(`玩家选择 ${shown[index]}%`, {
      timeout: 30000,
    });
  }
  expect(await recommendedIndex()).toBe(recommended);
  await expect(cards.nth(recommended).getByText('推荐', { exact: true })).toBeVisible();
  await expect(cards.nth(preferred).getByText('推荐', { exact: true })).toHaveCount(0);
  await expect(page.getByTestId(`option-score-${recommended}`)).toHaveText('最优');
  await expect(page.getByTestId('round-confirm-bar')).toContainText(`推荐：第 ${recommended + 1} 组`);

  await cards.nth(recommended).getByRole('button', { name: '选择本组' }).click();
  await page.getByRole('button', { name: '确认选择并进入下一轮' }).click();
  await expect.poll(() => logged.length).toBe(1);
  expect(logged[0].recommended_index).toBe(recommended);
  expect(logged[0].chosen_index).toBe(recommended);
  expect(logged[0].preference_model_version).toBe(telemetry.preference_model.version);
  expect(logged[0].preference_probabilities).toEqual(probabilities);
});
