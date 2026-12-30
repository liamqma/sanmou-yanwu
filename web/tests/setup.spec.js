const { test, expect } = require('@playwright/test');
const database = require('../public/game-data/database.json');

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
  .sort()
  .slice(0, 3);
const oneHeroSkill = heroSkills
  .filter((s) => database.skills[s]?.color === 'orange')
  .slice(0, 1);

const skillsToSelect = [...purpleSkills, ...orangeRegularSkills, ...oneHeroSkill];

const signatureSkills = Object.values(database.heroes || {}).map((hero) => hero.skill);
const shadowSkills = allSkillNames.filter((name) => database.skills[name].shadow === true);

test.describe('Initial Setup', () => {
  test('users can select 4 heroes and 8 skills, then enter the first round', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto('/');
    await expect(page.getByText('初始武将')).toBeVisible({ timeout: 30000 });

    await expect(page.getByText('初始武将 (0/4)')).toBeVisible();
    await expect(page.getByText('初始战法 (0/8)')).toBeVisible();
    await expect(
      page.getByText('未选择任何内容', { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByText('输入初始 4 个武将和 8 个战法以开始对局。', {
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByText('4个橙色战法和4个紫色战法', { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByText('请选择恰好 4 个武将和 8 个战法以开始', {
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByText('录入当前阵容', { exact: true }),
    ).toHaveCount(0);

    const startButton = page.getByRole('button', { name: '开始对局' });
    await expect(startButton).toBeDisabled();

    for (let i = 0; i < heroesToSelect.length; i++) {
      const heroName = heroesToSelect[i];

      const heroInput = page.getByLabel('输入武将名或拼音...');
      await heroInput.click();
      await heroInput.fill(heroName);

      const option = page.getByRole('option', { name: heroName });
      await expect(option).toBeVisible({ timeout: 5000 });
      await option.click();

      await expect(page.getByText(`初始武将 (${i + 1}/4)`)).toBeVisible();
    }

    for (const heroName of heroesToSelect) {
      await expect(page.getByTestId(`game-card-hero-${heroName}`).first()).toBeVisible();
    }

    await expect(page.getByLabel('输入武将名或拼音...')).toBeDisabled();

    for (const heroName of heroesToSelect) {
      expect(
        !!database.heroes?.[heroName],
        `Expected ${heroName} to be present in merged (orange-only) hero list`
      ).toBe(true);
    }

    for (let i = 0; i < skillsToSelect.length; i++) {
      const skillName = skillsToSelect[i];

      const skillInput = page.getByLabel('输入战法名或拼音...');
      await skillInput.click();
      await skillInput.fill(skillName);

      const option = page.getByRole('option', { name: skillName });
      await expect(option).toBeVisible({ timeout: 5000 });
      await option.click();

      await expect(page.getByText(`初始战法 (${i + 1}/8)`)).toBeVisible();
    }

    for (const skillName of skillsToSelect) {
      await expect(page.getByTestId(`game-card-tactic-${skillName}`).first()).toBeVisible();
    }

    await expect(page.getByLabel('输入战法名或拼音...')).toBeDisabled();

    const selectedPurple = skillsToSelect.filter(
      (s) => database.skills?.[s]?.color === 'purple' && !HERO_SKILL_SET.has(s)
    );
    const selectedOrangeRegular = skillsToSelect.filter(
      (s) => database.skills?.[s]?.color === 'orange' && !HERO_SKILL_SET.has(s)
    );
    const selectedHeroSkills = skillsToSelect.filter((s) =>
      heroSkills.includes(s)
    );

    expect(selectedPurple).toHaveLength(4);
    expect(selectedOrangeRegular.length + selectedHeroSkills.length).toBe(4);
    expect(selectedHeroSkills.length).toBeLessThanOrEqual(1);

    await expect(startButton).toBeEnabled();

    await startButton.click();
    const roundHeading = page.getByRole('heading', {
      level: 1,
      name: '第 1 轮：选择武将',
    });
    await expect(roundHeading).toHaveCount(1);
    await expect(
      page.getByRole('navigation', { name: '主要导航' }),
    ).not.toBeVisible();
    const navigation = page.getByRole('navigation', { name: '移动导航' });
    await expect(navigation).toBeVisible();
    await navigation.getByRole('button', { name: '菜单' }).click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem', { name: '对局推荐' }))
      .toHaveAttribute('aria-current', 'page');
    await expect(menu.getByRole('menuitem', { name: '重置进度' })).toBeVisible();
  });

  test('the starting skills take one hero skill at most, signature or shadow', async ({
    page,
  }) => {
    const [signature, otherSignature] = signatureSkills;
    const [shadow, ...otherShadows] = shadowSkills;
    expect(shadow).toBeTruthy();

    await page.goto('/');
    const search = page.getByLabel('输入战法名或拼音...');
    const add = async (skill) => {
      await search.fill(skill);
      await page.getByRole('option', { name: skill, exact: true }).click();
      await expect(page.getByTestId(`game-card-tactic-${skill}`)).toBeVisible();
    };
    const expectRefused = async (skill) => {
      await search.fill(skill);
      await expect(page.getByText('无匹配结果')).toBeVisible();
    };

    await expect(page.getByText('初始战法 (0/8)')).toBeVisible({ timeout: 30000 });
    await add(signature);
    for (const heroSkill of [otherSignature, ...shadowSkills]) {
      await expectRefused(heroSkill);
    }
    await add(regularSkills[0]);
    await expect(page.getByText('初始战法 (2/8)')).toBeVisible();

    await page.getByRole('button', { name: `移除${signature}`, exact: true }).click();
    await expect(page.getByText('初始战法 (1/8)')).toBeVisible();
    await add(shadow);
    for (const heroSkill of [signature, otherSignature, ...otherShadows]) {
      await expectRefused(heroSkill);
    }
    await expect(page.getByText('初始战法 (2/8)')).toBeVisible();
  });

  test('pinyin typed with v, or with ue for üe, finds the names that hold ü', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByText('初始武将 (0/4)')).toBeVisible({ timeout: 30000 });

    const heroes = page.getByLabel('输入武将名或拼音...');
    for (const typed of ['lv', 'lü']) {
      await heroes.fill(typed);
      for (const hero of ['吕布', '吕蒙', '吕玲绮']) {
        await expect(page.getByRole('option', { name: hero, exact: true })).toBeVisible();
      }
    }
    await heroes.fill('');

    const skills = page.getByLabel('输入战法名或拼音...');
    for (const typed of ['xuanlve', 'xuanlue', 'ruilv']) {
      await skills.fill(typed);
      await expect(page.getByRole('option')).toHaveCount(1);
    }
    await skills.fill('xuanlue');
    await expect(page.getByRole('option', { name: '旋略勇进', exact: true })).toBeVisible();
  });
});
