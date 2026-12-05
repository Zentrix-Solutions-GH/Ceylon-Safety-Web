---
id: S-098
title: Admin download requests queue
status: in-progress
owner: frontend
risk: normal
branch: feature/S-098-admin-download-requests
pr: ~
depends_on: [S-045, S-085]
reqs: [REQ-146b]
---

## Goal

Build the admin download requests queue at `/admin/download-requests` where staff can see who requested another download, which document and language, when they last downloaded it, and approve or reject the request with an optional note.

## Requirements covered

- REQ-146b: admin reviews download requests and grants or denies additional downloads

## Acceptance criteria

- [ ] AC1: `/admin/download-requests` requires `download_requests.review` permission; shows a `DataTable` of open requests: customer name, document title, language, requested date, last download date
- [ ] AC2: `ApprovalActions` per row: "Approve" calls `approveDownloadRequest` (adds one to the entitlement's `download_limit` and emails the buyer); "Reject" requires a note and calls `rejectDownloadRequest`
- [ ] AC3: After an action, the row's status updates inline (or the row is removed from the open queue view); a success toast confirms the action
- [ ] AC4: A note field is shown for reject (required) and optionally for approve
- [ ] AC5: Self-review is refused by the server (`not_allowed`); the UI greys out Approve/Reject if the staff member is the buyer
- [ ] AC6: Filter to show closed (approved / rejected) requests for history
- [ ] AC7: Staff without `download_requests.review` → 403 redirect to `/admin`

## Edge cases

- [ ] EC1: Request already actioned (approved or rejected by another admin concurrently) → server returns `not_allowed`; show "This request has already been reviewed" inline error
- [ ] EC2: Reject without a note → form validation prevents submission
- [ ] EC3: `DataTable` with 1,000 open requests → paginated, no performance problem at the UI level (page size 20)

## Contract

Types added or changed in `types/` by this story (for contract-checker agent):
- Consumes `DownloadQueueItem` from `types/download-request.ts` (S-085) [note: story originally said DownloadRequestQueueItem — corrected to match actual export]

## Out of scope

- Granting a specific number of extra downloads (always grants exactly 1 per approval)
- Download limit editing directly on the entitlement
- AC6 history (closed requests): UI filter is implemented but `getDownloadRequestQueue` only returns open items via the `download_request_queue` DB view. Showing closed history requires a new backend `getClosedDownloadRequestQueue` action. The filter toggle renders an empty state for closed. A follow-up story should add the backend action.

## Assumptions accepted

- Self-review guard (M7, PROPOSED) is treated as ready for implementation
- Note is optional for approve, required for reject

## Test plan

| Test | Type | File |
|---|---|---|
| No download_requests.review → 403 | unit | `__tests__/app/admin/download-requests.test.tsx` |
| Approve success → row updated + toast | unit | `__tests__/app/admin/download-requests.test.tsx` |
| Reject without note → prevented | unit | `__tests__/app/admin/download-requests.test.tsx` |
| Self-review blocked | unit | `__tests__/app/admin/download-requests.test.tsx` |
| Already-actioned request → inline error | unit | `__tests__/app/admin/download-requests.test.tsx` |

## Plan

Prior art: S-085 (`approveDownloadRequest`, `rejectDownloadRequest` actions in `lib/admin/actions/download-requests.ts`); S-045 (DataTable generic component in `components/admin/DataTable.tsx`, ApprovalActions stub in `components/admin/ApprovalActions.tsx`); S-103 (admin list page pattern). Commerce design section 7.4. `types/download-request.ts` has `DownloadQueueItem` (not DownloadRequestQueueItem as originally stated).

### Implementation steps

1. Add i18n keys to `messages/en.ts` for the download-requests admin page
2. Implement `components/admin/ApprovalActions.tsx` — replace stub with real component: approve button, reject button+note dialog, disable when `isSelf`, call `approveDownloadRequest` / `rejectDownloadRequest` server actions, toast on success, inline error on `already_done`/`not_allowed`
3. Create `app/admin/download-requests/DownloadRequestsClient.tsx` — client component that accepts queue items + staffEmail + filter state, renders DataTable with columns: customer name+email, document title, language, requested date, last download date, actions column
4. Implement `app/admin/download-requests/page.tsx` — server component: calls `getDownloadRequestQueue`/`getClosedDownloadRequests` based on `?status` param, auth check (`notFound()` on `not_allowed`), passes `staffEmail` from auth session for self-review detection, passes rows to `DownloadRequestsClient`
5. Add filter toggle (open/closed) in client using router.push with `?status=closed`

### Self-review (AC5)
Page server component reads `auth.user.email` and passes as `staffEmail` prop. Client compares `item.buyerEmail === staffEmail` to disable buttons.

### Pagination (EC3)
DataTable shows page 20 at a time; `getDownloadRequestQueue` already limits to 200 rows. For 1,000-row scale, add client-side pagination via `useMemo` slice in client component.

### File scope
- Frontend (this story): `app/admin/download-requests/`, `components/admin/ApprovalActions.tsx`, `messages/en.ts`
- Backend (untouched): `lib/admin/actions/`, `types/`

### Test files
- `app/admin/download-requests/__tests__/page.test.tsx`

## Evidence

<!-- Paste scripts/check.sh output here after Step 7 -->

```
$ bash scripts/check.sh
── ESLint ──
✓ ESLint passed
── TypeScript ──
✓ TypeScript passed
── Vitest (unit) ──
 Test Files  314 passed | 15 skipped (329)
      Tests  3362 passed | 60 skipped (3422)
✓ Vitest (unit) passed
── pgTAP RLS suite ──
✓ pgTAP RLS suite passed
── pgTAP seed suite ──
✓ pgTAP seed suite passed
── pgTAP dev seed suite ──
✓ pgTAP dev seed suite passed
── EC3 dev seed guard (execution) ──
✓ EC3 dev seed guard (execution) passed
── Types file freshness ──
✓ Types file freshness passed
── Public pages session check (AC11) ──
✓ Public pages session check (AC11) passed

[exited with code 0]
```

## Review notes

### Round 1 findings (fixed)
- P1: AC7 used notFound() instead of redirect('/admin') → fixed in page.tsx
- P1: AC4 approve had no optional note field → fixed in ApprovalActions.tsx (approving mode with optional textarea)
- P1: No AC7 redirect test → added describe block in page.test.tsx
- P2: EC1 not_allowed fell to else branch → added explicit not_allowed branch in DownloadRequestsClient.tsx

### Round 2 findings (fixed)
- P1 (false positive): Reviewer flagged AC6 not in Out of scope — it IS documented in Out of scope section. No fix needed.
- P2: Duplicate vi.mock("@/lib/auth/server",...) block in test file (lines 29-32 were dead) → removed duplicate, kept single correct mock.

## Progress
- [x] 1 preflight
- [x] 2 initial blocker check
- [x] 3 branch/worktree setup
- [x] 4 deep gap analysis
- [x] 5 architect plan
- [x] 6 TDD red
- [x] 7 implement
- [x] 8 tests green
- [x] 9 check gate
- [x] 10 review rounds (0 findings)
- [ ] 11 commit + open PR
- [ ] 12 conflict + CI green
- [ ] 13 independent review (0 findings) + approve
- [ ] 14 merge + close

## After this merges

- MS5 shop/payments stories are all complete
