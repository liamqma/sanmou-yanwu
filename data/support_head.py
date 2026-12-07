from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import torch
from torch import nn

KINDS = ("hero", "orange", "purple")
KIND = {k: i for i, k in enumerate(KINDS)}
HEADS = 4
FUSION = 10
DATABASE = Path("web/public/game-data/database.json")
SETTINGS = {"dropout": 0.3, "pretrain_epochs": 12, "finetune_epochs": 9, "lr": 3e-3, "ft_lr": 1e-3,
            "weight_decay": 1e-4, "pretrain_batch": 512, "finetune_batch": 64, "lineup_repeat": 10}


class SupportHead(nn.Module):
    def __init__(self, cards, width, dropout=SETTINGS["dropout"]):
        super().__init__()
        self.query = nn.Embedding(len(KINDS), width)
        self.bias = nn.Parameter(torch.zeros(len(KINDS), cards))
        self.drop = nn.Dropout(dropout)
        self.att = nn.MultiheadAttention(width, HEADS, dropout=dropout, batch_first=True)
        self.mlp = nn.Sequential(nn.LayerNorm(width), nn.Linear(width, width), nn.GELU(approximate="tanh"),
                                 nn.Dropout(dropout), nn.Linear(width, width))
        self.scale = width ** -0.5

    def forward(self, cards, pool, pad, kinds):
        x = self.drop(cards[pool])
        h = self.att(self.query(kinds)[:, None], x, x, key_padding_mask=pad)[0][:, 0]
        q = h + self.mlp(h)
        return q @ cards.T * self.scale + self.bias[kinds]


def database_cards(path=DATABASE):
    db = json.loads(Path(path).read_text(encoding="utf-8"))
    own = {h.get("skill") for h in db["heroes"].values() if h.get("skill")}
    colour = {n: s.get("color") for n, s in db["skills"].items()}
    regular = {n for n, s in db["skills"].items() if n not in own and s.get("shadow") is not True}
    return colour, regular


def load_support_lineups(directory=Path("data/battles"), database=DATABASE):
    colour, _ = database_cards(database)
    sides = {}
    for path in sorted(Path(directory).glob("*.json")):
        raw = json.loads(path.read_text(encoding="utf-8"))
        m = raw.get("match")
        if not m:
            continue
        for side in ("1", "2"):
            if len(raw[side]) == 3 and all(len(h["skills"]) == 3 for h in raw[side]):
                key = (m["seriesId"], m["gameId"], m["players"][side]["id"])
                sides.setdefault(key, {}).setdefault(m["team"], raw[side])
    out, seen = [], set()
    for (_, game, player), teams in sorted(sides.items()):
        if len(teams) != 3:
            continue
        heroes = [h for t in sorted(teams) for h in teams[t]]
        lineup = tuple(sorted(tuple(sorted((h["name"], tuple(sorted(h["skills"][1:]))) for h in teams[t]))
                              for t in teams))
        if len({h["name"] for h in heroes}) != 9 or len({s for h in heroes for s in h["skills"][1:]}) != 18:
            continue
        if (player, lineup) in seen:
            continue
        seen.add((player, lineup))
        hero = [h["name"] for h in heroes if h.get("red", 0) > 0 or (h.get("skillRed") or [0])[0] > 0]
        skills = [s for h in heroes for s, r in zip(h["skills"][1:], (h.get("skillRed") or [0, 0, 0])[1:3])
                  if r > 0]
        out.append({"player": player, "game": int(game), "lineup": lineup,
                    "heroes": [h for t in lineup for h, _ in t],
                    "skills": [s for t in lineup for _, p in t for s in p],
                    "support_hero": hero,
                    "orange": sorted(s for s in skills if colour.get(s) == "orange"),
                    "purple": sorted(s for s in skills if colour.get(s) == "purple")})
    return out


def task(row, kind):
    if kind == "hero":
        if len(row["support_hero"]) != 1:
            return None
        drop = set(row["orange"]) | set(row["purple"])
        return (row["support_hero"], [h for h in row["heroes"] if h != row["support_hero"][0]],
                [s for s in row["skills"] if s not in drop])
    if kind == "orange":
        if len(row["orange"]) != 2:
            return None
        drop = set(row["orange"]) | set(row["purple"])
        return row["orange"], list(row["heroes"]), [s for s in row["skills"] if s not in drop]
    if len(row["purple"]) != 1:
        return None
    return row["purple"], list(row["heroes"]), [s for s in row["skills"] if s != row["purple"][0]]


class Space:
    def __init__(self, saved, cards=None):
        self.heroes, self.skills = list(saved["heroes"][2:]), list(saved["skills"][2:])
        self.id = {("hero", n): i for i, n in enumerate(self.heroes)}
        self.id.update({("skill", n): len(self.heroes) + i for i, n in enumerate(self.skills)})
        self.nh, self.size = len(self.heroes), len(self.id)
        if cards is None:
            m = saved["model"]
            cards = torch.cat([m["hero.weight"][2:], m["skill.weight"][2:]])
        self.cards = cards.detach().float()

    def tokens(self, heroes, skills):
        return [self.id[("hero", h)] for h in heroes if ("hero", h) in self.id] + \
               [self.id[("skill", s)] for s in skills if ("skill", s) in self.id]

    def card(self, kind, name):
        return self.id.get(("hero" if kind == "hero" else "skill", name))


