import type { z } from 'zod';
import {
  LLM_CALL_TIMEOUT_MS,
  MAX_LLM_CALLS_PER_RUN,
  MAX_RETRIES_PER_CALL,
} from '../../shared/constants';
import type { Env } from '../env';
import { AgentOutputError, LlmBudgetError, LlmUpstreamError, RunAbortedError } from '../errors';

export interface LlmBudget {
  used: number;
  max: number;
}

export function createLlmBudget(max: number = MAX_LLM_CALLS_PER_RUN): LlmBudget {
  return { used: 0, max };
}

export interface StructuredLlmRequest<T> {
  /** Agent name, used for logging and error attribution only. */
  agent: string;
  schema: z.ZodType<T>;
  systemPrompt: string;
  userPrompt: string;
  maxOutputTokens: number;
  signal: AbortSignal;
  temperature?: number;
}

/** What agents depend on; tests substitute a fake. */
export type StructuredLlm = <T>(request: StructuredLlmRequest<T>) => Promise<T>;

export interface LlmClientOptions {
  env: Env;
  budget?: LlmBudget;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const DEFAULT_MODEL = 'gemini-3.1-flash-lite';
const GOOGLE_BASE = 'https://generativelanguage.googleapis.com';

export function createGeminiLlm(options: LlmClientOptions): StructuredLlm {
  const budget = options.budget ?? createLlmBudget();
  return (request) =>
    callStructuredLlm({
      ...request,
      env: options.env,
      budget,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    });
}

export type CallArgs<T> = StructuredLlmRequest<T> & {
  env: Env;
  budget: LlmBudget;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

export async function callStructuredLlm<T>(args: CallArgs<T>): Promise<T> {
  const { env, schema, signal, agent } = args;
  // Wrapped so etch keeps its global receiver; calling it as a property throws 'Illegal invocation'.
  const doFetch: typeof fetch = args.fetchImpl ?? ((input, init) => fetch(input, init));
  const timeoutMs = args.timeoutMs ?? LLM_CALL_TIMEOUT_MS;
  let userPrompt = args.userPrompt;
  let lastFailure: 'parse' | 'upstream' = 'upstream';
  let lastUpstream: LlmUpstreamError | null = null;
  let lastSummary = '';

  for (let attempt = 0; attempt <= MAX_RETRIES_PER_CALL; attempt++) {
    if (signal.aborted) throw new RunAbortedError();
    if (args.budget.used >= args.budget.max) throw new LlmBudgetError();
    args.budget.used++;

    let text: string;
    const callStart = Date.now();
    try {
      text = await requestGemini({
        env,
        doFetch,
        systemPrompt: args.systemPrompt,
        userPrompt,
        maxOutputTokens: args.maxOutputTokens,
        temperature: args.temperature ?? 0.4,
        // First try fails fast (calls normally take 2-5s; a stalled one rarely recovers); the retry waits longer.
        signal: AbortSignal.any([
          signal,
          AbortSignal.timeout(
            attempt === 0 ? Math.min(timeoutMs, FIRST_ATTEMPT_TIMEOUT_MS) : timeoutMs,
          ),
        ]),
      });
    } catch (err) {
      if (signal.aborted) throw new RunAbortedError();
      lastFailure = 'upstream';
      lastUpstream =
        err instanceof LlmUpstreamError
          ? err
          : new LlmUpstreamError(null, isTimeout(err) ? 'timeout' : 'network');
      console.log(
        JSON.stringify({
          event: 'llm_upstream_failure',
          agent,
          attempt,
          kind: lastUpstream.kind,
          status: lastUpstream.upstreamStatus,
        }),
      );
      // 4xx other than 429 will not improve on retry.
      const status = lastUpstream.upstreamStatus;
      if (status !== null && status >= 400 && status < 500 && status !== 429) throw lastUpstream;
      // Rate limited: give the provider a moment before the single retry (abortable).
      if (status === 429 && attempt < MAX_RETRIES_PER_CALL)
        await pause(RATE_LIMIT_BACKOFF_MS, signal);
      continue;
    }

    const parsed = parseAndValidate(text, schema);
    console.log(
      JSON.stringify({
        event: 'llm_call',
        agent,
        attempt,
        ms: Date.now() - callStart,
        valid: parsed.ok,
      }),
    );
    if (parsed.ok) return parsed.value;
    lastFailure = 'parse';
    lastSummary = parsed.summary;
    console.log(
      JSON.stringify({
        event: 'llm_invalid_output',
        agent,
        attempt,
        summary: parsed.summary.slice(0, 300),
      }),
    );
    userPrompt = `${args.userPrompt}\n\nYour previous reply was rejected: ${parsed.summary}\nReply again with ONLY the corrected JSON.`;
  }

  if (lastFailure === 'parse') throw new AgentOutputError(lastSummary, agent);
  throw lastUpstream ?? new LlmUpstreamError(null, 'network');
}

const RATE_LIMIT_BACKOFF_MS = 2_500;
const FIRST_ATTEMPT_TIMEOUT_MS = 25_000;

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

function isTimeout(err: unknown): boolean {
  return err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
}

function parseAndValidate<T>(
  text: string,
  schema: z.ZodType<T>,
): { ok: true; value: T } | { ok: false; summary: string } {
  let json: unknown;
  try {
    json = JSON.parse(stripFences(text));
  } catch {
    return { ok: false, summary: 'The reply was not valid JSON.' };
  }
  const result = schema.safeParse(json);
  if (result.success) return { ok: true, value: result.data };
  const summary = result.error.issues
    .slice(0, 8)
    .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    .join('; ')
    .slice(0, 600);
  return { ok: false, summary };
}

function stripFences(text: string): string {
  const trimmed = text.trim();
  const m = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return m?.[1] ?? trimmed;
}

interface GeminiCall {
  env: Env;
  doFetch: typeof fetch;
  systemPrompt: string;
  userPrompt: string;
  maxOutputTokens: number;
  temperature: number;
  signal: AbortSignal;
}

async function requestGemini(call: GeminiCall): Promise<string> {
  const { env } = call;
  if (!env.GEMINI_API_KEY) {
    console.error(JSON.stringify({ event: 'llm_not_configured' }));
    throw new LlmUpstreamError(null, 'network');
  }
  const model = env.GEMINI_MODEL || DEFAULT_MODEL;
  const base = (env.AI_GATEWAY_URL || GOOGLE_BASE).replace(/\/+$/, '');
  const url = `${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const response = await call.doFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: call.systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: call.userPrompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        maxOutputTokens: call.maxOutputTokens,
        temperature: call.temperature,
      },
    }),
    signal: call.signal,
  });
  if (!response.ok) {
    // Never read or log the body: provider errors can echo request details.
    await response.body?.cancel();
    throw new LlmUpstreamError(response.status, 'http');
  }
  const body: unknown = await response.json();
  return extractText(body);
}

function extractText(body: unknown): string {
  const candidates = (body as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates)) return '';
  const parts = (candidates[0] as { content?: { parts?: unknown } } | undefined)?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .map((p) =>
      typeof (p as { text?: unknown }).text === 'string' ? (p as { text: string }).text : '',
    )
    .join('');
}
