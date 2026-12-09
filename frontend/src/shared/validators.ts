import { diffDays, formatMinutes } from './time';
import type { EventPlan, Issue, PlanRequest, RiskLevel } from './types';

function formatInrSimple(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

/**
 * Pure Layer 1 Deterministic Validators matching architecture.md §4.
 * Runs synchronously with zero LLM calls and produces stable issueIds.
 */
export function runDeterministicValidators(
  plan: EventPlan,
  request: PlanRequest,
  todayIso: string,
): Issue[] {
  const issues: Issue[] = [];
  const items = plan.budget.items;

  // 1. BUDGET_NON_POSITIVE
  items.forEach((item, idx) => {
    if (!Number.isInteger(item.amountInr) || item.amountInr <= 0) {
      issues.push({
        issueId: `BUDGET_NON_POSITIVE:budget_split:${idx}`,
        checkId: 'BUDGET_NON_POSITIVE',
        taskId: 'budget_split',
        severity: 'critical',
        title: `Invalid line item amount in "${item.category}"`,
        detail: `Every budget line must be a positive integer INR amount (got ${item.amountInr}).`,
        source: 'validator',
      });
    }
  });

  const computedTotal = items.reduce((acc, it) => acc + it.amountInr, 0);

  // 2. BUDGET_OVERFLOW
  if (computedTotal > request.budgetInr) {
    const overBy = computedTotal - request.budgetInr;
    const pct = Math.round((overBy / request.budgetInr) * 100);
    issues.push({
      issueId: 'BUDGET_OVERFLOW:budget_split:total',
      checkId: 'BUDGET_OVERFLOW',
      taskId: 'budget_split',
      severity: 'critical',
      title: `Budget overflows cap by ${formatInrSimple(overBy)} (+${pct}%)`,
      detail: `Allocated ${formatInrSimple(computedTotal)} exceeds the hard cap of ${formatInrSimple(request.budgetInr)}.`,
      source: 'validator',
    });
  }

  // 3. BUDGET_NO_CONTINGENCY
  const contingencyItem = items.find(
    (it) =>
      it.isContingency ||
      /contingency|buffer|emergency|reserve/i.test(it.category),
  );
  const minContingency = Math.floor(request.budgetInr * 0.05);
  if (!contingencyItem || contingencyItem.amountInr < minContingency) {
    issues.push({
      issueId: 'BUDGET_NO_CONTINGENCY:budget_split:buffer',
      checkId: 'BUDGET_NO_CONTINGENCY',
      taskId: 'budget_split',
      severity: 'warning',
      title: 'Missing at least 5% contingency buffer',
      detail: `Reserve at least ${formatInrSimple(minContingency)} (5% of budget) for vendor overages or weather shifts.`,
      source: 'validator',
    });
  }

  // 4. BUDGET_UNDERUSE
  if (computedTotal > 0 && computedTotal < request.budgetInr * 0.6) {
    const pctUsed = Math.round((computedTotal / request.budgetInr) * 100);
    issues.push({
      issueId: 'BUDGET_UNDERUSE:budget_split:underuse',
      checkId: 'BUDGET_UNDERUSE',
      taskId: 'budget_split',
      severity: 'suggestion',
      title: `Only ${pctUsed}% of stated budget is allocated`,
      detail: 'Consider reinvesting unused capacity into guest experience or contingency.',
      source: 'validator',
    });
  }

  // 5. PER_GUEST_SANITY
  const foodItem = items.find(
    (it) =>
      it.isFood ||
      /food|catering|snack|refreshment|dinner|lunch|meal|tea/i.test(it.category),
  );
  if (foodItem && request.guestCount > 0) {
    const foodPerGuest = Math.floor(foodItem.amountInr / request.guestCount);
    if (foodPerGuest < 40) {
      issues.push({
        issueId: 'PER_GUEST_SANITY:budget_split:food',
        checkId: 'PER_GUEST_SANITY',
        taskId: 'budget_split',
        severity: 'warning',
        title: `Food allocation too low (${formatInrSimple(foodPerGuest)}/guest)`,
        detail: `Allocated ${formatInrSimple(foodItem.amountInr)} across ${request.guestCount} guests falls below ₹40/head feasibility.`,
        source: 'validator',
      });
    }
  }
  const dominantItem = items.find(
    (it) => computedTotal > 0 && it.amountInr / computedTotal > 0.75,
  );
  if (dominantItem) {
    issues.push({
      issueId: `PER_GUEST_SANITY:budget_split:dominance`,
      checkId: 'PER_GUEST_SANITY',
      taskId: 'budget_split',
      severity: 'warning',
      title: `Single category "${dominantItem.category}" exceeds 75% of spend`,
      detail: 'Rebalance allocations so production, hospitality, and safety are not starved.',
      source: 'validator',
    });
  }

  // 6. SCHEDULE_ORDER & 7. SCHEDULE_DAY_BOUNDS
  const slots = plan.schedule;
  slots.forEach((slot) => {
    if (slot.startMin >= slot.endMin) {
      issues.push({
        issueId: `SCHEDULE_ORDER:schedule:${slot.id}`,
        checkId: 'SCHEDULE_ORDER',
        taskId: 'schedule',
        severity: 'critical',
        title: `Invalid time order in "${slot.title}"`,
        detail: `Start time (${formatMinutes(slot.startMin)}) must be earlier than end time (${formatMinutes(slot.endMin)}).`,
        source: 'validator',
      });
    }
    const hasOffset = (slot.dayOffset ?? 0) > 0;
    if (!hasOffset && (slot.startMin < 0 || slot.endMin > 1440)) {
      issues.push({
        issueId: `SCHEDULE_DAY_BOUNDS:schedule:${slot.id}`,
        checkId: 'SCHEDULE_DAY_BOUNDS',
        taskId: 'schedule',
        severity: 'warning',
        title: `"${slot.title}" extends past midnight without overnight day offset`,
        detail: 'Explicitly tag overnight slots with a day offset so volunteer shifts align.',
        source: 'validator',
      });
    }
  });

  // 8. SCHEDULE_OVERLAP
  const sortedSlots = [...slots].sort((a, b) => {
    const aAbs = (a.dayOffset ?? 0) * 1440 + a.startMin;
    const bAbs = (b.dayOffset ?? 0) * 1440 + b.startMin;
    return aAbs - bAbs;
  });
  for (let i = 1; i < sortedSlots.length; i++) {
    const prev = sortedSlots[i - 1];
    const curr = sortedSlots[i];
    const prevEnd = (prev.dayOffset ?? 0) * 1440 + prev.endMin;
    const currStart = (curr.dayOffset ?? 0) * 1440 + curr.startMin;
    if (prevEnd > currStart) {
      const overlapMins = prevEnd - currStart;
      issues.push({
        issueId: `SCHEDULE_OVERLAP:schedule:${prev.id}-${curr.id}`,
        checkId: 'SCHEDULE_OVERLAP',
        taskId: 'schedule',
        severity: 'critical',
        title: `Schedule overlap (${overlapMins} min): "${prev.title}" & "${curr.title}"`,
        detail: `"${prev.title}" ends at ${formatMinutes(prev.endMin, prev.dayOffset)} while "${curr.title}" starts at ${formatMinutes(curr.startMin, curr.dayOffset)}.`,
        source: 'validator',
      });
    }
  }

  // 9. CHECKLIST_PAST_EVENT & 10. CHECKLIST_IN_PAST
  const checklist = plan.checklist;
  checklist.forEach((item) => {
    if (diffDays(item.dueDate, request.eventDate) > 0) {
      issues.push({
        issueId: `CHECKLIST_PAST_EVENT:checklist:${item.id}`,
        checkId: 'CHECKLIST_PAST_EVENT',
        taskId: 'checklist',
        severity: 'critical',
        title: `Checklist task due after event date: "${item.title}"`,
        detail: `Due ${item.dueDate} is after event date ${request.eventDate}.`,
        source: 'validator',
      });
    }
    if (diffDays(item.dueDate, todayIso) < 0) {
      issues.push({
        issueId: `CHECKLIST_IN_PAST:checklist:${item.id}`,
        checkId: 'CHECKLIST_IN_PAST',
        taskId: 'checklist',
        severity: 'warning',
        title: `Checklist deadline is in the past: "${item.title}"`,
        detail: `Due ${item.dueDate} is earlier than today (${todayIso} IST).`,
        source: 'validator',
      });
    }
  });

  // 11. CHECKLIST_EMPTY (at least 8 items, unique titles)
  const uniqueTitles = new Set(checklist.map((c) => c.title.trim().toLowerCase()));
  if (checklist.length < 8 || uniqueTitles.size < checklist.length) {
    issues.push({
      issueId: 'CHECKLIST_EMPTY:checklist:count',
      checkId: 'CHECKLIST_EMPTY',
      taskId: 'checklist',
      severity: 'warning',
      title:
        checklist.length < 8
          ? `Checklist has only ${checklist.length} tasks (minimum 8 required)`
          : 'Duplicate checklist titles detected',
      detail: 'Expand operational checklist to at least 8 distinct, dated pre-event deliverables.',
      source: 'validator',
    });
  }

  return issues;
}

export function computeRiskLevel(unresolvedIssues: Issue[]): RiskLevel {
  if (unresolvedIssues.some((i) => i.severity === 'critical')) {
    return 'HIGH';
  }
  if (unresolvedIssues.some((i) => i.severity === 'warning')) {
    return 'MEDIUM';
  }
  return 'LOW';
}
