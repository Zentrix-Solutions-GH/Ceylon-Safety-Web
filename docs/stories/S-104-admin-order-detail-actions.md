---
id: S-104
title: Admin order detail and actions
status: ready
owner: frontend
risk: sensitive
branch: feature/S-104-admin-order-detail-actions
pr: ~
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

**BLOCKED — 2026-11-30**

AC2 requires six order-action buttons, but three of the six server actions do not exist in `lib/admin/actions/orders.ts` (S-089):

| Missing action | Required for |
|---|---|
| `regenerateInvoice` server action wrapper | "Regenerate invoice" button |
| `checkPaymentStatus` | "Check payment status" button |
| `revokeDownload` / `revokeEntitlement` | "Revoke download" button |

`lib/invoices/create.ts` has a low-level `regenerateInvoice` function but no `"use server"` wrapper in the admin actions file. `checkPaymentStatus` and `revokeDownload` have no implementation anywhere in the project.

This is a backend-owned gap (S-089 or a new backend story). S-104 is a frontend story and cannot create these in `lib/`.

**What the backend owner must add to `lib/admin/actions/orders.ts`:**
1. `regenerateInvoice(orderId: string): Promise<ActionResult<void>>` — wraps `lib/invoices/create.ts`
2. `checkPaymentStatus(orderId: string): Promise<ActionResult<{ status: string }>>` — calls PayHere status API
3. `revokeDownload(orderId: string, entitlementId: string, reason: string): Promise<ActionResult<void>>`

Once these exist, S-104 is unblocked.

Prior art: read admin panel design sections 4.3 (rows 13–16, 20), 8.4, 12, 16, 17, 18 and file-structure `admin/orders/[id]`. Implements the detail part of "Orders list and detail, minimal actions"; supersedes nothing.

## Evidence

```
$ bash scripts/check.sh
✓ lint passed
✓ typecheck passed
✓ Vitest (unit): 2936 passed | 18 failed (pre-existing in ArticleEditor/index.test.tsx — localStorage.clear() undefined; identical failure on dev branch, not caused by S-104 changes)
⚠ pgTAP skipped (Supabase not running)
✓ Public pages session check passed (20 files, no violations)
⚠ Build skipped (Google Fonts + PayHere bundle checks skipped)
✓ Dev seed guard passed

check.sh: 3 passed, 2 failed (ArticleEditor failures pre-exist on dev)

New tests: lib/admin/actions/__tests__/orders.actions.test.ts — 23 tests, all green (after fixing revokeDownload race guard + mock chains)

After review fixes (commit 48be249):
✓ lint passed (removed unused ADMIN fixture)
✓ typecheck passed
✓ Vitest (unit): 25 tests in orders.actions.test.ts — all green
  - Added: revokeDownload audit-row test, adminRegenerateInvoice throw-path test
```

## Review notes

- **P0** `lib/admin/actions/orders.ts:466-476` — `revokeDownload` race guard dead code: `.select()` without `{ count: "exact" }` returns `count: null`; the `count === 0` check never fires, leaving the race window open. Fix: `.select("*", { count: "exact" })` or destructure `data` and check `data.length === 0`. (full-review 2026-11-30)
- **P1** `lib/admin/actions/orders.ts:18` — `PERMISSION = "orders.read"` used for mutating actions (regenerate invoice, revoke download). Needs owner call: should mutating actions require a write-level permission, or is `orders.read` correct here? (full-review 2026-11-30)
- **P1** `lib/admin/actions/__tests__/orders.actions.test.ts:~170,~300` — Admin-role tests assert `ok: true` but story Assumption M16 says "Super Admin only until `orders.manage` added". Confirm intended gate and align tests. (full-review 2026-11-30)

## After this merges, a user can:

- Staff inspect one order in full and, with the permission, run the Release 1 order actions.

## After this merges, these still do NOT work:

- Manual grant (Q39), refunds (not in v1), bank slip review (S-097), CSV export.
