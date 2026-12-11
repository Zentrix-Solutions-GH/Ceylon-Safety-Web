---
id: S-136
title: Staff lookup pagination (findUserByEmail beyond 1000 users)
status: pr-open
owner: backend
risk: normal
branch: feature/S-136-s-136
pr: 138
depends_on: []
reqs: [REQ-130, REQ-150]
---

## Goal

`findUserByEmail` is capped at the first 1000 Supabase Auth users
(`lib/admin/actions/staff-roles.ts:212` calls
`serviceClient.auth.admin.listUsers({ perPage: 1000 })` and searches only that
page). Once the site has more than 1000 Auth users, staff lookups for users
beyond that page silently fail to find a match. Found by a codebase scan on
2026-12-11.

**Scope note:** this story originally bundled 2 more items (admin rate-limit
blocking mode, PayHere order retrieval). Both are hard-blocked on external
dependencies that are not yet resolved (S-008 outage monitoring not live;
REQ-157 PayHere approval still OPEN) — coding around them would mean either
guessing at an unconfirmed API shape or writing a test for behavior that
isn't changing. Per this story's own "Out of scope" rule and architect
feedback at Step 5, they are split into S-137 (draft, to be picked up once
their dependencies clear) instead of staying here as untestable ACs.

## Requirements covered

- REQ-130 / REQ-150: admin panel correctness and robustness at scale.

## Acceptance criteria

- [x] AC1: `findUserByEmail` paginates through all Supabase Auth users (not
      just the first 1000) when searching by email.

## Edge cases

- [x] EC1: Staff search for a user whose account is beyond the 1000th
      Supabase Auth user — must still resolve.
- [x] EC2: A user on page 1 (the common case) is still found immediately —
      no regression to the existing fast path.
- [x] EC3: A corrupted/looping paginated response (e.g. `listUsers` never
      returns a short page) does not hang — the loop is capped at a maximum
      page count and returns a clear "not found" rather than looping forever.

## Contract

Types added or changed in `types/` by this story:
- (none)

## Out of scope

- Admin rate-limit blocking mode and PayHere order retrieval — split into
  S-137 (draft), blocked on S-008 and REQ-157 respectively.

## Assumptions accepted

- (none — no ASSUMED design items used)

## Test plan

| Test | Type | File |
|---|---|---|
| AC1/EC2: user on page 1 found immediately (existing fast path, regression) | unit | `__tests__/lib/admin/staff-roles.test.ts` |
| AC1/EC1: user beyond page 1 is found | unit | `__tests__/lib/admin/staff-roles.test.ts` |
| EC3: max-page cap returns not-found instead of looping | unit | `__tests__/lib/admin/staff-roles.test.ts` |

