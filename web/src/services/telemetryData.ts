import { CATALOG_VERSION } from '../data';
import type { TelemetryData } from '../types/telemetryData';

const ENDPOINT = '/game-data/telemetry_data.json';
const STATIC_FETCH_TIMEOUT_MS = 5_000;

const SCHEMA_VERSION = 6;
const MIN_RATE_SUPPORT = 10;
const MAX_MODEL_VERSIONS = 32;
const MODEL_VERSION_OTHER_BUCKET = 'other';

const ROUND_TYPES = [
  'hero',
  'skill',
  'skill',
  'hero',
  'skill',
  'skill',
  'hero',
  'skill',
  'hero',
  'skill',
] as const;
const SCORE_MARGIN_KEYS = ['tie', '0_to_1', '1_to_3', 'over_3'] as const;
const SCORE_MARGIN_LABELS = [
  '并列',
  '0–1 分',
  '1–3 分',
  '超过 3 分',
] as const;
const MODEL_VERSION_RE =
  /^[1-9]\d*:[0-9a-f]{16}(?::[0-9a-f]{12})?$/;

const TOP_LEVEL_KEYS = [
  'schema',
  'catalog_version',
  'summary',
  'rounds',
  'analytics',
] as const;
const SCHEMA_KEYS = ['version', 'source_event_schema_version'] as const;
const SUMMARY_KEYS = [
  'event_count',
  'invalid_event_count',
  'estimated_session_count',
  'recommendation_accepted_count',
  'model_versions',
] as const;
const ROUND_KEYS = [
  'round_number',
  'round_type',
  'event_count',
  'recommendation_accepted_count',
  'chosen_position_counts',
  'recommended_position_counts',
  'rate_suppressed',
] as const;
const VERSION_COUNT_KEYS = ['version', 'event_count'] as const;
const ANALYTICS_KEYS = [
  'minimum_rate_support',
  'items',
  'score_margins',
] as const;
const ITEM_FAMILY_KEYS = ['heroes', 'skills'] as const;
const ITEM_KEYS = [
  'name',
  'offer_count',
  'opportunity_count',
  'picked_count',
  'rate_suppressed',
] as const;
const SCORE_MARGIN_KEYS_REQUIRED = [
  'key',
  'label',
  'event_count',
  'recommendation_accepted_count',
  'rate_suppressed',
] as const;

let cached: Promise<TelemetryData> | null = null;
let cachedController: AbortController | null = null;
let cacheGeneration = 0;

const isCount = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isShortString = (
  value: unknown,
  maximum = 128
): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= maximum;
const hasExactKeys = (
  value: unknown,
  expected: readonly string[]
): value is Record<string, unknown> =>
  isRecord(value) &&
  Object.keys(value).length === expected.length &&
  expected.every((key) => Object.hasOwn(value, key));

const validPositionCounts = (value: unknown, expectedTotal: number): boolean =>
  Array.isArray(value) &&
  value.length === 3 &&
  value.every(isCount) &&
  value.reduce((sum, count) => sum + count, 0) === expectedTotal;

const validModelVersions = (
  value: unknown,
  expectedTotal: number
): boolean => {
  if (!Array.isArray(value) || value.length > MAX_MODEL_VERSIONS) return false;
  let total = 0;
  let previousVersion: string | null = null;
  for (const entry of value) {
    if (
      !hasExactKeys(entry, VERSION_COUNT_KEYS) ||
      !isShortString(entry.version) ||
      !isCount(entry.event_count) ||
      entry.event_count === 0 ||
      (entry.version !== MODEL_VERSION_OTHER_BUCKET &&
        !MODEL_VERSION_RE.test(entry.version)) ||
      (previousVersion !== null && previousVersion >= entry.version)
    ) {
      return false;
    }
    previousVersion = entry.version;
    total += entry.event_count;
  }
  return total === expectedTotal;
};

