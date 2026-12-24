---
id: S-115
title: Nightly backup workflow
status: in-progress
owner: backend
risk: normal
branch: feature/S-115-nightly-backup-workflow
pr: ~
depends_on: [S-005, S-006]
reqs: [REQ-199]
---

## Goal

The Supabase free plan has no automatic backups. This story writes the GitHub Actions workflow that runs `pg_dump` against the production database every night, encrypts the dump with `age`, and uploads it to the private `cs-prod-backups` R2 bucket. It also copies new bank-slip objects daily. Without this, a database incident means unrecoverable data loss.

## Requirements covered

- REQ-199: Data backups — confirmed requirement; "full database copy nightly" per infrastructure design section 8.1

## Acceptance criteria

- [ ] AC1: `.github/workflows/backup.yml` runs on a cron of `0 20 * * *` (01:30 Sri Lanka, 20:00 UTC) and on `workflow_dispatch`
- [ ] AC2: `pg_dump -Fc` uses the session pooler URL (`postgres.<project ref>:5432`) from a masked secret in the protected `backup` environment; the URL is never printed in logs
- [ ] AC3: The dump is validated with `pg_restore --list` before encrypting; if it fails, the job exits non-zero
- [ ] AC4: The dump is encrypted with `age -r "$BACKUP_PUBLIC_KEY"` producing `db.dump.age`
- [ ] AC5: File is uploaded to `cs-prod-backups/daily/YYYY-MM-DD.dump.age`; Sundays also to `weekly/YYYY-MM-DD.dump.age`; 1st of month also to `monthly/YYYY-MM-DD.dump.age`
- [ ] AC6: New objects under `slips/` prefix of `cs-prod-private` are copied to `cs-prod-backups/slips/YYYY-MM-DD/` in the same workflow run
- [ ] AC7: A heartbeat ping to `$HEALTHCHECKS_URL` (masked secret) is sent as the last step only if all earlier steps succeed
- [ ] AC8: `set -euo pipefail` is set; any pipe failure fails the job
- [ ] AC9: Third-party Actions are pinned to commit SHAs, not tag names
- [ ] AC10: Workflow triggers are restricted to the `backup` protected environment (production and backup secrets unavailable to PR workflows)

## Edge cases

- [ ] EC1: Session pooler unreachable — `pg_dump` exits non-zero, job fails, heartbeat not sent, Healthchecks alerts on silence
- [ ] EC2: Dump smaller than expected (truncated) — size sanity check (under 50% of the last backup) fails the job before encrypt/upload
- [ ] EC3: R2 upload failure — `aws s3 cp` exits non-zero, job fails, heartbeat not sent
- [ ] EC4: GitHub scheduled workflow disabled after 60 days of repo inactivity — heartbeat silence alert catches it

## Contract

Types added or changed in `types/` by this story:
- (none)

## Out of scope

- Retention/cleanup (keep 15 daily, 63 weekly, 400 monthly) — S-116
- Decryption and restore procedure — S-123
- Monitoring health endpoint — S-122
- Document file backups (client keeps masters per handover note) — by design, not in v1

## Assumptions accepted

- D5 (REQ-197, REQ-198): Supabase FREE plan; no automatic Supabase backups; our own nightly copy required
- I3, I13: Backup uses the session pooler (IPv4, port 5432); if it fails the IPv4 add-on is purchased
- I28: Bank slips copied daily (was weekly in earlier drafts)
- I23: Private age key held offline by three named people (owner, client rep, drill person); managed outside code
- Encryption uses `age`; public key in repo secret, private key offline

## Test plan

| Test | Type | File |
|---|---|---|
| Workflow runs on workflow_dispatch | manual | GitHub Actions UI |
| Dump validates with pg_restore --list | manual | run workflow_dispatch against staging DB |
| Encrypted file appears in cs-prod-backups | manual | check R2 after workflow_dispatch |
| Heartbeat fires on success | manual | check Healthchecks.io |
| Job fails and no heartbeat when DB URL is wrong | manual | `backup-test` environment only (throwaway secrets), never the production `backup` environment; dispatch with a wrong URL |
| slips/ objects copied | manual | upload a test slip, trigger workflow, check R2 |

