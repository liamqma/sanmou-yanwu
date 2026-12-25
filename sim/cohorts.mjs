import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadAll, researchDir, playsOldText } from './load.mjs';
import { buildStatLookup, walk } from './replay.mjs';
import { ActionBonuses } from './bonuses.mjs';
import { lineupFromBattle } from './lineup.mjs';
import { FULL_TROOPS } from './engine/lineup.mjs';

export const dateOf = (b) => b.folder.slice(0, 10);
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '') && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
export const oldRules = (b) => b.sides.some((s) => s.heroes.some((h) => h.skills.some((k) => playsOldText(b, k.name))));
export const trainingSet = (battles) => ({
  reports: battles.length,
  fingerprint: createHash('sha256').update(battles.map((b) => b.id).sort().join('\n')).digest('hex'),
});
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const matchKey = (battle) => battle.sides.map((s) => JSON.stringify([
  s.formationId,
  [...s.heroes].sort((a, b) => a.slot - b.slot)
    .map((h) => [h.slot, h.heroId, h.troopType, h.grade, h.red, h.skills.map((k) => [k.id, k.red])]),
])).sort().join('|');

function fixtures(folder) {
  if (!isDate(folder.slice(0, 10)) || !/^\d{4}-\d{2}-\d{2}-[\w.-]+$/.test(folder)) throw new Error('Expected a dated report folder');
  const base = path.join(researchDir(), 'reports', folder);
  const matches = path.join(base, 'matches.json');
  const manifest = path.join(base, 'manifest.json');
  if (fs.existsSync(matches)) {
    return read(matches).map((m, index) => ({
      series: `${folder}/${index}`, opponent: m.opponent,
      teams: Object.values(m.chains ?? {}).map((events) => events.map((e) => String(e.battleId))),
    }));
  }
  if (fs.existsSync(manifest)) {
    const { records, season } = read(manifest);
    return records.flatMap((record, index) => record.games.map((game) => ({
      series: `${folder}/${index}`, season, opponent: record.players[1].name,
      teams: game.teams.map((team) => team.battleIds.map(String)),
    })));
  }
  throw new Error('A complete match index (matches.json or manifest.json) is required');
}

function chain(battles, opponent, model) {
  const b = battles[0];
  if (!b || !opponent || b.sides.filter((s) => s.player === opponent).length !== 1) return null;
  const side = b.sides.findIndex((s) => s.player !== opponent);
  const id = b.sides[side].teamId;
  let previous = null;
  const totals = [0, 1].map(() => ({ damage: 0, healing: 0, troops: 0 }));
  const states = [new ActionBonuses(), new ActionBonuses()];
  const bonuses = {};
  let first = null, turns = 0;
  for (const [index, segment] of battles.entries()) {
    if ((segment.result === 'draw') !== (index + 1 < battles.length) || oldRules(segment)) return null;
    if (!Number.isInteger(segment.endRound) || segment.endRound <= 0 || !Array.isArray(segment.heroTotals)) return null;
    if (segment.result !== 'draw' && !b.sides.some((s) => s.teamId === segment.winnerTeamId)) return null;
    const opening = lineupFromBattle({ ...segment, statistics: null }, model);
    const result = new Map(segment.heroTotals.map((h) => [h.teamHeroKey, h]));
    const remaining = new Map();
    if (new Set(opening.sides.map((s) => s.teamId)).size !== 2 || result.size !== segment.heroTotals.length) return null;
    if (!previous && opening.sides.some((s) => s.heroes.length !== 3)) return null;
    for (const team of opening.sides) {
      if (!b.sides.some((s) => s.teamId === team.teamId)) return null;
      const row = totals[Number(team.teamId !== id)];
      row.troops = 0;
      for (const h of team.heroes) {
        const key = `${team.teamId}_${h.heroId}`;
        const expected = previous ? previous.get(key) : FULL_TROOPS;
        const real = segment.heroIndex.get(key)?.hero;
        const actual = result.get(key);
        if (h.troops !== expected || h.troops <= 0 || !actual || !real || remaining.has(key)) return null;
        if (![actual.totalDamage, actual.totalHealing, real.endTroops].every((n) => Number.isFinite(n) && n >= 0)) return null;
        remaining.set(key, real.endTroops);
        row.damage += actual.totalDamage;
        row.healing += actual.totalHealing;
        row.troops += real.endTroops;
      }
    }
    if (previous && [...previous].some(([k, n]) => n > 0 && !remaining.has(k))) return null;
    walk(segment, (tracker, { name, f }) => {
      if (name !== 'BattleStartAct') return;
      const hero = tracker.hero(f.teamId, f.heroId);
      if (hero) states[Number(hero.teamId !== id)].record((key) => tracker.prop(hero, key) / 10000);
    });
    bonuses.first ??= states.map((s) => s.mean());
    previous = remaining;
    turns += segment.endRound;
    first ??= totals.map((row) => ({ ...row }));
  }
  bonuses.final = states.map((s) => s.mean());
  return { b, side, first, turns, bonuses, final: totals, segments: battles.length, won: Number(battles.at(-1).winnerTeamId === id) };
}

