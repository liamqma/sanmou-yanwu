#!/usr/bin/env python3
"""Write the most common teams of the latest 州内淘汰赛 to the site's common-teams file."""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STAGE = "州内淘汰赛"
TEAM_COUNT = 12
BUILD_COUNT = 3
FILE_DATE = re.compile(r"^(\d{4}-\d{2}-\d{2})")
ROUND_RANK = {"1/8决赛": 1, "1/4决赛": 2, "半决赛": 3, "决赛": 4}
FINAL_SERIES = {"总决赛", "季军争夺战"}


def round_rank(match: dict) -> int:
    name = match.get("round")
    if name == "决赛" and match.get("series") not in FINAL_SERIES:
        return 0
    return ROUND_RANK.get(name, 0)


def read_battles(folder: Path) -> list[tuple[str, dict]]:
    battles = []
    for path in sorted(folder.glob("*.json")):
        dated = FILE_DATE.match(path.name)
        if not dated:
            continue
        battle = json.loads(path.read_text(encoding="utf-8"))
        match = battle.get("match")
        if not isinstance(match, dict) or match.get("stage") != STAGE:
            continue
        battles.append((dated.group(1), battle))
    return battles


def build_of(battle: dict, side: str) -> dict:
    return {
        "formation": battle["formations"][side]["name"],
        "heroes": [
            {"name": hero["name"], "skills": list(hero["skills"][1:3]), "red": int(hero.get("red") or 0)}
            for hero in battle[side]
        ],
    }


def common_teams(battles: list[tuple[str, dict]]) -> dict:
    if not battles:
        raise ValueError(f"no {STAGE} battles found")
    date = max(day for day, _ in battles)
    players: dict[frozenset, set[str]] = defaultdict(set)
    reached: dict[str, int] = defaultdict(int)
    wins: dict[tuple[str, frozenset], int] = defaultdict(int)
    used: dict[tuple[str, frozenset], list[dict]] = defaultdict(list)
    names: dict[str, str] = {}
    for day, battle in battles:
        if day != date:
            continue
        match = battle["match"]
        for side in ("1", "2"):
            player = match["players"][side]
            player_id = str(player["id"])
            names[player_id] = str(player.get("name") or "")
            heroes = frozenset(hero["name"] for hero in battle[side])
            players[heroes].add(player_id)
            reached[player_id] = max(reached[player_id], round_rank(match))
            if str(battle.get("winner")) == side:
                wins[(player_id, heroes)] += 1
            build = build_of(battle, side)
            if build not in used[(player_id, heroes)]:
                used[(player_id, heroes)].append(build)
    ranked = sorted(players, key=lambda heroes: (-len(players[heroes]), sorted(heroes)))[:TEAM_COUNT]
    teams = []
    for heroes in ranked:
        candidates = sorted(
            (
                (-reached[player_id], -wins[(player_id, heroes)], names[player_id], player_id, index, build)
                for player_id in players[heroes]
                for index, build in enumerate(used[(player_id, heroes)])
            ),
            key=lambda row: row[:5],
        )
        builds: list[dict] = []
        for *_, build in candidates:
            if build not in builds:
                builds.append(build)
            if len(builds) == BUILD_COUNT:
                break
        teams.append({"players": len(players[heroes]), "builds": builds})
    return {"date": date, "stage": STAGE, "teams": teams}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--battles", type=Path, default=ROOT / "data/battles")
    parser.add_argument("--output", type=Path, default=ROOT / "web/public/game-data/common_teams.json")
    args = parser.parse_args(argv)
    try:
        result = common_teams(read_battles(args.battles))
    except (OSError, KeyError, ValueError) as error:
        print(f"common teams export failed: {error}", file=sys.stderr)
        return 1
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(result['teams'])} teams of {result['date']} written to {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
