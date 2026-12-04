---
id: S-134
title: Settings review follow-ups (S-107 deferred P2s)
status: draft
owner: backend
risk: normal
branch: feature/S-134-settings-review-followups
pr: ~
depends_on: [S-107, S-099]
reqs: []
---

## Goal

Non-blocking P2 findings deferred from the S-107 independent review round
(2026-12-03). Captured here so they are not lost. Triage and set `ready` when
prioritised.

## Acceptance criteria

- [ ] AC1: `loadSettingsGroups` in `lib/admin/actions/settings.ts` validates that
  the `values` object built from `site_settings` matches the declared
  `*GroupValues` shape before casting to `SettingGroupData`, instead of an
  unchecked `as` cast. A missing or misnamed DB column must not silently become
  an `undefined` field. (Source: contract-checker P2, S-107.)
- [ ] AC2: `lib/settings/save.ts` (S-099 code) no longer logs `actorId` (staff
  UUID) together with the settings group name on an audit-write failure — log a
  fixed string without the actor identity. (Source: security-reviewer P2, S-107.)

## Edge cases

- [ ] EC1: A `site_settings` row with a typo'd key (e.g. `counters_minvisible`)
  surfaces as a validation warning, not a silent `undefined`.

## Out of scope

- Any behaviour change to the settings UI or the permission tiers (S-107 covers those).

## Notes

Created automatically as a follow-up when closing S-107 (taskrun Step 14).
Both items are P2, non-blocking; `save.ts` is S-099-owned code surfaced during
the S-107 review.
