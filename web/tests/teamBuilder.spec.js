const { test, expect } = require('@playwright/test');
const { database, seedGame, makeGameState } = require('./helpers');
const lineupModel = require('../public/game-data/lineup_model.json');
const parity = require('../src/services/__tests__/fixtures/lineupParity.json');

const HEROES = ['刘备', '关羽', '张飞', '诸葛亮', '赵云', '马超', '曹操', '司马懿', '夏侯惇', '孙权', '周瑜', '陆逊', '吕布', '张辽', '貂蝉'];
const SKILLS = [
  '乐不思蜀', '暗渡阴平', '恩威并行', '未雨绸缪', '诱敌深入', '风助火势', '瞋目横矛', '掠阵破军',
  '及锋而试', '调和阴阳', '蹈锋饮血', '践墨随敌', '机变无穷', '潜龙在渊', '御敌临前', '虎步连环',
  '神略制变', '惩前毖后', '万军辟易', '谋而后动', '黄天惑心', '断戈夺锋', '空城计', '步步为营',
  '智破千军', '挫锐折锋', '运智铺谋', '十面埋伏',
];

const seedFullPool = (page) =>
  seedGame(page, makeGameState({ roundNumber: 10, heroes: HEROES, skills: SKILLS }), {
    set1: [],
    set2: [],
    set3: [],
  });

const placedHeroCards = (page) => page.locator('[data-testid^="team-slot-card-hero-"]');
const placedSkills = (page) => page.locator('[data-testid^="team-slot-skill-"]');

const placedNames = (cards) =>
  cards.evaluateAll((nodes) =>
    nodes.map((node) => node.dataset.testid.replace(/^team-slot-(card-hero|skill)-/, ''))
  );

async function firstPlacedHero(page) {
  const testId = await placedHeroCards(page).first().getAttribute('data-testid');
  return testId.replace('team-slot-card-hero-', '');
}

async function seedManualLayout(page, layout) {
  await page.addInitScript((stored) => {
    localStorage.setItem('teamBuilder', stored);
  }, JSON.stringify({ version: 4, mode: 'manual', poolKey: '', layout }));
}

async function drag(page, source, target) {
  await source.scrollIntoViewIfNeeded();
  await target.scrollIntoViewIfNeeded();
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 + 10, { steps: 5 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 });
  await page.mouse.up();
  await page.waitForFunction(() => !document.querySelector('[data-dnd-dragging]'));
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

