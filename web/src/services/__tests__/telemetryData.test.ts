import telemetryRaw from '../../../public/game-data/telemetry_data.json';
import {
  clearTelemetryDataCacheForTests,
  loadTelemetryData,
  parseTelemetryData,
} from '../telemetryData';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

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
const MARGIN_LABELS = ['并列', '0–1 分', '1–3 分', '超过 3 分'];

const emptyArtifact = (): Record<string, any> => ({
  catalog_version: telemetryRaw.catalog_version,
  schema: { version: 6, source_event_schema_version: 1 },
  summary: {
    event_count: 0,
    invalid_event_count: 0,
    estimated_session_count: 0,
    recommendation_accepted_count: 0,
    model_versions: [],
  },
  rounds: ROUND_TYPES.map((roundType, index) => ({
    round_number: index + 1,
    round_type: roundType,
    event_count: 0,
    recommendation_accepted_count: 0,
    chosen_position_counts: [0, 0, 0],
    recommended_position_counts: [0, 0, 0],
    rate_suppressed: true,
  })),
  analytics: {
    minimum_rate_support: 10,
    items: { heroes: [], skills: [] },
    score_margins: ['tie', '0_to_1', '1_to_3', 'over_3'].map((key, index) => ({
      key,
      label: MARGIN_LABELS[index],
      event_count: 0,
      recommendation_accepted_count: 0,
      rate_suppressed: true,
    })),
  },
});

// Thirty events per round: 120 hero events (rounds 7 and 9 offer two heroes
// per set) and 180 skill events.
const populatedArtifact = (): Record<string, any> => {
  const artifact = emptyArtifact();
  artifact.summary = {
    event_count: 300,
    invalid_event_count: 0,
    estimated_session_count: 40,
    recommendation_accepted_count: 200,
    model_versions: [{ version: '2:0000000000000000', event_count: 300 }],
  };
  artifact.rounds.forEach((round: Record<string, any>) => {
    round.event_count = 30;
    round.recommendation_accepted_count = 20;
    round.chosen_position_counts = [10, 10, 10];
    round.recommended_position_counts = [12, 10, 8];
    round.rate_suppressed = false;
  });
  artifact.analytics.items = {
    heroes: Array.from({ length: 10 }, (_, index) => ({
      name: `武将${index}`,
      offer_count: 90,
      opportunity_count: 120,
      picked_count: 30,
      rate_suppressed: false,
    })),
    skills: Array.from({ length: 9 }, (_, index) => ({
      name: `战法${index}`,
      offer_count: 180,
      opportunity_count: 180,
      picked_count: 60,
      rate_suppressed: false,
    })),
  };
  artifact.analytics.score_margins[0].event_count = 300;
  artifact.analytics.score_margins[0].recommendation_accepted_count = 200;
  artifact.analytics.score_margins[0].rate_suppressed = false;
  return artifact;
};

const responseFor = (body: unknown): Response =>
  ({
    ok: true,
    status: 200,
    json: vi.fn().mockResolvedValue(body),
  }) as unknown as Response;

