const { test, expect } = require('@playwright/test');
const telemetry = require('../public/game-data/telemetry_data.json');

// Round 7 offers three sets of two heroes and round 8 three sets of three
// skills: hero offers and picks total 6 and 2 per event, skills 9 and 3.
const HERO_EVENTS = 32;
const SKILL_EVENTS = 30;

const byName = (left, right) =>
  left.name < right.name ? -1 : left.name > right.name ? 1 : 0;

const item = (
  name,
  offerCount,
  pickedCount,
  opportunityCount
) => ({
  name,
  offer_count: offerCount,
  opportunity_count: opportunityCount,
  picked_count: pickedCount,
  rate_suppressed: offerCount < 10,
});

const retiredArtifact = () => ({
  ...telemetry,
  schema: { version: 5, source_event_schema_version: 1 },
});

const currentArtifact = () => {
  const eventCount = HERO_EVENTS + SKILL_EVENTS;
  const eventsByRound = { 7: HERO_EVENTS, 8: SKILL_EVENTS };
  const rounds = telemetry.rounds.map((round) => {
    const roundEvents = eventsByRound[round.round_number] ?? 0;
    return {
      ...round,
      event_count: roundEvents,
      recommendation_accepted_count: roundEvents,
      chosen_position_counts: [roundEvents, 0, 0],
      recommended_position_counts: [roundEvents, 0, 0],
      rate_suppressed: roundEvents < 10,
    };
  });
  return {
    ...telemetry,
    summary: {
      event_count: eventCount,
      invalid_event_count: telemetry.summary.invalid_event_count,
      estimated_session_count: 40,
      recommendation_accepted_count: eventCount,
      model_versions: [
        { version: '2:0000000000000000', event_count: eventCount },
      ],
    },
    rounds,
    analytics: {
      minimum_rate_support: 10,
      items: {
        heroes: [
          item('曹操', 30, 10, HERO_EVENTS),
          item('刘备', 29, 14, HERO_EVENTS),
          item('关羽', 28, 14, HERO_EVENTS),
          item('张飞', 28, 5, HERO_EVENTS),
          item('赵云', 27, 12, HERO_EVENTS),
          item('周瑜', 26, 0, HERO_EVENTS),
          item('诸葛亮', 15, 0, HERO_EVENTS),
          item('孙权', 9, 9, HERO_EVENTS),
        ].sort(byName),
        skills: [
          item('万人之敌', 30, 12, SKILL_EVENTS),
          item('兵贵神速', 30, 4, SKILL_EVENTS),
          item('一计决胜', 29, 18, SKILL_EVENTS),
          item('七进七出', 29, 15, SKILL_EVENTS),
          item('上兵伐谋', 28, 18, SKILL_EVENTS),
          item('临机制胜', 27, 5, SKILL_EVENTS),
          item('不屈意志', 26, 9, SKILL_EVENTS),
          item('临阵突袭', 25, 7, SKILL_EVENTS),
          item('乘胜追击', 24, 2, SKILL_EVENTS),
          item('以逸待劳', 22, 0, SKILL_EVENTS),
        ].sort(byName),
      },
      score_margins: [
        {
          key: 'tie',
          label: '并列',
          event_count: eventCount,
          recommendation_accepted_count: eventCount,
          rate_suppressed: false,
        },
        ...[
          ['0_to_1', '0–1 分'],
          ['1_to_3', '1–3 分'],
          ['over_3', '超过 3 分'],
        ].map(([key, label]) => ({
          key,
          label,
          event_count: 0,
          recommendation_accepted_count: 0,
          rate_suppressed: true,
        })),
      ],
    },
  };
};

test('Analytics omits player-choice rankings for a retired-schema artifact', async ({
  page,
}) => {
  await page.route('**/game-data/telemetry_data.json', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(retiredArtifact()),
    })
  );
  await page.goto('/analytics');
  await expect(
    page.getByRole('heading', { name: '数据洞察' })
  ).toBeVisible({ timeout: 15000 });

  await expect(page.getByTestId('player-choice-analytics')).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText('暂时没有可展示的匿名选项统计。');
});

