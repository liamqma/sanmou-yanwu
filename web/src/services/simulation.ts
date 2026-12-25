import { battleReport, buildLineup, simulateSeries, skillNotes } from '../../../sim/engine/lineup.mjs';
import { ActionBonuses } from '../../../sim/bonuses.mjs';
import type {
  BattleResult,
  EngineData,
  EngineDatabase,
  EngineModel,
  HeroRef,
  HeroSpec,
  Lineup,
  Outcome,
  ReportLine,
  SideSpec,
} from '../../../sim/engine/lineup.mjs';
import type { BattleReportView, CommonTeamResult, Distribution, HeroTotals, PairResult, SimTeam, StageResult } from './simulatorProtocol';

export const PAIR_SEEDS = 500;
export const ALL_TEAMS_SEEDS = 60;

interface Fitted {
  skills?: Record<string, unknown>;
  heals?: Record<string, unknown>;
  props?: Record<string, unknown>;
  engine?: unknown;
  calibration?: unknown;
  training?: Record<string, number>;
  trainingRanks?: { innate: Record<string, number[]>; carried: Record<string, number[]> };
  skillIds?: Record<string, number>;
}

interface Database extends EngineDatabase {
  bonds?: Record<string, { content: string }>;
}

const seedAt = (index: number) => 1 + index * 7919;

const sideSpec = (team: SimTeam): SideSpec => ({
  formation: team.formation,
  heroes: team.heroes.map(
    (hero): HeroSpec => ({
      name: hero.name,
      skills: hero.skills,
      red: hero.red,
      grade: hero.grade,
      skillRed: [hero.grade ?? 0, ...(hero.carriedRed ?? [])],
      ...(hero.spread ? { spread: hero.spread } : {}),
    })
  ),
});

const summarize = (values: number[]): Distribution => {
  values.sort((a, b) => a - b);
  return {
    mean: values.reduce((sum, value) => sum + value, 0) / values.length,
    p5: values[Math.floor((values.length - 1) * 0.05)],
    p95: values[Math.floor((values.length - 1) * 0.95)],
  };
};

const winInterval = (wins: number, losses: number, n: number): [number, number] => {
  const lower = (count: number) => {
    const z = 1.96;
    const p = count / n;
    return Math.max(0, (count + z * z / 2 - z * Math.sqrt(n * p * (1 - p) + z * z / 4)) / (n + z * z));
  };
  return [lower(wins), 1 - lower(losses)];
};

const newTotals = (team: SimTeam): HeroTotals[] =>
  team.heroes.map(({ name }) => ({ name, damage: 0, healing: 0, troops: 0 }));

const stage = (teams: SimTeam[]) => {
  const totals = teams.map(newTotals);
  const bonuses = teams.map(() => new ActionBonuses());
  const samples = teams.map(() => ({ damage: [] as number[], healing: [] as number[], troops: [] as number[] }));
  let wins = 0, losses = 0, draws = 0, rounds = 0;
  const add = (winner: Outcome, win: Outcome, turns: number, rows: HeroTotals[][]) => {
    if (winner === win) wins++;
    else if (winner === 'draw') draws++;
    else losses++;
    rounds += turns;
    rows.forEach((heroes, side) => {
      for (const key of ['damage', 'healing', 'troops'] as const) {
        let total = 0;
        heroes.forEach((hero, slot) => {
          total += hero[key];
          totals[side][slot][key] += hero[key];
        });
        samples[side][key].push(total);
      }
    });
  };
  const result = (): StageResult => {
    const n = wins + losses + draws;
    const side = (index: number) => ({
      bonuses: bonuses[index].mean(),
      heroes: totals[index]
        .map(({ name, damage, healing, troops }) => ({ name, damage: damage / n, healing: healing / n, troops: troops / n }))
        .sort((a, b) => b.damage - a.damage),
      damage: summarize(samples[index].damage),
      healing: summarize(samples[index].healing),
      troops: summarize(samples[index].troops),
    });
    return { wins, losses, draws, rounds: rounds / n, mine: side(0), theirs: side(1) };
  };
  return { add, bonuses, result };
};

