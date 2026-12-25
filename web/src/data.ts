import databaseRaw from 'virtual:game-database';
import catalogVersion from 'virtual:catalog-version';
import lineupModel from 'virtual:lineup-model';
import type { Database } from './types/domain';

export const database = databaseRaw as unknown as Database;

export const cardName = (key: string): string => database.skillDisplayNames?.[key] ?? key;

export const CATALOG_VERSION = catalogVersion;

export const TRAINING_BATTLES = lineupModel.battles;

export const POPULARITY = lineupModel.popularity;

export const defaultSkill: Record<string, string> = Object.fromEntries(
  Object.entries(database.heroes).map(([name, hero]) => [name, hero.skill])
);
