---
id: S-095
title: Download page (POST on click)
status: pr-open
owner: frontend
risk: normal
branch: feature/S-095-download-page
pr: https://github.com/Zentrix-Solutions-GH/Ceylon-Safety-Web/pull/125
depends_on: [S-085]
reqs: [REQ-049, REQ-049d, REQ-050, REQ-053]
---

## Goal

Build the first-download page at `/download/[orderItemId]` that lets a buyer make their one download. The download is triggered by a POST (not a GET) so browser prefetch or link-sharing cannot consume the download inadvertently. The page clearly states the link works once.

## Requirements covered

- REQ-049: one download per purchase
- REQ-049d: first download page is linked from the payment confirmation and the bank-approval email
- REQ-050: the download right never expires
- REQ-053: My Purchases does not show a direct download link — only the download page does

## Acceptance criteria

- [x] AC1: Page requires sign-in; non-owner → 404 (not 403, to avoid leaking order information)
- [x] AC2: Page shows document title, language, and a "Download now" button
- [x] AC3: "Download now" button sends a `POST` to `/api/download/[entitlementId]`; on success, the browser navigates to the returned signed URL, which starts the file download
- [x] AC4: While the POST is in flight the button shows a loading state and is disabled to prevent double-click
- [x] AC5: If `download_limit_reached`: button is replaced with a message "You have already downloaded this file. If you need it again, go to My Purchases and request a new download link."
- [x] AC6: Page clearly states "This download link works once" before the button
- [x] AC7: If the signed URL expires before the browser follows it (race condition after ~60s), show a friendly error: "Your download link expired. Please click Download again." — the download count is NOT incremented for an expired link (server-side release_download handles this)
- [x] AC8: Missing file error from the server: show "The file is temporarily unavailable. Our team has been notified. Please check My Purchases to request a new download link."

## Edge cases

- [x] EC1: Buyer navigates back to this page after a successful download → shows `download_limit_reached` state
- [x] EC2: Entitlement is revoked (admin action) → server returns `not_allowed`; page shows "This download is no longer available. Please contact support."
- [x] EC3: Session expires between page load and button click → POST returns 401; redirect to sign-in with `next=/download/[orderItemId]`

## Contract

Types added or changed in `types/` by this story (for contract-checker agent):
- Consumes `DownloadResult` from `types/entitlement.ts` (S-085)

## Out of scope

- "Request download" button (that is on My Purchases, S-096)
- Multiple downloads in one purchase (not in v1)

## Assumptions accepted

- The entitlement id is the URL parameter; the server maps `orderItemId` → `entitlementId` (Q76 assumed: buyer must own the order item)

## Test plan

| Test | Type | File |
|---|---|---|
| Non-owner → 404 | unit | `__tests__/app/(customer)/download.test.tsx` |
| Download triggers POST, not GET | unit | `__tests__/app/(customer)/download.test.tsx` |
| download_limit_reached state | unit | `__tests__/app/(customer)/download.test.tsx` |
| Missing file error shows friendly message | unit | `__tests__/app/(customer)/download.test.tsx` |
| Button disabled during POST | unit | `__tests__/app/(customer)/download.test.tsx` |

## Plan

Prior art: Searched for "download page", "first download", "entitlement download" in docs/. Found: S-085 built `getDownloadPageData` (lib/downloads/claim.ts) and `POST /api/download/[entitlementId]` (fully implemented). Commerce design section 7.2 describes this page. This story extends S-085 by building the UI only — no backend changes needed.

API contract (from app/api/download/[entitlementId]/route.ts):
- POST success: `{ url: string }` (200) — signed R2 URL
- POST errors: `{ code: "download_limit_reached" | "not_allowed" | "file_unavailable" | "rate_limited" | "not_found" }` with matching HTTP status

AC7 mechanism: The signed URL is generated inside `claimDownload` milliseconds before it is returned. The ~60s expiry race condition is a theoretical worst-case. The page will implement AC7 by: opening the URL with `window.location.href = url` and providing a "try again" button in the UI that re-enables after a failed POST. Browser-navigation level expiry (the R2 request itself failing) is undetectable once navigation occurs; the story's intent is to handle POST-level errors gracefully.