const validateRounds = (
  rounds: unknown
): { totalEvents: number; totalAccepted: number } => {
  if (!Array.isArray(rounds) || rounds.length !== ROUND_TYPES.length) {
    throw new Error('Telemetry artifact contract is invalid');
  }

  let totalEvents = 0;
  let totalAccepted = 0;
  rounds.forEach((round, index) => {
    if (
      !hasExactKeys(round, ROUND_KEYS) ||
      round.round_number !== index + 1 ||
      round.round_type !== ROUND_TYPES[index] ||
      !isCount(round.event_count) ||
      !isCount(round.recommendation_accepted_count) ||
      round.recommendation_accepted_count > round.event_count ||
      !validPositionCounts(round.chosen_position_counts, round.event_count) ||
      !validPositionCounts(round.recommended_position_counts, round.event_count) ||
      round.rate_suppressed !== (round.event_count < MIN_RATE_SUPPORT)
    ) {
      throw new Error(`Telemetry round ${index + 1} is invalid`);
    }
    totalEvents += round.event_count;
    totalAccepted += round.recommendation_accepted_count;
  });
  return { totalEvents, totalAccepted };
};

const validateSummary = (
  summary: unknown,
  totalEvents: number,
  totalAccepted: number
): void => {
  if (
    !hasExactKeys(summary, SUMMARY_KEYS) ||
    !isCount(summary.event_count) ||
    !isCount(summary.invalid_event_count) ||
    !isCount(summary.estimated_session_count) ||
    summary.estimated_session_count > totalEvents
  ) {
    throw new Error('Telemetry artifact contract is invalid');
  }
  if (summary.event_count !== totalEvents) {
    throw new Error('Telemetry event totals are inconsistent');
  }
  if (
    !isCount(summary.recommendation_accepted_count) ||
    summary.recommendation_accepted_count !== totalAccepted
  ) {
    throw new Error('Telemetry summary totals are inconsistent');
  }
  if (!validModelVersions(summary.model_versions, totalEvents)) {
    throw new Error('Telemetry artifact version totals are inconsistent');
  }
};

const validateItemRows = (
  value: unknown,
  expectedOpportunityCount: number
): { offerCount: number; pickedCount: number } | null => {
  if (!Array.isArray(value)) return null;
  let previousName: string | null = null;
  let offerCount = 0;
  let pickedCount = 0;
  for (const row of value) {
    if (
      !hasExactKeys(row, ITEM_KEYS) ||
      !isShortString(row.name, 64) ||
      (previousName !== null && previousName >= row.name) ||
      !isCount(row.offer_count) ||
      row.offer_count === 0 ||
      !isCount(row.opportunity_count) ||
      row.opportunity_count !== expectedOpportunityCount ||
      row.offer_count > row.opportunity_count ||
      !isCount(row.picked_count) ||
      row.picked_count > row.offer_count ||
      row.rate_suppressed !== (row.offer_count < MIN_RATE_SUPPORT)
    ) {
      return null;
    }
    previousName = row.name;
    offerCount += row.offer_count;
    pickedCount += row.picked_count;
  }
  return { offerCount, pickedCount };
};

const validateAnalytics = (
  value: unknown,
  rounds: unknown,
  totalEvents: number,
  totalAccepted: number
): void => {
  if (
    !hasExactKeys(value, ANALYTICS_KEYS) ||
    value.minimum_rate_support !== MIN_RATE_SUPPORT ||
    !hasExactKeys(value.items, ITEM_FAMILY_KEYS) ||
    !Array.isArray(rounds)
  ) {
    throw new Error('Telemetry analytics are invalid');
  }
  const heroEvents = rounds.reduce(
    (total, round) =>
      total +
      (isRecord(round) && round.round_type === 'hero' && isCount(round.event_count)
        ? round.event_count
        : 0),
    0
  );
  const skillEvents = totalEvents - heroEvents;
  const heroTotals = validateItemRows(value.items.heroes, heroEvents);
  const skillTotals = validateItemRows(value.items.skills, skillEvents);
  if (
    !heroTotals ||
    !skillTotals ||
    !Array.isArray(value.score_margins) ||
    value.score_margins.length !== SCORE_MARGIN_KEYS.length
  ) {
    throw new Error('Telemetry analytics are invalid');
  }
  const expectedItemTotals = rounds.reduce(
    (totals, round) => {
      if (
        !isRecord(round) ||
        !isCount(round.round_number) ||
        !isCount(round.event_count) ||
        (round.round_type !== 'hero' && round.round_type !== 'skill')
      ) {
        return totals;
      }
      const family =
        round.round_type === 'hero' ? totals.heroes : totals.skills;
      const itemsPerOption =
        round.round_number === 7 || round.round_number === 9 ? 2 : 3;
      family.offerCount += round.event_count * itemsPerOption * 3;
      family.pickedCount += round.event_count * itemsPerOption;
      return totals;
    },
    {
      heroes: { offerCount: 0, pickedCount: 0 },
      skills: { offerCount: 0, pickedCount: 0 },
    }
  );
  if (
    heroTotals.offerCount !== expectedItemTotals.heroes.offerCount ||
    heroTotals.pickedCount !== expectedItemTotals.heroes.pickedCount ||
    skillTotals.offerCount !== expectedItemTotals.skills.offerCount ||
    skillTotals.pickedCount !== expectedItemTotals.skills.pickedCount
  ) {
    throw new Error('Telemetry item totals are inconsistent');
  }

  let marginEvents = 0;
  let marginAccepted = 0;
  value.score_margins.forEach((row, index) => {
    if (
      !hasExactKeys(row, SCORE_MARGIN_KEYS_REQUIRED) ||
      row.key !== SCORE_MARGIN_KEYS[index] ||
      row.label !== SCORE_MARGIN_LABELS[index] ||
      !isCount(row.event_count) ||
      !isCount(row.recommendation_accepted_count) ||
      row.recommendation_accepted_count > row.event_count ||
      row.rate_suppressed !== (row.event_count < MIN_RATE_SUPPORT)
    ) {
      throw new Error('Telemetry score-margin analytics are invalid');
    }
    marginEvents += row.event_count;
    marginAccepted += row.recommendation_accepted_count;
  });
  if (marginEvents !== totalEvents || marginAccepted !== totalAccepted) {
    throw new Error('Telemetry score-margin totals are inconsistent');
  }
};

