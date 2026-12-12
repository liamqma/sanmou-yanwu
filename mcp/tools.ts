import { formationList } from '../sim/engine/formations.mjs';
import type { LayoutEvaluation, PickResult, UnknownCards } from '../web/src/services/lineupProtocol';
import type { CardKind, LineupEngine, LineupView, TeamView } from '../web/src/services/lineupSearch';
import { lineupTasks } from '../web/src/services/lineupTasks';
import type { createSimulator } from '../web/src/services/simulation';
import { DEFAULT_FORMATION, MAX_RED } from '../web/src/services/simulatorEntry';
import type { HeroTotals, PairResult, SimTeam } from '../web/src/services/simulatorProtocol';
import {
  normalizeTeam,
  STAT_KEYS,
  STAT_LABELS,
  teamComplete,
  teamFromBuild,
  toSimTeam,
  totalPoints,
} from '../web/src/services/simulatorSetup';
import { emptyLayout, layoutCards, normalizeLayout, TEAM_COUNT, TEAM_SIZE } from '../web/src/services/teamLayout';
import { filterByPinyin, pinyinKeys, toPinyin } from '../web/src/utils/pinyin';
import { APP_MIME_TYPE, DATA_KEY, type Resource, type Tool, type ToolOutput } from './protocol';

type Json = Record<string, unknown>;

interface HeroCard {
  skill: string;
  camp: string;
  troop: string;
  stats: Record<string, number>;
}

interface SkillCard {
  color: string;
  type: string;
  prob: number;
  desc: string;
}

export interface GameDatabase {
  heroes: Record<string, HeroCard>;
  skills: Record<string, SkillCard>;
  bonds?: Record<string, unknown>;
}

export interface CommonTeams {
  date: string;
  teams: {
    players: number;
    builds: { formation: string; heroes: { name: string; skills: string[]; red: number }[] }[];
  }[];
}

export interface CardArt {
  heroes: Record<string, { path: string }>;
  tactics: Record<string, { path: string }>;
}

export interface AdvisorData {
  engine: LineupEngine;
  simulator: ReturnType<typeof createSimulator>;
  database: GameDatabase;
  commonTeams: CommonTeams;
  art: CardArt;
  assets: string;
  pickerHtml: string;
}

export const PICK_TOOL = 'pick_set';
export const PICKER_TOOL = 'open_picker';
export const PICKER_URI = 'ui://yanwu/picker.html';

const MATCH_LIMIT = 5;
const LEVEL_GAP = 0.05;
const NOUN: Record<CardKind, string> = { hero: '武将', skill: '战法' };
const TEAM_NAMES = ['队伍一', '队伍二', '队伍三'];
const COLORS: Record<string, string> = { orange: '橙', purple: '紫' };
const SCORE_LEGEND = '评分是模型估计的队伍强度，满分 100，淘汰赛队伍平均约 50。';
const PICK_NOTE =
  '推荐看的是整套阵容的总分，除了队伍强度还看像不像强玩家会排的阵容，所以推荐的一组不一定评分最高。';
const SIMULATOR_NOTE =
  '模拟器的公式是从实战战报里还原的，做不到完全还原；用没参与还原的战斗检验，大约八成能猜对胜负。';
const READ_ONLY = { readOnlyHint: true, openWorldHint: false };

const isRecord = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);

const fail = (message: string): never => {
  throw new Error(message);
};

const percent = (value: number) => `${Math.round(value * 100)}%`;
const whole = (value: number) => Math.round(value).toLocaleString('en-US');
const unique = <T>(items: T[]): T[] => [...new Set(items)];

const stringList = (value: unknown, label: string): string[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) return fail(`${label}要写成卡名的数组`);
  return (value as string[]).map((name) => name.trim()).filter(Boolean);
};

const heroName = (hero: Json): string =>
  typeof hero.name === 'string' && hero.name.trim() ? hero.name.trim() : fail('每名武将都要写 name');

const repeated = (given: string[]): string[] => unique(given.filter((name, index) => given.indexOf(name) !== index));

