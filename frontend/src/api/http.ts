/** Thin fetch wrapper for the same-origin Quorum API. */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryable = false,
    readonly demoAvailable = false,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface ErrorEnvelope {
  error?: { code?: string; message?: string; retryable?: boolean; demoAvailable?: boolean };
}

export async function toApiError(response: Response): Promise<ApiError> {
  let body: ErrorEnvelope = {};
  try {
    body = (await response.json()) as ErrorEnvelope;
  } catch {
    // Non-JSON error body (for example a proxy page); fall through to defaults.
  }
  const retryAfter = Number(response.headers.get('Retry-After'));
  return new ApiError(
    response.status,
    body.error?.code ?? 'HTTP_ERROR',
    body.error?.message ?? `Request failed (${response.status}).`,
    body.error?.retryable ?? false,
    body.error?.demoAvailable ?? false,
    Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
  );
}

export const CLIENT_HEADERS = { 'X-EventTrio-Client': 'web' } as const;

export async function api<T = unknown>(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  const headers: Record<string, string> = {};
  if (method !== 'GET') Object.assign(headers, CLIENT_HEADERS);
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server. Check your connection.', true);
  }
  if (!response.ok) throw await toApiError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** Friendly text for the error codes the UI is likely to show. */
export function describeError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'RATE_LIMITED':
      case 'NEW_IDENTITY_LIMIT':
        return err.retryAfterSeconds
          ? `Too many requests. Please wait about ${err.retryAfterSeconds}s and try again.`
          : 'Too many requests. Please wait a moment and try again.';
      case 'DAILY_QUOTA_EXCEEDED':
      case 'GLOBAL_CAP_REACHED':
        return `${err.message} The recorded demo scenarios below still work.`;
      default:
        return err.message;
    }
  }
  return err instanceof Error ? err.message : 'Something went wrong. Please retry.';
}
