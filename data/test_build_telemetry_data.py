"""Self-contained tests for the deterministic telemetry aggregate builder."""
from __future__ import annotations

import hashlib
import json
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_telemetry_data import (  # noqa: E402
    InvalidTelemetryError,
    ROUND_TYPES,
    TWO_ITEM_HERO_ROUNDS,
    build,
    load_catalog,
    validate_artifact,
)


ROOT = Path(__file__).resolve().parent.parent
MIGRATION = ROOT / "web/migrations/0001_round_telemetry.sql"
INSERT_SQL = """
INSERT INTO round_telemetry (
    event_id, session_id, client_ts, received_at, round_number, round_type,
    schema_version, model_version, catalog_version, pool_before_json,
    offered_sets_json, paired_scores_json, recommended_index, chosen_index,
    preference_model_version, preference_probs_json
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
"""
INSERT_WITH_ID_SQL = """
INSERT INTO round_telemetry (
    id, event_id, session_id, client_ts, received_at, round_number, round_type,
    schema_version, model_version, catalog_version, pool_before_json,
    offered_sets_json, paired_scores_json, recommended_index, chosen_index,
    preference_model_version, preference_probs_json
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
"""
MODEL_VERSION = "2:0000000000000001"


def _catalog_version(database: dict) -> str:
    heroes = database["heroes"]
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
                    "color": database["skills"][name].get("color"),
                    "season": database["skills"][name].get("season"),
                    "shadow": database["skills"][name].get("shadow", False),
                }
                for name in sorted(database["skills"])
            ],
        },
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:12]


def _write_catalog(directory: Path) -> tuple[Path, str]:
    database = {
        "heroes": {
            name: {"skill": f"sig-{name}", "season": 1}
            for name in ("A", "B", "C", "D", "E", "F", "G", "H", "I", "J")
        },
        "skills": {
            **{
                name: {"color": "orange", "season": 1}
                for name in ("a", "b", "c", "d", "e", "f", "g", "h", "i", "j")
            },
            "purple": {"color": "purple", "season": 1},
            "shadow-orange": {
                "color": "orange",
                "season": 1,
                "shadow": True,
            },
            "shadow-purple": {
                "color": "purple",
                "season": 1,
                "shadow": True,
            },
            **{
                f"sig-{name}": {"color": "orange", "season": 1}
                for name in ("A", "B", "C", "D", "E", "F", "G", "H", "I", "J")
            },
        },
    }
    version = _catalog_version(database)
    database_path = directory / "database.json"
    database_path.write_text(json.dumps(database), encoding="utf-8")
    return database_path, version


def _event(
    catalog_version: str,
    *,
    suffix: int = 1,
    round_number: int = 1,
    chosen_index: int = 0,
    model_version: str = MODEL_VERSION,
) -> tuple:
    round_type = ROUND_TYPES.get(round_number, "skill")
    offered_sets = (
        [["A", "B"], ["C", "D"], ["E", "F"]]
        if round_number in TWO_ITEM_HERO_ROUNDS
        else [["A", "B", "C"], ["D", "E", "F"], ["G", "H", "I"]]
        if round_type == "hero"
        else [["a", "b", "c"], ["d", "e", "f"], ["g", "h", "i"]]
    )
    return (
        f"00000000-0000-4000-8000-{suffix:012d}",
        f"10000000-0000-4000-8000-{suffix:012d}",
        "2026-07-22T10:20:30.123Z",
        "2026-07-22 10:20:31",
        round_number,
        round_type,
        1,
        model_version,
        catalog_version,
        json.dumps({"heroes": ["J"], "skills": ["j"]}),
        json.dumps(offered_sets),
        json.dumps(
            [3.0, 2.0, 0.0]
            if round_number in TWO_ITEM_HERO_ROUNDS
            else [3.0, 2.0, 1.0]
        ),
        0,
        chosen_index,
        None,
        None,
    )


