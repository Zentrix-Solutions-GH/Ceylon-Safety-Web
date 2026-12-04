---
id: S-135
title: "Contact Coach — P2 accessibility and quality follow-ups"
status: ready
risk: normal
role: frontend
priority: low
depends_on: [S-108]
---

## Goal

Address the five P2 findings deferred from the S-108 Contact Coach PR review.
None of these blocked the merge, but they are real improvements worth making.

## P2 Deferred (approved from S-108 review, 2026-12-04)

| # | File | Finding |
|---|---|---|
| P2-1 | `components/contact-coach/ActivitySlideshow.tsx` | Slideshow container has no `role="region"` and `aria-label` — minor WCAG carousel landmark improvement |
| P2-2 | `components/contact-coach/TrainerCard.tsx` | Contact links duplicate `aria-label` and visible text — redundant ARIA, harmless but noisy |
| P2-3 | `components/shared/WhatsAppButton.tsx` | `z-40` stacking: no test verifies z-index; document that popup/modal layers must use `z-50`+ |
| P2-4 | `app/(public)/contact-coach/page.tsx` | React `cache()` deduplication between `generateMetadata` and page render — instrument under load to confirm single DB call |
| P2-5 | `app/__tests__/shared/whatsapp-button.test.tsx` | EC5 cookie-bar offset test only checks CSS string; visual movement not testable without a real browser — document in Out of Scope |

## Acceptance criteria

- [ ] AC1: `ActivitySlideshow` outer wrapper has `role="region"` and `aria-label` from `messages/en.ts` (new key `contact_coach.slideshow_region`).
- [ ] AC2: `TrainerCard` contact links (`tel:`, `mailto:`, `wa.me`) have no `aria-label` where visible text is already the accessible name; remove the redundant attribute.
- [ ] AC3: A comment in `WhatsAppButton.tsx` documents that the floating button uses `z-40` and that anything that must layer above it (modals, popups, cookie banners) must use `z-50`+.
- [ ] AC4: `page.tsx` has an inline comment explaining the `cache()` call and that Next.js App Router shares the async context between `generateMetadata` and the page component.
- [ ] AC5: EC5 visual limitation is recorded in `## Out of scope` of S-108 (or here) and in the PR body — "cookie-bar button lift is CSS-only; visual regression not automatable without a browser."

## Out of scope

- P2-4 performance instrumentation (logging call counts in production) is NOT in scope here — that belongs in an observability story.

## Notes

Source: S-108 independent review, rounds 2–3. All five are non-blocking quality/accessibility improvements.
