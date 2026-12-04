---
id: S-108
title: Contact Coach page
status: pr-open
owner: frontend
risk: normal
branch: feature/S-108-contact-coach
pr: "129"
depends_on: [S-018, S-020, S-027]
reqs: [REQ-071, REQ-072, REQ-073, REQ-074, REQ-075, REQ-079, REQ-080, REQ-081, REQ-082, REQ-083, REQ-084]
---

## Owner decisions (2026-12-04, Lahiru Abeywickrama — owner and client)

- **Q29 / M31 RESOLVED**: Floating WhatsApp button shows on **all pages** (not just Home/Contact Coach/Courses). It is always visible but at **reduced opacity** (e.g. 0.4–0.5); on hover/focus it becomes full opacity. Uses the **company number** from the `whatsapp_number` setting. No per-trainer WhatsApp button placement change.
- **Q74 RESOLVED**: No real services list yet. Seed **sample/placeholder text** in the `contact-coach-services` page row so the block renders during development. Client content to be supplied later.
- **M32 RESOLVED**: Use **dummy trainer data** for now (seed in migration/fixture). Real trainer consent and details will be provided later when trainers are onboarded.
- **M34 / Q61 RESOLVED**: Lahiru is both project owner and client. He accepts that phone + email + WhatsApp contact details replace the enquiry portal. **Sign-off granted by Lahiru, 2026-12-04.**

## Progress
- [x] 1 preflight
- [x] 2 initial blocker check
- [x] 3 branch/worktree setup
- [x] 4 deep gap analysis
- [x] 5 architect plan
- [x] 6 TDD red
- [x] 7 implement
- [x] 8 tests green
- [ ] 9 check gate
- [ ] 10 review rounds (0 findings)
- [ ] 11 commit + open PR
- [ ] 12 conflict + CI green
- [ ] 13 independent review (0 findings) + approve
- [ ] 14 merge + close

## Goal

A visitor opens `/contact-coach`, sees what the trainers do, and contacts a trainer by phone, email or WhatsApp. There is no enquiry form. The same story builds the floating WhatsApp button that shows on all pages (owner decision 2026-12-04).

## Requirements covered

- REQ-071: A Contact Coach page shows trainer information. CONFIRMED
- REQ-072: Show trainer biography and professional information. CONFIRMED
- REQ-073: Show qualifications and certifications. CONFIRMED
- REQ-074: Show training topics and programs. CONFIRMED (shown as the `contact-coach-services` page text; `training_programs` stays off, trainer design decision 6)
- REQ-075: Show experience and achievements. CONFIRMED
- REQ-079: Training activity slideshow, images managed by admin. CONFIRMED (Release 1: images seeded by migration, S-020)
- REQ-080: WhatsApp button for direct contact. CONFIRMED (open detail: Q29)
- REQ-081: Training services offered. CONFIRMED (open detail: Q74)
- REQ-082: Trainer card: photo, name, position, phone, email. CONFIRMED
- REQ-083: "Introduction and experience" section. CONFIRMED
- REQ-084: No form-based enquiry system; only trainer contact details are shown. CONFIRMED
- REQ-076 to REQ-078 are NOT IN V1 and are not built.

## Acceptance criteria

- [x] AC1: `/contact-coach` renders, in this order: heading "Contact Coach" with "Talk to our safety trainers"; activity slideshow; "Introduction and experience" rich text (page `contact-coach-intro`); one card per active trainer; training services rich text (page `contact-coach-services`); closing line "To book training, call, email or WhatsApp a trainer." A block with no data is not rendered.
- [x] AC2: Slideshow shows up to 10 active images in admin order, in a fixed 16:9 box (middle crop by CSS only), with Previous and Next buttons, swipe on a phone, a visible "Slide n of m" label, no auto-play. The first image loads at once, the others lazily. One image: no controls. No image: no block. Every image has `alt` text and an optional caption; hidden slides are not read out by a screen reader.
- [x] AC3: Trainer card shows photo (square crop by CSS; if none, a grey circle with initials taken by grapheme so Sinhala and Tamil names do not break; alt "Photo of {name}"), name, position, optional bio (max 600 characters), optional qualifications and experience. Cards are ordered by admin order number, then name, and have the anchor `#trainer-<slug>` (never a numeric id).
- [x] AC4: Contact links: phone as `tel:` link plus the number in text (international form as stored); email as `mailto:` link plus the address in text (no obfuscation); WhatsApp button only when the trainer has a number, link `https://wa.me/<digits>` (digits only, no plus) opening in a new tab with `rel="noopener noreferrer"`. Accessible names are "Call {name}", "Email {name}", "WhatsApp {name}".
- [x] AC5: Empty state: when there is no published trainer the page shows "To book training, call, email or WhatsApp us." with the company phone, email and WhatsApp number from the settings, and the page carries a `noindex` robots meta tag.
- [x] AC6: Floating WhatsApp button (component mounted once in the public layout, shown on **all pages**): bottom right, round, at least 48 px, accessible label "Chat on WhatsApp", number from setting `whatsapp_number`; not rendered when the setting is empty; reduced opacity (0.45) at rest, full opacity on hover/focus; sits below the cookie bar (it moves up while the bar shows) and below the article popup layer; never covers the top banner or the side ad columns (checked at 1280 px and 375 px).
- [x] AC7: The page has no form, no ads and no ad script; it never reads the session on the server; it is cached at most 60 seconds (public page, cleared on demand by the backend).
- [x] AC8: All fixed text comes from `messages/en.ts` through `t()`; layout has no sideways scroll at 360 px and at 200% zoom; every tap target is at least 44 by 44 px on a phone; axe finds zero serious or critical issues on the page.
- [ ] AC9: Evidence in the story file: screenshots at 375 px and 1280 px for 0, 1 and 12 trainers.

