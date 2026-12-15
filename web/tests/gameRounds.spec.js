const { test, expect } = require('@playwright/test');
const database = require('../public/game-data/database.json');
const lineupModel = require('../public/game-data/lineup_model.json');
const { seedGame, makeGameState, fixtureHeroes, fixtureSkills } = require('./helpers');

const orangeHeroes = Object.keys(database.heroes || {}).sort();
const latestSeason = Math.max(
  ...Object.values(database.heroes).map(card => card.season),
  ...Object.values(database.skills).map(card => card.season)
);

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
const allOrangeRegularSkills = regularSkills
  .filter((s) => database.skills[s]?.color === 'orange')
  .sort();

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

const aPurpleSkill = regularSkills
  .filter((s) => database.skills[s]?.color === 'purple')
  .sort()[0];
const anOrangeSkill = regularSkills
  .filter(
    (s) =>
      database.skills[s]?.color === 'orange' &&
      !orangeRegularSkills.includes(s)
  )
  .sort()[0];

const round1Heroes = orangeHeroes.filter((h) => !heroesToSelect.includes(h)).slice(0, 9);

const shadowSkills = allSkillNames.filter((name) => database.skills[name].shadow === true);

const ROUND_OFFERS = [
  ['hero', 3],
  ['skill', 3],
  ['skill', 3],
  ['hero', 3],
  ['skill', 3],
  ['skill', 3],
  ['hero', 2],
  ['skill', 3],
  ['hero', 2],
  ['skill', 3],
];
const NOUNS = { hero: '武将', skill: '战法' };
const CARD_KINDS = { hero: 'hero', skill: 'tactic' };
const FIXTURES = { hero: fixtureHeroes, skill: fixtureSkills };
const STARTING_CARDS = { hero: 4, skill: 8 };

const ownedBefore = (round, kind) =>
  STARTING_CARDS[kind] +
  ROUND_OFFERS.slice(0, round - 1)
    .filter(([offeredKind]) => offeredKind === kind)
    .reduce((count, [, size]) => count + size, 0);

async function answerTelemetry(page, events) {
  await page.route('**/api/telemetry/rounds', async route => {
    const body = route.request().postDataJSON();
    events.push(...body.events);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, accepted: body.events.length, duplicates: 0 }),
    });
  });
}

