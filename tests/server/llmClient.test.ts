import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { Env } from '../../server/env';
import {
  AgentOutputError,
  LlmBudgetError,
  LlmUpstreamError,
  RunAbortedError,
} from '../../server/errors';
import { callStructuredLlm, createLlmBudget } from '../../server/llm/client';

const SECRET = 'sk-super-secret-key-123';
const env = { GEMINI_API_KEY: SECRET } as unknown as Env;
const schema = z.object({ answer: z.string() });

function reply(text: string): Response {
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), {
    status: 200,
  });
}

function call(
  fetchImpl: typeof fetch,
  extra: Partial<Parameters<typeof callStructuredLlm>[0]> = {},
) {
  return callStructuredLlm({
    agent: 'workhorse',
    schema,
    systemPrompt: 'system',
    userPrompt: 'user',
    maxOutputTokens: 321,
    signal: new AbortController().signal,
    env,
    budget: createLlmBudget(),
    fetchImpl,
    backoffMs: 0,
    ...extra,
  });
}

afterEach(() => vi.restoreAllMocks());

describe('callStructuredLlm', () => {
  it('calls Gemini Flash in JSON mode with the key in a header, never the URL', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => reply('{"answer":"ok"}'));
    await expect(call(fetchImpl)).resolves.toEqual({ answer: 'ok' });

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent',
    );
    expect(url).not.toContain(SECRET);
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe(SECRET);
    const body = JSON.parse(init.body as string);
    expect(body.generationConfig).toMatchObject({
      responseMimeType: 'application/json',
      maxOutputTokens: 321,
    });
    expect(body.systemInstruction.parts[0].text).toBe('system');
  });

  it('calls the global fetch with its own receiver (no "Illegal invocation")', async () => {
    // workerd throws when fetch is invoked as a property of another object.
    vi.stubGlobal('fetch', function (this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
      return Promise.resolve(reply('{"answer":"global"}'));
    });
    try {
      const { fetchImpl: _unused, ...rest } = {
        fetchImpl: undefined,
        agent: 'workhorse',
        schema,
        systemPrompt: 's',
        userPrompt: 'u',
        maxOutputTokens: 10,
        signal: new AbortController().signal,
        env,
        budget: createLlmBudget(),
      };
      await expect(callStructuredLlm(rest)).resolves.toEqual({ answer: 'global' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('honours GEMINI_MODEL and the AI Gateway base URL', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => reply('{"answer":"ok"}'));
    await call(fetchImpl, {
      env: {
        GEMINI_API_KEY: SECRET,
        GEMINI_MODEL: 'gemini-3.1-flash-lite',
        AI_GATEWAY_URL: 'https://gateway.ai.cloudflare.com/v1/acct/gw/google-ai-studio/',
      } as unknown as Env,
    });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      'https://gateway.ai.cloudflare.com/v1/acct/gw/google-ai-studio/v1beta/models/gemini-3.1-flash-lite:generateContent',
    );
  });

  it('accepts JSON wrapped in a code fence', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => reply('```json\n{"answer":"fenced"}\n```'));
    await expect(call(fetchImpl)).resolves.toEqual({ answer: 'fenced' });
  });

  it('retries once with the validation summary, then succeeds', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(reply('{"answer":42}'))
      .mockResolvedValueOnce(reply('{"answer":"fixed"}'));
    await expect(call(fetchImpl)).resolves.toEqual({ answer: 'fixed' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const second = JSON.parse((fetchImpl.mock.calls[1] as [string, RequestInit])[1].body as string);
    expect(second.contents[0].parts[0].text).toContain('answer');
    expect(second.contents[0].parts[0].text).toContain('rejected');
  });

  it('throws AgentOutputError after the single retry (two calls total)', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => reply('not json at all'));
    await expect(call(fetchImpl)).rejects.toBeInstanceOf(AgentOutputError);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('retries transient upstream failures once', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('boom', { status: 503 }))
      .mockResolvedValueOnce(reply('{"answer":"ok"}'));
    await expect(call(fetchImpl)).resolves.toEqual({ answer: 'ok' });

    const rate = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('slow down', { status: 429 }))
      .mockResolvedValueOnce(reply('{"answer":"ok"}'));
    await expect(call(rate)).resolves.toEqual({ answer: 'ok' });
  });

  it('retries on the fallback model after an upstream failure', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('overloaded', { status: 503 }))
      .mockResolvedValueOnce(reply('{"answer":"ok"}'));
    await expect(call(fetchImpl)).resolves.toEqual({ answer: 'ok' });
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain('gemini-3.1-flash-lite');
    expect(String(fetchImpl.mock.calls[1]?.[0])).toContain('gemini-3.5-flash-lite');
  });
  it('throws LlmUpstreamError after the initial call and three retries', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('', { status: 500 }));
    await expect(call(fetchImpl)).rejects.toBeInstanceOf(LlmUpstreamError);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  describe('Groq fallback', () => {
    const groqEnv = { GEMINI_API_KEY: SECRET, GROQ_API_KEY: 'groq-test-key' } as unknown as Env;
    const groqReply = (text: string) =>
      new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), { status: 200 });
    const routed = (groq: () => Response) =>
      vi.fn<typeof fetch>(async (url) =>
        String(url).includes('api.groq.com') ? groq() : new Response('', { status: 503 }),
      );

    it('falls over to Groq once Gemini has used its retries', async () => {
      const fetchImpl = routed(() => groqReply('{"answer":"from groq"}'));
      await expect(call(fetchImpl, { env: groqEnv })).resolves.toEqual({ answer: 'from groq' });
      expect(fetchImpl).toHaveBeenCalledTimes(5);
      const [url, init] = fetchImpl.mock.calls[4] as [string, RequestInit];
      expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer groq-test-key');
      expect(JSON.parse(String(init.body)).response_format).toEqual({ type: 'json_object' });
    });

    it('does not call Groq when Gemini recovers', async () => {
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response('', { status: 503 }))
        .mockResolvedValueOnce(reply('{"answer":"ok"}'));
      await expect(call(fetchImpl, { env: groqEnv })).resolves.toEqual({ answer: 'ok' });
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    });

    it('stops after a single failed Groq attempt', async () => {
      const fetchImpl = routed(() => new Response('', { status: 500 }));
      await expect(call(fetchImpl, { env: groqEnv })).rejects.toBeInstanceOf(LlmUpstreamError);
      expect(fetchImpl).toHaveBeenCalledTimes(5);
    });
  });
  it('does not retry client errors such as a rejected key', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('', { status: 403 }));
    await expect(call(fetchImpl)).rejects.toMatchObject({ upstreamStatus: 403 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('times out slow calls with a retryable upstream error', async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
    );
    await expect(call(fetchImpl, { timeoutMs: 20 })).rejects.toMatchObject({ kind: 'timeout' });
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it('throws RunAbortedError without calling out when the signal is already aborted', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const controller = new AbortController();
    controller.abort();
    await expect(call(fetchImpl, { signal: controller.signal })).rejects.toBeInstanceOf(
      RunAbortedError,
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('stops with RunAbortedError when the client aborts mid-call', async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
          queueMicrotask(() => controller.abort());
        }),
    );
    await expect(call(fetchImpl, { signal: controller.signal })).rejects.toBeInstanceOf(
      RunAbortedError,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('enforces the per-run call budget', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => reply('{"answer":"ok"}'));
    const budget = createLlmBudget(1);
    await call(fetchImpl, { budget });
    await expect(call(fetchImpl, { budget })).rejects.toBeInstanceOf(LlmBudgetError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('fails without calling out when no key is configured', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(call(fetchImpl, { env: {} as Env })).rejects.toBeInstanceOf(LlmUpstreamError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('never logs the key or provider response bodies', async () => {
    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...a) => void logs.push(a.join(' ')));
    vi.spyOn(console, 'error').mockImplementation((...a) => void logs.push(a.join(' ')));
    const echoing = vi.fn<typeof fetch>(
      async () => new Response(`bad key ${SECRET}`, { status: 500 }),
    );
    const err = await call(echoing).catch((e: unknown) => e);
    expect(String((err as Error).message)).not.toContain(SECRET);
    expect(logs.join('\n')).not.toContain(SECRET);
  });
});
