import { generateAutoUsername } from '../../shared/usernames';
import { createUserWithDevice, findUserByDeviceTokenHash, touchUser } from '../db/usersRepo';
import type { Env, UserRecord } from '../env';
import { DatabaseError, isUniqueViolation } from '../errors';
import { readDeviceToken, serializeDeviceCookie } from './cookies';
import { generateToken, secureRandomInt, sha256Hex } from './tokens';

const REFRESH_AFTER_MS = 24 * 60 * 60 * 1000;
const MAX_HANDLE_ATTEMPTS = 5;

export interface ResolvedIdentity {
  user: UserRecord;
  tokenHash: string;
  /** Present when the device cookie should be re-issued (at most once per 24 hours). */
  setCookie?: string;
}

/** Resolves the caller from the device cookie. Never throws on a missing or unknown cookie. */
export async function resolveUser(
  request: Request,
  env: Env,
  now: Date = new Date(),
): Promise<ResolvedIdentity | null> {
  const token = readDeviceToken(request);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const found = await findUserByDeviceTokenHash(env.DB, tokenHash);
  if (!found) return null;

  const stale =
    found.tokenLastUsedAt === null ||
    now.getTime() - Date.parse(found.tokenLastUsedAt) > REFRESH_AFTER_MS;
  if (!stale) return { user: found.user, tokenHash };

  await touchUser(env.DB, found.user.id, tokenHash, now.toISOString());
  return { user: found.user, tokenHash, setCookie: serializeDeviceCookie(token) };
}

/**
 * Creates an anonymous user with a generated handle and a fresh device token.
 * Only `POST /api/plan` may call this. Retries on a handle collision.
 */
export async function createAnonymousUser(
  env: Env,
  now: Date = new Date(),
): Promise<{ user: UserRecord; setCookie: string; tokenHash: string }> {
  const token = generateToken();
  const tokenHash = await sha256Hex(token);
  for (let attempt = 0; attempt < MAX_HANDLE_ATTEMPTS; attempt++) {
    const username = generateAutoUsername(secureRandomInt);
    try {
      const user = await createUserWithDevice(env.DB, {
        userId: crypto.randomUUID(),
        username,
        usernameKey: username,
        tokenHash,
        nowIso: now.toISOString(),
      });
      return { user, setCookie: serializeDeviceCookie(token), tokenHash };
    } catch (err) {
      if (!isUniqueViolation(err, 'username_key')) throw err;
    }
  }
  throw new DatabaseError();
}