const positions = (lineup: Lineup, mine: number) =>
  new Map<string, { side: number; slot: number }>(lineup.sides.flatMap((team, side) => team.heroes.map((hero, slot) =>
    [`${team.teamId}_${hero.heroId}`, { side: side === mine ? 0 : 1, slot }] as const
  )));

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
  const lordBonds = new Set(Object.entries(database.bonds ?? {})
    .filter(([, bond]) => bond.content.includes('问鼎赛季时'))
    .map(([name]) => name));
  const build = (first: SimTeam, second: SimTeam, season: number) =>
    buildLineup({ season, sides: [sideSpec(first), sideSpec(second)] }, database, { skillId: data.skillId });

  const roles = (mine: SimTeam, theirs: SimTeam, season: number) => [
    { lineup: build(mine, theirs, season), side: 0, win: 'attacker' },
    { lineup: build(theirs, mine, season), side: 1, win: 'defensive' },
  ] as const;

  const pair = (mine: SimTeam, theirs: SimTeam, season: number): PairResult => {
    const teams = [mine, theirs];
    const first = stage(teams), final = stage(teams);
    const matches = roles(mine, theirs, season);
    const lords: string[] = [];
    const omittedBonds: string[] = [];
    const scores: number[] = [];
    let capped = 0;
    for (const { lineup, side, win } of matches) {
      const slots = positions(lineup, side);
      for (let index = 0; index < PAIR_SEEDS; index++) {
        const rows = teams.map(newTotals);
        let rounds = 0;
        const onSegment = (segment: BattleResult, draw: number) => {
          if (side === 0 && index === 0 && draw === 0) {
            for (const bond of segment.bonds) {
              const label = `${bond.side === 0 ? '我方' : '对手'}「${bond.name}」`;
              if (!bond.modelled) omittedBonds.push(label);
              else if (lordBonds.has(bond.name)) lords.push(label + bond.text);
            }
          }
          rounds += segment.rounds;
          for (const hero of segment.heroes) {
            const pos = slots.get(hero.key);
            if (!pos) throw new Error('续战武将与开局阵容不符');
            const total = rows[pos.side][pos.slot];
            total.damage += hero.damage;
            total.healing += hero.healing;
            total.troops = hero.troops;
          }
          if (draw === 0) first.add(segment.winner, win, rounds, rows);
        };
        const run = simulateSeries(lineup, {
          seed: seedAt(index * 2 + side), model, data, onSegment,
          onAction(actorSide, prop) {
            const team = Number(actorSide !== side);
            if (rounds === 0) first.bonuses[team].record(prop);
            final.bonuses[team].record(prop);
          },
        });
        if (run.draws >= 5) capped++;
        scores.push(run.winner === 'draw' ? 0.5 : Number(run.winner === win));
        final.add(run.winner, win, rounds, rows);
      }
    }
    const battles = 2 * PAIR_SEEDS;
    const outcome = final.result();
    const notes = skillNotes(matches[0].lineup);
    const heroes = teams.flatMap((team) => team.heroes);
    const unseen = new Set<string>();
    const unseenRanks = new Map<string, PairResult['notes']['unseenRanks'][number]>();
    for (const team of matches[0].lineup.sides) for (const hero of team.heroes) {
      hero.skills.forEach(({ name, red: rank = 0 }, index) => {
        const innate = index === 0;
        if (fitted.training && !fitted.training[name]) unseen.add(name);
        else if (fitted.trainingRanks && !fitted.trainingRanks[innate ? 'innate' : 'carried'][name]?.includes(rank)) {
          unseenRanks.set(`${name}/${innate}/${rank}`, { name, innate, rank });
        }
      });
    }
    return {
      battles,
      scores,
      winRate: (outcome.wins + outcome.draws / 2) / battles,
      interval: winInterval(outcome.wins, outcome.losses, battles),
      first: first.result(),
      final: outcome,
      capped,
      notes: {
        ...notes, season, lords, omittedBonds,
        defaults: heroes.filter((hero) => !hero.spread).map((hero) => hero.name),
        unseen: [...unseen], unseenRanks: [...unseenRanks.values()],
      },
    };
  };

  const quickRate = (mine: SimTeam, theirs: SimTeam, season: number) => {
    let score = 0;
    for (const { lineup, side, win } of roles(mine, theirs, season)) {
      for (let index = 0; index < ALL_TEAMS_SEEDS; index++) {
        const { winner } = simulateSeries(lineup, { seed: seedAt(index * 2 + side), model, data });
        score += winner === win ? 1 : winner === 'draw' ? 0.5 : 0;
      }
    }
    return score / (2 * ALL_TEAMS_SEEDS);
  };

  const all = (mine: SimTeam, teams: SimTeam[][], season: number, onTeam?: (team: CommonTeamResult, done: number) => void) => {
    const results = teams.map((builds, index) => {
      const rates = builds.map((build) => quickRate(mine, build, season));
      const result = { index, winRate: rates.reduce((sum, rate) => sum + rate, 0) / rates.length };
      onTeam?.(result, index + 1);
      return result;
    });
    return {
      teams: results,
      average: results.reduce((sum, team) => sum + team.winRate, 0) / Math.max(1, results.length),
    };
  };

  const report = (mine: SimTeam, theirs: SimTeam, seed: number, season: number): BattleReportView => {
    const attacking = seed % 2 === 1;
    const lineup = attacking ? build(mine, theirs, season) : build(theirs, mine, season);
    const battle = battleReport(lineup, { seed: seedAt(seed - 1), model, data });
    const won = attacking ? 'attacker' : 'defensive';
    const view = (ref: HeroRef | null | undefined) =>
      ref && !attacking ? { side: (1 - ref.side) as HeroRef['side'], slot: ref.slot } : ref;
    const line = (item: ReportLine): ReportLine =>
      attacking ? item : { ...item, actor: view(item.actor) ?? undefined, target: view(item.target) ?? undefined };
    return {
      sample: seed,
      attacking,
      outcome: battle.winner === 'draw' ? 'draw' : battle.winner === won ? 'win' : 'loss',
      rounds: battle.rounds,
      sides: attacking ? battle.sides : [battle.sides[1], battle.sides[0]],
      log: battle.log.map((round) => ({
        round: round.round,
        turns: round.turns.map((turn) => ({ actor: view(turn.actor) ?? null, lines: turn.lines.map(line) })),
      })),
    };
  };

  return { pair, all, report };
}
