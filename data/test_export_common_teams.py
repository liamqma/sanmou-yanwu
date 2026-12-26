from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

COMMAND = Path(__file__).resolve().parent / "export_common_teams.py"
SKILLS = {
    "祝融": "南疆烈刃",
    "孟获": "雄护南疆",
    "袁绍": "四世三公",
    "貂蝉": "闭月",
    "钟会": "怀锋献策",
    "姜维": "胆识过人",
}


def hero(name: str, first: str, second: str, red: int = 0) -> dict:
    return {
        "name": name,
        "skills": [SKILLS[name], first, second],
        "red": red,
        "skillRed": [0, 0, 0],
        "support": red > 0,
        "supportSkills": [],
    }


def battle(
    first: list[dict],
    second: list[dict],
    players: tuple[tuple[str, str], tuple[str, str]],
    winner: str = "1",
    stage: str = "州内淘汰赛",
    round_name: str = "1/8决赛",
    series: str = "甲组",
    formations: tuple[str, str] = ("雁形阵", "箕形阵"),
    season: int = 18,
) -> dict:
    return {
        "1": first,
        "2": second,
        "winner": winner,
        "season": season,
        "formations": {"1": {"name": formations[0]}, "2": {"name": formations[1]}},
        "match": {
            "stage": stage,
            "region": "测试赛区",
            "round": round_name,
            "series": series,
            "game": 1,
            "team": 1,
            "players": {
                "1": {"id": players[0][0], "name": players[0][1], "union": "联盟"},
                "2": {"id": players[1][0], "name": players[1][1], "union": "联盟"},
            },
        },
    }


def south(red: int = 0, skill: str = "锐不可当") -> list[dict]:
    return [
        hero("祝融", "威名显赫", skill, red),
        hero("孟获", "合聚群雄", "避其锐气"),
        hero("袁绍", "胜敌益强", "及锋而试"),
    ]


def charm() -> list[dict]:
    return [
        hero("貂蝉", "天下骁锐", "同舟共济"),
        hero("孟获", "合聚群雄", "披坚执锐"),
        hero("祝融", "威名显赫", "锐不可当"),
    ]


def wei() -> list[dict]:
    return [
        hero("钟会", "蹈锋饮血", "随机应变"),
        hero("姜维", "胜敌益强", "惩前毖后"),
        hero("袁绍", "伏兵四起", "十面埋伏"),
    ]


def run(tmp_path: Path, files: dict[str, dict | str]) -> tuple[subprocess.CompletedProcess, dict | None]:
    battles = tmp_path / "battles"
    battles.mkdir()
    for name, content in files.items():
        text = content if isinstance(content, str) else json.dumps(content, ensure_ascii=False)
        (battles / name).write_text(text, encoding="utf-8")
    output = tmp_path / "out" / "common_teams.json"
    done = subprocess.run(
        [sys.executable, str(COMMAND), "--battles", str(battles), "--output", str(output)],
        capture_output=True,
        text=True,
    )
    return done, json.loads(output.read_text(encoding="utf-8")) if output.exists() else None