test('Analytics renders full scrollable telemetry rankings and nothing from the old model', async ({
  page,
}) => {
  const artifact = currentArtifact();
  const heroOpportunityCount = artifact.rounds
    .filter((round) => round.round_type === 'hero')
    .reduce((sum, round) => sum + round.event_count, 0);
  await page.route('**/game-data/telemetry_data.json', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(artifact),
    })
  );
  await page.goto('/analytics');

  const section = page.getByTestId('player-choice-analytics');
  await expect(section).toBeVisible({ timeout: 15000 });
  await expect(
    section.getByRole('heading', { name: '匿名选项统计' })
  ).toBeVisible();
  await expect(section).toContainText(
    '匿名选项统计汇总玩家使用本工具时的匿名选择'
  );
  await expect(section).not.toContainText('少于 10 次提供');
  await expect(page.getByTestId('battle-report-analytics')).toHaveCount(0);
  await expect(page.getByText(/历史战报分析|模型权重/)).toHaveCount(0);

  const heroToggle = section.getByRole('button', { name: '武将' });
  const skillToggle = section.getByRole('button', { name: '战法' });
  await expect(heroToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(skillToggle).toHaveAttribute('aria-pressed', 'false');

  const offered = section.getByTestId('telemetry-ranking-offers');
  const picked = section.getByTestId('telemetry-ranking-picks');
  await expect(offered.getByRole('heading', { name: '游戏最常提供' })).toBeVisible();
  await expect(picked.getByRole('heading', { name: '玩家最常选择' })).toBeVisible();
  await expect(
    offered.getByRole('region', {
      name: '游戏最常提供武将排行表格，可滚动',
    })
  ).toHaveAttribute('tabindex', '0');
  await expect(
    picked.getByRole('region', {
      name: '玩家最常选择武将排行表格，可滚动',
    })
  ).toHaveAttribute('tabindex', '0');
  await expect(offered.getByTestId('telemetry-ranking-row')).toHaveCount(
    artifact.analytics.items.heroes.length
  );
  await expect(picked.getByTestId('telemetry-ranking-row')).toHaveCount(
    artifact.analytics.items.heroes.length
  );
  await expect(offered.getByTestId('telemetry-ranking-name')).toHaveText([
    '曹操',
    '刘备',
    '关羽',
    '张飞',
    '赵云',
    '周瑜',
    '诸葛亮',
    '孙权',
  ]);
  await expect(picked.getByTestId('telemetry-ranking-name')).toHaveText([
    '关羽',
    '刘备',
    '赵云',
    '曹操',
    '孙权',
    '张飞',
    '周瑜',
    '诸葛亮',
  ]);

  const topOffer = offered.getByTestId('telemetry-ranking-row').first();
  await expect(topOffer).toContainText('30 次');
  await expect(topOffer).toContainText(
    `${((30 / heroOpportunityCount) * 100).toFixed(1)}%`
  );

  const lowSupportPick = picked
    .getByTestId('telemetry-ranking-row')
    .filter({ hasText: '孙权' });
  await expect(lowSupportPick).toContainText('9 次');
  await expect(lowSupportPick).toContainText('100.0%');
  const zeroPick = picked
    .getByTestId('telemetry-ranking-row')
    .filter({ hasText: '周瑜' });
  await expect(zeroPick).toContainText('0 次');

  for (const hiddenText of [
    '有效选择',
    '匿名对局',
    '接受 AI 推荐',
    '偏好模型',
    '各轮选择与位置偏好',
    '位置选择',
    'AI 评分领先幅度与接受率',
    '留出集',
  ]) {
    await expect(section.getByText(hiddenText, { exact: false })).toHaveCount(0);
  }

  await skillToggle.click();
  await expect(skillToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(
    offered.getByRole('region', {
      name: '游戏最常提供战法排行表格，可滚动',
    })
  ).toHaveAttribute('tabindex', '0');
  await expect(offered.getByTestId('telemetry-ranking-row')).toHaveCount(
    artifact.analytics.items.skills.length
  );
  await expect(picked.getByTestId('telemetry-ranking-row')).toHaveCount(
    artifact.analytics.items.skills.length
  );
  await expect(offered.getByTestId('telemetry-ranking-name')).toHaveText([
    '万人之敌',
    '兵贵神速',
    '一计决胜',
    '七进七出',
    '上兵伐谋',
    '临机制胜',
    '不屈意志',
    '临阵突袭',
    '乘胜追击',
    '以逸待劳',
  ]);
  await expect(picked.getByTestId('telemetry-ranking-name')).toHaveText([
    '一计决胜',
    '上兵伐谋',
    '七进七出',
    '万人之敌',
    '不屈意志',
    '临阵突袭',
    '临机制胜',
    '兵贵神速',
    '乘胜追击',
    '以逸待劳',
  ]);
});
