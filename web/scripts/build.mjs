import {
  mkdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { build, minifySync } from 'vite';
import { candidateSkills, heroSkills } from './candidateSkills.mjs';
import { preferenceSnapshot } from './preferenceSnapshot.mjs';
import { catalogVersion } from '../src/catalogVersion.js';
import { latestSeason } from '../src/season.js';
import { searchDictionary, seasonCards, seasonLetters } from './workbuddyCards.mjs';
import { unpackDraft } from './workbuddyDraft.mjs';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const clientOutDir = resolve(webRoot, 'build');
const serverOutDir = resolve(webRoot, '.ssr-build');
const serverEntry = resolve(webRoot, 'src/entry-server.tsx');
const serverBundle = resolve(serverOutDir, 'entry-server.mjs');
const viteConfig = resolve(webRoot, 'vite.config.js');

const outputPathFor = (route) => {
  if (route.path === '/') return resolve(clientOutDir, 'index.html');
  if (route.path === '/404') return resolve(clientOutDir, '404.html');
  return resolve(clientOutDir, `${route.path.slice(1)}.html`);
};

try {
  await build({
    root: webRoot,
    configFile: viteConfig,
  });

  const game = resolve(clientOutDir, 'game-data');
  const mcp = resolve(clientOutDir, 'mcp');
  const database = JSON.parse(await readFile(resolve(game, 'database.json'), 'utf8'));
  const snapshot = await preferenceSnapshot(game);
  const tactics = candidateSkills(database);
  const signatures = heroSkills(database);
  const origin = process.env.CF_PAGES_BRANCH === 'master' ? 'https://sanmouyanwu.com' : process.env.CF_PAGES_URL;
  const otherSkills = Object.keys(database.skills).filter(name => !tactics.has(name) && !signatures.has(name));
  const maxSeason = latestSeason(database);
  const heroes = Object.keys(database.heroes);
  const assets = JSON.parse(await readFile(resolve(clientOutDir, 'game-assets/manifest.json'), 'utf8'));
  const thumbnails = {};
  for (const [names, cards] of [[heroes, assets.heroes], [tactics, assets.tactics]]) {
    for (const name of names) {
      if (!cards[name]) continue;
      const image = await sharp(resolve(clientOutDir, '.' + cards[name].path))
        .resize(40, 62).webp({ quality: 20 }).toBuffer();
      thumbnails[name] = image.toString('base64');
    }
  }
  const comparison = await readFile(resolve(webRoot, 'scripts/workbuddyComparison.css'), 'utf8');
  const panel = (await readFile(resolve(webRoot, 'scripts/workbuddy.html'), 'utf8'))
    .replace('__SEASONS__', seasonLetters.slice(0, maxSeason))
    .replace('__HERO__', seasonCards(heroes, database.heroes))
    .replace('__SKILL__', seasonCards([...tactics], database.skills))
    .replace('__OTHER__', seasonCards(otherSkills, database.skills));
  const widget = (setup, opening) => {
    const special = opening ? [...signatures] : [];
    return panel
      .replace('__COMPARISON__', opening ? '' : comparison)
      .replace('__OPENING__', String(opening))
      .replace('__SIGNATURE__', seasonCards(special, database.skills))
      .replace('__PINYIN__', searchDictionary([...heroes, ...tactics, ...otherSkills, ...special]))
      .replace('__SETUP__', () => setup)
      .replace(/<script>([\s\S]*?)<\/script>/, (_, js) => {
        const { code, errors } = minifySync('workbuddy.js', js);
        if (errors.length) throw new Error(errors[0].message);
        return '<script>\n' + code + '\n</script>';
      });
  };
  const continuation = await readFile(resolve(webRoot, 'scripts/workbuddyContinuation.txt'), 'utf8');
  await build({
    root: webRoot,
    configFile: false,
    publicDir: false,
    define: {
      YANWU_ORIGIN: JSON.stringify(origin || ''),
      YANWU_DATABASE: JSON.stringify(database),
      YANWU_COMMON_TEAMS: await readFile(resolve(game, 'common_teams.json'), 'utf8'),
      YANWU_PREFERENCE: JSON.stringify(snapshot),
      YANWU_PANEL: JSON.stringify(widget(continuation, false)),
      YANWU_THUMBNAILS: JSON.stringify(thumbnails),
      YANWU_MAX_SEASON: String(maxSeason),
      YANWU_CATALOG: JSON.stringify(catalogVersion(database)),
      YANWU_COLLECT: JSON.stringify(process.env.CF_PAGES_BRANCH === 'master'),
      YANWU_HEROES: JSON.stringify(Object.fromEntries(Object.entries(database.heroes).map(([name, hero]) => [name, hero.skill]))),
      YANWU_SKILLS: JSON.stringify(Object.keys(database.skills)),
      YANWU_TACTICS: JSON.stringify([...tactics]),
      YANWU_SIGNATURES: JSON.stringify([...signatures]),
      YANWU_MODEL: await readFile(resolve(game, 'lineup_model.json'), 'utf8'),
      YANWU_WEIGHTS: JSON.stringify(await readFile(resolve(game, 'lineup_model.bin'), 'base64')),
    },
    build: {
      ssr: resolve(webRoot, 'scripts/score.mjs'),
      outDir: mcp,
      emptyOutDir: false,
      rollupOptions: { output: { entryFileNames: 'score.mjs' } },
    },
  });
  const digest = createHash('sha256').update(await readFile(resolve(mcp, 'score.mjs'))).digest('hex');
  const prompt = (await readFile(resolve(webRoot, 'scripts/workbuddy.txt'), 'utf8'))
    .replaceAll('__ORIGIN__', origin || 'https://sanmouyanwu.com')
    .replace('__SHA256__', digest);
  const opening = await readFile(resolve(webRoot, 'scripts/workbuddyOpening.txt'), 'utf8');
  await writeFile(resolve(mcp, 'workbuddy.txt'), prompt.trimEnd() + '\n' + widget(unpackDraft + '\n' + opening, true));
  await writeFile(resolve(mcp, 'preference.json'), JSON.stringify(snapshot));

  await build({
    root: webRoot,
    configFile: viteConfig,
    build: {
      ssr: serverEntry,
      outDir: serverOutDir,
      emptyOutDir: true,
      copyPublicDir: false,
      rollupOptions: {
        output: {
          entryFileNames: 'entry-server.mjs',
          chunkFileNames: 'chunks/[name]-[hash].mjs',
        },
      },
    },
  });

  const server = await import(pathToFileURL(serverBundle).href);
  const template = await readFile(
    resolve(clientOutDir, 'index.html'),
    'utf8'
  );

  for (const route of server.routesToPrerender) {
    const prerendered = await server.renderRoute(route);
    const outputPath = outputPathFor(route);
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(
      outputPath,
      server.renderSeoHtml(
        template,
        prerendered.route,
        prerendered.appHtml,
        prerendered.emotionCss
      )
    );
  }

  await writeFile(
    resolve(clientOutDir, 'sitemap.xml'),
    server.sitemapXml()
  );
} finally {
  await rm(serverOutDir, { recursive: true, force: true });
}
