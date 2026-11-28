/** The fields of `public/game-data/database.json` that the app bundles. */

export interface Hero {
  /** Signature skill; the hero cannot carry it as an extra skill. */
  skill: string;
  /** First season in which the hero is available. */
  season: number;
}

export type SkillColor = 'orange' | 'purple';

export interface Skill {
  color: SkillColor;
  /** First season in which the skill is available. */
  season: number;
  /** A transferred/split hero skill that follows hero-skill draft rules. */
  shadow?: boolean;
}

export interface Database {
  heroes: Record<string, Hero>;
  skills: Record<string, Skill>;
}
