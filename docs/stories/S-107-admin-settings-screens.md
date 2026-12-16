---
id: S-107
title: Admin settings screens
status: pr-open
owner: frontend
risk: sensitive
branch: feature/S-107-admin-settings-screens
pr: 128
depends_on: [S-045, S-099]
reqs: [REQ-045b, REQ-130c, REQ-150b, REQ-193]
---

## Goal

The `/admin/settings` screen: one card per **backend settings group**, one Save per card, showing only what the person may edit. Estimate: 1 day.

M8 is **RESOLVED**: the backend (S-099, `lib/settings/save.ts` `GROUP_PERMISSION`) already fixes the tiers — `site` = Admin+ (`settings.site`); `contact`, `business`, `analytics` = Super Admin only (`settings.contact` / `.business` / `.analytics`). The UI follows exactly these four groups. Bank account details live inside the `business` group, so there is **one Business card** (not a separate Bank card) containing business fields, bank account details, and owner alert email; the bank MFA step-up is enforced by the backend on the business-group save.

## Requirements covered

- REQ-150b: Admin can manage general website content and settings (CONFIRMED; open: which settings)
- REQ-045b: bulk buyers are told to call the client (CONFIRMED; phone open, Q71)
- REQ-193: analytics GA4 (ASSUMED)
- REQ-130c: Super Admin-only areas stay hidden from Admins (CONFIRMED)

## Acceptance criteria

- [x] AC1: An Admin sees one editable card — Site (footer extras, counters, bulk-buyer note/phone), the only group they hold `settings.site` for — plus a read-only "Shop rules" line. Groups the person may not edit are not rendered.
- [x] AC2: A Super Admin also sees three more cards, one per backend group: Contact (email, phone, WhatsApp, address, social links), Business (legal/tax details, address, bank account details, owner alert email + second alert email) and Analytics (GA4 measurement id). The ads card is added in S-114.
- [x] AC3: Each card has one Save that calls `saveSettingsGroup` (S-099) with the card's `updated_at`. A bad field refuses the whole card and shows the plain message on that field; `version_conflict` shows "Someone else changed this while you were editing. Reload to see their changes. Your text is kept."
- [x] AC4: Saving the Bank details card shows a field for the authenticator code; without it the server returns `mfa_required` and the screen shows "Enter the code from your authenticator app."
- [x] AC5: Each card shows "Last changed by [name] on [date]"; a Super Admin's name shows as "Support".
- [x] AC6: Shop rules and account rules have no edit screen in Release 1 (read-only line only).
- [x] AC7: Only people with `settings.site` (or higher) see the menu item; others get the normal "not found" page. No-store, `noindex`.

## Edge cases

- [x] EC1: An Admin opens the URL of a Super Admin card — nothing rendered and the server refuses a direct save.
- [x] EC2: Bank details emptied while a bank order is pending — the server refusal is shown with a plain sentence.
- [x] EC3: A save fails with `rate_limited` or `unknown` — the typed text is kept.
- [x] EC4: `bulk_contact_phone` empty — allowed (Q71 open).

## Contract

Types added or changed in `types/` by this story:
- (none) — consumes `types/setting.ts` from S-099.

## Out of scope

- Ads card and master switch (S-114), staff notices, shop and account rule editing (Release 2), the System health view, secrets (never in settings).

## Assumptions accepted

- M8 (**CONFIRMED by backend** — `lib/settings/save.ts`): `contact`, `business` (incl. bank details + owner email), `analytics` are Super Admin only; `site` is Admin+. UI uses one card per backend group (4 groups), so bank details sit inside the single Business card.
- PROPOSED S1 (accepted): bank details need the authenticator code again — enforced by the backend's `enforceStepUpForBank` on the business-group save.
- ASSUMPTION (accepted): "Support" shown instead of a Super Admin's name.
- Q71 (accepted): `bulk_contact_phone` may be empty.
- REQ-193 (ASSUMED, accepted): Analytics card edits the GA4 measurement id.

## Test plan

| Test | Type | File |
|---|---|---|
| AC1/AC2 cards per role | component | `__tests__/admin/settings.test.tsx` |
| AC3 validation and version conflict display | component | `__tests__/admin/settings.test.tsx` |
| AC4 bank save asks for code | component | `__tests__/admin/settings-bank.test.tsx` |
| AC7/EC1 not found for no permission, hidden cards | e2e | `e2e/admin-settings.spec.ts` |

