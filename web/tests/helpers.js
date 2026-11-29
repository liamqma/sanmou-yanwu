const database = require('../public/game-data/database.json');

// ── Game-state seeding ───────────────────────────────────────────────────────
// The app restores a versioned `gameProgress` localStorage envelope on mount.
// Seeding it lets acceptance tests jump straight into a specific round instead
// of clicking through the 4-hero/8-skill setup.
const GAME_PROGRESS_STORAGE_KEY = 'gameProgress';
const GAME_PROGRESS_STORAGE_VERSION = 1;

async function seedStoredProgress(page, progress) {
  const value = JSON.stringify({
    version: GAME_PROGRESS_STORAGE_VERSION,
    ...progress,
  });
  await page.context().clearCookies();
  // The session marker applies each seed once. That lets reload assertions
  // observe later app writes instead of resetting to the original fixture.
  await page.addInitScript(({ key, value: storedValue }) => {
    const markerKey = `${key}:playwright-seed`;
    if (sessionStorage.getItem(markerKey) !== storedValue) {
      localStorage.setItem(key, storedValue);
      sessionStorage.setItem(markerKey, storedValue);
    }
  }, { key: GAME_PROGRESS_STORAGE_KEY, value });
}

async function seedGame(page, gameState, currentRoundInputs) {
  await seedStoredProgress(page, { gameState, currentRoundInputs });
  await page.goto('/');
}

// Minimal valid game state for a given round. Skills list just needs to exist;
// its contents don't affect the assertions here.
function makeGameState({ roundNumber, heroes, skills }) {
  return {
    current_heroes: heroes,
    current_skills: skills,
    support_hero: null,
    support_skills: [],
    round_number: roundNumber,
    round_history: [],
  };
}

// ── Fixture cards (read straight from the database) ──────────────────────────
// New seasons are added at the top of the database; leaving them out keeps the
// fixtures the same when a season is added.
const FIXTURE_SEASON = 16;
const signatureSkills = new Set(Object.values(database.heroes).map((hero) => hero.skill));

const fixtureHeroes = Object.entries(database.heroes)
  .filter(([, hero]) => hero.season <= FIXTURE_SEASON)
  .map(([name]) => name);

/** Orange skills a skill round can offer. */
const fixtureSkills = Object.entries(database.skills)
  .filter(([name, skill]) =>
    skill.color === 'orange' && !skill.shadow && !signatureSkills.has(name) &&
    skill.season <= FIXTURE_SEASON)
  .map(([name]) => name);

const anySkills = (n) => Object.keys(database.skills).slice(0, n);

module.exports = {
  database,
  seedGame,
  makeGameState,
  fixtureHeroes,
  fixtureSkills,
  anySkills,
};
