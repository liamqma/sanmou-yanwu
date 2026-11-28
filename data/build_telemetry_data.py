#!/usr/bin/env python3
"""Build public telemetry data and advance the aggregate checkpoint.

The input is the SQL file produced by ``wrangler d1 export --table
round_telemetry``.  It is loaded into an in-memory SQLite database, validated
against the schema-v1 browser contract and current game catalog, and reduced to
counts that are safe to publish. Model-version labels, recommendation scores,
and recommendation positions are client-reported indicative data: their shape
and internal consistency are checked, but historical recommendation models are
not loaded or replayed. Only rows after the checkpoint cursor are folded, and
the cumulative artifact is rendered solely from aggregate state. Raw events
are never written by this script.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import sqlite3
import sys
import tempfile
import uuid
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any, Mapping


# The checkpoint module imports the builder's validation helpers. Keep a
# single module identity when this file is launched directly as a script.
sys.modules.setdefault("build_telemetry_data", sys.modules[__name__])

ARTIFACT_SCHEMA_VERSION = 6
EVENT_SCHEMA_VERSION = 1
MAX_MODEL_VERSIONS = 32
MIN_RATE_SUPPORT = 10
ROUND_TYPES = {
    1: "hero",
    2: "skill",
    3: "skill",
    4: "hero",
    5: "skill",
    6: "skill",
    7: "hero",
    8: "skill",
    9: "hero",
    10: "skill",
}
TWO_ITEM_HERO_ROUNDS = frozenset({7, 9})
EXPECTED_COLUMNS = (
    "id",
    "event_id",
    "session_id",
    "client_ts",
    "received_at",
    "round_number",
    "round_type",
    "schema_version",
    "model_version",
    "catalog_version",
    "pool_before_json",
    "offered_sets_json",
    "paired_scores_json",
    "recommended_index",
    "chosen_index",
    "preference_model_version",
    "preference_probs_json",
)

_UUID_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
    re.IGNORECASE,
)
_ISO_UTC_MILLIS_RE = re.compile(
    r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$"
)
_MODEL_VERSION_RE = re.compile(
    r"^[1-9]\d*:[0-9a-f]{16}(?::[0-9a-f]{12})?$"
)
_PREFERENCE_MODEL_VERSION_RE = re.compile(
    r"^preference-v[1-9]\d*:[0-9a-f]{16}$"
)


class InvalidTelemetryError(ValueError):
    """Raised when an export cannot safely produce a public artifact."""


class InvalidTelemetryEventError(InvalidTelemetryError):
    """Raised when one event is invalid but the export contract is intact."""


@dataclass(frozen=True)
class TelemetryContract:
    catalog_version: str
    hero_names: frozenset[str]
    pool_skill_names: frozenset[str]
    round_skill_names: frozenset[str]
    support_skill_names: frozenset[str]


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _is_short_string(value: Any, maximum: int = 128) -> bool:
    return isinstance(value, str) and 0 < len(value) <= maximum


def _reject_constant(value: str) -> None:
    raise InvalidTelemetryError(f"non-standard JSON number {value!r}")


def _unique_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise InvalidTelemetryError(f"duplicate JSON key {key!r}")
        result[key] = value
    return result


def _load_json_field(raw: Any, field: str) -> Any:
    if not isinstance(raw, str):
        raise InvalidTelemetryError(f"{field} must contain JSON text")
    try:
        return json.loads(
            raw,
            object_pairs_hook=_unique_object,
            parse_constant=_reject_constant,
        )
    except (json.JSONDecodeError, InvalidTelemetryError) as exc:
        raise InvalidTelemetryError(f"{field} contains invalid JSON: {exc}") from exc


def _load_json_object(path: Path, description: str) -> dict[str, Any]:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise InvalidTelemetryError(f"cannot read {description} {path}: {exc}") from exc
    if not isinstance(value, dict):
        raise InvalidTelemetryError(f"{description} must be a JSON object")
    return value


def load_catalog(database_path: Path) -> TelemetryContract:
    """Load the current catalog and derive client eligibility rules."""
    database = _load_json_object(database_path, "game database")
    heroes = database.get("heroes")
    skills = database.get("skills")
    if not isinstance(heroes, dict) or not isinstance(skills, dict):
        raise InvalidTelemetryError("game database must contain heroes and skills objects")
    if any(
        not isinstance(name, str) or not isinstance(value, dict)
        for name, value in heroes.items()
    ):
        raise InvalidTelemetryError("game database hero metadata is invalid")
    if any(
        not isinstance(name, str) or not isinstance(value, dict)
        for name, value in skills.items()
    ):
        raise InvalidTelemetryError("game database skill metadata is invalid")
    if any(
        "shadow" in metadata and not isinstance(metadata["shadow"], bool)
        for metadata in skills.values()
    ):
        raise InvalidTelemetryError("game database skill shadow metadata is invalid")

    default_skill = {
        name: hero.get("skill")
        for name, hero in heroes.items()
        if isinstance(name, str) and isinstance(hero, dict) and hero.get("skill")
    }
    payload = json.dumps(
        {
            "heroes": [
                {
                    "name": name,
                    "default_skill": heroes[name].get("skill"),
                    "season": heroes[name].get("season"),
                }
                for name in sorted(heroes)
            ],
            "skills": [
                {
                    "name": name,
                    "color": skills[name].get("color"),
                    "season": skills[name].get("season"),
                    "shadow": skills[name].get("shadow", False),
                }
                for name in sorted(skills)
            ],
        },
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    catalog_version = hashlib.sha256(payload.encode("utf-8")).hexdigest()[:12]

    default_skills = set(default_skill.values())
    shadow_skills = {
        name
        for name, metadata in skills.items()
        if metadata.get("shadow") is True
    }
    support_skill_names = set(skills) - default_skills - shadow_skills
    round_skill_names = {
        name
        for name, metadata in skills.items()
        if name in support_skill_names
        and isinstance(metadata, dict)
        and metadata.get("color") == "orange"
    }
    return TelemetryContract(
        catalog_version=catalog_version,
        hero_names=frozenset(heroes),
        pool_skill_names=frozenset(skills),
        round_skill_names=frozenset(round_skill_names),
        support_skill_names=frozenset(support_skill_names),
    )


def _normalized_schema_sql(value: Any) -> str:
    if not isinstance(value, str):
        raise InvalidTelemetryError("round_telemetry table definition is missing")
    return " ".join(value.rstrip(";").split())


def _quote_identifier(value: str) -> str:
    return '"' + value.replace('"', '""') + '"'


def _schema_contract(connection: sqlite3.Connection) -> tuple[Any, ...]:
    table = connection.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'round_telemetry'"
    ).fetchone()
    if table is None:
        raise InvalidTelemetryError("round_telemetry table definition is missing")

    columns = tuple(
        (
            row["cid"],
            row["name"],
            row["type"],
            row["notnull"],
            row["dflt_value"],
            row["pk"],
        )
        for row in connection.execute("PRAGMA table_info(round_telemetry)")
    )
    indexes = []
    for index in connection.execute("PRAGMA index_list(round_telemetry)"):
        index_columns = tuple(
            row["name"]
            for row in connection.execute(
                f"PRAGMA index_info({_quote_identifier(index['name'])})"
            )
        )
        indexes.append(
            (
                index["unique"],
                index["origin"],
                index["partial"],
                index_columns,
            )
        )
    return (
        _normalized_schema_sql(table["sql"]),
        columns,
        tuple(sorted(indexes, key=repr)),
    )


def _load_sql_connection(sql: str, description: str) -> sqlite3.Connection:
    connection = sqlite3.connect(":memory:")
    connection.row_factory = sqlite3.Row
    try:
        connection.executescript(sql)
    except sqlite3.Error as exc:
        connection.close()
        raise InvalidTelemetryError(
            f"{description} is not valid SQLite SQL: {exc}"
        ) from exc
    return connection


def _load_export(export_path: Path, migration_path: Path) -> sqlite3.Connection:
    try:
        sql = export_path.read_text(encoding="utf-8")
    except OSError as exc:
        raise InvalidTelemetryError(f"cannot read D1 export {export_path}: {exc}") from exc
    if not sql.strip():
        raise InvalidTelemetryError("D1 export is empty")

    try:
        migration_sql = migration_path.read_text(encoding="utf-8")
    except OSError as exc:
        raise InvalidTelemetryError(
            f"cannot read canonical D1 migration {migration_path}: {exc}"
        ) from exc

    connection = _load_sql_connection(sql, "D1 export")

    objects = connection.execute(
        "SELECT type, name FROM sqlite_master "
        "WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name"
    ).fetchall()
    unexpected = [
        (row["type"], row["name"])
        for row in objects
        if not (row["type"] == "table" and row["name"] == "round_telemetry")
        and row["type"] != "index"
    ]
    tables = [row["name"] for row in objects if row["type"] == "table"]
    if tables != ["round_telemetry"] or unexpected:
        connection.close()
        raise InvalidTelemetryError(
            "D1 export must contain only the round_telemetry table"
        )

    canonical = _load_sql_connection(migration_sql, "canonical D1 migration")
    try:
        actual_contract = _schema_contract(connection)
        canonical_contract = _schema_contract(canonical)
    finally:
        canonical.close()
    if actual_contract != canonical_contract:
        connection.close()
        raise InvalidTelemetryError(
            "round_telemetry schema mismatch with canonical migration"
        )
    return connection


def _validate_uuid(value: Any, field: str) -> str:
    if not isinstance(value, str) or not _UUID_RE.fullmatch(value):
        raise InvalidTelemetryError(f"{field} must be a UUID")
    try:
        parsed = uuid.UUID(value)
    except ValueError as exc:
        raise InvalidTelemetryError(f"{field} must be a UUID") from exc
    return str(parsed)


def _validate_item_list(
    value: Any,
    field: str,
    maximum: int,
    known_items: set[str],
) -> list[str]:
    if not isinstance(value, list) or len(value) > maximum:
        raise InvalidTelemetryError(f"{field} must be a list of at most {maximum} items")
    for item in value:
        if not _is_short_string(item, 64) or item not in known_items:
            raise InvalidTelemetryError(f"{field} contains an unknown or invalid item")
    return value


def _validate_event_fields(
    row: sqlite3.Row,
    contract: TelemetryContract,
) -> dict[str, Any]:
    row_id = row["id"]
    if not _is_int(row_id) or row_id <= 0:
        raise InvalidTelemetryError("id must be a positive integer")
    event_id = _validate_uuid(row["event_id"], "event_id")
    session_id = _validate_uuid(row["session_id"], "session_id")

    client_ts = row["client_ts"]
    if not isinstance(client_ts, str) or not _ISO_UTC_MILLIS_RE.fullmatch(client_ts):
        raise InvalidTelemetryError("client_ts must be an ISO UTC millisecond timestamp")
    try:
        datetime.strptime(client_ts, "%Y-%m-%dT%H:%M:%S.%fZ")
    except ValueError as exc:
        raise InvalidTelemetryError("client_ts must be a valid timestamp") from exc
    if not _is_short_string(row["received_at"], 40):
        raise InvalidTelemetryError("received_at must be present")

    round_number = row["round_number"]
    if not _is_int(round_number) or round_number not in ROUND_TYPES:
        raise InvalidTelemetryError("round_number must be between 1 and 10")
    round_type = row["round_type"]
    if round_type != ROUND_TYPES[round_number]:
        raise InvalidTelemetryError("round_type does not match round_number")
    if row["schema_version"] != EVENT_SCHEMA_VERSION:
        raise InvalidTelemetryError("unsupported telemetry schema_version")
    model_version = row["model_version"]
    if (
        not _is_short_string(model_version)
        or not _MODEL_VERSION_RE.fullmatch(model_version)
    ):
        raise InvalidTelemetryError("model_version is invalid")
    if row["catalog_version"] != contract.catalog_version:
        raise InvalidTelemetryError("event catalog mismatch")

    pool = _load_json_field(row["pool_before_json"], "pool_before_json")
    if not isinstance(pool, dict) or not {"heroes", "skills"}.issubset(pool):
        raise InvalidTelemetryError("pool_before_json must contain heroes and skills")
    allowed_pool_keys = {"heroes", "skills", "hero_support", "skills_support"}
    if set(pool) - allowed_pool_keys:
        raise InvalidTelemetryError("pool_before_json has unexpected fields")
    pool_heroes = _validate_item_list(
        pool["heroes"], "pool heroes", 20, set(contract.hero_names)
    )
    pool_skills = _validate_item_list(
        pool["skills"], "pool skills", 32, set(contract.pool_skill_names)
    )
    if len(pool_heroes) != len(set(pool_heroes)):
        raise InvalidTelemetryError("pool heroes contains duplicates")
    if len(pool_skills) != len(set(pool_skills)):
        raise InvalidTelemetryError("pool skills contains duplicates")
    hero_support = None
    if "hero_support" in pool:
        if (
            not _is_short_string(pool["hero_support"], 64)
            or pool["hero_support"] not in contract.hero_names
        ):
            raise InvalidTelemetryError("pool hero_support is unknown or invalid")
        hero_support = pool["hero_support"]
        if hero_support in pool_heroes:
            raise InvalidTelemetryError("pool hero_support duplicates the normal hero pool")
    skills_support: list[str] = []
    if "skills_support" in pool:
        skills_support = _validate_item_list(
            pool["skills_support"],
            "pool skills_support",
            2,
            set(contract.support_skill_names),
        )
        if not skills_support:
            raise InvalidTelemetryError("pool skills_support cannot be empty")
        if len(skills_support) != len(set(skills_support)):
            raise InvalidTelemetryError("pool skills_support contains duplicates")
        if set(skills_support) & set(pool_skills):
            raise InvalidTelemetryError(
                "pool skills_support overlaps the normal skill pool"
            )

    offered_sets = _load_json_field(row["offered_sets_json"], "offered_sets_json")
    items_per_set = 2 if round_number in TWO_ITEM_HERO_ROUNDS else 3
    known_offers = (
        set(contract.hero_names)
        if round_type == "hero"
        else set(contract.round_skill_names)
    )
    if not isinstance(offered_sets, list) or len(offered_sets) != 3:
        raise InvalidTelemetryError("offered_sets_json must contain three sets")
    flattened_offers: list[str] = []
    for index, offered_set in enumerate(offered_sets):
        validated = _validate_item_list(
            offered_set, f"offered set {index}", items_per_set, known_offers
        )
        if len(validated) != items_per_set:
            raise InvalidTelemetryError(
                f"offered set {index} must contain {items_per_set} items"
            )
        flattened_offers.extend(validated)
    if len(flattened_offers) != len(set(flattened_offers)):
        raise InvalidTelemetryError("offered_sets_json contains duplicate offered items")
    occupied_items = set(pool_heroes if round_type == "hero" else pool_skills)
    if round_type == "hero" and hero_support is not None:
        occupied_items.add(hero_support)
    if round_type == "skill":
        occupied_items.update(skills_support)
    if occupied_items & set(flattened_offers):
        raise InvalidTelemetryError(
            "offered_sets_json overlaps the existing pool or support selections"
        )

    paired_scores = _load_json_field(row["paired_scores_json"], "paired_scores_json")
    if (
        not isinstance(paired_scores, list)
        or len(paired_scores) != 3
        or any(
            isinstance(score, bool)
            or not isinstance(score, (int, float))
            or not math.isfinite(score)
            or abs(score) > 1_000_000
            for score in paired_scores
        )
    ):
        raise InvalidTelemetryError("paired_scores_json must contain three finite scores")

    recommended_index = row["recommended_index"]
    chosen_index = row["chosen_index"]
    if (
        not _is_int(recommended_index)
        or recommended_index not in range(3)
        or not _is_int(chosen_index)
        or chosen_index not in range(3)
    ):
        raise InvalidTelemetryError("choice indices must be between 0 and 2")
    recommended_score = float(paired_scores[recommended_index])
    if any(float(score) > recommended_score + 1e-9 for score in paired_scores):
        raise InvalidTelemetryError(
            "recommended_index must identify a highest paired score"
        )

    # Older rows carry these columns; they are validated but no longer aggregated.
    preference_version = row["preference_model_version"]
    preference_raw = row["preference_probs_json"]
    if preference_version is not None or preference_raw is not None:
        if not (
            _is_short_string(preference_version)
            and _PREFERENCE_MODEL_VERSION_RE.fullmatch(preference_version)
            and isinstance(preference_raw, str)
        ):
            raise InvalidTelemetryError(
                "preference version and probabilities must both be null or valid"
            )
        preference_probabilities = _load_json_field(
            preference_raw, "preference_probs_json"
        )
        if (
            not isinstance(preference_probabilities, list)
            or len(preference_probabilities) != 3
            or any(
                isinstance(probability, bool)
                or not isinstance(probability, (int, float))
                or not math.isfinite(probability)
                or probability < 0
                or probability > 1
                for probability in preference_probabilities
            )
            or abs(sum(preference_probabilities) - 1) > 1e-6
        ):
            raise InvalidTelemetryError(
                "preference_probs_json must contain three normalized probabilities"
            )

    return {
        "row_id": row_id,
        "event_id": event_id,
        "session_id": session_id,
        "round_number": round_number,
        "round_type": round_type,
        "model_version": model_version,
        "offered_sets": [list(offered_set) for offered_set in offered_sets],
        "paired_scores": [float(score) for score in paired_scores],
        "recommended_index": recommended_index,
        "chosen_index": chosen_index,
    }


def _validate_event(
    row: sqlite3.Row,
    contract: TelemetryContract,
) -> dict[str, Any]:
    try:
        return _validate_event_fields(row, contract)
    except InvalidTelemetryError as exc:
        raise InvalidTelemetryEventError(str(exc)) from exc


def load_event_batch(
    export_path: Path,
    migration_path: Path,
    contract: TelemetryContract,
    *,
    after_id: int = 0,
) -> tuple[list[dict[str, Any]], int, int]:
    if not _is_int(after_id) or after_id < 0:
        raise InvalidTelemetryError("after_id must be a non-negative integer")
    connection = _load_export(export_path, migration_path)
    try:
        rows = connection.execute(
            f"SELECT {', '.join(EXPECTED_COLUMNS)} FROM round_telemetry "
            "WHERE id > ? ORDER BY id",
            (after_id,),
        ).fetchall()
    except sqlite3.Error as exc:
        raise InvalidTelemetryError(f"cannot read round_telemetry: {exc}") from exc
    finally:
        connection.close()

    events: list[dict[str, Any]] = []
    event_ids: set[str] = set()
    session_rounds: set[tuple[str, int]] = set()
    invalid_event_count = 0
    last_processed_id = after_id
    for row in rows:
        row_id = row["id"]
        if not _is_int(row_id) or row_id <= last_processed_id:
            raise InvalidTelemetryError(
                "D1 telemetry IDs must be strictly increasing positive integers"
            )
        last_processed_id = row_id
        try:
            event = _validate_event(row, contract)
        except InvalidTelemetryEventError:
            invalid_event_count += 1
            continue
        if event["event_id"] in event_ids:
            raise InvalidTelemetryError("duplicate event_id in D1 export")
        session_round = (event["session_id"], event["round_number"])
        if session_round in session_rounds:
            raise InvalidTelemetryError("duplicate session_id/round_number in D1 export")
        event_ids.add(event["event_id"])
        session_rounds.add(session_round)
        events.append(event)
    return events, invalid_event_count, last_processed_id


def load_export_bounds(
    export_path: Path,
    migration_path: Path,
) -> tuple[int, int, int]:
    """Validate the export schema and return count/min/max without parsing rows."""
    connection = _load_export(export_path, migration_path)
    try:
        row = connection.execute(
            "SELECT COUNT(*) AS row_count, "
            "COALESCE(MIN(id), 0) AS minimum_id, "
            "COALESCE(MAX(id), 0) AS maximum_id "
            "FROM round_telemetry"
        ).fetchone()
    except sqlite3.Error as exc:
        raise InvalidTelemetryError(
            f"cannot inspect round_telemetry bounds: {exc}"
        ) from exc
    finally:
        connection.close()
    if row is None:
        raise InvalidTelemetryError("cannot inspect round_telemetry bounds")
    values = (row["row_count"], row["minimum_id"], row["maximum_id"])
    if any(not _is_int(value) or value < 0 for value in values):
        raise InvalidTelemetryError("round_telemetry bounds are invalid")
    row_count, minimum_id, maximum_id = values
    if (
        (row_count == 0 and (minimum_id != 0 or maximum_id != 0))
        or (row_count > 0 and not 0 < minimum_id <= maximum_id)
    ):
        raise InvalidTelemetryError("round_telemetry bounds are inconsistent")
    return row_count, minimum_id, maximum_id


def validate_artifact(artifact: Mapping[str, Any]) -> None:
    """Fail closed if aggregation emits bad output."""
    from telemetry_incremental_state import validate_public_artifact

    validate_public_artifact(artifact)


def write_artifact(artifact: Mapping[str, Any], output_path: Path) -> None:
    """Atomically write canonical JSON after every validation has passed."""
    content = json.dumps(artifact, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    output_path.parent.mkdir(parents=True, exist_ok=True)
    temporary_name: str | None = None
    try:
        with tempfile.NamedTemporaryFile(
            "w",
            encoding="utf-8",
            dir=output_path.parent,
            prefix=f".{output_path.name}.",
            suffix=".tmp",
            delete=False,
        ) as handle:
            temporary_name = handle.name
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary_name, output_path)
    finally:
        if temporary_name and os.path.exists(temporary_name):
            os.unlink(temporary_name)


def build(
    export_path: Path,
    database_path: Path,
    output_path: Path,
    state_path: Path,
    *,
    migration_path: Path | None = None,
    initialize_state: bool = False,
    reset_state: bool = False,
    reset_and_fold_export: bool = False,
) -> dict[str, Any]:
    if migration_path is None:
        migration_path = (
            Path(__file__).resolve().parent.parent
            / "web/migrations/0001_round_telemetry.sql"
        )
    explicit_state_actions = sum(
        (
            initialize_state,
            reset_state,
            reset_and_fold_export,
        )
    )
    if explicit_state_actions > 1:
        raise InvalidTelemetryError(
            "incremental state actions are mutually exclusive"
        )
    conflicting_paths = {
        export_path.resolve(),
        database_path.resolve(),
        output_path.resolve(),
        migration_path.resolve(),
    }
    if state_path.resolve() in conflicting_paths:
        raise InvalidTelemetryError(
            "incremental state path must not overwrite a build input or output"
        )
    contract = load_catalog(database_path)

    from telemetry_incremental_state import (
        build_public_artifact,
        fold_events,
        migrate_additive_catalog_version,
        migrate_state_schema,
        validate_state,
        validate_state_matches_artifact,
    )

    if reset_state:
        _, _, last_processed_id = load_export_bounds(
            export_path,
            migration_path,
        )
        state = fold_events(
            None,
            (),
            catalog_version=contract.catalog_version,
            last_processed_id=last_processed_id,
        )
    elif reset_and_fold_export:
        new_events, new_invalid_event_count, last_processed_id = (
            load_event_batch(
                export_path,
                migration_path,
                contract,
                after_id=0,
            )
        )
        state = fold_events(
            None,
            new_events,
            catalog_version=contract.catalog_version,
            last_processed_id=last_processed_id,
            invalid_event_count=new_invalid_event_count,
        )
    else:
        previous_state: dict[str, Any] | None = None
        if state_path.exists():
            if initialize_state:
                raise InvalidTelemetryError(
                    "incremental telemetry state already exists; "
                    "omit --initialize-state"
                )
            previous_state = migrate_state_schema(
                _load_json_object(
                    state_path,
                    "incremental telemetry state",
                )
            )
            previous_state = migrate_additive_catalog_version(
                previous_state,
                contract.catalog_version,
            )
            validate_state(previous_state, contract.catalog_version)
        elif not initialize_state:
            raise InvalidTelemetryError(
                "incremental telemetry state is missing; "
                "use --initialize-state once or --reset-state to discard history"
            )
        after_id = (
            int(previous_state["cursor"]["last_processed_id"])
            if previous_state is not None
            else 0
        )
        new_events, new_invalid_event_count, last_processed_id = (
            load_event_batch(
                export_path,
                migration_path,
                contract,
                after_id=after_id,
            )
        )
        state = fold_events(
            previous_state,
            new_events,
            catalog_version=contract.catalog_version,
            last_processed_id=last_processed_id,
            invalid_event_count=new_invalid_event_count,
        )
    artifact = build_public_artifact(state)
    validate_state_matches_artifact(state, artifact)
    # Write the checkpoint first. If the public write is interrupted, the
    # next run deterministically regenerates it from this cumulative state.
    write_artifact(state, state_path)
    write_artifact(artifact, output_path)
    return artifact


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(
        description=(
            "Build deterministic public aggregates and incremental state "
            "from a D1 telemetry SQL export."
        )
    )
    parser.add_argument("export", type=Path, help="round_telemetry SQL export")
    parser.add_argument(
        "--migration",
        type=Path,
        default=root / "web/migrations/0001_round_telemetry.sql",
    )
    parser.add_argument(
        "--database",
        type=Path,
        default=root / "web/public/game-data/database.json",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=root / "web/public/game-data/telemetry_data.json",
    )
    parser.add_argument(
        "--state",
        type=Path,
        required=True,
        help="aggregate-only incremental checkpoint",
    )
    parser.add_argument(
        "--initialize-state",
        action="store_true",
        help=(
            "create a missing checkpoint by folding the complete current export; "
            "fails if the checkpoint already exists"
        ),
    )
    parser.add_argument(
        "--reset-state",
        action="store_true",
        help=(
            "explicitly discard cumulative telemetry and advance a new empty "
            "checkpoint past every row in the current export"
        ),
    )
    parser.add_argument(
        "--reset-and-fold-export",
        action="store_true",
        help=(
            "explicitly discard cumulative telemetry and fold every row in "
            "the current export into a fresh checkpoint"
        ),
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    try:
        artifact = build(
            args.export,
            args.database,
            args.output,
            args.state,
            migration_path=args.migration,
            initialize_state=args.initialize_state,
            reset_state=args.reset_state,
            reset_and_fold_export=args.reset_and_fold_export,
        )
    except InvalidTelemetryError as exc:
        print(f"Telemetry build failed: {exc}", file=sys.stderr)
        return 1
    print(
        f"Wrote {args.output} from {artifact['summary']['event_count']} validated "
        f"events ({artifact['summary']['invalid_event_count']} invalid events skipped)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
