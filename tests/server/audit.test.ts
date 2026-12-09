import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { hashIp, normalizeIp } from '../../server/limits/counters';
import { EventPlanSchema, IssueSchema } from '../../shared/schemas';
import { sanitizeText } from '../../shared/text';
import { runValidators } from '../../shared/validators';
import { count, createApp, resetDb, validPlanBody } from '../helpers/app';
import { defaultOutput, fakeLlm, goodPlan, TODAY } from '../helpers/fixtures';

beforeEach(resetDb);

// Regression tests for findings from the Phase 1 audit.

describe('merged plans always round-trip through storage', () => {
  it('truncates merged budget notes so a saved plan can always be read back', async () => {
    const graph = {
      agent_message: 'x',
      tasks: [
        { id: 'b1', type: 'budget_split', title: 'b1', depends_on: [], instructions: 'x' },
        { id: 'b2', type: 'budget_split', title: 'b2', depends_on: [], instructions: 'x' },
        { id: 's', type: 'schedule', title: 's', depends_on: [], instructions: 'x' },
        { id: 'c', type: 'checklist', title: 'c', depends_on: [], instructions: 'x' },
      ],
    };
    const long = 'n'.repeat(250);
    const split = (label: string, amount: number) => ({
      agent_message: 'ok',
      items: [
        { category: 'venue', label: `${label} venue`, amountInr: amount, rationale: '' },
        { category: 'food', label: `${label} food`, amountInr: amount, rationale: '' },
        { category: 'contingency', label: `${label} buffer`, amountInr: 2_000, rationale: '' },
      ],
      notes: long,
    });
    let budgetCalls = 0;
    const app = createApp({
      createLlm: () =>
        fakeLlm({
          mastermind: () => graph,
          workhorse: (type) =>
            type === 'budget_split'
              ? split(`t${++budgetCalls}`, 10_000)
              : defaultOutput(type, goodPlan()),
        }).llm,
    });
    const browser = app.browser();
    const { events } = await browser.runPlan();
    const final = events.at(-1);
    expect(final?.event).toBe('final');
    const planId = final?.data.planId as string;

    const res = await browser.get(`/api/plans/${planId}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { plan: unknown };
    expect(EventPlanSchema.safeParse(body.plan).success).toBe(true);
  });

  it('keeps issue ids within the schema limit for very long duplicate titles', () => {
    const plan = goodPlan();
    const title = 'T'.repeat(100);
    plan.checklist[0]!.title = title;
    plan.checklist[1]!.title = title;
    const issues = runValidators(plan, {
      budgetInr: 50_000,
      guestCount: 250,
      eventDate: '2025-07-25',
      todayIso: TODAY,
    });
    const dup = issues.find((i) => i.issueId.includes(':dup:'));
    expect(dup).toBeDefined();
    expect(dup?.issueId.length).toBeLessThanOrEqual(120);
    expect(IssueSchema.safeParse(dup).success).toBe(true);
  });
});

describe('quota accounting', () => {
  it('does not spend daily or global budget on requests rejected by the minute limit', async () => {
    const app = createApp();
    const b = app.browser('198.51.100.101');
    for (let i = 0; i < 3; i++) await b.runPlan();
    for (let i = 0; i < 4; i++)
      expect((await b.post('/api/plan', validPlanBody())).status).toBe(429);

    const read = async (scope: string) =>
      (
        await env.DB.prepare('SELECT SUM(count) AS n FROM usage_counters WHERE scope = ?')
          .bind(scope)
          .first<{ n: number }>()
      )?.n;
    expect(await read('user_run')).toBe(3);
    expect(await read('ip_run')).toBe(3);
    expect(await read('global_run')).toBe(3);
  });
});

describe('IP hashing', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['::ffff:203.0.113.7', '203.0.113.7'],
    ['2001:db8:abcd:12::1', '2001:db8:abcd:12::/64'],
    ['2001:0DB8:ABCD:0012:ffff:ffff:ffff:ffff', '2001:db8:abcd:12::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
    ['unknown', 'unknown'],
  ])('normalises %s to %s', (input, expected) => {
    expect(normalizeIp(input)).toBe(expected);
  });

  it('gives every address inside one /64 the same bucket, and another /64 a different one', async () => {
    const hash = (ip: string) =>
      hashIp(new Request('https://x.test/', { headers: { 'CF-Connecting-IP': ip } }), env);
    const a = await hash('2001:db8:1:2:aaaa::1');
    const b = await hash('2001:db8:1:2:bbbb:cccc:dddd:eeee');
    const c = await hash('2001:db8:1:3::1');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('never stores a plain hash: a salt is always applied', async () => {
    const request = new Request('https://x.test/', {
      headers: { 'CF-Connecting-IP': '203.0.113.7' },
    });
    const salted = await hashIp(request, { ...env, IP_HASH_SALT: 'a' });
    const { IP_HASH_SALT: _salt, ...withoutSalt } = env;
    const fallback = await hashIp(request, withoutSalt);
    const other = await hashIp(request, { ...env, IP_HASH_SALT: 'b' });
    expect(salted).not.toBe(other);
    expect(fallback).not.toBe(salted);
  });
});

describe('re-plan lineage', () => {
  it('still saves the new plan if the parent is deleted while the run is in flight', async () => {
    let parentId = '';
    let armed = false;
    const app = createApp({
      createLlm: () =>
        fakeLlm({
          onCall: (req) => {
            if (armed && req.agent === 'devils_advocate') {
              armed = false;
              void env.DB.prepare('DELETE FROM plans WHERE id = ?').bind(parentId).run();
            }
          },
        }).llm,
    });
    const owner = app.browser();
    parentId = (await owner.runPlan()).events.at(-1)?.data.planId as string;
    armed = true;
    const { events } = await owner.runPlan(
      { parentPlanId: parentId, overrides: { guestCount: 100 } },
      '/api/replan',
    );
    // Wait for the unawaited delete to land before asserting.
    await new Promise((r) => setTimeout(r, 20));
    expect(events.at(-1)?.event).toBe('final');
    expect(await count('plans')).toBe(1);
    expect(await count('plan_revisions')).toBe(0);
  });
});

describe('username change races', () => {
  it('lets only one of two simultaneous changes through', async () => {
    const app = createApp();
    const b = app.browser('198.51.100.110');
    await b.runPlan();
    const [one, two] = await Promise.all([
      b.patch('/api/me', { username: 'first_pick' }),
      b.patch('/api/me', { username: 'second_pick' }),
    ]);
    expect([one.status, two.status].sort()).toEqual([200, 429]);
    const me = (await (await b.get('/api/me')).json()) as { user: { username: string } };
    expect(['first_pick', 'second_pick']).toContain(me.user.username);
  });
});

describe('text sanitising', () => {
  it('removes invisible characters beyond the basic bidi and zero-width set', () => {
    const tag = String.fromCodePoint(0xe0041, 0xe0042);
    expect(sanitizeText(`a\u2028b\u2029c\u0085d\u2060e\u180Ef${tag}g`)).toBe('abcdefg');
  });

  it('keeps ordinary non-ASCII text, including emoji and Indic scripts', () => {
    expect(sanitizeText('Diwali मेला 🎉 ₹5,000')).toBe('Diwali मेला 🎉 ₹5,000');
  });
});
