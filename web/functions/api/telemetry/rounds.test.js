import {
  getItemsPerSet,
  getRoundType,
  ROUND_NUMBERS,
} from '../../../src/services/gameLogic';
import { database } from '../../../src/data';
import {
  MAX_EVENT_AGE_MS,
  MAX_FUTURE_SKEW_MS,
  onRequestPost,
} from './rounds';

const EVENT_ONE = Object.freeze({
  event_id: '3d594650-3436-4af3-aeef-3f7b2ecdbf70',
  session_id: 'be64bd87-50f8-48ff-bbe0-c6313723815e',
  client_ts: new Date().toISOString(),
  round_number: 1,
  round_type: 'hero',
  schema_version: 1,
  model_version: '2:corpus-hash',
  catalog_version: 'catalog-hash',
  pool_before: {
    heroes: ['刘备', '关羽', '张飞', '赵云'],
    skills: ['战法一', '战法二'],
    hero_support: '诸葛亮',
    skills_support: ['战法三', '战法四'],
  },
  offered_sets: [
    ['曹操', '夏侯惇', '夏侯渊'],
    ['孙权', '周瑜', '鲁肃'],
    ['袁绍', '颜良', '文丑'],
  ],
  paired_scores: [18.4, 13.1, 7.8],
  recommended_index: 0,
  chosen_index: 1,
  preference_model_version: null,
  preference_probabilities: null,
});

const cloneEvent = (overrides = {}) => ({
  ...EVENT_ONE,
  pool_before: { ...EVENT_ONE.pool_before },
  offered_sets: EVENT_ONE.offered_sets.map((set) => [...set]),
  paired_scores: [...EVENT_ONE.paired_scores],
  ...overrides,
});

const lastSeason = Math.max(
  ...Object.values(database.heroes).map(card => card.season),
  ...Object.values(database.skills).map(card => card.season)
);

class FakeD1 {
  constructor() {
    this.eventIds = new Set();
    this.preparedSql = null;
  }

  prepare(sql) {
    this.preparedSql = sql;
    return {
      bind: (...values) => ({ values }),
    };
  }

  async batch(statements) {
    return statements.map(({ values }) => {
      const eventId = values[0];
      const changes = this.eventIds.has(eventId) ? 0 : 1;
      this.eventIds.add(eventId);
      return { meta: { changes } };
    });
  }
}

