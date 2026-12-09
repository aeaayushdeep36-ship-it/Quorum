import { describe, expect, it } from 'vitest';
import type { EventPlan } from '../../shared/schemas';
import { fnv1a } from '../../shared/text';
import { computeRiskLevel, runValidators } from '../../shared/validators';
import { goodPlan, planInput, TODAY } from '../helpers/fixtures';

const input = planInput();
const ctx = {
  budgetInr: input.budgetInr,
  guestCount: input.guestCount,
  eventDate: input.eventDate,
  todayIso: TODAY,
};

function ids(plan: EventPlan, c = ctx): string[] {
  return runValidators(plan, c).map((i) => i.issueId);
}

describe('Layer 1 validators', () => {
  it('passes a sound plan with no issues', () => {
    expect(runValidators(goodPlan(), ctx)).toEqual([]);
  });

  it('is deterministic and does not read the clock', () => {
    expect(runValidators(goodPlan(), ctx)).toEqual(runValidators(goodPlan(), ctx));
  });

  describe('budget', () => {
    it('BUDGET_OVERFLOW is critical when items exceed the budget', () => {
      const plan = goodPlan();
      plan.budget.items[0]!.amountInr = 30_000;
      const issue = runValidators(plan, ctx).find((i) => i.checkId === 'BUDGET_OVERFLOW');
      expect(issue?.severity).toBe('critical');
      expect(issue?.issueId).toBe('BUDGET_OVERFLOW:budget_split:total');
    });

    it('allows a total that exactly equals the budget', () => {
      const plan = goodPlan();
      plan.budget.items[0]!.amountInr = 14_000;
      expect(ids(plan)).not.toContain('BUDGET_OVERFLOW:budget_split:total');
    });

    it('BUDGET_NON_POSITIVE flags zero and negative lines', () => {
      const plan = goodPlan();
      plan.budget.items[1]!.amountInr = 0;
      plan.budget.items[2]!.amountInr = -5;
      const found = runValidators(plan, ctx).filter((i) => i.checkId === 'BUDGET_NON_POSITIVE');
      expect(found.map((i) => i.issueId)).toEqual([
        'BUDGET_NON_POSITIVE:budget_split:1',
        'BUDGET_NON_POSITIVE:budget_split:2',
      ]);
      expect(found.every((i) => i.severity === 'critical')).toBe(true);
    });

    it('BUDGET_NO_CONTINGENCY flags a missing line and a line under 5%', () => {
      const missing = goodPlan();
      missing.budget.items = missing.budget.items.filter((i) => i.category !== 'contingency');
      expect(ids(missing)).toContain('BUDGET_NO_CONTINGENCY:budget_split:contingency');

      const small = goodPlan();
      small.budget.items[4]!.amountInr = 1_000; // 1000 / 43000 < 5%
      expect(ids(small)).toContain('BUDGET_NO_CONTINGENCY:budget_split:contingency');

      const exact = goodPlan();
      exact.budget.items = [
        { category: 'food', label: 'Food', amountInr: 19_000, rationale: '' },
        { category: 'venue', label: 'Venue', amountInr: 20_000, rationale: '' },
        { category: 'contingency', label: 'Buffer', amountInr: 2_000, rationale: '' },
      ]; // 2000 / 41000 < 5% -> flagged
      expect(ids(exact)).toContain('BUDGET_NO_CONTINGENCY:budget_split:contingency');
      exact.budget.items[2]!.amountInr = 2_100; // 2100 / 41100 > 5%
      expect(ids(exact)).not.toContain('BUDGET_NO_CONTINGENCY:budget_split:contingency');
    });

    it('BUDGET_UNDERUSE is a suggestion only when unexplained', () => {
      const plan = goodPlan();
      plan.budget.items = [
        { category: 'food', label: 'Food', amountInr: 12_000, rationale: '' },
        { category: 'venue', label: 'Venue', amountInr: 8_000, rationale: '' },
        { category: 'contingency', label: 'Buffer', amountInr: 2_000, rationale: '' },
      ]; // 22,000 < 60% of 50,000
      const issue = runValidators(plan, ctx).find((i) => i.checkId === 'BUDGET_UNDERUSE');
      expect(issue?.severity).toBe('suggestion');
      plan.budget.notes = 'Holding a reserve for sponsorship shortfalls.';
      expect(ids(plan)).not.toContain('BUDGET_UNDERUSE:budget_split:total');
    });

    it('PER_GUEST_SANITY flags food under 40 per head and single-category dominance', () => {
      const plan = goodPlan();
      plan.budget.items[1]!.amountInr = 9_000; // 36/head for 250 guests
      expect(ids(plan)).toContain('PER_GUEST_SANITY:budget_split:food_low');

      const dominant = goodPlan();
      dominant.budget.items = [
        { category: 'sound_lights', label: 'Band', amountInr: 40_000, rationale: '' },
        { category: 'food', label: 'Food', amountInr: 10_000, rationale: '' },
        { category: 'contingency', label: 'Buffer', amountInr: 2_000, rationale: '' },
      ];
      dominant.budget.items[0]!.amountInr = 38_000; // 38k/50k = 76%
      expect(ids(dominant)).toContain('PER_GUEST_SANITY:budget_split:dominant_sound_lights');
    });

    it('does not flag food when exactly 40 per head', () => {
      const plan = goodPlan();
      plan.budget.items[1]!.amountInr = 10_000; // exactly 40 * 250
      expect(ids(plan)).not.toContain('PER_GUEST_SANITY:budget_split:food_low');
    });
  });

  describe('schedule', () => {
    const slot = (title: string, startMin: number, endMin: number, extra = {}) => ({
      title,
      startMin,
      endMin,
      dayOffset: 0,
      venue: 'Main stage',
      exclusive: true,
      note: '',
      owner: '',
      category: 'main' as const,
      ...extra,
    });

    it('SCHEDULE_OVERLAP flags overlapping exclusive blocks in the same venue', () => {
      const plan = goodPlan();
      plan.schedule = [slot('A', 600, 700), slot('B', 650, 750)];
      const issue = runValidators(plan, ctx).find((i) => i.checkId === 'SCHEDULE_OVERLAP');
      expect(issue?.severity).toBe('critical');
      expect(issue?.issueId).toBe('SCHEDULE_OVERLAP:schedule:0-1');
    });

    it('allows back-to-back slots, different venues and non-exclusive slots', () => {
      const plan = goodPlan();
      plan.schedule = [
        slot('A', 600, 700),
        slot('B', 700, 800),
        slot('C', 650, 750, { venue: 'Hall 2' }),
        slot('D', 610, 690, { exclusive: false }),
      ];
      expect(ids(plan).filter((i) => i.startsWith('SCHEDULE_OVERLAP'))).toEqual([]);
    });

    it('detects overlap against a long earlier block (not only neighbours)', () => {
      const plan = goodPlan();
      plan.schedule = [slot('Long', 600, 900), slot('Mid', 650, 700), slot('Late', 800, 850)];
      const found = ids(plan).filter((i) => i.startsWith('SCHEDULE_OVERLAP'));
      expect(found).toHaveLength(2);
    });

    it('treats dayOffset as a separate day', () => {
      const plan = goodPlan();
      plan.schedule = [slot('Night', 1320, 1440), slot('Next day', 0, 120, { dayOffset: 1 })];
      expect(ids(plan).filter((i) => i.startsWith('SCHEDULE_'))).toEqual([]);
    });

    it('SCHEDULE_ORDER flags start >= end', () => {
      const plan = goodPlan();
      plan.schedule = [slot('Bad', 700, 700)];
      expect(ids(plan)).toContain('SCHEDULE_ORDER:schedule:0');
    });

    it('SCHEDULE_DAY_BOUNDS is a warning for minutes outside 0..1440', () => {
      const plan = goodPlan();
      plan.schedule = [slot('Late', 1400, 1500)];
      const issue = runValidators(plan, ctx).find((i) => i.checkId === 'SCHEDULE_DAY_BOUNDS');
      expect(issue?.severity).toBe('warning');
    });
  });

  describe('checklist', () => {
    it('CHECKLIST_PAST_EVENT is critical for items due after the event', () => {
      const plan = goodPlan();
      plan.checklist[0]!.dueDate = '2025-07-26';
      const issue = runValidators(plan, ctx).find((i) => i.checkId === 'CHECKLIST_PAST_EVENT');
      expect(issue?.severity).toBe('critical');
      plan.checklist[0]!.dueDate = '2025-07-25';
      expect(ids(plan)).not.toContain('CHECKLIST_PAST_EVENT:checklist:0');
    });

    it('CHECKLIST_IN_PAST warns for items due before today, not today itself', () => {
      const plan = goodPlan();
      plan.checklist[0]!.dueDate = '2025-06-09';
      plan.checklist[1]!.dueDate = TODAY;
      const found = ids(plan).filter((i) => i.startsWith('CHECKLIST_IN_PAST'));
      expect(found).toEqual(['CHECKLIST_IN_PAST:checklist:0']);
    });

    it('CHECKLIST_EMPTY flags fewer than 8 items and duplicate titles', () => {
      const short = goodPlan();
      short.checklist = short.checklist.slice(0, 7);
      expect(ids(short)).toContain('CHECKLIST_EMPTY:checklist:count');

      const dup = goodPlan();
      dup.checklist[1]!.title = ' task 1 ';
      expect(ids(dup)).toContain(`CHECKLIST_EMPTY:checklist:dup:${fnv1a('task 1')}`);
    });
  });

  it('boundary: the same plan is judged against the IST date passed in', () => {
    const plan = goodPlan();
    plan.checklist[0]!.dueDate = '2025-06-10';
    expect(ids(plan, { ...ctx, todayIso: '2025-06-10' })).not.toContain(
      'CHECKLIST_IN_PAST:checklist:0',
    );
    expect(ids(plan, { ...ctx, todayIso: '2025-06-11' })).toContain(
      'CHECKLIST_IN_PAST:checklist:0',
    );
  });

  it('maps task types to task ids when provided', () => {
    const plan = goodPlan();
    plan.budget.items[0]!.amountInr = 60_000;
    const issue = runValidators(plan, { ...ctx, taskIdFor: () => 'budget_a' }).find(
      (i) => i.checkId === 'BUDGET_OVERFLOW',
    );
    expect(issue?.taskId).toBe('budget_a');
    expect(issue?.issueId).toBe('BUDGET_OVERFLOW:budget_a:total');
  });

  it('only checks sections that are present', () => {
    expect(runValidators({}, ctx)).toEqual([]);
  });
});

describe('computeRiskLevel', () => {
  it('is HIGH with a critical, MEDIUM with only warnings, LOW otherwise', () => {
    expect(computeRiskLevel([{ severity: 'warning' }, { severity: 'critical' }])).toBe('HIGH');
    expect(computeRiskLevel([{ severity: 'warning' }])).toBe('MEDIUM');
    expect(computeRiskLevel([{ severity: 'suggestion' }])).toBe('LOW');
    expect(computeRiskLevel([])).toBe('LOW');
  });
});
