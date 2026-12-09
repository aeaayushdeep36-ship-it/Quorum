# Database & Persistence Specification: EventTrio

## 1. Storage Strategy

EventTrio uses **Cloudflare D1** (serverless SQLite at the edge) as its primary persistence store. D1 requires zero external database hosting, binds directly into Pages Functions via `env.DB`, and enables these high-value features:

1. **Per-Person Plan History ("Your plans")**: Every plan belongs to an anonymous `user`, identified by a secret device cookie (stored only as a hash). No login is required, yet each visitor sees only their own plans.
2. **Opt-In Shareable Links (`/plan/:id`)**: An owner can enable sharing so co-organizers and judges can reopen a plan without re-running the LLM loop.
3. **War Room Replay & Diff Audit**: Storing both the Round 1 draft (`draft_plan_json`) and the ordered SSE event log (`plan_events`) lets the plan page render the full Before/After Diff and Agent Log instantly.
4. **Re-plan Lineage**: Recording parent-child relationships (`plan_revisions`) tracks "Budget -20%" or "Guests +50" re-negotiations cleanly.
5. **Quota Accounting**: A tiny `usage_counters` table backs daily per-user, per-IP-hash, and global run caps.

## 2. Entity Relationship Overview

```mermaid
erDiagram
  users ||--o{ user_tokens : "has devices / recovery code"
  users ||--o{ plans : "owns"
  plans ||--o{ plan_events : "has ordered log"
  plans ||--o{ plan_revisions : "parent_plan_id"
  plans ||--o{ plan_revisions : "child_plan_id"

  users {
    TEXT id PK
    TEXT username
    TEXT username_key UK
    INTEGER is_auto_username
    TEXT username_changed_at
    TEXT created_at
    TEXT last_seen_at
  }

  user_tokens {
    INTEGER id PK
    TEXT user_id FK
    TEXT token_hash UK
    TEXT kind
    TEXT created_at
    TEXT last_used_at
  }

  plans {
    TEXT id PK
    TEXT user_id FK
    TEXT theme_id
    TEXT event_type
    TEXT event_date
    INTEGER budget_inr
    INTEGER guest_count
    TEXT notes
    INTEGER share_enabled
    TEXT status
    TEXT risk_level
    INTEGER rounds_used
    INTEGER issues_caught
    INTEGER issues_fixed
    TEXT draft_plan_json
    TEXT final_plan_json
    TEXT unresolved_risks_json
    TEXT created_at
    TEXT updated_at
  }

  plan_events {
    INTEGER id PK
    TEXT plan_id FK
    INTEGER seq
    INTEGER round
    TEXT event_type
    TEXT agent
    TEXT payload_json
    TEXT created_at
  }

  plan_revisions {
    INTEGER id PK
    TEXT parent_plan_id FK
    TEXT child_plan_id FK
    TEXT delta_summary
    TEXT created_at
  }

  usage_counters {
    TEXT scope PK
    TEXT key PK
    TEXT day PK
    INTEGER count
  }
```

## 3. SQL Schema (`migrations/0001_init.sql`)

D1 enforces foreign keys by default, so no `PRAGMA foreign_keys` statement is needed. If these tables were already deployed from an earlier draft, ship the changes as `0002_identity.sql` instead of editing `0001`.

