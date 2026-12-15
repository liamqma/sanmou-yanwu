import databaseRaw from 'virtual:game-database';
import catalogVersion from 'virtual:catalog-version';
import lineupModel from 'virtual:lineup-model';
import { latestSeason } from './season';
import type { Database } from './types/domain';

export const database = databaseRaw as unknown as Database;

export const MAX_SEASON = latestSeason(database);

export const CATALOG_VERSION = catalogVersion;

export const TRAINING_BATTLES = lineupModel.battles;

export const POPULARITY = lineupModel.popularity;

export const defaultSkill: Record<string, string> = Object.fromEntries(
  Object.entries(database.heroes).map(([name, hero]) => [name, hero.skill])
);