## Plan

Prior art: admin panel design sections 4.3 (rows 37–41), 9 (S1, S13), 11, 12, 17, 20.1 and file-structure `admin/settings/page.tsx`. Implements the "Settings: Admin cards, contact, bank, business, analytics" frontend part; supersedes the stub `app/admin/settings/page.tsx`. Gap analysis found that S-099 did not ship a settings read action; `lib/admin/actions/settings.ts` is new backend work included in this story.

### Step order

1. Backend: `lib/admin/actions/settings.ts` — `loadSettingsGroups()` server action
2. Frontend: `messages/en.ts` additions (all settings keys)
3. Frontend: `app/admin/settings/actions.ts` — re-export saveSettingsGroup as "use server"
4. Frontend: `components/admin/settings/SettingsCard.tsx` — generic card container
5. Frontend: per-group card components (Site, Contact, Business, Analytics)
6. Frontend: `app/admin/settings/page.tsx` — rewrite stub, server component
7. Tests: `app/__tests__/admin/settings.test.tsx`, `app/__tests__/admin/settings-bank.test.tsx`

### Files

**Backend (lib/):**
- `lib/admin/actions/settings.ts` — NEW

**Frontend (app/, components/, messages/):**
- `app/admin/settings/page.tsx` — REWRITE (currently stub)
- `app/admin/settings/actions.ts` — NEW (re-exports saveSettingsGroup with "use server")
- `components/admin/settings/SettingsCard.tsx` — NEW
- `components/admin/settings/SiteSettingsCard.tsx` — NEW
- `components/admin/settings/ContactSettingsCard.tsx` — NEW
- `components/admin/settings/BusinessSettingsCard.tsx` — NEW (bank MFA code field)
- `components/admin/settings/AnalyticsSettingsCard.tsx` — NEW
- `messages/en.ts` — ADD ~30 keys under admin.settings.*

**Tests:**
- `app/__tests__/admin/settings.test.tsx` — AC1, AC2, AC3, AC5, AC6, AC7, EC1, EC3, EC4
- `app/__tests__/admin/settings-bank.test.tsx` — AC4, EC2

### Key design decisions (post-architect review)

**`loadSettingsGroups()` contract (typed per group, not Record):**
```typescript
// lib/admin/actions/settings.ts
import "server-only";  // NOT "use server" — called only from server components

export interface SettingGroupMeta {
  updatedAt: string | null;
  lastChangedBy: string | null; // "Support" if updater is super_admin, else display_name
}

export type SettingGroupData =
  | (SettingGroupMeta & { group: "site"; values: SiteGroupValues })
  | (SettingGroupMeta & { group: "contact"; values: ContactGroupValues })
  | (SettingGroupMeta & { group: "business"; values: BusinessGroupValues })
  | (SettingGroupMeta & { group: "analytics"; values: AnalyticsGroupValues });

export type LoadSettingsResult =
  | { ok: true; groups: SettingGroupData[] }
  | { ok: false; code: "not_allowed" | "unknown" };

export async function loadSettingsGroups(): Promise<LoadSettingsResult>
```
- For each of the 4 groups, calls `requireStaff(GROUP_PERMISSION[group])`; collects only passing groups — avoids one-shot check and role assumption
- Uses service-role client for site_settings query (consistent with save.ts)
- Joins profiles + user_roles to get updater display_name and role; masks as "Support" if super_admin
- Applies per-actor rate limit (10 reads per 60 s, open mode — consistent with read actions elsewhere)
- Returns one entry per permitted group even when no rows exist (empty values, null updatedAt)

**`app/admin/settings/actions.ts`** — `"use server"` wrapper for saveSettingsGroup only (for client card use). loadSettingsGroups lives in lib/admin/actions/settings.ts with server-only.

**Page (server component):**
- `export const dynamic = "force-dynamic"` for explicit no-store cache header
- Calls `loadSettingsGroups()` on render; on `not_allowed` → `notFound()`
- Renders groups in order: site, contact, business, analytics
- Renders static read-only "Shop rules" and "Account rules" lines for all permitted users (AC6)
- Metadata: `noindex`