```sql
-- Anonymous users: identity is proven by a device token, not by the username.
CREATE TABLE IF NOT EXISTS users (
  id                  TEXT PRIMARY KEY,                         -- crypto.randomUUID()
  username            TEXT NOT NULL,                            -- as typed/displayed
  username_key        TEXT NOT NULL UNIQUE
                      CHECK (length(username_key) BETWEEN 3 AND 20),  -- lowercased, unique
  is_auto_username    INTEGER NOT NULL DEFAULT 1 CHECK (is_auto_username IN (0, 1)),
  username_changed_at TEXT,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_seen_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Device tokens and recovery codes. Only SHA-256 hashes are stored.
CREATE TABLE IF NOT EXISTS user_tokens (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,                            -- hex SHA-256
  kind         TEXT NOT NULL CHECK (kind IN ('device', 'recovery')),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_used_at TEXT
);

-- At most one active (unused) recovery code per user.
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_one_recovery
  ON user_tokens(user_id) WHERE kind = 'recovery';
CREATE INDEX IF NOT EXISTS idx_user_tokens_user ON user_tokens(user_id);

CREATE TABLE IF NOT EXISTS plans (
  id                    TEXT PRIMARY KEY,                       -- crypto.randomUUID()
  user_id               TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  theme_id              TEXT NOT NULL CHECK (
    theme_id IN (
      'cultural', 'techfest', 'workshop', 'sports',
      'freshers', 'farewell', 'birthday', 'custom'
    )
  ),
  event_type            TEXT NOT NULL,
  event_date            TEXT NOT NULL
                        CHECK (event_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  budget_inr            INTEGER NOT NULL CHECK (budget_inr > 0),
  guest_count           INTEGER NOT NULL CHECK (guest_count > 0),
  notes                 TEXT NOT NULL DEFAULT '',
  share_enabled         INTEGER NOT NULL DEFAULT 0 CHECK (share_enabled IN (0, 1)),
  -- Only complete runs are persisted; failed or aborted runs are never saved.
  status                TEXT NOT NULL CHECK (status IN ('completed', 'completed_with_warnings')),
  risk_level            TEXT NOT NULL CHECK (risk_level IN ('LOW', 'MEDIUM', 'HIGH')),
  rounds_used           INTEGER NOT NULL DEFAULT 1 CHECK (rounds_used BETWEEN 1 AND 3),
  issues_caught         INTEGER NOT NULL DEFAULT 0,
  issues_fixed          INTEGER NOT NULL DEFAULT 0,
  draft_plan_json       TEXT NOT NULL,
  final_plan_json       TEXT NOT NULL,
  unresolved_risks_json TEXT NOT NULL DEFAULT '[]',
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS plan_events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id      TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  seq          INTEGER NOT NULL,
  round        INTEGER NOT NULL DEFAULT 0,
  event_type   TEXT NOT NULL CHECK (
    event_type IN (
      'agent_start', 'agent_message', 'task_result',
      'validators', 'review', 'revised', 'final', 'error'
    )
  ),
  agent        TEXT CHECK (agent IN ('mastermind', 'workhorse', 'devils_advocate', 'validator', 'system')),
  payload_json TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (plan_id, seq)
);

CREATE TABLE IF NOT EXISTS plan_revisions (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  child_plan_id  TEXT NOT NULL UNIQUE REFERENCES plans(id) ON DELETE CASCADE,
  delta_summary  TEXT NOT NULL,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Daily quota counters. scope: 'user_run' | 'ip_run' | 'global_run' | 'ip_new_user'.
-- key: user_id, SHA-256 of the IP (never the raw IP), or 'all'. day: 'YYYY-MM-DD' (Asia/Kolkata).
CREATE TABLE IF NOT EXISTS usage_counters (
  scope TEXT NOT NULL,
  key   TEXT NOT NULL,
  day   TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (scope, key, day)
);

CREATE INDEX IF NOT EXISTS idx_users_last_seen ON users(last_seen_at);
CREATE INDEX IF NOT EXISTS idx_plans_user_created ON plans(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_plan_events_plan_seq ON plan_events(plan_id, seq ASC);
CREATE INDEX IF NOT EXISTS idx_plan_revisions_parent ON plan_revisions(parent_plan_id);
```

## 4. JSON Column Contracts

Storing structured plan payloads as validated JSON strings keeps D1 writes fast (1 batch transaction at the end of a run instead of dozens of row inserts mid-stream):

