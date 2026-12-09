import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { runRetentionCleanup } from '../../server/db/plansRepo';
import { LlmUpstreamError } from '../../server/errors';
import { sha256Hex } from '../../server/identity/tokens';
import { count, createApp, NOW, ORIGIN, resetDb, validPlanBody } from '../helpers/app';
import { fakeLlm } from '../helpers/fixtures';

beforeEach(resetDb);

async function json(res: Response): Promise<Record<string, any>> {
  return (await res.json()) as Record<string, any>;
}

describe('platform behaviour', () => {
  it('reports health without needing identity', async () => {
    const app = createApp();
    const res = await app.call('GET', '/api/health');
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ status: 'ok', d1: 'connected' });
  });

  it('adds security headers, no-store and Vary: Cookie, and never CORS headers', async () => {
    const app = createApp();
    const res = await app.call('GET', '/api/health');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Vary')).toContain('Cookie');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('Strict-Transport-Security')).toContain('max-age=31536000');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('does not answer CORS preflights', async () => {
    const res = await createApp().call('OPTIONS', '/api/plan', {
      headers: { Origin: 'https://evil.test', 'Access-Control-Request-Method': 'POST' },
    });
    expect(res.status).toBe(405);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('returns a JSON 404 for unknown API paths and 405 for wrong methods', async () => {
    const app = createApp();
    expect((await app.call('GET', '/api/nope')).status).toBe(404);
    const wrong = await app.call('GET', '/api/plan');
    expect(wrong.status).toBe(405);
    expect(wrong.headers.get('Allow')).toContain('POST');
  });

  it('masks unexpected errors without leaking internals', async () => {
    const { handleApiRequest } = await import('../../server/middleware');
    const res = await handleApiRequest(
      {
        request: new Request(`${ORIGIN}/api/health`),
        env: env as never,
        params: {},
        data: { user: null, tokenHash: null },
        waitUntil: () => undefined,
      },
      async () => {
        throw new Error('D1 path /secret/db.sqlite exploded with key=abc');
      },
    );
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain('secret');
    expect(text).toContain('INTERNAL_ERROR');
  });
});

describe('CSRF and request hygiene', () => {
  const body = validPlanBody();

  it.each([
    ['no Origin and no Sec-Fetch-Site', { Origin: null }],
    ['a foreign Origin', { Origin: 'https://evil.test' }],
    ['a missing client header', { 'X-EventTrio-Client': null }],
    ['a wrong client header value', { 'X-EventTrio-Client': 'curl' }],
  ])('rejects POST with %s', async (_label, headers) => {
    const app = createApp();
    const res = await app.call('POST', '/api/plan', { body, headers });
    expect(res.status).toBe(403);
    expect(await count('users')).toBe(0);
  });

  it('accepts Sec-Fetch-Site: same-origin when Origin is absent', async () => {
    const app = createApp();
    const res = await app.call('POST', '/api/plan', {
      body,
      headers: { Origin: null, 'Sec-Fetch-Site': 'same-origin' },
    });
    expect(res.status).toBe(200);
    await res.text();
    await app.settle();
  });

  it('rejects non-JSON content types with 415', async () => {
    const app = createApp();
    const res = await app.call('POST', '/api/plan', {
      rawBody: JSON.stringify(body),
      headers: { 'Content-Type': 'text/plain' },
    });
    expect(res.status).toBe(415);
  });

  it('rejects bodies over 8 KB with 413, declared or streamed', async () => {
    const app = createApp();
    const big = { ...body, notes: 'x'.repeat(9000) };
    expect((await app.call('POST', '/api/plan', { body: big })).status).toBe(413);

    const chunk = new TextEncoder().encode('{"a":"' + 'x'.repeat(5000));
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(chunk);
        c.enqueue(chunk);
        c.close();
      },
    });
    const res = await app.call('POST', '/api/plan', {
      rawBody: stream,
      headers: { 'Content-Type': 'application/json' },
    });
    expect(res.status).toBe(413);
  });

  it('rejects invalid JSON and unknown keys with 400 before any user or LLM work', async () => {
    const app = createApp();
    const bad = await app.call('POST', '/api/plan', {
      rawBody: '{nope',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(bad.status).toBe(400);
    const extra = await app.call('POST', '/api/plan', { body: { ...body, isAdmin: true } });
    expect(extra.status).toBe(400);
    const payload = await json(extra);
    expect(payload.error.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(payload)).not.toContain('Cultural Fest');
    expect(await count('users')).toBe(0);
    expect(app.fake?.calls).toHaveLength(0);
  });
});