## Progress
- [x] 1 preflight
- [x] 2 initial blocker check
- [x] 3 branch/worktree setup
- [x] 4 deep gap analysis
- [x] 5 architect plan
- [x] 6 TDD red
- [x] 7 implement
- [x] 8 tests green
- [x] 9 check gate (check.sh reports 1 failed: the pre-existing `dev` baseline pgTAP test 105, proven in Evidence; not a clean run)
- [x] 10 review rounds (round 1: 15 findings, all fixed; later rounds in Review notes)
- [ ] 11 commit + open PR
- [ ] 12 conflict + CI green
- [ ] 13 independent review (rounds 1 to 4 done, no P0/P1 at round 4; approve pending)
- [ ] 14 merge + close

## Plan

Prior art: searched `grep -ril "backup" docs/`. Found infrastructure design sections 7.2 and 8.1 (bucket layout, workflow pseudocode, size/checksum rule), file structure v8 (`.github/workflows/backup.yml` listed), S-006 (R2 setup — defers the backups-bucket keys to S-116), S-116 (retention), S-123 (restore drill). This story extends section 8.1 into a working workflow; it supersedes nothing.

Reviewed by story-analyst (SAFE TO PLAN, no OPEN blockers) and architect (round 1, 26 items — all accepted). Key decisions below.

### Files
- `.github/workflows/backup.yml` — replaces the TODO stub entirely (the stub carries a UTF-8 BOM, so the file is rewritten, not edited)
- `__tests__/backup-workflow.test.ts` — Vitest, alongside the existing `__tests__/workflows.test.ts`
- `docs/ops/backup-setup.md` — run book for the manual prerequisites
- `package.json`, `package-lock.json` — `yaml` added as a devDependency. The test needs a real YAML parser; `yaml` was already in the lockfile transitively (via tailwind), so no new package is pulled in, it is just declared instead of relied on by accident
- `docs/stories/S-116-backup-retention-heartbeat.md`, `docs/stories/S-138-backup-workflow-hardening.md` — follow-ups raised by the review rounds (retention ordering, `slips/` expiry, hardening items)
- this story file — progress and evidence

### Workflow shape
The workflow has 14 steps in one job. Why each exists:

