# Nightly backup: manual setup run book (S-115, REQ-199)

`.github/workflows/backup.yml` cannot run until everything below exists. None of
it can be created from code. Do the steps in order. Test as described in
"Testing safely" and never by loosening the production environment.

## 1. R2 bucket

Create a private bucket named `cs-prod-backups` in the same Cloudflare account
as `cs-prod-private`. No public access, no custom domain.

Required lifecycle rule (S-116 must implement, see section 9): expire objects
under the `slips/` prefix. Enable R2 object retention / bucket lock on the
`daily/`, `weekly/` and `monthly/` prefixes if available (see section 10).

## 2. Two R2 API tokens

R2 has no write-only token, and the size check needs List and Get, so:

| Token | Scope | Used by |
|---|---|---|
| Backup key | Object Read & Write on `cs-prod-backups` only | size check, upload, slips upload |
| Slips key | Object Read only on `cs-prod-private` | slips download only |

Deliberate deviation: infrastructure design 7.2 calls the backups key
write-only. This story needs Object Read & Write because the size check lists
and gets the previous sidecar. This is documented and accepted here.

R2 tokens cannot be limited to a prefix, so the slips key can read every object
in `cs-prod-private`, not just `slips/`. Design 7.2 allows this fallback. Never
give the slips key write access.

## 3. GitHub `backup` environment

Repo Settings, Environments, New environment named `backup`.

- Deployment branches: **Selected branches: `main`**. Do not choose "Protected
  branches only", because `dev` is protected and would be admitted.
- Required reviewers: NONE. A reviewer requirement would hold the scheduled run
  for approval forever and the nightly backup would never run.
- Add the secrets in section 4 as environment secrets. Same-repository pull
  request workflows CAN read repository-level secrets, so what protects these
  secrets is the deployment-branch policy, not the secret type. For that reason
  no repository-level or organisation-level secret with any of the same names may
  exist. Check Settings, Secrets and variables, Actions at both levels.
- Never widen this environment's branch policy (see "Testing safely").

## 4. Environment secrets

| Secret | Value |
|---|---|
| `SESSION_POOLER_URL` | Supabase session pooler URL, user `postgres.<project ref>`, port 5432. The password inside the URL must be URL-encoded. |
| `BACKUP_PUBLIC_KEY` | age public key (`age1...`). The workflow rejects anything else. |
| `HEALTHCHECKS_URL` | Healthchecks ping URL, see section 7 |
| `R2_ACCOUNT_ID` | Cloudflare account id |
| `R2_BACKUP_ACCESS_KEY_ID` / `R2_BACKUP_SECRET_ACCESS_KEY` | backup key |
| `R2_SLIPS_ACCESS_KEY_ID` / `R2_SLIPS_SECRET_ACCESS_KEY` | slips key |

## 5. PostgreSQL client and server version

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

## 6. age keypair (I23)

Generate offline with `age-keygen`, on a machine that is not a CI runner. Put
the public key in `BACKUP_PUBLIC_KEY`. The private key never touches GitHub, the
repo or any online service. It is held offline by three named people: the owner,
the client representative, and the person who runs the restore drill. Record who
they are outside the repo. Losing all three copies makes every backup
unreadable.

## 7. Healthchecks check

Create a check with period 24 hours and grace time 2 hours. Copy its ping URL
into `HEALTHCHECKS_URL`. Silence is the alert for a failed run (EC1, EC3) and for
GitHub disabling the schedule after 60 days of repo inactivity (EC4).

## 8. When the nightly starts

GitHub runs scheduled workflows only from the default branch. The cron starts
firing at the release merge to `main`.

## 9. Operating notes

- **MIN_BACKUP_BYTES** in the "Check dump size" step starts at a deliberately
  conservative 51200 (50 KB). A fresh Supabase auth+public dump may be only
  100-300 KB compressed. After the first real dump, set it from that size. The
  floor is always enforced, even with `skip_size_check`.
