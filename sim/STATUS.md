# Battle simulator — status ledger

A command-line prototype: nothing in `web/` uses it yet. It is fitted to captured battle reports and measured
against them; the plan is to refine it as more reports are collected.

Corpus: 155 battle reports. 128 are the owner's own battles (101 train / 27 held-out, sha1(battleID) % 5 == 0).
27 are other players' battles from the 2026-11-28 跨州淘汰赛 1/8 finals: measured once as an untouched hold-out,
then merged (15 train / 12 held-out "others", sha1 % 2 == 0). A sample folder not listed in `MERGED_SAMPLES`
(`load.mjs`) is fresh: all of it is held out and reported as "new". Every constant is fitted on train only.
Last update: 2026-11-30 (round 10).

## Commands (run in `sim/`, Node 24, no dependencies)

The captured reports live outside the repository: `$SGMDTX_RESEARCH`, else a directory named `sgmdtx-research`
next to the checkout or next to one of its parent directories. Lineups typed by name and the smoke test's first
three checks need no reports (only `fitted.json` and `web/public/game-data/database.json`).

    OPENSSL_CONF=/dev/null node cli.mjs --summary [--seeds 200]            # match rates of the corpus against the criteria
    OPENSSL_CONF=/dev/null node cli.mjs --battle <id> [--seeds 200] [--log] # a report: simulated distribution next to the real totals
    OPENSSL_CONF=/dev/null node cli.mjs --battle <id> --replay [--top 20]   # event-by-event replay, largest deviations
    OPENSSL_CONF=/dev/null node cli.mjs --a "名字:战法,战法; ..." --af 阵型 --b "..." --bf 阵型 [--seeds 200] [--log]
    OPENSSL_CONF=/dev/null node versus.mjs --team "名称|阵型|名字:战法,战法; ..." [--team ...] [--seeds 100] [--since 日期] [--json 文件] # configurations against every team in the reports
    OPENSSL_CONF=/dev/null node compare.mjs [--seeds N] [--top N] [--residuals train|heldOut|others|new] [--no-forward] [--json]
    OPENSSL_CONF=/dev/null node fit.mjs [--heals]     # replay tables (damage / heal / property laws, 红度 tables) -> fitted.json
    OPENSSL_CONF=/dev/null node calibrate.mjs         # engine scales per skill + outcome shrink -> fitted.json
    OPENSSL_CONF=/dev/null node --test                # smoke test (smoke.test.mjs); not part of CI
    OPENSSL_CONF=/dev/null node tune.mjs [--variants] # global damage constants (prints; paste into formulas.mjs)
    OPENSSL_CONF=/dev/null node load.mjs --dump <id>  # readable event log of a report

Hero spec of `cli.mjs` and `versus.mjs`: `名字[@盾|弓|枪|骑][+武力|智力|统率|先攻][*红度]:战法1,战法2` (innate skill is automatic; "孙坚2" /
"皇甫嵩2" / "诸葛亮2" / "周瑜2" are the second versions).

Loop: change a rule -> `fit.mjs` -> `calibrate.mjs` -> `cli.mjs --summary` -> keep only if train AND the held-out
columns improve.

Files. `engine/` is the simulator itself and imports no Node module, so a page can bundle it later: `formulas.mjs`
formulas and constants, `formations.mjs`, `skills.mjs` per-skill laws (replay) and definitions (engine), `engine.mjs`
forward simulator, `lineup.mjs` lineups by name, many-seed summaries and a readable sample battle. The tools around
it: `load.mjs` reports -> battle objects, `replay.mjs` state tracker + predictions + chained replay, `fit.mjs`,
`calibrate.mjs`, `forward.mjs`, `compare.mjs`, `cli.mjs`, `lineup.mjs` (lineup of a report), `model.mjs`,
`fitted.json` (fitted tables, engine scales, skill ids), `smoke.test.mjs`.

## What "reproduces a report" means (targets, measured on held-out reports)

Replay: the dice come from the report (who launched, who was hit, crits), the amounts from the model.
1. Damage events within ±5% of the report: >= 95% (an event the model cannot predict counts as a miss).
2. Heal events within ±5%: >= 95%.
3. Chained replay (troops evolve by the predicted amounts to the end of the battle): troops at the end within 500
   of the report (5% of full strength) for >= 95% of heroes.

Forward: only the opening is given (heroes, skills, formation, troop types, base stats, 红度), 200 seeds per report.
4. Real per-side total damage inside the simulated 5%-95% band: >= 85% of sides (a perfect simulator gives 90%).
5. Real number of rounds inside the simulated 5%-95% band: >= 90% of battles.
6. Win / draw / loss: 3-class log-loss at least 0.15 below always predicting the base rates, and calibration
   error (ECE, five bins) <= 0.08.

## Scoreboard

Same splits as round 3 (the 27 new battles fully held out, nothing fitted on them):

| check | start, constants untouched | before the merge |
|---|---|---|
| | train / held-out / new | train / held-out / new |
| 1. damage events ±5% | 75.3 / 70.4 / 63.1% | 79.4 / 75.7 / 64.5% |
| 2. heal events ±5% | 84.0 / 75.7 / 71.3% | 83.2 / 76.6 / 73.8% |
| 3. end troops within 500 | 84.9 / 74.8 / 69.7% | 86.3 / 82.4 / 77.4% |
| 4. side damage in band | 67.0 / 61.1 / 59.3% | 75.1 / 70.4 / 75.9% |
| 5. rounds in band | 91.1 / 92.6 / 81.5% | 95.0 / 88.9 / 81.5% |
| 6. log-loss (base rates) | 0.742 (1.044) / 0.783 (1.041) / 0.958 (0.965) | 0.682 / 0.644 / 0.728 |
| 6. ECE | 0.099 / 0.085 / 0.162 | 0.091 / 0.068 / 0.129 |
| outcome right; winner right in decisive battles (new) | 63.0%; 70.8% | 77.8%; 83.3% |

After the merge (`cli.mjs --summary`, 200 seeds; * = target met):

| check | target | train (116) | held-out (27) | others (12) |
|---|---|---|---|---|
| 1. damage events ±5% | >= 95% | 80.4% | 80.1% | 77.0% |
| 2. heal events ±5% | >= 95% | 82.1% | 77.0% | 70.4% |
| 3. end troops within 500 | >= 95% | 89.1% | 81.8% | 88.7% |
| 4. side damage in band | >= 85% | 74.4% | 70.4% | 66.7% |
| 5. rounds in band | >= 90% | 94.0% * | 88.9% | 83.3% |
| 6. log-loss gain over base rates | >= 0.15 | 0.337 * | 0.414 * | 0.326 * |
| 6. ECE | <= 0.08 | 0.084 | 0.096 | 0.072 * |
| winner right in decisive battles | | 83.2% | 90.9% | 81.8% |

Held-out reports pooled (39): outcome right 79.5%, winner right in decisive battles 87.9% (n=33), side damage in
band 69.2%, median side-damage error 12.5%, rounds in band 87.2%. Seed noise of the forward figures on 27 battles is
about ±0.03 log-loss and ±4 points of coverage.

Round 6 (合聚群雄, one replay rule) moved rows 1 and 3 only: damage events 76.8 / 75.8 / 76.5% -> 77.6 / 75.8 / 76.4%,
end troops on train 83.8 -> 83.9%. The forward rows do not read the replay coefficients and are unchanged. The
held-out columns cannot confirm the rule: the 27 held-out reports carry no 合聚群雄 hit, "others" carries 12 in one
battle (8 -> 6 within ±5%).

