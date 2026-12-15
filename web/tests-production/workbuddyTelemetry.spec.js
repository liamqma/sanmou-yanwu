const { test, expect } = require('@playwright/test');
const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { resolve } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { buffer } = require('node:stream/consumers');
const { onRequestPost } = require('../functions/api/telemetry/rounds.js');
const { catalogVersion } = require('../src/catalogVersion.js');
const { database, fixtureHeroes, fixtureSkills } = require('../tests/helpers');

const scorer = resolve(__dirname, '../build/mcp/score.mjs');
const migration = resolve(__dirname, '../migrations/0004_round_telemetry_rounds_10_reset.sql');

function score(port, mode, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, [scorer, mode, '--chat'], {
      env: { ...process.env, YANWU_TELEMETRY_PORT: String(port) },
    }, (error, stdout) => error ? reject(error) : resolve(stdout));
    child.stdin.end(JSON.stringify(input));
  });
}

test('WorkBuddy records the actual pick, season and support at confirmation once per round', async ({ page }) => {
  expect(readFileSync(scorer, 'utf8').includes('https://sanmouyanwu.com')).toBe(false);
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(migration, 'utf8'));
  const rows = () => db.prepare('SELECT * FROM round_telemetry ORDER BY round_number').all();
  const env = {
    TELEMETRY_DB: {
      prepare: sql => ({ bind: (...values) => () => db.prepare(sql).run(...values) }),
      batch: statements => statements.map(run => ({ meta: run() })),
    },
  };
  const responses = [];
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/api/telemetry/rounds') return res.writeHead(404).end();
    const request = new Request('http://127.0.0.1' + req.url, {
      method: req.method, headers: req.headers, body: await buffer(req),
    });
    const response = await onRequestPost({ request, env });
    const body = await response.json();
    responses.push(body);
    res.writeHead(response.status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const { port } = server.address();
    const messages = [];
    await page.exposeFunction('sendPrompt', message => { messages.push(message); });
    const submitted = (index, prefix) => {
      const message = messages[index];
      expect(message.length).toBeLessThanOrEqual(500);
      expect(message.startsWith(prefix)).toBe(true);
      return JSON.parse(message.slice(prefix.length));
    };
    const button = name => page.getByRole('button', { name, exact: true });
    const pick = async reply => {
      const recommended = Number(reply.match(/推荐第\s*(\d)\s*组/)[1]) - 1;
      const actual = (recommended + 1) % 3;
      await page.setContent(reply.match(/<style>[\s\S]*<\/script>/)[0]);
      await button('选第' + (actual + 1) + '组').click();
      return { recommended_index: recommended, chosen_index: actual };
    };
    const heroes = fixtureHeroes.slice(0, 12);
    const skills = fixtureSkills.slice(0, 23);
    const support = { hero: fixtureHeroes[18], skills: fixtureSkills.slice(32, 34) };
    const options = [fixtureHeroes.slice(12, 14), fixtureHeroes.slice(14, 16), fixtureHeroes.slice(16, 18)];
    const session = randomUUID();
    const model = require('../build/game-data/lineup_model.json').version;
    const ninth = await score(port, '--round', {
      session, season: 16, round: 9, kind: 'hero', heroes, skills, options, support, locks: [[], [], []],
    });
    expect(responses).toEqual([]);
    expect(rows()).toEqual([]);
    const first = await pick(ninth);
    await button('下一赛季').click();
    await expect(page.getByLabel('当前赛季')).toHaveValue('17');
    await button('支援战法 ' + support.skills.join('、')).click();
    await button(support.skills[0] + ' ×').click();
    await button('返回选牌').click();
    const tactics = [fixtureSkills.slice(23, 26), fixtureSkills.slice(26, 29), fixtureSkills.slice(29, 32)];
    for (const tactic of tactics.flat()) await button(tactic).click();
    await button('提交三组，获取推荐').click();
    await expect.poll(() => messages.length).toBe(1);
    const next = submitted(0, '演武选牌 ');
    expect(next).toMatchObject({ season: 17, round: 10, draft: expect.any(String) });
    expect(next.previous.split('/')).toEqual([
      session, expect.stringMatching(/^[\w-]{32}$/), expect.stringMatching(/^[a-f0-9]{12}$/),
      expect.stringMatching(/^\d+$/), '16', String(first.chosen_index), support.hero,
      support.skills.join(' '), ...options.map(group => group.join(' ')),
    ]);
    const tenth = await score(port, '--round', next);
    const accepted = { ok: true, accepted: 1, duplicates: 0 };
    expect(responses).toEqual([accepted]);
    expect(rows()).toHaveLength(1);
    const [heroPick] = rows();
    expect(heroPick).toMatchObject({
      ...first, round_number: 9, round_type: 'hero', catalog_version: catalogVersion(database),
      session_id: session, model_version: model,
    });
    expect(JSON.parse(heroPick.pool_before_json)).toEqual({
      season: 16, heroes, skills, hero_support: support.hero, skills_support: support.skills,
    });
    expect(JSON.parse(heroPick.offered_sets_json)).toEqual(options);

    await page.setContent(tenth.match(/<style>[\s\S]*<\/script>/)[0]);
    await button('修改候选').click();
    await button('提交三组，获取推荐').click();
    await expect.poll(() => messages.length).toBe(2);
    const revised = submitted(1, '演武选牌 ');
    expect(revised).toMatchObject({ season: 17, session: heroPick.session_id, round: 10 });
    const second = await pick(await score(port, '--round', revised));
    expect(responses).toEqual([accepted]);
    await expect.poll(() => messages.length).toBe(3);
    const end = submitted(2, '演武结束 ');
    await score(port, '--lineup', end);
    expect(responses).toEqual([accepted, accepted]);
    const recorded = rows();
    expect(recorded).toHaveLength(2);
    const skillPick = recorded[1];
    expect(skillPick).toMatchObject({
      ...second, round_number: 10, round_type: 'skill', session_id: session, model_version: model,
    });
    expect(JSON.parse(skillPick.pool_before_json)).toEqual({
      season: 17, heroes: heroes.concat(options[first.chosen_index]), skills,
      hero_support: support.hero, skills_support: support.skills.slice(1),
    });
    expect(JSON.parse(skillPick.offered_sets_json)).toEqual(tactics);
    await score(port, '--lineup', end);
    expect(responses).toEqual([accepted, accepted, { ok: true, accepted: 0, duplicates: 1 }]);
    expect(rows()).toEqual(recorded);
  } finally {
    server.close();
    db.close();
  }
});
