"""Deterministic aggregate-only checkpoint for incremental telemetry builds.

The checkpoint intentionally contains no raw events or stable client/session
identifiers.  It preserves additive analytics and a fixed-size distinct-session
estimate so processed D1 rows can be removed.
"""
from __future__ import annotations

import copy
import hashlib
import math
from typing import Any, Iterable, Mapping

from build_telemetry_data import (
    ARTIFACT_SCHEMA_VERSION,
    EVENT_SCHEMA_VERSION,
    MAX_MODEL_VERSIONS,
    MIN_RATE_SUPPORT,
    ROUND_TYPES,
    TWO_ITEM_HERO_ROUNDS,
    InvalidTelemetryError,
    _MODEL_VERSION_RE,
    _is_int,
    _is_short_string,
)


STATE_SCHEMA_VERSION = 2
SESSION_HLL_PRECISION = 10
SESSION_HLL_REGISTER_COUNT = 1 << SESSION_HLL_PRECISION
MODEL_VERSION_OTHER_BUCKET = "other"
# These exact catalog transitions do not invalidate any cumulative aggregate
# already present in the checkpoint. The second transition corrects
# 麋夫人 → 糜夫人 before either spelling has any checkpointed events.
# S17 and S18 each add two heroes and four skills; all existing catalog identities,
# seasons, signatures, and draft classifications remain unchanged.
ADDITIVE_CATALOG_VERSION_MIGRATIONS = frozenset(
    {
        ("975e9b7727fc", "6327a2e0643c"),
        ("6327a2e0643c", "ed3db0590240"),
        ("ed3db0590240", "cb0948fb0edf"),
        ("cb0948fb0edf", "6803e1bfb4ca"),
    }
)

# Schema v1 also carried the retired preference model.
_STATE_SCHEMA_V1 = {
    "version": 1,
    "source_event_schema_version": 1,
    "shadow_artifact_schema_version": 3,
    "preference_feature_schema_version": 2,
    "preference_model_semantics_version": 2,
}
_PREFERENCE_SUMMARY_KEYS = (
    "preference_event_count",
    "preference_model_version_counts",
)
_PREFERENCE_ROUND_KEYS = (
    "preference_top_disagreement_count",
    "meaningful_preference_disagreement_count",
    "player_preference_agreement_count",
    "meaningful_preference_disagreement_margin_total",
)
_ROUND_COUNT_KEYS = {
    "event_count",
    "recommendation_accepted_count",
    "chosen_position_counts",
    "recommended_position_counts",
}
_SCORE_MARGIN_KEYS = ("tie", "0_to_1", "1_to_3", "over_3")


def _empty_round_counts() -> dict[str, Any]:
    return {
        "event_count": 0,
        "recommendation_accepted_count": 0,
        "chosen_position_counts": [0, 0, 0],
        "recommended_position_counts": [0, 0, 0],
    }


def new_state(catalog_version: str) -> dict[str, Any]:
    """Create an empty, deterministic checkpoint for one catalog."""
    return {
        "schema": {
            "version": STATE_SCHEMA_VERSION,
            "source_event_schema_version": EVENT_SCHEMA_VERSION,
        },
        "catalog_version": catalog_version,
        "cursor": {"last_processed_id": 0},
        "summary": {
            "event_count": 0,
            "invalid_event_count": 0,
            "recommendation_accepted_count": 0,
            "model_version_counts": {},
            "session_hll": {
                "precision": SESSION_HLL_PRECISION,
                "registers": [0] * SESSION_HLL_REGISTER_COUNT,
            },
        },
        "rounds": {
            str(number): _empty_round_counts()
            for number in ROUND_TYPES
        },
        "analytics": {
            "opportunity_counts": {"hero": 0, "skill": 0},
            "items": {"hero": {}, "skill": {}},
            "score_margins": {
                key: {
                    "event_count": 0,
                    "recommendation_accepted_count": 0,
                }
                for key in _SCORE_MARGIN_KEYS
            },
        },
    }


