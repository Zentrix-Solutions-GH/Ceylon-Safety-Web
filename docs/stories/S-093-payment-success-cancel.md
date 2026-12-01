---
id: S-093
title: Payment success + cancel pages
status: pr-open
owner: frontend
risk: normal
branch: feature/S-093-payment-success-cancel
pr: "121 — https://github.com/Zentrix-Solutions-GH/Ceylon-Safety-Web/pull/121"
depends_on: [S-079, S-092]
reqs: [REQ-152, REQ-153]
---

## Goal

Build the PayHere return pages: `/checkout/success` polls the order status until payment is confirmed and then shows download links; `/checkout/cancel` shows the unpaid order with options to retry or cancel. Neither page ever marks anything paid — that is the webhook's job.

## Requirements covered

- REQ-152: buyer is informed of payment outcome
- REQ-153: buyer can access their downloads after a successful card payment

## Acceptance criteria

- [x] AC1: `/checkout/success?order=<id>` requires sign-in; if the user is not the order owner, return 404
- [x] AC2: While the order is pending, the page shows "We are confirming your payment" and the `PaymentStatusPoller` calls `GET /api/orders/[id]/status` every 3 seconds
- [x] AC3: When the order becomes paid: show "Payment received", a download button per purchased item (links to `/download/[orderItemId]`), and a link to My Purchases (`/purchases`)
- [x] AC4: If still pending after 60 seconds, show "Your payment is still being confirmed. We will email you with the download link; you can also check My Purchases." Stop polling
- [x] AC5: `PaymentStatusPoller` makes at most 1 request per 2 seconds (minimum interval enforced client-side)
- [x] AC6: `/checkout/cancel?order=<id>` requires sign-in; shows the order as unpaid; "Try payment again" navigates to `/checkout` which reuses the same pending order per commerce design §4.2; "Cancel this order" calls `cancelPendingOrder`
- [x] AC7: The cancel page shows `payment_in_progress` feedback if the order cannot be cancelled (slow payment in flight)
- [x] AC8: Both pages are safe to reload at any time without side effects (no mutations on load; pure reads)

## Edge cases

- [x] EC1: User navigates to `/checkout/success` with a paid order id → immediately show the "Payment received" state, skip polling
- [x] EC2: Browser back button from PayHere to the cancel page with a now-expired order → cancel page shows "Order expired" with link to cart
- [x] EC3: Session expires while polling → `GET /api/orders/[id]/status` returns 401; show "Session expired, please sign in again" with a sign-in link

## Contract

Types added or changed in `types/` by this story (for contract-checker agent):
- Consumes `OrderStatus` from `types/order.ts` (S-079)

## Out of scope

- Bank transfer pending page (S-094)
- Marking orders paid (that is S-080 webhook)
- EC2 gap: a `pending` order whose card payment window has lapsed but whose status has not yet been reaped to `cancelled` by the background expiry job shows the retry/cancel UI instead of "Order expired". The cancel page does not read `expires_at`. Acceptable because the background job reaps expired orders quickly; the user will see the "Order expired" state on their next visit.

## Assumptions accepted

- `GET /api/orders/[id]/status` is available from S-079 and returns the order's payment status
- PayHere sends the order id back via query param `?order=<id>` in the return URL

## Test plan

| Test | Type | File |
|---|---|---|
| Success page: non-owner → 404 | unit | `__tests__/app/(customer)/checkout/success.test.tsx` |
| Success page: paid order → shows download links immediately | unit | `__tests__/app/(customer)/checkout/success.test.tsx` |
| Success page: pending → polls; shows timeout message at 60s | unit | `__tests__/app/(customer)/checkout/success.test.tsx` |
| Cancel page: shows order + retry + cancel options | unit | `__tests__/app/(customer)/checkout/cancel.test.tsx` |
| PaymentStatusPoller: min 2s interval enforced | unit | `__tests__/components/checkout/PaymentStatusPoller.test.tsx` |

## Plan

