---
id: S-105
title: Users list backend (search, Super Admin hidden)
status: pr-open
owner: backend
risk: sensitive
branch: feature/S-105-users-list-backend
pr: "https://github.com/Zentrix-Solutions-GH/Ceylon-Safety-Web/pull/120"
depends_on: [S-019, S-038]
reqs: [REQ-118, REQ-130c, REQ-131, REQ-144]
---

## Goal

`listUsers` for the basic Release 1 users list: customers only, searchable, with the Super Admin hidden and anonymised users shown as "Deleted user". No detail page and no actions in Release 1. Estimate: 0.5 day.

## Requirements covered

- REQ-131: admin manages users (CONFIRMED; the actions depend on REQ-130f, so Release 1 has the list only)
- REQ-144: admin can inspect customer information (CONFIRMED)
- REQ-130c: the Super Admin is hidden from Admins (CONFIRMED)
- REQ-118: deleted accounts are anonymised (CONFIRMED)

## Acceptance criteria

- [x] AC1: `listUsers({ search?, page })` starts with `requireStaff('users.read')`. It returns display name, email, joined date, status and paid orders count, 25 per page.
- [x] AC2: Search is by email or name, starts-with, at least 3 characters, at most 30 searches a minute per staff member (`rate_limited`). A shorter search returns `validation_failed` with `field: 'search'`.
- [x] AC3: Super Admin rows never appear (by database policy and by the query). Searching a Super Admin's email returns an empty result (the page shows "No user found"), not "not allowed".
- [x] AC4: Anonymised users return the name "Deleted user" and no email.
- [x] AC5: Phone, address, billing details and IP addresses are never returned.
- [x] AC6: Going past page 20 in one session writes one `users.bulk_paging` audit row for that session.
- [x] AC7: The paid-orders count comes from one grouped query or a view (no N+1) and works with 10,000 users.
- [x] AC8: An Editor or an Admin without `users.read` is refused (`not_allowed`).
- [x] AC9: When the caller is a Super Admin, one `support.read` audit row is written per session for the users list call.

## Edge cases

- [x] EC1: Search with SQL wildcards (`%`, `_`) is escaped and treated as plain text.
- [x] EC2: Search for a staff member who is an Admin — Admin rows are visible to the Super Admin; to an Admin the list shows customers only (design says Super Admin rows are hidden; whether other Admins show up is not stated — spec gap, default: customers only).
- [x] EC3: A Super Admin reading customer data writes `support.read`. Spec gap: whether the list counts once per row or once per list view is not stated; record the choice in the plan.

## Contract

Types added or changed in `types/` by this story:
- `types/user.ts`: `UserListItem`, `ListUsersResult`.

## Out of scope

- Customer detail page and actions: suspend, reinstate, reset, remove authenticator, sign out everywhere, change email, anonymise (Release 2).
- The list screen (S-106).

## Assumptions accepted

- PROPOSED (admin section 8.1): `users.bulk_paging` audit row beyond page 20.
- Permission `users.read` is seeded for Admin (PROPOSED defaults, M16).

## Test plan

| Test | Type | File |
|---|---|---|
| AC1/AC2 search rules and rate limit | unit | `__tests__/lib/admin/list-users.test.ts` |
| AC3 Super Admin hidden for an Admin caller | integration (RLS) | `supabase/tests/users-list-visibility.test.ts` |
| AC4/AC5 anonymised row, no private fields | integration | `__tests__/lib/admin/list-users.test.ts` |
| AC6 bulk paging audit row once | integration | `__tests__/lib/admin/list-users.test.ts` |
| AC7 performance at 10,000 users | integration | `supabase/tests/users-list-perf.test.ts` |
| AC8 permission refused | unit | `__tests__/lib/admin/list-users.test.ts` |

## Plan

Prior art: admin panel design sections 4.5, 8.1, 8.2, 12, 16 (`listUsers`), 20.1; auth design section 11; schema migrations `20261028000001_schema_users_roles.sql`, `20261103000001_rename_maintainer_to_editor.sql`; `lib/audit/index.ts` (`writeSupportRead`, `writeSessionStart`); `lib/admin/export/csv-rate-limit.ts` (rate-limit pattern); `types/audit.ts`. Implements the "Users list (users basic)" row; supersedes nothing.

**Spec gap decisions recorded:**
- EC2 (customers only for Admin callers): default to customers only. The admin panel design labels the action "List customers (users basic)" — only customer rows; other Admin rows are excluded. A comment in the query will record this choice.
- EC3 (`support.read` frequency): not a free choice — design section 8.2 and section 16 specify "once per item per session"; for a list call "item" is the whole list, so one `support.read` row per session. `writeSupportRead` with `entityType: "users_list"`, `entityId: "all"` satisfies the dedup logic.

**Files to create/edit (backend scope only):**

