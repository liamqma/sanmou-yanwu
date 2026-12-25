import type { ReportRound, ReportSide } from '../../../sim/engine/lineup.mjs';
import type { BonusMeans } from '../../../sim/bonuses.mjs';

export interface SimHero {
  name: string;
  skills: string[];
  red: number;
  grade: number;
  carriedRed: number[];
  spread: number[] | null;
}

export interface SimTeam {
  formation: string;
  heroes: SimHero[];
}

export interface HeroTotals {
  name: string;
  damage: number;
  healing: number;
  troops: number;
}

export interface Distribution {
  mean: number;
  p5: number;
  p95: number;
}

export interface SideResult {
  heroes: HeroTotals[];
  bonuses: BonusMeans | null;
  damage: Distribution;
  healing: Distribution;
  troops: Distribution;
}

export interface StageResult {
  wins: number;
  losses: number;
  draws: number;
  rounds: number;
  mine: SideResult;
  theirs: SideResult;
}

export interface PairResult {
  battles: number;
  winRate: number;
  interval: [number, number];
  scores: number[];
  first: StageResult;
  final: StageResult;
  capped: number;
  notes: {
    season: number;
    lords: string[];
    omittedBonds: string[];
    none: string[];
    generic: string[];
    defaults: string[];
    unseen: string[];
    unseenRanks: { name: string; innate: boolean; rank: number }[];
  };
}

export interface PairRun {
  mine: SimTeam;
  theirs: SimTeam;
  result: PairResult;
}

export interface CommonTeamResult {
  index: number;
  winRate: number;
}

export interface BattleReportView {
  sample: number;
  attacking: boolean;
  outcome: 'win' | 'loss' | 'draw';
  rounds: number;
  sides: [ReportSide, ReportSide];
  log: ReportRound[];
}

export interface SimulatorTasks {
  pair: { input: { season: number; mine: SimTeam; theirs: SimTeam }; output: PairResult };
  all: { input: { season: number; mine: SimTeam; teams: SimTeam[][] }; output: { teams: CommonTeamResult[]; average: number } };
  report: { input: { season: number; mine: SimTeam; theirs: SimTeam; seed: number }; output: BattleReportView };
}

export type SimulatorTask = keyof SimulatorTasks;

export type SimulatorRequest = {
  [Task in SimulatorTask]: { id: number; task: Task; input: SimulatorTasks[Task]['input'] };
}[SimulatorTask];

export type SimulatorResponse =
  | { id: number; progress: { done: number; total: number; team?: CommonTeamResult } }
  | { id: number; output: unknown }
  | { id: number; error: string };
