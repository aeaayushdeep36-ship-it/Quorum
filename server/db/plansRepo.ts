import { z } from 'zod';
import {
  type EventPlan,
  EventPlanSchema,
  type Issue,
  IssueSchema,
  type PlanInput,
  type RiskLevel,
  type SseEventName,
  type Stats,
  type ThemeIdValue,
} from '../../shared/schemas';
import { DatabaseError } from '../errors';

export interface BufferedEvent {
  event: SseEventName;
  round: number;
  agent: string | null;
  payload: unknown;
  createdAt: string;
}

export interface PlanMeta {
  id: string;
  themeId: ThemeIdValue;
  eventType: string;
  eventDate: string;
  budgetInr: number;
  guestCount: number;
  notes: string;
  shareEnabled: boolean;
  status: 'completed' | 'completed_with_warnings';
  riskLevel: RiskLevel;
  createdAt: string;
}

export interface PlanSummary {
  id: string;
  themeId: ThemeIdValue;
  eventType: string;
  eventDate: string;
  budgetInr: number;
  guestCount: number;
  riskLevel: RiskLevel;
  status: 'completed' | 'completed_with_warnings';
  shareEnabled: boolean;
  createdAt: string;
}

export interface StoredEvent {
  seq: number;
  round: number;
  event: string;
  agent: string | null;
  data: unknown;
  createdAt: string;
}

export interface PlanView {
  meta: PlanMeta;
  plan: EventPlan;
  draftPlan: EventPlan;
  events: StoredEvent[];
  unresolvedRisks: Issue[];
  stats: Stats;
  plannedBy: string;
  isOwner: boolean;
  /** Present for re-plans. parentEventType is only filled in for the owner. */
  lineage: { parentPlanId: string; parentEventType: string; deltaSummary: string } | null;
}

export interface PersistRunArgs {
  planId: string;
  userId: string;
  input: PlanInput;
  status: 'completed' | 'completed_with_warnings';
  riskLevel: RiskLevel;
  stats: Stats;
  draftPlan: EventPlan;
  finalPlan: EventPlan;
  unresolvedRisks: Issue[];
  events: BufferedEvent[];
  nowIso: string;
  lineage?: { parentPlanId: string; deltaSummary: string };
}

