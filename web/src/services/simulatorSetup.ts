import { allocPoints } from '../../../sim/engine/formations.mjs';
import type { SimTeam } from './simulatorProtocol';
import { DEFAULT_FORMATION, MAX_RED, SIMULATOR_STORAGE_VERSION, supportedSetup, TEAM_SIZE, type PlacedHero } from './simulatorEntry';

export { MAX_RED };
export const STAT_KEYS = ['wl', 'zl', 'ts', 'xg'] as const;
export const STAT_LABELS = ['武力', '智力', '统率', '先攻'];
export type StatKey = (typeof STAT_KEYS)[number];

export type OpponentMode = 'one' | 'all';

export interface SetupHero {
  name: string | null;
  skills: [string | null, string | null];
  red: number;
  grade: number;
  carriedRed: [number, number];
  spread: number[] | null;
}

export interface SetupTeam {
  formation: string;
  heroes: SetupHero[];
}

export interface SimulatorSetup {
  version: typeof SIMULATOR_STORAGE_VERSION;
  mine: SetupTeam;
  theirs: SetupTeam;
  mode: OpponentMode;
  season?: number;
}

export interface CardNames {
  heroes: Record<string, { skill: string }>;
  skills: Record<string, unknown>;
}

const emptyHero = (): SetupHero => ({ name: null, skills: [null, null], red: 0, grade: 0, carriedRed: [0, 0], spread: null });

const level = (raw: unknown) =>
  typeof raw === 'number' && Number.isInteger(raw) ? Math.min(MAX_RED, Math.max(0, raw)) : 0;

export function stepLevel(hero: SetupHero, field: 'grade' | 0 | 1, delta: 1 | -1): SetupHero {
  if (field === 'grade') return { ...hero, grade: level(hero.grade + delta) };
  const carriedRed: [number, number] = [...hero.carriedRed];
  carriedRed[field] = hero.skills[field] ? level(carriedRed[field] + delta) : 0;
  return { ...hero, carriedRed };
}

export const emptyTeam = (): SetupTeam => ({
  formation: DEFAULT_FORMATION,
  heroes: Array.from({ length: TEAM_SIZE }, emptyHero),
});