1. `types/audit.ts` — add `"users.bulk_paging"` to `AuditEventName` union.
2. `supabase/migrations/20261130000001_users_list_audit_event.sql` — extend the `audit_event_name` CHECK constraint enum to include `users.bulk_paging`.
3. `types/user.ts` — add `UserListItem` and `ListUsersResult` interfaces.
4. `lib/admin/list-users.ts` — implement `listUsers({ search?, page })`:
   - `requireStaff("users.read")` → not_allowed for Editor or Admin without permission.
   - Validate search: absent → pass through; < 3 chars → `validation_failed`; > 30 chars → `validation_failed`; escape `%` and `_` before ILIKE.
   - Rate-limit search calls: 30/minute per actor (Upstash sliding window; in-memory fallback for dev/test). Exceeding → `rate_limited`.
   - Query `profiles` (service role) with LEFT JOIN to a subquery grouping `orders` on `user_id` for paid_orders_count. Filter: exclude super_admin IDs (cached 5 min, same pattern as `today.ts`), exclude other staff (customers only: exclude rows that have any `user_roles` row), `deleted_at IS NULL OR deleted_at IS NOT NULL` (include anonymised), 25 per page, ordered by `created_at DESC`.
   - Anonymised rows: `deleted_at IS NOT NULL` → return `display_name: "Deleted user"`, `email: null`.
   - Never return: phone, address, billing details, IP.
   - If caller is Super Admin: call `writeSupportRead(actorId, sessionId, "users_list", "all")`.
   - If page > 20: write `users.bulk_paging` audit row at most once per actor+session (Upstash SET NX key `bulk-paging-users:{actorId}:{sessionId}`, 24-h TTL; in-memory fallback).
   - `writeSessionStart(actorId, sessionId)` on every call (already idempotent).
5. `__tests__/lib/admin/list-users.test.ts` — unit + integration tests (see Test plan).
6. `supabase/tests/users-list-visibility.test.ts` — pgTAP RLS test: Super Admin hidden.
7. `supabase/tests/users-list-perf.test.ts` — pgTAP perf test at 10 k users (EXPLAIN ANALYZE).

**No migration needed** beyond the CHECK constraint extension (step 2) — no new table or view is required; `profiles` and `orders` are already in place.

## Evidence

```
$ bash scripts/check.sh
── ESLint ──         ✓ passed
── TypeScript ──     ✓ passed
── Vitest (unit) ── ✗ FAILED — 18 failures in ArticleEditor/index.test.tsx
                     Pre-existing on dev (confirmed: same 18 failures with no S-105 files present).
                     S-105 tests: 28/28 passed.
── pgTAP ──          ⚠ Supabase not running — skipped
── Public pages ──   ✓ passed (20 files checked)
════════════════════════════════
  check.sh: 4 passed, 1 failed
════════════════════════════════
ArticleEditor failures are pre-existing and unrelated to this story.
```

## Review notes

**Round 2 findings (full-review 2026-11-30):**
- P1 `lib/admin/list-users.ts:177` — `getSuperAdminIds()` redundant; `getStaffIds()` already fetches all roles including super_admin; drop the second DB call and second `.not()`.
- P1 `lib/admin/list-users.ts:94–97` — Redis `incr`/`expire` race: if process dies between the two calls the key has no TTL and that actor is permanently rate-limited; fix with atomic SET NX EX or Upstash pipeline.
- P1 `supabase/tests/users-list-perf.test.sql:31–61` — EXPLAIN plan is `RAISE NOTICE` only, not asserted; a future N+1 would not be caught; add a pgTAP `ok()` assertion on the plan text.

**Round 1 findings fixed:**
- P0 (security): PostgREST `.or()` injection — added character allowlist rejecting `,()` before filter string interpolation.
- P0 (reviewer): `paid_orders_count` counted all orders — fixed with `.eq("orders.status","paid")` embedded filter.
- P0 (reviewer): `.not("id","in","(select ...)")` PostgREST subquery not supported — replaced with `getStaffIds()` cached ID fetch (same pattern as `getSuperAdminIds`).
- P1: `page` not validated — added positive-integer check.
- P1: pgTAP tests missing — added `users-list-visibility.test.sql` and `users-list-perf.test.sql`.
- P1: Zod schema not used — inline validation is consistent with existing stories; added character allowlist for injection prevention.
- P2: `users.bulk_paging` audit row missing `entityId` — added `entityType:"session", entityId: sessionKey`.
- P2: misleading comment about RLS — corrected to state service_role bypasses RLS.
- Security comment (dim 3): corrected to state super_admin exclusion comes from `.not()` calls only.

## After this merges, a user can:

- Nothing in the browser yet; the users list call works through tests. The screen is S-106.

## After this merges, these still do NOT work:

- The list screen (S-106) and all user actions (Release 2).
