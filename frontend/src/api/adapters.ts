/**
 * Translates the backend's JSON contracts into the shapes the UI components already consume.
 * The components stay untouched; every difference between the two models is handled here.
 */
import type {
  AgentId,
  BudgetItem,
  ChecklistItem,
  EventPlan,
  Issue,
  PlanRequest,
  RiskLevel,
  RunStats,
  SavedPlan,
  ScheduleSlot,
  SelectableThemeId,
  Severity,
  TaskNode,
  TaskType,
  UserIdentity,
  WarRoomEvent,
} from '../shared/types';

// ---------------------------------------------------------------------------
// Backend shapes (see shared/schemas.ts on the server)
// ---------------------------------------------------------------------------

export interface ApiBudgetItem {
  category: string;
  label: string;
  amountInr: number;
  rationale?: string;
}
export interface ApiSlot {
  title: string;
  startMin: number;
  endMin: number;
  dayOffset?: number;
  venue?: string;
  owner?: string;
  category?: string;
  note?: string;
}
export interface ApiChecklistItem {
  title: string;
  dueDate: string;
  priority?: string;
  category?: string;
  owner?: string;
}
export interface ApiPlan {
  budget: { items: ApiBudgetItem[]; notes?: string };
  schedule: ApiSlot[];
  checklist: ApiChecklistItem[];
}
export interface ApiIssue {
  issueId: string;
  checkId: string;
  source: 'validator' | 'llm';
  severity: Severity;
  taskType: TaskType;
  title: string;
  detail: string;
  suggestion?: string;
}
export interface ApiTask {
  id: string;
  type: TaskType;
  title: string;
  instructions?: string;
  dependsOn: string[];
}
export interface ApiStats {
  roundsUsed: number;
  issuesCaught: number;
  issuesFixed: number;
  durationMs: number;
}
export interface ApiUser {
  username: string;
  isAutoUsername: boolean;
  createdAt: string;
}
export interface ApiPlanSummary {
  id: string;
  themeId: SelectableThemeId;
  eventType: string;
  eventDate: string;
  budgetInr: number;
  guestCount: number;
  riskLevel: RiskLevel;
  status: string;
  shareEnabled: boolean;
  createdAt: string;
}
export interface ApiStoredEvent {
  seq: number;
  round: number;
  event: string;
  agent: string | null;
  data: Record<string, unknown>;
  createdAt: string;
}
export interface ApiPlanResponse {
  meta: ApiPlanSummary & { notes: string };
  plan: ApiPlan;
  draftPlan: ApiPlan;
  events: ApiStoredEvent[];
  unresolvedRisks: ApiIssue[];
  stats: ApiStats;
  plannedBy: string;
  isOwner: boolean;
  lineage: { parentPlanId: string; parentEventType: string; deltaSummary: string } | null;
}

// ---------------------------------------------------------------------------
// Plan content
// ---------------------------------------------------------------------------

const SLOT_CATEGORIES = new Set(['setup', 'main', 'hospitality', 'logistics', 'closing']);

/** Makes labels unique: the donut and diff table key rows by category name. */
function uniqueLabels(labels: string[]): string[] {
  const seen = new Map<string, number>();
  return labels.map((label) => {
    const n = (seen.get(label) ?? 0) + 1;
    seen.set(label, n);
    return n === 1 ? label : `${label} (${n})`;
  });
}

export function adaptBudget(items: ApiBudgetItem[], guestCount: number): EventPlan['budget'] {
  const labels = uniqueLabels(items.map((i) => i.label));
  const mapped: BudgetItem[] = items.map((item, idx) => ({
    category: labels[idx] ?? item.label,
    amountInr: item.amountInr,
    notes: item.rationale ?? '',
    ...(item.category === 'contingency' ? { isContingency: true } : {}),
    ...(item.category === 'food' ? { isFood: true } : {}),
  }));
  const total = mapped.reduce((sum, i) => sum + i.amountInr, 0);
  return {
    totalAllocatedInr: total,
    perGuestInr: Math.round(total / Math.max(1, guestCount)),
    items: mapped,
  };
}

export function adaptSchedule(slots: ApiSlot[]): ScheduleSlot[] {
  return slots.map((slot, idx) => ({
    id: `s${idx + 1}`,
    title: slot.title,
    startMin: slot.startMin,
    endMin: slot.endMin,
    ...(slot.dayOffset ? { dayOffset: slot.dayOffset } : {}),
    location: slot.venue || 'Main venue',
    owner: slot.owner || 'Organizing team',
    category: (SLOT_CATEGORIES.has(slot.category ?? '')
      ? slot.category
      : 'main') as ScheduleSlot['category'],
  }));
}

export function adaptChecklist(items: ApiChecklistItem[]): ChecklistItem[] {
  return items.map((item, idx) => ({
    id: `c${idx + 1}`,
    title: item.title,
    dueDate: item.dueDate,
    category: item.category || 'General',
    priority: (['high', 'medium', 'low'].includes(item.priority ?? '')
      ? item.priority
      : 'medium') as ChecklistItem['priority'],
  }));
}

