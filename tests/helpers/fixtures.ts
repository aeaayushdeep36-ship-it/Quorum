import type { z } from 'zod';
import { AgentOutputError, RunAbortedError } from '../../server/errors';
import type { StructuredLlm, StructuredLlmRequest } from '../../server/llm/client';
import type { EventPlan, PlanInput, TaskType } from '../../shared/schemas';

export const TODAY = '2025-06-10';

export function planInput(overrides: Partial<PlanInput> = {}): PlanInput {
  return {
    themeId: 'cultural',
    eventType: 'Cultural Fest',
    eventDate: '2025-07-25',
    budgetInr: 50_000,
    guestCount: 250,
    notes: 'Outdoor stage, live band, veg snacks',
    ...overrides,
  };
}

/** A plan that passes every Layer 1 check for `planInput()`. */
export function goodPlan(): EventPlan {
  return {
    budget: {
      items: [
        { category: 'venue', label: 'Ground and stage', amountInr: 10_000, rationale: '' },
        { category: 'food', label: 'Veg snacks', amountInr: 15_000, rationale: '' },
        { category: 'sound_lights', label: 'Sound and band', amountInr: 12_000, rationale: '' },
        { category: 'decor', label: 'Decor', amountInr: 5_000, rationale: '' },
        { category: 'contingency', label: 'Buffer', amountInr: 4_000, rationale: '' },
      ],
      notes: '',
    },
    schedule: [
      {
        title: 'Setup',
        startMin: 480,
        endMin: 600,
        dayOffset: 0,
        venue: 'Main stage',
        exclusive: true,
        note: '',
        owner: '',
        category: 'main' as const,
      },
      {
        title: 'Opening',
        startMin: 600,
        endMin: 660,
        dayOffset: 0,
        venue: 'Main stage',
        exclusive: true,
        note: '',
        owner: '',
        category: 'main' as const,
      },
      {
        title: 'Performances',
        startMin: 660,
        endMin: 900,
        dayOffset: 0,
        venue: 'Main stage',
        exclusive: true,
        note: '',
        owner: '',
        category: 'main' as const,
      },
    ],
    checklist: Array.from({ length: 8 }, (_, i) => ({
      title: `Task ${i + 1}`,
      dueDate: '2025-07-01',
      priority: 'medium' as const,
      category: 'General',
      owner: '',
    })),
  };
}

type TaskKind = TaskType;

export interface FakeLlmScript {
  mastermind?: (call: number) => unknown;
  /** Called per Workhorse task. `revision` is true when the prompt carries previous output. */
  workhorse?: (type: TaskKind, ctx: { call: number; revision: boolean; round: number }) => unknown;
  review?: (call: number) => unknown;
  /** Throw to simulate failure for a given agent. */
  onCall?: (req: StructuredLlmRequest<unknown>) => void;
}

export interface FakeLlm {
  llm: StructuredLlm;
  calls: { agent: string; type?: string; revision: boolean }[];
}

/** A scripted model. Output goes through the real schema, so defaults and strictness apply. */
export function fakeLlm(script: FakeLlmScript): FakeLlm {
  const calls: FakeLlm['calls'] = [];
  const counters = { mastermind: 0, workhorse: 0, review: 0 };
  const plan = goodPlan();
  const llm: StructuredLlm = async <T>(req: StructuredLlmRequest<T>): Promise<T> => {
    script.onCall?.(req as StructuredLlmRequest<unknown>);
    if (req.signal.aborted) throw new RunAbortedError();
    let raw: unknown;
    if (req.agent === 'mastermind') {
      raw = script.mastermind?.(++counters.mastermind) ?? defaultGraph();
      calls.push({ agent: 'mastermind', revision: false });
    } else if (req.agent === 'workhorse') {
      const type = /Task "[a-z0-9_]+" \((\w+)\)/.exec(req.userPrompt)?.[1] as TaskKind;
      const revision = req.userPrompt.includes('Your previous output for this task');
      const round = revision ? 2 : 1;
      raw =
        script.workhorse?.(type, { call: ++counters.workhorse, revision, round }) ??
        defaultOutput(type, plan);
      calls.push({ agent: 'workhorse', type, revision });
    } else {
      raw = script.review?.(++counters.review) ?? { agent_message: 'Looks sound.', issues: [] };
      calls.push({ agent: 'devils_advocate', revision: false });
    }
    const parsed = (req.schema as z.ZodType<T>).safeParse(raw);
    if (!parsed.success) throw new AgentOutputError(parsed.error.message.slice(0, 200), req.agent);
    return parsed.data;
  };
  return { llm, calls };
}

export function defaultGraph(): unknown {
  return {
    agent_message: 'Here is the plan.',
    tasks: [
      {
        id: 'budget',
        type: 'budget_split',
        title: 'Budget',
        depends_on: [],
        instructions: 'Split it.',
      },
      {
        id: 'schedule',
        type: 'schedule',
        title: 'Schedule',
        depends_on: [],
        instructions: 'Schedule it.',
      },
      {
        id: 'checklist',
        type: 'checklist',
        title: 'Checklist',
        depends_on: ['budget', 'schedule'],
        instructions: 'List it.',
      },
    ],
  };
}

export function defaultOutput(type: TaskKind, plan: EventPlan): unknown {
  switch (type) {
    case 'budget_split':
      return { agent_message: 'Budget ready.', items: plan.budget.items, notes: plan.budget.notes };
    case 'schedule':
      return { agent_message: 'Schedule ready.', slots: plan.schedule };
    case 'checklist':
      return { agent_message: 'Checklist ready.', items: plan.checklist };
  }
}
