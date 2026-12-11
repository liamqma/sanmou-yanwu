# Battle simulator — status ledger

A command-line prototype, not used by `web/`, fitted to captured battle reports and measured against them.

Corpus: 1,077 reports. 234 own battles (185 train / 49 held-out, sha1(battleID) % 5 == 0) and 843 of other players:
27 from the 2026-11-28 跨州淘汰赛 1/8 finals and all 816 of the 2026-12-04 州内淘汰赛 (419 train / 424 held-out
"others", sha1 % 2 == 0). A sample folder not in
`MERGED_SAMPLES` (`load.mjs`) is fresh: all held out, reported as "new". Every constant is fitted on train only.
Last update: 2026-12-11 (round 22, refitted with 14 more own reports).

Keep this file short: one or two lines per confirmed rule (formula, error, sample size), one line per open
hypothesis or "Tried, no gain" entry, no per-round narrative. A round adds at most 5 lines.

## Commands (run in `sim/`, no dependencies; prefix each with `OPENSSL_CONF=/dev/null`)

The reports live outside the repository: `$SGMDTX_RESEARCH`, else a directory named `sgmdtx-research` next to the
checkout or to one of its parent directories. Lineups typed by name and the smoke test's first three checks need
only `fitted.json` and `web/public/game-data/database.json`.

    node cli.mjs --summary [--seeds 200]             # match rates of the corpus against the criteria
    node cli.mjs --battle <id> [--seeds 200] [--log] # a report: simulated distribution next to the real totals
    node cli.mjs --battle <id> --replay [--top 20]   # event-by-event replay, largest deviations
    node cli.mjs --a "名字:战法,战法; ..." [--af 阵型] --b "..." [--bf 阵型] [--seeds 200] [--log]
    node versus.mjs --team "名称|阵型|名字:战法,战法; ..." [--team ...] [--seeds 100] [--since 日期] [--json 文件]
    node compare.mjs [--seeds N] [--top N] [--residuals train|heldOut|others|new] [--no-forward] [--json]
    node fit.mjs [--heals]     # replay tables (damage / heal / property laws, 红度 tables) -> fitted.json
    node calibrate.mjs         # engine scales per skill + outcome shrink -> fitted.json
    node --test                # smoke test (smoke.test.mjs)
    node tune.mjs [--variants] # global damage constants (prints; paste into formulas.mjs)
    node load.mjs --dump <id>  # readable event log of a report

