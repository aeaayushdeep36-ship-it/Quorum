export interface ErrorBody {
  error: { code: string; message: string; retryable: boolean };
}

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryable = false,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  constructor(
    message = 'The request is not valid.',
    readonly fields?: string[],
  ) {
    super(400, 'VALIDATION_ERROR', message);
  }
}

export class UnauthorizedError extends AppError {
  constructor() {
    super(401, 'UNAUTHORIZED', 'Please start a plan first so we can recognise this device.');
  }
}

export class ForbiddenError extends AppError {
  constructor(code = 'FORBIDDEN', message = 'This request was blocked.') {
    super(403, code, message);
  }
}

export class NotFoundError extends AppError {
  constructor() {
    super(404, 'NOT_FOUND', 'Not found.');
  }
}

export class ConflictError extends AppError {
  constructor(code: string, message: string) {
    super(409, code, message);
  }
}

export class PayloadTooLargeError extends AppError {
  constructor() {
    super(413, 'PAYLOAD_TOO_LARGE', 'The request body is too large.');
  }
}

export class UnsupportedMediaTypeError extends AppError {
  constructor() {
    super(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send the request as application/json.');
  }
}

export class MethodNotAllowedError extends AppError {
  constructor(readonly allow: string[]) {
    super(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
  }
}

export class RateLimitError extends AppError {
  constructor(
    retryAfterSeconds: number,
    code = 'RATE_LIMITED',
    message = 'Too many requests. Please slow down and try again shortly.',
  ) {
    super(429, code, message, true, Math.max(1, Math.ceil(retryAfterSeconds)));
  }
}

/** Daily or global cap reached; the client may offer the recorded demo replay instead. */
export class QuotaExceededError extends RateLimitError {
  constructor(
    retryAfterSeconds: number,
    code: 'DAILY_QUOTA_EXCEEDED' | 'GLOBAL_CAP_REACHED',
    readonly demoAvailable = true,
  ) {
    super(
      retryAfterSeconds,
      code,
      code === 'GLOBAL_CAP_REACHED'
        ? 'EventTrio is at capacity right now. You can view a recorded demo instead.'
        : "You have reached today's planning limit. Try again tomorrow or view a recorded demo.",
    );
  }
}

/** The model returned output that failed schema validation twice. */
export class AgentOutputError extends AppError {
  constructor(
    readonly summary: string,
    readonly agent: string,
  ) {
    super(502, 'AGENT_OUTPUT_INVALID', 'An agent returned an unusable answer. Please retry.', true);
  }
}

/** Provider unreachable, timed out or returned a non-success status. */
export class LlmUpstreamError extends AppError {
  constructor(
    readonly upstreamStatus: number | null,
    readonly kind: 'http' | 'network' | 'timeout' = 'http',
  ) {
    super(502, 'LLM_UNAVAILABLE', 'Workhorse hit a snag. Please retry.', true);
  }
}

/** Per-run LLM call budget used up. */
export class LlmBudgetError extends AppError {
  constructor() {
    super(502, 'LLM_BUDGET_EXHAUSTED', 'This plan needed more model calls than allowed.', true);
  }
}

/** The run hit its deadline (or call budget) before a usable draft existed. */
export class RunTimeoutError extends AppError {
  constructor() {
    super(504, 'RUN_TIMEOUT', 'Planning took too long. Please retry.', true);
  }
}

/** The client disconnected; nothing should be saved or sent. */
export class RunAbortedError extends Error {
  constructor() {
    super('run aborted');
    this.name = 'RunAbortedError';
  }
}

export class DatabaseError extends AppError {
  constructor() {
    super(500, 'INTERNAL_ERROR', 'Something went wrong on our side. Please retry.', true);
  }
}

export function toErrorBody(err: AppError): ErrorBody {
  return { error: { code: err.code, message: err.message, retryable: err.retryable } };
}

/** Maps any thrown value to a safe HTTP response. Internals are logged, never returned. */
export function toHttpResponse(err: unknown): Response {
  const app =
    err instanceof AppError
      ? err
      : new AppError(
          500,
          'INTERNAL_ERROR',
          'Something went wrong on our side. Please retry.',
          true,
        );
  if (!(err instanceof AppError)) {
    console.error(JSON.stringify({ event: 'unhandled_error', name: errorName(err) }));
  }
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8' });
  if (app.retryAfterSeconds !== undefined)
    headers.set('Retry-After', String(app.retryAfterSeconds));
  if (app instanceof MethodNotAllowedError) headers.set('Allow', app.allow.join(', '));
  const body = toErrorBody(app);
  if (app instanceof QuotaExceededError) {
    (body.error as Record<string, unknown>).demoAvailable = app.demoAvailable;
  }
  return new Response(JSON.stringify(body), { status: app.status, headers });
}

/** Only the error class name is safe to log: messages can echo provider payloads. */
export function errorName(err: unknown): string {
  return err instanceof Error ? err.name : typeof err;
}

export function isUniqueViolation(err: unknown, column?: string): boolean {
  const msg =
    err instanceof Error
      ? `${err.message} ${String((err as { cause?: unknown }).cause ?? '')}`
      : '';
  if (!msg.includes('UNIQUE constraint failed')) return false;
  return column === undefined || msg.includes(column);
}
