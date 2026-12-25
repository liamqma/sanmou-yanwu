import { storage } from '../utils/storage';

export const SIMULATOR_STORAGE_VERSION = 3;
export const supportedSetup = (version: unknown) => version === 1 || version === 2 || version === SIMULATOR_STORAGE_VERSION;
export const DEFAULT_FORMATION = '箕形阵';
export const TEAM_SIZE = 3;
export const MAX_RED = 5;

export interface PlacedHero {
  name: string;
  skills: (string | null)[];
  red?: number;
  grade?: number;
  carriedRed?: number[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export function storeMineTeam(heroes: PlacedHero[]): void {
  const stored = storage.loadSimulator();
  const base =
    isRecord(stored) && supportedSetup(stored.version)
      ? stored
      : { theirs: null, mode: 'one' };
  storage.saveSimulator({
    ...base,
    season: storage.loadSelectedSeason() ?? undefined,
    version: SIMULATOR_STORAGE_VERSION,
    mine: {
      formation: DEFAULT_FORMATION,
      heroes: Array.from({ length: TEAM_SIZE }, (_, slot) => {
        const hero = heroes[slot];
        return hero
          ? { ...hero, skills: [hero.skills[0] ?? null, hero.skills[1] ?? null], red: hero.red ?? 0, spread: null }
          : null;
      }),
    },
  });
}
