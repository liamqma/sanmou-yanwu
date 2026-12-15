import { SITE } from '../../src/seo/config';
import { candidateSkills } from '../../scripts/candidateSkills.mjs';
import { LineupScorer } from '../../src/services/lineupModel';
import { LineupEngine } from '../../src/services/lineupSearch';
import { choicePercentages } from '../../src/services/preferenceModel';

const versions = ['2025-11-25', '2025-06-18', '2025-03-26'];
const picker = { uri: 'ui://yanwu/picker.html', name: '演武三选一', mimeType: 'text/html;profile=mcp-app' };
const kind = { type: 'string', enum: ['hero', 'skill'], description: '武将 hero 或战法 skill' };
const names = (maxItems, minItems = 0) => ({
  type: 'array', items: { type: 'string', minLength: 1, maxLength: 32 }, minItems, maxItems, uniqueItems: true,
});
const groups = {
  type: 'array', minItems: 3, maxItems: 3, items: names(3, 2),
  description: '三组张数相同，每组两名或三名武将，或三个橙色普通战法。',
};
const schema = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const choiceSchema = schema({ kind, heroes: names(20), skills: names(32), options: groups }, ['kind', 'options']);
const tools = [
  {
    name: 'open_picker',
    description: '在对话中请玩家填写本轮三组候选。等待玩家提交后，调用 pick_set 推荐。',
    inputSchema: schema({ kind, options: groups }),
    _meta: { ui: { resourceUri: picker.uri }, 'ui/resourceUri': picker.uri },
  },
  {
    name: 'find_cards',
    description: '按准确卡名查询武将、自带战法和战法说明。',
    inputSchema: schema({ queries: names(9, 1) }, ['queries']),
  },
  {
    name: 'pick_set',
    description: '校验三组候选。heroes 和 skills 填全部已有卡，options 按游戏顺序填写。仅空卡池选将演示在远端评分。返回 requiresLocalScoring 时，须用已核验的配套 Node 脚本处理 input 才能得到评分。',
    inputSchema: choiceSchema,
  },
  {
    name: 'player_preference',
    description: '用网站汇总的历史选牌数据估计玩家选择倾向。heroes 和 skills 填已有卡和预计支援，每张只计一次。options 按游戏顺序填写。percentages 为三组预估百分比，数据不可用时为 null。eventCount 是全站历史选牌总次数。',
    inputSchema: choiceSchema,
  },
].map(tool => ({ ...tool, annotations: { readOnlyHint: true, openWorldHint: false } }));

const text = (value, extra = {}) => ({ content: [{ type: 'text', text: value }], ...extra });
const invalid = message => text(message, { isError: true });
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const list = (values, max, min = 0) =>
  Array.isArray(values) && values.length >= min && values.length <= max &&
  values.every(value => typeof value === 'string' && value.length > 0 && value.length <= 32) &&
  new Set(values).size === values.length;

async function asset({ env, request }, path) {
  const fetchFile = name => env.ASSETS.fetch(new Request(new URL(name, request.url)));
  let response = await fetchFile(path);
  if (response.status === 308 && path.endsWith('.html')) response = await fetchFile(path.slice(0, -5));
  if (!response.ok) throw new Error('Missing game asset');
  return response;
}

async function view(context) {
  const [template, manifest, db] = await Promise.all([
    asset(context, '/mcp/picker.html').then(r => r.text()),
    asset(context, '/game-assets/manifest.json').then(r => r.json()),
    asset(context, '/game-data/database.json').then(r => r.json()),
  ]);
  if (!template.includes('__PICKER_DATA__')) throw new Error('Missing picker');
  const cards = (items, art) => items.map(name =>
    [name, art[name]?.path ? SITE.origin + art[name].path : '']);
  const data = JSON.stringify({
    hero: cards(Object.keys(db.heroes), manifest.heroes),
    skill: cards([...candidateSkills(db)], manifest.tactics),
  });
  return {
    uri: picker.uri,
    mimeType: picker.mimeType,
    text: template.replace('__PICKER_DATA__', () => data.replaceAll('<', '\\u003c')),
    _meta: { ui: { csp: { resourceDomains: [SITE.origin] } } },
  };
}

