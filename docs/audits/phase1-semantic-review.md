# Phase 1 engine and backend: Mastermind/Workhorse/Devil's Advocate loop, anonymous identity, D1 persistence

Phase 1 adds the three-agent orchestrator, Layer 1 validators, SSE streaming, cookie-based anonymous identity with recovery links, D1 persistence for plans and event logs, and D1-backed rate limits and daily quotas, all exposed as Pages Functions. The defects are in the places the 159 tests do not reach: the shape of data after it is merged and written versus the shape the read path demands, how the quota counters behave under rejection, and concurrency around single-row state.

Watch for: (1) a plan can be saved successfully and then return 500 on every read because the merged budget `notes` can exceed the read-side schema cap (**confirmed**, reproduced); (2) the same failure for a long duplicate checklist title via `issueId` length (**confirmed**, reproduced); (3) rejected requests still consume daily counters, so one client can lock a whole NAT out for the IST day without spending any LLM budget (**confirmed**); (4) IP hashing is unsalted when `IP_HASH_SALT` is unset and per-IP limits key on a full IPv6 address (**confirmed** / **likely**).

**Verdict**: NEEDS_CHANGES

## High-level view

Persistence writes engine output without validating it, while the read path re-parses it with stricter schemas. Two independent paths (merged budget notes, long duplicate checklist ids) produce rows that save fine and can never be read back.

The identity issues are single-row races (username cooldown, first-run double user creation) and an unsalted, IPv4-reversible IP hash. None is an authorization bypass.

Rate limiting contradicts the spec's own rationale. Every attempt, including rejected ones, increments the daily per-IP and per-user counters, so the per-IP minute limit of 8 (raised so shared campus NATs are not locked out) is undone by the 60/day counter.

Layer 2 (LLM) findings are never re-verified after a revision, so `issuesFixed` and the Risk Score overstate verification. This matches the spec's Layer 1-only final pass but needs a UI caveat.

<details>
<summary>Issues (13)</summary>

1. **Merged budget notes exceed read cap (High, confirmed)** — `orchestrator.ts:154` joins up to two 300-char `notes` into one string; `EventPlanSchema` caps it at 300 (`schemas.ts:118`), so `plansRepo.ts:249` throws `DatabaseError` on every read. Truncate in `assemble()` or raise the cap, validate `finalPlan`/`draftPlan` with `EventPlanSchema` before `persistRun`, and add a two-budget-task test.
2. **Long duplicate checklist title breaks `unresolved_risks` read (Medium, confirmed)** — `validators.ts:283` embeds the raw title in `issueId`, which `IssueSchema` caps at 120 (`schemas.ts:203`); `plansRepo.ts:251` then fails. Use `fnv1a(norm)` in the key and validate `unresolvedRisks` before persisting.
3. **Rejected requests burn daily quotas (Medium, confirmed)** — `quotas.ts:53-62` increments `ip_run` and `user_run` before any limit check. Count daily only after minute checks pass, or use conditional upserts, and decide whether failed LLM runs should refund.
4. **IP hash is unsalted when salt is unset (Medium, confirmed)** — `counters.ts:70` falls back to an empty salt, and the hash lands in D1. Fail closed when `IP_HASH_SALT` is missing outside tests and add it to `wrangler.toml` secrets docs.
5. **IPv6 rotation bypasses per-IP limits (Medium, likely)** — `counters.ts:69` hashes the full address. Hash the /64 prefix for IPv6.
6. **Re-plan fails at persist if the parent was deleted mid-run (Medium, likely)** — `plansRepo.ts:133-142` inserts the lineage row with a foreign key to a parent checked ~90 s earlier. Persist with a guarded `INSERT ... SELECT`, or retry without lineage on FK failure.
7. **Username cooldown is check-then-update (Low, confirmed)** — `usernames.ts:34-51` compares an in-memory timestamp. Make the `UPDATE` conditional on `username_changed_at` and check `meta.changes`.
8. **First-run race creates two users (Low, likely)** — `planRun.ts:95-107` has no guard when two cookie-less requests arrive together; the last `Set-Cookie` wins and the other plan is orphaned. Serialize the first run in the client and document it.
9. **Layer 2 issues counted as fixed without re-review (Low, confirmed)** — `orchestrator.ts:303` and `:319-324`. Label them "addressed" in the UI, or re-review after the last revision.
10. **Issue IDs are index- or title-derived, so stats drift (Low, confirmed)** — `validators.ts:78,221` use array indexes; `devilsAdvocate.ts:51` hashes the model's title. Key on stable content (label, venue and times) instead.
11. **LLM client retries truncation and safety blocks blindly (Low, likely)** — `client.ts:115,196-205` ignores `finishReason` and `promptFeedback`, and retries with the same token cap and no backoff on 429. Read `finishReason`, raise the cap or fail fast.
12. **Sanitizer misses some invisible characters (Low, possible)** — `text.ts:3` leaves U+2028/2029, U+0085, U+2060-2064 and tag characters U+E0000-E007F. Extend the class beyond the spec list.
13. **Recovery codes never expire (Low, confirmed)** — `usersRepo.ts:131-143`. Optional hardening: expire after 30 days or on next device sign-out.

