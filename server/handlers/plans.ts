import { CursorSchema, PatchPlanSchema, PlanIdSchema } from '../../shared/schemas';
import {
  decodeCursor,
  deletePlan,
  getPlanForViewer,
  listPlans,
  setShareEnabled,
} from '../db/plansRepo';
import type { HandlerContext } from '../env';
import { NotFoundError, ValidationError } from '../errors';
import { jsonResponse, noContent, parseWith, readJsonBody } from '../http';
import { hashIp } from '../limits/counters';
import { enforceLimit, LIMITS } from '../limits/rateLimit';
import { requireUser } from './account';

function planIdParam(ctx: HandlerContext): string {
  const raw = ctx.params.id;
  const parsed = PlanIdSchema.safeParse(Array.isArray(raw) ? raw[0] : raw);
  // A malformed id is indistinguishable from a missing plan.
  if (!parsed.success) throw new NotFoundError();
  return parsed.data;
}

export async function handleMyPlans(ctx: HandlerContext): Promise<Response> {
  // A visitor with no identity simply has no plans; this is not an error.
  const user = ctx.data.user;
  if (!user) return jsonResponse({ plans: [], nextCursor: null });
  const rawCursor = new URL(ctx.request.url).searchParams.get('cursor');
  let boundary: string | null = null;
  if (rawCursor !== null) {
    const parsed = CursorSchema.safeParse(rawCursor);
    boundary = parsed.success ? decodeCursor(parsed.data) : null;
    if (boundary === null) throw new ValidationError('The cursor is not valid.');
  }
  return jsonResponse(await listPlans(ctx.env.DB, user.id, boundary));
}

export async function handleGetPlan(
  ctx: HandlerContext,
  now: Date = new Date(),
): Promise<Response> {
  await enforceLimit(ctx.env, LIMITS.planGetIp, await hashIp(ctx.request, ctx.env), now);
  const planId = planIdParam(ctx);
  const view = await getPlanForViewer(ctx.env.DB, planId, ctx.data.user?.id ?? null);
  if (!view) throw new NotFoundError();
  return jsonResponse({
    meta: view.meta,
    plan: view.plan,
    draftPlan: view.draftPlan,
    events: view.events,
    unresolvedRisks: view.unresolvedRisks,
    stats: view.stats,
    plannedBy: view.plannedBy,
    isOwner: view.isOwner,
    lineage: view.lineage,
  });
}

export async function handlePatchPlan(
  ctx: HandlerContext,
  now: Date = new Date(),
): Promise<Response> {
  const user = requireUser(ctx);
  const planId = planIdParam(ctx);
  const body = parseWith(PatchPlanSchema, await readJsonBody(ctx.request));
  const changed = await setShareEnabled(
    ctx.env.DB,
    user.id,
    planId,
    body.shareEnabled,
    now.toISOString(),
  );
  if (!changed) throw new NotFoundError();
  return jsonResponse({ shareEnabled: body.shareEnabled });
}

export async function handleDeletePlan(ctx: HandlerContext): Promise<Response> {
  const user = requireUser(ctx);
  const planId = planIdParam(ctx);
  if (!(await deletePlan(ctx.env.DB, user.id, planId))) throw new NotFoundError();
  return noContent();
}

export async function handleHealth(ctx: HandlerContext, now: Date = new Date()): Promise<Response> {
  try {
    await ctx.env.DB.prepare('SELECT 1').first();
  } catch {
    return jsonResponse(
      { status: 'degraded', d1: 'unavailable', timestamp: now.toISOString() },
      503,
    );
  }
  return jsonResponse({ status: 'ok', d1: 'connected', timestamp: now.toISOString() });
}
