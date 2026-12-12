# AGENTS.md

Before changing an area, read its section of [DOMAIN.md](DOMAIN.md), or
[sim/STATUS.md](sim/STATUS.md) for the simulator.

- Work on a feature branch, never `master`. Share the approach and the checks
  you will run, and implement only after the user approves.
- Run `make lint` and the target of each area you changed: `make check-web`,
  `make check-data`, `make check-sim`, `make check-mcp`. `make check` runs
  them all.
- `make lint` rejects comments, docstrings, mocked modules, skipped tests, new
  Markdown files and private registries.
- Fix a failing check at its root cause. Never weaken or delete a check to
  make it pass.
- A test starts where production starts (the site in a browser, a request to
  the Pages Function, a command run on files in their real formats) and checks
  what comes out. Never test a single function, component or module.
- Markdown holds rules and domain knowledge, never a description of what the
  code does: rules here, facts the code cannot express in `DOMAIN.md`. A
  removed feature takes its lines with it.
- After a lineup-model change run `make export-lineup`. For visual work run
  `node scripts/capture-visual-audit.mjs <output-directory>` from `web/`
  against the dev server.
- Belief Memory is disabled here: do not use the `belief-memory` skill or any
  Belief Memory MCP tool.

A fresh checkout needs `pnpm install --frozen-lockfile` and
`pnpm exec playwright install chromium` in `web/`, and `make sync`.
