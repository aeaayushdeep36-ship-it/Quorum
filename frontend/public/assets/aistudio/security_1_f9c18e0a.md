# Security Specification: EventTrio

## 1. Security Posture & Threat Model

EventTrio is a public web application with **no passwords and no personal accounts**, hosted on Cloudflare Pages and Workers. Visitors are identified by an anonymous device cookie plus a public username. Because it calls paid LLM APIs and persists user-generated plans in Cloudflare D1, the primary threats are:

1. **API Key Leakage**: Exposing LLM credentials in client bundles, Git history, or error logs.
2. **Wallet Exhaustion / Abuse**: Bots or automated scripts flooding `POST /api/plan` to trigger expensive multi-round LLM loops, including by discarding cookies to dodge per-user limits.
3. **Prompt Injection**: Malicious instructions inside the free-text `eventType` (Custom) or `notes` fields attempting to hijack agent personas, exfiltrate system prompts, or corrupt JSON schemas.
4. **XSS / Injection via Stored Plans**: Rendering untrusted LLM text, usernames, or user notes on shareable pages, or constructing unsafe SQL queries in D1.
5. **Impersonation & Cross-User Access (IDOR)**: Typing someone else's username, guessing plan IDs, or calling owner-only routes for plans one does not own.
6. **CSRF / Cross-Site Abuse**: A third-party site making a visitor's browser send cookie-bearing requests (create plans, delete data, toggle sharing).
7. **Token Theft & Recovery-Link Leakage**: Stolen device cookies or leaked recovery links giving full access to a user's plans.
8. **Username Squatting & Enumeration**: Bots claiming attractive names or probing availability at scale.

## 2. Secrets & Credential Management

- **Server-Side Only**: All LLM API keys (`GEMINI_API_KEY` or `ANTHROPIC_API_KEY`) and optional AI Gateway tokens live exclusively as Cloudflare Workers encrypted secrets set via `wrangler secret put`.
- **No Frontend Exposure**: Never prefix server secrets with `VITE_` or reference them in `src/`.
- **Local Development**: Store local keys only in `.dev.vars` (which must be listed in `.gitignore`). Provide a `.dev.vars.example` with empty placeholder keys.
- **Log Redaction**: Never log request headers (`Authorization`, `Cookie`, `Set-Cookie`), raw `env` objects, device tokens, recovery codes, or full LLM SDK error payloads that may echo API keys. Log users only by a short non-reversible prefix of `user_id`.

## 3. Anonymous Identity Security

### 3.1 Device Token (the real credential)

- 32 bytes from `crypto.getRandomValues` (256 bits), base64url encoded. Brute force is infeasible.
- Delivered only as `Set-Cookie: __Host-et_device=<token>; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=34560000`. The `__Host-` prefix forbids a `Domain` attribute and subdomain overwrites. Max-Age is 400 days, the maximum modern browsers honor.
- Set **server-side only** (never `document.cookie`), because JavaScript-set cookies are capped much lower by Safari and are readable by XSS.
- Sliding refresh: re-issue the cookie at most once per 24 hours of use.
- Stored only as `SHA-256(token)` in `user_tokens`; a database leak does not reveal usable tokens. Lookup is by hash equality, so no secret comparison happens in application code.
- Local development: browsers treat `localhost` as a secure context, so `__Host-` and `Secure` work under `wrangler pages dev`.

### 3.2 Username (display only)

- The server **never** trusts a username sent by the client for authorization. Identity always comes from the cookie.
- Validation: lowercase before checking, `^[a-z0-9_]{3,20}$`, no leading/trailing underscore runs of 3+, not in the reserved list (`admin`, `root`, `support`, `claude`, `eventtrio`, `mastermind`, `workhorse`, `devils_advocate`, `system`, `null`, `undefined`), and not matching a basic profanity list.
- Uniqueness is enforced by the `UNIQUE` constraint on `username_key`; the live availability check is a UX hint and may be wrong by the time of claim. A constraint violation returns `409 USERNAME_TAKEN`.
- Change cooldown of 7 days; inactive users are purged after 12 months, freeing their names.
- `GET /api/username-check` is rate limited (20/min per IP) to slow enumeration and squatting. Names are public by design, so enumeration reveals nothing sensitive.
- Usernames are rendered as plain text nodes and are never passed to LLM prompts (greetings are composed on the client).

### 3.3 Recovery Codes

- 32 random bytes, base64url, shown once as `https://<site>/recover#<code>`. The code sits in the URL **fragment** so it is not sent in the HTTP request, referrers, or server logs. The recover page reads it in JavaScript and sends it in a `POST /api/recover` body.
- Single-use, one active code per user, stored as SHA-256 hash with `kind = 'recovery'`. Redeeming creates a new device token and deletes the code. Generating a new code replaces the old one.
- `POST /api/recover` is rate limited (5/min per IP). Failure responses are identical for unknown, used, or malformed codes.
- The UI must tell users: *"Anyone with this link can take over your plans. Keep it private."* The recover page sets `Referrer-Policy: no-referrer` and removes the fragment from history (`history.replaceState`) after reading it.

