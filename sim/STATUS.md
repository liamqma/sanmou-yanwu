# Battle simulator — status ledger

Corpus: 128 unique battle reports (101 train / 27 held-out, split by sha1(battleID) % 5 == 0), 16,955 damage
events, 6,551 heal events, 22,576 skill-caused property changes. Every constant below was fitted on train only.
Last update: 2026-11-28 (round 3).

## Commands (run in `sim/`, Node 24, no dependencies)

    OPENSSL_CONF=/dev/null node cli.mjs --a "名字:战法,战法; ..." --af 阵型 --b "..." --bf 阵型 [--seeds 200] [--alloc 50] [--log]
    OPENSSL_CONF=/dev/null node cli.mjs --battle <battleID> [--seeds 200] [--log]   # simulated distribution next to the real totals
    OPENSSL_CONF=/dev/null node compare.mjs            # scoreboard: replay + forward (add --json, --seeds N, --top N, --no-forward)
    OPENSSL_CONF=/dev/null node fit.mjs [--heals]      # refit per-skill damage / heal / property tables + calibration on train -> fitted.json
    OPENSSL_CONF=/dev/null node tune.mjs [--variants]  # refit global damage constants on train (prints; paste into formulas.mjs)
    OPENSSL_CONF=/dev/null node load.mjs --dump <id>   # readable event log of a report

`cli.mjs` hero spec: `名字[@盾|弓|枪|骑][+武力|智力|统率|先攻]:战法1,战法2` (innate skill added automatically; names are
database names, "孙坚2" / "皇甫嵩2" / "诸葛亮2" / "周瑜2" are the second versions; `--battle` prints the same names and
the lineup as ready-made `--a/--b` arguments). It prints win / draw / loss (raw and calibrated), average rounds,
per-hero damage / healing / troops left / death rate, the bonds applied, skills without an engine definition, and
with `--log` one sample battle in the report's event vocabulary.

Loop: change a rule -> `fit.mjs` -> `compare.mjs` -> keep only if train AND held-out improve.
Files: `load.mjs` reports -> battle objects; `replay.mjs` state tracker + predictions; `formulas.mjs` formulas and
constants; `skills.mjs` per-skill laws (replay) and definitions (engine); `engine.mjs` forward simulator;
`forward.mjs` forward check; `cli.mjs` user entry point; `model.mjs`, `fitted.json` fitted tables.

## Scoreboard (round 2 -> round 3)

Check 1, teacher-forced replay, share of predictions within ±5% of the report (±1% in brackets):

| check | train before -> after | held-out before -> after |
|---|---|---|
| damage, all events (n=12855 / 4014) | 72.6% -> 75.3% (31.5%) | 66.5% -> 70.4% (29.4%) |
| normal attacks (n=2844 / 811) | 89.1% (37.9%), unchanged | 92.8% (42.8%), unchanged |
| skill / buff damage (n=9283 / 2911) | 68.0% -> 71.6% | 61.5% -> 66.8% |
| crit hits (n=817 / 225) | 59.5% -> 64.0% | 52.0% -> 55.1% |
| 抵御 consumed (n=455 / 128) | 68.4% -> 73.2% | 60.2% -> 66.4% |
| wounded split | 100% | 100% |
| heal, all events (n=4930 / 1599) | 84.0% (unchanged) | 75.7% (unchanged) |
| skill property changes (n=16683 / 4731) | 81.4% (unchanged) | 82.9% (unchanged) |

Coefficients off the text / law value by more than 2%: 43 of 102 -> 37 of 104 (35 -> 29 with n >= 8).

Check 2, forward simulation (40 seeds per battle; ONE real outcome per battle, so this is coarse; a rerun moves
the log-loss by about ±0.03):