describe('POST /api/plan', () => {
  it('streams a full run, creates an anonymous user, and persists the plan', async () => {
    const app = createApp();
    const browser = app.browser();
    const { response, events } = await browser.runPlan();

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('text/event-stream');
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(events[0]?.event).toBe('agent_start');
    expect(events[0]?.data).toMatchObject({ agent: 'mastermind', round: 0 });

    const final = events.at(-1);
    expect(final?.event).toBe('final');
    const planId = final?.data.planId as string;
    expect(planId).toMatch(/^[0-9a-f-]{36}$/);
    expect(final?.data).toMatchObject({ riskLevel: 'LOW', shareEnabled: false, mode: 'live' });

    expect(await count('users')).toBe(1);
    expect(await count('plans', 'id = ?', planId)).toBe(1);
    const stored = await env.DB.prepare('SELECT * FROM plans WHERE id = ?')
      .bind(planId)
      .first<any>();
    expect(stored.share_enabled).toBe(0);
    expect(stored.status).toBe('completed');
    expect(JSON.parse(stored.final_plan_json)).toEqual(final?.data.plan);

    const stored_events = await env.DB.prepare(
      'SELECT seq, event_type, payload_json FROM plan_events WHERE plan_id = ? ORDER BY seq',
    )
      .bind(planId)
      .all<any>();
    const rows = stored_events.results;
    expect(rows.map((r) => r.seq)).toEqual(rows.map((_, i) => i + 1));
    expect(rows.at(-1)?.event_type).toBe('final');
    expect(JSON.parse(rows.at(-1)?.payload_json)).not.toHaveProperty('plan');
    expect(rows.filter((r) => r.event_type === 'task_result')).toHaveLength(3);
  });

  it('sets a hardened device cookie and stores only its hash', async () => {
    const app = createApp();
    const res = await app.call('POST', '/api/plan', { body: validPlanBody() });
    await res.text();
    await app.settle();
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith('__Host-et_device='));
    expect(cookie).toBeDefined();
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('Max-Age=34560000');
    expect(cookie).not.toContain('Domain');

    const token = /__Host-et_device=([A-Za-z0-9_-]{43})/.exec(cookie ?? '')?.[1] ?? '';
    expect(token).toHaveLength(43);
    const rows = await env.DB.prepare('SELECT token_hash FROM user_tokens').all<{
      token_hash: string;
    }>();
    expect(rows.results.map((r) => r.token_hash)).toEqual([await sha256Hex(token)]);
  });

  it('gives the same person the same user on later runs', async () => {
    const app = createApp();
    const browser = app.browser();
    await browser.runPlan();
    await browser.runPlan(validPlanBody({ eventType: 'Second event' }));
    expect(await count('users')).toBe(1);
    expect(await count('plans')).toBe(2);
  });

  it('assigns each new visitor a generated, valid handle', async () => {
    const app = createApp();
    const browser = app.browser();
    await browser.runPlan();
    const me = await json(await browser.get('/api/me'));
    expect(me.user.username).toMatch(/^[a-z]+_[a-z]+_\d{3}$/);
    expect(me.user.isAutoUsername).toBe(true);
  });

  it('saves nothing and emits an error event when the model is unavailable', async () => {
    const app = createApp({
      createLlm: () => {
        const f = fakeLlm({
          onCall: () => {
            throw new LlmUpstreamError(503);
          },
        });
        return f.llm;
      },
    });
    const { events } = await app.browser().runPlan();
    const err = events.at(-1);
    expect(err?.event).toBe('error');
    expect(err?.data).toMatchObject({ code: 'LLM_UNAVAILABLE', retryable: true });
    expect(await count('plans')).toBe(0);
    expect(await count('plan_events')).toBe(0);
  });

  it('does not persist a run the client abandoned', async () => {
    const controller = new AbortController();
    const app = createApp({
      createLlm: () => {
        const f = fakeLlm({
          review: () => {
            controller.abort();
            return undefined;
          },
        });
        return f.llm;
      },
    });
    const res = await app.call('POST', '/api/plan', {
      body: validPlanBody(),
      signal: controller.signal,
    });
    await res.text().catch(() => '');
    await app.settle();
    expect(await count('plans')).toBe(0);
  });

  it('never trusts a client-supplied identity', async () => {
    const app = createApp();
    const owner = app.browser('198.51.100.1');
    const { events } = await owner.runPlan();
    const planId = events.at(-1)?.data.planId as string;
    const me = await json(await owner.get('/api/me'));

    const attacker = app.browser('198.51.100.2');
    const forged = await attacker.request('GET', `/api/plans/${planId}`, {
      headers: { 'X-User-Id': 'x', 'X-Username': me.user.username },
      cookie: '__Host-et_device=' + 'A'.repeat(43),
    });
    expect(forged.status).toBe(404);
    const spoof = await attacker.request('PATCH', '/api/me', {
      body: { username: 'someone', userId: 'abc' },
      cookie: '__Host-et_device=' + 'A'.repeat(43),
    });
    expect(spoof.status).toBe(401);
  });
});