test.describe('Game Rounds - Skill Selection', () => {
  test('during skill rounds, only orange skills are available (not purple)', async ({
    page,
  }) => {
    const loggedRounds = [];
    await page.route('**/api/telemetry/rounds', async route => {
      const body = route.request().postDataJSON();
      loggedRounds.push(...body.events);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, accepted: body.events.length, duplicates: 0 }),
      });
    });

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
    await expect(page.getByText('第 1 / 10 轮')).toHaveCount(0);
    await expect(page.getByText('本轮候选', { exact: true })).toHaveCount(0);
    await expect(page.getByText('填写三组选项', { exact: true })).toHaveCount(0);
    await expect(page.getByText('未选择任何内容', { exact: true })).toHaveCount(0);
    await expect(
      page.getByLabel('输入武将名或拼音搜索武将'),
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

    await expect.poll(() => loggedRounds.length).toBe(1);
    expect(loggedRounds[0]).toMatchObject({
      round_number: 1,
      round_type: 'hero',
      schema_version: 1,
      pool_before: { season: latestSeason, heroes: heroesToSelect, skills: skillsToSelect },
      offered_sets: [
        round1Heroes.slice(0, 3),
        round1Heroes.slice(3, 6),
        round1Heroes.slice(6, 9),
      ],
      chosen_index: 0,
    });
    const [event] = loggedRounds;
    expect(event.model_version).toBe(lineupModel.version);
    expect(event.model_version).toMatch(/^[1-9]\d*:[0-9a-f]{16}$/);
    expect(event.paired_scores).toHaveLength(3);
    expect(Math.max(...event.paired_scores)).toBe(event.paired_scores[event.recommended_index]);
    expect(event.preference_model_version).toMatch(/^preference-v2:[0-9a-f]{16}$/);
    expect(event.preference_probabilities).toHaveLength(3);
    expect(event.preference_probabilities.reduce((sum, probability) => sum + probability, 0)).toBeCloseTo(1, 6);

    await expect(
      page.getByRole('heading', { level: 1, name: '第 2 轮：选择战法' }),
    ).toHaveCount(1);

    const skillInput = page.getByLabel('输入战法名或拼音搜索战法').first();
    await skillInput.click();
    await skillInput.fill(aPurpleSkill);
    await expect(page.getByText('无匹配结果')).toBeVisible({ timeout: 3000 });

    await skillInput.fill('');
    await skillInput.fill(anOrangeSkill);
    const orangeOption = page.getByRole('option', { name: anOrangeSkill });
    await expect(orangeOption).toBeVisible({ timeout: 5000 });
  });

  test('rounds 9 and 10 repeat the late-game offer shapes and finish the game', async ({
    page,
  }) => {
    await page.route('**/api/telemetry/rounds', async route => {
      const body = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          accepted: body.events.length,
          duplicates: 0,
        }),
      });
    });

    const currentHeroes = orangeHeroes.slice(0, 12);
    const roundNineOffers = orangeHeroes.slice(12, 18);
    const roundTenOffers = allOrangeRegularSkills.slice(0, 9);
    const currentSkills = regularSkills
      .filter((skill) => !roundTenOffers.includes(skill))
      .slice(0, 23);

    await seedGame(
      page,
      {
        current_heroes: currentHeroes,
        current_skills: currentSkills,
        support_hero: null,
        support_skills: [],
        round_number: 9,
        round_history: [],
        round7_interstitial_dismissed: true,
      },
      {
        set1: roundNineOffers.slice(0, 2),
        set2: roundNineOffers.slice(2, 4),
        set3: roundNineOffers.slice(4, 6),
      }
    );

    const qualificationAction = page.getByRole('button', {
      name: '我已获胜，进入第 9 轮',
    });
    await expect(qualificationAction).toBeVisible({ timeout: 30000 });
    await expect(page.getByRole('heading', { name: '整军再战' })).toBeVisible();
    await qualificationAction.click();

    await expect(
      page.getByRole('heading', { level: 1, name: '第 9 轮：选择武将' })
    ).toHaveCount(1);
    await expect(page.getByText('第 9 / 10 轮')).toHaveCount(0);
    await expect(page.getByText('(2/2)')).toHaveCount(3);

    await expect.poll(async () =>
      page.evaluate(() => {
        const saved = localStorage.getItem('gameProgress');
        return saved
          ? JSON.parse(saved).gameState.round9_interstitial_dismissed
          : false;
      })
    ).toBe(true);

    await page.reload();
    await expect(qualificationAction).toHaveCount(0);
    await expect(
      page.getByRole('heading', { level: 1, name: '第 9 轮：选择武将' })
    ).toHaveCount(1);

    await expect(page.getByText('推荐：第')).toBeVisible({ timeout: 60000 });
    await page.getByRole('button', { name: '选择本组' }).first().click();
    await page.getByRole('button', { name: '确认选择并进入下一轮' }).click();

    await expect(
      page.getByRole('heading', { level: 1, name: '第 10 轮：选择战法' })
    ).toHaveCount(1);
    await expect(page.getByText('第 10 / 10 轮')).toHaveCount(0);

    for (let set = 0; set < 3; set++) {
      for (let i = 0; i < 3; i++) {
        const skill = roundTenOffers[set * 3 + i];
        const input = page.getByLabel('输入战法名或拼音搜索战法');
        await input.click();
        await input.fill(skill);
        await page.getByRole('option', { name: skill }).click();
      }
    }

    await expect(page.getByText('(3/3)')).toHaveCount(3);
    await expect(page.getByText('推荐：第')).toBeVisible({ timeout: 60000 });
    await page.getByRole('button', { name: '选择本组' }).first().click();
    await page.getByRole('button', { name: '确认选择并进入下一轮' }).click();

    await expect(
      page.getByRole('heading', { level: 1, name: '对局完成' })
    ).toBeVisible();
    await expect(page.getByText('你已完成全部 10 轮。可查看最终队伍配置。')).toBeVisible();
    await expect(page.getByText('祝你夺冠 🏆')).toBeVisible();
  });

  for (const [index, [kind, size]] of ROUND_OFFERS.entries()) {
    const round = index + 1;

    test(`round ${round} asks for ${size} ${kind} cards per set and starts the analysis only when the last one is entered`, async ({
      page,
    }) => {
      const noun = NOUNS[kind];
      const owned = ownedBefore(round, kind);
      const offered = FIXTURES[kind].slice(owned, owned + 3 * size);
      const lastCard = offered[offered.length - 1];

      await seedGame(
        page,
        {
          ...makeGameState({
            roundNumber: round,
            heroes: fixtureHeroes.slice(0, ownedBefore(round, 'hero')),
            skills: fixtureSkills.slice(0, ownedBefore(round, 'skill')),
          }),
          ...(round >= 7 && { round7_interstitial_dismissed: true }),
          ...(round >= 9 && { round9_interstitial_dismissed: true }),
        },
        {
          set1: offered.slice(0, size),
          set2: offered.slice(size, 2 * size),
          set3: offered.slice(2 * size, -1),
        }
      );

      await expect(
        page.getByRole('heading', { level: 1, name: `第 ${round} 轮：选择${noun}` })
      ).toHaveCount(1);
      const offer = page.getByRole('region', { name: '本轮三组选项' });
      const confirmBar = page.getByTestId('round-confirm-bar');
      await expect(offer.getByText(`(${size}/${size})`)).toHaveCount(2);
      await expect(offer.getByText(`(${size - 1}/${size})`)).toHaveCount(1);
      await expect(confirmBar).toContainText('还差 1 张，录完自动分析');
      await expect(confirmBar.getByRole('status')).toHaveCount(0);

      await offer.getByLabel(`输入${noun}名或拼音搜索${noun}`).fill(lastCard);
      await page.getByRole('option', { name: lastCard, exact: true }).click();
      await expect(offer.getByText(`(${size}/${size})`)).toHaveCount(3);
      await expect(confirmBar).toContainText(/分析中|推荐：第/);
    });
  }

  test('skill rounds offer no hero skill, whether a signature skill or a shadow one', async ({
    page,
  }) => {
    const heroes = fixtureHeroes.slice(0, 7);
    const heroSkillsToTry = [
      database.heroes[heroes[0]].skill,
      database.heroes[fixtureHeroes[7]].skill,
      ...shadowSkills,
    ];
    const regularSkill = fixtureSkills[8];
    expect(shadowSkills.length).toBeGreaterThan(0);

    await seedGame(
      page,
      makeGameState({ roundNumber: 2, heroes, skills: fixtureSkills.slice(0, 8) })
    );
    const search = page.getByLabel('输入战法名或拼音搜索战法');

    for (const heroSkill of heroSkillsToTry) {
      await search.fill(heroSkill);
      await expect(page.getByText('无匹配结果')).toBeVisible();
    }

    await search.fill(regularSkill);
    await expect(page.getByRole('option', { name: regularSkill, exact: true })).toBeVisible();
  });

  test('rounds 7 to 10 add each chosen set to the roster and carry the support pick through both qualification steps and a reload', async ({
    page,
  }) => {
    const events = [];
    await answerTelemetry(page, events);

    const pool = {
      season: latestSeason,
      heroes: fixtureHeroes.slice(0, 10),
      skills: fixtureSkills.slice(0, 20),
      hero_support: fixtureHeroes[10],
      skills_support: fixtureSkills.slice(20, 22),
    };
    const lateRounds = [
      { round: 7, kind: 'hero', offered: fixtureHeroes.slice(11, 17), choice: 1 },
      { round: 8, kind: 'skill', offered: fixtureSkills.slice(22, 31), choice: 2 },
      { round: 9, kind: 'hero', offered: fixtureHeroes.slice(17, 23), choice: 0 },
      { round: 10, kind: 'skill', offered: fixtureSkills.slice(31, 40), choice: 1 },
    ];
    const headingOf = (entry) =>
      entry ? `第 ${entry.round} 轮：选择${NOUNS[entry.kind]}` : '对局完成';

    const levelOneHeading = page.getByRole('heading', { level: 1 });
    const qualificationStep = page.getByRole('heading', { name: '整军再战' });
    const offer = page.getByRole('region', { name: '本轮三组选项' });
    const roster = page.getByRole('region', { name: '当前阵容' });
    const rosterCard = (kind, name) => roster.getByTestId(`game-card-${CARD_KINDS[kind]}-${name}`);
    const expectSupportCarried = async () => {
      await expect(rosterCard('hero', pool.hero_support)).toBeVisible();
      for (const skill of pool.skills_support) {
        await expect(rosterCard('skill', skill)).toBeVisible();
      }
      await expect(roster.getByText('★ 支援', { exact: true })).toHaveCount(3);
    };

    await seedGame(
      page,
      {
        ...makeGameState({ roundNumber: 7, heroes: pool.heroes, skills: pool.skills }),
        support_hero: pool.hero_support,
        support_skills: pool.skills_support,
      },
      {
        set1: lateRounds[0].offered.slice(0, 2),
        set2: lateRounds[0].offered.slice(2, 4),
        set3: lateRounds[0].offered.slice(4, 6),
      }
    );
    await expect(levelOneHeading).toHaveText(headingOf(lateRounds[0]));

    const poolsBefore = [];
    for (const [index, { round, kind, offered, choice }] of lateRounds.entries()) {
      const size = offered.length / 3;
      const chosen = offered.slice(choice * size, (choice + 1) * size);

      if (round === 7 || round === 9) {
        await expect(qualificationStep).toBeVisible();
        await expect(offer).toHaveCount(0);
        await page.getByRole('button', { name: `我已获胜，进入第 ${round} 轮` }).click();
      }
      await expect(qualificationStep).toHaveCount(0);
      await expect(offer).toBeVisible();

      if (index > 0) {
        const search = offer.getByLabel(`输入${NOUNS[kind]}名或拼音搜索${NOUNS[kind]}`);
        for (const card of offered) {
          await search.fill(card);
          await page.getByRole('option', { name: card, exact: true }).click();
        }
      }
      await expect(page.getByText('推荐：第')).toBeVisible({ timeout: 60000 });
      poolsBefore.push(structuredClone(pool));
      await page
        .getByTestId('analysis-set-card')
        .nth(choice)
        .getByRole('button', { name: '选择本组' })
        .click();
      await page.getByRole('button', { name: '确认选择并进入下一轮' }).click();

      await expect(levelOneHeading).toHaveText(headingOf(lateRounds[index + 1]));
      for (const card of offered) {
        await expect(rosterCard(kind, card)).toHaveCount(chosen.includes(card) ? 1 : 0);
      }
      await expectSupportCarried();
      pool[kind === 'hero' ? 'heroes' : 'skills'].push(...chosen);
    }

    await expect.poll(() => events.length).toBe(lateRounds.length);
    expect(events.map((event) => [event.round_number, event.pool_before])).toEqual(
      lateRounds.map(({ round }, index) => [round, poolsBefore[index]])
    );

    await page.reload();
    await expect(levelOneHeading).toHaveText('对局完成');
    await expectSupportCarried();
    await expect(roster.locator('[data-testid^="game-card-hero-"]')).toHaveCount(
      pool.heroes.length + 1
    );
    await expect(roster.locator('[data-testid^="game-card-tactic-"]')).toHaveCount(
      pool.skills.length + 2
    );
  });
});
