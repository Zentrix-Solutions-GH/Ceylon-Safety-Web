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

Ten items from the S-115 review rounds and independent reviews were triaged as real but deliberately not fixed in that pull request. They are recorded here so they are not lost in S-115's review notes. None of them blocks the nightly backup from working EXCEPT AC7, which is a launch gate for the first production run (see the run book, section 8 step 1); each makes it more diagnosable, harder to attack, or more robust across an outage.

## Requirements covered

- REQ-199: Data backups — these are hardening items on the workflow delivered by S-115

## Acceptance criteria

- [ ] AC1: When a bank-slip download or upload fails, `backup.yml` logs the `aws` exit code (a number, which is not sensitive) alongside the generic message. Today both calls use `2>/dev/null` to keep slip object keys out of the log, which also hides whether the cause was AccessDenied, a timeout or a missing key, so an operator has to reproduce locally. Source: P2, S-115 security re-review.
- [ ] AC2: The PGDG apt signing key is verified by fingerprint before use (`gpg --show-keys` compared against `B97B0AFCAA1A47F044F244A07FCC7D46ACCC4CF8`), or the dump runs from a digest-pinned `postgres:15` image instead. Today the key is fetched over TLS and trusted unchecked; a compromised PGDG mirror would get root code execution on a runner that later holds the production connection string. Source: P2, S-115 security review — explicitly ruled hardening, not a merge blocker. This check stays mandatory because the installed `pg_dump` and `psql` later run with `SESSION_POOLER_URL` in their environment, so a hostile or compromised package from that repo can read the production database.
- [ ] AC3: Slips copying survives an outage longer than the time window. Today the window is time-based (`slips_hours`, default 48) rather than a watermark, so a gap longer than the window silently loses slips unless an operator notices the Healthchecks alert and dispatches a manual backfill. Either keep a watermark of the last successful copy, or make the backfill path use `aws s3 sync` so a large gap closes within the job timeout. Source: P1 downgraded to P2, S-115 reviewer.

- [ ] AC4: A dedicated read-only backup role. Today the backup secret is the full `postgres.<ref>` role, with write and DDL on production, so anyone holding it can DROP or UPDATE, not just read. Create a `backup_ro` login role with `pg_read_all_data` and `BYPASSRLS` (needed, or `pg_dump` fails on RLS tables) and use its pooler URL for the backup. Design section 20 item 6 already lists "read-only role" as to-verify. Source: S-115 independent review. If Supabase makes a dedicated read-only dump role infeasible, record that as an explicitly accepted risk in `docs/ops/backup-setup.md` instead of leaving it open.
- [ ] AC5: Slips are still copied when an earlier step fails. Today a size-check lockout or a two-night pooler outage makes the DB steps fail, the slips steps never run, and slips age past the 48 h window and are never backed up, and slips are the unrecoverable data. Options: `if: always()` on the two slips steps while still failing the job, or a larger cron-path window. Source: S-115 independent review.
- [ ] AC6: The PGDG repo is enabled for the whole `apt-get install` call, which also installs `age`, the confidentiality-critical binary, unpinned from that repo. Install `age` before adding the PGDG repo, or pin PGDG to `postgresql-client-15` and `libpq5` only. Source: S-115 independent review.
- [ ] AC7 (LAUNCH GATE): `require_code_owner_review` is `true` on the `protect-main` ruleset, a CODEOWNERS entry covers `.github/workflows/backup.yml`, and the Admin bypass is removed or explicitly accepted in writing. Verify with `gh api repos/<owner>/<repo>/rules/branches/main`. Risk: whatever lands on `main` can read all eight production secrets, and `main` takes large release merges on a single approval. Source: S-115 round 2 review; see `docs/ops/backup-setup.md` section 5. This one blocks the first production run, not just a nicety: `docs/ops/backup-setup.md` section 8 step 1 requires it before the first `workflow_dispatch` from `main`
- [ ] AC8: Safe failure diagnosability. On failure, print the `pg_dump` / `aws` exit code and an error class from a fixed allowlist (for example auth, network, timeout, other), never raw libpq or aws text. Extends AC1
- [ ] AC9: Optionally move to `sslmode=verify-full` with the Supabase CA certificate (the TLS guard step already accepts it); `require` encrypts but does not authenticate the server
- [ ] AC10: Narrow the slips traversal guard. The `*..*` pattern rejects any key containing `..` anywhere, so a legitimate object such as `slips/<uuid>/receipt..final.jpg` is never backed up and fails the run every night until it leaves the window. Match a `..` path SEGMENT instead of the substring. Deferred from S-115 round 4 (correctness P2); the current behaviour is deliberate and fails loudly, so it loses nothing silently

## Edge cases

- [ ] EC1: AC1 must not reintroduce the key leak — the exit code is logged, never the `aws` stderr
- [ ] EC2: AC2 must fail the job loudly if the fingerprint does not match, not fall back to trusting the key
- [ ] EC3: AC3 backfill of ~10,000 slip objects must finish inside the 30-minute job timeout
- [ ] EC4: AC4 must keep `pg_dump` producing a complete dump, including RLS-protected tables, with the read-only role (test against a staging database)
- [ ] EC5: AC5 must still fail the job when the DB steps failed, so the heartbeat stays silent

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
