# System Architecture: EventTrio

## 1. High-Level Topology

EventTrio runs as a **single-origin, full-stack Cloudflare deployment** written in TypeScript. Hosting the static React frontend on Cloudflare Pages and the multi-agent orchestrator in Cloudflare Pages Functions (`/functions/api/*`) eliminates CORS configuration, minimizes cold-start latency, and simplifies deployment to a single `wrangler` workflow.

```mermaid
flowchart LR
  Browser["React SPA (Cloudflare Pages)"] -- "POST /api/plan (SSE) + device cookie" --> MW["Middleware: headers, origin check, identity"]
  MW --> Worker["Orchestrator (Pages Function)"]
  Worker --> MM["Mastermind LLM"]
  Worker --> WH["Workhorse LLM (Parallel Waves)"]
  Worker --> VAL["Layer 1: Deterministic Validators (TS)"]
  Worker --> DA["Layer 2: Devil's Advocate LLM"]
  Worker -- "Optional Cache/Logs" --> AIGW["Cloudflare AI Gateway"]
  AIGW --> LLM["Gemini / Claude API"]
  Worker -- "Persist Plan & Event Log" --> D1["Cloudflare D1 (SQLite)"]
  MW -- "Resolve device token -> user" --> D1
  Browser -- "GET /api/my-plans, /api/plans/:id" --> MW
```

## 2. Core Components

| Component | Runtime / Tech | Responsibility |
| :--- | :--- | :--- |
| **Frontend Client** | React + Vite + TypeScript + Tailwind | Theme picker (`data-theme`), input form, SSE stream consumer (`@microsoft/fetch-event-source`), War Room timeline, Final Plan views, Diff viewer, Your Plans list, account sheet, `.ics` & PDF exports. Sends `X-EventTrio-Client: web` on every non-GET request. |
| **Edge Middleware** | `functions/_middleware.ts` | Applies security headers to API responses, enforces same-origin/CSRF checks, resolves the device cookie to a user, refreshes cookie and `last_seen_at` at most once per day, attaches `context.data.user`. |
| **Identity Module** | `server/identity/` | Token generation and SHA-256 hashing, anonymous user creation with generated handles, username validation and claim, recovery-code issue/redeem, device revocation. |
| **API & Orchestrator** | Cloudflare Pages Functions (Workers Runtime, TypeScript) | Validates requests with Zod, enforces quotas, executes the Mastermind -> Workhorse -> Devil's Advocate loop, emits SSE events over `TransformStream`, and writes finished runs to D1. |
| **Deterministic Validators** | Pure TypeScript modules (`shared/validators.ts`) | Zero-latency, hallucination-free arithmetic, schedule overlap, per-guest sanity, and date-bound checks run before every LLM review and once more after the final revision. |
| **Persistence Layer** | Cloudflare D1 (SQLite) | Stores users, device tokens, finalized plans, Round 1 drafts (for diffing), full SSE event timelines (for replay), re-plan lineage, and usage counters. |
| **LLM Gateway (Optional)** | Cloudflare AI Gateway | Centralized logging, rate limiting, and response caching for fast, repeatable hackathon demos. |

## 3. Identity & Ownership Model

EventTrio has **no login**, but every request is attributed to an anonymous user:

- **Device token**: 32 random bytes (`crypto.getRandomValues`), base64url. Sent only as the `__Host-et_device` cookie (`HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=34560000` (400 days)). Only its SHA-256 hash is stored in `user_tokens`.
- **Username**: public, unique (case-insensitive) display name stored on `users`. Never trusted from the client; the server always derives the user from the cookie.
- **Lazy creation**: `GET` routes never create users. `POST /api/plan` calls `ensureUser()`, which creates a user with a generated handle (e.g., `marigold_otter_482`) and sets the cookie if no valid device token is present.
- **Ownership checks**: every read or write of a private resource is scoped by `user_id` in SQL (`WHERE id = ? AND user_id = ?`). Missing and not-owned resources both return `404`.
- **Recovery**: the owner can generate one active, single-use recovery code (`/recover#<code>`). Redeeming it via `POST /api/recover` creates a new device token for the same user. Generating a new code replaces the previous one.
- **Forget this device** revokes only the current device token and clears the cookie.

