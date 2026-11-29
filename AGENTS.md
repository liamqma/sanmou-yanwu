# AGENTS.md

Read [README.md](README.md), [GAME_RULE.md](GAME_RULE.md), and
[DEVELOPMENT.md](DEVELOPMENT.md) before changing anything.

- Belief Memory is disabled for this repository. Do not use the
  `belief-memory` skill or any Belief Memory MCP tool.
- Skills in `.agents/manual-skills/<name>/SKILL.md` run only when the user asks
  for that skill by name. Read its `SKILL.md` before starting.
- Tests are whole-flow only. A test starts where production starts (the site
  in a browser, a request to the Pages Function, a command or scheduled-job
  step run on files in their real formats) and checks what comes out. Do not
  test a single function, component, or module, and do not mock modules.
  Checks that two real halves agree (the exported model against the browser
  implementation, the published data files against the site's readers) count
  as whole-flow.
- Keep docs, comments, and docstrings minimal; the code is the source of
  truth. Do not add implementation detail to Markdown files, and remove a
  feature's docs when you remove the feature.
