import {
  MAX_BUDGET_NOTES,
  MAX_ROUNDS,
  MAX_WAVE_CONCURRENCY,
  RUN_DEADLINE_MS,
} from '../shared/constants';
import type {
  EventPlan,
  Issue,
  PlanInput,
  RiskLevel,
  SseEvent,
  Stats,
  Task,
  TaskOutput,
  TaskType,
} from '../shared/schemas';
import {
  computeWaves,
  mapWithConcurrency,
  taskIdsOfTypes,
  withDependents,
} from '../shared/taskGraph';
import { computeRiskLevel, isActionable, runValidators } from '../shared/validators';
import { runReview } from './agents/devilsAdvocate';
import { runMastermind } from './agents/mastermind';
import type { PromptContext } from './agents/prompts';
import { runWorkhorseTask } from './agents/workhorse';
import {
  AgentOutputError,
  LlmBudgetError,
  LlmUpstreamError,
  RunAbortedError,
  RunTimeoutError,
} from './errors';
import type { StructuredLlm } from './llm/client';

export interface RunDeps {
  input: PlanInput;
  /** Today in Asia/Kolkata, YYYY-MM-DD. */
  todayIso: string;
  llm: StructuredLlm;
  emit: (event: SseEvent) => void;
  /** Client-disconnect signal. When aborted, `runPlan` throws `RunAbortedError`. */
  signal: AbortSignal;
  /** Millisecond clock; injectable for tests. */
  now?: () => number;
  deadlineMs?: number;
}

export interface RunResult {
  plan: EventPlan;
  draftPlan: EventPlan;
  riskLevel: RiskLevel;
  status: 'completed' | 'completed_with_warnings';
  unresolvedRisks: Issue[];
  stats: Stats;
}

/** Internal: the deadline or the LLM call budget ended the run early. */
class StopRun extends Error {
  constructor(readonly reason: 'deadline' | 'budget') {
    super(reason);
  }
}

