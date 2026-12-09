import { hourWindowKey, minuteWindowKey, todayInIst } from '../../shared/time';
import type { Env } from '../env';
import { sha256Hex } from '../identity/tokens';

export type CounterScope =
  | 'user_run'
  | 'ip_run'
  | 'global_run'
  | 'ip_new_user'
  | 'rl_plan_ip'
  | 'rl_plan_user'
  | 'rl_plan_get_ip'
  | 'rl_username_ip'
  | 'rl_recover_ip'
  | 'rl_patch_me_user';

export interface CounterSpec {
  scope: CounterScope;
  key: string;
  /** Window key stored in `usage_counters.day`. */
  window: string;
}

const UPSERT = `INSERT INTO usage_counters (scope, key, day, count) VALUES (?, ?, ?, 1)
  ON CONFLICT (scope, key, day) DO UPDATE SET count = count + 1
  RETURNING count`;

/** Increments every counter in one D1 round trip and returns the new counts in order. */
export async function incrementCounters(
  db: D1Database,
  specs: readonly CounterSpec[],
): Promise<number[]> {
  const results = await db.batch<{ count: number }>(
    specs.map((s) => db.prepare(UPSERT).bind(s.scope, s.key, s.window)),
  );
  return results.map((r) => r.results[0]?.count ?? Number.POSITIVE_INFINITY);
}

export function minuteSpec(scope: CounterScope, key: string, now: Date): CounterSpec {
  return { scope, key, window: minuteWindowKey(now) };
}

export function hourSpec(scope: CounterScope, key: string, now: Date): CounterSpec {
  return { scope, key, window: hourWindowKey(now) };
}

export function daySpec(scope: CounterScope, key: string, now: Date): CounterSpec {
  return { scope, key, window: todayInIst(now) };
}

export function secondsToNextMinute(now: Date): number {
  return 60 - now.getUTCSeconds();
}

export function secondsToNextHour(now: Date): number {
  return 3600 - (now.getUTCMinutes() * 60 + now.getUTCSeconds());
}

/** Seconds until the next midnight in Asia/Kolkata. */
export function secondsToNextIstDay(now: Date): number {
  const shifted = new Date(now.getTime() + 5.5 * 3600 * 1000);
  const elapsed =
    shifted.getUTCHours() * 3600 + shifted.getUTCMinutes() * 60 + shifted.getUTCSeconds();
  return 86_400 - elapsed;
}

/**
 * Collapses an IPv6 address to its /64 network so a client rotating addresses inside its own
 * prefix cannot get a fresh rate-limit bucket per request. IPv4 and unknown values pass through.
 */
export function normalizeIp(ip: string): string {
  if (!ip.includes(':')) return ip;
  const lower = ip.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped?.[1]) return mapped[1];

  const [head = '', tail = ''] = lower.split('::');
  const headGroups = head === '' ? [] : head.split(':');
  const tailGroups = lower.includes('::') && tail !== '' ? tail.split(':') : [];
  const missing = lower.includes('::') ? 8 - headGroups.length - tailGroups.length : 0;
  const groups = [...headGroups, ...Array<string>(Math.max(0, missing)).fill('0'), ...tailGroups];
  const prefix = groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '') || '0');
  return `${prefix.join(':')}::/64`;
}

/**
 * Salted SHA-256 of the caller's network address. The raw IP is never stored or logged. When no
 * `IP_HASH_SALT` is configured the API key is used as the salt so stored hashes are never plain.
 */
export async function hashIp(request: Request, env: Env): Promise<string> {
  const ip = normalizeIp(request.headers.get('CF-Connecting-IP') ?? 'unknown');
  const salt = env.IP_HASH_SALT || env.GEMINI_API_KEY || '';
  return sha256Hex(`${salt}:${ip}`);
}
