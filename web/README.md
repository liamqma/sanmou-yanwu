# Web app

The React app (Vite, MUI, TypeScript) for the draft advisor. Recommendations
run in the browser: a Web Worker loads the lineup model from
`public/game-data/` and searches with it. The Pages Function in
`functions/api/` only writes telemetry to D1.

## Getting started

You need Node.js 22 (`.node-version`) and pnpm 11.

```bash
pnpm install --frozen-lockfile
pnpm start       # Dev server on http://localhost:3000
pnpm typecheck
pnpm test        # Vitest
pnpm test:e2e    # Playwright (first run: pnpm exec playwright install)
pnpm build       # Prerendered build in build/ for Cloudflare Pages
```

## Routes

| Route | Page |
|---|---|
| `/` | Draft advisor |
| `/simulator` | Battle simulator (engine in `src/sim/`, runs in a Web Worker) |
| `/analytics` | Anonymous choice statistics from telemetry |
| `/contributors` | Contributor leaderboard (uploads closed, frozen) |

## Cloudflare setup

1. Create a D1 database and bind it to the Pages project as `TELEMETRY_DB`.
2. From `web/`, apply the migrations:

   ```bash
   pnpm dlx wrangler@4.112.0 d1 execute <database-name-or-id> --remote \
     --file=migrations/0001_round_telemetry.sql --yes
   ```

3. For the scheduled telemetry workflow, add the `CLOUDFLARE_API_TOKEN` secret (D1 Read
   and Edit), add the `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_D1_DATABASE_NAME`
   variables, and let GitHub Actions write repository contents.
