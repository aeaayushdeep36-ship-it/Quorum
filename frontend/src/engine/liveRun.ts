import { fetchEventSource } from '@microsoft/fetch-event-source';
import {
  type ApiBudgetItem,
  type ApiChecklistItem,
  type ApiIssue,
  type ApiPlan,
  type ApiSlot,
  type ApiStats,
  adaptBudget,
  adaptChecklist,
  adaptEvent,
  adaptIssue,
  adaptPlan,
  adaptSchedule,
  adaptTasks,
  createEventContext,
} from '../api/adapters';
import { ApiError, CLIENT_HEADERS, toApiError } from '../api/http';
import type { WarRoomState } from '../components/WarRoom';
import type {
  AgentId,
  PlanRequest,
  PlanRevisionLineage,
  RiskLevel,
  SavedPlan,
  TaskNode,
  TaskType,
  WarRoomEvent,
} from '../shared/types';

export interface LiveRunArgs {
  request: PlanRequest;
  /** Present for re-plans: the owned parent plan and the fields that changed. */
  replan?: {
    parentPlanId: string;
    overrides: Partial<Pick<PlanRequest, 'budgetInr' | 'guestCount' | 'eventDate' | 'notes'>>;
    lineage: PlanRevisionLineage;
  };
  username: string;
  signal: AbortSignal;
  onState: (updater: (prev: WarRoomState) => WarRoomState) => void;
}

type Raw = Record<string, unknown>;
type NodePhase = WarRoomState['nodeStatuses'][TaskType];

interface FinalPayload {
  planId: string;
  plan: ApiPlan;
  draftPlan: ApiPlan;
  riskLevel: RiskLevel;
  unresolvedRisks: ApiIssue[];
  stats: ApiStats;
  shareEnabled: boolean;
}

const ACTIVE_AGENTS: ReadonlySet<string> = new Set([
  'mastermind',
  'workhorse',
  'devils_advocate',
  'validator',
]);

function actionableTypes(issues: ApiIssue[]): Set<TaskType> {
  return new Set(
    issues.filter((i) => i.severity !== 'suggestion').map((i) => i.taskType),
  );
}

/**
 * Streams a real plan run from `POST /api/plan` (or `/api/replan`) into the War Room state and
 * resolves with the saved plan once the server has persisted it.
 */
