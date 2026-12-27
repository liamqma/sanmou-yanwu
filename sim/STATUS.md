# Battle simulator — status ledger

The 模拟对战 page runs the report-fitted `engine/`.

Fit through 2026-12-20 on 1,092 training reports. The fixed benchmark includes 38 unfitted Dec 24 reports (31 in its train column).
Own reports use sha1 mod 5, merged tournaments mod 2. Unmerged tournaments are scored as new.
Last update on 2026-12-26 (round 92).

Keep this file short: one or two lines per confirmed rule (formula, error, sample size), one line per open
hypothesis or "Tried, no gain" entry, no per-round narrative. A round adds at most 5 lines.

## Commands

Run in `sim/` with `OPENSSL_CONF=/dev/null`. Set `SGMDTX_RESEARCH` to the report snapshot, defaulting to a sibling `sgmdtx-research`.

    node refit.mjs --through YYYY-MM-DD [--check]    # fit and calibrate on the same snapshot
    node series.mjs --batch FOLDER [--season N] [--seeds 1000] [--input opening|defaults|reconstructed]
    node process.mjs [--from DATE] [--through DATE] [--details]
    node cli.mjs --summary [--seeds 200]
    node cli.mjs --battle <id> [--seeds 200] [--log] [--replay] [--top 20]
    node cli.mjs --a "名字:战法,战法; ..." [--af 阵型] --b "..." [--bf 阵型] [--seeds 200] [--log]
    node versus.mjs --team "名称|阵型|名字:战法,战法; ..." [--team ...] [--seeds 100] [--since 日期] [--json 文件]
    node compare.mjs [--seeds N] [--top N] [--residuals train|heldOut|others|new] [--no-forward] [--json]
    node fit.mjs [--heals]    # replay tables
    node calibrate.mjs        # forward rates and outcome shrinkage
    node tune.mjs [--variants]
    node load.mjs --dump <id>
    node --test

Hero: `名字[@盾|弓|枪|骑][+武力|智力|统率|先攻][*红度][^品级]:战法1,战法2`. Innate rank follows 品级. Both carried ranks are separate. Use 孙坚2, 皇甫嵩2, 诸葛亮2 or 周瑜2 for alternate cards.

Group all legs and rematches. Use `--test-from DATE` for later batches, `--reserved` with fitted IDs for isolated unmerged ones, `--stats-through DATE` for fixed lookup. Only reconstructed inputs use later events.

## What "reproduces a report" means (targets, measured on held-out reports)

Replay: the dice come from the report (who launched, who was hit, crits), the amounts from the model.
1. Damage events within ±5% of the report: >= 95% (an event the model cannot predict counts as a miss).
2. Heal events within ±5%: >= 95%.
3. Chained replay (troops evolve by the predicted amounts): end troops within 500 of the report for >= 95% of heroes.

Forward: only the opening is given (heroes, skills, formation, troop types, base stats, 红度), 200 seeds per report.
4. Real per-side total damage inside the simulated 5%-95% band: >= 85% of sides (a perfect simulator gives 90%).
5. Real number of rounds inside the simulated 5%-95% band: >= 90% of battles.
6. Win / draw / loss: 3-class log-loss at least 0.15 below the base rates, and calibration error (ECE, five bins) <= 0.08.

## Fixed scoreboard through Dec 24 (`cli.mjs --summary`, 200 seeds, * = target met)

| check | target | train (1,123) | held-out (67) | others (863) |
|---|---|---|---|---|
| 1. damage events ±5% | >= 95% | 83.9% | 86.8% | 83.7% |
| 2. heal events ±5% | >= 95% | 99.3% * | 99.3% * | 99.2% * |
| 3. end troops within 500 | >= 95% | 92.1% | 90.3% | 92.8% |
| 4. side damage in band | >= 85% | 86.0% * | 80.3% | 83.8% |
| 5. rounds in band | >= 90% | 96.6% * | 98.5% * | 95.6% * |
| 6. log-loss gain over base rates | >= 0.15 | 0.539 * | 0.459 * | 0.552 * |
| 6. ECE | <= 0.08 | 0.012 * | 0.040 * | 0.009 * |
| winner right in decisive battles | | 87.2% | 90.9% | 86.8% |

- Scoring units, train / held-out / others: damage events 144,772 / 9,602 / 113,052, heal events 65,599 / 4,627 / 50,136, heroes 6,410 / 393 / 4,967, sides 2,192 / 132 / 1,698.
- Compare eight seed sets. Historical held-out SD 0.010–0.019 for log-loss gain, 0.008–0.018 for ECE, ~4 points for coverage.
- Training also includes rare skills with only one or two observed battles. Their limits rely partly on descriptions.

## Confirmed (formula, error, sample)

