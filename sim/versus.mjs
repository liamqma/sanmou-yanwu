#!/usr/bin/env node
import fs from 'node:fs';
import { loadAll, loadDatabase } from './load.mjs';
import { loadModel } from './model.mjs';
import { engineData, lineupFromBattle } from './lineup.mjs';
import { buildLineup, parseSide, simulateMany, skillNotes, FULL_TROOPS, TROOP_NAME } from './engine/lineup.mjs';
import { FORMATIONS } from './engine/formations.mjs';

const argv = process.argv.slice(2);
const values = (name) => argv.flatMap((item, i) => (item === name && i + 1 < argv.length ? [argv[i + 1]] : []));
const value = (name, fallback = null) => values(name)[0] ?? fallback;
const fail = (message) => { console.error(`error: ${message}`); process.exit(1); };
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const deviation = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const pct = (x) => `${(100 * x).toFixed(1)}%`;
const width = (text) => [...String(text)].reduce((n, ch) => n + (ch.charCodeAt(0) > 255 ? 2 : 1), 0);
const pad = (text, n) => String(text) + ' '.repeat(Math.max(0, n - width(text)));
const carried = (hero) => hero.skills.slice(1).map((skill) => skill.name);
const describe = (side) => side.heroes.map((hero) => `${hero.dbName ?? hero.name}(${carried(hero).join('、')})`).join(' ');

function readTeams() {
  const teams = values('--team').map((text) => {
    const parts = text.split(/[|｜]/).map((part) => part.trim());
    if (parts.length !== 3) fail(`a team is "label|formation|heroes", got "${text}"`);
    const [label, formation, heroes] = parts;
    return { label, group: label.includes('/') ? label.split('/')[0] : null, spec: parseSide(heroes, formation) };
  });
  if (!teams.length) {
    console.log('usage:\n  node versus.mjs --team "label|阵型|名字:战法,战法; 名字:战法,战法; 名字:战法,战法" [--team ...] [--seeds 100] [--since YYYY-MM-DD] [--keep-own] [--top 8] [--json file]\n  a label "group/name" puts teams of one lineup together; the hero spec is the one cli.mjs reads');
    process.exit(0);
  }
  if (new Set(teams.map((team) => team.label)).size !== teams.length) fail('team labels must differ');
  return teams;
}

