export type StatKey = 'wl' | 'zl' | 'ts' | 'xg';
export type Outcome = 'attacker' | 'defensive' | 'draw';

export interface HeroSpec {
  name: string;
  skills?: string[];
  red?: number;
  grade?: number;
  skillRed?: number[];
  alloc?: StatKey;
  spread?: number[];
  troop?: string;
}

export interface SideSpec {
  formation: string | number;
  heroes: HeroSpec[];
}

export interface Lineup {
  season?: number;
  sides: { teamId: number; heroes: { heroId: number; dbName: string; skills: { name: string; red?: number }[] }[] }[];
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
  bonds: { side: number; name: string; text: string; modelled: boolean }[];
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

export interface HeroRef {
  side: 0 | 1;
  slot: number;
}

export interface ReportSkill {
  name: string;
  granted?: boolean;
  type?: string;
  launches: number;
  damage: number;
  healing: number;
}

export interface ReportHero {
  name: string;
  transfer: number;
  start: number;
  troops: number;
  wounded: number;
  dead: number;
  damage: number;
  skillDamage: number;
  normalDamage: number;
  healing: number;
  skills: ReportSkill[];
}

export interface ReportSide {
  formation: string;
  heroes: ReportHero[];
}

export type ReportLineKind =
  | 'transferIn'
  | 'transferOut'
  | 'grant'
  | 'act'
  | 'launch'
  | 'prepare'
  | 'effect'
  | 'attack'
  | 'counter'
  | 'double'
  | 'loss'
  | 'heal'
  | 'evade'
  | 'resist'
  | 'cover'
  | 'share'
  | 'zero';

export interface ReportLine {
  indent: number;
  kind: ReportLineKind;
  actor?: HeroRef;
  target?: HeroRef;
  skill?: string;
  amount?: number;
  left?: number;
  crit?: boolean;
}

export interface ReportTurn {
  actor: HeroRef | null;
  lines: ReportLine[];
}

export interface ReportRound {
  round: number;
  turns: ReportTurn[];
}

export interface BattleReport {
  winner: Outcome;
  rounds: number;
  sides: [ReportSide, ReportSide];
  log: ReportRound[];
}

export function buildLineup(
  spec: { sides: SideSpec[]; season?: number },
  db: EngineDatabase,
  ids?: { skillId?: (name: string) => number; heroId?: (name: string) => number }
): Lineup;

export function simulateSeries(lineup: Lineup, options?: RunOptions & {
  maxDraws?: number;
  onSegment?: (result: BattleResult, index: number) => void;
  onAction?: (side: number, prop: (id: number) => number) => void;
}): SeriesResult;

export function skillNotes(lineup: Lineup): { none: string[]; generic: string[] };

export function battleReport(lineup: Lineup, options?: RunOptions): BattleReport;

export function sampleBattle(lineup: Lineup, options?: RunOptions & { sideNames?: [string, string] }): SampleResult;

export function formationList(): { id: number; name: string; positions: number[]; front: boolean[] }[];

export function allocPoints(red?: number): number;

export function usualAlloc(hero: { name?: string; dbName?: string; stats: Record<StatKey, number> }): StatKey;