Core formula:
- Use ceil on base damage before hit factors, then again after (6,583/6,588 critical hits). Base = R × (√min(troops,9025) + .111 X min(1,X/191)) × coef × M × counter + coef × FLAT. R = 2.61(A+171)/(D+171) before 红度.
- X = max(0, A − 0.6D − offset). Offset 16 for 兵刃 and 26 for 谋略. FLAT = (8.65 + 1.61 × troops/1000) × received category factor. Five-fold ordinary hits within ±5% rose from 94.35% to 98.87% of 21,368.
- Dealt factor = max(0.05, 1 + p10 + p11 or p12) × (1 + category). Categories p70 普攻, p63 主动, p64 追击, p184 and p190 指挥 and 被动 (992 hits).
- Dealt floor 0.05 (least squares 0.0514, 81/101 within ±5% vs 0). Positive p10 grants cap at 100% before penalties (15 blocked gains).
- Taken factor = (1 + t + u + 0.4tu)(1 + v), t = p13, u = p14 or p15, v = p27, p28 or p29. Median interaction 0.402 on 1,778 normals. Applying (1 + v) to FLAT gave 436/472 vs 268 within ±5%.
- Crit multiplies by fatal/1000. 抵御 shows 71–90% (4,690) and 虚弱 gives ×0.3. Other factors include 闭月 p122 and 固镇襄樊.
- Counter ×1.152 / ×0.853 (盾>弓>枪>骑>盾). 谋略 uses 智力, D = (智力 × (1 − 看破) + 统率)/2 and text × 1.2. 兵刃 uses 武力 and D = 统率 × (1 − 破甲). Ignoring defence sets D to 0.
- Of 104 coefficients, 67 agree with text within 2%, 48 within 1%. Keep text within 3%.
- Proxy attacks use executor stats and troops (天下骁锐, 123 hits). The higher of 武力 and 智力 gave 202/207 and 451/509 within ±5% for 凤仪淑慎 and 星罗棋布.
- Wounded += floor(0.85 × loss) matched 16,955/16,955 events.
- Many stat bonuses fit linear estimates. Default text × (1 + 0.0011 × stat) for unknown scaling (four fitted slopes 0.0011–0.0014).
- Hero 红度 grants 50 + 10 per rank to allocate (810 heroes). Innate rank uses 品级. Carried rank uses orderLevel. Typical scaling 3% per rank.
- R adds 3 per attacker 红度 to A, 6 per defender 红度 to D. 品级 gives +1% dealt, −1% taken. 99.73% within ±5% vs 97.08% (1,129 hits, 49 other groups).
- For missing stats prefer the same player and hero in train, then the mode at that 红度, then database stats with points on the highest stat.
- Left-out players gave 895/991 stats within 1 point. Without samples the database gave 40/43 vs 31 for pooled mode.
- Innate damage by rank needs ≥8 train hits per step. Rates differ by skill.
- Stats stayed nonnegative over 115,824 changes, 802 cuts reached zero and 301 had no effect there. Restore the actual loss (158 checks).
- 连击 caps at 100%. Remove only the amount granted (six clipped 无难 and 托孤 grants).

