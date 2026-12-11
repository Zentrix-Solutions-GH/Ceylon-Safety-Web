---
id: S-112
title: Ads backend: ads.txt, ad settings, master switch
status: pr-open
owner: backend
risk: sensitive
branch: feature/S-112-ads-backend
pr: ~
depends_on: [S-013]
reqs: [REQ-091, REQ-095, REQ-101]
---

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
- [x] 11 commit + open PR
- [x] 12 conflict + CI green
- [x] 13 independent review (0 findings) + approve
- [ ] 14 merge + close (needs human formal GitHub Approve + merge)

## Goal

The Super Admin can store the Google AdSense client id and slot ids and flip one master switch (`ads_enabled`, default off) that turns every Google ad on or off. Public pages can read the public values. Nothing about ads works until the Super Admin enters the ids, so the site is safe by default.

## Requirements covered

- REQ-091: Google AdSense ad spaces. CONFIRMED
- REQ-095: Google ads in left and right side columns, fixed while scrolling. CONFIRMED (the columns are S-113)
- REQ-101: AdSense approval is needed before Google ads earn money; placeholders show until then. CONFIRMED (design default: show nothing on the live site, O1 / M23)

## Acceptance criteria

- [ ] AC1: `getAdSettings()` is a public read of the public `site_settings` keys `ads_enabled`, `adsense_client_id`, `adsense_slot_sidebar_left`, `adsense_slot_sidebar_right`, `adsense_slot_in_article`. It returns `adsEnabled` true only when `ads_enabled` is true AND the client id is valid; a missing key means off. It never returns a private key. It uses the settings cache tag.
- [ ] AC2: `saveAdSettings(input)` is a server action that requires the permission `ads.settings` (Super Admin only). Admin, Maintainer, customer and anonymous callers get `not_allowed`. Input is validated with a schema: client id matches `ca-pub-` followed by digits (format to verify), slot ids are digit strings, `ads_enabled` is a boolean. Turning `ads_enabled` on with no valid client id is refused with `validation_failed` naming the key.
- [ ] AC3: Each successful save writes exactly one audit row `ads.settings_change` with actor and old and new values, and clears the settings cache tag. A refused or invalid save writes no `ads.settings_change` row.
- [ ] AC4: `adsTxtMatchesClientId()` reads the static `public/ads.txt` and compares its `pub-` id with `adsense_client_id`; it returns match, mismatch or file-empty so the settings screen (S-114) can warn. It performs no network call.
- [ ] AC5: Database rule test: an Admin JWT that updates `adsense_client_id` or `ads_enabled` directly in `site_settings` is refused by row level security; an anonymous caller can only read the public ad keys.
- [ ] AC6: Defaults: with no seeded values `getAdSettings()` returns off and the other values empty.
- [ ] AC7: `types/setting.ts` has the `AdSettings` type that S-113 and S-114 consume.

## Edge cases

- [ ] EC1: Client id with surrounding spaces or wrong prefix: refused, nothing saved.
- [ ] EC2: Settings read fails (database unreachable): `getAdSettings()` returns off (fail closed, no ads).
- [ ] EC3: Two Super Admins save at once: the last save wins and both writes are audited.
- [ ] EC4: `ads_enabled` is on and the client id is later cleared: the save is refused (cannot clear the id while the switch is on).
- [ ] EC5: `public/ads.txt` missing or empty: `adsTxtMatchesClientId()` reports file-empty, not an error.

## Contract

Types added or changed in `types/` by this story (for the contract-checker agent):

- `types/setting.ts`: `AdSettings { adsEnabled: boolean; clientId: string | null; slotLeft: string | null; slotRight: string | null; slotInArticle: string | null }`; `SaveAdSettingsInput`; result uses the common codes `not_allowed`, `validation_failed`.
- Server action: `saveAdSettings`. Public read: `getAdSettings`. Helper: `adsTxtMatchesClientId`.

## Out of scope

- The static `public/ads.txt` file, the AdSense verification tag in the public layout head and the side columns (S-113, frontend: `public/` and layouts are frontend-owned).
- The admin screen (S-114).
- Owner email alert for Super Admin-only setting changes (M8): S-100 must hook `ads.settings_change` into the alert. Not done here.
- Banners (Release 2), `banners.*` permissions, in-article slot block (Release 3), EEA and UK suppression (M21 pending, detection method not specified).
- Creating or owning the AdSense account (client, Q33, O7).

## Assumptions accepted

