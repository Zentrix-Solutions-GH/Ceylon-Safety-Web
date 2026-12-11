---
id: S-136
title: Admin scale/robustness follow-ups (staff lookup pagination, rate-limit blocking mode, PayHere retrieval)
status: ready
owner: backend
risk: normal
branch: feature/S-136-admin-scale-followups
pr: ~
depends_on: []
reqs: [REQ-130, REQ-150]
---

## Goal

Three known, already-documented gaps surfaced by a codebase scan on 2026-12-11.
Each is a deliberate TODO left by its original story with an explicit reason —
none is a silent bug — but each has a real-world trigger that will turn it
into an incident if left unaddressed. Bundle them into one follow-up story
since they are all small, independent, admin-panel robustness items.

1. **`findUserByEmail` is capped at 1000 users.**
   `lib/admin/actions/staff-roles.ts:212` calls
   `serviceClient.auth.admin.listUsers({ perPage: 1000 })` and searches the
   first page only. Once the site has more than 1000 Supabase Auth users,
   staff lookups for users beyond that page silently fail to find a match.

2. **Admin write rate limit is in "open" (non-blocking) mode.**
   `lib/ratelimit/index.ts:216-222` — `checkAdminWriteLimit` runs with
   `mode: "open"`, meaning an Upstash outage (or the rate limit itself, per
   the `onOutage` callback design) lets admin writes through rather than
   blocking them. The TODO ties switching to blocking mode to S-008
   (Sentry/outage monitoring) going live — confirm S-008's current status
   before flipping this.

3. **PayHere order-status retrieval is unimplemented.**
   `lib/admin/actions/orders.ts:514` returns `not_implemented` for any call
   to retrieve live order status from PayHere's API. Blocked on PayHere
   retrieval API endpoint + credentials being confirmed (commerce design
   section 19, fact 8). The admin UI is expected to hide the triggering
   button until this ships (confirm that hiding is actually in place).

## Requirements covered

- REQ-130 / REQ-150: admin panel correctness and robustness at scale.

## Acceptance criteria

- [ ] AC1: `findUserByEmail` paginates through all Supabase Auth users (not
      just the first 1000) when searching by email.
- [ ] AC2: Confirm S-008 (or its successor) is live; if so, switch
      `checkAdminWriteLimit` to `mode: "blocking"`. If not live yet, leave as
      `open` and re-state the dependency explicitly rather than closing this AC.
- [ ] AC3: Implement PayHere order-status retrieval once the API
      endpoint/credentials are confirmed, OR confirm the admin UI correctly
      hides the retrieval button while it remains unimplemented (whichever is
      actually blocking; do not guess at PayHere's API shape).

## Edge cases

- [ ] EC1: Staff search for a user whose account is beyond the 1000th
      Supabase Auth user — must still resolve.
- [ ] EC2: Upstash outage under blocking mode — admin write must be refused,
      not silently allowed (verify this doesn't lock out legitimate staff
      during a transient blip; confirm the intended retry/backoff UX).

## Contract

Types added or changed in `types/` by this story:
- (none expected; confirm during planning)

## Out of scope

- AC2/AC3 are hard-blocked on external dependencies (S-008 status, PayHere
  credentials) — if those are not resolved when this story is picked up, split
  them into their own follow-up stories rather than guessing at the missing
  piece.

## Assumptions accepted

- (none yet — fill in during /story-run if any ASSUMED design items are used)

## Test plan

| Test | Type | File |
|---|---|---|
| AC1: lookup finds a user past page 1 | unit | `__tests__/lib/admin/staff-roles.test.ts` |
| AC2: blocking mode refuses writes on simulated outage | unit | `__tests__/lib/ratelimit/*.test.ts` |
| AC3: retrieval happy path + not-implemented guard | unit | `__tests__/lib/admin/orders.test.ts` |

## Plan

(filled in by /story-run at Step 3)

## Evidence

(filled in by /story-run at Step 7 — paste scripts/check.sh output here)

## Review notes

(filled in by reviewer agent and /full-review)

## After this merges

- Re-confirm REQ-157 (PayHere merchant/domain approval) status before AC3 can
  fully close — it is OPEN per the requirements doc and can block launch.
