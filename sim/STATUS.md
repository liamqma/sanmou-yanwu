# Battle simulator — status ledger

Fitted to captured battle reports and measured against them; the site's 模拟对战 page runs `engine/`.

Corpus: 2,015 reports. 283 own battles (223 train / 60 held-out, sha1(battleID) % 5 == 0) and 1,732 of other players:
27 from the 2026-11-28 跨州淘汰赛 1/8 finals, all 816 of the 2026-12-04 州内淘汰赛, all 714 of the 2026-12-11 州内淘汰赛,
all 128 of the 2026-12-12 跨州淘汰赛, 34 of the 2026-12-18 州内淘汰赛 and 13 of the 2026-12-19 跨州淘汰赛
(869 train / 863 held-out "others", sha1 % 2 == 0).
A sample folder not in `MERGED_SAMPLES` (`load.mjs`) is fresh: all held out, reported as "new". Every constant is fitted on train only.
Last update on 2026-12-21 (round 53, 以静制动).

Keep this file short: one or two lines per confirmed rule (formula, error, sample size), one line per open
hypothesis or "Tried, no gain" entry, no per-round narrative. A round adds at most 5 lines.

## Commands (run in `sim/`, no dependencies; prefix each with `OPENSSL_CONF=/dev/null`)

The reports live outside the repository: `$SGMDTX_RESEARCH`, else a directory named `sgmdtx-research` next to the
checkout or to one of its parent directories.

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
"诸葛亮2" / "周瑜2" are the second versions).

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

| check | target | train (1,092) | held-out (60) | others (863) |
|---|---|---|---|---|
| 1. damage events ±5% | >= 95% | 83.2% | 84.1% | 83.1% |
| 2. heal events ±5% | >= 95% | 99.3% * | 99.2% * | 99.1% * |
| 3. end troops within 500 | >= 95% | 91.7% | 90.0% | 92.5% |
| 4. side damage in band | >= 85% | 84.2% | 79.7% | 83.0% |
| 5. rounds in band | >= 90% | 96.0% * | 98.3% * | 95.0% * |
| 6. log-loss gain over base rates | >= 0.15 | 0.530 * | 0.414 * | 0.542 * |
| 6. ECE | <= 0.08 | 0.015 * | 0.063 * | 0.009 * |
| winner right in decisive battles | | 86.8% | 87.5% | 86.6% |

- Scoring units, train / held-out / others: damage events 141,092 / 8,471 / 113,052, heal events 63,865 / 4,018 / 50,136, heroes 6,237 / 351 / 4,967, sides 2,133 / 118 / 1,698.
- Fresh samples before any refit, winner / log-loss gain / ECE: 816 reports of 2026-12-04 74.8% / 0.123 / 0.126; 714 of 2026-12-11 84.5% / 0.392 / 0.044; 128 of 2026-12-12 85.1% / 0.411 / 0.042; 34 of 2026-12-18 90.0% / 0.377 / 0.049; 13 of 2026-12-19 91.7% / 0.411 / 0.101.
- Forward rows are judged on the mean of several seed sets: from one set to the next the held-out log-loss gain varies by 0.010-0.019 (standard deviation), the ECE by 0.008-0.018 and coverage by about ±4 points.
- Healing, rounds, log-loss gain and ECE meet their targets on all three sets.
- Train carried 204 skills. 157 have hand-written rules, 41 use description parsing, 6 have no definition (谈笑诛心 24 battles, 勇冠三军 3, 龙吟四海 2, 来好息师 2, 智令从计 1, 弦无虛发 1).

## Confirmed (formula, error, sample)

