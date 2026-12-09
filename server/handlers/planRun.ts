import {
  EventPlanSchema,
  makePlanRequestSchema,
  makeReplanRequestSchema,
  type PlanInput,
  type SseEvent,
} from '../../shared/schemas';
import { formatInr } from '../../shared/text';
import { todayInIst } from '../../shared/time';
import type { BufferedEvent } from '../db/plansRepo';
import { getOwnedPlanInput, persistRun, runRetentionCleanup } from '../db/plansRepo';
import type { HandlerContext } from '../env';
import {
  DatabaseError,
  NotFoundError,
  RunAbortedError,
  UnauthorizedError,
  ValidationError,
} from '../errors';
import { parseWith, readJsonBody } from '../http';
import { createAnonymousUser } from '../identity/users';
import { hashIp } from '../limits/counters';
import { admitRun, recordFirstRun } from '../limits/quotas';
import {
  createGeminiLlm,
  createLlmBudget,
  type LlmBudget,
  type StructuredLlm,
} from '../llm/client';
import { type RunResult, runPlan } from '../orchestrator';
import { createSseResponse, type SseSession } from '../sse';

/** Injection points so tests can supply a fake model, clock and cleanup probability. */
export interface PlanHandlerOptions {
  createLlm?: (budget: LlmBudget) => StructuredLlm;
  now?: () => Date;
  deadlineMs?: number;
  /** Probability in [0,1] that a run triggers retention cleanup. Defaults to 1%. */
  cleanupChance?: number;
  heartbeatMs?: number;
}

export async function handlePlan(
  ctx: HandlerContext,
  options: PlanHandlerOptions = {},
): Promise<Response> {
  const now = (options.now ?? (() => new Date()))();
  const today = todayInIst(now);
  const input = parseWith(makePlanRequestSchema(today), await readJsonBody(ctx.request));
  const userId = await admitAndIdentify(ctx, now);
  return streamRun(ctx, options, { input, userId, today });
}

export async function handleReplan(
  ctx: HandlerContext,
  options: PlanHandlerOptions = {},
): Promise<Response> {
  const now = (options.now ?? (() => new Date()))();
  const today = todayInIst(now);
  const user = ctx.data.user;
  if (!user) throw new UnauthorizedError();
  const body = parseWith(makeReplanRequestSchema(today), await readJsonBody(ctx.request));

  const parent = await getOwnedPlanInput(ctx.env.DB, user.id, body.parentPlanId);
  if (!parent) throw new NotFoundError();

  const merged = { ...parent, ...stripUndefined(body.overrides) };
  const input = parseWith(makePlanRequestSchema(today), merged);
  const deltaSummary = describeDelta(parent, input);
  if (deltaSummary === null) throw new ValidationError('Nothing changed from the original plan.');

  await admitAndIdentify(ctx, now);
  return streamRun(ctx, options, {
    input,
    userId: user.id,
    today,
    lineage: { parentPlanId: body.parentPlanId, deltaSummary },
  });
}

function stripUndefined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** Human-readable summary of what changed, or null when nothing did. */
export function describeDelta(before: PlanInput, after: PlanInput): string | null {
  const parts: string[] = [];
  if (before.budgetInr !== after.budgetInr) {
    parts.push(`Budget ${formatInr(before.budgetInr)} -> ${formatInr(after.budgetInr)}`);
  }
  if (before.guestCount !== after.guestCount) {
    parts.push(`Guests ${before.guestCount} -> ${after.guestCount}`);
  }
  if (before.eventDate !== after.eventDate) {
    parts.push(`Date ${before.eventDate} -> ${after.eventDate}`);
  }
  if (before.notes !== after.notes) parts.push('Notes updated');
  return parts.length > 0 ? parts.join('; ') : null;
}

/** Applies rate limits and quotas; creates the anonymous user on a first-ever run. */
async function admitAndIdentify(ctx: HandlerContext, now: Date): Promise<string> {
  const ipHash = await hashIp(ctx.request, ctx.env);
  const existing = ctx.data.user;
  await admitRun(ctx.env, { userId: existing?.id ?? null, ipHash, now });
  if (existing) return existing.id;

  const created = await createAnonymousUser(ctx.env, now);
  await recordFirstRun(ctx.env, created.user.id, now);
  ctx.data.user = created.user;
  ctx.data.tokenHash = created.tokenHash;
  ctx.data.setCookie = created.setCookie;
  return created.user.id;
}

