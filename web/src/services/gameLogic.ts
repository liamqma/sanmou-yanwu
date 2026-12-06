import type { GameState, RoundType } from '../types/game';

export const TOTAL_ROUNDS = 10;
export const ROUND_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

interface RoundDefinition {
  roundType: RoundType;
  itemsPerSet: number;
}

const ROUND_DEFINITIONS: Record<number, RoundDefinition> = {
  1: { roundType: 'hero', itemsPerSet: 3 },
  2: { roundType: 'skill', itemsPerSet: 3 },
  3: { roundType: 'skill', itemsPerSet: 3 },
  4: { roundType: 'hero', itemsPerSet: 3 },
  5: { roundType: 'skill', itemsPerSet: 3 },
  6: { roundType: 'skill', itemsPerSet: 3 },
  7: { roundType: 'hero', itemsPerSet: 2 },
  8: { roundType: 'skill', itemsPerSet: 3 },
  9: { roundType: 'hero', itemsPerSet: 2 },
  10: { roundType: 'skill', itemsPerSet: 3 },
};

const getRoundDefinition = (roundNumber: number): RoundDefinition => {
  const definition = ROUND_DEFINITIONS[roundNumber];
  if (!definition) {
    throw new RangeError(`Unsupported round number: ${roundNumber}`);
  }
  return definition;
};

export const createInitialGameState = (heroes: string[], skills: string[]): GameState => {
  return {
    current_heroes: [...heroes],
    current_skills: [...skills],
    support_hero: null,
    support_skills: [],
    round_number: 1,
    round_history: [],
  };
};

export const updateGameState = (
  gameState: GameState,
  roundType: RoundType,
  chosenSet: string[],
  setIndex: number
): { gameState: GameState; gameComplete: boolean } => {
  const newState: GameState = {
    ...gameState,
    current_heroes: [...gameState.current_heroes],
    current_skills: [...gameState.current_skills],
    round_history: [...gameState.round_history],
  };

  if (roundType === 'hero') {
    newState.current_heroes.push(...chosenSet);
  } else {
    newState.current_skills.push(...chosenSet);
  }

  newState.round_history.push({
    round_number: newState.round_number,
    round_type: roundType,
    chosen_set: chosenSet,
    set_index: setIndex,
  });

  const gameComplete = newState.round_number >= TOTAL_ROUNDS;

  newState.round_number += 1;

  return { gameState: newState, gameComplete };
};

export const getRoundType = (roundNumber: number): RoundType => {
  return getRoundDefinition(roundNumber).roundType;
};

export const getItemsPerSet = (roundNumber: number): number => {
  return getRoundDefinition(roundNumber).itemsPerSet;
};

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export const validateGameInput = (heroes: string[], skills: string[]): ValidationResult => {
  if (!Array.isArray(heroes) || heroes.length !== 4) {
    return { valid: false, error: `需要恰好 4 个武将，当前为 ${heroes?.length || 0} 个` };
  }

  if (!Array.isArray(skills) || skills.length !== 8) {
    return { valid: false, error: `需要恰好 8 个战法，当前为 ${skills?.length || 0} 个` };
  }

  return { valid: true };
};

export const stratagemSupportSkills = (gameState: GameState | null | undefined): string[] =>
  (gameState?.stratagems ?? [])
    .filter((record) => record.kind === 'support')
    .flatMap((record) => record.added);
