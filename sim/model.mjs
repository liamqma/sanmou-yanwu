// Model = formula constants + the fitted tables of fitted.json, and for report work the base-stat lookup.
// Everything fitted comes from TRAIN battles.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAll } from './load.mjs';
import { buildStatLookup } from './replay.mjs';
import { C } from './engine/formulas.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FITTED_PATH = path.join(HERE, 'fitted.json');

/** What the forward engine needs. No report is read, so a lineup typed by name can be simulated anywhere. */
export function loadEngineModel({ constants = C } = {}) {
  const fitted = fs.existsSync(FITTED_PATH) ? JSON.parse(fs.readFileSync(FITTED_PATH, 'utf8')) : null;
  const table = (o) => new Map(Object.entries(o ?? {}));
  return {
    C: constants, skills: table(fitted?.skills), heals: table(fitted?.heals), props: table(fitted?.props), statLookup: null, fitted,
    engine: fitted?.engine ?? null, calibration: fitted?.calibration ?? null, skillIds: fitted?.skillIds ?? {},
  };
}

/** The engine model plus the base stats seen in the train reports (replay and report lineups need them). */
export function loadModel({ constants = C } = {}) {
  const { battles } = loadAll();
  return { ...loadEngineModel({ constants }), statLookup: buildStatLookup(battles.filter((b) => b.split === 'train')) };
}