</details>

<details>
<summary>Details</summary>

## Plans that save but cannot be opened

The engine merges per-task outputs into one `EventPlan` in `assemble()` (`orchestrator.ts:140-155`). Mastermind may emit two `budget_split` tasks (`MAX_TASKS_PER_TYPE = 2`), each validated against `BudgetSplitOutputSchema` with `notes` capped at 300 characters. `assemble()` joins those notes with a space, so the merged value can reach 601 characters. `EventPlanSchema` reuses `BudgetSplitSchema`, which caps `notes` at 300 (`schemas.ts:116-119`). The `final` SSE event is not schema-validated on emit, and `persistRun` stringifies the plan without parsing it (`planRun.ts:199-212`, `plansRepo.ts:110-111`), so the run completes and the user sees a result. The first `GET /api/plans/:id` then runs `parseJson(EventPlanSchema, row.final_plan_json)` (`plansRepo.ts:249-250`) and returns a generic 500. The plan stays listed in `my-plans`, shared links break, and re-open from Your plans is dead. Running the schemas with two 250-character notes confirmed it: merged length 501, `EventPlanSchema.safeParse` fails. The other merged collections fit their caps exactly (15+15 items, 20+20 slots, 20+20 checklist items), so notes is the only overflow. The fix is to cap the merge, then parse the assembled plan with `EventPlanSchema` before persisting so any future drift fails the run instead of poisoning a row.

The same pattern appears for `unresolved_risks_json`. The duplicate-title check builds `issueId` as `CHECKLIST_EMPTY:<taskId>:dup:<normalized title>` (`validators.ts:275-289`). Titles allow 100 characters and task ids 32, so the id can reach about 153 characters against `IssueSchema.issueId.max(120)` (`schemas.ts:203`). If such a duplicate is still unresolved at the end of the run it is stored, and `plansRepo.ts:251` rejects it on read. A 100-character duplicate title produced a 130-character id and failed `IssueSchema` in a direct check. Hashing the title with the existing `fnv1a` keeps the id stable and short. Longer term, the read path could degrade gracefully (return the plan with an empty risk list and log) rather than failing the whole response over one derived field.

Neither case is exercised by tests because the fake LLM in `tests/helpers/fixtures.ts` produces short notes and unique titles.

## Daily counters are consumed by rejected attempts

`admitRun` upserts four counters in one batch (`quotas.ts:53-62`) and only then compares them to limits (`quotas.ts:65-82`). The comment at `quotas.ts:42-43` says consuming counters on rejection is intended so hammering clients stay locked out. That is reasonable for the per-minute windows. For the daily counters it produces two problems.

A user rejected by the 3-per-minute limit still increments `user_run` for the day, so twelve rapid retries (an impatient double-click loop is enough) spend the entire 15-run day quota with no run executed. More seriously, `ip_run` is shared by everyone behind one address. The spec explicitly raised the minute limit to 8 so campus NATs are not locked out. A single client posting a valid body 61 times (about eight minutes at 8 per minute, no LLM cost since every request after the eighth is rejected before streaming) pushes `ip_run` over 60 and returns `DAILY_QUOTA_EXCEEDED` to every visitor on that NAT until IST midnight. `tests/server/api.test.ts` covers rejection of the global breaker not being burned by rejected callers, but not this inverse effect on per-IP and per-user daily counters.

