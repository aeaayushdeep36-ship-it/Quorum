import {
  BudgetSplitOutputSchema,
  ChecklistOutputSchema,
  type Issue,
  ScheduleOutputSchema,
  type Task,
  type TaskOutput,
} from '../../shared/schemas';
import type { StructuredLlm } from '../llm/client';
import { buildWorkhorsePrompt, type PromptContext } from './prompts';

export interface WorkhorseResult {
  output: TaskOutput;
  message: string;
}

export interface WorkhorseArgs {
  llm: StructuredLlm;
  ctx: PromptContext;
  task: Task;
  dependencyOutputs: { taskId: string; type: Task['type']; data: unknown }[];
  revision?: { previous: unknown; issues: Issue[] };
  signal: AbortSignal;
}

const MAX_TOKENS = { budget_split: 1400, schedule: 2000, checklist: 1800 } as const;

/** Executes one task. Throws `AgentOutputError` / `LlmUpstreamError` after the single retry. */
export async function runWorkhorseTask(args: WorkhorseArgs): Promise<WorkhorseResult> {
  const { llm, ctx, task, signal } = args;
  const prompt = buildWorkhorsePrompt({
    ctx,
    task,
    dependencyOutputs: args.dependencyOutputs,
    ...(args.revision ? { revision: args.revision } : {}),
  });
  const base = {
    agent: 'workhorse',
    systemPrompt: prompt.system,
    userPrompt: prompt.user,
    maxOutputTokens: MAX_TOKENS[task.type],
    signal,
  };

  switch (task.type) {
    case 'budget_split': {
      const out = await llm({ ...base, schema: BudgetSplitOutputSchema });
      return {
        output: { type: 'budget_split', data: { items: out.items, notes: out.notes } },
        message: out.agent_message,
      };
    }
    case 'schedule': {
      const out = await llm({ ...base, schema: ScheduleOutputSchema });
      return { output: { type: 'schedule', data: out.slots }, message: out.agent_message };
    }
    case 'checklist': {
      const out = await llm({ ...base, schema: ChecklistOutputSchema });
      return { output: { type: 'checklist', data: out.items }, message: out.agent_message };
    }
  }
}
