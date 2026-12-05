---
id: S-109
title: Courses grid, course pages, Jobs placeholder
status: ready
owner: full-stack
risk: normal
branch: feature/S-109-courses-jobs
pr: ~
depends_on: [S-018, S-027]
reqs: [REQ-018, REQ-018b, REQ-061b, REQ-062b, REQ-064b, REQ-065b, REQ-066b]
---

## Unblocked

**Q25 (answered):** Release 1 shows course cards. Use an `.env` variable to control visibility:
- **Production:** Cards render with "Coming soon" label (blocked from purchase)
- **Development:** Cards render fully (for testing)

**Q26 (answered):** Admin-entered price is displayed on the card, but the whole card is blocked/disabled with the "Coming soon" label to prevent purchase.

## Goal

Visitors can browse information cards for courses that are "coming soon", open a course information page, and see a clearly marked Jobs placeholder. Nothing can be bought or applied for.

## Requirements covered

- REQ-018: Navigation menu on every page: Home, Articles, Documents, Courses, Jobs, Contact Coach, Sign In / Sign Up, Cart. CONFIRMED (the menu itself is S-025; this story provides the Courses and Jobs destinations)
- REQ-018b: Jobs page in v1: a "Coming soon" label and a sample layout only. CONFIRMED
- REQ-061b: A Courses page exists in v1 as an information catalogue. CONFIRMED
- REQ-062b: Course card: thumbnail, title, level, number of lessons, duration, price or Free label. CONFIRMED (price display open, Q26)
- REQ-064b: Courses are not purchasable in v1. Cards show information with a "Coming soon" flag. CONFIRMED
- REQ-065b: Full online courses are not in v1. CONFIRMED
- REQ-066b: Admin creates and edits course cards. ASSUMED. In Release 1 the cards are seeded by migration (S-020); the admin screens are Release 2.

## Acceptance criteria

- [ ] AC1: `/courses` shows a grid of published, non-deleted course cards (three across on a wide screen, one on a phone), newest first, with no filters. Each card shows thumbnail (or a plain placeholder; alt text is the course title), title, level (Beginner, Intermediate or Advanced) only if set, "12 lessons" only if set and never "0 lessons", duration "3 hours 30 min" only if set, the price as decided in Q26, and a visible text label "Coming soon". The whole card links to `/courses/[slug]`. There is no buy path.
- [ ] AC2: `/courses/[slug]` shows the same fields plus the category and the description (plain text with paragraphs), the sentence "This course is not open yet. It will be available in a later version of the website.", a link "Ask a coach about training" to `/contact-coach` and a link "Back to courses". There is no buy button, no "notify me" and no promo video.
- [ ] AC3: A hidden, draft or deleted course returns a real 404. Before returning 404 the page checks the redirect lookup and returns a permanent redirect when the old slug exists.
- [ ] AC4: With no published course `/courses` shows "Courses are coming soon." and a link to Articles.
- [ ] AC5: `/jobs` shows a large "Coming soon", the text "A place for safety jobs and job seekers is planned. This page shows how it may look.", and three generic sample cards, each labelled "Sample", with no real names. The cards are not clickable; there is no Apply, search or form. The page has a `noindex` robots meta tag. The content is fixed text in code (no database).
- [ ] AC6: None of the three routes shows ads or loads an ad script; the pages never read the session on the server; they are cached at most 60 seconds (public pages, cleared on demand by the backend).
- [ ] AC7: `/courses` is on the floating WhatsApp button allow-list defined in S-108 (the button shows there).
- [ ] AC8: All fixed text comes from `messages/en.ts`; axe finds zero serious or critical issues; no sideways scroll at 360 px.

## Edge cases

