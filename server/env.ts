export interface Env {
  DB: D1Database;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  /** Optional Groq key: when set, Groq is the last-resort fallback if Gemini keeps failing. */
  GROQ_API_KEY?: string;
  GROQ_MODEL?: string;
  /** Optional Cloudflare AI Gateway base URL for Google AI Studio. */
  AI_GATEWAY_URL?: string;
  IP_HASH_SALT?: string;
  GLOBAL_DAILY_RUN_CAP?: string;
}

export interface UserRecord {
  id: string;
  username: string;
  isAutoUsername: boolean;
  usernameChangedAt: string | null;
  createdAt: string;
  lastSeenAt: string;
}

/** Per-request data attached by `functions/_middleware.ts`. */
export interface RequestData {
  user: UserRecord | null;
  /** SHA-256 hex of the device token presented on this request, if any. */
  tokenHash: string | null;
  /** Full Set-Cookie value to send on the response (sliding refresh). */
  setCookie?: string;
}

/** The subset of Pages `EventContext` the handlers use, so they can be tested without Pages. */
export interface HandlerContext {
  request: Request;
  env: Env;
  params: Record<string, string | string[] | undefined>;
  data: RequestData;
  waitUntil(promise: Promise<unknown>): void;
}
