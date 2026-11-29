from __future__ import annotations

from pathlib import Path

from data.build_telemetry_data import load_catalog as load_telemetry_contract
from data.catalog import load_catalog

DATABASE = Path(__file__).resolve().parent.parent / "web/public/game-data/database.json"


def test_catalog_matches_the_telemetry_contract():
    catalog = load_catalog(str(DATABASE))
    assert catalog["catalog_version"] == load_telemetry_contract(DATABASE).catalog_version
    assert set(catalog["default_skill"].values()) <= catalog["skills"]
