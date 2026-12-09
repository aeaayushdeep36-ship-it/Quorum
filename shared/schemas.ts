import { z } from 'zod';
import {
  AGENTS,
  BUDGET_CATEGORIES,
  MAX_TASKS,
  SLOT_CATEGORIES,
  TASK_TYPES,
  THEME_IDS,
} from './constants';
import { validateTaskGraph } from './taskGraph';
import { sanitizeText } from './text';
import { addYears, isValidIsoDate } from './time';

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

/** Sanitizes (control/bidi chars stripped, trimmed) and then bounds the length. */
const cleanText = (min: number, max: number) =>
  z
    .string()
    .max(max * 4)
    .transform(sanitizeText)
    .pipe(z.string().min(min).max(max));

const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isValidIsoDate, 'Not a real calendar date');

export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const PlanIdSchema = z.string().regex(UUID_V4);
export const CursorSchema = z
  .string()
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);

export const ThemeIdSchema = z.enum(THEME_IDS);
export const TaskTypeSchema = z.enum(TASK_TYPES);
export const AgentSchema = z.enum(AGENTS);
export const SeveritySchema = z.enum(['critical', 'warning', 'suggestion']);
export const RiskLevelSchema = z.enum(['LOW', 'MEDIUM', 'HIGH']);

export type ThemeIdValue = z.infer<typeof ThemeIdSchema>;
export type TaskType = z.infer<typeof TaskTypeSchema>;
export type Agent = z.infer<typeof AgentSchema>;
export type Severity = z.infer<typeof SeveritySchema>;
export type RiskLevel = z.infer<typeof RiskLevelSchema>;

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

const planRequestShape = {
  themeId: ThemeIdSchema,
  eventType: cleanText(2, 60),
  eventDate: IsoDateSchema,
  budgetInr: z.number().int().min(1_000).max(50_000_000),
  guestCount: z.number().int().min(1).max(10_000),
  notes: cleanText(0, 500).default(''),
};
const notesOverride = cleanText(0, 500);

export const PlanRequestBaseSchema = z.strictObject(planRequestShape);
export type PlanInput = z.infer<typeof PlanRequestBaseSchema>;

function dateWindowIssue(date: string, todayIso: string): string | null {
  if (date < todayIso) return 'eventDate must be today or later (Asia/Kolkata).';
  if (date > addYears(todayIso, 3)) return 'eventDate must be within 3 years.';
  return null;
}

/** Request schema with the date window anchored to `todayIso` (Asia/Kolkata). */
export function makePlanRequestSchema(todayIso: string) {
  return PlanRequestBaseSchema.superRefine((v, ctx) => {
    const problem = dateWindowIssue(v.eventDate, todayIso);
    if (problem) ctx.addIssue({ code: 'custom', path: ['eventDate'], message: problem });
  });
}

export const ReplanOverridesSchema = z
  .strictObject({
    budgetInr: planRequestShape.budgetInr.optional(),
    guestCount: planRequestShape.guestCount.optional(),
    eventDate: IsoDateSchema.optional(),
    notes: notesOverride.optional(),
  })
  .refine(
    (o) => Object.values(o).some((v) => v !== undefined),
    'At least one override is required.',
  );
export type ReplanOverrides = z.infer<typeof ReplanOverridesSchema>;

export function makeReplanRequestSchema(todayIso: string) {
  return z
    .strictObject({ parentPlanId: PlanIdSchema, overrides: ReplanOverridesSchema })
    .superRefine((v, ctx) => {
      if (v.overrides.eventDate === undefined) return;
      const problem = dateWindowIssue(v.overrides.eventDate, todayIso);
      if (problem) {
        ctx.addIssue({ code: 'custom', path: ['overrides', 'eventDate'], message: problem });
      }
    });
}