The fix is to evaluate the minute counters first and increment the daily counters only for requests that pass, or to use conditional upserts (`ON CONFLICT ... DO UPDATE SET count = count + 1 WHERE count < ?` and check `meta.changes`). Separately, quota is consumed for runs that later fail (provider outage, persistence error). The spec is silent, so this is a product decision, but during an LLM outage it drains users' 15 runs for nothing.

## IP hashing and keying

`hashIp` hashes `${env.IP_HASH_SALT ?? ''}:${ip}` (`counters.ts:68-71`). `.dev.vars.example` marks the salt optional and `wrangler.toml` does not mention it. Without a salt the stored key is plain SHA-256 of an IPv4 address, which is recoverable by enumerating 2^32 candidates, so the security spec's rule that IPs are never written to D1 holds in name only. The function should throw (or the admit path should return 500) when the salt is missing outside tests.

The key is the full IPv6 address. A client with a /64 (the usual residential and mobile allocation) can rotate through addresses and obtain a fresh `rl_plan_ip`, `ip_run` and `ip_new_user` bucket per request. Only the global 500 per day cap then bounds spend. Truncating IPv6 to /64 before hashing closes this. Rotating keys also grow `usage_counters` rows for the auxiliary limiters, which only the 1% opportunistic cleanup trims.

## Re-plan lineage depends on a parent that can disappear

`handleReplan` verifies parent ownership at the start (`planRun.ts:57-58`), but `persistRun` inserts `plan_revisions` with a foreign key to that parent after a run of up to 90 seconds (`plansRepo.ts:133-142`). If the owner deletes the parent from another tab, or deletes all data, in that window, the batch fails on the FK, the user gets `INTERNAL_ERROR`, and the full LLM run is lost. `tests/server/api.test.ts:466` covers cascade when the parent is deleted after the child exists, not the in-flight case. Guard the lineage insert (`INSERT ... SELECT ... WHERE EXISTS (parent)`) and fall back to persisting without lineage.

## Username cooldown and first-run races

`claimUsername` reads `usernameChangedAt` from the user loaded by middleware and then issues an unconditional `UPDATE` (`usernames.ts:34-51`, `usersRepo.ts:92-104`). Several concurrent PATCH requests all pass the cooldown check against the same old timestamp, so a burst can change the name more than once inside one cooldown window (bounded by the 5 per hour limiter). The uniqueness race itself is correctly resolved by the UNIQUE constraint and tested. A conditional `UPDATE ... WHERE id = ? AND (username_changed_at IS NULL OR username_changed_at <= ?)` plus a `changes` check fixes it.

When two cookie-less `POST /api/plan` requests arrive together (double-click, two tabs), both call `createAnonymousUser` (`planRun.ts:95-107`). Each gets its own user and `Set-Cookie`. The browser keeps the last one, and the plan created under the other user can never be reached. The new-identity throttle bounds how often this happens but does not prevent it. The client should disable the submit control and complete the first run before allowing another.

## Verification gap for Layer 2 findings

After a revision, `revised.resolvedIssueIds` marks every LLM issue as resolved (`orchestrator.ts:302-304`), and `stats.issuesFixed` is `caught - unresolved` (`:324`). LLM issues only become unresolved when a revision call fails or the deadline hits (`:281,290`). The last revision in round 3 is never followed by a review, so a critical LLM finding from round 3 can ship with a `LOW` Risk Score. This matches `architecture_1.md` step 5 (Layer 1 only), so it is by design, but the "issues fixed" figure shown to judges overstates verification and the UI should say "addressed" for LLM-sourced items.

