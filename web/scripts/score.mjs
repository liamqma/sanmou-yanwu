import { readFileSync } from 'node:fs';
import { preferenceData } from './draftData.mjs';
import { battleReply } from './draftSim.mjs';
import { receipt, recordChoice, unpackReceipt } from './draftTelemetry.mjs';
import { unpackDraft } from './workbuddyDraft.mjs';
import { chatReply } from './workbuddyReply.mjs';
import { choicePercentages } from '../src/services/preferenceModel';
import { getItemsPerSet, getRoundType } from '../src/services/gameLogic';
import { LineupScorer } from '../src/services/lineupModel';
import { LineupEngine } from '../src/services/lineupSearch';

async function callMcp(name, args) {
  const response = await fetch(new URL('/api/mcp', YANWU_ORIGIN), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    redirect: 'error',
    signal: AbortSignal.timeout(3500),
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const { result } = await response.json();
  if (!result || result.isError) throw new Error('无有效资料');
  return result;
}

async function playerPreference(input, warnings) {
  if (YANWU_ORIGIN) {
    try {
      const { percentages, eventCount } = (await callMcp('player_preference', input)).structuredContent;
      if (percentages === null) return { percentages, eventCount: 0, source: 'mcp' };
      if (Array.isArray(percentages) && percentages.length === 3 &&
          percentages.every(n => Number.isInteger(n) && n >= 0) &&
          percentages.reduce((sum, n) => sum + n, 0) === 100 && Number.isSafeInteger(eventCount) && eventCount > 0) {
        return { percentages, eventCount, source: 'mcp' };
      }
      throw new Error('无有效比例');
    } catch (error) {
      warnings.push('玩家选择查询失败（' + error.message + '），改用随附数据。');
    }
  }
  const percentages = choicePercentages(preferenceData, {
    roundType: input.kind, poolBefore: { heroes: input.heroes, skills: input.skills }, offeredSets: input.options,
  });
  return { percentages, eventCount: preferenceData.eventCount, source: 'snapshot' };
}

async function describe(queries, warnings) {
  if (!YANWU_ORIGIN) return '';
  try {
    const result = await callMcp('find_cards', { queries });
    return result.content[0].text;
  } catch (error) {
    warnings.push('查卡失败（' + error.message + '），已保留评分和配队。');
    return '';
  }
}

const direct = process.argv[2] === '--round';
const lineup = process.argv[2] === '--lineup';
const battle = ['--prepare', '--simulate'].includes(process.argv[2]);
const chat = (direct || lineup || battle) && process.argv[3] === '--chat';
if ((direct || lineup || battle) && process.stdin.isTTY) throw new Error('请通过标准输入传入完整的 JSON。');
const input = JSON.parse(readFileSync(0, 'utf8'));
const payload = direct || lineup ? unpackDraft(input) : input;
if (direct && typeof input.draft === 'string') payload.kind = getRoundType(payload.round);
if (battle) {
  const result = battleReply(payload, process.argv[2] === '--simulate', chat);
  console.log(chat ? result : JSON.stringify(result));
  process.exit(0);
}
const job = payload.result?.structuredContent;
if (!direct && !lineup && (payload.result?.isError || job?.requiresLocalScoring !== true)) {
  throw new Error('请提供 pick_set 校验通过且需要本地评分的完整 MCP 响应。');
}
const { heroes, skills, kind, options, round } = direct || lineup ? payload : job.input;
const { support = {}, locks = [] } = direct || lineup ? payload : {};
const cards = (values, limit) => Array.isArray(values) && values.length <= limit &&
  values.every(name => typeof name === 'string' && name.length > 0 && name.length <= 32) &&
  new Set(values).size === values.length;
if (!cards(heroes, 20) || !cards(skills, 32)) throw new Error('已有卡牌格式错误。');
if (!lineup && (!['hero', 'skill'].includes(kind) || !Array.isArray(options) || options.length !== 3 ||
    !options.every(group => cards(group, 3) && group.length === options[0].length &&
      (group.length === 3 || (kind === 'hero' && group.length === 2))))) {
  throw new Error('需要三组等长的候选卡。');
}
if (direct && (!Number.isInteger(round) || kind !== getRoundType(round) || options[0].length !== getItemsPerSet(round))) {
  throw new Error('候选类型或数量与轮次不符。');
}
if (!support || typeof support !== 'object' || Array.isArray(support)) throw new Error('支援格式错误。');
const { hero = '', skills: extra = [] } = support;
if (typeof hero !== 'string' || !cards(extra, 2) || extra.some(name => YANWU_SIGNATURES.includes(name))) {
  throw new Error('预期支援最多一名武将、两个非武将技。');
}
const pool = (option = []) => [
  heroes.concat(kind === 'hero' ? option : [], hero ? [hero] : []),
  skills.concat(kind === 'skill' ? option : [], extra),
];
const [poolHeroes, poolSkills] = pool();
const [allHeroes, allSkills] = pool(lineup ? [] : options.flat());
if (!cards(allHeroes, 30) || !cards(allSkills, 43)) throw new Error('已有卡、支援和候选中有重复卡牌。');
if (direct || lineup) {
  const missing = [...allHeroes.filter(name => !Object.hasOwn(YANWU_HEROES, name)),
    ...allSkills.filter(name => !YANWU_SKILLS.includes(name))];
  if (missing.length) throw new Error('未收录的卡牌：' + missing.join('、'));
  if (direct && kind === 'skill' && !options.flat().every(name => YANWU_TACTICS.includes(name))) {
    throw new Error('候选战法只能是橙色普通战法。');
  }
}
if (!Array.isArray(locks) || locks.length > 3 || !locks.every(team => cards(team, 3)) ||
    !cards(locks.flat(), 9) || !locks.flat().every(name => poolHeroes.includes(name))) {
  throw new Error('每队最多指定三名已有或支援武将，不能重复指定。');
}
const fixed = Array.from({ length: 9 }, (_, i) => locks[Math.floor(i / 3)]?.[i % 3] || '');
const constrained = fixed.some(Boolean);
const season = payload.season === undefined ? YANWU_MAX_SEASON : payload.season;
if ((direct || lineup) && (!Number.isInteger(season) || season < 1 || season > YANWU_MAX_SEASON)) throw new Error('请核对赛季。');
function reply(result) {
  if (!chat) return console.log(JSON.stringify(result));
  const plan = { hero, skills: extra };
  const teams = Array.from({ length: 3 }, (_, i) => locks[i] || []);
  const state = { season, round, heroes, skills, options, support: plan, locks: teams };
  if (direct) state.receipt = receipt(result, payload.previous?.session ?? payload.session);
  console.log(chatReply(result, state));
}
const started = performance.now();
const weights = Buffer.from(YANWU_WEIGHTS, 'base64');
const engine = new LineupEngine(new LineupScorer(YANWU_MODEL, weights.buffer.slice(weights.byteOffset, weights.byteOffset + weights.byteLength)));
const unknown = engine.unknown(allHeroes, allSkills);
const version = engine.version;
if ((direct || lineup) && typeof payload.previous === 'string') {
  payload.previous = unpackReceipt(payload.previous, round, version);
}
const arrange = option => constrained
  ? engine.fill(fixed, Array(18).fill(''), ...pool(option))
  : engine.lineup(...pool(option));

function playable(result) {
  const invalid = result.teams.flatMap(team => team.skills.filter((skill, i) =>
    skill && skill === YANWU_HEROES[team.heroes[Math.floor(i / 2)]]));
  if (!invalid.length) return result;
  const heroes = result.teams.flatMap(team => team.heroes);
  const skills = result.teams.flatMap(team => team.skills.map(skill => invalid.includes(skill) ? '' : skill));
  return engine.fill(heroes, skills, heroes, skills);
}

if (lineup) {
  const result = playable(arrange());
  const warnings = [];
  reply({ version, unknown, ...result, warnings });
  if (chat) await recordChoice(payload, true);
} else {
  const deepened = constrained
    ? options.map(option => playable(arrange(option)))
    : engine.pick(poolHeroes, poolSkills, options, kind).deepened;
  const scores = deepened.map(result => result.score);
  const recommendedIndex = scores.indexOf(Math.max(...scores));
  const output = { version, unknown, scores, recommendedIndex };
  if (direct) {
    const winner = options[recommendedIndex];
    const lineups = deepened.map((result, index) => {
      if (constrained) return result.teams;
      const orphaned = result.teams.some(team => team.skills.some((skill, i) => skill && !team.heroes[Math.floor(i / 2)]));
      return playable(orphaned ? arrange(options[index]) : result).teams;
    });
    const teams = lineups[recommendedIndex];
    const scored = performance.now();
    const warnings = [];
    const preference = await playerPreference({ heroes: poolHeroes, skills: poolSkills, kind, options }, warnings);
    const [descriptions] = await Promise.all([
      describe(winner, warnings),
      chat && recordChoice(payload, false),
    ]);
    const timing = {
      scoreMs: Math.round(scored - started),
      lookupMs: Math.round(performance.now() - scored),
    };
    Object.assign(output, { teams, lineups, preference, descriptions, timing, warnings });
  }
  reply(output);
}