- **`draft_plan_json` & `final_plan_json`**: Serialized `EventPlan` object (`{ budget: BudgetSplit, schedule: ScheduleSlot[], checklist: ChecklistItem[] }`). Storing both snapshots enables deterministic client-side Diff rendering without re-evaluating history.
- **`unresolved_risks_json`**: Serialized `Issue[]` array containing any remaining `warning` or `critical` items after the final validation pass.
- **`plan_events.payload_json`**: Exact JSON payload emitted during SSE streaming so the plan page replays the War Room feed with zero schema translation. Large `task_result` payloads are kept as-is; the `final` event stores only `planId` and `stats` (the plans themselves live in the `plans` row) to avoid duplicating the full plan.
- All money values are **integer INR** (no floats). All dates are `YYYY-MM-DD` strings; timestamps are UTC ISO-8601.

## 5. Write & Read Patterns

### Identity Resolution (every request with a cookie)

```ts
// token = cookie value; tokenHash = hex(SHA-256(token))
const user = await env.DB.prepare(`
  SELECT u.id, u.username, u.is_auto_username, u.created_at, u.last_seen_at
  FROM user_tokens t JOIN users u ON u.id = t.user_id
  WHERE t.token_hash = ? AND t.kind = 'device'
`).bind(tokenHash).first();
```

Update `last_seen_at` and `last_used_at` only when older than 24 hours so ordinary reads do not become writes.

### Anonymous User Creation (first `POST /api/plan`)

Create the user and its device token in one `batch`. If the generated `username_key` collides with the `UNIQUE` constraint, regenerate (up to 5 attempts). Increment `ip_new_user` for the caller's IP hash before creating.

### Username Claim

```ts
// Uniqueness is enforced by the UNIQUE constraint, never by check-then-insert.
await env.DB.prepare(`
  UPDATE users
  SET username = ?, username_key = ?, is_auto_username = 0, username_changed_at = ?
  WHERE id = ?
`).bind(username, usernameKey, nowIso, userId).run();
// On "UNIQUE constraint failed: users.username_key" -> 409 USERNAME_TAKEN
```

Enforce the 7-day cooldown by comparing `username_changed_at` before the update.

### Quota Check (before starting a run)

```ts
const row = await env.DB.prepare(`
  INSERT INTO usage_counters (scope, key, day, count) VALUES (?, ?, ?, 1)
  ON CONFLICT (scope, key, day) DO UPDATE SET count = count + 1
  RETURNING count
`).bind('user_run', userId, todayIst).first<{ count: number }>();
// If count > limit -> 429 with Retry-After
```

### End-of-Run Atomic Batch Write

Buffer SSE events in memory during `runPlan()`, then persist the `plans` row, all `plan_events` rows, and (for re-plans) the `plan_revisions` row in a **single `env.DB.batch([...])` call** that is **awaited before the `final` event is emitted**. This consumes only 1 D1 round-trip per run and guarantees no half-written plans exist and that the client never receives a `planId` that has not been saved. If the client disconnected or the run failed, skip the write entirely.

