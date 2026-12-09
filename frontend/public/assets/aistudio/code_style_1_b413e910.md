# Code Style & Engineering Conventions: EventTrio

## 1. Repository Structure

Keep frontend, Cloudflare Pages Functions, shared schemas, and D1 migrations in a single TypeScript monorepo so types stay 100% synchronized across client and server:

```text
eventtrio/
├── src/                      # React + Vite frontend
│   ├── styles/themes.css     # Pre-decided 9 light-mode CSS variable palettes
│   ├── config/themes.ts      # Theme IDs, labels, greetings, Mastermind hints
│   ├── hooks/
│   │   ├── usePlanStream.ts  # SSE client wrapper (@microsoft/fetch-event-source)
│   │   └── useIdentity.ts    # GET /api/me, username claim, sign-out, recovery
│   ├── api/client.ts         # fetch wrapper: adds X-EventTrio-Client header, parses errors
│   ├── components/           # UI components (owned by frontend), incl. YourPlans.tsx, AccountSheet.tsx
│   ├── pages/                # Home, PlanPage (/plan/:id), RecoverPage (/recover)
│   └── utils/                # .ics generator, INR formatters, diff helpers
├── functions/                # Cloudflare Pages Functions (Workers runtime)
│   ├── _middleware.ts        # API security headers, origin/CSRF checks, identity resolution
│   └── api/
│       ├── plan.ts           # POST /api/plan (SSE stream)
│       ├── replan.ts         # POST /api/replan (SSE stream)
│       ├── me.ts             # GET/PATCH/DELETE /api/me
│       ├── me/recovery.ts    # POST /api/me/recovery
│       ├── me/signout.ts     # POST /api/me/signout
│       ├── recover.ts        # POST /api/recover
│       ├── username-check.ts # GET /api/username-check
│       ├── my-plans.ts       # GET /api/my-plans
│       ├── plans/[id].ts     # GET / PATCH / DELETE /api/plans/:id
│       └── health.ts         # GET /api/health
├── server/                   # Backend engine imported by functions/api/*
│   ├── orchestrator.ts       # runPlan() wave scheduler + revision loop + final validation pass
│   ├── agents/               # mastermind.ts, workhorse.ts, devilsAdvocate.ts
│   ├── llm/client.ts         # Typed LLM fetch wrapper + 1-retry Zod parser
│   ├── identity/             # tokens.ts (hashing), users.ts, usernames.ts, recovery.ts, cookies.ts
│   ├── limits/               # quotas.ts (usage_counters), rateLimit.ts
│   └── db/                   # plansRepo.ts, usersRepo.ts: parameterized D1 helpers only
├── shared/                   # Runtime-agnostic contracts (only dependency: Zod)
│   ├── schemas.ts            # Zod schemas (Request, Plan, Issue, SSE events, Identity)
│   ├── validators.ts         # Pure Layer 1 deterministic checks
│   ├── usernames.ts          # Pure username normalize/validate, reserved list
│   └── time.ts               # todayInIst(), date math on YYYY-MM-DD strings
├── fixtures/demo/            # Recorded SSE event streams for the 3 demo scenarios (labeled demo_replay)
├── tests/                    # Vitest unit + Workers-pool integration tests, Playwright e2e
├── migrations/               # Cloudflare D1 SQL migrations
│   └── 0001_init.sql
├── public/_headers           # Cloudflare Pages security headers (static assets only)
└── wrangler.toml
```

## 2. TypeScript Rules

- **Strict Compiler Settings**: Enable `"strict": true`, `"noUncheckedIndexedAccess": true`, `"noImplicitReturns": true`, and `"exactOptionalPropertyTypes": true` in `tsconfig.json`. Use separate `tsconfig` projects for `src/` (DOM libs) and `functions/` + `server/` (`@cloudflare/workers-types`), both extending a shared base and both including `shared/`.
- **Zero `any`**: Use `unknown` at I/O boundaries (HTTP bodies, LLM JSON, D1 rows) and narrow immediately with Zod `.safeParse()`.
- **Schema-First Types**: Derive TypeScript types from Zod (`export type EventPlan = z.infer<typeof EventPlanSchema>`) rather than duplicating manual interfaces. Request schemas use `.strict()`.
- **Explicit Return Types on Engine Functions**: Always declare return types on exported functions in `server/` and `shared/` so contract drift fails at compile time.
- **Money & Dates**: INR amounts are **integers** (never floats). Dates are `YYYY-MM-DD` strings compared lexicographically or via helpers in `shared/time.ts`; never construct local-time `Date` objects for calendar math. "Today" always comes from `todayInIst()` and is passed in as an argument.