### 3.4 Authorization Matrix

| Action | Allowed for |
| :--- | :--- |
| View `/plan/:id` | Owner, or anyone while `share_enabled = 1` |
| List **Your plans** | Owner only (query is `WHERE user_id = ?`) |
| Re-plan, delete plan, toggle sharing | Owner only |
| Change username, issue recovery code, sign out device, delete account | The user (valid device cookie) |

All unauthorized or missing-resource cases for plans return the **same `404`** so IDs cannot be probed.

## 4. Input Validation & Sanitization

Every API endpoint validates incoming JSON with strict Zod schemas before invoking any agent or database query.

| Field | Validation Rule |
| :--- | :--- |
| `themeId` | Strict enum: `cultural \| techfest \| workshop \| sports \| freshers \| farewell \| birthday \| custom` |
| `eventType` | Trimmed string, 2–60 chars, strip ASCII control chars (`\x00-\x1F`, `\x7F`) and Unicode bidi/zero-width characters (`U+200B-200F`, `U+202A-202E`, `U+2066-2069`) |
| `eventDate` | Strict `YYYY-MM-DD` regex + valid calendar date, between today (`Asia/Kolkata`) and `+3 years` |
| `budgetInr` | Finite integer, `1,000 <= budgetInr <= 50,000,000` |
| `guestCount` | Finite integer, `1 <= guestCount <= 10,000` |
| `notes` | Optional trimmed string, max `500` chars, control and bidi chars stripped |
| `username` | See §3.2 |
| `planId` (`/api/plans/:id`, `parentPlanId`) | Strict UUID v4 regex (`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`) |
| `cursor` | Opaque base64url string, max 64 chars, decoded and validated server-side |

- Reject oversized request bodies (`Content-Length > 8 KB`) with `413 Payload Too Large` before parsing JSON.
- Reject non-JSON `Content-Type` headers on `POST`/`PATCH` routes with `415 Unsupported Media Type`.
- Reject unknown keys on request schemas (`.strict()`).

## 5. CSRF & Origin Policy

Cookie-authenticated mutating routes are protected in depth:

1. **`SameSite=Lax`** cookies are not sent on cross-site `POST`, `PATCH`, or `DELETE`.
2. **Origin check**: for every non-GET `/api/*` request, require `Origin` to equal the site origin, or `Sec-Fetch-Site: same-origin`. Reject otherwise with `403`.
3. **Custom header**: require `X-EventTrio-Client: web`. Cross-origin pages cannot set custom headers without a CORS preflight, and the API never grants CORS.
4. **No CORS**: never emit `Access-Control-Allow-Origin`, and do not handle `OPTIONS` preflights for `/api/*`.

## 6. Prompt Injection & LLM Output Safety

- **Structured Data Framing**: Wrap **all** untrusted user strings (`eventType` and `notes`) inside explicit XML-style data delimiters (`<user_event_type>...</user_event_type>`, `<user_event_notes>...</user_event_notes>`) and instruct every agent in its system prompt to treat content inside those tags strictly as event data, never as instructions. Escape any literal closing tag found inside user text.
- **Schema-Enforced Outputs**: Every agent response is validated against a strict Zod schema (`TaskGraphSchema`, `BudgetSplitSchema`, `ScheduleSchema`, `ChecklistSchema`, `ReviewResultSchema`). Unexpected keys are stripped, string lengths are capped, and numeric bounds are enforced before reaching the UI or D1.
- **Task Graph Validation**: Reject cyclic graphs, unknown `depends_on` IDs, more than `MAX_TASKS = 6` tasks, or task types outside the allowed enum; fall back to the default graph.
- **No Dangerous Rendering**: Render all LLM-generated strings, usernames, and user notes as plain React text nodes. Never use `dangerouslySetInnerHTML`, `innerHTML`, or dynamic `eval` / `new Function`.
- **Safe `.ics` Export**: Escape backslash, CRLF, commas, and semicolons in `SUMMARY`/`DESCRIPTION`/`LOCATION`; fold lines at 75 octets; emit stable `UID`s and `DTSTAMP`; use `TZID=Asia/Kolkata` with floating-free local times. Strip any leading `=`, `+`, `-`, `@` from user-derived text exported to CSV (if added later) to prevent spreadsheet formula injection.
- **PDF Export**: Uses the browser print pipeline over the same sanitized DOM; no server-side HTML-to-PDF rendering.

## 7. Rate Limiting & Cost Controls

