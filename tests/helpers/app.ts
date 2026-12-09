import { env } from 'cloudflare:test';
import type { Env, HandlerContext, RequestData } from '../../server/env';
import type { PlanHandlerOptions } from '../../server/handlers/planRun';
import { handleApiRequest } from '../../server/middleware';
import { createRoutes, matchRoute } from '../../server/routes';
import { fakeLlm, TODAY } from './fixtures';

export const ORIGIN = 'https://eventtrio.test';
/** Fixed clock inside the TODAY (IST) day so rate-limit minute windows never roll over mid-test. */
export const NOW = new Date('2025-06-10T10:00:30.000Z');

export interface RequestInitLite {
  body?: unknown;
  rawBody?: string | ReadableStream<Uint8Array>;
  headers?: Record<string, string | null>;
  cookie?: string | null;
  ip?: string;
  signal?: AbortSignal;
  /** Skip the default same-origin and client headers on non-GET requests. */
  bare?: boolean;
}

export interface AppOptions extends PlanHandlerOptions {
  envOverrides?: Partial<Env>;
}

export function createApp(options: AppOptions = {}) {
  const pending: Promise<unknown>[] = [];
  const fake = options.createLlm ? null : fakeLlm({});
  const { envOverrides: _ignored, createLlm: providedLlm, ...handlerOptions } = options;
  const llmFactory = providedLlm ?? (fake ? () => fake.llm : undefined);
  const routes = createRoutes({
    now: () => NOW,
    cleanupChance: 0,
    ...handlerOptions,
    ...(llmFactory ? { createLlm: llmFactory } : {}),
  });
  const appEnv = { ...(env as unknown as Env), DB: env.DB, ...options.envOverrides } as Env;

  async function call(method: string, path: string, init: RequestInitLite = {}): Promise<Response> {
    const headers = new Headers();
    headers.set('CF-Connecting-IP', init.ip ?? '203.0.113.7');
    if (!init.bare && method !== 'GET') {
      headers.set('Origin', ORIGIN);
      headers.set('X-EventTrio-Client', 'web');
    }
    const hasJson = init.body !== undefined;
    if (hasJson) headers.set('Content-Type', 'application/json');
    if (init.cookie) headers.set('Cookie', init.cookie);
    for (const [k, v] of Object.entries(init.headers ?? {})) {
      if (v === null) headers.delete(k);
      else headers.set(k, v);
    }
    const body = hasJson ? JSON.stringify(init.body) : (init.rawBody ?? null);
    const request = new Request(`${ORIGIN}${path}`, {
      method,
      headers,
      body: method === 'GET' ? null : body,
      ...(init.signal ? { signal: init.signal } : {}),
      ...(typeof body === 'object' && body !== null ? { duplex: 'half' } : {}),
    } as RequestInit);

    const url = new URL(request.url);
    const matched = matchRoute(routes, url.pathname);
    const data: RequestData = { user: null, tokenHash: null };
    const ctx: HandlerContext = {
      request,
      env: appEnv,
      params: matched?.params ?? {},
      data,
      waitUntil: (p) => void pending.push(p),
    };
    return handleApiRequest(
      ctx,
      async () => {
        const handler = matched?.handlers[method as 'GET'];
        if (!matched || !handler) {
          const { NotFoundError, MethodNotAllowedError } = await import('../../server/errors');
          if (!matched) throw new NotFoundError();
          throw new MethodNotAllowedError(Object.keys(matched.handlers));
        }
        return await handler(ctx);
      },
      () => NOW,
    );
  }

  return {
    call,
    /** Waits for background work (the SSE run) to finish. */
    settle: async (): Promise<void> => {
      await Promise.allSettled(pending.splice(0));
    },
    browser: (ip = '203.0.113.7') =>
      new Browser(call, ip, async () => void (await Promise.allSettled(pending.splice(0)))),
    fake,
  };
}

export type App = ReturnType<typeof createApp>;

/** A cookie-jar client, like one browser profile. */
export class Browser {
  cookie: string | null = null;
  constructor(
    private readonly callFn: App['call'],
    readonly ip: string,
    private readonly settle: () => Promise<void>,
  ) {}

  async request(method: string, path: string, init: RequestInitLite = {}): Promise<Response> {
    const res = await this.callFn(method, path, {
      ip: this.ip,
      cookie: this.cookie,
      ...init,
    });
    for (const sc of res.headers.getSetCookie()) {
      const [pair = ''] = sc.split(';');
      const [name = '', value = ''] = pair.split('=');
      if (/Max-Age=0/i.test(sc) || value === '') this.cookie = null;
      else this.cookie = `${name}=${value}`;
    }
    return res;
  }

  get(path: string): Promise<Response> {
    return this.request('GET', path);
  }
  post(path: string, body?: unknown): Promise<Response> {
    return this.request('POST', path, body === undefined ? {} : { body });
  }
  patch(path: string, body: unknown): Promise<Response> {
    return this.request('PATCH', path, { body });
  }
  delete(path: string, body?: unknown): Promise<Response> {
    return this.request('DELETE', path, body === undefined ? {} : { body });
  }

  /** Runs a plan and returns the parsed SSE events once the stream closes. */
  async runPlan(
    body: unknown = validPlanBody(),
    path = '/api/plan',
  ): Promise<{ response: Response; events: SseFrame[] }> {
    const response = await this.post(path, body);
    const events = response.headers.get('Content-Type')?.includes('text/event-stream')
      ? parseSse(await response.text())
      : [];
    await this.settle();
    return { response, events };
  }
}

export interface SseFrame {
  event: string;
  data: Record<string, unknown>;
}

export function parseSse(text: string): SseFrame[] {
  const frames: SseFrame[] = [];
  for (const block of text.split('\n\n')) {
    const lines = block.split('\n').filter((l) => !l.startsWith(':'));
    const event = lines.find((l) => l.startsWith('event: '))?.slice(7);
    const data = lines.find((l) => l.startsWith('data: '))?.slice(6);
    if (event && data) frames.push({ event, data: JSON.parse(data) as Record<string, unknown> });
  }
  return frames;
}

export function validPlanBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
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

export async function count(table: string, where = '1=1', ...binds: unknown[]): Promise<number> {
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)
    .bind(...binds)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function resetDb(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM usage_counters'),
    env.DB.prepare('DELETE FROM plan_revisions'),
    env.DB.prepare('DELETE FROM plan_events'),
    env.DB.prepare('DELETE FROM plans'),
    env.DB.prepare('DELETE FROM user_tokens'),
    env.DB.prepare('DELETE FROM users'),
  ]);
}

export { TODAY };
