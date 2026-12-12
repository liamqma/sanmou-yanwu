PY := uv run python
TELEMETRY_STATE ?= data/telemetry_state.json
YANWU_MANIFEST ?= data/external/yanwu-release.json
YANWU_CACHE_DIR ?= .cache/yanwu

.PHONY: help check lint check-web check-data check-sim check-mcp web mcp install sync clean sync-yanwu-corpus train-lineup check-lineup-teacher export-lineup export-common-teams build-telemetry

help:
	@echo "Available targets:"
	@echo "  make check                    - Run every check a pull request runs"
	@echo "  make lint                     - Check the repository rules"
	@echo "  make check-web                - Type-check, test and build the site"
	@echo "  make check-data               - Run the data and telemetry tests"
	@echo "  make check-sim                - Run the simulator tests"
	@echo "  make check-mcp                - Type-check, build and test the MCP server"
	@echo "  make web                      - Start the dev server (port 3000)"
	@echo "  make mcp                      - Build the MCP server and serve it over HTTP (port 3001)"
	@echo "  make sync-yanwu-corpus        - Download/verify the pinned external corpus when uncached"
	@echo "  make train-lineup             - Train the lineup model into .cache/lineup-net/final"
	@echo "  make check-lineup-teacher     - Check the description labels the lineup model is taught against the battles"
	@echo "  make export-lineup            - Export the trained model and its parity fixtures to web/"
	@echo "  make export-common-teams      - Write the most common teams of the knockout tournaments to web/"
	@echo "  make build-telemetry EXPORT=  - Build the telemetry aggregate from a D1 export"
	@echo "  make sync                     - Install Python dependencies (alias: install)"
	@echo "  make clean                    - Remove caches"

check: lint check-data check-sim check-web check-mcp

lint:
	$(PY) lint.py
	cd web && pnpm lint

check-web:
	cd web && pnpm typecheck && pnpm test && pnpm test:e2e

check-data:
	uv run pytest

check-sim:
	cd sim && node --test

check-mcp:
	cd web && pnpm typecheck && pnpm build:mcp
	cd mcp && node --test

web:
	cd web && pnpm start

mcp:
	cd web && pnpm build:mcp
	node mcp/dist/server.mjs --http 3001

install: sync

sync:
	uv sync

clean:
	rm -rf .pytest_cache .coverage htmlcov
	find . -type d -name __pycache__ -exec rm -rf {} + 2>/dev/null || true

sync-yanwu-corpus:
	$(PY) data/sync_yanwu_corpus.py --manifest "$(YANWU_MANIFEST)" --cache-dir "$(YANWU_CACHE_DIR)"

train-lineup: sync-yanwu-corpus
	uv run --group neural python -m data.lineup_net --final --seeds 43 --group-weight 0.03 --teach-weight 0.05

check-lineup-teacher: sync-yanwu-corpus
	uv run --group neural python -m data.lineup_teacher

export-lineup:
	uv run --group neural python -m data.export_lineup_model

export-common-teams:
	$(PY) data/export_common_teams.py

build-telemetry:
	@test -n "$(EXPORT)" || { echo "Usage: make build-telemetry EXPORT=/path/to/round_telemetry.sql"; exit 2; }
	$(PY) data/build_telemetry_data.py "$(EXPORT)" --state "$(TELEMETRY_STATE)"
