import { readFileSync } from 'node:fs';
import { LineupScorer } from '../src/services/lineupModel';
import { LineupEngine } from '../src/services/lineupSearch';

const payload = JSON.parse(readFileSync(0, 'utf8'));
const lineup = process.argv[2] === '--lineup';
const job = payload.result?.structuredContent;
if (!lineup && (payload.result?.isError || job?.requiresLocalScoring !== true)) {
  throw new Error('请提供 pick_set 校验通过且需要本地评分的完整 MCP 响应。');
}
const { heroes, skills, kind, options } = lineup ? payload : job.input;
const cards = (values, limit) => Array.isArray(values) && values.length <= limit &&
  values.every(name => typeof name === 'string' && name.length > 0 && name.length <= 32) &&
  new Set(values).size === values.length;
if (!cards(heroes, 20) || !cards(skills, 32)) throw new Error('已有卡牌格式错误。');
if (!lineup && (!['hero', 'skill'].includes(kind) || !Array.isArray(options) || options.length !== 3 ||
    !options.every(group => cards(group, 3) && group.length === options[0].length &&
      (group.length === 3 || (kind === 'hero' && group.length === 2))))) {
  throw new Error('需要三组等长的候选卡。');
}
const weights = Buffer.from(YANWU_WEIGHTS, 'base64');
const engine = new LineupEngine(new LineupScorer(YANWU_MODEL, weights.buffer.slice(weights.byteOffset, weights.byteOffset + weights.byteLength)));
const allHeroes = !lineup && kind === 'hero' ? heroes.concat(options.flat()) : heroes;
const allSkills = !lineup && kind === 'skill' ? skills.concat(options.flat()) : skills;
if (!cards(allHeroes, 29) || !cards(allSkills, 41)) throw new Error('已有卡与候选中有重复。');
const unknown = engine.unknown(allHeroes, allSkills);
const version = engine.version;
if (lineup) {
  console.log(JSON.stringify({ version, unknown, ...engine.lineup(heroes, skills) }));
} else {
  const { deepened } = engine.pick(heroes, skills, options, kind);
  const scores = deepened.map(result => result.score);
  const recommendedIndex = scores.indexOf(Math.max(...scores));
  console.log(JSON.stringify({ version, unknown, scores, recommendedIndex }));
}