## 3. Naming Conventions

| Entity | Convention | Example |
| :--- | :--- | :--- |
| React components | `PascalCase.tsx` | `AgentTimeline.tsx`, `BudgetDonut.tsx`, `YourPlans.tsx` |
| Hooks | `camelCase` prefixed with `use` | `usePlanStream.ts`, `useIdentity.ts` |
| Backend modules & utilities | `camelCase.ts` | `devilsAdvocate.ts`, `plansRepo.ts`, `usernames.ts` |
| Zod schemas | `PascalCase` + `Schema` suffix | `PlanRequestSchema`, `IssueSchema`, `UsernameSchema` |
| Constants & limits | `UPPER_SNAKE_CASE` | `MAX_ROUNDS`, `MAX_WAVE_CONCURRENCY`, `RUN_DEADLINE_MS` |
| CSS custom properties | `--kebab-case` | `--surface-subtle`, `--agent-critic-bg` |
| SSE event names & D1 columns | `snake_case` | `agent_message`, `budget_inr`, `draft_plan_json` |
| Theme IDs | lowercase single word | `cultural`, `techfest`, `workshop` |
| Error codes | `UPPER_SNAKE_CASE` strings | `USERNAME_TAKEN`, `RATE_LIMITED`, `LLM_UNAVAILABLE` |

## 4. Agent, Validator, Identity & Streaming Patterns

- **Pure Deterministic Validators**: Every function in `shared/validators.ts` must be synchronous, deterministic, side-effect-free, and unit-tested with Vitest. Never call `Date.now()` or `new Date()` implicitly inside a validator—pass `todayIso: string` as an explicit argument so tests are reproducible. Every issue has a **stable `issueId`** (`<CHECK_ID>:<taskId>:<index-or-key>`) so "fixed" is computed by absence in the next pass.
- **Prompt Builders as Pure Functions**: Keep prompt assembly separate from `fetch()` calls (`buildMastermindPrompt(input, themeHints)`). Always delimit untrusted user strings with `<user_event_type>...</user_event_type>` and `<user_event_notes>...</user_event_notes>`, escaping any embedded closing tags. Never put usernames into prompts.
- **Single-Retry Structured LLM Helper**: Route every LLM request through `callStructuredLlm<T>({ schema, systemPrompt, userPrompt, signal, env })`:
  1. Call the LLM with JSON mode enabled, a per-call timeout (25 s), and `signal` attached.
  2. Parse JSON and validate with `schema.safeParse()`.
  3. On failure, retry **once** with the concise Zod issue list appended.
  4. On second failure, throw a typed `AgentOutputError`.
- **Identity Helpers**: `resolveUser(request, env)` returns `User | null` and never throws on a missing cookie. `ensureUser()` is called **only** from `POST /api/plan`. `requireUser()` throws `UnauthorizedError` and is used by owner-only routes. Never accept a username, user ID, or owner flag from the client as proof of identity. Tokens are hashed with Web Crypto (`crypto.subtle.digest('SHA-256', ...)`) before any D1 call; raw tokens never leave `server/identity/`.
- **Ownership in SQL**: Every private query includes `user_id = ?` (or the `share_enabled = 1 OR user_id = ?` pair for reads). Repo functions take `userId` as a required parameter so a forgotten ownership check fails type checking. Missing and not-owned both return `NotFoundError` (`404`).
- **SSE Stream Safety**: Return the `Response` immediately, run `runPlan()` in `ctx.waitUntil()` wrapped in `try / catch / finally`, clear the 12-second heartbeat interval in `finally`, and guard `writer.write()` against already-closed streams when the client disconnects. Await the D1 batch write **before** writing the `final` event; skip persistence when `request.signal.aborted`.
- **Frontend Mutations**: All non-GET calls go through `src/api/client.ts`, which adds `X-EventTrio-Client: web` and `credentials: 'same-origin'`, and maps error codes to friendly messages. Never read or write cookies from JavaScript.
- **No Hardcoded Colors in Components**: Always consume semantic CSS variables (`bg-[var(--canvas)]`, `text-[var(--ink)]`, `bg-[var(--primary)]`) defined in `src/styles/themes.css`—never scatter raw hex strings inside TSX components. Add a lint rule (or a CI `grep`) that fails on `#[0-9a-fA-F]{3,8}` in `src/components` and `src/pages`.
- **Accessible Rendering**: Render all LLM text, notes, and usernames as plain React text nodes. Pair every color-coded status with an icon and a text label.