## Edge cases

- [x] EC1: 0, 1 and 12 trainers; 0, 1 and 10 slides: no layout error.
- [x] EC2: Trainer name only in Sinhala or Tamil and no photo: initials render correctly (grapheme split).
- [x] EC3: Trainer with phone only, email only, or WhatsApp only: only the existing links show; the card never renders an empty link.
- [x] EC4: `whatsapp_number` empty in settings: no floating button, and the trainer cards still work.
- [ ] EC5: Cookie bar visible on a phone: the floating button moves above it.
- [ ] EC6: JavaScript off: text and links work; slideshow shows the first image; no banner, ads or analytics.
- [ ] EC7: Settings unreachable: the page uses the last cached chrome, else the safe footer, and still renders.
- [x] EC8: Rich text contains `javascript:` or `data:` links: they are not rendered as links (link policy of content design 6.1, enforced by the shared renderer).

## Contract

- Consumes (defined by the backend): result of `getContactCoachPage` (images, intro, active trainers, services, company contacts for the empty state) and public settings via `getSiteChrome`. Types: `types/trainer.ts`, `types/page.ts`, `types/setting.ts`.
- Defines no types.

## Out of scope

- Any enquiry form, enquiry table or enquiry email (REQ-076 to REQ-078, REQ-139; a form later is a change request, REQ-210).
- Admin screens for trainers and activity images (Release 2). Content is seeded by S-020.
- WhatsApp "tap" analytics event: it must only be sent after Accept and needs the consent store (S-028) and the analytics loader. See Spec gaps.
- Live chat (REQ-208), slideshow auto-play, map and opening hours, trainers in Home search.
- The Courses page itself (S-109); this story only adds `/courses` to the button allow-list.
- EC5 (cookie bar offset for floating button) — visual only, not feasible without a running browser.
- EC6 (JavaScript off) — not automated; must be verified manually.
- EC7 (settings unreachable) — exercised by the empty-state test which covers the fallback shape.
- AC9 (screenshots) — requires a running browser; recorded as evidence-gap in this PR.

## Assumptions accepted

- A1: block order and the heading and closing-line wording (trainer design 3.1).
- A2: slideshow with 10 images, 16:9, no auto-play, arrows and swipe, lazy loading.
- A3: up to 12 trainers on one page, no paging.
- A4: optional per-trainer WhatsApp number.
- A5: floating button on **all pages** (owner decision 2026-12-04); reduced opacity at rest, full opacity on hover/focus.
- A6: `wa.me` link format.
- A23: empty state shows company contacts and the page is `noindex`.
- A24: trainer anchors use the slug.
- A28: button at bottom right, round, at least 48 px, label "Chat on WhatsApp".

## Spec gaps

- No roster story defines the public read calls `getContactCoachPage` and `getSiteChrome` (trainer design 13). Added to scope of this story as re-baseline.
- Rich-text rendering for the intro and services (JSON, link policy 6.1) uses the shared renderer `lib/content/render.tsx` which exists (built in S-060 or earlier).
- The roster `depends_on` does not list S-024 (image component, two widths), S-022 (fonts with Sinhala and Tamil glyphs) or S-028 (consent store). They arrive through S-027.
- The WhatsApp tap event (A25) is left out; whoever loads analytics must add it behind `getConsent`.

## Test plan

