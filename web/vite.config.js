import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { searchForWorkspaceRoot } from 'vite';
import { catalogVersion } from './src/catalogVersion.js';

const DATABASE_MODULE_ID = 'virtual:game-database';
const RESOLVED_DATABASE_MODULE_ID = `\0${DATABASE_MODULE_ID}`;
const CATALOG_VERSION_MODULE_ID = 'virtual:catalog-version';
const RESOLVED_CATALOG_VERSION_MODULE_ID = `\0${CATALOG_VERSION_MODULE_ID}`;
const LINEUP_MODEL_MODULE_ID = 'virtual:lineup-model';
const RESOLVED_LINEUP_MODEL_MODULE_ID = `\0${LINEUP_MODEL_MODULE_ID}`;
const COMMON_TEAMS_MODULE_ID = 'virtual:common-teams';
const RESOLVED_COMMON_TEAMS_MODULE_ID = `\0${COMMON_TEAMS_MODULE_ID}`;
const GAME_ASSETS_MODULE_ID = 'virtual:game-assets-manifest';
const RESOLVED_GAME_ASSETS_MODULE_ID = `\0${GAME_ASSETS_MODULE_ID}`;
const DATABASE_PATH = fileURLToPath(
  new URL('./public/game-data/database.json', import.meta.url)
);
const LINEUP_MODEL_PATH = fileURLToPath(
  new URL('./public/game-data/lineup_model.json', import.meta.url)
);
const COMMON_TEAMS_PATH = fileURLToPath(
  new URL('./public/game-data/common_teams.json', import.meta.url)
);
const WEB_ROOT = fileURLToPath(new URL('.', import.meta.url));
const SIM_ROOT = fileURLToPath(new URL('../sim', import.meta.url));
const GAME_ASSETS_PATH = fileURLToPath(
  new URL('./public/game-assets/manifest.json', import.meta.url)
);

const gameDatabase = () => ({
  name: 'game-database',
  enforce: 'pre',
  resolveId(id) {
    if (id === DATABASE_MODULE_ID) return RESOLVED_DATABASE_MODULE_ID;
    if (id === CATALOG_VERSION_MODULE_ID) return RESOLVED_CATALOG_VERSION_MODULE_ID;
    if (id === LINEUP_MODEL_MODULE_ID) return RESOLVED_LINEUP_MODEL_MODULE_ID;
    if (id === GAME_ASSETS_MODULE_ID) return RESOLVED_GAME_ASSETS_MODULE_ID;
    if (id === COMMON_TEAMS_MODULE_ID) return RESOLVED_COMMON_TEAMS_MODULE_ID;
  },
  load(id) {
    if (id === RESOLVED_COMMON_TEAMS_MODULE_ID) {
      this.addWatchFile(COMMON_TEAMS_PATH);
      return `export default ${readFileSync(COMMON_TEAMS_PATH, 'utf8')};`;
    }
    if (id === RESOLVED_GAME_ASSETS_MODULE_ID) {
      this.addWatchFile(GAME_ASSETS_PATH);
      const manifest = JSON.parse(readFileSync(GAME_ASSETS_PATH, 'utf8'));
      return `export default ${JSON.stringify(manifest)};`;
    }
    if (id === RESOLVED_LINEUP_MODEL_MODULE_ID) {
      this.addWatchFile(LINEUP_MODEL_PATH);
      const model = JSON.parse(readFileSync(LINEUP_MODEL_PATH, 'utf8'));
      const priors = (names, values) =>
        Object.fromEntries(names.map((name, index) => [name, values[index]]).slice(2));
      return `export default ${JSON.stringify({
        version: model.version,
        battles: model.battles,
        popularity: {
          heroes: priors(model.heroes, model.hero_prior),
          skills: priors(model.skills, model.skill_prior),
        },
      })};`;
    }
    if (id !== RESOLVED_DATABASE_MODULE_ID && id !== RESOLVED_CATALOG_VERSION_MODULE_ID) {
      return;
    }

    this.addWatchFile(DATABASE_PATH);
    const database = JSON.parse(readFileSync(DATABASE_PATH, 'utf8'));
    if (id === RESOLVED_CATALOG_VERSION_MODULE_ID) {
      return `export default ${JSON.stringify(catalogVersion(database))};`;
    }
    const pick = (items, keys) =>
      Object.fromEntries(
        Object.entries(items).map(([name, item]) => [
          name,
          Object.fromEntries(keys.filter((key) => key in item).map((key) => [key, item[key]])),
        ])
      );
    return `export default ${JSON.stringify({
      heroes: pick(database.heroes, ['skill', 'season']),
      skills: pick(database.skills, ['color', 'season', 'shadow']),
      skillDisplayNames: database.skillDisplayNames,
    })};`;
  },
});

export default defineConfig({
  plugins: [gameDatabase(), react()],
  worker: {
    plugins: () => [gameDatabase()],
  },
  base: '/',
  server: {
    port: 3000,
    strictPort: true,
    fs: {
      allow: [searchForWorkspaceRoot(WEB_ROOT), SIM_ROOT],
    },
  },
  build: {
    outDir: 'build',
  },
  test: {
    globals: true,
    environment: 'node',
    css: false,
    include: [
      'src/**/*.{test,spec}.{js,jsx,ts,tsx}',
      'functions/**/*.{test,spec}.{js,ts}',
    ],
  },
});