| | train (n=101) before -> after | held-out (n=27) before -> after |
|---|---|---|
| 3-class log-loss, raw (base-rate baseline 1.044 / 1.041) | 0.897 -> 0.745 | 1.102 -> 0.809 |
| log-loss after calibration (shrink 20% toward train base rates) | 0.705 | 0.776 |
| full-strength battles only (n=79 / 25; baseline 1.057 / 1.053) | 1.08 -> 0.910 (calibrated 0.821) | 0.891 (calibrated 0.827) |
| accuracy; winner right in decisive battles | 64.4% -> 68.3%; 74.4% -> 76.8% | 70.4% -> 63.0%; 77.3% -> 77.3% |
| simulated attacker / defender / draw (actual 43.6 / 37.6 / 18.8%, 44.4 / 37.0 / 18.5%) | 37.3 / 35.8 / 26.9 -> 41.5 / 35.6 / 22.9% | 42.4 / 35.6 / 22.0 -> 49.0 / 30.7 / 20.3% |
| rounds actual / simulated (MAE) | 5.69 / 6.33 -> 6.05 (0.85) | 6.30 / 6.31 -> 6.26 (1.05) |
| per-side damage, median abs err / bias | 17.8% / -5.0% -> 21.1% / -1.0% | 27.9% / -8.1% -> 13.3% / -6.5% |
| stats after setup within 1 point of the report (new check) | 91.0% at first measurement -> 98.6% (n=2125) | 98.6% (n=556) |

Both sets now beat the base-rate log-loss, also on full-strength battles alone. Still over-confident in the
middle: predictions of about 79% came true 51% of the time on train (n=41); 99% came true 97.5% / 87.5%.
Skill definitions: every skill carried in the corpus has one (127 hand-written, 45 parsed from the description,
0 missing of 2184 slots). Of all 239 database skills 35 have none (14 指挥, 17 被动, 3 主动, 1 追击); `cli.mjs`
names them when they are in a lineup.

## Confirmed (formula, error, sample)

Damage and healing (rounds 1-2, unchanged):
- `dmg = ceil( ( R * [sqrt(min(troops, 9100)) + 0.1242 * max(0, A - D)] * coef * M * counter + coef * FLAT ) * hit )`,
  `R = 2.66 * (A + 167.4) / (D + 167.4)`, `FLAT = 9.06 + 1.415 * troops / 1000`. Normal attacks: median 1.4% / 1.2%,
  ±5% 89.1% / 92.8% (n=2844 / 811). Troop cap and the troop-independent excess term remove the residual by troop
  band (within ±0.7%); FLAT is real (median 3.5% without it) and is not scaled by M.
- Composition: dealt `1 + p10 + p11|p12` additive (loss 0.54 vs 1.07-1.11 for the alternatives, n=992); taken
  `(1 + p13 + p14|p15) * (1 + p27|p28|p29)` (n=295); whole-hit multipliers: crit x fatal/1000, 抵御 x(1 - (rate - 0.75)/100),
  虚弱 x0.3, 闭月 p122, 固镇襄樊 x0.655 / x0.825 on odd rounds (n=106). p13 is stored as a sum: a reduction r is
  logged as r * (1 + current p13).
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

## Open hypotheses

- What FLAT and the 9100 cap are in game terms; whether the cap is exactly 9000 (fits give 8970-9120).
- Dealt-side category bonus (p63 / p64 / p70) and a floor on the dealt multiplier: too few samples.
- 星罗棋布 formation boost = 0.577 + 0.00183 * 智力 (extra / base 1.144 at 智力 310, 1.217 at 350; 雁形阵 only).
- 怀锋献策 share = 0.131 + 0.000266 * 统率 (20.7% at 287, 21.75% at 325; two lineups). 僭号天子 amount follows the
  caster's current 统率 (97.5 at 278, 108.7 at 376, 114.4 at 427); the engine uses the self / ally constants.
- 千机重城 grants 抵御 at an ally's action with chance 0.8 (37 grants in 16 rounds x 3 allies, 3 battles; deaths not
  subtracted, so the chance is a lower bound).
- 闭月's round-end strike is executed by the ally with the highest 武力 (from hit sizes, n=34).
- Side-level order factor U(0.85, 1.15): about 20% of rounds still have probability 0 under it.
- Engine trigger chances and stack limits with "受X影响" use the text value where no fitted table exists; real
  values at 250-350 stat are typically 1.2-2x the text (e.g. 建计举人 15% -> 43.7%).
- Engine definitions marked "simplified" in `skills.mjs`: 横征暴敛, 释权御下, 凤仪淑慎, 子午奇谋 (no 流血), 定军扬威.

## Tried, no gain

- Round 2: multiplying p10 sources by skill type or per source; multiplying p11 with p10; scaling FLAT by
  p13/p14/p27; sqrt(troops + n0), power-law troops, FLAT proportional to the sqrt term.