export function adaptPlan(plan: ApiPlan, guestCount: number): EventPlan {
  return {
    budget: adaptBudget(plan.budget.items, guestCount),
    schedule: adaptSchedule(plan.schedule),
    checklist: adaptChecklist(plan.checklist),
  };
}

export function adaptIssue(issue: ApiIssue): Issue {
  return {
    issueId: issue.issueId,
    checkId: issue.checkId,
    taskId: issue.taskType,
    severity: issue.severity,
    title: issue.title,
    detail: issue.suggestion ? `${issue.detail} Fix: ${issue.suggestion}` : issue.detail,
    source: issue.source === 'llm' ? 'devils_advocate' : 'validator',
  };
}

// ---------------------------------------------------------------------------
// Task graph
// ---------------------------------------------------------------------------

/** Wave number = longest dependency chain ending at the task (1-based, capped at 2 for display). */
export function adaptTasks(tasks: ApiTask[]): TaskNode[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const depth = new Map<string, number>();
  const wave = (id: string, trail: Set<string>): number => {
    const cached = depth.get(id);
    if (cached !== undefined) return cached;
    const task = byId.get(id);
    if (!task || trail.has(id)) return 1;
    trail.add(id);
    const d = 1 + Math.max(0, ...task.dependsOn.map((dep) => wave(dep, trail)));
    trail.delete(id);
    depth.set(id, d);
    return d;
  };
  return tasks.map((t) => ({
    id: t.id,
    type: t.type,
    title: t.title,
    wave: (wave(t.id, new Set()) >= 2 ? 2 : 1) as 1 | 2,
    // The graph card prints these, so show readable titles instead of raw ids.
    dependsOn: t.dependsOn.map((dep) => byId.get(dep)?.title ?? dep),
    instructions: t.instructions ?? '',
  }));
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

const TYPE_LABEL: Record<TaskType, string> = {
  budget_split: 'budget split',
  schedule: 'run sheet',
  checklist: 'checklist',
};

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function taskResultText(taskType: TaskType, data: unknown): string {
  const list = (data as { items?: unknown[] } | unknown[] | null) ?? [];
  const count = Array.isArray(list) ? list.length : (list.items?.length ?? 0);
  if (taskType === 'budget_split') return `Drafted ${plural(count, 'INR line item')}.`;
  if (taskType === 'schedule') return `Sequenced ${plural(count, 'venue block')}.`;
  return `Compiled ${plural(count, 'pre-event deliverable')}.`;
}

export interface EventContext {
  /** Maps backend task ids to task types (filled from Mastermind's message). */
  taskTypes: Map<string, TaskType>;
  taskTitles: Map<string, string>;
  /** Latest message from the Devil's Advocate, attached to the next review card. */
  pendingReviewText: string;
  /** Latest message from Workhorse, attached to the next revision card. */
  pendingWorkhorseText: string;
}

export function createEventContext(): EventContext {
  return {
    taskTypes: new Map(),
    taskTitles: new Map(),
    pendingReviewText: '',
    pendingWorkhorseText: '',
  };
}

type RawData = Record<string, unknown>;

/**
 * Converts one backend event into a War Room event. Returns null for events the feed does not
 * render (Workhorse and system chatter is folded into the cards that follow it).
 */
export function adaptEvent(
  name: string,
  data: RawData,
  seq: number,
  ctx: EventContext,
  timestamp: string = new Date().toISOString(),
): WarRoomEvent | null {
  const round = Math.max(1, Number(data.round ?? 1));
  const base = { seq, round, timestamp };

  switch (name) {
    case 'agent_start':
      return {
        ...base,
        type: 'agent_start',
        agent: data.agent as AgentId,
        label: String(data.label ?? ''),
      };

    case 'agent_message': {
      const agent = data.agent as AgentId;
      const text = String(data.text ?? '');
      if (agent === 'devils_advocate') ctx.pendingReviewText = text;
      else if (agent === 'workhorse') ctx.pendingWorkhorseText = text;
      if (agent !== 'mastermind') return null;
      const apiTasks = (data.tasks as ApiTask[] | undefined) ?? [];
      for (const t of apiTasks) {
        ctx.taskTypes.set(t.id, t.type);
        ctx.taskTitles.set(t.id, t.title);
      }
      return { ...base, type: 'agent_message', agent, text, tasks: adaptTasks(apiTasks) };
    }

    case 'task_result': {
      const taskType = data.taskType as TaskType;
      return {
        ...base,
        type: 'task_result',
        agent: 'workhorse',
        taskId: taskType,
        text: taskResultText(taskType, data.data),
      };
    }

    case 'validators': {
      const issues = ((data.issues as ApiIssue[]) ?? []).map(adaptIssue);
      return {
        ...base,
        type: 'validators',
        agent: 'validator',
        issues,
        label:
          issues.length === 0
            ? 'No deterministic issues found: math, schedule and dates all check out.'
            : `Layer 1 Deterministic Code Check caught ${plural(issues.length, 'issue')}`,
      };
    }

    case 'review': {
      const issues = ((data.issues as ApiIssue[]) ?? []).map(adaptIssue);
      const verdict = data.verdict === 'fail' ? 'fail' : 'pass';
      const text = ctx.pendingReviewText || (verdict === 'pass' ? 'No domain risks found.' : '');
      ctx.pendingReviewText = '';
      return {
        ...base,
        type: 'review',
        agent: 'devils_advocate',
        label: "Layer 2 Devil's Advocate domain audit",
        verdict,
        issues,
        text:
          verdict === 'fail' && text === ''
            ? `Flagged ${plural(issues.length, 'domain risk')} and routed failing tasks back to Workhorse.`
            : text,
      };
    }

    case 'revised': {
      const ids = (data.tasks as string[]) ?? [];
      const types = [...new Set(ids.map((id) => ctx.taskTypes.get(id)).filter(Boolean))] as TaskType[];
      const names = types.map((t) => TYPE_LABEL[t]).join(', ');
      const note = ctx.pendingWorkhorseText;
      ctx.pendingWorkhorseText = '';
      return {
        ...base,
        type: 'revised',
        agent: 'workhorse',
        revisedTasks: types,
        resolvedIssueIds: (data.resolvedIssueIds as string[]) ?? [],
        text: `Reworked the ${names || 'affected tasks'}${note ? `. ${note}` : '.'}`,
      };
    }

    case 'final': {
      const risk = data.riskLevel as RiskLevel;
      return {
        ...base,
        type: 'final',
        agent: 'system',
        label:
          risk === 'LOW'
            ? 'Plan verified and saved to Your Plans.'
            : 'Plan finalized with transparent advisory warnings.',
      };
    }

    default:
      return null;
  }
}

/** Rebuilds the Agent Log of a stored plan from its persisted event rows. */
export function adaptStoredEvents(rows: ApiStoredEvent[]): {
  events: WarRoomEvent[];
  taskGraph: TaskNode[];
} {
  const ctx = createEventContext();
  const events: WarRoomEvent[] = [];
  let taskGraph: TaskNode[] = [];
  for (const row of rows) {
    const ev = adaptEvent(row.event, { ...row.data }, events.length + 1, ctx, row.createdAt);
    if (!ev) continue;
    if (ev.type === 'agent_message' && ev.tasks) taskGraph = ev.tasks;
    events.push(ev);
  }
  return { events, taskGraph };
}

// ---------------------------------------------------------------------------
// Saved plans and identity
// ---------------------------------------------------------------------------

export function adaptUser(user: ApiUser, id = 'server'): UserIdentity {
  return {
    id,
    username: user.username,
    isAutoUsername: user.isAutoUsername,
    usernameChangedAt: null,
    createdAt: user.createdAt,
  };
}

const EMPTY_PLAN: EventPlan = {
  budget: { totalAllocatedInr: 0, perGuestInr: 0, items: [] },
  schedule: [],
  checklist: [],
};

/** A list entry: enough for "Your Plans". The full plan is fetched when it is opened. */
export function adaptSummary(summary: ApiPlanSummary, plannedBy: string): SavedPlan {
  return {
    id: summary.id,
    request: {
      themeId: summary.themeId,
      eventType: summary.eventType,
      eventDate: summary.eventDate,
      budgetInr: summary.budgetInr,
      guestCount: summary.guestCount,
      notes: '',
    },
    draftPlan: EMPTY_PLAN,
    finalPlan: EMPTY_PLAN,
    taskGraph: [],
    events: [],
    unresolvedRisks: [],
    riskLevel: summary.riskLevel,
    stats: { roundsUsed: 0, issuesCaught: 0, issuesFixed: 0, durationMs: 0 },
    shareEnabled: summary.shareEnabled,
    plannedBy,
    mode: 'live',
    createdAt: summary.createdAt,
    summaryOnly: true,
  };
}

export function adaptPlanResponse(res: ApiPlanResponse, checkedIds: string[]): SavedPlan {
  const request: PlanRequest = {
    themeId: res.meta.themeId,
    eventType: res.meta.eventType,
    eventDate: res.meta.eventDate,
    budgetInr: res.meta.budgetInr,
    guestCount: res.meta.guestCount,
    notes: res.meta.notes,
  };
  const { events, taskGraph } = adaptStoredEvents(res.events);
  const stats: RunStats = { ...res.stats };
  return {
    id: res.meta.id,
    request,
    draftPlan: adaptPlan(res.draftPlan, request.guestCount),
    finalPlan: adaptPlan(res.plan, request.guestCount),
    taskGraph,
    events,
    unresolvedRisks: res.unresolvedRisks.map(adaptIssue),
    riskLevel: res.meta.riskLevel,
    stats,
    shareEnabled: res.meta.shareEnabled,
    plannedBy: res.plannedBy,
    mode: 'live',
    createdAt: res.meta.createdAt,
    checkedChecklistIds: checkedIds,
    ...(res.lineage ? { lineage: { ...res.lineage, createdAt: res.meta.createdAt } } : {}),
  };
}
