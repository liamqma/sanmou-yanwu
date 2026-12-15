import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { catalogVersion } from '../src/catalogVersion.js';

export async function preferenceSnapshot(game) {
  const dir = game instanceof URL ? fileURLToPath(game) : game;
  const read = async name => JSON.parse(await readFile(resolve(dir, name), 'utf8'));
  const [database, data] = await Promise.all([
    read('database.json'),
    read('telemetry_data.json').catch(() => null),
  ]);
  const eventCount = data?.summary?.event_count;
  const { status, version, feature_schema_version, weights } = data?.preference_model || {};
  if (data?.catalog_version !== catalogVersion(database) || status !== 'ready' || !version ||
      feature_schema_version !== 2 || !Number.isSafeInteger(eventCount) || eventCount <= 0 ||
      !weights || Array.isArray(weights) || typeof weights !== 'object' ||
      !Object.keys(weights).length || !Object.values(weights).every(Number.isFinite)) {
    return { preference_model: null, eventCount: 0 };
  }
  return { preference_model: { status, version, feature_schema_version, weights }, eventCount };
}
