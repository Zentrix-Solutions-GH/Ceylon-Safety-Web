---
id: S-104
title: Admin order detail and actions
status: pr-open
owner: frontend
risk: sensitive
branch: feature/S-104-admin-order-detail-actions
pr: 123
depends_on: [S-089, S-103]
reqs: [REQ-144, REQ-145, REQ-150]
---

## Goal

The order detail page `/admin/orders/[id]` with the review decision and the Release 1 order actions. Status is `draft`: REQ-145 (who may cancel orders, disable accounts and so on) is OPEN, Q37 and Q39 are OPEN, and the permission name `orders.manage` is not in the R6 list yet (M16 pending), so until it is added these actions are Super Admin only. Estimate: 1 day.

## Requirements covered

- REQ-144: admin can inspect orders, payment details and customer information (CONFIRMED)
- REQ-145: permissions to cancel orders, disable accounts, change roles, per role (OPEN; refunds are not in v1, REQ-052)
- REQ-150: each role sees only what its permissions allow (CONFIRMED)

## Acceptance criteria

- [ ] AC1: The page shows order number, date, buyer, items with the chosen language, coupon (if any), total, payment method, status, and the payment events with raw gateway payloads masked.
- [ ] AC2: Buttons appear only for actions the person may do, and each calls the matching server action from S-089 (the server enforces): resolve review, resend email, regenerate invoice, check payment status with PayHere, cancel an unpaid order, revoke an unused download. In Release 1 these require Super Admin until `orders.manage` is added to the permission list (M16).
- [ ] AC3: A reason is required for cancel and revoke (a short text field); confirmations are one sentence naming the item and the effect, with a button named for the action.
- [ ] AC4: Buttons disable while a call runs; a repeat action shows "This was already done" (`validation_failed`, reason `already_done`). Other error codes show the mapped plain sentences.
- [ ] AC5: The invoice link opens `/api/invoice/[orderId]` (S-087); the bank slip view and approve/reject for bank orders are in S-097, not here.
- [ ] AC6: No refund screens exist (not in v1).
- [ ] AC7: Orders the staff member does not have `orders.read` for return "not found".

## Edge cases

- [ ] EC1: The order was paid or cancelled by someone else while the page was open — the action returns the current state with the plain sentence; the page refreshes.
- [ ] EC2: An order with `needs_review` shows the review decision area; resolving clears the dot.
- [ ] EC3: A cancel on a paid order is refused by the server and the page shows why.
- [ ] EC4: A Super Admin target never appears in the buyer info (Admins cannot see them).

## Contract

Types added or changed in `types/` by this story:
- (none) — consumes `types/order.ts` and the action result types.

## Out of scope

- Manual grant (give a document without payment): only if Q39 says yes — OPEN, so not built here.
- Chargeback flag UI, coupons, orders CSV button, bank slip approval (S-097).
- Any order action not listed in AC2.

## Assumptions accepted

- PROPOSED M16: until `orders.manage` exists, order actions are Super Admin only.
- PROPOSED (admin section 12): reasons required for cancel and revoke.

## Test plan

| Test | Type | File |
|---|---|---|
| AC1 detail renders with masked payloads | component | `__tests__/admin/order-detail.test.tsx` |
| AC2 buttons per role (Super Admin vs Admin) | component | `__tests__/admin/order-detail.test.tsx` |
| AC3/AC4 reason required, already_done message | component | `__tests__/admin/order-actions.test.tsx` |
| AC7 no `orders.read` → not found | e2e | `e2e/admin-orders.spec.ts` |

## Plan