export const emptySetup = (): SimulatorSetup => ({
  version: SIMULATOR_STORAGE_VERSION,
  mine: emptyTeam(),
  theirs: emptyTeam(),
  mode: 'one',
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export const totalPoints = (red: number): number => allocPoints(red);

const recommended = (red: number, usual: number) => STAT_KEYS.map((_, k) => (k === usual ? totalPoints(red) : 0));

export const spreadOf = (hero: SetupHero, usual: number): number[] => hero.spread ?? recommended(hero.red, usual);

export const freePoints = (hero: SetupHero, usual: number): number => totalPoints(hero.red) - sum(spreadOf(hero, usual));

const settle = (hero: SetupHero, spread: number[], usual: number): SetupHero => ({
  ...hero,
  spread: spread.every((value, k) => value === recommended(hero.red, usual)[k]) ? null : spread,
});

export function withRed(hero: SetupHero, red: number, usual: number): SetupHero {
  const next = Math.min(MAX_RED, Math.max(0, red));
  if (next === hero.red) return hero;
  if (!hero.spread) return { ...hero, red: next };
  const spread = [...hero.spread];
  let excess = sum(spread) - totalPoints(next);
  while (excess > 0) {
    const most = spread.indexOf(Math.max(...spread));
    const taken = Math.min(excess, spread[most]);
    spread[most] -= taken;
    excess -= taken;
  }
  return settle({ ...hero, red: next }, spread, usual);
}

export function stepStat(hero: SetupHero, stat: number, delta: 1 | -1, usual: number): SetupHero {
  const spread = [...spreadOf(hero, usual)];
  if (delta > 0 && freePoints(hero, usual) <= 0) return hero;
  if (delta < 0 && spread[stat] <= 0) return hero;
  spread[stat] += delta;
  return settle(hero, spread, usual);
}

export const washPoints = (hero: SetupHero): SetupHero => ({ ...hero, spread: STAT_KEYS.map(() => 0) });

export const recommendPoints = (hero: SetupHero): SetupHero => ({ ...hero, spread: null });

const readSpread = (hero: Record<string, unknown>, red: number): number[] | null => {
  if (Array.isArray(hero.spread)) {
    const spread = hero.spread;
    const valid =
      spread.length === STAT_KEYS.length &&
      spread.every((value) => typeof value === 'number' && Number.isInteger(value) && value >= 0) &&
      sum(spread as number[]) <= totalPoints(red);
    return valid ? (spread as number[]) : null;
  }
  const legacy = STAT_KEYS.indexOf(hero.alloc as StatKey);
  return legacy < 0 ? null : STAT_KEYS.map((_, k) => (k === legacy ? totalPoints(red) : 0));
};

export function normalizeTeam(raw: unknown, cards: CardNames, formations: readonly string[]): SetupTeam {
  const team = emptyTeam();
  if (!isRecord(raw)) return team;
  if (typeof raw.formation === 'string' && formations.includes(raw.formation)) team.formation = raw.formation;
  const heroes = Array.isArray(raw.heroes) ? raw.heroes : [];
  const usedHeroes = new Set<string>();
  const usedSkills = new Set<string>();
  for (let slot = 0; slot < TEAM_SIZE; slot++) {
    const hero = heroes[slot];
    if (!isRecord(hero)) continue;
    const target = team.heroes[slot];
    const name = typeof hero.name === 'string' ? hero.name : null;
    if (!name || !cards.heroes[name] || usedHeroes.has(name)) continue;
    usedHeroes.add(name);
    target.name = name;
    target.red = level(hero.red);
    target.grade = level(hero.grade);
    target.spread = readSpread(hero, target.red);
    const skills = Array.isArray(hero.skills) ? hero.skills : [];
    for (const field of [0, 1] as const) {
      const skill = skills[field];
      if (typeof skill !== 'string' || !(skill in cards.skills) || usedSkills.has(skill) || skill === cards.heroes[name].skill) continue;
      usedSkills.add(skill);
      target.skills[field] = skill;
      if (Array.isArray(hero.carriedRed)) target.carriedRed[field] = level(hero.carriedRed[field]);
    }
  }
  return team;
}

export function parseSetup(raw: unknown, cards: CardNames, formations: readonly string[]): SimulatorSetup {
  if (!isRecord(raw) || !supportedSetup(raw.version)) return emptySetup();
  return {
    version: SIMULATOR_STORAGE_VERSION,
    mine: normalizeTeam(raw.mine, cards, formations),
    theirs: normalizeTeam(raw.theirs, cards, formations),
    mode: raw.mode === 'all' ? 'all' : 'one',
    season: typeof raw.season === 'number' && Number.isInteger(raw.season) && raw.season > 0 ? raw.season : undefined,
  };
}

export const teamComplete = (team: SetupTeam): boolean => team.heroes.every((hero) => hero.name);

export const toSimTeam = (team: SetupTeam): SimTeam => ({
  formation: team.formation,
  heroes: team.heroes.map((hero) => ({
    name: hero.name ?? '',
    skills: hero.skills.filter((skill): skill is string => Boolean(skill)),
    red: hero.red,
    grade: hero.grade,
    carriedRed: hero.carriedRed.filter((_, field) => Boolean(hero.skills[field])),
    spread: hero.spread,
  })),
});

export const teamFromBuild = (formation: string, heroes: PlacedHero[]): SetupTeam => ({
  formation,
  heroes: Array.from({ length: TEAM_SIZE }, (_, slot) => {
    const hero = heroes[slot];
    return hero
      ? {
          name: hero.name,
          skills: [hero.skills[0] ?? null, hero.skills[1] ?? null],
          red: level(hero.red),
          grade: level(hero.grade),
          carriedRed: [level(hero.carriedRed?.[0]), level(hero.carriedRed?.[1])],
          spread: null,
        }
      : emptyHero();
  }),
});
