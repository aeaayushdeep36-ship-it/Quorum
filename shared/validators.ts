import {
  CONTINGENCY_MIN_PERCENT,
  MAX_CATEGORY_SHARE_PERCENT,
  MIN_CHECKLIST_ITEMS,
  MIN_FOOD_PER_GUEST_INR,
  UNDERUSE_PERCENT,
} from './constants';
import type {
  BudgetSplit,
  ChecklistItem,
  Issue,
  PartialPlan,
  RiskLevel,
  ScheduleSlot,
  Severity,
  TaskType,
} from './schemas';
import { fnv1a, formatInr } from './text';
import { formatMinutes } from './time';

export interface ValidatorContext {
  budgetInr: number;
  guestCount: number;
  /** Event date, YYYY-MM-DD. */
  eventDate: string;
  /** Today in Asia/Kolkata, YYYY-MM-DD. Always passed in; validators never read the clock. */
  todayIso: string;
  /** Maps a task type to the id of the graph task that owns it. Defaults to the type itself. */
  taskIdFor?: (type: TaskType) => string;
}

type IssueDraft = {
  checkId: string;
  severity: Severity;
  taskType: TaskType;
  key: string;
  title: string;
  detail: string;
  suggestion?: string;
};

/** Runs every Layer 1 check for the parts of the plan that are present. Pure and deterministic. */
export function runValidators(plan: PartialPlan, ctx: ValidatorContext): Issue[] {
  const taskIdFor = ctx.taskIdFor ?? ((t: TaskType): string => t);
  const drafts: IssueDraft[] = [];
  if (plan.budget) drafts.push(...checkBudget(plan.budget, ctx));
  if (plan.schedule) drafts.push(...checkSchedule(plan.schedule));
  if (plan.checklist) drafts.push(...checkChecklist(plan.checklist, ctx));
  return drafts.map((d) => {
    const taskId = taskIdFor(d.taskType);
    const issue: Issue = {
      issueId: `${d.checkId}:${taskId}:${d.key}`,
      checkId: d.checkId,
      source: 'validator',
      severity: d.severity,
      taskType: d.taskType,
      taskId,
      title: d.title,
      detail: d.detail,
    };
    if (d.suggestion !== undefined) issue.suggestion = d.suggestion;
    return issue;
  });
}