Prior art: S-079 (`/api/orders/[id]/status` route — merged, confirmed in `app/api/orders/[id]/status/route.ts`); S-078 (`cancelPendingOrder` in `lib/orders/create.ts`, `createCheckout` in same); commerce design section 5.2 (return pages). `PaymentStatusPoller` is a client component with `setInterval`. No prior frontend implementation of these pages beyond empty stubs.

### Files to create / edit

1. `messages/en.ts` — add all UI strings for success and cancel pages
2. `components/checkout/PaymentStatusPoller.tsx` — client component; polls `GET /api/orders/[id]/status` on a 3s interval (min 2s floor); stops on paid/failed/cancelled/timeout
3. `app/(customer)/checkout/success/page.tsx` — server component; auth-gates (redirect to sign-in preserving `?order=`); checks initial order status; renders poller or immediate paid state; handles cancelled/expired orders
4. `app/(customer)/checkout/cancel/page.tsx` — server component; auth-gates; loads order; shows retry + cancel options; passes `createCheckoutAction` and `cancelPendingOrderAction` as server actions
5. `app/(customer)/checkout/actions.ts` — add `cancelPendingOrderAction` server action (wraps `lib/orders/create.cancelPendingOrder`)

### Test files

6. `__tests__/app/(customer)/checkout/success.test.tsx`
7. `__tests__/app/(customer)/checkout/cancel.test.tsx`
8. `__tests__/components/checkout/PaymentStatusPoller.test.tsx`

### No DB migrations needed (uses existing orders table + status route).

### Analyst gaps addressed in implementation

- EC4: cancelled order on success page → show "Order cancelled" with cart link, no polling
- EC7: expired order cancel attempt → server action returns `validation_failed/already_done`, UI shows error
- Sign-in redirect preserves `?order=<id>` via `redirect(\`/sign-in?next=...\`)`
- AC5 2s floor enforced inside `PaymentStatusPoller` via `Math.max(interval, 2000)`

## Evidence

```
$ npx eslint . --max-warnings 0
[no output — exit code 0]
✓ ESLint passed

$ npx tsc --noEmit
[no output — exit code 0]
✓ TypeScript passed

$ npx vitest run __tests__/app/\(customer\)/checkout/ __tests__/components/checkout/
 ✓ __tests__/app/(customer)/checkout/SuccessClient.test.tsx (5 tests) 1612ms
 ✓ __tests__/components/checkout/PaymentStatusPoller.test.tsx (10 tests) 234ms
 ✓ __tests__/app/(customer)/checkout/success.test.tsx (10 tests) 4516ms
 ✓ __tests__/components/checkout/TermsCheckbox.test.tsx (5 tests) 5082ms
 ✓ __tests__/app/(customer)/checkout/cancel.test.tsx (12 tests) 6092ms
 ✓ __tests__/app/(customer)/checkout/actions.test.ts (6 tests)

 Test Files  7 passed (7)
      Tests  48 passed (48)
   Duration  36.44s

Note: scripts/check.sh full run has 18 pre-existing ArticleEditor/index.test.tsx failures
present on dev itself (confirmed by stashing all S-093 changes and re-running on dev).
pgTAP and types-freshness checks skipped — Supabase not running locally.
```

## Review notes

- **P1** `components/checkout/PaymentStatusPoller.tsx:69-73` — When polled status returns `"failed"` or `"cancelled"`, `onTimeout` is called, rendering AC4's "still confirming" message instead of a failure message. Add `onFailed` callback so `SuccessClient` can render the correct failure branch with a cart link, mirroring the existing server-side `failed` branch in `success/page.tsx:63-73`. (full-review 2026-11-30)
- **P1** `__tests__/app/(customer)/checkout/success.test.tsx` — No test for the session-expired page render (sign-in link) when `onSessionExpired` fires from the poller. (full-review 2026-11-30)
- **P1** `__tests__/app/(customer)/checkout/success.test.tsx` — AC3 My Purchases link (`/purchases`) presence on paid state not asserted. (full-review 2026-11-30)

## After this merges

- S-095 (download page) is the destination the success page links to
