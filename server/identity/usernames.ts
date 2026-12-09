import { validateUsername } from '../../shared/usernames';
import { isUsernameKeyTaken, updateUsername } from '../db/usersRepo';
import type { Env, UserRecord } from '../env';
import { ConflictError, isUniqueViolation, RateLimitError, ValidationError } from '../errors';

export const USERNAME_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

export type AvailabilityReason = 'INVALID_FORMAT' | 'RESERVED' | 'NOT_ALLOWED' | 'TAKEN';

/** UX hint only; the UNIQUE constraint is the real guard. */
export async function checkUsernameAvailability(
  env: Env,
  input: string,
): Promise<{ available: boolean; reason?: AvailabilityReason }> {
  const result = validateUsername(input);
  if (!result.ok) return { available: false, reason: result.reason };
  if (await isUsernameKeyTaken(env.DB, result.key)) return { available: false, reason: 'TAKEN' };
  return { available: true };
}

/** Claims or changes the caller's username. Enforces the 7-day cooldown and uniqueness. */
export async function claimUsername(
  env: Env,
  user: UserRecord,
  input: string,
  now: Date = new Date(),
): Promise<UserRecord> {
  const result = validateUsername(input);
  if (!result.ok) {
    throw new ValidationError(
      'That username is not allowed. Use 3-20 letters, digits or underscores.',
    );
  }
  if (user.usernameChangedAt) {
    const elapsed = now.getTime() - Date.parse(user.usernameChangedAt);
    if (elapsed < USERNAME_COOLDOWN_MS) {
      throw new RateLimitError(
        (USERNAME_COOLDOWN_MS - elapsed) / 1000,
        'USERNAME_COOLDOWN',
        'You can change your username once every 7 days.',
      );
    }
  }
  const nowIso = now.toISOString();
  let applied: boolean;
  try {
    applied = await updateUsername(env.DB, {
      userId: user.id,
      username: result.username,
      usernameKey: result.key,
      nowIso,
      expectedChangedAt: user.usernameChangedAt,
    });
  } catch (err) {
    if (isUniqueViolation(err, 'username_key')) {
      throw new ConflictError('USERNAME_TAKEN', 'That username is already taken.');
    }
    throw err;
  }
  if (!applied) {
    // Another change landed between our read and write; treat it like the cooldown.
    throw new RateLimitError(
      USERNAME_COOLDOWN_MS / 1000,
      'USERNAME_COOLDOWN',
      'Your username was just changed. You can change it again in 7 days.',
    );
  }
  return { ...user, username: result.username, isAutoUsername: false, usernameChangedAt: nowIso };
}
