export interface Hero {
  skill: string;
  season: number;
}

export type SkillColor = 'orange' | 'purple';

export interface Skill {
  color: SkillColor;
  season: number;
  shadow?: boolean;
}

export interface Database {
  heroes: Record<string, Hero>;
  skills: Record<string, Skill>;
  skillDisplayNames?: Record<string, string>;
}