## Progress
- [x] 1 preflight
- [x] 2 initial blocker check
- [x] 3 branch/worktree setup
- [x] 4 deep gap analysis (folded into Step 2)
- [x] 5 architect plan (scope narrowed to AC1; AC2/AC3 split to S-137)
- [x] 6 TDD red
- [x] 7 implement
- [x] 8 tests green
- [x] 9 check gate
- [x] 10 review rounds (0 findings)
- [x] 11 commit + open PR (#138)
- [x] 12 conflict + CI green
- [x] 13 independent review (0 findings) + approve
- [ ] 14 merge + close (ready — waiting on human to click merge per CLAUDE.md: never merge own PR)

## Plan

Prior art: `grep -ril "staff.*lookup\|listUsers.*pagination" docs/` — the
original lookup was implemented in `S-039-staff-role-actions.md` (merged),
which documented the 1000-user cap as a known limitation ("replace with a
paginated loop before 1000-user threshold is reached"). This story extends
that implementation; it does not supersede it. Confirmed by story-analyst
(Step 2) as SAFE TO PLAN, no OPEN requirement blocks this AC.

### Files to change

**lib/admin/actions/staff-roles.ts**
- `findUserByEmail`: replace the single `listUsers({ perPage: 1000 })` call
  with a loop that pages through `listUsers({ page, perPage: 1000 })`,
  checking each page for a match before requesting the next. Stop when:
  (a) a match is found, (b) a page returns fewer than `perPage` users (last
  page), or (c) a hard cap of 50 pages (50,000 users) is reached — return
  `{ ok: false, code: "not_found" }` in the cap case rather than looping
  forever on a malformed response (per architect feedback).
- Keep the existing Super Admin gate (`requireSuperAdmin()`) unchanged — no
  new security surface; still read-only, still admin-gated.
- Note on performance (10k-row check): this runs once per interactive staff
  lookup (Super Admin only, infrequent), so sequential paging — up to 10
  calls at 10,000 users — is an acceptable trade for correctness. State this
  explicitly rather than leaving it implicit (per architect feedback).

### Step order
1. Write failing tests for AC1/EC1/EC2/EC3 in `__tests__/lib/admin/staff-roles.test.ts`
2. Implement the pagination loop in `findUserByEmail`
3. `npx vitest run`
4. `bash scripts/check.sh`

## Evidence

```
$ bash scripts/check.sh
✓ Vitest (unit) passed — 3622 passed | 60 skipped (3682)
⚠ pgTAP RLS/seed/dev-seed + types freshness — Supabase not running, skipped
  (not required: this story adds no table/view/RLS policy)
✓ Public pages session check (AC11) passed
✓ Dev seed guard passed
⚠ Google Fonts / PayHere bundle checks — skipped, no build output (not required for this story)

check.sh: 5 passed, 0 failed
✅ All checks passed.
```

Full `npx vitest run`: 3622 passed, 60 skipped, 0 failed (no regressions vs
the dev baseline). New tests added: `__tests__/lib/admin/staff-roles.test.ts`
AC1/EC1, EC2, EC3, and the page-2+ error case from review round 2 (4 new
tests), all passing. `check.sh` re-run after review round 2 fix: 5 passed,
0 failed (same as above).

## Review notes

### Round 1 (reviewer agent)
Found implementation had not been committed yet (docs-only diff on the
branch at that point) — REQUEST_CHANGES. Fixed by committing
`lib/admin/actions/staff-roles.ts` + the test file (commit f764058).

### Round 2 (reviewer agent)
Verdict: **APPROVE**, with 2 P2s:
- P2 (real, fixed): no test covered `listUsers` erroring on page 2+ (only
  page-1 error was tested). Added
  "unknown when listUsers errors on page 2 (after a full page 1)".
- P2 (acceptable, not fixed): loop issues one harmless extra `listUsers`
  call when the total user count is an exact multiple of 1000 (last real
  page has length 1000, triggering one final empty-page fetch before
  stopping). Reviewer: "not a correctness bug... acceptable given
  infrequent admin-only usage." No fix — documented here per the P2 rule.

### Round 3 (reviewer agent)
Verdict: **APPROVE**, zero findings. Confirmed the round-2 fix is correct and
matches the implementation; fresh full pass over AC1/EC1/EC2/EC3 found no
new issues, no security regressions.

### Step 13 — Independent review (4-agent panel)
All 4 lenses: **zero P0/P1 findings.**

- **Correctness & Logic**: no findings. Fixed (comment added): pagination
  has no snapshot guarantee across pages — a user created/deleted mid-lookup
  could theoretically be skipped. Low-impact, now documented in the function
  docstring rather than left implicit.
- **Security & Architecture**: no findings. Auth gate, service-role usage,
  and performance at 50k scale all confirmed sound.
- **Test Quality & Coverage**: fixed — `EC3` test now asserts
  `toBe(50)` instead of `toBeLessThanOrEqual(50)`, pinning the exact cap
  instead of a loose bound that could mask a regression in the cap constant.
  **P2 deferred (approved):** no test independently re-verifies
  case-insensitive email matching on page 2+ (the `.toLowerCase()` logic is
  unchanged by this diff, already covered by existing page-1 tests) —
  cosmetic, not blocking.
  **P2 deferred (approved):** `makePaginatedListUsersClient` test helper
  doesn't assert `perPage` is 1000 on every call — would not catch a page-size
  regression. Low value given `FIND_USER_PAGE_SIZE` is a single constant used
  consistently; not blocking.
- **Code Quality & Maintainability**: no findings.

**P2 deferred (approved):** boundary behavior when a real match sits exactly
at page 51 (just past the 50-page cap) returns `not_found` with no
"truncated" signal to the caller. Acceptable trade-off at current/expected
scale (<<50,000 users); revisit if the site approaches that scale.

### Post-full-review P2 fixes (2026-12-11)
All 4 outstanding P2s addressed:
- **Fixed:** "extra listUsers call on exact multiple of 1000" — the loop now
  stops using `data.nextPage === null` (returned by the Supabase SDK's
  `Pagination` type) instead of guessing from `users.length < perPage`. This
  is strictly more correct, not just a workaround.
- **Fixed:** cap-boundary (page 50) was untested — added
  "P2: resolves a match sitting exactly on the last allowed page (cap
  boundary)", confirming a real match at the last allowed page still
  resolves correctly.
- **Fixed:** test helper didn't assert `perPage: 1000` on every call — added
  "P2: always requests perPage: 1000".
- **Not code-fixable, left as documented limitation:** no snapshot guarantee
  across pages under concurrent user creation/deletion — this is inherent to
  paginating a live, mutating list via the Supabase Admin API, which has no
  snapshot/cursor option. Already documented in the function's docstring;
  no further code change possible without a different API.

### Full-review (/full-review pr-138, 2026-12-11)
Mode B (2 parallel agents: Delivery + Risk). Overall score: 95/100.
**APPROVE WITH FOLLOW-UPS.** Zero new P0/P1 findings — both agents confirmed
AC1/EC1/EC2/EC3 fully covered and tested, no security/architecture
regressions. All P2s surfaced were already identified in rounds 1-3 and the
Step 13 panel above (cap-boundary untested, no snapshot guarantee across
pages, one harmless extra listUsers call, perPage not asserted in test
helper) — nothing new. Follow-ups: S-137.

## After this merges

- S-137 (draft) tracks the 2 deferred items (rate-limit blocking mode,
  PayHere retrieval) — pick it up once S-008 is live and/or REQ-157 resolves.
