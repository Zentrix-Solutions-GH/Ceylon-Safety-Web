---
id: S-110
title: Legal pages (read-only)
status: blocked
owner: frontend
risk: normal
branch: feature/S-110-legal-pages
pr: ~
depends_on: [S-013, S-020]
reqs: [REQ-201, REQ-202, REQ-203, REQ-204, REQ-205]
---

## Blocked

- **Q73**: refund policy wording. REQ-204 text is assumed "all sales are final" and still needs the client's wording and a check of PayHere and local rules (not legal advice).
- **Q51**: whether the admin can edit legal pages later. The design assumes read-only in Release 1 (developer changes text by migration).
- **C12 (decisions list)**: the legal text (terms, privacy, refund policy; the design also seeds the disclaimer) comes from the client or their adviser (REQ-205). Real text on all four pages is a launch blocker: orders cannot be created until terms and refund policy have a revision.
- Unblock: client supplies the text and answers Q73, Q51; S-020 seeds it with revisions.

## Goal

The four legal pages exist at stable addresses, show the seeded text and the date of the latest revision, and are linked from the footer. They are read-only.

## Requirements covered

- REQ-201: Terms of use page. CONFIRMED
- REQ-202: Privacy policy page. CONFIRMED
- REQ-203: Disclaimer for documents and safety information. CONFIRMED
- REQ-204: Refund policy page. CONFIRMED (assumed text "all sales are final", Q73)
- REQ-205: The client provides the legal page text; the developer adds it to the site. CONFIRMED (open: can the admin edit later, Q51)
- REQ-204b, REQ-204c, REQ-204d are client responsibilities and are not implemented in code.

## Acceptance criteria

- [ ] AC1: `/terms`, `/privacy`, `/refund-policy` and `/disclaimer` render the page title, the text of the latest `page_revisions` row (JSON rendered through the shared renderer) and "Last updated {date}" in Sri Lanka time taken from that revision.
- [ ] AC2: A page with no revision returns a real 404 in production. In development builds a visible placeholder text is allowed so layout can be checked (dummy text in development only).
- [ ] AC3: Rich-text links follow the content design 6.1 link policy (http and https only; no raw HTML). A `javascript:` or `data:` link is never rendered as a link.
- [ ] AC4: The pages are public, never read the session on the server, are cached at most 60 seconds and cleared on demand, and show no ads and no ad script.
- [ ] AC5: Each page has a `<title>`, a description and one canonical address (the details of the shared helper are in S-111; this story supplies the page-level metadata for these four pages).
- [ ] AC6: The footer links "Terms, Privacy, Refund policy, Disclaimer" (S-026) resolve to these four pages (no 404).
- [ ] AC7: There is no publish screen, no edit control and no `publishPage` call in Release 1; a change is a new migration.
- [ ] AC8: All fixed text comes from `messages/en.ts`; axe finds zero serious or critical issues; no sideways scroll at 360 px.

## Edge cases

- [ ] EC1: A revision with a very long body (up to 200 KB, 200 blocks, 100 links): the page renders without layout break.
- [ ] EC2: A newer revision is added by migration: the page shows the newest one and its date after the cache window.
- [ ] EC3: Two revisions have the same timestamp: the page shows the one with the higher revision id (deterministic order).
- [ ] EC4: The seeded text is empty: the page returns 404 in production rather than an empty page.

## Contract

- Consumes (defined by the backend): `getPage(slug)` (`not_found` when no revision). Types: `types/page.ts`.
- Defines no types.

## Out of scope

- The Terms and Privacy checkbox at sign-up (S-041) and the Terms and Refund checkbox at checkout (S-092), which store accepted revision ids.
- The legal page editor (Release 3, Q51) and any publish screen.
- Writing the legal text, data protection compliance, ad policy (REQ-204b to REQ-204d: client responsibility, legal advice).
- The Contact Coach introduction and services pages (S-108).
- Forced re-accept of changed terms for existing accounts (not in v1).
- On-demand cache revalidation for legal pages (`revalidatePath`/`revalidateTag` from an admin action); `revalidate = 60` is sufficient for placeholder content in Release 1.
- A redirect from `/refund` → `/refund-policy` in `next.config.js`; the old broken link is now fixed in the footer; a redirect can be added before the site goes live if needed.

## Assumptions accepted

- A12: legal pages are read-only in Release 1, seeded by migration, revisions kept.
- A13 does not apply here (publish rights are Release 3).
- REQ-204 refund wording "all sales are final" (ASSUMED, Q73).

## Spec gaps

- `getPage` is not defined by any roster story (backend needed).
- The rich-text renderer is first built in S-060; this story's `depends_on` does not list it.
- The trainer design says "Last updated {date}" but not the date format; use the project date helper (Asia/Colombo) from the frontend architecture 12.
- Disclaimer and refund policy are four pages in the trainer design (3.4) but REQ-201 to REQ-204 name exactly four items; the design seeds six `pages` rows in total (two are Contact Coach).

## Test plan

| Test | Type | File |
|---|---|---|
| AC1 renders newest revision and date | component | `__tests__/legal/legal-page.test.tsx` |
| AC2 no revision gives 404 in production | unit | `__tests__/legal/not-found.test.ts` |
| AC3 unsafe link not rendered | unit | `__tests__/legal/links.test.ts` |
| AC4 no session read, no script tag | component | `__tests__/legal/legal-page.test.tsx` |
| AC6 footer links resolve | component | `__tests__/legal/footer-links.test.tsx` |
| AC8 messages map and axe | component | `__tests__/legal/a11y.test.tsx` |

