const { test, expect } = require('@playwright/test');
const database = require('../public/game-data/database.json');
const { seedGame, makeGameState, fixtureHeroes, fixtureSkills } = require('./helpers');

const orangeHeroes = Object.keys(database.heroes || {}).sort();

const heroesToSelect = orangeHeroes.slice(0, 4);

const HERO_SKILL_SET = new Set(
  [
    ...Object.values(database.heroes || {}).map(h => h.skill).filter(Boolean),
    ...Object.entries(database.skills || {})
      .filter(([, skill]) => skill.shadow === true)
      .map(([name]) => name),
  ]
);
const allSkillNames = Object.keys(database.skills || {});
const regularSkills = allSkillNames.filter(n => !HERO_SKILL_SET.has(n));
const heroSkills   = allSkillNames.filter(n => HERO_SKILL_SET.has(n)).sort();

const purpleSkills = regularSkills
  .filter((s) => database.skills[s]?.color === 'purple')
  .sort()
  .slice(0, 4);

const orangeRegularSkills = regularSkills
  .filter((s) => database.skills[s]?.color === 'orange')
  .sort();

const setupOrangeSkills = orangeRegularSkills.slice(0, 3);
const oneHeroSkill = heroSkills
  .filter((s) => database.skills[s]?.color === 'orange')
  .slice(0, 1);
const skillsToSelect = [...purpleSkills, ...setupOrangeSkills, ...oneHeroSkill];

const round1Heroes = orangeHeroes
  .filter((h) => !heroesToSelect.includes(h))
  .slice(0, 9);

const allUsedHeroes = new Set([...heroesToSelect, ...round1Heroes]);
const supportHeroCandidate = orangeHeroes.find((h) => !allUsedHeroes.has(h));

const allUsedSkills = new Set(skillsToSelect);
const supportSkillCandidates = orangeRegularSkills
  .filter((s) => !allUsedSkills.has(s))
  .slice(0, 2);

const shadowSkills = allSkillNames.filter((name) => database.skills[name].shadow === true);

async function setupGameAndCompleteRound1(page) {
  await page.context().clearCookies();
  await page.goto('/');
  await expect(page.getByText('初始武将')).toBeVisible({ timeout: 30000 });

  for (const heroName of heroesToSelect) {
    const heroInput = page.getByLabel('输入武将名或拼音...');
    await heroInput.click();
    await heroInput.fill(heroName);
    await page.getByRole('option', { name: heroName }).click();
  }

  for (const skillName of skillsToSelect) {
    const skillInput = page.getByLabel('输入战法名或拼音...');
    await skillInput.click();
    await skillInput.fill(skillName);
    await page.getByRole('option', { name: skillName }).click();
  }

  await page.getByRole('button', { name: '开始对局' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: '第 1 轮：选择武将' }),
  ).toHaveCount(1);

  for (let set = 0; set < 3; set++) {
    for (let i = 0; i < 3; i++) {
      const hero = round1Heroes[set * 3 + i];
      const input = page.getByLabel('输入武将名或拼音搜索武将');
      await input.click();
      await input.fill(hero);
      await page.getByRole('option', { name: hero }).click();
    }
  }

  await expect(page.getByText('推荐：第')).toBeVisible({ timeout: 60000 });
  await page.getByRole('button', { name: '选择本组' }).first().click();
  const confirmButton = page.getByRole('button', { name: '确认选择并进入下一轮' });
  await expect(confirmButton).toBeEnabled({ timeout: 5000 });
  await confirmButton.click();

  await expect(
    page.getByRole('heading', { level: 1, name: '第 2 轮：选择战法' }),
  ).toHaveCount(1);
}