Round 7 (迟滞, one rule: the dealt formula of the replay and the engine, and the layers in the engine's 焰燎江天)
moved row 1 from 77.6 / 75.8 / 76.4% to 79.2 / 79.3 / 76.7% and row 3 from 83.9 / 81.8 / 88.7% to 85.1 / 80.5 / 88.7%.
It was applied after round 8: on top of round 8, row 1 went from 78.0 / 76.2 / 76.4% to 79.6 / 79.8 / 76.7% and row 3
from 86.4 / 82.4 / 88.7% to 87.6 / 81.1 / 88.7%; the figures below were measured on top of round 6.
- Eight of the 27 held-out reports carry 焰燎江天 (none of "others"). In them damage events within ±5% went from 989
  to 1,154 of 1,541 and end troops stayed at 32 of 48 heroes within 500.
- The two heroes row 3 loses on held-out are in the 19 reports without 焰燎江天, where only the refit acts: 草船借箭
  left the text value (open hypotheses). With its round-6 coefficients the held-out columns read 80.5% (row 1) and
  81.8% (row 3); the per-skill held-out rows gain 197 events on 13 sources (七进七出 +70, 太平余响 +28, 南疆烈刃 +23)
  and lose 49 on 草船借箭 and 3 on two others.
- Forward rows: with the formula alone they were identical to round 6 (no state wrote the property). With the layers
  in the engine the 18 train battles that carry 焰燎江天 go from 0.548 to 0.402 log-loss, the side with it from -9.6%
  to -6.4% median signed damage error and the side facing it from +9.3% to +6.5%; sides in band 24 of 35 both times.
  The 98 train battles without it keep 0.770 -> 0.769. The held-out changes are inside the seed noise.

Round 8 (庇佑 shared damage of 凤仪淑慎: one replay rule and the same rule in the engine definition). The skill is
carried in 6 train reports and 1 held-out report, in none of "others".
- Replay rows: damage events 77.6 / 75.8 / 76.4% -> 78.0 / 76.2 / 76.4%, end troops 83.9 / 81.8 / 88.7% -> 86.4 / 82.4 /
  88.7%. The held-out report confirms the rule: its shared losses went from 0 of 12 within ±5% (median error 280%)
  to 18 of 18 (12 shares and 6 remainders, median error 0.6%, p90 1.7%).
- Forward rows with the summary's seeds, before -> after: side damage 74.4 / 66.7 / 66.7% -> 75.3 / 64.8 / 66.7%, rounds
  91.4 / 88.9 / 83.3% -> 93.1 / 88.9 / 83.3%, log-loss gain 0.304 / 0.419 / 0.308 -> 0.308 / 0.394 / 0.324, ECE 0.090 /
  0.075 / 0.069 -> 0.091 / 0.056 / 0.073.
- The same rows as means over eight other seed sets (200 seeds each): side damage 73.6 / 69.2 / 67.2% -> 73.8 / 69.2 /
  67.2%, rounds 90.8 / 91.7 / 83.3% -> 91.7 / 91.7 / 83.3%, log-loss gain 0.301 / 0.418 / 0.294 -> 0.313 / 0.420 / 0.305,
  ECE 0.090 / 0.062 / 0.076 -> 0.092 / 0.071 / 0.068. Seed set by seed set the log-loss gain rises in 7 of 8 on
  train, 3 of 8 on held-out, 7 of 8 on "others" and 7 of 8 over the 155 reports together (+0.010). From one seed
  set to the next the held-out log-loss gain varies by 0.013-0.015 (standard deviation) and the held-out ECE by
  0.008-0.013, so the held-out moves at the summary's seeds (one side, -0.025 log-loss, -0.019 ECE) are inside
  that spread.
- With the engine scales left as they were the held-out forward rows do not move (summary's seeds 66.7% / 88.9% /
  0.418 / 0.074; eight seed sets 0.418 -> 0.417): the held-out report that carries the skill is predicted almost
  as before, and what moves the other reports is `calibrate.mjs` re-fitting the scales (15 of 56 damage scales by
  more than 2%, see "New in round 8"). With the replay rule alone (engine definition and `hit` untouched) the
  scales and the four forward rows are exactly those of round 6.

Round 9 (a floor of 5% on the dealt multiplier: one formula, read by the replay and by the engine). A sum
`1 + p10 + p11|p12` below 0.05 occurs in 3 train reports (101 hits) and in no report of the two held-out sets.
- Replay rows: damage events 79.6 / 79.8 / 76.7% -> 80.2 / 79.8 / 76.7% (train 11,818 -> 11,900 of 14,847), end troops
  87.6 / 81.1 / 88.7% -> 87.7 / 81.1 / 88.7% (one more train hero). The held-out columns are unchanged to the event
  (3,245 of 4,068 and 1,029 of 1,341) and cannot confirm the rule: none of their hits is under the floor (counted
  per split, events not inspected).
- Forward rows with the summary's seeds, before -> after: side damage 74.0 / 68.5 / 66.7% -> 73.6 / 68.5 / 66.7% (one
  train side of 227), rounds unchanged, log-loss gain 0.330 / 0.398 / 0.321 -> 0.329 / 0.391 / 0.325, ECE 0.086 /
  0.076 / 0.072 -> 0.086 / 0.071 / 0.072.
- The same rows as means over eight other seed sets (200 seeds each): side damage 74.8 / 70.4 / 66.7% -> 74.7 / 70.6 /
  66.7%, rounds 91.8 / 92.1 / 83.3% -> 91.8 / 92.6 / 83.3%, log-loss gain 0.334 / 0.397 / 0.302 -> 0.335 / 0.397 /
  0.308, ECE 0.086 / 0.074 / 0.072 -> 0.086 / 0.073 / 0.073. From one seed set to the next the held-out log-loss
  gain varies by 0.010 (standard deviation) and the held-out ECE by 0.010, so the held-out moves at the summary's
  seeds (-0.007 and -0.005) are inside that spread.
- With the engine scales left as they were, the forward rows of train and held-out at the summary's seeds are
  those of round 8 to the digits shown, and the held-out rows are identical in each of the eight other seed sets
  (no held-out simulation reaches the floor); "others" gains 0.004 of log-loss on average. What moves the summary is
  `calibrate.mjs` re-fitting the scales: 6 of 95 by more than 1% (see "New in round 9"). Refitting and
  recalibrating the code of round 8 gives back its `fitted.json` byte for byte, so every change comes from the rule.

Round 10 (诛凶殄逆's 逃兵: one law, read by the replay and by the engine definition). The skill is carried in 17
train reports, 6 held-out reports and 1 of "others"; its 逃兵 falls 48 / 14 / 3 times in 11 / 4 / 1 of them.
- Replay rows: damage events 80.2 / 79.8 / 76.7% -> 80.4 / 80.1 / 77.0% (11,900 -> 11,941 of 14,847, 3,245 -> 3,258 of
  4,068, 1,029 -> 1,032 of 1,341), end troops 87.7 / 81.1 / 88.7% -> 89.1 / 81.8 / 88.7% (9 more train heroes, 1 more
  held-out hero). Both held-out sets confirm the law: every 逃兵 in them is predicted to the soldier, 14 of 14 (6
  below the cap, 7 at 1000, 1 kill shot) and 3 of 3 (all at 1000), counted per split, events not inspected. The
  skill's rows: 174 -> 215 of 236 within ±5% (train), 51 -> 64 of 75 (held-out), 12 -> 15 of 15 ("others").
- Forward rows with the summary's seeds, before -> after: side damage 73.6 / 68.5 / 66.7% -> 74.4 / 70.4 / 66.7%, rounds
  unchanged, log-loss gain 0.329 / 0.391 / 0.325 -> 0.337 / 0.414 / 0.326, ECE 0.086 / 0.071 / 0.072 -> 0.084 / 0.096 /
  0.072, winner right in decisive battles 82.1 / 90.9 / 72.7% -> 83.2 / 90.9 / 81.8%. The held-out ECE leaves its target
  at these seeds, while the held-out log-loss (0.649 -> 0.627), Brier score (0.354 -> 0.349) and accuracy (77.8 ->
  81.5%) improve.
- The same rows as means over eight other seed sets (200 seeds each; the summary's seed plus k * 1,000,003, k = 1
  to 8): side damage 74.3 / 71.3 / 67.2% -> 74.9 / 71.1 / 67.2%, rounds 91.5 / 89.8 / 83.3% -> 92.0 / 90.7 / 83.3%,
  log-loss gain 0.335 / 0.413 / 0.309 -> 0.338 / 0.424 / 0.309, ECE 0.089 / 0.072 / 0.064 -> 0.086 / 0.076 / 0.074. Set
  by set the log-loss gain rises in 6 of 8 on train, 6 of 8 on held-out (+0.011 on average, standard deviation of
  the eight differences 0.013) and 4 of 8 on "others"; the held-out ECE is above 0.08 in 3 of the 8 sets before and
  in 4 after. From one set to the next the held-out log-loss gain varies by 0.013-0.019 (standard deviation), the
  held-out ECE by 0.010-0.018 and the ECE of "others" by 0.008-0.014, so the ECE moves are inside that spread.
- With the engine scales left as they were except the skill's own (damage x1.097 -> x0.964) only the 24 reports
  that carry the skill move. Eight seed sets: log-loss gain 0.335 / 0.420 / 0.304, ECE 0.088 / 0.078 / 0.065. The
  +0.010 of ECE on "others" is therefore not the law: it comes from `calibrate.mjs` re-fitting the other scales,
  some of them across the 2% threshold under which a scale is dropped (see "New in round 10").
- The reports that carry the skill, mean log-loss of the real outcome (summary's seeds, probabilities clipped at
  0.02): train 0.905 -> 0.905 (17), held-out 0.701 -> 0.630 (6), "others" 1.094 -> 1.155 (1). Refitting and
  recalibrating the code of round 9 gives back its `fitted.json` byte for byte.

Not met: 1-4, and the ECE half of 6 on held-out at the summary's seeds (0.096; 0.076 as the mean of eight seed
sets, 0.072 before round 10). The replay figures moved 4-5 points in two rounds; the remaining error is spread
over many skills (see the residuals) and over the core formula's weak regimes, not one cause. Skill definitions:
every skill carried
in the corpus has one (141 hand-written, 42 parsed from the description, 0 missing of 2,649 slots). Of the 239
database skills 72 are parsed from the description only and 26 have none (`cli.mjs` names them when they are in a
lineup): 慎思笃行, 裸衣血战, 古之恶来, 携民渡江, 虎踞江东, 兴王定霸, 弦无虛发, 膂力过人, 麻沸散, 顾盼生姿, 龙吟四海, 忠烈勇武,
智令从计, 穷追不舍, 万夫莫当, 任人择势, 勇冠三军, 坚壁清野, 计逐穷寇, 来好息师, 谈笑诛心, 以战养战, 强袭, 临危勇烈, 曲辞谄媚, 猿臂善射.

