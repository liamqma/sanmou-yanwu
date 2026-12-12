import type { StatKey } from './simulatorSetup';

export type HeroStats = Record<string, Record<StatKey, number>>;

let loading: Promise<HeroStats> | null = null;

export const loadHeroStats = (): Promise<HeroStats> => {
  loading ??= fetch('/game-data/database.json')
    .then((response) => {
      if (!response.ok) throw new Error(`database: HTTP ${response.status}`);
      return response.json() as Promise<{ heroes: Record<string, { stats: Record<StatKey, number> }> }>;
    })
    .then(({ heroes }) => Object.fromEntries(Object.entries(heroes).map(([name, hero]) => [name, hero.stats])));
  loading.catch(() => {
    loading = null;
  });
  return loading;
};