describe('plans: ownership, sharing, deletion', () => {
  async function ownerWithPlan() {
    const app = createApp();
    const owner = app.browser('198.51.100.10');
    const { events } = await owner.runPlan();
    const planId = events.at(-1)?.data.planId as string;
    return { app, owner, planId };
  }

  it("lists only the caller's plans and returns an empty list to strangers", async () => {
    const { app, owner, planId } = await ownerWithPlan();
    const mine = await json(await owner.get('/api/my-plans'));
    expect(mine.plans.map((p: any) => p.id)).toEqual([planId]);
    expect(mine.plans[0]).toMatchObject({ riskLevel: 'LOW', shareEnabled: false });

    const stranger = app.browser('198.51.100.11');
    expect(await json(await stranger.get('/api/my-plans'))).toEqual({
      plans: [],
      nextCursor: null,
    });
    // A different identity also sees none of the first user's plans.
    await stranger.runPlan();
    const theirs = await json(await stranger.get('/api/my-plans'));
    expect(theirs.plans).toHaveLength(1);
    expect(theirs.plans[0].id).not.toBe(planId);
  });

  it('returns the identical 404 for missing, private, and malformed plan ids', async () => {
    const { app, owner, planId } = await ownerWithPlan();
    const stranger = app.browser('198.51.100.11');
    const ids = [
      planId,
      '3f0a6a52-8f0e-4c61-9d4b-0a5f8c1e2b7d',
      'not-a-uuid',
      "1'; DROP TABLE plans;--",
    ];
    const bodies: string[] = [];
    for (const id of ids) {
      const res = await stranger.get(`/api/plans/${encodeURIComponent(id)}`);
      expect(res.status).toBe(404);
      bodies.push(await res.text());
    }
    expect(new Set(bodies).size).toBe(1);
    expect((await owner.get(`/api/plans/${planId}`)).status).toBe(200);
    expect(await count('plans')).toBe(1);
  });

  it('serves the full plan, draft and event log to the owner', async () => {
    const { owner, planId } = await ownerWithPlan();
    const data = await json(await owner.get(`/api/plans/${planId}`));
    expect(data.isOwner).toBe(true);
    expect(data.plan.checklist.length).toBeGreaterThanOrEqual(8);
    expect(data.draftPlan).toEqual(data.plan);
    expect(data.events[0].event).toBe('agent_start');
    expect(data.stats).toMatchObject({ roundsUsed: 1, issuesCaught: 0 });
    expect(data.stats.durationMs).toBeGreaterThanOrEqual(0);
    expect(data.plannedBy).toMatch(/_/);
  });

  it('shares on demand, shows the planner, and revokes immediately', async () => {
    const { app, owner, planId } = await ownerWithPlan();
    const viewer = app.browser('198.51.100.12');
    expect((await viewer.get(`/api/plans/${planId}`)).status).toBe(404);

    expect(await json(await owner.patch(`/api/plans/${planId}`, { shareEnabled: true }))).toEqual({
      shareEnabled: true,
    });
    const shared = await json(await viewer.get(`/api/plans/${planId}`));
    expect(shared.isOwner).toBe(false);
    expect(shared.plannedBy).toBeTruthy();

    await owner.patch(`/api/plans/${planId}`, { shareEnabled: false });
    expect((await viewer.get(`/api/plans/${planId}`)).status).toBe(404);
  });

  it('blocks non-owners from sharing or deleting, with 404', async () => {
    const { app, owner, planId } = await ownerWithPlan();
    const other = app.browser('198.51.100.13');
    await other.runPlan();
    expect((await other.patch(`/api/plans/${planId}`, { shareEnabled: true })).status).toBe(404);
    expect((await other.delete(`/api/plans/${planId}`)).status).toBe(404);
    const anon = app.browser('198.51.100.14');
    expect((await anon.patch(`/api/plans/${planId}`, { shareEnabled: true })).status).toBe(401);
    expect((await owner.get(`/api/plans/${planId}`)).status).toBe(200);
    const row = await env.DB.prepare('SELECT share_enabled FROM plans WHERE id = ?')
      .bind(planId)
      .first<any>();
    expect(row.share_enabled).toBe(0);
  });

  it('lets the owner delete a plan and cascades its events', async () => {
    const { owner, planId } = await ownerWithPlan();
    expect(await count('plan_events', 'plan_id = ?', planId)).toBeGreaterThan(0);
    expect((await owner.delete(`/api/plans/${planId}`)).status).toBe(204);
    expect(await count('plans')).toBe(0);
    expect(await count('plan_events')).toBe(0);
    expect((await owner.get(`/api/plans/${planId}`)).status).toBe(404);
  });

  it('paginates Your plans with an opaque cursor, 50 per page', async () => {
    const { owner } = await ownerWithPlan();
    const user = await env.DB.prepare('SELECT id FROM users').first<{ id: string }>();
    const stmts = Array.from({ length: 54 }, (_, i) =>
      env.DB.prepare(
        `INSERT INTO plans (id, user_id, theme_id, event_type, event_date, budget_inr, guest_count,
          status, risk_level, draft_plan_json, final_plan_json, created_at, updated_at)
         VALUES (?, ?, 'custom', 'Bulk', '2025-08-01', 5000, 10, 'completed', 'LOW', '{}', '{}', ?, ?)`,
      ).bind(
        crypto.randomUUID(),
        user?.id,
        `2024-01-01T00:00:${String(i).padStart(2, '0')}.000Z`,
        `2024-01-01T00:00:${String(i).padStart(2, '0')}.000Z`,
      ),
    );
    await env.DB.batch(stmts);
    const page1 = await json(await owner.get('/api/my-plans'));
    expect(page1.plans).toHaveLength(50);
    expect(page1.nextCursor).toBeTruthy();
    expect(page1.nextCursor.length).toBeLessThanOrEqual(64);
    const page2 = await json(await owner.get(`/api/my-plans?cursor=${page1.nextCursor}`));
    expect(page2.plans).toHaveLength(5);
    expect(page2.nextCursor).toBeNull();
    const ids = new Set([...page1.plans, ...page2.plans].map((p: any) => p.id));
    expect(ids.size).toBe(55);
    expect((await owner.get('/api/my-plans?cursor=%25%25')).status).toBe(400);
    expect((await owner.get('/api/my-plans?cursor=' + 'a'.repeat(65))).status).toBe(400);
  });
});