Hero spec: `名字[@盾|弓|枪|骑][+武力|智力|统率|先攻][*红度][^品级]:战法1,战法2` (the innate skill is automatic, at 红度 = 品级; "孙坚2" / "皇甫嵩2" /
"诸葛亮2" / "周瑜2" are the second versions). `versus.mjs` runs configurations against the other players' teams in
the reports (`--keep-own` adds the owner's).

Loop: change a rule -> `fit.mjs` -> `calibrate.mjs` -> `cli.mjs --summary` -> keep only if train AND the held-out
columns improve. Refitting unchanged code returns `fitted.json` byte for byte. A weekly sample: `cli.mjs --summary`
first (it reports the sample as "new"), then add the folder to `MERGED_SAMPLES` and refit.

## What "reproduces a report" means (targets, measured on held-out reports)

Replay: the dice come from the report (who launched, who was hit, crits), the amounts from the model.
1. Damage events within ±5% of the report: >= 95% (an event the model cannot predict counts as a miss).
2. Heal events within ±5%: >= 95%.
3. Chained replay (troops evolve by the predicted amounts): end troops within 500 of the report for >= 95% of heroes.

Forward: only the opening is given (heroes, skills, formation, troop types, base stats, 红度), 200 seeds per report.
4. Real per-side total damage inside the simulated 5%-95% band: >= 85% of sides (a perfect simulator gives 90%).
5. Real number of rounds inside the simulated 5%-95% band: >= 90% of battles.
6. Win / draw / loss: 3-class log-loss at least 0.15 below the base rates, and calibration error (ECE, five bins) <= 0.08.

## Scoreboard (`cli.mjs --summary`, 200 seeds; * = target met)

| check | target | train (604) | held-out (49) | others (424) |
|---|---|---|---|---|
| 1. damage events ±5% | >= 95% | 78.5% | 83.0% | 77.4% |
| 2. heal events ±5% | >= 95% | 89.4% | 90.1% | 88.9% |
| 3. end troops within 500 | >= 95% | 88.4% | 87.0% | 87.2% |
| 4. side damage in band | >= 85% | 72.7% | 75.0% | 66.7% |
| 5. rounds in band | >= 90% | 90.2% * | 89.8% | 86.8% |
| 6. log-loss gain over base rates | >= 0.15 | 0.313 * | 0.253 * | 0.311 * |
| 6. ECE | <= 0.08 | 0.087 | 0.090 | 0.086 |
| winner right in decisive battles | | 78.2% | 86.5% | 78.2% |

- Scoring units, train / held-out / others: damage events 74,224 / 6,904 / 51,675, heal events 37,631 / 3,363 / 26,210, heroes 3,386 / 285 / 2,397, sides 1,171 / 96 / 829.
- The 816 reports of 2026-12-04 before any refit ("new"): damage 66.4%, heal 87.8%, end troops 76.0%, side damage 55.4%, rounds 84.7%, log-loss gain 0.123, ECE 0.126, winner 74.8%. Eight seed sets after round 21: log-loss gain 0.324 / 0.122 / 0.309, ECE 0.084 / 0.143 / 0.081; with the 品级 and 红度 factors: 0.331 / 0.130 / 0.323, ECE 0.086 / 0.134 / 0.083, winner 78.9 / 83.1 / 79.3% (one held-out set then gave 0.151; the eight ran 0.090 to 0.153). After round 22 on 1,063 reports: 0.318 / 0.221 / 0.314, ECE 0.083 / 0.111 / 0.083, winner 78.9 / 86.1 / 78.5%; on 1,077: 0.315 / 0.246 / 0.313, ECE 0.084 / 0.103 / 0.084, winner 78.9 / 86.5 / 78.3%.
- Forward rows are judged on the mean of several seed sets: from one set to the next the held-out log-loss gain varies by 0.010-0.019 (standard deviation), the ECE by 0.008-0.018 and coverage by about ±4 points.
- Not met: 1-4; 5 on held-out and others; the ECE of 6 on all three. The 24 own reports of 2026-12-03 (7 held out) took the held-out log-loss gain from 0.39 to 0.13 and its ECE from 0.077 to 0.112 before any refit: the engine is over-confident on battles that end in a draw. Over four seed sets after round 19: log-loss gain 0.329 / 0.052 / 0.296, ECE 0.086 / 0.152 / 0.087. More train reports alone no longer move the replay: 15 / 29 / 58 / 87 / 116 train reports give 72.4 / 71.6 / 74.6 / 76.0 / 75.8% of held-out damage events within ±5%; what is left is missing or wrong rules.
- Skill definitions: every skill carried in the corpus has one except 智令从计, the innate skill of one hero in one 2026-12-03 report (141 hand-written, 43 parsed from the description). Of the 239 database skills 72 are parsed only and 26 have none (`cli.mjs` names them when they are in a lineup).
- Residuals: `compare.mjs --residuals train` ranks them by state, skill and victim (excess error above ±2% in events, 421 over all train damage events). Largest on heals: 同舟共济 24, 攻心 23, 倒戈 21, 披坚执锐 19, 横征暴敛 9.5, 御敌临前 8.0.

## Confirmed (formula, error, sample)

Core formula:
- `dmg = ceil((R * [sqrt(min(troops, 9100)) + 0.1242 * max(0, A - D)] * coef * M * counter + coef * FLAT) * hit)`, `R = 2.66 * (A + 167.4) / (D + 167.4)`, `FLAT = 9.06 + 1.415 * troops / 1000` (not scaled by M; median error 3.5% without it). Normal attacks: median error 1.4% / 1.2%, ±5% 89.1% / 92.8% (n=2844 / 811).
- Dealt: `max(0.05, 1 + p10 + p11|p12) * (1 + category)`, category = p70 普攻 / p63 主动 / p64 追击 / p184|p190 指挥、被动. Additive sum: loss 0.54 vs 1.07-1.11 for the alternatives (n=992); category: 主动 73% -> 82% within ±5% (n=228), 追击 82% -> 94% (n=33).
- Dealt floor 0.05 (`DEALT_FLOOR`, `propMultiplier` in `engine/formulas.mjs`): 101 train hits in 3 reports of one chain, 0 -> 81 within ±5%, real / predicted 1.51 -> 1.028; least squares 0.0514 with FLAT unscaled. Sums of 0.30-0.58 need no floor (57 clean hits, all within ±5%).
- Taken: `(1 + p13 + p14|p15) * (1 + p27|p28|p29)` (n=295); p13 is stored as a sum (a reduction r is logged as r * (1 + current p13)).
- Whole-hit multipliers: crit x fatal/1000, 抵御 x(1 - (rate - 0.75)/100), 虚弱 x0.3, 闭月 p122, 固镇襄樊 x0.655 / x0.825 on odd rounds (n=106).
- Counter x1.152 / x0.853 (盾>弓>枪>骑>盾). 谋略: A = 智力, D = (智力 * (1 - 看破) + 统率)/2, coefficient = text x 1.191. 兵刃: D = 统率 * (1 - 破甲). "无视统率": D = 0 (闭月 ±0.8%, n=24; 纵马横枪 ±1.8%, n=23; levels still off, x1.27 and x0.92).
- Skill coefficients equal the text or a text law within 2% for 67 of 104 sources (48 within 1%); `fit.mjs` keeps the text value when the fit agrees within 3% and treats a larger gap as a gap in the formula.
- Proxy hits use the executor's stats, properties and troops (dispersion 1.2% vs 41%, 天下骁锐 n=123).
- Wounded += floor(0.85 * loss): exact on 16,955 events. Healing `rate * (1.41 * 智力 - 71 + 1.28 * troops / 1000) * (1 + p31)`; 倒戈 / 攻心 = ceil(hit * p56|p57).
- "受X影响" property values are linear in the source stat (±5% 81.4% / 82.9%). Default where nothing is fitted: text * (1 + 0.0011 * stat), the median slope of four fitted laws (0.0011-0.0014); a source train never fitted falls back to the description.
- 红度 is in the report summary (`evolutionNum` hero, `orderLevel` skill, `enlighten` innate skill; drafted cards 0). Hero allocation points = 50 + 10 per level (810 heroes). Skill values x(1 + 0.03 per level): property amounts exactly (胜敌益强, 运智铺谋), damage for carried skills.
- 品级 (`enlighten`) and hero 红度 (`evolutionNum`): dealt x(1 + 0.01 * (品级 + 红度)), taken x(1 - 0.01 * (品级 + 红度)), separate factors. Train normal attacks (n=12,469): slope per level 0.65-1.33% -> at most 0.33% for all four.
- Added to p10 / p13 instead: +1.3 points left at p10 >= 0.25, +1.9 at p13 <= -0.1; separate factors stay flat. Heals: no level dependence (within 0.5%). Replay damage 74.7/79.0/73.6 -> 78.6/83.1/77.4%, end troops 86.1/83.7/84.3 -> 88.4/87.8/87.3%.
- A stat with no event in the report: the same player's hero in train, else other players' same hero at the same hero 红度 (mode), else database + points on the top stat (`buildStatLookup`); the mode over every 红度 read 诸葛亮 at 红度 0 as 智力 330 for 310. The forward lineup (`lineup.mjs`) reads it the same way since round 16: 2 of 127 train opening stats without an event change.
- Left-out players, 991 train stats: 895 within 1 point (was 872); no such sample: database 40 of 43 (mode 31). 3 stats change (2 train, 1 held-out): 草船借箭 ±5% 316 -> 359 of 448 train, 153 -> 193 of 259 held-out; 忘私相助 held-out heals 131 -> 165 of 165.
- Innate skills grow by their own 红度 steps, fitted per level with >= 8 train hits (九伐中原 x1.06 / 1.13 / 1.32 at 1 / 2 / 3, 草船借箭 x1.04 at 1, 南疆烈刃 x1.09 / 1.10).

Skill laws:
- "额外受X影响": coef = text * (1 + k * X). 兵力差 (victim - own) k = 5.7e-5: 南疆烈刃 1.007 ±3.1% (n=275), 雄护南疆 1.017 ±4.3% (n=62). 先攻 k = 0.0017: 兵贵神速 (own) 0.999 ±2.4% (n=15), 威震塞外 (difference) 0.976 兵刃 / 0.991 谋略 (n=14 / 12).
- 统率差: 围师必阙 k = 0.0029, 1.008 ±1.2% (n=107); 兵动若神 k = 0.0020, 1.016 ±3.2% (n=40). Own 统率: 权倾朝野 k = 0.0021, 0.924 兵刃 / 1.025 谋略 (n=15 / 15).
- 焰燎江天: 0.52 + 0.07 per 迟滞 stack, 40% of the victim's damage reduction ignored: 1.035 ±3.0% (n=262).
- 迟滞 (buff 3018013): each layer is p184 -400 and p190 -400 on the holder, and the 指挥 / 被动 skills the holder owns (owner, not executor) deal x(1 + p184|p190), FLAT unscaled: 433 hits, 23 skills, 13 train battles, 82 -> 327 within ±5%. 主动, 追击, normal attacks (1.007 / 0.997 / 0.993, n=114 / 38 / 152) and fixed amounts are not affected.
- 迟滞 layers: a new layer renews all (350 applications); removed at the holder's action two rounds after the last layer (33 of 47), at the caster's death (10), by 青囊急救 (4). Engine: timed states, 2 rounds, 9 at most (layers per living hero after round 4: real 4.47, simulated 4.53).
- 九伐中原: 0.4 + 0.05 per counter (text), 兵刃 and 谋略 alternating per target: 1.009 / 1.025 / 1.035 (n=113 / 160 / 41).
- 谋而后动: 0.40 * (1 + 0.03 * 红度) + step * (round - 1), step 0.11 / 0.13 / 0.14 at 红度 0 / 2 / 5 (n=1129): 62% -> 82% within ±5%; repeat chance 54.5% (text 50%, 158 of 290 rolls).
- 怀锋献策: each of the target's two strikes is a 兵刃 hit then a 谋略 hit, 0.5 * (1 + k * own stat difference), k = 0.0017 武力 / 0.0022 智力. 施策: a 兵刃 hit gives 文韬 (max 3), a 谋略 hit spends one for a 武略 layer (max 5) of +16.3% 破甲 and 看破 (p48 / p49), cleared after the strikes.
- 合聚群雄: each of the three strikes (武力 / 智力 / 先攻) is a 兵刃 hit then a 谋略 hit at the text 75% each, typed by the order of the loss events inside the trigger (援护 can move a hit): 0.750 ±1.3% (n=128), 0.748 ±1.4% (n=131); 316 hits, 10 train battles, 145 -> 295 within ±5%; crits 会心 on first hits (8 of 8), 奇谋 on second (6 of 6).
- "X%兵刃和谋略伤害" (文治武功, 威震塞外, 权倾朝野): each target takes a 兵刃 hit, then a 谋略 hit, both at the text or the skill's law; "谋略和兵刃" (烈火张天): 谋略 first. A hit taken over by 援护 counts for the protected hero, an evaded hit counts (`targetHit`).
- Train: 177 hits, 12 battles, 89 -> 146 within ±5%; 兵刃 / 谋略 hits 0.997 ±0.8% / 0.997 ±1.4%, 0.976 ±0.7% / 0.991 ±1.2%, 0.924 ±1.7% / 1.025 ±3.8%, 烈火张天 1.010 ±1.3% / 1.006 ±1.6%. Held-out 38 -> 76 of 84 hits, others 5 -> 10 of 11.
- 庇佑 (凤仪淑慎): a shared hit is computed once against the holder; each living teammate loses `ceil(0.33 * hit)`, the holder the rest; teammates' reductions do not enter, a teammate's 伏兵 absorbs half of its part. Exact on 27 of 27 shared hits (6 train battles); 1 -> 59 of 81 losses within ±5%, held-out 18 of 18.
- 庇佑 in the log: DoTargetSkillTargetBuff 3019012, per teammate DoShareDamage and its loss, the holder's loss, BuffGone 3019011; every hit on the holder before BuffGone is shared, and the three losses are one hit for the order inside a trigger.
- 庇佑 trigger (engine): armed at the start of rounds 1-3, used by the first enemy hit above 8% of the holder's current troops, once per round (24 triggers among 266 hits and no other; 8.03% triggers, 7.93% does not).
- 诛凶殄逆's 逃兵: `min(1000, ceil(125.2 + 0.405 * 武力 + 0.001193 * 武力^2 + 0.11 * lost))`, the caster's current 武力, lost = the target's troops at the start of the battle minus those after the 150% hit (`xiongniDeserters`, `engine/skills.mjs`): train 48 of 48 to the soldier, held-out 14 of 14, others 3 of 3.
- That 逃兵 falls on every trigger once the target holds 5 凶逆 layers, the trigger's own included, and survives the hit (48 of 48 blocks, 0 of 147 with fewer layers).
- 子午奇谋's 流血 (2023013): at the holder's action 0.6 x layers (p154, max 5) 兵刃, gone at its action 2 rounds after the last layer; 狂骨 9 / 15 hit every holder at once (2023016). ±5%: 21.4 -> 72.7% (n=1,133), 6.4 -> 66.8% (n=187).
- 子午奇谋 (engine): layer roll 33% (1,351 of 4,092, text 30%, flat in 武力); 畏惧 refreshed by 蹈锋饮血 / 瞋目横矛 triggers it (1,644 of 4,092), so do hits inside its own (966). Forward train 561,964 -> 1,450,642 for 1,562,637.
- A loss without an executor (damageSourceHeroId -1) is 逃兵 (train: 暗渡阴平 386, 九伐中原's third strike 67, 诛凶殄逆 48, 诱敌深入 44, 勇冠贲育 2); the replay keys it `skill|buff|逃兵` when a law exists, and the caster's damage total includes it (11 of 11).
- 暗渡阴平 (engine): the 伏兵 goes to the caster and to the fewest-troops other ally (41 of 41 grants, 15 train battles; the caster was the side's lowest in 30), its 逃兵 counts for the caster (217 of 217). Forward train damage 21,080 -> 31,479 for 38,618.
- 南疆烈刃's heal (buff 4006013): `ceil(hit * (0.201 + 0.0046006 * 武力^0.638) * (1 + 0.03 * 红度))`, the caster's current 武力, x0.3 inside the ceil under 断粮. Train 386 -> 592 of 604 within ±5%, all 592 exact; held-out 91 -> 143 of 148, others 11 -> 31 of 35.
- Its share is one curve over 武力 157-563 (33 train battles, 红度 0-2): a constant plus a power with exponent 0.637-0.640 fits every event; a line leaves 360 of 592 exact, `0.25 * (1 + k * 武力)^p` 519. The engine heals by the same law (was a flat 0.4).
- 忘私相助's heal: `ceil(0.5 * (1 + 0.03 * 红度) * (124.2 + 0.001846 * 智力^2 + 0.001049 * 统率^2 + 1.28 * troops / 1000) * (1 + p31))`, the caster's current stats, x0.3 inside the ceil under 断粮 (heal mode `zlts2`, `HEAL_RULES`).
- Train: 284 -> 495 of 496 uncapped heals within ±5%, 314 exact (22 battles, 5 casters, 智力 90-310, 统率 163-798, 红度 0 / 3 / 5); held-out 85 -> 131 of 165, others 0 -> 23 of 23. A line in both stats leaves rms 13.3, the squares 0.5; no cross term.
- 保境安民 (engine): rounds 3-4 heal the carrier and the teammate lowest in 统率 at round 1, each on its own losses, 4 a round (124 train heals, 11 sides: 61 / 63, third hero 0). Train 24,906 -> 31,786 for 32,025, held-out 6,292 -> 10,173 for 10,898.
- 刚烈 "额外受统率影响": 0.8 x the 武力 hit + 0.655 x the same hit with 统率 as attack (0.653 / 0.656 for 102301 / 800126, 3,079 clean train hits); refit gives the text 0.798 / 0.800 ±2%. Train 19.1% -> 76.2% within ±5% (n=3,683).
- 连环计: the two teammates of a hit hero lose 0.25 * (1 + 0.0011 * 智力) of the hit (0.328 at 286, 0.333 at 300). 太平授道: attack stat = the stat just raised on the executor. 千机重城: attack stat 统率.
- Fitted against the description: 围师必阙 3.25 (text 180%), 刚烈 1.54 in the engine only (80%), 固镇襄樊 34.5% / 17.5% (30% / 15%), 星罗棋布 +24% against the front row (20%), 云行雨施 x0.62 (re-rolls not modelled).
- Hypotheses in `engine/skills.mjs`: 上兵伐谋 1.296 + 0.105 per round (n=39); 玉玺 attacks with the holder's 统率; 惩前毖后 +8.5% per 1000 healed by the team, cap +66.7%; 不屈意志 x0.405 at 统率 about 275; normal attacks on the 施策 holder x0.90 (n=12). Third- and fourth-batch skills use the text and the default law; "受X影响" trigger chances keep the text value.

Battle flow:
- Launch chance = database % + p52 (主动) or p65 (追击): 74 skills, 2,435 launched of 3,802 attempts vs 2,385 expected; only 旋略勇进 is off (database 100%, launched 49 of 71; the engine uses 70%). Every normal attack is followed by a pursuit roll, also 连击 and granted attacks (366 rolls for 364 attacks).
- A repeat ("额外再发动 / 再释放一次") is a SkillLaunch of its own inside the first: 谋而后动 158 of 290 rolls (buff 207800, a failed roll is logged), 诛凶殄逆 41 of 63 (buff 4032011). It never rolls again (0 of 199), nor after a hit that ends the battle (3 of 3).
- 巧策引锋's after-pursuit trigger fires on a repeat too (21 of 36; first 33 of 62), 拔刀相向 gains no stack (0 of 2). Engine (`repeat`): launches per hero, train 3.71 -> 4.07 (reports 4.18), held-out 3.51 -> 3.84 (3.96), others 2.32 -> 2.50 (2.47).
- Setup order: formation, camp, troop-type pair, bonds, then setup skills hero by hero in 先攻 order; a skill reacting to stat gains (兵动若神 军令) sees slower heroes' gains and its own (18 of 18 train sides). Stats after setup: 98.6% of 2,125 / 556 logged values within 1 point.
- Bonds (缘分) act (111 sides, 13 ids): the engine applies the database text to the members present (50 of 58 parsed, the 8 triggered ones not modelled); values match the 10 non-triggered bonds seen. The troop-type pair bonus applies to all three heroes (枪 pair +2.1% dealt, -1.4% taken, added). A depleted team keeps the full lineup's camp bonus (read from the report for `--battle`).
- Action order: inside a side strictly by 先攻 (2,896 of 2,905 pairs); the engine draws one factor per side per round. Targets: the back row gets 40% of single-target picks with one front-row enemy, 22% with two (n=2,600; skills agree, n=506); a 受击率 mark takes 85%.
- Engine, from per-skill profiles: 天下骁锐 strikes from round 2 (text 3); a new 鸩毒 layer renews the duration; "每回合最多触发N次" counts triggers, not attempts; 苦肉计's strike is made by the highest-智力 ally.
- 调和阴阳 (round 22, 38 train battles): the carrier and one random ally each trigger up to 3 times a round, at 35.0% of the damage events taken while triggers remain (529 of 1,513); the engine shared 3 between them.
- Its -3% stacks last until the carrier falls (all removed in 16 of 16 deaths; none on the ally's death, none by time). Engine triggers per carrier battle 10.0 -> 13.0 (reports 13.9), others 11.3 -> 13.7 (15.1); forward rows moved less than seed noise.
- 调和阴阳's heal rate is 0.25 + 0.10 per female hero on the carrier's side, the carrier and fallen ones included (1,030 of 1,150 train heals, 88 battles; 33 of 35 with a fallen one). Train ±5% 19.1 -> 81.4% (#209301), 40.2 -> 86.7% (#209302).
- 建计举人 doubles a heal when a BuffAdd of it sits just under the heal (357 train heals, 49 of them 调和阴阳); replay and fit read the flag. Female list in `engine/skills.mjs` (20 names, all 18 corpus women). Train heals ±5% 88.7 -> 90.3%.
- 横征暴敛 heals once per negative effect its carrier's own skills put on an enemy (new, refreshed or a full stack renewed, each target), at most 10 a round (164 of 1,224 train carrier-rounds at 10, none above; 5,207 heals, 206 carriers).
- 横征暴敛 (engine, `negative()` in `engine.mjs`): its -10% layers (max 4) all renew on a new one. Heals per carrier-round 2.87 -> 3.81 (reports 4.25, unscaled); forward train healing 227,061 -> 633,919 for 626,862, heal scale 1.7 -> 1.13.
- Engine calibration (`calibrate.mjs`, train only): per skill a trigger-rate, a damage and a heal scale so that hits per round, damage per hit and healing per round match the reports; scales within 2% of 1 are dropped.
- A scale far from 1 marks a definition still wrong: rates 机变无穷 x1.72, 谋而后动 x1.74, 誓死无退 x1.55, 巧策引锋 x1.44 (x1.90 before round 15); damage 誓死无退 x1.64, 鹰视狼顾 x1.34, 纵马横枪 x0.66; five heal scales at the 1.7 limit (保境安民 x1.70 -> x1.07).

Code facts:
- Nothing leaks from outcomes: a replay prediction never reads the value it predicts, and lineups, base stats and id tables come from setup data alone.
- The catalogue and the database disagree on some heroes (孙坚 / 孙坚2; 祝融夫人 is 祝融): a hero's version is identified by its innate skill. The fitted tables are keyed by the skill id the reports use; `fitted.json` stores it for every database skill.
- `fitted.json` has two writers: `fit.mjs` (replay tables; it carries over the engine and calibration blocks) and `calibrate.mjs`. `tune.mjs` fits the global constants on normal attacks and on skills whose coefficient is the description's.
- Assumptions in constants: the front row is grid cells 2, 5 and 8 (confirmed from formation events); a hero with no logged stats gets all allocation points on its top stat (136 of 183 observed pairs do).
- Round 19 (2026-12-03 reports): 王佐之才's 奇谋 is the logged property, 0.305 for every carrier (n=9, 智力 300-340); its 智力 stacks are 4 held and refreshed, not expiring (3.2 held at hit time over 7 battles, full by round 1-3). In those battles the skill was 21.0% of its carrier's damage (criticals 13.8%, 智力 8.4%); the engine gave 14.5% before, 22.0% now.
- Stat stacks gained on dealing damage count every hit (`onEachDealt`), not only hits at depth <= 3: 胜敌益强 on a 焰燎江天 owner holds 6.4 智力 stacks at hit time in the reports, 5.4 in the engine before, 6.6 now.
- 焰燎江天 fires only from the partner's innate skill (804 of 804 trigger events: 草船借箭 783, 风急雨晦 21; none from 199 carried 惩前毖后 hits), at 41.9% of the checks with a trigger left (247 of 590), flat in the owner's 智力 from 300 to 480. It can be a critical hit (8 of 48 at 奇谋 0.30).
- 南疆烈刃: the heal follows its own 40% roll, never another critical hit (with a 会心 bonus: 187 hits, 103 criticals, 74 heals; without: 785 criticals and 785 heals in 2,117 hits), and any attribute reduction on the target counts, not only its own steal. Criticals per hit of its owner: 35.1% in the reports, engine 29.1% -> 35.4%; heals per hit: 39.4%, engine 34.9% -> 39.7%.
- Forward rows with the same refit on 179 reports before and after the four changes, four seed sets: side damage in band 76.9 / 64.9 / 72.9 -> 77.0 / 65.3 / 70.8, log-loss gain 0.335 / 0.109 / 0.293 -> 0.329 / 0.052 / 0.296, winner 81.4 / 84.6 / 75.0 -> 82.6 / 84.6 / 79.5. The held-out loss is mostly one drawn battle now called a win at 85% (77% before).

## Open hypotheses ("measured" = measured on train, nothing implemented)

- What FLAT and the 9100 cap are in game terms; whether the cap is exactly 9000 (fits give 8970-9120).
- Dealt floor: one matchup (3 train reports of one chain), no held-out hit; the exact value (fit 0.051, reports 0.049-0.053) and whether the category factor sits inside the floor (the code leaves it outside) are open.
- Taken side (measured): no hit has `1 + p13 + p14|p15` under 0.10; low sums read above the model, 1.22 at 0.1-0.2 (n=4), 1.14 at 0.2-0.3 (n=77), 1.04 at 0.3-0.4 (n=118).
- DamageChange is logged before crit and 抵御 (measured): 40 hits in 11 train reports, 0 within ±5% now, 32 with the two factors left out of the prediction; the chained replay counts the crit twice on them.
- Engine, 刚烈: every trigger adds another -30% for 2 rounds; the reports show one state that a new trigger renews (28 hits, one train report), so simulated heroes fall under the dealt floor more often.
- Engine, 刚烈: the hit stays a flat 1.54 x 武力. With the replay law (0.8 + the 统率 part) the log-loss gain falls 0.222 -> 0.206 on train and 0.245 -> 0.210 on others (4 calibrations each), in battles with the skill (249 of 424 others), mostly real draws.
- Innate skills' 红度 steps have no law; 九伐中原 at the 9-counter cap reads 1.11 at levels 2 and 3 against 0.95 expected.
- 怀锋献策: the 兵刃 strike is 5% low for other players' lineups (0.948 median, n=31).
- 星罗棋布 formation boost = 0.577 + 0.00183 * 智力 (雁形阵 only). 僭号天子's amount follows the caster's current 统率.
- 千机重城 grants 抵御 at an ally's action with chance 0.8 (3 battles). 闭月's round-end strike is made by the ally with the highest 武力 (n=34).
- Side-level order factor U(0.85, 1.15): about 20% of rounds still have probability 0 under it.
- Engine definitions still simplified: 释权御下, 定军扬威; 凤仪淑慎 only for the length of its -20%.
- 庇佑's -20% (buff 3019010) is never removed in the reports (text: 3 rounds): hits on holders in rounds 4+ read 0.998 of the model that keeps it (n=69, 6 train battles; 1.32 if ended). The engine ends it after round 3 (see "Tried, no gain").
- 庇佑, not in the train sample: the skill's 红度 above 0; 援护 or a DamageChange on a shared hit; a single living teammate (the formula leaves 67% to the holder); a dead owner (the engine then stops the trigger).
- 暗渡阴平's 伏兵 lasts from the grant to the holder's own action two rounds later (65 of 68 BuffGone), in the engine the next round only: 80 of 345 train 逃兵 (9,634 troops) fall outside. Rounds 6-8 simulate 84 for 57. Its calibrated scales act on nothing.
- 伏兵 (measured): the replay reads the pool after the hit's own absorption; with the pool before it the 395 enemy hits on a 伏兵 holder (19 battles) go from 232 to 255 within ±5%.
- Hits on 祝融夫人 read 0.87-0.95 of the model in 10 train battles (244 direct hits, every source, all at hero 红度 5) and 0.97-1.03 in 27 of the other 28, but one 红度-5 lineup reads 1.000 in two battles: an unlogged reduction of about 9%, cause open.
- 迟滞: p184 and p190 always move together (which is 指挥 and which 被动 is assumed); every train owner is at 红度 0 (the engine applies 3% per level); a proxy hit's p63 / p64 still come from the executor; the engine keeps a dead caster's layers and 青囊急救 does not remove them.
- 草船借箭 against the text by side, 红度 0: 1.007 (n=20), 1.015 (n=5), 1.034 (n=14), 1.043 (n=15) at 4,000+ troops, 1.005-1.152 under 1,500 (n=25); 红度 1: 1.058-1.094 (13 sides). The text gives 195 held-out hits within ±5% for 193, 329 train for 359.
- Stat lookup: a same-player value ignores a 红度 gained since.
- Mixed-type hits: 权倾朝野's 兵刃 hits read 0.92 of the law and 1.00 with k = 0.0017 (12 of 12 within ±5%, one battle); the fit takes 0.924 for both types, so its 谋略 hits (0.99 -> 1.07 over rounds 1-4) miss: 12 of 30 within ±5%, 13 before.
- Mixed-type hits: 7 威震塞外 hits through a 不屈意志 guard read 0.82-0.88 of the model; 折节学问 (3 train hits, unpredicted; 2 read 1.00-1.02 as 谋略 first) and 趁火打劫 have no rule; no train case of a first hit that kills or of a guard that evades.
- 九伐中原 alternates per victim in the replay (measured): 25 of 849 hits (5 battles, 23 where 援护 moved a hit) change type under the order inside the trigger, 1 -> 10 of them within ±5%.
- A hit that 不屈意志 negates leaves no loss event, so the next hit counts as the first of its trigger (1 of 316 合聚群雄 hits misread).
- 合聚群雄 谋略 hits by an executor with 胜敌益强 below 8 智力 stacks read 1.053 of the model (n=17); against it, 1.039 at 8 stacks (n=6) and 1.008 for 兵刃 hits below 8 武力 stacks (n=8).
- The 12 合聚群雄 hits of "others" (one battle, per-skill rows only): two per strike fit within 4%, two are 13% or more below the report; cause unknown.
- 诛凶殄逆's 逃兵: every carrier is at 红度 0 (the code does not scale it), every victim started at 10,000 troops with no troop transfer, and the 武力 term is a fitted quadratic over 121-351 with no game formula behind it.
- 九伐中原's third strike is the same kind of loss (measured): `200.2 + 0.2923 * S + 0.0014986 * S^2`, S = 武力 + 智力 (457-1,043), fits 53 amounts with rms 0.24; the linear law in the code reads 0.93-1.05 (52 of 53 within ±5%).
- 诛凶殄逆's repeat is kept at the text's 50%; the reports read 64% (41 of 63 train, 12 of 19 held-out). With `0.5 * (1 + 0.0011 * 武力)` in a copy its events go from 181.5 to 205.5 (233 real) and its forward gap from -29k to -16k.
- Engine, 凶逆: a trigger on a full stack still adds a layer's +taken, which the reports never log (0 of 26 / 6 / 1); stopped at 5 layers in a copy, the log-loss of its 17 train reports goes from 0.905 to 0.885. The table holds 432 per layer where the log falls from 474 to 393.
- Other 智力 + 统率 heals (measured): 如沐春风's 10 train heals follow `zlts2` at rate 2.40 (红度 5, median deviation 0.04%); 同舟共济 does not: against that base it reads 1.18 for casters with 智力 above 统率, 1.10 at 156 / 283, 1.01 at 统率 500+ (text 0.9).
- 忘私相助's heal, troop term (measured): concave; with `c * troops^0.3` all 496 train heals are within 1 soldier, the linear term reads 7 high at 45 troops, 3 high at 600-1,150. Probably every heal; no exact form among powers, logs and ratios.
- 南疆烈刃's heal after a kill shot follows the uncapped damage (measured): the 12 train events off the law are the 12 kills (249 healed on a loss of 21); the replay reads the logged loss. Its three constants are a fit, not a game formula.
- Engine: the calibrated heal scale acts only on heals made through `heal()`; 南疆烈刃 and 太平余响 heal through `recover`, so their scales (x1.28, x1.70) are computed and never applied; 南疆烈刃's simulated healing is 8% under the train reports (16% before round 19).
- 保境安民 (engine): the rounds 1-2 part (50% chance of -20% taken for the same two heroes, buff 210500) is not modelled; 2 of 42 hero-rounds heal fewer times than min(4, losses); "others": one carrier, 0 healed in the report, 1,125 simulated.
- Engine: outcomes are over-confident (predictions of about 80% came true 64% of the time on train, n=53; 99% came true 91%).
- Engine, launches (measured): 谋而后动's carriers make 328 normal attacks for 389 (李儒 129 / 151, 姜维 104 / 135); 运智铺谋 grants 141 in their 159 acts, the engine at most 0.5 a round (a failed roll spends the round's trigger). 孙坚 acts 76 times for 85.
- Engine, repeats: 谋而后动 launches 238 first + 205 repeats for 293 + 158: its calibrated rate (x1.76) makes the repeat 88% (reports 54%). No train side pairs 诛凶殄逆 with a 主动-launch reactor; 算无遗策's re-launch triggers 决堰倾涛 (10 of 11), not in the engine.
- 调和阴阳 off its law (measured): 袁绍 and low-智力 carriers (智力 140-175) read 10-40% high, so the 智力 heal base is off there; #209301 / #209302 seem to pair with the -3% stacks 209303 / 209304 (one battle read). Engine: 建计举人's double heal not modelled.

## Tried, no gain

- Round 2: multiplying p10 sources by skill type or per source; multiplying p11 with p10; scaling FLAT by p13 / p14 / p27; sqrt(troops + n0), power-law troops, FLAT proportional to the sqrt term.
- Round 3: "无视统率" as D = 0 without the excess term; 刚烈 with 统率 or 武力 + 统率 as attack; 焰燎江天 with a multiplicative per-stack bonus (1.23 ±8.0%) or without the 40% clause (1.11 ±7.5%); 长驱直入's +30% clause.
- Round 5, normal attacks (train n=2736, 10.7% outside ±5%): taken modifiers multiplied or fully added, PEN_K 0.8 / 1.2, EXC 0.10 / 0.15, troop cap 8500 are all worse; the misses sit where the victim has a 兵刃 reduction (28%), the attacker has 破甲 (22%), attack exceeds defence (18%) or troops < 1500 (16-28%).
- Round 5: an absolute tolerance for small hits would not change criterion 1 (77-84% in every size band).
- 怀锋献策 as one damage type, or with attack / defence built from 武力 + 智力 (14 combinations): 11-20% mean error.
- Round 7, other readings of 迟滞 (433 train hits; kept: 327 within ±5%): added to p10: 213; a whole-hit factor that also scales FLAT: 329, but real / predicted rises with the layers (1.015 at 7 or more); the executor's property: 323, and 0 of the 4 hits that tell them apart.
- Round 8: 庇佑's -20% kept for the whole battle in the engine, as the reports show it: no log-loss gain over eight seed sets (train / held-out 0.302 / 0.418 against 0.301 / 0.418 before), held-out ECE 0.062 -> 0.068, and one 7-round train report falls from 0.99 to 0.5.
- Round 9, other readings of the 101 hits under the dealt floor (kept: 81 within ±5%): a floor on dealt x taken: 45; a floor on the whole hit with FLAT inside: 26; p10 held at -0.6: 84, but 5 of 12 where the plain sum gets 12 of 12 (p10 = -0.636); `(1 + p10) * (1 + p11|p12)`: 0.
- Round 10, other readings of the 31 逃兵 below the cap (kept: rms 0.27): linear in 武力 rms 3.7; 武力^2 alone 2.8; a constant plus 武力^1.5 0.51; an exponential 0.40; a cubic term added 0.26; the engine's earlier 10% of the lost troops: 3 of 48 within ±5%.
- Round 14, other readings of the 177 mixed-type hits (kept: 146 within ±5%): per victim 148, but the 7 援护 hits then read 0.85-1.00 (0.82-0.88 by target) and held-out 烈火张天 gets 38 of 44 for 42; the order inside the trigger: equal on every split.

## Missing from the logs, and captures that would settle it

- Per-hit random factor (about ±1.1%) and the roll of a random coefficient (伏兵四起 100%-140%): not logged.
- Stat allocation of a hero without a stat event (73 of 883 heroes): the total is known from 红度, the split is not.
- Depleted teams: the report lists only the surviving heroes, so bonds of the full lineup cannot be rebuilt.
- "受X影响" laws need two or more distinct stat values per skill.
- The 红度 text of a skill (what each level changes), above all for innate skills: the skill detail panel at 红度 1-3 of 九伐中原, 草船借箭, 南疆烈刃, 鹰视狼顾 would replace the fitted tables.
- Order and target choice: no event shows the roll.