export const PatchMeSchema = z.strictObject({ username: z.string().min(1).max(40) });
export const DeleteMeSchema = z.strictObject({ confirmUsername: z.string().min(1).max(40) });
export const RecoverRequestSchema = z.strictObject({ code: z.string().min(1).max(128) });
export const PatchPlanSchema = z.strictObject({ shareEnabled: z.boolean() });

// ---------------------------------------------------------------------------
// Plan content (also the LLM output contracts)
// ---------------------------------------------------------------------------

export const BudgetItemSchema = z.object({
  category: z.enum(BUDGET_CATEGORIES),
  label: cleanText(1, 80),
  // Wide integer range on purpose: Layer 1 reports non-positive items instead of a parse error.
  amountInr: z.number().int().min(-1_000_000_000).max(1_000_000_000),
  rationale: cleanText(0, 160).default(''),
});

export const BudgetSplitSchema = z.object({
  items: z.array(BudgetItemSchema).min(1).max(30),
  notes: cleanText(0, 300).default(''),
});

export const ScheduleSlotSchema = z.object({
  title: cleanText(1, 80),
  startMin: z.number().int().min(-1440).max(4320),
  endMin: z.number().int().min(-1440).max(4320),
  dayOffset: z.number().int().min(0).max(2).default(0),
  venue: cleanText(1, 60).default('Main venue'),
  exclusive: z.boolean().default(true),
  note: cleanText(0, 160).default(''),
  owner: cleanText(0, 40).default(''),
  category: z.enum(SLOT_CATEGORIES).catch('main'),
});
export const ScheduleSchema = z.array(ScheduleSlotSchema).min(1).max(40);

export const ChecklistItemSchema = z.object({
  title: cleanText(1, 100),
  dueDate: IsoDateSchema,
  priority: z.enum(['high', 'medium', 'low']).default('medium'),
  owner: cleanText(0, 40).default(''),
  category: cleanText(0, 30).default('General'),
});
export const ChecklistSchema = z.array(ChecklistItemSchema).min(1).max(40);

export const EventPlanSchema = z.object({
  budget: BudgetSplitSchema,
  schedule: ScheduleSchema,
  checklist: ChecklistSchema,
});

export type BudgetItem = z.infer<typeof BudgetItemSchema>;
export type BudgetSplit = z.infer<typeof BudgetSplitSchema>;
export type ScheduleSlot = z.infer<typeof ScheduleSlotSchema>;
export type ChecklistItem = z.infer<typeof ChecklistItemSchema>;
export type EventPlan = z.infer<typeof EventPlanSchema>;
export type PartialPlan = Partial<EventPlan>;

// ---------------------------------------------------------------------------
// Agent outputs
// ---------------------------------------------------------------------------

const agentMessage = cleanText(0, 240).default('');

export const TaskSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]{1,32}$/),
  type: TaskTypeSchema,
  title: cleanText(1, 80),
  depends_on: z
    .array(z.string().regex(/^[a-z0-9_]{1,32}$/))
    .max(5)
    .default([]),
  instructions: cleanText(1, 600),
});
export type Task = z.infer<typeof TaskSchema>;

export const TaskGraphSchema = z
  .object({
    agent_message: agentMessage,
    tasks: z.array(TaskSchema).min(1).max(MAX_TASKS),
  })
  .superRefine((g, ctx) => {
    for (const message of validateTaskGraph(g.tasks)) {
      ctx.addIssue({ code: 'custom', path: ['tasks'], message });
    }
  });
export type TaskGraph = z.infer<typeof TaskGraphSchema>;

// Per-task caps are lower than the merged-plan caps so two tasks of one type always fit.
export const BudgetSplitOutputSchema = BudgetSplitSchema.extend({
  items: z.array(BudgetItemSchema).min(1).max(15),
  agent_message: agentMessage,
});
export const ScheduleOutputSchema = z.object({
  slots: z.array(ScheduleSlotSchema).min(1).max(20),
  agent_message: agentMessage,
});
export const ChecklistOutputSchema = z.object({
  items: z.array(ChecklistItemSchema).min(1).max(20),
  agent_message: agentMessage,
});

