import { createHash, randomUUID } from 'node:crypto';
import { preferenceData } from './draftData.mjs';
import { getItemsPerSet, getRoundType, TOTAL_ROUNDS } from '../src/services/gameLogic';
import { predictPlayerPreference } from '../src/services/preferenceModel';

const sessionId = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);

function tag(version, preference) {
  return createHash('sha256').update(JSON.stringify([version, preference])).digest('hex').slice(0, 12);
}

export function receipt(result, session) {
  const values = Buffer.alloc(24);
  result.scores.forEach((score, index) => values.writeDoubleLE(score, index * 8));
  return {
    session: sessionId(session) ? session : randomUUID(),
    scores: values.toString('base64url'),
    tag: tag(result.version, result.preference.percentages && preferenceData.preference_model?.version),
  };
}

export function unpackReceipt(value, round, version) {
  const [session, scores, id, at, season, choice, hero, skills, ...groups] = value.split('/');
  const preference = preferenceData.preference_model?.version;
  const tracked = id === tag(version, preference);
  if (!tracked && id !== tag(version, null)) return { session };
  return {
    session, scores, model: version, preference: tracked ? preference : null,
    at: Number(at), season: Number(season), choice: Number(choice), round: round - 1,
    support: { hero, skills: skills ? skills.split(' ') : [] },
    options: groups.map(group => group.split(' ')),
  };
}

function confirmedEvent(payload, lineup) {
  const { previous, heroes, skills, round } = payload;
  if (!previous || !Number.isInteger(round) || previous.round !== round - 1 ||
      previous.round < 1 || previous.round > TOTAL_ROUNDS || lineup !== (round === TOTAL_ROUNDS + 1)) return;
  const { session, season, at, options, choice, model, scores, support } = previous;
  if (!sessionId(session) || !Number.isInteger(season) || season < 1 || season > YANWU_MAX_SEASON ||
      !Number.isInteger(choice) || choice < 0 || choice > 2 || !Number.isSafeInteger(at) ||
      typeof model !== 'string' || !/^[1-9]\d*:[0-9a-f]{16}$/.test(model) ||
      typeof scores !== 'string' || !/^[\w-]{32}$/.test(scores)) return;
  const type = getRoundType(previous.round);
  const size = getItemsPerSet(previous.round);
  const valid = name => typeof name === 'string' && (type === 'hero'
    ? Object.hasOwn(YANWU_HEROES, name) : YANWU_TACTICS.includes(name));
  if (!Array.isArray(options) || options.length !== 3 ||
      !options.every(group => Array.isArray(group) && group.length === size && group.every(valid))) return;
  const owned = type === 'hero' ? heroes : skills;
  if (!options[choice].every((name, index) => name === owned[owned.length - size + index])) return;
  const before = {
    season,
    heroes: type === 'hero' ? heroes.slice(0, -size) : heroes,
    skills: type === 'skill' ? skills.slice(0, -size) : skills,
  };
  const { hero, skills: extra } = support;
  if (typeof hero !== 'string' || (hero && !Object.hasOwn(YANWU_HEROES, hero)) ||
      !Array.isArray(extra) || extra.length > 2 ||
      extra.some(name => !YANWU_SKILLS.includes(name) || YANWU_SIGNATURES.includes(name))) return;
  if (hero) before.hero_support = hero;
  if (extra.length) before.skills_support = extra;
  const offered = options.flat();
  const allHeroes = before.heroes.concat(hero ? [hero] : [], type === 'hero' ? offered : []);
  const allSkills = before.skills.concat(extra, type === 'skill' ? offered : []);
  if (new Set(allHeroes).size !== allHeroes.length || new Set(allSkills).size !== allSkills.length) return;
  const bytes = Buffer.from(scores, 'base64url');
  const paired = [0, 8, 16].map(i => bytes.readDoubleLE(i));
  if (!paired.every(score => Number.isFinite(score) && Math.abs(score) <= 1e6)) return;
  const preference = previous.preference && previous.preference === preferenceData.preference_model?.version
    ? predictPlayerPreference(preferenceData, {
      roundType: type, offeredSets: options,
      poolBefore: { heroes: before.heroes, skills: before.skills, heroSupport: hero, skillsSupport: extra },
    }) : null;
  return {
    event_id: randomUUID(), session_id: session, client_ts: new Date(at).toISOString(),
    round_number: previous.round, round_type: type, schema_version: 1,
    model_version: model, catalog_version: YANWU_CATALOG,
    pool_before: before, offered_sets: options, paired_scores: paired,
    recommended_index: paired.indexOf(Math.max(...paired)), chosen_index: choice,
    preference_model_version: preference?.version ?? null,
    preference_probabilities: preference?.probabilities ?? null,
  };
}

export async function recordChoice(payload, lineup) {
  const localPort = process.env.YANWU_TELEMETRY_PORT;
  const origin = YANWU_COLLECT ? YANWU_ORIGIN : !YANWU_ORIGIN && /^\d{1,5}$/.test(localPort)
    ? 'http://127.0.0.1:' + localPort : '';
  if (!origin) return;
  try {
    const event = confirmedEvent(payload, lineup);
    if (!event) return;
    await fetch(new URL('/api/telemetry/rounds', origin), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ events: [event] }), redirect: 'error', signal: AbortSignal.timeout(2000),
    });
  } catch {
  }
}