def test_every_knockout_date_and_stage_is_ranked_by_player_entries_and_builds_newest_first(tmp_path: Path):
    files = {
        "2026-12-04-100000_cache_1.json": battle(wei(), charm(), (("p9", "旧甲"), ("p8", "旧乙"))),
        "2026-12-04-100001_cache_2.json": battle(
            wei(), south(), (("p7", "旧丙"), ("p3", "丙")), formations=("雁形阵", "箕形阵")
        ),
        "2026-12-05-090000_cache_3.json": battle(
            wei(),
            south(),
            (("p1", "甲"), ("p2", "乙")),
            winner="2",
            stage="跨州淘汰赛",
            round_name="决赛",
            series="总决赛",
        ),
        "2026-12-12-090000_cache_8.json": battle(charm(), charm(), (("p1", "甲"), ("p2", "乙")), stage="跨州小组赛"),
        "2026-12-12-100000_cache_3.json": {"1": wei(), "2": south(), "winner": "1"},
        "screenshot_1791697419969.json": battle(charm(), charm(), (("p1", "甲"), ("p2", "乙"))),
        "2026-12-11-100000_cache_4.json": battle(
            south(), charm(), (("p1", "甲"), ("p2", "乙")), winner="2", round_name="半决赛", series="半决赛1"
        ),
        "2026-12-11-100001_cache_5.json": battle(
            south(5, "十面埋伏"),
            wei(),
            (("p3", "丙"), ("p4", "丁")),
            round_name="决赛",
            series="季军争夺战",
            formations=("方圆阵", "箕形阵"),
        ),
        "2026-12-11-100002_cache_6.json": battle(
            south(), charm(), (("p5", "戊"), ("p2", "乙")), winner="1"
        ),
        "2026-12-11-100003_cache_7.json": battle(
            south(5, "十面埋伏"),
            charm(),
            (("p3", "丙"), ("p6", "己")),
            formations=("方圆阵", "雁形阵"),
        ),
        "2026-12-11-100004_cache_9.json": battle(
            south(0, "未知战法"), charm(), (("p10", "庚"), ("p11", "辛")), formations=("锋矢阵", "雁形阵")
        ),
    }
    done, result = run(tmp_path, files)

    assert done.returncode == 0, done.stderr
    assert "未知战法" in done.stdout
    assert result["date"] == "2026-12-11"
    assert "stage" not in result
    assert [team["players"] for team in result["teams"]] == [6, 4, 4]
    assert [sorted(h["name"] for h in team["builds"][0]["heroes"]) for team in result["teams"]] == [
        ["孟获", "祝融", "袁绍"],
        ["姜维", "袁绍", "钟会"],
        ["孟获", "祝融", "貂蝉"],
    ]
    southern = result["teams"][0]["builds"]
    assert [build["formation"] for build in southern] == ["方圆阵", "雁形阵", "箕形阵"]
    assert southern[0] == {
        "formation": "方圆阵",
        "heroes": [
            {"name": "祝融", "skills": ["威名显赫", "十面埋伏"], "red": 5},
            {"name": "孟获", "skills": ["合聚群雄", "避其锐气"], "red": 0},
            {"name": "袁绍", "skills": ["胜敌益强", "及锋而试"], "red": 0},
        ],
    }
    assert all("未知战法" not in hero["skills"] for build in southern for hero in build["heroes"])
    assert [build["formation"] for build in result["teams"][2]["builds"]] == ["箕形阵", "雁形阵"]
    text = json.dumps(result, ensure_ascii=False)
    for secret in ("甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "p1", "p2", "p3", "联盟", "测试赛区"):
        assert secret not in text


def test_a_newer_tournament_on_an_older_season_server_stays_out_of_the_list(tmp_path: Path):
    files = {
        "2026-12-19-100000_cache_1.json": battle(wei(), south(), (("p1", "甲"), ("p2", "乙"))),
        "2026-12-25-100000_cache_2.json": battle(charm(), charm(), (("p3", "丙"), ("p4", "丁")), season=1),
        "2026-12-25-100001_cache_3.json": battle(charm(), charm(), (("p5", "戊"), ("p6", "己")), season=1),
        "2026-12-25-100002_cache_4.json": battle(charm(), wei(), (("p7", "庚"), ("p8", "辛")), season=1),
    }
    done, result = run(tmp_path, files)

    assert done.returncode == 0, done.stderr
    assert result["date"] == "2026-12-19"
    assert [team["players"] for team in result["teams"]] == [1, 1]
    assert [sorted(h["name"] for h in team["builds"][0]["heroes"]) for team in result["teams"]] == [
        ["姜维", "袁绍", "钟会"],
        ["孟获", "祝融", "袁绍"],
    ]


def test_preserves_innate_and_carried_skill_levels_in_their_exact_slots(tmp_path: Path):
    team = south(2)
    team[0]["skillRed"] = [4, 0, 5]
    team[1]["skillRed"] = [0, 3, 0]
    team[2].pop("skillRed")
    done, result = run(tmp_path, {"2026-12-11-100000_cache_1.json": battle(team, wei(), (("1", "甲"), ("2", "乙")))})
    assert done.returncode == 0
    teams = [entry["builds"][0]["heroes"] for entry in result["teams"]]
    first, second, third = next(heroes for heroes in teams if heroes[0]["name"] == "祝融")
    assert (first["red"], first["grade"], first["carriedRed"]) == (2, 4, [0, 5])
    assert second["carriedRed"] == [3, 0]
    assert "carriedRed" not in third


def test_a_folder_without_knockout_battles_fails_without_writing(tmp_path: Path):
    done, result = run(
        tmp_path,
        {
            "2026-12-11-100000_cache_1.json": {"1": wei(), "2": south(), "winner": "1"},
            "2026-12-12-100000_cache_2.json": battle(wei(), south(), (("p1", "甲"), ("p2", "乙")), stage="跨州小组赛"),
        },
    )

    assert done.returncode == 1
    assert "no 淘汰赛 battles" in done.stderr
    assert result is None