test.describe('Support Hero & Skills', () => {
  test('can set a support hero via dialog and button disappears', async ({ page }) => {
    await setupGameAndCompleteRound1(page);

    const heroButton = page.getByRole('button', { name: '推荐支援武将' });
    await expect(heroButton).toBeVisible();

    await heroButton.click();
    await expect(page.getByRole('heading', { name: '推荐支援武将' })).toBeVisible({ timeout: 5000 });
    await expect(
      page.getByRole('dialog').getByText('分数是带上后阵容评分的变化，排序还参考了高手实际选的支援')
    ).toBeVisible({ timeout: 60000 });

    const searchInput = page.getByLabel('搜索武将...');
    await searchInput.click();
    await searchInput.fill(supportHeroCandidate);
    await page.getByRole('option', { name: supportHeroCandidate }).click();

    await page.getByRole('button', { name: '设为支援武将' }).click();

    await expect(page.getByRole('heading', { name: '推荐支援武将' })).not.toBeVisible({ timeout: 3000 });

    const supportHeroCard = page.getByTestId(`game-card-hero-${supportHeroCandidate}`);
    await expect(supportHeroCard).toBeVisible();
    await expect(supportHeroCard.locator('..')).toContainText('★ 支援');

    await expect(heroButton).not.toBeVisible();
  });

  test('keeps two support tactic slots and restores one placeholder after removal', async ({ page }) => {
    await setupGameAndCompleteRound1(page);

    const skillButton = page.getByRole('button', { name: '推荐支援战法' }).first();
    await expect(skillButton).toBeVisible();

    await skillButton.click();
    await expect(page.getByRole('heading', { name: '推荐支援战法' })).toBeVisible({ timeout: 5000 });

    const dialog = page.getByRole('dialog');

    await expect(dialog.getByText(/本次已选 2\/2 个战法/)).toBeVisible({ timeout: 60000 });
    await expect(dialog.getByText('分数是单独带上后阵容评分的变化，排序还参考了高手实际选的支援')).toBeVisible();

    const preSelectedChips = dialog.locator('.MuiChip-deleteIcon');
    while (await preSelectedChips.count() > 0) {
      await preSelectedChips.first().click();
    }

    const searchInput = dialog.getByLabel('搜索战法...');
    await searchInput.click();
    await searchInput.fill(supportSkillCandidates[0]);
    const option1 = page.getByRole('option', { name: supportSkillCandidates[0] });
    await expect(option1).toBeVisible({ timeout: 5000 });
    await option1.click();
    await expect(dialog.getByText('本次已选 1/2 个战法')).toBeVisible({ timeout: 3000 });

    await searchInput.click();
    await searchInput.fill(supportSkillCandidates[1]);
    const option2 = page.getByRole('option', { name: supportSkillCandidates[1] });
    await expect(option2).toBeVisible({ timeout: 5000 });
    await option2.click();

    await expect(dialog.getByText('本次已选 2/2 个战法')).toBeVisible({ timeout: 3000 });

    await page.getByRole('button', { name: '设为支援战法' }).click();

    await expect(page.getByRole('heading', { name: '推荐支援战法' })).not.toBeVisible({ timeout: 3000 });

    for (const skillName of supportSkillCandidates) {
      const card = page.getByTestId(`game-card-tactic-${skillName}`);
      await expect(card).toBeVisible();
      await expect(card.locator('..')).toContainText('★ 支援');
    }

    await expect(skillButton).not.toBeVisible();

    await page.getByRole('button', { name: `移除${supportSkillCandidates[0]}` }).click();
    await expect(page.getByRole('button', { name: '推荐支援战法' })).toHaveCount(1);
    await expect(page.getByTestId(`game-card-tactic-${supportSkillCandidates[1]}`)).toBeVisible();
    await expect(page.getByTestId(`game-card-tactic-${supportSkillCandidates[0]}`)).toHaveCount(0);
  });

  test('support hero is excluded from round selection inputs', async ({ page }) => {
    await setupGameAndCompleteRound1(page);

    const heroButton = page.getByRole('button', { name: '推荐支援武将' });
    await heroButton.click();
    await expect(page.getByRole('heading', { name: '推荐支援武将' })).toBeVisible({ timeout: 5000 });
    const searchInput = page.getByLabel('搜索武将...');
    await searchInput.click();
    await searchInput.fill(supportHeroCandidate);
    await page.getByRole('option', { name: supportHeroCandidate }).click();
    await page.getByRole('button', { name: '设为支援武将' }).click();
    await expect(page.getByRole('heading', { name: '推荐支援武将' })).not.toBeVisible({ timeout: 3000 });

    await expect(page.getByTestId(`game-card-hero-${supportHeroCandidate}`)).toBeVisible();

    await expect(page.getByRole('button', { name: '推荐支援武将' })).not.toBeVisible();
  });

  test('support hero and skills appear exactly once in the team display', async ({ page }) => {
    await setupGameAndCompleteRound1(page);

    await page.getByRole('button', { name: '推荐支援武将' }).click();
    await expect(page.getByRole('heading', { name: '推荐支援武将' })).toBeVisible({ timeout: 5000 });
    const heroSearchInput = page.getByLabel('搜索武将...');
    await heroSearchInput.click();
    await heroSearchInput.fill(supportHeroCandidate);
    await page.getByRole('option', { name: supportHeroCandidate }).click();
    await page.getByRole('button', { name: '设为支援武将' }).click();
    await expect(page.getByRole('heading', { name: '推荐支援武将' })).not.toBeVisible({ timeout: 3000 });

    await expect(page.getByTestId(`game-card-hero-${supportHeroCandidate}`)).toHaveCount(1);

    await page.getByRole('button', { name: '推荐支援战法' }).first().click();
    await expect(page.getByRole('heading', { name: '推荐支援战法' })).toBeVisible({ timeout: 5000 });
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(/本次已选 2\/2 个战法/)).toBeVisible({ timeout: 60000 });
    const preSelectedChips = dialog.locator('.MuiChip-deleteIcon');
    while (await preSelectedChips.count() > 0) {
      await preSelectedChips.first().click();
    }
    const skillSearchInput = dialog.getByLabel('搜索战法...');
    await skillSearchInput.click();
    await skillSearchInput.fill(supportSkillCandidates[0]);
    await page.getByRole('option', { name: supportSkillCandidates[0] }).click();
    await expect(dialog.getByText('本次已选 1/2 个战法')).toBeVisible({ timeout: 3000 });
    await skillSearchInput.click();
    await skillSearchInput.fill(supportSkillCandidates[1]);
    await page.getByRole('option', { name: supportSkillCandidates[1] }).click();
    await expect(dialog.getByText('本次已选 2/2 个战法')).toBeVisible({ timeout: 3000 });
    await page.getByRole('button', { name: '设为支援战法' }).click();
    await expect(page.getByRole('heading', { name: '推荐支援战法' })).not.toBeVisible({ timeout: 3000 });

    for (const skillName of supportSkillCandidates) {
      await expect(page.getByTestId(`game-card-tactic-${skillName}`)).toHaveCount(1);
    }

  });

  test('removing support hero makes the recommend button reappear', async ({ page }) => {
    await setupGameAndCompleteRound1(page);

    await page.getByRole('button', { name: '推荐支援武将' }).click();
    await expect(page.getByRole('heading', { name: '推荐支援武将' })).toBeVisible({ timeout: 5000 });
    const searchInput = page.getByLabel('搜索武将...');
    await searchInput.click();
    await searchInput.fill(supportHeroCandidate);
    await page.getByRole('option', { name: supportHeroCandidate }).click();
    await page.getByRole('button', { name: '设为支援武将' }).click();
    await expect(page.getByRole('heading', { name: '推荐支援武将' })).not.toBeVisible({ timeout: 3000 });

    await expect(page.getByRole('button', { name: '推荐支援武将' })).not.toBeVisible();

    await page.getByRole('button', { name: `移除${supportHeroCandidate}` }).click();

    await expect(page.getByRole('button', { name: '推荐支援武将' })).toBeVisible({ timeout: 3000 });

    await expect(page.getByTestId(`game-card-hero-${supportHeroCandidate}`)).toHaveCount(0);
  });

  test('the manual support skill search offers no hero skill and no skill the player owns', async ({
    page,
  }) => {
    const heroes = fixtureHeroes.slice(0, 7);
    const ownedPurple = purpleSkills[0];
    const ownedOrange = fixtureSkills[0];
    const skills = [ownedPurple, purpleSkills[1], ownedOrange, ...fixtureSkills.slice(1, 6)];
    const supportSkill = fixtureSkills[6];
    const heroSkillsToTry = [
      database.heroes[heroes[0]].skill,
      database.heroes[fixtureHeroes[7]].skill,
      ...shadowSkills,
    ];
    expect(shadowSkills.length).toBeGreaterThan(0);

    await seedGame(page, {
      ...makeGameState({ roundNumber: 2, heroes, skills }),
      support_skills: [supportSkill],
    });
    await page.getByRole('button', { name: '推荐支援战法' }).click();
    const dialog = page.getByRole('dialog', { name: '推荐支援战法' });
    const search = dialog.getByLabel('搜索战法...');

    for (const skill of [...heroSkillsToTry, ownedPurple, ownedOrange, supportSkill]) {
      await search.fill(skill);
      await expect(page.getByText('无匹配结果')).toBeVisible();
    }

    await search.fill('z');
    const options = page.getByRole('option');
    await expect(options.first()).toBeVisible();
    const offered = await options.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('aria-label'))
    );
    expect(
      offered.filter(
        (name) => HERO_SKILL_SET.has(name) || skills.includes(name) || name === supportSkill
      )
    ).toEqual([]);
  });
});
