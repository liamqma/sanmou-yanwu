// What the page needs from the simulator without loading the engine (that runs in the worker).
import * as formationsModule from './formations.mjs';
import { accuracy } from './model.json';

export interface FormationInfo {
  id: number;
  name: string;
  /** Whether slot 1 / 2 / 3 stands in the front row. */
  front: boolean[];
}

const formations = formationsModule as unknown as {
  formationList: () => FormationInfo[];
  allocPoints: (red?: number) => number;
};

export const FORMATIONS: FormationInfo[] = formations.formationList();
export const allocPoints = formations.allocPoints;
export const DEFAULT_SEEDS = 200;
/** The first side is the visitor's own lineup. */
export const SIDE_LABELS = ['我方', '对方'] as const;

/** Accuracy measured on reports the constants were not fitted on (sim/export-model.mjs). */
export const ACCURACY: {
  reports: number;
  heldOut: number;
  outcomeRight: number;
  winnerRight: number;
  sideDamageInBand: number;
  sideDamageMedianError: number;
  roundsInBand: number;
} = accuracy;
