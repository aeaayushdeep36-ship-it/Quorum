import type { UserRecord } from '../env';

interface UserRow {
  id: string;
  username: string;
  is_auto_username: number;
  username_changed_at: string | null;
  created_at: string;
  last_seen_at: string;
}

const USER_COLUMNS =
  'u.id, u.username, u.is_auto_username, u.username_changed_at, u.created_at, u.last_seen_at';

function mapUser(row: UserRow): UserRecord {
  return {
    id: row.id,
    username: row.username,
    isAutoUsername: row.is_auto_username === 1,
    usernameChangedAt: row.username_changed_at,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
  };
}

export async function findUserByDeviceTokenHash(
  db: D1Database,
  tokenHash: string,
): Promise<{ user: UserRecord; tokenLastUsedAt: string | null } | null> {
  const row = await db
    .prepare(
      `SELECT ${USER_COLUMNS}, t.last_used_at AS token_last_used_at
       FROM user_tokens t JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = ? AND t.kind = 'device'`,
    )
    .bind(tokenHash)
    .first<UserRow & { token_last_used_at: string | null }>();
  if (!row) return null;
  return { user: mapUser(row), tokenLastUsedAt: row.token_last_used_at };
}

/** Creates the user and its first device token atomically. Throws on a `username_key` collision. */
export async function createUserWithDevice(
  db: D1Database,
  args: {
    userId: string;
    username: string;
    usernameKey: string;
    tokenHash: string;
    nowIso: string;
  },
): Promise<UserRecord> {
  await db.batch([
    db
      .prepare(
        `INSERT INTO users (id, username, username_key, is_auto_username, created_at, last_seen_at)
         VALUES (?, ?, ?, 1, ?, ?)`,
      )
      .bind(args.userId, args.username, args.usernameKey, args.nowIso, args.nowIso),
    db
      .prepare(
        `INSERT INTO user_tokens (user_id, token_hash, kind, created_at, last_used_at)
         VALUES (?, ?, 'device', ?, ?)`,
      )
      .bind(args.userId, args.tokenHash, args.nowIso, args.nowIso),
  ]);
  return {
    id: args.userId,
    username: args.username,
    isAutoUsername: true,
    usernameChangedAt: null,
    createdAt: args.nowIso,
    lastSeenAt: args.nowIso,
  };
}

export async function touchUser(
  db: D1Database,
  userId: string,
  tokenHash: string,
  nowIso: string,
): Promise<void> {
  await db.batch([
    db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').bind(nowIso, userId),
    db
      .prepare('UPDATE user_tokens SET last_used_at = ? WHERE token_hash = ? AND user_id = ?')
      .bind(nowIso, tokenHash, userId),
  ]);
}

/**
 * Uniqueness is enforced by the UNIQUE constraint; callers map the violation to 409.
 * The update is conditional on `username_changed_at` still matching what the caller read, so
 * two concurrent changes cannot both pass the cooldown check. Returns false when it lost the race.
 */
export async function updateUsername(
  db: D1Database,
  args: {
    userId: string;
    username: string;
    usernameKey: string;
    nowIso: string;
    expectedChangedAt: string | null;
  },
): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE users
       SET username = ?, username_key = ?, is_auto_username = 0, username_changed_at = ?
       WHERE id = ? AND username_changed_at IS ?`,
    )
    .bind(args.username, args.usernameKey, args.nowIso, args.userId, args.expectedChangedAt)
    .run();
  return res.meta.changes > 0;
}

export async function isUsernameKeyTaken(db: D1Database, usernameKey: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS taken FROM users WHERE username_key = ?')
    .bind(usernameKey)
    .first<{ taken: number }>();
  return row !== null;
}

export async function revokeDeviceToken(
  db: D1Database,
  userId: string,
  tokenHash: string,
): Promise<void> {
  await db
    .prepare("DELETE FROM user_tokens WHERE token_hash = ? AND user_id = ? AND kind = 'device'")
    .bind(tokenHash, userId)
    .run();
}

/** Deletes the user; tokens, plans, events and lineage cascade. */
export async function deleteUser(db: D1Database, userId: string): Promise<void> {
  await db.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();
}

/** Replaces any existing recovery code for the user. */
export async function replaceRecoveryCode(
  db: D1Database,
  args: { userId: string; codeHash: string; nowIso: string },
): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM user_tokens WHERE user_id = ? AND kind = 'recovery'").bind(args.userId),
    db
      .prepare(
        `INSERT INTO user_tokens (user_id, token_hash, kind, created_at) VALUES (?, ?, 'recovery', ?)`,
      )
      .bind(args.userId, args.codeHash, args.nowIso),
  ]);
}

/**
 * Atomically trades a recovery code for a new device token. Returns null when the code is
 * unknown or already used. Runs as one batch (single transaction) so a code works once.
 */
export async function redeemRecoveryCode(
  db: D1Database,
  args: { codeHash: string; newTokenHash: string; nowIso: string },
): Promise<UserRecord | null> {
  const [inserted, selected] = await db.batch([
    db
      .prepare(
        `INSERT INTO user_tokens (user_id, token_hash, kind, created_at, last_used_at)
         SELECT user_id, ?, 'device', ?, ? FROM user_tokens
         WHERE token_hash = ? AND kind = 'recovery'`,
      )
      .bind(args.newTokenHash, args.nowIso, args.nowIso, args.codeHash),
    db
      .prepare(
        `SELECT ${USER_COLUMNS} FROM user_tokens t JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = ? AND t.kind = 'device'`,
      )
      .bind(args.newTokenHash),
    db
      .prepare("DELETE FROM user_tokens WHERE token_hash = ? AND kind = 'recovery'")
      .bind(args.codeHash),
  ]);
  if (!inserted || inserted.meta.changes === 0) return null;
  const row = (selected?.results as UserRow[] | undefined)?.[0];
  return row ? mapUser(row) : null;
}