function checkBudget(budget: BudgetSplit, ctx: ValidatorContext): IssueDraft[] {
  const out: IssueDraft[] = [];
  const taskType: TaskType = 'budget_split';
  const items = budget.items;
  const total = items.reduce((sum, i) => sum + i.amountInr, 0);

  items.forEach((item, idx) => {
    if (!Number.isInteger(item.amountInr) || item.amountInr <= 0) {
      out.push({
        checkId: 'BUDGET_NON_POSITIVE',
        severity: 'critical',
        taskType,
        key: String(idx),
        title: 'Budget line is not a positive whole amount',
        detail: `"${item.label}" has amount ${item.amountInr}; every line must be a positive integer in INR.`,
        suggestion: 'Give every line item a positive whole-rupee amount.',
      });
    }
  });

  if (total > ctx.budgetInr) {
    out.push({
      checkId: 'BUDGET_OVERFLOW',
      severity: 'critical',
      taskType,
      key: 'total',
      title: 'Budget exceeds the stated total',
      detail: `Line items add up to ${formatInr(total)} but the budget is ${formatInr(ctx.budgetInr)} (over by ${formatInr(total - ctx.budgetInr)}).`,
      suggestion: `Reduce line items so the total is at most ${formatInr(ctx.budgetInr)}.`,
    });
  }

  const contingency = items
    .filter((i) => i.category === 'contingency' && i.amountInr > 0)
    .reduce((sum, i) => sum + i.amountInr, 0);
  if (contingency === 0) {
    out.push({
      checkId: 'BUDGET_NO_CONTINGENCY',
      severity: 'warning',
      taskType,
      key: 'contingency',
      title: 'No contingency line',
      detail: `The budget has no contingency/buffer line. Reserve at least ${CONTINGENCY_MIN_PERCENT}% for surprises.`,
      suggestion: `Add a "contingency" line of at least ${CONTINGENCY_MIN_PERCENT}% of the total.`,
    });
  } else if (total > 0 && contingency * 100 < total * CONTINGENCY_MIN_PERCENT) {
    out.push({
      checkId: 'BUDGET_NO_CONTINGENCY',
      severity: 'warning',
      taskType,
      key: 'contingency',
      title: 'Contingency line is too small',
      detail: `Contingency is ${formatInr(contingency)} of ${formatInr(total)}; at least ${CONTINGENCY_MIN_PERCENT}% is expected.`,
      suggestion: `Raise contingency to at least ${CONTINGENCY_MIN_PERCENT}% of the total.`,
    });
  }

  if (total * 100 < ctx.budgetInr * UNDERUSE_PERCENT && budget.notes.trim() === '') {
    out.push({
      checkId: 'BUDGET_UNDERUSE',
      severity: 'suggestion',
      taskType,
      key: 'total',
      title: 'Plan uses little of the budget',
      detail: `Only ${formatInr(total)} of ${formatInr(ctx.budgetInr)} is allocated and no explanation is given.`,
      suggestion: 'Allocate the remainder or explain why it is held back.',
    });
  }

  const food = items
    .filter((i) => i.category === 'food' && i.amountInr > 0)
    .reduce((sum, i) => sum + i.amountInr, 0);
  if (food > 0 && ctx.guestCount > 0 && food < MIN_FOOD_PER_GUEST_INR * ctx.guestCount) {
    out.push({
      checkId: 'PER_GUEST_SANITY',
      severity: 'warning',
      taskType,
      key: 'food_low',
      title: 'Food budget per guest is unrealistically low',
      detail: `${formatInr(food)} for ${ctx.guestCount} guests is about ${formatInr(Math.floor(food / ctx.guestCount))} per head; below ${formatInr(MIN_FOOD_PER_GUEST_INR)}.`,
      suggestion: `Budget at least ${formatInr(MIN_FOOD_PER_GUEST_INR)} per guest for food.`,
    });
  }
  if (total > 0) {
    const byCategory = new Map<string, number>();
    for (const i of items) {
      if (i.amountInr > 0)
        byCategory.set(i.category, (byCategory.get(i.category) ?? 0) + i.amountInr);
    }
    for (const [category, amount] of byCategory) {
      if (amount * 100 > total * MAX_CATEGORY_SHARE_PERCENT) {
        out.push({
          checkId: 'PER_GUEST_SANITY',
          severity: 'warning',
          taskType,
          key: `dominant_${category}`,
          title: 'One category dominates the budget',
          detail: `"${category}" takes ${formatInr(amount)} of ${formatInr(total)}, more than ${MAX_CATEGORY_SHARE_PERCENT}%.`,
          suggestion: 'Spread spending across the categories the event needs.',
        });
      }
    }
  }
  return out;
}

function checkSchedule(slots: readonly ScheduleSlot[]): IssueDraft[] {
  const out: IssueDraft[] = [];
  const taskType: TaskType = 'schedule';
  const absStart = (s: ScheduleSlot): number => s.dayOffset * 1440 + s.startMin;
  const absEnd = (s: ScheduleSlot): number => s.dayOffset * 1440 + s.endMin;

  slots.forEach((s, idx) => {
    if (s.startMin >= s.endMin) {
      out.push({
        checkId: 'SCHEDULE_ORDER',
        severity: 'critical',
        taskType,
        key: String(idx),
        title: 'Slot ends before it starts',
        detail: `"${s.title}" runs ${formatMinutes(s.startMin)} to ${formatMinutes(s.endMin)}.`,
        suggestion: 'Make the start time earlier than the end time.',
      });
    }
    if (s.startMin < 0 || s.endMin > 1440) {
      out.push({
        checkId: 'SCHEDULE_DAY_BOUNDS',
        severity: 'warning',
        taskType,
        key: String(idx),
        title: 'Slot falls outside the event day',
        detail: `"${s.title}" is at ${formatMinutes(s.startMin)}-${formatMinutes(s.endMin)}, outside 00:00-24:00. Use dayOffset for overnight events.`,
        suggestion: 'Keep minutes within 0..1440 and use dayOffset for later days.',
      });
    }
  });

  const byVenue = new Map<string, { slot: ScheduleSlot; idx: number }[]>();
  slots.forEach((slot, idx) => {
    if (!slot.exclusive || slot.startMin >= slot.endMin) return;
    const venue = slot.venue.trim().toLowerCase();
    const list = byVenue.get(venue) ?? [];
    list.push({ slot, idx });
    byVenue.set(venue, list);
  });
  for (const list of byVenue.values()) {
    list.sort((a, b) => absStart(a.slot) - absStart(b.slot) || a.idx - b.idx);
    let holder: { slot: ScheduleSlot; idx: number } | undefined;
    for (const cur of list) {
      if (holder && absStart(cur.slot) < absEnd(holder.slot)) {
        const [a, b] = holder.idx < cur.idx ? [holder, cur] : [cur, holder];
        out.push({
          checkId: 'SCHEDULE_OVERLAP',
          severity: 'critical',
          taskType,
          key: `${a.idx}-${b.idx}`,
          title: 'Schedule slots overlap',
          detail: `"${a.slot.title}" (${formatMinutes(a.slot.startMin)}-${formatMinutes(a.slot.endMin)}) overlaps "${b.slot.title}" (${formatMinutes(b.slot.startMin)}-${formatMinutes(b.slot.endMin)}) at ${cur.slot.venue}.`,
          suggestion: 'Move one slot so the venue is free, or mark one as non-exclusive.',
        });
      }
      if (!holder || absEnd(cur.slot) > absEnd(holder.slot)) holder = cur;
    }
  }
  return out;
}

