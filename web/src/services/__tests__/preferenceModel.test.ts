import telemetryRaw from '../../../public/game-data/telemetry_data.json';
import {
  normalizePreferenceForDisplay,
  predictPlayerPreference,
  preferenceFeatures,
  type PreferenceContext,
} from '../preferenceModel';
import { parseTelemetryData } from '../telemetryData';
import type { TelemetryData } from '../../types/telemetryData';

const CONTEXT: PreferenceContext = {
  roundType: 'skill',
  poolBefore: { heroes: ['J'], skills: [] },
  offeredSets: [['a'], ['b'], ['c']],
};

const rounded = (features: Record<string, number>) =>
  Object.fromEntries(Object.entries(features).map(([key, value]) => [key, Number(value.toFixed(9))]));

const artifact = (weights: Record<string, number>, model: Record<string, unknown> = {}): TelemetryData =>
  ({
    preference_model: {
      status: 'ready',
      version: 'preference-v2:0123456789abcdef',
      feature_schema_version: 2,
      weights,
      ...model,
    },
  }) as unknown as TelemetryData;

describe('player-choice features', () => {
  test('are the set\'s position, its cards and its cards with the pool', () => {
    expect(rounded(preferenceFeatures(CONTEXT, 0))).toEqual({
      '["position",0]': 1,
      '["item","skill","a"]': 1,
      '["pool_item","hero","J","skill","a"]': 1,
    });
  });

  test('pair every offered card with the pool and its support cards', () => {
    const features = preferenceFeatures(
      {
        ...CONTEXT,
        roundType: 'hero',
        poolBefore: { heroes: ['J'], skills: ['j'], heroSupport: 'K', skillsSupport: ['k'] },
        offeredSets: [['A', 'B'], ['C', 'D'], ['E', 'F']],
      },
      0
    );

    expect(Object.keys(features).filter((key) => key.startsWith('["pool_item"'))).toEqual([
      '["pool_item","hero","J","hero","A"]',
      '["pool_item","skill","j","hero","A"]',
      '["pool_item","hero","K","hero","A"]',
      '["pool_item","skill","k","hero","A"]',
      '["pool_item","hero","J","hero","B"]',
      '["pool_item","skill","j","hero","B"]',
      '["pool_item","hero","K","hero","B"]',
      '["pool_item","skill","k","hero","B"]',
    ]);
  });
});

describe('player-choice prediction', () => {
  test('turns the weights into thousandths that add up to one', () => {
    const prediction = predictPlayerPreference(
      artifact({ '["item","skill","a"]': 1.8, '["position",2]': 0.5, '["pool_item","hero","J","skill","c"]': -1.8 }),
      CONTEXT
    );

    expect(prediction).toEqual({
      version: 'preference-v2:0123456789abcdef',
      probabilities: [0.826, 0.137, 0.037],
    });
  });

  test('gives the leftover thousandths to the largest remainders', () => {
    expect(normalizePreferenceForDisplay([1 / 3, 1 / 3, 1 / 3])).toEqual([0.334, 0.333, 0.333]);
    expect(normalizePreferenceForDisplay([0.6249, 0.2502, 0.1249])).toEqual([0.625, 0.25, 0.125]);
  });

  test('predicts nothing without a ready online model or a complete offer', () => {
    const weights = { '["position",0]': 2 };
    expect(predictPlayerPreference(artifact(weights, { status: 'quality_gate_failed' }), CONTEXT)).toBeNull();
    expect(predictPlayerPreference(artifact(weights, { version: null }), CONTEXT)).toBeNull();
    expect(predictPlayerPreference(artifact(weights, { feature_schema_version: 1 }), CONTEXT)).toBeNull();
    expect(predictPlayerPreference({ preference_model: null } as unknown as TelemetryData, CONTEXT)).toBeNull();
    expect(predictPlayerPreference(artifact(weights), { ...CONTEXT, offeredSets: [['a'], [], ['c']] })).toBeNull();
  });

  test('reads the published telemetry file', () => {
    const prediction = predictPlayerPreference(
      parseTelemetryData(JSON.parse(JSON.stringify(telemetryRaw))),
      CONTEXT
    );

    expect(prediction?.version).toMatch(/^preference-v2:[0-9a-f]{16}$/);
    expect(prediction?.probabilities.reduce((sum, probability) => sum + probability, 0)).toBeCloseTo(1, 9);
  });
});