def _write_export(
    path: Path,
    rows: list[tuple],
    schema_sql: str | None = None,
    *,
    row_ids: list[int] | None = None,
) -> None:
    connection = sqlite3.connect(":memory:")
    connection.executescript(
        schema_sql if schema_sql is not None else MIGRATION.read_text(encoding="utf-8")
    )
    if row_ids is None:
        connection.executemany(INSERT_SQL, rows)
    else:
        if len(row_ids) != len(rows):
            raise ValueError("row_ids must match rows")
        connection.executemany(
            INSERT_WITH_ID_SQL,
            [
                (row_id, *row)
                for row_id, row in zip(row_ids, rows, strict=True)
            ],
        )
    path.write_text("\n".join(connection.iterdump()) + "\n", encoding="utf-8")
    connection.close()


class TelemetryBuilderTests(unittest.TestCase):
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
            reset_and_fold_export=True,
        )

    def test_builds_only_deterministic_aggregates(self) -> None:
        rows = [
            _event(self.catalog_version, suffix=2, round_number=2, chosen_index=1),
            _event(self.catalog_version, suffix=1, round_number=1, chosen_index=0),
        ]
        _write_export(self.export_path, rows)

        artifact = self._build()
        first_bytes = self.output_path.read_bytes()
        artifact_again = self._build()

        self.assertEqual(artifact, artifact_again)
        self.assertEqual(first_bytes, self.output_path.read_bytes())
        self.assertEqual(artifact["summary"]["event_count"], 2)
        self.assertEqual(artifact["summary"]["invalid_event_count"], 0)
        self.assertEqual(artifact["summary"]["estimated_session_count"], 2)
        self.assertEqual(
            artifact["summary"]["model_versions"],
            [{"version": MODEL_VERSION, "event_count": 2}],
        )
        self.assertEqual(artifact["rounds"][0]["recommendation_accepted_count"], 1)
        self.assertEqual(artifact["rounds"][1]["chosen_position_counts"], [0, 1, 0])
        self.assertEqual(artifact["summary"]["recommendation_accepted_count"], 1)
        self.assertEqual(artifact["analytics"]["minimum_rate_support"], 10)
        self.assertTrue(
            artifact["analytics"]["items"]["heroes"][0]["rate_suppressed"]
        )
        invalid_offer_count = json.loads(json.dumps(artifact))
        invalid_item = invalid_offer_count["analytics"]["items"]["heroes"][0]
        invalid_item["offer_count"] = invalid_item["opportunity_count"] + 1
        with self.assertRaisesRegex(InvalidTelemetryError, "heroes counts"):
            validate_artifact(invalid_offer_count)
        serialized = first_bytes.decode("utf-8")
        self.assertNotIn("event_id", serialized)
        self.assertNotIn("session_id", serialized)
        self.assertNotIn("client_ts", serialized)
        self.assertNotIn("preference", serialized)

    def test_item_analytics_count_only_offered_sets_and_chosen_option(self) -> None:
        rows = [
            _event(self.catalog_version, suffix=1, round_number=1, chosen_index=2),
            _event(self.catalog_version, suffix=2, round_number=2, chosen_index=1),
        ]
        _write_export(self.export_path, rows)

        artifact = self._build()
        hero_rows = {
            row["name"]: row for row in artifact["analytics"]["items"]["heroes"]
        }
        skill_rows = {
            row["name"]: row for row in artifact["analytics"]["items"]["skills"]
        }

        self.assertNotIn("J", hero_rows)
        self.assertNotIn("j", skill_rows)
        self.assertEqual(sum(row["offer_count"] for row in hero_rows.values()), 9)
        self.assertEqual(sum(row["picked_count"] for row in hero_rows.values()), 3)
        self.assertEqual(sum(row["offer_count"] for row in skill_rows.values()), 9)
        self.assertEqual(sum(row["picked_count"] for row in skill_rows.values()), 3)
        self.assertEqual(
            [hero_rows[name]["picked_count"] for name in ("G", "H", "I")],
            [1, 1, 1],
        )
        self.assertEqual(
            [skill_rows[name]["picked_count"] for name in ("d", "e", "f")],
            [1, 1, 1],
        )

    def test_accepts_empty_export_and_emits_all_rounds(self) -> None:
        _write_export(self.export_path, [])
        artifact = self._build()
        self.assertEqual(artifact["summary"]["event_count"], 0)
        self.assertEqual(
            [row["round_number"] for row in artifact["rounds"]],
            list(range(1, 11)),
        )

    def test_catalog_version_tracks_availability_but_not_descriptions(self) -> None:
        database = json.loads(self.database_path.read_text(encoding="utf-8"))
        original_version = load_catalog(self.database_path).catalog_version

        database["skills"]["a"]["desc"] = "display-only copy"
        self.database_path.write_text(
            json.dumps(database),
            encoding="utf-8",
        )
        self.assertEqual(
            load_catalog(self.database_path).catalog_version,
            original_version,
        )

        database["skills"]["a"]["shadow"] = True
        self.database_path.write_text(
            json.dumps(database),
            encoding="utf-8",
        )
        self.assertNotEqual(
            load_catalog(self.database_path).catalog_version,
            original_version,
        )

    def test_shadow_skills_match_signature_skill_eligibility(self) -> None:
        contract = load_catalog(self.database_path)
        for name in ("shadow-orange", "shadow-purple"):
            with self.subTest(name=name):
                self.assertIn(name, contract.pool_skill_names)
                self.assertNotIn(name, contract.support_skill_names)
                self.assertNotIn(name, contract.round_skill_names)
        self.assertIn("sig-A", contract.pool_skill_names)
        self.assertNotIn("sig-A", contract.support_skill_names)
        self.assertNotIn("sig-A", contract.round_skill_names)

        valid_pool = list(
            _event(self.catalog_version, suffix=1, round_number=2)
        )
        valid_pool[9] = json.dumps(
            {"heroes": ["J"], "skills": ["j", "shadow-purple"]}
        )
        invalid_support = list(
            _event(self.catalog_version, suffix=2, round_number=2)
        )
        invalid_support[9] = json.dumps(
            {
                "heroes": ["J"],
                "skills": ["j"],
                "skills_support": ["shadow-purple"],
            }
        )
        invalid_offer = list(
            _event(self.catalog_version, suffix=3, round_number=2)
        )
        invalid_offer[10] = json.dumps(
            [
                ["shadow-orange", "b", "c"],
                ["d", "e", "f"],
                ["g", "h", "i"],
            ]
        )
        _write_export(
            self.export_path,
            [tuple(valid_pool), tuple(invalid_support), tuple(invalid_offer)],
        )

        artifact = self._build()
        self.assertEqual(artifact["summary"]["event_count"], 1)
        self.assertEqual(artifact["summary"]["invalid_event_count"], 2)

    def test_non_boolean_shadow_metadata_fails_closed(self) -> None:
        database = json.loads(self.database_path.read_text(encoding="utf-8"))
        database["skills"]["a"]["shadow"] = "yes"
        self.database_path.write_text(json.dumps(database), encoding="utf-8")

        with self.assertRaisesRegex(InvalidTelemetryError, "shadow metadata"):
            load_catalog(self.database_path)

    def test_schema_metadata_and_constraints_must_match_migration(self) -> None:
        canonical = MIGRATION.read_text(encoding="utf-8")
        mutations = {
            "type": (
                '"event_id"                 TEXT',
                '"event_id"                 BLOB',
            ),
            "nullability": (
                '"model_version"            TEXT NOT NULL',
                '"model_version"            TEXT',
            ),
            "primary key": (
                '"id"                       INTEGER PRIMARY KEY AUTOINCREMENT',
                '"id"                       INTEGER',
            ),
            "default": ("DEFAULT CURRENT_TIMESTAMP", "DEFAULT 'not-current'"),
            "check": (
                '"round_number" BETWEEN 1 AND 10',
                '"round_number" BETWEEN 1 AND 9',
            ),
            "unique": (
                '"event_id"                 TEXT NOT NULL UNIQUE',
                '"event_id"                 TEXT NOT NULL',
            ),
        }
        for category, (old, new) in mutations.items():
            with self.subTest(category=category):
                self.assertIn(old, canonical)
                _write_export(self.export_path, [], canonical.replace(old, new, 1))
                with self.assertRaisesRegex(InvalidTelemetryError, "schema mismatch"):
                    self._build()

    def test_uuid_case_cannot_bypass_logical_duplicate_detection(self) -> None:
        event_a = list(_event(self.catalog_version, suffix=1, round_number=1))
        event_b = list(_event(self.catalog_version, suffix=2, round_number=2))
        event_a[0] = "abcdefab-1234-4abc-8def-abcdefabcdef"
        event_b[0] = event_a[0].upper()
        _write_export(self.export_path, [tuple(event_a), tuple(event_b)])
        with self.assertRaisesRegex(InvalidTelemetryError, "duplicate event_id"):
            self._build()

        session_a = list(_event(self.catalog_version, suffix=3, round_number=1))
        session_b = list(_event(self.catalog_version, suffix=4, round_number=1))
        session_a[1] = "abcdefab-1234-4abc-8def-abcdefabcdef"
        session_b[1] = session_a[1].upper()
        _write_export(self.export_path, [tuple(session_a), tuple(session_b)])
        with self.assertRaisesRegex(InvalidTelemetryError, "duplicate session_id"):
            self._build()

    def test_duplicate_and_already_owned_offers_are_quarantined(self) -> None:
        cases = {
            "duplicate within set": (
                [["A", "A", "C"], ["D", "E", "F"], ["G", "H", "I"]],
                {"heroes": ["J"], "skills": ["j"]},
            ),
            "duplicate across sets": (
                [["A", "B", "C"], ["C", "D", "E"], ["F", "G", "H"]],
                {"heroes": ["J"], "skills": ["j"]},
            ),
            "normal pool overlap": (
                [["A", "B", "C"], ["D", "E", "F"], ["G", "H", "I"]],
                {"heroes": ["A"], "skills": ["j"]},
            ),
            "support overlap": (
                [["A", "B", "C"], ["D", "E", "F"], ["G", "H", "I"]],
                {"heroes": ["J"], "skills": ["j"], "hero_support": "A"},
            ),
        }
        for category, (offered_sets, pool) in cases.items():
            with self.subTest(category=category):
                row = list(_event(self.catalog_version))
                row[9] = json.dumps(pool)
                row[10] = json.dumps(offered_sets)
                _write_export(self.export_path, [tuple(row)])
                artifact = self._build()
                self.assertEqual(artifact["summary"]["event_count"], 0)
                self.assertEqual(artifact["summary"]["invalid_event_count"], 1)

    def test_duplicate_normal_pool_items_are_quarantined(self) -> None:
        cases = {
            "heroes": {"heroes": ["J", "J"], "skills": ["j"]},
            "skills": {"heroes": ["J"], "skills": ["j", "j"]},
        }
        for category, pool in cases.items():
            with self.subTest(category=category):
                row = list(_event(self.catalog_version))
                row[9] = json.dumps(pool)
                _write_export(self.export_path, [tuple(row)])
                artifact = self._build()
                self.assertEqual(artifact["summary"]["event_count"], 0)
                self.assertEqual(artifact["summary"]["invalid_event_count"], 1)

    def test_malformed_event_json_is_quarantined(self) -> None:
        row = list(_event(self.catalog_version))
        row[9] = "{not-json"
        _write_export(self.export_path, [tuple(row)])
        self.output_path.write_text("keep-me", encoding="utf-8")

        artifact = self._build()
        self.assertEqual(artifact["summary"]["event_count"], 0)
        self.assertEqual(artifact["summary"]["invalid_event_count"], 1)
        self.assertNotEqual(self.output_path.read_text(encoding="utf-8"), "keep-me")

    def test_client_catalog_mismatch_is_quarantined(self) -> None:
        _write_export(
            self.export_path,
            [
                _event("old-catalog", suffix=1),
                _event(self.catalog_version, suffix=2, round_number=2),
            ],
        )

        artifact = self._build()

        self.assertEqual(artifact["summary"]["event_count"], 1)
        self.assertEqual(artifact["summary"]["invalid_event_count"], 1)
        self.assertEqual(artifact["rounds"][1]["event_count"], 1)

    def test_client_schema_mismatch_is_quarantined(self) -> None:
        row = list(_event(self.catalog_version, suffix=1))
        row[6] = 2
        _write_export(
            self.export_path,
            [
                tuple(row),
                _event(self.catalog_version, suffix=2, round_number=2),
            ],
        )

        artifact = self._build()

        self.assertEqual(artifact["summary"]["event_count"], 1)
        self.assertEqual(artifact["summary"]["invalid_event_count"], 1)
        self.assertEqual(artifact["rounds"][1]["event_count"], 1)

    def test_unknown_catalog_item_is_quarantined(self) -> None:
        row = list(_event(self.catalog_version))
        row[10] = json.dumps([["A", "B", "unknown"], ["D", "E", "F"], ["G", "H", "I"]])
        _write_export(self.export_path, [tuple(row)])
        artifact = self._build()
        self.assertEqual(artifact["summary"]["event_count"], 0)
        self.assertEqual(artifact["summary"]["invalid_event_count"], 1)

    def test_valid_events_build_when_an_overlap_event_is_quarantined(self) -> None:
        invalid = list(_event(self.catalog_version, suffix=1, round_number=1))
        invalid[9] = json.dumps({"heroes": ["A"], "skills": ["j"]})
        valid = _event(self.catalog_version, suffix=2, round_number=2)
        _write_export(self.export_path, [tuple(invalid), valid])

        artifact = self._build()

        self.assertEqual(artifact["summary"]["event_count"], 1)
        self.assertEqual(artifact["summary"]["invalid_event_count"], 1)
        self.assertEqual(artifact["rounds"][0]["event_count"], 0)
        self.assertEqual(artifact["rounds"][1]["event_count"], 1)

    def test_fabricated_finite_scores_are_accepted_when_recommendation_is_maximum(
        self,
    ) -> None:
        row = list(_event(self.catalog_version))
        row[11] = json.dumps([999.0, -123.5, 42.25])
        _write_export(self.export_path, [tuple(row)])

        artifact = self._build()

        self.assertEqual(artifact["summary"]["event_count"], 1)
        self.assertEqual(artifact["summary"]["invalid_event_count"], 0)
        self.assertEqual(
            artifact["analytics"]["score_margins"][-1]["event_count"],
            1,
        )

    def test_non_maximum_recommendation_is_quarantined(self) -> None:
        row = list(_event(self.catalog_version))
        row[11] = json.dumps([3.0, 9.0, 1.0])
        _write_export(self.export_path, [tuple(row)])

        artifact = self._build()

        self.assertEqual(artifact["summary"]["event_count"], 0)
        self.assertEqual(artifact["summary"]["invalid_event_count"], 1)

    def test_unknown_well_formed_model_versions_are_informational(self) -> None:
        versions = (
            "27:ffffffffffffffff",
            "6:0000000000000001:abcdefabcdef",
            "7:0000000000000002:123456789abc",
        )
        rows = [
            _event(self.catalog_version, suffix=index, model_version=version)
            for index, version in enumerate(versions, start=1)
        ]
        _write_export(self.export_path, rows)

        artifact = self._build()

        self.assertEqual(
            artifact["summary"]["model_versions"],
            [
                {"version": version, "event_count": 1}
                for version in sorted(versions)
            ],
        )

    def test_malformed_or_unbounded_model_versions_are_quarantined(self) -> None:
        malformed_versions = (
            "not-a-version",
            "0:0000000000000001",
            "2:000000000000000g",
            "6:0000000000000001:abcdefabcdeg",
            "6:0000000000000001:abcdefabcde",
            f"{'1' * 129}:0000000000000001",
        )
        for model_version in malformed_versions:
            with self.subTest(model_version=model_version[:24]):
                row = _event(self.catalog_version, model_version=model_version)
                _write_export(self.export_path, [row])

                artifact = self._build()

                self.assertEqual(artifact["summary"]["event_count"], 0)
                self.assertEqual(artifact["summary"]["invalid_event_count"], 1)

    def test_highest_score_ties_need_no_recommendation_artifact(self) -> None:
        self.assertFalse((self.directory / "recommendation_data.json").exists())
        self.assertFalse((self.directory / "recommendation_models").exists())
        row = list(_event(self.catalog_version, model_version="9:abcdefabcdefabcd"))
        row[11] = json.dumps([12.0, 12.0, -4.0])
        row[12] = 1
        _write_export(self.export_path, [tuple(row)])

        artifact = self._build()

        self.assertEqual(artifact["summary"]["event_count"], 1)
        self.assertEqual(artifact["summary"]["invalid_event_count"], 0)

    def test_skill_eligibility_matches_ui_catalog_rules(self) -> None:
        cases = {
            "purple round offer": ("offers", "purple"),
            "signature round offer": ("offers", "sig-A"),
            "signature support skill": ("support", "sig-A"),
        }
        for category, (location, invalid_skill) in cases.items():
            with self.subTest(category=category):
                row = list(_event(self.catalog_version, round_number=2))
                if location == "offers":
                    offers = json.loads(row[10])
                    offers[0][0] = invalid_skill
                    row[10] = json.dumps(offers)
                else:
                    pool = json.loads(row[9])
                    pool["skills_support"] = [invalid_skill]
                    row[9] = json.dumps(pool)
                _write_export(self.export_path, [tuple(row)])
                artifact = self._build()
                self.assertEqual(artifact["summary"]["event_count"], 0)
                self.assertEqual(artifact["summary"]["invalid_event_count"], 1)

        row = list(_event(self.catalog_version, round_number=2))
        pool = json.loads(row[9])
        pool["skills_support"] = ["purple"]
        row[9] = json.dumps(pool)
        _write_export(self.export_path, [tuple(row)])
        self.assertEqual(self._build()["summary"]["event_count"], 1)

    def test_normal_pool_accepts_signature_skill_but_rejects_unknown_skill(self) -> None:
        row = list(_event(self.catalog_version, round_number=2))
        pool = json.loads(row[9])
        pool["skills"] = ["sig-A", "j"]
        row[9] = json.dumps(pool)
        _write_export(self.export_path, [tuple(row)])
        self.assertEqual(self._build()["summary"]["event_count"], 1)

        pool["skills"] = ["unknown", "j"]
        row[9] = json.dumps(pool)
        _write_export(self.export_path, [tuple(row)])
        artifact = self._build()
        self.assertEqual(artifact["summary"]["event_count"], 0)
        self.assertEqual(artifact["summary"]["invalid_event_count"], 1)

    def test_stored_preference_columns_are_validated_but_not_aggregated(
        self,
    ) -> None:
        version = "preference-v1:0000000000000001"
        row = list(_event(self.catalog_version))
        row[14] = version
        row[15] = json.dumps([0.2, 0.3, 0.5])
        _write_export(self.export_path, [tuple(row)])

        artifact = self._build()

        self.assertEqual(artifact["summary"]["event_count"], 1)
        self.assertEqual(artifact["summary"]["invalid_event_count"], 0)
        for path in (self.output_path, self.state_path):
            self.assertNotIn("preference", path.read_text(encoding="utf-8"))

        cases = {
            "version without probabilities": (version, None),
            "probabilities without version": (None, json.dumps([0.2, 0.3, 0.5])),
            "unhashed version": ("preference-v1", json.dumps([0.2, 0.3, 0.5])),
            "unnormalized probabilities": (version, json.dumps([0.2, 0.3, 0.6])),
            "out-of-range probability": (version, json.dumps([-0.1, 0.6, 0.5])),
            "two probabilities": (version, json.dumps([0.5, 0.5])),
            "malformed probabilities": (version, "[0.2, 0.3"),
        }
        for category, (stored_version, stored_probabilities) in cases.items():
            with self.subTest(category=category):
                row = list(_event(self.catalog_version))
                row[14] = stored_version
                row[15] = stored_probabilities
                _write_export(self.export_path, [tuple(row)])
                artifact = self._build()
                self.assertEqual(artifact["summary"]["event_count"], 0)
                self.assertEqual(artifact["summary"]["invalid_event_count"], 1)

    def test_malformed_database_catalog_fails_closed(self) -> None:
        self.database_path.write_text(
            json.dumps({"heroes": [], "skills": {}}),
            encoding="utf-8",
        )
        with self.assertRaisesRegex(InvalidTelemetryError, "heroes and skills"):
            load_catalog(self.database_path)

    def test_aggregates_a_multi_round_export_deterministically(self) -> None:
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
        first_bytes = self.output_path.read_bytes()
        first_state_bytes = self.state_path.read_bytes()
        artifact_again = self._build()

        self.assertEqual(artifact, artifact_again)
        self.assertEqual(first_bytes, self.output_path.read_bytes())
        self.assertEqual(first_state_bytes, self.state_path.read_bytes())
        self.assertEqual(artifact["summary"]["event_count"], 240)
        self.assertEqual(
            artifact["summary"]["recommendation_accepted_count"], 180
        )
        self.assertEqual(
            [row["event_count"] for row in artifact["rounds"]],
            [40] * 6 + [0] * 4,
        )
        self.assertEqual(
            [row["rate_suppressed"] for row in artifact["rounds"]],
            [False] * 6 + [True] * 4,
        )
        self.assertEqual(
            [
                (row["key"], row["event_count"], row["recommendation_accepted_count"])
                for row in artifact["analytics"]["score_margins"]
            ],
            [("tie", 0, 0), ("0_to_1", 240, 180), ("1_to_3", 0, 0), ("over_3", 0, 0)],
        )
        for family, opportunities in (("heroes", 80), ("skills", 160)):
            items = artifact["analytics"]["items"][family]
            self.assertEqual(len(items), 9)
            self.assertEqual(
                {row["offer_count"] for row in items},
                {opportunities},
            )
            self.assertEqual(
                sum(row["picked_count"] for row in items),
                3 * opportunities,
            )
        self.assertNotIn("pool_before", self.output_path.read_text(encoding="utf-8"))
        validate_artifact(artifact)

    def test_artifact_validation_rejects_retired_schema_and_preference_fields(
        self,
    ) -> None:
        _write_export(self.export_path, [_event(self.catalog_version)])
        artifact = self._build()
        validate_artifact(artifact)

        def retired_schema(candidate: dict) -> None:
            candidate["schema"]["version"] = 5

        def preference_model(candidate: dict) -> None:
            candidate["preference_model"] = None

        def preference_summary(candidate: dict) -> None:
            candidate["summary"]["preference_event_count"] = 0

        def preference_round(candidate: dict) -> None:
            candidate["rounds"][0]["preference_top_disagreement_count"] = None

        for mutate, message in (
            (retired_schema, "contract"),
            (preference_model, "contract"),
            (preference_summary, "summary"),
            (preference_round, "round 1"),
        ):
            with self.subTest(mutation=mutate.__name__):
                candidate = json.loads(json.dumps(artifact))
                mutate(candidate)
                with self.assertRaisesRegex(InvalidTelemetryError, message):
                    validate_artifact(candidate)


if __name__ == "__main__":
    unittest.main()
