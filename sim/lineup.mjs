import fs from 'node:fs';
import path from 'node:path';
import { loadDatabase, researchDir } from './load.mjs';
import { prescanInitialProps, hkey } from './replay.mjs';
import * as F from './engine/formulas.mjs';
import { simulate as run } from './engine/engine.mjs';

const _data = new WeakMap();
export function engineData(model) {
  const ids = model?.skillIds ?? {};
  if (!_data.has(ids)) { const db = loadDatabase(); _data.set(ids, { bonds: db.bonds ?? {}, skills: db.skills, skillId: (name) => ids[name] ?? 0 }); }
  return _data.get(ids);
}

export function simulate(lineup, opts = {}) {
  return run(lineup, { data: engineData(opts.model), ...opts });
}

const seasons = new Map();

function seasonOf(b) {
  if (b.season != null) return b.season;
  if (!b.folder) return undefined;
  if (!seasons.has(b.folder)) {
    const file = path.join(researchDir(), 'reports', b.folder, 'manifest.json');
    const value = fs.existsSync(file) ? Number(JSON.parse(fs.readFileSync(file, 'utf8')).season) : null;
    seasons.set(b.folder, Number.isInteger(value) && value > 0 ? value : undefined);
  }
  return seasons.get(b.folder);
}

export function lineupFromBattle(b, model) {
  const init = prescanInitialProps(b);
  const stats0 = b.statistics?.staticsRecords ?? {};
  const DBK = ['wl', 'zl', 'ts', 'xg'];
  const country = new Map();
  for (const e of b.events) { if (e.name === 'BattleRound') break; if (e.name === 'BattleCountryBuff') country.set(e.f.teamId, e.f.countryP / 1000); }
  return {
    battleId: b.id,
    season: seasonOf(b),
    sides: b.sides.map((s) => ({
      teamId: s.teamId, role: s.role, formationId: s.formationId, countryPct: country.get(s.teamId) ?? 0,
      heroes: s.heroes.map((h) => ({
        heroId: h.heroId, name: h.name, dbName: h.dbName, slot: h.slot, position: h.position, troopType: h.troopType, camp: h.camp, red: h.red ?? 0, grade: h.grade ?? 0,
        troops: stats0[hkey(s.teamId, h.heroId)]?.['0']?.troop_num ?? h.originTroops,
        stats: [1, 2, 3, 4].map((p) => {
          const v = init.get(`${hkey(s.teamId, h.heroId)}|${p}`);
          if (v != null) return v / 10000;
          const l = model.statLookup?.get(s.teamId, h.heroId, p, h.red ?? 0);
          if (l) return l.v / 10000;
          const db = h.dbStats; if (!db) return 100;
          const top = [0, 1, 2, 3].reduce((a, k) => (db[DBK[k]] > db[DBK[a]] ? k : a), 0);
          return db[DBK[p - 1]] + (p - 1 === top ? 50 + F.C.RED_ALLOC * (h.red ?? 0) : 0);
        }),
        skills: h.skills,
      })),
    })),
  };
}
