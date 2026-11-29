import { database, defaultSkill, POPULARITY } from '../data';
import type { LineupSpec, StatKey, TroopName } from '../sim';
import { SIDE_LABELS } from '../sim/meta';
import { TEAM_BUILDER_STORAGE_KEY } from '../utils/storage';
import type { TeamLayout } from './teamLayout';

export const SIMULATOR_STORAGE_KEY = 'battleSimulator';
const STORAGE_VERSION = 1;
export const SIDE_NAMES = SIDE_LABELS;
export const DEFAULT_FORMATION = '一字阵';

export interface HeroForm {
  hero: string | null;
  skills: [string | null, string | null];
  /** `null`: the hero's own troop type. */
  troop: TroopName | null;
  /** `null`: the hero's highest stat. */
  alloc: StatKey | null;
  red: number;
  /** 红度 of the innate skill and the two carried skills. */
  skillRed: [number, number, number];
}
export interface SideForm {
  formation: string;
  heroes: [HeroForm, HeroForm, HeroForm];
}
export type SimulatorForm = [SideForm, SideForm];

export const emptyHero = (): HeroForm => ({ hero: null, skills: [null, null], troop: null, alloc: null, red: 0, skillRed: [0, 0, 0] });
export const emptySide = (formation: string = DEFAULT_FORMATION): SideForm => ({ formation, heroes: [emptyHero(), emptyHero(), emptyHero()] });
export const emptyForm = (): SimulatorForm => [emptySide(), emptySide()];

const hero = (name: string, first: string, second: string): HeroForm => ({ ...emptyHero(), hero: name, skills: [first, second] });

/** A lineup from a captured knockout battle, so a first visit has something to run. */
export const exampleForm = (): SimulatorForm => [
  { formation: '雁形阵', heroes: [hero('姜维', '胜敌益强', '惩前毖后'), hero('钟会', '指点乾坤', '蓄势待发'), hero('甄洛', '知人善任', '避其锐气')] },
  { formation: '箕形阵', heroes: [hero('貂蝉', '天下骁锐', '同舟共济'), hero('祝融', '锐不可当', '十面埋伏'), hero('朱儁', '运筹帷幄', '挫锐折锋')] },
];

/** Why the form cannot be simulated yet, or `null`. */
export function formError(form: SimulatorForm): string | null {
  for (const [index, side] of form.entries()) {
    const name = SIDE_NAMES[index];
    const heroes = side.heroes.map((slot) => slot.hero).filter((value): value is string => value !== null);
    if (heroes.length === 0) return `${name}至少需要一名武将`;
    if (new Set(heroes).size !== heroes.length) return `${name}有重复的武将`;
    const skills = side.heroes.flatMap((slot) => (slot.hero ? slot.skills : [])).filter((value): value is string => value !== null);
    if (new Set(skills).size !== skills.length) return `${name}有重复的战法`;
    for (const slot of side.heroes) {
      if (slot.hero && slot.skills.includes(defaultSkill[slot.hero])) return `${slot.hero}不能再携带自带战法`;
    }
  }
  return null;
}

export function toSpec(form: SimulatorForm): LineupSpec {
  const side = ({ formation, heroes }: SideForm) => ({
    formation,
    heroes: heroes.flatMap((slot, index) =>
      slot.hero
        ? [{
            name: slot.hero,
            slot: index + 1,
            skills: slot.skills.filter((value): value is string => value !== null),
            ...(slot.troop ? { troop: slot.troop } : {}),
            ...(slot.alloc ? { alloc: slot.alloc } : {}),
            red: slot.red,
            // carried skills are compacted above, so their 红度 follows the same order
            skillRed: [slot.skillRed[0], ...slot.skills.flatMap((value, k) => (value !== null ? [slot.skillRed[k + 1]] : []))],
          }]
        : []
    ),
  });
  return { sides: [side(form[0]), side(form[1])] };
}

const getStorage = (): Storage | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
};

const isHeroForm = (value: unknown): value is HeroForm => {
  if (typeof value !== 'object' || value === null) return false;
  const slot = value as Partial<HeroForm>;
  return (
    (slot.hero === null || typeof slot.hero === 'string') &&
    Array.isArray(slot.skills) && slot.skills.length === 2 &&
    Array.isArray(slot.skillRed) && slot.skillRed.length === 3 &&
    typeof slot.red === 'number'
  );
};

const isSideForm = (value: unknown): value is SideForm => {
  if (typeof value !== 'object' || value === null) return false;
  const side = value as Partial<SideForm>;
  return typeof side.formation === 'string' && Array.isArray(side.heroes) && side.heroes.length === 3 && side.heroes.every(isHeroForm);
};

export function loadForm(): SimulatorForm | null {
  try {
    const raw = getStorage()?.getItem(SIMULATOR_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { version?: number; form?: unknown };
    const { form } = parsed;
    if (parsed.version !== STORAGE_VERSION || !Array.isArray(form) || form.length !== 2 || !form.every(isSideForm)) return null;
    return form as unknown as SimulatorForm;
  } catch {
    return null;
  }
}

export function saveForm(form: SimulatorForm): void {
  try {
    getStorage()?.setItem(SIMULATOR_STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, form }));
  } catch {
    // Storage is optional: a full or blocked store only loses the draft.
  }
}

export interface StoredTeam {
  index: number;
  heroes: [HeroForm, HeroForm, HeroForm];
}

/** Teams of 队伍编排 that hold at least one hero, as simulator slots. */
export function storedTeams(): StoredTeam[] {
  try {
    const raw = getStorage()?.getItem(TEAM_BUILDER_STORAGE_KEY);
    if (!raw) return [];
    const layout = (JSON.parse(raw) as { layout?: TeamLayout }).layout;
    if (!Array.isArray(layout)) return [];
    return layout.flatMap((team, index) => {
      if (!Array.isArray(team) || team.length !== 3 || !team.some((slot) => slot?.hero)) return [];
      const heroes = team.map((slot) => ({ ...emptyHero(), hero: slot.hero ?? null, skills: [slot.skills?.[0] ?? null, slot.skills?.[1] ?? null] })) as StoredTeam['heroes'];
      return [{ index, heroes }];
    });
  } catch {
    return [];
  }
}

const byPopularity = (popularity: Record<string, number>) => (a: string, b: string): number =>
  (popularity[b] ?? -Infinity) - (popularity[a] ?? -Infinity) || a.localeCompare(b, 'zh-Hans-CN');

/** Heroes, most fielded first. */
export const HERO_OPTIONS: string[] = Object.keys(database.heroes).sort(byPopularity(POPULARITY.heroes));

const signatureSkills = new Set(Object.values(database.heroes).map((item) => item.skill));
/** Skills a hero can carry: everything but the signature skills, plus the transferred (shadow) ones. */
export const SKILL_OPTIONS: string[] = Object.entries(database.skills)
  .filter(([name, skill]) => !signatureSkills.has(name) || skill.shadow === true)
  .map(([name]) => name)
  .sort(byPopularity(POPULARITY.skills));