def _require_non_negative_int(value: Any, description: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise InvalidTelemetryError(f"telemetry state {description} is invalid")
    return value


def _validate_count_mapping(
    value: Any,
    description: str,
    *,
    maximum_keys: int | None = None,
) -> None:
    if not isinstance(value, dict) or (
        maximum_keys is not None and len(value) > maximum_keys
    ):
        raise InvalidTelemetryError(f"telemetry state {description} is invalid")
    for key, count in value.items():
        if not isinstance(key, str) or not key or len(key) > 128:
            raise InvalidTelemetryError(f"telemetry state {description} is invalid")
        _require_non_negative_int(count, description)


def validate_state(
    state: Mapping[str, Any],
    expected_catalog_version: str | None = None,
) -> None:
    """Fail closed when a persisted checkpoint is corrupt or incompatible."""
    required_top_level = {
        "schema",
        "catalog_version",
        "cursor",
        "summary",
        "rounds",
        "analytics",
    }
    if not isinstance(state, dict) or set(state) != required_top_level:
        raise InvalidTelemetryError("telemetry state contract is invalid")

    expected_schema = {
        "version": STATE_SCHEMA_VERSION,
        "source_event_schema_version": EVENT_SCHEMA_VERSION,
    }
    if state["schema"] != expected_schema:
        raise InvalidTelemetryError("telemetry state schema is incompatible")
    catalog_version = state["catalog_version"]
    if (
        not isinstance(catalog_version, str)
        or not catalog_version
        or (
            expected_catalog_version is not None
            and catalog_version != expected_catalog_version
        )
    ):
        raise InvalidTelemetryError("telemetry state catalog is incompatible")

    cursor = state["cursor"]
    if not isinstance(cursor, dict) or set(cursor) != {"last_processed_id"}:
        raise InvalidTelemetryError("telemetry state cursor is invalid")
    _require_non_negative_int(cursor["last_processed_id"], "cursor")

    summary = state["summary"]
    required_summary = {
        "event_count",
        "invalid_event_count",
        "recommendation_accepted_count",
        "model_version_counts",
        "session_hll",
    }
    if not isinstance(summary, dict) or set(summary) != required_summary:
        raise InvalidTelemetryError("telemetry state summary is invalid")
    event_count = _require_non_negative_int(summary["event_count"], "event count")
    invalid_event_count = _require_non_negative_int(
        summary["invalid_event_count"], "invalid event count"
    )
    accepted_count = _require_non_negative_int(
        summary["recommendation_accepted_count"],
        "recommendation accepted count",
    )
    if accepted_count > event_count:
        raise InvalidTelemetryError("telemetry state summary totals are inconsistent")
    if event_count + invalid_event_count > cursor["last_processed_id"]:
        raise InvalidTelemetryError("telemetry state invalid event total is inconsistent")
    _validate_count_mapping(
        summary["model_version_counts"],
        "model version counts",
        maximum_keys=MAX_MODEL_VERSIONS,
    )
    if any(
        version != MODEL_VERSION_OTHER_BUCKET
        and _MODEL_VERSION_RE.fullmatch(version) is None
        for version in summary["model_version_counts"]
    ):
        raise InvalidTelemetryError(
            "telemetry state model version labels are invalid"
        )
    if sum(summary["model_version_counts"].values()) != event_count:
        raise InvalidTelemetryError("telemetry state model version total is inconsistent")

    hll = summary["session_hll"]
    if (
        not isinstance(hll, dict)
        or set(hll) != {"precision", "registers"}
        or hll["precision"] != SESSION_HLL_PRECISION
        or not isinstance(hll["registers"], list)
        or len(hll["registers"]) != SESSION_HLL_REGISTER_COUNT
        or any(
            isinstance(register, bool)
            or not isinstance(register, int)
            or not 0 <= register <= 65 - SESSION_HLL_PRECISION
            for register in hll["registers"]
        )
    ):
        raise InvalidTelemetryError("telemetry state session estimate is invalid")

    rounds = state["rounds"]
    if (
        not isinstance(rounds, dict)
        or set(rounds) != {str(number) for number in ROUND_TYPES}
    ):
        raise InvalidTelemetryError("telemetry state rounds are invalid")
    round_event_total = 0
    round_accepted_total = 0
    expected_item_totals = {
        "hero": {"opportunities": 0, "offers": 0, "picks": 0},
        "skill": {"opportunities": 0, "offers": 0, "picks": 0},
    }
    for number in ROUND_TYPES:
        row = rounds[str(number)]
        if not isinstance(row, dict) or set(row) != _ROUND_COUNT_KEYS:
            raise InvalidTelemetryError(f"telemetry state round {number} is invalid")
        count = _require_non_negative_int(row["event_count"], f"round {number}")
        accepted = _require_non_negative_int(
            row["recommendation_accepted_count"], f"round {number}"
        )
        chosen = row["chosen_position_counts"]
        recommended = row["recommended_position_counts"]
        if (
            accepted > count
            or not isinstance(chosen, list)
            or not isinstance(recommended, list)
            or len(chosen) != 3
            or len(recommended) != 3
            or any(
                isinstance(value, bool) or not isinstance(value, int) or value < 0
                for value in [*chosen, *recommended]
            )
            or sum(chosen) != count
            or sum(recommended) != count
        ):
            raise InvalidTelemetryError(f"telemetry state round {number} is invalid")
        round_event_total += count
        round_accepted_total += accepted
        round_type = ROUND_TYPES[number]
        items_per_option = 2 if number in TWO_ITEM_HERO_ROUNDS else 3
        expected_item_totals[round_type]["opportunities"] += count
        expected_item_totals[round_type]["offers"] += (
            count * items_per_option * 3
        )
        expected_item_totals[round_type]["picks"] += (
            count * items_per_option
        )
    if round_event_total != event_count or round_accepted_total != accepted_count:
        raise InvalidTelemetryError("telemetry state round totals are inconsistent")

    analytics = state["analytics"]
    if (
        not isinstance(analytics, dict)
        or set(analytics)
        != {"opportunity_counts", "items", "score_margins"}
    ):
        raise InvalidTelemetryError("telemetry state analytics are invalid")
    opportunities = analytics["opportunity_counts"]
    items = analytics["items"]
    score_margins = analytics["score_margins"]
    if (
        not isinstance(opportunities, dict)
        or set(opportunities) != {"hero", "skill"}
        or not isinstance(items, dict)
        or set(items) != {"hero", "skill"}
        or not isinstance(score_margins, dict)
        or set(score_margins) != set(_SCORE_MARGIN_KEYS)
    ):
        raise InvalidTelemetryError("telemetry state analytics are invalid")
    for round_type in ("hero", "skill"):
        opportunity_count = _require_non_negative_int(
            opportunities[round_type], "opportunity count"
        )
        family_items = items[round_type]
        if not isinstance(family_items, dict):
            raise InvalidTelemetryError("telemetry state item counts are invalid")
        offer_total = 0
        picked_total = 0
        for name, counts in family_items.items():
            if (
                not isinstance(name, str)
                or not name
                or len(name) > 64
                or not isinstance(counts, dict)
                or set(counts) != {"offer_count", "picked_count"}
            ):
                raise InvalidTelemetryError("telemetry state item counts are invalid")
            offer_count = _require_non_negative_int(
                counts["offer_count"], "item offer count"
            )
            picked_count = _require_non_negative_int(
                counts["picked_count"], "item picked count"
            )
            if picked_count > offer_count or offer_count > opportunity_count:
                raise InvalidTelemetryError("telemetry state item counts are invalid")
            offer_total += offer_count
            picked_total += picked_count
        expected = expected_item_totals[round_type]
        if (
            opportunity_count != expected["opportunities"]
            or offer_total != expected["offers"]
            or picked_total != expected["picks"]
        ):
            raise InvalidTelemetryError(
                "telemetry state item totals are inconsistent"
            )
    margin_event_total = 0
    margin_accepted_total = 0
    for key in _SCORE_MARGIN_KEYS:
        counts = score_margins[key]
        if (
            not isinstance(counts, dict)
            or set(counts)
            != {"event_count", "recommendation_accepted_count"}
        ):
            raise InvalidTelemetryError("telemetry state score margins are invalid")
        count = _require_non_negative_int(
            counts["event_count"], "score margin event count"
        )
        accepted = _require_non_negative_int(
            counts["recommendation_accepted_count"],
            "score margin accepted count",
        )
        if accepted > count:
            raise InvalidTelemetryError("telemetry state score margins are invalid")
        margin_event_total += count
        margin_accepted_total += accepted
    if margin_event_total != event_count or margin_accepted_total != accepted_count:
        raise InvalidTelemetryError("telemetry state score-margin totals are inconsistent")


def migrate_state_schema(state: Any) -> dict[str, Any]:
    """Return a validated current checkpoint; schema v1 loses its preference model."""
    if isinstance(state, dict) and state.get("schema") == _STATE_SCHEMA_V1:
        if "preference_model" not in state:
            raise InvalidTelemetryError("telemetry state schema v1 is invalid")
        state = copy.deepcopy(
            {
                key: value
                for key, value in state.items()
                if key != "preference_model"
            }
        )
        state["schema"] = {
            "version": STATE_SCHEMA_VERSION,
            "source_event_schema_version": _STATE_SCHEMA_V1[
                "source_event_schema_version"
            ],
        }
        try:
            for key in _PREFERENCE_SUMMARY_KEYS:
                del state["summary"][key]
            for row in state["rounds"].values():
                for key in _PREFERENCE_ROUND_KEYS:
                    del row[key]
        except (AttributeError, KeyError, TypeError) as exc:
            raise InvalidTelemetryError(
                "telemetry state schema v1 is invalid"
            ) from exc
    validate_state(state)
    return state


def migrate_additive_catalog_version(
    state: Mapping[str, Any],
    expected_catalog_version: str,
) -> dict[str, Any]:
    """Copy a valid checkpoint across one explicitly safe additive catalog change."""
    validate_state(state)
    current_catalog_version = state["catalog_version"]
    if (
        current_catalog_version != expected_catalog_version
        and (
            current_catalog_version,
            expected_catalog_version,
        )
        not in ADDITIVE_CATALOG_VERSION_MIGRATIONS
    ):
        raise InvalidTelemetryError("telemetry state catalog is incompatible")

    migrated = copy.deepcopy(state)
    migrated["catalog_version"] = expected_catalog_version
    validate_state(migrated, expected_catalog_version)
    return migrated


def _hll_add(hll: dict[str, Any], session_id: str) -> None:
    digest = hashlib.sha256(session_id.encode("utf-8")).digest()
    value = int.from_bytes(digest[:8], "big")
    index = value >> (64 - SESSION_HLL_PRECISION)
    remainder_bits = 64 - SESSION_HLL_PRECISION
    remainder = value & ((1 << remainder_bits) - 1)
    rank = (
        remainder_bits + 1
        if remainder == 0
        else remainder_bits - remainder.bit_length() + 1
    )
    hll["registers"][index] = max(hll["registers"][index], rank)


def estimated_session_count(state: Mapping[str, Any]) -> int:
    """Return the deterministic rounded HyperLogLog cardinality estimate."""
    registers = state["summary"]["session_hll"]["registers"]
    count = len(registers)
    alpha = 0.7213 / (1 + 1.079 / count)
    estimate = alpha * count * count / sum(2.0 ** -register for register in registers)
    zero_count = registers.count(0)
    if estimate <= 2.5 * count and zero_count:
        estimate = count * math.log(count / zero_count)
    return max(0, int(round(estimate)))


def _increment_count(mapping: dict[str, int], key: str) -> None:
    mapping[key] = int(mapping.get(key, 0)) + 1


def _increment_bounded_model_version(
    mapping: dict[str, int],
    version: str,
) -> None:
    """Keep model labels bounded while preserving the exact event total."""
    if version in mapping:
        _increment_count(mapping, version)
        return
    while len(mapping) >= MAX_MODEL_VERSIONS:
        candidates = [
            key
            for key in mapping
            if key != MODEL_VERSION_OTHER_BUCKET
        ]
        if not candidates:
            _increment_count(mapping, MODEL_VERSION_OTHER_BUCKET)
            return
        victim = min(candidates, key=lambda key: (mapping[key], key))
        compacted_count = mapping.pop(victim)
        mapping[MODEL_VERSION_OTHER_BUCKET] = (
            int(mapping.get(MODEL_VERSION_OTHER_BUCKET, 0))
            + compacted_count
        )
    mapping[version] = 1


def _score_margin_bucket(margin: float) -> str:
    if math.isclose(margin, 0.0, abs_tol=1e-9):
        return "tie"
    if margin <= 1:
        return "0_to_1"
    if margin <= 3:
        return "1_to_3"
    return "over_3"


def _fold_event(
    state: dict[str, Any],
    event: Mapping[str, Any],
) -> None:
    summary = state["summary"]
    summary["event_count"] += 1
    model_version = str(event["model_version"])
    _increment_bounded_model_version(
        summary["model_version_counts"],
        model_version,
    )
    _hll_add(summary["session_hll"], str(event["session_id"]))

    round_number = int(event["round_number"])
    row = state["rounds"][str(round_number)]
    recommended_index = int(event["recommended_index"])
    chosen_index = int(event["chosen_index"])
    row["event_count"] += 1
    row["recommended_position_counts"][recommended_index] += 1
    row["chosen_position_counts"][chosen_index] += 1
    if recommended_index == chosen_index:
        row["recommendation_accepted_count"] += 1
        summary["recommendation_accepted_count"] += 1

    round_type = str(event["round_type"])
    state["analytics"]["opportunity_counts"][round_type] += 1
    family_items = state["analytics"]["items"][round_type]
    for offered_set in event["offered_sets"]:
        for item in offered_set:
            counts = family_items.setdefault(
                str(item),
                {"offer_count": 0, "picked_count": 0},
            )
            counts["offer_count"] += 1
    for item in event["offered_sets"][chosen_index]:
        counts = family_items.setdefault(
            str(item),
            {"offer_count": 0, "picked_count": 0},
        )
        counts["picked_count"] += 1

    paired_scores = [float(score) for score in event["paired_scores"]]
    margin = paired_scores[recommended_index] - max(
        score
        for index, score in enumerate(paired_scores)
        if index != recommended_index
    )
    margin_counts = state["analytics"]["score_margins"][
        _score_margin_bucket(max(0.0, margin))
    ]
    margin_counts["event_count"] += 1
    if recommended_index == chosen_index:
        margin_counts["recommendation_accepted_count"] += 1


def fold_events(
    previous_state: Mapping[str, Any] | None,
    events: Iterable[Mapping[str, Any]],
    *,
    catalog_version: str,
    last_processed_id: int,
    invalid_event_count: int = 0,
) -> dict[str, Any]:
    """Fold one ordered D1 ID interval into a validated checkpoint."""
    if previous_state is None:
        state = new_state(catalog_version)
    else:
        validate_state(previous_state, catalog_version)
        state = copy.deepcopy(previous_state)

    previous_id = int(state["cursor"]["last_processed_id"])
    if last_processed_id < previous_id:
        raise InvalidTelemetryError("telemetry export is behind the persisted cursor")
    previous_event_id = previous_id
    for event in events:
        row_id = event.get("row_id")
        if (
            isinstance(row_id, bool)
            or not isinstance(row_id, int)
            or not previous_event_id < row_id <= last_processed_id
        ):
            raise InvalidTelemetryError(
                "incremental telemetry events are not strictly ID-ordered"
            )
        _fold_event(state, event)
        previous_event_id = row_id

    state["summary"]["invalid_event_count"] += _require_non_negative_int(
        invalid_event_count,
        "new invalid event count",
    )
    state["cursor"]["last_processed_id"] = last_processed_id
    validate_state(state, catalog_version)
    return state


def _version_counts(counts: Mapping[str, int]) -> list[dict[str, Any]]:
    return [
        {"version": version, "event_count": counts[version]}
        for version in sorted(counts)
    ]


def build_public_artifact(state: Mapping[str, Any]) -> dict[str, Any]:
    """Render the cumulative public artifact solely from checkpoint state."""
    validate_state(state)
    summary = state["summary"]
    rounds = []
    for number, round_type in ROUND_TYPES.items():
        counts = state["rounds"][str(number)]
        rounds.append(
            {
                "round_number": number,
                "round_type": round_type,
                "event_count": counts["event_count"],
                "recommendation_accepted_count": counts[
                    "recommendation_accepted_count"
                ],
                "chosen_position_counts": list(counts["chosen_position_counts"]),
                "recommended_position_counts": list(
                    counts["recommended_position_counts"]
                ),
                "rate_suppressed": counts["event_count"] < MIN_RATE_SUPPORT,
            }
        )

    items = {"heroes": [], "skills": []}
    for round_type, family in (("hero", "heroes"), ("skill", "skills")):
        opportunity_count = state["analytics"]["opportunity_counts"][round_type]
        for name, counts in sorted(
            state["analytics"]["items"][round_type].items()
        ):
            items[family].append(
                {
                    "name": name,
                    "offer_count": counts["offer_count"],
                    "opportunity_count": opportunity_count,
                    "picked_count": counts["picked_count"],
                    "rate_suppressed": counts["offer_count"] < MIN_RATE_SUPPORT,
                }
            )

    labels = {
        "tie": "并列",
        "0_to_1": "0–1 分",
        "1_to_3": "1–3 分",
        "over_3": "超过 3 分",
    }
    score_margins = []
    for key in _SCORE_MARGIN_KEYS:
        counts = state["analytics"]["score_margins"][key]
        score_margins.append(
            {
                "key": key,
                "label": labels[key],
                "event_count": counts["event_count"],
                "recommendation_accepted_count": counts[
                    "recommendation_accepted_count"
                ],
                "rate_suppressed": counts["event_count"] < MIN_RATE_SUPPORT,
            }
        )

    artifact = {
        "schema": {
            "version": ARTIFACT_SCHEMA_VERSION,
            "source_event_schema_version": EVENT_SCHEMA_VERSION,
        },
        "catalog_version": state["catalog_version"],
        "summary": {
            "event_count": summary["event_count"],
            "invalid_event_count": summary["invalid_event_count"],
            # HyperLogLog is approximate and can very slightly overshoot the
            # number of events. A session cannot exist without an event, so
            # keep the public estimate inside that hard upper bound.
            "estimated_session_count": min(
                summary["event_count"],
                estimated_session_count(state),
            ),
            "recommendation_accepted_count": summary[
                "recommendation_accepted_count"
            ],
            "model_versions": _version_counts(summary["model_version_counts"]),
        },
        "rounds": rounds,
        "analytics": {
            "minimum_rate_support": MIN_RATE_SUPPORT,
            "items": items,
            "score_margins": score_margins,
        },
    }
    validate_public_artifact(artifact)
    return artifact


def validate_state_matches_artifact(
    state: Mapping[str, Any],
    artifact: Mapping[str, Any],
) -> None:
    """Ensure the public artifact is exactly the checkpoint's projection."""
    if artifact != build_public_artifact(state):
        raise InvalidTelemetryError(
            "incremental telemetry state disagrees with public artifact"
        )


def _require_public_count(value: Any, description: str) -> int:
    if not _is_int(value) or value < 0:
        raise InvalidTelemetryError(
            f"incremental public telemetry {description} is invalid"
        )
    return value


def _validate_public_version_counts(
    value: Any,
    expected_total: int,
) -> None:
    if (
        not isinstance(value, list)
        or len(value) > MAX_MODEL_VERSIONS
        or value
        != sorted(
            value,
            key=lambda entry: (
                entry.get("version", "")
                if isinstance(entry, dict)
                else ""
            ),
        )
    ):
        raise InvalidTelemetryError(
            "incremental public telemetry version counts are invalid"
        )
    total = 0
    versions: set[str] = set()
    for row in value:
        if (
            not isinstance(row, dict)
            or set(row) != {"version", "event_count"}
            or not _is_short_string(row["version"])
            or not _is_int(row["event_count"])
            or row["event_count"] <= 0
            or row["version"] in versions
        ):
            raise InvalidTelemetryError(
                "incremental public telemetry version counts are invalid"
            )
        version = row["version"]
        if (
            version != MODEL_VERSION_OTHER_BUCKET
            and not _MODEL_VERSION_RE.fullmatch(version)
        ):
            raise InvalidTelemetryError(
                "incremental public telemetry model versions are invalid"
            )
        versions.add(version)
        total += row["event_count"]
    if total != expected_total:
        raise InvalidTelemetryError(
            "incremental public telemetry version totals are invalid"
        )


def validate_public_artifact(artifact: Mapping[str, Any]) -> None:
    """Validate the cumulative public checkpoint projection."""
    if (
        not isinstance(artifact, dict)
        or set(artifact)
        != {
            "schema",
            "catalog_version",
            "summary",
            "rounds",
            "analytics",
        }
        or artifact["schema"]
        != {
            "version": ARTIFACT_SCHEMA_VERSION,
            "source_event_schema_version": EVENT_SCHEMA_VERSION,
        }
        or not _is_short_string(artifact["catalog_version"])
    ):
        raise InvalidTelemetryError(
            "incremental public telemetry artifact contract is invalid"
        )

    summary = artifact["summary"]
    summary_keys = {
        "event_count",
        "invalid_event_count",
        "estimated_session_count",
        "recommendation_accepted_count",
        "model_versions",
    }
    if not isinstance(summary, dict) or set(summary) != summary_keys:
        raise InvalidTelemetryError(
            "incremental public telemetry summary is invalid"
        )
    event_count = _require_public_count(
        summary["event_count"],
        "event count",
    )
    _require_public_count(
        summary["invalid_event_count"],
        "invalid event count",
    )
    estimated_sessions = _require_public_count(
        summary["estimated_session_count"],
        "estimated session count",
    )
    accepted_count = _require_public_count(
        summary["recommendation_accepted_count"],
        "recommendation accepted count",
    )
    if estimated_sessions > event_count or accepted_count > event_count:
        raise InvalidTelemetryError(
            "incremental public telemetry summary totals are invalid"
        )
    _validate_public_version_counts(
        summary["model_versions"],
        event_count,
    )

    rounds = artifact["rounds"]
    if not isinstance(rounds, list) or len(rounds) != len(ROUND_TYPES):
        raise InvalidTelemetryError(
            "incremental public telemetry rounds are invalid"
        )
    round_event_total = 0
    round_accepted_total = 0
    round_keys = {
        "round_number",
        "round_type",
        "event_count",
        "recommendation_accepted_count",
        "chosen_position_counts",
        "recommended_position_counts",
        "rate_suppressed",
    }
    for number, row in enumerate(rounds, start=1):
        if (
            not isinstance(row, dict)
            or set(row) != round_keys
            or row["round_number"] != number
            or row["round_type"] != ROUND_TYPES[number]
        ):
            raise InvalidTelemetryError(
                f"incremental public telemetry round {number} is invalid"
            )
        count = _require_public_count(
            row["event_count"],
            f"round {number} event count",
        )
        accepted = _require_public_count(
            row["recommendation_accepted_count"],
            f"round {number} accepted count",
        )
        chosen = row["chosen_position_counts"]
        recommended = row["recommended_position_counts"]
        if (
            accepted > count
            or not isinstance(chosen, list)
            or not isinstance(recommended, list)
            or len(chosen) != 3
            or len(recommended) != 3
            or any(
                not _is_int(value) or value < 0
                for value in [*chosen, *recommended]
            )
            or sum(chosen) != count
            or sum(recommended) != count
            or not isinstance(row["rate_suppressed"], bool)
            or row["rate_suppressed"] != (count < MIN_RATE_SUPPORT)
        ):
            raise InvalidTelemetryError(
                f"incremental public telemetry round {number} counts are invalid"
            )
        round_event_total += count
        round_accepted_total += accepted
    if (
        round_event_total != event_count
        or round_accepted_total != accepted_count
    ):
        raise InvalidTelemetryError(
            "incremental public telemetry round totals are invalid"
        )

    analytics = artifact["analytics"]
    if (
        not isinstance(analytics, dict)
        or set(analytics)
        != {"minimum_rate_support", "items", "score_margins"}
        or analytics["minimum_rate_support"] != MIN_RATE_SUPPORT
    ):
        raise InvalidTelemetryError(
            "incremental public telemetry analytics are invalid"
        )
    items = analytics["items"]
    if not isinstance(items, dict) or set(items) != {"heroes", "skills"}:
        raise InvalidTelemetryError(
            "incremental public telemetry items are invalid"
        )
    opportunity_counts = {
        "heroes": sum(
            row["event_count"]
            for row in rounds
            if row["round_type"] == "hero"
        ),
        "skills": sum(
            row["event_count"]
            for row in rounds
            if row["round_type"] == "skill"
        ),
    }
    expected_item_totals = {
        "heroes": {"offers": 0, "picks": 0},
        "skills": {"offers": 0, "picks": 0},
    }
    for round_row in rounds:
        family = (
            "heroes"
            if round_row["round_type"] == "hero"
            else "skills"
        )
        items_per_option = (
            2
            if round_row["round_number"] in TWO_ITEM_HERO_ROUNDS
            else 3
        )
        expected_item_totals[family]["offers"] += (
            round_row["event_count"] * items_per_option * 3
        )
        expected_item_totals[family]["picks"] += (
            round_row["event_count"] * items_per_option
        )
    for family in ("heroes", "skills"):
        rows = items[family]
        if (
            not isinstance(rows, list)
            or rows
            != sorted(
                rows,
                key=lambda row: (
                    row.get("name", "")
                    if isinstance(row, dict)
                    else ""
                ),
            )
        ):
            raise InvalidTelemetryError(
                f"incremental public telemetry {family} are invalid"
            )
        names: set[str] = set()
        offer_total = 0
        picked_total = 0
        for row in rows:
            if (
                not isinstance(row, dict)
                or set(row)
                != {
                    "name",
                    "offer_count",
                    "opportunity_count",
                    "picked_count",
                    "rate_suppressed",
                }
                or not _is_short_string(row["name"], 64)
                or row["name"] in names
            ):
                raise InvalidTelemetryError(
                    f"incremental public telemetry {family} are invalid"
                )
            offer_count = _require_public_count(
                row["offer_count"],
                f"{family} offer count",
            )
            opportunity_count = _require_public_count(
                row["opportunity_count"],
                f"{family} opportunity count",
            )
            picked_count = _require_public_count(
                row["picked_count"],
                f"{family} picked count",
            )
            if (
                offer_count <= 0
                or opportunity_count != opportunity_counts[family]
                or offer_count > opportunity_count
                or picked_count > offer_count
                or not isinstance(row["rate_suppressed"], bool)
                or row["rate_suppressed"]
                != (offer_count < MIN_RATE_SUPPORT)
            ):
                raise InvalidTelemetryError(
                    f"incremental public telemetry {family} counts are invalid"
                )
            names.add(row["name"])
            offer_total += offer_count
            picked_total += picked_count
        expected = expected_item_totals[family]
        if (
            offer_total != expected["offers"]
            or picked_total != expected["picks"]
        ):
            raise InvalidTelemetryError(
                f"incremental public telemetry {family} totals are invalid"
            )

    score_margins = analytics["score_margins"]
    if (
        not isinstance(score_margins, list)
        or [
            row.get("key") if isinstance(row, dict) else None
            for row in score_margins
        ]
        != list(_SCORE_MARGIN_KEYS)
    ):
        raise InvalidTelemetryError(
            "incremental public telemetry score margins are invalid"
        )
    margin_event_total = 0
    margin_accepted_total = 0
    expected_labels = {
        "tie": "并列",
        "0_to_1": "0–1 分",
        "1_to_3": "1–3 分",
        "over_3": "超过 3 分",
    }
    for row in score_margins:
        if (
            not isinstance(row, dict)
            or set(row)
            != {
                "key",
                "label",
                "event_count",
                "recommendation_accepted_count",
                "rate_suppressed",
            }
            or row["label"] != expected_labels[row["key"]]
            or not isinstance(row["rate_suppressed"], bool)
        ):
            raise InvalidTelemetryError(
                "incremental public telemetry score margins are invalid"
            )
        count = _require_public_count(
            row["event_count"],
            "score-margin event count",
        )
        accepted = _require_public_count(
            row["recommendation_accepted_count"],
            "score-margin accepted count",
        )
        if (
            accepted > count
            or row["rate_suppressed"] != (count < MIN_RATE_SUPPORT)
        ):
            raise InvalidTelemetryError(
                "incremental public telemetry score margins are invalid"
            )
        margin_event_total += count
        margin_accepted_total += accepted
    if (
        margin_event_total != event_count
        or margin_accepted_total != accepted_count
    ):
        raise InvalidTelemetryError(
            "incremental public telemetry score-margin totals are invalid"
        )
