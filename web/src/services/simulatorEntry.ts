import { storage } from '../utils/storage';

export const SIMULATOR_STORAGE_VERSION = 2;
export const DEFAULT_FORMATION = '箕形阵';
export const TEAM_SIZE = 3;
export const MAX_RED = 5;

export interface PlacedHero {
  name: string;
  skills: (string | null)[];
  red?: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export function storeMineTeam(heroes: PlacedHero[]): void {
  const stored = storage.loadSimulator();
  const base =
    isRecord(stored) && (stored.version === 1 || stored.version === SIMULATOR_STORAGE_VERSION)
      ? stored
      : { theirs: null, mode: 'one' };
  storage.saveSimulator({
    ...base,
    version: SIMULATOR_STORAGE_VERSION,
    mine: {
      formation: DEFAULT_FORMATION,
      heroes: Array.from({ length: TEAM_SIZE }, (_, slot) => {
        const hero = heroes[slot];
        return hero
          ? { name: hero.name, skills: [hero.skills[0] ?? null, hero.skills[1] ?? null], red: hero.red ?? 0, spread: null }
          : null;
      }),
    },
  });
}
