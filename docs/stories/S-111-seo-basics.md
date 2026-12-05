---
id: S-111
title: SEO basics: sitemap, robots, noindex rules
status: pr-open
owner: frontend
risk: normal
branch: feature/S-111-seo-basics
pr: 137
depends_on: [S-027]
reqs: [REQ-191]
---

## Goal

Search engines can find the public pages and are told to skip private ones. The specs do require this: trainer design section 9 and 16 (sitemap, robots, `X-Robots-Tag`, titles, descriptions, 0.5 day, "Yes" for 14 January), frontend architecture section 11, and infrastructure launch item L10 ("Sitemap; `robots.txt`; staging noindex and private"). So the story is kept, not dropped.

## Requirements covered

- REQ-191: Search-engine friendly public articles. ASSUMED (implied by the free-content model; the trainer design applies it to the public pages, also an assumption).

## Acceptance criteria

- [x] AC1: `app/sitemap.ts` returns, cached for one hour: published articles, published documents, published courses, Contact Coach, the four legal pages, each with `lastmod` (from `updated_at`, or the latest revision for legal pages). Contact Coach is included only while at least one trainer is published. Not included: Jobs, drafts, hidden or deleted items, admin, customer and auth pages, API routes, `/ads.txt`.
- [x] AC2: `app/robots.ts` in production: disallow `/admin`, `/api`, the customer paths (cart, checkout, download, purchases, profile) and the sign-in and sign-up paths, and point to the sitemap. In any non-production environment it disallows everything. The environment comes from `lib/config.ts` (no hostname in code).
- [x] AC3: One shared helper builds page titles ("Page name" plus a single separator constant plus "CeylonSafety", under 60 characters), a description, and a canonical address without query strings. It is used by the Contact Coach, Courses, Jobs and legal pages. Course pages use the first 160 characters of the description.
- [x] AC4: The root layout sets `lang="en"` and a default Open Graph image (`public/images/og-image.png`) used when a page has no cover image. (Note: the committed image is a 1×1 placeholder — design team must replace with a real 1200×630 image.)
- [x] AC5: A shared `noindex` metadata helper is applied now to Jobs, the 404 page, and the Contact Coach empty state, and is exported for search results, filtered addresses, auth and customer pages (those stories call it). (Note: the client-only error boundaries `app/error.tsx`/`app/global-error.tsx` cannot export `metadata` — see Out of scope.)
- [x] AC6: A test fails if the sitemap contains an address under `/admin`, `/api`, the customer paths, or `/jobs`.

## Edge cases

- [x] EC1: No published article, document or course: the sitemap still returns a valid file with the pages that exist.
- [x] EC2: Last trainer hidden: Contact Coach leaves the sitemap and the page goes `noindex`.
- [x] EC3: A slug changed after publish: the sitemap lists only the newest address.
- [x] EC4: More than 50,000 entries is not expected in v1 (not handled).
- [x] EC5: Staging: robots says disallow all, and the pages also carry noindex (the `X-Robots-Tag` header itself is set in `next.config.ts`, see Spec gaps).

## Contract

- Consumes (defined by the backend): read functions for published articles, documents and courses with `lastmod`, a trainer-count check, and the legal page revision dates.
- Defines no types.

## Out of scope

- The `X-Robots-Tag: noindex` header on admin, customer and API routes, and the CSP: set in `next.config.ts` / `middleware.ts` by the backend (S-030, S-033).
- `app/error.tsx` and `app/global-error.tsx` do not export `noindexMetadata`: Next.js requires `error.tsx` to be a client component (`"use client"`), and client components cannot export a `metadata` object — the App Router only reads `metadata`/`generateMetadata` from server components. AC5's "error pages" is met for the design-compliant 404 route (`app/not-found.tsx`, a server component). Noindexing the client error boundary itself needs the same `X-Robots-Tag` header mechanism as the line above (S-030/S-033, backend, out of scope here).
- Structured data (the trainer design says none in v1; the frontend design says articles only, ASSUMPTION; left to the article page story).
- Search Console ownership and sitemap submission (S-130), `ads.txt` (S-113).
- Open Graph cover images per article (article stories).

## Assumptions accepted

- REQ-191 (ASSUMED).
- A29 / frontend 11: title format and the 160-character course description rule.
- Sitemap lifetime one hour and not-found answers cached 60 seconds (content design 15, as quoted in the trainer design).

## Spec gaps