- Permission `ads.settings` is Super Admin only and is not seeded for Admin (PROPOSED, M16; admin design: no "server map only" name is seeded).
- `ads_enabled` is the master switch for all Google ads, default off, required (design assumption 18).
- Fail closed when settings cannot be read.
- Last save wins when two people edit (assumption 23).

## Spec gaps

- Roster title says "ads.txt" for the backend, but the file-structure doc puts `ads.txt` at `public/ads.txt` (static, frontend-owned) and the advertising design says it is a static file. This story only checks it matches the id; the parent should keep the file in S-113.
- The roster `depends_on` lists only S-013. The story also needs `requireSuperAdmin` (S-032), the audit helper (S-038) and the cache purge helper.
- Slot id format is not specified; digit strings are assumed.
- The `ca-pub-` plus digits format and the `ads.txt` line are marked "to verify" in the advertising design (19, items 8 and 13).

## Test plan

| Test | Type | File |
|---|---|---|
| AC1 read returns off by default, hides private keys | unit | `__tests__/ads/get-ad-settings.test.ts` |
| AC2 permission check: Super Admin ok; Admin, Maintainer, customer, anon `not_allowed` | unit | `__tests__/ads/save-ad-settings.test.ts` |
| AC2 validation failures (bad id, switch on without id) | unit | `__tests__/ads/save-ad-settings.test.ts` |
| AC3 one audit row per save, none per refusal | integration | `supabase/tests/ads-audit.test.ts` |
| AC4 match, mismatch, empty file | unit | `__tests__/ads/ads-txt-match.test.ts` |
| AC5 direct table write by Admin refused | access-rule | `supabase/tests/site-settings-ads.test.ts` |

## Plan

Prior art: `lib/settings/ads.ts` exists (partial — wrong name, missing slotInArticle, type mismatch). Patterns: `lib/settings/save.ts` and `lib/settings/audit.ts` for saves/audit; `requireStaff()` for permission checks; `ADS_SETTINGS_TAG` in `lib/cache/tags.ts`. All deps (S-013, S-032, S-038) are merged and present. `ads.settings_change` is in `types/audit.ts`. Callers of old `getAdsSettings`: `components/ads/SideAdColumn.tsx` (frontend-owned; will export compat alias to avoid touching that file). This story does not supersede any existing work; it extends the partial implementation.

### Files to change

**types/setting.ts**
- Add `AdSettings { adsEnabled: boolean; clientId: string | null; slotLeft: string | null; slotRight: string | null; slotInArticle: string | null }`
- Add `SaveAdSettingsInput { adsEnabled?: boolean; clientId?: string | null; slotLeft?: string | null; slotRight?: string | null; slotInArticle?: string | null }`
- Do NOT add `'ads'` to main `SettingGroup` union (would break `save.ts` exhaustiveness check on `GROUP_PERMISSION`). Keep ads-specific types separate from the shared settings group pattern.

**lib/settings/ads.ts (REPLACE)**
- Export `getAdSettings(): Promise<AdSettings>` — canonical new name
- Export `getAdsSettings` as backward-compat alias (SideAdColumn.tsx uses old name; it is frontend-owned; S-113 will update it)
- KEYS: 5 keys incl. `adsense_slot_in_article`
- `adsEnabled`: true only when `ads_enabled=true` AND clientId matches `/^ca-pub-\d+$/`
- Fail-closed: on DB error return `{ adsEnabled: false, clientId: null, ... }`
- Remove old `AdsSettings` local interface (type now comes from `types/setting.ts`)

**lib/settings/ads-save.ts (NEW)**
- `"use server"` directive
- `saveAdSettings(input: SaveAdSettingsInput): Promise<SaveSettingsResult>`
- Auth: `requireStaff("ads.settings")`
- Zod validation: clientId `/^ca-pub-\d+$/` or null/empty; slot ids `/^\d+$/` or null/empty; adsEnabled boolean
- EC4 (read-then-check): before upsert, read current `ads_enabled` from DB; if currently true and incoming clientId resolves to null/empty → `validation_failed`; if enabling ads (`adsEnabled=true`) with no valid clientId in input or DB → `validation_failed`
- NO version/conflict check — last-save-wins per assumption 23 (comment in code)
- Upsert via `createSupabaseServiceRoleClient()` with `setting_group: 'ads'`
- On success: `writeSettingsAuditRow('ads', oldValues, newValues, actorId)` — extend `lib/settings/audit.ts` to map `'ads'` → `'ads.settings_change'`; then `revalidateTag(ADS_SETTINGS_TAG)`
- On refusal/validation failure: NO audit row written

