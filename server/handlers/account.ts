import { DeleteMeSchema, PatchMeSchema, RecoverRequestSchema } from '../../shared/schemas';
import { normalizeUsername } from '../../shared/usernames';
import { deleteUser, revokeDeviceToken } from '../db/usersRepo';
import type { HandlerContext, UserRecord } from '../env';
import { AppError, UnauthorizedError, ValidationError } from '../errors';
import { jsonResponse, noContent, parseWith, readJsonBody } from '../http';
import { serializeClearedCookie } from '../identity/cookies';
import { issueRecoveryCode, redeemRecovery } from '../identity/recovery';
import { checkUsernameAvailability, claimUsername } from '../identity/usernames';
import { hashIp } from '../limits/counters';
import { enforceLimit, LIMITS } from '../limits/rateLimit';

export function requireUser(ctx: HandlerContext): UserRecord {
  if (!ctx.data.user) throw new UnauthorizedError();
  return ctx.data.user;
}

function publicUser(user: UserRecord): {
  username: string;
  isAutoUsername: boolean;
  createdAt: string;
} {
  return {
    username: user.username,
    isAutoUsername: user.isAutoUsername,
    createdAt: user.createdAt,
  };
}

export function handleGetMe(ctx: HandlerContext): Response {
  const user = ctx.data.user;
  return jsonResponse({ user: user ? publicUser(user) : null });
}

export async function handlePatchMe(
  ctx: HandlerContext,
  now: Date = new Date(),
): Promise<Response> {
  const user = requireUser(ctx);
  await enforceLimit(ctx.env, LIMITS.patchMeUser, user.id, now);
  const body = parseWith(PatchMeSchema, await readJsonBody(ctx.request));
  const updated = await claimUsername(ctx.env, user, body.username, now);
  return jsonResponse({ user: publicUser(updated) });
}

export async function handleDeleteMe(ctx: HandlerContext): Promise<Response> {
  const user = requireUser(ctx);
  const body = parseWith(DeleteMeSchema, await readJsonBody(ctx.request));
  if (normalizeUsername(body.confirmUsername) !== normalizeUsername(user.username)) {
    throw new ValidationError('Type your username exactly to confirm deleting all your data.');
  }
  await deleteUser(ctx.env.DB, user.id);
  ctx.data.setCookie = serializeClearedCookie();
  return noContent();
}

export async function handleSignout(ctx: HandlerContext): Promise<Response> {
  const { user, tokenHash } = ctx.data;
  if (user && tokenHash) await revokeDeviceToken(ctx.env.DB, user.id, tokenHash);
  ctx.data.setCookie = serializeClearedCookie();
  return noContent();
}

export async function handleIssueRecovery(
  ctx: HandlerContext,
  now: Date = new Date(),
): Promise<Response> {
  const user = requireUser(ctx);
  const recoveryPath = await issueRecoveryCode(ctx.env, user.id, now);
  return jsonResponse({ recoveryPath });
}

const INVALID_RECOVERY = (): AppError =>
  new AppError(
    400,
    'INVALID_RECOVERY_CODE',
    'This recovery link is invalid or has already been used.',
  );

export async function handleRecover(
  ctx: HandlerContext,
  now: Date = new Date(),
): Promise<Response> {
  await enforceLimit(ctx.env, LIMITS.recoverIp, await hashIp(ctx.request, ctx.env), now);

  let code: string;
  try {
    code = parseWith(RecoverRequestSchema, await readJsonBody(ctx.request)).code;
  } catch (err) {
    // Malformed bodies get the same answer as unknown or used codes.
    if (err instanceof ValidationError) throw INVALID_RECOVERY();
    throw err;
  }
  const redeemed = await redeemRecovery(ctx.env, code, now);
  if (!redeemed) throw INVALID_RECOVERY();
  ctx.data.setCookie = redeemed.setCookie;
  return jsonResponse({ user: publicUser(redeemed.user) });
}

export async function handleUsernameCheck(
  ctx: HandlerContext,
  now: Date = new Date(),
): Promise<Response> {
  await enforceLimit(ctx.env, LIMITS.usernameCheckIp, await hashIp(ctx.request, ctx.env), now);
  const raw = new URL(ctx.request.url).searchParams.get('u') ?? '';
  if (raw.length > 64) return jsonResponse({ available: false, reason: 'INVALID_FORMAT' });
  return jsonResponse(await checkUsernameAvailability(ctx.env, raw));
}