**SettingsCard (client component):**
- Accepts typed `group`, `initialValues`, `updatedAt`, `lastChangedBy`
- Local `useState` for field values, error state, saving state
- Save calls the server action with current values + updatedAt
- `version_conflict` → shows the prescribed message string from messages/en.ts; user text kept
- `validation_failed` with `field` → shows error beside that field
- Any other error → keep user text, show generic retry message

**Business card MFA step-up (AC4) — progressive disclosure:**
- TOTP code field is hidden initially
- After `mfa_required` is returned, the TOTP field appears inline with the message "Enter the code from your authenticator app."
- User enters the code and clicks Save again — this time with the code included
- This prevents showing TOTP prompts on non-bank saves

**Permission filtering (AC7/EC1):**
- Page renders only cards returned by `loadSettingsGroups()`
- Admin sees only Site card; Super Admin sees all 4
- An Admin who opens the URL gets a valid page (Site card only); direct save of another group is refused by the backend (`not_allowed`)

**Shop/Account rules read-only lines (AC6):**
- Static text strings from messages/en.ts; no DB value; rendered after the last card

**e2e test file — out of scope for this story run:**
- `e2e/admin-settings.spec.ts` is listed in the test plan table but check.sh does not run Playwright
- AC7/EC1 permission enforcement is covered by component-level mocking in `settings.test.tsx`
- e2e is deferred to a future story

## Evidence

```
$ bash scripts/check.sh   (worktree .claude/worktrees/S-107, 2026-12-03)

── ESLint ──
✓ ESLint passed

── TypeScript ──
✓ TypeScript passed   (pre-existing @react-pdf/renderer missing fixed by npm install)

── Vitest (unit) ──
Story tests: 4 files, 25 tests — all passed (after independent-review fixes)
  ✓ app/__tests__/admin/settings.test.tsx       (9 tests)
  ✓ app/__tests__/admin/settings-bank.test.tsx  (4 tests)
  ✓ app/__tests__/admin/settings-cards.test.tsx (5 tests)
  ✓ lib/admin/actions/__tests__/settings.test.ts (7 tests)
Pre-existing failures (unchanged from dev baseline, not caused by S-107):
  4 test files, 18 tests — identical to dev branch

── Supabase not running — pgTAP skipped ──
```

## Review notes

### Independent review round — 2026-12-03 (full mode: reviewer + security-reviewer + contract-checker)

- **security-reviewer: PASS.** Per-group `requireStaff` enforced server-side,
  bank MFA step-up enforced on the server (not UI-only), service-role client is
  server-only, super-admin name masked as "Support". One P2 deferred (see below).
- **contract-checker: SAFE.** Frontend consumes `types/setting.ts` correctly; no
  breaking change to the shared contract. One P2 deferred (see below).
- **reviewer: REQUEST_CHANGES → all real findings fixed:**
  - P1 AC6 — page rendered only `account_rules`, never `shop_rules`. **Fixed**:
    `app/admin/settings/page.tsx` now renders both read-only lines.
  - P2 — a rate-limit/unknown load failure threw into the error boundary instead
    of showing a message. **Fixed**: page now renders the friendly
    `admin.settings.error.unknown` message; added a regression test.
  - P2 — AC6 test was a false positive (the SiteSettingsCard stub hard-coded
    "Shop rules", so it tested the stub). **Fixed**: removed the stub text; the
    test now verifies the real page render.
  - P1 (bank error shown twice) — **false positive**: the top-level error is
    suppressed by `error && !fieldError`, so `bank_order_pending` shows only the
    field-level alert. No change needed.

**Deferred (non-blocking P2, tracked for follow-up):**
- `lib/admin/actions/settings.ts` `loadSettingsGroups` casts `values` as
  `SettingGroupData` without runtime validation of DB key names.
- `lib/settings/save.ts:143` logs `actorId` with the group name — this is S-099
  code (not changed by S-107); flag to the backend owner for that story.

Post-fix: 25 story tests pass (settings.test.tsx 9, settings-bank 4,
settings-cards 5, lib settings 7); eslint + tsc clean.

## After this merges, a user can:

- Admin staff edit footer extras, counters and the bulk-buyer note; the Super Admin edits contact, bank, business and analytics settings.

## After this merges, these still do NOT work:

- Ads settings (S-114), shop and account rule editing (Release 2), owner alert emails until S-100.