export const parseTelemetryData = (value: unknown): TelemetryData => {
  if (!isRecord(value)) {
    throw new Error('Telemetry artifact must be an object');
  }
  if (
    !hasExactKeys(value, TOP_LEVEL_KEYS) ||
    !hasExactKeys(value.schema, SCHEMA_KEYS) ||
    value.schema.version !== SCHEMA_VERSION ||
    value.schema.source_event_schema_version !== 1 ||
    value.catalog_version !== CATALOG_VERSION ||
    !isRecord(value.summary)
  ) {
    throw new Error('Telemetry artifact contract is invalid');
  }

  const { totalEvents, totalAccepted } = validateRounds(value.rounds);
  if (
    isCount(value.summary.event_count) &&
    value.summary.event_count !== totalEvents
  ) {
    throw new Error('Telemetry event totals are inconsistent');
  }
  validateSummary(value.summary, totalEvents, totalAccepted);
  validateAnalytics(
    value.analytics,
    value.rounds,
    totalEvents,
    totalAccepted
  );
  return value as unknown as TelemetryData;
};

const fetchTelemetryData = async (
  fetcher: typeof fetch,
  signal?: AbortSignal
): Promise<TelemetryData> => {
  const response = await fetcher(ENDPOINT, {
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) {
    throw new Error(`Telemetry artifact request failed (${response.status})`);
  }
  return parseTelemetryData(await response.json());
};

const fetchDefaultTelemetryData = async (
  fetcher: typeof fetch,
  controller: AbortController
): Promise<TelemetryData> => {
  let timeout: ReturnType<typeof setTimeout> | null = null;
  const timedOut = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => {
      controller.abort();
      reject(new Error('Telemetry artifact request timed out'));
    }, STATIC_FETCH_TIMEOUT_MS);
  });
  try {
    return await Promise.race([
      fetchTelemetryData(fetcher, controller.signal),
      timedOut,
    ]);
  } finally {
    if (timeout !== null) clearTimeout(timeout);
  }
};

export const loadTelemetryData = (
  fetcher?: typeof fetch
): Promise<TelemetryData> => {
  if (fetcher) return fetchTelemetryData(fetcher);
  if (!cached) {
    const generation = cacheGeneration;
    const controller = new AbortController();
    let attempt: Promise<TelemetryData>;
    attempt = fetchDefaultTelemetryData(fetch, controller)
      .then((artifact) => {
        if (cacheGeneration === generation && cached === attempt) {
          cachedController = null;
        }
        return artifact;
      })
      .catch((error: unknown) => {
        if (cacheGeneration === generation && cached === attempt) {
          cached = null;
          cachedController = null;
        }
        throw error;
      });
    cachedController = controller;
    cached = attempt;
  }
  return cached;
};

export const clearTelemetryDataCacheForTests = (): void => {
  cacheGeneration += 1;
  const controller = cachedController;
  cached = null;
  cachedController = null;
  controller?.abort();
};
