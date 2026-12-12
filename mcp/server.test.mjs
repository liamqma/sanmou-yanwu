import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SERVER = fileURLToPath(new URL('./dist/server.mjs', import.meta.url));
const TOLERANCE = 1e-3;
const TOOLS = ['pick_set', 'best_lineup', 'score_teams', 'simulate_battle', 'simulate_common', 'find_cards', 'open_picker'];
const HELLO = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'whole-flow-test', version: '0' } };

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const parity = read('../web/src/services/__tests__/fixtures/lineupParity.json');
const database = read('../web/public/game-data/database.json');
const commonTeams = read('../web/public/game-data/common_teams.json');

const inDatabase = (heroes, skills) =>
  heroes.every((name) => name in database.heroes) && skills.every((name) => name in database.skills);
const textOf = (result) => result.content.map((block) => block.text).join('\n');
const dataOf = (result) => result._meta['com.sanmouyanwu/data'];
const assertClose = (actual, expected) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, index) =>
    assert.ok(Math.abs(value - expected[index]) < TOLERANCE, `${value} is not within ${TOLERANCE} of ${expected[index]}`)
  );
};

const overStdio = (...flags) => {
  const child = spawn(process.execPath, [SERVER, ...flags], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  let nextId = 0;
  createInterface({ input: child.stdout }).on('line', (line) => {
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  });
  const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  return {
    request: (method, params) =>
      new Promise((resolve) => {
        const id = ++nextId;
        waiting.set(id, resolve);
        send({ id, method, params });
      }),
    notify: (method) => send({ method }),
    stop: async () => {
      child.stdin.end();
      const [code] = await once(child, 'exit');
      return code;
    },
  };
};

const overHttp = async () => {
  const child = spawn(process.execPath, [SERVER, '--http', '0'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let url = '';
  for await (const line of createInterface({ input: child.stderr })) {
    url = line.match(/http:\S+/)?.[0] ?? '';
    if (url) break;
  }
  let nextId = 0;
  const post = (body, headers = {}) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
      body: JSON.stringify(body),
    });
  return {
    url,
    post,
    request: async (method, params) => (await post({ jsonrpc: '2.0', id: ++nextId, method, params })).json(),
    stop: async () => {
      child.kill();
      await once(child, 'exit');
    },
  };
};

const call = async (client, name, input) => {
  const reply = await client.request('tools/call', { name, arguments: input });
  assert.ok(reply.result, JSON.stringify(reply.error));
  assert.deepEqual(Object.keys(reply.result).filter((key) => key !== 'isError' && key !== '_meta'), ['content']);
  return reply.result;
};

test('a chat host over stdio gets the picks, lineups and scores of the lineup model', { timeout: 120_000 }, async () => {
  const picks = ['hero', 'skill'].map((kind) =>
    parity.picks.find(
      (fixture) =>
        fixture.kind === kind &&
        inDatabase(
          kind === 'hero' ? [...fixture.heroes, ...fixture.options.flat()] : fixture.heroes,
          kind === 'skill' ? [...fixture.skills, ...fixture.options.flat()] : fixture.skills
        )
    )
  );
  const [{ restarts, deepen }] = picks;
  assert.ok(picks.every((fixture) => fixture.restarts === restarts && fixture.deepen === deepen));
  const client = overStdio('--restarts', String(restarts), '--deepen', String(deepen));
  try {
    const { result: hello } = await client.request('initialize', HELLO);
    assert.equal(hello.protocolVersion, HELLO.protocolVersion);
    assert.deepEqual(hello.capabilities, { tools: {}, resources: {} });
    client.notify('notifications/initialized');

    const { result: listed } = await client.request('tools/list');
    assert.deepEqual(listed.tools.map((tool) => tool.name), TOOLS);

    assert.equal((await client.request('server/discover', {})).error.code, -32601);

    for (const fixture of picks) {
      const { kind, heroes, skills, options } = fixture;
      const result = await call(client, 'pick_set', { kind, heroes, skills, options });
      assert.ok(!result.isError, textOf(result));
      const scores = dataOf(result).options.map((option) => option.score);
      assertClose(scores, fixture.deepened);
      const best = scores.indexOf(Math.max(...scores));
      assert.equal(dataOf(result).recommended, best);
      assert.ok(textOf(result).startsWith(`推荐第 ${best + 1} 组：${options[best].join('、')}。`), textOf(result));
    }

    const [pick] = picks;
    const level = await call(client, 'pick_set', { ...pick, options: [pick.options[0], pick.options[0]] });
    assert.ok(textOf(level).startsWith('第 1、2 组总分持平'), textOf(level));

    const cut = pick.heroes.find((name) => name.length > 1 && !(name.slice(0, -1) in database.heroes));
    const misspelt = await call(client, 'pick_set', {
      ...pick,
      heroes: pick.heroes.map((name) => (name === cut ? name.slice(0, -1) : name)),
    });
    assert.equal(misspelt.isError, true);
    assert.ok(textOf(misspelt).includes(cut), textOf(misspelt));

    const innate = Object.fromEntries(Object.entries(database.heroes).map(([name, hero]) => [name, hero.skill]));
    const teams = parity.teams
      .filter(({ team }) => {
        const heroes = team.map(([hero]) => hero);
        const skills = team.flatMap(([, carried]) => carried);
        return (
          [...heroes, ...skills].every(Boolean) &&
          new Set(heroes).size === heroes.length &&
          new Set(skills).size === skills.length &&
          inDatabase(heroes, skills) &&
          team.every(([hero, carried]) => !carried.includes(innate[hero]))
        );
      })
      .slice(0, 3);
    assert.equal(teams.length, 3);
    for (const { team, strength } of teams) {
      const result = await call(client, 'score_teams', {
        teams: [{ heroes: team.map(([name, carried]) => ({ name, skills: carried })) }],
      });
      assert.ok(!result.isError, textOf(result));
      const [scored] = dataOf(result).strengths;
      assertClose([scored], [strength]);
      assert.ok(textOf(result).startsWith(`队伍一 评分 ${Math.round(scored * 100)}：`), textOf(result));
    }

    const pool = parity.lineups.find((fixture) => inDatabase(fixture.heroes, fixture.skills));
    const lineup = await call(client, 'best_lineup', { heroes: pool.heroes, skills: pool.skills });
    assert.ok(!lineup.isError, textOf(lineup));
    assert.ok(dataOf(lineup).score > pool.score - TOLERANCE);
    const placed = dataOf(lineup).teams.flatMap((team) => team.heroes).filter(Boolean);
    assert.equal(new Set(placed).size, placed.length);
    assert.equal(placed.length, Math.min(new Set(pool.heroes).size, 9));
    assert.ok(placed.every((name) => pool.heroes.includes(name)));
    assert.ok(textOf(lineup).startsWith('模型排出的阵容：\n'), textOf(lineup));
    dataOf(lineup).teams.forEach((team, index) => {
      const label = `队伍${'一二三'[index]}`;
      const line = team.heroes.some(Boolean) ? `${label} 评分 ${Math.round(team.strength * 100)}：` : `${label}：空`;
      assert.ok(textOf(lineup).includes(`\n${line}`), textOf(lineup));
    });
  } finally {
    assert.equal(await client.stop(), 0);
  }
});

test('a chat host over HTTP gets the simulator, the card search and the picker view', { timeout: 120_000 }, async () => {
  const client = await overHttp();
  try {
    const { result: hello } = await client.request('initialize', { ...HELLO, protocolVersion: '2099-01-01' });
    assert.equal(hello.protocolVersion, '2025-11-25');
    assert.equal((await client.post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
    assert.equal((await fetch(client.url)).status, 405);
    assert.equal((await client.post(HELLO, { Origin: 'https://example.com' })).status, 403);

    const modern = await client.post(
      { jsonrpc: '2.0', id: 1, method: 'server/discover', params: {} },
      { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'server/discover' }
    );
    assert.equal(modern.status, 400);
    assert.equal((await modern.json()).error.code, -32000);

    const [build] = commonTeams.teams[0].builds;
    const withRed = (red) => ({ ...build, heroes: build.heroes.map((hero) => ({ ...hero, red })) });
    const mirror = await call(client, 'simulate_battle', { mine: build, theirs: build });
    assert.ok(!mirror.isError, textOf(mirror));
    assert.equal(dataOf(mirror).winRate, 0.5);
    assert.ok(textOf(mirror).startsWith(`我方胜率 50%：模拟 ${dataOf(mirror).battles} 场，`), textOf(mirror));

    const listed = await call(client, 'simulate_battle', { mine: withRed(5), common: 1 });
    const written = await call(client, 'simulate_battle', { mine: withRed(5), theirs: build });
    assert.deepEqual(dataOf(listed), dataOf(written));

    const stronger = await call(client, 'simulate_battle', { mine: withRed(5), theirs: withRed(0) });
    const weaker = await call(client, 'simulate_battle', { mine: withRed(0), theirs: withRed(5) });
    assert.ok(dataOf(stronger).winRate > 0.5, textOf(stronger));
    assert.ok(Math.abs(dataOf(stronger).winRate + dataOf(weaker).winRate - 1) < 1e-9);
    assert.deepEqual(
      dataOf(stronger).mine.map((hero) => hero.name).sort(),
      build.heroes.map((hero) => hero.name).sort()
    );

    const crowded = await call(client, 'simulate_battle', {
      mine: { ...build, heroes: build.heroes.map((hero) => ({ ...hero, skills: build.heroes[0].skills })) },
      theirs: build,
    });
    assert.equal(crowded.isError, true);
    assert.ok(textOf(crowded).includes(`${build.heroes[0].skills.join('、')}出现了不止一次`), textOf(crowded));

    const [name] = Object.keys(database.heroes);
    const found = await call(client, 'find_cards', { queries: [name, name.slice(0, 1)], kind: 'hero' });
    assert.deepEqual(dataOf(found).results[0].cards, [{ kind: 'hero', name }]);
    assert.ok(dataOf(found).results[1].cards.some((card) => card.name === name));
    assert.ok(textOf(found).startsWith(`查「${name}」：\n【武将】${name}（`), textOf(found));
    assert.ok(textOf(found).includes(database.skills[database.heroes[name].skill].desc));

    const { result: listedTools } = await client.request('tools/list');
    const picker = listedTools.tools.find((tool) => tool.name === 'open_picker');
    const { resourceUri } = picker._meta.ui;
    assert.equal(picker._meta['ui/resourceUri'], resourceUri);
    const { result: resources } = await client.request('resources/list');
    assert.deepEqual(resources.resources.map((resource) => resource.uri), [resourceUri]);
    const { result: view } = await client.request('resources/read', { uri: resourceUri });
    const [content] = view.contents;
    assert.equal(content.mimeType, 'text/html;profile=mcp-app');
    assert.deepEqual(content._meta.ui.csp.resourceDomains, ['https://sanmouyanwu.com']);
    const embedded = JSON.parse(content.text.match(/<script type="application\/json" id="picker-data">([\s\S]*?)<\/script>/)[1]);
    assert.equal(embedded.tool, 'pick_set');
    assert.deepEqual(embedded.heroes.map(([card]) => card), Object.keys(database.heroes));
    assert.deepEqual(embedded.skills.map(([card]) => card), Object.keys(database.skills));

    const opened = await call(client, 'open_picker', { kind: 'hero', heroes: [name, `${name}甲`] });
    assert.ok(textOf(opened).includes(`${name}甲`), textOf(opened));
    assert.equal((await client.request('resources/read', { uri: 'ui://yanwu/missing.html' })).error.code, -32002);
  } finally {
    await client.stop();
  }
});
