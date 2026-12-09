const RESERVED_USERNAMES = new Set([
  'admin',
  'root',
  'support',
  'claude',
  'eventtrio',
  'quorum',
  'mastermind',
  'workhorse',
  'devils_advocate',
  'system',
  'null',
  'undefined',
  'api',
  'plan',
  'plans',
  'recover',
]);

const BLOCKED_TERMS = ['abuse', 'spam', 'phish'];

const ADJECTIVES = [
  'marigold',
  'saffron',
  'cobalt',
  'vermilion',
  'emerald',
  'terracotta',
  'velvet',
  'monsoon',
  'amber',
  'cedar',
];

const NOUNS = [
  'otter',
  'heron',
  'sparrow',
  'falcon',
  'lotus',
  'lantern',
  'compass',
  'prism',
  'banyan',
  'kestrel',
];

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateUsername(raw: string): {
  valid: boolean;
  normalized: string;
  reason?: string;
} {
  const normalized = normalizeUsername(raw);
  if (normalized.length < 3 || normalized.length > 20) {
    return {
      valid: false,
      normalized,
      reason: 'Use 3 to 20 characters (letters, digits, or underscores).',
    };
  }
  if (!/^[a-z0-9_]{3,20}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      reason: 'Only lowercase letters, numbers, and underscores are allowed.',
    };
  }
  if (/^___|___$|___/.test(normalized)) {
    return {
      valid: false,
      normalized,
      reason: 'Avoid three or more consecutive underscores.',
    };
  }
  if (RESERVED_USERNAMES.has(normalized)) {
    return {
      valid: false,
      normalized,
      reason: 'That handle is reserved by Quorum.',
    };
  }
  if (BLOCKED_TERMS.some((term) => normalized.includes(term))) {
    return {
      valid: false,
      normalized,
      reason: 'Choose a different display handle.',
    };
  }
  return { valid: true, normalized };
}

export function generateAutoHandle(seed?: number): string {
  const r1 = seed !== undefined ? Math.abs(seed) : Math.floor(Math.random() * 10000);
  const adj = ADJECTIVES[r1 % ADJECTIVES.length];
  const noun = NOUNS[Math.floor(r1 / 7) % NOUNS.length];
  const num = 100 + ((r1 * 37) % 899);
  return `${adj}_${noun}_${num}`;
}
