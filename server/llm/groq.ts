import { LlmUpstreamError } from '../errors';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';

export interface GroqCall {
  apiKey: string;
  /** Overrides the default model (`GROQ_MODEL`). */
  model?: string;
  doFetch: typeof fetch;
  systemPrompt: string;
  userPrompt: string;
  maxOutputTokens: number;
  temperature: number;
  signal: AbortSignal;
}

/** One chat completion in JSON mode against Groq's OpenAI-compatible API; returns the raw text. */
export async function requestGroq(call: GroqCall): Promise<string> {
  const response = await call.doFetch(GROQ_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${call.apiKey}` },
    body: JSON.stringify({
      model: call.model || DEFAULT_GROQ_MODEL,
      messages: [
        { role: 'system', content: call.systemPrompt },
        { role: 'user', content: call.userPrompt },
      ],
      response_format: { type: 'json_object' },
      max_tokens: call.maxOutputTokens,
      temperature: call.temperature,
    }),
    signal: call.signal,
  });
  if (!response.ok) {
    // Never read or log the body: provider errors can echo request details.
    await response.body?.cancel();
    throw new LlmUpstreamError(response.status, 'http');
  }
  return extractText(await response.json());
}

function extractText(body: unknown): string {
  const choices = (body as { choices?: unknown }).choices;
  if (!Array.isArray(choices)) return '';
  const content = (choices[0] as { message?: { content?: unknown } } | undefined)?.message?.content;
  return typeof content === 'string' ? content : '';
}