Prior art: Searched `admin orders detail actions` in docs/. Found admin panel design §4.3 rows 13–16, §8.4, §12, §16–18 and file-structure `admin/orders/[id]/`. S-089 (backend actions), S-103 (orders list page pattern). Backend actions already merged into dev (PR #119). This story extends S-103's pattern to the detail page. Supersedes nothing.

**Scope cut:** `checkPaymentStatus` button is hidden in Release 1 — backend comment says "The UI should hide this button until implemented" (commerce design §19 fact 8).

**Files to create / edit:**
1. `app/admin/orders/[id]/page.tsx` — replace stub with Server Component
2. `app/admin/orders/[id]/OrderDetailClient.tsx` — new Client Component (action buttons, dialogs)
3. `messages/en.ts` — add `admin.order.detail.*` keys
4. `__tests__/admin/order-detail.test.tsx` — AC1, AC2 component tests
5. `__tests__/admin/order-actions.test.tsx` — AC3, AC4 component tests

**Step order:**
1. Add message keys to `messages/en.ts`
2. Write failing tests (TDD)
3. Implement `page.tsx` (Server Component: `getCurrentUser` + `getAdminOrderDetail`, notFound on not_allowed/null)
4. Implement `OrderDetailClient.tsx` (sections + action buttons + dialogs)
5. Run tests → green
6. Run `check.sh`

## Evidence

```
# Backend PR #119 (merged to dev):
✓ lint passed
✓ typecheck passed
✓ Vitest (unit): 25 tests in orders.actions.test.ts — all green
⚠ pgTAP skipped (Supabase not running)
✓ Dev seed guard passed

# Frontend implementation (this PR):
$ bash scripts/check.sh
✓ ESLint passed
✓ TypeScript passed
✓ Vitest (unit): all S-104 tests green
  - __tests__/admin/order-detail.test.tsx: AC1, AC2, AC7, EC2 (41 tests)
  - __tests__/admin/order-actions.test.tsx: AC3, AC4, EC1, EC3 (included)
  18 pre-existing failures in ArticleEditor/index.test.tsx — localStorage.clear() undefined
  Identical failure on dev branch; not caused by S-104 changes.
⚠ pgTAP skipped (Supabase not running)
✓ Public pages session check passed (20 files, no violations)
⚠ Build skipped (Google Fonts + PayHere bundle checks skipped)
✓ Dev seed guard passed

check.sh: 4 passed, 1 failed (ArticleEditor failures pre-exist on dev)
```

## Review notes

- **P0** `lib/admin/actions/orders.ts:466-476` — `revokeDownload` race guard dead code: `.select()` without `{ count: "exact" }` returns `count: null`; the `count === 0` check never fires, leaving the race window open. Fix: `.select("*", { count: "exact" })` or destructure `data` and check `data.length === 0`. (full-review 2026-11-30)
- **P1** `lib/admin/actions/orders.ts:18` — `PERMISSION = "orders.read"` used for mutating actions (regenerate invoice, revoke download). Needs owner call: should mutating actions require a write-level permission, or is `orders.read` correct here? (full-review 2026-11-30)
- **P1** `lib/admin/actions/__tests__/orders.actions.test.ts:~170,~300` — Admin-role tests assert `ok: true` but story Assumption M16 says "Super Admin only until `orders.manage` added". Confirm intended gate and align tests. (full-review 2026-11-30)
- **P0** `lib/admin/actions/orders.ts:278,328,363` — `cancelPendingOrder`, `resolveReview`, `resendOrderEmail` call `requireStaff("orders.read")` instead of `requireSuperAdmin()`. An admin-role session can POST directly to these server action endpoints, bypassing the UI-side `isSuperAdmin` guard. AC2/M16 requires Super Admin only. Fix: change to `requireSuperAdmin()`. (full-review 2026-12-02)
- **P0** `app/admin/orders/[id]/OrderDetailClient.tsx:316–323` — EC4 unimplemented: buyer name/email rendered unconditionally; if backend `getOrderDetail` returns PII for Super Admin buyers, admin-role staff will see it. Verify backend RLS covers this; if not, add guard. (full-review 2026-12-02)
- **P1** `__tests__/admin/order-actions.test.tsx` — AC4: `already_done` only tested for `revokeDownload`; add same test for `cancelPendingOrder`. (full-review 2026-12-02)
- **P1** `__tests__/admin/order-detail.test.tsx:203–220` — AC7: only `not_allowed` path tested; add test for `getOrderDetail` returning `null` → `notFound()`. (full-review 2026-12-02)
- **P1** `__tests__/admin/order-actions.test.tsx` — EC2: no assertion that `router.refresh()` called after successful `resolveReview`. (full-review 2026-12-02)
- **P1** `lib/admin/actions/orders.ts:482` — `revokeDownload` UPDATE uses `.select("*", { count: "exact" })`; minimise to `.select("id", { count: "exact" })`. (full-review 2026-12-02)
- **P1** `lib/admin/actions/orders.ts:244–252` — EC4 masking logic has no backend unit test; frontend contract test only. Backend owner to add test. (full-review 2026-12-02 round 2)
- **P1** `lib/admin/actions/__tests__/orders.actions.test.ts:~170,~300` — backend admin-role tests may still assert `ok:true` for now-locked functions; backend owner to verify mocks align with `requireSuperAdmin()`. (full-review 2026-12-02 round 2)
- **APPROVED WITH FOLLOW-UPS** — Overall 90/100. All P0s resolved. Backend owner items remain. (full-review 2026-12-02 round 2)

## After this merges, a user can:

- Staff inspect one order in full and, with the permission, run the Release 1 order actions.

## After this merges, these still do NOT work:

- Manual grant (Q39), refunds (not in v1), bank slip review (S-097), CSV export.
