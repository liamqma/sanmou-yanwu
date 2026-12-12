export type Allocation = 'auto' | 'wl' | 'zl' | 'ts' | 'xg';

export interface SimHero {
  name: string;
  skills: string[];
  red: number;
  alloc: Allocation;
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

export interface SampleLog {
  outcome: 'win' | 'loss' | 'draw';
  rounds: number;
  log: { round: number; lines: { text: string; kind: string }[] }[];
}

export interface SimulatorTasks {
  pair: { input: { mine: SimTeam; theirs: SimTeam }; output: PairResult };
  all: { input: { mine: SimTeam; teams: SimTeam[][] }; output: { teams: CommonTeamResult[]; average: number } };
  sample: { input: { mine: SimTeam; theirs: SimTeam; seed: number }; output: SampleLog };
}

export type SimulatorTask = keyof SimulatorTasks;

export type SimulatorRequest = {
  [Task in SimulatorTask]: { id: number; task: Task; input: SimulatorTasks[Task]['input'] };
}[SimulatorTask];

export type SimulatorResponse =
  | { id: number; progress: { done: number; total: number; team?: CommonTeamResult } }
  | { id: number; output: unknown }
  | { id: number; error: string };
