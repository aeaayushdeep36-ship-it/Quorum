# Product Requirements Document (PRD): EventTrio — AI Event Planner

## 1. Product Overview

**EventTrio** is a web application built for the **PromptWars x Syntax Squad** challenge (*Problem Statement: The Agent Trio — AI Event Planner*). A user enters four core inputs—**event type** (via a visual theme picker or custom text), **event date**, **total budget (INR)**, and **guest count**—and three collaborating AI agents produce a practical, verified **schedule**, **budget split**, and **actionable checklist**.

A single LLM can draft an event plan quickly, but it frequently misses arithmetic overflows, clashing schedules, impossible vendor lead times, or forgotten logistics. EventTrio solves this by making the **multi-agent review and revision loop** both functionally real and visibly inspectable:

- **Mastermind** decomposes the event into a dependency-aware task graph tailored to the selected event type.
- **Workhorse** executes each task in parallel waves, returning strict JSON outputs.
- **Devil's Advocate** audits every draft using a two-layer verification engine (deterministic code checks + LLM domain-risk review) and sends only failing tasks back to Workhorse for targeted fixes.

Returning organizers keep their work: every browser gets a private, **password-less anonymous identity** (a secret device cookie plus a unique public username), so people can come back to **Your plans** again and again without any login or sign-out.

## 2. Goals & Judging Alignment

| Goal | Success Criterion |
| :--- | :--- |
| Deployed, reliable web app | Live on Cloudflare Pages + Pages Functions (Workers) with negligible cold-start latency and same-origin `/api/plan` streaming. |
| Real agent-to-agent feedback loop | Deterministic validators and LLM review measurably catch real flaws and trigger targeted revision rounds (capped at 3 rounds, followed by a final free validation pass). |
| Practical, consistent plan quality | Budget sums never exceed the cap, schedule blocks never overlap, checklist deadlines precede the event date, and costs reflect Indian INR norms. |
| Visible "catch and fix" proof | Live SSE agent feed, round progress indicator, Risk Score badge, and side-by-side Draft vs. Final diff. |
| Personal, persistent experience without login friction | A returning visitor sees only their own plans under a unique `@username`; no sign-up, password, or sign-out is ever required. |
| Safe sharing & privacy | Plans are private by default; sharing is an explicit, revocable owner action; users can delete a plan or all their data at any time. |
| Vibrant light-mode experience | Daylight editorial light mode with 8 selectable event themes plus the `welcome` landing palette (9 palettes total) that dynamically shift mood while preserving WCAG AA readability. |

## 3. Target Users & User Flow

Primary users are college fest organizers, student club leads, workshop hosts, and individuals planning birthdays or campus celebrations in India.

### Five-Stage Single-Page Journey

1. **Welcome**: Crisp light-mode hero introducing the three-agent concept and a single CTA to choose an event theme. Returning visitors also see a greeting (`Hi @username`) and a **Your plans** list.
2. **Theme Picker**: User selects from 8 preloaded event themes (*Cultural Fest*, *Techfest / Hackathon*, *Workshop / Seminar*, *Sports Meet*, *Freshers Party*, *Farewell*, *Birthday*, or *Something Else / Custom*). Selecting a theme transitions the site's light-mode palette (`data-theme`) and attaches domain-specific planning hints for the agents, then smoothly scrolls to the Agent Lounge. (The ninth palette, `welcome`, is the neutral landing state and is not selectable.)
3. **Agent Lounge**: The three agents greet the user in theme-aware voice. The user enters **Date**, **Budget (INR)**, **Guest Count**, and optional **Notes** (e.g., vegetarian, outdoor, college auditorium) or clicks **Use sample data** for an instant demo. A subtle note warns against entering private contact details.
4. **War Room (Live Collaboration)**: Real-time Server-Sent Events (SSE) stream shows Mastermind's task plan, Workhorse's live outputs filling in, Devil's Advocate flagging deterministic and judgment issues, and Workhorse revising failing tasks across up to 3 rounds.
5. **Final Plan Dashboard**: Displays the verified **Budget Split**, **Schedule**, **Checklist**, **Risk Score**, **Agent Log**, and **Draft vs. Final Diff**, plus actions to **Export PDF**, **Download `.ics` Calendar**, **Share** (opt-in link `/plan/:id`), **Delete**, or **Re-plan** with modified constraints.

### Returning-Visitor Flow

- The browser's device cookie identifies the visitor; the Welcome screen lists up to 50 of their most recent plans (event, date, risk badge, created time).
- Opening a plan from the list loads it instantly from D1 with no LLM calls.
- The header shows a **username chip**. Clicking it opens an account sheet: change username, **Save recovery link**, **Forget this device**, **Delete all my data**.

## 4. Functional Requirements

