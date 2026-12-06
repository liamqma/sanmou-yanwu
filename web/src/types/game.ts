import type { Dispatch } from 'react';
import type { UnknownCards } from '../services/lineupProtocol';
import type { TeamView } from '../services/lineupSearch';
import type { PreferencePrediction } from './telemetryData';

export type RoundType = 'hero' | 'skill';

export type SetName = 'set1' | 'set2' | 'set3';
export type CurrentRoundInputs = Record<SetName, string[]>;

export interface RoundHistory {
  round_number: number;
  round_type: RoundType;
  chosen_set: string[];
  set_index: number;
}

export type StratagemStage = 7 | 9;
export type StratagemKind = 'hero' | 'skill' | 'support';

export interface StratagemRecord {
  stage: StratagemStage;
  kind: StratagemKind;
  removed: string[];
  added: string[];
}

export interface GameState {
  current_heroes: string[];
  current_skills: string[];
  support_hero: string | null;
  support_skills: string[];
  round_number: number;
  round_history: RoundHistory[];
  round7_interstitial_dismissed?: boolean;
  round9_interstitial_dismissed?: boolean;
  stratagems?: StratagemRecord[];
}

export interface HeroMeta {
  season?: number;
}
export interface SkillMeta {
  season?: number;
}

export interface DatabaseItems {
  heroes: string[];
  heroMetadata: Record<string, HeroMeta>;
  skillMetadata: Record<string, SkillMeta>;
  skills: string[];
  regularSkills: string[];
  orangeRegularSkills: string[];
  heroSkills: string[];
  maxSeason: number;
}

export interface OptionAnalysis {
  set_index: number;
  score: number;
  gap: number;
  teams: TeamView[];
}

export interface Recommendation {
  recommended_set_index: number;
  recommended_set: string[];
  analysis: OptionAnalysis[];
  model_version: string;
  unknown: UnknownCards;
  preference: PreferencePrediction | null;
  round_info: { round_number: number; round_type: RoundType };
}

export interface ReducerState {
  gameState: GameState | null;
  currentRoundInputs: CurrentRoundInputs;
  selectedOptionIndex: number | null;
  currentRecommendation: Recommendation | null;
  rosterRevision: number;
  recommendationRosterRevision: number | null;
  isLoading: boolean;
  error: string | null;
  availableHeroes: string[];
  heroMetadata: Record<string, HeroMeta>;
  skillMetadata: Record<string, SkillMeta>;
  availableSkills: string[];
  regularSkills: string[];
  orangeRegularSkills: string[];
  heroSkills: string[];
  maxSeason: number;
  selectedSeason: number;
  databaseLoaded: boolean;
  gameComplete?: boolean;
}

export type GameAction =
  | { type: 'START_GAME'; heroes: string[]; skills: string[] }
  | { type: 'RESTORE_PROGRESS'; payload: { gameState: GameState; currentRoundInputs?: CurrentRoundInputs } }
  | { type: 'UPDATE_ROUND_INPUT'; setName: SetName; items: string[] }
  | { type: 'SET_RECOMMENDATION'; recommendation: Recommendation; rosterRevision: number }
  | { type: 'RESCORE_RECOMMENDATION'; recommendation: Recommendation; rosterRevision: number }
  | { type: 'SELECT_OPTION'; index: number }
  | { type: 'SET_SEASON'; season: number }
  | { type: 'RECORD_CHOICE'; roundType: RoundType; chosenSet: string[]; setIndex: number }
  | { type: 'RESET_GAME' }
  | { type: 'SET_ERROR'; error: string }
  | {
      type: 'LOAD_DATABASE';
      heroes: string[];
      skills: string[];
      heroMetadata?: Record<string, HeroMeta>;
      skillMetadata?: Record<string, SkillMeta>;
      regularSkills?: string[];
      orangeRegularSkills?: string[];
      heroSkills?: string[];
      maxSeason?: number;
      selectedSeason?: number;
    }
  | { type: 'DISMISS_ROUND_INTERSTITIAL'; roundNumber: 7 | 9 }
  | { type: 'UPDATE_TEAM'; heroes: string[]; skills: string[] }
  | { type: 'SET_SUPPORT_HERO'; hero: string }
  | { type: 'SET_SUPPORT_SKILLS'; skills: string[] }
  | { type: 'REMOVE_SUPPORT_HERO' }
  | { type: 'REMOVE_SUPPORT_SKILL'; skill: string }
  | { type: 'RECORD_STRATAGEM'; record: StratagemRecord }
  | { type: 'UNDO_STRATAGEM'; index: number };

export interface GameContextValue {
  state: ReducerState;
  dispatch: Dispatch<GameAction>;
}
