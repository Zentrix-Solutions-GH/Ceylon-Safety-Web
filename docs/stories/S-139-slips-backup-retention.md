---
id: S-139
title: Slip copy retention in the backup bucket
status: draft
owner: backend
risk: normal
branch: ~
pr: ~
depends_on: [S-115, S-116]
reqs: [REQ-199, REQ-118b]
---

## Goal

S-115 copies bank slips into `cs-prod-backups/slips/YYYY-MM-DD/` every night.
S-116 added expiry for `daily/`, `weekly/` and `monthly/`, but **not** for
`slips/` — that prefix has no retention window anywhere in the design, so copied
slips currently live forever.

This story sets that window once the owner has the answer to Q34.

## Why this is a separate story

Raised by the S-115 security review and carried as AC6 of S-116. S-116 descoped
it as a **labelled scope cut** (recorded in S-116 `## Out of scope`) because the
window is an OPEN requirement item and CLAUDE.md forbids writing code for one.

## BLOCKED — do not start

**Requirement REQ-118b, question Q34 — OPEN.** This story stays `draft` until the
owner supplies the number of days.

No document sets a slip retention period:

- `docs/superpowers/specs/2026-10-11-ceylonsafety-commerce-design.md:490` —
  "Retention of bank slips | Keep for the accounting period, then delete; legal
  advice needed (Q34)" — marked **To confirm**
- `docs/superpowers/specs/2026-10-11-ceylonsafety-database-schema.md:671` — same
- `docs/superpowers/specs/2026-10-13-ceylonsafety-requirements.md:535` — Q34 is
  in the open-questions table with an empty answer column
- Infrastructure design 7.2 — "slips deleted after the agreed period (Q72)";
  Q72 is answered but sets no period

The client should take legal advice on the accounting-record period. This is not
legal advice.

## Why it matters

- Slips are customers' financial personal data (REQ-154)
- A deletion request under the privacy policy does not reach the backup copy, so
  the copy outlives the deletion — the privacy policy says records are purged
- The slip window is independent of the dump windows: a 48 h copy window means
  one slip can land in two dated folders, so effective retention runs from the
  **last** copy, not the original upload

## Acceptance criteria

- [ ] AC1: An agreed retention window for `cs-prod-backups/slips/` is recorded in
      `docs/ops/backup-setup.md` with its source (owner decision or legal advice)
      and the date it was agreed
- [ ] AC2: An R2 lifecycle rule on the `slips/` prefix enforces that window;
      a read-back of the applied configuration is pasted in the run book as
      evidence. Applying a lifecycle config REPLACES the whole document, so the
      rule must be added to the existing one (daily 15 / weekly 63 / monthly 400
      / abort-incomplete-multipart 1 day), not applied alone
- [ ] AC3: The infrastructure design 7.2 "agreed period (Q72)" row and the
      commerce design retention row are updated with the number
- [ ] AC4: Q34's answer (or the interim assumption) is recorded in the
      requirements doc so no later story re-opens it
- [ ] AC5: If the window is shorter than the longest dump window (400 days), the
      run book states plainly that database dumps still hold slip METADATA for up
      to 400 days, so the slip file expiring does not erase every trace

## Edge cases

- [ ] EC1: A slip copied on two consecutive nights (48 h window) exists under two
      dated prefixes — retention runs from the later copy
- [ ] EC2: Window shorter than the restore-drill cadence — a drill could find
      slips already expired; the drill checklist must not assume they are there
- [ ] EC3: R2 object lock longer than the window would make expiry fail

## Out of scope

- Slip retention in the SOURCE bucket `cs-prod-private` — a separate rule, also
  waiting on Q34
- The `daily/`, `weekly/`, `monthly/` windows — done in S-116

## Test plan

| Test | Type | File |
|---|---|---|
| Lifecycle rule read-back matches the agreed window | manual | run book evidence |
| Run book number matches the lifecycle JSON | unit | `__tests__/backup-workflow.test.ts` |

## Plan

Prior art: raised by the S-115 security review; carried as S-116 AC6 and
descoped from it. Infrastructure design 7.2 (lifecycle table), commerce design
retention row, Q34 in the requirements doc. Nothing supersedes this story.

## Evidence

<!-- Paste the lifecycle read-back and check.sh output here -->