afterEach(() => {
  clearTelemetryDataCacheForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('static telemetry artifact boundary', () => {
  test('accepts the generated artifact', () => {
    const telemetry = parseTelemetryData(telemetryRaw);

    expect(telemetry.schema.version).toBe(6);
    expect(telemetry.summary.event_count).toBe(
      telemetry.rounds.reduce((sum, round) => sum + round.event_count, 0)
    );
    expect(telemetry.rounds).toHaveLength(10);
    expect(telemetry.summary.estimated_session_count).toBeTypeOf('number');
    expect(telemetry.analytics.minimum_rate_support).toBe(10);
    expect(JSON.stringify(telemetryRaw)).not.toContain('preference');
  });

  test('accepts empty and populated artifacts', () => {
    expect(parseTelemetryData(emptyArtifact()).summary.event_count).toBe(0);

    const parsed = parseTelemetryData(populatedArtifact());
    expect(parsed.summary.estimated_session_count).toBe(40);
    expect(parsed.analytics.items.heroes).toHaveLength(10);
    expect(parsed.analytics.items.skills).toHaveLength(9);
  });

  test('requires ten ordered rounds', () => {
    const short = emptyArtifact();
    short.rounds.pop();
    expect(() => parseTelemetryData(short)).toThrow('contract');

    const long = emptyArtifact();
    long.rounds.push(clone(long.rounds[0]));
    expect(() => parseTelemetryData(long)).toThrow('contract');

    const reordered = emptyArtifact();
    reordered.rounds.reverse();
    expect(() => parseTelemetryData(reordered)).toThrow('round 1');
  });

  test('rejects retired schema versions and preference-model fields', () => {
    for (const version of [2, 3, 4, 5, 7]) {
      const retired = populatedArtifact();
      retired.schema.version = version;
      expect(() => parseTelemetryData(retired)).toThrow('contract');
    }

    const withModel = populatedArtifact();
    withModel.preference_model = null;
    expect(() => parseTelemetryData(withModel)).toThrow('contract');

    const withSummaryField = populatedArtifact();
    withSummaryField.summary.preference_event_count = 0;
    expect(() => parseTelemetryData(withSummaryField)).toThrow('contract');

    const withRoundField = populatedArtifact();
    withRoundField.rounds[0].preference_top_disagreement_count = null;
    expect(() => parseTelemetryData(withRoundField)).toThrow('round 1');

    const withoutAnalytics = populatedArtifact();
    delete withoutAnalytics.analytics;
    expect(() => parseTelemetryData(withoutAnalytics)).toThrow('contract');

    const otherCatalog = populatedArtifact();
    otherCatalog.catalog_version = 'other-catalog';
    expect(() => parseTelemetryData(otherCatalog)).toThrow('contract');
  });

  test('rejects inconsistent public aggregate totals', () => {
    const artifact = emptyArtifact();
    artifact.summary.event_count = 999;
    expect(() => parseTelemetryData(artifact)).toThrow('totals');
  });

  test('accepts historical, relationship-aware, and scoring-aware model versions', () => {
    expect(
      parseTelemetryData(populatedArtifact()).summary.model_versions
    ).toEqual([{ version: '2:0000000000000000', event_count: 300 }]);

    for (const version of [
      '6:0000000000000001:abcdefabcdef',
      '7:0000000000000001:123456789abc',
    ]) {
      const artifact = populatedArtifact();
      artifact.summary.model_versions = [{ version, event_count: 300 }];
      expect(parseTelemetryData(artifact).summary.model_versions).toEqual(
        artifact.summary.model_versions
      );
    }
  });

  test('accepts the aggregate model-version bucket and rejects other labels', () => {
    const bucketed = populatedArtifact();
    bucketed.summary.model_versions = [
      { version: '2:0000000000000000', event_count: 260 },
      { version: 'other', event_count: 40 },
    ];
    expect(parseTelemetryData(bucketed).summary.model_versions).toEqual(
      bucketed.summary.model_versions
    );

    const mutations = [
      (artifact: Record<string, any>) => {
        artifact.summary.model_versions[1].version = 'redacted';
      },
      (artifact: Record<string, any>) => {
        artifact.summary.model_versions[1].version =
          'preference-v2:0000000000000002';
      },
      (artifact: Record<string, any>) => {
        artifact.summary.model_versions[1].event_count = 39;
      },
      (artifact: Record<string, any>) => {
        artifact.summary.model_versions.reverse();
      },
      (artifact: Record<string, any>) => {
        artifact.summary.model_versions = Array.from(
          { length: 33 },
          (_, index) => ({
            version: `${index + 10}:0000000000000000`,
            event_count: index === 0 ? 268 : 1,
          })
        );
      },
    ];
    for (const mutate of mutations) {
      const artifact = clone(bucketed);
      mutate(artifact);
      expect(() => parseTelemetryData(artifact)).toThrow('version totals');
    }
  });

  test('cross-checks round types, summary totals, and suppression', () => {
    const mutations = [
      (artifact: Record<string, any>) => {
        artifact.rounds[0].round_type = 'skill';
      },
      (artifact: Record<string, any>) => {
        artifact.rounds[0].chosen_position_counts = [10, 10, 9];
      },
      (artifact: Record<string, any>) => {
        artifact.summary.recommendation_accepted_count = 199;
      },
      (artifact: Record<string, any>) => {
        artifact.summary.estimated_session_count = 301;
      },
      (artifact: Record<string, any>) => {
        artifact.rounds[0].rate_suppressed = true;
      },
    ];

    for (const mutate of mutations) {
      const artifact = populatedArtifact();
      mutate(artifact);
      expect(() => parseTelemetryData(artifact)).toThrow();
    }
  });

  test('cross-checks item opportunities, suppression, totals, and margins', () => {
    const lowSupport = populatedArtifact();
    lowSupport.analytics.items.heroes[0].offer_count = 9;
    lowSupport.analytics.items.heroes[0].picked_count = 9;
    lowSupport.analytics.items.heroes[0].rate_suppressed = true;
    lowSupport.analytics.items.heroes.push({
      name: '武将9补',
      offer_count: 81,
      opportunity_count: 120,
      picked_count: 21,
      rate_suppressed: false,
    });
    expect(parseTelemetryData(lowSupport).analytics.items.heroes).toHaveLength(
      11
    );

    const wrongOpportunity = clone(lowSupport);
    wrongOpportunity.analytics.items.heroes[0].opportunity_count = 119;
    expect(() => parseTelemetryData(wrongOpportunity)).toThrow('analytics');

    const impossibleOfferCount = populatedArtifact();
    impossibleOfferCount.analytics.items.heroes[0].offer_count = 121;
    expect(() => parseTelemetryData(impossibleOfferCount)).toThrow('analytics');

    const wrongItemSuppression = clone(lowSupport);
    wrongItemSuppression.analytics.items.heroes[0].rate_suppressed = false;
    expect(() => parseTelemetryData(wrongItemSuppression)).toThrow('analytics');

    const unsortedItems = populatedArtifact();
    unsortedItems.analytics.items.skills.reverse();
    expect(() => parseTelemetryData(unsortedItems)).toThrow('analytics');

    const truncatedItems = populatedArtifact();
    truncatedItems.analytics.items.heroes.pop();
    expect(() => parseTelemetryData(truncatedItems)).toThrow('item totals');

    const wrongPickTotal = populatedArtifact();
    wrongPickTotal.analytics.items.skills[0].picked_count = 59;
    expect(() => parseTelemetryData(wrongPickTotal)).toThrow('item totals');

    const wrongMarginTotal = populatedArtifact();
    wrongMarginTotal.analytics.score_margins[0].event_count = 299;
    expect(() => parseTelemetryData(wrongMarginTotal)).toThrow('totals');

    const wrongMarginSuppression = populatedArtifact();
    wrongMarginSuppression.analytics.score_margins[1].rate_suppressed = false;
    expect(() => parseTelemetryData(wrongMarginSuppression)).toThrow(
      'score-margin'
    );

    const wrongMarginLabel = populatedArtifact();
    wrongMarginLabel.analytics.score_margins[1].label = '任意标签';
    expect(() => parseTelemetryData(wrongMarginLabel)).toThrow('score-margin');
  });
});

describe('static telemetry cache recovery', () => {
  test('times out, aborts, clears the failed cache, and retries successfully', async () => {
    vi.useFakeTimers();
    let firstSignal: AbortSignal | null | undefined;
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(
        (
          _input: Parameters<typeof fetch>[0],
          init?: Parameters<typeof fetch>[1]
        ) => {
          firstSignal = init?.signal;
          return new Promise<Response>(() => undefined);
        }
      )
      .mockResolvedValueOnce(responseFor(emptyArtifact()));
    vi.stubGlobal('fetch', fetchMock);

    const firstLoad = loadTelemetryData();
    const rejection = expect(firstLoad).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(5_000);
    await rejection;

    expect(firstSignal?.aborted).toBe(true);
    const recovered = await loadTelemetryData();
    expect(recovered.schema.version).toBe(6);
    expect(await loadTelemetryData()).toBe(recovered);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test('clearing an in-flight request prevents its late result from replacing a new cache', async () => {
    vi.useFakeTimers();
    let settleFirst!: (response: Response) => void;
    let firstSignal: AbortSignal | null | undefined;
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(
        (
          _input: Parameters<typeof fetch>[0],
          init?: Parameters<typeof fetch>[1]
        ) => {
          firstSignal = init?.signal;
          return new Promise<Response>((resolve) => {
            settleFirst = resolve;
          });
        }
      )
      .mockResolvedValueOnce(responseFor(emptyArtifact()));
    vi.stubGlobal('fetch', fetchMock);

    const staleLoad = loadTelemetryData();
    clearTelemetryDataCacheForTests();
    expect(firstSignal?.aborted).toBe(true);

    const active = await loadTelemetryData();
    const staleArtifact = emptyArtifact();
    staleArtifact.summary.invalid_event_count = 99;
    settleFirst(responseFor(staleArtifact));
    await staleLoad;

    const cached = await loadTelemetryData();
    expect(cached).toBe(active);
    expect(cached.summary.invalid_event_count).toBe(
      emptyArtifact().summary.invalid_event_count
    );
  });
});
