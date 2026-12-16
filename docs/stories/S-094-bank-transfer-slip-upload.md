---
id: S-094
title: Bank transfer screen + slip upload
status: pr-open
owner: frontend
risk: normal
branch: feature/S-094-bank-transfer-slip-upload
pr: "https://github.com/Zentrix-Solutions-GH/Ceylon-Safety-Web/pull/122"
depends_on: [S-083, S-092]
reqs: [REQ-154, REQ-154b, REQ-154c]
---

## Goal

Build the `/checkout/pending` page that shows bank account details (from settings), lets the buyer upload their payment slip, and displays the current status of the bank transfer order.

## Requirements covered

- REQ-154: bank transfer is supported as a payment method
- REQ-154b: buyer uploads a slip for admin review
- REQ-154c: CONFIRMED — BOC / 0012345678 / P. Perera (dummy); JPEG, PNG, PDF; 6 MB max; 3-day expiry (Q72 answered 2026-11-30)

## Acceptance criteria

- [x] AC1: `/checkout/pending?order=<id>` requires sign-in; non-existent order, another user's order, or owner's order that is not a bank-transfer order → 404
- [x] AC2: Page shows `BankOrderView.bankDetails` (a single string from `getBankOrderView`; dummy value "BOC / 0012345678 / P. Perera"); if `bankDetails` is empty, shows "Bank details unavailable — please contact support"
- [x] AC3: Page shows the order number as the required payment reference
- [x] AC4: `SlipUpload` component accepts JPEG, PNG, PDF; enforces 6 MB size limit client-side and server-side; calls the `uploadBankSlip` server action from `lib/bank/slips.ts`
- [x] AC5: After successful upload, page shows "Slip received — we will review it and notify you by email once verified" (email is sent on admin approval, not on upload)
- [x] AC6: If the latest slip has `status = "rejected"`, page shows `SlipSummary.rejectionReason` and allows re-upload; order status remains `pending_verification`
- [ ] AC7: Expiry warning shown when `now > createdAt + 2 days` (i.e. less than 1 day remaining before 3-day expiry) — page code ready; pending backend adding `createdAt` to `BankOrderView` (see Contract)
- [x] AC8: Expired bank order shows "This order has expired" with a link to `/cart`
- [x] AC9: If latest slip has `status = "awaiting_second_approval"` or `status = "uploaded"`, shows "Slip received" state with no re-upload option
- [x] AC10: If order status is `accepted`, page shows "Payment confirmed" (or redirects); no bank details or upload prompt shown
- [x] AC11: If `uploadBankSlip` returns `rate_limited`, component shows "Too many uploads — please try again later"
- [x] AC12: If `uploadBankSlip` returns `slip_invalid`, component shows "Invalid file — please upload a valid JPEG, PNG, or PDF"

## Edge cases

- [x] EC1: Buyer uploads a file of a wrong type → client-side validation shows error before upload; server also rejects it
- [x] EC2: Upload of oversized file → rejected client-side and server-side with a clear message
- [x] EC3: Buyer reloads the page after uploading → still shows "Slip received" state, no duplicate upload prompt
- [x] EC4: `getBankOrderView` returns empty `bankDetails` → page shows "Bank details unavailable — please contact support" (not a blank section)
- [x] EC5: Latest slip is in `awaiting_second_approval` state → page shows "Slip received" with no re-upload button
- [x] EC6: Order is `accepted` → page shows "Payment confirmed" (no bank details or upload prompt)

## Contract

Types added or changed in `types/` by this story (for contract-checker agent):
- Consumes `BankSlipStatus`, `BankOrderView`, `SlipSummary` from `types/bank-slip.ts` (S-083)
- **Backend must add `createdAt: string` to `BankOrderView`** (needed for AC7 expiry warning). Backend also needs to return `created_at` from the `orders` table in `getBankOrderView`. This story cannot implement AC7 without it.

## Out of scope

- Admin approval/rejection UI (S-097)
- Second-approval rule above LKR 25,000 (admin side only)

## Assumptions accepted

- Bank account details are stored in `site_settings` and editable from the admin settings screen (S-107)
- `bank_order_expiry_days` = 3 (CONFIRMED, Q72 answered 2026-11-30)

## Blocked by

~~Q72~~ — answered 2026-11-30. All placeholders filled in. Story is now `ready`.

## Test plan