Skill laws:
- 威震塞外 multiplies both hits by 1 + 0.0017 × 先攻 gap (29 hits), physical first (18/18). 智破千军 boosted one target in 21/40 casts.
- 围师必阙 shares 统率 with the highest ally before each hit. 180% × (1 + 0.0029 × 统率 gap) fits 1,141/1,188 vs 268 at 325%. 兵动若神 uses 0.0020 (40).
- 焰燎江天 triggered on 247/590 eligible partner innate hits. Before that hit, apply 迟滞 to all survivors (214/214 with three alive, text says 2–3). Deal 52% + 7 points per layer and ignore 40% of damage reduction.
- 迟滞 subtracts 400 from p184 and p190 per layer. Only 指挥 and 被动 damage changes, excluding FLAT (433 hits).
- 迟滞 renews through nine layers (699/699 changes, 37 at cap). Removals at holder action (56), dispel (21) or caster death (89).
- 九伐中原 fixes 40% + 5 points per counter (max 9). Count transfers but skip desertions, secondary shares and own hits (699/702). 1–3 volleys 157/412/133, estimate 20/60/20%.
- For elapsed rounds r, 谋而后动 = (40% + 12% × r) × rank factor (4,010/4,087 within ±5%). 铁骑横冲 = 400% − 25% × r (38/39).
- 怀锋献策 hits twice at 45% + 0.1 point per positive stat gap. 兵刃 adds 文韬 (max 3). 谋略 spends one and gains (6.38% + 0.0071 point × current caster 统率) × rank per layer left (1,373 hits, 62 groups).
- 合聚群雄 hits at 75% 兵刃 then 75% 谋略. Count evades and use the original target for mixed hits (49/49 changed types within ±5%, 九伐中原 55/55).
- 太平授道 uses the first stat raised that round (924/930 vs 870 within ±5%).
- Mixed attacks in text order put 146/177 hits within ±5% vs 89 before. Held-out 76/84, others 10/11.
- 庇佑 uses holder defence and gives ceil(0.33 × hit) to each living teammate, remainder to holder. 伏兵 absorbs half a share (27/27).
- A split is one hit. Further hits on the holder before BuffGone also split.
- R1–3 prepare one 庇佑 per round for an enemy hit above 8% of current troops. One unused chance can carry (22/122 activations in R4–6).
- 诛凶殄逆 removes min(1000, ceil(125.2 + 0.405 W + 0.001193 W² + 0.11 L)) troops for current 武力 W and enemy loss L since setup including this hit (48/48).
- At five 凶逆 layers, 48/48 survivors lost troops vs 0/147 below. No extra vulnerability at cap (135/1,158). Dispel one layer per removal (48 凶逆 and 21 迟滞).
- 子午奇谋 ticks at action start for 60% 兵刃 per 流血 layer (cap 5, 1,133 hits), ending two actions after renewal. 狂骨 9 and 15 hit all holders (187).
- 子午奇谋 layers on 1,351/4,092 hits, including 畏惧 refreshes (1,644) and nested hits (966).
- 火烧连营 ticks 60% 谋略 per 焚烧 layer for two actions (86/86). A cast hits all 火攻 and 焚烧 holders (920/922).
- 火烧连营 gains a layer at 40% × (1 + 0.0011 智力), 536/922. 风助火势 applied both states on 1,283/1,291.
- 逃兵 uses damageSourceHeroId −1, credited to caster (11/11). Replay key `skill|buff|逃兵`.
- 暗渡阴平 costs ceil(troops/10) (271/271), then gives ceil(remaining/10) 伏兵 (533/533) to self and the weakest teammate. Expires on the second action (373) or source death (29).
- 南疆烈刃 heals from damage after 伏兵 but before troop cap (135 kill outliers in 5,592 heals). Share = (0.201 + 0.0046006 × current 武力^0.638) × rank. Apply 断粮 before ceil.
- 保境安民 protects self and lowest opening 统率 ally. R1–2 roll 50% per hit (1,367/2,753). Reduction (0.0254 + 0.013655√(137.4 + 智力)) × rank (all within 1 bp). R3–4 heal on losses up to four times per round.
- 刚烈 replay uses 80% 武力 plus 65.5% 统率 (3,079 hits). Forward still uses 154% 武力.
- 连环计 grants 看破 (27.72–28.40%, 52 segments). Marks persist. Odd rounds alone transfer (1,460/1,460) at ceil(0.25 × (1 + 0.0011 智力) × loss), both fixed on hit.
- 固镇襄樊 on odd rounds takes 82.5% from front executors and 65.5% from back (897 clean hits). 闭月 reduces only opposite-sex attacks.
- 不屈意志 multiplies the whole redirected hit by max(0, 0.5 − 0.00041 × current 周泰 统率). Within ±5% on 602/636 vs 76 using a fixed reduction.
- 势如破竹 grants or refreshes +20% 会心 before damage (205/205 at rank 0). Expires at the second subsequent action (79/79).
- 五雷轰顶 retargets each hit (61/69 switched). +40% on 洪水 (107/107 vs 0/226).
- 上智为间 adds 150% on active 混乱 (10/10 vs 0/109), then applies 混乱 if both live (117/117).
- 不屈意志 prevented all 67 first lethal ordinary hits with an ally alive. Lose 10 points of chance per save across rounds. Of 304 saves, 122 followed a redirect. Two first fatal desertions bypassed it.
- 岿然不动 heals the weakest ally at (3 + 据守 layers)/5, cap 3. Weights 0.6 智力 and 0.8 统率. Exact 202/202 vs 22 before.
- 风急雨晦 targets self (129/129) then a same-row ally if possible (120/120 outside 混乱). One or two consecutive effects cycle through healing, 技穷 immunity (7 blocks) and +10% active chance.
- 保境安民 and 云身 can reduce a 文韬 hit before the layer ends. Accounting for both gave 162/163 within ±5% vs 0.
- 诱敌深入 expires at round end (81/81). Current troops and 先攻 predicted all 94 grants to within one soldier in five folds.
- 逃兵 spends 抵御 (141/141), without reducing loss (137/137 known amounts). Transfers did not spend it (0/202).
- 及锋而试 raises 兵刃 before both hits and adds 30 points against stat cuts (411/500). 横扫千军 adds 8 points after pursuit (68 grants, cap 5).
- 烈火张天 applies 火攻, then 90% 谋略 and 90% 兵刃 per target (433 in 156 launches).
- 忘私相助 heals living teammates before damage (6,269 heals, none self), even before evades (15/30) and lethal hits (23/47).
- 万军辟易 gains 50% if absent last round after R1 (21/41) and hits the weakest on even rounds (24/24). 恃勇克敌 hits highest 武力 (83) then conditionally the weakest (37).
- 临阵突袭 cuts 统率 by 30 before hitting (21 uses). 咏歌尝酒 adds 16 统率 (60 new grants, 116 heals).
- 长驱直入 gains 30% on lowest troops or 技穷 (19/23, no ties). 大破街亭 gives 5% 破甲 (7 grants) and gains damage on 缴械 (2/16).
- 虎步连环 had 94 successful and 66 failed control rolls. 乘间投隙 changed target on 31/51 attacks and hit a second hero 13 times.
- 古之恶来 gives 60% counter and up to five +20% damage, +20 统率 layers (1 battle). 龙吟四海 can trigger itself (18/36), cap four per round in two battles.
- 弦无虛发 spends charges on extra attacks with pursuits before the original pursuit (3/3 in one battle). Chance 90% and cap 10 from text.
- 智令从计 favors highest 武力 (5 rounds). Two pursuit responses used the executor’s 武力 at 140% 谋略 for the caster (384/368 predicted, 387/369 observed).
- 乘虚而入 gained about 30% on three weakened targets and added 虚弱 to nine others.
- 武烈破虏 lowers 统率 and stuns before 250% 兵刃 plus a 100% 统率 attack term (8/8 within ±5%, three reports).
- 趁火打劫 hits with 谋略 then 兵刃 and adds 混乱 on 火攻 (12 hits, 4 new cases). No unburned targets observed.
- 无当飞军 ignores only adverse counters (137/137 normals). Volleys use 统率 at 110% + 25 points per layer (125/128 within ±5%).
- Counting distinct enemy penalty sources gave 400/444, 165/181 and 82/103 within ±5% on 纵马横枪, 出其不意 and 黄天当立.
- 南疆烈刃 and 雄护南疆 add (G + max(0,G−4000))/20000 to scaled 90%, clamped to −40…60 points, G = original target troops minus executor troops (5,057/5,080 and 3,050/3,056 within ±5%). 雄护 protection ×1.5 for 夷族 (986/986).
- 雄护南疆 followed individual innate stat cuts (3,364, including enemy self-cuts). Two cuts triggered twice on 505/3,144 occasions.
- Every third 九伐中原 volley removes round(201.9 + 0.2872 S + 0.001502 S²) troops from the weakest enemy (390/390), S = 武力 + 智力.
- 闭月 grants the strongest 武力 teammate a bonus through the next action (391). Retaliate at 60% ignoring defence without critical damage (833 hits).
- 盾 attacking a protected 无当飞军 archer loses its advantage (294/294 within ±5% vs 13).
- 棋局 goes to lowest 统率 with two fronts (69/69). Against the front, ×1.16 on the whole hit gave 1,656/1,660 within ±5% vs 1,528 at the listed ×1.20.
- 星罗棋布 follows the original formation (76/76). A lone front gained 85% targeting and protection on seven grants. Scale formation effects by 品级 (229/229 within 1%).
- 每战先登 favors a same-row ally (50 starts). Effects use current 先攻 X at 0.1469 + 0.000246 X (188).
- 空城计 lowers active chance on both sides (118). In R4 boost highest and protect lowest 智力 (18).
- 骁勇之姿 scales both grants by rank (28). 掠阵破军 adds 15% × rank + 35% × opening evasion to 破甲 (40).
- 僭号天子 starts with self (193). 玉玺 goes to highest-统率 teammate (153/153) and uses 袁术’s 统率 for the grant (167).
- 避其锐气 grants 26% × rank for four rounds (1,273 grants, 12 at five red).
- Track 刚烈 per holder (4,340/11,099). 草船借箭 splits the last roll by dealing or taking damage (2,331/4,834), sharing the cap.
- 刚烈 answered other allies on 16/41 friendly hits across nine groups.
- 洗筋伐髓 has separate successive rolls for healing and reduction (1,184 actions, both triggered 365 times).
- 黄天惑心 cuts damage by 16% × rank (605/605). Temporary grants count as zero rank (212).
- 筹策夺锋 renews layers together. All 446 natural action expiries restored the applied amounts.
- 筹策夺锋 attempted a grant on 390/390 cuts and 0/15 capped targets. 智力 gain scales with carried rank (6 at rank 1).
- 瞋目横矛 uses current holder 武力 W, estimated 0.5 + 2(W/1000)² (1,065/1,454). One success per enemy per round. 增伤 on prior 畏惧 (856/860).
- 无难之志, 托孤赴义 and 舍生取义 expire on recipient actions (75/75). Rank scaled 无难 and 舍生 连击 but left 无难 倒戈 at 20%.
- 久砺成锋 caps at 10 layers (441 settlements). Per-layer 连击 ranged from 2% to 5.13% with 智力 (1,809 rank-zero grants).
- 流风回雪 heals ally then self from caster stats (740/740 exact). 洛神 guarantees the first eligible skill crit (317/317 including 53 proxy hits).
- 威名显赫, 苦肉计 and 铁骑横冲 expire at the second action (200/200). 铁骑 scales 20% 会心 by rank (24), 威名 keeps 30% 倒戈 (269).
- Credit 披坚执锐 to its owner (320/320). Use recipient stats and troops (210/211 vs 3 uncapped) and recipient doubling (one).
- 制霸江东 heals self, then a random ally including self (6/22 doubles outside 混乱). 同舟共济 requires a different ally (736/736).
- 释权御下 lets the recipient evade after redirection (31/60 with evasion, 0/174 without). All observed dodges were by 赵云.
- 太平余响 heals the weakest ally per surviving recipient with 妖术 (1,344/1,344). No heal on 37 lethal or 798 unmarked hits. Four extra heals came from shared damage.
- 太平余响 starts at 80% each round. Estimate −10 points per target. After 0/1/2/3 full pairs it fired 564/701, 383/637, 142/365 and 21/93 times. Only 25 checks after a lone target.
- 调和阴阳 stacks by type to ten (125 capped). Each removal restored 3 points (717 deaths, 32 dispels). No two-round expiry observed despite the text.
- 百战不殆 keeps opening leaders (6,069/6,069). Roll 60% separately per stat up to eight layers. Dual leaders gained one of two rolls 1,507/2,934 times.
- 风袭逍遥 grants 清醒 for one action. Estimate 60% + 0.68 × lost fraction (159/198, rank 0).
- 践墨随敌 cuts the actual attacker (1,928/3,197). Estimate max(50, 17.21 + 2.593√(133.3 + stat)) × rank. Dispel latest pair (9/9).
- 运筹帷幄 cuts four stats equally down to zero (664 layers). Refresh to third action start (194). Dispel oldest first (3 decisive cases).