1. `on: schedule: "0 20 * * *"` (= 01:30 Sri Lanka, not 02:00 — see Corrections) plus `workflow_dispatch` with inputs `skip_size_check` (bool, default false) and `slips_hours` (default 48).
2. Top-level `permissions: contents: read`; `concurrency: {group: backup, cancel-in-progress: false}`.
3. One job `backup`: `runs-on: ubuntu-latest`, `environment: backup`, `timeout-minutes: 30`, `defaults.run.shell: bash`, `set -euo pipefail` in every `run:`.
4. **No `uses:` anywhere** — no checkout, no third-party Actions. AC9 holds vacuously; the Vitest test enforces that any future `uses:` is a 40-char SHA.
5. The 14 steps, in order:
   1. **Install age and PostgreSQL client** — `age` and `postgresql-client-15` from PGDG apt. awscli v2 is preinstalled on ubuntu-latest, so it is not installed.
   2. **Assert PostgreSQL client 15** — installing `postgresql-client-15` does not make `pg_dump` version 15 (Ubuntu's `pg_wrapper` picks the newest client). Every tool is called by full path under `PG_BIN=/usr/lib/postgresql/15/bin` and this step fails if that binary is not 15, because a newer client's archive cannot be read by a PG15 `pg_restore`.
   3. **Compute dates and routing** — UTC date, weekly (day-of-week 7) and monthly (day 01) flags, written once to `GITHUB_OUTPUT` so tests can override them.
   4. **Check connection string TLS** — an `sslmode` inside the URI overrides `PGSSLMODE` in libpq, so a secret ending in `?sslmode=prefer` would send the database in plaintext. Fails unless sslmode is absent, `require`, `verify-ca` or `verify-full`; also rejects whitespace, `#` and `;` in the URL. Nothing from the URL is echoed.
   5. **Check server version** — `SHOW server_version_num` against the real production server (`supabase/config.toml` describes only the local stack); fails with an actionable message if the major is not 15. stderr goes to a file that is never printed.
   6. **Dump database** — `pg_dump -Fc "$SESSION_POOLER_URL" -f db.dump` with `PGCONNECT_TIMEOUT=30`. The secret reaches the step only through step-level `env:`. No `-v`, no `set -x`. Plain `-Fc` of the whole database, no `--schema` / `--no-owner` / `--no-privileges` (dump-time filtering would lose the `anon`/`authenticated` grants RLS depends on and drop the auth schema; ownership is stripped at restore time, noted for S-123).
   7. **Validate dump** — `pg_restore --list db.dump > /dev/null`. Proves the archive is readable, not that it restores (S-123).
   8. **Encrypt dump** — `age -r "$BACKUP_PUBLIC_KEY" -o db.dump.age db.dump`; the key must start with `age1`; assert non-empty; `rm -f db.dump`.
   9. **Check dump size** — read the newest `daily/*.json` sidecar (excluding today's own key); require new ciphertext bytes >= 50% of the previous run's **and** >= an absolute floor. No sidecar = first run, floor only. A list/read error fails the job. `skip_size_check` skips the ratio only, never the floor, and logs that it did. Success output carries no byte counts (public repo).
   10. **Upload and verify** — upload `daily/YYYY-MM-DD.dump.age`, verify with `head-object`, then write the sidecar `{age_bytes, sha256}` **after** the upload is verified, so a failed run never becomes the baseline. `weekly/` and `monthly/` are **server-side copies** of the verified daily object plus its sidecar, not re-uploads.
   11. **Download new slips** — objects under `slips/` of `cs-prod-private` modified within `slips_hours` are downloaded with the **slips read key** (a cross-bucket server-side copy is impossible with two keys). `slips_hours` must match `^(0|[1-9][0-9]*)(\.[0-9]+)?$`. Keys containing `..`, starting `slips//`, or containing a newline are NOT downloaded and do not fail this step: it writes `slips-rejected.txt` with counts only (never keys), so the same night's good slips are not discarded. aws stderr is dropped (`2>/dev/null`) because aws prints the object key on failure. A stale marker from an earlier run is deleted first.
   12. **Upload slips** — uploads the staged files to `cs-prod-backups/slips/YYYY-MM-DD/` with the **backup write key**. No `--delete`. Zero new objects exits 0 and logs only `Slips copied: yes|no`.
   13. **Fail on rejected slips** — after the safe slips are uploaded and before the heartbeat: fails the run if the marker exists, so a skipped slip (unrecoverable once the window moves on) silences the heartbeat.
   14. **Heartbeat** — last step, `curl -fsS -m 20 --retry 3 "$HEALTHCHECKS_URL"`, no `if:`, so it runs only when everything before it succeeded.
6. R2 env: `AWS_DEFAULT_REGION=auto`, `AWS_ENDPOINT_URL=https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com`, `AWS_PAGER=""`, `AWS_EC2_METADATA_DISABLED=true`, and `AWS_REQUEST_CHECKSUM_CALCULATION`/`AWS_RESPONSE_CHECKSUM_VALIDATION=when_required` (awscli v2 default checksums are rejected by R2).

### Secrets (all environment secrets of the protected `backup` environment)
`SESSION_POOLER_URL`, `BACKUP_PUBLIC_KEY`, `HEALTHCHECKS_URL`, `R2_ACCOUNT_ID`, `R2_BACKUP_ACCESS_KEY_ID`, `R2_BACKUP_SECRET_ACCESS_KEY`, `R2_SLIPS_ACCESS_KEY_ID`, `R2_SLIPS_SECRET_ACCESS_KEY`.

### Key scopes (recorded because design 7.2 left them "to verify")
R2 has no write-only token. The backup key is **Object Read & Write on `cs-prod-backups` only** — the size check needs List and Get. The slips key is **Object Read only on `cs-prod-private`**; R2 tokens cannot be prefix-limited, so it can read every private object. Design 7.2 already allows that fallback. Both are documented in the run book.

### Testing
The ACs that are structural (cron, dispatch, `environment: backup`, `permissions`, `set -euo pipefail` everywhere, no secret interpolated into a `run:` body, no `set -x`/`-v`, heartbeat last with no `if:`, SHA pinning) are asserted by parsing the YAML. The ACs that are *behaviour* (size check, daily/weekly/monthly routing, slips filter) are tested by extracting each step's `run:` text from the parsed YAML and **executing it under bash** against stub `aws`/`pg_dump`/`pg_restore`/`age`/`curl` shims on `PATH` and a fake bucket directory. Date and routing values are computed in one early step and passed on via `GITHUB_OUTPUT`, so tests can override them. Cases: no previous sidecar; under 50%; under the floor; list error; Sunday; the 1st; zero new slips; `skip_size_check`.

The manual rows in the Test plan remain the real evidence for AC2 and AC7 and for EC1/EC3/EC4. Negative tests and pre-merge runs use the separate `backup-test` environment with throwaway secrets (a staging database, its own bucket and R2 keys); the production `backup` environment is never edited or widened for testing. The positive production run is a `workflow_dispatch` from `main` after the release merge.

**Not covered by automated tests:** real `apt` install behaviour on a runner (the install step is only checked for its text), real R2 and pooler connectivity (all of `aws`, `pg_dump`, `psql`, `age` and `curl` are stubs), and the `backup` environment's branch policy (manual, per the run book). Everything else in the workflow is asserted structurally or executed under bash against stubs.

Bucket names (`cs-prod-backups`, `cs-prod-private`) are workflow-level constants. That is an accepted exception to the no-hardcoded-config rule, which is about application code, not CI workflow definitions.

### Re-baseline / added scope
- `docs/ops/backup-setup.md` was not in the original story. The workflow cannot run without manual prerequisites (bucket, two R2 keys, the `backup` environment and its branch restriction, the Healthchecks check, the age keypair and its three holders). Shipping the workflow without that list would be a producer nobody can switch on.
- The `skip_size_check` and `slips_hours` dispatch inputs are additions. Without `skip_size_check` a legitimate large deletion locks the backup out permanently: the job fails, no sidecar is written, and every later night compares against the same stale baseline.
- `S-006` should be in `depends_on` alongside `S-005`: the backups bucket and its keys are its territory, and S-006 deferred them to S-116, which depends on this story. Nothing creates them before S-115, so they are listed as manual prerequisites in the run book.

### Corrections to the story text
- AC1 said 02:00 Sri Lanka. 20:00 UTC is **01:30** Sri Lanka (UTC+5:30), which is what design 8.1 says. AC1 and the stub comment are corrected.
- Original plan step 1 said "install awscli" — it is preinstalled on ubuntu-latest.
- Original plan step 5 said the previous size is "stored as workflow output" — workflow outputs do not survive between runs. Replaced by the R2 sidecar.
- Original plan step 9 used `aws s3 sync --delete` — that would erase backed-up slips from the backup bucket as soon as the originals are purged under Q72, defeating the backup. Dropped.

### Notes for the owner (not blocking, no code change)
- **Bank slips are copied in plaintext.** AC6 and design 7.2 both specify a plain copy into `cs-prod-backups/slips/YYYY-MM-DD/`, so that is what is built. The architect's view is that these are personal financial documents and the day's slips would be better tarred and `age`-encrypted like the database dump. Both buckets are private, so this matches the originals' protection level — but if you want them encrypted, say so and it is a small change.
- **Egress, to verify.** Supabase free egress is 5 GB a month and the dump travels uncompressed over the pooler. At the design's 400 MB alert threshold a nightly dump would be roughly 12 GB a month. Needs a real measurement on the first run; a monthly check is in the run book.
- **The nightly will not fire from `dev`.** GitHub runs schedules only from the default branch (`main`), so the cron starts at the release merge. Until then it is tested by `workflow_dispatch`.
- `pg_restore --list` (AC3) proves the archive is readable, **not** that it restores. The real proof is the S-123 drill.

## Evidence

Gate run after the independent-review round-4 polish, with Supabase running so the pgTAP suites and the types-freshness check really executed. This is the output of the final commit on `feature/S-115-nightly-backup-workflow`.

```
$ bash scripts/check.sh
── ESLint ──
✓ ESLint passed
── TypeScript ──
✓ TypeScript passed
── Vitest (unit) ──
 Test Files  351 passed | 15 skipped (366)
      Tests  3850 passed | 60 skipped (3910)
✓ Vitest (unit) passed
── pgTAP RLS suite ──
# Failed test 105: "AC6e: superuser trigger blocks last-super-admin deletion"
  Failed test:  105
✗ pgTAP RLS suite FAILED
── pgTAP seed suite ──
✓ pgTAP seed suite passed
── pgTAP dev seed suite ──
✓ pgTAP dev seed suite passed
── EC3 dev seed guard (execution) ──
✓ EC3 dev seed guard (execution) passed
── Types file freshness ──
✓ Types file freshness passed
── Public pages session check (AC11) ──
check-public-pages: OK — checked 33 file(s), no violations.
✓ Public pages session check (AC11) passed
── Google Fonts check (AC5) ──
⚠ No build output found — skipping Google Fonts check (run npm run build first)
── Dev seed guard ──
✓ Dev seed guard passed
── PayHere secret bundle check (AC8/S-079) ──
⚠ No build output found — skipping PayHere bundle check (run npm run build first)
════════════════════════════════
  check.sh: 9 passed, 1 failed
════════════════════════════════
```

The one failure, pgTAP RLS test 105 ("AC6e: superuser trigger blocks last-super-admin deletion"), is a pre-existing `dev` baseline failure, not caused by this branch: `git diff --name-only dev -- supabase/ types/` returns no files, so this branch changes no SQL, no migration and no generated type. Under the baseline rule it is recorded, not fixed. Proof that it is not this branch: `supabase/tests/zz-schema-verification.test.sql`, which contains the failing test 105, is byte-identical to the copy on `origin/dev` (`git diff origin/dev -- supabase/tests/zz-schema-verification.test.sql` is empty), and `git diff --name-only origin/dev...HEAD -- supabase/ types/` returns zero files. An identical test file plus an identical schema means the failure cannot come from this branch.

The two ⚠ skips need a production build (`npm run build`) and are skipped on `dev` in the same way.

Targeted run of this story's tests:

```
$ npx vitest run __tests__/backup-workflow.test.ts
 Test Files  1 passed (1)
      Tests  159 passed (159)
```

History: red phase was 42 failed | 6 passed (48) against the TODO stub; 48 passed after the first green phase; 71 after review round 1; 73 after the independent review panel fixes; 103 after the first test-quality round; 122 after independent review round 2 (TLS guard, fail-on-skipped-slip, no-metrics-in-log); 141 after the round-2 test-quality round (full step-order assertion, upload size-mismatch, pg argv and success-path leak checks, trigger restriction, job wiring, PATH isolation); 156 after round 3 (TLS guard character rejection, slips rejected-but-not-discarded behaviour, failure-path diagnostics).

### Still to run before merge (manual, from the Test plan)
These cover AC2 and AC7 and EC1/EC3/EC4, which no local test can reach. They need the manual prerequisites in `docs/ops/backup-setup.md` to exist first:
- [ ] one real `workflow_dispatch` in the `backup-test` environment (staging database, throwaway secrets); the positive production run happens from `main` after the release merge
- [ ] a wrong-secret run in the `backup-test` environment: job fails, no heartbeat (never edit a production secret for this)
- [ ] Healthchecks shows the correct last ping
- [ ] grep the run log for the connection string and for "password" — expect no match
- [ ] a test slip uploaded, then copied by the workflow

## Review notes

Full mode (this story handles production database credentials and personal data). `contract-checker` was not run: `git diff --name-only dev -- types/` is empty, so there is no contract to check.

### Pre-PR panel, round 1 — reviewer REQUEST_CHANGES, security-reviewer FAIL

Fifteen findings were triaged real and all fifteen were fixed. The significant ones:

- **P0 — the dump would not have been PostgreSQL 15.** `/usr/bin/pg_dump` on Ubuntu is `pg_wrapper`, which picks the *newest* installed client, and ubuntu-latest already ships a newer one. Installing `postgresql-client-15` therefore would not have produced a PG15 archive, and a PG16 `-Fc` archive cannot be read by a PG15 `pg_restore` — the S-123 restore drill would have failed on a backup that looked healthy. Fixed with an explicit `PG_BIN=/usr/lib/postgresql/15/bin`, every tool called by full path, and an assertion step.
- **P1 — the pinned client major came from the wrong place.** `supabase/config.toml` describes the *local* stack, not production. Added a pre-dump `SHOW server_version_num` check that fails with an actionable message on a mismatch.
- **P1 — the database password could reach the log.** libpq echoes fragments of a mis-encoded connection string in its error text, and GitHub masks only the exact full secret value, never a fragment. The dump and version steps now send stderr to a file and print a fixed message; a structural test forbids ever reading those files back.
- **P1 — bank-slip object keys leaked on the failure path.** `aws s3 cp --only-show-errors` still prints `download failed: s3://.../slips/<order_id>/<slip_id>` when it fails. The original test passed only because the stub did not reproduce the real failure format. Fixed, and the stub now emits the real text so the test would catch a regression.
- **P1 — the run book's own test procedure was dangerous.** It told the operator to widen the production `backup` environment's branch policy to a feature branch (handing all eight production secrets to anyone with write access who pushes to it) and to put a wrong value into the production connection-string secret. Replaced with a separate `backup-test` environment.
- **P1 — no blast-radius documentation.** Added: the pooler URL is full read/write/DDL on production including `auth.users`; the slips key reads every private object, invoices and paid documents included; the backup key can delete every backup; age is unauthenticated, so the backup key alone can upload a forged dump and the same-bucket sha256 proves nothing.
- **P1 — copied slips would never expire.** S-116's retention windows cover only `daily/`, `weekly/` and `monthly/`, so slips copied into the backups bucket would live forever and break the Q72 purge. Recorded in the run book and added to S-116 as AC6.
- **P1 — the cron path was untested.** Every test passed `SKIP_SIZE_CHECK='false'`, so nothing proved the size check still runs on the schedule path, where `inputs.*` are empty. Tests added.
- **P2s fixed:** `skip_size_check` no longer skips the absolute floor; `BACKUP_PUBLIC_KEY` is checked to start with `age1`, so pasting the private key there fails early; the `LastModified` filter is tested against real awscli `+00:00` and microsecond forms, not just `toISOString()`; the weekly and monthly sidecar copies are asserted.

The developer ran a mutation check on the slips fix: removing `2>/dev/null` made three tests fail, as it should.

### Pre-PR panel, round 2 — reviewer APPROVE, security-reviewer PASS

Each round-1 finding was verified fixed. No new blocking findings. Test count went from 48 to 71.

### P2 deferred at pre-PR panel round 2 (with a follow-up story)

Three findings were triaged real but not fixed here. They are **S-138** (`docs/stories/S-138-backup-workflow-hardening.md`), created with this PR:

- aws exit code is not logged on a slip copy failure — diagnosability only; the job still fails correctly and no heartbeat is sent
- the PGDG signing key is not fingerprint-pinned — the security reviewer explicitly ruled this hardening, not a merge blocker
- the slips window is time-based, not a watermark, so an outage longer than 48 h needs a manual backfill — now a documented limitation in the run book

### Step 13 — independent review (four lenses; its own round numbering, 1 to 5)

Four lenses per round: correctness, security, quality, test adequacy. S-138 now holds ten ACs (AC1 to AC10) and five edge cases, so the "three findings deferred" above is the pre-PR panel count only; later rounds added the rest (code-owner review gate, read-only dump role, safe failure diagnosability, slips on earlier-step failure, PGDG install scoping, `verify-full`, and narrowing the slips traversal guard).

- **Round 1** (commit 8d816ad): findings on TLS, the traversal guard and test wiring, all fixed. Tests stood at 122 at the end of this round.
- **Round 2** (06521e1): `PGSSLMODE` was not a guard because an `sslmode` in the URI overrides it, so a "Check connection string TLS" step was added; a rejected slip key now fails the run; business metrics removed from the public log; 24 surviving mutants closed. Tests 122 to 141.
- **Round 3** (e294881): two round-2 fixes had over-rotated and were corrected, found independently by the correctness and security lenses. (a) Failing the slips step on a rejected key discarded the same night's good slips; it now writes a marker, uploads the safe files and fails in the separate "Fail on rejected slips" step before the heartbeat. (b) Removing all numeric logging went too far; counts are back on failure paths, the success path still prints none. The TLS guard also had two bypasses (`#` in the URL, multiline secret), now rejected. Tests 141 to 156.
- **Round 4** (886c23a): no P0 and no P1 from any of the four lenses. Security: zero findings at every level. Quality score 84, then 83, then 89 across the rounds. The test lens reported catching 56 of 61 mutations. Remaining small items were fixed in the final polish: `slips_hours` regex tightened so `048` is rejected by the step's own message, comment wording for the slips patterns, three surviving mutants pinned by new tests (stale marker, newline-only marker, no-digits on the first-run and override branches), the run book wording fixes, and this section. Tests 156 to 159.
- **Round 5** (886c23a, closing round, required because the rules call for a full re-review after any change): correctness no P0/P1 (one cosmetic pronoun nit); security zero findings at every level; quality 91/100 with one P1, the S-138 AC count in this section, fixed here; test lens re-ran the round-4 survivors. No code change.

Over-rejection of a harmless key such as `receipt..final.jpg` is deliberate (it fails loudly; under-rejecting would let a traversal through). Tracked for narrowing as S-138 AC10.

### Deliberated and rejected

- **A `if: github.ref == 'refs/heads/main'` job guard.** It would block the documented pre-merge `workflow_dispatch` test. The environment's deployment-branch policy is the designed control, and the run book now specifies it correctly as "Selected branches: main".
- **`permissions: {}` instead of `contents: read`.** Harmless on a job with no checkout; not a defect.
- **Encrypting the slips copy.** See the owner note in the Plan — this changes AC6 and design 7.2, so it is the owner's call, not ours.

## After this merges

- S-116: retention, cleanup step, heartbeat silence test
- S-123: restore drill (uses the backup produced here)
