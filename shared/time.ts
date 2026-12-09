const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

function parts(iso: string): [number, number, number] | null {
  const m = ISO_DATE.exec(iso);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** True for a real calendar date written as YYYY-MM-DD. */
export function isValidIsoDate(iso: string): boolean {
  const p = parts(iso);
  if (!p) return false;
  const [y, mo, d] = p;
  if (y < 1970) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function toUtcMs(iso: string): number {
  const p = parts(iso);
  if (!p) throw new RangeError(`Invalid ISO date: ${iso}`);
  return Date.UTC(p[0], p[1] - 1, p[2]);
}

function fromUtcMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Calendar date in Asia/Kolkata for the given instant. */
export function todayInIst(now: Date): string {
  return fromUtcMs(now.getTime() + IST_OFFSET_MS);
}

export function addDays(iso: string, days: number): string {
  return fromUtcMs(toUtcMs(iso) + days * DAY_MS);
}

/** Adds years, clamping Feb 29 to Feb 28 on non-leap targets. */
export function addYears(iso: string, years: number): string {
  const p = parts(iso);
  if (!p) throw new RangeError(`Invalid ISO date: ${iso}`);
  const [y, mo, d] = p;
  const ty = y + years;
  const candidate = new Date(Date.UTC(ty, mo - 1, d));
  if (candidate.getUTCMonth() !== mo - 1) return fromUtcMs(Date.UTC(ty, mo - 1, 28));
  return fromUtcMs(candidate.getTime());
}

/** Whole days from `a` to `b` (positive when b is later). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / DAY_MS);
}

/** Minute-resolution UTC window key, e.g. `2025-01-31T09:05`. */
export function minuteWindowKey(now: Date): string {
  return now.toISOString().slice(0, 16);
}

/** Hour-resolution UTC window key, e.g. `2025-01-31T09`. */
export function hourWindowKey(now: Date): string {
  return now.toISOString().slice(0, 13);
}

/** `HH:MM` for a minute-of-day value (wraps nothing; callers pass 0..2880). */
export function formatMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.abs(min % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