## 5. Error Handling & Logging

- Use typed domain errors (`ValidationError`, `UnauthorizedError`, `NotFoundError`, `RateLimitError`, `AgentOutputError`, `LlmUpstreamError`, `DatabaseError`) mapped to clean HTTP status codes (`400`, `401`, `403`, `404`, `409`, `413`, `415`, `429`, `502`, `500`) or `error` SSE events. A single `toHttpResponse(error)` function owns the mapping and masks internals.
- Emit structured single-line JSON logs on the Worker (`console.log(JSON.stringify({ event: "round_complete", planId, round, issueCount }))`) with zero secrets or PII. Never log cookies, tokens, recovery codes, notes, or raw IPs; reference users only by a short `user_id` prefix.

## 6. Testing

| Layer | Tool | Must cover |
| :--- | :--- | :--- |
| Validators & utilities | Vitest | Every Layer 1 check with passing and failing cases, boundary dates around IST midnight, `.ics` escaping and line folding, username normalization and reserved names |
| Schemas | Vitest | Strict rejection of unknown keys, control/bidi stripping, bounds |
| Orchestrator | Vitest with a mocked LLM client | Dependent-task re-runs, final validation pass, deadline handling, default-graph fallback, abort behavior (no persistence) |
| Repositories & API | `@cloudflare/vitest-pool-workers` (local D1) | `username_key` uniqueness race, user A cannot read/patch/delete user B's plan, private plan returns `404`, share toggle, cascade deletes, single-use recovery redemption, quota `429` |
| Design tokens | Vitest | Parse `themes.css` and assert the contrast ratios documented in `design.md` for all 9 palettes, including chart marks vs `#FFFFFF` |
| End-to-end | Playwright | The five demo scenarios in the PRD, keyboard-only navigation, 360 px viewport, `prefers-reduced-motion` |

## 7. Formatting, Linting & Git Hygiene

- **Formatter & Linter**: Use **Biome** (or ESLint + Prettier): 2-space indent, single quotes in TS, trailing commas, semicolons, max line width `100`.
- **Conventional Commits**: Prefix commits with `feat:`, `fix:`, `refactor:`, `docs:`, `test:`, or `chore:` (e.g., `feat(validators): catch overlapping schedule blocks`).
- **Scripts**: `npm run typecheck` (`tsc --noEmit` for both projects), `npm test` (`vitest run`), `npm run lint`, `npm run build`, `npm run e2e`.
- **Pre-Demo Verification Checklist**:
  1. `npm run typecheck` passes with 0 errors.
  2. `npm test` passes all validator, schema, repository, and design-token tests.
  3. `npx wrangler pages dev` + deployed preview URL both verify live SSE streaming (no proxy buffering) and that cookies are set with `HttpOnly; Secure; SameSite=Lax`.
  4. All 3 plan demo scenarios visibly trigger at least one Devil's Advocate catch-and-fix round (live or labeled replay).
  5. Identity scenarios pass: plan appears under **Your plans** after reload; a second browser cannot see or open it; a shared link works and stops after unsharing; the recovery link works exactly once; **Delete all my data** removes everything.
  6. Production `index.html` contains no inline scripts (CSP `script-src 'self'`), and API responses carry `Cache-Control: no-store`.
  7. `npm audit --omit=dev` is clean, no secrets in the client bundle (`grep` the build for key prefixes), and `.dev.vars` is git-ignored.