describe('re-plan', () => {
  it('re-runs an owned plan with overrides and records lineage', async () => {
    const app = createApp();
    const owner = app.browser('198.51.100.20');
    const first = await owner.runPlan();
    const parentId = first.events.at(-1)?.data.planId as string;

    const { response, events } = await owner.runPlan(
      { parentPlanId: parentId, overrides: { budgetInr: 40_000, guestCount: 300 } },
      '/api/replan',
    );
    expect(response.status).toBe(200);
    const childId = events.at(-1)?.data.planId as string;
    expect(childId).not.toBe(parentId);

    const child = await env.DB.prepare(
      'SELECT budget_inr, guest_count, event_type FROM plans WHERE id = ?',
    )
      .bind(childId)
      .first<any>();
    expect(child).toMatchObject({
      budget_inr: 40_000,
      guest_count: 300,
      event_type: 'Cultural Fest',
    });
    const rev = await env.DB.prepare('SELECT * FROM plan_revisions').first<any>();
    expect(rev.parent_plan_id).toBe(parentId);
    expect(rev.child_plan_id).toBe(childId);
    expect(rev.delta_summary).toContain('Budget');
    expect(rev.delta_summary).toContain('Guests 250 -> 300');
  });

  it("returns 404 for another user's plan and 401 without identity", async () => {
    const app = createApp();
    const owner = app.browser('198.51.100.20');
    const parentId = (await owner.runPlan()).events.at(-1)?.data.planId as string;
    const other = app.browser('198.51.100.21');
    await other.runPlan();
    const before = await count('plans');

    const stolen = await other.post('/api/replan', {
      parentPlanId: parentId,
      overrides: { guestCount: 5 },
    });
    expect(stolen.status).toBe(404);
    const anon = app.browser('198.51.100.22');
    expect(
      (await anon.post('/api/replan', { parentPlanId: parentId, overrides: { guestCount: 5 } }))
        .status,
    ).toBe(401);
    expect(await count('plans')).toBe(before);
  });

  it('rejects a no-op re-plan and cascades lineage when the parent is deleted', async () => {
    const app = createApp();
    const owner = app.browser('198.51.100.20');
    const parentId = (await owner.runPlan()).events.at(-1)?.data.planId as string;
    const noop = await owner.post('/api/replan', {
      parentPlanId: parentId,
      overrides: { budgetInr: 50_000 },
    });
    expect(noop.status).toBe(400);
    await owner.runPlan({ parentPlanId: parentId, overrides: { guestCount: 100 } }, '/api/replan');
    expect(await count('plan_revisions')).toBe(1);
    await owner.delete(`/api/plans/${parentId}`);
    expect(await count('plan_revisions')).toBe(0);
  });
});