| ID | Requirement | Details |
| :--- | :--- | :--- |
| **FR-01** | Event Theme & Input Capture | Accept `themeId` (one of 7 named themes + `custom`), `eventType` (string, 2–60 chars), `eventDate` (ISO `YYYY-MM-DD`, must be **today or later in `Asia/Kolkata`** and within 3 years), `budgetInr` (positive integer, minimum ₹1,000), `guestCount` (positive integer, 1–10,000), and optional `notes` (max 500 chars). Show non-blocking inline warnings for very tight per-guest budgets or short notice (`<= 5` days). |
| **FR-02** | Theme-Aware Domain Hints | Map each `themeId` to structured domain hints passed to Mastermind and Devil's Advocate (e.g., *Techfest* requires Wi-Fi, power strips, judges, prizes; *Cultural Fest* requires permissions, stage/sound, security, sponsors). |
| **FR-03** | Mastermind Task Decomposition | Mastermind outputs a validated JSON task graph (`tasks[]` with `id`, `type`, `title`, `depends_on[]`, `instructions`) plus a one-line human-readable `agent_message`. The graph must be acyclic, reference only existing task IDs, contain at least one task of each core type, and hold at most 6 tasks; otherwise the orchestrator falls back to a built-in default graph. |
| **FR-04** | Workhorse Wave Execution | Execute independent tasks concurrently via `Promise.all` (max 4 concurrent outbound calls) and dependent tasks in subsequent waves. Produce structured JSON for `budget_split`, `schedule`, and `checklist`. |
| **FR-05** | Two-Layer Devil's Advocate | **Layer 1 (Deterministic Code Checks):** Verify budget sum `<= budgetInr`, zero negative/zero line items, a contingency line, sane per-guest food/total thresholds, zero overlapping schedule slots, chronological start `<` end times, and every checklist deadline `<= eventDate` (and `>= today`). **Layer 2 (LLM Risk Review):** Inspect domain omissions (first aid, power backup, permissions, weather/seasonality, vendor lead times) with Layer 1 findings injected into context so the LLM never wastes effort re-checking math. |
| **FR-06** | Bounded Targeted Revision Loop | If any `critical` or `warning` issue exists, resend **only** the affected task IDs (plus any tasks that depend on them) to Workhorse along with the exact issue list and previous outputs. Cap at `MAX_ROUNDS = 3`. After the last revision, run Layer 1 once more (free, no LLM) so the shipped plan's Risk Score reflects the actual final state. If issues persist, ship the plan with an explicit **Unresolved Risks** banner rather than hiding them. |
| **FR-07** | Live SSE Streaming | Stream typed JSON events (`agent_start`, `agent_message`, `task_result`, `validators`, `review`, `revised`, `final`, `error`) over `POST /api/plan` with periodic `: ping` heartbeats every 12 seconds. The first `agent_start` event is emitted immediately, before any LLM call. |
| **FR-08** | Before/After Diff & Risk Score | Preserve the Round 1 draft alongside the final revised plan so users and judges can inspect exact numeric, schedule, and checklist changes. Compute a final Risk Badge (`LOW`, `MEDIUM`, `HIGH`) from remaining unresolved issue severities. |
| **FR-09** | Re-plan Flow | Allow the **owner** of a finished plan to modify constraints (e.g., "Budget -20%", "Guests +50", "Change Date") and re-run the agent loop, recording parent-child plan lineage. |
| **FR-10** | Persistence & Exports | Persist finished plans and their event logs in Cloudflare D1 so they can be reopened from **Your plans** and (when shared) via `/plan/:id` replay pages. Failed or aborted runs are **not** persisted. Support client-side PDF print/export and RFC 5545 `.ics` calendar download for schedule items (timezone `Asia/Kolkata`). |
| **FR-11** | Anonymous Identity | On the first `POST /api/plan`, the server creates a user with a generated friendly handle (e.g., `marigold_otter_482`) and sets a secret, HttpOnly device cookie. No form, email, or password is involved. The cookie is refreshed on use (sliding expiry), so active users stay recognized indefinitely. |
| **FR-12** | Unique Username | Users may claim or change their public username at any time: 3–20 chars, lowercase letters, digits, underscore; case-insensitively unique; reserved and offensive names rejected; live availability hint backed by a database `UNIQUE` constraint; change cooldown of 7 days. The username is a display name only and never grants access. |
| **FR-13** | Your Plans | `GET /api/my-plans` returns only the caller's plans, newest first, with cursor pagination. Users can open, re-plan, share, or delete each plan. |
| **FR-14** | Private-by-Default Sharing | New plans are private (owner-only). The owner can toggle **Anyone with the link can view**; the shared page is read-only, shows "Planned by @username", is marked `noindex`, and stops working immediately when sharing is turned off. Non-owners requesting a private plan receive a generic "not found". |
| **FR-15** | Recovery & Device Control | **Save recovery link** produces a single-use `/recover#<code>` link (code lives in the URL fragment, never sent to the server until redeemed via POST). Redeeming it on a new browser attaches that browser to the same user. **Forget this device** revokes only the current device's cookie. |
| **FR-16** | Deletion & Data Rights | Owners can delete any single plan and can **Delete all my data** (user, devices, plans, events, lineage), confirmed by typing the username. |
| **FR-17** | Reliable Demo Fallback | The three acceptance scenarios ship as recorded, clearly labeled **Demo replay** fixtures. If the LLM provider is unavailable or rate limits trigger, **Use sample data** replays the matching recorded event stream so judging never depends on a live, non-deterministic model. Live runs are never silently replaced by replays. |

