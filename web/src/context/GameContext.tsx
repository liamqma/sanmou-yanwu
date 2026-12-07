import { createContext, useContext, useReducer, useEffect, type ReactNode } from 'react';
import { storage } from '../utils/storage';
import { createInitialGameState, stratagemSupportSkills, updateGameState } from '../services/gameLogic';
import type {
  ReducerState,
  GameAction,
  GameContextValue,
  DatabaseItems,
  GameState,
  StratagemRecord,
} from '../types/game';
import { initializeTelemetry } from '../services/telemetry';

const GameContext = createContext<GameContextValue | undefined>(undefined);

export const initialState: ReducerState = {
  gameState: null,
  currentRoundInputs: {
    set1: [],
    set2: [],
    set3: [],
  },
  selectedOptionIndex: null,
  currentRecommendation: null,
  rosterRevision: 0,
  recommendationRosterRevision: null,
  isLoading: false,
  error: null,
  availableHeroes: [],
  heroMetadata: {},
  skillMetadata: {},
  availableSkills: [],
  regularSkills: [],
  orangeRegularSkills: [],
  heroSkills: [],
  maxSeason: 1,
  selectedSeason: 1,
  databaseLoaded: false,
};

const databaseAction = (
  databaseItems: DatabaseItems,
  selectedSeason?: number
): Extract<GameAction, { type: 'LOAD_DATABASE' }> => {
  const maxSeason =
    Number.isInteger(databaseItems.maxSeason) && databaseItems.maxSeason >= 1
      ? databaseItems.maxSeason
      : 1;

  return {
    type: 'LOAD_DATABASE',
    heroes: databaseItems.heroes || [],
    heroMetadata: databaseItems.heroMetadata || {},
    skillMetadata: databaseItems.skillMetadata || {},
    skills: databaseItems.skills || [],
    regularSkills: databaseItems.regularSkills || [],
    orangeRegularSkills: databaseItems.orangeRegularSkills || [],
    heroSkills: databaseItems.heroSkills || [],
    maxSeason,
    selectedSeason,
  };
};

const uniqueItemsExcluding = (
  items: string[],
  excluded: ReadonlySet<string>
): string[] => [...new Set(items)].filter((item) => !excluded.has(item));

const activeOfferItems = (state: ReducerState): Set<string> =>
  new Set(Object.values(state.currentRoundInputs).flat());

const rosterItems = (gameState: NonNullable<ReducerState['gameState']>): Set<string> =>
  new Set([
    ...gameState.current_heroes,
    ...gameState.current_skills,
    ...(gameState.support_hero ? [gameState.support_hero] : []),
    ...gameState.support_skills,
    ...stratagemSupportSkills(gameState),
  ]);

const distinct = (items: string[]): boolean => new Set(items).size === items.length;

const STRATAGEM_COUNTS: Record<StratagemRecord['kind'], [number, number]> = {
  hero: [1, 1],
  skill: [2, 2],
  support: [0, 1],
};

const applyStratagem = (state: ReducerState, record: StratagemRecord): GameState | null => {
  const gameState = state.gameState;
  if (!gameState || (record.stage !== 7 && record.stage !== 9)) return null;
  if ((gameState.stratagems ?? []).some((entry) => entry.stage === record.stage)) return null;
  const counts = STRATAGEM_COUNTS[record.kind];
  if (
    !counts ||
    !Array.isArray(record.removed) ||
    !Array.isArray(record.added) ||
    record.removed.length !== counts[0] ||
    record.added.length !== counts[1] ||
    !distinct(record.removed) ||
    !distinct(record.added)
  ) {
    return null;
  }
  const roster = rosterItems(gameState);
  const offers = activeOfferItems(state);
  if (record.added.some((card) => roster.has(card) || offers.has(card))) return null;
  const stratagems = [
    ...(gameState.stratagems ?? []),
    { stage: record.stage, kind: record.kind, removed: [...record.removed], added: [...record.added] },
  ];
  const replaceIn = (cards: string[]) =>
    cards.map((card) => {
      const index = record.removed.indexOf(card);
      return index === -1 ? card : record.added[index];
    });

  if (record.kind === 'hero') {
    if (
      !gameState.current_heroes.includes(record.removed[0]) ||
      !state.availableHeroes.includes(record.added[0])
    ) {
      return null;
    }
    return { ...gameState, current_heroes: replaceIn(gameState.current_heroes), stratagems };
  }
  if (record.kind === 'skill') {
    if (
      !record.removed.every((card) => gameState.current_skills.includes(card)) ||
      !record.added.every((card) => state.regularSkills.includes(card))
    ) {
      return null;
    }
    return { ...gameState, current_skills: replaceIn(gameState.current_skills), stratagems };
  }
  const [skill] = record.added;
  if (!state.regularSkills.includes(skill) || state.orangeRegularSkills.includes(skill)) {
    return null;
  }
  return { ...gameState, stratagems };
};

