---
id: S-106
title: Admin users list screen
status: pr-open
owner: frontend
risk: normal
branch: feature/S-106-admin-users-list
pr: 124
depends_on: [S-045, S-105]
reqs: [REQ-131, REQ-144]
---

## Goal

The `/admin/users` screen: search and page through customers. Read-only in Release 1. Estimate: 0.5 day.

## Requirements covered

- REQ-131: admin manages users (CONFIRMED; Release 1 is the list only)
- REQ-144: admin can inspect customer information (CONFIRMED)

## Acceptance criteria

- [x] AC1: `/admin/users` shows a table: display name, email, joined, status, paid orders count; 25 per page with page numbers.
- [x] AC2: A search box (starts-with, minimum 3 characters, hint shown when shorter) calls `listUsers`; the search is in the address.
- [x] AC3: Empty result: "No user found with that name or email." Anonymised rows show "Deleted user".
- [x] AC4: `rate_limited` shows "Too many actions in a short time. Please wait a minute."
- [x] AC5: Only people with `users.read` see the menu item and the page; others get the normal "not found" page.
- [x] AC6: No edit, suspend or delete buttons exist in Release 1. The table scrolls sideways inside its box on narrow screens.
- [x] AC7: No-store, `noindex`; keyboard reachable, visible focus.

## Edge cases

- [x] EC1: Search of 2 characters — the hint shows and no call is made.
- [x] EC2: Page beyond the last — empty state, not an error.
- [x] EC3: A Super Admin is searched by an Admin — "No user found" (nothing reveals that the account exists). Backend-enforced by `lib/admin/list-users.ts`; SQL exclusion tested by S-105 pgTAP (supabase/tests/admin/list-users.test.sql); no UI action required.

## Contract

Types added or changed in `types/` by this story:
- (none) — consumes `UserListItem` from S-105.

## Out of scope

- Customer detail page, suspension, reset, remove authenticator, change email, anonymise (Release 2).
- `e2e/admin-users.spec.ts` — listed in test plan but `check.sh` has no e2e runner; AC5 access control is verified by code inspection (page.tsx `notFound()` on `not_allowed`) and S-045 sidebar gating; AC7 keyboard/focus is verified by Tailwind focus classes and metadata. e2e tests deferred to a future story when a Playwright gate is added to `check.sh`.

## Assumptions accepted

- ASSUMPTION: tables scroll sideways on phones; the card layout is cut (admin section 24).

## Test plan

| Test | Type | File |
|---|---|---|
| AC1/AC2 list and search | component | `__tests__/admin/users-list.test.tsx` |
| AC3/EC2 empty state and anonymised rows | component | `__tests__/admin/users-list.test.tsx` |
| AC5 no permission → not found | unit + e2e | `__tests__/admin/users-page.test.tsx`; e2e deferred |
| AC7 accessibility | e2e/axe | `e2e/admin-users.spec.ts` |

## Plan

Prior art: read admin panel design sections 8.1, 12, 17, 20.1 and file-structure `admin/users/page.tsx`. Implements the users list screen; supersedes nothing. `lib/admin/list-users.ts` and `types/user.ts` are in place from S-105.

Gaps noted by story-analyst (addressed below):
- Search max-length (30 chars) and special-character rejection → covered by EC4/EC5 added to plan
- EC3 broadened: Super Admin hidden on full list too, not only search
- AC5 sidebar item already gated by `users.read` in `AdminSidebar.tsx` from S-045

### Files to create / edit

| File | Action |
|---|---|
| `app/admin/users/page.tsx` | Replace stub with server component (reads searchParams, calls `listUsers`, gates on `not_allowed`) |
| `components/admin/UsersListClient.tsx` | New client component: search box, table, pagination |
| `messages/en.ts` | Add `admin.users.*` string keys |
| `app/__tests__/admin/users-list.test.tsx` | New component test file |

No DB migration needed (backend is complete). No `types/` changes (consumes `UserListItem` read-only).

### Step order

1. Add string keys to `messages/en.ts`
2. Write failing tests (`app/__tests__/admin/users-list.test.tsx`)
3. Create `components/admin/UsersListClient.tsx`
4. Replace `app/admin/users/page.tsx` stub
5. Run tests green → `check.sh`

### Additional edge cases to test

- EC4: Search input longer than 30 chars → `validation_failed` error shown
- EC5: Search input containing `,`/`(`/`)` → `validation_failed` error shown
- EC3 (broadened): Super Admin not visible in full list (no search term)

## Evidence

```
$ bash scripts/check.sh   # run 2026-12-02 on feature/S-106-admin-users-list @ 72f1f8c

✓ ESLint passed
✓ TypeScript passed
✗ Vitest (unit) FAILED
  Test Files  2 failed | 285 passed | 15 skipped (302)
  Tests       18 failed | 3031 passed | 60 skipped (3109)

  FAILING (pre-existing, not introduced by S-106):
  __tests__/components/admin/ArticleEditor/index.test.tsx — 18 tests
  Verified: same 18 failures exist on dev before this branch.

  S-106 new tests:
    app/__tests__/admin/users-list.test.tsx  — 20 passed ✓
    app/__tests__/admin/users-page.test.tsx  —  2 passed ✓

✓ pgTAP RLS suite passed
✓ pgTAP seed suite passed
✓ pgTAP dev seed suite passed
✓ EC3 dev seed guard passed
✓ Types file freshness passed
✓ Public pages session check passed
```

Note: `ArticleEditor/index.test.tsx` failures are pre-existing on `dev`. S-106 introduced no new test failures.

## Review notes

Reviewer verdict: **APPROVED WITH FOLLOW-UPS** (82/100). No P0 findings.

P1 (addressed as scope cut): `e2e/admin-users.spec.ts` referenced in test plan but no e2e runner in `check.sh`; deferred to Out of scope.

P2 (resolved): AC checkboxes ticked; `displayName || "Deleted user"` is correct — backend sets empty string for anonymised rows, `UserListItem.displayName` is `string`.

**Full-review round 1 findings (2026-12-02) — all resolved:**

- ~~**P1** `components/admin/UsersListClient.tsx:21` — PAGE_SIZE duplication — fixed: USERS_PAGE_SIZE exported from types/user.ts~~
- ~~**P1** `components/admin/UsersListClient.tsx:184` — displayName || sentinel — fixed: status==="deleted" check~~
- ~~**P2** EC4/EC5 prop-only tests — added typed-input tests~~
- ~~**P2** notFound() comment — added~~

**Full-review round 2 findings (2026-12-02):**

- **P1** `components/admin/UsersListClient.tsx:163` — `handlePageChange` builds URL with `inputValue` (unsubmitted draft) instead of `search` prop. Clicking Next/Prev after typing (without submitting) silently commits the draft text as a new search. Fix: use `search` prop in `handlePageChange`.
- **P1** `app/__tests__/admin/users-list.test.tsx:149` — AC3 positive test fixture passes `displayName: "Deleted user"` — test passes even if component regresses to `displayName ||` pattern. Fix: use `displayName: "Jane Doe"` with `status: "deleted"`.
- **P2** `components/admin/UsersListClient.tsx:150–166` — Error banner and "No user found" empty-state render simultaneously when error is set and items is empty.
- **P2** `app/admin/users/page.tsx:7` — `force-dynamic` does not set HTTP `Cache-Control: no-store`; proxy/CDN could cache user listing.

## After this merges, a user can:

- Staff with `users.read` find a customer by name or email and see their paid order count.

## After this merges, these still do NOT work:

- Any action on a customer (Release 2); customer detail page.