- [ ] EC1: A course with no thumbnail, no level, no lessons, no duration: card shows only title, price and the label.
- [ ] EC2: Price per Q26: a number shows "LKR 12,500", Free shows "Free", Price on request shows "Price on request".
- [ ] EC3: Course slug changed after publish: the old address redirects permanently to the newest one (one hop).
- [ ] EC4: Course hidden while a visitor has its page open: the next load returns 404.
- [ ] EC5: Description with a very long unbroken word: no horizontal overflow.

## Contract

- Consumes (defined by the backend): `listCourses`, `getCourse` (with redirect lookup; `not_found`). Types: `types/course.ts`.
- Defines no types.

## Out of scope

- Buying courses, lessons, certificates (REQ-064b, REQ-065b, REQ-220), "notify me" signup (REQ-207, not in v1).
- Course cards inside articles (REQ-035, REQ-063b): the `course_spot` editor block is Release 3 (R8), and the client must agree.
- Admin screens for courses (Release 2, pending Q25 / M33), the promo video, filters, a course order column.
- A real Jobs page (REQ-231).
- Sitemap and metadata details (S-111).

## Assumptions accepted

- A9: cards have no filters, are ordered newest first, the flag is always on, and the promo video is not shown.
- A10: a course slug change after publish writes a redirect (the redirect rows are the backend's).
- A11: Jobs is fixed text in code and `noindex`.
- A20: WCAG 2.1 AA target, 360 px smallest width (see S-119 for the final standard).
- A30: wording "This course is not open yet. It will be available in a later version of the website."
- REQ-066b (ASSUMED): Release 1 reads seeded cards only.

## Spec gaps

- No roster story defines `listCourses` and `getCourse` (including the redirect lookup). A backend story is needed.
- The trainer design says "newest first" but the schema has no order column (change 5 is "later"). Newest first uses `created_at`; the parent should confirm.
- Trainer design 3.2 says the card shows "level, lessons, duration" as optional columns; confirm S-018 has them.

## Test plan

### Backend tests (`app/api/__tests__/courses.test.ts`):
| Test | Coverage |
|---|---|
| `GET /api/courses` returns published, non-deleted, locale='en' courses, ordered by created_at DESC | AC1 |
| `GET /api/courses` with pagination (if implemented): respects limit/offset, returns cursor | AC1 |
| `GET /api/courses` empty result when no courses published | AC4 |
| `GET /api/courses/[slug]` returns single published course with category_name joined | AC2 |
| `GET /api/courses/[slug]` returns is_coming_soon field | AC1 |
| `GET /api/courses/[slug]` returns pricing_type (free/paid/enquire) and price_cents (if paid) | AC1, EC2 |
| `GET /api/courses/[slug]` 404 when course is draft, deleted, or not found | AC3 |
| `GET /api/courses/[slug]` 308 or 301 redirect when slug_redirects entry exists for old slug | AC3, EC3 |
| `GET /api/courses/[slug]` rejects invalid slug (length > 120, non-alphanumeric) with validation error | AC3 |
| Response includes Cache-Control header (max-age=60, stale-while-revalidate=300) | AC6 |

### Frontend component tests:
| Test | Type | File |
|---|---|---|
| CourseCard renders all fields: thumbnail, title, level (if set), lessons (if set), duration (if set) | component | `__tests__/courses/course-card.test.tsx` |
| CourseCard with pricing_type='paid': renders "LKR X,XXX" format | component | `__tests__/courses/course-card.test.tsx` |
| CourseCard with pricing_type='free': renders "Free" label | component | `__tests__/courses/course-card.test.tsx` |
| CourseCard with pricing_type='enquire': renders "Price on request" label | component | `__tests__/courses/course-card.test.tsx` |
| CourseCard always renders "Coming soon" label (regardless of pricing_type) | component | `__tests__/courses/course-card.test.tsx` |
| CourseCard omits optional fields when null: level, lessons, duration | component | `__tests__/courses/course-card.test.tsx` |
| CourseCard renders link to `/courses/[slug]` | component | `__tests__/courses/course-card.test.tsx` |
| `/courses` page renders grid layout (3 columns desktop, 1 mobile) with CourseCard list | component | `__tests__/courses/courses-page.test.tsx` |
| `/courses` empty state: renders "Courses are coming soon." + link to /articles when no courses | component | `__tests__/courses/courses-page.test.tsx` |
| `/courses` has metadata with title, description, robots.index = true | component | `__tests__/courses/courses-page.test.tsx` |
| `/courses/[slug]` renders course detail: thumbnail, title, category, description (plain text), level, lessons, duration, price (EC2 logic), is_coming_soon label | component | `__tests__/courses/course-page.test.tsx` |
| `/courses/[slug]` renders "This course is not open yet..." message (AC2) | component | `__tests__/courses/course-page.test.tsx` |
| `/courses/[slug]` renders link "Ask a coach about training" to /contact-coach | component | `__tests__/courses/course-page.test.tsx` |
| `/courses/[slug]` does NOT render buy button, "notify me", promo video | component | `__tests__/courses/course-page.test.tsx` |
| `/courses/[slug]` with invalid slug: validation error or 400 (not 500) | component | `__tests__/courses/course-page.test.tsx` |
| `/courses/[slug]` with old slug (redirect in slug_redirects): Next.js follows 301/308 redirect to new slug | component/e2e | `__tests__/courses/course-page.test.tsx` |
| `/courses/[slug]` with draft/deleted/non-existent course: renders 404 page | component | `__tests__/courses/course-page.test.tsx` |
| `/jobs` renders fixed title "Coming soon" and subtitle | component | `__tests__/jobs/jobs-page.test.tsx` |
| `/jobs` renders 3 non-clickable sample cards, each labeled "Sample" | component | `__tests__/jobs/jobs-page.test.tsx` |
| `/jobs` has metadata with robots.index = false (noindex) | component | `__tests__/jobs/jobs-page.test.tsx` |
| `/jobs` has NO form, Apply button, search | component | `__tests__/jobs/jobs-page.test.tsx` |
| All routes: app/(public) means scripts/check-public-pages.ts verifies no session reads (AC6) | check.sh | (covered by CI) |
| All routes: axe-core finds zero critical/serious a11y issues | component | `__tests__/courses/a11y.test.tsx` |
| All routes: responsive at 360px, no overflow-x | component | `__tests__/courses/responsive.test.tsx` |
| All UI strings come from messages/en.ts via t("key") | coverage check | (verify in code review) |

## Plan

**RE-BASELINE (scope expanded):** Story originally scoped as frontend-only. Backend APIs (`listCourses`, `getCourse`, redirect lookup) were missing. Scope now includes full-stack: backend APIs + frontend UI.

Prior art: written at story creation on 2026-10-25 from trainer-and-public-pages design sections 3.2, 3.3, 7 and 22 and requirements sections 3 and 6; `grep -ril "courses" docs/` matches 14 spec files and `grep -ril "jobs page" docs/` matches 5. This story implements the Release 1 part and does not supersede anything. `/story-run` must repeat the grep and update this line.

### Backend work (new):

**Types (types/course.ts):**
- `CourseRow` (internal, server-only; includes moderation state):
  - All Course fields (below) plus `status` (enum: 'draft' | 'published' | 'hidden')
- `PublicCourse` (public API response; no moderation state):
  - `id` (uuid)
  - `locale` (string, 'en')
  - `translation_group_id` (uuid)
  - `slug` (string, max 120 chars, alphanumeric + hyphens)
  - `title`, `description` (string)
  - `level` (enum: 'Beginner' | 'Intermediate' | 'Advanced', nullable)
  - `lesson_count` (int, nullable, never 0)
  - `duration_minutes` (int, nullable)
  - `pricing_type` (enum: 'free' | 'paid' | 'enquire')
  - `price_cents` (int, only set when pricing_type = 'paid')
  - `category_name` (string, from categories.name join)
  - `thumbnail_key` (string, R2 key; frontend resolves as `${publicConfig.mediaCdnUrl}/${thumbnail_key}`)
  - `is_coming_soon` (boolean, from schema `is_coming_soon` column)
  - `created_at`, `updated_at` (timestamp)
  - `deleted_at` (timestamp, nullable)
  - **Note:** `status` and `translation_group_id` are intentionally omitted from PublicCourse

**GET /api/courses (list):**
- Filter: `status = 'published'` AND `deleted_at IS NULL` AND `locale = 'en'`
- Order: `created_at DESC`
- **Pagination**: cursor-based or limit/offset (e.g., default limit 50, max 100) — required for 10k-row scale
- **Index needed**: verify `(status, deleted_at, locale, created_at DESC)` exists or add it
- Response: array of `PublicCourse` objects (omit status field; use only internally for filtering)
- Caching: `Cache-Control: public, max-age=60, stale-while-revalidate=300`
- RLS: visible to all (public, no auth)

**GET /api/courses/[slug] (detail + redirect):**
- **Slug validation**: reject if length > 120 or contains non-alphanumeric/hyphen chars (use schema validation)
- Look up course in `courses` table: `locale = 'en'` AND `slug = $1` AND `status = 'published'` AND `deleted_at IS NULL`
- If found: return `PublicCourse` object (omit status field) with category_name joined from categories table
- If not found: check `slug_redirects` table for `old_slug = $1`
  - If redirect exists: return structured response `{ redirect: "/courses/new-slug" }` with HTTP 200 (NOT 308)
  - Server Component receives this and calls `redirect("/courses/new-slug", "permanent")` to set HTTP 308 on the page response
  - This ensures browser URL bar updates and search engines receive 308 for reindexing
- If old slug also not found in redirects: return 404
- **Never return draft or deleted courses** (return 404 instead)
- **Never return `status` field in response** (use only internally for filtering)
- Caching: `Cache-Control: public, max-age=60, stale-while-revalidate=300`
- RLS: visible to all

### Frontend work:

**Environment variable (dev/prod page visibility):**
- Add `NEXT_PUBLIC_COURSES_VISIBLE` to `lib/config.ts` (required, default: false)
- Controls whether `/courses` and `/courses/[slug]` routes are accessible:
  - Production (default, false): routes return 404 or redirect to home (page hidden)
  - Development (set env var true): routes render normally
- **Important**: This env variable controls ROUTE VISIBILITY ONLY, not the "Coming soon" label
- **The "Coming soon" label is ALWAYS shown on course cards** (AC1 requirement: "visible text label 'Coming soon'" unconditional)
- **No card-level visibility toggling** — all rendered cards show the label

**All routes in `(public)` route group** to inherit `no session read` enforcement:
- Confirm `/courses` and `/courses/[slug]` are under `app/(public)/`
- `/jobs` is under `app/(public)/`
- Existing `scripts/check-public-pages.ts` will verify no session reads; no additional test needed for AC6

**Component: CourseCard**
- Input: `Course` object from backend
- Render thumbnail using pattern: `src={`${publicConfig.mediaCdnUrl}/${thumbnail_key}`}`, title, level (if set), lessons (if set), duration (if set)
- Price display per EC2 (pricing_type from backend):
  - If `pricing_type = 'paid'`: show `LKR ${(price_cents / 100).toLocaleString('en-LK')}`
  - If `pricing_type = 'free'`: show `t('course.price.free')` from messages
  - If `pricing_type = 'enquire'`: show `t('course.price.on_request')` from messages
- **Always render "Coming soon" label** (AC1 requirement; unconditional)
- Link to `/courses/[slug]` (whole card is a navigation link)

**Page: /courses**
- Fetch: `GET /api/courses` (handle pagination if implemented; for V1 assume < 50 courses)
- Render: grid 3 columns on desktop (>768px), 1 column on mobile, each item is CourseCard component
- Empty state (AC4): If response is empty, show `t('courses.empty.message')` = "Courses are coming soon." + link to `/articles`
- Messages from `messages/en.ts`: page title, grid header, empty state text, all card fields
- Metadata: `generateMetadata()` with title/description, `robots: { index: true }` (default public)
- Caching: via backend Cache-Control header (60s, stale-while-revalidate 300s)
- WhatsApp button: included in layout, allowed by S-108 allowlist

**Page: /courses/[slug]**
- **Server Component** (async function): fetch `GET /api/courses/[slug]` at render time (required for Cache-Control max-age=60 to work)
- Handle response:
  - If response is `{ redirect: "/courses/new-slug" }`: call `redirect("/courses/new-slug", "permanent")` (sets HTTP 308 on page response)
  - If response is course data: render it
  - If 404: render `not-found.tsx` (using `notFound()` call)
- This ensures EC3 (old slug → new slug permanent redirect with URL bar update) works correctly
- Render: course detail card with thumbnail, title, category_name, level, lessons, duration, price (same display logic as EC2), **description as plain text with paragraphs**, `is_coming_soon` boolean from backend
- Text (from AC2): "This course is not open yet. It will be available in a later version of the website." (from `messages/en.ts`)
- Links: "Ask a coach about training" → `/contact-coach`, "Back to courses" → `/courses`
- NO: buy button, "notify me", promo video, preview content
- Messages from `messages/en.ts`
- Metadata: title = course title, description = first 160 chars of description, `robots: { index: true }` (default)

**Page: /jobs**
- Fixed-text page, no database access
- Text (AC5): title "Coming soon", subtitle "A place for safety jobs and job seekers is planned. This page shows how it may look."
- Render 3 sample cards (not clickable):
  - Each card: thumbnail placeholder, title "Sample", no interactive elements
  - Label "Sample" on each
- Metadata: `robots: { index: false }` (use `generateMetadata()` with `robots: { index: false }`)
- Messages from `messages/en.ts`: title, subtitle, card labels
- NO: form, Apply button, search, clicks

**All routes:**
- Caching: explicit `headers()` or `Cache-Control` metadata set to 60s max, cleared on content changes
- Accessibility: axe-core zero critical/serious issues (run axe in component tests)
- Responsive: test at 360px, no sideways scroll (overflow-x hidden or flex-wrap)
- UI strings: ALL hardcoded text must come from `t("key")` via `messages/en.ts`

### Seed data:
- S-020 provides migration seed for `courses` table with test data
- **Action**: Verify S-020 seed data includes all required fields (locale, pricing_type, price_cents, category_id, is_coming_soon, thumbnail_key) and is compatible with Course type defined here
- If S-020 is incomplete, add migration in this story to seed courses with realistic test data (e.g., 3–5 courses with different pricing_type/level/optional fields)
- Seed must be in `supabase/migrations/` and run via `supabase migration up` during local dev setup

## Progress

- [x] 1 preflight
- [x] 2 initial blocker check + re-baseline decision
- [x] 3 branch/worktree setup
- [ ] 4 architect review of full-stack plan
- [ ] 5 TDD red (backend + frontend)
- [ ] 6 implement backend + frontend
- [ ] 7 tests green
- [ ] 8 check gate
- [ ] 9 review rounds
- [ ] 10 commit + open PR
- [ ] 11 CI watch + merge

## Evidence

<!-- Paste scripts/check.sh output here after Step 8 -->

```
$ bash scripts/check.sh
```

## Review notes

<!-- Filled in by reviewer/security-reviewer agents and /full-review -->

## After this merges, a user can:

- Browse the Courses grid and open a course information page that says it is not open yet.
- Open the Jobs page and see the "Coming soon" placeholder.

## After this merges, these still do NOT work:

- Buying or enrolling in a course, "notify me", lessons.
- Course cards inside articles (Release 3).
- Staff creating or editing courses (Release 2).
- Real course content until Q25, Q26 and Q27 are answered and the cards are seeded.