const unplaced = (given: string[], placed: (string | null)[]): string[] => {
  const left = [...placed];
  return unique(
    given.filter((name) => {
      const at = left.indexOf(name);
      if (at >= 0) left.splice(at, 1);
      return at < 0;
    })
  );
};

const names = (description: string) => ({ type: 'array', items: { type: 'string' }, description });

const KIND_SCHEMA = { type: 'string', enum: ['hero', 'skill'], description: '本轮选的是武将（hero）还是战法（skill）' };
const OPTIONS_SCHEMA = {
  type: 'array',
  items: { type: 'array', items: { type: 'string' } },
  description: '本轮的几组选项，每组是一个卡名数组，按游戏里的顺序',
};
const HELD_HEROES = names('已有的武将，包括支援武将');
const HELD_SKILLS = names('已有的战法，包括支援战法，不含武将的自带战法');

export function createAdvisor(data: AdvisorData): { tools: Tool[]; resources: Resource[] } {
  const { database, engine, simulator, commonTeams } = data;
  const all: Record<CardKind, string[]> = {
    hero: Object.keys(database.heroes),
    skill: Object.keys(database.skills),
  };
  const known: Record<CardKind, Set<string>> = { hero: new Set(all.hero), skill: new Set(all.skill) };
  const innate = Object.fromEntries(Object.entries(database.heroes).map(([name, hero]) => [name, hero.skill]));
  const carriers = new Map(Object.entries(innate).map(([hero, skill]) => [skill, hero]));
  const formations = formationList();
  const formationNames = formations.map(({ name }) => name);
  const commonBuilds: SimTeam[][] = commonTeams.teams.map((team) =>
    team.builds.map((build) => toSimTeam(teamFromBuild(build.formation, build.heroes)))
  );
  const commonNames = commonTeams.teams.map((team) => team.builds[0].heroes.map((hero) => hero.name));

  const search = (kind: CardKind, query: string): string[] =>
    unique([...filterByPinyin(all[kind], query), ...filterByPinyin(all[kind], toPinyin(query))]);

  const requireCards = (kind: CardKind, given: string[]): void => {
    const missing = unique(given).filter((name) => !known[kind].has(name));
    if (missing.length === 0) return;
    const other: CardKind = kind === 'hero' ? 'skill' : 'hero';
    fail(
      `${missing
        .map((name) => {
          if (known[other].has(name)) return `「${name}」是${NOUN[other]}，不是${NOUN[kind]}`;
          const near = search(kind, name).slice(0, MATCH_LIMIT);
          return `没有叫「${name}」的${NOUN[kind]}${near.length > 0 ? `，相近的有：${near.join('、')}` : ''}`;
        })
        .join('；')}。卡名要和游戏里完全一致，可以用 find_cards 查。`
    );
  };

  const kindOf = (input: Json): CardKind =>
    input.kind === 'hero' || input.kind === 'skill' ? input.kind : fail('kind 要填 hero（武将）或 skill（战法）');

  const optionSets = (input: Json): string[][] => {
    if (!Array.isArray(input.options)) return fail('options 要写成几组卡名，例如 [["甲","乙","丙"],["丁","戊","己"]]');
    return input.options.map((set, index) => stringList(set, `第 ${index + 1} 组`));
  };

  const unknownLine = (unknown: UnknownCards): string => {
    const unseen = [...unknown.heroes, ...unknown.skills];
    return unseen.length > 0 ? `模型没见过${unseen.join('、')}，按未知卡估算。` : '';
  };

  const teamLine = (team: TeamView, index: number): string => {
    const members = team.heroes.flatMap((hero, slot) => {
      if (!hero) return [];
      const skills = team.skills.slice(2 * slot, 2 * slot + 2).filter(Boolean);
      return [skills.length > 0 ? `${hero}（${skills.join('、')}）` : hero];
    });
    const score = team.strength === null ? '' : ` 评分 ${Math.round(team.strength * 100)}`;
    return `${TEAM_NAMES[index]}${score}：${members.length > 0 ? members.join('，') : '空'}`;
  };

  const paragraphs = (...lines: (string | false)[]): string => lines.filter(Boolean).join('\n');

  const pickSet = (input: Json): ToolOutput => {
    const kind = kindOf(input);
    const heroes = stringList(input.heroes, 'heroes');
    const skills = stringList(input.skills, 'skills');
    const options = optionSets(input);
    if (options.length < 2 || options.some((set) => set.length === 0)) fail('options 至少要有两组，每组至少一张卡');
    requireCards('hero', kind === 'hero' ? [...heroes, ...options.flat()] : heroes);
    requireCards('skill', kind === 'skill' ? [...skills, ...options.flat()] : skills);
    const result: PickResult = lineupTasks.pick(engine, { heroes, skills, options, kind }, () => {});
    const best = result.options[result.recommended].score;
    const level = result.options.flatMap((option, index) => (best - option.score < LEVEL_GAP ? [index] : []));
    return {
      text: paragraphs(
        level.length > 1
          ? `第 ${level.map((index) => index + 1).join('、')} 组总分持平，模型不偏向其中哪一组。`
          : `推荐第 ${result.recommended + 1} 组：${options[result.recommended].join('、')}。`,
        ...result.options.flatMap((option, index) => [
          `第 ${index + 1} 组（${options[index].join('、')}）：${
            level.includes(index)
              ? level.length > 1
                ? '并列最优'
                : '最优'
              : `比最优低 ${(best - option.score).toFixed(1)}`
          }。选了以后的阵容：`,
          ...option.teams.map((team, slot) => `- ${teamLine(team, slot)}`),
        ]),
        unknownLine(result.unknown),
        `${SCORE_LEGEND}${PICK_NOTE}`
      ),
      data: { ...result },
    };
  };

  const scoreTeams = (input: Json): ToolOutput => {
    const teams = Array.isArray(input.teams) ? input.teams.filter(isRecord) : [];
    if (teams.length === 0 || teams.length > TEAM_COUNT) fail(`teams 要有 1 到 ${TEAM_COUNT} 支队伍`);
    const layout = emptyLayout();
    const given: string[] = [];
    teams.forEach((team, index) => {
      const heroes = Array.isArray(team.heroes) ? team.heroes.filter(isRecord) : [];
      if (heroes.length === 0 || heroes.length > TEAM_SIZE) fail(`每支队伍要有 1 到 ${TEAM_SIZE} 名武将`);
      heroes.forEach((hero, slot) => {
        const name = heroName(hero);
        const skills = stringList(hero.skills, `${name}的 skills`);
        requireCards('hero', [name]);
        requireCards('skill', skills);
        if (skills.length > 2) fail(`${name}最多带两个战法`);
        layout[index][slot] = { hero: name, skills: [skills[0] ?? null, skills[1] ?? null] };
        given.push(name, ...skills);
      });
    });
    const twice = repeated(given);
    if (twice.length > 0) fail(`${twice.join('、')}出现了不止一次：武将和战法在三支队伍里都不能重复。`);
    const placed = normalizeLayout(layout, all.hero, all.skill, innate);
    const dropped = unplaced(
      given,
      placed.flatMap((team) => team.flatMap((slot) => [slot.hero, ...slot.skills]))
    );
    if (dropped.length > 0) {
      fail(`这些卡不能这样放：${dropped.join('、')}。武将不能再带自己的自带战法。`);
    }
    const cards = layoutCards(placed);
    const result: LayoutEvaluation = lineupTasks.evaluate(engine, cards, () => {});
    const views: TeamView[] = result.strengths.map((strength, index) => ({
      heroes: cards.layoutHeroes.slice(TEAM_SIZE * index, TEAM_SIZE * (index + 1)),
      skills: cards.layoutSkills.slice(2 * TEAM_SIZE * index, 2 * TEAM_SIZE * (index + 1)),
      strength,
    }));
    return {
      text: paragraphs(
        ...views.slice(0, teams.length).map(teamLine),
        unknownLine(result.unknown),
        SCORE_LEGEND
      ),
      data: { ...result },
    };
  };

  const bestLineup = (input: Json): ToolOutput => {
    const heroes = stringList(input.heroes, 'heroes');
    const skills = stringList(input.skills, 'skills');
    if (heroes.length === 0) fail('heroes 至少要有一名武将');
    requireCards('hero', heroes);
    requireCards('skill', skills);
    const result: LineupView = lineupTasks.lineup(engine, { heroes, skills }, () => {});
    const used = new Set(result.teams.flatMap((team) => [...team.heroes, ...team.skills]));
    const spare = [
      ...unique(heroes).filter((name) => !used.has(name)),
      ...unique(skills).filter((name) => !used.has(name)),
    ];
    return {
      text: paragraphs(
        '模型排出的阵容：',
        ...result.teams.map(teamLine),
        spare.length > 0 && `没排进去：${spare.join('、')}。`,
        unknownLine(engine.unknown(heroes, skills)),
        SCORE_LEGEND
      ),
      data: { ...result },
    };
  };

  const simTeam = (value: unknown, label: string): SimTeam => {
    if (!isRecord(value) || !Array.isArray(value.heroes)) {
      return fail(`${label}要写成 { formation, heroes: [{ name, skills, red, spread }] }`);
    }
    if (value.formation !== undefined && !formationNames.includes(value.formation as string)) {
      fail(`没有「${String(value.formation)}」这个阵型，可选：${formationNames.join('、')}`);
    }
    const heroes = value.heroes.filter(isRecord);
    const given = heroes.map((hero) => ({
      name: heroName(hero),
      skills: stringList(hero.skills, `${label}的 skills`),
    }));
    requireCards('hero', given.map((hero) => hero.name));
    requireCards('skill', given.flatMap((hero) => hero.skills));
    const twice = repeated(given.flatMap((hero) => [hero.name, ...hero.skills]));
    if (twice.length > 0) fail(`${label}里${twice.join('、')}出现了不止一次：一支队伍里武将和战法都不能重复。`);
    const team = normalizeTeam(
      { formation: value.formation, heroes: heroes.map((hero, slot) => ({ ...hero, ...given[slot] })) },
      database,
      formationNames
    );
    const dropped = unplaced(
      given.flatMap((hero) => [hero.name, ...hero.skills]),
      team.heroes.flatMap((hero) => [hero.name, ...hero.skills])
    );
    if (dropped.length > 0) {
      fail(
        `${label}里这些卡没法这样带：${dropped.join('、')}。一支队伍是 ${TEAM_SIZE} 名武将，每人最多带两个战法，武将不能再带自己的自带战法。`
      );
    }
    if (!teamComplete(team)) fail(`${label}要有 ${TEAM_SIZE} 名武将`);
    team.heroes.forEach((hero, slot) => {
      if (Array.isArray(heroes[slot].spread) && hero.spread === null) {
        fail(
          `${hero.name}的加点不对：要写四个不小于 0 的整数（${STAT_LABELS.join('、')}），红度 ${hero.red} 时总和不超过 ${totalPoints(hero.red)}`
        );
      }
    });
    return toSimTeam(team);
  };

  const describeTeam = (team: SimTeam): string => {
    const front = formations.find(({ name }) => name === team.formation)?.front ?? [];
    const heroes = team.heroes.map((hero, slot) => {
      const notes = [
        hero.skills.join('、'),
        hero.red > 0 && `红度 ${hero.red}`,
        hero.spread && `加点 ${STAT_KEYS.map((_, k) => `${STAT_LABELS[k]} ${hero.spread?.[k] ?? 0}`).join(' ')}`,
      ].filter(Boolean);
      return `${front[slot] ? '前排' : '后排'} ${hero.name}${notes.length > 0 ? `（${notes.join('；')}）` : ''}`;
    });
    return `${team.formation}，${heroes.join('，')}`;
  };

  const totalsLine = (label: string, heroes: HeroTotals[]): string =>
    `${label}：${heroes.map((hero) => `${hero.name} ${whole(hero.damage)} / ${whole(hero.healing)}`).join('，')}`;

  const simulateBattle = (input: Json): ToolOutput => {
    const mine = simTeam(input.mine, '我方（mine）');
    let theirs: SimTeam;
    if (input.common !== undefined && input.common !== null) {
      const index = Number(input.common) - 1;
      if (!Number.isInteger(index) || !commonBuilds[index]) fail(`common 要填 1 到 ${commonBuilds.length} 的序号`);
      theirs = commonBuilds[index][0];
    } else {
      if (input.theirs === undefined) fail('对手要么写在 theirs 里，要么把 common 填成常见队伍的序号');
      theirs = simTeam(input.theirs, '对手（theirs）');
    }
    const result: PairResult = simulator.pair(mine, theirs);
    const draws = result.battles - result.wins - result.losses;
    return {
      text: paragraphs(
        `我方胜率 ${percent(result.winRate)}：模拟 ${result.battles} 场，我方赢 ${result.wins} 场，对手赢 ${result.losses} 场${
          draws > 0 ? `，平 ${draws} 场（平局算半场胜）` : ''
        }，平均打 ${result.rounds.toFixed(1)} 回合。`,
        '平均每场的伤害 / 治疗：',
        totalsLine('我方', result.mine),
        totalsLine('对手', result.theirs),
        `我方阵容：${describeTeam(mine)}`,
        `对手阵容：${describeTeam(theirs)}`
      ),
      data: { ...result },
    };
  };

  const simulateCommon = (input: Json): ToolOutput => {
    const mine = simTeam(input.mine, '我方（mine）');
    const result = simulator.all(mine, commonBuilds);
    const teams = result.teams.map((team) => ({ ...team, heroes: commonNames[team.index] }));
    return {
      text: paragraphs(
        `对淘汰赛里最常见的 ${teams.length} 支队伍，平均胜率 ${percent(result.average)}。`,
        ...teams.map((team) => `${team.index + 1}. ${team.heroes.join(' · ')}：${percent(team.winRate)}`),
        `每支队伍按用它的玩家各自的配法取平均，常见队伍统计到 ${commonTeams.date}。要看和某一支的明细，用 simulate_battle，把 common 填成它的序号。`,
        `我方阵容：${describeTeam(mine)}`
      ),
      data: { average: result.average, teams },
    };
  };

  const describeCard = (kind: CardKind, name: string): string => {
    if (kind === 'skill') {
      const skill = database.skills[name];
      const carrier = carriers.get(name);
      return `【战法】${name}（${COLORS[skill.color] ?? skill.color}，${skill.type}，发动率 ${skill.prob}%${
        carrier ? `，${carrier}的自带战法` : ''
      }）：${skill.desc}`;
    }
    const hero = database.heroes[name];
    const skill = database.skills[hero.skill];
    const stats = STAT_KEYS.map((key, k) => `${STAT_LABELS[k]} ${Math.round(hero.stats[key])}`).join('，');
    return `【武将】${name}（${hero.camp}，${hero.troop}兵；50 级未加点：${stats}）。自带战法「${hero.skill}」${
      skill ? `（${skill.type}，发动率 ${skill.prob}%）：${skill.desc}` : ''
    }`;
  };

  const artPath = (kind: CardKind, name: string): string =>
    (kind === 'hero' ? data.art.heroes : data.art.tactics)[name]?.path ?? '';

  const findCards = (input: Json): ToolOutput => {
    const queries = stringList(input.queries, 'queries');
    if (queries.length === 0) fail('queries 至少要有一个名字');
    const kinds: CardKind[] = input.kind === 'hero' || input.kind === 'skill' ? [input.kind] : ['hero', 'skill'];
    const found = queries.map((query) => {
      const exact = kinds.filter((kind) => known[kind].has(query)).map((kind) => ({ kind, name: query }));
      const cards =
        exact.length > 0
          ? exact
          : kinds.flatMap((kind) =>
              search(kind, query)
                .slice(0, MATCH_LIMIT)
                .map((name) => ({ kind, name }))
            );
      return { query, cards };
    });
    return {
      text: found
        .map(({ query, cards }) =>
          cards.length > 0
            ? [`查「${query}」：`, ...cards.map(({ kind, name }) => describeCard(kind, name))].join('\n')
            : `查「${query}」：没有找到相近的${kinds.length === 1 ? NOUN[kinds[0]] : '武将或战法'}。`
        )
        .join('\n\n'),
      data: { results: found },
    };
  };

  const openPicker = (input: Json): ToolOutput => {
    const kind: CardKind = input.kind === 'skill' ? 'skill' : 'hero';
    const options = Array.isArray(input.options) ? input.options.map((set) => stringList(set, 'options')) : [];
    const unseen = [
      ...stringList(input.heroes, 'heroes').filter((name) => !known.hero.has(name)),
      ...stringList(input.skills, 'skills').filter((name) => !known.skill.has(name)),
      ...options.flat().filter((name) => !known[kind].has(name)),
    ];
    return {
      text: paragraphs(
        '已打开三选一界面。玩家在界面里选好已有的武将、战法和本轮的三组选项，点「计算推荐」，结果会进入对话的上下文。',
        '界面只在支持 MCP Apps 的应用里显示；看不到界面时，请玩家直接把卡名发出来，再用 pick_set 计算。',
        unseen.length > 0 && `这些卡名没认出来，界面里没有填上：${unique(unseen).join('、')}。`
      ),
    };
  };

  const simHero = {
    type: 'object',
    properties: {
      name: { type: 'string', description: '武将名' },
      skills: { ...names('带的战法，最多两个，不含自带战法'), maxItems: 2 },
      red: { type: 'integer', minimum: 0, maximum: MAX_RED, description: '红度，默认 0' },
      spread: {
        type: 'array',
        items: { type: 'integer', minimum: 0 },
        minItems: STAT_KEYS.length,
        maxItems: STAT_KEYS.length,
        description: `加点，依次是${STAT_LABELS.join('、')}；不填就全部加在这名武将常用的属性上`,
      },
    },
    required: ['name'],
  };
  const simTeamSchema = (description: string) => ({
    type: 'object',
    description,
    properties: {
      formation: { type: 'string', enum: formationNames, description: `阵型，默认${DEFAULT_FORMATION}` },
      heroes: {
        type: 'array',
        items: simHero,
        minItems: TEAM_SIZE,
        maxItems: TEAM_SIZE,
        description: '三名武将；谁在前排由阵型和顺序决定，结果里会写明',
      },
    },
    required: ['heroes'],
  });

  const pickerData = JSON.stringify({
    tool: PICK_TOOL,
    dataKey: DATA_KEY,
    assets: data.assets,
    levelGap: LEVEL_GAP,
    heroes: all.hero.map((name) => [name, pinyinKeys(name).full, pinyinKeys(name).initials, artPath('hero', name)]),
    skills: all.skill.map((name) => [name, pinyinKeys(name).full, pinyinKeys(name).initials, artPath('skill', name)]),
  }).replace(/</g, '\\u003c');
  const pickerHtml = data.pickerHtml.replace('__PICKER_DATA__', () => pickerData);

  const tools: Tool[] = [
    {
      name: PICK_TOOL,
      title: '三选一',
      description:
        '演武三选一：给出已有的武将、战法和本轮的几组选项，返回阵容模型推荐选哪一组，以及每组选了以后的三队阵容和评分。',
      inputSchema: {
        type: 'object',
        properties: { kind: KIND_SCHEMA, heroes: HELD_HEROES, skills: HELD_SKILLS, options: OPTIONS_SCHEMA },
        required: ['kind', 'heroes', 'skills', 'options'],
      },
      annotations: READ_ONLY,
      run: pickSet,
    },
    {
      name: 'best_lineup',
      title: '最佳阵容',
      description: '把已有的武将和战法排成三支队伍：返回阵容模型认为最好的排法和每队评分。',
      inputSchema: {
        type: 'object',
        properties: { heroes: HELD_HEROES, skills: HELD_SKILLS },
        required: ['heroes', 'skills'],
      },
      annotations: READ_ONLY,
      run: bestLineup,
    },
    {
      name: 'score_teams',
      title: '队伍评分',
      description: `给玩家自己排好的队伍打分（1 到 ${TEAM_COUNT} 支）。${SCORE_LEGEND}评分只看卡的搭配，不看阵型、红度和加点。`,
      inputSchema: {
        type: 'object',
        properties: {
          teams: {
            type: 'array',
            minItems: 1,
            maxItems: TEAM_COUNT,
            items: {
              type: 'object',
              properties: {
                heroes: {
                  type: 'array',
                  minItems: 1,
                  maxItems: TEAM_SIZE,
                  items: {
                    type: 'object',
                    properties: {
                      name: { type: 'string', description: '武将名' },
                      skills: { ...names('带的战法，最多两个，不含自带战法'), maxItems: 2 },
                    },
                    required: ['name'],
                  },
                },
              },
              required: ['heroes'],
            },
          },
        },
        required: ['teams'],
      },
      annotations: READ_ONLY,
      run: scoreTeams,
    },
    {
      name: 'simulate_battle',
      title: '模拟对战',
      description: `让两支队伍对打几百场，返回我方胜率和每名武将平均每场的伤害、治疗。对手可以自己写（theirs），也可以填常见队伍的序号（common）。${SIMULATOR_NOTE}`,
      inputSchema: {
        type: 'object',
        properties: {
          mine: simTeamSchema('我方队伍'),
          theirs: simTeamSchema('对手队伍，和 common 二选一'),
          common: {
            type: 'integer',
            minimum: 1,
            maximum: commonBuilds.length,
            description: 'simulate_common 结果里常见队伍的序号，和 theirs 二选一',
          },
        },
        required: ['mine'],
      },
      annotations: READ_ONLY,
      run: simulateBattle,
    },
    {
      name: 'simulate_common',
      title: '对常见队伍',
      description: `让一支队伍和淘汰赛里最常见的 ${commonBuilds.length} 支队伍各打一遍，返回对每一支的胜率和平均胜率，要算几秒。${SIMULATOR_NOTE}`,
      inputSchema: {
        type: 'object',
        properties: { mine: simTeamSchema('我方队伍') },
        required: ['mine'],
      },
      annotations: READ_ONLY,
      run: simulateCommon,
    },
    {
      name: 'find_cards',
      title: '查卡',
      description:
        '按名字、拼音或拼音首字母查武将和战法，返回准确的卡名和说明（武将的阵营、兵种、属性和自带战法；战法的类型、发动率和效果）。玩家打的卡名拿不准时先查。',
      inputSchema: {
        type: 'object',
        properties: {
          queries: names('要查的名字，可以一次查多个；名字不完整时返回最接近的几张'),
          kind: { type: 'string', enum: ['hero', 'skill'], description: '只查武将（hero）或只查战法（skill），不填两种都查' },
        },
        required: ['queries'],
      },
      annotations: READ_ONLY,
      run: findCards,
    },
    {
      name: PICKER_TOOL,
      title: '三选一界面',
      description:
        '在对话里打开三选一界面，让玩家自己点选已有的武将、战法和本轮的三组选项，界面会算出推荐。玩家已经用文字把卡说清楚时不用开界面，直接用 pick_set。已经知道的卡可以先填进参数里。',
      inputSchema: {
        type: 'object',
        properties: { kind: KIND_SCHEMA, heroes: HELD_HEROES, skills: HELD_SKILLS, options: OPTIONS_SCHEMA },
      },
      annotations: READ_ONLY,
      _meta: { ui: { resourceUri: PICKER_URI }, 'ui/resourceUri': PICKER_URI },
      run: openPicker,
    },
  ];

  const resources: Resource[] = [
    {
      uri: PICKER_URI,
      name: 'picker',
      title: '三选一界面',
      description: '演武三选一的选牌界面',
      mimeType: APP_MIME_TYPE,
      read: () => ({
        text: pickerHtml,
        _meta: { ui: { csp: { resourceDomains: [data.assets] }, prefersBorder: true } },
      }),
    },
  ];

  return { tools, resources };
}