const undoStratagem = (state: ReducerState, index: number): GameState | null => {
  const gameState = state.gameState;
  const record = gameState?.stratagems?.[index];
  if (!gameState || !record) return null;
  const restored: GameState = {
    ...gameState,
    current_heroes: [...gameState.current_heroes],
    current_skills: [...gameState.current_skills],
    stratagems: gameState.stratagems!.filter((_, position) => position !== index),
  };
  if (record.kind === 'support') return restored;
  const cards = record.kind === 'hero' ? restored.current_heroes : restored.current_skills;
  const offers = activeOfferItems(state);
  record.removed.forEach((old, position) => {
    const place = cards.indexOf(record.added[position]);
    if (place !== -1 && !rosterItems(restored).has(old) && !offers.has(old)) {
      cards[place] = old;
    }
  });
  return restored;
};

const sameItems = (left: string[], right: string[]): boolean =>
  left.length === right.length && left.every((item, index) => item === right[index]);

export const gameReducer = (state: ReducerState, action: GameAction): ReducerState => {
  switch (action.type) {
    case 'START_GAME': {
      const newGameState = createInitialGameState(action.heroes, action.skills);
      return {
        ...state,
        gameState: newGameState,
        currentRoundInputs: { set1: [], set2: [], set3: [] },
        selectedOptionIndex: null,
        currentRecommendation: null,
        rosterRevision: state.rosterRevision + 1,
        recommendationRosterRevision: null,
        error: null,
      };
    }

    case 'RESTORE_PROGRESS': {
      const restoredGameState = action.payload.gameState;
      const restoredInputs = action.payload.currentRoundInputs || {
        set1: [],
        set2: [],
        set3: [],
      };
      const excluded = rosterItems(restoredGameState);
      return {
        ...state,
        gameState: restoredGameState,
        currentRoundInputs: {
          set1: uniqueItemsExcluding(restoredInputs.set1 || [], excluded),
          set2: uniqueItemsExcluding(restoredInputs.set2 || [], excluded),
          set3: uniqueItemsExcluding(restoredInputs.set3 || [], excluded),
        },
        rosterRevision: state.rosterRevision + 1,
      };
    }

    case 'UPDATE_ROUND_INPUT': {
      const excluded = state.gameState
        ? rosterItems(state.gameState)
        : new Set<string>();
      return {
        ...state,
        currentRoundInputs: {
          ...state.currentRoundInputs,
          [action.setName]: uniqueItemsExcluding(action.items, excluded),
        },
        selectedOptionIndex: null,
        currentRecommendation: null,
        recommendationRosterRevision: null,
      };
    }

    case 'SET_RECOMMENDATION':
      if (action.rosterRevision !== state.rosterRevision) return state;
      return {
        ...state,
        currentRecommendation: action.recommendation,
        selectedOptionIndex: null,
        recommendationRosterRevision: action.rosterRevision,
        isLoading: false,
        error: null,
      };

    case 'RESCORE_RECOMMENDATION':
      if (action.rosterRevision !== state.rosterRevision) return state;
      return {
        ...state,
        currentRecommendation: action.recommendation,
        recommendationRosterRevision: action.rosterRevision,
        isLoading: false,
        error: null,
      };

    case 'SELECT_OPTION':
      return {
        ...state,
        selectedOptionIndex: action.index,
      };

    case 'SET_SEASON':
      return {
        ...state,
        selectedSeason:
          Number.isInteger(action.season) &&
          action.season >= 1 &&
          action.season <= state.maxSeason
            ? action.season
            : state.maxSeason,
      };

    case 'RECORD_CHOICE': {
      const { roundType, chosenSet, setIndex } = action;
      const result = updateGameState(state.gameState!, roundType, chosenSet, setIndex);
      return {
        ...state,
        gameState: result.gameState,
        currentRoundInputs: { set1: [], set2: [], set3: [] },
        selectedOptionIndex: null,
        currentRecommendation: null,
        rosterRevision: state.rosterRevision + 1,
        recommendationRosterRevision: null,
        gameComplete: result.gameComplete,
      };
    }

    case 'RESET_GAME':
      storage.clearGameProgress();
      storage.clearTeamBuilder();
      return {
        ...initialState,
        availableHeroes: state.availableHeroes,
        heroMetadata: state.heroMetadata,
        skillMetadata: state.skillMetadata,
        availableSkills: state.availableSkills,
        regularSkills: state.regularSkills,
        orangeRegularSkills: state.orangeRegularSkills,
        heroSkills: state.heroSkills,
        maxSeason: state.maxSeason,
        selectedSeason: state.selectedSeason,
        databaseLoaded: state.databaseLoaded,
      };

    case 'SET_ERROR':
      return {
        ...state,
        error: action.error,
        isLoading: false,
      };

    case 'LOAD_DATABASE': {
      const maxSeason =
        Number.isInteger(action.maxSeason) && action.maxSeason! >= 1
          ? action.maxSeason!
          : state.maxSeason;
      const selectedSeason =
        Number.isInteger(action.selectedSeason) &&
        action.selectedSeason! >= 1 &&
        action.selectedSeason! <= maxSeason
          ? action.selectedSeason!
          : maxSeason;

      return {
        ...state,
        availableHeroes: action.heroes,
        heroMetadata: action.heroMetadata || {},
        skillMetadata: action.skillMetadata || {},
        availableSkills: action.skills,
        regularSkills: action.regularSkills || [],
        orangeRegularSkills: action.orangeRegularSkills || [],
        heroSkills: action.heroSkills || [],
        maxSeason,
        selectedSeason,
        databaseLoaded: true,
      };
    }

    case 'DISMISS_ROUND_INTERSTITIAL': {
      const dismissedField =
        action.roundNumber === 7
          ? 'round7_interstitial_dismissed'
          : 'round9_interstitial_dismissed';
      return {
        ...state,
        gameState: {
          ...state.gameState!,
          [dismissedField]: true,
        },
      };
    }

    case 'UPDATE_TEAM': {
      if (!state.gameState) return state;
      const offers = activeOfferItems(state);
      const heroExclusions = new Set(offers);
      const skillExclusions = new Set(offers);
      if (state.gameState.support_hero) {
        heroExclusions.add(state.gameState.support_hero);
      }
      for (const skill of [
        ...state.gameState.support_skills,
        ...stratagemSupportSkills(state.gameState),
      ]) {
        skillExclusions.add(skill);
      }
      const currentHeroes = uniqueItemsExcluding(action.heroes, heroExclusions);
      const currentSkills = uniqueItemsExcluding(action.skills, skillExclusions);
      if (
        sameItems(currentHeroes, state.gameState.current_heroes) &&
        sameItems(currentSkills, state.gameState.current_skills)
      ) {
        return state;
      }
      return {
        ...state,
        gameState: {
          ...state.gameState,
          current_heroes: currentHeroes,
          current_skills: currentSkills,
        },
        rosterRevision: state.rosterRevision + 1,
      };
    }

    case 'SET_SUPPORT_HERO': {
      if (!state.gameState) return state;
      if (
        activeOfferItems(state).has(action.hero) ||
        state.gameState.current_heroes.includes(action.hero) ||
        state.gameState.support_hero === action.hero
      ) {
        return state;
      }
      return {
        ...state,
        gameState: {
          ...state.gameState,
          support_hero: action.hero,
        },
        rosterRevision: state.rosterRevision + 1,
      };
    }

    case 'SET_SUPPORT_SKILLS': {
      if (!state.gameState) return state;
      const excluded = activeOfferItems(state);
      for (const skill of state.gameState.current_skills) excluded.add(skill);
      for (const skill of stratagemSupportSkills(state.gameState)) excluded.add(skill);
      const supportSkills = uniqueItemsExcluding(action.skills, excluded).slice(0, 2);
      if (sameItems(supportSkills, state.gameState.support_skills)) return state;
      return {
        ...state,
        gameState: {
          ...state.gameState,
          support_skills: supportSkills,
        },
        rosterRevision: state.rosterRevision + 1,
      };
    }

    case 'REMOVE_SUPPORT_HERO':
      if (!state.gameState || state.gameState.support_hero === null) return state;
      return {
        ...state,
        gameState: {
          ...state.gameState,
          support_hero: null,
        },
        rosterRevision: state.rosterRevision + 1,
      };

    case 'REMOVE_SUPPORT_SKILL': {
      if (!state.gameState) return state;
      if (!state.gameState.support_skills.includes(action.skill)) {
        const index = (state.gameState.stratagems ?? []).findIndex(
          (record) => record.kind === 'support' && record.added.includes(action.skill)
        );
        return index === -1 ? state : gameReducer(state, { type: 'UNDO_STRATAGEM', index });
      }
      return {
        ...state,
        gameState: {
          ...state.gameState,
          support_skills: state.gameState.support_skills.filter(
            (s) => s !== action.skill
          ),
        },
        rosterRevision: state.rosterRevision + 1,
      };
    }

    case 'RECORD_STRATAGEM': {
      const gameState = applyStratagem(state, action.record);
      if (!gameState) return state;
      return { ...state, gameState, rosterRevision: state.rosterRevision + 1 };
    }

    case 'UNDO_STRATAGEM': {
      const gameState = undoStratagem(state, action.index);
      if (!gameState) return state;
      return { ...state, gameState, rosterRevision: state.rosterRevision + 1 };
    }

    default:
      return state;
  }
};

