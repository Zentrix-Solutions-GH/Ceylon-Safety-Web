---
id: S-113
title: Ad columns + AdSense tag with consent gate
status: in-progress
owner: frontend
risk: sensitive
branch: feature/S-113-ad-columns
pr: ~
depends_on: [S-029, S-066, S-112]
reqs: [REQ-091, REQ-095, REQ-095c, REQ-101]
---

## Owner decisions (unblocked 2026-12-13)

The owner (dev7@sunketa.com, acting as product owner) accepted the defaults in writing via `/taskrun`:

- **REQ-095c (Q55)** — ACCEPTED default. Only Home `/`, Articles list `/articles`, and the standalone article page `/articles/[slug]` show side ad columns. Documents, Courses, Contact Coach and all other routes show none (allow-list, not deny-list).
- **M23 (O1)** — ACCEPTED default. Show **nothing** before AdSense approval. No "Advertise with us" box.
- **M21 / Q48 (EEA/UK + cookie wording)** — ACCEPTED: EEA/UK suppression stays out of scope; the existing consent accept/reject gate (S-028/S-029) governs ad loading. Region detection remains unspecified and is not built here.
- **Q33 (AdSense publisher id)** — **No id yet.** The client has no AdSense account. Build everything parameterized by config (`adsense_client_id`, S-112). `public/ads.txt` ships with a documented placeholder id; the real `pub-XXXX` line must be filled before go-live.

### AC adjustment (recorded, not silent)

- **AC1** is implemented with a placeholder publisher id in `public/ads.txt`; the file is served (200) and excluded from the sitemap, but the AC is **not fully "passed"** until the real `pub-XXXX` id is supplied. This gap is surfaced in the PR body.

## Goal

After the Super Admin enters the AdSense ids and the visitor accepts cookies, Home, the Articles list and the standalone article page show a left and a right Google ad column on wide screens. Until then nothing ad-related loads and no empty box is visible. The verification tag and `ads.txt` are always served so Google can approve the site.

## Requirements covered

- REQ-091: Google AdSense ad spaces. CONFIRMED
- REQ-095: Google ads in left and right side columns, fixed while scrolling; small-screen behaviour decided in responsive design. CONFIRMED
- REQ-095c: Which pages show the side ad columns. OPEN. Only the stated part is built: Home and Articles show them; cart, checkout and My Purchases do not.
- REQ-101: AdSense approval is needed before Google ads earn money; placeholders show until then. CONFIRMED

## Acceptance criteria

