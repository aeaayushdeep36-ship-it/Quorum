import { MAX_TASKS, MAX_TASKS_PER_TYPE, TASK_TYPES } from './constants';
import type { Task, TaskType } from './schemas';

/** Returns a list of human-readable problems; an empty list means the graph is valid. */
export function validateTaskGraph(tasks: readonly Task[]): string[] {
  const errors: string[] = [];
  if (tasks.length === 0) errors.push('Graph has no tasks.');
  if (tasks.length > MAX_TASKS) errors.push(`Graph has more than ${MAX_TASKS} tasks.`);

  const ids = new Set<string>();
  for (const t of tasks) {
    if (ids.has(t.id)) errors.push(`Duplicate task id "${t.id}".`);
    ids.add(t.id);
  }
  for (const t of tasks) {
    for (const dep of t.depends_on) {
      if (dep === t.id) errors.push(`Task "${t.id}" depends on itself.`);
      else if (!ids.has(dep)) errors.push(`Task "${t.id}" depends on unknown task "${dep}".`);
    }
  }
  for (const type of TASK_TYPES) {
    const n = tasks.filter((t) => t.type === type).length;
    if (n === 0) errors.push(`Graph needs at least one "${type}" task.`);
    if (n > MAX_TASKS_PER_TYPE) {
      errors.push(`Graph has more than ${MAX_TASKS_PER_TYPE} "${type}" tasks.`);
    }
  }
  if (errors.length === 0 && computeWaves(tasks) === null) errors.push('Graph contains a cycle.');
  return errors;
}

/**
 * Groups task ids into waves; every dependency of a wave sits in an earlier wave.
 * Returns null when the graph is cyclic or references unknown ids.
 */
export function computeWaves(tasks: readonly Task[]): string[][] | null {
  const remaining = new Map(tasks.map((t) => [t.id, new Set(t.depends_on)]));
  const known = new Set(remaining.keys());
  for (const deps of remaining.values()) {
    for (const d of deps) if (!known.has(d)) return null;
  }
  const waves: string[][] = [];
  while (remaining.size > 0) {
    const ready = [...remaining.entries()].filter(([, deps]) => deps.size === 0).map(([id]) => id);
    if (ready.length === 0) return null;
    waves.push(ready);
    for (const id of ready) remaining.delete(id);
    for (const deps of remaining.values()) for (const id of ready) deps.delete(id);
  }
  return waves;
}

/** Ids of the given tasks plus every task that transitively depends on them. */
export function withDependents(tasks: readonly Task[], seedIds: Iterable<string>): Set<string> {
  const result = new Set(seedIds);
  let grew = true;
  while (grew) {
    grew = false;
    for (const t of tasks) {
      if (!result.has(t.id) && t.depends_on.some((d) => result.has(d))) {
        result.add(t.id);
        grew = true;
      }
    }
  }
  return result;
}

/** Ids of all tasks of the given types. */
export function taskIdsOfTypes(tasks: readonly Task[], types: Iterable<TaskType>): Set<string> {
  const wanted = new Set(types);
  return new Set(tasks.filter((t) => wanted.has(t.type)).map((t) => t.id));
}

/** Built-in graph used when Mastermind fails: budget and schedule first, checklist after both. */
export function defaultTaskGraph(): Task[] {
  return [
    {
      id: 'budget',
      type: 'budget_split',
      title: 'Split the budget',
      depends_on: [],
      instructions:
        'Allocate the full budget across realistic categories for this event, including a contingency line of at least 5%.',
    },
    {
      id: 'schedule',
      type: 'schedule',
      title: 'Build the run-of-show',
      depends_on: [],
      instructions:
        'Create a non-overlapping schedule for the event day including setup, main program, meals and teardown.',
    },
    {
      id: 'checklist',
      type: 'checklist',
      title: 'Write the preparation checklist',
      depends_on: ['budget', 'schedule'],
      instructions:
        'Create dated preparation tasks working backwards from the event date, covering permissions, vendors and logistics.',
    },
  ];
}

/** Runs `fn` over items with at most `limit` in flight; waits for all, then rethrows the first error. */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  let firstError: unknown;
  let failed = false;
  const worker = async (): Promise<void> => {
    while (!failed) {
      const i = next++;
      if (i >= items.length) return;
      try {
        results[i] = await fn(items[i] as T, i);
      } catch (e) {
        if (!failed) {
          failed = true;
          firstError = e;
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failed) throw firstError;
  return results;
}
