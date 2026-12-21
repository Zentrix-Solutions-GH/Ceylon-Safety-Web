---
id: S-138
title: Backup workflow hardening follow-ups
status: draft
owner: backend
risk: normal
branch: ~
pr: ~
depends_on: [S-115]
reqs: [REQ-199]
---

## Goal

Three findings from the S-115 review rounds were triaged as real but deliberately not fixed in that pull request. They are recorded here so they are not lost in S-115's review notes. None of them blocks the nightly backup from working; each makes it more diagnosable, harder to attack, or more robust across an outage.

## Requirements covered

- REQ-199: Data backups — these are hardening items on the workflow delivered by S-115

## Acceptance criteria

- [ ] AC1: When a bank-slip download or upload fails, `backup.yml` logs the `aws` exit code (a number, which is not sensitive) alongside the generic message. Today both calls use `2>/dev/null` to keep slip object keys out of the log, which also hides whether the cause was AccessDenied, a timeout or a missing key, so an operator has to reproduce locally. Source: P2, S-115 security re-review.
- [ ] AC2: The PGDG apt signing key is verified by fingerprint before use (`gpg --show-keys` compared against `B97B0AFCAA1A47F044F244A07FCC7D46ACCC4CF8`), or the dump runs from a digest-pinned `postgres:15` image instead. Today the key is fetched over TLS and trusted unchecked; a compromised PGDG mirror would get root code execution on a runner that later holds the production connection string. Source: P2, S-115 security review — explicitly ruled hardening, not a merge blocker.
- [ ] AC3: Slips copying survives an outage longer than the time window. Today the window is time-based (`slips_hours`, default 48) rather than a watermark, so a gap longer than the window silently loses slips unless an operator notices the Healthchecks alert and dispatches a manual backfill. Either keep a watermark of the last successful copy, or make the backfill path use `aws s3 sync` so a large gap closes within the job timeout. Source: P1 downgraded to P2, S-115 reviewer.

## Edge cases

- [ ] EC1: AC1 must not reintroduce the key leak — the exit code is logged, never the `aws` stderr
- [ ] EC2: AC2 must fail the job loudly if the fingerprint does not match, not fall back to trusting the key
- [ ] EC3: AC3 backfill of ~10,000 slip objects must finish inside the 30-minute job timeout

## Out of scope

- Retention and lifecycle rules — S-116 (including the `slips/` prefix expiry added to S-116 AC6)
- Whether bank slips should be encrypted in the backups bucket — an owner decision raised in S-115, not a hardening item

## Test plan

| Test | Type | File |
|---|---|---|
| Slip copy failure logs an exit code and no key | unit | `__tests__/backup-workflow.test.ts` |
| Fingerprint mismatch fails the job | manual | `workflow_dispatch` in the `backup-test` environment |
| Backfill of a large slip set completes | manual | `backup-test` environment |

## Plan

<!-- Filled in by /taskrun -->

## Evidence

<!-- Paste scripts/check.sh output here -->

## Review notes

<!-- Filled in by review agents -->