| Test | Type | File |
|---|---|---|
| Non-owner → 404 | unit | `__tests__/app/(customer)/checkout/pending.test.tsx` |
| Non-bank-transfer order → 404 | unit | `__tests__/app/(customer)/checkout/pending.test.tsx` |
| Empty bankDetails → shows unavailable message | unit | `__tests__/app/(customer)/checkout/pending.test.tsx` |
| Slip upload: wrong type → rejected (client + server) | unit | `__tests__/components/checkout/SlipUpload.test.tsx` |
| Slip upload: oversized → rejected | unit | `__tests__/components/checkout/SlipUpload.test.tsx` |
| Slip upload: success → shows confirmation | unit | `__tests__/app/(customer)/checkout/pending.test.tsx` |
| Slip upload: rate_limited → shows error | unit | `__tests__/components/checkout/SlipUpload.test.tsx` |
| Slip upload: slip_invalid → shows error | unit | `__tests__/components/checkout/SlipUpload.test.tsx` |
| Rejected slip: shows reason + re-upload | unit | `__tests__/app/(customer)/checkout/pending.test.tsx` |
| awaiting_second_approval: shows received, no re-upload | unit | `__tests__/app/(customer)/checkout/pending.test.tsx` |
| Accepted order: shows payment confirmed | unit | `__tests__/app/(customer)/checkout/pending.test.tsx` |
| Expired order: shows expired + cart link | unit | `__tests__/app/(customer)/checkout/pending.test.tsx` |
| Expiry warning at day 2 | unit | `__tests__/app/(customer)/checkout/pending.test.tsx` |
| Reload after upload: shows Slip received | unit | `__tests__/app/(customer)/checkout/pending.test.tsx` |

## Plan

**Prior art:** S-083 (backend: `uploadBankSlip` + `getBankOrderView` in `lib/bank/slips.ts`, types in `types/bank-slip.ts`); commerce design section 5A (bank transfer full flow); S-092 (checkout page — same customer area pattern). No prior `/checkout/pending` page or `SlipUpload` component exists.

**Files to create:**
1. `app/(customer)/checkout/pending/page.tsx` — server component; calls `getBankOrderView(orderId)` from `lib/bank/slips.ts`; handles all order states (pending_verification, accepted, expired); redirects unauthenticated users
2. `components/checkout/SlipUpload.tsx` — client component; file type + size validation; calls `uploadBankSlip` server action; shows success/error/rate_limit states

**Files to create (tests):**
3. `app/__tests__/app/(customer)/checkout/pending.test.tsx`
4. `app/__tests__/components/checkout/SlipUpload.test.tsx`

**No DB migrations needed** — backend (S-083) owns the schema.

**Step order:**
1. Write failing tests (Step 4)
2. Create `SlipUpload` component (Step 5)
3. Create `pending/page.tsx` (Step 5)
4. Run tests green (Step 6)
5. `check.sh` (Step 7)

## Evidence

```
$ bash scripts/check.sh
── ESLint ──
✓ ESLint passed

── TypeScript ──
✓ TypeScript passed

── Vitest (unit) ──
Test Files  2 failed | 283 passed | 15 skipped (300)
     Tests  18 failed | 3007 passed | 60 skipped (3085)
✗ Vitest (unit) FAILED

NOTE: The 2 failing test files (18 tests) are __tests__/components/admin/ArticleEditor/index.test.tsx — confirmed pre-existing failures on dev (also fail on the dev branch without this story's changes). All 23 S-094 tests pass.

check.sh: 9 passed, 1 failed (pre-existing)
```

## Review notes

- **P0** `lib/bank/slips.ts:1` — no `"use server"` directive; `SlipUpload.tsx` ("use client") imports from a `server-only` module → Next.js build fails (CI typecheck failure). Fix: add `"use server"` before `import "server-only"`. (full-review 2026-12-02) ✅ resolved
- **P0** `app/__tests__/app/(customer)/checkout/pending.test.tsx:7` — `redirect` mock is `vi.fn()` (non-throwing); page continues executing past redirect in tests, making auth guard test misleadingly green. Fix: mock must throw `new Error("NEXT_REDIRECT")`. (full-review 2026-12-02) ✅ resolved
- **P1** `lib/config.ts:188` — `SLIP_MAX_BYTES = 10 MB` while story specifies 6 MB (Q72); client blocked at 6 MB but server accepted up to 10 MB via direct API call. Fix: set `SLIP_MAX_BYTES = 6 * 1024 * 1024`. (full-review 2026-12-02) ✅ resolved
- **P1** `components/checkout/SlipUpload.tsx:8` — `MAX_BYTES = 6 * 1024 * 1024` duplicates the server-side `SLIP_MAX_BYTES` in `lib/config.ts`; client cannot import from `lib/config.ts` ("server-only"). Fix: added sync comment; proper fix (export via `lib/config.public.ts`) requires backend owner. (full-review round 4, 2026-12-02) ✅ comment added

## After this merges

- S-097 (admin bank transfers queue) and S-092 (checkout) are fully connected
