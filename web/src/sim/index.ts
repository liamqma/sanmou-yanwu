// Typed front of the battle simulator (engine.mjs / lineup.mjs are plain JavaScript shared with sim/cli.mjs).
// Importing this module loads the engine: the page imports its types only and takes values from ./meta.
import * as lineupModule from './lineup.mjs';
import { DEFAULT_SEEDS, SIDE_LABELS } from './meta';
import modelJson from './model.json';

export type StatKey = 'wl' | 'zl' | 'ts' | 'xg';
export type TroopName = '盾' | '弓' | '枪' | '骑';
export type Outcome = 'attacker' | 'defensive' | 'draw';

export interface HeroSpec {
  name: string;
  /** Carried skills; the innate skill is added by the engine. */
  skills: string[];
  slot: number;
  troop?: TroopName;
  /** Stat that receives the allocation points; default: the hero's highest stat. */
  alloc?: StatKey;
  /** 红度 of the hero (0-5) and of [innate, first, second] skill. */
  red?: number;
  skillRed?: number[];
}
export interface SideSpec {
  formation: string;
  heroes: HeroSpec[];
}
export interface LineupSpec {
  sides: [SideSpec, SideSpec];
}

export interface HeroSummary {
  key: string;
  name: string;
  side: 0 | 1;
  damage: { mean: number; p10: number; p90: number };
  healing: number;
  troops: { mean: number; p10: number; p90: number };
  /** Share of the simulated battles in which the hero lost all troops. */
  dead: number;
  bySkill: { name: string; damage: number }[];
}
export interface SimSummary {
  n: number;
  p: Record<Outcome, number>;
  /** `p` shrunk toward the base rates of the fitted reports; this is what the page shows. */
  calibrated: Record<Outcome, number>;
  rounds: number;
  heroes: HeroSummary[];
  bonds: { side: number; name: string; members: string[]; modelled: boolean }[];
  /** Skills without a hand-written definition: `none` do nothing, `generic` follow the description text only. */
  notes: { none: string[]; generic: string[] };
}
export interface SampleLine {
  text: string;
  kind: 'launch' | 'attack' | 'loss' | 'heal' | 'info' | 'dead';
}
export interface SampleBattle {
  winner: Outcome;
  rounds: number;
  log: { round: number; lines: SampleLine[] }[];
}
export interface SimOutput {
  summary: SimSummary;
  sample: SampleBattle;
}
/** The full game database served at /game-data/database.json (the app bundle keeps only names and seasons). */
export interface SimDatabase {
  heroes: Record<string, { skill: string; camp: string; troop: TroopName; stats: Record<StatKey, number> }>;
  skills: Record<string, { type: string; prob: number; desc: string }>;
  bonds: Record<string, { content: string; condition: string; members: string[] }>;
}

// lineup.mjs is untyped JavaScript; this is the part of it the worker uses.
interface LineupModule {
  buildLineup: (spec: LineupSpec, db: SimDatabase, ids: { skillId: (name: string) => number }) => unknown;
  simulateMany: (lineup: unknown, options: Record<string, unknown>) => SimSummary;
  sampleBattle: (lineup: unknown, options: Record<string, unknown>) => SampleBattle;
}
const lineup = lineupModule as unknown as LineupModule;

export interface Simulator {
  run: (spec: LineupSpec, options?: { seeds?: number; seed?: number; onProgress?: (done: number, total: number) => void }) => SimOutput;
}

export function createSimulator(db: SimDatabase): Simulator {
  const model = {
    props: new Map(Object.entries(modelJson.props)),
    heals: new Map(Object.entries(modelJson.heals)),
    engine: modelJson.engine,
    calibration: modelJson.calibration,
  };
  const ids = modelJson.skillIds as Record<string, number>;
  const data = { bonds: db.bonds, skills: db.skills, skillId: (name: string) => ids[name] ?? 0 };
  const constants = modelJson.constants;
  return {
    run(spec, { seeds = DEFAULT_SEEDS, seed = 1, onProgress } = {}) {
      const built = lineup.buildLineup(spec, db, { skillId: data.skillId });
      const summary = lineup.simulateMany(built, { seeds, seed, model, data, constants, onProgress });
      const sample = lineup.sampleBattle(built, { seed, model, data, constants, sideNames: SIDE_LABELS });
      return { summary, sample };
    },
  };
}