Issue ids also drift. Layer 1 keys use array indexes (`validators.ts:78`, overlap pair `:221`), so if Workhorse reorders slots an unchanged problem gets a new id and counts as one fixed plus one newly caught. Layer 2 ids hash the model's wording (`devilsAdvocate.ts:51`), so a rephrased repeat counts the same way. `issuesCaught` and `issuesFixed` therefore both inflate, and the spec's "stable issueId" definition is not met.

## LLM client behavior on truncation, blocks and 429

`extractText` returns an empty string for a missing candidate and ignores `finishReason` (`client.ts:196-205`). A `MAX_TOKENS` truncation or a safety block produces unparseable JSON, and the retry reuses the same `maxOutputTokens` (`:115`), so it will usually fail identically and spend a second call. The retry on 429 is immediate with no backoff (`:106-107`). Neither is exploitable; both waste budget inside the 30-call cap.

## Prompt-input hardening beyond the spec

`sanitizeText` strips exactly the spec's ranges plus U+FEFF (`text.ts:3`). It leaves U+2028/2029, U+0085, U+2060-2064 and the tag block U+E0000-E007F, which render invisibly and are a known channel for hidden instructions. Mastermind's `instructions` and Devil's Advocate issue text are inserted into later prompts without escaping (`prompts.ts:117,129-136`); output length caps limit this but do not remove the second-order path from user notes. Both are low risk given schema-validated JSON outputs.

## Recovery codes have no expiry

A recovery code lives until used or replaced (`usersRepo.ts:131-143`). The spec requires single use only, but a link pasted into chat or kept in history stays a full account takeover indefinitely. An expiry column or a created-at check at redemption would bound that.

## Test coverage

Not tested:
- Two `budget_split` tasks with notes whose merged length exceeds 300, and a read-back of that plan.
- A duplicate checklist title longer than about 90 characters that survives to the final pass, and a read-back.
- Daily counter behavior for requests rejected by the minute limits.
- IPv6 addresses in one /64, and a missing `IP_HASH_SALT`.
- Parent plan deleted while a re-plan is running.
- Concurrent username changes with different names; concurrent first-run requests without a cookie.
- Handle-collision retry exhaustion in `createAnonymousUser` (`users.ts:49-64`).
- The real Pages wiring: `functions/**` route files, the `[[path]]` catch-all, and `next()` error propagation. Tests call `handleApiRequest` and `matchRoute` directly (`tests/helpers/app.ts:73-84`).
- A genuine client disconnect on the Workers runtime (`request.signal` firing); tests use a synthetic `AbortController`. Confirm the deployed compatibility flags make `request.signal` abort, since the write-failure path only notices a disconnect at the next heartbeat.
- IST midnight crossing for daily counters and for a run that starts before and ends after midnight.

</details>

<details>
<summary>File map</summary>

- `server/orchestrator.ts`: wave scheduler, audit and revision loop, final pass (items 1, 9)
- `shared/schemas.ts`: request, plan and issue schemas (items 1, 2)
- `shared/validators.ts`: Layer 1 checks and issue ids (items 2, 10)
- `server/db/plansRepo.ts`: persist batch, viewer read, cleanup (items 1, 2, 6)
- `server/db/usersRepo.ts`: users, tokens, recovery (items 7, 13)
- `server/handlers/planRun.ts`: admission, user creation, SSE run (items 6, 8)
- `server/limits/quotas.ts`, `counters.ts`, `rateLimit.ts`: quotas and IP hashing (items 3, 4, 5)
- `server/identity/usernames.ts`: claim and cooldown (item 7)
- `server/llm/client.ts`, `server/agents/*`: provider calls and prompts (items 10, 11, 12)
- `shared/text.ts`: sanitizer (item 12)
- Reviewed with no defects found: `server/middleware.ts`, `server/http.ts`, `server/sse.ts`, `server/errors.ts`, `server/identity/cookies.ts`, `tokens.ts`, `recovery.ts`, `users.ts`, `server/handlers/account.ts`, `plans.ts`, `migrations/0001_init.sql`, `shared/time.ts`, `shared/taskGraph.ts`

There is no git history, so there is no diff; the review covers the full `shared/`, `server/`, `functions/`, `migrations/` and `tests/` trees.

</details>
