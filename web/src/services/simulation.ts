import { buildLineup, sampleBattle, simulateSeries } from '../../../sim/engine/lineup.mjs';
import type { EngineData, EngineDatabase, EngineModel, HeroSpec, SideSpec } from '../../../sim/engine/lineup.mjs';
import type { CommonTeamResult, HeroTotals, PairResult, SampleLog, SimTeam } from './simulatorProtocol';

export const PAIR_SEEDS = 200;
export const ALL_TEAMS_SEEDS = 60;

interface Fitted {
  skills?: Record<string, unknown>;
  heals?: Record<string, unknown>;
  props?: Record<string, unknown>;
  engine?: unknown;
  calibration?: unknown;
  skillIds?: Record<string, number>;
}

interface Database extends EngineDatabase {
  bonds?: Record<string, unknown>;
}

const seedAt = (index: number) => 1 + index * 7919;

const sideSpec = (team: SimTeam): SideSpec => ({
  formation: team.formation,
  heroes: team.heroes.map(
    (hero): HeroSpec => ({
      name: hero.name,
      skills: hero.skills,
      red: hero.red,
      ...(hero.alloc === 'auto' ? {} : { alloc: hero.alloc }),
    })
  ),
});

export function createSimulator(fitted: Fitted, database: Database) {
  const table = (values?: Record<string, unknown>) => new Map(Object.entries(values ?? {}));
  const skillIds = fitted.skillIds ?? {};
  const model: EngineModel = {
    skills: table(fitted.skills),
    heals: table(fitted.heals),
    props: table(fitted.props),
    statLookup: null,
    fitted,
    engine: fitted.engine ?? null,
    calibration: fitted.calibration ?? null,
    skillIds,
  };
  const data: EngineData = {
    bonds: database.bonds ?? {},
    skills: database.skills,
    skillId: (name) => skillIds[name] ?? 0,
  };
  const build = (first: SimTeam, second: SimTeam) =>
    buildLineup({ sides: [sideSpec(first), sideSpec(second)] }, database, { skillId: data.skillId });

  const pair = (mine: SimTeam, theirs: SimTeam, seeds: number): PairResult => {
    const roles = [
      { lineup: build(mine, theirs), side: 0, win: 'attacker' },
      { lineup: build(theirs, mine), side: 1, win: 'defensive' },
    ] as const;
    let wins = 0;
    let losses = 0;
    let rounds = 0;
    const totals = [mine, theirs].map((team) => team.heroes.map(() => ({ damage: 0, healing: 0 })));
    for (const role of roles) {
      for (let index = 0; index < seeds; index++) {
        const series = simulateSeries(role.lineup, { seed: seedAt(index), model, data });
        if (series.winner === role.win) wins++;
        else if (series.winner !== 'draw') losses++;
        rounds += series.first.rounds;
        const sides = [0, 1].map((side) => series.first.heroes.filter((hero) => hero.side === side));
        [sides[role.side], sides[1 - role.side]].forEach((heroes, team) =>
          heroes.forEach((hero, slot) => {
            totals[team][slot].damage += hero.damage;
            totals[team][slot].healing += hero.healing;
          })
        );
      }
    }
    const battles = 2 * seeds;
    const rows = (team: SimTeam, index: number): HeroTotals[] =>
      team.heroes
        .map((hero, slot) => ({
          name: hero.name,
          damage: totals[index][slot].damage / battles,
          healing: totals[index][slot].healing / battles,
        }))
        .sort((a, b) => b.damage - a.damage);
    return {
      battles,
      wins,
      losses,
      winRate: (wins + (battles - wins - losses) / 2) / battles,
      rounds: rounds / battles,
      mine: rows(mine, 0),
      theirs: rows(theirs, 1),
    };
  };

  const all = (mine: SimTeam, teams: SimTeam[][], onTeam?: (team: CommonTeamResult, done: number) => void) => {
    const results = teams.map((builds, index) => {
      const rates = builds.map((build) => pair(mine, build, ALL_TEAMS_SEEDS).winRate);
      const result = { index, winRate: rates.reduce((sum, rate) => sum + rate, 0) / rates.length };
      onTeam?.(result, index + 1);
      return result;
    });
    return {
      teams: results,
      average: results.reduce((sum, team) => sum + team.winRate, 0) / Math.max(1, results.length),
    };
  };

  const sample = (mine: SimTeam, theirs: SimTeam, seed: number): SampleLog => {
    const attacking = seed % 2 === 1;
    const lineup = attacking ? build(mine, theirs) : build(theirs, mine);
    const battle = sampleBattle(lineup, {
      seed: seedAt(seed),
      model,
      data,
      sideNames: attacking ? ['我方', '对手'] : ['对手', '我方'],
    });
    const won = attacking ? 'attacker' : 'defensive';
    return {
      outcome: battle.winner === 'draw' ? 'draw' : battle.winner === won ? 'win' : 'loss',
      rounds: battle.rounds,
      log: battle.log,
    };
  };

  return { pair: (mine: SimTeam, theirs: SimTeam) => pair(mine, theirs, PAIR_SEEDS), all, sample };
}
