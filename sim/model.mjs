import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAll } from './load.mjs';
import { buildStatLookup } from './replay.mjs';
import { C } from './engine/formulas.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FITTED_PATH = path.join(HERE, 'fitted.json');

export function loadEngineModel({ constants = C } = {}) {
  const fitted = fs.existsSync(FITTED_PATH) ? JSON.parse(fs.readFileSync(FITTED_PATH, 'utf8')) : null;
  const table = (o) => new Map(Object.entries(o ?? {}));
  return {
    C: constants, skills: table(fitted?.skills), heals: table(fitted?.heals), props: table(fitted?.props), statLookup: null, fitted,
    engine: fitted?.engine ?? null, calibration: fitted?.calibration ?? null, skillIds: fitted?.skillIds ?? {},
  };
}

export function loadModel({ constants = C } = {}) {
  const { battles } = loadAll();
  return { ...loadEngineModel({ constants }), statLookup: buildStatLookup(battles.filter((b) => b.split === 'train')) };
}
