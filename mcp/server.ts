import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { SITE } from '../web/src/seo/config';
import { LineupScorer, type LineupModelMeta } from '../web/src/services/lineupModel';
import { LineupEngine, type CardKind } from '../web/src/services/lineupSearch';
import { createSimulator } from '../web/src/services/simulation';
import pickerHtml from './picker.html?raw';
import { createHandler, serveHttp, serveStdio } from './protocol';
import { createAdvisor, type CardArt, type CommonTeams, type GameDatabase } from './tools';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const GAME_DATA = 'web/public/game-data';

const { values: flags } = parseArgs({
  options: {
    http: { type: 'string' },
    assets: { type: 'string', default: SITE.origin },
    restarts: { type: 'string' },
    deepen: { type: 'string' },
  },
});

const read = (path: string): Buffer => readFileSync(resolve(ROOT, path));
const json = <T>(path: string): T => JSON.parse(read(path).toString('utf8')) as T;
const count = (flag: string | undefined): number | undefined => {
  if (flag === undefined) return undefined;
  if (!/^\d+$/.test(flag)) throw new Error(`not a whole number: ${flag}`);
  return Number(flag);
};

const pickRestarts = count(flags.restarts);
const pickDeepen = count(flags.deepen);

class Engine extends LineupEngine {
  override pick(
    heroes: string[],
    skills: string[],
    options: string[][],
    kind: CardKind,
    restarts = pickRestarts,
    deepen = pickDeepen,
    onProgress?: () => void
  ) {
    return super.pick(heroes, skills, options, kind, restarts, deepen, onProgress);
  }
}

const weights = read(`${GAME_DATA}/lineup_model.bin`);
const database = json<GameDatabase>(`${GAME_DATA}/database.json`);
const advisor = createAdvisor({
  engine: new Engine(
    new LineupScorer(
      json<LineupModelMeta>(`${GAME_DATA}/lineup_model.json`),
      weights.buffer.slice(weights.byteOffset, weights.byteOffset + weights.byteLength) as ArrayBuffer
    )
  ),
  simulator: createSimulator(json('sim/fitted.json'), database),
  database,
  commonTeams: json<CommonTeams>(`${GAME_DATA}/common_teams.json`),
  art: json<CardArt>('web/public/game-assets/manifest.json'),
  assets: flags.assets,
  pickerHtml,
});

const handle = createHandler({
  info: { name: 'sanmou-yanwu', title: SITE.name, version: '0.1.0' },
  instructions: [
    `${SITE.name}（${SITE.origin}）的阵容模型和战斗模拟器，用于手游《三国谋定天下》的演武模式。`,
    '卡名要和游戏里完全一致，拿不准时先用 find_cards 查。',
    '回答玩家时先说结论，结论以工具返回的结果为准。',
  ].join(''),
  ...advisor,
});

if (flags.http === undefined) {
  serveStdio(handle);
} else {
  serveHttp(handle, count(flags.http) ?? 0, (url) => console.error(`${SITE.name} MCP: ${url}`));
}
