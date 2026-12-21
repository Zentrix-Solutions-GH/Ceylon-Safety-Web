# Nightly backup: manual setup run book (S-115, REQ-199)

`.github/workflows/backup.yml` cannot run until the setup below exists. None of
it can be created from code.

- **Sections 1 to 8 are steps. Do them in order.**
- Sections 9 and later, and "Testing safely", are reference. They are not steps.

This repository is PUBLIC, so every Actions log line is world-readable and a
single leak is permanent. Never set `ACTIONS_STEP_DEBUG` (or
`ACTIONS_RUNNER_DEBUG`) on this repo.

## 1. R2 bucket

Create a private bucket named `cs-prod-backups` in the same Cloudflare account
as `cs-prod-private`. No public access, no custom domain.

Required lifecycle rule, open until S-116 ships: expire objects under the
`slips/` prefix (see section 9). Object lock is covered in section 10.

## 2. Two R2 API tokens

R2 has no write-only token, and the size check needs List and Get, so:

| Token | Scope | Used by |
|---|---|---|
| Backup key | Object Read & Write on `cs-prod-backups` only | size check, upload, slips upload |
| Slips key | Object Read only on `cs-prod-private` | slips download only |

Deliberate deviation: infrastructure design 7.2 calls the backups key
write-only. This story needs Object Read & Write because the size check lists
and gets the previous sidecar. This is documented and accepted.

R2 tokens cannot be limited to a prefix, so the slips key can read every object
in `cs-prod-private`, not just `slips/`. Design 7.2 allows this fallback. Never
give the slips key write access.

## 3. age keypair (I23)

Generate offline with `age-keygen`, on a machine that is not a CI runner. The
public key (`age1...`) goes into `BACKUP_PUBLIC_KEY` in section 6. The private
key never touches GitHub, the repo or any online service.

It is held offline by three named people: the owner, the client representative,
and the person who runs the restore drill. Record who they are outside the repo.
Losing all three copies makes every backup unreadable.

Consider encrypting to several recipients (`-r` once per holder, one key per
holder). That would allow revoking one holder's key going forward. The workflow
uses a single recipient today.

## 4. Healthchecks check

Create a check with period 24 hours and grace time 2 hours. Its ping URL goes
into `HEALTHCHECKS_URL` in section 6. Silence is the alert for a failed run (EC1,
EC3) and for GitHub disabling the schedule after 60 days of repo inactivity
(EC4). Alert settings live in this document; S-116 should link here rather than
duplicate them.

## 5. GitHub `backup` environment

Repo Settings, Environments, New environment named `backup`.

- Deployment branches: **Selected branches: `main`**. Do not choose "Protected
  branches only", because `dev` is protected and would be admitted.
- Required reviewers: NONE. A reviewer requirement would hold the scheduled run
  for approval forever and the nightly backup would never run.
- Secrets in section 6 are environment secrets. Same-repository pull request
  workflows CAN read repository-level secrets, so what protects these secrets is
  the deployment-branch policy, not the secret type. No repository-level or
  organisation-level secret with any of the same names may exist. Check Settings,
  Secrets and variables, Actions at both levels.
- Never widen this environment's branch policy (see "Testing safely").

Verify the protection after creating it. The default for a new environment is no
branch restriction (the `staging` environment currently has a null policy, open
to any branch), so this step is what actually creates the protection:

```
gh api repos/<owner>/<repo>/environments/backup --jq .deployment_branch_policy
# must show custom_branch_policies: true
gh api repos/<owner>/<repo>/environments/backup/deployment-branch-policies --jq '.branch_policies[].name'
# must list only: main
gh workflow run backup.yml --ref <feature-branch>
# must be REFUSED: the job is rejected at the environment gate and no step runs
```

If any step of the feature-branch run executes, stop and fix the policy before
adding secrets.

Also:

- Add a CODEOWNERS entry for `.github/workflows/backup.yml` naming the backend
  owner. Nothing else stops the workflow being widened once it is on `main`.
- The job must stay on GitHub-hosted runners. `db.dump` (the plaintext dump)
  survives an early failure on disk, which is harmless on an ephemeral runner and
  dangerous on a persistent self-hosted one.

## 6. Environment secrets

| Secret | Value |
|---|---|
| `SESSION_POOLER_URL` | Supabase session pooler URL, user `postgres.<project ref>`, port 5432, **ending in `?sslmode=require`**. The password inside the URL must be URL-encoded. |
| `BACKUP_PUBLIC_KEY` | age public key from section 3. The workflow rejects anything not starting with `age1`. |
| `HEALTHCHECKS_URL` | ping URL from section 4 |
| `R2_ACCOUNT_ID` | Cloudflare account id |
| `R2_BACKUP_ACCESS_KEY_ID` / `R2_BACKUP_SECRET_ACCESS_KEY` | backup key from section 2 |
| `R2_SLIPS_ACCESS_KEY_ID` / `R2_SLIPS_SECRET_ACCESS_KEY` | slips key from section 2 |