function opponentPanel(battles, model, { since, keepOwn }) {
  const appearances = new Map();
  for (const battle of battles) for (const side of battle.sides) if (side.player) appearances.set(side.player, (appearances.get(side.player) ?? 0) + 1);
  const owner = [...appearances.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const panel = new Map();
  const own = new Set();
  for (const battle of battles) {
    if (since && battle.folder.slice(0, 10) < since) continue;
    lineupFromBattle(battle, model).sides.forEach((side, i) => {
      if (side.heroes.length !== 3) return;
      const key = `${side.heroes.map((hero) => `${hero.dbName ?? hero.name}:${carried(hero).sort().join(',')}`).sort().join('|')}#${side.formationId}`;
      if (!keepOwn && battle.sides[i].player === owner) { own.add(key); return; }
      if (!panel.has(key)) panel.set(key, { ...side, heroes: side.heroes.map((hero) => ({ ...hero, troops: FULL_TROOPS })), folder: battle.folder });
    });
  }
  const opponents = [...panel.values()];
  const dates = opponents.map((side) => side.folder.slice(0, 10)).sort();
  return { opponents, ownLeftOut: own.size, from: dates[0], to: dates[dates.length - 1] };
}

const teams = readTeams();
const seeds = Number(value('--seeds', 100));
const seed = Number(value('--seed', 1));
const top = Number(value('--top', 8));
const model = loadModel();
const data = engineData(model);
const database = loadDatabase();
const { opponents, ownLeftOut, from, to } = opponentPanel(loadAll().battles, model, { since: value('--since'), keepOwn: argv.includes('--keep-own') });
if (!opponents.length) fail('no opponent teams in the captured reports');

const place = (team, teamId, role) => ({ ...buildLineup({ sides: [team.spec, team.spec] }, database, { skillId: data.skillId }).sides[teamId - 1], teamId, role });
const play = (a, b) => simulateMany({ sides: [a, b] }, { seeds, seed, model, data, constants: model.C });
try {
  for (const team of teams) {
    team.attacker = place(team, 1, 'attacker');
    team.defender = place(team, 2, 'defensive');
    team.notes = skillNotes({ sides: [team.attacker] });
  }
} catch (error) {
  fail(error.message);
}

for (const team of teams) {
  team.rows = opponents.map((opponent) => {
    const first = play(team.attacker, { ...opponent, teamId: 2, role: 'defensive' });
    const second = play({ ...opponent, teamId: 1, role: 'attacker' }, team.defender);
    const win = (first.p.attacker + second.p.defensive) / 2;
    const draw = (first.p.draw + second.p.draw) / 2;
    return { win, draw, points: win + draw / 2 };
  });
  team.win = mean(team.rows.map((row) => row.win));
  team.draw = mean(team.rows.map((row) => row.draw));
  team.points = mean(team.rows.map((row) => row.points));
  team.error = deviation(team.rows.map((row) => row.points)) / Math.sqrt(opponents.length);
}

const labelWidth = Math.max(24, ...teams.map((team) => width(`${team.label} ${team.spec.formation}`) + 2));
console.log(`opponents: ${opponents.length} distinct teams from captured reports ${from} to ${to}${ownLeftOut ? ` (${ownLeftOut} teams of the reports' owner left out)` : ''}; ${seeds} seeds per pairing and role`);
console.log(`\n${pad('team', labelWidth)}${pad('win', 8)}${pad('draw', 8)}${pad('loss', 8)}${pad('points', 8)}±`);
for (const team of teams) {
  console.log(`${pad(`${team.label} ${team.spec.formation}`, labelWidth)}${pad(pct(team.win), 8)}${pad(pct(team.draw), 8)}${pad(pct(1 - team.win - team.draw), 8)}${pad((100 * team.points).toFixed(1), 8)}${(200 * team.error).toFixed(1)}`);
  console.log(`   ${describe(team.attacker)}`);
}
console.log('points = win + half of the draws, in percent; ± is two standard errors over the opponents');

const slot = (team) => (team.group ? team.label.slice(team.group.length + 1) : null);
const alternatives = teams.flatMap((a, i) => teams.slice(i + 1).flatMap((b) => ((!a.group && !b.group) || (a.group && b.group && a.group !== b.group && slot(a) === slot(b)) ? [[a, b]] : [])));
const listed = (k, shown) => `  ${shown.map((team) => `${team.label} ${(100 * team.rows[k].points).toFixed(0)}`).join('  ')}  | ${FORMATIONS[opponents[k].formationId]?.name ?? ''} ${describe(opponents[k])}`;
const widest = (shown, count) => {
  const spread = opponents.map((_, k) => { const points = shown.map((team) => team.rows[k].points); return Math.max(...points) - Math.min(...points); });
  return spread.map((gap, k) => k).sort((a, b) => spread[b] - spread[a]).slice(0, count);
};

if (alternatives.length) {
  console.log('\nalternatives, same opponents and seeds');
  for (const [a, b] of alternatives) {
    const gaps = a.rows.map((row, k) => row.points - b.rows[k].points);
    console.log(`  ${a.label} minus ${b.label}: ${(100 * mean(gaps)).toFixed(1)} ± ${(200 * deviation(gaps) / Math.sqrt(gaps.length)).toFixed(1)} points; ahead by 5 or more against ${gaps.filter((gap) => gap >= 0.05).length} opponents, behind against ${gaps.filter((gap) => gap <= -0.05).length}`);
  }
}

const formations = [...new Set(opponents.map((opponent) => opponent.formationId))]
  .map((id) => ({ id, name: FORMATIONS[id]?.name ?? String(id), members: opponents.flatMap((opponent, k) => (opponent.formationId === id ? [k] : [])) }))
  .sort((a, b) => b.members.length - a.members.length);
console.log(`\npoints by opponent formation\n${pad('', labelWidth)}${formations.map((formation) => pad(`${formation.name} ${formation.members.length}`, 11)).join('')}`);
for (const team of teams) {
  console.log(`${pad(team.label, labelWidth)}${formations.map((formation) => pad((100 * mean(formation.members.map((k) => team.rows[k].points))).toFixed(0), 11)).join('')}`);
}

if (alternatives.length && top > 0) {
  console.log('\nopponents where the alternatives differ most (points)');
  if (teams.every((team) => !team.group)) for (const k of widest(teams, top)) console.log(listed(k, teams));
  else for (const pair of alternatives) for (const k of widest(pair, Math.ceil(top / 2))) console.log(listed(k, pair));
}

const groups = [...new Set(teams.map((team) => team.group).filter(Boolean))].map((name) => ({ name, members: teams.filter((team) => team.group === name) }));
if (groups.length) {
  console.log('\nlineups (each team against the whole panel, teams treated as independent, a draw as half a win)');
  for (const group of groups) {
    const p = group.members.map((team) => team.points);
    const twoOfThree = p.length === 3 ? p[0] * p[1] * p[2] + p[0] * p[1] * (1 - p[2]) + p[0] * (1 - p[1]) * p[2] + (1 - p[0]) * p[1] * p[2] : null;
    console.log(`  ${group.name}: expected team wins ${p.reduce((a, b) => a + b, 0).toFixed(2)} of ${p.length}${twoOfThree === null ? '' : `, at least two of three ${pct(twoOfThree)}`}`);
  }
}

if (alternatives.length) {
  console.log('\nhead to head, both roles (alternatives never meet each other in a match)');
  for (const [a, b] of alternatives) {
    const first = play(a.attacker, b.defender);
    const second = play(b.attacker, a.defender);
    console.log(`  ${a.label} ${pct((first.p.attacker + second.p.defensive) / 2)}  ${b.label} ${pct((first.p.defensive + second.p.attacker) / 2)}  draw ${pct((first.p.draw + second.p.draw) / 2)}`);
  }
}

const undefinedSkills = [...new Set(teams.flatMap((team) => team.notes.none))];
const textOnlySkills = [...new Set(teams.flatMap((team) => team.notes.generic))];
console.log(`\nskills: ${undefinedSkills.length || textOnlySkills.length ? `${undefinedSkills.length ? `no definition, they do nothing in the simulation: ${undefinedSkills.join('、')}. ` : ''}${textOnlySkills.length ? `read from the description only: ${textOnlySkills.join('、')}` : ''}` : 'every carried skill has a hand-written definition'}`);

const output = value('--json');
if (output) {
  const heroes = (side) => side.heroes.map((hero) => ({ name: hero.dbName ?? hero.name, troop: TROOP_NAME[hero.troopType] ?? null, skills: carried(hero) }));
  fs.writeFileSync(output, JSON.stringify({
    seeds,
    opponents: opponents.map((opponent) => ({ formation: FORMATIONS[opponent.formationId]?.name ?? null, folder: opponent.folder, heroes: heroes(opponent) })),
    teams: teams.map((team) => ({
      label: team.label, group: team.group, formation: team.spec.formation, heroes: heroes(team.attacker),
      win: team.win, draw: team.draw, loss: 1 - team.win - team.draw, points: team.points,
      perOpponent: team.rows.map((row) => [row.win, row.draw]),
    })),
  }));
}
