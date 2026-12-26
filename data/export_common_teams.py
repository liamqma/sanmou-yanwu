#!/usr/bin/env python3
"""Write the most common teams of the newest season's knockout tournaments to the site's common-teams file."""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STAGE_SUFFIX = "淘汰赛"
TEAM_COUNT = 12
BUILD_COUNT = 3
FILE_DATE = re.compile(r"^(\d{4}-\d{2}-\d{2})")
ROUND_RANK = {"1/8决赛": 1, "1/4决赛": 2, "半决赛": 3}
FINAL_RANK = {"季军争夺战": 4, "总决赛": 5}


def round_rank(match: dict) -> int:
    name = match.get("round")
    if name == "决赛":
        return FINAL_RANK.get(match.get("series"), 0)
    return ROUND_RANK.get(name, 0)


def read_battles(folder: Path) -> list[tuple[str, dict]]:
    battles = []
    for path in sorted(folder.glob("*.json")):
        dated = FILE_DATE.match(path.name)
        if not dated:
            continue
        battle = json.loads(path.read_text(encoding="utf-8"))
        match = battle.get("match")
        if not isinstance(match, dict) or not str(match.get("stage") or "").endswith(STAGE_SUFFIX):
            continue
        battles.append((dated.group(1), battle))
    return battles


def read_cards(path: Path) -> tuple[set[str], set[str]]:
    database = json.loads(path.read_text(encoding="utf-8"))
    return set(database["heroes"]), set(database["skills"])


def hero_setup(hero: dict) -> dict:
    setup = {"name": hero["name"], "skills": list(hero["skills"][1:3]), "red": int(hero.get("red") or 0)}
    grade, first, second = (list(hero.get("skillRed") or []) + [0, 0, 0])[:3]
    if grade:
        setup["grade"] = int(grade)
    if first or second:
        setup["carriedRed"] = [int(first or 0), int(second or 0)]
    return setup


def build_of(battle: dict, side: str) -> dict:
    return {
        "formation": battle["formations"][side]["name"],
        "heroes": [hero_setup(hero) for hero in battle[side]],
    }


def unknown_cards(build: dict, heroes: set[str], skills: set[str]) -> list[str]:
    return [hero["name"] for hero in build["heroes"] if hero["name"] not in heroes] + [
        skill for hero in build["heroes"] for skill in hero["skills"] if skill not in skills
    ]


def newest_season(battles: list[tuple[str, dict]]) -> list[tuple[str, dict]]:
    seasons = [int(battle.get("season") or 0) for _, battle in battles]
    return [entry for entry, season in zip(battles, seasons) if season == max(seasons)]


def common_teams(battles: list[tuple[str, dict]], cards: tuple[set[str], set[str]]) -> tuple[dict, list[str]]:
    if not battles:
        raise ValueError(f"no {STAGE_SUFFIX} battles found")
    battles = newest_season(battles)
    date = max(day for day, _ in battles)
    fielded: dict[frozenset, set[tuple[str, str]]] = defaultdict(set)
    reached: dict[tuple[str, str], int] = defaultdict(int)
    wins: dict[tuple[str, str, frozenset], int] = defaultdict(int)
    used: dict[tuple[str, str, frozenset], list[dict]] = defaultdict(list)
    names: dict[str, str] = {}
    for day, battle in battles:
        match = battle["match"]
        for side in ("1", "2"):
            player = match["players"][side]
            entry = (day, str(player["id"]))
            names[entry[1]] = str(player.get("name") or "")
            heroes = frozenset(hero["name"] for hero in battle[side])
            fielded[heroes].add(entry)
            reached[entry] = max(reached[entry], round_rank(match))
            if str(battle.get("winner")) == side:
                wins[(*entry, heroes)] += 1
            build = build_of(battle, side)
            if build not in used[(*entry, heroes)]:
                used[(*entry, heroes)].append(build)
    ranked = sorted(fielded, key=lambda heroes: (-len(fielded[heroes]), sorted(heroes)))
    teams: list[dict] = []
    dropped: list[str] = []
    for heroes in ranked:
        if len(teams) == TEAM_COUNT:
            break
        candidates = sorted(
            (
                (
                    tuple(-int(part) for part in day.split("-")),
                    -reached[(day, player_id)],
                    -wins[(day, player_id, heroes)],
                    names[player_id],
                    player_id,
                    index,
                    build,
                )
                for day, player_id in fielded[heroes]
                for index, build in enumerate(used[(day, player_id, heroes)])
            ),
            key=lambda row: row[:6],
        )
        builds: list[dict] = []
        for *_, build in candidates:
            missing = unknown_cards(build, *cards)
            if missing:
                dropped.append(f"{'、'.join(sorted(heroes))}: {'、'.join(missing)}")
                continue
            if build not in builds:
                builds.append(build)
            if len(builds) == BUILD_COUNT:
                break
        if builds:
            teams.append({"players": len(fielded[heroes]), "builds": builds})
    return {"date": date, "teams": teams}, dropped


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--battles", type=Path, default=ROOT / "data/battles")
    parser.add_argument("--database", type=Path, default=ROOT / "web/public/game-data/database.json")
    parser.add_argument("--output", type=Path, default=ROOT / "web/public/game-data/common_teams.json")
    args = parser.parse_args(argv)
    try:
        result, dropped = common_teams(read_battles(args.battles), read_cards(args.database))
    except (OSError, KeyError, ValueError) as error:
        print(f"common teams export failed: {error}", file=sys.stderr)
        return 1
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for line in dropped:
        print(f"dropped a build with unknown cards: {line}")
    print(f"{len(result['teams'])} teams up to {result['date']} written to {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