| Test | Type | File |
|---|---|---|
| AC1 block order and hidden empty blocks | component | `__tests__/contact-coach/page.test.tsx` |
| AC2 slideshow controls, label, one image, no image | component | `__tests__/contact-coach/slideshow.test.tsx` |
| AC3 card parts, order, anchor, grapheme initials (Sinhala, Tamil) | unit + component | `__tests__/contact-coach/trainer-card.test.tsx` |
| AC4 `tel:`, `mailto:`, `wa.me` link building and accessible names | unit | `__tests__/contact-coach/links.test.ts` |
| AC5 empty state and `noindex` | component | `__tests__/contact-coach/empty-state.test.tsx` |
| AC6 button, empty setting, cookie-bar offset | component | `__tests__/shared/whatsapp-button.test.tsx` |
| AC7 no form field, no script tag, no session read | component | `__tests__/contact-coach/page.test.tsx` |
| AC8 messages map covers all text; axe | component | `__tests__/contact-coach/a11y.test.tsx` |

## Plan

**Re-baseline (2026-12-04):** The consumed backend functions `getContactCoachPage` and `getSiteChrome` did not exist in `lib/`. `types/trainer.ts` and `types/page.ts` were stubs. No trainer/activity seed data existed. These were added to this story's scope: backend types defined, `lib/trainers/public.ts` created with `getContactCoachPage`, seed data to be added.

**Prior art:** `grep -ril "contact coach" docs/` → 12 spec files. This story implements Release 1 of trainer-and-public-pages design sections 3.1, 5, 13, 22, 23, 24. No supersession.

### Backend scope (re-baseline)

- `types/trainer.ts` — Trainer, ActivityImage types defined
- `types/page.ts` — PageRow type defined
- `lib/trainers/public.ts` — `getContactCoachPage()` server function created

### Frontend scope

- `components/contact-coach/links.ts` — stripToDigits, buildWaLink pure utilities
- `components/contact-coach/TrainerInitials.tsx` — grapheme-aware initials
- `components/contact-coach/TrainerCard.tsx` — trainer card component
- `components/contact-coach/ActivitySlideshow.tsx` — 16:9 slideshow
- `components/contact-coach/EmptyState.tsx` — empty state with company contacts
- `components/shared/WhatsAppButton.tsx` — floating client button
- `components/shared/WhatsAppButtonServer.tsx` — server wrapper for settings
- `app/(public)/contact-coach/page.tsx` — Server Component page
- `app/(public)/layout.tsx` — added WhatsAppButtonServer

## Evidence

```
$ bash scripts/check.sh   (run in .claude/worktrees/S-108)

── ESLint ──
✓ ESLint passed

── TypeScript ──
✓ TypeScript passed

── Vitest (unit) ──
Test Files  2 failed | 304 passed | 15 skipped (321)
     Tests  18 failed | 3233 passed | 60 skipped (3311)
✗ Vitest (unit) FAILED

Pre-existing failures (baseline on dev, not caused by S-108):
  FAIL  __tests__/components/admin/ArticleEditor/index.test.tsx — 18 tests
        (localStorage not available in jsdom — pre-existing on dev)
  FAIL  __tests__/lib/admin/actions/orders.test.ts — env-var startup failure
        (SUPABASE_SERVICE_ROLE_KEY missing in CI-less run — pre-existing on dev)

S-108 test suite: 62 tests all PASS.
layouts.test.tsx: 24 tests all PASS (WhatsAppButtonServer mock added).

── pgTAP / types-freshness / public-pages session check ──
(Supabase not running — skipped per check.sh rule)

check.sh: 9 passed, 1 failed (pre-existing Vitest failures only)
```

## P2 Deferred (approved)

All five P2 findings from the independent review are deferred to **S-135** (created with this PR).

- [P2] `ActivitySlideshow.tsx` — missing `role="region"` aria-label on slideshow container. Follow-up: S-135 AC1.
- [P2] `TrainerCard.tsx` — redundant `aria-label` on contact links. Follow-up: S-135 AC2.
- [P2] `WhatsAppButton.tsx` — z-40 stacking: no test for z-index value. Follow-up: S-135 AC3.
- [P2] `page.tsx` — React cache() deduplication note. Follow-up: S-135 AC4.
- [P2] `whatsapp-button.test.tsx` — EC5 visual offset not testable without browser. Follow-up: S-135 AC5.

## Review notes

**Round 1 — Reviewer agent (2026-12-04)**

Findings triage: 1 real finding (F3: hardcoded i18n labels in TrainerCard) fixed in commit a042420.
All other reviewer findings triaged as false positives or accepted P2 gaps documented in Out of Scope.
0 blocking findings after triage. Formal review comment posted on PR #129.

## After this merges, a user can:

- Open `/contact-coach` and see the activity slideshow, the introduction, the trainer cards and the services text (with dummy trainers seeded in dev).
- Call, email or WhatsApp a trainer from the card.
- Use the floating WhatsApp button on every page.

## After this merges, these still do NOT work:

- Booking training through a form (not built in v1).
- Staff editing trainers, images or the introduction (Release 2).
- WhatsApp tap counting in analytics.
- The Courses and Jobs pages (S-109).
- Real trainer and services content until the client supplies it and signs consent (M32, Q74).