More train reports alone no longer move the replay (tables fitted in memory on a part of the train reports, same
held-out reports, measured before round 7): with 15 / 29 / 58 / 87 / 116 train reports the 27 own held-out reports
give 72.4 / 71.6 / 74.6 / 76.0 / 75.8% of damage events within ±5% and 70.8 / 73.0 / 76.2 / 76.5 / 77.0% of heal
events. The 15 reports of other players that are in train reach 61.1% even in-sample (56.7% before they were
added), and adding them moved the 12 held-out ones from 75.9% to 76.5%: those 12 were the easier half from the
start. What is left is missing or wrong rules, not too few reports of the kind already fitted.

## New in rounds 4-5

- 红度 is in the report summary, not hidden: `evolutionNum` (hero) and `orderLevel` per skill (the innate skill's
  level equals `enlighten`). Drafted cards are 0; support picks carry the player's own.
  - Hero: allocation points = 50 + 10 per level (810 heroes with all four stats logged: 50 / 60 / 70 / 80 / 90 / 100).
  - Skill: values scale by 1 + 0.03 per level. Property amounts are exact (胜敌益强 0.917 / 0.945 / 0.972 / 1.000 of
    the 红度-3 value at levels 0-3; 运智铺谋 1.00 / 1.09 / 1.12 / 1.15 at 0 / 3 / 4 / 5). Damage follows it for carried
    skills; innate skills grow by their own steps, fitted per skill where train has >= 8 hits at the level
    (九伐中原 x1.06 / 1.13 / 1.32 at 1 / 2 / 3, 草船借箭 x1.13 at 1, 南疆烈刃 x1.09 / 1.10).
  - 谋而后动: 0.40 * (1 + 0.03 * 红度) + step * (round - 1), step 0.11 / 0.13 / 0.14 at 红度 0 / 2 / 5 (n=1129; the old
    0.135 was the 红度-2 value). 62% -> 82% within ±5%.
- 怀锋献策: each of the target's two strikes is a 兵刃 hit then a 谋略 hit (coefficient 0.5 * (1 + k * own stat
  difference), k = 0.0017 武力 / 0.0022 智力). The 施策 state: a 兵刃 hit gives 文韬 (max 3), a 谋略 hit spends one for a
  武略 layer (max 5), and each layer is +16.3% 破甲 and 看破 (properties 48 / 49, cleared after the strikes). The
  description does not say what 武略 does. Engine damage per hit 254 -> 401 (real 481).
- Category damage bonus (p70 普攻 / p63 主动 / p64 追击) multiplies the other dealt bonuses:
  (1 + p10 + p11|p12) * (1 + category). 主动 hits with a bonus: 73% -> 82% within ±5% (train n=228), 追击 82% -> 94% (n=33).
- 连环计: the two teammates of a hit hero lose 0.25 * (1 + 0.0011 * 智力) of that hit (0.328 at 286, 0.333 at 300).
- 太平授道: the strike's attack stat is the stat that was just raised on the executor. 千机重城: attack stat 统率.
- Default "受X影响" law where nothing is fitted: text value * (1 + 0.0011 * stat). It is the median slope of the
  fitted laws whose intercept equals the text value (知人善任 0.0012, 运筹帷幄 0.0011, 天下骁锐 0.0014, 挫锐折锋 0.0013).
- Replay falls back to the description for a source train never fitted (179 hits of the new sample had no
  prediction at the start; none now).
- Engine, from a per-skill profile (hits per round and damage per hit, simulated vs real): 天下骁锐 strikes from
  round 2 (text says 3); a new 鸩毒 layer renews the duration; "每回合最多触发N次" counts triggers, not attempts;
  烈火焚营's three 焚营 strikes were lost to a full-width "％"; 苦肉计's strike is made by the highest-智力 ally;
  twelve skills of the new sample got definitions (伏兵四起, 潜师袭远, 雄踞西凉, 骁勇之姿, 素衣约俭, 无当飞军, 骁勇无前,
  乱世奸雄, 固若金汤, 划湘分荆, 弓腰姬, 睹事知机).
- Engine calibration (`calibrate.mjs`, train only): per skill a trigger-rate scale (only for skills whose hits react
  to it), a damage scale and a heal scale, so that hits per round, damage per hit and healing per round match the
  reports. 17 rates, 55 damage, 24 heal scales. A scale far from 1 marks a definition that is still wrong:
  rates 巧策引锋 x2.1, 谋而后动 x1.8, 誓死无退 x1.6; damage 鹰视狼顾 x1.5, 明其虚实 x1.4, 未雨绸缪 x1.4; heal scales at the
  1.7 limit for 保境安民, 南疆烈刃, 太平余响, 岿然不动, 横征暴敛, 清风驱疾.

## Confirmed (formula, error, sample)

Damage and healing (rounds 1-2, unchanged):
- `dmg = ceil( ( R * [sqrt(min(troops, 9100)) + 0.1242 * max(0, A - D)] * coef * M * counter + coef * FLAT ) * hit )`,
  `R = 2.66 * (A + 167.4) / (D + 167.4)`, `FLAT = 9.06 + 1.415 * troops / 1000`. Normal attacks: median 1.4% / 1.2%,
  ±5% 89.1% / 92.8% (n=2844 / 811). Troop cap and the troop-independent excess term remove the residual by troop
  band (within ±0.7%); FLAT is real (median 3.5% without it) and is not scaled by M.
- Composition: dealt `1 + p10 + p11|p12` additive (loss 0.54 vs 1.07-1.11 for the alternatives, n=992) and never
  below 0.05 (round 9); taken `(1 + p13 + p14|p15) * (1 + p27|p28|p29)` (n=295); whole-hit multipliers: crit x
  fatal/1000, 抵御 x(1 - (rate - 0.75)/100), 虚弱 x0.3, 闭月 p122, 固镇襄樊 x0.655 / x0.825 on odd rounds (n=106). p13 is
  stored as a sum: a reduction r is logged as r * (1 + current p13).
- Counter x1.152 / x0.853 (cycle 盾>弓>枪>骑>盾). 谋略: A = 智力, D = (智力 * (1 - 看破) + 统率)/2, coefficient = text x 1.191.
  兵刃: D = 统率 * (1 - 破甲).
- Skill coefficients equal the text or a text law for 67 of 104 sources within 2% (48 within 1%).
- Proxy hits use the executor's stats, properties and troops (dispersion 1.2% vs 41%, 天下骁锐 n=123).
- Wounded += floor(0.85 * loss): exact on 16,955 events. Healing `rate * (1.41*智力 - 71 + 1.28*troops/1000) * (1 + p31)`;
  倒戈 / 攻心 = ceil(hit * p56|p57). "受X影响" property values are linear in the source stat (±5% 81.4% / 82.9%);
  fixed values come in 3% steps per player (skill 红度, hidden input).

New in round 3 (scale = fitted coefficient / law value, dispersion, hits on train):
- "无视统率": D = 0 in the standard formula. 闭月 ±0.8% (n=24), 纵马横枪 ±1.8% (n=23). The level is still off
  (闭月 x1.27, 纵马横枪 x0.92 with its +20% clause), so the structure is confirmed, the coefficient is not.
