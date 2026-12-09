# EventTrio

Three-agent AI event planner on Cloudflare Pages + Pages Functions + D1. Specs are in `docs/`.

Status: **complete and deployed** at https://quorum-c5b.pages.dev (Cloudflare Pages project `quorum`, D1 `eventtrio-db`).

## Layout

- `shared/` schemas, Layer 1 validators, IST date helpers, usernames, task graph (Zod only)
- `server/` orchestrator, agents, Gemini client, identity, limits, D1 repos, handlers
- `functions/` thin Pages Functions wiring and `_middleware.ts`
- `frontend/` React + Vite UI (builds into `dist/`), `e2e/` Playwright smoke test
- `migrations/` D1 schema, `tests/` Vitest suites (Workers runtime)

## Commands

| Command | Purpose |
| :--- | :--- |
| `npm run typecheck` | `tsc` over `functions`, `server`, `shared`, `tests` |
| `npm test` | all tests in the Workers runtime (local D1) |
| `npm run lint` / `npm run format` | Biome check / fix |
| `npm run db:migrate:local` / `db:migrate:remote` | apply D1 migrations |
| `npm run build` | build the frontend into `dist/` |
| `npm run dev` | `wrangler pages dev dist` on port 8788 (needs `.dev.vars`) |
| `npm run deploy` | build and `wrangler pages deploy dist` (project `quorum`) |
| `node e2e/smoke.mjs [url]` | browser end-to-end test using local Chrome/Edge |

## Local setup

1. `npm install`
2. Copy `.dev.vars.example` to `.dev.vars` and set `GEMINI_API_KEY`. The file is git-ignored.
3. `npm run db:migrate:local`, then `npm run dev`.

## Secrets (production)

Set with `npx wrangler pages secret put <NAME> --project-name <project>`:

- `GEMINI_API_KEY` (required; model is `gemini-3.1-flash-lite` via `GEMINI_MODEL` in `wrangler.toml`; `gemini-2.5-flash` is retired for new keys)
- `IP_HASH_SALT` (recommended: any random string; falls back to the API key if unset)
- `AI_GATEWAY_URL` (optional Cloudflare AI Gateway base URL for Google AI Studio)
- `GLOBAL_DAILY_RUN_CAP` (optional, default 500)

### Rotating the Gemini key

1. Create a new key in Google AI Studio and revoke the old one.
2. `npx wrangler pages secret put GEMINI_API_KEY --project-name <project>` and paste the new key.
3. Redeploy (secrets apply to new deployments) and call `POST /api/plan` once to confirm.

## Behaviour worth knowing

- Quotas count only requests that pass the earlier checks. A run that later fails still uses its daily slot.
- Layer 2 (model) findings are treated as addressed after one revision; only Layer 1 re-verifies the shipped plan, as specified.
- When the global cap or a daily quota is hit, the API answers `429` with `error.demoAvailable: true` so the client can offer the recorded demo replay.
- Two first-ever requests that arrive together without a cookie create two users; the last cookie wins. This is inherent to cookie-only anonymous identity.
