const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function todayInIst(nowMs: number = Date.now()): string {
  const ist = new Date(nowMs + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isIsoDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function diffDays(targetIso: string, baseIso: string): number {
  const toUtcMs = (iso: string): number => {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtcMs(targetIso) - toUtcMs(baseIso)) / 86_400_000);
}

export function formatMinutes(totalMin: number, dayOffset: number = 0): string {
  const normalized = ((totalMin % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const min = normalized % 60;
  const h12 = h24 % 12 || 12;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const dayTag = dayOffset > 0 ? ` (+${dayOffset}d)` : '';
  return `${h12}:${String(min).padStart(2, '0')} ${period}${dayTag}`;
}

export function formatDateHuman(isoDate: string): string {
  if (!isIsoDateString(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  return `${d} ${months[m - 1]} ${y}`;
}

export function formatRelativeTime(isoTimestamp: string, nowMs: number = Date.now()): string {
  const deltaSec = Math.max(0, Math.floor((nowMs - new Date(isoTimestamp).getTime()) / 1000));
  if (deltaSec < 60) return 'Just now';
  if (deltaSec < 3600) return `${Math.floor(deltaSec / 60)}m ago`;
  if (deltaSec < 86400) return `${Math.floor(deltaSec / 3600)}h ago`;
  const days = Math.floor(deltaSec / 86400);
  return days === 1 ? 'Yesterday' : `${days}d ago`;
}

export function validateEventDate(
  eventDate: string,
  todayIso: string = todayInIst(),
): { valid: boolean; reason?: string } {
  if (!isIsoDateString(eventDate)) {
    return { valid: false, reason: 'Choose a valid calendar date.' };
  }
  const delta = diffDays(eventDate, todayIso);
  if (delta < 0) {
    return { valid: false, reason: 'Event date must be today or later (IST).' };
  }
  if (delta > 365 * 3) {
    return { valid: false, reason: 'Event date must be within the next 3 years.' };
  }
  return { valid: true };
}