- "额外受X影响": coef = text * (1 + k * X), X as named in the text, one k per skill (two shared):
  兵力差 (victim - own troops), k = 5.7e-5: 南疆烈刃 1.007 ±3.1% (n=275), 雄护南疆 1.017 ±4.3% (n=62);
  先攻, k = 0.0017: 兵贵神速 (own) 0.999 ±2.4% (n=15), 威震塞外 (difference) 0.989 ±2.0% (n=26);
  统率差: 围师必阙 k = 0.0029, 1.008 ±1.2% (n=107), 兵动若神 k = 0.0020, 1.016 ±3.2% (n=40);
  own 统率: 权倾朝野 k = 0.0021, 1.009 ±6.0% (n=30); 武力+智力 difference: 怀锋献策 k = 0.0012, 1.006 ±3.6% (n=39).
- 焰燎江天: 0.52 + 0.07 per 迟滞 stack, and 40% of the victim's damage reduction ignored: 1.035 ±3.0% (n=262).
  Without the 40% clause 1.11 ±7.5%; with a multiplicative per-stack bonus 1.23 ±8.0%.
- 九伐中原: 0.4 + 0.05 per counter (text), 兵刃 and 谋略 alternating per target: 1.009 / 1.025 / 1.035 (n=113 / 160 / 41).
- Launch chance = database % + p52 (主动) or p65 (追击): 74 skills, 3,802 attempts, 2,435 launched vs 2,385 expected;
  no skill deviates beyond 2.5 sd except 旋略勇进 (database 100%, launched 49 of 71 = 69%); the engine uses 70%.
- Every normal attack is followed by a pursuit roll, including 连击 and extra attacks granted by skills:
  谋而后动 carriers 285 launched + 81 failed for 364 normal attacks; its repeat chance is 49.8% (text 50%, n=285).
- Setup order: formation, camp, troop-type pair, bonds, then setup skills hero by hero in 先攻 order (SpeedReady
  list). A skill that reacts to stat gains (兵动若神 军令) therefore sees gains from slower heroes' setup skills, and its
  own 军令 gains count toward the next one (two 军令 at setup on 18 of 18 train sides with 僭号天子 + 兵动若神).
- Bonds (缘分) act in these battles: BattleRelationBuff on 111 sides of 101 train battles, 13 bond ids. The engine
  applies the database text to the members present (50 of 58 bonds parsed; the 8 triggered ones are reported as
  not modelled). Values match the events for the 10 non-triggered bonds seen (e.g. 汉末栋梁 -5% taken, 江表虎臣
  +10 统率 and -3% taken, 薪火相传 +6% 智力 / 统率, 南疆烽沏 -6% taken per 夷族 hero, applied at the start of round 1).
- Troop-type pair bonus applies to all three heroes; 枪 pair = +2.1% dealt, -1.4% taken (buff 5004), added.
- Camp bonus of a depleted team (hero lost in an earlier battle of a chain) is the full lineup's: read from the
  report for `--battle`.
- Stats after setup: 98.6% of 2,125 (train) / 556 (held-out) logged stat values within 1 point.
- Action order: inside a side strictly by 先攻 (2,896 of 2,905 same-side pairs); the engine draws one factor per
  side per round. Targets: back row gets 40% of single-target picks with one front-row enemy, 22% with two
  (n=2,600 normal attacks; single-target skills agree, n=506); a 受击率 mark takes 85%.

New in round 6:
- 合聚群雄 ("75%兵刃和谋略伤害"): each of the three strikes (武力 / 智力 / 先攻) is two hits, a 兵刃 hit then a 谋略 hit,
  each at the text 75% (谋略 x1.191 as everywhere). The type follows the order of the loss events inside the trigger,
  not the order per victim: 援护 can move one of the two hits to another hero (259 against 257 hits within ±5%).
  - First hits read as 兵刃: 0.750, dispersion 1.3% (n=128 clean hits); read as 谋略: 0.646, dispersion 15.9%.
    Second hits read as 谋略: 0.748, dispersion 1.4% (n=131); read as 兵刃: 0.826, dispersion 19.7%.
  - Crit events: 8 on a first hit, all 会心; 6 on a second hit, all 奇谋.
  - Fitted scale against the text per strike: 1.003 / 1.001 / 0.996 (兵刃), 1.004 / 0.992 / 1.000 (谋略).
  - Sample: 10 train battles, 160 triggers, 316 hits, 10 different executors. Before, each strike had one 兵刃
    coefficient chosen by dispersion: 145 of 316 hits within ±5% (45.9%); now 259 (82.0%), excess 52 -> 7.
  - The 57 misses left: 36 were hits under 迟滞 (settled in round 7: 295 of 316 hits within ±5%, 93.4%, excess 3);
    9 are 谋略 hits by a 胜敌益强 carrier below 8 智力 stacks; 1 follows a hit that 不屈 negated (open hypotheses).