describe('identity and usernames', () => {
  it('never creates users or cookies on GET routes', async () => {
    const app = createApp();
    const res = await app.call('GET', '/api/me');
    expect(await json(res)).toEqual({ user: null });
    expect(res.headers.getSetCookie()).toEqual([]);
    await app.call('GET', '/api/my-plans');
    expect(await count('users')).toBe(0);
  });

  it('ignores a malformed or unknown device cookie', async () => {
    const app = createApp();
    for (const cookie of ['__Host-et_device=short', '__Host-et_device=' + 'B'.repeat(43)]) {
      const res = await app.call('GET', '/api/me', { cookie });
      expect(await json(res)).toEqual({ user: null });
    }
  });

  it('claims a username, enforces case-insensitive uniqueness and the 7-day cooldown', async () => {
    const app = createApp();
    const a = app.browser('198.51.100.30');
    const b = app.browser('198.51.100.31');
    await a.runPlan();
    await b.runPlan();

    const ok = await a.patch('/api/me', { username: 'Fest_Lead' });
    expect(ok.status).toBe(200);
    expect((await json(ok)).user).toMatchObject({ username: 'fest_lead', isAutoUsername: false });

    const taken = await b.patch('/api/me', { username: 'FEST_LEAD' });
    expect(taken.status).toBe(409);
    expect((await json(taken)).error.code).toBe('USERNAME_TAKEN');

    const again = await a.patch('/api/me', { username: 'another_name' });
    expect(again.status).toBe(429);
    expect(again.headers.get('Retry-After')).toBeTruthy();
    expect((await json(again)).error.code).toBe('USERNAME_COOLDOWN');
  });

  it('rejects reserved, malformed and offensive usernames', async () => {
    const app = createApp();
    const a = app.browser('198.51.100.30');
    await a.runPlan();
    for (const username of ['admin', 'ab', '___x', 'big_shit_1']) {
      expect((await a.patch('/api/me', { username })).status).toBe(400);
    }
    expect((await a.patch('/api/me', { username: 'okay_name', extra: 1 })).status).toBe(400);
  });

  it('resolves a simultaneous claim for one name to exactly one winner', async () => {
    const app = createApp();
    const browsers = ['198.51.100.40', '198.51.100.41', '198.51.100.42'].map((ip) =>
      app.browser(ip),
    );
    for (const b of browsers) await b.runPlan();
    const results = await Promise.all(
      browsers.map((b) => b.patch('/api/me', { username: 'the_one' })),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409, 409]);
    expect(await count('users', "username_key = 'the_one'")).toBe(1);
  });

  it('reports availability as a hint, and survives hostile input', async () => {
    const app = createApp();
    const a = app.browser('198.51.100.30');
    await a.runPlan();
    await a.patch('/api/me', { username: 'taken_one' });
    const check = async (u: string) =>
      json(await app.call('GET', `/api/username-check?u=${encodeURIComponent(u)}`));
    expect(await check('taken_one')).toEqual({ available: false, reason: 'TAKEN' });
    expect(await check('TAKEN_ONE')).toEqual({ available: false, reason: 'TAKEN' });
    expect(await check('free_name')).toEqual({ available: true });
    expect(await check('admin')).toEqual({ available: false, reason: 'RESERVED' });
    expect(await check("x'; DROP TABLE users;--")).toEqual({
      available: false,
      reason: 'INVALID_FORMAT',
    });
    expect(await check('a'.repeat(500))).toEqual({ available: false, reason: 'INVALID_FORMAT' });
    expect(await count('users')).toBe(1);
  });

  it('refreshes the cookie at most once per 24 hours of use', async () => {
    const app = createApp();
    const a = app.browser('198.51.100.30');
    await a.runPlan();
    const fresh = await a.get('/api/me');
    expect(fresh.headers.getSetCookie()).toEqual([]);

    await env.DB.prepare("UPDATE user_tokens SET last_used_at = '2020-01-01T00:00:00.000Z'").run();
    const stale = await a.get('/api/me');
    expect(stale.headers.getSetCookie().some((c) => c.startsWith('__Host-et_device='))).toBe(true);
    const again = await a.get('/api/me');
    expect(again.headers.getSetCookie()).toEqual([]);
  });
});

