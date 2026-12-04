# Domain knowledge

Facts the code cannot express. Rules for agents are in [AGENTS.md](AGENTS.md).

## The draft (演武)

A player starts with 4 heroes and 8 skills and plays 10 rounds. Each round
offers 3 sets and the player takes one.

| Round | Offer |
|---|---|
| 1 | 3 heroes per set |
| 2, 3 | 3 skills per set |
| 4 | 3 heroes per set |
| 5, 6 | 3 skills per set |
| 7 | 2 heroes per set |
| 8 | 3 skills per set |
| 9 | 2 heroes per set |
| 10 | 3 skills per set |

- After round 6 the player may add a support pick: 1 hero and 2 non-signature
  skills they do not own. It is carried through the later rounds.
- Support heroes unlock by introduction season in S1–S3 (S1 only, S1–S2, then
  S1–S3). From S4 on, heroes from every season are available, later seasons
  included. Support skills are limited to introduction season ≤ the player's
  season. Owned heroes and heroes in the sets on offer are never support
  choices. Recommendations and manual search follow the same rules.
- Rounds 7 and 9 open only after the player qualifies (wins) after rounds 6
  and 8. A saved game without the qualification flag has not qualified: a
  missing flag is never read as passed.
- The 8 starting skills include at most one hero skill. Skill rounds offer
  orange regular skills only, never hero skills or purple ones. A hero cannot
  carry its own signature skill as an extra skill. A skill marked `shadow` is a
  transferred or split hero skill and follows hero-skill rules. The database
  holds orange heroes only.
- One season-eligibility pool serves the roster editor, the support
  recommendation and the manual support search; the starting pool and round
  entry accept cards of any season. The chosen season is stored apart from
  game progress so that a reset keeps it.

## Teams

- The final lineup is 3 teams of 3 heroes; each hero carries its signature
  skill and 2 other skills. A hero appears in one team only.
- Two heroes of one camp give that team's three heroes +5% attributes; three
  give +10%. This is a bonus, not a requirement: skills, bonds and formation
  can justify a mixed team.

## Battle data

- Own captures are knockout reports read from the emulator cache by tools that
  live outside this repository. Each file keeps team, winner and season, plus
  `match` (stage, region, round, series, 对局, 部队, players) and per-hero 红度
  and support marks.
- `data/external/yanwu-release.json` pins an external corpus licensed CC BY
  4.0; keep the attribution when it is used.
- Community uploads are closed. `data/web-upload/` and the `/contributors`
  leaderboard are frozen.
- Card art belongs to its rights holders and is stored for this personal site
  only; see `web/public/game-assets/README.md`.
- A new season's cards come from the game and the official site. For a value
  given as a `low → high` level range, record the high one, and keep
  probabilities, durations, stack counts and scaling clauses as written;
  `web/public/game-data/S17_SOURCES.md` shows one season worked through.
  Then read each new description into `data/lineup_teacher.json` (its tags,
  and a condition where the text states a dependency or a conflict) and run
  `make check-lineup-teacher`.

## Catalog

- `web/public/game-data/database.json` is the one canonical database and stays
  publicly downloadable; there is no second copy in the source tree. Vite's
  dev server refuses imports from `public/`, so a virtual module inlines the
  fields the app reads, and the same plugin is registered again for worker
  bundles.
- `catalog_version` is a 12-hex SHA-256 over the fields that change what can be
  drafted (hero name, signature skill, season; skill name, colour, season,
  shadow). Python and the site's build compute it separately and must give the
  same string: keys in sorted order, names compared by code point. Telemetry
  rows and the checkpoint are keyed on it.
- A new season changes the hash. The weekly job then needs the exact
  old-to-new pair in `ADDITIVE_CATALOG_VERSION_MIGRATIONS`, or a reset that
  discards history. A pair is safe only when the change is purely additive:
  removing the additions gives back the previous hash. The one rename, 麋夫人
  to 糜夫人, was allowed because neither spelling had recorded rounds.
- Cards the model has not seen yet (a new season before retraining) are scored
  as one generic unknown card, listed last, and not ranked as support picks.

## Lineup model

- Two implementations must stay equal: `data/lineup_net.py` trains and
  searches, `web/src/services/lineupModel.ts` and `lineupSearch.ts` run the
  exported model in the browser. Change both together, re-export with
  `make export-lineup`, and never edit the exported files by hand. The
  exporter's constants (strength weight 3.0, prior weight 0.5, 128 reference
  teams) equal the trainer's defaults, or the shipped model is not the
  evaluated one.
- A team is three heroes and the two extra skills each carries. The first of a
  hero's three skills in a battle file is its innate skill and is left out.
  Team order and hero order mean nothing to the model, and there are no
  hand-made features.
- The model sees card ids only, so a pairing that a card's own text rules out
  is taught by example, not written as a rule. `data/lineup_teacher.json`
  holds, for every skill, tags read from its description, the conditions they
  imply and the text each judgment rests on. Training with `--teach-weight`
  asks that a real team score above a copy changed to break a condition; the
  search and the browser code know nothing about the conditions.
- A condition is taught only while its skill's description is unchanged and
  strong players break it in at most 10% of its uses, and a hero and skill
  seen together three times or more are never taught as wrong.
- In both vocabularies id 0 is the unknown card and id 1 the mask; an empty
  slot is the mask and is never scored. Names are ordered by code point, and
  the browser must compare them the same way, not in JavaScript's default
  order.
