import type { RoundType } from './game';

export interface TelemetryRoundAggregate {
  round_number: number;
  round_type: RoundType;
  event_count: number;
  recommendation_accepted_count: number;
  chosen_position_counts: [number, number, number];
  recommended_position_counts: [number, number, number];
  rate_suppressed: boolean;
}

export interface TelemetryItemAggregate {
  name: string;
  offer_count: number;
  opportunity_count: number;
  picked_count: number;
  rate_suppressed: boolean;
}

export interface ScoreMarginAggregate {
  key: 'tie' | '0_to_1' | '1_to_3' | 'over_3';
  label: string;
  event_count: number;
  recommendation_accepted_count: number;
  rate_suppressed: boolean;
}

export interface TelemetryAnalytics {
  minimum_rate_support: number;
  items: {
    heroes: TelemetryItemAggregate[];
    skills: TelemetryItemAggregate[];
  };
  score_margins: ScoreMarginAggregate[];
}

export interface TelemetryData {
  schema: {
    version: 6;
    source_event_schema_version: number;
  };
  catalog_version: string;
  summary: {
    event_count: number;
    invalid_event_count: number;
    estimated_session_count: number;
    recommendation_accepted_count: number;
    model_versions: { version: string; event_count: number }[];
  };
  rounds: TelemetryRoundAggregate[];
  analytics: TelemetryAnalytics;
}