## 4. Multi-Agent Orchestration Engine

Rather than adopting a heavy graph framework, the orchestrator is a **plain, deterministic TypeScript async loop** (`runPlan`) that is easy to trace, debug, and explain.

### Execution Lifecycle

0. **Admission**: Resolve or create the user. Enforce rate limits and daily quotas (per user and global circuit breaker). Reject early with `429` plus `Retry-After`. Open the SSE stream and emit the first `agent_start` immediately.
1. **Input & Theme Hydration**: Parse request body with `PlanRequestSchema`. Compute `today` in `Asia/Kolkata`. Merge `themeId` domain hints (required logistics, typical budget proportions, risk focus areas) into the run context.
2. **Mastermind Phase**: Single structured LLM call returning `TaskGraphSchema`: an ordered list of tasks with `depends_on` edges and a one-line `agent_message`. Task `type` is one of `budget_split`, `schedule`, `checklist` (at most 2 tasks per type, 6 total); theme-specific focus goes into each task's `instructions`. The orchestrator validates acyclicity and dependency IDs; on failure after one retry it uses the built-in default graph (`budget_split` and `schedule` in wave 1, `checklist` depending on both in wave 2).
3. **Topological Wave Scheduler**:
   - Group tasks into waves where all dependencies of a wave are already satisfied.
   - Execute each wave with `Promise.all`, strictly capped at **max 4 concurrent outbound requests** (staying safely beneath Cloudflare Workers' 6-simultaneous-connection limit).
   - Multiple tasks of the same type are merged by the orchestrator into the single `EventPlan` shape.
   - Snapshot the completed Round 1 output as `draftPlan` for the Before/After Diff.
4. **Audit & Targeted Revision Loop (`round = 1..MAX_ROUNDS`, where `MAX_ROUNDS = 3`)**:
   - **Step A: Layer 1 Deterministic Validators.** Run pure code checks across the whole plan. Emit `validators` SSE event immediately.
   - **Step B: Layer 2 Devil's Advocate LLM.** Pass the current plan, event constraints, theme risk hints, and Layer 1 findings to Devil's Advocate. Emit `review` SSE event.
   - **Step C: Convergence Check.** Merge Layer 1 + Layer 2 issues. If zero `critical` or `warning` issues remain (only `suggestion` or empty), break the loop early.
   - **Step D: Targeted Re-Execution.** Collect the unique set of failing `taskId`s **plus every task that transitively depends on them** (their inputs changed). Re-run only those tasks via Workhorse in dependency order, passing the previous output plus the specific issues to resolve. Emit `revised` SSE event and continue.
5. **Final Validation Pass**: After the loop ends (early break or round 3's revision), run Layer 1 once more with no LLM call. Any remaining `critical` or `warning` issue becomes an unresolved risk. This guarantees the Risk Score describes the plan actually shipped, not the one before the last fix.
6. **Finalization & Persistence**: Compute `riskLevel` (`LOW` if 0 critical/warning remain, `MEDIUM` if only warnings remain, `HIGH` if any critical remains). **Await** the single D1 batch write (plan row, events, and lineage when re-planning), then emit `final` with the `planId`, so the client never receives an ID that does not exist yet. Close the stream.
7. **Deadlines**: Each LLM call has a 25-second timeout; the whole run has a 90-second deadline (`RUN_DEADLINE_MS`). If the deadline hits after a complete Round 1 draft exists, the orchestrator finalizes with the best current plan and lists the unfinished fixes as unresolved risks.

### Layer 1 Deterministic Validator Rules

| Check ID | Target Task | Rule | Severity |
| :--- | :--- | :--- | :--- |
| `BUDGET_OVERFLOW` | `budget_split` | `sum(items.amountInr) <= input.budgetInr` | `critical` |
| `BUDGET_NON_POSITIVE` | `budget_split` | Every line item is an integer with `amountInr > 0` | `critical` |
| `BUDGET_NO_CONTINGENCY` | `budget_split` | A contingency/buffer line exists and is `>= 5%` of the total | `warning` |
| `BUDGET_UNDERUSE` | `budget_split` | Plan uses `< 60%` of the stated budget without explanation | `suggestion` |
| `PER_GUEST_SANITY` | `budget_split` | Food/catering per guest falls within realistic INR bounds for the event type (flags absurdly low `< ₹40/head` when food is included, or single-category dominance `> 75%`) | `warning` |
| `SCHEDULE_OVERLAP` | `schedule` | No two exclusive venue blocks overlap (`prev.endMin <= next.startMin`) | `critical` |
| `SCHEDULE_ORDER` | `schedule` | Every slot satisfies `startMin < endMin` | `critical` |
| `SCHEDULE_DAY_BOUNDS` | `schedule` | Every slot lies within `0..1440` minutes of the event day (overnight events use an explicit `dayOffset`) | `warning` |
| `CHECKLIST_PAST_EVENT` | `checklist` | Every item `dueDate <= input.eventDate` | `critical` |
| `CHECKLIST_IN_PAST` | `checklist` | Every item `dueDate >= today` (Asia/Kolkata) | `warning` |
| `CHECKLIST_EMPTY` | `checklist` | At least 8 items, with unique titles | `warning` |

## 5. Streaming Protocol (SSE over POST)

Because native browser `EventSource` only supports `GET`, the client posts JSON to `/api/plan` using `@microsoft/fetch-event-source` and reads a `TransformStream` response:

- **Response Headers**: `Content-Type: text/event-stream`, `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`.
- **Heartbeat**: Emit `: ping\n\n` every `12,000 ms` while awaiting LLM responses so intermediate proxies never drop idle connections.
- **Stream Cleanup**: Return the `Response` immediately and run `runPlan` in `ctx.waitUntil()` wrapped in `try / catch / finally`, always clearing the heartbeat timer and closing the `WritableStreamDefaultWriter` in `finally`. Guard writes against an already-closed stream.
- **Client Disconnect**: Listen to `request.signal`; on abort, cancel in-flight LLM calls, stop scheduling new ones, **skip persistence**, and log `run_aborted`.

### SSE Event Contract

| Event Name | Payload Shape | UI Purpose |
| :--- | :--- | :--- |
| `agent_start` | `{ agent, taskId?, round, label }` | Activates agent indicator and updates progress stepper. |
| `agent_message` | `{ agent, round, text, timestamp }` | Appends a concise human-readable card to the War Room feed. |
| `task_result` | `{ taskId, round, data }` | Hydrates Budget, Schedule, or Checklist panel live as each task finishes. |
| `validators` | `{ round, issues: Issue[] }` | Displays instant "Code Check" findings before LLM review finishes. |
| `review` | `{ round, verdict: "pass" \| "fail", issues: Issue[] }` | Displays Devil's Advocate "AI Review" findings and highlights affected plan tabs. |
| `revised` | `{ round, tasks: string[], resolvedIssueIds: string[] }` | Flashes fixed sections green and updates numbers/items. |
| `final` | `{ planId, plan, draftPlan, riskLevel, unresolvedRisks, stats, shareEnabled, mode: "live" \| "demo_replay" }` | Transitions to the Final Plan Dashboard with Diff and (opt-in) share controls. |
| `error` | `{ code, message, retryable }` | Renders an inline recovery banner without wiping partial progress. |

`stats` is `{ roundsUsed, issuesCaught, issuesFixed, durationMs }`. An issue counts as *caught* the first time it appears and *fixed* when its stable `issueId` is absent from the next validation pass.

## 6. HTTP API Surface

All non-GET routes require `Content-Type: application/json`, the `X-EventTrio-Client: web` header, and a same-origin `Origin`/`Sec-Fetch-Site`. All `/api/*` responses carry `Cache-Control: no-store`.

| Method & Path | Auth | Purpose | Request / Response |
| :--- | :--- | :--- | :--- |
| `POST /api/plan` | device cookie (created if absent) | Run the 3-agent planner and stream progress | `PlanRequest` -> `text/event-stream` |
| `POST /api/replan` | owner | Re-run from an owned `planId` with updated constraints | `{ parentPlanId, overrides }` -> `text/event-stream` |
| `GET /api/me` | cookie (optional) | Current identity | `{ user: { username, isAutoUsername, createdAt } \| null }` |
| `PATCH /api/me` | user | Claim or change username (7-day cooldown) | `{ username }` -> `{ user }` or `409 USERNAME_TAKEN` |
| `GET /api/username-check?u=` | none | Availability hint only (rate limited) | `{ available: boolean, reason? }` |
| `POST /api/me/recovery` | user | Issue a new single-use recovery code (replaces the old one) | `{ recoveryPath: "/recover#<code>" }` |
| `POST /api/recover` | none | Redeem a recovery code, set device cookie | `{ code }` -> `{ user }` |
| `POST /api/me/signout` | user | "Forget this device": revoke current token and clear cookie | `204` |
| `DELETE /api/me` | user | Delete user and all data (body must echo the username) | `204` |
| `GET /api/my-plans?cursor=` | user | List the caller's plans, newest first | `{ plans: PlanSummary[], nextCursor }` |
| `GET /api/plans/:id` | owner, or anyone if `share_enabled` | Fetch a plan and its event log | `{ plan, draftPlan, events, unresolvedRisks, stats, plannedBy, isOwner }` else `404` |
| `PATCH /api/plans/:id` | owner | Toggle sharing | `{ shareEnabled }` -> `{ shareEnabled }` |
| `DELETE /api/plans/:id` | owner | Delete one plan | `204` |
| `GET /api/health` | none | Liveness for Worker and D1 binding | `{ status: "ok", d1: "connected", timestamp }` |

## 7. Cloudflare Workers Resource Budget

| Constraint | Free Plan | Workers Paid ($5/mo) | EventTrio Typical Run |
| :--- | :--- | :--- | :--- |
| Subrequests per request | 50 | 10,000 | 12–25 (1 Mastermind + 3 Workhorse + up to 3 reviews + 1–8 fixes + 3–5 D1 calls for identity, quota, and the final batch) |
| CPU execution time | 10 ms | 30 s default | ~15–40 ms (Zod parsing, JSON serialization, validators; **Paid plan required in practice**) |
| Concurrent outbound fetches | 6 | 6 | Capped at 4 in wave scheduler |
| Wall-clock duration | Unbounded while client streams | Unbounded while client streams | 20–40 s (hard deadline 90 s) |
| Post-disconnect grace (`waitUntil`) | Up to 30 s | Up to 30 s | Not relied on; persistence is awaited before `final` |
| Cron Triggers | Not available in Pages Functions | Not available in Pages Functions | Cleanup runs opportunistically (see `database.md`) |

## 8. Resilience & Schema Safety

- **Structured Output Enforcement**: Every LLM call requests strict JSON output (`response_format` / `responseMimeType: "application/json"` + schema).
- **Single Self-Healing Retry**: Every model response is parsed through Zod. On `ZodError`, the orchestrator retries that specific agent call **once**, appending the validation error summary to the prompt.
- **Graceful Degradation**: If Mastermind fails twice, use the default task graph. If Devil's Advocate Layer 2 fails twice, continue with Layer 1 findings only and add an `agent_message` saying the AI review was unavailable. If Workhorse fails on a task twice, emit `error` with `retryable: true` and keep partial progress visible.
- **Demo Fallback**: When the LLM provider is unreachable or quotas block a live run, the client may request a clearly labeled `demo_replay` of the matching recorded scenario (see PRD FR-17). Replays are served as static fixtures and never presented as live output.
- **Client Disconnect Awareness**: `request.signal` is bound to every outbound LLM call; aborted runs stop spending and are not saved.
