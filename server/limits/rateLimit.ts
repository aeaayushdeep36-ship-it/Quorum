import type { Env } from '../env';
import { RateLimitError } from '../errors';
import {
  type CounterScope,
  hourSpec,
  incrementCounters,
  minuteSpec,
  secondsToNextHour,
  secondsToNextMinute,
} from './counters';

export interface WindowLimit {
  scope: CounterScope;
  limit: number;
  window: 'minute' | 'hour';
}

/** Auxiliary endpoint limits from the security spec. */
export const LIMITS = {
  planGetIp: { scope: 'rl_plan_get_ip', limit: 60, window: 'minute' },
  usernameCheckIp: { scope: 'rl_username_ip', limit: 20, window: 'minute' },
  recoverIp: { scope: 'rl_recover_ip', limit: 5, window: 'minute' },
  patchMeUser: { scope: 'rl_patch_me_user', limit: 5, window: 'hour' },
} as const satisfies Record<string, WindowLimit>;

/** Fixed-window counter in D1. Throws `RateLimitError` (429 + Retry-After) when exceeded. */
export async function enforceLimit(
  env: Env,
  rule: WindowLimit,
  key: string,
  now: Date = new Date(),
): Promise<void> {
  const spec =
    rule.window === 'minute' ? minuteSpec(rule.scope, key, now) : hourSpec(rule.scope, key, now);
  const [count] = await incrementCounters(env.DB, [spec]);
  if ((count ?? 0) > rule.limit) {
    throw new RateLimitError(
      rule.window === 'minute' ? secondsToNextMinute(now) : secondsToNextHour(now),
    );
  }
}