describe('recovery and device control', () => {
  async function setup() {
    const app = createApp();
    const first = app.browser('198.51.100.50');
    const { events } = await first.runPlan();
    const planId = events.at(-1)?.data.planId as string;
    await first.patch('/api/me', { username: 'recover_me' });
    return { app, first, planId };
  }

  it('issues a single-use link whose code is stored only as a hash', async () => {
    const { first } = await setup();
    const { recoveryPath } = await json(await first.post('/api/me/recovery'));
    expect(recoveryPath).toMatch(/^\/recover#[A-Za-z0-9_-]{43}$/);
    const code = recoveryPath.split('#')[1] as string;
    const rows = await env.DB.prepare(
      "SELECT token_hash FROM user_tokens WHERE kind = 'recovery'",
    ).all<any>();
    expect(rows.results).toHaveLength(1);
    expect(rows.results[0]?.token_hash).toBe(await sha256Hex(code));
    expect(rows.results[0]?.token_hash).not.toBe(code);
  });

  it('restores the same user and plans on a new browser, exactly once', async () => {
    const { app, first, planId } = await setup();
    const { recoveryPath } = await json(await first.post('/api/me/recovery'));
    const code = recoveryPath.split('#')[1] as string;

    const fresh = app.browser('198.51.100.51');
    const ok = await fresh.post('/api/recover', { code });
    expect(ok.status).toBe(200);
    expect((await json(ok)).user.username).toBe('recover_me');
    expect(fresh.cookie).toMatch(/^__Host-et_device=/);
    const plans = await json(await fresh.get('/api/my-plans'));
    expect(plans.plans.map((p: any) => p.id)).toEqual([planId]);

    const again = await app.browser('198.51.100.52').post('/api/recover', { code });
    expect(again.status).toBe(400);
    expect(await count('user_tokens', "kind = 'recovery'")).toBe(0);
  });

  it('answers unknown, used and malformed codes identically', async () => {
    const { app, first } = await setup();
    const { recoveryPath } = await json(await first.post('/api/me/recovery'));
    const code = recoveryPath.split('#')[1] as string;
    await app.browser('198.51.100.53').post('/api/recover', { code });

    const probe = app.browser('198.51.100.54');
    const bodies = await Promise.all(
      [{ code }, { code: 'A'.repeat(43) }, { code: 'short' }, { code: 123 }, { nope: true }].map(
        async (b) => {
          const r = await probe.post('/api/recover', b);
          return `${r.status} ${await r.text()}`;
        },
      ),
    );
    expect(new Set(bodies).size).toBe(1);
    expect(bodies[0]).toContain('INVALID_RECOVERY_CODE');
  });

  it('replaces the previous code when a new one is issued', async () => {
    const { app, first } = await setup();
    const old = (await json(await first.post('/api/me/recovery'))).recoveryPath.split(
      '#',
    )[1] as string;
    const fresh = (await json(await first.post('/api/me/recovery'))).recoveryPath.split(
      '#',
    )[1] as string;
    expect(await count('user_tokens', "kind = 'recovery'")).toBe(1);
    expect((await app.browser('198.51.100.60').post('/api/recover', { code: old })).status).toBe(
      400,
    );
    expect((await app.browser('198.51.100.61').post('/api/recover', { code: fresh })).status).toBe(
      200,
    );
  });

  it('requires an identity to issue a recovery code', async () => {
    const app = createApp();
    expect((await app.browser().post('/api/me/recovery')).status).toBe(401);
  });

  it('"forget this device" revokes only the current device', async () => {
    const { app, first } = await setup();
    const code = (await json(await first.post('/api/me/recovery'))).recoveryPath.split(
      '#',
    )[1] as string;
    const second = app.browser('198.51.100.62');
    await second.post('/api/recover', { code });
    const stale = first.cookie;

    const out = await first.post('/api/me/signout');
    expect(out.status).toBe(204);
    expect(first.cookie).toBeNull();
    expect((await json(await app.call('GET', '/api/me', { cookie: stale }))).user).toBeNull();
    expect((await json(await second.get('/api/me'))).user.username).toBe('recover_me');
  });

  it('deletes everything with "Delete all my data" after typing the username', async () => {
    const { app, first, planId } = await setup();
    await first.post('/api/me/recovery');

    const wrong = await first.delete('/api/me', { confirmUsername: 'someone_else' });
    expect(wrong.status).toBe(400);
    expect(await count('users')).toBe(1);

    const done = await first.delete('/api/me', { confirmUsername: 'RECOVER_ME' });
    expect(done.status).toBe(204);
    for (const table of ['users', 'user_tokens', 'plans', 'plan_events']) {
      expect(await count(table)).toBe(0);
    }
    expect((await app.call('GET', `/api/plans/${planId}`)).status).toBe(404);
  });
});

describe('rate limits and quotas', () => {
  it('limits a user to 3 runs per minute with Retry-After', async () => {
    const app = createApp();
    const b = app.browser('198.51.100.70');
    for (let i = 0; i < 3; i++) expect((await b.runPlan()).response.status).toBe(200);
    const res = await b.post('/api/plan', validPlanBody());
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect((await json(res)).error.code).toBe('RATE_LIMITED');
    expect(await count('plans')).toBe(3);
  });

  it('limits an IP to 8 runs per minute even across identities', async () => {
    const app = createApp();
    const ip = '198.51.100.71';
    const [u1, u2, u3, u4] = [app.browser(ip), app.browser(ip), app.browser(ip), app.browser(ip)];
    for (const [browser, runs] of [
      [u1, 3],
      [u2, 3],
      [u3, 2],
    ] as const) {
      for (let i = 0; i < runs; i++) expect((await browser.runPlan()).response.status).toBe(200);
    }
    const res = await u4.post('/api/plan', validPlanBody());
    expect(res.status).toBe(429);
    expect((await json(res)).error.code).toBe('RATE_LIMITED');
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(await count('plans')).toBe(8);
  });
  it('throttles new identities per IP so clearing cookies does not reset limits', async () => {
    const app = createApp();
    const statuses: number[] = [];
    const codes: string[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await app.browser('198.51.100.72').post('/api/plan', validPlanBody());
      statuses.push(res.status);
      if (res.status === 429) codes.push((await json(res)).error.code);
      else await res.text();
    }
    await app.settle();
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    expect(codes).toEqual(['NEW_IDENTITY_LIMIT']);
    expect(await count('users')).toBe(5);
  });

  it('enforces the 15-runs-per-day user quota and offers the demo fallback', async () => {
    const app = createApp();
    const b = app.browser('198.51.100.73');
    await b.runPlan();
    const user = await env.DB.prepare('SELECT id FROM users').first<{ id: string }>();
    await env.DB.prepare(
      "UPDATE usage_counters SET count = 14 WHERE scope = 'user_run' AND key = ?",
    )
      .bind(user?.id)
      .run();
    // Per-minute window is separate, so only the daily quota is exercised here.
    const ok = await b.post('/api/plan', validPlanBody());
    expect(ok.status).toBe(200);
    await ok.text();
    await app.settle();
    const over = await b.post('/api/plan', validPlanBody());
    expect(over.status).toBe(429);
    const body = await json(over);
    expect(body.error.code).toBe('DAILY_QUOTA_EXCEEDED');
    expect(body.error.demoAvailable).toBe(true);
  });

  it('trips the global circuit breaker without letting rejected callers burn it', async () => {
    const app = createApp({ envOverrides: { GLOBAL_DAILY_RUN_CAP: '2' } });
    for (const ip of ['198.51.100.80', '198.51.100.81']) {
      expect((await app.browser(ip).runPlan()).response.status).toBe(200);
    }
    const blocked = await app.browser('198.51.100.82').post('/api/plan', validPlanBody());
    expect(blocked.status).toBe(429);
    const body = await json(blocked);
    expect(body.error.code).toBe('GLOBAL_CAP_REACHED');
    expect(body.error.demoAvailable).toBe(true);

    // A caller rejected by its own per-minute limit must not consume the global counter.
    const app2 = createApp();
    const b = app2.browser('198.51.100.83');
    for (let i = 0; i < 3; i++) await b.runPlan();
    const before = await env.DB.prepare(
      "SELECT count FROM usage_counters WHERE scope = 'global_run'",
    ).first<{ count: number }>();
    expect((await b.post('/api/plan', validPlanBody())).status).toBe(429);
    const after = await env.DB.prepare(
      "SELECT count FROM usage_counters WHERE scope = 'global_run'",
    ).first<{ count: number }>();
    expect(after?.count).toBe(before?.count);
  });

  it('rate limits username checks (20/min/IP) and recovery attempts (5/min/IP)', async () => {
    const app = createApp();
    let last = 0;
    for (let i = 0; i < 21; i++) {
      last = (await app.call('GET', '/api/username-check?u=abc', { ip: '198.51.100.90' })).status;
    }
    expect(last).toBe(429);
    const other = await app.call('GET', '/api/username-check?u=abc', { ip: '198.51.100.91' });
    expect(other.status).toBe(200);

    let rec = 0;
    for (let i = 0; i < 6; i++) {
      rec = (
        await app.call('POST', '/api/recover', {
          body: { code: 'A'.repeat(43) },
          ip: '198.51.100.92',
        })
      ).status;
    }
    expect(rec).toBe(429);
  });

  it('limits plan reads to 60/min/IP and username changes to 5/hour/user', async () => {
    const app = createApp();
    let status = 0;
    for (let i = 0; i < 61; i++) {
      status = (
        await app.call('GET', '/api/plans/3f0a6a52-8f0e-4c61-9d4b-0a5f8c1e2b7d', {
          ip: '198.51.100.93',
        })
      ).status;
    }
    expect(status).toBe(429);

    const b = app.browser('198.51.100.94');
    await b.runPlan();
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await b.patch('/api/me', { username: 'x' })).status);
    expect(codes.at(-1)).toBe(429);
  });

  it('runs bounded retention cleanup for inactive users and old counters', async () => {
    const app = createApp();
    const b = app.browser('198.51.100.95');
    await b.runPlan();
    await env.DB.prepare("UPDATE users SET last_seen_at = '2020-01-01T00:00:00.000Z'").run();
    await env.DB.prepare(
      "INSERT INTO usage_counters VALUES ('user_run','old','2020-01-01',1)",
    ).run();
    await runRetentionCleanup(env.DB, NOW.toISOString());
    expect(await count('users')).toBe(0);
    expect(await count('plans')).toBe(0);
    expect(await count('usage_counters', "key = 'old'")).toBe(0);
  });
});

