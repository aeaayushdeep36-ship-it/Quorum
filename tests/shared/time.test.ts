import { describe, expect, it } from 'vitest';
import { addDays, addYears, daysBetween, isValidIsoDate, todayInIst } from '../../shared/time';

describe('todayInIst', () => {
  it('rolls over to the next IST day at 18:30 UTC', () => {
    expect(todayInIst(new Date('2025-06-10T18:29:59Z'))).toBe('2025-06-10');
    expect(todayInIst(new Date('2025-06-10T18:30:00Z'))).toBe('2025-06-11');
  });

  it('handles year end and leap day', () => {
    expect(todayInIst(new Date('2025-12-31T19:00:00Z'))).toBe('2026-01-01');
    expect(todayInIst(new Date('2024-02-28T20:00:00Z'))).toBe('2024-02-29');
  });
});

describe('date helpers', () => {
  it('validates real calendar dates only', () => {
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2025-02-29')).toBe(false);
    expect(isValidIsoDate('2025-13-01')).toBe(false);
    expect(isValidIsoDate('2025-6-1')).toBe(false);
    expect(isValidIsoDate('not-a-date')).toBe(false);
  });

  it('adds days and years across boundaries', () => {
    expect(addDays('2025-12-31', 1)).toBe('2026-01-01');
    expect(addDays('2025-03-01', -1)).toBe('2025-02-28');
    expect(addYears('2024-02-29', 3)).toBe('2027-02-28');
    expect(addYears('2025-06-10', 3)).toBe('2028-06-10');
  });

  it('counts days between dates', () => {
    expect(daysBetween('2025-06-10', '2025-06-13')).toBe(3);
    expect(daysBetween('2025-06-10', '2025-06-10')).toBe(0);
    expect(daysBetween('2025-06-10', '2025-06-09')).toBe(-1);
  });
});
