from __future__ import annotations

import json
from pathlib import Path

from data.build_telemetry_data import load_catalog as load_telemetry_contract
from data.catalog import load_catalog

ROOT = Path(__file__).resolve().parent.parent
DATABASE = ROOT / "web/public/game-data/database.json"
TELEMETRY = (
    ROOT / "data/telemetry_state.json",
    ROOT / "web/public/game-data/telemetry_data.json",
)


def test_catalog_matches_the_telemetry_contract():
    catalog = load_catalog(str(DATABASE))
    assert catalog["catalog_version"] == load_telemetry_contract(DATABASE).catalog_version
    assert set(catalog["default_skill"].values()) <= catalog["skills"]


def test_committed_telemetry_is_keyed_on_the_committed_database():
    version = load_catalog(str(DATABASE))["catalog_version"]
    for path in TELEMETRY:
        recorded = json.loads(path.read_text(encoding="utf-8"))["catalog_version"]
        assert recorded == version, path.name