interface GameProviderProps {
  children: ReactNode;
  databaseItems?: DatabaseItems | null;
}

export const GameProvider = ({ children, databaseItems }: GameProviderProps) => {
  const [state, dispatch] = useReducer(
    gameReducer,
    databaseItems,
    (items) =>
      items ? gameReducer(initialState, databaseAction(items)) : initialState
  );

  useEffect(() => {
    initializeTelemetry();
  }, []);

  useEffect(() => {
    if (databaseItems) {
      const maxSeason =
        Number.isInteger(databaseItems.maxSeason) && databaseItems.maxSeason >= 1
          ? databaseItems.maxSeason
          : 1;
      const storedSeason = storage.loadSelectedSeason();
      const selectedSeason =
        storedSeason !== null && storedSeason <= maxSeason
          ? storedSeason
          : maxSeason;

      dispatch(databaseAction(databaseItems, selectedSeason));
    }
  }, [databaseItems]);

  useEffect(() => {
    if (state.databaseLoaded) {
      storage.saveSelectedSeason(state.selectedSeason);
    }
  }, [state.databaseLoaded, state.selectedSeason]);

  useEffect(() => {
    if (state.gameState) {
      storage.saveGameProgress(state.gameState, state.currentRoundInputs);
    }
  }, [state.gameState, state.currentRoundInputs]);

  useEffect(() => {
    const savedProgress = storage.loadGameProgress();
    if (savedProgress?.gameState) {
      dispatch({ type: 'RESTORE_PROGRESS', payload: savedProgress });
    }
  }, []);

  return <GameContext.Provider value={{ state, dispatch }}>{children}</GameContext.Provider>;
};

export const useGame = (): GameContextValue => {
  const context = useContext(GameContext);
  if (!context) {
    throw new Error('useGame must be used within GameProvider');
  }
  return context;
};