def label_examples(space, rows, colour, regular):
    site = [s for s in space.skills if s in regular]
    out = []
    for r in rows:
        for kind in KINDS:
            t = task(r, kind)
            if not t:
                continue
            truth, pool_h, pool_s = t
            if kind == "hero":
                cands = [h for h in space.heroes if h not in set(pool_h)]
            else:
                cands = [s for s in site if s not in set(pool_s) and (kind == "orange" or colour.get(s) == "purple")]
            m = torch.zeros(space.size, dtype=torch.bool)
            m[[space.card(kind, c) for c in cands]] = True
            tid = [i for i in (space.card(kind, x) for x in truth) if i is not None and m[i]]
            if tid:
                out.append((space.tokens(pool_h, pool_s), m, tid, KIND[kind]))
    return out


def hide_one_sets(space, teams, lineups, repeat):
    sets = [space.tokens([h for h, _ in t], [s for _, p in t for s in p]) for t in teams]
    sets += [space.tokens(r["heroes"], r["skills"]) for r in lineups] * repeat
    return [s for s in sets if len(s) >= 4]


def hide_one_batch(space, sets, rng):
    out = []
    for s in sets:
        j = int(rng.integers(len(s)))
        hidden, pool = s[j], s[:j] + s[j + 1:]
        m = torch.zeros(space.size, dtype=torch.bool)
        if hidden < space.nh:
            m[:space.nh], kind = True, KIND["hero"]
        else:
            m[space.nh:], kind = True, KIND["orange"]
        m[pool] = False
        out.append((pool, m, [hidden], kind))
    return out


def collate(examples, size):
    width = max(len(e[0]) for e in examples)
    pool = torch.zeros(len(examples), width, dtype=torch.long)
    pad = torch.ones(len(examples), width, dtype=torch.bool)
    target = torch.zeros(len(examples), size)
    for i, (p, _, tid, _) in enumerate(examples):
        pool[i, :len(p)] = torch.tensor(p)
        pad[i, :len(p)] = False
        target[i, tid] = 1.0 / len(tid)
    return pool, pad, torch.stack([e[1] for e in examples]), target, torch.tensor([e[3] for e in examples])


def run_epochs(head, space, epochs, lr, batch, rng, sample):
    opt = torch.optim.AdamW(head.parameters(), lr=lr, weight_decay=SETTINGS["weight_decay"])
    head.train()
    for _ in range(epochs):
        data = sample(rng)
        order = rng.permutation(len(data))
        for i in range(0, len(order), batch):
            pool, pad, masks, target, kinds = collate([data[j] for j in order[i:i + batch]], space.size)
            logits = head(space.cards, pool, pad, kinds).masked_fill(~masks, -1e9)
            loss = -(target * logits.log_softmax(-1)).sum(-1).mean()
            opt.zero_grad()
            loss.backward()
            opt.step()


def fit_support_head(saved, lineups, seed, database=DATABASE):
    colour, regular = database_cards(database)
    space = Space(saved)
    torch.manual_seed(seed)
    rng = np.random.default_rng(seed)
    head = SupportHead(space.size, space.cards.shape[1])
    teams = [[(h, tuple(p)) for h, p in t] for t, _ in saved["teams"]]
    sets = hide_one_sets(space, teams, lineups, SETTINGS["lineup_repeat"])
    run_epochs(head, space, SETTINGS["pretrain_epochs"], SETTINGS["lr"], SETTINGS["pretrain_batch"], rng,
               lambda g: hide_one_batch(space, sets, g))
    with torch.no_grad():
        head.bias[KIND["purple"]] = head.bias[KIND["orange"]]
        head.query.weight[KIND["purple"]] = head.query.weight[KIND["orange"]]
    examples = label_examples(space, lineups, colour, regular)
    run_epochs(head, space, SETTINGS["finetune_epochs"], SETTINGS["ft_lr"], SETTINGS["finetune_batch"], rng,
               lambda g: examples)
    return {"state": {k: v.detach().clone() for k, v in head.state_dict().items()},
            "settings": {"cards": space.size, "width": space.cards.shape[1], "heads": HEADS, "seed": seed,
                         "lineups": len(lineups), "examples": len(examples), **SETTINGS}}


def attach_support_head(path, lineups, seed, database=DATABASE):
    saved = torch.load(path, weights_only=False)
    saved["support"] = fit_support_head(saved, lineups, seed, database)
    torch.save(saved, path)
    return saved["support"]["settings"]


class SupportRanker:
    def __init__(self, saved, cards=None):
        self.space = Space(saved, cards)
        settings = saved["support"]["settings"]
        assert settings["cards"] == self.space.size
        self.head = SupportHead(settings["cards"], settings["width"]).eval()
        self.head.load_state_dict(saved["support"]["state"])

    @torch.inference_mode()
    def scores(self, kind, heroes, skills, candidates):
        pool = self.space.tokens(heroes, skills)
        known = [c for c in candidates if self.space.card(kind, c) is not None]
        if not pool or not known:
            return {}
        pool = torch.tensor([pool])
        logits = self.head(self.space.cards, pool, torch.zeros_like(pool, dtype=torch.bool),
                           torch.tensor([KIND[kind]]))[0]
        return {c: float(logits[self.space.card(kind, c)]) for c in known}


def fuse(lineup_order, head_scores):
    head_order = sorted(head_scores, key=lambda c: (-head_scores[c], c))
    score = {c: 1 / (FUSION + i + 1) for i, c in enumerate(lineup_order)}
    for i, c in enumerate(head_order):
        score[c] += 1 / (FUSION + i + 1)
    return sorted(score, key=lambda c: (-score[c], c))
