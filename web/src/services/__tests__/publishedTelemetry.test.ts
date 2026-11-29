import telemetryRaw from '../../../public/game-data/telemetry_data.json';
import { predictPlayerPreference } from '../preferenceModel';
import { parseTelemetryData } from '../telemetryData';

test('the site reads the published telemetry file and predicts player choices from it', () => {
  const telemetry = parseTelemetryData(JSON.parse(JSON.stringify(telemetryRaw)));
  const offeredSets = (telemetry.analytics?.items.heroes ?? []).slice(0, 3).map(({ name }) => [name]);

  const prediction = predictPlayerPreference(telemetry, {
    roundType: 'hero',
    poolBefore: { heroes: [], skills: [] },
    offeredSets,
  });

  expect(prediction).not.toBeNull();
  expect(prediction?.version).toBe(telemetry.preference_model?.version);
  expect(prediction?.probabilities.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 9);
});
