# AGENTS.md

Before changing an area, read its section of [DOMAIN.md](DOMAIN.md).

## Rules

- Work on a feature branch, never `master`. Share the approach and the checks
  you will run, and implement only after the user approves.
- Tests are whole-flow only. A test starts where production starts (the site
  in a browser, a request to the Pages Function, a command or scheduled-job
  step run on files in their real formats) and checks what comes out. Do not
  test a single function, component, or module, and do not mock modules.
  Checks that two real halves agree (the exported model against the browser
  implementation, the published data files against the site's readers) count
  as whole-flow.
- Write no comments and no docstrings. Keep only what a tool reads: shebangs,
  `noqa` and `pragma` markers, type references, and a module docstring that
  argparse prints as a command's description.
- Markdown holds rules and domain knowledge, never a description of what the
  code does. Rules go here; facts the code cannot express go in `DOMAIN.md`;
  a removed feature takes its lines with it.
- Fix a failing check at its root cause. Do not skip, suppress, or delete a
  test to make it pass.
- Packages resolve from the public registries, pinned in `web/.npmrc`,
  `uv.toml` and `pyproject.toml`. The repository is public: never commit a
  lockfile that names another registry.
- Belief Memory is disabled for this repository. Do not use the
  `belief-memory` skill or any Belief Memory MCP tool.

## Checks per changed area

| Changed paths | Run |
|---|---|
| `web/**` | From `web/`: `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm test:e2e` when the change affects what the site shows or does (first run: `pnpm exec playwright install`). For visual work also `node scripts/capture-visual-audit.mjs <output-directory>` against the dev server; its `report.json` fails on page errors, horizontal overflow, or unexpected large dark surfaces. |
| `data/**` | `make test-data`. After a lineup-model change also `make export-lineup` and the web tests. After a telemetry change also `make build-telemetry EXPORT=<D1 SQL export>`; the empty migration is a safe input. |
| `sim/**` | From `sim/`: `node --test`; see [sim/STATUS.md](sim/STATUS.md). |
| Markdown only | Nothing. |

Fresh checkouts need `pnpm install --frozen-lockfile` in `web/` and
`make sync`. `.github/workflows/pull-request-checks.yml` runs the same checks;
branch protection should require its `Required PR checks` job.