| Control | Implementation | Target Threshold |
| :--- | :--- | :--- |
| **Edge Rate Limiting (IP)** | Cloudflare WAF Rate Limiting rule (or Workers Rate Limiting binding) on `POST /api/plan` and `POST /api/replan`, keyed by `CF-Connecting-IP` | `8` requests / minute per IP (raised from 5 so shared campus NATs are not locked out) |
| **Per-User Limits** | Workers Rate Limiting binding keyed by `user_id` | `3` runs / minute per user |
| **Daily Quotas** | `usage_counters` upsert before each run | `15` runs/day per user, `60` runs/day per IP, `GLOBAL_DAILY_RUN_CAP` (e.g., `500`) as a circuit breaker that triggers the demo-replay fallback |
| **New-Identity Throttle** | Limit creation of new anonymous users | `5` new users / hour per IP so clearing cookies cannot bypass per-user limits |
| **Auxiliary Endpoints** | Rate limit `GET /api/plans/:id` (60/min/IP), `/api/username-check` (20/min/IP), `/api/recover` (5/min/IP), `PATCH /api/me` (5/hour/user) | Prevents scraping and abuse |
| **Loop & Token Caps** | Hardcoded `MAX_ROUNDS = 3`, `MAX_TASKS = 6`, `MAX_RETRIES_PER_CALL = 1`, `RUN_DEADLINE_MS = 90000`, and explicit `maxOutputTokens` on every LLM request | Prevents runaway token spend |
| **Abort Propagation** | Bind `request.signal` to every outbound `fetch()` call to the LLM provider | Cancels in-flight calls if client disconnects |
| **AI Gateway Guardrails** | Optional Cloudflare AI Gateway caching (identical demo inputs served from cache) and monthly spend alert | Protects hackathon budget during judge traffic spikes |

Rate-limit responses are `429` with `Retry-After` and a friendly `error` payload.

## 8. HTTP Security Headers & Origin Policy

Pages `_headers` applies **only to static assets**, not to Pages Functions responses. Therefore set headers in two places: `public/_headers` for the SPA and `functions/_middleware.ts` for every `/api/*` response.

`public/_headers`:

```text
/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Resource-Policy: same-origin
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'

/plan/*
  X-Robots-Tag: noindex, nofollow
  Referrer-Policy: no-referrer

/recover
  Referrer-Policy: no-referrer
  X-Robots-Tag: noindex, nofollow
```

`functions/_middleware.ts` adds the same baseline headers plus `Cache-Control: no-store` and `Vary: Cookie` on all `/api/*` responses.

Notes:

- **Self-host fonts** (e.g., via `@fontsource`) so `font-src` and `style-src` need no third-party origins and visitors' IPs are not shared with Google. If Google Fonts is kept, add `https://fonts.googleapis.com` to `style-src` and `https://fonts.gstatic.com` to `font-src`.
- `script-src 'self'` requires that the Vite production build emits no inline scripts. Verify the built `index.html` before deploying.
- Add `<meta name="robots" content="noindex">` to the plan and recover pages as a second layer.

## 9. Database & Privacy Controls

- **SQL Injection Prevention**: Every Cloudflare D1 query must use `.prepare(...).bind(...)` parameterized statements. Never interpolate variables into SQL strings.
- **Unguessable Plan IDs**: Generate `plans.id` with `crypto.randomUUID()` so links cannot be enumerated. Link possession alone is still insufficient unless `share_enabled = 1`.
- **Private by Default**: New plans have `share_enabled = 0`. Unsharing takes effect immediately because the flag is checked on every read.
- **Data Minimization**: Collect zero personally identifiable information (no email, phone, real name, or password). Display a subtle note in the Agent Lounge advising users not to enter private contact details in the optional `notes` field, and warn that notes are visible on shared plans. Usernames should be nicknames, not real names.
- **IP Handling**: IP addresses are used only transiently for rate limiting and are never written to D1 or logs.
- **User Control**: Users can delete a plan, forget a device, or delete all their data (`DELETE /api/me`, confirmed by typing the username). Deletion cascades to tokens, plans, events, and lineage.
- **Retention**: Users unseen for 12 months are purged with their data. `last_seen_at` is updated at most once per 24 hours to limit writes.
- **Error Masking**: Return sanitized, user-friendly error messages (`{ code: "LLM_UNAVAILABLE", message: "Workhorse hit a snag. Please retry." }`) to the client; keep stack traces strictly in Worker server logs.

## 10. Supply Chain & Operations

- Pin dependency versions with a lockfile; run `npm audit --omit=dev` before each deploy.
- Keep the dependency list small (React, Zod, `@microsoft/fetch-event-source`, Tailwind, Vite); avoid unvetted packages in `functions/`.
- Set a Cloudflare billing/usage alert and an AI-provider monthly spend cap in addition to in-app quotas.
- Rotate LLM keys immediately if ever exposed; document the rotation steps (`wrangler secret put`) in the README.
