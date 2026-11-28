"""Tests for safe D1 AUTOINCREMENT migration and bounded retention."""
from __future__ import annotations

import contextlib
import io
import json
import sqlite3
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))

from telemetry_incremental_state import fold_events, new_state  # noqa: E402
from test_telemetry_incremental_state import _schema_v1_state  # noqa: E402
from telemetry_retention import (  # noqa: E402
    MAX_PURGE_ROWS,
    TelemetryRetentionError,
    append_published_event_summary,
    append_remaining_old_rows,
    append_rows_deleted,
    calculate_published_event_increment,
    evaluate_preflight,
    execute_retention_query,
    load_canonical_table_sql,
    load_json_document,
    load_validated_cursor,
    load_validated_event_count,
    main,
    parse_remaining_old_rows,
    parse_rows_deleted,
    parse_table_snapshot,
    purge_checkpointed_rows,
    render_bounded_purge_sql,
    schema_has_autoincrement,
    validate_reset_target,
    verify_migration,
    verify_reset_result,
    write_bounded_purge_sql,
)


ROOT = Path(__file__).resolve().parent.parent
CANONICAL_MIGRATION = ROOT / "web/migrations/0001_round_telemetry.sql"
UPGRADE_MIGRATION = (
    ROOT / "web/migrations/0002_round_telemetry_autoincrement.sql"
)
RESET_MIGRATION = (
    ROOT / "web/migrations/0004_round_telemetry_rounds_10_reset.sql"
)
WEB_BATTLE_MIGRATION = (
    ROOT / "web/migrations/0003_web_battle_submissions.sql"
)
UPDATE_WORKFLOW = ROOT / ".github/workflows/update-telemetry-data.yml"
INSERT_SQL = """
INSERT INTO "round_telemetry" (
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
    "preference_probs_json"
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
"""


def _row(identifier: int, *, round_number: int = 1) -> tuple[object, ...]:
    return (
        identifier,
        f"00000000-0000-4000-8000-{identifier:012d}",
        f"10000000-0000-4000-8000-{identifier:012d}",
        "2026-07-01T00:00:00.000Z",
        "2026-07-01 00:00:01",
        round_number,
        "hero" if round_number in {1, 4, 7, 9} else "skill",
        1,
        "1:0123456789abcdef",
        "fedcba9876543210",
        '{"heroes":[],"skills":[]}',
        '[["a"],["b"],["c"]]',
        "[1,2,3]",
        2,
        1,
        None,
        None,
    )


def _metadata(
    table_sql: str,
    *,
    row_count: int,
    min_id: int | None,
    max_id: int | None,
    sequence_value: int | None = None,
    include_sequence: bool = False,
) -> list[dict[str, object]]:
    row: dict[str, object] = {
        "table_sql": table_sql,
        "row_count": row_count,
        "min_id": min_id,
        "max_id": max_id,
    }
    if include_sequence:
        row["sequence_value"] = sequence_value
    return [{"results": [row], "success": True}]


def _write_state(path: Path, cursor: int) -> None:
    state = new_state("test-catalog")
    state["cursor"]["last_processed_id"] = cursor
    path.write_text(
        json.dumps(state, ensure_ascii=False),
        encoding="utf-8",
    )


def _folded_state(event_count: int) -> dict:
    return fold_events(
        None,
        [
            {
                "row_id": row_id,
                "session_id": f"session-{row_id}",
                "model_version": "1:0123456789abcdef",
                "round_number": 1,
                "round_type": "hero",
                "offered_sets": [["a", "b", "c"], ["d", "e", "f"], ["g", "h", "i"]],
                "paired_scores": [3.0, 2.0, 1.0],
                "recommended_index": 0,
                "chosen_index": 0,
            }
            for row_id in range(1, event_count + 1)
        ],
        catalog_version="test-catalog",
        last_processed_id=event_count,
    )


