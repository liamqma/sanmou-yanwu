import type { LineupEngine } from './lineupSearch';
import type { LineupTask, LineupTasks } from './lineupProtocol';

const LINEUP_STARTS = 18;

export type LineupTaskRunners = {
  [Task in LineupTask]: (
    engine: LineupEngine,
    input: LineupTasks[Task]['input'],
    progress: (done: number, total: number) => void
  ) => LineupTasks[Task]['output'];
};

export const lineupTasks: LineupTaskRunners = {
  lineup: (lineup, { heroes, skills }, progress) => {
    let starts = 0;
    return lineup.lineup(heroes, skills, LINEUP_STARTS, () => progress(++starts, LINEUP_STARTS));
  },
  fill: (lineup, { layoutHeroes, layoutSkills, heroes, skills }) =>
    lineup.fill(layoutHeroes, layoutSkills, heroes, skills),
  evaluate: (lineup, { layoutHeroes, layoutSkills }) => ({
    strengths: lineup.evaluate(layoutHeroes, layoutSkills),
    unknown: lineup.unknown(layoutHeroes, layoutSkills),
  }),
  pick: (lineup, { heroes, skills, options, kind }, progress) => {
    let done = 0;
    const total = 2 * options.length;
    const { deepened } = lineup.pick(heroes, skills, options, kind, undefined, undefined, () =>
      progress(++done, total)
    );
    const offered = options.flat();
    return {
      version: lineup.version,
      recommended: deepened.reduce((best, found, index) => (found.score > deepened[best].score ? index : best), 0),
      options: deepened,
      unknown: lineup.unknown(
        kind === 'hero' ? [...heroes, ...offered] : heroes,
        kind === 'skill' ? [...skills, ...offered] : skills
      ),
    };
  },
  support: (lineup, { heroes, skills, pick, count, candidates }, progress) => {
    const known = lineup.unknown(pick === 'hero' ? candidates : [], pick === 'hero' ? [] : candidates);
    const unseen = new Set(pick === 'hero' ? known.heroes : known.skills);
    const found = lineup.support(
      heroes,
      skills,
      pick,
      count,
      candidates.filter((name) => !unseen.has(name)),
      undefined,
      progress
    );
    return { ...found, recommended: (found.pairs[0] ?? found.single[0])?.cards ?? [] };
  },
};
