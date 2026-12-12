import type { ReportRound, ReportSide } from '../../../sim/engine/lineup.mjs';

export interface SimHero {
  name: string;
  skills: string[];
  red: number;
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
}

export interface PairResult {
  battles: number;
  wins: number;
  losses: number;
  winRate: number;
  rounds: number;
  mine: HeroTotals[];
  theirs: HeroTotals[];
}

export interface CommonTeamResult {
  index: number;
  winRate: number;
}

export interface BattleReportView {
  outcome: 'win' | 'loss' | 'draw';
  rounds: number;
  sides: [ReportSide, ReportSide];
  log: ReportRound[];
}

export interface SimulatorTasks {
  pair: { input: { mine: SimTeam; theirs: SimTeam }; output: PairResult };
  all: { input: { mine: SimTeam; teams: SimTeam[][] }; output: { teams: CommonTeamResult[]; average: number } };
  report: { input: { mine: SimTeam; theirs: SimTeam; seed: number }; output: BattleReportView };
}

export type SimulatorTask = keyof SimulatorTasks;

export type SimulatorRequest = {
  [Task in SimulatorTask]: { id: number; task: Task; input: SimulatorTasks[Task]['input'] };
}[SimulatorTask];

export type SimulatorResponse =
  | { id: number; progress: { done: number; total: number; team?: CommonTeamResult } }
  | { id: number; output: unknown }
  | { id: number; error: string };
