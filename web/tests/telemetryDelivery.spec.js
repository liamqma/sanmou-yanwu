const { test, expect } = require('@playwright/test');
const { catalogVersion } = require('../src/catalogVersion.js');
const { onRequestPost } = require('../functions/api/telemetry/rounds.js');
const { database, seedGame, makeGameState, fixtureHeroes, fixtureSkills } = require('./helpers');

const ROUNDS_ENDPOINT = '**/api/telemetry/rounds';
const TELEMETRY_FILE = '**/game-data/telemetry_data.json';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const startingHeroes = fixtureHeroes.slice(0, 4);
const startingSkills = fixtureSkills.slice(0, 8);
const offeredHeroes = fixtureHeroes.slice(4, 13);
const offeredSkills = fixtureSkills.slice(8, 17);

const json = (status, body) => (route) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const stored = (route, events) =>
  json(200, { ok: true, accepted: events.length, duplicates: 0 })(route);
const staticPage = (route) =>
  route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: '<!doctype html><title>演武参谋</title><div id="root"></div>',
  });
const refused = (route) => route.abort();
const unanswered = () => {};

const collectPosts = async (page, answers = []) => {
  const posts = [];
  let attempts = 0;
  await page.route(ROUNDS_ENDPOINT, async (route) => {
    const answer = answers[attempts] ?? stored;
    attempts += 1;
    const { events } = route.request().postDataJSON();
    await answer(route, events);
    posts.push(events);
  });
  return posts;
};

const roundNumbers = (posts) => posts.map((events) => events.map((event) => event.round_number));

const enter = async (page, label, cards) => {
  const search = page.getByLabel(label);
  for (const card of cards) {
    await search.fill(card);
    await page.getByRole('option', { name: card, exact: true }).click();
  }
};

const offerHeroes = (page) => enter(page, '输入武将名或拼音搜索武将', offeredHeroes);
const offerSkills = (page) => enter(page, '输入战法名或拼音搜索战法', offeredSkills);

const startAtRoundOne = (page) =>
  seedGame(page, makeGameState({ roundNumber: 1, heroes: startingHeroes, skills: startingSkills }), {
    set1: offeredHeroes.slice(0, 3),
    set2: offeredHeroes.slice(3, 6),
    set3: offeredHeroes.slice(6, 9),
  });

const startFromSetup = async (page) => {
  await enter(page, '输入武将名或拼音...', startingHeroes);
  await enter(page, '输入战法名或拼音...', startingSkills);
  await page.getByRole('button', { name: '开始对局' }).click();
  await offerHeroes(page);
};

const confirmFirstSet = async (page) => {
  await expect(page.getByText('推荐：第')).toBeVisible({ timeout: 60000 });
  await page.getByRole('button', { name: '选择本组' }).first().click();
  await page.getByRole('button', { name: '确认选择并进入下一轮' }).click();
};

const expectRoundWithoutError = async (page, roundNumber) => {
  await expect(page.getByRole('heading', { level: 1, name: `第 ${roundNumber} 轮` })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
};

test('an OK answer removes a queued pick only when its JSON says ok: true', async ({ page }) => {
  const posts = await collectPosts(page, [staticPage, json(200, { ok: false })]);

  await startAtRoundOne(page);
  await confirmFirstSet(page);
  await expect.poll(() => posts.length).toBe(1);

  await page.reload();
  await expect.poll(() => posts.length, { timeout: 30000 }).toBe(2);

  await page.reload();
  await expect.poll(() => posts.length, { timeout: 30000 }).toBe(3);

  await offerSkills(page);
  await confirmFirstSet(page);
  await expect.poll(() => posts.length).toBe(4);

  expect(roundNumbers(posts)).toEqual([[1], [1], [1], [2]]);
  expect(posts[1]).toEqual(posts[0]);
  expect(posts[2]).toEqual(posts[0]);
});

for (const status of [400, 413, 422]) {
  test(`a ${status} answer drops the batch it was sent and the pick queued behind it is posted alone`, async ({ page }) => {
    const secondPickConfirmed = Promise.withResolvers();
    const posts = await collectPosts(page, [
      async (route) => {
        await secondPickConfirmed.promise;
        await json(status, { ok: false, error: 'rejected' })(route);
      },
      stored,
    ]);

    await startAtRoundOne(page);
    await confirmFirstSet(page);
    await offerSkills(page);
    await confirmFirstSet(page);
    await expectRoundWithoutError(page, 3);
    secondPickConfirmed.resolve();
    await expect.poll(() => posts.length).toBe(2);

    expect(roundNumbers(posts)).toEqual([[1], [2]]);
  });
}

test('a refused connection and a 503 answer keep picks queued in the order they were made', async ({ page }) => {
  const posts = await collectPosts(page, [
    refused,
    json(503, { ok: false, error: 'telemetry storage unavailable' }),
    stored,
  ]);

  await startAtRoundOne(page);
  await confirmFirstSet(page);
  await offerSkills(page);
  await confirmFirstSet(page);
  await expect.poll(() => posts.length).toBe(2);

  await page.reload();
  await expect.poll(() => posts.length, { timeout: 30000 }).toBe(3);

  expect(roundNumbers(posts)).toEqual([[1], [1, 2], [1, 2]]);
  expect(posts[1][0]).toEqual(posts[0][0]);
  expect(posts[2]).toEqual(posts[1]);
});

for (const [outcome, answer] of [
  ['are never answered', unanswered],
  ['are refused', refused],
]) {
  test(`a round is recommended and its pick confirmed when telemetry requests ${outcome}`, async ({ page }) => {
    let fileRequests = 0;
    await page.route(TELEMETRY_FILE, (route) => {
      fileRequests += 1;
      return answer(route);
    });
    const posts = await collectPosts(page, [answer]);

    await startAtRoundOne(page);
    await confirmFirstSet(page);

    await expectRoundWithoutError(page, 2);
    await expect.poll(() => posts.length).toBe(1);
    expect(fileRequests).toBeGreaterThan(0);
  });
}

const unusableStorage = {
  'cannot be opened': () => {
    for (const name of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, name, {
        get() {
          throw new DOMException('Access is denied for this document.', 'SecurityError');
        },
      });
    }
  },
  'refuses every write': () => {
    Storage.prototype.setItem = () => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    };
  },
};