`sslmode=require` is mandatory in the URL. libpq defaults to `prefer`, which
silently falls back to plaintext if SSL is stripped, and this connection carries
the entire database: password hashes, MFA secrets, orders, and the pooler
password itself. The workflow also sets `PGSSLMODE=require` as a second guard.

## 7. PostgreSQL client and server version

`supabase/config.toml` describes the LOCAL stack, not production. The workflow
therefore does two checks on every run:

1. It installs `postgresql-client-15` and calls the tools by explicit path
   (`/usr/lib/postgresql/15/bin`, the `PG_BIN` variable). `/usr/bin/pg_dump` is a
   wrapper that picks the newest installed client, and ubuntu-latest already ships
   a newer one. A PG16 archive cannot be read by a PG15 `pg_restore`, which would
   break the S-123 restore drill. A step asserts `pg_dump --version` reports 15.
2. Before dumping, it runs `SHOW server_version_num` against production and fails
   with a clear message if the server major is not 15.

Before the first run, confirm production yourself: `show server_version;` in the
Supabase SQL editor. If Supabase upgrades the server, change
`postgresql-client-15` and `PG_BIN` in the workflow together.

## 8. First run checklist

The schedule runs only from the default branch (`main`), so the nightly starts at
the release merge. The first positive production run is a `workflow_dispatch`
from `main` after that merge.

1. Dispatch the workflow from `main`. It must pass every step.
2. `cs-prod-backups/daily/` has the `.dump.age` file and its `.json` sidecar.
3. Healthchecks shows a ping.
4. Search the run log for the connection string, "password" and any R2 key: no
   match.
5. A test slip uploaded to `cs-prod-private/slips/` appears under
   `cs-prod-backups/slips/YYYY-MM-DD/` on the next run.
6. **Test-decrypt the first real dump with the actual private key**, before
   relying on backups at all. On an offline machine: fetch the `.dump.age` with
   the backup key, run `age -d -i <private-key-file> -o test.dump <file>.dump.age`,
   then `pg_restore --list test.dump`, then delete `test.dump`. The `age1` prefix
   check does not prove the public and private keys match; without this step
   S-123 would be the first time anyone finds out.
7. Look at the encrypted size. Set `MIN_BACKUP_BYTES` in the workflow from it
   (see section 9).
8. Check Supabase egress for the day (see section 9).

---

# Reference (not steps)

## 9. Operating notes

- **`MIN_BACKUP_BYTES`** is set in the "Check dump size" step of the workflow,
  which is the only place the value lives. It starts deliberately conservative.
  A fresh Supabase auth+public dump may be only 100-300 KB compressed, so set the
  real value from the first actual dump. The floor is always enforced, even with
  `skip_size_check`.
- **Size-check baseline.** The baseline is the newest sidecar in `daily/`. If a
  night fails before it writes its sidecar, the next comparison silently falls
  back to an older one. The check only looks one run back, so a gradual shrink
  (each night just over 50% of the last) can ratchet down without ever failing.
  Review the sizes in R2 monthly.
- **Egress, to be verified on the first real run.** Supabase free egress is 5 GB
  a month and the dump travels uncompressed over the pooler. At a 400 MB dump a
  nightly run is roughly 12 GB a month. Measure the first run, then check Supabase
  usage monthly.
- **If a legitimate large deletion trips the 50% check**, dispatch once with
  `skip_size_check` set to true. Otherwise no new baseline is ever written.
- **Slips retention gap (REQUIRED, open until S-116 ships).** Nothing expires
  `slips/` in `cs-prod-backups`. The S-116 retention windows cover only `daily/`,
  `weekly/` and `monthly/`. Copied slips would live forever, which breaks the Q72
  purge and deletion-request rules. S-116 must add a lifecycle expiry rule on the
  `slips/` prefix.