class TelemetryMigrationTests(unittest.TestCase):
    def test_upgrade_preserves_every_column_id_and_constraint(self) -> None:
        canonical_sql = CANONICAL_MIGRATION.read_text(encoding="utf-8")
        old_sql = canonical_sql.replace(" AUTOINCREMENT", "", 1)
        upgrade_sql = UPGRADE_MIGRATION.read_text(encoding="utf-8")
        self.assertNotRegex(upgrade_sql.upper(), r"\b(?:BEGIN|COMMIT)\b")

        connection = sqlite3.connect(":memory:")
        connection.executescript(old_sql)
        rows = [_row(4), _row(9, round_number=2)]
        connection.executemany(INSERT_SQL, rows)
        columns_before = [
            row[1]
            for row in connection.execute(
                'PRAGMA table_info("round_telemetry")'
            )
        ]
        values_before = connection.execute(
            'SELECT * FROM "round_telemetry" ORDER BY "id"'
        ).fetchall()

        connection.executescript(upgrade_sql)

        columns_after = [
            row[1]
            for row in connection.execute(
                'PRAGMA table_info("round_telemetry")'
            )
        ]
        values_after = connection.execute(
            'SELECT * FROM "round_telemetry" ORDER BY "id"'
        ).fetchall()
        table_sql = connection.execute(
            "SELECT sql FROM sqlite_master "
            "WHERE type = 'table' AND name = 'round_telemetry'"
        ).fetchone()[0]
        sequence = connection.execute(
            "SELECT seq FROM sqlite_sequence "
            "WHERE name = 'round_telemetry'"
        ).fetchone()[0]

        self.assertEqual(columns_after, columns_before)
        self.assertEqual(values_after, values_before)
        self.assertTrue(schema_has_autoincrement(table_sql))
        self.assertEqual(sequence, 9)

        duplicate_event = list(_row(10, round_number=2))
        duplicate_event[1] = rows[0][1]
        with self.assertRaises(sqlite3.IntegrityError):
            connection.execute(INSERT_SQL, duplicate_event)

        duplicate_session_round = list(_row(11))
        duplicate_session_round[2] = rows[0][2]
        with self.assertRaises(sqlite3.IntegrityError):
            connection.execute(INSERT_SQL, duplicate_session_round)

        connection.execute(INSERT_SQL, _row(12, round_number=9))
        connection.execute(INSERT_SQL, _row(13, round_number=10))

        invalid_round = list(_row(14))
        invalid_round[5] = 11
        with self.assertRaises(sqlite3.IntegrityError):
            connection.execute(INSERT_SQL, invalid_round)

        invalid_type = list(_row(15))
        invalid_type[6] = "other"
        with self.assertRaises(sqlite3.IntegrityError):
            connection.execute(INSERT_SQL, invalid_type)

        invalid_position = list(_row(16))
        invalid_position[13] = 3
        with self.assertRaises(sqlite3.IntegrityError):
            connection.execute(INSERT_SQL, invalid_position)
        connection.close()

    def test_ten_round_reset_discards_only_round_telemetry(self) -> None:
        old_round_sql = CANONICAL_MIGRATION.read_text(encoding="utf-8").replace(
            "BETWEEN 1 AND 10",
            "BETWEEN 1 AND 8",
            1,
        )
        connection = sqlite3.connect(":memory:")
        connection.executescript(old_round_sql)
        connection.executescript(
            WEB_BATTLE_MIGRATION.read_text(encoding="utf-8")
        )
        connection.execute(INSERT_SQL, _row(8, round_number=8))
        connection.execute(
            """
            INSERT INTO "web_battle_submissions" (
                "submission_id",
                "uploader_name",
                "catalog_version",
                "canonical_hash",
                "battle_json"
            ) VALUES (?, ?, ?, ?, ?)
            """,
            (
                "20000000-0000-4000-8000-000000000001",
                "tester",
                "0123456789ab",
                "0" * 64,
                "{}",
            ),
        )

        connection.executescript(RESET_MIGRATION.read_text(encoding="utf-8"))

        self.assertEqual(
            connection.execute(
                'SELECT COUNT(*) FROM "round_telemetry"'
            ).fetchone()[0],
            0,
        )
        self.assertEqual(
            connection.execute(
                'SELECT COUNT(*) FROM "web_battle_submissions"'
            ).fetchone()[0],
            1,
        )
        table_sql = connection.execute(
            "SELECT sql FROM sqlite_master "
            "WHERE type = 'table' AND name = 'round_telemetry'"
        ).fetchone()[0]
        self.assertIn("BETWEEN 1 AND 10", table_sql)
        connection.execute(INSERT_SQL, _row(9, round_number=9))
        connection.execute(INSERT_SQL, _row(10, round_number=10))
        invalid_round = list(_row(11))
        invalid_round[5] = 11
        with self.assertRaises(sqlite3.IntegrityError):
            connection.execute(INSERT_SQL, invalid_round)
        connection.close()

    def test_delete_all_then_reinsert_never_reuses_an_id(self) -> None:
        old_sql = CANONICAL_MIGRATION.read_text(encoding="utf-8").replace(
            " AUTOINCREMENT",
            "",
            1,
        )
        connection = sqlite3.connect(":memory:")
        connection.executescript(old_sql)
        connection.executemany(INSERT_SQL, [_row(2), _row(8, round_number=2)])
        connection.executescript(
            UPGRADE_MIGRATION.read_text(encoding="utf-8")
        )
        connection.execute('DELETE FROM "round_telemetry"')

        values = list(_row(999, round_number=3))
        values.pop(0)
        cursor = connection.execute(
            """
            INSERT INTO "round_telemetry" (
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
                "preference_probs_json"
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            values,
        )
        self.assertEqual(cursor.lastrowid, 9)
        self.assertEqual(
            connection.execute(
                "SELECT seq FROM sqlite_sequence "
                "WHERE name = 'round_telemetry'"
            ).fetchone()[0],
            9,
        )
        connection.close()

    def test_canonical_schema_is_quoted_and_autoincrement(self) -> None:
        source = CANONICAL_MIGRATION.read_text(encoding="utf-8")
        self.assertIn('CREATE TABLE IF NOT EXISTS "round_telemetry"', source)
        self.assertIn('"id"                       INTEGER PRIMARY KEY AUTOINCREMENT', source)
        self.assertIn('"round_number" BETWEEN 1 AND 10', source)
        self.assertTrue(
            schema_has_autoincrement(
                load_canonical_table_sql(CANONICAL_MIGRATION)
            )
        )

    def test_workflow_executes_upgrade_without_a_wrangler_config(self) -> None:
        source = UPDATE_WORKFLOW.read_text(encoding="utf-8")
        self.assertIn(
            "if: steps.retention_preflight.outputs.migration_required "
            "== 'true'",
            source,
        )
        self.assertIn(
            "--file=migrations/0002_round_telemetry_autoincrement.sql",
            source,
        )
        self.assertNotIn("d1 migrations apply", source)

    def test_workflow_does_not_expose_or_run_destructive_reset(self) -> None:
        source = UPDATE_WORKFLOW.read_text(encoding="utf-8")
        self.assertIn("workflow_dispatch: {}", source)
        self.assertNotIn("reset_checkpoint", source)
        self.assertNotIn(
            "Explicitly discard cumulative telemetry history",
            source,
        )
        self.assertNotIn(
            "--file=migrations/0004_round_telemetry_rounds_10_reset.sql",
            source,
        )
        self.assertNotIn("--reset-state", source)
        self.assertNotIn("--reset-and-fold-export", source)

    def test_workflow_uses_node24_pnpm_and_reports_published_events(self) -> None:
        source = UPDATE_WORKFLOW.read_text(encoding="utf-8")
        self.assertIn("uses: pnpm/action-setup@v6", source)
        self.assertNotIn("uses: pnpm/action-setup@v4", source)
        self.assertIn("name: Report published telemetry increment", source)
        self.assertIn(
            "PUBLISHED_SHA: ${{ steps.publish.outputs.checkpoint_sha }}",
            source,
        )
        self.assertIn(
            "python data/telemetry_retention.py report-publish",
            source,
        )
        report_position = source.index(
            "name: Report published telemetry increment"
        )
        self.assertLess(
            source.index("name: Publish checkpoint and artifact"),
            report_position,
        )
        self.assertLess(
            report_position,
            source.index("name: Purge checkpointed old rows"),
        )
        self.assertIn(
            '"${CHECKOUT_SHA}:data/telemetry_state.json"',
            source,
        )
        self.assertIn(
            '"${PUBLISHED_SHA}:data/telemetry_state.json"',
            source,
        )


class TelemetryRetentionMetadataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.canonical = load_canonical_table_sql(CANONICAL_MIGRATION)
        cls.old_schema = cls.canonical.replace(
            '"',
            "",
        ).replace(" AUTOINCREMENT", "", 1)

    def test_preflight_accepts_deployed_unquoted_schema_and_emits_status(
        self,
    ) -> None:
        snapshot = parse_table_snapshot(
            _metadata(
                self.old_schema,
                row_count=3,
                min_id=4,
                max_id=9,
            )
        )
        decision = evaluate_preflight(snapshot, 8, self.canonical)
        self.assertTrue(decision.migration_required)
        self.assertEqual(decision.status, "required")

        already_applied = parse_table_snapshot(
            _metadata(
                self.canonical,
                row_count=0,
                min_id=None,
                max_id=None,
            )
        )
        # Once AUTOINCREMENT exists, an empty table after a purge is safe only
        # after verify_migration independently checks sqlite_sequence.
        self.assertFalse(
            evaluate_preflight(
                already_applied,
                50,
                self.canonical,
            ).migration_required
        )

    def test_preflight_rejects_unmigrated_id_range_behind_cursor(self) -> None:
        for row_count, min_id, max_id in (
            (0, None, None),
            (2, 3, 5),
        ):
            with self.subTest(row_count=row_count):
                snapshot = parse_table_snapshot(
                    _metadata(
                        self.old_schema,
                        row_count=row_count,
                        min_id=min_id,
                        max_id=max_id,
                    )
                )
                with self.assertRaisesRegex(
                    TelemetryRetentionError,
                    "unsafe",
                ):
                    evaluate_preflight(snapshot, 6, self.canonical)

    def test_preflight_rejects_eight_round_schema_until_explicit_reset(
        self,
    ) -> None:
        eight_round_schema = self.canonical.replace(
            "BETWEEN 1 AND 10",
            "BETWEEN 1 AND 8",
            1,
        )
        snapshot = parse_table_snapshot(
            _metadata(
                eight_round_schema,
                row_count=0,
                min_id=None,
                max_id=None,
            )
        )

        with self.assertRaisesRegex(
            TelemetryRetentionError,
            "incompatible",
        ):
            evaluate_preflight(snapshot, 0, self.canonical)

    def test_reset_target_accepts_only_known_eight_or_ten_round_schema(
        self,
    ) -> None:
        legacy_schema = self.canonical.replace(
            "BETWEEN 1 AND 10",
            "BETWEEN 1 AND 8",
            1,
        )
        for expected, schema in (
            ("current-ten-round", self.canonical),
            ("legacy-eight-round", legacy_schema),
            (
                "legacy-eight-round",
                legacy_schema.replace(" AUTOINCREMENT", "", 1),
            ),
        ):
            with self.subTest(expected=expected):
                snapshot = parse_table_snapshot(
                    _metadata(
                        schema,
                        row_count=1,
                        min_id=1,
                        max_id=1,
                    )
                )
                self.assertEqual(
                    validate_reset_target(snapshot, self.canonical),
                    expected,
                )

        unknown_schema = self.canonical.replace(
            "BETWEEN 1 AND 10",
            "BETWEEN 1 AND 9",
            1,
        )
        with self.assertRaisesRegex(
            TelemetryRetentionError,
            "not a known",
        ):
            validate_reset_target(
                parse_table_snapshot(
                    _metadata(
                        unknown_schema,
                        row_count=0,
                        min_id=None,
                        max_id=None,
                    )
                ),
                self.canonical,
            )

    def test_reset_verification_allows_new_rows_but_requires_current_schema(
        self,
    ) -> None:
        post_reset = parse_table_snapshot(
            _metadata(
                self.canonical,
                row_count=2,
                min_id=1,
                max_id=2,
                sequence_value=2,
                include_sequence=True,
            ),
            require_sequence=True,
        )
        verify_reset_result(post_reset, self.canonical)

        behind = parse_table_snapshot(
            _metadata(
                self.canonical,
                row_count=2,
                min_id=1,
                max_id=2,
                sequence_value=1,
                include_sequence=True,
            ),
            require_sequence=True,
        )
        with self.assertRaisesRegex(TelemetryRetentionError, "post-reset"):
            verify_reset_result(behind, self.canonical)

        legacy_schema = self.canonical.replace(
            "BETWEEN 1 AND 10",
            "BETWEEN 1 AND 8",
            1,
        )
        legacy = parse_table_snapshot(
            _metadata(
                legacy_schema,
                row_count=0,
                min_id=None,
                max_id=None,
                sequence_value=0,
                include_sequence=True,
            ),
            require_sequence=True,
        )
        with self.assertRaisesRegex(TelemetryRetentionError, "incompatible"):
            verify_reset_result(legacy, self.canonical)

    def test_verify_requires_preserved_stats_autoincrement_and_safe_sequence(
        self,
    ) -> None:
        before = parse_table_snapshot(
            _metadata(
                self.old_schema,
                row_count=2,
                min_id=4,
                max_id=9,
            )
        )
        after = parse_table_snapshot(
            _metadata(
                self.canonical,
                row_count=2,
                min_id=4,
                max_id=9,
                sequence_value=9,
                include_sequence=True,
            ),
            require_sequence=True,
        )
        verify_migration(before, after, 8, self.canonical)

        unsafe_sequence = parse_table_snapshot(
            _metadata(
                self.canonical,
                row_count=2,
                min_id=4,
                max_id=9,
                sequence_value=8,
                include_sequence=True,
            ),
            require_sequence=True,
        )
        with self.assertRaisesRegex(
            TelemetryRetentionError,
            "sqlite_sequence",
        ):
            verify_migration(before, unsafe_sequence, 8, self.canonical)

        changed_stats = parse_table_snapshot(
            _metadata(
                self.canonical,
                row_count=1,
                min_id=9,
                max_id=9,
                sequence_value=9,
                include_sequence=True,
            ),
            require_sequence=True,
        )
        with self.assertRaisesRegex(
            TelemetryRetentionError,
            "statistics changed",
        ):
            verify_migration(before, changed_stats, 8, self.canonical)

        not_migrated = parse_table_snapshot(
            _metadata(
                self.old_schema,
                row_count=2,
                min_id=4,
                max_id=9,
                sequence_value=9,
                include_sequence=True,
            ),
            require_sequence=True,
        )
        with self.assertRaisesRegex(
            TelemetryRetentionError,
            "did not enable",
        ):
            verify_migration(before, not_migrated, 8, self.canonical)

    def test_verify_empty_purged_table_uses_sequence_as_cursor_guard(self) -> None:
        before = parse_table_snapshot(
            _metadata(
                self.canonical,
                row_count=0,
                min_id=None,
                max_id=None,
            )
        )
        after = parse_table_snapshot(
            _metadata(
                self.canonical,
                row_count=0,
                min_id=None,
                max_id=None,
                sequence_value=49,
                include_sequence=True,
            ),
            require_sequence=True,
        )
        with self.assertRaisesRegex(
            TelemetryRetentionError,
            "sqlite_sequence",
        ):
            verify_migration(before, after, 50, self.canonical)

    def test_malformed_wrangler_shapes_fail_closed(self) -> None:
        invalid_payloads: tuple[object, ...] = (
            {},
            [],
            [{"results": [], "success": False}],
            [{"results": "not-a-list", "success": True}],
            [{"results": [None], "success": True}],
            [
                {
                    "results": [
                        {
                            "table_sql": self.old_schema,
                            "row_count": True,
                            "min_id": None,
                            "max_id": None,
                        }
                    ],
                    "success": True,
                }
            ],
            [
                {
                    "results": [
                        {
                            "table_sql": self.old_schema,
                            "row_count": 1,
                            "min_id": None,
                            "max_id": 1,
                        }
                    ],
                    "success": True,
                }
            ],
        )
        for payload in invalid_payloads:
            with self.subTest(payload=payload):
                with self.assertRaises(TelemetryRetentionError):
                    parse_table_snapshot(payload)

    def test_strict_json_and_committed_state_validation(self) -> None:
        with tempfile.TemporaryDirectory() as directory_name:
            directory = Path(directory_name)
            malformed = directory / "malformed.json"
            duplicate = directory / "duplicate.json"
            nonstandard = directory / "nonstandard.json"
            state_path = directory / "state.json"
            malformed.write_text("{", encoding="utf-8")
            duplicate.write_text('{"value": 1, "value": 2}', encoding="utf-8")
            nonstandard.write_text('{"value": NaN}', encoding="utf-8")

            for path in (malformed, duplicate, nonstandard):
                with self.subTest(path=path.name):
                    with self.assertRaises(TelemetryRetentionError):
                        load_json_document(path, "test JSON")

            _write_state(state_path, 12)
            self.assertEqual(load_validated_cursor(state_path), 12)
            state = json.loads(state_path.read_text(encoding="utf-8"))
            state["cursor"]["last_processed_id"] = "12"
            state_path.write_text(json.dumps(state), encoding="utf-8")
            with self.assertRaisesRegex(
                TelemetryRetentionError,
                "state is invalid",
            ):
                load_validated_cursor(state_path)

    def test_preflight_cli_writes_only_boolean_and_status_outputs(self) -> None:
        with tempfile.TemporaryDirectory() as directory_name:
            directory = Path(directory_name)
            metadata_path = directory / "metadata.json"
            state_path = directory / "state.json"
            output_path = directory / "github-output"
            metadata_path.write_text(
                json.dumps(
                    _metadata(
                        self.old_schema,
                        row_count=1,
                        min_id=25,
                        max_id=25,
                    )
                ),
                encoding="utf-8",
            )
            _write_state(state_path, 25)
            stdout = io.StringIO()
            with contextlib.redirect_stdout(stdout):
                exit_code = main(
                    [
                        "preflight",
                        str(metadata_path),
                        str(state_path),
                        "--github-output",
                        str(output_path),
                    ]
                )

            self.assertEqual(exit_code, 0)
            self.assertEqual(
                output_path.read_text(encoding="utf-8"),
                (
                    "migration_safe=true\n"
                    "migration_required=true\n"
                    "migration_status=required\n"
                ),
            )
            self.assertNotIn("25", stdout.getvalue())

    def test_reset_checkpoint_allows_explicit_replacement_database(self) -> None:
        with tempfile.TemporaryDirectory() as directory_name:
            directory = Path(directory_name)
            before_path = directory / "before.json"
            after_path = directory / "after.json"
            state_path = directory / "state.json"
            before_path.write_text(
                json.dumps(
                    _metadata(
                        self.old_schema,
                        row_count=0,
                        min_id=None,
                        max_id=None,
                    )
                ),
                encoding="utf-8",
            )
            after_path.write_text(
                json.dumps(
                    _metadata(
                        self.canonical,
                        row_count=0,
                        min_id=None,
                        max_id=None,
                        sequence_value=0,
                        include_sequence=True,
                    )
                ),
                encoding="utf-8",
            )
            _write_state(state_path, 25)

            self.assertEqual(
                main(
                    [
                        "preflight",
                        str(before_path),
                        str(state_path),
                        "--reset-checkpoint",
                    ]
                ),
                0,
            )
            self.assertEqual(
                main(
                    [
                        "verify",
                        str(before_path),
                        str(after_path),
                        str(state_path),
                        "--reset-checkpoint",
                    ]
                ),
                0,
            )
            self.assertEqual(
                main(
                    [
                        "preflight",
                        str(before_path),
                        str(state_path),
                    ]
                ),
                1,
            )
            self.assertEqual(
                main(
                    [
                        "verify",
                        str(before_path),
                        str(after_path),
                        str(state_path),
                    ]
                ),
                1,
            )

    def test_reset_validation_cli_checks_target_and_post_reset_metadata(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory() as directory_name:
            directory = Path(directory_name)
            target_path = directory / "target.json"
            result_path = directory / "result.json"
            target_path.write_text(
                json.dumps(
                    _metadata(
                        self.canonical.replace(
                            "BETWEEN 1 AND 10",
                            "BETWEEN 1 AND 8",
                            1,
                        ),
                        row_count=1,
                        min_id=7,
                        max_id=7,
                    )
                ),
                encoding="utf-8",
            )
            result_path.write_text(
                json.dumps(
                    _metadata(
                        self.canonical,
                        row_count=1,
                        min_id=1,
                        max_id=1,
                        sequence_value=1,
                        include_sequence=True,
                    )
                ),
                encoding="utf-8",
            )

            self.assertEqual(
                main(["validate-reset-target", str(target_path)]),
                0,
            )
            self.assertEqual(main(["verify-reset", str(result_path)]), 0)


class TelemetryPublicationReportTests(unittest.TestCase):
    def test_calculates_normal_and_reset_event_increments(self) -> None:
        self.assertEqual(calculate_published_event_increment(122, 126), 4)
        self.assertEqual(
            calculate_published_event_increment(
                126,
                0,
                reset_checkpoint=True,
            ),
            0,
        )
        self.assertEqual(
            calculate_published_event_increment(
                126,
                5,
                reset_checkpoint=True,
            ),
            5,
        )
        with self.assertRaisesRegex(
            TelemetryRetentionError,
            "regressed without a reset",
        ):
            calculate_published_event_increment(126, 125)

    def test_appends_only_aggregate_published_event_counts(self) -> None:
        with tempfile.TemporaryDirectory() as directory_name:
            summary_path = Path(directory_name) / "summary.md"
            append_published_event_summary(summary_path, 4, 126)
            append_published_event_summary(
                summary_path,
                0,
                0,
                reset_checkpoint=True,
            )

            self.assertEqual(
                summary_path.read_text(encoding="utf-8"),
                (
                    "### Telemetry update report\n\n"
                    "- New validated events: 4\n"
                    "- Cumulative validated events: 126\n"
                    "\n"
                    "### Telemetry update report\n\n"
                    "- Cumulative history reset: yes\n"
                    "- New validated events: 0\n"
                    "- Cumulative validated events: 0\n"
                ),
            )

        with self.assertRaises(TelemetryRetentionError):
            append_published_event_summary(
                Path("/unused"),
                2,
                1,
            )

    def test_report_publish_cli_validates_states_and_appends_summary(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory() as directory_name:
            directory = Path(directory_name)
            previous_path = directory / "previous.json"
            published_path = directory / "published.json"
            summary_path = directory / "summary.md"
            _write_state(previous_path, 12)
            _write_state(published_path, 14)

            self.assertEqual(
                load_validated_event_count(
                    published_path,
                    "published telemetry state",
                ),
                0,
            )
            self.assertEqual(
                main(
                    [
                        "report-publish",
                        str(previous_path),
                        str(published_path),
                        str(summary_path),
                    ]
                ),
                0,
            )
            self.assertEqual(
                summary_path.read_text(encoding="utf-8"),
                (
                    "### Telemetry update report\n\n"
                    "- New validated events: 0\n"
                    "- Cumulative validated events: 0\n"
                ),
            )

    def test_retired_schema_v1_checkpoint_is_read_through_the_migration(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory() as directory_name:
            directory = Path(directory_name)
            previous_path = directory / "previous.json"
            published_path = directory / "published.json"
            summary_path = directory / "summary.md"
            previous_path.write_text(
                json.dumps(_schema_v1_state(_folded_state(1))),
                encoding="utf-8",
            )
            published_path.write_text(
                json.dumps(_folded_state(3)),
                encoding="utf-8",
            )
            command = [
                "report-publish",
                str(previous_path),
                str(published_path),
                str(summary_path),
            ]

            self.assertEqual(load_validated_cursor(previous_path), 1)
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(main(command), 0)
            self.assertEqual(
                summary_path.read_text(encoding="utf-8"),
                (
                    "### Telemetry update report\n\n"
                    "- New validated events: 2\n"
                    "- Cumulative validated events: 3\n"
                ),
            )

            unknown = _folded_state(1)
            unknown["schema"]["version"] = 3
            previous_path.write_text(json.dumps(unknown), encoding="utf-8")
            with self.assertRaisesRegex(
                TelemetryRetentionError,
                "state is invalid",
            ):
                load_validated_cursor(previous_path)
            with contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(main(command), 1)


class TelemetryPurgeTests(unittest.TestCase):
    def test_purge_cli_drains_backlog_and_preserves_unpublished_and_recent_rows(
        self,
    ) -> None:
        connection = sqlite3.connect(":memory:")
        self.addCleanup(connection.close)
        connection.execute(
            "CREATE TABLE round_telemetry (id INTEGER PRIMARY KEY, "
            "received_at TEXT NOT NULL)"
        )
        connection.executemany(
            "INSERT INTO round_telemetry VALUES (?, '2000-01-01 00:00:00')",
            ((identifier,) for identifier in range(1, 25_001)),
        )
        connection.execute(
            "INSERT INTO round_telemetry VALUES (25001, CURRENT_TIMESTAMP)"
        )
        connection.execute(
            "INSERT INTO round_telemetry VALUES (25002, '2000-01-01 00:00:00')"
        )
        deleted_batches = []

        def wrangler(
            command: list[str], **kwargs: object,
        ) -> subprocess.CompletedProcess:
            self.assertEqual(
                command[:6],
                ["pnpm", "dlx", "wrangler@4.112.0", "d1", "execute", "test-db"],
            )
            self.assertIn("--remote", command)
            sql = next(arg for arg in command if arg.startswith("--command="))
            query = connection.execute(sql.removeprefix("--command="))
            if query.description is None:
                deleted_batches.append(query.rowcount)
                rows = []
                changes = query.rowcount
            else:
                rows = [
                    dict(zip((column[0] for column in query.description), row))
                    for row in query.fetchall()
                ]
                changes = 0
            return subprocess.CompletedProcess(
                command,
                0,
                stdout=json.dumps([{
                    "results": rows,
                    "success": True,
                    "meta": {"changes": changes},
                }]),
            )

        with tempfile.TemporaryDirectory() as directory_name:
            directory = Path(directory_name)
            state_path = directory / "committed-state.json"
            summary_path = directory / "summary.md"
            _write_state(state_path, 25_001)
            original_state = state_path.read_bytes()
            with (
                patch("telemetry_retention.subprocess.run", side_effect=wrangler),
                contextlib.redirect_stdout(io.StringIO()),
            ):
                exit_code = main([
                    "purge", str(state_path), str(summary_path),
                    "--database", "test-db",
                ])
                self.assertEqual(exit_code, 0)
                self.assertEqual(deleted_batches, [10_000, 10_000, 5_000])
                self.assertIn("- Rows deleted: 25,000\n", summary_path.read_text())
                self.assertIn("- Purge batches: 3\n", summary_path.read_text())
                self.assertEqual(
                    connection.execute(
                        "SELECT id FROM round_telemetry ORDER BY id"
                    ).fetchall(),
                    [(25_001,), (25_002,)],
                )
                self.assertEqual(state_path.read_bytes(), original_state)

                self.assertEqual(
                    main([
                        "purge", str(state_path), str(summary_path),
                        "--database", "test-db",
                    ]),
                    0,
                )
                self.assertEqual(deleted_batches, [10_000, 10_000, 5_000])
                self.assertIn("- Purge batches: 0\n", summary_path.read_text())

    def test_purge_stops_at_batch_limit_or_when_deletion_makes_no_progress(
        self,
    ) -> None:
        def backlog(count: int) -> list[dict]:
            return [{
                "results": [{"remaining_old_row_count": count}],
                "success": True,
            }]

        def deleted(count: int) -> list[dict]:
            return [{"results": [], "success": True, "meta": {"changes": count}}]

        for max_batches, results, total in (
            (2, [backlog(25_000), deleted(10_000), backlog(15_000),
                 deleted(10_000), backlog(5_000)], 20_000),
            (100, [backlog(5_000), deleted(0), backlog(5_000)], 0),
        ):
            with (
                self.subTest(max_batches=max_batches),
                tempfile.TemporaryDirectory() as directory,
            ):
                summary_path = Path(directory) / "summary.md"
                responses = iter(results)
                with contextlib.redirect_stdout(io.StringIO()):
                    with self.assertRaisesRegex(
                        TelemetryRetentionError, "backlog remains",
                    ):
                        purge_checkpointed_rows(
                            30_000, summary_path, lambda sql: next(responses),
                            max_batches=max_batches,
                        )
                self.assertIn(
                    f"- Rows deleted: {total:,}\n", summary_path.read_text(),
                )
                self.assertIn("retention window: 5,000\n", summary_path.read_text())
                self.assertEqual(list(responses), [])

    def test_purge_rejects_invalid_checkpoint_before_remote_queries(self) -> None:
        with tempfile.TemporaryDirectory() as directory_name:
            directory = Path(directory_name)
            state_path = directory / "state.json"
            _write_state(state_path, -1)
            with (
                patch("telemetry_retention.execute_retention_query") as execute,
                contextlib.redirect_stderr(io.StringIO()),
            ):
                self.assertEqual(
                    main([
                        "purge", str(state_path), str(directory / "summary.md"),
                        "--database", "test-db",
                    ]),
                    1,
                )
            execute.assert_not_called()

    def test_remote_query_errors_do_not_expose_sql_or_response(self) -> None:
        for failure in (
            subprocess.CalledProcessError(
                1, "private-sql", stderr="private-response",
            ),
            subprocess.TimeoutExpired("private-sql", 120),
        ):
            with self.subTest(failure=type(failure).__name__):
                with (
                    patch("telemetry_retention.subprocess.run", side_effect=failure),
                    self.assertRaisesRegex(
                        TelemetryRetentionError, "^Wrangler retention query failed$",
                    ),
                ):
                    execute_retention_query("test-db", "private-sql")

        with (
            patch(
                "telemetry_retention.subprocess.run",
                return_value=subprocess.CompletedProcess(
                    [], 0, stdout="private-response",
                ),
            ),
            self.assertRaisesRegex(
                TelemetryRetentionError,
                "^Wrangler retention result is not valid JSON$",
            ),
        ):
            execute_retention_query("test-db", "private-sql")

    def test_purge_sql_is_cursor_age_and_limit_bounded(self) -> None:
        sql = render_bounded_purge_sql(20_000)
        self.assertIn('"id" <= 20000', sql)
        self.assertIn("datetime('now', '-14 days')", sql)
        self.assertIn(f"LIMIT {MAX_PURGE_ROWS}", sql)
        self.assertNotIn("SELECT changes()", sql)
        self.assertEqual(sql.count(";"), 1)

        connection = sqlite3.connect(":memory:")
        connection.execute(
            'CREATE TABLE "round_telemetry" ('
            '"id" INTEGER PRIMARY KEY AUTOINCREMENT, '
            '"received_at" TEXT NOT NULL)'
        )
        connection.executemany(
            'INSERT INTO "round_telemetry" ("id", "received_at") '
            "VALUES (?, '2000-01-01 00:00:00')",
            ((identifier,) for identifier in range(1, 10_006)),
        )
        connection.execute(
            'INSERT INTO "round_telemetry" ("id", "received_at") '
            "VALUES (20001, '2000-01-01 00:00:00')"
        )
        connection.execute(
            'INSERT INTO "round_telemetry" ("id", "received_at") '
            "VALUES (20002, CURRENT_TIMESTAMP)"
        )
        connection.execute(sql)
        rows_deleted = connection.execute("SELECT changes()").fetchone()[0]

        self.assertEqual(rows_deleted, MAX_PURGE_ROWS)
        self.assertEqual(
            connection.execute(
                'SELECT COUNT(*) FROM "round_telemetry"'
            ).fetchone()[0],
            7,
        )
        self.assertEqual(
            connection.execute(
                'SELECT COUNT(*) FROM "round_telemetry" '
                'WHERE "id" IN (20001, 20002)'
            ).fetchone()[0],
            2,
        )
        connection.close()

    def test_purge_file_is_owner_only_and_uses_validated_state(self) -> None:
        with tempfile.TemporaryDirectory() as directory_name:
            directory = Path(directory_name)
            state_path = directory / "state.json"
            sql_path = directory / "purge.sql"
            _write_state(state_path, 77)

            write_bounded_purge_sql(
                sql_path,
                load_validated_cursor(state_path),
            )

            self.assertEqual(
                stat.S_IMODE(sql_path.stat().st_mode),
                0o600,
            )
            self.assertIn('"id" <= 77', sql_path.read_text(encoding="utf-8"))

    def test_delete_result_parsing_and_summary_are_aggregate_only(self) -> None:
        payload = [
            {
                "results": [],
                "success": True,
                "meta": {"changes": "7", "rows_written": 21},
            }
        ]
        self.assertEqual(parse_rows_deleted(payload), 7)
        self.assertEqual(
            parse_remaining_old_rows(
                [
                    {
                        "results": [{"remaining_old_row_count": "0"}],
                        "success": True,
                    }
                ]
            ),
            0,
        )

        with tempfile.TemporaryDirectory() as directory_name:
            summary_path = Path(directory_name) / "summary.md"
            summary_path.write_text(
                "### Telemetry D1 retention report\n\n",
                encoding="utf-8",
            )
            append_rows_deleted(summary_path, 7)
            append_remaining_old_rows(summary_path, 0)
            self.assertEqual(
                summary_path.read_text(encoding="utf-8"),
                (
                    "### Telemetry D1 retention report\n\n"
                    "- Rows deleted: 7\n"
                    "- Rows still older than the retention window: 0\n"
                ),
            )

        invalid_payloads = (
            [
                {
                    "results": [],
                    "success": True,
                    "meta": {"changes": MAX_PURGE_ROWS + 1},
                }
            ],
            [{"results": [], "success": True, "meta": {"changes": True}}],
            [{"results": [], "success": True, "meta": {}}],
            [
                {
                    "results": [],
                    "success": True,
                    "meta": {"changes": 1},
                },
                {
                    "results": [],
                    "success": True,
                    "meta": {"changes": 2},
                }
            ],
            [{"results": [], "success": False, "meta": {"changes": 1}}],
            [{"results": "not-a-list", "success": True, "meta": {"changes": 1}}],
        )
        for invalid in invalid_payloads:
            with self.subTest(payload=invalid):
                with self.assertRaises(TelemetryRetentionError):
                    parse_rows_deleted(invalid)

        invalid_backlogs = (
            [{"results": [], "success": True}],
            [
                {
                    "results": [
                        {
                            "remaining_old_row_count": 0,
                            "unexpected": 1,
                        }
                    ],
                    "success": True,
                }
            ],
            [
                {
                    "results": [{"remaining_old_row_count": True}],
                    "success": True,
                }
            ],
        )
        for invalid in invalid_backlogs:
            with self.subTest(payload=invalid):
                with self.assertRaises(TelemetryRetentionError):
                    parse_remaining_old_rows(invalid)

    def test_report_delete_fails_after_reporting_a_backlog(self) -> None:
        with tempfile.TemporaryDirectory() as directory_name:
            directory = Path(directory_name)
            delete_path = directory / "delete.json"
            remaining_path = directory / "remaining.json"
            summary_path = directory / "summary.md"
            delete_path.write_text(
                json.dumps(
                    [
                        {
                            "results": [],
                            "success": True,
                            "meta": {"changes": MAX_PURGE_ROWS},
                        }
                    ]
                ),
                encoding="utf-8",
            )
            remaining_path.write_text(
                json.dumps(
                    [
                        {
                            "results": [
                                {"remaining_old_row_count": 3}
                            ],
                            "success": True,
                        }
                    ]
                ),
                encoding="utf-8",
            )
            summary_path.write_text("", encoding="utf-8")

            with contextlib.redirect_stderr(io.StringIO()):
                exit_code = main(
                    [
                        "report-delete",
                        str(delete_path),
                        str(summary_path),
                        "--remaining",
                        str(remaining_path),
                    ]
                )

            self.assertEqual(exit_code, 1)
            self.assertEqual(
                summary_path.read_text(encoding="utf-8"),
                (
                    f"- Rows deleted: {MAX_PURGE_ROWS:,}\n"
                    "- Rows still older than the retention window: 3\n"
                ),
            )


if __name__ == "__main__":
    unittest.main()