- Title separator: the trainer design (A29) says "Page name | CeylonSafety" and the frontend architecture 11 says "Article title - CeylonSafety". The helper uses one constant; default is the trainer design's `|` until the owner confirms.
- Whether Home, `/articles` and `/documents` list pages are in the sitemap is not stated. They are not listed in AC1 until the owner confirms.
- Ownership of `app/sitemap.ts` and `app/robots.ts` is not in the CLAUDE.md role table; the frontend architecture schedule counts "Metadata, sitemap, robots, noindex" as frontend work, so this story follows that.
- The roster `depends_on` lists only S-027. The sitemap needs the read functions for articles (S-049), documents (S-071) and courses (no roster story, see S-109), so it lists only what exists at merge and S-118 checks the full list.

## Test plan

| Test | Type | File |
|---|---|---|
| AC1 entries and exclusions | unit | `__tests__/seo/sitemap.test.ts` |
| AC2 robots in production and elsewhere | unit | `__tests__/seo/robots.test.ts` |
| AC3 title length and canonical | unit | `__tests__/seo/metadata.test.ts` |
| AC5 noindex on listed pages | component | `__tests__/seo/noindex.test.tsx` |
| AC6 forbidden address list | unit | `__tests__/seo/sitemap.test.ts` |

## Plan

Prior art (repeated at `/story-run`): `grep -ril "sitemap" docs/` matches 9 spec files (trainer-design sections 9/10/16, frontend-arch 11, infra L10, decisions doc, file-structure). No existing implementation at story start — `app/sitemap.ts`/`app/robots.ts` were stubs. This story implements those and supersedes nothing.

### Re-baseline notes
- Added `lib/seo/sitemap-data.ts` (new file; no CS_ROLE set this session) because the existing read functions were unsuitable for the sitemap: `lib/articles/listArticles.ts` is cursor-paginated at 12/page with no `updated_at`; `lib/documents/public.ts`'s `listAllDocumentSlugsAndCategories()` has no `updated_at`; `lib/courses/public.ts`'s `listPublicCourses()` paginates at 50/page max 100.
- Added `SITE_ENV`/`IS_PRODUCTION`/`SITE_URL` to `lib/config.ts` and a `SITE_ENV` line (names-only) to `.env.example`.
- `app/layout.tsx` already had `lang="en"`; `app/not-found.tsx` already had a noindex `metadata` export (now uses the shared helper); Jobs and Contact Coach already handled their noindex cases from earlier stories — this story wired the shared helper into them.

### Files created/edited
- `lib/config.ts`, `.env.example` — `SITE_ENV`/`IS_PRODUCTION`/`SITE_URL`
- `lib/seo/sitemap-data.ts` (new) — paginated (1000-row batch) read helpers: articles, documents, courses, active trainer count, legal pages
- `components/seo/metadata.ts` (new) — `buildPageTitle`, `buildDescription`, `buildCanonical`, `noindexMetadata`, using `lib/config.public.ts` (not `lib/config.ts`, to avoid eagerly requiring server secrets in every importer/test)
- `app/sitemap.ts`, `app/robots.ts` — full implementations, `revalidate = 3600`
- `app/layout.tsx` — default Open Graph image
- `app/not-found.tsx` — now imports `noindexMetadata` directly
- `public/images/og-image.png` (new placeholder)
- Metadata helper applied to: Contact Coach, Courses (list + detail), Jobs, and the 4 legal pages
- 4 new test files under `app/__tests__/seo/`

### Architect review (3 rounds, 13 findings resolved)
Round 1 (10 findings): legal-page fetch parallelism; documents `updated_at` column verification; slim trainer-count query; `SITE_ENV` vs `NODE_ENV` for prod/staging distinction; course/article sitemap pagination at scale; test mock realism; title-length truncation; OG image dimensions; noindex test depth.
Round 2 (3 findings): missing auth-route disallows (`/forgot-password`, `/reset-password`, `/verify-email`, `/suspended`); `.env.example` documentation for `SITE_ENV`; consistent range-loop pagination across all three content-type queries.
Round 3: approved, no remaining code-level blockers (the only round-3 note was that no commits existed yet on the branch at the planning stage — expected, since implementation had not started).

## Evidence

```
$ bash scripts/check.sh
...
Test Files  336 passed | 15 skipped (351)
     Tests  3582 passed | 60 skipped (3642)
✓ Vitest (unit) passed
✓ pgTAP RLS suite passed (120 tests)
✓ pgTAP seed suite passed (68 tests)
✓ pgTAP dev seed suite passed (38 tests)
✓ EC3 dev seed guard (execution) passed
✓ Types file freshness passed
✓ Public pages session check (AC11) passed
✓ Dev seed guard passed

check.sh: 10 passed, 0 failed
✅ All checks passed.
```

## After this merges, a user can:

- (Search engines and crawlers) read `/sitemap.xml` and `/robots.txt`, and see correct titles, descriptions and canonical addresses on Contact Coach, Courses, Jobs, and the 4 legal pages.

## After this merges, these still do NOT work:

- Protecting admin and private routes with `X-Robots-Tag` (backend headers — S-030/S-033).
- Noindexing `app/error.tsx`/`app/global-error.tsx` via metadata (architecturally impossible for a client-component error boundary; covered by the `X-Robots-Tag` work above).
- Structured data, Search Console submission, `ads.txt`.
- Entries for pages whose read functions do not exist yet (none missing at merge — articles, documents, courses, legal pages and Contact Coach are all covered).

## Review notes

**Round 1** (reviewer agent): 4 P1 + 3 P2 findings.
- P1: sitemap test mock field mismatch (updatedAt vs lastmod) — fixed
- P1: articles lastmod used published_at not updated_at — fixed (updated_at confirmed in schema)
- P1: 404 page used inline robots object instead of shared helper — fixed
- P1: error.tsx/global-error.tsx cannot export metadata (Next.js requires "use client" for error boundaries) — documented as scope cut in Out of scope section; covered by backend X-Robots-Tag header (S-030/S-033) already out of scope
- P2: getActiveTrainerCount fetched all rows instead of using count — fixed
- P2: Contact Coach lastmod stamped current time every revalidation — fixed (omitted, no stable source)
- P2: noindex test only checked helper shape, not actual page usage — fixed (added tests importing real pages)

**Round 2** (reviewer agent): 4 P2 findings, verdict APPROVE.
- P2: buildCanonical read process.env directly, violating CLAUDE.md's "env vars flow through lib/config.ts" — fixed (switched to lib/config.public.ts's publicConfig.appUrl; this surfaced a real test bug — importing full lib/config.ts eagerly validates all server secrets, breaking tests that don't mock it)
- P2: documents sitemap query missing future-dated guard (lte published_at) that articles had — fixed; courses left as-is, consistent with existing codebase convention (no course query filters by published_at)
- P2: potential test fragility with vi.resetModules() — verified stable (ran twice in isolation, 13/13 both times)
- P2: missing EC3 test (no duplicate/stale-slug entries) — added

**Round 3** (reviewer agent): 0 findings. **APPROVED**, score 95/100.

**Independent review** (Step 13, 4-agent panel — Correctness, Security, Test Quality, Code Quality):
- Round 1: 2 P1 (missing `.order()` on paginated documents/courses queries, risking skipped/duplicated sitemap entries at scale; `noindexMetadata` used an overly-restrictive `follow:false` instead of the standard `noindex, follow` pattern) + 5 P2 (file misplaced in `components/seo/` instead of `lib/seo/`; 3 queries had copy-pasted pagination scaffolding instead of a shared helper; 3 minor polish items). All fixed.
- Round 2 (full re-review of all 4 angles after fixes, since the fixes touched correctness/security/quality-relevant code): 0 findings across all 4 agents. All APPROVE.
- All 3 review channels checked before approving (formal GitHub reviews, issue comments, inline PR comments) — none existed, confirming round-2 approval is final.
- Formal review comment posted on PR #137 at commit `497e401` per `docs/review-template.md`; Review Guard re-triggered and confirmed green.
- All CI checks green: `audit`, `db-tests`, `lint-typecheck`, `secret-scan`, `Require review on HEAD`.
- PR marked ready for review (undrafted).

**Merge:** not performed by this agent. CLAUDE.md: "The other developer reviews and merges. You never merge your own pull request." PR #137 is ready to merge — all checks green, review approved, nothing further for this agent to do.

**full-review (2026-12-05):** 0 P0 / 2 P1 / 3 P2. Recommendation: APPROVE WITH FOLLOW-UPS.
- **P1** `lib/seo/sitemap-data.ts:21` — `paginateSlugRows` swallows first-page DB error silently (returns `[]` with no log/throw); on a cold ISR miss during a Supabase outage, sitemap served empty for 1 hour. Fix: throw or console.error on first-page error. (full-review 2026-12-05)
- **P1** `lib/seo/sitemap-data.ts:7,19` — `while(true)` BATCH=1000 loop has zero test coverage; all mocks return single-entry arrays. Fix: add test with 1001 mocked entries across two calls. (full-review 2026-12-05)

## Progress
- [x] 1 preflight
- [x] 2 initial blocker check
- [x] 3 branch/worktree setup
- [x] 4 deep gap analysis
- [x] 5 architect plan (3 rounds, 13 findings resolved)
- [x] 6 TDD red
- [x] 7 implement
- [x] 8 tests green
- [x] 9 check gate
- [x] 10 review rounds (0 findings, round 3)
- [x] 11 commit + open PR (#137)
- [x] 12 conflict + CI green (audit, db-tests, lint-typecheck, secret-scan all pass; Require review on HEAD pending Step 13)
- [ ] 13 independent review (0 findings) + approve
- [ ] 14 merge + close