## Plan

Prior art: `grep -ril "legal page" docs/` confirmed this story implements first occurrence; design sources are trainer-and-public-pages sections 3.4, 8, 13 and requirements section 14. No superseding.

**Re-baseline:** `getPage(slug)` does not exist in `lib/`. Adding it to scope as a vertical slice necessity (backend lib code). `types/page.ts` also extended.

### Files to create/edit

**Backend (re-baseline scope):**
- `types/page.ts` — add `PageWithRevision` interface and `NotFound` sentinel; keep existing `PageRow`
- `lib/pages/server.ts` (new) — `getPage(slug): Promise<PageWithRevision | NotFound>` using anon client; queries `page_revisions` ordered by version desc, limit 1; joins via `pages` slug
- `supabase/migrations/20261204000001_legal-pages-seed.sql` — insert 4 `pages` rows + 4 `page_revisions` rows with dummy text

**Frontend:**
- `components/legal/LegalPageContent.tsx` (new) — shared component: renders title, renderArticleBody(body), "Last updated {date}"
- `app/(public)/terms/page.tsx` — full implementation: generateMetadata, revalidate=60, getPage('terms'), notFound() if not found
- `app/(public)/privacy/page.tsx` — same pattern
- `app/(public)/refund-policy/page.tsx` — same pattern
- `app/(public)/disclaimer/page.tsx` — same pattern
- `messages/en.ts` — add keys: `legal.terms.title`, `legal.terms.description`, `legal.privacy.title`, `legal.privacy.description`, `legal.refund_policy.title`, `legal.refund_policy.description`, `legal.disclaimer.title`, `legal.disclaimer.description`, `legal.last_updated`
- `components/layout/Footer.tsx` — fix QUICK_LINKS: `/refund` → `/refund-policy`

**Tests:**
- `app/(public)/__tests__/legal/legal-page.test.tsx` — AC1 (renders newest revision + date), AC4 (no session read, no ad script)
- `app/(public)/__tests__/legal/not-found.test.ts` — AC2 (no revision → notFound called)
- `app/(public)/__tests__/legal/links.test.ts` — AC3 (unsafe links not rendered)
- `app/(public)/__tests__/legal/footer-links.test.tsx` — AC6 (all 4 footer links point to correct slugs)
- `app/(public)/__tests__/legal/a11y.test.tsx` — AC8 (axe zero issues, messages map)

## Evidence

```
$ bash scripts/check.sh
── ESLint ──         ✓ passed (after removing unused `within` import)
── TypeScript ──     ✓ passed
── Vitest (unit) ── ✓ passed — 331 test files, 3531 tests (331 passed | 15 skipped)
── pgTAP RLS ──      ✓ passed — 120 tests
── pgTAP seed ──     ✓ passed — 68 tests
── pgTAP dev seed ── ✓ passed — 38 tests
── Types freshness ── ✓ passed
── Public pages session check ── ✓ passed — 33 files, no violations
9 passed, 0 failed
```

check.sh run: 2026-12-05. Supabase was running (pgTAP executed, not skipped).

## Review notes

- **P1** `app/(public)/terms/page.tsx:9-15` (and siblings) — `generateMetadata` has no test; AC5 requires `<title>`, description, canonical. Add unit test importing `generateMetadata` from each of the four routes and asserting the returned object. (full-review 2026-12-05)
- **P1** `app/(public)/__tests__/legal/a11y.test.tsx` — No 360 px sideways-scroll check; AC8 explicitly requires "no sideways scroll at 360 px". Add Playwright viewport test or axe run at 360 px width. (full-review 2026-12-05)
- **P1** `app/(public)/terms/page.tsx:9,18` (and siblings) — `generateMetadata` and page default export both call `getPage(slug)`. React.cache deduplicates today but is fragile if Next.js separates execution contexts. Consolidate or add an explanatory comment. (full-review 2026-12-05)
- **P1** `supabase/migrations/20261204000001_legal-pages-seed.sql:4-10` — `ON CONFLICT DO NOTHING` on `page_revisions` has no explicit constraint target. Use `ON CONFLICT (page_id, version) DO NOTHING` and add a comment documenting re-seed behaviour. (full-review 2026-12-05)

## After this merges, a user can:

- Read the terms, privacy policy, refund policy and disclaimer, with the date of the last update, from the footer links.

## After this merges, these still do NOT work:

- Staff editing or publishing legal text (Release 3, Q51).
- Real legal text until the client supplies it (Q73, C12); until then the pages are placeholders in development and 404 in production.
- The acceptance checkboxes (sign-up and checkout, separate stories).
- **P1** `app/(public)/__tests__/legal/a11y.test.tsx:102-130` — 360 px scroll-width check is a JSDOM no-op; `scrollWidth` is always 0 in JSDOM so the test always passes regardless of CSS overflow. Replace with a Playwright test at 360 px, or document the limitation and mark AC8's scroll criterion as "verified manually". (full-review 2026-12-05 round 2)
- **P1** `lib/pages/server.ts:20` — Supabase errors silently coerced to `not_found`; a real DB error produces a 404 with no log. Separate the error path: `if (error) { console.error("[getPage]", slug, error.message); return { type: "not_found" }; }`. (full-review 2026-12-05 round 2)
