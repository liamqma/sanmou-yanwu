import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { database } from '../../data';
import { api } from '../api';
import { runLineup } from '../lineupClient';
import { getCachedTelemetryData, preloadTelemetryData } from '../telemetryData';
import type { TelemetryData } from '../../types/telemetryData';

vi.mock('../lineupClient', () => ({ runLineup: vi.fn() }));
vi.mock('../telemetryData', () => ({
  getCachedTelemetryData: vi.fn(() => null),
  preloadTelemetryData: vi.fn(),
}));

const compareChineseNames = (a: string, b: string): number =>
  a.localeCompare(b, 'zh-Hans-CN');

const model = JSON.parse(
  readFileSync(resolve(__dirname, '../../../public/game-data/lineup_model.json'), 'utf8')
);
// The first two vocabulary entries are the unknown and empty-slot tokens.
const priors = (names: string[], values: number[]) =>
  new Map(names.map((name, index) => [name, values[index]] as const).slice(2));
const byPrior = (prior: Map<string, number>) => (a: string, b: string) =>
  (prior.get(b) ?? -Infinity) - (prior.get(a) ?? -Infinity) || compareChineseNames(a, b);

describe('database items', () => {
  test('keeps full catalogs and exposes season metadata with a combined maximum', async () => {
    const items = await api.getDatabaseItems();
    const heroNames = Object.keys(database.heroes);
    const skillNames = Object.keys(database.skills);
    const expectedMaxSeason = Math.max(
      ...Object.values(database.heroes).map((hero) => hero.season),
      ...Object.values(database.skills).map((skill) => skill.season)
    );

    expect(new Set(items.heroes)).toEqual(new Set(heroNames));
    expect(new Set(items.skills)).toEqual(new Set(skillNames));
    expect(items.maxSeason).toBe(expectedMaxSeason);

    for (const name of heroNames) {
      expect(items.heroMetadata[name]).toEqual({ season: database.heroes[name].season });
    }
    for (const name of skillNames) {
      expect(items.skillMetadata[name]).toEqual({ season: database.skills[name].season });
    }
  });

  test('lists the cards players field most first, then by Chinese name', async () => {
    const items = await api.getDatabaseItems();
    const heroPrior = priors(model.heroes, model.hero_prior);
    const skillPrior = priors(model.skills, model.skill_prior);

    expect(items.heroes).toEqual(Object.keys(database.heroes).sort(byPrior(heroPrior)));
    expect(heroPrior.get(items.heroes[0])).toBe(Math.max(...heroPrior.values()));
    const fielded = items.heroes.filter((hero) => heroPrior.has(hero));
    expect(items.heroes.slice(0, fielded.length)).toEqual(fielded);
    const unseen = items.heroes.slice(fielded.length);
    expect(unseen).toEqual([...unseen].sort(compareChineseNames));

    for (const skills of [items.skills, items.regularSkills, items.orangeRegularSkills]) {
      expect(skills).toEqual([...skills].sort(byPrior(skillPrior)));
    }
    expect(skillPrior.get(items.regularSkills[0])).toBe(Math.max(...skillPrior.values()));
    expect(items.heroSkills).toEqual([...items.heroSkills].sort(compareChineseNames));
  });

  test('treats explicitly marked shadow skills as hero skills only', async () => {
    const items = await api.getDatabaseItems();
    const shadowSkills = ['曲辞谄媚', '猿臂善射'];

    for (const skill of shadowSkills) {
      expect(database.skills[skill]?.shadow).toBe(true);
      expect(items.skills).toContain(skill);
      expect(items.heroSkills).toContain(skill);
      expect(items.regularSkills).not.toContain(skill);
      expect(items.orangeRegularSkills).not.toContain(skill);
    }
  });
});

describe('recommendation', () => {
  test('asks the lineup model about the whole pool and reports each gap to the best set', async () => {
    vi.mocked(runLineup).mockResolvedValue({
      version: '9:0123456789abcdef',
      recommended: 1,
      options: [-30, -28.5, -29].map((score) => ({ score, teams: [] })),
      unknown: { heroes: ['丙'], skills: [] },
    });
    const sets = [['甲'], ['乙'], ['丙']];

    const recommendation = await api.getRecommendation('hero', sets, {
      current_heroes: ['主将'],
      current_skills: ['主战法'],
      support_hero: '支援将',
      support_skills: ['支援战法'],
      round_number: 4,
      round_history: [],
    });

    expect(runLineup).toHaveBeenCalledWith(
      'pick',
      { heroes: ['主将', '支援将'], skills: ['主战法', '支援战法'], options: sets, kind: 'hero' },
      undefined
    );
    expect(recommendation).toMatchObject({
      recommended_set_index: 1,
      recommended_set: ['乙'],
      model_version: '9:0123456789abcdef',
      unknown: { heroes: ['丙'], skills: [] },
      preference: null,
      round_info: { round_number: 4, round_type: 'hero' },
    });
    // The telemetry file starts loading with the first analysis.
    expect(preloadTelemetryData).toHaveBeenCalled();
    expect(recommendation.analysis.map(({ set_index, gap }) => [set_index, gap])).toEqual([
      [0, -1.5],
      [1, 0],
      [2, -0.5],
    ]);
  });

  test('adds how likely players are to pick each set once the telemetry file has loaded', async () => {
    vi.mocked(runLineup).mockResolvedValue({
      version: '9:0123456789abcdef',
      recommended: 0,
      options: [-30, -32, -34].map((score) => ({ score, teams: [] })),
      unknown: { heroes: [], skills: [] },
    });
    vi.mocked(getCachedTelemetryData).mockReturnValue({
      preference_model: {
        status: 'ready',
        version: 'preference-v2:0123456789abcdef',
        feature_schema_version: 2,
        // Players like the third set's card and whatever goes with the support hero.
        weights: { '["item","skill","丙"]': 3, '["pool_item","hero","支援将","skill","乙"]': 1 },
      },
    } as unknown as TelemetryData);

    const recommendation = await api.getRecommendation('skill', [['甲'], ['乙'], ['丙']], {
      current_heroes: ['主将'],
      current_skills: ['主战法'],
      support_hero: '支援将',
      support_skills: [],
      round_number: 2,
      round_history: [],
    });

    // The players' favourite is not the recommended set, and the recommendation stands.
    expect(recommendation.recommended_set_index).toBe(0);
    expect(recommendation.preference).toEqual({
      version: 'preference-v2:0123456789abcdef',
      probabilities: [0.042, 0.114, 0.844],
    });
  });
});
