-- Anonymous users: identity is proven by a device token, not by the username.
CREATE TABLE IF NOT EXISTS users (
  id                  TEXT PRIMARY KEY,
  username            TEXT NOT NULL,
  username_key        TEXT NOT NULL UNIQUE
                      CHECK (length(username_key) BETWEEN 3 AND 20),
  is_auto_username    INTEGER NOT NULL DEFAULT 1 CHECK (is_auto_username IN (0, 1)),
  username_changed_at TEXT,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_seen_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Device tokens and recovery codes. Only SHA-256 hashes are stored.
CREATE TABLE IF NOT EXISTS user_tokens (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  kind         TEXT NOT NULL CHECK (kind IN ('device', 'recovery')),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_used_at TEXT
);

-- At most one active (unused) recovery code per user.
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_one_recovery
  ON user_tokens(user_id) WHERE kind = 'recovery';
CREATE INDEX IF NOT EXISTS idx_user_tokens_user ON user_tokens(user_id);

CREATE TABLE IF NOT EXISTS plans (
  id                    TEXT PRIMARY KEY,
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

-- Counters for daily quotas and fixed-window rate limits.
-- scope: 'user_run' | 'ip_run' | 'global_run' | 'ip_new_user' | 'rl_*'
-- key:   user_id, salted SHA-256 of the IP (never the raw IP), or 'all'
-- day:   'YYYY-MM-DD' (Asia/Kolkata) for daily scopes, or a UTC minute/hour window key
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
