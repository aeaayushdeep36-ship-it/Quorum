import type { Env } from '../env';
import { QuotaExceededError, RateLimitError } from '../errors';
import {
  type CounterSpec,
  daySpec,
  hourSpec,
  incrementCounters,
  minuteSpec,
  secondsToNextHour,
  secondsToNextIstDay,
  secondsToNextMinute,
} from './counters';

export const RUN_LIMITS = {
  ipPerMinute: 8,
  userPerMinute: 3,
  userPerDay: 15,
  ipPerDay: 60,
  newUsersPerIpPerHour: 5,
  defaultGlobalDailyCap: 500,
} as const;

export function globalDailyCap(env: Env): number {
  const parsed = Number.parseInt(env.GLOBAL_DAILY_RUN_CAP ?? '', 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : RUN_LIMITS.defaultGlobalDailyCap;
}

/**
 * Counts the first run of a freshly created user against their own per-user counters,
 * so a new identity cannot get one free run beyond the per-minute and daily limits.
 */
export async function recordFirstRun(env: Env, userId: string, now: Date): Promise<void> {
  await incrementCounters(env.DB, [
    minuteSpec('rl_plan_user', userId, now),
    daySpec('user_run', userId, now),
  ]);
}

/**
 * Admission check for a plan run (`/api/plan`, `/api/replan`). Counting happens in stages so a
 * rejected request never spends a budget it could not have used:
 *
 * 1. short windows (per-minute IP and user, or the hourly new-identity throttle);
 * 2. daily per-IP and per-user quotas, only for requests that passed stage 1;
 * 3. the global circuit breaker, only for requests that passed stage 2.
 *
 * Pass `userId = null` for a caller who has no identity yet; that consumes the new-identity
 * throttle instead of the per-user counters.
 */
export async function admitRun(
  env: Env,
  args: { userId: string | null; ipHash: string; now?: Date },
): Promise<void> {
  const now = args.now ?? new Date();
  const { userId, ipHash } = args;

  const short: CounterSpec[] = [minuteSpec('rl_plan_ip', ipHash, now)];
  short.push(
    userId === null
      ? hourSpec('ip_new_user', ipHash, now)
      : minuteSpec('rl_plan_user', userId, now),
  );
  const [ipMinute = 0, second = 0] = await incrementCounters(env.DB, short);
  if (ipMinute > RUN_LIMITS.ipPerMinute) throw new RateLimitError(secondsToNextMinute(now));
  if (userId === null) {
    if (second > RUN_LIMITS.newUsersPerIpPerHour) {
      throw new RateLimitError(
        secondsToNextHour(now),
        'NEW_IDENTITY_LIMIT',
        'Too many new visitors from this network. Please try again later.',
      );
    }
  } else if (second > RUN_LIMITS.userPerMinute) {
    throw new RateLimitError(secondsToNextMinute(now));
  }

  const daily: CounterSpec[] = [daySpec('ip_run', ipHash, now)];
  if (userId !== null) daily.push(daySpec('user_run', userId, now));
  const [ipDay = 0, userDay = 0] = await incrementCounters(env.DB, daily);
  if (userDay > RUN_LIMITS.userPerDay || ipDay > RUN_LIMITS.ipPerDay) {
    throw new QuotaExceededError(secondsToNextIstDay(now), 'DAILY_QUOTA_EXCEEDED');
  }

  const [globalCount = 0] = await incrementCounters(env.DB, [daySpec('global_run', 'all', now)]);
  if (globalCount > globalDailyCap(env)) {
    throw new QuotaExceededError(secondsToNextIstDay(now), 'GLOBAL_CAP_REACHED');
  }
}