New in round 7:
- 迟滞 (焰燎江天's layers, buff 3018013; database: "指挥、被动战法造成的伤害降低4%，最多叠加9层") is a category damage
  property like p63 / p64 / p70. Each layer is logged on the holder as p184 -400 and p190 -400 (315 layers in 14
  train battles, never another value), and the holder's 指挥 / 被动 skills deal
  `(1 + p10 + p11|p12) * (1 + p184|p190)`, FLAT not scaled. The property is the skill owner's, not the executor's.
  - Sample: 433 指挥 / 被动 hits with layers on the owner (429) or on the executor alone (4), 13 train battles, 23
    skills. Within ±5%: 82 (18.9%) -> 327 (75.5%), excess 85 -> 24. Without kill shots, 援护, shared and fixed-amount
    hits (328): 52 (15.9%) -> 247 (75.3%), excess 67 -> 18. 援护 hits (88): 13 -> 63. Proxy hits (83): 19 -> 67. All
    train damage events: 11,514 -> 11,757 of 14,847.
  - Real / predicted by layers on the owner (1-9): 指挥 0.994 / 1.003 / 0.995 / 0.996 / 0.997 / 0.986 / 0.953 / 1.001 /
    0.999 (n=30 / 48 / 18 / 44 / 44 / 26 / 11 / 14 / 45; before 0.958 down to 0.668); 被动 0.975 / 0.991 / 0.968 / 0.968 /
    0.978 at 1 / 2 / 4 / 5 / 6 layers (n=9 / 7 / 17 / 6 / 5; before 0.938 down to 0.752).
  - Owner, not executor: one 合聚群雄 trigger (4 hits) after the owner's 2 layers expired at its action while the
    executor still held 2. Model minus report -0.3 / -1.2 / -2.3 / +2.2% with the owner's property, -7.8 / -8.7 / -9.7 /
    -5.3% with the executor's. In every other proxy hit both hold the same number of layers.
  - Not affected: 主动 1.007 (n=114), 追击 0.997 (n=38), normal attacks 0.993 (n=152) with any number of layers, and
    fixed amounts (九伐中原's third strike 0.976 / 0.992 / 0.992 / 0.982 of its law at 2 / 6 / 8 / 9 layers; 暗渡阴平).
  - What is left of the excess (24): 誓死无退 6 (no law yet), 九伐中原 4 (type order under 援护), 草船借箭 4, 焰燎江天 4,
    潜龙在渊 3.
  - Layers: a new layer renews all of them (350 applications, 35 of them at 9 layers); of 47 removals 33 come at the
    holder's action two rounds after the last layer, 10 at the caster's death and 4 by 青囊急救.
  - Engine: the layers are timed states (2 rounds, renewed, 9 at most) that write p184 / p190, and `hit` reads the
    category property of the skill's owner. Layers per living hero facing 焰燎江天 at the end of rounds 1-4: real 1.23 /
    2.48 / 3.52 / 4.47, simulated 1.32 / 2.76 / 3.87 / 4.53 (18 train battles); 焰燎江天 hits per round of its owner:
    real 3.15, simulated 3.23. Rounds 5-8: real 6.2-7.0, simulated 3.4-5.0, not like for like (the real figure only
    counts battles that lasted).
  - Scales after recalibration: 17 rates, 53 damage, 24 heal; 焰燎江天 rate x1.48 -> x1.39, 草船借箭 x1.33 -> x1.24,
    机变无穷 x2.15 -> x1.93, 僭号天子 damage x0.95 -> inside 2% of 1. Far from 1 now: rates 巧策引锋 x1.94, 机变无穷
    x1.93, 谋而后动 x1.71, 誓死无退 x1.64; damage 誓死无退 x1.59, 明其虚实 x1.29, 未雨绸缪 x1.26, 鹰视狼顾 x1.25.

New in round 8:
- 庇佑 (凤仪淑慎, "由友军队友各自为其分摊 33% 的伤害"): a shared hit is computed once against the 庇佑 holder (her
  stats, properties and troops, the hit's crit). Each living teammate loses `ceil(0.33 * hit)` and the holder loses
  the rest, `hit - n * ceil(0.33 * hit)` (34% with two teammates). The teammates' own reductions do not enter; a
  teammate's 伏兵 absorbs half of its own part.
  - Amounts: exact against the logged total on 27 of 27 shared hits (6 train battles, every train report that
    carries the skill; 24 triggers, 3 of the hits follow inside an open trigger; 81 loss events, 24 on a crit,
    18 by a proxy executor, 7 with 伏兵). Held-out: 18 of 18 losses within ±5% in the one report that has them.
  - Replay before: the teammates' losses were predicted as direct hits on them (1 of 54 within ±5%) and the
    holder's loss as the whole hit (0 of 27; real / predicted 0.30-0.35 for 16 of the 19 without a crit and
    0.50-0.51 on the 8 crits, which the hit context did not reach). Now 59 of 81 (72.8%, median error of the
    59: 1.1%), excess 49 + 27 -> 3.
  - The 22 misses are not the split: 19 are hits on one holder in two battles where the prediction of the whole
    hit is 6-14% high, 3 are 僭号天子 parts absorbed by 伏兵 (open hypotheses).
  - Log order: FatalEffect, DoTargetSkillTargetBuff 3019012 (it adds buff 3019011 once per teammate), then for
    each teammate DoShareDamage and its loss, then the holder's loss, then BuffGone 3019011. Every hit on the
    holder before BuffGone is shared, whatever its size (横江破阵 after a shared 追击 hit: 3 hits of 2.0-2.4% of
    her troops). Triggers of the attacker (南疆烈刃's heal on a crit, 潜师袭远) can sit between the losses.
  - The three losses count as one hit for the order inside a trigger (九伐中原 and 合聚群雄 alternation).
  - Trigger, used by the engine: every holder is armed at the start of rounds 1, 2 and 3 and stays armed until
    an enemy hit above 8% of her current troops uses it; nothing arms her after round 3. Against the 266 enemy
    hits on holders this gives the 24 triggers and no other. Smallest triggering hit 8.03% of troops, largest
    armed hit without a trigger 7.93% (108 armed hits at or below 8%). 35 hits above 8% in the round of a
    trigger are unshared (once per round). 5 triggers fall in rounds 4 and 6, all by heroes whose round-3 arming
    was unused, and no hero triggers again after using it (29 unshared hits above 8% on 8 heroes in rounds 4-7).
  - Refit: the three holder remainders of 僭号天子 had passed as clean hits. Its 红度-3 step was fitted on 9 hits
    of one battle (0.976); with 6 left it is under the minimum of 8 and the default 1.09 applies. 僭号天子 as a
    whole: 62.1% -> 67.2% within ±5% (n=177, 9 of them shared losses).
  - Engine scales: a shared hit was three small hits in the reports and one large hit in the engine, which held
    down the per-hit damage scale of the skills that hit these teams. After `calibrate.mjs`: 出其不意 x1.09, 闭月
    x1.07, 兵动若神 x1.06, 鹰视狼顾 x1.06, 雄护南疆 x1.05, 红妆缭乱 x1.04 (15 of 56 damage scales move by more than 2%).
  - Forward, probability of the real outcome in the six train reports (400 seeds, before -> with the engine rule
    and the re-fitted scales): 0.60 -> 0.66, 0.52 -> 0.59, 0.92 -> 0.94, 0.77 -> 0.78, 0.85 -> 0.83, 0.99 -> 0.98.

New in round 9:
- Floor of the dealt multiplier: `max(0.05, 1 + p10 + p11|p12) * (1 + category)`. Reductions of the damage a hero
  deals add up, but the hero never deals less than 5% of the unmodified hit. FLAT stays unscaled; the taken
  multiplier, the counter, crit, 抵御 and 虚弱 apply on top as before. `DEALT_FLOOR` in `propMultiplier`
  (`engine/formulas.mjs`), the one function both the replay and the engine call.
  - Sample: 101 train hits in 3 reports (one chain between the same two lineups: two draws, then a decision),
    rounds 1-3, with 屯田令 -35% and 刚烈 -30% on p10 and 挫锐折锋 -34.5% on p11 / p12. The sum is 0.019 (70 hits, a
    +1.4% camp bonus included) or 0.005 (31 hits). 97 兵刃 hits of one hero and 4 谋略 hits of another, 3 victims,
    attacker troops 9,892 down to 976, losses of 4 to 223 (median 29): 七进七出 47, 掠阵破军 24, 南疆烈刃 17, 普攻 9,
    妖风大作 4; 67 plain, 25 with a crit, 9 under 抵御 or 虚弱 (2 of them with a crit).
  - Before: 0 of 101 within ±5%, real / predicted 1.51 (p10-p90 1.38-1.69), excess 32.3. Now 81 of 101, real /
    predicted 1.028 (1.000-1.065), excess 1.8. All train damage events: 11,818 -> 11,900 of 14,847, excess 503 -> 473.
  - The value: least squares on loss / hit = f * S + s * FLAT (S: the scaled part at a dealt multiplier of 1, half
    a soldier taken off the loss for the rounding) gives f = 0.0514 and s = 0.991, which confirms FLAT as unscaled;
    with s = 1, f = 0.0509. Medians by report 0.0527 / 0.0510 / 0.0490, the last where the attacker has under 2,500
    troops. No trend with the taken multiplier (0.66 to 1.09) or with the share of FLAT in the hit. 0.05 is kept as
    the round value. The replay's own count is best at 0.053 (90 of 101): it compares an un-rounded prediction with
    a loss that is rounded up, which is worth 1.7% at the median size of these hits.
  - The plain sum holds above the floor: the 57 clean hits with a sum of 0.30 to 0.58 (6 reports) are all within
    ±5%, real / predicted 0.994 to 1.025 by value of the sum. No train hit has a sum between 0.05 and 0.30, or at
    or below 0.
  - The 20 misses left: 7 are hits of 4 to 11 soldiers under 抵御 or 虚弱, where one soldier is 9% or more; 13 read
    5.4% to 7.6% above the model, 9 of them crits.
  - Refit: 七进七出 1.0061 -> 1.0056 (dispersion 2.5% -> 2.2%), 南疆烈刃 1.0023 -> 1.0017 (2.7% -> 2.6%), 掠阵破军 1.0071 ->
    1.0050 (3.0% -> 2.6%); no other entry of the tables moves.
  - Engine: in the forward runs of the three reports the side under the floor deals, before -> after (real): 23,870
    -> 24,611 (24,484), 14,376 -> 15,303 (17,716), 1,561 -> 1,795 (3,581); probability of the real outcome 1.000 ->
    0.985, 0.740 -> 0.780, 0.995 -> 1.000 (200 seeds). With the scales left as they were, 2 of the 116 train
    probabilities move, both in these reports.
  - Scales after recalibration: 17 rates, 53 damage, 25 heal. Moved by more than 1%: 纵马横枪 rate x1.000 -> x1.020,
    damage 诱敌深入 x1.206 -> x1.235 and 战八方 x0.845 -> x0.854, heal 屯田令 x0.979 -> x0.954, 流风回雪 x1.179 -> x1.157 and
    南疆烈刃 x1.637 -> x1.617. Far from 1 now: rates 机变无穷 x1.95, 巧策引锋 x1.93, 谋而后动 x1.71, 誓死无退 x1.62, 雄护南疆
    x1.53; damage 誓死无退 x1.60, 鹰视狼顾 x1.34, 明其虚实 x1.32, 未雨绸缪 x1.27, 纵马横枪 x0.67, 暗渡阴平 x0.70, 风袭逍遥 x0.74.

New in round 10:
- 诛凶殄逆's 逃兵 ("若目标存在5层凶逆效果，额外使目标产生逃兵（受武力和目标已损兵力影响，最高1000）"):
  `min(1000, ceil(125.2 + 0.405 * 武力 + 0.001193 * 武力^2 + 0.11 * lost))`, with the caster's current 武力 and
  lost = the target's troops at the start of the battle minus its troops after the 150% hit; the target cannot
  lose more than it has left. `xiongniDeserters` in `engine/skills.mjs`, called by the replay rule and by the engine
  definition.
  - Log: the 逃兵 is a second loss inside the target's block with the hit's own ids (skill 403201, buff 4032013)
    and no executor (damageSourceHeroId -1). Every loss without an executor on train is 逃兵: 暗渡阴平 386, 九伐中原's
    third strike 67, 诛凶殄逆 48, 诱敌深入 44, 勇冠贲育 2. The replay gives such a loss its own source key
    (`skill|buff|逃兵`) when a law is written for it, so the fit of the hit no longer contains it (the 150% hit:
    170 clean hits, 1.007 of the text, dispersion 2.2% -> 1.5%).
  - Trigger (196 target blocks in 16 train reports): the 逃兵 follows in all 48 blocks where the target holds 5
    layers once the trigger's own layer is counted and survives the hit, 2 of them after a hit that was evaded,
    and in none of the 147 blocks with fewer layers (in 1 block at 5 layers the hit kills). It comes with every
    trigger from then on: 26 of the 48 fall on a stack that was already full.
  - Amounts: 48 of 48 to the soldier (11 reports; 31 below the cap, 14 at 1000 where the law gives 1,071 to
    1,304, 3 kill shots); 武力 121 to 351 (8 values among the 31), lost troops 379 to 5,892. Read as a 150% hit
    before: 7 of 48 within ±5% (3 kill shots, 4 by chance), real / predicted 1.71 at the median, excess 20.1 -> 0.
    诛凶殄逆 as a whole: 174 -> 215 of 236, excess 22.7 -> 2.6; all train damage events 11,900 -> 11,941 of 14,847,
    excess 473 -> 453; chained replay of the 17 reports that carry the skill: 80 -> 89 of 98 heroes within 500.
  - The fit: least squares on the 31 amounts below the cap. The share of the lost troops is 0.110 (0.1099 when
    free; rms 0.70 at 0.1095 and 0.84 at 0.1105 against 0.28 at 0.11) and it is added, not multiplied: the slope
    is 0.110 at 武力 240, 288 and 301 alike. Amount minus 0.11 * lost is 192.4 / 243.4 / 291.9 / 329.5 / 334.4 /
    341.0 / 356.1 / 415.1 at 武力 121.3 / 187.5 / 240.3 / 277.3 / 282.0 / 287.7 / 301.4 / 351.4; a quadratic leaves
    0.44 at most, the size of the rounding. Rounding up, to nearest or down all reproduce the 31 once the
    constant is moved by 0.5; `ceil` is kept, as for hits.
  - The caster's total damage in the report includes its 逃兵 (11 of 11 reports, to the soldier), as in the engine.
  - Engine, 17 train reports, 200 seeds, real / simulated before -> after: damage per 150% hit 507 / 558 -> 495,
    per 逃兵 738 / 483 -> 796, 逃兵 in all 35,434 / 15,677 -> 26,752, the skill 129,261 / 98,019 -> 100,016. The
    damage scale no longer has to carry the missing 逃兵: x1.097 -> x0.964.
  - What is left of the skill's forward gap (-29k of 129k) is the number of events: 233 real (185 hits and 48
    逃兵 in 108 rounds) against 181.5 simulated (147.9 and 33.6 in 106.9 rounds). The carrier acts 85 times
    against 76.0 and launches 63 times against 52.2 (58 of 80 attempts, 5 more through 云行雨施's second roll
    after a failed one), and 41 of the 63 launches repeat against half of them (open hypotheses).
  - Scales after recalibration: 16 rates, 52 damage, 26 heal. Besides the skill's own, the moves of 1% or more
    are 机变无穷 rate x1.950 -> x1.987, 皇思淑仁 heal x1.021 -> x1.041, 青囊急救 heal x1.067 -> x1.053, and five
    scales that cross the 2% threshold under which a scale is dropped: 七进七出 damage x1.021, 烈火张天 damage
    x1.023 and 纵马横枪 rate x1.020 go, 僭号天子 damage x1.021 and 忘私相助 heal x0.980 come. Far from 1: the list
    of round 9, each within 0.04 of its value there.

## Open hypotheses

- What FLAT and the 9100 cap are in game terms; whether the cap is exactly 9000 (fits give 8970-9120).
- The dealt floor (round 9) rests on one matchup, three train reports of one chain, and on no held-out hit. Open:
  the exact value (0.05 kept, the fit gives 0.051, the three reports 0.049 to 0.053); whether the category factor
  sits inside the floor (every hit under it has a category bonus of 0; the code leaves it outside).
- The taken side, measured in round 9 on train, nothing implemented: no hit has a sum `1 + p13 + p14|p15` under
  0.10, so a floor cannot show. Low sums read above the model: 1.22 at 0.1-0.2 (n=4), 1.14 at 0.2-0.3 (n=77, 5
  within ±5%), 1.04 at 0.3-0.4 (n=118, 67 within), 1.01 at 0.4-0.6 and 1.00 above 0.8 (clean hits, 81 below 0.3 in
  9 reports, 普攻 and skills alike). With a type reduction the gap is larger (p13 -0.54 and p14|p15 -0.22: 1.14,
  n=26; p13 -0.42 and p14|p15 -0.35: 1.17, n=4) than without (p13 -0.70 alone: 1.05, n=6).
- DamageChange is logged before crit and 抵御, measured in round 9 on train, nothing implemented. The loss is the
  changed amount times the crit factor (516 before the change, 349.56 after it, loss 525 at fatal 1500), while the
  replay compares the amount before the change with a prediction that includes crit and 抵御. 40 hits in 11
  reports: 0 within ±5% now (real / predicted 0.657 with a crit, n=34; 4.7 under 抵御, n=6), 32 with the two
  factors left out of the prediction (0.987 and 0.927), excess 21.8 -> 0.6. The chained replay multiplies its
  prediction by loss / amount before the change, so it counts the crit twice on these hits.
- Engine, 刚烈: every trigger adds another -30% for 2 rounds. In the reports it is one state that a new trigger
  renews (one train report: 28 刚烈 hits on three heroes, 19 of them on one hero with a single decrement of p10
  that is never taken back; 5 decrements in all, lowest p10 -0.636). The simulated heroes are therefore under the
  dealt floor more often than the real ones: in the forward runs of the three reports of round 9 p10 goes down to
  -3.6, and 54 / 49 / 30 hits per battle are under the floor against 45 / 25 / 31 real ones, 3 to 5 per round of
  them in rounds 4-8 of the two 8-round reports, where the reports have none (the real sum is 0.71 there).
- Innate skills' 红度 steps (enlighten): fitted per skill and level, no law. 九伐中原 at the 9-counter cap reads 1.11
  at levels 2 and 3 against 0.95 expected.
- 怀锋献策: the 兵刃 strike is 5% low for other players' lineups (0.948 median, n=31).
- 星罗棋布 formation boost = 0.577 + 0.00183 * 智力 (雁形阵 only). 僭号天子 amount follows the caster's current 统率.
- 千机重城 grants 抵御 at an ally's action with chance 0.8 (3 battles). 闭月's round-end strike is executed by the ally
  with the highest 武力 (n=34).
- Side-level order factor U(0.85, 1.15): about 20% of rounds still have probability 0 under it.
- Engine definitions marked "simplified" in `skills.mjs`: 横征暴敛, 释权御下, 子午奇谋 (no 流血), 定军扬威; 凤仪淑慎 only
  for the length of its -20% (next item).
- 庇佑's -20% (buff 3019010) is never removed in the reports, although the text gives 庇佑 the first 3 rounds: 17
  holders in 6 train battles of 4 to 7 rounds, no BuffGone, property chains consistent, and hits on holders in
  rounds 4 and later read 0.998 of the model that keeps the reduction (n=69; 1.32 if it had ended). The engine
  still ends it after round 3 (see "Tried, no gain", round 8).
- 庇佑, outside the train sample: the skill's 红度 (0 in all six reports, so whether 33% and 8% scale is unknown);
  援护 or a DamageChange on a shared hit (no case; with a DamageChange the replay does not split and compares the
  whole hit before the change); a single living teammate (the formula leaves 67% to the holder); whether the
  trigger needs the skill's owner alive (the engine requires it).
- 伏兵: the replay reads the pool after the hit's own absorption (the BuffAttrChange event precedes the loss), so a
  hit that drains the pool is predicted with too little absorption or none. Measured in round 8 on train, nothing
  implemented: with the pool before the absorption (pool + absorbed amount) the 395 enemy hits on a 伏兵 holder
  (19 battles) go from 232 to 255 within ±5% (58.7% -> 64.6%), excess 48 -> 20; the 46 hits that empty the pool
  from 7 to 17.
- Hits on 祝融夫人 read 0.87-0.95 of the model in 10 train battles (244 direct hits, every source alike, shared
  or not) and 0.97-1.03 in 27 of the other 28. In all 10 the hero is at 红度 5, in 8 of them with 南疆烈刃 at 红度
  1 or 2; but one lineup at 红度 5 with 南疆烈刃 at 0 reads 1.000 in two battles and 0.915 in a third. It looks
  like an unlogged reduction of about 9%; the cause is open ("vs 祝融夫人" is 32 of excess in the by-victim list,
  and 19 of the 22 庇佑 misses are hers).
- 迟滞, what the reports do not settle. p184 and p190 always move together, so which is 指挥 and which is 被动 is
  assumed from the order of the text. All 18 train owners of 焰燎江天 carry it at 红度 0: whether the 4% grows with
  红度 is unknown (the engine applies the usual 3% per level). No train proxy hit has an owner and an executor that
  differ in p63 / p64, so those are still read from the executor. Engine: the layers of a dead caster stay until
  they expire, and 青囊急救 does not remove them.
- 草船借箭's level differs by owner. Plain hits against the text, by side: 红度-0 owners 0.947 (n=21) and 0.954 (n=7;
  both with 智力 taken from other reports), 1.033 (n=23, all under 迟滞), 1.045 (n=5), 1.067 (n=33), 1.152 (n=9);
  红度-1 owners 1.058-1.094 (13 sides, two of them under 迟滞 at 1.065 and 1.079). In round 7 the 红度-0 median moved
  from the text to +3.3% / +3.8%: the hits under 迟滞 no longer pull it down. On train the two sources gain 31 hits
  within ±5% (51 under 迟滞, -20 without); on held-out they lose 49 of 259 (per-skill rows only, events not inspected).
- "X%兵刃和谋略伤害" in the other skills is still one type per source, chosen by dispersion. Measured in round 6 on
  train, nothing implemented: 文治武功 (48 hits, 4 battles), 威震塞外 (36, 2) and 权倾朝野 (30, 2) alternate 兵刃 then 谋略,
  烈火张天 ("谋略和兵刃", 63 hits, 5 battles) 谋略 then 兵刃. Even hits as 兵刃 0.997 ±0.8% / 0.976 ±0.7% / 0.924 ±1.7% of
  the text or the current law, odd hits as 谋略 0.997 ±1.4% / 0.991 ±1.2% / 1.025 ±3.8%; 烈火张天 1.022 ±2.5% then
  1.018 ±3.2%.
- 九伐中原 alternates per victim in the replay. Measured in round 7 on train, nothing implemented: 25 of 849 hits
  (5 battles, 23 of them in a trigger where 援护 moved a hit) change type under the order inside the trigger, as in
  合聚群雄: 1 of the 25 within ±5% now, 10 with the trigger order (557 -> 564 of 849 after a refit).
- A hit that 不屈 (不屈意志) negates leaves no loss event, so the hit after it counts as the first of its trigger: 1 of
  316 合聚群雄 hits is read as 兵刃 instead of 谋略 (one more trigger lost both hits).
- 合聚群雄 谋略 hits by an executor carrying 胜敌益强 below 8 智力 stacks read 1.053 of the model (n=17, 3 battles; 8
  within ±5%, 16 if the 16-point gain came before the hit). Against it: 1.039 at 8 stacks (n=6, one battle) and
  1.008 for 兵刃 hits below 8 武力 stacks (n=8).
- The 12 合聚群雄 hits of "others" (one battle), from the per-skill rows of `compare.mjs --residuals others` only: two
  hits per strike fit within 4% and two are predicted 13% or more below the report, which points at the six hits now
  read as 谋略. The events were not inspected (held out), so the cause is unknown.
- 诛凶殄逆's 逃兵, what the reports do not settle. Every carrier (17 train, 6 held-out, 1 "others") has the hero and
  the skill at 红度 0: whether the amount grows with 红度 is unknown and the code does not scale it (九伐中原's 逃兵 is
  the same at every 红度 of the skill, next item). Every victim started at 10,000 troops and no report has a troop
  transfer (释权御下) next to the skill, so "lost" is counted from the start of the battle and floored at 0. The 武力
  term is a fitted quadratic over 121 to 351 with no game formula behind it.
- 九伐中原's third strike is the same kind of loss and also quadratic in the stat. Measured in round 10 on train,
  nothing implemented: `200.2 + 0.2923 * S + 0.0014986 * S^2` with S = 武力 + 智力 (457 to 1,043) fits the 53 amounts
  that are neither kill shots nor met by 伏兵 with rms 0.24 (0.54 at most), at every 红度 of the skill (40 / 3 / 7 / 3
  events at 0 / 1 / 2 / 3). The linear law in the code reads 0.93 to 1.05 of the report (52 of the 53 within ±5%).
- 诛凶殄逆's repeat ("有50%概率（受武力影响）额外再释放一次") is kept at the text's 50% like every trigger chance, and
  the reports read 64%: 41 of 63 launches on train, 12 of 19 on held-out, 2 of 4 on "others" (counted per split).
  The default law gives 66% at 武力 288 (谋而后动's repeat reads 49.8% of a text 50%, n=285). Measured in round 10 in
  a copy, nothing implemented: with `0.5 * (1 + 0.0011 * 武力)` the skill's events go from 181.5 to 205.5 in the 17
  train reports (233 real), its forward gap from -29k to -16k and the mean log-loss of the 17 from 0.905 to 0.867;
  summary's seeds, train / held-out / others: log-loss gain 0.340 / 0.414 / 0.328, ECE 0.084 / 0.086 / 0.071.
- Engine, 凶逆: the definition adds the +taken of a layer with every trigger, also on a full stack. In the reports a
  trigger on a full stack carries no p13 event (0 of 26 on train, 0 of 6 on held-out, 0 of 1 on "others"). Measured
  in round 10 in a copy, nothing implemented: with the +taken stopped at 5 layers the mean log-loss of the 17 train
  reports goes from 0.905 to 0.885 (the 6 held-out ones: 0.630 to 0.624); summary's seeds: log-loss gain 0.334 /
  0.408 / 0.313, ECE 0.085 / 0.096 / 0.074. The layers are logged with falling values (474 / 452-454 / 430-436 /
  410-416 / 390-396 for layers 1 to 5 at 武力 287.7, n = 28 / 21 / 18 / 17 / 11; 458 and 482 for the first layer at
  257.7 and 301.4); the fitted table holds a constant 432 per layer, the same total at 5 layers (2,160).

## Tried, no gain

- Round 2: multiplying p10 sources by skill type or per source; multiplying p11 with p10; scaling FLAT by
  p13/p14/p27; sqrt(troops + n0), power-law troops, FLAT proportional to the sqrt term.
- Round 3: "无视统率" as D = 0 without the excess term; 刚烈 with 统率 or 武力 + 统率 as attack; multiplicative
  per-stack reading of 焰燎江天; 长驱直入 +30% clause.
- Round 5, normal attacks (train n=2736, 10.7% outside ±5%): taken modifiers multiplied or fully added, PEN_K 0.8 /
  1.2, EXC 0.10 / 0.15, troop cap 8500 are all worse overall and in every weak regime. The misses concentrate where
  the victim has a 兵刃 reduction (28%), the attacker has 破甲 (22%), attack exceeds defence (18%), troops < 1500
  (16-28%); no constant fixes them.
- Round 5: an absolute tolerance for small hits would not change criterion 1 (accuracy is 77-84% in every size band).
- 怀锋献策 as one damage type, or with attack / defence built from 武力 + 智力 (14 combinations): 11-20% mean error.
- Round 7, 迟滞 (433 train hits, tables refitted for each reading; kept: 327 within ±5%, excess 24): added to p10:
  213, excess 37, 0.846 of the report at 9 layers; a whole-hit factor that also scales FLAT: 329, excess 25, but
  real / predicted rises with the layers (1.015 at 7 or more, n=70, against 0.997 for the kept reading); the
  executor's property instead of the owner's: 323, the four hits that tell them apart 0 of 4.
- Round 8: 庇佑's -20% kept for the whole battle in the engine, as the reports show it (open hypotheses), on its
  own or together with the shared damage. Forward means over eight seed sets, log-loss gain train / held-out:
  0.301 / 0.418 before, 0.302 / 0.418 with the permanent reduction alone, 0.313 / 0.420 with the shared damage
  alone, 0.313 / 0.418 with both; held-out ECE 0.062 / 0.068 / 0.071 / 0.080. With the permanent reduction one
  7-round train report falls from 0.99 to 0.5 for its real outcome (a draw in half of the runs: the side without
  庇佑 deals the real damage but over 8 rounds instead of 7) and another from 0.85 to 0.74. Only the shared
  damage was kept.
- Round 9, other readings of the 101 train hits under the dealt floor, each at its best constant (kept: a floor
  of 0.05 on `1 + p10 + p11|p12`, 81 within ±5%, excess 1.8): a floor on dealt x taken, 0.0435: 45, excess 4.5; a
  floor on the whole hit with FLAT inside, or FLAT scaled by the floored factor, 0.105: 26, excess 11; p10 held
  at -0.6 and no floor on the sum: 84 on these hits, but the 12 hits with p10 = -0.636 and no type reduction read
  1.010 as the plain sum (12 of 12) and 0.941 with p10 held (5 of 12); `(1 + p10) * (1 + p11|p12)`: 0, real /
  predicted 0.38.
- Round 10, other readings of the 31 逃兵 of 诛凶殄逆 below the cap (kept: a quadratic in 武力 plus 0.11 of the lost
  troops, rms 0.27, all 31 to the soldier): linear in 武力: rms 3.7, up to 13 soldiers off; 武力^2 without the linear
  term: rms 2.8, up to 9; a constant plus 武力^1.5: rms 0.51, up to 1.8; a constant plus an exponential at its best
  exponent: rms 0.40, up to 1.1; a cubic term added: rms 0.26, nothing gained. The engine's reading before (10% of
  the lost troops, 1000 at most): 3 of the 48 within ±5%, the kill shots.

## Ranked residuals

Replay (train, excess error above ±2%, events):
1. By state: plain 243 (10,702 events, 83.3% within ±5%), proxy hits 76 (69.3%), DamageChange 51 (22 of it with a
   crit or 抵御, open hypotheses), crit 44 (72.5%), 援护 37 (53.3%), 伏兵 30 (64.8%), 抵御 19. Shared damage (庇佑)
   went from 49, and 27 more counted as plain or proxy, to 3 in round 8 (81 events, 72.8%). The total over all
   train damage events: 637 after round 6, 503 after round 8, 473 after round 9, 453 now.
   Proxy hits by skill: 苦肉计 12, 誓死无退 11, 星罗棋布 9, 指点乾坤 5 + 3, 怀锋献策 6, 僭号天子 5, 雄护南疆 5, 太平授道 4.
2. By skill: 普攻 46 (88.6%), 谋而后动 31, 九伐中原 25 (60.6%, other players' enlighten levels, type order under
   援护), 七进七出 24 (78.8%), 誓死无退 19 (7.7%), 烈火张天 19, 火烧连营 18 (28.3%), 南疆烈刃 14, 焰燎江天 14,
   苦肉计 12, 草船借箭 11 + 6, 星罗棋布 9, 掠阵破军 9.
   Rounds 6-8: 合聚群雄 20 + 18 + 14 -> 2 + 1 + 0, 九伐中原 35 -> 25, 僭号天子 21 -> 5, 焰燎江天 19 -> 14, 草船借箭
   18 + 12 -> 11 + 6; 指挥 / 被动 hits under 迟滞 67 -> 18 in round 7 (328 events, 75.3%).
   Round 9 (dealt floor): 七进七出 38 -> 24, 南疆烈刃 20 -> 14, 掠阵破军 15 -> 9, 普攻 49 -> 46; by state plain 284 ->
   263, crit 52 -> 44.
   Round 10 (诛凶殄逆's 逃兵): 诛凶殄逆 23 -> 3 (73.7% -> 91.1%); by state plain 263 -> 243.
   By victim: 周泰 57, 皇甫嵩 36, 诸葛亮 33, 袁术 31, 祝融夫人 31 (open hypotheses).
3. Heals: 同舟共济 24 (63.6%; the 智力 + 统率 law is 9-12% low for casters outside the old stat range), 南疆烈刃 23,
   攻心 23, 倒戈 21, 披坚执锐 19 (25.6%), 忘私相助 15, 横征暴敛 10, 御敌临前 8.

Forward (train, simulated minus real damage over all battles; total -2.3%, healing -2.4%):
诛凶殄逆 -29k of 129k (-31k before round 10; what is left is the number of its events, see "New in round 10"),
红妆缭乱 +22k of 112k, 火烧连营 -19k of 67k, 暗渡阴平 -18k of 39k, 兵动若神 +16k of 78k, 普攻 +15k of 616k, 鹰视狼顾
-15k of 166k, 黄天惑心 +13k, 七进七出 +12k of 191k, 惩前毖后 -12k, 上智为间 -12k, 围师必阙 -12k, 未雨绸缪 -12k,
谋而后动 -9k of 255k.
主动 / 追击 launches per hero: real 4.18, simulated 3.72 (heroes act less often in the simulation).
Still over-confident: predictions of about 80% came true 64% of the time on train (n=53); 99% came true 91%.

## Missing from the logs, and captures that would settle it

- Per-hit random factor (about ±1.1%) and the roll of a random coefficient (伏兵四起 100%-140%): not logged.
- Stat allocation of a hero without a stat event (73 of 883 heroes): the total is known from 红度, the split is not.
- Depleted teams: the report lists only the surviving heroes, so bonds of the full lineup cannot be rebuilt.
- "受X影响" laws need two or more distinct stat values per skill.
- The 红度 text of a skill (what each level changes), above all for innate skills: the skill detail panel at
  红度 1-3 of 九伐中原, 草船借箭, 南疆烈刃, 鹰视狼顾 would replace the fitted tables.
- Order and target choice: no event shows the roll.

## Next iterations

1. The engine scales far from 1 (list in "New in round 9"): each is a definition to correct with the per-skill
   profile. 刚烈's -30% as one state instead of one per trigger (open hypotheses). 诛凶殄逆's repeat chance (64% in
   the reports, -29k -> -16k of forward gap) and 凶逆's +taken past 5 layers (both measured in a copy, open
   hypotheses).
2. Heroes act less often in the simulation (launches 3.71 vs 4.18): control states and death timing per round.
3. Replay: DamageChange before crit and 抵御 (40 hits, 22 -> 1 of excess, measured, in the open hypotheses); the
   兵刃和谋略 order in 文治武功, 烈火张天, 威震塞外 and 权倾朝野 (177 hits) and in 九伐中原 under 援护 (25 hits, measured);
   九伐中原's 逃兵 as a quadratic in 武力 + 智力 (53 amounts, measured, in the open hypotheses);
   草船借箭's level by owner (49 held-out hits lost in round 7, open hypotheses); the 伏兵 pool before the absorption
   (48 -> 20 of excess, measured, in the open hypotheses), the 9% on 祝融夫人 (open hypotheses), the proxy hits left
   (苦肉计, 誓死无退, 星罗棋布, 指点乾坤, 怀锋献策), 援护, taken sums under 0.4 (199 hits, measured, in the open
   hypotheses); then the heal law for 智力 + 统率.
4. Over-confidence in the 60-90% band: noise the engine lacks (allocation split, order).
5. Definitions for the 26 database skills that have none (no report carries them, so they can only follow the text).
6. Each weekly sample: `cli.mjs --summary` before touching anything (it reports the sample as "new"), then add
   the folder to `MERGED_SAMPLES` and refit.

## Facts that lived only in code comments

- Nothing leaks from outcomes: every constant and table is fitted on the train split, a replay prediction never reads
  the value it predicts, and lineups, base stats and id tables are built from setup data alone.
- The report catalogue and the database disagree on some heroes: the database keeps two versions of some (孙坚 and
  孙坚2) and drops 夫人 (祝融夫人 is 祝融). A hero's version is identified by the innate skill it carries; the name is a
  fallback. The catalogue lists several ids per skill name, the fitted tables are keyed by the id the reports use, and
  `fitted.json` stores that id for every database skill so the engine runs without the reports.
- `fitted.json` has two writers. `fit.mjs` writes the replay tables and carries over the engine and calibration blocks,
  which belong to `calibrate.mjs`. `fit.mjs` keeps the description's value when the fit agrees within 3% and treats a
  larger gap as a gap in the formula. `tune.mjs` fits the global constants only on normal attacks and on skills whose
  coefficient comes straight from the description.
- `engine/` imports no Node module and takes the database and fitted tables as arguments, so a page could bundle it.
  Its event log uses the report's event names and fields.
- Two assumptions sit in constants: the front row is grid cells 2, 5 and 8 (confirmed from formation events), and a
  hero with no logged stats gets the database stats with all allocation points on its top stat (136 of 183 observed
  player-hero pairs do that).
- Hypotheses in `engine/skills.mjs`: 上兵伐谋 (1.296 + 0.105 per round, n=39); 玉玺 (attack stat is the holder's 统率);
  惩前毖后 (+8.5% per 1000 healed by the team, capped at +66.7%); 不屈意志 (x0.405 at 统率 about 275, no law);
  怀锋献策 (normal attacks on the 施策 holder x0.90, n=12; stat share fitted on two values).
- Values fitted against the description: 围师必阙 3.25 (text 180%); 刚烈 1.54 (text 80%); 固镇襄樊 34.5% / 17.5% (text
  30% / 15%); 星罗棋布 +24% against the front row (text 20%); 云行雨施 x0.62 with re-rolls not modelled.
- Skills of the third and fourth batches use text values and the default law; trigger chances "受X影响" keep the text
  value.
