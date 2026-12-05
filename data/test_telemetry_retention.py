from __future__ import annotations

import contextlib
import io
import json
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))

from telemetry_incremental_state import new_state  # noqa: E402
from telemetry_retention import (  # noqa: E402
    MAX_PURGE_ROWS,
    load_canonical_table_sql,
    load_validated_event_count,
    main,
    schema_has_autoincrement,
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


def _run(arguments: list[object]) -> tuple[int, str]:
    printed = io.StringIO()
    with (
        contextlib.redirect_stdout(printed),
        contextlib.redirect_stderr(printed),
    ):
        exit_code = main([str(argument) for argument in arguments])
    return exit_code, printed.getvalue()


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
        self.assertTrue(schema_has_autoincrement(table_sql))
        connection.execute(INSERT_SQL, _row(9, round_number=9))
        connection.execute(INSERT_SQL, _row(10, round_number=10))
        self.assertEqual(
            connection.execute(
                "SELECT seq FROM sqlite_sequence "
                "WHERE name = 'round_telemetry'"
            ).fetchone()[0],
            10,
        )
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


class TelemetryRetentionMetadataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.canonical = load_canonical_table_sql(CANONICAL_MIGRATION)
        cls.old_schema = cls.canonical.replace(
            '"',
            "",
        ).replace(" AUTOINCREMENT", "", 1)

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

    def test_sequence_below_the_highest_id_or_the_cursor_is_refused(
        self,
    ) -> None:
        rows = {"row_count": 2, "min_id": 4, "max_id": 9}
        purged = {"row_count": 0, "min_id": None, "max_id": None}
        with tempfile.TemporaryDirectory() as directory_name:
            directory = Path(directory_name)
            before_path = directory / "before.json"
            after_path = directory / "after.json"
            state_path = directory / "state.json"

            for table, cursor, sequence, expected in (
                (rows, 9, 9, 0),
                (rows, 4, 8, 1),
                (purged, 9, 9, 0),
                (purged, 9, 8, 1),
            ):
                with self.subTest(
                    command="verify",
                    highest_id=table["max_id"],
                    cursor=cursor,
                    sequence=sequence,
                ):
                    before_path.write_text(
                        json.dumps(_metadata(self.canonical, **table)),
                        encoding="utf-8",
                    )
                    after_path.write_text(
                        json.dumps(
                            _metadata(
                                self.canonical,
                                **table,
                                sequence_value=sequence,
                                include_sequence=True,
                            )
                        ),
                        encoding="utf-8",
                    )
                    _write_state(state_path, cursor)
                    exit_code, _ = _run(
                        ["verify", before_path, after_path, state_path]
                    )
                    self.assertEqual(exit_code, expected)

            for sequence, expected in ((9, 0), (8, 1)):
                with self.subTest(command="verify-reset", sequence=sequence):
                    after_path.write_text(
                        json.dumps(
                            _metadata(
                                self.canonical,
                                **rows,
                                sequence_value=sequence,
                                include_sequence=True,
                            )
                        ),
                        encoding="utf-8",
                    )
                    exit_code, _ = _run(["verify-reset", after_path])
                    self.assertEqual(exit_code, expected)

            before_path.write_text(
                json.dumps(_metadata(self.old_schema, **rows)),
                encoding="utf-8",
            )
            for cursor, expected in ((9, 0), (10, 1)):
                with self.subTest(command="preflight", cursor=cursor):
                    _write_state(state_path, cursor)
                    exit_code, _ = _run(["preflight", before_path, state_path])
                    self.assertEqual(exit_code, expected)

    def test_commands_report_no_row_id_and_no_cursor(self) -> None:
        table = {"row_count": 3, "min_id": 7_340_033, "max_id": 7_340_519}
        documents = {
            "before": _metadata(self.old_schema, **table),
            "after": _metadata(
                self.canonical,
                **table,
                sequence_value=7_340_519,
                include_sequence=True,
            ),
            "behind": _metadata(
                self.canonical,
                **table,
                sequence_value=7_340_518,
                include_sequence=True,
            ),
            "deleted": [
                {
                    "results": [],
                    "success": True,
                    "meta": {"changes": 3, "last_row_id": 7_340_519},
                }
            ],
            "drained": [
                {
                    "results": [{"remaining_old_row_count": 0}],
                    "success": True,
                }
            ],
            "backlog": [
                {
                    "results": [{"remaining_old_row_count": 2}],
                    "success": True,
                }
            ],
        }
        with tempfile.TemporaryDirectory() as directory_name:
            directory = Path(directory_name)
            paths = {}
            for name, document in documents.items():
                paths[name] = directory / f"{name}.json"
                paths[name].write_text(json.dumps(document), encoding="utf-8")
            state_path = directory / "state.json"
            later_state_path = directory / "later-state.json"
            summary_path = directory / "summary.md"
            _write_state(state_path, 7_340_519)
            _write_state(later_state_path, 7_340_520)

            for expected, arguments in (
                (1, ["preflight", paths["before"], later_state_path]),
                (0, ["verify", paths["before"], paths["after"], state_path]),
                (1, ["verify", paths["before"], paths["behind"], state_path]),
                (0, ["validate-reset-target", paths["after"]]),
                (0, ["verify-reset", paths["after"]]),
                (1, ["verify-reset", paths["behind"]]),
                (0, ["write-purge", state_path, directory / "purge.sql"]),
                (
                    0,
                    [
                        "report-delete",
                        paths["deleted"],
                        summary_path,
                        "--remaining",
                        paths["drained"],
                    ],
                ),
                (
                    1,
                    [
                        "report-delete",
                        paths["deleted"],
                        summary_path,
                        "--remaining",
                        paths["backlog"],
                    ],
                ),
                (
                    0,
                    [
                        "report-publish",
                        state_path,
                        later_state_path,
                        summary_path,
                    ],
                ),
            ):
                with self.subTest(command=arguments[0], expected=expected):
                    exit_code, printed = _run(arguments)
                    self.assertEqual(exit_code, expected)
                    self.assertNotIn("7340", printed)
                    self.assertNotIn("7,340", printed)

            summary = summary_path.read_text(encoding="utf-8")
            self.assertNotIn("7340", summary)
            self.assertNotIn("7,340", summary)


class TelemetryPublicationReportTests(unittest.TestCase):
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
        oldest = 7_300_001
        cursor = oldest + 25_001
        connection.executemany(
            "INSERT INTO round_telemetry VALUES (?, '2000-01-01 00:00:00')",
            ((identifier,) for identifier in (*range(oldest, cursor - 3), cursor)),
        )
        connection.executemany(
            "INSERT INTO round_telemetry VALUES (?, datetime('now', ?))",
            [
                (cursor - 3, "-15 days"),
                (cursor - 2, "-13 days"),
                (cursor + 1, "-15 days"),
            ],
        )
        connection.execute(
            "INSERT INTO round_telemetry VALUES (?, CURRENT_TIMESTAMP)",
            (cursor - 1,),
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
            _write_state(state_path, cursor)
            original_state = state_path.read_bytes()
            with (
                patch("telemetry_retention.subprocess.run", side_effect=wrangler),
                contextlib.redirect_stdout(io.StringIO()) as printed,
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
                    [(cursor - 2,), (cursor - 1,), (cursor + 1,)],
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

                _write_state(state_path, cursor + 1)
                self.assertEqual(
                    main([
                        "purge", str(state_path), str(summary_path),
                        "--database", "test-db",
                    ]),
                    0,
                )
                self.assertEqual(deleted_batches, [10_000, 10_000, 5_000, 1])
                self.assertEqual(
                    connection.execute(
                        "SELECT id FROM round_telemetry ORDER BY id"
                    ).fetchall(),
                    [(cursor - 2,), (cursor - 1,)],
                )

            public = printed.getvalue() + summary_path.read_text()
            for private in (oldest, *range(cursor - 3, cursor + 2)):
                self.assertNotIn(str(private), public)
                self.assertNotIn(f"{private:,}", public)

    def test_failed_wrangler_query_is_reported_without_the_query(self) -> None:
        def wrangler(
            command: list[str], **kwargs: object,
        ) -> subprocess.CompletedProcess:
            sql = next(arg for arg in command if arg.startswith("--command="))
            self.assertIn("7340519", sql)
            raise subprocess.CalledProcessError(1, command, sql, sql)

        with tempfile.TemporaryDirectory() as directory_name:
            directory = Path(directory_name)
            state_path = directory / "state.json"
            summary_path = directory / "summary.md"
            _write_state(state_path, 7_340_519)
            summary_path.write_text("", encoding="utf-8")
            with patch("telemetry_retention.subprocess.run", side_effect=wrangler):
                exit_code, printed = _run([
                    "purge", state_path, summary_path,
                    "--database", "test-db",
                ])

            self.assertEqual(exit_code, 1)
            self.assertNotIn("7340519", printed + summary_path.read_text())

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
