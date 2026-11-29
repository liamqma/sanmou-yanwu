import type { RoundType } from '../types/game';
import type { PreferencePrediction, TelemetryData } from '../types/telemetryData';

export interface PreferenceContext {
  roundNumber: number;
  roundType: RoundType;
  poolBefore: {
    heroes: string[];
    skills: string[];
    heroSupport?: string;
    skillsSupport?: string[];
  };
  offeredSets: string[][];
  /** The lineup model's score for each offered set. */
  scores: number[];
}

// Mirror `_online_preference_features` in data/telemetry_incremental_state.py.
const LINEUP_SCORE_SCALE = 3;
const SCORE_FEATURE_LIMIT = 10;

const featureId = (...parts: unknown[]): string => JSON.stringify(parts);

export const preferenceFeatures = (
  context: PreferenceContext,
  optionIndex: number
): Record<string, number> => {
  const mean = context.scores.reduce((sum, score) => sum + score, 0) / 3;
  const score = Math.max(
    -SCORE_FEATURE_LIMIT,
    Math.min(SCORE_FEATURE_LIMIT, ((context.scores[optionIndex] - mean) / 10) * LINEUP_SCORE_SCALE)
  );
  const features: Record<string, number> = {
    [featureId('score')]: score,
    [featureId('round_score', context.roundNumber)]: score,
    [featureId('score', 'lineup')]: score,
    [featureId('round_score', 'lineup', context.roundNumber)]: score,
    [featureId('position', optionIndex)]: 1,
  };
  const pool: [RoundType, string][] = [
    ...context.poolBefore.heroes.map((item): [RoundType, string] => ['hero', item]),
    ...context.poolBefore.skills.map((item): [RoundType, string] => ['skill', item]),
    ...(context.poolBefore.heroSupport
      ? ([['hero', context.poolBefore.heroSupport]] as [RoundType, string][])
      : []),
    ...(context.poolBefore.skillsSupport || []).map((item): [RoundType, string] => ['skill', item]),
  ];
  for (const item of context.offeredSets[optionIndex]) {
    features[featureId('item', context.roundType, item)] = 1;
    for (const [poolType, poolItem] of pool) {
      features[featureId('pool_item', poolType, poolItem, context.roundType, item)] = 1;
    }
  }
  return features;
};

const softmax = (values: number[]): [number, number, number] => {
  const maximum = Math.max(...values);
  const exponentials = values.map((value) => Math.exp(Math.max(-700, value - maximum)));
  const total = exponentials.reduce((sum, value) => sum + value, 0);
  return exponentials.map((value) => value / total) as [number, number, number];
};

/** Thousandths that add up to exactly 1: what the page shows and telemetry stores. */
export const normalizePreferenceForDisplay = (
  probabilities: [number, number, number]
): [number, number, number] => {
  const scaled = probabilities.map((probability) => probability * 1000);
  const units = scaled.map(Math.floor);
  const order = [0, 1, 2].sort(
    (left, right) => scaled[right] - units[right] - (scaled[left] - units[left]) || left - right
  );
  const remainder = 1000 - units.reduce((sum, value) => sum + value, 0);
  for (let index = 0; index < remainder; index += 1) units[order[index % 3]] += 1;
  return units.map((value) => value / 1000) as [number, number, number];
};

/** How likely players are to pick each offered set, from past choices. */
export const predictPlayerPreference = (
  artifact: TelemetryData,
  context: PreferenceContext
): PreferencePrediction | null => {
  const model = artifact.preference_model;
  if (
    !model ||
    model.status !== 'ready' ||
    !model.version ||
    model.feature_schema_version !== 2 ||
    context.offeredSets.length !== 3 ||
    context.offeredSets.some((set) => set.length === 0) ||
    context.scores.length !== 3 ||
    context.scores.some((score) => !Number.isFinite(score))
  ) {
    return null;
  }
  const utilities = [0, 1, 2].map((optionIndex) =>
    Object.entries(preferenceFeatures(context, optionIndex)).reduce(
      (sum, [key, value]) => sum + (model.weights[key] || 0) * value,
      0
    )
  );
  return {
    version: model.version,
    probabilities: normalizePreferenceForDisplay(softmax(utilities)),
  };
};