function dedupeBy<T>(list: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return list.filter((item) => {
    const k = key(item).trim();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const TYPE_LABEL: Record<TaskType, string> = {
  budget_split: 'budget split',
  schedule: 'schedule',
  checklist: 'checklist',
};

/**
 * Mastermind -> Workhorse waves -> (Layer 1 + Layer 2 audit -> targeted revision) x MAX_ROUNDS
 * -> final free validation pass. Persistence and the `final`/`error` events belong to the caller.
 */
export async function runPlan(deps: RunDeps): Promise<RunResult> {
  const { input, todayIso, llm, emit, signal } = deps;
  const now = deps.now ?? Date.now;
  const startedAt = now();
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), deps.deadlineMs ?? RUN_DEADLINE_MS);
  const callSignal = AbortSignal.any([signal, deadline.signal]);
  const ctx: PromptContext = { input, todayIso };

  const stamp = (): string => new Date(now()).toISOString();
  const say = (
    agent: 'mastermind' | 'workhorse' | 'devils_advocate' | 'system',
    round: number,
    text: string,
  ): void => {
    if (text.trim() === '') return;
    emit({ event: 'agent_message', data: { agent, round, text, timestamp: stamp() } });
  };

  /** Translates abort/budget failures into either RunAbortedError or the internal StopRun. */
  const guard = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      if (signal.aborted) throw new RunAbortedError();
      if (err instanceof RunAbortedError) throw new StopRun('deadline');
      if (err instanceof LlmBudgetError) throw new StopRun('budget');
      throw err;
    }
  };

  try {
    // ---- Mastermind -------------------------------------------------------------------
    emit({
      event: 'agent_start',
      data: { agent: 'mastermind', round: 0, label: 'Mastermind is planning the event' },
    });
    let tasks: Task[];
    try {
      const mm = await guard(() => runMastermind(llm, ctx, callSignal));
      tasks = mm.graph.tasks;
      emit({
        event: 'agent_message',
        data: {
          agent: 'mastermind',
          round: 0,
          text: mm.graph.agent_message,
          timestamp: stamp(),
          tasks: tasks.map((t) => ({
            id: t.id,
            type: t.type,
            title: t.title,
            instructions: t.instructions,
            dependsOn: t.depends_on,
          })),
        },
      });
    } catch (err) {
      if (err instanceof StopRun) throw new RunTimeoutError();
      throw err;
    }

    const primaryId = new Map<TaskType, string>();
    for (const t of tasks) if (!primaryId.has(t.type)) primaryId.set(t.type, t.id);
    const taskIdFor = (type: TaskType): string => primaryId.get(type) ?? type;
    const waves = computeWaves(tasks) ?? [tasks.map((t) => t.id)];
    const taskById = new Map(tasks.map((t) => [t.id, t]));
    const outputs = new Map<string, TaskOutput>();

    const assemble = (): EventPlan => {
      const items: EventPlan['budget']['items'] = [];
      const notes: string[] = [];
      const schedule: EventPlan['schedule'] = [];
      const checklist: EventPlan['checklist'] = [];
      for (const t of tasks) {
        const out = outputs.get(t.id);
        if (!out) continue;
        if (out.type === 'budget_split') {
          items.push(...out.data.items);
          if (out.data.notes) notes.push(out.data.notes);
        } else if (out.type === 'schedule') schedule.push(...out.data);
        else checklist.push(...out.data);
      }
      // Two tasks of one type can describe the same thing; keep the first of each duplicate.
      return structuredClone({
        budget: {
          items: dedupeBy(items, (i) => `${i.category}|${i.label.toLowerCase()}`),
          notes: notes.join(' ').slice(0, MAX_BUDGET_NOTES),
        },
        schedule: dedupeBy(schedule, (s) => s.title.toLowerCase()),
        checklist: dedupeBy(checklist, (c) => c.title.toLowerCase()),
      });
    };

    const validatorCtx = {
      budgetInr: input.budgetInr,
      guestCount: input.guestCount,
      eventDate: input.eventDate,
      todayIso,
      taskIdFor,
    };

    /** Runs the given tasks wave by wave in dependency order. Failed tasks keep old output. */
    const executeTasks = async (
      ids: ReadonlySet<string>,
      round: number,
      issuesFor?: (task: Task) => Issue[],
    ): Promise<void> => {
      for (const wave of waves) {
        const batch = wave.filter((id) => ids.has(id)).map((id) => taskById.get(id) as Task);
        if (batch.length === 0) continue;
        await mapWithConcurrency(batch, MAX_WAVE_CONCURRENCY, async (task) => {
          emit({
            event: 'agent_start',
            data: {
              agent: 'workhorse',
              taskId: task.id,
              round,
              label: issuesFor
                ? `Workhorse is fixing the ${TYPE_LABEL[task.type]}`
                : `Workhorse is building the ${TYPE_LABEL[task.type]}`,
            },
          });
          const dependencyOutputs = task.depends_on.flatMap((dep) => {
            const out = outputs.get(dep);
            return out ? [{ taskId: dep, type: out.type, data: out.data }] : [];
          });
          const previous = outputs.get(task.id);
          const issues = issuesFor?.(task) ?? [];
          const result = await guard(() =>
            runWorkhorseTask({
              llm,
              ctx,
              task,
              dependencyOutputs,
              ...(issuesFor && previous ? { revision: { previous: previous.data, issues } } : {}),
              signal: callSignal,
            }),
          );
          outputs.set(task.id, result.output);
          emit({
            event: 'task_result',
            data: { taskId: task.id, taskType: task.type, round, data: result.output.data },
          });
          say('workhorse', round, result.message);
        });
      }
    };

    // ---- Round 1 draft ----------------------------------------------------------------
    try {
      await executeTasks(new Set(tasks.map((t) => t.id)), 1);
    } catch (err) {
      if (err instanceof StopRun) throw new RunTimeoutError();
      throw err;
    }
    const draftPlan = assemble();

    // ---- Audit and targeted revision loop ----------------------------------------------
    const caught = new Set<string>();
    let roundsUsed = 1;
    let pendingLlmIssues: Issue[] = [];

    for (let round = 1; round <= MAX_ROUNDS; round++) {
      if (signal.aborted) throw new RunAbortedError();
      if (deadline.signal.aborted) break;
      roundsUsed = round;

      const plan = assemble();
      const layer1 = runValidators(plan, validatorCtx);
      emit({ event: 'validators', data: { round, issues: layer1 } });

      emit({
        event: 'agent_start',
        data: {
          agent: 'devils_advocate',
          round,
          label: `Devil's Advocate is reviewing (round ${round})`,
        },
      });
      let layer2: Issue[] = [];
      try {
        const review = await guard(() =>
          runReview({ llm, ctx, plan, layer1Issues: layer1, round, taskIdFor, signal: callSignal }),
        );
        layer2 = review.issues;
        say('devils_advocate', round, review.message);
        emit({
          event: 'review',
          data: { round, verdict: review.verdict, issues: review.issues },
        });
      } catch (err) {
        if (err instanceof StopRun) break;
        if (err instanceof AgentOutputError || err instanceof LlmUpstreamError) {
          say(
            'devils_advocate',
            round,
            'The AI review is unavailable right now; continuing with the automated code checks only.',
          );
        } else {
          throw err;
        }
      }

      const known = new Set(layer1.map((i) => i.issueId));
      const all = [...layer1, ...layer2.filter((i) => !known.has(i.issueId))];
      const actionable = all.filter(isActionable);
      for (const i of actionable) caught.add(i.issueId);
      if (actionable.length === 0) break;

      const failingTypes = actionable.map((i) => i.taskType);
      const toRun = withDependents(tasks, taskIdsOfTypes(tasks, failingTypes));
      try {
        await executeTasks(toRun, round, (task) =>
          actionable.filter((i) => i.taskType === task.type),
        );
      } catch (err) {
        if (err instanceof StopRun) {
          pendingLlmIssues = actionable.filter((i) => i.source === 'llm');
          break;
        }
        if (err instanceof AgentOutputError || err instanceof LlmUpstreamError) {
          say(
            'workhorse',
            round,
            'I could not apply every fix. The remaining issues are listed as unresolved risks.',
          );
          pendingLlmIssues = actionable.filter((i) => i.source === 'llm');
          break;
        }
        throw err;
      }

      const stillThere = new Set(runValidators(assemble(), validatorCtx).map((i) => i.issueId));
      emit({
        event: 'revised',
        data: {
          round,
          tasks: [...toRun],
          resolvedIssueIds: actionable
            .filter((i) => i.source === 'llm' || !stillThere.has(i.issueId))
            .map((i) => i.issueId),
        },
      });
    }

    if (signal.aborted) throw new RunAbortedError();

    // ---- Final free validation pass ----------------------------------------------------
    const finalPlan = assemble();
    const unresolved = new Map<string, Issue>();
    for (const i of runValidators(finalPlan, validatorCtx)) {
      if (isActionable(i)) unresolved.set(i.issueId, i);
    }
    for (const i of pendingLlmIssues) unresolved.set(i.issueId, i);
    const unresolvedRisks = [...unresolved.values()];
    for (const i of unresolvedRisks) caught.add(i.issueId);

    const stats: Stats = {
      roundsUsed,
      issuesCaught: caught.size,
      issuesFixed: [...caught].filter((id) => !unresolved.has(id)).length,
      durationMs: Math.max(0, Math.round(now() - startedAt)),
    };
    return {
      plan: finalPlan,
      draftPlan,
      riskLevel: computeRiskLevel(unresolvedRisks),
      status: unresolvedRisks.length > 0 ? 'completed_with_warnings' : 'completed',
      unresolvedRisks,
      stats,
    };
  } finally {
    clearTimeout(timer);
  }
}