- **Size-check baseline.** The baseline is the newest sidecar in `daily/`. If a
  night fails before it writes its sidecar, the next comparison silently falls
  back to an older one. The check only looks one run back, so a gradual shrink
  (each night just over 50% of the last) can ratchet down without ever failing.
  Review the sizes in R2 monthly.
- **Egress.** Supabase free egress is 5 GB a month and the dump travels
  uncompressed over the pooler. At a 400 MB dump a nightly run is roughly 12 GB a
  month. To verify on the first real run, then check Supabase usage monthly.
- **If a legitimate large deletion trips the 50% check**, dispatch once with
  `skip_size_check` set to true. Otherwise no new baseline is ever written.
- **Slips retention gap (REQUIRED, S-116).** Nothing expires `slips/` in
  `cs-prod-backups`. The S-116 retention windows cover only `daily/`, `weekly/`
  and `monthly/`. Copied slips would live forever, which breaks the Q72 purge and
  deletion-request rules. S-116 must add a lifecycle expiry rule on the `slips/`
  prefix. Until it ships, this story leaves that gap open and it must not be
  forgotten.
- **Slips backfill and its limit.** The daily path copies each object with its
  own `aws` call and a time window (`slips_hours`, default 48). That is fine for
  a daily delta but would take hours for about 10,000 objects and exceed the
  30-minute job timeout. The first rollout, or any gap longer than `slips_hours`
  (a run of failed nights, or the 60-day schedule disable in EC4), needs a
  one-off manual `aws s3 sync` of `slips/` from `cs-prod-private` to
  `cs-prod-backups/slips/<date>/`, run from a trusted machine. The time window
  is not a watermark: after a long outage, slips created during the gap are
  silently never copied unless you backfill.
- Slips are copied in plaintext (design 7.2, AC6); both buckets are private.
  Whether to encrypt them is an open owner decision, not part of this story.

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
- Or test only from `main` after the merge, using `workflow_dispatch` against
  production with the real values, as a positive run only.

Positive checks after a run:

1. The encrypted file appears in `cs-prod-backups/daily/`, with its `.json`
   sidecar.
2. Healthchecks shows a ping.
3. A test slip uploaded to `cs-prod-private/slips/` appears under
   `cs-prod-backups/slips/YYYY-MM-DD/`.

## 10. If the runner, a key, or the age key is compromised

State of what each credential can do:

- **Pooler URL**: user `postgres.<ref>` has full read AND write/DDL on
  production, including `auth.users`. Treat a leak as a full database compromise.
- **Slips key**: reads every object in `cs-prod-private`. That is paid documents
  and invoices as well as bank slips, not just slips.
- **Backup key**: can overwrite and DELETE every backup, so sabotage is possible.
  Enable R2 object retention / bucket lock on `cs-prod-backups` (daily, weekly,
  monthly prefixes) so that a stolen key cannot erase history.
- **age is unauthenticated**: anyone holding the backup key can upload a
  validly-encrypted forged dump. The sha256 sidecar sits in the same bucket, so
  it proves nothing against someone with that key. Treat a restore from a
  period in which the backup key may have leaked as suspect until compared with
  an older, known-good copy.
- **A stolen age private key** decrypts every backup made with its public key,
  all history, including copies held elsewhere.

Response: follow the rotation table in section 10 and the incident basics in
section 11 of
`docs/superpowers/specs/2026-10-17-ceylonsafety-infrastructure-operations-design.md`
(database password, R2 keys, backup key pair). For the backup key pair, a new
pair is generated, the new public key goes into `BACKUP_PUBLIC_KEY`, and old
private keys are kept until the old copies expire (400 days). Rotate the leaked
secret first, then review the Actions run history for the `backup` environment.

## Note for S-123 (restore drill)

The dump is a plain `-Fc` of the whole database with ownership and grants kept.
Restore with `pg_restore --no-owner --no-privileges --clean --if-exists`, using
a PG15 `pg_restore`. Expect benign "already exists" and owner errors for
Supabase-managed objects. `pg_restore --list` in the workflow only proves the
archive is readable, not that it restores.
