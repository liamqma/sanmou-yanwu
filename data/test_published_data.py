from __future__ import annotations

import ast
import hashlib
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_telemetry_data import _MODEL_VERSION_RE  # noqa: E402
from telemetry_incremental_state import LINEUP_MODEL_FORMAT  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DATABASE = ROOT / "web/public/game-data/database.json"
MODEL = ROOT / "web/public/game-data/lineup_model.json"
WEIGHTS = ROOT / "web/public/game-data/lineup_model.bin"
CARD_ART = ROOT / "web/public/game-assets/manifest.json"
TEACHER = ROOT / "data/lineup_teacher.json"
TEACHER_CODE = ROOT / "data/lineup_teacher.py"
TRAINER_CODE = ROOT / "data/lineup_net.py"
SKILL_FIELDS = {"color", "type", "prob", "desc", "season"}
STATS_TOTAL_NO_LEVEL_5_HERO_REACHES = 500


def _load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def _constants(code: Path, *names: str) -> list:
    assigned = {
        node.targets[0].id: node.value
        for node in ast.parse(code.read_text(encoding="utf-8")).body
        if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name)
    }
    return [ast.literal_eval(assigned[name]) for name in names]


def test_lineup_model_files_are_what_the_exporter_wrote():
    text = MODEL.read_text(encoding="utf-8")
    meta = json.loads(text)
    assert text == json.dumps(meta, ensure_ascii=False, separators=(",", ":")) + "\n"
    version = meta.pop("version")
    digest = hashlib.sha256(
        WEIGHTS.read_bytes()
        + json.dumps(meta, ensure_ascii=False, sort_keys=True).encode()
    ).hexdigest()[:16]
    assert version.partition(":")[2] == digest


def test_lineup_model_tensors_fill_the_weights_file_exactly():
    end = 0
    for offset, *shape in sorted(_load(MODEL)["tensors"].values()):
        assert offset == end
        end += math.prod(shape)
    assert end * 4 == WEIGHTS.stat().st_size


def test_lineup_model_carries_a_support_head_over_its_whole_vocabulary():
    model = _load(MODEL)
    head, tensors = model["support"], model["tensors"]
    cards = len(model["heroes"]) + len(model["skills"]) - 4
    assert head["kinds"] == ["hero", "orange", "purple"]
    assert head["cards"] == cards
    assert tensors["support.bias"][1:] == [3, cards]
    assert tensors["support.query.weight"][1:] == [3, model["width"]]


def test_telemetry_builder_takes_the_lineup_model_version_as_the_lineup_format():
    version = _load(MODEL)["version"]
    assert _MODEL_VERSION_RE.fullmatch(version)
    assert int(version.split(":")[0]) == LINEUP_MODEL_FORMAT


def test_lineup_vocabularies_reserve_two_ids_then_list_database_cards_by_code_point():
    model, database = _load(MODEL), _load(DATABASE)
    for kind in ("heroes", "skills"):
        names = model[kind]
        assert names[:2] == ["<UNK>", "<MASK>"]
        assert names[2:] == sorted(set(names[2:]))
        assert set(names[2:]) <= set(database[kind])


def test_lineup_model_was_exported_with_the_weights_the_trainer_evaluates():
    model = _load(MODEL)
    exported = [model["strength_weight"], model["prior_weight"], len(model["references"])]
    assert exported == _constants(TRAINER_CODE, "STRENGTH_WEIGHT", "PRIOR_WEIGHT", "REFERENCES")
    for team in model["references"]:
        assert len(team) == 9
        assert all(hero in range(2, len(model["heroes"])) for hero in team[:3])
        assert all(skill in range(2, len(model["skills"])) for skill in team[3:])


def test_teacher_labels_quote_every_skill_description():
    skills, cards = _load(DATABASE)["skills"], _load(TEACHER)["cards"]
    assert sorted(set(skills) ^ set(cards)) == []
    stale = [name for name in skills if cards[name]["text"] != skills[name]["desc"]]
    assert stale == []


def test_teacher_tags_and_conditions_are_ones_the_trainer_reads():
    database, teacher = _load(DATABASE), _load(TEACHER)
    type_tags, card_tags, carrier_forms, team_forms = _constants(
        TEACHER_CODE, "TYPE_TAGS", "CARD_TAGS", "CARRIER_FORMS", "TEAM_FORMS"
    )
    declared = set(teacher["tags"])
    assert declared == set(card_tags)
    for card in teacher["cards"].values():
        assert set(card["tags"]) <= declared
    regular = set(database["skills"]) - {
        hero["skill"] for hero in database["heroes"].values()
    }
    for condition in teacher["conditions"]:
        assert condition["skill"] in regular
        assert condition["form"] in carrier_forms + team_forms
        assert set(condition["tags"]) <= declared | set(type_tags.values())
        assert ("max" in condition) == (condition["form"] == "team_max")


def test_skill_descriptions_hold_resolved_values_not_level_ranges():
    skills = _load(DATABASE)["skills"]
    assert [name for name, skill in skills.items() if "→" in skill["desc"]] == []


def test_hero_stats_total_what_only_level_50_values_reach():
    totals = {
        name: sum(hero["stats"].values())
        for name, hero in _load(DATABASE)["heroes"].items()
    }
    assert {
        name: total
        for name, total in totals.items()
        if total < STATS_TOTAL_NO_LEVEL_5_HERO_REACHES
    } == {}


def test_hero_records_share_one_shape_and_no_signature_skill():
    heroes = _load(DATABASE)["heroes"]
    for hero in heroes.values():
        assert set(hero) == {"skill", "camp", "troop", "stats", "season"}
        assert set(hero["stats"]) == {"wl", "zl", "ts", "xg"}
    signatures = [hero["skill"] for hero in heroes.values()]
    assert len(set(signatures)) == len(signatures)


def test_skill_records_hold_the_fields_and_values_their_readers_know():
    (type_tags,) = _constants(TEACHER_CODE, "TYPE_TAGS")
    for skill in _load(DATABASE)["skills"].values():
        assert SKILL_FIELDS <= set(skill) <= SKILL_FIELDS | {"shadow"}
        assert skill["color"] in ("orange", "purple")
        assert skill["type"] in type_tags
        assert skill["prob"] in range(1, 101)
        assert skill["desc"].strip()


def test_every_season_up_to_the_newest_brings_heroes_and_skills():
    database = _load(DATABASE)
    hero_seasons = {hero["season"] for hero in database["heroes"].values()}
    skill_seasons = {skill["season"] for skill in database["skills"].values()}
    assert hero_seasons == skill_seasons == set(range(1, max(hero_seasons) + 1))


def test_every_database_hero_is_an_orange_card():
    cards = _load(CARD_ART)["heroes"]
    assert {cards[name]["quality"] for name in _load(DATABASE)["heroes"]} == {"orange"}