describe('schema guarantees', () => {
  it('allows at most one active recovery code per user at the database level', async () => {
    const app = createApp();
    const b = app.browser('198.51.100.96');
    await b.runPlan();
    const user = await env.DB.prepare('SELECT id FROM users').first<{ id: string }>();
    const insert = (hash: string) =>
      env.DB.prepare(
        "INSERT INTO user_tokens (user_id, token_hash, kind) VALUES (?, ?, 'recovery')",
      )
        .bind(user?.id, hash)
        .run();
    await insert('h1');
    await expect(insert('h2')).rejects.toThrow(/UNIQUE/);
  });

  it('rejects out-of-range rows via CHECK constraints', async () => {
    const app = createApp();
    const b = app.browser('198.51.100.97');
    await b.runPlan();
    const user = await env.DB.prepare('SELECT id FROM users').first<{ id: string }>();
    await expect(
      env.DB.prepare(
        `INSERT INTO plans (id, user_id, theme_id, event_type, event_date, budget_inr, guest_count,
           status, risk_level, draft_plan_json, final_plan_json)
         VALUES ('x', ?, 'welcome', 'e', '2025-01-01', 10, 1, 'completed', 'LOW', '{}', '{}')`,
      )
        .bind(user?.id)
        .run(),
    ).rejects.toThrow(/CHECK/);
  });
});
