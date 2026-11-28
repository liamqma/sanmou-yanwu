"""Tests for the aggregate-only incremental telemetry checkpoint."""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_telemetry_data import (  # noqa: E402
    ARTIFACT_SCHEMA_VERSION,
    InvalidTelemetryError,
    build,
    load_catalog,
    load_event_batch,
    validate_artifact,
)
from telemetry_incremental_state import (  # noqa: E402
    ADDITIVE_CATALOG_VERSION_MIGRATIONS,
    MODEL_VERSION_OTHER_BUCKET,
    SESSION_HLL_REGISTER_COUNT,
    build_public_artifact,
    estimated_session_count,
    fold_events,
    migrate_additive_catalog_version,
    migrate_state_schema,
    validate_public_artifact,
    validate_state,
    validate_state_matches_artifact,
)
from test_build_telemetry_data import (  # noqa: E402
    MIGRATION,
    _event,
    _write_catalog,
    _write_export,
)


def _schema_v1_state(state: dict) -> dict:
    """Wrap a current checkpoint in the retired preference-model schema."""
    legacy = json.loads(json.dumps(state))
    legacy["schema"] = {
        "version": 1,
        "source_event_schema_version": 1,
        "shadow_artifact_schema_version": 3,
        "preference_feature_schema_version": 2,
        "preference_model_semantics_version": 2,
    }
    event_count = legacy["summary"]["event_count"]
    legacy["summary"]["preference_event_count"] = event_count
    legacy["summary"]["preference_model_version_counts"] = (
        {"other": event_count} if event_count else {}
    )
    for row in legacy["rounds"].values():
        row["preference_top_disagreement_count"] = 0
        row["meaningful_preference_disagreement_count"] = 0
        row["player_preference_agreement_count"] = row["event_count"]
        row["meaningful_preference_disagreement_margin_total"] = 0.0
    legacy["preference_model"] = {
        "algorithm": "ftrl-proximal",
        "alpha": 0.1,
        "beta": 1.0,
        "l1": 0.0,
        "l2": 0.05,
        "score_feature_limit": 10.0,
        "minimum_persisted_event_support": 10,
        "update_count": event_count,
        "support": {'["position",0]': 12},
        "z": {'["position",0]': -0.75},
        "n": {'["position",0]': 1.5},
        "evaluation": {
            "event_count": event_count,
            "correct_count": 0,
            "log_loss_sum": 0.0,
            "brier_sum": 0.0,
            "paired_correct_count": 0,
            "calibration_bins": [
                {"count": 0, "confidence_sum": 0.0, "outcome_sum": 0.0}
                for _ in range(10)
            ],
        },
    }
    return legacy


class IncrementalTelemetryStateTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.directory = Path(self.temporary.name)
        (
            self.database_path,
            self.catalog_version,
        ) = _write_catalog(self.directory)
        self.export_path = self.directory / "round_telemetry.sql"
        self.output_path = self.directory / "telemetry_data.json"
        self.state_path = self.directory / "telemetry_state.json"

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def _build(self) -> dict:
        return build(
            self.export_path,
            self.database_path,
            self.output_path,
            state_path=self.state_path,
            initialize_state=not self.state_path.exists(),
        )

    def _load_state(self) -> dict:
        return json.loads(self.state_path.read_text(encoding="utf-8"))

    def test_explicit_initialization_and_replay_are_byte_identical(self) -> None:
        rows = [
            _event(self.catalog_version, suffix=1, round_number=1),
            _event(
                self.catalog_version,
                suffix=2,
                round_number=2,
                chosen_index=1,
            ),
        ]
        _write_export(self.export_path, rows)

        artifact = self._build()
        state_bytes = self.state_path.read_bytes()
        artifact_bytes = self.output_path.read_bytes()
        state = self._load_state()

        self.assertEqual(state["cursor"]["last_processed_id"], 2)
        self.assertEqual(state["summary"]["event_count"], 2)
        self.assertEqual(
            sorted(state["rounds"], key=int),
            [str(number) for number in range(1, 11)],
        )
        self.assertEqual(
            artifact["schema"]["version"],
            ARTIFACT_SCHEMA_VERSION,
        )
        self.assertEqual(artifact["summary"]["estimated_session_count"], 2)
        self.assertNotIn("session_count", artifact["summary"])
        validate_public_artifact(artifact)
        self.assertEqual(
            state["summary"]["recommendation_accepted_count"],
            artifact["summary"]["recommendation_accepted_count"],
        )
        self.assertGreaterEqual(estimated_session_count(state), 1)
        self.assertEqual(
            len(state["summary"]["session_hll"]["registers"]),
            SESSION_HLL_REGISTER_COUNT,
        )

        artifact_again = self._build()
        self.assertEqual(artifact_again, artifact)
        self.assertEqual(self.state_path.read_bytes(), state_bytes)
        self.assertEqual(self.output_path.read_bytes(), artifact_bytes)

    def test_rounds_nine_and_ten_fold_into_ten_round_public_artifact(self) -> None:
        _write_export(
            self.export_path,
            [
                _event(self.catalog_version, suffix=9, round_number=9),
                _event(self.catalog_version, suffix=10, round_number=10),
            ],
        )

        artifact = self._build()
        state = self._load_state()

        self.assertEqual(artifact["schema"]["version"], 6)
        self.assertEqual(len(artifact["rounds"]), 10)
        self.assertEqual(
            (artifact["rounds"][8]["round_type"], artifact["rounds"][8]["event_count"]),
            ("hero", 1),
        )
        self.assertEqual(
            (artifact["rounds"][9]["round_type"], artifact["rounds"][9]["event_count"]),
            ("skill", 1),
        )
        self.assertEqual(state["rounds"]["9"]["event_count"], 1)
        self.assertEqual(state["rounds"]["10"]["event_count"], 1)
        validate_state(state, self.catalog_version)
        validate_public_artifact(artifact)

    def test_missing_state_fails_closed_without_explicit_action(self) -> None:
        _write_export(
            self.export_path,
            [_event(self.catalog_version, suffix=1)],
        )

        with self.assertRaisesRegex(
            InvalidTelemetryError,
            "state is missing",
        ):
            build(
                self.export_path,
                self.database_path,
                self.output_path,
                state_path=self.state_path,
            )

    def test_stateful_build_rejects_frozen_eight_round_export_schema(
        self,
    ) -> None:
        legacy_schema = MIGRATION.read_text(encoding="utf-8").replace(
            '"round_number" BETWEEN 1 AND 10',
            '"round_number" BETWEEN 1 AND 8',
            1,
        )
        _write_export(
            self.export_path,
            [_event(self.catalog_version, suffix=1, round_number=1)],
            legacy_schema,
        )

        with self.assertRaisesRegex(InvalidTelemetryError, "schema mismatch"):
            build(
                self.export_path,
                self.database_path,
                self.output_path,
                state_path=self.state_path,
                initialize_state=True,
            )

    def test_split_batches_preserve_cumulative_public_aggregates(self) -> None:
        rows = [
            _event(
                self.catalog_version,
                suffix=index,
                round_number=(index % 6) + 1,
                chosen_index=index % 3,
            )
            for index in range(1, 31)
        ]
        _write_export(self.export_path, rows)
        contract = load_catalog(self.database_path)
        events, invalid_count, last_id = load_event_batch(
            self.export_path,
            MIGRATION,
            contract,
        )

        one_shot = fold_events(
            None,
            events,
            catalog_version=self.catalog_version,
            last_processed_id=last_id,
            invalid_event_count=invalid_count,
        )
        midpoint = 13
        first = fold_events(
            None,
            events[:midpoint],
            catalog_version=self.catalog_version,
            last_processed_id=events[midpoint - 1]["row_id"],
        )
        split = fold_events(
            first,
            events[midpoint:],
            catalog_version=self.catalog_version,
            last_processed_id=last_id,
        )

        self.assertEqual(split, one_shot)
        self.assertEqual(
            build_public_artifact(split),
            build_public_artifact(one_shot),
        )

    def test_invalid_rows_advance_cursor_once(self) -> None:
        invalid = list(_event(self.catalog_version, suffix=1))
        invalid[9] = "{not-json"
        valid = _event(
            self.catalog_version,
            suffix=2,
            round_number=2,
        )
        _write_export(self.export_path, [tuple(invalid), valid])
        contract = load_catalog(self.database_path)

        events, invalid_count, last_id = load_event_batch(
            self.export_path,
            MIGRATION,
            contract,
        )
        state = fold_events(
            None,
            events,
            catalog_version=self.catalog_version,
            last_processed_id=last_id,
            invalid_event_count=invalid_count,
        )
        replay_events, replay_invalid, replay_last_id = load_event_batch(
            self.export_path,
            MIGRATION,
            contract,
            after_id=state["cursor"]["last_processed_id"],
        )
        replayed = fold_events(
            state,
            replay_events,
            catalog_version=self.catalog_version,
            last_processed_id=replay_last_id,
            invalid_event_count=replay_invalid,
        )

        self.assertEqual(state["cursor"]["last_processed_id"], 2)
        self.assertEqual(state["summary"]["event_count"], 1)
        self.assertEqual(state["summary"]["invalid_event_count"], 1)
        self.assertEqual(replayed, state)

    def test_state_contains_no_raw_or_stable_client_identifiers(self) -> None:
        row = _event(self.catalog_version, suffix=987, round_number=4)
        _write_export(self.export_path, [row])
        self._build()
        serialized = self.state_path.read_text(encoding="utf-8")
        state = self._load_state()

        for forbidden in (
            row[0],
            row[1],
            '"event_id"',
            '"session_id"',
            '"client_ts"',
            '"received_at"',
            '"pool_before"',
            '"offered_sets"',
            '"paired_scores"',
        ):
            self.assertNotIn(forbidden, serialized)
        self.assertEqual(state["rounds"]["4"]["event_count"], 1)

    def test_client_preference_version_never_reaches_checkpoint_or_artifact(
        self,
    ) -> None:
        row = list(_event(self.catalog_version, suffix=1))
        untrusted_version = "preference-v9:deadbeefdeadbeef"
        row[14] = untrusted_version
        row[15] = json.dumps([0.2, 0.3, 0.5])
        _write_export(self.export_path, [tuple(row)])

        artifact = self._build()

        self.assertEqual(artifact["summary"]["event_count"], 1)
        for path in (self.state_path, self.output_path):
            serialized = path.read_text(encoding="utf-8")
            self.assertNotIn(untrusted_version, serialized)
            self.assertNotIn("preference", serialized)

    def test_cumulative_model_versions_are_compacted_without_losing_total(
        self,
    ) -> None:
        rows = [
            _event(
                self.catalog_version,
                suffix=index,
                round_number=(index % 6) + 1,
                model_version=f"{index}:{index:016x}",
            )
            for index in range(1, 34)
        ]
        _write_export(self.export_path, rows)
        contract = load_catalog(self.database_path)
        events, invalid_count, last_id = load_event_batch(
            self.export_path,
            MIGRATION,
            contract,
        )

        state = fold_events(
            None,
            events,
            catalog_version=self.catalog_version,
            last_processed_id=last_id,
            invalid_event_count=invalid_count,
        )
        counts = state["summary"]["model_version_counts"]
        artifact = build_public_artifact(state)

        self.assertEqual(len(counts), 32)
        self.assertEqual(counts[MODEL_VERSION_OTHER_BUCKET], 2)
        self.assertIn("33:0000000000000021", counts)
        self.assertEqual(sum(counts.values()), 33)
        self.assertEqual(
            sum(
                row["event_count"]
                for row in artifact["summary"]["model_versions"]
            ),
            33,
        )
        validate_public_artifact(artifact)

    def test_item_totals_detect_a_truncated_checkpoint_or_artifact(
        self,
    ) -> None:
        _write_export(
            self.export_path,
            [_event(self.catalog_version, suffix=1, round_number=1)],
        )
        self._build()
        state = self._load_state()
        artifact = json.loads(
            self.output_path.read_text(encoding="utf-8")
        )

        state["analytics"]["items"]["hero"].pop(
            next(iter(state["analytics"]["items"]["hero"]))
        )
        with self.assertRaisesRegex(
            InvalidTelemetryError,
            "item totals",
        ):
            validate_state(state)

        artifact["analytics"]["items"]["heroes"].pop()
        with self.assertRaisesRegex(
            InvalidTelemetryError,
            "totals",
        ):
            validate_public_artifact(artifact)

    def test_checkpoint_does_not_depend_on_preexisting_public_output(self) -> None:
        row = list(_event(self.catalog_version, suffix=1))
        row[14] = "preference-v1:0123456789abcdef"
        row[15] = json.dumps([0.2, 0.3, 0.5])
        _write_export(self.export_path, [tuple(row)])
        first_output = self.directory / "first-output.json"
        second_output = self.directory / "second-output.json"
        first_state = self.directory / "first-state.json"
        second_state = self.directory / "second-state.json"
        second_output.write_text(
            json.dumps({"summary": {"event_count": 10}}),
            encoding="utf-8",
        )

        build(
            self.export_path,
            self.database_path,
            first_output,
            state_path=first_state,
            initialize_state=True,
        )
        build(
            self.export_path,
            self.database_path,
            second_output,
            state_path=second_state,
            initialize_state=True,
        )

        self.assertEqual(first_state.read_bytes(), second_state.read_bytes())
        self.assertEqual(first_output.read_bytes(), second_output.read_bytes())

    def test_checkpoint_survives_purge_gaps_and_delete_all(self) -> None:
        initial_rows = [
            _event(self.catalog_version, suffix=1, round_number=1),
            _event(
                self.catalog_version,
                suffix=2,
                round_number=2,
                chosen_index=1,
            ),
        ]
        _write_export(self.export_path, initial_rows, row_ids=[1, 2])
        initial_artifact = self._build()
        self.assertEqual(initial_artifact["summary"]["event_count"], 2)

        new_rows = [
            _event(
                self.catalog_version,
                suffix=5,
                round_number=4,
                chosen_index=1,
            ),
            _event(self.catalog_version, suffix=6, round_number=5),
        ]
        _write_export(self.export_path, new_rows, row_ids=[5, 6])
        cumulative = self._build()
        cumulative_state_bytes = self.state_path.read_bytes()
        cumulative_artifact_bytes = self.output_path.read_bytes()

        self.assertEqual(cumulative["summary"]["event_count"], 4)
        self.assertEqual(self._load_state()["cursor"]["last_processed_id"], 6)

        # A replay containing only already-processed rows and a completely
        # empty post-purge export both regenerate the same cumulative result.
        self._build()
        self.assertEqual(self.state_path.read_bytes(), cumulative_state_bytes)
        self.assertEqual(self.output_path.read_bytes(), cumulative_artifact_bytes)
        _write_export(self.export_path, [])
        after_delete_all = self._build()
        self.assertEqual(after_delete_all, cumulative)

        _write_export(
            self.export_path,
            [_event(self.catalog_version, suffix=9, round_number=6)],
            row_ids=[9],
        )
        after_gap = self._build()
        self.assertEqual(after_gap["summary"]["event_count"], 5)
        self.assertEqual(self._load_state()["cursor"]["last_processed_id"], 9)

    def test_reset_is_explicit_and_skips_existing_raw_rows(self) -> None:
        first_row = _event(self.catalog_version, suffix=1, round_number=1)
        _write_export(self.export_path, [first_row], row_ids=[10])
        self._build()

        incompatible_row = list(
            _event(self.catalog_version, suffix=2, round_number=2)
        )
        incompatible_row[8] = "retired-catalog"
        _write_export(
            self.export_path,
            [first_row, tuple(incompatible_row)],
            row_ids=[10, 11],
        )
        reset_artifact = build(
            self.export_path,
            self.database_path,
            self.output_path,
            state_path=self.state_path,
            reset_state=True,
        )

        self.assertEqual(reset_artifact["summary"]["event_count"], 0)
        self.assertEqual(self._load_state()["cursor"]["last_processed_id"], 11)

        _write_export(
            self.export_path,
            [_event(self.catalog_version, suffix=12, round_number=3)],
            row_ids=[12],
        )
        after_reset = self._build()
        self.assertEqual(after_reset["summary"]["event_count"], 1)
        self.assertEqual(self._load_state()["cursor"]["last_processed_id"], 12)

    def test_reset_and_fold_export_keeps_rows_from_recreated_table(self) -> None:
        _write_export(
            self.export_path,
            [_event(self.catalog_version, suffix=10, round_number=1)],
            row_ids=[10],
        )
        self._build()

        _write_export(
            self.export_path,
            [_event(self.catalog_version, suffix=1, round_number=9)],
            row_ids=[1],
        )
        reset_artifact = build(
            self.export_path,
            self.database_path,
            self.output_path,
            state_path=self.state_path,
            reset_and_fold_export=True,
        )

        self.assertEqual(reset_artifact["summary"]["event_count"], 1)
        self.assertEqual(reset_artifact["rounds"][8]["event_count"], 1)
        self.assertEqual(self._load_state()["cursor"]["last_processed_id"], 1)

    def test_state_projection_is_independent_of_raw_export(self) -> None:
        _write_export(
            self.export_path,
            [_event(self.catalog_version, suffix=1, round_number=1)],
        )
        self._build()
        state = self._load_state()

        self.assertEqual(
            build_public_artifact(state),
            json.loads(self.output_path.read_text(encoding="utf-8")),
        )

    def test_workflow_validation_accepts_a_build_and_detects_drift(self) -> None:
        _write_export(
            self.export_path,
            [_event(self.catalog_version, suffix=1, round_number=1)],
        )
        artifact = self._build()
        state = self._load_state()

        validate_artifact(artifact)
        validate_state(state, artifact["catalog_version"])
        validate_state_matches_artifact(state, artifact)

        drifted = json.loads(json.dumps(artifact))
        drifted["summary"]["invalid_event_count"] += 1
        validate_artifact(drifted)
        with self.assertRaisesRegex(InvalidTelemetryError, "disagrees"):
            validate_state_matches_artifact(state, drifted)

    def test_corrupt_or_incompatible_state_fails_closed(self) -> None:
        _write_export(
            self.export_path,
            [
                _event(
                    self.catalog_version,
                    suffix=index,
                    round_number=1,
                )
                for index in range(1, 16)
            ],
        )
        self._build()
        state = self._load_state()

        corrupt = json.loads(json.dumps(state))
        corrupt["rounds"]["1"]["chosen_position_counts"][0] += 1
        with self.assertRaisesRegex(InvalidTelemetryError, "round 1"):
            validate_state(corrupt, self.catalog_version)

        corrupt_sessions = json.loads(json.dumps(state))
        corrupt_sessions["summary"]["session_hll"]["registers"][0] = 56
        with self.assertRaisesRegex(InvalidTelemetryError, "session estimate"):
            validate_state(corrupt_sessions, self.catalog_version)

        incompatible = json.loads(json.dumps(state))
        incompatible["catalog_version"] = "different"
        with self.assertRaisesRegex(InvalidTelemetryError, "catalog"):
            validate_state(incompatible, self.catalog_version)

        labelled_version = json.loads(json.dumps(state))
        labelled_version["summary"]["model_version_counts"] = {
            "preference-v1:0123456789abcdef": 15
        }
        with self.assertRaisesRegex(InvalidTelemetryError, "version labels"):
            validate_state(labelled_version, self.catalog_version)

    def test_schema_v1_checkpoint_migrates_without_its_preference_model(
        self,
    ) -> None:
        rows = [
            _event(
                self.catalog_version,
                suffix=index,
                round_number=(index % 10) + 1,
                chosen_index=index % 3,
                model_version=f"{(index % 3) + 1}:{index % 3:016x}",
            )
            for index in range(1, 31)
        ]
        _write_export(self.export_path, rows[:20])
        self._build()
        current = self._load_state()
        legacy = _schema_v1_state(current)
        original_legacy = json.loads(json.dumps(legacy))

        migrated = migrate_state_schema(legacy)

        self.assertEqual(migrated, current)
        self.assertEqual(legacy, original_legacy)
        self.assertEqual(migrate_state_schema(migrated), current)

        self.state_path.write_text(json.dumps(legacy), encoding="utf-8")
        _write_export(self.export_path, rows)
        artifact = self._build()

        contract = load_catalog(self.database_path)
        events, invalid_count, last_id = load_event_batch(
            self.export_path,
            MIGRATION,
            contract,
            after_id=current["cursor"]["last_processed_id"],
        )
        expected = fold_events(
            current,
            events,
            catalog_version=self.catalog_version,
            last_processed_id=last_id,
            invalid_event_count=invalid_count,
        )
        self.assertEqual(len(events), 10)
        self.assertEqual(self._load_state(), expected)
        self.assertEqual(artifact, build_public_artifact(expected))
        self.assertEqual(artifact["summary"]["event_count"], 30)
        self.assertNotIn(
            "preference",
            self.state_path.read_text(encoding="utf-8"),
        )

    def test_unknown_or_malformed_state_schemas_fail_closed(self) -> None:
        _write_export(
            self.export_path,
            [_event(self.catalog_version, suffix=1, round_number=1)],
        )
        self._build()
        current = self._load_state()

        def future_version(candidate: dict) -> None:
            candidate["schema"]["version"] = 3

        def retired_schema_on_current_shape(candidate: dict) -> None:
            candidate["schema"] = _schema_v1_state(current)["schema"]

        def current_schema_on_retired_shape(candidate: dict) -> None:
            candidate.update(_schema_v1_state(current))
            candidate["schema"] = current["schema"]

        def unknown_retired_model_schema(candidate: dict) -> None:
            candidate.update(_schema_v1_state(current))
            candidate["schema"]["preference_feature_schema_version"] = 1

        def retired_shape_without_model(candidate: dict) -> None:
            candidate.update(_schema_v1_state(current))
            del candidate["preference_model"]

        def retired_shape_without_round_field(candidate: dict) -> None:
            candidate.update(_schema_v1_state(current))
            del candidate["rounds"]["1"]["player_preference_agreement_count"]

        def retired_shape_without_summary_field(candidate: dict) -> None:
            candidate.update(_schema_v1_state(current))
            del candidate["summary"]["preference_event_count"]

        def retired_shape_with_unknown_field(candidate: dict) -> None:
            candidate.update(_schema_v1_state(current))
            candidate["summary"]["unknown_count"] = 0

        def retired_shape_with_inconsistent_totals(candidate: dict) -> None:
            candidate.update(_schema_v1_state(current))
            candidate["summary"]["event_count"] += 1

        for mutate in (
            future_version,
            retired_schema_on_current_shape,
            current_schema_on_retired_shape,
            unknown_retired_model_schema,
            retired_shape_without_model,
            retired_shape_without_round_field,
            retired_shape_without_summary_field,
            retired_shape_with_unknown_field,
            retired_shape_with_inconsistent_totals,
        ):
            with self.subTest(mutation=mutate.__name__):
                candidate = json.loads(json.dumps(current))
                mutate(candidate)
                with self.assertRaises(InvalidTelemetryError):
                    migrate_state_schema(candidate)
                self.state_path.write_text(
                    json.dumps(candidate),
                    encoding="utf-8",
                )
                rejected_bytes = self.state_path.read_bytes()
                published_bytes = self.output_path.read_bytes()
                with self.assertRaises(InvalidTelemetryError):
                    self._build()
                self.assertEqual(self.state_path.read_bytes(), rejected_bytes)
                self.assertEqual(self.output_path.read_bytes(), published_bytes)

        for not_a_checkpoint in (None, [], "state"):
            with self.subTest(value=not_a_checkpoint):
                with self.assertRaises(InvalidTelemetryError):
                    migrate_state_schema(not_a_checkpoint)

    def test_allowlisted_catalog_migration_preserves_the_entire_checkpoint(
        self,
    ) -> None:
        predecessor = "975e9b7727fc"
        successor = "6327a2e0643c"
        self.assertEqual(
            ADDITIVE_CATALOG_VERSION_MIGRATIONS,
            frozenset(
                {
                    (predecessor, successor),
                    ("6327a2e0643c", "ed3db0590240"),
                    ("ed3db0590240", "cb0948fb0edf"),
                    ("cb0948fb0edf", "6803e1bfb4ca"),
                }
            ),
        )
        _write_export(
            self.export_path,
            [
                _event(self.catalog_version, suffix=1, round_number=1),
                _event(
                    self.catalog_version,
                    suffix=2,
                    round_number=2,
                    chosen_index=1,
                ),
            ],
        )
        self._build()
        state = self._load_state()
        state["catalog_version"] = predecessor
        original = json.loads(json.dumps(state))

        migrated = migrate_additive_catalog_version(state, successor)

        expected = json.loads(json.dumps(original))
        expected["catalog_version"] = successor
        self.assertEqual(migrated, expected)
        self.assertEqual(state, original)
        validate_state(migrated, successor)

        with self.assertRaisesRegex(InvalidTelemetryError, "catalog"):
            migrate_additive_catalog_version(original, "unrelated-successor")
        unrelated_predecessor = json.loads(json.dumps(original))
        unrelated_predecessor["catalog_version"] = "unrelated-predecessor"
        with self.assertRaisesRegex(InvalidTelemetryError, "catalog"):
            migrate_additive_catalog_version(
                unrelated_predecessor,
                successor,
            )

    def test_stateful_build_applies_the_production_catalog_migration(self) -> None:
        predecessor = "cb0948fb0edf"
        successor = "6803e1bfb4ca"
        production_database = (
            Path(__file__).resolve().parent.parent
            / "web/public/game-data/database.json"
        )
        self.assertEqual(
            load_catalog(production_database).catalog_version,
            successor,
        )
        # Removing exactly the S18 additions must recover the predecessor's
        # availability contract: no existing identity/season/signature changed.
        prior_database = json.loads(production_database.read_text(encoding="utf-8"))
        for hero in ("南华老仙", "蒋钦2"):
            del prior_database["heroes"][hero]
        for skill in ("太平授道", "横江破阵", "筹策夺锋", "久砺成锋"):
            del prior_database["skills"][skill]
        prior_path = self.directory / "pre-s18-database.json"
        prior_path.write_text(json.dumps(prior_database), encoding="utf-8")
        self.assertEqual(load_catalog(prior_path).catalog_version, predecessor)
        rows = [
            _event(self.catalog_version, suffix=1, round_number=1),
            _event(
                self.catalog_version,
                suffix=2,
                round_number=2,
                chosen_index=1,
            ),
        ]
        _write_export(self.export_path, rows)
        self._build()
        state = self._load_state()
        state["catalog_version"] = predecessor
        self.state_path.write_text(json.dumps(state), encoding="utf-8")
        expected = json.loads(json.dumps(state))
        expected["catalog_version"] = successor

        artifact = build(
            self.export_path,
            production_database,
            self.output_path,
            state_path=self.state_path,
        )

        self.assertEqual(self._load_state(), expected)
        self.assertEqual(artifact["catalog_version"], successor)
        self.assertEqual(artifact["summary"]["event_count"], 2)
        self.assertEqual(artifact["summary"]["invalid_event_count"], 0)

    def test_cursor_regression_and_out_of_order_events_fail(self) -> None:
        rows = [
            _event(self.catalog_version, suffix=1),
            _event(self.catalog_version, suffix=2, round_number=2),
        ]
        _write_export(self.export_path, rows)
        contract = load_catalog(self.database_path)
        events, invalid_count, last_id = load_event_batch(
            self.export_path,
            MIGRATION,
            contract,
        )
        state = fold_events(
            None,
            events,
            catalog_version=self.catalog_version,
            last_processed_id=last_id,
            invalid_event_count=invalid_count,
        )

        with self.assertRaisesRegex(InvalidTelemetryError, "behind"):
            fold_events(
                state,
                [],
                catalog_version=self.catalog_version,
                last_processed_id=last_id - 1,
            )
        with self.assertRaisesRegex(InvalidTelemetryError, "ID-ordered"):
            fold_events(
                None,
                reversed(events),
                catalog_version=self.catalog_version,
                last_processed_id=last_id,
            )

    def test_state_path_cannot_overwrite_build_inputs_or_public_output(self) -> None:
        _write_export(
            self.export_path,
            [_event(self.catalog_version, suffix=1)],
        )

        for conflicting_path in (self.export_path, self.output_path):
            with self.subTest(path=conflicting_path.name):
                with self.assertRaisesRegex(
                    InvalidTelemetryError,
                    "must not overwrite",
                ):
                    build(
                        self.export_path,
                        self.database_path,
                        self.output_path,
                        state_path=conflicting_path,
                    )


if __name__ == "__main__":
    unittest.main()