- The export holds two networks, one for how likely a team is fielded and one
  for strength, because the two objectives overfit at different epochs. The
  loss that ranks layouts uses only the first, so the win head does not learn
  how players arrange cards.
- Validation holds out every lineup of the validation players, or every game
  from a cutoff date, and a saved model is evaluated only on the split it was
  trained on. Rosters that contain a held-out team stay out of training.
- The three-choice search starts from the current pool's best layout, then
  searches each enlarged pool again from fresh starts and keeps the better
  result. The second pass is deliberate: offered sets often differ by less
  than the first pass misses.
- A gap under 0.05 between sets is shown as a tie.
- The model's version string starts with its format number, 9; numbers up to 8
  belonged to the earlier linear model. The site sends only versions shaped
  `number:16-hex`, because the weekly builder rejects anything else.
- A team's 评分 on the site is the model's average predicted win rate against
  128 reference teams, times 100. An average knockout team scores about 50.
- The recommendation maximises the lineup score, which also weighs how much a
  lineup looks like one strong players field. The recommended set therefore
  does not always carry the highest team scores.

## Telemetry

- The site posts one row per session and round to `POST /api/telemetry/rounds`,
  stored in Cloudflare D1. A row carries a random id that lasts for one browser
  tab session, and no account, device or network detail.
- Raw rows are never committed. The weekly workflow folds new rows into
  `data/telemetry_state.json`, publishes
  `web/public/game-data/telemetry_data.json`, and deletes rows that are both
  folded and older than 14 days. A deleted row cannot be learned again, so an
  input whose meaning changes later forces a reset.
- The player-choice model is independent of the lineup model: it sees the
  offered cards, the player's own and support cards and the set's position,
  nothing the lineup model produced. The site shows it for reference only and
  it never changes the recommendation. It is computed from the telemetry file
  already loaded, so a recommendation never waits on the network.
- Telemetry never blocks or fails a confirmed pick. Storage can be disabled,
  full, or throw on access, so every step is best effort.
- A queued batch is removed only when the response is OK and its JSON says
  `ok: true`, because a static server can answer the endpoint with a page.
  Status 400, 413 or 422 drops that batch only; network and database failures
  keep the queue for a retry.
- What the browser reports (model version, scores, recommended position) is
  indicative: the builder checks its shape and never replays an old model.
  Version labels are capped at 32 with an `other` bucket.
- The checkpoint holds counts, a fixed-size sketch of sessions and the model's
  running state: no raw row and no session id. The session figure is an
  estimate.
- A weekly model update for a feature is kept only when that week alone
  reaches the minimum support, even for features already stored.
- The builder writes the checkpoint before the public file, so an interrupted
  run can regenerate the public file and never publishes figures whose state
  was lost.
- The checkpoint's cursor is a D1 row id, and the purge deletes rows at or
  below it. Ids are never reused: the table is `INTEGER PRIMARY KEY
  AUTOINCREMENT`, and after any rebuild its sequence is at least the larger of
  the highest id and the cursor.
- The job's logs and summaries are public. They print aggregates only: no row
  id, cursor value, raw row or identifier.
- Wrangler is pinned at 4.112.0 because the job parses its JSON output.
- Without `--state` the builder runs a frozen eight-round path kept for old
  exports; the weekly job always passes `--state`.
- Published figures need a minimum number of observations (10 for a rate or a
  weight) so that a small week cannot reveal one player's choices.
- The project stays on Cloudflare's free plan: D1 allows 500 MB per database
  and 100,000 row writes a day. A row takes about 880 bytes and the site
  records about 11,000 rows a week, which is why rows are folded and purged
  instead of kept.

## Deployment

- The site is a Cloudflare Pages project; `master` deploys to production and
  every pull request gets a preview.
- The D1 database is bound to the Pages project as `TELEMETRY_DB`. A new
  database needs `web/migrations/0001_round_telemetry.sql`, applied with
  `wrangler d1 execute <database> --remote --file=<migration> --yes`; the
  later files upgrade or reset older databases.
- The weekly workflow needs the `CLOUDFLARE_API_TOKEN` secret (D1 read and
  edit), the `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_D1_DATABASE_NAME`
  variables, and permission to write repository contents.
- Cloudflare Pages is set to the build output directory `build`, not Vite's
  default. The dev server stays on port 3000 because the Playwright runs and
  `make web` expect it.
- Pages are prerendered. Lazy loading exists only in the browser bundle, since
  a loading placeholder in static HTML would stay forever without JavaScript.
  The prerender and the browser create the style cache with the same key, or
  the page flashes unstyled. The step that writes the static HTML fails the
  build when an anchor in Vite's `index.html` is missing, instead of shipping
  an empty page.

## Site behaviour decided on purpose

- Dragging cards is pointer-only; keyboard users place cards with the slot
  picker. Support cards are not draggable.
- Copying the share image starts the clipboard write inside the tap, before
  the picture has finished rendering, and falls back to share or download
  where the browser cannot copy images.
- On a phone the card search shows one row of matches and moves to the top on
  focus, so matches stay above the keyboard; it is not focused automatically
  on touch screens.

## External corpus

- The pinned Yanwu assets are cumulative, one per season, and each later asset
  rewrites the season of earlier reports. A report's season is that of the
  first asset, in season order, that contains its id.
