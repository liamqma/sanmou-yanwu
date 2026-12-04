from __future__ import annotations

import argparse
from collections import Counter
import json
from pathlib import Path
import sys

import numpy as np

TYPE_TAGS = {"主动": "active", "追击": "pursuit", "指挥": "command", "被动": "passive"}
CARD_TAGS = ("heal", "damage", "magic", "physical", "normal_attack")
CARRIER_FORMS = ("innate_has", "carrier_has", "carrier_lacks")
TEAM_FORMS = ("team_max", "team_innate_has")
MAX_REAL_VIOLATION = 0.10
USUAL_USES = 3


class Labels:
    def __init__(self, labels_path, database_path):
        raw = json.loads(Path(labels_path).read_text())
        database = json.loads(Path(database_path).read_text())
        skills = database["skills"]
        self.innate = {hero: row["skill"] for hero, row in database["heroes"].items()}
        innate_skills = set(self.innate.values())
        self.tags, self.missing, self.stale = {}, [], []
        for name, row in skills.items():
            card = raw["cards"].get(name)
            if card is None:
                self.missing.append(name)
            elif card["text"] != row["desc"]:
                self.stale.append(name)
            else:
                self.tags[name] = frozenset(card["tags"]) | {TYPE_TAGS[row["type"]]}
        self.conditions, self.dropped = [], []
        known_tags = set(CARD_TAGS) | set(TYPE_TAGS.values())
        for condition in raw["conditions"]:
            skill = condition["skill"]
            if skill not in skills or skill in innate_skills:
                reason = "not a regular skill of the database"
            elif skill not in self.tags:
                reason = "its description changed or has no label"
            elif condition["form"] not in CARRIER_FORMS + TEAM_FORMS or not set(condition["tags"]) <= known_tags:
                reason = "unknown form or tag"
            else:
                self.conditions.append(condition)
                continue
            self.dropped.append((condition, reason))

    def hero_tags(self, hero):
        return self.tags.get(self.innate.get(hero))