Battle flow:
- Launch chance uses text + p52 (主动) or p65 (追击), 2,435/3,802 vs 2,385 expected. 旋略勇进 uses 70% (49/71).
- 诛凶殄逆 and 算无遗策 repeated 260/341 and 317/462 times. Eight launches had both, in that order. No recursion in 577 repeats. 决堰倾涛 responded to all 25 eligible repeats.
- 巧策引锋 can follow a repeat (21/36). 拔刀相向 only gains on attempts (0/88 extra launches).
- Formation, camp, troop bonuses and bonds precede skills in 先攻 order. 兵动若神 sees its own and slower gains (18/18).
- Bonds apply to members. Troop pairs affect the side (枪 +2.1% dealt, −1.4% taken).
- Within-side 先攻 held for 28,225 pairs. Compare leaders with fresh draws spanning 70 each (20,029 trials, fit 69.92). Order Brier 0.787 → 0.706.
- 天下骁锐 strikes from round 2. New 鸩毒 layers renew duration. Count successful triggers toward per-round limits. 苦肉计 uses the highest-智力 ally for 60% 兵刃 on the caster and 220% 谋略 on enemies (254/265 within ±5%).
- 调和阴阳 rolls 35% for self and one ally, three each per round. All 1,544/4,494 triggers weakened the actual attacker or refreshed the cap and healed before the hit (88 evaded).
- Off-owner effects ended on source death in 6,401/6,555 cases. 凤仪淑慎 reduction ends with R3 (60) or earlier source death (3).
- 调和阴阳 heals 25% + 10 points per woman including caster and dead allies (1,030/1,150).
- 建计举人 doubles before 断粮 and wound cap (442/749 plus one grant). Estimate 30% + 0.63 × 奇谋 (45 groups, sparse high).
- 横征暴敛 heals per applied or renewed enemy debuff, up to 10 per round (5,207 heals, 164/1,224 rounds at cap).
- 横征暴敛 refreshes all −10% layers together (cap 4).
- Refresh through the latest application. Action expiry matched 刚烈 553/554, 黄天惑心 267/267 and 直谏固政 38/38.
- Innate skills distinguish variants such as 孙坚 and 孙坚2.
- Front cells 2, 5, 8. Formation previews give 60/20/20 for one front, 40/40/20 for two, 33/34/33 in 一字阵.
- 王佐之才 gave 30.5% 奇谋 (9/9 at 300–340 智力). +10 智力 (117), four layers (213 capped), expires at own second start (10).
- Count every hit for stat gains. 胜敌益强 on a 焰燎江天 owner held 6.4 智力 layers at hit time vs 6.6 simulated.
- 焰燎江天 shields the top-智力 ally (34/34) at 50% (362/727). Reduction 0.02822 + 0.028285√(148.13 + 周瑜 智力), within 1 bp at rank 0.
- 南疆烈刃 heals on its own roll after a stat cut, even on 闭月 (143/474). No crit damage for 闭月 or 纵马横枪 (489 hits).
- 未雨绸缪 grants one 抵御 (cap two, 515/611). 明其虚实 mirrors both stolen stats (476 pairs). With 围师必阙 and 荐计阻敌 all 1,006 expiring layers followed holder actions.
- 经天纬地 applied control on 267/344 hits. 清风驱疾 and 直谏固政 heal two allies and dispel one or two effects. 青囊急救 also dispels stat cuts (176).
- 云行雨施 retried 509/856 eligible failures. All logged the first failure, 223 failed again. Current 智力 and layers predict reduction within 0.001 percentage point on average over 3,583 hits.
- 携民渡江 adds 8.54 + 0.0727 × 智力 to 统率. End round heals 100% for all, then dispel one effect and heal 90% for the weakest before the first heal (115/181).
- 诡道玄机 rolls once (232/270), hits ally (147/214 front) and foe. 混乱 lasts two starts (59/208 refreshes). Friendly hits ×0.4.
- 慎思笃行 stacks on teammate innate hits (438/443, cap 5). End round attack 20% + 20 points per layer with +10% crit per layer (81/81).
- 虎踞江东 grants the team 7% × (0.8611 + 0.001038 × top stat) launch and 5% × (0.8535 + 0.001105 × top stat) 兵刃 protection per learned 主动 (380/507 launches).
- Dec 9 rewrites exclude older data from fit and calibration. 潜师袭远 gains one layer per two hits of the holder’s own innate skill each round (159/161). Proxy attacks like 合聚群雄 do not count. The four-layer bonus ends on the ally’s next round action, one round later if already acted (29/37).
- 百里疑城 gives 抵御 in R1–4 before damage (363/1,177), plus 40 统率 in R4 (21/21). 睹事知机 adds a layer on launch and spends one per surviving non-normal hit (287/287). 任人择势 grants allies +80% 会心 and 奇谋, losing 10 points per crit (193/193).
- 旋略勇进 uses K = 1 + 0.8 × ally 连击率. Each layer gives −5% × K taken for two actions and +20% × K dealt past four for one (86/86).
- 穷追不舍 rolls 60% per enemy with a control or burn-type effect at action start (48/81 vs 0/38 without), for 120% 兵刃.
- 斩将夺旗 adds 80% against 断粮 before renewal (117, no follow-up on kills). 白衣渡江 and 计袭粮仓 also strike before renewal (25/50 and 3/15).
- 奇门遁甲 uses abnormal states alone. Damage 250% + 25 points per kind (cap 5), 震慑 25% + 8 points per kind (55/121).
- Each stat x heals ceil((90 + 0.0025704 × (max(20, x) + 10)² + 1.8 × troops^0.3) × rate × rank factor × (1 + p31)). Weight rounded parts, apply doubling and 断粮, ceil and cap at wounded. 披坚执锐 uses recipient stats and troops. 御敌临前 pairs 智力 with 先攻.
- Dual-stat heals were exact on 12,344/12,344 uncapped samples with known stats. 淑懿之德 uses 300% (430/430, text 166.6%).
- 鹰视狼顾 drew a missing layout 1,891/1,891 times, twice on 1,145/1,657 casts. Zero-layer 抵御 counts as present. With eight layouts, replenish 抵御 (911/911).
- Other layouts give 清醒 (287/287), 看破 +20%, 谋伤 +8%, 攻心 +10%, 统率 +20, 智力 +20 or 奇谋 +15%.
- Seven controls and five abnormalities expire at the holder’s action start. Count N starts for duration N during the holder’s action, N+1 otherwise (4,141 expirations).
- Refresh changes source and duration unless more than N+1 actions remain (710/710). Action timing matched 4,809/4,809 断粮 blocks vs 3,545 using round ends.
- 恩威并行 reduces damage on innate heals R1–3 (323/323). It and 惩前毖后 add H/(9000+H) to 50% and 90% for team healing dealt H (224/224 and 1,021/1,038 within ±5%).
- 威震华夏 gives +8% active rate (152/152) and +3 points per fearful enemy up to three for two rounds. Controlled targets lose ceil(203 + 0.3204 W + 0.001625 W²) at 武力 W (168/168). 万人之敌 stunned 153/534 fearful targets and added 畏惧 to 815/815 survivors.
- 兵动若神 gains orders on the first hit per round and new 60-point peaks in net 统率 gain (1,017/1,017, 62 on debuff expiry).
- All 178 strikes followed the tenth self grant, 105 before the last teammate’s. 260% plus 统率 difference gave 307/415 within ±5%.
- 混乱 redirects 主动 and 追击. Allies took 136/344 hits, none self. 44/141 casts repeated a target. Of 86 heals, 50 hit foes, 6 self. No redirection under 清醒 (128).
- 文武双全 deals 220% 谋略 then 220% 兵刃 (7/7 奇谋 first, 39/39 会心 second).
- 柱石之臣 adds 8% once to the executor’s whole hit against active abnormal states (27/27 pairs). 清醒 masks controls only.
- DamageChange precedes crit, 抵御, 虚弱 and 伏兵 (568). Absorb min(pool, floor(hit/2)) before troop cap. Retaliate on survival (1,947) but never death (17).
- 施策 reduces the credited hero’s innate hit by opening 统率 (14.99–16.03% in 112 casts). Ends on source death (13/13).
- 倒戈 and 攻心 use damage after shares, before 伏兵 and troop limits. Round up before and after 断粮 (120/120).
- Draw without replacement. One mark gets 85%. Otherwise use max(12.5, position weight × min(1, troop fraction / 0.88)). Log loss 0.97549 → 0.95973 on 23,126 normals.
- 运智铺谋 rolls 50% per magic hit until successful (223/441 clean opportunities).
- 太平余响 uses current 智力, minimum 40%, without added rank scaling (1,024 uncapped heals, 1,534/1,539 across other train battles).
- 烈火焚营 gets ×1.3 once for either 风暴 on random strikes (452) and no bonus on the opening volley (442).
- Full 抵御 grants led to 千机重城 volleys 198/198 times vs 0/1,345 otherwise. Holders executed 475/475 hits.
- 以静制动 (round 53). Roll for an ally each round. Both alive, 139/345 switched. One left, 54/54 protected.
- 荼蘼心计 keeps the highest opening 智力 ally (611 hits). Each layer adds 3 points to both 谋略 damage and the 70% coefficient (189 grants, 513/518 within ±5%).
- 水淹七军 applies 洪水 before independent 技穷 and 缴械 rolls (137 both, 84 and 76 single).
- A caster killed mid-launch added no more hits or controls from that skill in 42/42 cases.
- 谈笑诛心 rolls 60% per debuff, cap two per round. 101/186 hits switched target. Check missing triggers.
- 神速奔袭 gains 武力 equal to 40% of 先攻 (155). Gain damage and crit and strike only slower targets (687/687 vs 0/4).
- 悲愤诗 heals all at 120%, then the front at 50% (188/188 vs 0/207 back). All 395 received a 抵御 roll.
- Draw all-target effects without replacement using position and troops. Only 18.6% of 6,403 three-target hits and 18.8% of 1,182 heals followed slot order.
- Three of one troop type give 盾 −5% taken, 弓 +5% dealt, 枪 +3%/−2%, 骑 +2%/−3% (645/645, pairs 4,715/4,715).
- 临机制胜 rolls after ailments (475/709), cap four per round. Every fourth heals survivors (105/106).
- 决水破敌 checks 洪水 even on evasion (197 new, 151 follow-up attempts, 3 deaths).
- New p13 effects scale with unused share of the same sign. 国色 adds 20 points. Retain each applied amount (9,191/9,191 within 2 bp).
- Ten p13 effects expire on holder actions (1,950/1,950). 驱兽御象 ends by round.
- 畏惧 changes duration by removing and reapplying the layer (579/579, 148 changed magnitude). Same duration only refreshes (4,685).
- 驱兽御象 takes 8% damage reduction per target before attacking (930 pairs, including 23 evades). Up to four layers expire at round end.
- 勇冠贲育 first removes ceil(193.5 + 0.331 Z + 0.002917 Z²) at 智力 Z in either row (65/65 at rank 0). Then 440% vs front, 360% vs rear.
- 兵贵神速 gives +30 先攻 first (46/46), refreshed for two actions. One hit combines 180% 武力 and 80% 先攻 (70/81 within 5% given the state).
- 勇冠三军 adds 30% 倒戈, 6% physical damage per normal (59, max six) and a 200% strike every third (20, one delayed).
- Resolve loss before 岿然不动 (524) and 千机重城 (839). 千机 triggers (0.402662 + 0.001167 × 统率) × rank. Double below half starting troops (124/124 vs 0/426, exact half unseen).
- 决堰倾涛 fixes exposure in R3 (105/105). Weakness lasts to round end (167/1,163, about 8% + 0.91 points per layer).
- 顾盼生姿 eroded on 32/32 hits including magic in one battle, eight 2-point steps per round. Heal from fourth turn.
- 缮甲厉兵 counters after pursuit (16/19), no pursuit, cap five. 50% scales with 武力. Normals grant six 5% physical reductions for two actions.
- 潜龙在渊 raises the higher attack stat by 4 × rank through R3 (1,022, cap 8). Hits 340/380/420% in R4/6/8.
- 疾行侧击 rolls twice (939/472 casts). 十二奇策 picks 2–3 (28/21), favors missing states (125). 辕门射戟 follows the normal target (53, 4 guarded, 1 dead).
- 金城汤池 starts at 80%, losing 8 points per round (292/354 in R1, 20/65 in R8).
- 权倾朝野 adds 24.65% 统率 per 60% hit (857). 兵贵神速 adds 80% 先攻 (76/87).
- 千机重城 volleys use recipient 智力 (coefficient P10–90 0.493–0.544, 276 hits, listed 40%).
- 洞若观火 heals and clears a front ally (13/13). 淑懿之德 heals for two actions (552/552). 来好息师 heals surviving front allies at round end (28/15 rounds).
- Evasion gains apply to the unfilled chance (72/72 within one basis point vs 12 without stacking).
- From S3 the three ruler bonds need a matching camp (103). Add 5% base stats with three, 2.5% with two or depleted (1,208/1,208).
- 长坂怀主 grants evasion (13), 秋波送情 reduces normal and pursuit damage (4 each), 骁龙飞将 grants both drains (2 each).
- Draws retain camp (183/183) and bonds (86/86). Troop bonuses use survivors.
- 固若金汤 adds 20% 统率 (80/80). From R2 taunt 2–3 enemies (131/141 full teams).
- 皇思淑仁 grants evasion to 2–3 (39/46) for two actions (24/24), 60% × (1 + 0.000535 智力) at 品级 0 (322/473).
- 乐不思蜀 protects self and one ally (240/122 casts). Back row weakness first (42/42), 30% unscaled (44/122).
- 威震华夏 deals 180% 兵刃 (369/446 within ±5% vs 0 at 160%).
- 太平授道 grants before setup (253/129 casts). 固若金汤 applies once (89). No self-grant or self-roll in 257 caster-rounds.
- Removing a stat cut counts for 太平授道 (170/170). Rolls after 662/662 eligible rounds with gains (397 successes).
- 倒戈 and 攻心 credit the granting skill. Exact in 523/523 single-source reports and 14/31 with proportional splits.
- Of 850 starts, 77 launched immediately. 破阵驰围 skips R1 (16/16). 冲锐巧变 spends a skip on successful preparation (46/46). 黄天 50% + 道法自然 20% gives 70% per game confirmation (11/12).
- Effective 技穷 or 震慑 immediately canceled 28 and 8 preparations. Seven masked controls left preparation intact.
- 拔刀相向 responds to preparation (57/57), release (48/48) and 云身 retries (43/43).
- Apply a paired control before the next hit. 料事如神 and 断戈夺锋 had 349 and 94 new controls after the matching hit, 162 and 45 before the next target.
- 懿德芳姿 lowers the executor’s highest stat by 5 up to five times per stat (685 triggers, 113 proxies). 苦肉计 cuts active damage taken by 12% once after friendly damage (2).
- 枭鸾同谋 grants a missing layout (117) or replenishes 抵御 (119), once per member per round.
- Count distinct live stat penalties and marks for 纵马横枪, 出其不意 and 黄天当立 (462, 188 and 103 hits). Count each grant source once.
- At 50% active chance, next success was 616/988 after failure and 375/932 after success. Estimated correction strength 0.22 (five folds 0.210–0.235). Keep the previous ordinary roll per skill through retries.
- Track successive rolls separately for 建计举人, 忘私相助, 雄护, 协防 and 迟滞. Split 保境 by recipient (self protection after failure/success 60.42%/40.69%).
- At each round boundary use current initiative (17,181 opening and 4,810 closing pairs). Within a hero, passive first then slot (2,401/2,401 setup pairs).
- Innate and crit reactions precede drain (603 and 966). 连环 follows drain (223), then ordinary reactions in setup order (8,457/8,457), then 草船 (934).
- 南疆烽沏 reduces damage at R1 start, 6% per surviving 夷族 if the bond was active (765).
- Action-start effects follow current initiative (1,149 pairs), stopping on actor death (112).
- 草船借箭 and 刚烈 triggered at depth four or more 212 and 35 times. Longest observed chain nine.
- A fallen provider cannot start a new hit, recovery or grant. 71 providers died during their own effects, 54 with both teams still alive. Responses by surviving heroes can continue.
- Evasion, 会心 and 奇谋 use current stats. On 3,580 affected rolls this predicts 975 successes vs 941 observed. Scaling by skill trigger rate predicted 1,096.
- The last casualty ends combat. In all 874 decisive segments there were no further heals, troop losses, launch attempts or double attacks after the knockout.
- Transfers allow evasion (41) and responses (988) but no further transfer, 胜敌 or 伏矢. 风袭 requires the victim to survive (0/32 kills).

