import { PROP as P, C } from './formulas.mjs';

export const FRONT_POS = new Set([2, 5, 8]);

export const FORMATIONS = {
  101: { name: '一字阵', positions: [2, 5, 8], weights: [33, 34, 33], front: [[P.DMG_TAKEN, -0.08]] },
  201: { name: '箕形阵', positions: [5, 6, 10], weights: [60, 20, 20], front: [[P.DMG_TAKEN, -0.06]], back: [[P.DMG_DEALT, 0.12]] },
  301: { name: '雁形阵', positions: [4, 5, 8], weights: [20, 40, 40], front: [[P.TS, 20]], back: [[P.DMG_DEALT, 0.15]] },
  401: { name: '鱼鳞阵', positions: [2, 6, 10], weights: [60, 20, 20], front: [[P.EVADE, 0.12]], back: [[P.CRIT_RATE, 0.08], [P.MAGCRIT_RATE, 0.08]] },
  501: { name: '锥形阵', positions: [4, 5, 10], weights: [20, 60, 20], front: [[P.DMG_DEALT, 0.16]], back: [[P.DMG_TAKEN, -0.05]] },
  601: { name: '方圆阵', positions: [2, 5, 10], weights: [40, 40, 20], front: [[P.DMG_TAKEN, -0.05]], back: [[P.DOUBLE_RATE, 0.4]] },
  701: { name: '钩行阵', positions: [4, 6, 8], weights: [20, 20, 60], front: [[P.DMG_TAKEN, -0.08]], back: [[P.DOUBLE_RATE, 0.25]] },
  801: { name: '偃月阵', positions: [2, 6, 8], weights: [40, 20, 40], front: [[P.DMG_DEALT, 0.14]], back: [[P.DMG_TAKEN, -0.05]] },
};

export const formationList = () => Object.entries(FORMATIONS).map(([id, f]) => ({ id: Number(id), name: f.name, positions: f.positions, front: f.positions.map((p) => FRONT_POS.has(p)) }));
export const allocPoints = (red = 0) => 50 + C.RED_ALLOC * red;

const ALLOC_KEYS = ['wl', 'zl', 'ts', 'xg'];
const USUAL_ALLOC = { 乐进: 'xg', 刘备: 'zl', 夏侯惇: 'ts', 曹操: 'zl', 朱儁: 'zl', 田丰: 'xg', 蒋钦2: 'zl', 貂蝉: 'ts', 黄盖: 'xg', 张飞: 'xg' };

export function usualAlloc(hero) {
  const name = hero.dbName ?? hero.name;
  if (USUAL_ALLOC[name]) return USUAL_ALLOC[name];
  return ALLOC_KEYS.reduce((best, k) => (hero.stats[k] > hero.stats[best] ? k : best), ALLOC_KEYS[0]);
}