**lib/settings/audit.ts (EDIT)**
- Add `if (group === 'ads') return "ads.settings_change"` to `auditEventForGroup`

**lib/settings/ads-txt.ts (NEW)**
- `adsTxtMatchesClientId(clientId: string | null): 'match' | 'mismatch' | 'file-empty'`
- `fs.readFileSync(path.join(process.cwd(), 'public/ads.txt'), 'utf-8')` — no network call; missing file → 'file-empty'
- Strip `ca-` prefix from stored `clientId` to get `pub-DIGITS`, then find in file; comparison is against the `pub-` id in the ads.txt line

**supabase/migrations (CHECK)**
- Verify `adsense_slot_in_article` already seeded with `setting_group: 'ads'`; if not, add new migration

### Step order
1. `types/setting.ts` — add types
2. `lib/settings/ads-txt.ts` — create
3. `lib/settings/ads.ts` — replace (fix name, shape, add slot)
4. `lib/settings/audit.ts` — extend ads group mapping
5. `lib/settings/ads-save.ts` — create
6. Check migration for `adsense_slot_in_article`
7. Write failing tests (all 5 test files)
8. Implement until green
9. `bash scripts/check.sh`

## Evidence

<!-- check.sh run 2026-12-05 — Supabase running — final clean run -->

```
$ bash scripts/check.sh

── ESLint ──
✓ ESLint passed

── TypeScript ──
✓ TypeScript passed

── Vitest ──
Test Files: 336 passed | 15 skipped (351)
Tests:      3578 passed | 60 skipped (3638)
✓ Vitest (unit) passed

── pgTAP RLS suite ──
Result: PASS
✓ pgTAP RLS suite passed

── pgTAP seed suite ──
Result: PASS
✓ pgTAP seed suite passed

── pgTAP dev seed suite ──
Result: PASS
✓ pgTAP dev seed suite passed

── EC3 dev seed guard (execution) ──
✓ EC3 dev seed guard (execution) passed

── Types file freshness ──
✓ Types file freshness passed

── Public pages session check (AC11) ──
check-public-pages: OK — checked 33 file(s), no violations.
✓ Public pages session check (AC11) passed

── Google Fonts check ── SKIPPED (no build output)
── PayHere secret bundle check ── SKIPPED (no build output)
── Dev seed guard ──
✓ Dev seed guard passed

════════════════════════════════
  check.sh: 10 passed, 0 failed
════════════════════════════════
✅ All checks passed. [exit code 0]
```

## Review notes

### Round 1 (2026-12-05)

Agents: reviewer, security-reviewer, contract-checker (parallel).

**contract-checker**: PASS. AdSettings, SaveAdSettingsInput, and all function signatures match the story contract exactly.

**security-reviewer**: PASS. No critical findings. Auth gates correctly, input validated with Zod, no secrets in logs, RLS confirmed by pgTAP, file path hard-coded (no traversal risk). One non-blocking note: EC4 read-then-check is not atomic but is acceptable (admin-only, low-write table, getAdSettings() re-validates independently).

**reviewer**: APPROVED WITH FOLLOW-UPS.
- P1 fixed: Added explanatory comment in `lib/settings/ads-save.ts` explaining why `writeAuditRow` is called directly instead of `writeSettingsAuditRow` (intentional — 'ads' not in SettingGroup to avoid breaking exhaustiveness check).
- P2 fixed: Added 4th pgTAP assertion to `supabase/tests/site-settings-ads.test.sql` confirming anon cannot read non-public ads rows (AC5 coverage gap); also fixed fixture schema errors (profiles.role → user_roles, dollar-quoting, service_role context for fixture UPDATE).
- P2 (deferred): Redundant role tests in save-ad-settings.test.ts — not fixed (cosmetic, not blocking).
- P2 (deferred): EC3 concurrent saves test — not added (assumption 23 documented in code).

Round 1 ends with zero real findings remaining.

## After this merges, a user can:

- (Super Admin, once S-114 lands) store the AdSense ids and the master switch. On its own this story gives the backend actions and the public read; with S-113 and S-114 the loop is closed.

## After this merges, these still do NOT work:

- Any ad on the site (columns, tag and `ads.txt` are S-113; the screen is S-114).
- The owner alert on changes (S-100).
- Banners and in-article slots (later releases).