Core formula:
- `dmg = ceil((R * [sqrt(min(troops, 9100)) + 0.1242 * max(0, A - D)] * coef * M * counter + coef * FLAT) * hit)`, `R = 2.66 * (A + 167.4) / (D + 167.4)`. FLAT is (9.06 + 1.415 * troops / 1000) times the received category multiplier.
- Dealt: `max(0.05, 1 + p10 + p11|p12) * (1 + category)`, category = p70 普攻 / p63 主动 / p64 追击 / p184|p190 指挥、被动. Additive sum: loss 0.54 vs 1.07-1.11 for the alternatives (n=992); category: 主动 73% -> 82% within ±5% (n=228), 追击 82% -> 94% (n=33).
- Dealt floor 0.05 (`DEALT_FLOOR`, `propMultiplier` in `engine/formulas.mjs`): 101 train hits in 3 reports of one chain, 0 -> 81 within ±5%, real / predicted 1.51 -> 1.028; least squares 0.0514 with FLAT unscaled. Sums of 0.30-0.58 need no floor (57 clean hits, all within ±5%).
- Taken (round 45). With t = p13, u = p14 or p15 and v = p27, p28 or p29, M includes (1 + t + u + 0.4tu)(1 + v). On 1,778 clean normals the median interaction was 0.402 and 822 → 1,687 were within 5%. Applying 1 + v to FLAT too gave 436/472, up from 268. A reduction r adds r × (1 + current p13) to p13.
- Whole-hit multipliers: crit x fatal/1000, 抵御 x(1 - (rate - 0.75)/100), 虚弱 x0.3, 闭月 p122, 固镇襄樊 x0.655 / x0.825 on odd rounds (n=106).
- Counter x1.152 / x0.853 (盾>弓>枪>骑>盾). 谋略: A = 智力, D = (智力 * (1 - 看破) + 统率)/2, coefficient = text x 1.191. 兵刃: D = 统率 * (1 - 破甲). "无视统率": D = 0 (闭月 ±0.8%, n=24; 纵马横枪 ±1.8%, n=23; levels still off, x1.27 and x0.92).
- Skill coefficients equal the text or a text law within 2% for 67 of 104 sources (48 within 1%); `fit.mjs` keeps the text value when the fit agrees within 3% and treats a larger gap as a gap in the formula.
- Proxy hits use the executor's stats, properties and troops (dispersion 1.2% vs 41%, 天下骁锐 n=123).
- Wounded += floor(0.85 × loss) matched 16,955/16,955 events.
- "受X影响" property values are linear in the source stat (±5% 81.4% / 82.9%). Default where nothing is fitted: text * (1 + 0.0011 * stat), the median slope of four fitted laws (0.0011-0.0014); a source train never fitted falls back to the description.
- 红度 is in the report summary (`evolutionNum` hero, `orderLevel` skill, `enlighten` innate skill; drafted cards 0). Hero allocation points = 50 + 10 per level (810 heroes). Skill values x(1 + 0.03 per level): property amounts exactly (胜敌益强, 运智铺谋), damage for carried skills.
- 品级 (`enlighten`) and hero 红度 (`evolutionNum`): dealt x(1 + 0.01 * (品级 + 红度)), taken x(1 - 0.01 * (品级 + 红度)), separate factors. Train normal attacks (n=12,469): slope per level 0.65-1.33% -> at most 0.33% for all four.
- Added to p10 / p13 instead: +1.3 points left at p10 >= 0.25, +1.9 at p13 <= -0.1; separate factors stay flat. Heals: no level dependence (within 0.5%). Replay damage 74.7/79.0/73.6 -> 78.6/83.1/77.4%, end troops 86.1/83.7/84.3 -> 88.4/87.8/87.3%.
- For missing stats, replay and forward use the same player's hero in train, then the same hero's mode at that 红度, then the database with all points on the top stat. Pooling levels gave 330 智力 for 310 on 红度 0 诸葛亮.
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
- 火烧连营's 焚烧 (3008011): at the holder's action 0.6 x layers (p129, max 5) 谋略, gone after 2 ticks since the last layer (86 of 86); a launch hits every holder of 火攻 or 焚烧 (920 of 922). ±5%: 12.2 -> 65.9% (n=980).
- 火烧连营 extra layer at 0.4 × (1 + 0.0011 智力), 536/922. 风助火势 gives both states to all enemies, 1,283/1,291.
- A loss without an executor (damageSourceHeroId -1) is 逃兵 (train: 暗渡阴平 386, 九伐中原's third strike 67, 诛凶殄逆 48, 诱敌深入 44, 勇冠贲育 2); the replay keys it `skill|buff|逃兵` when a law exists, and the caster's damage total includes it (11 of 11).
- 暗渡阴平 (engine): the 伏兵 goes to the caster and to the fewest-troops other ally (41 of 41 grants, 15 train battles; the caster was the side's lowest in 30), its 逃兵 counts for the caster (217 of 217). Forward train damage 21,080 -> 31,479 for 38,618.
- 南疆烈刃's heal (buff 4006013): `ceil(hit * (0.201 + 0.0046006 * 武力^0.638) * (1 + 0.03 * 红度))`, the caster's current 武力, x0.3 inside the ceil under 断粮. Train 386 -> 592 of 604 within ±5%, all 592 exact; held-out 91 -> 143 of 148, others 11 -> 31 of 35.
- This curve covers 武力 157–563 (33 battles, red 0–2). A linear share gave 360/592 exact.
- 保境安民 (engine): rounds 3-4 heal the carrier and the teammate lowest in 统率 at round 1, each on its own losses, 4 a round (124 train heals, 11 sides: 61 / 63, third hero 0). Train 24,906 -> 31,786 for 32,025, held-out 6,292 -> 10,173 for 10,898.
- 刚烈 "额外受统率影响": 0.8 x the 武力 hit + 0.655 x the same hit with 统率 as attack (0.653 / 0.656 for 102301 / 800126, 3,079 clean train hits); refit gives the text 0.798 / 0.800 ±2%. Train 19.1% -> 76.2% within ±5% (n=3,683).
- 连环计 (round 51). Freeze the parent hit and caster 智力 for both transfers, ceil(0.25 × (1 + 0.0011 × 智力) × loss). All 1,548 triggers had a matching hit. Of 2,982 targets, 33 evaded. 太平授道 uses the raised stat, 千机重城 uses 统率.
- Fitted against the description: 围师必阙 3.25 (text 180%), 刚烈 1.54 in the engine only (80%), 固镇襄樊 34.5% / 17.5% (30% / 15%), 星罗棋布 +24% against the front row (20%), 云行雨施 x0.62.
- Hypotheses include 上兵伐谋 1.296 + 0.105 per round (n=39), 玉玺 using the holder’s 统率, 惩前毖后 +8.5% per 1,000 team healing (cap +66.7%) and 不屈意志 ×0.405 near 275 统率. Batches 3–4 use default scaling and unscaled trigger rates.

Battle flow:
- Launch chance = database % + p52 (主动) or p65 (追击): 74 skills, 2,435 launched of 3,802 attempts vs 2,385 expected; only 旋略勇进 is off (database 100%, launched 49 of 71; the engine uses 70%). Every normal attack is followed by a pursuit roll, also 连击 and granted attacks (366 rolls for 364 attacks).
- A repeat creates a nested SkillLaunch. 谋而后动 repeated on 158/290 rolls (207800, failures logged), 诛凶殄逆 on 41/63 (4032011). None repeated again (0/199) or after a deciding hit (0/3).
- 巧策引锋's after-pursuit trigger fires on a repeat too (21 of 36; first 33 of 62), 拔刀相向 gains no stack (0 of 2). Engine (`repeat`): launches per hero, train 3.71 -> 4.07 (reports 4.18), held-out 3.51 -> 3.84 (3.96), others 2.32 -> 2.50 (2.47).
- Formation, camp, troop pairs and bonds precede skills in 先攻 order. 兵动若神 sees its own and slower heroes’ gains (18/18 train sides). After setup, 98.6% of 2,125 / 556 stats were within 1 point.
- Bonds apply to members only (51/58 parsed). All 10 static bonuses seen across 111 sides with 13 bond IDs matched the text. Troop pairs affect all three heroes (枪 +2.1% dealt, −1.4% taken). Depleted teams keep their full camp bonus in reports.
- Within each side, 先攻 ordered 2,896/2,905 pairs. Speed varies per side per round. Back-row picks were 40% with one front, 22% with two (n=2,600, also 506 skill picks). A 受击率 mark takes 85%.
- Engine, from per-skill profiles: 天下骁锐 strikes from round 2 (text 3); a new 鸩毒 layer renews the duration; "每回合最多触发N次" counts triggers, not attempts; 苦肉计's strike is made by the highest-智力 ally.
- 调和阴阳 (round 22, 38 train battles): the carrier and one random ally each trigger up to 3 times a round, at 35.0% of the damage events taken while triggers remain (529 of 1,513); the engine shared 3 between them.
- On death, effects on others ended in 6,401/6,555 cases, including 调和阴阳 layers. 庇佑’s 20% reduction stays.
- 调和阴阳's heal rate is 0.25 + 0.10 per female hero on the carrier's side, the carrier and fallen ones included (1,030 of 1,150 train heals, 88 battles; 33 of 35 with a fallen one). Train ±5% 19.1 -> 81.4% (#209301), 40.2 -> 86.7% (#209302).
- 建计举人 doubles a heal when a BuffAdd of it sits just under the heal (357 train heals, 49 of them 调和阴阳); replay and fit read the flag. Train heals ±5% 88.7 -> 90.3%.
- 横征暴敛 heals once per negative effect its carrier's own skills put on an enemy (new, refreshed or a full stack renewed, each target), at most 10 a round (164 of 1,224 train carrier-rounds at 10, none above; 5,207 heals, 206 carriers).
- 横征暴敛 refreshes all −10% layers when a new one lands (max 4). Train healing rose from 227,061 to 633,919 against 626,862 reported.
- Engine, `timed`: a state applied again renews its duration, no property change (刚烈: 1,424 adds, 2,783 refreshes in 4,258 triggers); stackable ones add a layer up to `max`.
- 15 more entries follow it (知人善任: 391 of 606 launches refresh). Log-loss gain 0.349 -> 0.392 / 0.289 -> 0.350 / 0.351 -> 0.403.

Code facts:
- Nothing leaks from outcomes: a replay prediction never reads the value it predicts, and lineups, base stats and id tables come from setup data alone.
- The catalogue and the database disagree on some heroes (孙坚 / 孙坚2; 祝融夫人 is 祝融): a hero's version is identified by its innate skill.
- Assumptions in constants: the front row is grid cells 2, 5 and 8 (confirmed from formation events); a hero with no logged stats gets all allocation points on its top stat (136 of 183 observed pairs do).
- Round 19. 王佐之才 gave 30.5% 奇谋 (9/9, 智力 300–340). Its four refreshed 智力 layers averaged 3.2 at hit time in seven battles. Its share of damage was 21.0% in reports and 22.0% in simulation.
- Stat stacks gained on dealing damage count every hit (`onEachDealt`), not only hits at depth <= 3: 胜敌益强 on a 焰燎江天 owner holds 6.4 智力 stacks at hit time in the reports, 5.4 in the engine before, 6.6 now.
- 焰燎江天 fires only from the partner's innate skill (804 of 804 trigger events: 草船借箭 783, 风急雨晦 21; none from 199 carried 惩前毖后 hits), at 41.9% of the checks with a trigger left (247 of 590), flat in the owner's 智力 from 300 to 480. It can be a critical hit (8 of 48 at 奇谋 0.30).
- 南疆烈刃: the heal follows its own 40% roll, never another critical hit (with a 会心 bonus: 187 hits, 103 criticals, 74 heals; without: 785 criticals and 785 heals in 2,117 hits), and any attribute reduction on the target counts, not only its own steal. Criticals per hit of its owner: 35.1% in the reports, engine 29.1% -> 35.4%; heals per hit: 39.4%, engine 34.9% -> 39.7%.
- Round 29: six parsed entries kept only damage or one heal. Train: 明其虚实 takes about 31 智力 and 统率 per target (517 new, 264 renewed); 未雨绸缪 gives 1 抵御, 2 at most (515 of 611); 威名显赫 30% 倒戈 (216 new).
- Round 29: 经天纬地 adds a control state on 267 of 344 hits; 清风驱疾 / 直谏固政 heal two random allies (1,725 heals, 883 launches) and dispel 1 / 2 negative effects; 青囊急救 dispels stat cuts too (176).
- Round 29: 云行雨施 re-rolls a teammate's failed active launch in 512 of 859 while 云身 is left. Others, eight seed sets: log-loss gain 0.435 -> 0.472, ECE 0.047 -> 0.036. The 畏惧 kits agree with the events (7,144 applications for 8,025).
- Round 30, 携民渡江 (35 train battles): 统率 +8.54 + 0.0727 x 智力 at setup; round end heals all at 1.0, then the ally lowest before that heal loses one negative effect (115 of 181) and is healed at 0.9. Forward heal 0 -> 16.4万 (reports 16.3万).
- Round 30, 诡道玄机 (47): one 90% roll (232 of 270), a teammate first (front 147 of 214), then an enemy; 混乱 still counts two round starts later (59 of 208 refreshes); own-side hits x0.4. Forward heal 0 -> 7.6万 (7.2万).
- Round 30, 慎思笃行 (10): each innate hit of a teammate adds a layer (438 of 443, cap 5); at round end every holder hits at 0.2 + 0.2 x layers with +10% crit chance a layer (81 of 81). Forward damage 0 -> 6.1万 (5.8万).
- Round 30, 虎踞江东 (28, all two 主动): per learned 主动 +0.07 x (0.8611 + 0.001038 x top stat) launch rate and -0.05 x (0.8535 + 0.001105 x top stat) 兵刃 taken, team-wide; launches 380 of 507 (text alone 297).
- Rewritten on 2026-12-09 (`REWRITTEN`, `load.mjs`: older reports stay out of the skill's fit and calibration); counts: train; held-out. 潜师袭远: a layer per two damage events of an innate skill made by its holder, per round (159 of 161 carrier-rounds; 135 of 136); the four-layer bonus ends at the ally's own action start next round, a round later if it had acted (29 of 37; 27 of 33).
- 百里疑城: round 4 gives every living ally 统率 +40 (21 of 21; 24 of 24). 睹事知机: a launch adds a layer, each non-normal hit the holder survives spends one (287 of 287; 478 of 478). 任人择势: both team-mates 会心 and 奇谋 +80%, -10% a critical hit, eight times (193 of 193; 109 of 109).
- 旋略勇进 uses K = 1 + 0.8 × ally 连击率. Each layer gives -5% × K taken, then +20% × K dealt past four. They expire at the holder’s action after two rounds and one round respectively (86/86 train, 243/243 held-out).
- Round 31, 穷追不舍 (9 train sides): first in its holder's act, each enemy holding a control or 火攻-type state is rolled alone at 60% (48 of 81; 0 of 38 without one), 120% 兵刃. Forward damage 0 -> 1.02万 (reports 1.01万).
- Round 31, 斩将夺旗 (56): a target already holding 断粮 from any source takes a separate 80% hit (x0.367 of the main, n=117; none after a kill), then 断粮 is renewed. Forward damage 24.8万 -> 31.3万 (35.8万).
- Round 31, 奇门遁甲 (45): 250% + 25 points per kind of state on the target, cap 5 (n=110), 震慑 at 25% + 8 per kind (55 of 121). Replay within ±5% 34 -> 97 of 125; its engine scale 1.288 -> 1.082.
- Round 32. Each stat x heals ceil((90 + 0.0025704 × (max(20, x) + 10)² + 1.8 × troops^0.3) × rate × redScale × (1 + p31)). Weight the rounded parts, apply 断粮 and doubling, ceil, then cap at wounded. 披坚执锐 uses the recipient’s stats and troops. 御敌临前 pairs 智力 with 先攻.
- The same weights recur in five folds by battle. With both stats observed, 12,344/12,344 uncapped dual-stat heals are exact. Train attribute heals within ±5% rose from 29,065 to 33,375 of 33,586. 淑懿之德 matches 300% on 430/430 uncapped heals (text 166.6%). 建计举人 doubling is replay-only.
- Round 33. 鹰视狼顾 drew a missing layout 1,891/1,891 times. It drew twice on 1,145/1,657 launches (50% scaled by 智力). 抵御 still counts at zero layers. With eight layouts, all 911 draws replenished 抵御 up to two layers, 710 adding one. Separate grants in 48 battles remain unmodelled.
- The other seven are 清醒 (287/287 controls masked, still recorded), 看破 +20%, 谋伤 +8%, 攻心 +10%, 统率 +20, 智力 +20 and 奇谋 +15%. Train first-cast count fell from 2.75 to 1.98 (reports 1.97, 40 seeds).
- Round 34. Seven controls and five abnormal states expired at the holder’s action start in 4,141/4,141 cases. Applied for N rounds at R, they end at R+N, or R+N+1 if the holder already finished acting (828 cases). 潜龙在渊 and 以静制动 keep their round limits.
- Refresh keeps the original timer and source only if more than N+1 action starts remain (710/710 unmasked). Otherwise restart from this application. This explains 2,159/2,159 unmasked duration changes. The action clock covers 4,809/4,809 断粮 blocks, round ends 3,545.
- Round 35. 恩威并行 reduced damage after 323/323 innate heals in rounds 1–3, including 70 zeroes. Starting in round 3 (text 4), up to two hits use 50% × (1 + 1.93 H / (8251 + H)), with team healing dealt H updated per hit. 畏惧 followed in 339/339 surviving pairs for one round.
- 威震华夏 gave +8% active rate on 152/152 launches and +3% per enemy with 畏惧 (up to 3 layers, independent two-round timers). 逃兵 followed 171/171 unmasked controlled hits and 0/240 others. At observed 武力 W, ceil(203 + 0.3204 W + 0.001625 W²) capped by troops matched 168/168. 万人之敌 rolled 震慑 per target with 畏惧 (153/534, text 30%), then applied or renewed 畏惧 for two rounds on 815/815 surviving targets, including 15 evades. All three skills had only 红度 0 in train.
- Round 36. 兵动若神 gains one order on the first hit each round and one per new 60-point peak in net 统率 gain since setup (1,017/1,017 increases, 62 on debuff expiry, 283/283 final counts).
- All 178 strikes followed the holder’s tenth boost, 105 before the last teammate’s. With 260% and the 统率 difference, 307/415 comparable hits were within ±5% (48 at 530%).
- Round 37. 混乱 redirects 主动 and 追击 at selection. All 148 attacks kept their target count, 136/344 picks hit allies, none hit self and 44/141 multi-target casts repeated a target. Of 86 heals, 50 went to enemies and 6 to self. None of 128 casts with 清醒 showed redirection.
- Round 38. 文武双全 deals 220% 谋略 then 220% 兵刃 per launch (7/7 奇谋 first, 39/39 会心 second). The order resets on 45 nested casts, advances on 18 opening evades followed by a hit and counts a shared hit once. Train ±5% 560 → 1,051 of 1,301.
- Round 39. 柱石之臣 (91910) boosts the executor’s whole hit by 8% once if the target has active control or any of the five other abnormal states. 清醒 masks controls only. The reported-to-predicted damage ratio was higher against affected targets in all 27 normal-attack pairs (median ×1.084). Train ±5% 646 → 1,953 of 2,327.
- Round 40. DamageChange precedes crit, 抵御, 虚弱 and 伏兵 (568 hits). 伏兵 absorbs min(prior pool, floor(hit/2)) before troop capping, including 8 friendly hits. It retaliates against the executor on survival (1,947/1,947), never on death (0/17). Train within ±5% 971 → 1,805 of 2,475.
- Round 41. 施策 reduces hits from the credited hero’s innate skill, including proxy hits. The reduction uses opening 统率 (14.99–16.03% in 112 casts) and ends on the source’s death (13/13). Train ±5% 354 → 1,299 of 1,653.
- Round 42. 倒戈/攻心 use the executor’s hit in the same trigger after sharing, before 伏兵 and troop limits. Round up at p56/p57 and again after 断粮 (120/120). Train ±5% 17,864 → 19,150 of 19,232.
- In a full mixed formation without confusion or marks, random allies and pairs of enemies keep their individual row weights after the first draw. Front picks on allies (round 43) 6,949/11,022 vs 6,983 expected. Enemy pairs (round 46) 4,607/7,962 across 11 skills vs 4,437 if rows are recomputed and 4,625 if weights stay fixed.
- 运智铺谋 (round 44). Each magic hit rolls 50% until success. Of 223 successes in 441 clean chances, 91 came after a miss. All 528 grants produced one extra normal attack, none twice per hero per round.
- Lord bonds 50/51/52 (round 48). A lord and matching camp grant the whole team 5% of pre-formation stats with three of that camp, 2.5% with two or a depleted side. All 1,208 gains matched across 103 sides.
- 太平余响 (round 49). The share grows with current 智力, with a floor of 40% and no extra red scaling. Fit on 1,024 uncapped heals. Held-back train battles gave 1,534/1,539 exact, all within one. Apply 断粮 before rounding up.
- 烈火焚营 (round 50). Both 风暴 IDs give ×1.3 once on the three random strikes (452, median 1.314), absent on the initial volley (442, median 1.013).
- 千机重城 (round 52). Full 抵御 grants led to 198/198 volleys, others 0/1,345. The holder executed all 475 hits. Uses granted or refreshed a two-layer buff 1,225/1,227 times.
- 以静制动 (round 53). Roll for an ally each round. Both alive, 139/345 switched. One left, 54/54 protected.

## Open hypotheses ("measured" = measured on train, nothing implemented)

- What FLAT and the 9100 cap are in game terms; whether the cap is exactly 9000 (fits give 8970-9120).
- Engine, 刚烈: the hit stays a flat 1.54 x 武力 (the replay law still costs 0.005 / 0.007 log-loss gain, train / others); depth guard removed: 刚烈 answers 刚烈 at level 3 in 55 of 158, level 4 in 15 of 55.
- Innate skills' 红度 steps have no law; 九伐中原 at the 9-counter cap reads 1.11 at levels 2 and 3 against 0.95 expected.
- 星罗棋布 formation boost = 0.577 + 0.00183 * 智力 (雁形阵 only). 僭号天子's amount follows the caster's current 统率.
- 闭月's round-end strike uses the highest 武力 ally (34).
- Engine definitions still simplified: 释权御下, 定军扬威; 凤仪淑慎 only for the length of its -20%.
- 庇佑's -20% (buff 3019010) is never removed in the reports (text: 3 rounds): hits on holders in rounds 4+ read 0.998 of the model that keeps it (n=69, 6 train battles; 1.32 if ended). The engine ends it after round 3 (see "Tried, no gain").
- 庇佑, not in the train sample: the skill's 红度 above 0; 援护 or a DamageChange on a shared hit; a single living teammate (the formula leaves 67% to the holder); a dead owner (the engine then stops the trigger).
- 暗渡阴平's 伏兵 lasts from the grant to the holder's own action two rounds later (65 of 68 BuffGone), in the engine the next round only: 80 of 345 train 逃兵 (9,634 troops) fall outside. Rounds 6-8 simulate 84 for 57. Its calibrated scales act on nothing.
- Hits on 祝融夫人 read 0.87-0.95 of the model in 10 train battles (244 direct hits, every source, all at hero 红度 5) and 0.97-1.03 in 27 of the other 28, but one 红度-5 lineup reads 1.000 in two battles: an unlogged reduction of about 9%, cause open.
- 迟滞: p184 and p190 always move together (which is 指挥 and which 被动 is assumed); every train owner is at 红度 0 (the engine applies 3% per level); a proxy hit's p63 / p64 still come from the executor; the engine's 青囊急救 does not remove the layers.
- 草船借箭 against the text by side, 红度 0: 1.007 (n=20), 1.015 (n=5), 1.034 (n=14), 1.043 (n=15) at 4,000+ troops, 1.005-1.152 under 1,500 (n=25); 红度 1: 1.058-1.094 (13 sides). The text gives 195 held-out hits within ±5% for 193, 329 train for 359.
- Mixed-type hits: 权倾朝野's 兵刃 hits read 0.92 of the law and 1.00 with k = 0.0017 (12 of 12 within ±5%, one battle); the fit takes 0.924 for both types, so its 谋略 hits (0.99 -> 1.07 over rounds 1-4) miss: 12 of 30 within ±5%, 13 before.
- Mixed-type hits: 7 威震塞外 hits through a 不屈意志 guard read 0.82-0.88 of the model; 折节学问 (3 train hits, unpredicted; 2 read 1.00-1.02 as 谋略 first) and 趁火打劫 have no rule; no train case of a first hit that kills or of a guard that evades.
- 九伐中原 alternates per victim in the replay (measured): 25 of 849 hits (5 battles, 23 where 援护 moved a hit) change type under the order inside the trigger, 1 -> 10 of them within ±5%.
- 合聚群雄 谋略 hits by an executor with 胜敌益强 below 8 智力 stacks read 1.053 of the model (n=17); against it, 1.039 at 8 stacks (n=6) and 1.008 for 兵刃 hits below 8 武力 stacks (n=8).
- 诛凶殄逆's 逃兵: every carrier is at 红度 0 (the code does not scale it), every victim started at 10,000 troops with no troop transfer, and the 武力 term is a fitted quadratic over 121-351 with no game formula behind it.
- 九伐中原's third strike is the same kind of loss (measured): `200.2 + 0.2923 * S + 0.0014986 * S^2`, S = 武力 + 智力 (457-1,043), fits 53 amounts with rms 0.24; the linear law in the code reads 0.93-1.05 (52 of 53 within ±5%).
- 诛凶殄逆's repeat is kept at the text's 50%; the reports read 64% (41 of 63 train, 12 of 19 held-out). With `0.5 * (1 + 0.0011 * 武力)` in a copy its events go from 181.5 to 205.5 (233 real) and its forward gap from -29k to -16k.
- Engine, 凶逆: a trigger on a full stack still adds a layer's +taken, which the reports never log (0 of 26 / 6 / 1); stopped at 5 layers in a copy, the log-loss of its 17 train reports goes from 0.905 to 0.885. The table holds 432 per layer where the log falls from 474 to 393.
- 南疆烈刃 and 太平余响 use actual loss. All 12 南疆烈刃 outliers were kills, suggesting uncapped damage (249 healed on a loss of 21).
- 保境安民 (engine): the rounds 1-2 part (50% chance of -20% taken for the same two heroes, buff 210500) is not modelled; 2 of 42 hero-rounds heal fewer times than min(4, losses); "others": one carrier, 0 healed in the report, 1,125 simulated.
- 谋而后动 had 527 repeats in 947 chances after 964 first launches. No train side pairs 诛凶殄逆 with an active-launch reactor. 算无遗策 repeats trigger 决堰倾涛 (10 of 11), absent in the engine.
- 瞋目横矛 triggered on 1,354/1,881 eligible hits, from 149/276 at low 武力 to 83/83 at high 武力. 威震华夏’s listed 160% missed all 311 clean main hits at ±5%, while the fitted 184.61% matched 259. The cause is unresolved.

## Tried, no gain


## Missing from the logs, and captures that would settle it

- Per-hit random factor (about ±1.1%) and the roll of a random coefficient (伏兵四起 100%-140%): not logged.
- Stat allocation of a hero without a stat event (73 of 883 heroes): the total is known from 红度, the split is not.
- Depleted teams: the report lists only the surviving heroes, so bonds of the full lineup cannot be rebuilt.
- "受X影响" laws need two or more distinct stat values per skill.
- The 红度 text of a skill (what each level changes), above all for innate skills: the skill detail panel at 红度 1-3 of 九伐中原, 草船借箭, 南疆烈刃, 鹰视狼顾 would replace the fitted tables.
- Order and target choice: no event shows the roll.
