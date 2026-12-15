import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preferenceSnapshot } from '../../scripts/preferenceSnapshot.mjs';
import { normalizePreferenceForDisplay, predictPlayerPreference } from '../../src/services/preferenceModel';
import { onRequest } from './mcp.js';

const endpoint = 'https://test.pages.dev/api/mcp';
const game = fileURLToPath(new URL('../../public/game-data', import.meta.url));
const assets = directory => ({
  ASSETS: {
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === '/mcp/preference.json') return Response.json(await preferenceSnapshot(directory));
      return new Response(await readFile(new URL(`../../public${pathname}`, import.meta.url)));
    },
  },
});
const env = assets(game);

const post = (message, headers = {}, bindings = env) =>
  onRequest({
    env: bindings,
    request: new Request(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
      body: JSON.stringify({ jsonrpc: '2.0', ...message }),
    }),
  });

const rpc = async (method, params = {}) => {
  const response = await post({ id: 1, method, params });
  expect(response.status).toBe(200);
  const reply = await response.json();
  expect(reply).toMatchObject({ jsonrpc: '2.0', id: 1, result: expect.any(Object) });
  return reply.result;
};

const call = (name, args) => rpc('tools/call', { name, arguments: args });

test('an MCP client can discover the picker and read its interactive card catalog', async () => {
  const hello = await rpc('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'yanwu-test', version: '1' },
  });
  expect(hello).toMatchObject({ protocolVersion: '2025-06-18', capabilities: { tools: {}, resources: {} } });
  const ready = await post({ method: 'notifications/initialized' });
  expect(ready.status).toBe(202);

  const { tools } = await rpc('tools/list');
  expect(tools.map(({ name }) => name)).toEqual(expect.arrayContaining(['open_picker', 'find_cards', 'pick_set', 'player_preference']));
  expect(tools.find(tool => tool.name === 'player_preference').inputSchema)
    .toEqual(tools.find(tool => tool.name === 'pick_set').inputSchema);
  const picker = tools.find(({ name }) => name === 'open_picker');
  const uri = picker._meta.ui.resourceUri;
  expect(uri).toMatch(/^ui:\/\//);
  const opened = await call(picker.name, { kind: 'hero' });
  expect(opened.isError).not.toBe(true);
  expect(opened.content[0]).toMatchObject({ type: 'text', text: expect.any(String) });

  const { contents: [view] } = await rpc('resources/read', { uri });
  expect(view).toMatchObject({ uri, mimeType: 'text/html;profile=mcp-app' });
  expect(view._meta.ui.csp.resourceDomains).toContain('https://sanmouyanwu.com');
  expect(view.text).toContain('刘备');
  expect(view.text).toContain('筹策夺锋');
  expect(view.text).not.toContain('携民渡江');
  expect(view.text).not.toContain('避其锐气');
  expect(view.text).toContain('ui/message');
});

test('the advisor looks up a hero and scores all three groups using the published model', async () => {
  const cards = await call('find_cards', { queries: ['刘备'] });
  expect(cards.content[0].text).toContain('刘备');
  expect(cards.content[0].text).toContain('携民渡江');
  const options = [['刘备', '关羽', '张飞'], ['曹操', '典韦', '许褚'], ['孙权', '周瑜', '陆逊']];
  const args = { kind: 'hero', heroes: [], skills: [], options };
  const pick = await call('pick_set', args);
  expect(pick.isError).not.toBe(true);
  const { scores, recommendedIndex, version } = pick.structuredContent;
  expect(scores).toHaveLength(3);
  expect(scores.every(Number.isFinite)).toBe(true);
  expect(scores[recommendedIndex]).toBe(Math.max(...scores));
  expect(version).toBeTruthy();
  for (const [index, group] of options.entries()) {
    expect(pick.content[0].text).toContain(`第 ${index + 1} 组`);
    for (const name of group) expect(pick.content[0].text).toContain(name);
  }
  const invalid = await call('pick_set', { ...args, options: [['无此武将', '关羽', '张飞'], ...options.slice(1)] });
  expect(invalid.isError).toBe(true);
});

const heroes = [['刘备', '关羽'], ['曹操', '典韦'], ['孙权', '周瑜']];
const skills = [['筹策夺锋', '久砺成锋', '保境安民'], ['随机应变', '乐不思蜀', '暗渡阴平'], ['恩威并行', '未雨绸缪', '诱敌深入']];

