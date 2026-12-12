export type StatKey = 'wl' | 'zl' | 'ts' | 'xg';
export type Outcome = 'attacker' | 'defensive' | 'draw';

export interface HeroSpec {
  name: string;
  skills?: string[];
  red?: number;
  grade?: number;
  alloc?: StatKey;
  spread?: number[];
  troop?: string;
}

export interface SideSpec {
  formation: string | number;
  heroes: HeroSpec[];
}

export interface Lineup {
  sides: { teamId: number; heroes: { heroId: number; dbName: string }[] }[];
}

export interface EngineModel {
  skills: Map<string, unknown>;
  heals: Map<string, unknown>;
  props: Map<string, unknown>;
  statLookup: null;
  fitted: unknown;
  engine: unknown;
  calibration: unknown;
  skillIds: Record<string, number>;
}

export interface EngineData {
  bonds: Record<string, unknown>;
  skills: Record<string, unknown>;
  skillId: (name: string) => number;
}

export interface EngineDatabase {
  heroes: Record<string, unknown>;
  skills: Record<string, unknown>;
}

export interface RunOptions {
  seed?: number;
  model?: EngineModel | null;
  data?: EngineData | null;
}

export interface HeroResult {
  key: string;
  name: string;
  side: 0 | 1;
  troops: number;
  damage: number;
  healing: number;
}

export interface BattleResult {
  winner: Outcome;
  rounds: number;
  heroes: HeroResult[];
}

export interface SeriesResult {
  winner: Outcome;
  draws: number;
  first: BattleResult;
}

export interface SampleLine {
  text: string;
  kind: 'launch' | 'attack' | 'loss' | 'heal' | 'info' | 'dead';
}

export interface SampleResult {
  winner: Outcome;
  rounds: number;
  log: { round: number; lines: SampleLine[] }[];
}

export function buildLineup(
  spec: { sides: SideSpec[] },
  db: EngineDatabase,
  ids?: { skillId?: (name: string) => number; heroId?: (name: string) => number }
): Lineup;

export function simulateSeries(lineup: Lineup, options?: RunOptions & { maxDraws?: number }): SeriesResult;

export function sampleBattle(lineup: Lineup, options?: RunOptions & { sideNames?: [string, string] }): SampleResult;

export function formationList(): { id: number; name: string; positions: number[]; front: boolean[] }[];

export function allocPoints(red?: number): number;

export function usualAlloc(hero: { name?: string; dbName?: string; stats: Record<StatKey, number> }): StatKey;