const requestFor = (body) =>
  new Request('https://example.test/api/telemetry/rounds', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const offerOf = (itemsPerSet) =>
  [0, 1, 2].map((set) =>
    Array.from({ length: itemsPerSet }, (_, item) => `候选${set * itemsPerSet + item + 1}`)
  );

describe('POST /api/telemetry/rounds', () => {
  test('stores valid events and treats retries as duplicates', async () => {
    const database = new FakeD1();
    const context = {
      request: requestFor({ events: [cloneEvent()] }),
      env: { TELEMETRY_DB: database },
    };

    const first = await onRequestPost(context);
    expect(first.status).toBe(200);
    await expect(first.json()).resolves.toEqual({ ok: true, accepted: 1, duplicates: 0 });
    expect(database.preparedSql).toContain('ON CONFLICT DO NOTHING');
    expect(database.preparedSql).not.toContain('INSERT OR IGNORE');

    const retry = await onRequestPost({
      ...context,
      request: requestFor({ events: [cloneEvent()] }),
    });
    expect(retry.status).toBe(200);
    await expect(retry.json()).resolves.toEqual({ ok: true, accepted: 0, duplicates: 1 });
  });

  test('surfaces non-uniqueness storage constraints for retry', async () => {
    const database = new FakeD1();
    database.batch = vi
      .fn()
      .mockRejectedValue(
        new Error('CHECK constraint failed: round_number BETWEEN 1 AND 8')
      );

    const response = await onRequestPost({
      request: requestFor({
        events: [
          cloneEvent({
            round_number: 9,
            round_type: 'hero',
            offered_sets: [
              ['曹操', '夏侯惇'],
              ['孙权', '周瑜'],
              ['袁绍', '颜良'],
            ],
          }),
        ],
      }),
      env: { TELEMETRY_DB: database },
    });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      ok: false,
      error: 'telemetry storage unavailable',
    });
    expect(database.preparedSql).toContain('ON CONFLICT DO NOTHING');
  });

  test('rejects an invalid event without writing the batch', async () => {
    const database = new FakeD1();
    const response = await onRequestPost({
      request: requestFor({ events: [cloneEvent({ round_type: 'skill' })] }),
      env: { TELEMETRY_DB: database },
    });

    expect(response.status).toBe(400);
    expect(database.eventIds.size).toBe(0);
  });

  test('accepts the first and latest seasons alongside a queued pick without a season', async () => {
    const events = [
      cloneEvent(),
      ...[1, lastSeason].map(season => cloneEvent({
        event_id: crypto.randomUUID(),
        session_id: crypto.randomUUID(),
        pool_before: { ...EVENT_ONE.pool_before, season },
      })),
    ];
    const response = await onRequestPost({
      request: requestFor({ events }),
      env: { TELEMETRY_DB: new FakeD1() },
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, accepted: 3, duplicates: 0 });
  });

  test.each([0, -1, lastSeason + 1, 1.5, '3', null, true])(
    'rejects season %j before storing any pick',
    async (season) => {
      const database = new FakeD1();
      const invalid = cloneEvent({
        event_id: crypto.randomUUID(),
        session_id: crypto.randomUUID(),
        pool_before: { ...EVENT_ONE.pool_before, season },
      });
      const response = await onRequestPost({
        request: requestFor({ events: [cloneEvent(), invalid] }),
        env: { TELEMETRY_DB: database },
      });
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({ error: expect.stringContaining('season') });
      expect(database.eventIds.size).toBe(0);
    }
  );

  test('rejects an event that carries an unknown field without writing it', async () => {
    const database = new FakeD1();
    const response = await onRequestPost({
      request: requestFor({ events: [cloneEvent({ user_agent: 'Mozilla/5.0' })] }),
      env: { TELEMETRY_DB: database },
    });

    expect(response.status).toBe(400);
    expect(database.eventIds.size).toBe(0);
  });

  test.each(ROUND_NUMBERS.map((round) => [round, getRoundType(round), getItemsPerSet(round)]))(
    'stores round %i only as the %s round of three %i-card sets the site sends',
    async (roundNumber, roundType, itemsPerSet) => {
      const database = new FakeD1();
      const post = (overrides) =>
        onRequestPost({
          request: requestFor({
            events: [
              cloneEvent({
                round_number: roundNumber,
                round_type: roundType,
                offered_sets: offerOf(itemsPerSet),
                ...overrides,
              }),
            ],
          }),
          env: { TELEMETRY_DB: database },
        });

      for (const wrongShape of [
        { round_type: roundType === 'hero' ? 'skill' : 'hero' },
        { offered_sets: offerOf(itemsPerSet - 1) },
        { offered_sets: offerOf(itemsPerSet + 1) },
      ]) {
        const rejected = await post(wrongShape);
        expect(rejected.status).toBe(400);
        expect(database.eventIds.size).toBe(0);
      }

      const accepted = await post({});
      expect(accepted.status).toBe(200);
      await expect(accepted.json()).resolves.toEqual({ ok: true, accepted: 1, duplicates: 0 });
      expect(database.eventIds.size).toBe(1);
    }
  );

  test.each([
    ['expired', -MAX_EVENT_AGE_MS - 1],
    ['too far in the future', MAX_FUTURE_SKEW_MS + 60_000],
  ])('permanently rejects an %s event without writing it', async (_label, offsetMs) => {
    const database = new FakeD1();
    const response = await onRequestPost({
      request: requestFor({
        events: [
          cloneEvent({
            client_ts: new Date(Date.now() + offsetMs).toISOString(),
          }),
        ],
      }),
      env: { TELEMETRY_DB: database },
    });

    expect(response.status).toBe(422);
    expect(database.eventIds.size).toBe(0);
  });

  test('fails safely when the production D1 binding is absent', async () => {
    const response = await onRequestPost({
      request: requestFor({ events: [cloneEvent()] }),
      env: {},
    });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ ok: false });
  });

  test('rejects a streamed body once it crosses the byte limit', async () => {
    const response = await onRequestPost({
      request: requestFor('x'.repeat(64 * 1024 + 1)),
      env: { TELEMETRY_DB: new FakeD1() },
    });

    expect(response.status).toBe(413);
  });
});
