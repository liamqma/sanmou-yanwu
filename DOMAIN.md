# Domain knowledge

Facts the code cannot express. Rules for agents are in [AGENTS.md](AGENTS.md).

## The game

- In the game the support pick (1 hero and 2 non-signature skills) opens after
  round 6; the site offers it in every round.
- Rounds 7-8 follow 州内小组赛, rounds 9-10 跨州小组赛.
- 锦囊, not in the in-game rules: re-roll a non-support hero, re-roll two
  non-support skills, or add a purple support skill. One follows round 6,
  one round 8; a third after round 10 is unverified, so the site sets no
  limit.
- A skill marked `shadow` is a transferred or split hero skill and follows
  hero-skill rules.
- A hero cannot carry its own signature skill as an extra skill.
- Two heroes of one camp give a team's three heroes +5% attributes; three give
  +10%. This is a bonus, not a requirement: skills, bonds and formation can
  justify a mixed team.

## Data

- Own captures are knockout reports read from the emulator cache by tools that
  live outside this repository.
- `data/external/yanwu-release.json` pins an external corpus licensed CC BY
  4.0; keep the attribution when it is used.
- Community uploads are closed. `data/web-upload/` and the `/contributors`
  leaderboard are frozen.
- A new season's cards come from the game and the official site. Hero stats
  are level-50 values without allocated points or bonuses (level 5 plus
  45 × growth, decimals kept) and skill text is the level-10 text. For a
  `low → high` level range record the high value; keep probabilities,
  durations, stack counts and scaling clauses as written. Then read each new
  description into `data/lineup_teacher.json`: its tags, and a condition
  where the text states a dependency or a conflict.
- A new season changes `catalog_version`. The weekly job then needs the exact
  old-to-new pair in `ADDITIVE_CATALOG_VERSION_MIGRATIONS`, or a reset that
  discards history. A pair that is not purely additive is safe only when the
  changed cards have no recorded rounds, as with 麋夫人 renamed 糜夫人.
- With no new rows,
  `make build-telemetry EXPORT=web/migrations/0001_round_telemetry.sql`
  regenerates the committed telemetry files after a catalog or builder change.

## Lineup model

- The model sees card ids only and has no hand-made features. A pairing that
  a card's text rules out is taught by example from
  `data/lineup_teacher.json` during training, never written as a rule in the
  search or in the browser.
- The export holds two networks, one for how likely a team is fielded and one
  for strength, because the two objectives overfit at different epochs. The
  loss that ranks layouts uses only the first, so the win head does not learn
  how players arrange cards.
- The three-choice search searches each enlarged pool a second time from
  fresh starts. This is deliberate: offered sets often differ by less than
  the first pass misses.
- The recommendation maximises the lineup score, which also weighs how much a
  lineup looks like one strong players field, so the recommended set does not
  always carry the highest team scores (评分).
- Support picks fuse the lineup order with a head fitted on players' support
  picks after the main training, on frozen card vectors: a few hundred
  lineups overfit in a few passes. Reports mark a support card by 红度 or
  品级 above 0.

## Telemetry

- Telemetry carries no account, device or network detail, and raw rows are
  never committed. The weekly job's logs and summaries are public: they print
  aggregates only.
- A deleted row cannot be learned again, so an input whose meaning changes
  later forces a reset.
- The project stays on Cloudflare's free plan: D1 allows 500 MB per database
  and 100,000 row writes a day. A row takes about 880 bytes and the site
  records about 11,000 rows a week, which is why rows are folded and purged
  instead of kept.
- Wrangler stays pinned because the weekly job parses its JSON output.

## Deployment

- The site is a Cloudflare Pages project; `master` deploys to production and
  every pull request gets a preview. Pages is set to the build output
  directory `build`.
- The D1 database is bound to the Pages project as `TELEMETRY_DB`. A new
  database needs `web/migrations/0001_round_telemetry.sql`, applied with
  `wrangler d1 execute <database> --remote --file=<migration> --yes`.
- The weekly workflow's `CLOUDFLARE_API_TOKEN` needs D1 read and edit.