- Round 3: "无视统率" as D = 0 without the excess term (dispersion 12%); 刚烈 with 统率 or 武力 + 统率 as attack
  (still x1.93, no dependence on current 统率 found); multiplicative per-stack reading of 焰燎江天; 长驱直入 +30%
  clause (still x1.09, n=10).
- Matching database heroes by innate skill (camp of 祝融 and 皇甫嵩2 was missing) gave no measurable log-loss
  change on its own (held-out 0.888 -> 0.903, inside seed noise); kept because the setup check needs it.

## Ranked residuals

Replay (train, excess error above ±2%):
1. Plain-state skill damage (319): 谋而后动 43 (per-round step 0.135 vs 0.12 in the text, 红度?), 七进七出 38,
   南疆烈刃 24, 诛凶殄逆 21, 九伐中原 20.
2. Proxy hits (118), crit hits (57), DamageChange hits (50), 援护 (44), normal attacks (44), 伏兵 (30).
3. Coefficients off by more than 2%: 37 of 104 (29 with n >= 8). Worst: 九伐中原 逃兵 (direct amount, no law),
   刚烈 x1.93 (±1.8%, n=95), 火烧连营 焚烧 x0.55 (stack buff not identified), 誓死无退 x1.62 (±39%), 五雷轰顶 x1.40,
   闭月 x1.27, 诱敌深入 x0.79, 僭号天子 x0.80, 奇正相生 x0.85, 潜龙在渊 x0.87, 纵马横枪 x0.92, 长驱直入 x1.09.
4. Property changes: 久砺成锋 p13, 掠阵破军 counter, 南疆烈刃 steal, 驱兽御象.

Forward (train, simulated minus actual damage over all battles; total -2.2% over 6% more rounds):
普攻 +55k of 534k (more hits because battles run 6% longer, and about +4% per hit), 红妆缭乱 +53k of 102k (a third
more launches, +21% per hit), 鸩饮毒弑 -31k, 鹰视狼顾 -24k, 驱兽御象 -20k, 焰燎江天 -18k, 巧策引锋 -17k, 横江破阵 +17k,
草船借箭 -17k, 惩前毖后 -16k, 围师必阙 +16k, 暗渡阴平 -15k. Normal-attack damage per hit matches in round 1 and
drifts to +10-20% by rounds 3-6: attackers keep too many troops, i.e. early skill damage is too low.
Healing -2.5%: 南疆烈刃 -21k, 洗筋伐髓 +10k.

## Missing from the logs, and captures that would settle it

- Per-hit random factor (about ±1.1%): not logged; bounds ±1% accuracy near 40-50%.
- Skill 红度 per player (3% steps) and stat allocation of heroes without a stat event: the opponent lineup
  detail panel would give both.
- Depleted teams: the report lists only the surviving heroes, so bonds of the full lineup cannot be rebuilt
  (seen on 6 depleted train sides); the earlier battle of the chain or the lineup panel would give the full team.
- "受X影响" laws need two or more distinct stat values per skill; 星罗棋布, 怀锋献策 and 僭号天子 have two or three.
  The same lineup with a different allocation on the caster would settle each.
- Troop cap and FLAT: one hero attacking at 9,000-10,000 troops for several rounds; attackers below 500 troops (n=25).
- Dealt-side category bonuses, dealt floor, 谋略 with 看破 (28 hits at pen 0.4, still -13%): as in round 2.
- Order and target choice: no event shows the roll; mirror lineups with equal 先攻 would separate noise from rules.

## Next iterations

1. Mid-battle state: the forward engine's damage per round is about 8% low while per-hit normal damage drifts
   high. Use the per-skill split (launches, hits, damage per hit) on 鸩饮毒弑, 鹰视狼顾, 驱兽御象, 巧策引锋, 红妆缭乱,
   横江破阵 and compare property totals per round against the reports, the way the setup check does for round 0.
2. A pooled "受X影响" law (text value x (1 + k * stat)) so that skills outside the corpus stop using the bare text
   value; then hand definitions for the 35 database skills that have none.
3. Over-confidence in the 60-90% band: more seeds per battle, and noise sources the engine lacks (skill 红度,
   allocation) drawn per seed instead of fixed.