```ts
await env.DB.batch([
  env.DB.prepare(`
    INSERT INTO plans (
      id, user_id, theme_id, event_type, event_date, budget_inr, guest_count, notes,
      status, risk_level, rounds_used, issues_caught, issues_fixed,
      draft_plan_json, final_plan_json, unresolved_risks_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(/* 16 bound parameters */),
  ...bufferedEvents.map((ev, idx) =>
    env.DB.prepare(`
      INSERT INTO plan_events (plan_id, seq, round, event_type, agent, payload_json)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(planId, idx + 1, ev.round, ev.type, ev.agent, JSON.stringify(ev.payload))
  ),
  // Re-plan only:
  // env.DB.prepare(`INSERT INTO plan_revisions (parent_plan_id, child_plan_id, delta_summary) VALUES (?, ?, ?)`)
  //   .bind(parentPlanId, planId, deltaSummary),
]);
```

### Your Plans (owner list, cursor paginated)

```ts
const { results } = await env.DB.prepare(`
  SELECT id, theme_id, event_type, event_date, budget_inr, guest_count,
         risk_level, status, share_enabled, created_at
  FROM plans
  WHERE user_id = ? AND (created_at < ? OR ? IS NULL)
  ORDER BY created_at DESC
  LIMIT 51
`).bind(userId, cursorCreatedAt, cursorCreatedAt).all();
// Return the first 50; the presence of a 51st row yields nextCursor.
```

### Plan Read (`GET /api/plans/:id`): owner or shared only

```ts
const [planRes, eventsRes] = await env.DB.batch([
  env.DB.prepare(`
    SELECT p.*, u.username AS planned_by
    FROM plans p JOIN users u ON u.id = p.user_id
    WHERE p.id = ? AND (p.share_enabled = 1 OR p.user_id = ?)
  `).bind(planId, viewerUserId ?? ''),
  env.DB.prepare(`
    SELECT e.seq, e.round, e.event_type, e.agent, e.payload_json, e.created_at
    FROM plan_events e JOIN plans p ON p.id = e.plan_id
    WHERE e.plan_id = ? AND (p.share_enabled = 1 OR p.user_id = ?)
    ORDER BY e.seq ASC
  `).bind(planId, viewerUserId ?? ''),
]);
// No row -> 404 (same response whether the plan is missing or private).
```

### Owner Mutations

```ts
// Toggle sharing
env.DB.prepare(`UPDATE plans SET share_enabled = ?, updated_at = ? WHERE id = ? AND user_id = ?`)
// Delete a plan (events and lineage cascade)
env.DB.prepare(`DELETE FROM plans WHERE id = ? AND user_id = ?`)
// Delete all my data (tokens, plans, events, lineage cascade)
env.DB.prepare(`DELETE FROM users WHERE id = ?`)
```

Check `meta.changes` on each result; `0` means not found or not owned and returns `404`.

### Recovery Redemption

In one `batch`: look up the code hash (`kind = 'recovery'`), insert a new `device` token row for that `user_id`, and delete the recovery row. If the lookup finds nothing, return the generic failure response.

## 6. Size Limits, Retention & Migrations

- **Payload Size Guard**: Typical `plans` row is `15–40 KB`; well within D1's per-row limit (2 MB). Truncate `notes` to 500 chars and cap string lengths in Zod before persisting.
- **Retention**: Users with `last_seen_at` older than 12 months are deleted together with their data via `ON DELETE CASCADE`. Pages Functions do not support Cron Triggers, so run bounded cleanup **opportunistically** on ~1% of `POST /api/plan` requests (inside `ctx.waitUntil`), or from a tiny separate cron Worker bound to the same D1 database:

  ```sql
  DELETE FROM users WHERE id IN (
    SELECT id FROM users
    WHERE last_seen_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-365 days') LIMIT 100
  );
  DELETE FROM usage_counters WHERE day < date('now', '+5 hours', '+30 minutes', '-7 days');
  ```

- **Backups**: Use D1 Time Travel for point-in-time recovery during and after the event; note that deletions requested by users age out of Time Travel history on Cloudflare's retention schedule.
- **Wrangler Binding (`wrangler.toml`)**:
  ```toml
  [[d1_databases]]
  binding = "DB"
  database_name = "eventtrio-db"
  database_id = "<your-d1-database-id>"
  migrations_dir = "migrations"
  ```
- **Migration Commands**:
  - Local dev: `npx wrangler d1 migrations apply eventtrio-db --local`
  - Production: `npx wrangler d1 migrations apply eventtrio-db --remote`
- **Testing**: Run repository tests against a local D1 via `@cloudflare/vitest-pool-workers`, covering uniqueness races on `username_key`, ownership scoping (`user A` can never read or delete `user B`'s plan), cascade deletes, and the single-active-recovery-code index.