interface RunArgs {
  input: PlanInput;
  userId: string;
  today: string;
  lineage?: { parentPlanId: string; deltaSummary: string };
}

function streamRun(ctx: HandlerContext, options: PlanHandlerOptions, args: RunArgs): Response {
  if (Math.random() < (options.cleanupChance ?? 0.01)) {
    const nowIso = (options.now ?? (() => new Date()))().toISOString();
    ctx.waitUntil(runRetentionCleanup(ctx.env.DB, nowIso).catch(() => undefined));
  }
  return createSseResponse({
    request: ctx.request,
    waitUntil: (p) => ctx.waitUntil(p),
    ...(options.heartbeatMs !== undefined ? { heartbeatMs: options.heartbeatMs } : {}),
    run: (session) => executeRun(ctx, session, options, args),
  });
}

function agentFor(event: SseEvent): string {
  switch (event.event) {
    case 'agent_start':
    case 'agent_message':
      return event.data.agent;
    case 'task_result':
    case 'revised':
      return 'workhorse';
    case 'validators':
      return 'validator';
    case 'review':
      return 'devils_advocate';
    default:
      return 'system';
  }
}

function roundOf(event: SseEvent): number {
  return 'round' in event.data ? event.data.round : 0;
}

async function executeRun(
  ctx: HandlerContext,
  session: SseSession,
  options: PlanHandlerOptions,
  args: RunArgs,
): Promise<void> {
  const clock = options.now ?? (() => new Date());
  const planId = crypto.randomUUID();
  const buffer: BufferedEvent[] = [];
  const budget = createLlmBudget();
  const llm = options.createLlm
    ? options.createLlm(budget)
    : createGeminiLlm({ env: ctx.env, budget });

  const emit = (event: SseEvent): void => {
    session.send(event);
    buffer.push({
      event: event.event,
      round: roundOf(event),
      agent: agentFor(event),
      payload: event.data,
      createdAt: clock().toISOString(),
    });
  };

  const result: RunResult = await runPlan({
    input: args.input,
    todayIso: args.today,
    llm,
    emit,
    signal: session.signal,
    ...(options.deadlineMs !== undefined ? { deadlineMs: options.deadlineMs } : {}),
  });
  if (session.signal.aborted) throw new RunAbortedError();

  // Never persist something we could not read back: a stored plan must satisfy the same schema
  // that GET /api/plans/:id applies.
  if (
    !EventPlanSchema.safeParse(result.plan).success ||
    !EventPlanSchema.safeParse(result.draftPlan).success
  ) {
    console.error(JSON.stringify({ event: 'plan_failed_schema_check' }));
    throw new DatabaseError();
  }

  // The stored `final` row is slim: the plan itself lives in the `plans` row.
  buffer.push({
    event: 'final',
    round: result.stats.roundsUsed,
    agent: 'system',
    payload: {
      planId,
      stats: result.stats,
      riskLevel: result.riskLevel,
      mode: 'live',
    },
    createdAt: clock().toISOString(),
  });

  await persistRun(ctx.env.DB, {
    planId,
    userId: args.userId,
    input: args.input,
    status: result.status,
    riskLevel: result.riskLevel,
    stats: result.stats,
    draftPlan: result.draftPlan,
    finalPlan: result.plan,
    unresolvedRisks: result.unresolvedRisks,
    events: buffer,
    nowIso: clock().toISOString(),
    ...(args.lineage ? { lineage: args.lineage } : {}),
  });

  session.send({
    event: 'final',
    data: {
      planId,
      plan: result.plan,
      draftPlan: result.draftPlan,
      riskLevel: result.riskLevel,
      unresolvedRisks: result.unresolvedRisks,
      stats: result.stats,
      shareEnabled: false,
      mode: 'live',
    },
  });
  console.log(
    JSON.stringify({
      event: 'run_complete',
      user: args.userId.slice(0, 8),
      rounds: result.stats.roundsUsed,
      risk: result.riskLevel,
      ms: result.stats.durationMs,
    }),
  );
}
