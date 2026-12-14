import { readFile } from 'node:fs/promises';
import { onRequest } from './mcp.js';

const endpoint = 'https://test.pages.dev/api/mcp';
const env = {
  ASSETS: {
    async fetch(request) {
      const { pathname } = new URL(request.url);
      return new Response(await readFile(new URL(`../../public${pathname}`, import.meta.url)));
    },
  },
};

const post = (message, headers = {}) =>
  onRequest({
    env,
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
  expect(tools.map(({ name }) => name)).toEqual(expect.arrayContaining(['open_picker', 'find_cards', 'pick_set']));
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