let model;
async function loadModel(context) {
  if (model) return model;
  const [meta, weights] = await Promise.all([
    asset(context, '/game-data/lineup_model.json').then(r => r.json()),
    asset(context, '/game-data/lineup_model.bin').then(r => r.arrayBuffer()),
  ]);
  model = new LineupEngine(new LineupScorer(meta, weights));
  return model;
}

async function call(context, name, args) {
  if (!record(args)) return invalid('请提供工具参数。');
  const { kind = name === 'open_picker' ? 'hero' : undefined, options, heroes = [], skills = [], queries } = args;
  const prompt = '请在选牌面板填入本轮三组候选后发送。如果没有面板，请直接发三组卡名。';
  if (name === 'open_picker') {
    if (!['hero', 'skill'].includes(kind)) return invalid('请选择武将或战法。');
    if (options === undefined) return text(prompt);
  }
  const db = await (await asset(context, '/game-data/database.json')).json();
  if (name === 'find_cards') {
    if (!list(queries, 9, 1)) return invalid('请提供一至九个不同的卡名。');
    return text(queries.map(query => {
      const hero = Object.hasOwn(db.heroes, query) && db.heroes[query];
      const skill = hero ? hero.skill : query;
      const prefix = hero ? query + '（' + hero.camp + '·' + hero.troop + '）自带' : '';
      return Object.hasOwn(db.skills, skill) ? prefix + skill + '：' + db.skills[skill].desc : query + ' 未收录';
    }).join('\n'));
  }
  if (!['hero', 'skill'].includes(kind) || !list(heroes, 20) || !list(skills, 32) ||
      !Array.isArray(options) || options.length !== 3 ||
      !options.every(group => list(group, 3, kind === 'hero' ? 2 : 3) && group.length === options[0].length)) {
    return invalid('请填写已有卡牌和三组等长候选，每组两名或三名武将，或三个橙色普通战法。');
  }
  const allHeroes = kind === 'hero' ? heroes.concat(options.flat()) : heroes;
  const allSkills = kind === 'skill' ? skills.concat(options.flat()) : skills;
  if (new Set(allHeroes).size !== allHeroes.length || new Set(allSkills).size !== allSkills.length) {
    return invalid('已有卡和候选组中有重复卡牌。');
  }
  const unknown = [...allHeroes.filter(n => !Object.hasOwn(db.heroes, n)), ...allSkills.filter(n => !Object.hasOwn(db.skills, n))];
  if (unknown.length) return invalid('未收录的卡牌：' + unknown.join('、'));
  if (kind === 'skill') {
    const allowed = candidateSkills(db);
    if (!options.flat().every(skill => allowed.has(skill))) return invalid('候选战法只能是橙色普通战法。');
  }
  if (name === 'open_picker') return text(prompt);
  if (name === 'player_preference') {
    const snapshot = await asset(context, '/mcp/preference.json').then(r => r.json()).catch(() => null);
    const percentages = snapshot && choicePercentages(snapshot, {
      roundType: kind, poolBefore: { heroes, skills }, offeredSets: options,
    });
    if (!percentages || !Number.isSafeInteger(snapshot.eventCount) || snapshot.eventCount <= 0) {
      return text('玩家选择数据暂不可用，请跳过这项参考。', {
        structuredContent: { percentages: null, eventCount: 0 },
      });
    }
    const shares = percentages.map((value, i) => '第 ' + (i + 1) + ' 组 ' + value + '%');
    return text('按历史选牌预估，玩家选择' + shares.join('、') + '。这些比例不代表本局投票或胜率。', {
      structuredContent: { percentages, eventCount: snapshot.eventCount },
    });
  }
  if (kind === 'skill' || heroes.length || skills.length) {
    return text('候选已校验，远端未评分。请将本次完整 MCP 响应传给已核验的配套 Node 脚本。没有脚本或核验失败时，请说明无法评分。', {
      structuredContent: { requiresLocalScoring: true, input: { kind, heroes, skills, options } },
    });
  }
  const engine = await loadModel(context);
  const { deepened } = engine.pick(heroes, skills, options, kind);
  const scores = deepened.map(lineup => lineup.score);
  const best = Math.max(...scores);
  const recommendedIndex = scores.indexOf(best);
  const lines = options.map((group, i) =>
    '第 ' + (i + 1) + ' 组（' + group.join('、') + '）' +
    (best - scores[i] < 0.05 ? '最优' : '比最优低 ' + (best - scores[i]).toFixed(1) + ' 分'));
  return text(['按阵容总分比较，分差不代表胜率。', ...lines].join('\n'), {
    structuredContent: { scores, recommendedIndex, version: engine.version, unknown: engine.unknown(allHeroes, allSkills) },
  });
}