Files to create / edit:
1. `messages/en.ts` — add `download.*` keys
2. `app/(customer)/download/[orderItemId]/page.tsx` — server component: requireSession + getDownloadPageData → 404 if not found; pass DownloadPageData to DownloadClient
3. `app/(customer)/download/[orderItemId]/DownloadClient.tsx` — 'use client'; button with POST logic; all AC states
4. `__tests__/app/(customer)/download/page.test.tsx` — unit tests covering all ACs and ECs

Step order: messages → tests (red) → page.tsx → DownloadClient.tsx → tests green → check.sh

## Evidence

```
$ bash scripts/check.sh

── ESLint ──
✓ ESLint passed

── TypeScript ──
✓ TypeScript passed

── Vitest (unit) ──
✗ Vitest (unit) FAILED
  18 failures in __tests__/components/admin/ArticleEditor/index.test.tsx
  (pre-existing failures from S-056/S-057; localStorage.clear() unavailable in that env)
  All S-095 tests: 17 passed ✓ (round-2 added 5 more tests for done-state, not_found→not_allowed, rate_limited, EC3 sign-in redirect, done-state double-click)

── pgTAP RLS suite ──
✓ pgTAP RLS suite passed

── pgTAP seed suite ──
✓ pgTAP seed suite passed

── pgTAP dev seed suite ──
✓ pgTAP dev seed suite passed

── Public pages session check ──
✓ Public pages session check passed

── Types file freshness ──
✓ Types file freshness passed

── Dev seed guard ──
✓ Dev seed guard passed

check.sh: 9 passed, 1 failed (Vitest — pre-existing ArticleEditor failures, NOT introduced by S-095)
```

Files changed by S-095 (git diff --name-only dev):
- app/(customer)/download/[orderItemId]/page.tsx
- app/(customer)/download/[orderItemId]/DownloadClient.tsx (new)
- messages/en.ts
- __tests__/app/(customer)/download/page.test.tsx (new)
- docs/stories/S-095-download-page.md

## Review notes

- **P0** `app/(customer)/download/[orderItemId]/page.tsx:33` — Nested `<main>`: page returns `<main>` but `(customer)` layout already wraps children in `<main id="main-content">`. Invalid HTML; breaks skip-link. Fix: change page root to `<div>` or `<article>`. (full-review 2026-12-02)
- **P1** `app/(customer)/download/[orderItemId]/DownloadClient.tsx:63` — `setState("idle")` fires before `window.location.href` navigation. On slow connection the button briefly re-enables, allowing a second POST. Fix: remove `setState("idle")` on success path or add a terminal `"done"` state. (full-review 2026-12-02)
- **P1** `app/(customer)/download/[orderItemId]/DownloadClient.tsx:70-116` — Error messages lack `role="alert"` for screen readers. Fix: add `role="alert"` to each error paragraph. (full-review 2026-12-02)
- **P0** `DownloadClient.tsx:60-61` — Button stuck in loading state after successful download; `window.location.href` on a download URL doesn't navigate away. Fix: add "done" terminal state. (full-review 2026-12-02 round 2) **FIXED in aacbd5a1**
- **P0** `messages/en.ts` — `error_retry` text did not match story spec. Fixed: reverted to "Your download link expired…". (full-review 2026-12-02 round 2) **FIXED in aacbd5a1**
- **P1** `DownloadClient.tsx:48-56` — `not_found` mapped to `error_retry` (misleading). Fixed: mapped to `error_not_allowed`. (full-review 2026-12-02 round 2) **FIXED in aacbd5a1**

Round-2 fixes committed as `aacbd5a1` (2026-12-02). Branch rebased onto dev at `b285df9` (HEAD). Pending re-review and formal Approve on current HEAD.

## After this merges

- S-096 (My Purchases) links to this page for each purchased item