function groupMatches(games, seen) {
  const ids = new Map();
  const parent = games.map((_, i) => i);
  function root(index) {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]];
      index = parent[index];
    }
    return index;
  }
  for (const [i, game] of games.entries()) {
    for (const id of [game.series, ...game.keys]) {
      const key = JSON.stringify([game.season, id]);
      if (ids.has(key)) parent[root(i)] = root(ids.get(key));
      ids.set(key, i);
    }
  }
  const groups = new Map();
  for (const [i, game] of games.entries()) {
    const key = root(i);
    if (!groups.has(key)) groups.set(key, { games: [], overlap: false });
    const group = groups.get(key);
    group.games.push(game);
    if (game.keys.some((signature) => seen.has(signature))) group.overlap = true;
  }
  return [...groups.values()];
}

export function cohorts(model, { through, batch, season, testFrom, reserved, statsThrough = through }) {
  const { battles } = loadAll();
  const train = battles.filter((b) => b.split === 'train' && dateOf(b) <= through);
  const seen = new Set(train.map(matchKey));
  if (reserved && trainingSet(train).fingerprint !== model.fitted?.trainingSet?.fingerprint) {
    throw new Error('Reserved evaluation requires the same training reports as the fitted model');
  }
  const reference = train.filter((b) => dateOf(b) <= statsThrough);
  model.statLookup = buildStatLookup(reference);
  const byId = new Map(battles.map((b) => [b.id, b]));
  const counts = { train: train.length, reference: reference.length, indexed: 0, absent: 0, incomplete: 0, repeated: 0, trainingOverlap: 0, linkedToDevelopment: 0 };
  const used = new Set(), games = [];
  for (const folder of new Set(batch)) {
    if (reserved && battles.some((b) => b.folder === folder && b.split !== 'new')) {
      throw new Error('Reserved evaluation only accepts unmerged batches');
    }
    if (!reserved && folder.slice(0, 10) <= through) throw new Error('Evaluation batches must be after the training cutoff');
    for (const item of fixtures(folder)) {
      counts.indexed++;
      if (item.season != null && season && String(item.season) !== season) throw new Error('Season mismatch');
      const ids = item.teams.flat();
      if (!ids.some((id) => byId.has(id))) { counts.absent++; continue; }
      if (ids.some((id) => used.has(id)) || new Set(ids).size !== ids.length) { counts.repeated++; continue; }
      if (item.teams.length !== 3 || ids.some((id) => byId.get(id)?.folder !== folder)) { counts.incomplete++; continue; }
      const number = Number(item.season ?? season);
      const teams = item.teams.map((seq) => chain(seq.map((id) => byId.get(id)), item.opponent, model));
      if (Number.isInteger(number) && number > 0) {
        for (const team of teams) if (team) team.b = { ...team.b, season: number };
      }
      if (teams.some((entry) => !entry)) { counts.incomplete++; continue; }
      for (const id of ids) used.add(id);
      games.push({
        series: item.series, season: String(item.season ?? season ?? 'unknown'), date: folder.slice(0, 10),
        keys: teams.map(({ b }) => matchKey(b)), teams,
      });
    }
  }
  const sets = new Map();
  for (const { games: same, overlap } of groupMatches(games, seen)) {
    if (overlap) { counts.trainingOverlap += same.length; continue; }
    const role = reserved || (testFrom && same.every((g) => g.date >= testFrom)) ? 'test' : 'development';
    if (testFrom && role === 'development') counts.linkedToDevelopment += same.filter((g) => g.date >= testFrom).length;
    const key = `${same[0].season}/${role}`;
    if (!sets.has(key)) sets.set(key, []);
    sets.get(key).push(same);
  }
  return { counts, sets };
}