async function readMessage(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let body = '', bytes = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return JSON.parse(body + decoder.decode());
    bytes += value.byteLength;
    if (bytes > 32768) {
      await reader.cancel();
      throw new RangeError();
    }
    body += decoder.decode(value, { stream: true });
  }
}

export async function onRequest(context) {
  const { request } = context;
  const origin = request.headers.get('Origin');
  const headers = { 'Cache-Control': 'no-store', Vary: 'Origin', Allow: 'POST, OPTIONS' };
  const empty = status => new Response(null, { status, headers });
  if (origin) {
    if (![new URL(request.url).origin, 'https://www.workbuddy.cn', 'https://workbuddy.cn'].includes(origin)) return empty(403);
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = headers.Allow;
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Accept, MCP-Protocol-Version, MCP-Session-Id';
  }
  if (request.method === 'OPTIONS') return empty(204);
  if (request.method !== 'POST') return empty(405);
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return empty(415);
  const version = request.headers.get('MCP-Protocol-Version');
  if (version && !versions.includes(version)) return empty(400);
  let id = null;
  const reply = (body, status = 200) => Response.json({ jsonrpc: '2.0', id, ...body }, { headers, status });
  const fail = (code, message, status) => reply({ error: { code, message } }, status);
  let message;
  try {
    message = await readMessage(request);
  } catch (error) {
    if (error instanceof RangeError) return empty(413);
    return fail(-32700, 'Parse error', 400);
  }
  if (!record(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string' ||
      (message.id !== undefined && !['string', 'number'].includes(typeof message.id))) {
    return fail(-32600, 'Invalid Request', 400);
  }
  if (message.id === undefined) return empty(202);
  id = message.id;
  const { method, params = {} } = message;
  if (!record(params)) return fail(-32602, 'Invalid params');
  const ok = result => reply({ result });
  try {
    switch (method) {
      case 'initialize':
        return ok({
          protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
          capabilities: { tools: {}, resources: {} },
          serverInfo: { name: 'sanmou-yanwu', title: SITE.name, version: '0.1.0' },
          instructions: '请用 open_picker 收集候选，用 pick_set 校验。若返回 requiresLocalScoring，远端未评分，请在用户的计算环境中使用已核验的配套 Node 脚本处理 input。评分后用 player_preference 参考玩家选择倾向，有完整队伍和模拟条件时再模拟，最后用 find_cards 核对搭配。请等玩家确认实际选择再记入下一轮。',
        });
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools });
      case 'tools/call':
        if (!tools.some(tool => tool.name === params.name)) return fail(-32602, 'Unknown tool');
        return ok(await call(context, params.name, params.arguments ?? {}));
      case 'resources/list': return ok({ resources: [picker] });
      case 'resources/templates/list': return ok({ resourceTemplates: [] });
      case 'resources/read':
        if (params.uri !== picker.uri) return fail(-32002, 'Resource not found');
        return ok({ contents: [await view(context)] });
      default: return fail(-32601, 'Method not found');
    }
  } catch {
    return fail(-32603, '演武参谋暂时无法读取资料或计算，请稍后重试。');
  }
}