export async function runLivePlan(args: LiveRunArgs): Promise<SavedPlan> {
  const { request, replan, username, signal, onState } = args;
  const ctx = createEventContext();
  const events: WarRoomEvent[] = [];
  const taskData = new Map<string, { type: TaskType; data: unknown }>();
  let taskGraph: TaskNode[] = [];
  let final: FinalPayload | null = null;
  const startedAt = Date.now();

  const rebuildPanel = (type: TaskType): Partial<WarRoomState> => {
    const parts = [...ctx.taskTypes.entries()]
      .filter(([, t]) => t === type)
      .map(([id]) => taskData.get(id))
      .filter((d): d is { type: TaskType; data: unknown } => d !== undefined);
    if (parts.length === 0) return {};
    if (type === 'budget_split') {
      const items = parts.flatMap((p) => (p.data as { items: ApiBudgetItem[] }).items ?? []);
      return { liveBudget: adaptBudget(items, request.guestCount) };
    }
    if (type === 'schedule') {
      return { liveSchedule: adaptSchedule(parts.flatMap((p) => p.data as ApiSlot[])) };
    }
    return { liveChecklist: adaptChecklist(parts.flatMap((p) => p.data as ApiChecklistItem[])) };
  };

  const setPhases = (
    prev: WarRoomState,
    updates: Partial<Record<TaskType, NodePhase>>,
  ): WarRoomState['nodeStatuses'] => ({ ...prev.nodeStatuses, ...updates });

  const handle = (name: string, data: Raw): void => {
    if (name === 'final') {
      final = data as unknown as FinalPayload;
    }
    const ev = adaptEvent(name, data, events.length + 1, ctx);
    if (ev) events.push(ev);

    onState((prev) => {
      let next: WarRoomState = ev ? { ...prev, events: [...events] } : prev;
      const round = Math.max(1, Number(data.round ?? prev.currentRound));

      switch (name) {
        case 'agent_start': {
          const agent = String(data.agent);
          const taskType = ctx.taskTypes.get(String(data.taskId ?? ''));
          next = {
            ...next,
            currentRound: round,
            activeAgent: ACTIVE_AGENTS.has(agent) ? (agent as AgentId) : prev.activeAgent,
            statusLabel: String(data.label ?? prev.statusLabel),
            ...(taskType
              ? {
                  nodeStatuses: setPhases(next, {
                    [taskType]: round > 1 ? 'revising' : 'running',
                  }),
                }
              : {}),
          };
          break;
        }
        case 'agent_message':
          if (ev?.type === 'agent_message' && ev.tasks) {
            taskGraph = ev.tasks;
            next = {
              ...next,
              taskGraph: ev.tasks,
              statusLabel: `Mastermind finalized a ${ev.tasks.length}-task graph`,
            };
          }
          break;
        case 'task_result': {
          const taskId = String(data.taskId);
          const type = data.taskType as TaskType;
          taskData.set(taskId, { type, data: data.data });
          next = { ...next, ...rebuildPanel(type) };
          break;
        }
        case 'validators': {
          const flagged = actionableTypes((data.issues as ApiIssue[]) ?? []);
          next = {
            ...next,
            currentRound: round,
            activeAgent: 'validator',
            statusLabel: 'Layer 1: Deterministic Code Check auditing math, overlaps and dates…',
            nodeStatuses: setPhases(next, {
              budget_split: flagged.has('budget_split') ? 'flagged' : 'verified',
              schedule: flagged.has('schedule') ? 'flagged' : 'verified',
              checklist: flagged.has('checklist') ? 'flagged' : 'verified',
            }),
          };
          break;
        }
        case 'review': {
          const flagged = actionableTypes((data.issues as ApiIssue[]) ?? []);
          const updates: Partial<Record<TaskType, NodePhase>> = {};
          for (const t of flagged) updates[t] = 'flagged';
          next = {
            ...next,
            currentRound: round,
            activeAgent: 'devils_advocate',
            statusLabel:
              data.verdict === 'fail'
                ? "Devil's Advocate requested changes, routing failing tasks back to Workhorse"
                : "Devil's Advocate review passed",
            nodeStatuses: setPhases(next, updates),
          };
          break;
        }
        case 'revised': {
          const types = ev?.type === 'revised' ? (ev.revisedTasks ?? []) : [];
          const updates: Partial<Record<TaskType, NodePhase>> = {};
          const flashed = { ...prev.flashedPanels };
          for (const t of types) {
            updates[t] = 'verified';
            flashed[t] = true;
          }
          next = {
            ...next,
            activeAgent: 'workhorse',
            statusLabel: 'Workhorse applied the fixes, re-checking the plan…',
            nodeStatuses: setPhases(next, updates),
            flashedPanels: flashed,
          };
          break;
        }
        default:
          break;
      }
      return next;
    });
  };

  const path = replan ? '/api/replan' : '/api/plan';
  const body = replan
    ? { parentPlanId: replan.parentPlanId, overrides: replan.overrides }
    : {
        themeId: request.themeId,
        eventType: request.eventType,
        eventDate: request.eventDate,
        budgetInr: request.budgetInr,
        guestCount: request.guestCount,
        notes: request.notes,
      };

  await fetchEventSource(path, {
    method: 'POST',
    headers: { ...CLIENT_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
    signal,
    openWhenHidden: true,
    async onopen(response) {
      if (response.ok && response.headers.get('content-type')?.includes('text/event-stream')) return;
      throw await toApiError(response);
    },
    onmessage(msg) {
      if (!msg.event) return;
      let data: Raw;
      try {
        data = JSON.parse(msg.data) as Raw;
      } catch {
        return;
      }
      if (msg.event === 'error') {
        throw new ApiError(
          500,
          String(data.code ?? 'RUN_FAILED'),
          String(data.message ?? 'The run failed. Please retry.'),
          Boolean(data.retryable),
        );
      }
      handle(msg.event, data);
    },
    onerror(err) {
      // Never auto-retry: a retry would start (and bill) a second run.
      throw err;
    },
  });

  const done = final as FinalPayload | null;
  if (!done) {
    throw new ApiError(502, 'STREAM_ENDED', 'The connection closed before the plan was ready. Please retry.', true);
  }

  const finalPlan = adaptPlan(done.plan, request.guestCount);
  const draftPlan = adaptPlan(done.draftPlan, request.guestCount);
  const unresolved = done.unresolvedRisks.map(adaptIssue);
  const stillFlagged = actionableTypes(done.unresolvedRisks);

  const saved: SavedPlan = {
    id: done.planId,
    request,
    draftPlan,
    finalPlan,
    taskGraph: taskGraph.length > 0 ? taskGraph : adaptTasks([]),
    events,
    unresolvedRisks: unresolved,
    riskLevel: done.riskLevel,
    stats: { ...done.stats, durationMs: done.stats.durationMs || Date.now() - startedAt },
    shareEnabled: done.shareEnabled,
    plannedBy: username,
    mode: 'live',
    createdAt: new Date().toISOString(),
    checkedChecklistIds: [],
    ...(replan ? { lineage: replan.lineage } : {}),
  };

  onState((prev) => ({
    ...prev,
    isStreaming: false,
    currentRound: saved.stats.roundsUsed,
    activeAgent: null,
    statusLabel:
      saved.riskLevel === 'LOW'
        ? 'Audit complete — plan verified'
        : 'Audit complete — finalized with advisories',
    events: [...events],
    taskGraph: saved.taskGraph,
    nodeStatuses: {
      budget_split: stillFlagged.has('budget_split') ? 'flagged' : 'verified',
      schedule: stillFlagged.has('schedule') ? 'flagged' : 'verified',
      checklist: stillFlagged.has('checklist') ? 'flagged' : 'verified',
    },
    liveBudget: finalPlan.budget,
    liveSchedule: finalPlan.schedule,
    liveChecklist: finalPlan.checklist,
    flashedPanels: { budget_split: true, schedule: true, checklist: true },
  }));
  return saved;
}
