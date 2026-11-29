// Formations and allocation points: the light part of the simulator that the page itself needs.
import { PROP as P, C } from './formulas.mjs';

export const FRONT_POS = new Set([2, 5, 8]); // confirmed from formation effect events (front row = positions 2/5/8)

// Formation effects (database text; values checked against BattleFormationAffect events)
// positions: the grid cell of slot 1 / 2 / 3 (report ids)
export const FORMATIONS = {
  101: { name: '一字阵', positions: [2, 5, 8], front: [[P.DMG_TAKEN, -0.08]] },
  201: { name: '箕形阵', positions: [5, 6, 10], front: [[P.DMG_TAKEN, -0.06]], back: [[P.DMG_DEALT, 0.12]] },
  301: { name: '雁形阵', positions: [4, 5, 8], front: [[P.TS, 20]], back: [[P.DMG_DEALT, 0.15]] },
  401: { name: '鱼鳞阵', positions: [2, 6, 10], front: [[P.EVADE, 0.12]], back: [[P.CRIT_RATE, 0.08], [P.MAGCRIT_RATE, 0.08]] },
  501: { name: '锥形阵', positions: [4, 5, 10], front: [[P.DMG_DEALT, 0.16]], back: [[P.DMG_TAKEN, -0.05]] },
  601: { name: '方圆阵', positions: [2, 5, 10], front: [[P.DMG_TAKEN, -0.05]], back: [[P.DOUBLE_RATE, 0.4]] },
  701: { name: '钩行阵', positions: [4, 6, 8], front: [[P.DMG_TAKEN, -0.08]], back: [[P.DOUBLE_RATE, 0.25]] },
  801: { name: '偃月阵', positions: [2, 6, 8], front: [[P.DMG_DEALT, 0.14]], back: [[P.DMG_TAKEN, -0.05]] },
};

export const formationList = () => Object.entries(FORMATIONS).map(([id, f]) => ({ id: Number(id), name: f.name, positions: f.positions, front: f.positions.map((p) => FRONT_POS.has(p)) }));
/** Allocation points of a hero: 50, plus RED_ALLOC per 红度 level. */
export const allocPoints = (red = 0) => 50 + C.RED_ALLOC * red;
