import fitted from '../../sim/fitted.json';
import { database } from './draftData.mjs';
import { createSimulator } from '../src/services/simulation';

const formation = '箕形阵';
const seedsPerSide = 10;

export function simulateTeams(teams) {
  const simulator = createSimulator(fitted, database);
  const opponents = [...YANWU_COMMON_TEAMS.teams]
    .sort((a, b) => b.players - a.players)
    .slice(0, 3)
    .map(team => team.builds[0]);
  const rows = [];
  for (const [index, team] of teams.entries()) {
    if (team.heroes.length !== 3 || !team.heroes.every(Boolean)) continue;
    const heroes = team.heroes.map((name, i) => ({
      name,
      skills: team.skills.slice(2 * i, 2 * i + 2).filter(Boolean),
      red: 0,
    }));
    const mine = { formation, heroes };
    let battles = 0;
    let wins = 0;
    let losses = 0;
    for (const opponent of opponents) {
      const result = simulator.pair(mine, opponent, seedsPerSide);
      battles += result.battles;
      wins += result.wins;
      losses += result.losses;
    }
    const emptySlots = 6 - heroes.reduce((count, hero) => count + hero.skills.length, 0);
    if (battles) rows.push({ team: index + 1, battles, wins, draws: battles - wins - losses, losses, emptySlots });
  }
  return { formation, opponents: opponents.map(team => team.heroes.map(hero => hero.name).join('/')), rows };
}