class Teacher:
    def __init__(self, labels, vocab, teams_count, th, ts, fit, pairs=48, log=print):
        self.pairs = pairs
        used = sorted({tag for c in labels.conditions for tag in c["tags"]})
        self.hero_has = {tag: np.array([tag in (labels.hero_tags(n) or ()) for n in vocab.heroes])
                         for tag in used}
        self.skill_has = {tag: np.array([tag in labels.tags.get(n, ()) for n in vocab.skills])
                          for tag in used}
        self.hero_known = np.array([labels.hero_tags(n) is not None for n in vocab.heroes])
        self.skill_known = np.array([n in labels.tags for n in vocab.skills])
        self.empty_hero = vocab.h[""]
        self.hero_known[self.empty_hero] = self.skill_known[vocab.s[""]] = True
        self.conditions = [dict(c, subject=vocab.s[c["skill"]]) for c in labels.conditions
                           if c["skill"] in vocab.s]
        self.by_subject = {}
        self.usual = frozenset()
        weight = np.array([teams_count[t] for t in sorted(teams_count)])
        uses, broken = Counter(), Counter()
        for n in range(len(th)):
            for i in self.present(ts[n]):
                uses[i] += weight[n]
            for i in self.breaks(th[n], ts[n]):
                broken[i] += weight[n]
        self.report = []
        kept = []
        for i, c in enumerate(self.conditions):
            rate = broken[i] / uses[i] if uses[i] else 0.0
            row = {"skill": c["skill"], "form": c["form"], "tags": c["tags"], "uses": int(uses[i]),
                   "violation": round(float(rate), 4), "active": bool(rate <= MAX_REAL_VIOLATION)}
            if "max" in c:
                row["max"] = c["max"]
            self.report.append(row)
            if row["active"]:
                kept.append(c)
        self.report += [{"skill": c["skill"], "form": c["form"], "tags": c["tags"], "uses": 0,
                         "violation": None, "active": False, "reason": reason}
                        for c, reason in labels.dropped]
        self.report += [{"skill": c["skill"], "form": c["form"], "tags": c["tags"], "uses": 0,
                         "violation": None, "active": False, "reason": "never carried in the training teams"}
                        for c in labels.conditions if c["skill"] not in vocab.s]
        self.conditions = kept
        for c in kept:
            self.by_subject.setdefault(c["subject"], []).append(c)
        carrier_subjects = {c["subject"] for c in kept if c["form"] in CARRIER_FORMS}
        pairs_seen = Counter()
        for n in range(len(th)):
            for i in range(3):
                for skill in ts[n, i]:
                    if skill in carrier_subjects:
                        pairs_seen[(int(th[n, i]), int(skill))] += weight[n]
        self.usual = frozenset(key for key, count in pairs_seen.items() if count >= USUAL_USES)
        self.th, self.ts, self.fit = th, ts, fit
        flat = ts[fit].reshape(len(fit), 6)
        self.carriers = {subject: fit[(flat == subject).any(1)] for subject in self.by_subject}
        known_heroes = np.flatnonzero(self.hero_known)
        known_heroes = known_heroes[known_heroes != self.empty_hero]
        known_skills = np.flatnonzero(self.skill_known)
        known_skills = known_skills[known_skills != vocab.s[""]]
        self.heroes_with = {tag: known_heroes[self.hero_has[tag][known_heroes]] for tag in used}
        self.heroes_without = {tag: known_heroes[~self.hero_has[tag][known_heroes]] for tag in used}
        self.skills_with = {tag: known_skills[self.skill_has[tag][known_skills]] for tag in used}
        self.skills_without = {tag: known_skills[~self.skill_has[tag][known_skills]] for tag in used}
        self.active = bool(kept)
        log(f"teacher: {len(kept)} of {len(self.report)} conditions active, "
            f"{len(labels.missing)} cards without a label, {len(labels.stale)} with a changed description, "
            f"{len(self.usual)} usual pairings exempt")
        for row in self.report:
            if not row["active"]:
                why = row.get("reason") or f"real teams break it {100 * row['violation']:.1f}% of {row['uses']} uses"
                log(f"teacher: off {row['skill']} {row['form']} {'/'.join(row['tags'])}: {why}")

    def present(self, s):
        cards = set(s.ravel().tolist())
        return [i for i, c in enumerate(self.conditions) if c["subject"] in cards]

    def has(self, table, tags, index):
        return any(table[tag][index] for tag in tags)

    def broken(self, h, s, condition, exempt=True):
        if not (self.hero_known[h].all() and self.skill_known[s].all()):
            return False
        form, tags, subject = condition["form"], condition["tags"], condition["subject"]
        for i in range(3):
            for k in range(2):
                if s[i, k] != subject:
                    continue
                if form == "team_max":
                    count = sum(self.has(self.hero_has, tags, x) for x in h) \
                        + sum(self.has(self.skill_has, tags, x) for x in s.ravel())
                    if count > condition["max"]:
                        return True
                    continue
                if form == "team_innate_has":
                    if (h != self.empty_hero).all() and not any(self.has(self.hero_has, tags, x) for x in h):
                        return True
                    continue
                if exempt and (int(h[i]), int(subject)) in self.usual:
                    continue
                innate = self.has(self.hero_has, tags, h[i])
                other = self.has(self.skill_has, tags, s[i, 1 - k])
                if form == "innate_has" and not innate:
                    return True
                if form == "carrier_has" and not (innate or other):
                    return True
                if form == "carrier_lacks" and (innate or other):
                    return True
        return False

    def breaks(self, h, s, exempt=False):
        return [i for i in self.present(s) if self.broken(h, s, self.conditions[i], exempt)]

    def insert(self, condition, rng):
        subject = condition["subject"]
        for n in rng.choice(self.fit, size=8):
            h, s = self.th[n], self.ts[n]
            if subject in s:
                continue
            for slot in rng.permutation(6):
                bad = s.copy()
                bad[slot // 2, slot % 2] = subject
                if self.broken(h, bad, condition):
                    return h, s, h, bad
        return None

    def strip(self, condition, rng):
        carriers = self.carriers[condition["subject"]]
        if not len(carriers):
            return None
        n = carriers[rng.integers(len(carriers))]
        form, tags, subject = condition["form"], condition["tags"], condition["subject"]
        h, s = self.th[n].copy(), self.ts[n].copy()
        slots = [(i, k) for i in range(3) for k in range(2) if s[i, k] == subject]
        i, k = slots[rng.integers(len(slots))]

        def draw(pool, taken):
            pool = pool[~np.isin(pool, list(taken))]
            return pool[rng.integers(len(pool))] if len(pool) else None

        def lacking(table):
            pools = [table[tag] for tag in tags]
            return pools[0] if len(pools) == 1 else np.array(sorted(set(pools[0]).intersection(*pools[1:])), dtype=np.int64)

        if form in ("innate_has", "carrier_has"):
            hero = draw(lacking(self.heroes_without), set(h.tolist()))
            if hero is None:
                return None
            h[i] = hero
            if form == "carrier_has":
                other = draw(lacking(self.skills_without), set(s.ravel().tolist()))
                if other is None:
                    return None
                s[i, 1 - k] = other
        elif form == "carrier_lacks":
            other = draw(self.skills_with[tags[rng.integers(len(tags))]], set(s.ravel().tolist()))
            if other is None:
                return None
            s[i, 1 - k] = other
        elif form == "team_max":
            for slot in rng.permutation(6):
                if self.broken(h, s, condition):
                    break
                a, b = divmod(int(slot), 2)
                if (a, b) == (i, k) or self.has(self.skill_has, tags, s[a, b]):
                    continue
                other = draw(self.skills_with[tags[rng.integers(len(tags))]], set(s.ravel().tolist()))
                if other is not None:
                    s[a, b] = other
        else:
            for a in range(3):
                if self.has(self.hero_has, tags, h[a]):
                    hero = draw(lacking(self.heroes_without), set(h.tolist()))
                    if hero is None:
                        return None
                    h[a] = hero
        return (self.th[n], self.ts[n], h, s) if self.broken(h, s, condition) else None

    def sample(self, rng):
        rows = []
        for _ in range(self.pairs):
            condition = self.conditions[rng.integers(len(self.conditions))]
            for make in (self.strip, self.insert) if rng.random() < 0.5 else (self.insert, self.strip):
                found = make(condition, rng)
                if found is not None:
                    rows.append(found)
                    break
        if not rows:
            return None
        real_h, real_s, bad_h, bad_s = (np.array(x) for x in zip(*rows))
        return canonical(real_h, real_s), canonical(bad_h, bad_s)


def canonical(h, s):
    s = np.sort(s, 2)
    order = np.lexsort((s[:, :, 1], s[:, :, 0], h), 1)
    return np.take_along_axis(h, order, 1), np.take_along_axis(s, order[:, :, None], 1)


def main():
    from data import lineup_net

    parser = argparse.ArgumentParser()
    parser.add_argument("--labels", type=Path, default=Path("data/lineup_teacher.json"))
    parser.add_argument("--database", type=Path, default=Path("web/public/game-data/database.json"))
    parser.add_argument("--battles", type=Path, default=Path("data/battles"))
    parser.add_argument("--uploads", type=Path, default=Path("data/web-upload"))
    parser.add_argument("--yanwu-manifest", type=Path, default=Path("data/external/yanwu-release.json"))
    parser.add_argument("--yanwu-cache-dir", type=Path, default=Path(".cache/yanwu"))
    args = parser.parse_args()
    labels = Labels(args.labels, args.database)
    battles = lineup_net.load_battles([args.battles, args.uploads], lineup_net.load_external(args))
    counts = Counter(t for a, b, _, _ in battles for t in (a, b))
    vocab = lineup_net.Vocab(sorted(counts))
    th, ts = vocab.encode(sorted(counts))
    teacher = Teacher(labels, vocab, counts, th, ts, np.arange(len(th)))
    for row in teacher.report:
        rate = "-" if row["violation"] is None else f"{100 * row['violation']:.1f}%"
        limit = f" <= {row['max']}" if "max" in row else ""
        print(f"{'on ' if row['active'] else 'off'} {row['skill']} {row['form']} {'/'.join(row['tags'])}{limit}: "
              f"{row['uses']} uses, broken {rate}{' (' + row['reason'] + ')' if row.get('reason') else ''}")
    for name, cards in (("without a label", labels.missing), ("with a changed description", labels.stale)):
        if cards:
            print(f"cards {name}: {'、'.join(sorted(cards))}")
    return 1 if labels.missing or labels.stale or any(not row["active"] for row in teacher.report) else 0


if __name__ == "__main__":
    sys.exit(main())