- **Slips backfill and its limit.** The daily path copies each object with its
  own `aws` call and a time window (`slips_hours`, default 48). That is fine for
  a daily delta but would take hours for about 10,000 objects and exceed the
  30-minute job timeout. The first rollout, or any gap longer than `slips_hours`
  (a run of failed nights, or the 60-day schedule disable in EC4), needs a
  one-off manual backfill. The time window is not a watermark: after a long
  outage, slips created during the gap are silently never copied unless you
  backfill. `aws s3 sync` between the two buckets needs credentials for both and
  R2 cannot copy across buckets with two different keys, so it is two stages
  through a local directory, run from a trusted machine:

  ```
  export AWS_ENDPOINT_URL=https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com
  export AWS_DEFAULT_REGION=auto
  export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
  export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
  mkdir slips-backfill

  # Stage 1: download with the SLIPS read key
  AWS_ACCESS_KEY_ID=<slips key id> AWS_SECRET_ACCESS_KEY=<slips secret> \
    aws s3 sync s3://cs-prod-private/slips/ ./slips-backfill/ --only-show-errors

  # Stage 2: upload with the BACKUP write key (never use --delete)
  AWS_ACCESS_KEY_ID=<backup key id> AWS_SECRET_ACCESS_KEY=<backup secret> \
    aws s3 sync ./slips-backfill/ s3://cs-prod-backups/slips/<YYYY-MM-DD>/ --only-show-errors

  rm -rf slips-backfill   # these are personal financial documents
  ```
- Slips are copied in plaintext (design 7.2, AC6); both buckets are private.
  Whether to encrypt them is an open owner decision, not part of this story.
- Do not use R2 object lock on the `daily/` prefix without reading section 10's
  note on re-runs.

## 10. Backup bucket lock and same-day re-runs

Enabling R2 object retention / lock on `cs-prod-backups` is recommended (see the
compromise section below). It conflicts with same-day re-runs: the workflow
overwrites `daily/DATE.*` unconditionally, so a re-run after a partial failure
would fail on PutObject once a lock is enabled. Plan for this: either apply the
lock only to `weekly/` and `monthly/`, or accept that a failed night is retried
under a new date, or change the workflow to tolerate existing keys. Decide this
before turning the lock on.

## Testing safely

- Never put a wrong value into a production secret for a negative test. You
  could lose the real value.
- Never widen the production `backup` environment's branch policy to a feature
  branch. Anyone with write access could then run unreviewed workflow code that
  holds all eight production secrets.
- Pre-merge testing and negative tests (wrong pooler URL, failing upload, missing
  heartbeat) use a SEPARATE environment named `backup-test` with throwaway
  secrets: a staging database, its own bucket and its own R2 keys. Point a copy
  of the workflow at it from a test branch.
- The positive production run happens from `main` after the release merge
  (section 8).

## 11. If the runner, a key, or the age key is compromised

What each credential can do:

- **Pooler URL**: user `postgres.<ref>` has full read AND write/DDL on
  production, including `auth.users`. Treat a leak as a full database compromise.
- **Slips key**: reads every object in `cs-prod-private`. That is paid documents
  and invoices as well as bank slips, not just slips.
- **Backup key**: can overwrite and DELETE every backup, so sabotage is possible.
  Enable R2 object retention / bucket lock on `cs-prod-backups` (see section 10).
- **age is unauthenticated**: anyone holding the backup key can upload a
  validly-encrypted forged dump. The sha256 sidecar sits in the same bucket, so
  it proves nothing against someone with that key. Treat a restore from a period
  in which the backup key may have leaked as suspect until compared with an
  older, known-good copy.
- **A stolen age private key** decrypts every backup made with its public key.
  Rotation cannot fix backups already written: every existing copy, including
  any held elsewhere, stays readable by the thief until it expires.
- **The dump contents** include staff TOTP secrets in `auth.mfa_factors` and
  password hashes. If a dump may have been read, the response must include forced
  MFA re-enrolment for all staff, password resets, and Supabase JWT secret
  rotation, not only rotating the backup key.
- **`HEALTHCHECKS_URL`**: anyone with it can forge heartbeats and silence the
  failure alert, so a broken backup would look healthy. Rotate it if it leaks.
- Encrypting to several `-r` recipients (one key per holder) would allow
  revoking a holder going forward. It does not help backups already written.

Response: follow the rotation table in section 10 ("Secrets and configuration")
and the incident basics in section 11 ("Security operations") of the
infrastructure design,
`docs/superpowers/specs/2026-10-17-ceylonsafety-infrastructure-operations-design.md`
(note: that is section 10 of the infrastructure design, not of this document).
For the backup key pair: generate a new pair, put the new public key into
`BACKUP_PUBLIC_KEY`, and keep old private keys until the old copies expire (400
days). Rotate the leaked secret first, then review the Actions run history for
the `backup` environment.

## Note for S-123 (restore drill)

The dump is a plain `-Fc` of the whole database with ownership and grants kept.
Restore with `pg_restore --no-owner --no-privileges --clean --if-exists`, using
a PG15 `pg_restore`. Expect benign "already exists" and owner errors for
Supabase-managed objects. `pg_restore --list` in the workflow only proves the
archive is readable, not that it restores.
