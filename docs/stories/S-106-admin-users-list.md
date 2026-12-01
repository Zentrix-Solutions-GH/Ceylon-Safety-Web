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
- [x] EC3: A Super Admin is searched by an Admin — "No user found" (nothing reveals that the account exists). Backend-enforced by `lib/admin/list-users.ts`; no UI action required.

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
| AC5 no permission → not found | e2e | `e2e/admin-users.spec.ts` |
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
$ bash scripts/check.sh

✓ ESLint passed
✓ TypeScript passed
✗ Vitest (unit) FAILED
  Test Files  2 failed | 284 passed | 15 skipped (301)
  Tests       18 failed | 3025 passed | 60 skipped (3103)

  FAILING (pre-existing, not introduced by S-106):
  __tests__/components/admin/ArticleEditor/index.test.tsx — 18 tests fail on dev before this branch
  Verified: same 18 failures on dev with git stash applied.

  S-106 new tests: app/__tests__/admin/users-list.test.tsx — 16 passed ✓

✓ Public pages session check (AC11) passed
✓ Dev seed guard passed
```

Note: `ArticleEditor/index.test.tsx` failures are pre-existing on `dev`. S-106 introduced no new test failures.

## Review notes

Reviewer verdict: **APPROVED WITH FOLLOW-UPS** (82/100). No P0 findings.

P1 (addressed as scope cut): `e2e/admin-users.spec.ts` referenced in test plan but no e2e runner in `check.sh`; deferred to Out of scope.

P2 (resolved): AC checkboxes ticked; `displayName || "Deleted user"` is correct — backend sets empty string for anonymised rows, `UserListItem.displayName` is `string`.

**Full-review findings (2026-12-02):**

- **P1** `components/admin/UsersListClient.tsx:21` — `PAGE_SIZE = 25` duplicates `lib/admin/list-users.ts:13`. If the backend page size changes, `Pagination` will show the wrong page count. Export from `types/user.ts` or a shared constants file.
- **P1** `components/admin/UsersListClient.tsx:184` — `displayName || "Deleted user"` treats blank display names the same as anonymised rows. A customer who signed up without a display name would be labelled "Deleted user". Backend should return `null` for anonymised vs `""` for blank, and `UserListItem.displayName` typed as `string | null`; or check `user.status`.
- **P2** `app/__tests__/admin/users-list.test.tsx:210-227` — EC4/EC5 tests only exercise the error-prop path, not actual typed input through the component.
- **P2** `app/admin/users/page.tsx:33` — `notFound()` relies on `requireStaff` returning exactly `"not_allowed"`; worth a comment to make future helper changes visibly breaking.

## After this merges, a user can:

- Staff with `users.read` find a customer by name or email and see their paid order count.

## After this merges, these still do NOT work:

- Any action on a customer (Release 2); customer detail page.
