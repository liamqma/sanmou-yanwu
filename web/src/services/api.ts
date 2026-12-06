import { database, POPULARITY } from '../data';
import { stratagemSupportSkills } from './gameLogic';
import type { DatabaseItems, RoundType, GameState, Recommendation } from '../types/game';
import { runLineup } from './lineupClient';
import { predictPlayerPreference } from './preferenceModel';
import { getCachedTelemetryData, preloadTelemetryData } from './telemetryData';

const compareChineseNames = (a: string, b: string): number =>
  a.localeCompare(b, 'zh-Hans-CN');

const byPopularity =
  (popularity: Record<string, number>) =>
  (a: string, b: string): number =>
    (popularity[b] ?? -Infinity) - (popularity[a] ?? -Infinity) || compareChineseNames(a, b);

export const api = {
  getDatabaseItems: async (): Promise<DatabaseItems> => {
    const heroEntries = Object.entries(database.heroes);
    const skillEntries = Object.entries(database.skills);
    const compareSkills = byPopularity(POPULARITY.skills);

    const heroSkillSet = new Set([
      ...heroEntries.map(([, hero]) => hero.skill).filter(Boolean),
      ...skillEntries.filter(([, skill]) => skill.shadow === true).map(([name]) => name),
    ]);
    const heroSkills = [...heroSkillSet].sort(compareChineseNames);
    const regular = skillEntries.filter(([name]) => !heroSkillSet.has(name));
    const names = (entries: typeof skillEntries) =>
      entries.map(([name]) => name).sort(compareSkills);
    const seasons = (entries: [string, { season: number }][]) =>
      Object.fromEntries(entries.map(([name, item]) => [name, { season: item.season }]));
    const regularSkills = names(regular);
    const maxSeason = [...heroEntries, ...skillEntries].reduce(
      (latest, [, item]) =>
        Number.isInteger(item.season) && item.season >= 1
          ? Math.max(latest, item.season)
          : latest,
      1
    );

    return {
      heroes: heroEntries.map(([name]) => name).sort(byPopularity(POPULARITY.heroes)),
      heroMetadata: seasons(heroEntries),
      skillMetadata: seasons(skillEntries),
      skills: [...new Set([...regularSkills, ...heroSkills])].sort(compareSkills),
      regularSkills,
      orangeRegularSkills: names(regular.filter(([, skill]) => skill.color === 'orange')),
      heroSkills,
      maxSeason,
    };
  },

  getRecommendation: async (
    roundType: RoundType,
    availableSets: string[][],
    gameState: GameState,
    onProgress?: (progress: number) => void
  ): Promise<Recommendation> => {
    preloadTelemetryData();
    const result = await runLineup(
      'pick',
      {
        heroes: [
          ...(gameState.current_heroes || []),
          ...(gameState.support_hero ? [gameState.support_hero] : []),
        ],
        skills: [
          ...(gameState.current_skills || []),
          ...(gameState.support_skills || []),
          ...stratagemSupportSkills(gameState),
        ],
        options: availableSets,
        kind: roundType,
      },
      onProgress
    );
    const best = result.options[result.recommended].score;
    const telemetryData = getCachedTelemetryData();
    return {
      recommended_set_index: result.recommended,
      recommended_set: availableSets[result.recommended] || [],
      analysis: result.options.map(({ score, teams }, index) => ({
        set_index: index,
        score,
        gap: score - best,
        teams,
      })),
      model_version: result.version,
      unknown: result.unknown,
      preference: telemetryData
        ? predictPlayerPreference(telemetryData, {
            roundType,
            poolBefore: {
              heroes: [...(gameState.current_heroes || [])],
              skills: [...(gameState.current_skills || []), ...stratagemSupportSkills(gameState)],
              ...(gameState.support_hero ? { heroSupport: gameState.support_hero } : {}),
              ...(gameState.support_skills?.length
                ? { skillsSupport: [...gameState.support_skills] }
                : {}),
            },
            offeredSets: availableSets,
          })
        : null,
      round_info: { round_number: gameState.round_number || 1, round_type: roundType },
    };
  },
};