## Open hypotheses

- The game meaning of FLAT and the exact troop cap near 9,025 remain open.
- Recheck the 刚烈 attack terms in whole battles.
- Check 九伐中原 higher grades at nine counters.
- Verify 星罗棋布 in other formations at high grades.
- 释权御下 and 定军扬威 still need more distinct openings.
- Simultaneous 伏兵 sources remain unobserved. Assume a shared cap of 1,500 and consume in grant order.
- Check residual damage on high-red 祝融夫人 with other sources of reduction.
- 迟滞 labels for p184 and p190 remain uncertain. All 周瑜 samples were 品级 0.
- 草船借箭 at low troops or high rank needs more observations.
- Recheck 折节学问 mixed attacks, especially with 援护. The early sample contained only three hits.
- 文韬 above 品级 1 and its interaction with overlapping protection lack samples.
- 诛凶殄逆 逃兵 fitted only at zero red, enemy starting at 10,000 without transfers and 武力 121–351.
- 谋而后动 repeated in 470/838 rolls. Neither 智力 nor the preceding result improved prediction across groups.
- Target rates decline with losses. No distinct step was resolved at half troops (2,503 nearby picks). 一字阵 has just 148 free picks.

## Missing from the logs, and captures that would settle it

- Unlogged random factors include ±1.1% per hit and 伏兵四起 at 100–140%.
- Without a stat event (73/883 heroes), 红度 gives total points only.
- In a standalone continuation, original camp size and bonds can be ambiguous.
- "受X影响" laws need two or more distinct stat values per skill.
- Need higher-red text for 九伐中原, 草船借箭, 南疆烈刃 and 鹰视狼顾.
- Order and target choice: no event shows the roll.
