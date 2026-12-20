---
id: S-137
title: Admin rate-limit blocking mode + PayHere order-status retrieval
status: draft
owner: backend
risk: normal
branch: feature/S-137-admin-rate-limit-payhere-retrieval
pr: ~
depends_on: [S-008]
reqs: [REQ-130, REQ-150, REQ-157]
---

## Goal

Split out of S-136 at Step 5 (architect review) because both items are
hard-blocked on external dependencies that are not resolved, so no code or
test can be written for them yet without guessing:

1. **Admin write rate limit stays in "open" (non-blocking) mode.**
   `lib/ratelimit/index.ts:216-222` — `checkAdminWriteLimit` runs with
   `mode: "open"`, meaning an Upstash outage lets admin writes through rather
   than blocking them. The TODO ties switching to `mode: "blocking"` to S-008
   (Sentry/outage monitoring) going live. **Blocked:** S-008's status is
   `ready` (not merged/live) as of 2026-12-11.

2. **PayHere order-status retrieval is unimplemented.**
   `lib/admin/actions/orders.ts:514` returns `not_implemented` for any call
   to retrieve live order status from PayHere's API. Blocked on the PayHere
   retrieval API endpoint + credentials being confirmed (commerce design
   section 19). **Blocked:** REQ-157 (PayHere merchant/domain approval) is
   still OPEN in the requirements doc and can block launch per REQ-013.

## Requirements covered

- REQ-130 / REQ-150: admin panel robustness.
- REQ-157: PayHere merchant/domain approval (OPEN — gates item 2).

## Acceptance criteria

- [ ] AC1: Once S-008 (or its successor outage-monitoring story) is merged
      and live, switch `checkAdminWriteLimit` to `mode: "blocking"`. Add a
      test that a simulated Upstash outage under blocking mode refuses the
      admin write (not silently allows it).
- [ ] AC2: Once REQ-157 resolves and PayHere's retrieval API
      endpoint/credentials are confirmed, implement order-status retrieval in
      `lib/admin/actions/orders.ts`. Until then, this AC stays open — do not
      implement against an unconfirmed API shape.

## Edge cases

- [ ] EC1: Upstash outage under blocking mode — admin write must be refused,
      not silently allowed. Confirm the retry/backoff UX for staff hitting
      this (no design doc currently specifies one — raise if still missing
      when this is picked up).
- [ ] EC2: PayHere retrieval API error/timeout — admin UI must show a clear
      error, not a false "status unknown" that looks like success.

## Contract

Types added or changed in `types/` by this story:
- (none yet — define once PayHere's retrieval response shape is confirmed)

## Out of scope

- Nothing can be implemented until the two blockers (S-008 live, REQ-157
  resolved) clear. Do not start `/story-run S-137` until at least one AC has
  an unblocked path — otherwise it will immediately hit the same blockers
  story-analyst found for S-136.

## Assumptions accepted

- (none)

## Test plan

| Test | Type | File |
|---|---|---|
| AC1: blocking mode refuses writes on simulated outage | unit | `__tests__/lib/ratelimit/admin-write.test.ts` |
| AC2: retrieval happy path + error handling | unit | `__tests__/lib/admin/orders.test.ts` |

## Plan

(filled in by /story-run once both blockers are confirmed clear)

## Evidence

(filled in by /story-run at Step 7)

## Review notes

(filled in by reviewer agent and /full-review)

## After this merges

- (TBD once scoped)
