import type { RoundType } from '../types/game';
import type { PreferenceModelArtifact, PreferencePrediction } from '../types/telemetryData';

type PreferenceSnapshot = {
  preference_model: Pick<PreferenceModelArtifact, 'status' | 'version' | 'feature_schema_version' | 'weights'> | null;
};

export interface PreferenceContext {
  roundType: RoundType;
  poolBefore: {
    heroes: string[];
    skills: string[];
    heroSupport?: string;
    skillsSupport?: string[];
  };
  offeredSets: string[][];
}

const featureId = (...parts: unknown[]): string => JSON.stringify(parts);

export const preferenceFeatures = (
  context: PreferenceContext,
  optionIndex: number
): Record<string, number> => {
  const features: Record<string, number> = { [featureId('position', optionIndex)]: 1 };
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

export const normalizePreferenceForDisplay = (
  probabilities: [number, number, number],
  units = 1000
): [number, number, number] => {
  const scaled = probabilities.map((probability) => probability * units);
  const whole = scaled.map(Math.floor);
  const order = [0, 1, 2].sort(
    (left, right) => scaled[right] - whole[right] - (scaled[left] - whole[left]) || left - right
  );
  const remainder = units - whole.reduce((sum, value) => sum + value, 0);
  for (let index = 0; index < remainder; index += 1) whole[order[index % 3]] += 1;
  return whole.map((value) => value / units) as [number, number, number];
};

export const predictPlayerPreference = (
  artifact: PreferenceSnapshot,
  context: PreferenceContext
): PreferencePrediction | null => {
  const model = artifact.preference_model;
  if (
    !model ||
    model.status !== 'ready' ||
    !model.version ||
    model.feature_schema_version !== 2 ||
    context.offeredSets.length !== 3 ||
    context.offeredSets.some((set) => set.length === 0)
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

export const choicePercentages = (artifact: PreferenceSnapshot, context: PreferenceContext): number[] | null => {
  const prediction = predictPlayerPreference(artifact, context);
  if (!prediction) return null;
  return normalizePreferenceForDisplay(prediction.probabilities, 100).map(value => Math.round(value * 100));
};