for (const [state, breakStorage] of Object.entries(unusableStorage)) {
  test(`a pick is confirmed without a page error when browser storage ${state}`, async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await collectPosts(page);
    await page.addInitScript(breakStorage);

    await page.goto('/');
    await startFromSetup(page);
    await confirmFirstSet(page);

    await expectRoundWithoutError(page, 2);
    expect(pageErrors).toEqual([]);
  });
}

test('every pick of a game carries one session id and a new game in the same tab gets another', async ({ page }) => {
  const posts = await collectPosts(page);
  const sessions = () => [
    ...new Map(posts.flat().map((event) => [event.event_id, event.session_id])).values(),
  ];

  await startAtRoundOne(page);
  await confirmFirstSet(page);
  await expect.poll(() => sessions().length).toBe(1);

  await page.reload();
  await offerSkills(page);
  await confirmFirstSet(page);
  await expect.poll(() => sessions().length).toBe(2);

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await startFromSetup(page);
  await confirmFirstSet(page);
  await expect.poll(() => sessions().length).toBe(3);

  const [firstPick, secondPick, newGamePick] = sessions();
  expect(firstPick).toMatch(UUID);
  expect(secondPick).toBe(firstPick);
  expect(newGamePick).toMatch(UUID);
  expect(newGamePick).not.toBe(firstPick);
});

test('the Function stores the selected season and shipped catalog hash on confirmed picks', async ({ page }) => {
  const rows = [];
  const exchanges = [];
  const telemetryDatabase = {
    prepare: () => ({ bind: (...values) => values }),
    batch: async (statements) =>
      statements.map((values) => {
        rows.push(values);
        return { meta: { changes: 1 } };
      }),
  };
  await page.route(ROUNDS_ENDPOINT, async (route) => {
    const request = route.request();
    const response = await onRequestPost({
      request: new Request(request.url(), {
        method: request.method(),
        headers: { 'content-type': request.headers()['content-type'] },
        body: request.postData(),
      }),
      env: { TELEMETRY_DB: telemetryDatabase },
    });
    const body = await response.text();
    exchanges.push({
      catalogVersions: request.postDataJSON().events.map((event) => event.catalog_version),
      status: response.status,
      answer: JSON.parse(body),
    });
    await route.fulfill({ status: response.status, contentType: 'application/json', body });
  });

  await page.goto('/');
  await page.getByRole('combobox', { name: '当前赛季' }).click();
  await page.getByRole('option', { name: '赛季 16', exact: true }).click();
  await startFromSetup(page);
  expect(rows).toHaveLength(0);
  await confirmFirstSet(page);

  await expect
    .poll(() => exchanges)
    .toEqual([
      {
        catalogVersions: [catalogVersion(database)],
        status: 200,
        answer: { ok: true, accepted: 1, duplicates: 0 },
      },
    ]);
  expect(rows).toHaveLength(1);
  expect(JSON.parse(rows[0][8])).toEqual({ season: 16, heroes: startingHeroes, skills: startingSkills });
  await page.reload();
  await offerSkills(page);
  await confirmFirstSet(page);
  await expect.poll(() => rows.length).toBe(2);
  expect(JSON.parse(rows[1][8]).season).toBe(16);
});
