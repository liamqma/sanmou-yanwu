// Model = formula constants + per-skill fitted table + base-stat lookup. Everything fitted comes from TRAIN battles.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAll } from './load.mjs';
import { buildStatLookup } from './replay.mjs';
import { C } from '../web/src/sim/formulas.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FITTED_PATH = path.join(HERE, 'fitted.json');

export function loadModel({ skillsOverride = null, constants = C } = {}) {
  const { battles } = loadAll();
  const train = battles.filter((b) => b.split === 'train');
  let skills = new Map();
  const heals = new Map();
  const props = new Map();
  let fitted = null;
  if (skillsOverride) skills = skillsOverride;
  else if (fs.existsSync(FITTED_PATH)) {
    fitted = JSON.parse(fs.readFileSync(FITTED_PATH, 'utf8'));
    for (const [k, v] of Object.entries(fitted.skills)) skills.set(k, v);
    for (const [k, v] of Object.entries(fitted.heals ?? {})) heals.set(k, v);
    for (const [k, v] of Object.entries(fitted.props ?? {})) props.set(k, v);
  }
  return { C: constants, skills, heals, props, statLookup: buildStatLookup(train), fitted, engine: fitted?.engine ?? null, calibration: fitted?.calibration ?? null };
}
