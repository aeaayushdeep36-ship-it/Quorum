import { redeemRecoveryCode, replaceRecoveryCode } from '../db/usersRepo';
import type { Env, UserRecord } from '../env';
import { serializeDeviceCookie } from './cookies';
import { generateToken, sha256Hex, TOKEN_PATTERN } from './tokens';

/** Issues a new single-use recovery code, replacing any previous one. Returns the URL path. */
export async function issueRecoveryCode(
  env: Env,
  userId: string,
  now: Date = new Date(),
): Promise<string> {
  const code = generateToken();
  await replaceRecoveryCode(env.DB, {
    userId,
    codeHash: await sha256Hex(code),
    nowIso: now.toISOString(),
  });
  return `/recover#${code}`;
}

/**
 * Redeems a recovery code. Malformed, unknown and used codes all yield null so callers can
 * return one identical failure response.
 */
export async function redeemRecovery(
  env: Env,
  code: string,
  now: Date = new Date(),
): Promise<{ user: UserRecord; setCookie: string } | null> {
  if (!TOKEN_PATTERN.test(code)) return null;
  const newToken = generateToken();
  const user = await redeemRecoveryCode(env.DB, {
    codeHash: await sha256Hex(code),
    newTokenHash: await sha256Hex(newToken),
    nowIso: now.toISOString(),
  });
  if (!user) return null;
  return { user, setCookie: serializeDeviceCookie(newToken) };
}
