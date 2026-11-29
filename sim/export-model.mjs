// Writes web/src/sim/model.json: what the engine needs in the browser (fitted tables, engine scales, skill ids)
// plus the accuracy measured on the held-out reports, which the simulator page shows next to its results.
//   OPENSSL_CONF=/dev/null node export-model.mjs [--seeds 200]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAll, loadStatic } from './load.mjs';
import { loadModel } from './model.mjs';
import { simulateBattle } from './forward.mjs';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web/src/sim/model.json');
const i = process.argv.indexOf('--seeds');
const seeds = i >= 0 ? Number(process.argv[i + 1]) : 200;
const { battles } = loadAll();
const st = loadStatic();
const model = loadModel();
const held = battles.filter((b) => b.split !== 'train');
const quant = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) * p)]; };
let right = 0, decisive = 0, decisiveRight = 0, sides = 0, inBand = 0, roundsIn = 0;
const rel = [];
for (const b of held) {
  const s = simulateBattle(b, model, seeds);
  const top = ['attacker', 'defensive', 'draw'].reduce((a, c) => (s.p[c] > s.p[a] ? c : a), 'attacker');
  if (top === b.result) right++;
  if (b.result !== 'draw') { decisive++; if ((s.p.attacker >= s.p.defensive ? 'attacker' : 'defensive') === b.result) decisiveRight++; }
  if (b.endRound >= s.bands.rounds[0] && b.endRound <= s.bands.rounds[1]) roundsIn++;
  const tot = new Map(b.heroTotals.map((h) => [h.teamHeroKey, h]));
  b.sides.forEach((side, k) => {
    const actual = side.heroes.reduce((x, h) => x + (tot.get(`${side.teamId}_${h.heroId}`)?.totalDamage ?? 0), 0);
    if (actual <= 200) return;
    sides++; if (actual >= s.bands.sideDmg[k][0] && actual <= s.bands.sideDmg[k][1]) inBand++;
    rel.push(Math.abs(s.sideDmg[k] - actual) / actual);
  });
}
const r3 = (x) => +x.toFixed(3);
const names = Object.keys(st.db.skills);
const out = {
  constants: model.C,
  props: Object.fromEntries([...model.props].map(([k, v]) => [k, { mode: v.mode, a: v.a, b: v.b }])),
  heals: Object.fromEntries([...model.heals].filter(([, v]) => v.rate != null).map(([k, v]) => [k, { rate: v.rate, mode: v.mode }])),
  engine: model.engine, calibration: model.calibration,
  skillIds: Object.fromEntries(names.map((n) => [n, st.skillIdByName(n)]).filter(([, id]) => id != null)),
  accuracy: {
    reports: battles.length, heldOut: held.length, seeds,
    outcomeRight: r3(right / held.length), winnerRight: r3(decisiveRight / decisive), decisive,
    sideDamageInBand: r3(inBand / sides), sideDamageMedianError: r3(quant(rel, 0.5)), roundsInBand: r3(roundsIn / held.length),
  },
};
fs.writeFileSync(OUT, `${JSON.stringify(out)}\n`);
console.log(`wrote ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB): ${Object.keys(out.props).length} property laws, ${Object.keys(out.heals).length} heal rates, ${names.length} skills; accuracy ${JSON.stringify(out.accuracy)}`);
