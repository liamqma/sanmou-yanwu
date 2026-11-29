import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { catalogVersion } from './src/catalogVersion.js';

const DATABASE_MODULE_ID = 'virtual:game-database';
const RESOLVED_DATABASE_MODULE_ID = `\0${DATABASE_MODULE_ID}`;
const CATALOG_VERSION_MODULE_ID = 'virtual:catalog-version';
const RESOLVED_CATALOG_VERSION_MODULE_ID = `\0${CATALOG_VERSION_MODULE_ID}`;
const LINEUP_MODEL_MODULE_ID = 'virtual:lineup-model';
const RESOLVED_LINEUP_MODEL_MODULE_ID = `\0${LINEUP_MODEL_MODULE_ID}`;
const GAME_ASSETS_MODULE_ID = 'virtual:game-assets-manifest';
const RESOLVED_GAME_ASSETS_MODULE_ID = `\0${GAME_ASSETS_MODULE_ID}`;
const DATABASE_PATH = fileURLToPath(
  new URL('./public/game-data/database.json', import.meta.url)
);
const LINEUP_MODEL_PATH = fileURLToPath(
  new URL('./public/game-data/lineup_model.json', import.meta.url)
);
const GAME_ASSETS_PATH = fileURLToPath(
  new URL('./public/game-assets/manifest.json', import.meta.url)
);

// Vite 8's dev server refuses to let JS import files under `public/`, but
// `public/game-data/database.json` must stay the single canonical, publicly
// downloadable database. This virtual module inlines the fields the app reads
// at build time (synchronous in dev, prod build, and Vitest) and watches the
// file in dev, so the app can import the database without a second copy.
const gameDatabase = () => ({
  name: 'game-database',
  enforce: 'pre',
  resolveId(id) {
    if (id === DATABASE_MODULE_ID) return RESOLVED_DATABASE_MODULE_ID;
    if (id === CATALOG_VERSION_MODULE_ID) return RESOLVED_CATALOG_VERSION_MODULE_ID;
    if (id === LINEUP_MODEL_MODULE_ID) return RESOLVED_LINEUP_MODEL_MODULE_ID;
    if (id === GAME_ASSETS_MODULE_ID) return RESOLVED_GAME_ASSETS_MODULE_ID;
  },
  load(id) {
    if (id === RESOLVED_GAME_ASSETS_MODULE_ID) {
      this.addWatchFile(GAME_ASSETS_PATH);
      const manifest = JSON.parse(readFileSync(GAME_ASSETS_PATH, 'utf8'));
      return `export default ${JSON.stringify(manifest)};`;
    }
    if (id === RESOLVED_LINEUP_MODEL_MODULE_ID) {
      // The weights are fetched at run time; the page only needs these facts.
      this.addWatchFile(LINEUP_MODEL_PATH);
      const model = JSON.parse(readFileSync(LINEUP_MODEL_PATH, 'utf8'));
      // The first two vocabulary entries are the unknown and empty-slot tokens.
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
    // The public JSON carries more game facts than the app reads.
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
    })};`;
  },
});

// https://vite.dev/config/  (defineConfig from vitest/config also types the `test` block)
export default defineConfig({
  plugins: [gameDatabase(), react()],
  // Worker bundles run through a separate Vite plugin pipeline. Recreate the
  // database plugin there so the formation worker can import the same canonical
  // public JSON without a second checked-in copy.
  worker: {
    plugins: () => [gameDatabase()],
  },
  // The app is served from the domain root on Cloudflare Pages.
  base: '/',
  server: {
    // Keep CRA's port so Playwright (webServer: `pnpm start` -> :3000),
    // the Makefile `web` target, and the README all keep working.
    port: 3000,
    strictPort: true,
  },
  build: {
    // Cloudflare Pages is configured with build output directory `build`
    // (Vite defaults to `dist`). Do NOT change without updating Pages.
    outDir: 'build',
  },
  test: {
    // Jest-compatible globals (test/expect/...) so existing test files run unchanged.
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/setupTests.ts'],
    // CSS behavior is exercised by Playwright; skip style processing in unit tests.
    css: false,
    // Unit tests live under src/ plus the lightweight Pages Function tests.
    // `tests/` holds Playwright e2e specs — run those via `pnpm test:e2e`,
    // never Vitest (they use Playwright's test runner).
    include: [
      'src/**/*.{test,spec}.{js,jsx,ts,tsx}',
      'functions/**/*.{test,spec}.{js,ts}',
    ],
  },
});