/** Writes the plan row, its ordered event log and (for re-plans) the lineage row in one batch. */
export async function persistRun(db: D1Database, args: PersistRunArgs): Promise<void> {
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO plans (
           id, user_id, theme_id, event_type, event_date, budget_inr, guest_count, notes,
           status, risk_level, rounds_used, issues_caught, issues_fixed,
           draft_plan_json, final_plan_json, unresolved_risks_json, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        args.planId,
        args.userId,
        args.input.themeId,
        args.input.eventType,
        args.input.eventDate,
        args.input.budgetInr,
        args.input.guestCount,
        args.input.notes,
        args.status,
        args.riskLevel,
        args.stats.roundsUsed,
        args.stats.issuesCaught,
        args.stats.issuesFixed,
        JSON.stringify(args.draftPlan),
        JSON.stringify(args.finalPlan),
        JSON.stringify(args.unresolvedRisks),
        args.nowIso,
        args.nowIso,
      ),
    ...args.events.map((ev, idx) =>
      db
        .prepare(
          `INSERT INTO plan_events (plan_id, seq, round, event_type, agent, payload_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          args.planId,
          idx + 1,
          ev.round,
          ev.event,
          ev.agent,
          JSON.stringify(ev.payload),
          ev.createdAt,
        ),
    ),
  ];
  if (args.lineage) {
    statements.push(
      db
        .prepare(
          // Guarded: if the parent was deleted while this run was in flight, skip the lineage row
          // instead of failing the whole batch and losing a finished plan.
          `INSERT INTO plan_revisions (parent_plan_id, child_plan_id, delta_summary, created_at)
           SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM plans WHERE id = ?)`,
        )
        .bind(
          args.lineage.parentPlanId,
          args.planId,
          args.lineage.deltaSummary,
          args.nowIso,
          args.lineage.parentPlanId,
        ),
    );
  }
  await db.batch(statements);
}

interface PlanRow {
  id: string;
  user_id: string;
  theme_id: ThemeIdValue;
  event_type: string;
  event_date: string;
  budget_inr: number;
  guest_count: number;
  notes: string;
  share_enabled: number;
  status: 'completed' | 'completed_with_warnings';
  risk_level: RiskLevel;
  rounds_used: number;
  issues_caught: number;
  issues_fixed: number;
  draft_plan_json: string;
  final_plan_json: string;
  unresolved_risks_json: string;
  created_at: string;
  planned_by: string;
}

interface EventRow {
  seq: number;
  round: number;
  event_type: string;
  agent: string | null;
  payload_json: string;
  created_at: string;
}

function parseJson<T>(schema: z.ZodType<T>, raw: string): T {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new DatabaseError();
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new DatabaseError();
  return parsed.data;
}

interface LineageRow {
  parent_plan_id: string;
  delta_summary: string;
  parent_event_type: string | null;
  parent_user_id: string | null;
}

function lineageFrom(
  rows: LineageRow[] | undefined,
  viewerUserId: string | null,
): PlanView['lineage'] {
  const r = rows?.[0];
  if (!r) return null;
  const ownsParent = viewerUserId !== null && r.parent_user_id === viewerUserId;
  return {
    parentPlanId: r.parent_plan_id,
    parentEventType: ownsParent ? (r.parent_event_type ?? '') : '',
    deltaSummary: r.delta_summary,
  };
}

/** The run duration lives only in the stored `final` event payload. */
function storedDuration(rows: readonly EventRow[]): number {
  const finalRow = rows.find((r) => r.event_type === 'final');
  if (!finalRow) return 0;
  const parsed = z
    .object({ stats: z.object({ durationMs: z.number().int().min(0) }) })
    .safeParse(safeJson(finalRow.payload_json));
  return parsed.success ? parsed.data.stats.durationMs : 0;
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Reads a plan and its event log. Returns null for missing AND not-visible plans alike. */
export async function getPlanForViewer(
  db: D1Database,
  planId: string,
  viewerUserId: string | null,
): Promise<PlanView | null> {
  const viewer = viewerUserId ?? '';
  const [planRes, eventsRes, lineageRes] = await db.batch([
    db
      .prepare(
        `SELECT p.*, u.username AS planned_by
         FROM plans p JOIN users u ON u.id = p.user_id
         WHERE p.id = ? AND (p.share_enabled = 1 OR p.user_id = ?)`,
      )
      .bind(planId, viewer),
    db
      .prepare(
        `SELECT e.seq, e.round, e.event_type, e.agent, e.payload_json, e.created_at
         FROM plan_events e JOIN plans p ON p.id = e.plan_id
         WHERE e.plan_id = ? AND (p.share_enabled = 1 OR p.user_id = ?)
         ORDER BY e.seq ASC`,
      )
      .bind(planId, viewer),
    db
      .prepare(
        `SELECT r.parent_plan_id, r.delta_summary, pp.event_type AS parent_event_type, pp.user_id AS parent_user_id
         FROM plan_revisions r
         JOIN plans c ON c.id = r.child_plan_id
         LEFT JOIN plans pp ON pp.id = r.parent_plan_id
         WHERE r.child_plan_id = ? AND (c.share_enabled = 1 OR c.user_id = ?)`,
      )
      .bind(planId, viewer),
  ]);
  const row = (planRes?.results as PlanRow[] | undefined)?.[0];
  if (!row) return null;
  const eventRows = (eventsRes?.results as EventRow[] | undefined) ?? [];

  return {
    meta: {
      id: row.id,
      themeId: row.theme_id,
      eventType: row.event_type,
      eventDate: row.event_date,
      budgetInr: row.budget_inr,
      guestCount: row.guest_count,
      notes: row.notes,
      shareEnabled: row.share_enabled === 1,
      status: row.status,
      riskLevel: row.risk_level,
      createdAt: row.created_at,
    },
    plan: parseJson(EventPlanSchema, row.final_plan_json),
    draftPlan: parseJson(EventPlanSchema, row.draft_plan_json),
    unresolvedRisks: parseJson(z.array(IssueSchema), row.unresolved_risks_json),
    events: eventRows.map((e) => ({
      seq: e.seq,
      round: e.round,
      event: e.event_type,
      agent: e.agent,
      data: parseJson(z.unknown(), e.payload_json),
      createdAt: e.created_at,
    })),
    stats: {
      roundsUsed: row.rounds_used,
      issuesCaught: row.issues_caught,
      issuesFixed: row.issues_fixed,
      durationMs: storedDuration(eventRows),
    },
    plannedBy: row.planned_by,
    isOwner: viewerUserId !== null && row.user_id === viewerUserId,
    lineage: lineageFrom(lineageRes?.results as LineageRow[] | undefined, viewerUserId),
  };
}

/** The owner's plan inputs, used to seed a re-plan. Null when missing or not owned. */
export async function getOwnedPlanInput(
  db: D1Database,
  userId: string,
  planId: string,
): Promise<PlanInput | null> {
  const row = await db
    .prepare(
      `SELECT theme_id, event_type, event_date, budget_inr, guest_count, notes
       FROM plans WHERE id = ? AND user_id = ?`,
    )
    .bind(planId, userId)
    .first<{
      theme_id: ThemeIdValue;
      event_type: string;
      event_date: string;
      budget_inr: number;
      guest_count: number;
      notes: string;
    }>();
  if (!row) return null;
  return {
    themeId: row.theme_id,
    eventType: row.event_type,
    eventDate: row.event_date,
    budgetInr: row.budget_inr,
    guestCount: row.guest_count,
    notes: row.notes,
  };
}

export function encodeCursor(createdAt: string): string {
  return btoa(createdAt).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Returns the decoded `created_at` boundary, or null if the cursor is malformed. */
export function decodeCursor(cursor: string): string | null {
  try {
    const padded = cursor.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
    return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

const PAGE_SIZE = 50;

export async function listPlans(
  db: D1Database,
  userId: string,
  cursorCreatedAt: string | null,
): Promise<{ plans: PlanSummary[]; nextCursor: string | null }> {
  const { results } = await db
    .prepare(
      `SELECT id, theme_id, event_type, event_date, budget_inr, guest_count,
              risk_level, status, share_enabled, created_at
       FROM plans
       WHERE user_id = ? AND (? IS NULL OR created_at < ?)
       ORDER BY created_at DESC
       LIMIT ${PAGE_SIZE + 1}`,
    )
    .bind(userId, cursorCreatedAt, cursorCreatedAt)
    .all<{
      id: string;
      theme_id: ThemeIdValue;
      event_type: string;
      event_date: string;
      budget_inr: number;
      guest_count: number;
      risk_level: RiskLevel;
      status: 'completed' | 'completed_with_warnings';
      share_enabled: number;
      created_at: string;
    }>();
  const page = results.slice(0, PAGE_SIZE).map(
    (r): PlanSummary => ({
      id: r.id,
      themeId: r.theme_id,
      eventType: r.event_type,
      eventDate: r.event_date,
      budgetInr: r.budget_inr,
      guestCount: r.guest_count,
      riskLevel: r.risk_level,
      status: r.status,
      shareEnabled: r.share_enabled === 1,
      createdAt: r.created_at,
    }),
  );
  const last = page[page.length - 1];
  const nextCursor = results.length > PAGE_SIZE && last ? encodeCursor(last.createdAt) : null;
  return { plans: page, nextCursor };
}

/** Returns true when a row was changed (false means not found or not owned). */
export async function setShareEnabled(
  db: D1Database,
  userId: string,
  planId: string,
  shareEnabled: boolean,
  nowIso: string,
): Promise<boolean> {
  const res = await db
    .prepare('UPDATE plans SET share_enabled = ?, updated_at = ? WHERE id = ? AND user_id = ?')
    .bind(shareEnabled ? 1 : 0, nowIso, planId, userId)
    .run();
  return res.meta.changes > 0;
}

export async function deletePlan(db: D1Database, userId: string, planId: string): Promise<boolean> {
  const res = await db
    .prepare('DELETE FROM plans WHERE id = ? AND user_id = ?')
    .bind(planId, userId)
    .run();
  return res.meta.changes > 0;
}

/** Bounded opportunistic cleanup (no cron triggers on Pages Functions). */
export async function runRetentionCleanup(db: D1Database, nowIso: string): Promise<void> {
  const cutoff = new Date(Date.parse(nowIso) - 365 * 86_400_000).toISOString();
  const counterCutoff = new Date(Date.parse(nowIso) + 5.5 * 3_600_000 - 7 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  await db.batch([
    db
      .prepare(
        `DELETE FROM users WHERE id IN (
           SELECT id FROM users WHERE last_seen_at < ? LIMIT 100
         )`,
      )
      .bind(cutoff),
    db.prepare('DELETE FROM usage_counters WHERE day < ?').bind(counterCutoff),
  ]);
}
