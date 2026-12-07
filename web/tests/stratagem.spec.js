const { test, expect } = require('@playwright/test');
const { database, seedGame, makeGameState, fixtureHeroes, fixtureSkills } = require('./helpers');

const signatureSkills = new Set(Object.values(database.heroes).map((hero) => hero.skill));
const purpleSkills = Object.entries(database.skills)
  .filter(([name, skill]) =>
    skill.color === 'purple' && !skill.shadow && !signatureSkills.has(name) && skill.season <= 16)
  .map(([name]) => name);

const heroes = fixtureHeroes.slice(0, 6);
const skills = fixtureSkills.slice(0, 12);
const offered = fixtureHeroes.slice(6, 12);
const inputs = { set1: offered.slice(0, 2), set2: offered.slice(2, 4), set3: offered.slice(4, 6) };

const seedRound = (page, roundNumber, extra = {}) =>
  seedGame(
    page,
    {
      ...makeGameState({ roundNumber, heroes, skills }),
      ...(roundNumber === 9 && { round7_interstitial_dismissed: true }),
      ...extra,
    },
    inputs
  );

const rosterCard = (page, kind, name) =>
  page.getByRole('region', { name: '当前阵容' }).getByTestId(`game-card-${kind}-${name}`);

test.describe('锦囊 on the 整军再战 screens', () => {
  test('a hero re-roll replaces the hero in the roster, survives a reload and can be undone', async ({ page }) => {
    await seedRound(page, 7);
    const card = page.getByRole('region', { name: '锦囊' });
    await expect(page.getByText('请先在游戏中打完州内小组赛，获胜后再继续')).toBeVisible();
    await expect(card.getByText('在游戏里用了哪一个，就在这里记一下')).toBeVisible();

    const [oldHero] = heroes;
    const newHero = fixtureHeroes[12];
    await card.getByRole('button', { name: '重随武将' }).click();
    const dialog = page.getByRole('dialog', { name: '重随武将' });
    const record = dialog.getByRole('button', { name: '记录' });
    await expect(record).toBeDisabled();
    await dialog.getByRole('group', { name: '换掉的武将' }).getByRole('button', { name: oldHero, exact: true }).click();
    await expect(dialog.getByRole('button', { name: oldHero, exact: true })).toHaveAttribute('aria-pressed', 'true');

    const search = dialog.getByLabel('搜索换来的武将...');
    await search.fill(offered[0]);
    await expect(page.getByText('无匹配结果')).toBeVisible();
    await search.fill(newHero);
    await page.getByRole('option', { name: newHero, exact: true }).click();
    await record.click();
    await expect(dialog).toHaveCount(0);

    const line = `重随武将：${oldHero} → ${newHero}`;
    const recorded = card.getByRole('list', { name: '已记录的锦囊' });
    await expect(recorded.getByRole('listitem')).toHaveText([`${line}撤销`]);
    for (const name of ['重随武将', '重随战法', '支援上品战法']) {
      await expect(card.getByRole('button', { name })).toBeDisabled();
    }
    await expect(card.getByText('每次锦囊只能三选一，要改选先撤销')).toBeVisible();
    await expect(rosterCard(page, 'hero', newHero)).toBeVisible();
    await expect(rosterCard(page, 'hero', oldHero)).toHaveCount(0);

    await page.reload();
    await expect(recorded.getByText(line)).toBeVisible();
    await expect(rosterCard(page, 'hero', newHero)).toBeVisible();
    await expect(rosterCard(page, 'hero', oldHero)).toHaveCount(0);

    await recorded.getByRole('button', { name: '撤销' }).click();
    await expect(recorded).toHaveCount(0);
    await expect(card.getByRole('button', { name: '重随战法' })).toBeEnabled();
    await expect(rosterCard(page, 'hero', oldHero)).toBeVisible();
    await expect(rosterCard(page, 'hero', newHero)).toHaveCount(0);
  });

  test('a skill re-roll replaces two skills', async ({ page }) => {
    await seedRound(page, 7);
    const card = page.getByRole('region', { name: '锦囊' });
    const oldSkills = skills.slice(2, 4);
    const newSkills = fixtureSkills.slice(12, 14);

    await card.getByRole('button', { name: '重随战法' }).click();
    const dialog = page.getByRole('dialog', { name: '重随战法' });
    const record = dialog.getByRole('button', { name: '记录' });
    const outgoing = dialog.getByRole('group', { name: '换掉的两个战法' });
    for (const skill of oldSkills) {
      await outgoing.getByRole('button', { name: skill, exact: true }).click();
    }
    const search = dialog.getByLabel('搜索换来的战法...');
    await search.fill(newSkills[0]);
    await page.getByRole('option', { name: newSkills[0], exact: true }).click();
    await expect(record).toBeDisabled();
    await search.fill(newSkills[1]);
    await page.getByRole('option', { name: newSkills[1], exact: true }).click();
    await record.click();

    await expect(card.getByText(`重随战法：${oldSkills.join('、')} → ${newSkills.join('、')}`)).toBeVisible();
    for (const skill of newSkills) await expect(rosterCard(page, 'tactic', skill)).toBeVisible();
    for (const skill of oldSkills) await expect(rosterCard(page, 'tactic', skill)).toHaveCount(0);
    await expect(page.getByRole('region', { name: '当前阵容' }).locator('[data-testid^="game-card-tactic-"]')).toHaveCount(skills.length);
  });

  test('a purple support skill picked by hand joins the roster on top of the two support slots', async ({ page }) => {
    await seedRound(page, 7);
    const card = page.getByRole('region', { name: '锦囊' });
    const [purple] = purpleSkills;

    await card.getByRole('button', { name: '支援上品战法' }).click();
    const dialog = page.getByRole('dialog', { name: '支援上品战法' });
    await expect(dialog.getByText('分数是带上后阵容评分的变化，排序还参考了高手实际选的支援')).toBeVisible({
      timeout: 60000,
    });
    const search = dialog.getByLabel('搜索战法...');
    await search.fill(fixtureSkills[20]);
    await expect(page.getByText('无匹配结果')).toBeVisible();
    await search.fill(purple);
    await page.getByRole('option', { name: purple, exact: true }).click();
    await dialog.getByRole('button', { name: '设为支援战法' }).click();
    await expect(dialog).toHaveCount(0);

    await expect(card.getByText(`支援上品战法：${purple}`)).toBeVisible();
    const purpleCard = rosterCard(page, 'tactic', purple);
    await expect(purpleCard).toBeVisible();
    await expect(purpleCard.locator('..')).toContainText('★ 支援');
    await expect(page.getByRole('button', { name: '推荐支援战法' })).toHaveCount(2);

    await page.getByRole('button', { name: `移除${purple}` }).click();
    await expect(purpleCard).toHaveCount(0);
    await expect(card.getByRole('list', { name: '已记录的锦囊' })).toHaveCount(0);
  });

  test('the screen before round 9 follows 跨州小组赛 and keeps its own 锦囊 list', async ({ page }) => {
    const [purple] = purpleSkills;
    await seedRound(page, 9, {
      stratagems: [{ stage: 7, kind: 'support', removed: [], added: [purple] }],
    });

    await expect(page.getByRole('heading', { name: '整军再战' })).toBeVisible();
    await expect(page.getByText('请先在游戏中打完跨州小组赛，获胜后再继续')).toBeVisible();
    const card = page.getByRole('region', { name: '锦囊' });
    await expect(card.getByRole('button', { name: '支援上品战法' })).toBeEnabled();
    await expect(card.getByRole('list', { name: '已记录的锦囊' })).toHaveCount(0);
    await expect(rosterCard(page, 'tactic', purple).locator('..')).toContainText('★ 支援');
  });

  test('a screen that already holds two records takes no more until both are undone', async ({ page }) => {
    const [first, second] = purpleSkills;
    await seedRound(page, 7, {
      stratagems: [
        { stage: 7, kind: 'support', removed: [], added: [first] },
        { stage: 7, kind: 'support', removed: [], added: [second] },
      ],
    });

    const card = page.getByRole('region', { name: '锦囊' });
    const recorded = card.getByRole('list', { name: '已记录的锦囊' });
    await expect(recorded.getByRole('listitem')).toHaveCount(2);
    await expect(card.getByRole('button', { name: '重随武将' })).toBeDisabled();

    await recorded.getByRole('button', { name: '撤销' }).first().click();
    await expect(recorded.getByRole('listitem')).toHaveCount(1);
    await expect(card.getByRole('button', { name: '重随武将' })).toBeDisabled();

    await recorded.getByRole('button', { name: '撤销' }).click();
    await expect(recorded).toHaveCount(0);
    await expect(card.getByRole('button', { name: '重随武将' })).toBeEnabled();
  });
});