test.describe('team builder', () => {
  test('allocates the roster into three teams and greys out placed cards', async ({ page }) => {
    await seedFullPool(page);
    const builder = page.getByRole('region', { name: '队伍编排' });
    await expect(builder).toBeVisible();
    await expect(placedHeroCards(page)).toHaveCount(9);
    await expect(page.locator('[data-testid^="team-slot-skill-"]')).toHaveCount(18);
    await expect(builder.getByText('自动分配')).toBeVisible();
    await expect(builder.getByTestId('team-builder-team-1')).toContainText('评分');
    const heroes = await placedNames(placedHeroCards(page));
    const skills = await placedNames(placedSkills(page));
    expect(new Set(heroes).size).toBe(9);
    expect(new Set(skills).size).toBe(18);
    expect(HEROES).toEqual(expect.arrayContaining(heroes));
    expect(SKILLS).toEqual(expect.arrayContaining(skills));

    const hero = await firstPlacedHero(page);
    const roster = page.getByRole('region', { name: '当前阵容' });
    await expect(roster.getByTestId(`game-card-hero-${hero}`)).toHaveCSS('opacity', '0.48');
  });

  test('moves a placed hero to another slot instead of copying it', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const heroes = HEROES.slice(0, 4);
    const [moved, companion, swapped] = heroes;
    const [first, second, third] = SKILLS;
    await seedManualLayout(page, [
      [
        { hero: moved, skills: [first, second] },
        { hero: companion, skills: [null, null] },
      ],
      [{ hero: swapped, skills: [third, null] }],
    ]);
    await seedGame(page, makeGameState({ roundNumber: 1, heroes, skills: SKILLS.slice(0, 8) }), {
      set1: [],
      set2: [],
      set3: [],
    });
    const builder = page.getByRole('region', { name: '队伍编排' });
    const rosterCard = page.getByRole('region', { name: '当前阵容' }).getByTestId(`game-card-hero-${moved}`);

    await drag(page, rosterCard, builder.getByRole('button', { name: `队伍二第1位武将：${swapped}` }));
    await expect(builder.getByRole('button', { name: `队伍二第1位武将：${moved}` })).toBeVisible();
    await expect(builder.getByRole('button', { name: `队伍一第1位武将：${swapped}` })).toBeVisible();
    await expect(builder.getByRole('button', { name: `队伍二${moved}战法1：${first}` })).toBeVisible();
    await expect(builder.getByRole('button', { name: `队伍一${swapped}战法1：${third}` })).toBeVisible();
    await expect(placedHeroCards(page)).toHaveCount(3);
    await expect(page.getByTestId(`team-slot-card-hero-${moved}`)).toHaveCount(1);
  });

  test('manual edits switch to manual mode, survive a reload, and can be undone', async ({ page }) => {
    await seedFullPool(page);
    const builder = page.getByRole('region', { name: '队伍编排' });
    await expect(placedHeroCards(page)).toHaveCount(9);
    const hero = await firstPlacedHero(page);

    await builder.getByRole('button', { name: `队伍一第1位武将：${hero}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: '移回当前阵容' }).click();
    await expect(placedHeroCards(page)).toHaveCount(8);
    await expect(builder.getByText('已手动调整')).toBeVisible();
    const roster = page.getByRole('region', { name: '当前阵容' });
    await expect(roster.getByTestId(`game-card-hero-${hero}`)).toHaveCSS('opacity', '1');

    await page.reload();
    await expect(placedHeroCards(page)).toHaveCount(8);
    await expect(builder.getByText('已手动调整')).toBeVisible();

    await builder.getByRole('button', { name: '队伍一第1位武将：空' }).click();
    await page.getByRole('dialog').getByRole('button', { name: `选择${hero}` }).click();
    await expect(placedHeroCards(page)).toHaveCount(9);

    await builder.getByRole('button', { name: '重置为自动分配' }).click();
    await expect(builder.getByText('自动分配')).toBeVisible();
    await expect(builder.getByRole('button', { name: '重置为自动分配' })).toHaveCount(0);
  });

  test('shows the teams on the 整军再战 screen', async ({ page }) => {
    await seedGame(page, makeGameState({ roundNumber: 7, heroes: HEROES, skills: SKILLS }), {
      set1: [],
      set2: [],
      set3: [],
    });
    await expect(page.getByRole('heading', { name: '整军再战' })).toBeVisible();
    const builder = page.getByRole('region', { name: '队伍编排' });
    await expect(placedHeroCards(page)).toHaveCount(9);
    await expect(builder.getByText('自动分配')).toBeVisible();

    const hero = await firstPlacedHero(page);
    await builder.getByRole('button', { name: `队伍一第1位武将：${hero}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: '移回当前阵容' }).click();
    await expect(builder.getByText('已手动调整')).toBeVisible();
    const roster = page.getByRole('region', { name: '当前阵容' });
    await expect(roster.getByTestId(`game-card-hero-${hero}`)).toHaveCSS('opacity', '1');
  });

  test('drags a card from 当前阵容 into an empty slot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await seedFullPool(page);
    const builder = page.getByRole('region', { name: '队伍编排' });
    await expect(placedHeroCards(page)).toHaveCount(9);
    const hero = await firstPlacedHero(page);
    await builder.getByRole('button', { name: `队伍一第1位武将：${hero}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: '移回当前阵容' }).click();
    await expect(placedHeroCards(page)).toHaveCount(8);

    const source = page.getByRole('region', { name: '当前阵容' }).getByTestId(`game-card-hero-${hero}`);
    const target = builder.getByRole('button', { name: '队伍一第1位武将：空' });
    await source.scrollIntoViewIfNeeded();
    const from = await source.boundingBox();
    await target.scrollIntoViewIfNeeded();
    const to = await target.boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 + 10, { steps: 5 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 });
    await page.mouse.up();
    await expect(builder.getByRole('button', { name: `队伍一第1位武将：${hero}` })).toBeVisible();
  });

  test('keeps a placed card in its team when it is dropped back on 当前阵容', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await seedFullPool(page);
    const builder = page.getByRole('region', { name: '队伍编排' });
    await expect(placedHeroCards(page)).toHaveCount(9);
    const hero = await firstPlacedHero(page);

    const roster = page.getByRole('region', { name: '当前阵容' });
    await expect(roster.locator('[aria-roledescription]')).toHaveCount(0);
    const card = roster.getByTestId(`game-card-hero-${hero}`);
    await card.scrollIntoViewIfNeeded();
    const box = await card.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 10, box.y + box.height / 2 + 10, { steps: 5 });
    await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 20, { steps: 20 });
    await page.mouse.up();
    await expect(page.locator('[data-dnd-dragging]')).toHaveCount(0);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

    await expect(placedHeroCards(page)).toHaveCount(9);
    await expect(builder.getByText('已手动调整')).toHaveCount(0);
  });

  test('refuses every manual way of giving a hero its own signature skill', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const heroes = HEROES.slice(0, 4);
    const [neighbour, owner, holder] = heroes;
    const signature = database.heroes[owner].skill;
    const [kept, carried, spare] = SKILLS;
    await seedManualLayout(page, [
      [
        { hero: holder, skills: [carried, signature] },
        { hero: neighbour, skills: [kept, null] },
      ],
    ]);
    await seedGame(
      page,
      makeGameState({ roundNumber: 1, heroes, skills: [signature, ...SKILLS.slice(0, 7)] }),
      { set1: [], set2: [], set3: [] }
    );
    const builder = page.getByRole('region', { name: '队伍编排' });
    const roster = page.getByRole('region', { name: '当前阵容' });
    const dialog = page.getByRole('dialog');
    const slot = (name) => builder.getByRole('button', { name, exact: true });
    const signatureCard = roster.getByTestId(`game-card-tactic-${signature}`);

    await drag(page, roster.getByTestId(`game-card-hero-${owner}`), slot(`队伍一第1位武将：${holder}`));
    await expect(slot(`队伍一${owner}战法1：${carried}`)).toBeVisible();
    await expect(slot(`队伍一${owner}战法2：空`)).toBeVisible();
    await expect(placedSkills(page)).toHaveCount(2);

    await slot(`队伍一${owner}战法2：空`).click();
    await expect(dialog.getByRole('button', { name: `选择${signature}` })).toHaveCount(0);
    await dialog.getByRole('button', { name: `选择${spare}` }).click();
    await expect(slot(`队伍一${owner}战法2：${spare}`)).toBeVisible();
    await expect(dialog).toHaveCount(0);

    await drag(page, signatureCard, slot(`队伍一${owner}战法2：${spare}`));
    await expect(slot(`队伍一${owner}战法2：${spare}`)).toBeVisible();
    await drag(page, signatureCard, slot(`队伍一${neighbour}战法2：空`));
    await expect(slot(`队伍一${neighbour}战法2：${signature}`)).toBeVisible();

    await drag(page, slot(`队伍一${owner}战法1：${carried}`), slot(`队伍一${neighbour}战法2：${signature}`));
    await expect(slot(`队伍一${owner}战法1：${carried}`)).toBeVisible();
    await expect(slot(`队伍一${neighbour}战法2：${signature}`)).toBeVisible();
  });

  test('opens the picker from the keyboard on a filled slot', async ({ page }) => {
    await seedFullPool(page);
    const builder = page.getByRole('region', { name: '队伍编排' });
    await expect(placedHeroCards(page)).toHaveCount(9);
    const hero = await firstPlacedHero(page);

    await builder.getByRole('button', { name: `队伍一第1位武将：${hero}` }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toContainText('队伍一：选择武将');
  });

  test('fills an empty slot from the keyboard alone', async ({ page }) => {
    const heroes = HEROES.slice(0, 4);
    await seedManualLayout(page, []);
    await seedGame(page, makeGameState({ roundNumber: 1, heroes, skills: SKILLS.slice(0, 8) }), {
      set1: [],
      set2: [],
      set3: [],
    });
    const builder = page.getByRole('region', { name: '队伍编排' });
    const dialog = page.getByRole('dialog');

    await builder.getByRole('button', { name: '队伍一第1位武将：空' }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toContainText('队伍一：选择武将');
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: `选择${heroes[0]}` })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(builder.getByRole('button', { name: `队伍一第1位武将：${heroes[0]}` })).toBeFocused();
    await expect(dialog).toHaveCount(0);
  });

  test('fills the empty slots and stays in manual mode', async ({ page }) => {
    await seedFullPool(page);
    const builder = page.getByRole('region', { name: '队伍编排' });
    await expect(placedHeroCards(page)).toHaveCount(9);
    const hero = await firstPlacedHero(page);
    await builder.getByRole('button', { name: `队伍一第1位武将：${hero}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: '移回当前阵容' }).click();
    await expect(placedHeroCards(page)).toHaveCount(8);

    await builder.getByRole('button', { name: '自动分配剩余格子' }).click();
    await expect(placedHeroCards(page)).toHaveCount(9);
    await expect(builder.getByText('已手动调整')).toBeVisible();
    await expect(builder.getByRole('button', { name: '队伍一第1位武将：空' })).toHaveCount(0);
  });

  test('marks cards the lineup model has not seen and leaves them out of the support ranking', async ({ page }) => {
    const roster = HEROES.slice(0, 4);
    const skills = SKILLS.slice(0, 8);
    const offered = HEROES.slice(4, 13);
    const candidates = HEROES.slice(13);
    const seen = new Set([...roster.slice(0, 3), ...skills.slice(0, 7), ...offered.slice(0, 5), ...candidates]);
    const unlessSeen = (name, id) => (seen.has(name) ? name : `unseen ${id}`);
    await page.route('**/game-data/lineup_model.json', (route) =>
      route.fulfill({
        json: {
          ...lineupModel,
          heroes: lineupModel.heroes.map(unlessSeen),
          skills: lineupModel.skills.map(unlessSeen),
        },
      })
    );
    await seedGame(page, makeGameState({ roundNumber: 1, heroes: roster, skills }), {
      set1: offered.slice(0, 3),
      set2: offered.slice(3, 6),
      set3: offered.slice(6),
    });

    const builder = page.getByRole('region', { name: '队伍编排' });
    const mark = page.getByLabel('模型没见过的卡');
    await expect(placedHeroCards(page)).toHaveCount(4);
    await expect(placedSkills(page)).toHaveCount(8);
    await expect(builder.locator('button').filter({ has: mark })).toHaveCount(2);
    await expect(builder.getByRole('button', { name: `武将：${roster[3]}` }).filter({ has: mark })).toBeVisible();
    await expect(builder.getByTestId(`team-slot-skill-${skills[7]}`).filter({ has: mark })).toBeVisible();
    await expect(builder.getByRole('note')).toContainText('按一张普通的未知卡估算');

    const sets = page.getByTestId('analysis-set-card');
    await expect(sets.nth(1).getByTestId('option-unknown-cards')).toHaveText(
      `模型没见过${offered[5]}，按未知卡估算`,
      { timeout: 60000 }
    );
    await expect(sets.nth(2).getByTestId('option-unknown-cards')).toHaveText(
      `模型没见过${offered.slice(6).join('、')}，按未知卡估算`
    );
    await expect(sets.nth(0).getByTestId('option-unknown-cards')).toHaveCount(0);

    await page.getByRole('button', { name: '推荐支援武将' }).click();
    const dialog = page.getByRole('dialog', { name: '推荐支援武将' });
    await expect(dialog.getByText('推荐武将：')).toBeVisible({ timeout: 60000 });
    expect((await dialog.getByTestId('support-candidate').allTextContents()).sort()).toEqual(
      [...candidates].sort()
    );
  });

  test('shows 评分 as 100 times the strength the model gives the team, rounded', async ({ page }) => {
    const cards = ({ team }) => team.flat(2);
    const fraction = ({ strength }) => (100 * strength) % 1;
    const placeable = parity.teams.filter(({ team }) =>
      team.every(
        ([hero, skills]) =>
          database.heroes[hero] &&
          skills.every((skill) => database.skills[skill] && skill !== database.heroes[hero].skill)
      )
    );
    const roundedUp = placeable.find((entry) => fraction(entry) > 0.6);
    const roundedDown = placeable.find(
      (entry) => fraction(entry) < 0.4 && !cards(entry).some((card) => cards(roundedUp).includes(card))
    );
    const teams = [roundedUp, roundedDown].map(({ team }) => team);
    await seedManualLayout(
      page,
      teams.map((team) => team.map(([hero, skills]) => ({ hero, skills })))
    );
    await seedGame(
      page,
      makeGameState({
        roundNumber: 10,
        heroes: teams.flatMap((team) => team.map(([hero]) => hero)),
        skills: teams.flatMap((team) => team.flatMap(([, skills]) => skills)),
      }),
      { set1: [], set2: [], set3: [] }
    );

    const builder = page.getByRole('region', { name: '队伍编排' });
    await expect(placedHeroCards(page)).toHaveCount(6);
    await expect(placedSkills(page)).toHaveCount(12);
    await expect(builder.getByTestId('team-builder-team-1').getByText(/^评分 /)).toHaveText(
      `评分 ${Math.ceil(100 * roundedUp.strength)}`
    );
    await expect(builder.getByTestId('team-builder-team-2').getByText(/^评分 /)).toHaveText(
      `评分 ${Math.floor(100 * roundedDown.strength)}`
    );
  });

  test('uses the slot picker on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedFullPool(page);
    const builder = page.getByRole('region', { name: '队伍编排' });
    await expect(placedHeroCards(page)).toHaveCount(9);
    const hero = await firstPlacedHero(page);
    await builder.getByRole('button', { name: `队伍一第1位武将：${hero}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: '移回当前阵容' }).click();
    await builder.getByRole('button', { name: '队伍一第1位武将：空' }).click();
    await page.getByRole('dialog').getByRole('button', { name: `选择${hero}` }).click();
    await expect(builder.getByRole('button', { name: `队伍一第1位武将：${hero}` })).toBeVisible();
  });

  test('keeps a support card in 当前阵容 undraggable and places it through the slot picker', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const heroes = HEROES.slice(0, 4);
    const [placed, ordinary] = heroes;
    const supportHero = HEROES[4];
    const [carried] = SKILLS;
    const supportSkill = SKILLS[8];
    await seedManualLayout(page, [[{ hero: placed, skills: [carried, null] }]]);
    await seedGame(
      page,
      {
        ...makeGameState({ roundNumber: 1, heroes, skills: SKILLS.slice(0, 8) }),
        support_hero: supportHero,
        support_skills: [supportSkill],
      },
      { set1: [], set2: [], set3: [] }
    );
    const builder = page.getByRole('region', { name: '队伍编排' });
    const roster = page.getByRole('region', { name: '当前阵容' });
    const emptyHero = builder.getByRole('button', { name: '队伍一第2位武将：空' });
    const emptySkill = builder.getByRole('button', { name: `队伍一${placed}战法2：空` });

    await drag(page, roster.getByTestId(`game-card-hero-${supportHero}`), emptyHero);
    await expect(emptyHero).toBeVisible();
    await drag(page, roster.getByTestId(`game-card-tactic-${supportSkill}`), emptySkill);
    await expect(emptySkill).toBeVisible();
    await drag(page, roster.getByTestId(`game-card-hero-${ordinary}`), emptyHero);
    await expect(builder.getByRole('button', { name: `队伍一第2位武将：${ordinary}` })).toBeVisible();
    await expect(placedHeroCards(page)).toHaveCount(2);
    await expect(placedSkills(page)).toHaveCount(1);

    await builder.getByRole('button', { name: '队伍一第3位武将：空' }).click();
    await page.getByRole('dialog').getByRole('button', { name: `选择${supportHero}` }).click();
    await expect(builder.getByRole('button', { name: `队伍一第3位武将：${supportHero}` })).toBeVisible();
  });
});