export type TaskOutput =
  | { type: 'budget_split'; data: BudgetSplit }
  | { type: 'schedule'; data: ScheduleSlot[] }
  | { type: 'checklist'; data: ChecklistItem[] };

export const IssueSchema = z.object({
  issueId: z.string().min(1).max(120),
  checkId: z.string().min(1).max(60),
  source: z.enum(['validator', 'llm']),
  severity: SeveritySchema,
  taskType: TaskTypeSchema,
  taskId: z.string().min(1).max(40),
  title: z.string().min(1).max(160),
  detail: z.string().max(600),
  suggestion: z.string().max(300).optional(),
});
export type Issue = z.infer<typeof IssueSchema>;

export const ReviewResultSchema = z.object({
  agent_message: agentMessage,
  issues: z
    .array(
      z.object({
        severity: SeveritySchema,
        taskType: TaskTypeSchema,
        title: cleanText(1, 120),
        detail: cleanText(1, 400),
        suggestion: cleanText(0, 300).default(''),
      }),
    )
    .max(8),
});
export type ReviewResult = z.infer<typeof ReviewResultSchema>;

// ---------------------------------------------------------------------------
// SSE contract
// ---------------------------------------------------------------------------

export const StatsSchema = z.object({
  roundsUsed: z.number().int().min(1).max(3),
  issuesCaught: z.number().int().min(0),
  issuesFixed: z.number().int().min(0),
  durationMs: z.number().int().min(0),
});
export type Stats = z.infer<typeof StatsSchema>;

export const RunModeSchema = z.enum(['live', 'demo_replay']);

export const SseEventSchema = z.discriminatedUnion('event', [
  z.object({
    event: z.literal('agent_start'),
    data: z.object({
      agent: AgentSchema,
      taskId: z.string().optional(),
      round: z.number().int().min(0),
      label: z.string(),
    }),
  }),
  z.object({
    event: z.literal('agent_message'),
    data: z.object({
      agent: AgentSchema,
      round: z.number().int().min(0),
      text: z.string(),
      timestamp: z.string(),
      tasks: z
        .array(
          z.object({
            id: z.string(),
            type: TaskTypeSchema,
            title: z.string(),
            instructions: z.string().optional(),
            dependsOn: z.array(z.string()),
          }),
        )
        .optional(),
    }),
  }),
  z.object({
    event: z.literal('task_result'),
    data: z.object({
      taskId: z.string(),
      taskType: TaskTypeSchema,
      round: z.number().int().min(0),
      data: z.unknown(),
    }),
  }),
  z.object({
    event: z.literal('validators'),
    data: z.object({ round: z.number().int().min(0), issues: z.array(IssueSchema) }),
  }),
  z.object({
    event: z.literal('review'),
    data: z.object({
      round: z.number().int().min(0),
      verdict: z.enum(['pass', 'fail']),
      issues: z.array(IssueSchema),
    }),
  }),
  z.object({
    event: z.literal('revised'),
    data: z.object({
      round: z.number().int().min(0),
      tasks: z.array(z.string()),
      resolvedIssueIds: z.array(z.string()),
    }),
  }),
  z.object({
    event: z.literal('final'),
    data: z.object({
      planId: z.string(),
      plan: EventPlanSchema,
      draftPlan: EventPlanSchema,
      riskLevel: RiskLevelSchema,
      unresolvedRisks: z.array(IssueSchema),
      stats: StatsSchema,
      shareEnabled: z.boolean(),
      mode: RunModeSchema,
    }),
  }),
  z.object({
    event: z.literal('error'),
    data: z.object({ code: z.string(), message: z.string(), retryable: z.boolean() }),
  }),
]);
export type SseEvent = z.infer<typeof SseEventSchema>;
export type SseEventName = SseEvent['event'];
