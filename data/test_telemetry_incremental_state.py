from __future__ import annotations

import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_telemetry_data import (  # noqa: E402
    InvalidTelemetryError,
    build,
    load_catalog,
    main,
    validate_artifact,
)
from telemetry_incremental_state import (  # noqa: E402
    ADDITIVE_CATALOG_VERSION_MIGRATIONS,
    INCREMENTAL_ARTIFACT_SCHEMA_VERSION,
    SESSION_HLL_REGISTER_COUNT,
    build_public_artifact,
    estimated_session_count,
    online_model_snapshot,
    validate_public_artifact,
    validate_state,
)
from test_build_telemetry_data import (  # noqa: E402
    MIGRATION,
    MODEL_VERSION,
    ROOT,
    _event,
    _write_catalog,
    _write_export,
)

LINEUP_MODEL_VERSION = "9:0000000000000001"
ROUND_OFFERS = {
    1: ("hero", 3),
    2: ("skill", 3),
    3: ("skill", 3),
    4: ("hero", 3),
    5: ("skill", 3),
    6: ("skill", 3),
    7: ("hero", 2),
    8: ("skill", 3),
    9: ("hero", 2),
    10: ("skill", 3),
}


def _run(arguments: list[object]) -> tuple[int, str]:
    printed = io.StringIO()
    with (
        contextlib.redirect_stdout(printed),
        contextlib.redirect_stderr(printed),
    ):
        exit_code = main([str(argument) for argument in arguments])
    return exit_code, printed.getvalue()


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
            INCREMENTAL_ARTIFACT_SCHEMA_VERSION,
        )
        self.assertEqual(artifact["summary"]["estimated_session_count"], 2)
        self.assertNotIn("session_count", artifact["summary"])
        self.assertEqual(
            artifact["preference_model"]["status"],
            "insufficient_evidence",
        )
        self.assertIsNone(artifact["preference_model"]["version"])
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

        self.assertEqual(artifact["schema"]["version"], 5)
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

    def test_weekly_build_keeps_season_counts_after_purge_without_relabelling_old_picks(self) -> None:
        database = json.loads(self.database_path.read_text(encoding="utf-8"))
        database["skills"]["i"]["season"] = 3
        self.database_path.write_text(json.dumps(database), encoding="utf-8")
        catalog = load_catalog(self.database_path).catalog_version
        arguments = [
            self.export_path,
            "--database", self.database_path,
            "--output", self.output_path,
            "--state", self.state_path,
        ]

        def pick(index: int, season: object) -> tuple:
            row = list(_event(catalog, suffix=index))
            row[9] = json.dumps({**json.loads(row[9]), "season": season})
            return tuple(row)

        _write_export(self.export_path, [_event(catalog, suffix=1)])
        self.assertEqual(_run([*arguments, "--initialize-state"])[0], 0)
        self.assertNotIn("season_counts", self._load_state()["summary"])
        _write_export(
            self.export_path,
            [pick(2, 1), pick(3, 3), pick(4, 3)],
            row_ids=[2, 3, 4],
        )
        self.assertEqual(_run(arguments)[0], 0)
        self.assertEqual(
            self._load_state()["summary"]["season_counts"],
            {"unknown": 1, "1": 1, "3": 2},
        )
        invalid = [None, True, "2", 1.5, 0, -1, 4]
        rows = [
            _event(catalog, suffix=5),
            pick(6, 2),
            *(pick(index, season) for index, season in enumerate(invalid, start=7)),
        ]
        _write_export(self.export_path, rows, row_ids=list(range(5, 5 + len(rows))))
        self.assertEqual(_run(arguments)[0], 0)
        state = self._load_state()
        self.assertEqual(
            state["summary"]["season_counts"],
            {"unknown": 2, "1": 1, "2": 1, "3": 2},
        )
        public = json.loads(self.output_path.read_text(encoding="utf-8"))
        self.assertEqual(public["summary"]["event_count"], 6)
        self.assertEqual(public["summary"]["invalid_event_count"], len(invalid))
        self.assertNotIn("season_counts", public["summary"])
        self.assertEqual(_run(arguments)[0], 0)
        self.assertEqual(self._load_state(), state)

        for counts in ({"1": 5}, {"01": 6}, {"1": True}, {"invalid": 6}):
            with self.subTest(counts=counts):
                state["summary"]["season_counts"] = counts
                self.state_path.write_text(json.dumps(state), encoding="utf-8")
                code, message = _run(arguments)
                self.assertEqual(code, 1)
                self.assertIn("season counts", message)

    def test_every_round_is_accepted_only_in_its_own_shape(self) -> None:
        cards = {"hero": "ABCDEFGHI", "skill": "abcdefghi"}
        for round_number, (kind, size) in ROUND_OFFERS.items():
            other_kind = "skill" if kind == "hero" else "hero"
            for offered_kind, offered_size, round_type, accepted in (
                (kind, size, kind, True),
                (kind, 5 - size, kind, False),
                (other_kind, size, kind, False),
                (other_kind, size, other_kind, False),
            ):
                with self.subTest(
                    round_number=round_number,
                    offered_kind=offered_kind,
                    offered_size=offered_size,
                    round_type=round_type,
                ):
                    row = list(
                        _event(self.catalog_version, round_number=round_number)
                    )
                    row[5] = round_type
                    row[10] = json.dumps(
                        [
                            list(cards[offered_kind][start : start + offered_size])
                            for start in range(0, 3 * offered_size, offered_size)
                        ]
                    )
                    _write_export(self.export_path, [tuple(row)])
                    self.state_path.unlink(missing_ok=True)

                    artifact = self._build()

                    self.assertEqual(
                        (
                            artifact["summary"]["event_count"],
                            artifact["summary"]["invalid_event_count"],
                        ),
                        (1, 0) if accepted else (0, 1),
                    )
                    published = artifact["rounds"][round_number - 1]
                    self.assertEqual(
                        (published["round_type"], published["event_count"]),
                        (kind, int(accepted)),
                    )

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
        self.assertEqual(state["preference_model"]["support"], {})
        self.assertEqual(state["preference_model"]["z"], {})
        self.assertEqual(state["preference_model"]["n"], {})
        self.assertEqual(
            state["preference_model"]["evaluation"]["event_count"],
            0,
        )
        self.assertEqual(
            state["rounds"]["4"]["preference_top_disagreement_count"],
            0,
        )

    def test_command_prints_no_row_and_no_identifier(self) -> None:
        quarantined = list(
            _event(self.catalog_version, suffix=734051900002, round_number=2)
        )
        quarantined[7] = "model-7340527"
        original = list(
            _event(self.catalog_version, suffix=734051900003, round_number=3)
        )
        original[0] = "abcdefab-7340-4533-8def-abcdefabcdef"
        duplicate = list(
            _event(self.catalog_version, suffix=734051900004, round_number=4)
        )
        duplicate[0] = original[0].upper()
        rows = [
            _event(self.catalog_version, suffix=734051900001, round_number=1),
            tuple(quarantined),
            tuple(original),
            tuple(duplicate),
        ]
        row_ids = [7_340_519, 7_340_527, 7_340_533, 7_340_541]
        arguments = [
            self.export_path,
            "--database",
            self.database_path,
            "--output",
            self.output_path,
            "--state",
            self.state_path,
        ]

        _write_export(self.export_path, rows[:2], row_ids=row_ids[:2])
        built, printed = _run([*arguments, "--initialize-state"])
        summary = json.loads(self.output_path.read_text(encoding="utf-8"))[
            "summary"
        ]
        _write_export(self.export_path, rows, row_ids=row_ids)
        refused, complaint = _run(arguments)

        self.assertEqual((built, refused), (0, 1))
        self.assertEqual(
            (summary["event_count"], summary["invalid_event_count"]),
            (1, 1),
        )
        self.assertIn("duplicate event_id", complaint)
        public = printed + complaint
        for private in (
            *(str(row_id) for row_id in row_ids),
            *(f"{row_id:,}" for row_id in row_ids),
            *(
                value
                for row in rows
                for value in (row[0], row[1], row[2], row[9], row[10])
            ),
            quarantined[7],
        ):
            self.assertNotIn(private, public)

        export = self.export_path.read_text(encoding="utf-8")
        self.export_path.write_text(
            export[: export.rindex(rows[-1][1]) + 30],
            encoding="utf-8",
        )
        self.assertEqual(
            _run(arguments),
            (1, "Telemetry build failed: D1 export is not valid SQLite SQL\n"),
        )

    def test_optimizer_state_waits_for_ten_event_support(self) -> None:
        nine_rows = [
            _event(
                self.catalog_version,
                suffix=index,
                round_number=1,
                chosen_index=index % 3,
            )
            for index in range(1, 10)
        ]
        _write_export(self.export_path, nine_rows)
        self._build()
        below_threshold = self._load_state()["preference_model"]

        self.assertEqual(below_threshold["support"], {})
        self.assertEqual(below_threshold["z"], {})
        self.assertEqual(below_threshold["n"], {})

        ten_rows = [
            *nine_rows,
            _event(
                self.catalog_version,
                suffix=10,
                round_number=1,
                chosen_index=1,
            ),
        ]
        _write_export(self.export_path, ten_rows)
        self.state_path.unlink()
        self._build()
        at_threshold = self._load_state()["preference_model"]

        self.assertEqual(at_threshold["minimum_persisted_event_support"], 10)
        self.assertTrue(at_threshold["support"])
        self.assertEqual(set(at_threshold["support"]), set(at_threshold["z"]))
        self.assertEqual(set(at_threshold["support"]), set(at_threshold["n"]))

        persisted_optimizer = {
            field: dict(at_threshold[field])
            for field in ("support", "z", "n")
        }
        persisted_evaluation = json.loads(
            json.dumps(at_threshold["evaluation"])
        )
        persisted_round_shadow = {
            field: self._load_state()["rounds"]["1"][field]
            for field in (
                "preference_top_disagreement_count",
                "meaningful_preference_disagreement_count",
                "player_preference_agreement_count",
                "meaningful_preference_disagreement_margin_total",
            )
        }
        eleven_rows = [
            *ten_rows,
            _event(
                self.catalog_version,
                suffix=11,
                round_number=1,
                chosen_index=2,
            ),
        ]
        _write_export(self.export_path, eleven_rows)
        self._build()
        after_private_delta = self._load_state()["preference_model"]

        for field, expected in persisted_optimizer.items():
            self.assertEqual(after_private_delta[field], expected)
        self.assertEqual(
            after_private_delta["evaluation"],
            persisted_evaluation,
        )
        state_after_private_delta = self._load_state()
        for field, expected in persisted_round_shadow.items():
            self.assertEqual(
                state_after_private_delta["rounds"]["1"][field],
                expected,
            )

        twenty_one_rows = [
            *eleven_rows,
            *(
                _event(
                    self.catalog_version,
                    suffix=index,
                    round_number=1,
                    chosen_index=index % 3,
                )
                for index in range(12, 22)
            ),
        ]
        _write_export(self.export_path, twenty_one_rows)
        self._build()
        after_ten_event_delta = self._load_state()["preference_model"]

        self.assertEqual(
            after_ten_event_delta["support"],
            {feature_id: 20 for feature_id in persisted_optimizer["support"]},
        )
        self.assertNotEqual(
            after_ten_event_delta["z"],
            persisted_optimizer["z"],
        )

    def test_fewer_than_ten_observations_are_flagged_and_still_counted(
        self,
    ) -> None:
        rows = []
        for index in range(1, 10):
            row = list(
                _event(self.catalog_version, suffix=index, round_number=1)
            )
            row[11] = json.dumps([9.0, 2.0, 1.0])
            rows.append(tuple(row))
        rows.extend(
            _event(
                self.catalog_version,
                suffix=index,
                round_number=2,
                chosen_index=1,
            )
            for index in range(10, 20)
        )
        _write_export(self.export_path, rows)

        artifact = self._build()

        self.assertEqual(artifact["analytics"]["minimum_rate_support"], 10)
        self.assertEqual(
            [
                (
                    row["event_count"],
                    row["recommendation_accepted_count"],
                    row["rate_suppressed"],
                )
                for row in artifact["rounds"][:2]
            ],
            [(9, 9, True), (10, 0, False)],
        )
        self.assertEqual(
            artifact["analytics"]["items"]["heroes"],
            [
                {
                    "name": name,
                    "offer_count": 9,
                    "opportunity_count": 9,
                    "picked_count": 9 if name in "ABC" else 0,
                    "rate_suppressed": True,
                }
                for name in "ABCDEFGHI"
            ],
        )
        self.assertEqual(
            artifact["analytics"]["items"]["skills"],
            [
                {
                    "name": name,
                    "offer_count": 10,
                    "opportunity_count": 10,
                    "picked_count": 10 if name in "def" else 0,
                    "rate_suppressed": False,
                }
                for name in "abcdefghi"
            ],
        )
        self.assertEqual(
            [
                (row["key"], row["event_count"], row["rate_suppressed"])
                for row in artifact["analytics"]["score_margins"]
            ],
            [
                ("tie", 0, True),
                ("0_to_1", 10, False),
                ("1_to_3", 0, True),
                ("over_3", 9, True),
            ],
        )

    def test_average_disagreement_margin_needs_ten_meaningful_disagreements(
        self,
    ) -> None:
        rows = [
            _event(
                self.catalog_version,
                suffix=index,
                round_number=(index % 6) + 1,
                chosen_index=0 if index % 4 == 0 else 1,
            )
            for index in range(1, 241)
        ]
        for index in range(241, 253):
            row = list(
                _event(
                    self.catalog_version,
                    suffix=index,
                    round_number=8,
                    chosen_index=1,
                )
            )
            if index > 245:
                row[11] = json.dumps([2.0, 3.0, 1.0])
                row[12] = 1
            rows.append(tuple(row))
        _write_export(self.export_path, rows)

        artifact = self._build()

        self.assertEqual(artifact["preference_model"]["status"], "ready")
        for published in artifact["rounds"][:6]:
            self.assertGreaterEqual(
                published["meaningful_preference_disagreement_count"],
                10,
            )
            self.assertGreaterEqual(
                published["average_meaningful_preference_disagreement_margin"],
                0.1,
            )
        round_eight = artifact["rounds"][7]
        self.assertEqual(round_eight["event_count"], 12)
        self.assertEqual(
            round_eight["meaningful_preference_disagreement_count"],
            5,
        )
        self.assertIsNone(
            round_eight["average_meaningful_preference_disagreement_margin"]
        )

    def test_unrecognized_preference_version_is_compacted_to_other(self) -> None:
        row = list(_event(self.catalog_version, suffix=1))
        untrusted_version = "preference-v9:deadbeefdeadbeef"
        row[14] = untrusted_version
        row[15] = json.dumps([0.2, 0.3, 0.5])
        _write_export(self.export_path, [tuple(row)])

        self._build()
        state = self._load_state()
        serialized = self.state_path.read_text(encoding="utf-8")

        self.assertNotIn(untrusted_version, serialized)
        self.assertEqual(
            state["summary"]["preference_model_version_counts"],
            {"other": 1},
        )

    def test_version_labels_are_capped_at_thirty_two_with_an_other_bucket(
        self,
    ) -> None:
        labels = [f"2:{number:016x}" for number in range(1, 41)]
        rows = []
        for number, label in enumerate(labels, start=1):
            for _ in range(5 if number == 1 else 2 if number < 32 else 1):
                row = list(
                    _event(
                        self.catalog_version,
                        suffix=len(rows) + 1,
                        model_version=label,
                    )
                )
                row[14] = f"preference-v1:{number:016x}"
                row[15] = json.dumps([0.2, 0.3, 0.5])
                rows.append(tuple(row))
        _write_export(self.export_path, rows)

        artifact = self._build()

        versions = {
            row["version"]: row["event_count"]
            for row in artifact["summary"]["model_versions"]
        }
        self.assertEqual(len(versions), 32)
        self.assertIn("other", versions)
        self.assertLessEqual(set(versions) - {"other"}, set(labels))
        self.assertEqual(versions[labels[0]], 5)
        self.assertEqual(sum(versions.values()), len(rows))
        self.assertEqual(
            artifact["summary"]["preference_model_versions"],
            [{"version": "other", "event_count": len(rows)}],
        )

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
            json.dumps(
                {
                    "summary": {
                        "preference_model_versions": [
                            {
                                "version": row[14],
                                "event_count": 10,
                            }
                        ]
                    }
                }
            ),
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

    def test_checkpoint_is_written_before_the_public_file(self) -> None:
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
        unwritable_output = self.directory / "unwritable-output"
        unwritable_output.mkdir()
        uninterrupted_state = self.directory / "uninterrupted-state.json"
        uninterrupted_output = self.directory / "uninterrupted-output.json"
        build(
            self.export_path,
            self.database_path,
            uninterrupted_output,
            state_path=uninterrupted_state,
            initialize_state=True,
        )

        with self.assertRaises((OSError, InvalidTelemetryError)):
            build(
                self.export_path,
                self.database_path,
                unwritable_output,
                state_path=self.state_path,
                initialize_state=True,
            )

        self.assertTrue(self.state_path.exists())
        self.assertEqual(
            self.state_path.read_bytes(),
            uninterrupted_state.read_bytes(),
        )

        self._build()

        self.assertEqual(
            self.output_path.read_bytes(),
            uninterrupted_output.read_bytes(),
        )
        self.assertEqual(
            self.state_path.read_bytes(),
            uninterrupted_state.read_bytes(),
        )

    def test_online_model_preview_is_finite_and_versioned(self) -> None:
        rows = [
            _event(
                self.catalog_version,
                suffix=index,
                round_number=1,
                chosen_index=0 if index % 3 else 1,
            )
            for index in range(1, 16)
        ]
        _write_export(self.export_path, rows)
        self._build()

        preview = online_model_snapshot(self._load_state())

        self.assertEqual(preview["algorithm"], "ftrl-proximal")
        self.assertEqual(preview["evaluation"]["method"], "prequential")
        self.assertEqual(preview["evaluation"]["event_count"], len(rows))
        self.assertRegex(
            preview["version"],
            r"^preference-v2:[0-9a-f]{16}$",
        )
        self.assertTrue(preview["weights"])
        self.assertEqual(set(preview["weights"]), set(preview["support"]))

    def test_public_model_uses_v2_online_contract_after_quality_gate(self) -> None:
        rows = [
            _event(
                self.catalog_version,
                suffix=index,
                round_number=(index % 6) + 1,
                chosen_index=1 if index % 4 == 0 else 0,
            )
            for index in range(1, 241)
        ]
        _write_export(self.export_path, rows)

        artifact = self._build()
        model = artifact["preference_model"]

        self.assertEqual(model["status"], "ready")
        self.assertEqual(model["feature_schema_version"], 2)
        self.assertEqual(model["semantics_version"], 2)
        self.assertEqual(model["algorithm"], "ftrl-proximal")
        self.assertRegex(model["version"], r"^preference-v2:[0-9a-f]{16}$")
        self.assertTrue(model["weights"])
        self.assertEqual(set(model["weights"]), set(model["support"]))
        self.assertGreaterEqual(model["evaluation"]["event_count"], 36)
        self.assertLessEqual(
            model["evaluation"]["log_loss"],
            model["evaluation"]["uniform_log_loss"] - 0.01,
        )
        self.assertTrue(
            all(
                row["preference_top_disagreement_count"] is not None
                for row in artifact["rounds"]
            )
        )
        validate_public_artifact(artifact)

        current_round_ten = json.loads(json.dumps(artifact))
        current_round_ten["preference_model"]["weights"] = {
            '["round_score",10]': 0.5
        }
        current_round_ten["preference_model"]["support"] = {
            '["round_score",10]': 30
        }
        validate_artifact(current_round_ten)

        frozen_round_eight = json.loads(json.dumps(artifact))
        frozen_round_eight["schema"]["version"] = 4
        frozen_round_eight["rounds"] = frozen_round_eight["rounds"][:8]
        frozen_round_eight["preference_model"]["weights"] = {
            '["round_score",8]': 0.5
        }
        frozen_round_eight["preference_model"]["support"] = {
            '["round_score",8]': 30
        }
        validate_artifact(frozen_round_eight)

        frozen_round_nine = json.loads(json.dumps(frozen_round_eight))
        frozen_round_nine["preference_model"]["weights"] = {
            '["round_score",9]': 0.5
        }
        frozen_round_nine["preference_model"]["support"] = {
            '["round_score",9]': 30
        }
        with self.assertRaisesRegex(InvalidTelemetryError, "schema-v4"):
            validate_artifact(frozen_round_nine)

    def test_the_recommender_score_stays_out_of_the_model(self) -> None:
        rows = [
            _event(
                self.catalog_version,
                suffix=index,
                round_number=(index % 6) + 1,
                chosen_index=1 if index % 4 == 0 else 0,
                model_version=LINEUP_MODEL_VERSION if index % 2 else MODEL_VERSION,
            )
            for index in range(1, 241)
        ]
        _write_export(self.export_path, rows)

        artifact = self._build()
        state = self._load_state()

        model = artifact["preference_model"]
        self.assertEqual(model["status"], "ready")
        for feature_id in (
            *state["preference_model"]["support"],
            *model["weights"],
        ):
            self.assertIn(
                json.loads(feature_id)[0],
                {"position", "item", "pool_item"},
            )
        validate_public_artifact(artifact)
        margins = state["analytics"]["score_margins"]
        self.assertEqual(margins["0_to_1"]["event_count"], 120)
        self.assertEqual(margins["1_to_3"]["event_count"], 120)

    def test_events_recorded_under_an_earlier_additive_catalog_are_kept(
        self,
    ) -> None:
        _write_export(
            self.export_path,
            [
                _event("earlier", suffix=1, round_number=1),
                _event("unrelated", suffix=2, round_number=2),
                _event(self.catalog_version, suffix=3, round_number=3),
            ],
        )
        with mock.patch(
            "telemetry_incremental_state.ADDITIVE_CATALOG_VERSION_MIGRATIONS",
            frozenset(
                {
                    ("earliest", "earlier"),
                    ("earlier", self.catalog_version),
                }
            ),
        ):
            artifact = self._build()

        self.assertEqual(artifact["summary"]["event_count"], 2)
        self.assertEqual(artifact["summary"]["invalid_event_count"], 1)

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
        corrupt["preference_model"]["n"][next(iter(corrupt["preference_model"]["n"]))] = -1
        with self.assertRaisesRegex(InvalidTelemetryError, "optimizer n"):
            validate_state(corrupt, self.catalog_version)

        incompatible = json.loads(json.dumps(state))
        incompatible["catalog_version"] = "different"
        with self.assertRaisesRegex(InvalidTelemetryError, "catalog"):
            validate_state(incompatible, self.catalog_version)

        labelled_version = json.loads(json.dumps(state))
        labelled_version["summary"]["preference_model_version_counts"] = {
            "preference-v1:0123456789abcdef": 1
        }
        labelled_version["summary"]["preference_event_count"] = 1
        with self.assertRaisesRegex(InvalidTelemetryError, "version labels"):
            validate_state(labelled_version, self.catalog_version)

    def test_checkpoint_of_another_schema_or_format_version_is_refused(
        self,
    ) -> None:
        _write_export(
            self.export_path,
            [_event(self.catalog_version, suffix=1)],
        )
        self._build()
        state = self._load_state()
        published = self.output_path.read_bytes()

        for field, supported in sorted(state["schema"].items()):
            for unsupported in (supported - 1, supported + 1):
                with self.subTest(field=field, version=unsupported):
                    checkpoint = json.loads(json.dumps(state))
                    checkpoint["schema"][field] = unsupported
                    self.state_path.write_text(
                        json.dumps(checkpoint),
                        encoding="utf-8",
                    )
                    refused = self.state_path.read_bytes()

                    with self.assertRaisesRegex(
                        InvalidTelemetryError,
                        "schema is incompatible",
                    ):
                        build(
                            self.export_path,
                            self.database_path,
                            self.output_path,
                            state_path=self.state_path,
                        )

                    self.assertEqual(self.state_path.read_bytes(), refused)
                    self.assertEqual(self.output_path.read_bytes(), published)

    def test_checkpoint_of_an_unlisted_catalog_is_refused_until_a_reset(
        self,
    ) -> None:
        _write_export(
            self.export_path,
            [
                _event(self.catalog_version, suffix=1, round_number=1),
                _event(self.catalog_version, suffix=2, round_number=2),
            ],
        )
        self._build()
        state = self._load_state()
        state["catalog_version"] = "unlisted-catalog"
        self.state_path.write_text(json.dumps(state), encoding="utf-8")
        refused = self.state_path.read_bytes()
        published = self.output_path.read_bytes()

        with self.assertRaisesRegex(
            InvalidTelemetryError,
            "catalog is incompatible",
        ):
            build(
                self.export_path,
                self.database_path,
                self.output_path,
                state_path=self.state_path,
            )

        self.assertEqual(self.state_path.read_bytes(), refused)
        self.assertEqual(self.output_path.read_bytes(), published)

        for reset, event_count in (
            ("reset_state", 0),
            ("reset_and_fold_export", 2),
        ):
            with self.subTest(reset=reset):
                self.state_path.write_bytes(refused)

                artifact = build(
                    self.export_path,
                    self.database_path,
                    self.output_path,
                    state_path=self.state_path,
                    **{reset: True},
                )

                self.assertEqual(artifact["catalog_version"], self.catalog_version)
                self.assertEqual(artifact["summary"]["event_count"], event_count)
                self.assertEqual(
                    self._load_state()["catalog_version"],
                    self.catalog_version,
                )
                self.assertEqual(
                    self._load_state()["cursor"]["last_processed_id"],
                    2,
                )

    def test_stateful_build_applies_the_production_catalog_migration(self) -> None:
        production_database = (
            Path(__file__).resolve().parent.parent
            / "web/public/game-data/database.json"
        )
        successor = load_catalog(production_database).catalog_version
        prior_database = json.loads(production_database.read_text(encoding="utf-8"))
        newest_season = max(
            card["season"]
            for family in ("heroes", "skills")
            for card in prior_database[family].values()
        )
        for family in ("heroes", "skills"):
            prior_database[family] = {
                name: card
                for name, card in prior_database[family].items()
                if card["season"] != newest_season
            }
        prior_path = self.directory / "previous-season-database.json"
        prior_path.write_text(json.dumps(prior_database), encoding="utf-8")
        predecessor = load_catalog(prior_path).catalog_version
        self.assertIn(
            (predecessor, successor),
            ADDITIVE_CATALOG_VERSION_MIGRATIONS,
        )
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

    def test_committed_checkpoint_and_public_file_are_what_the_builder_writes(
        self,
    ) -> None:
        committed_state = ROOT / "data/telemetry_state.json"
        committed_output = ROOT / "web/public/game-data/telemetry_data.json"
        self.state_path.write_bytes(committed_state.read_bytes())

        exit_code, _ = _run(
            [
                MIGRATION,
                "--state",
                self.state_path,
                "--output",
                self.output_path,
            ]
        )

        self.assertEqual(exit_code, 0)
        self.assertEqual(
            self.state_path.read_bytes(),
            committed_state.read_bytes(),
        )
        self.assertEqual(
            self.output_path.read_bytes(),
            committed_output.read_bytes(),
        )


if __name__ == "__main__":
    unittest.main()