function checkChecklist(items: readonly ChecklistItem[], ctx: ValidatorContext): IssueDraft[] {
  const out: IssueDraft[] = [];
  const taskType: TaskType = 'checklist';

  items.forEach((item, idx) => {
    if (item.dueDate > ctx.eventDate) {
      out.push({
        checkId: 'CHECKLIST_PAST_EVENT',
        severity: 'critical',
        taskType,
        key: String(idx),
        title: 'Checklist item is due after the event',
        detail: `"${item.title}" is due ${item.dueDate}, after the event on ${ctx.eventDate}.`,
        suggestion: `Set a due date on or before ${ctx.eventDate}.`,
      });
    }
    if (item.dueDate < ctx.todayIso) {
      out.push({
        checkId: 'CHECKLIST_IN_PAST',
        severity: 'warning',
        taskType,
        key: String(idx),
        title: 'Checklist item is due in the past',
        detail: `"${item.title}" is due ${item.dueDate}, before today (${ctx.todayIso}).`,
        suggestion: `Set a due date between ${ctx.todayIso} and ${ctx.eventDate}.`,
      });
    }
  });

  if (items.length < MIN_CHECKLIST_ITEMS) {
    out.push({
      checkId: 'CHECKLIST_EMPTY',
      severity: 'warning',
      taskType,
      key: 'count',
      title: 'Checklist is too short',
      detail: `The checklist has ${items.length} items; at least ${MIN_CHECKLIST_ITEMS} are expected.`,
      suggestion: `Add items until there are at least ${MIN_CHECKLIST_ITEMS} distinct tasks.`,
    });
  }
  const seen = new Set<string>();
  const reported = new Set<string>();
  for (const item of items) {
    const norm = item.title.trim().toLowerCase();
    if (seen.has(norm) && !reported.has(norm)) {
      reported.add(norm);
      out.push({
        checkId: 'CHECKLIST_EMPTY',
        severity: 'warning',
        taskType,
        key: `dup:${fnv1a(norm)}`,
        title: 'Duplicate checklist title',
        detail: `"${item.title}" appears more than once.`,
        suggestion: 'Make every checklist title unique.',
      });
    }
    seen.add(norm);
  }
  return out;
}

export function isActionable(issue: Pick<Issue, 'severity'>): boolean {
  return issue.severity === 'critical' || issue.severity === 'warning';
}

/** `HIGH` if any critical remains, `MEDIUM` if only warnings remain, otherwise `LOW`. */
export function computeRiskLevel(unresolved: readonly Pick<Issue, 'severity'>[]): RiskLevel {
  if (unresolved.some((i) => i.severity === 'critical')) return 'HIGH';
  if (unresolved.some((i) => i.severity === 'warning')) return 'MEDIUM';
  return 'LOW';
}