test('player_preference matches the site for both round types and counts planned support once', async () => {
  const telemetry = JSON.parse(await readFile(join(game, 'telemetry_data.json'), 'utf8'));
  const poolBefore = {
    heroes: ['赵云', '马超', '黄忠', '诸葛亮'], skills: ['瞋目横矛', '掠阵破军'],
    heroSupport: '张宝', skillsSupport: ['同舟共济', '运筹帷幄'],
  };
  for (const [kind, options] of [['hero', heroes], ['skill', skills]]) {
    const result = await call('player_preference', {
      kind, options,
      heroes: [...poolBefore.heroes, poolBefore.heroSupport],
      skills: [...poolBefore.skills, ...poolBefore.skillsSupport],
    });
    const prediction = predictPlayerPreference(telemetry, { roundType: kind, poolBefore, offeredSets: options });
    const percentages = normalizePreferenceForDisplay(prediction.probabilities, 100).map(p => Math.round(p * 100));
    expect(result.structuredContent).toEqual({ percentages, eventCount: telemetry.summary.event_count });
    expect(percentages.reduce((sum, value) => sum + value, 0)).toBe(100);
    expect(result.content[0].text).toContain('预估');
    percentages.forEach((p, i) => expect(result.content[0].text).toContain(`第 ${i + 1} 组 ${p}%`));
  }
});

test('player_preference skips estimates when the telemetry catalog is stale', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'mcp-telemetry-'));
  try {
    const telemetry = JSON.parse(await readFile(join(game, 'telemetry_data.json'), 'utf8'));
    await copyFile(join(game, 'database.json'), join(directory, 'database.json'));
    await writeFile(join(directory, 'telemetry_data.json'), JSON.stringify({ ...telemetry, catalog_version: '000000000000' }));
    const params = { name: 'player_preference', arguments: { kind: 'hero', options: heroes } };
    const response = await post({ id: 1, method: 'tools/call', params }, {}, assets(directory));
    const { result } = await response.json();
    expect(result.structuredContent).toEqual({ percentages: null, eventCount: 0 });
    expect(result.content[0].text).toContain('暂不可用');
  } finally {
    await rm(directory, { recursive: true });
  }
});

test('real pools and skill choices return checked inputs for scoring in the user environment', async () => {
  for (const input of [
    { kind: 'hero', heroes: ['张飞'], skills: [], options: heroes },
    { kind: 'hero', heroes: [], skills: ['避其锐气'], options: heroes },
    { kind: 'skill', heroes: [], skills: [], options: skills },
    {
      kind: 'skill', heroes: [...heroes.flat(), '张飞'],
      skills: ['风助火势', '瞋目横矛', '掠阵破军', '及锋而试', '调和阴阳', '蹈锋饮血', '践墨随敌', '机变无穷'],
      options: skills,
    },
  ]) {
    const pick = await call('pick_set', input);
    expect(pick.isError).not.toBe(true);
    expect(pick.content[0].text).toContain('远端未评分');
    expect(pick.structuredContent).toEqual({ requiresLocalScoring: true, input });
  }
});

test('picker, scorer and preference reject malformed groups and ineligible tactics', async () => {
  for (const input of [
    { kind: 'hero', options: heroes.map(group => group.slice(0, 1)) },
    { kind: 'hero', options: [[...heroes[0], '张飞'], ...heroes.slice(1)] },
    { kind: 'skill', options: skills.map(group => group.slice(0, 2)) },
    { kind: 'skill', options: [['携民渡江', '久砺成锋', '保境安民'], ...skills.slice(1)] },
    { kind: 'skill', options: [['避其锐气', '久砺成锋', '保境安民'], ...skills.slice(1)] },
  ]) {
    for (const tool of ['open_picker', 'pick_set', 'player_preference']) {
      const rejected = await call(tool, input);
      expect(rejected.isError).toBe(true);
      expect(rejected.structuredContent).toBeUndefined();
    }
  }
  for (const tool of ['pick_set', 'player_preference']) {
    const duplicate = await call(tool, { kind: 'hero', heroes: ['刘备'], options: heroes });
    expect(duplicate.isError).toBe(true);
  }
});

test('WorkBuddy can POST cross-origin but unrelated sites and GET streams are declined', async () => {
  const Origin = 'https://www.workbuddy.cn';
  const request = new Request(endpoint, {
    method: 'OPTIONS',
    headers: { Origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
  });
  const preflight = await onRequest({ request, env });
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get('Access-Control-Allow-Methods')).toContain('POST');
  const list = await post({ id: 1, method: 'tools/list' }, { Origin });
  expect(list.status).toBe(200);
  expect(list.headers.get('Access-Control-Allow-Origin')).toBe(Origin);
  const get = await onRequest({ request: new Request(endpoint), env });
  expect(get.status).toBe(405);
  const crossSite = await post({ id: 1, method: 'tools/list' }, { Origin: 'https://unrelated.example' });
  expect(crossSite.status).toBe(403);
});
