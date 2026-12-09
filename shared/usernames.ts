export const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

export const RESERVED_USERNAMES: ReadonlySet<string> = new Set([
  'admin',
  'root',
  'support',
  'claude',
  'eventtrio',
  'mastermind',
  'workhorse',
  'devils_advocate',
  'system',
  'null',
  'undefined',
]);

// Basic blocklist, matched against whole underscore/digit separated tokens to avoid
// false positives inside innocent words.
const BLOCKED_TOKENS: ReadonlySet<string> = new Set([
  'fuck',
  'fucker',
  'shit',
  'bitch',
  'asshole',
  'bastard',
  'dick',
  'cock',
  'pussy',
  'slut',
  'whore',
  'cunt',
  'nigger',
  'nigga',
  'rape',
  'rapist',
  'porn',
  'sex',
  'nazi',
  'chutiya',
  'madarchod',
  'behenchod',
  'bhosdike',
  'gandu',
  'harami',
]);

export type UsernameRejection = 'INVALID_FORMAT' | 'RESERVED' | 'NOT_ALLOWED';

export type UsernameResult =
  | { ok: true; username: string; key: string }
  | { ok: false; reason: UsernameRejection };

export function normalizeUsername(input: string): string {
  return input.trim().toLowerCase();
}

export function validateUsername(input: string): UsernameResult {
  const key = normalizeUsername(input);
  if (!USERNAME_PATTERN.test(key)) return { ok: false, reason: 'INVALID_FORMAT' };
  if (/^_{3,}/.test(key) || /_{3,}$/.test(key)) return { ok: false, reason: 'INVALID_FORMAT' };
  if (RESERVED_USERNAMES.has(key)) return { ok: false, reason: 'RESERVED' };
  const tokens = key.split(/[_0-9]+/).filter(Boolean);
  if (tokens.some((t) => BLOCKED_TOKENS.has(t))) return { ok: false, reason: 'NOT_ALLOWED' };
  return { ok: true, username: key, key };
}

const ADJECTIVES = [
  'marigold',
  'saffron',
  'cobalt',
  'emerald',
  'crimson',
  'amber',
  'indigo',
  'coral',
  'jasmine',
  'copper',
  'velvet',
  'sunny',
  'lively',
  'breezy',
  'bright',
  'zesty',
] as const;

const ANIMALS = [
  'otter',
  'falcon',
  'tiger',
  'koala',
  'heron',
  'lynx',
  'panda',
  'gecko',
  'mynah',
  'dolphin',
  'bison',
  'ibis',
  'macaw',
  'newt',
  'yak',
  'crane',
] as const;

/**
 * Builds a handle like `marigold_otter_482`. `randomInt(n)` must return an integer in [0, n).
 * Max length is 8 + 1 + 7 + 1 + 3 = 20.
 */
export function generateAutoUsername(randomInt: (maxExclusive: number) => number): string {
  const adjective = ADJECTIVES[randomInt(ADJECTIVES.length)] ?? 'sunny';
  const animal = ANIMALS[randomInt(ANIMALS.length)] ?? 'otter';
  const digits = String(100 + randomInt(900));
  return `${adjective}_${animal}_${digits}`;
}
