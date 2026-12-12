import { storage } from '../utils/storage';
import type { Allocation, SimTeam } from './simulatorProtocol';

export const SIMULATOR_STORAGE_VERSION = 1;
export const DEFAULT_FORMATION = '箕形阵';
export const TEAM_SIZE = 3;
export const MAX_RED = 5;
export const ALLOCATIONS: { value: Allocation; label: string }[] = [
  { value: 'auto', label: '推荐' },
  { value: 'wl', label: '武力' },
  { value: 'zl', label: '智力' },
  { value: 'ts', label: '统率' },
  { value: 'xg', label: '先攻' },
];

export type OpponentMode = 'one' | 'all';

export interface SetupHero {
  name: string | null;
  skills: [string | null, string | null];
  red: number;
  alloc: Allocation;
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
}

export interface CardNames {
  heroes: Record<string, { skill: string }>;
  skills: Record<string, unknown>;
}

export interface PlacedHero {
  name: string;
  skills: (string | null)[];
  red?: number;
}

const emptyHero = (): SetupHero => ({ name: null, skills: [null, null], red: 0, alloc: 'auto' });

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

const allocations = new Set(ALLOCATIONS.map(({ value }) => value));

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
    if (typeof hero.red === 'number' && Number.isInteger(hero.red)) target.red = Math.min(MAX_RED, Math.max(0, hero.red));
    if (typeof hero.alloc === 'string' && allocations.has(hero.alloc as Allocation)) target.alloc = hero.alloc as Allocation;
    const name = typeof hero.name === 'string' ? hero.name : null;
    if (!name || !cards.heroes[name] || usedHeroes.has(name)) continue;
    usedHeroes.add(name);
    target.name = name;
    const skills = Array.isArray(hero.skills) ? hero.skills : [];
    for (const field of [0, 1] as const) {
      const skill = skills[field];
      if (typeof skill !== 'string' || !(skill in cards.skills) || usedSkills.has(skill) || skill === cards.heroes[name].skill) continue;
      usedSkills.add(skill);
      target.skills[field] = skill;
    }
  }
  return team;
}

export function parseSetup(raw: unknown, cards: CardNames, formations: readonly string[]): SimulatorSetup {
  if (!isRecord(raw) || raw.version !== SIMULATOR_STORAGE_VERSION) return emptySetup();
  return {
    version: SIMULATOR_STORAGE_VERSION,
    mine: normalizeTeam(raw.mine, cards, formations),
    theirs: normalizeTeam(raw.theirs, cards, formations),
    mode: raw.mode === 'all' ? 'all' : 'one',
  };
}

export const teamComplete = (team: SetupTeam): boolean => team.heroes.every((hero) => hero.name);

export const toSimTeam = (team: SetupTeam): SimTeam => ({
  formation: team.formation,
  heroes: team.heroes.map((hero) => ({
    name: hero.name ?? '',
    skills: hero.skills.filter((skill): skill is string => Boolean(skill)),
    red: hero.red,
    alloc: hero.alloc,
  })),
});

export const teamFromBuild = (formation: string, heroes: PlacedHero[]): SetupTeam => ({
  formation,
  heroes: Array.from({ length: TEAM_SIZE }, (_, slot) => {
    const hero = heroes[slot];
    return hero
      ? { name: hero.name, skills: [hero.skills[0] ?? null, hero.skills[1] ?? null], red: hero.red ?? 0, alloc: 'auto' }
      : emptyHero();
  }),
});

export function storeMineTeam(heroes: PlacedHero[]): void {
  const stored = storage.loadSimulator();
  const base = isRecord(stored) && stored.version === SIMULATOR_STORAGE_VERSION ? stored : emptySetup();
  storage.saveSimulator({ ...base, mine: teamFromBuild(DEFAULT_FORMATION, heroes) });
}