## 5. Non-Functional Requirements

- **Performance & Latency**: First SSE event (`agent_start` / `mastermind`) within `<= 3` seconds (emitted before any LLM call); full 2-round run completed within `20–40` seconds via parallel waves and targeted retries; hard run deadline of 90 seconds after which the best current plan ships with unresolved risks.
- **Availability & Cold Starts**: Negligible cold-start penalty on Cloudflare Pages Functions; graceful retry once on malformed LLM JSON before surfacing a clean error state.
- **Accessibility**: All 9 palettes must meet WCAG 2.1 AA (`>= 4.5:1` for normal text, `>= 3:1` for UI controls, icons, focus rings, and chart marks), pair color with explicit icons/labels, support keyboard navigation, use `aria-live="polite"` on the agent timeline, and honor `prefers-reduced-motion`.
- **Responsiveness**: Usable from `360px` mobile viewports up to desktop screens without horizontal overflow.
- **Privacy**: No email, phone, name, or password is collected. Usernames are pseudonymous and public only on plans the owner chose to share. Users can delete their data themselves.
- **Durability**: A plan saved for an active user is retained as long as the user is seen at least once every 12 months. Inactive users and their plans are purged after 12 months.
- **Time Handling**: All "today" and deadline logic uses `Asia/Kolkata` so users near midnight are not rejected or mis-validated by UTC drift.
- **Platform Budget**: Stay comfortably within Cloudflare Workers constraints (typical run uses 10–25 subrequests, safely below the 50 free-tier limit; the Workers Paid plan is required in practice because the free plan's 10 ms CPU ceiling is too tight for Zod parsing plus streaming).

## 6. Demo Scenarios (Acceptance Verification)

Dates are always relative to "today" in `Asia/Kolkata`.

1. **Cultural Fest Budget Trap**: *Cultural Fest · 45 days out · ₹50,000 · 250 guests · "Outdoor stage, live band, veg snacks"*. Devil's Advocate Layer 1 catches a budget overshoot or unrealistic per-head food cost, and Layer 2 flags missing sound-permission and generator backup; Workhorse fixes both in Round 2.
2. **Short-Notice Birthday Compression**: *Birthday · 3 days out · ₹15,000 · 35 guests*. Backward planning compresses checklist deadlines to today/tomorrow and surfaces a visible "Compressed timeline" warning for custom cake/venue lead times.
3. **Techfest Logistics Audit**: *Techfest / Hackathon · 30 days out · ₹60,000 · 150 hackers · "24-hour overnight"*. Devil's Advocate catches missing overnight security, extension boards/power backup, and midnight snacks, adding them to the budget and checklist in Round 2.
4. **Returning Visitor**: Create a plan, close the browser, reopen the site. The plan appears under **Your plans** for the same `@username`. A different browser (or incognito window) sees an empty list and cannot open the plan by guessing its URL unless it was shared.
5. **Recovery**: Save a recovery link, clear cookies, open the link, and see the same username and plans restored; the link no longer works a second time.

## 7. Out of Scope (Hackathon V1)

- Passwords, email/phone login, OAuth, or any account that requires personal information. (Anonymous device identity and recovery links **are** in scope.)
- Automatic cross-device sync (the recovery link is the supported path).
- Teams, shared workspaces, or role-based access control.
- Live vendor booking, payment processing, or real-time marketplace pricing APIs.
- Multi-user real-time collaborative editing (WebSockets / Durable Objects).
- Native mobile applications.

## 8. Decision Log

| Decision | Rationale |
| :--- | :--- |
| No login; anonymous device token + unique username | Zero demo friction, no PII, still separates every user's plans. |
| Username is display-only; secret cookie is the proof of identity | Prevents anyone from impersonating a user by typing their name. |
| Auto-generated handle at first run, claim your own later | Avoids orphaned plans and a blocking form before the first demo run. |
| Plans private by default, opt-in sharing | Notes may contain sensitive context; capability links should be a deliberate choice. |
| Failed or aborted runs are not saved | Keeps `plans` rows always complete and avoids storing half-built plans. |
| Recorded demo fixtures for the three scenarios | Live LLM output is non-deterministic; judging needs a reliable fallback. |