- [ ] AC1: `public/ads.txt` is a static file containing the Google line `google.com, pub-<id>, DIRECT, f08c47fec0942fa0` (exact line from the client's AdSense account, to verify). `/ads.txt` returns status 200 with no consent and with `ads_enabled` off. It is not in the sitemap.
- [ ] AC2: The public layout `<head>` contains the AdSense verification tag whenever `adsense_client_id` is set, whatever `ads_enabled` and the visitor's consent say (the exact tag form is to verify). Private layouts (`(auth)`, `(customer)`, admin) never contain it.
- [ ] AC3: A side-ad component renders a left and a right column only on the allow-listed paths: Home `/`, Articles list `/articles`, and the standalone article page `/articles/[slug]`. Every other route renders nothing (Documents, Courses, Contact Coach, Jobs, legal pages, cart, checkout, My Purchases, sign-in, account, admin, article preview).
- [ ] AC4: The columns render only at a viewport of 1280 px or wider, are sticky while scrolling and stop at the footer, and sit outside the text column so the main text never moves. Below 1280 px nothing is rendered and no ad request is made.
- [ ] AC5: The columns render only when `adsEnabled` is true (S-112), the slot id exists, and the visitor's consent is `accepted` (`getConsent` from S-028). Space is reserved only then; before a choice, after Reject, or when keys are missing, no space is reserved and no empty box is visible.
- [ ] AC6: A consent gate adds the AdSense script only after Accept, only on allow-listed paths and after the page is usable. Before a choice and after Reject there is no AdSense script tag in the page and no request to a Google ad domain.
- [ ] AC7: In development builds an empty ad area shows a box labelled "Ad space" so layout can be checked; in production builds it never shows.
- [ ] AC8: The article popup and phones get no side ads. Layout shift stays below 0.1 on Home and an article page with ads on and off.

## Edge cases

- [ ] EC1: Screen crosses 1280 px while the page is open: columns appear or disappear without moving the main text.
- [ ] EC2: Ad blocker removes the slot: the reserved space may stay empty; no message asks the visitor to turn the blocker off.
- [ ] EC3: AdSense ids missing or wrong: script not loaded, no error shown to visitors.
- [ ] EC4: Visitor changes the cookie choice in "Cookie settings": the next page follows it.
- [ ] EC5: Settings read fails: no ads (fail closed).
- [ ] EC6: JavaScript off: no ads, page works.

## Contract

- Consumes: `getAdSettings` (S-112), `getConsent` (S-028, S-029). Types: `types/setting.ts`.
- Defines no types.

## Out of scope

- In-article ad slots (Release 3), custom banners and the Home top banner (Release 2), the AdSense account (client), the banner click counter.
- EEA and UK suppression (M21 pending; how to detect the visitor's region is not specified).
- Analytics loading (consent store S-028).
- Side ads on Documents, Courses and Contact Coach (Q55 default: none).
- The label "Advertisement" on side columns (not specified for side columns, only for in-article slots).

## Assumptions accepted

- Allow-list (advertising 3): Home, Articles list, standalone article page get side columns; every other page gets none until Q55 is answered. Allow-list, not deny-list: a new page has no ads until it is added.
- Columns need 1280 px or wider (ASSUMPTION).
- Nothing is shown before approval on the live site (O1 / M23 default).
- Verification tag and `ads.txt` are always served (ASSUMPTION, to verify with Google).
- These assumptions were ACCEPTED by the owner on 2026-12-13 (see Owner decisions above).

## Spec gaps

- The roster `depends_on` lists S-029, S-066 and S-112 but the standalone article page is S-060 and the Articles list is S-059; the columns can only be seen there after those merge.
- Ownership: `public/ads.txt` and the public layout are frontend-owned, but the roster puts "ads.txt" in the backend story S-112. This story takes the file.
- How the gate detects EEA and UK visitors is not specified (M21).
- Whether the exact verification form is a meta tag or the AdSense script snippet is "to verify" (advertising 19, item 1).

## Test plan

| Test | Type | File |
|---|---|---|
| AC1 static file content and no-consent access | unit | `__tests__/ads/ads-txt.test.ts` |
| AC2 tag present with and without consent, absent on private layouts | component | `__tests__/ads/verification-tag.test.tsx` |
| AC3 allow-list: every listed route and a table of forbidden routes | unit | `__tests__/ads/allow-list.test.ts` |
| AC4 viewport 1279 vs 1280 | component | `__tests__/ads/side-columns.test.tsx` |
| AC5, AC6 consent states: none, accepted, rejected; no script tag before accept | component | `__tests__/ads/consent-gate.test.tsx` |
| AC7 dev box only in development | component | `__tests__/ads/dev-box.test.tsx` |
| Zero Google requests before Accept (browser check) | e2e | `e2e/consent.spec.ts` (written in S-120) |

## Plan

Prior art: `grep -ril "ads.txt adsense adsEnabled isAdAllowed SideAdColumn" docs/` → advertising design (sections 3, 5, 5.1, 5.2, 8, 9, 16), file-structure (`public/ads.txt`, public layout), frontend architecture 13.3. Prior stories S-028 (consent store), S-029 (consent gate UI), S-112 (ads backend settings) all merged. S-113 implements the Release 1 frontend layer on top of that merged backend. No gap vs prior art.

**Re-baseline (scope clarified during run):** `components/ads/SideAdColumn.tsx`, `components/ads/AdUnit.tsx`, and home page layout wrapper were already implemented in earlier work (pre-merge partial implementation). S-113 adds the missing pieces: `public/ads.txt` content, verification meta tag, ScriptGate consent loader, articles/article-slug page wrappers, and all test files. Noted in PR body.

### Step order and file ownership (frontend only)

**Step A — static file (AC1):**
1. `public/ads.txt` — replace comment with the placeholder line AND a comment: `# PLACEHOLDER — replace pub-0000000000000000 with the real pub-id from the Google AdSense account before go-live` then `google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0`. Structural placeholder; one-token change when real id arrives.

**Step B — layout generateMetadata for verification meta tag (AC2):**
2. `app/(public)/layout.tsx` — keep layout component synchronous. Add `export async function generateMetadata(): Promise<Metadata>` that calls `getAdsSettings()` and returns `{ other: { 'google-adsense-account': clientId } }` when clientId is set, else `{}`. Private layouts ((auth), (customer), admin) have their own layout files and do NOT inherit this — no change needed there.

**Step C — AdsScriptGate server wrapper + ScriptGate client (AC6):**
3. `components/layout/AdsScriptGate.tsx` — NEW async server component (follows WhatsAppButtonServer pattern). Calls `getAdsSettings()` and passes `clientId` to `ScriptGate`. Wraps in try/catch, returns null on failure (EC5 fail-closed).
4. `components/layout/ScriptGate.tsx` — update from stub. Accept `clientId: string | null` prop. Client component: use `usePathname()` from `next/navigation` and state. On mount and pathname change, call `isAdAllowed(pathname)` (which bundles consent + allow-list). If allowed and not yet loaded: set `shouldLoad = true` (one-way gate: once true stays true for the session). Render `<Script strategy="afterInteractive" src="...?client=${clientId}" crossOrigin="anonymous">` from `next/script` when `shouldLoad && clientId`. Never DOM-append manually — use Next.js Script component (idempotent by design, works with strict mode).
5. `app/(public)/layout.tsx` — replace `<ScriptGate />` with `<AdsScriptGate />`.

**Step D — article page flex wrappers (AC3, AC4):**
6. `app/(public)/articles/page.tsx` — wrap the outer `<div>` return in flex container following the exact home page pattern: outer `relative mx-auto flex max-w-7xl items-start gap-8 px-4`, left/right `<aside className="hidden shrink-0 xl:block" aria-label={t("ads.sideColumn.left")} style={{ width: "160px" }}>`. Use Suspense around SideAdColumn since it's an async server component.
7. `app/(public)/articles/[slug]/page.tsx` — same flex wrapper.

**Step E — messages/en.ts (accessibility):**
8. Add `ads.sideColumn.left` and `ads.sideColumn.right` aria-label keys.

**Step F — tests (TDD — red first):**
9. `app/__tests__/ads/ads-txt.test.ts` — AC1: use `fs.readFileSync` to assert file contains the google.com line pattern. Note: HTTP 200 is verified by Next.js static serving; e2e verification deferred to S-120.
10. `app/__tests__/ads/verification-tag.test.tsx` — AC2: test generateMetadata with clientId set → returns google-adsense-account meta; with no clientId → empty. Also mock-render each private layout and confirm meta is absent (layout isolation check).
11. `app/__tests__/ads/allow-list.test.ts` — AC3: test `isAdAllowed` with every allow-listed path (/, /articles, /articles/fire-safety, /articles/fire-safety?ref=x) and every forbidden route (all types from story). Mocks getConsent to 'accepted'.
12. `app/__tests__/ads/side-columns.test.tsx` — AC4: mock getAdsSettings with adsEnabled=true; render SideAdColumn; check sticky wrapper class. Aside wrapper on articles/home has `hidden xl:block` class — test via snapshot or class assertion.
13. `app/__tests__/ads/consent-gate.test.tsx` — AC5/AC6: ScriptGate renders no Script when consent undecided; renders no Script when consent rejected; renders no Script when path not allowed; renders Script when isAdAllowed returns true; is a one-way gate (second pathname update on disallowed path doesn't remove script). EC5: AdsScriptGate returns null when getAdsSettings throws.
14. `app/__tests__/ads/dev-box.test.tsx` — AC7: in test env (NODE_ENV=test, same as production path), dev box not shown; with NODE_ENV mocked to 'development', dev box shown.

**CI check:** No new CI workflow needed — existing ci.yml Vitest job covers all new tests.

**Performance:** getAdsSettings() reads from site_settings with a single indexed row read, no N+1. ScriptGate script load is deferred post-consent, no cold-start impact.

**Security:** No RLS changes (this story reads public settings only). ScriptGate only loads third-party script after explicit Accept — no consent bypass possible. clientId validated as `ca-pub-\d+` by getAdsSettings before it reaches ScriptGate.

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
- [ ] 10 review rounds (0 findings)
- [ ] 11 commit + open PR
- [ ] 12 conflict + CI green
- [ ] 13 independent review (0 findings) + approve
- [ ] 14 merge + close

## Evidence

```
$ bash scripts/check.sh
── ESLint ──
✓ ESLint passed
── TypeScript ──
✓ TypeScript passed
── Vitest (unit) ──
Test Files  347 passed | 15 skipped (362)
Tests       3645 passed | 60 skipped (3705)
── pgTAP RLS suite ──
⚠ Supabase not running — skipping pgTAP tests
── Types file freshness ──
⚠ Supabase not running — skipping types check
── Public pages session check (AC11) ──
check-public-pages: OK — checked 33 file(s), no violations.
✓ Public pages session check (AC11) passed
════════════════════════════════
  check.sh: 5 passed, 0 failed
════════════════════════════════
✅ All checks passed.
```
pgTAP skipped (Supabase not running) — no backend DB changes in this story, so no pgTAP needed.

## Review notes

<!-- Filled in by reviewer/security-reviewer agents and /full-review -->

## After this merges, a user can:

- (Google crawler) read `/ads.txt` and the verification tag.
- (Visitor, after the Super Admin has entered the ids and the visitor accepted cookies) see left and right ad columns on Home, Articles and article pages on a wide screen.

## After this merges, these still do NOT work:

- Earning from ads before AdSense approval and the ids being entered.
- Ads on Documents, Courses, Contact Coach, phones, tablets, the popup, or inside articles.
- Hiding Google ads from EEA and UK visitors (M21).
- Custom banners and the banner click counter (Release 2).
