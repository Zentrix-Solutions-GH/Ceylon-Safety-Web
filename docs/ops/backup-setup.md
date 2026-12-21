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
`slips/` prefix. Nothing expires `slips/` in `cs-prod-backups` until S-116 adds
the rule, so copied slips would live forever and break the Q72 purge and
deletion-request rules. Object lock is covered in section 10.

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

It is held by three named people: the owner, the client representative, and the
person who runs the restore drill. Record who they are outside the repo. Losing
all three copies makes every backup unreadable.

`age-keygen` writes the private key as PLAINTEXT, and there are three copies.
Wrap each copy before storing it: `age -p -o key.txt.age key.txt` (passphrase
protected), or keep it on a hardware token or an encrypted offline volume. Do not
keep a copy in a password manager or folder that syncs to a cloud service. Delete
the plaintext `key.txt` after wrapping (deleting is not secure erasure; generate
the key on an encrypted volume where you can).

**Record the recipient string here.** The age public key is not a secret.
Write the full `age1...` recipient string in your offline record, next to the
holders' names. Anyone who can edit environment secrets can swap in their own
recipient with no git trail, and the workflow's `age1` prefix check cannot catch
that. The test-decrypt of the first dump (section 8 step 8) compares the private
key's `# public key:` line against this record. (The restore drill itself is
S-123.)

Consider encrypting to several recipients (`-r` once per holder, one key per
holder). That would allow revoking one holder's key going forward. The workflow
uses a single recipient today.

## 4. Healthchecks check

Create a check with period 24 hours and grace time 2 hours. Its ping URL goes
into `HEALTHCHECKS_URL` in section 6. Silence is the alert for a failed run (EC1,
EC3) and for GitHub disabling the schedule after 60 days of repo inactivity
(EC4). Add at least two alert channels (for example email to the owner and to the
client representative) so a single mailbox is not the only alert. Healthchecks
and its alerts are documented here and nowhere else; S-116 links to this section.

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
- The job must stay on GitHub-hosted runners. `db.dump` (the plaintext dump)
  survives an early failure on disk, which is harmless on an ephemeral runner and
  dangerous on a persistent self-hosted one.

**Gate: do not add any secret (section 6) until both read-only checks below
pass.** The default for a new environment is no branch restriction (the
`staging` environment had a null policy, open to any branch, on 2026-12-21), so this
step is what actually creates the protection. These two checks read the policy
directly and are true whichever workflow file a dispatch would run.

```
gh api repos/<owner>/<repo>/environments/backup --jq .deployment_branch_policy
# must show custom_branch_policies: true (and protected_branches: false)
gh api repos/<owner>/<repo>/environments/backup/deployment-branch-policies \
  --jq '.branch_policies[] | {name, type}'
# must list exactly one entry: name main, type branch (not tag)
```

If `.deployment_branch_policy` is null, or the policy list has any other name or
type "tag", fix the policy first.

NOT VERIFIED: whether `gh workflow run backup.yml --ref <feature-branch>`
dispatches the feature branch's copy of the workflow or the default branch's
copy (on 2026-12-21, read with `gh api`, `main` carried a stub). Nothing in this run
book depends on the answer. To find out for yourself, dispatch in the
`backup-test` environment (see "Testing safely") and run
`gh run view <run-id> --json headSha,workflowName,jobs`: if `headSha` equals the
branch tip and the job list matches the branch's file, `--ref` uses the branch's
version. Write down what you saw.

### Who can change what lands on `main`

Live state on 2026-12-21, read with `gh api` (the repository file listing, the
`protect-main` ruleset and the environment policies): there is no CODEOWNERS file, `protect-main` has
`require_code_owner_review: false`, and the repository Admin bypass is always on.
So today nothing special stops `.github/workflows/backup.yml` being widened by a
normal approved release merge, and `main` takes large release merges on a single
approval, while whatever lands on `main` can read all eight production secrets.

Required before the first production run:

- Add a CODEOWNERS entry for `.github/workflows/backup.yml` naming the backend
  owner (the owner decides the handle; it is not recorded here).
- Enable "Require review from Code Owners" on the `protect-main` ruleset, and
  either remove the Admin bypass or record explicitly that it is accepted.
- Verify, and keep the output with the run record:

```
gh api repos/<owner>/<repo>/rules/branches/main
# the pull_request rule must show require_code_owner_review: true
```

This is tracked as an acceptance criterion in S-138.

## 6. Environment secrets

| Secret | Value |
|---|---|
| `SESSION_POOLER_URL` | Supabase session pooler URL, user `postgres.<project ref>`, port 5432. Either omit `sslmode` or end with `?sslmode=require` (or `verify-full`, see below). The password inside the URL must be URL-encoded. |
| `BACKUP_PUBLIC_KEY` | age public key from section 3. The workflow rejects anything not starting with `age1`. |
| `HEALTHCHECKS_URL` | ping URL from section 4 |
| `R2_ACCOUNT_ID` | Cloudflare account id |
| `R2_BACKUP_ACCESS_KEY_ID` / `R2_BACKUP_SECRET_ACCESS_KEY` | backup key from section 2 |
| `R2_SLIPS_ACCESS_KEY_ID` / `R2_SLIPS_SECRET_ACCESS_KEY` | slips key from section 2 |

When creating each secret, do not paste a trailing newline (a common copy-paste
slip). The URL guards reject whitespace, so a trailing newline fails the run
loudly; that is correct, but easy to avoid.

TLS. libpq defaults to `sslmode=prefer`, which silently falls back to plaintext,
and this connection carries the entire database: password hashes, MFA secrets,
orders, and the pooler password itself. The workflow sets `PGSSLMODE=require` as
a default, but an `sslmode` written inside the URL OVERRIDES that variable. So
the step "Check connection string TLS" fails the run unless the URL has no
`sslmode` or sets `require`, `verify-ca` or `verify-full`. It rejects the whole URL if it contains
whitespace or a newline, `#` or `;` (libpq's URI parser does not treat `#` as a
fragment, and a multiline secret hides later lines from the guard). It also
rejects a percent-encoded query string and any non-URI connection string, and it
never prints any part of the URL. A password with special characters must be
percent-encoded, which never needs those characters.

`require` encrypts the connection but does not authenticate the server, so an
attacker in the network path can still present their own certificate and capture
the pooler password. `verify-full` with the Supabase CA certificate closes that.
It is NOT used today because it needs the CA file shipped to the runner
(`sslrootcert`) and the pooler certificate chain checked for the pooler host
name; the guard accepts it already, so switching later is a secret change plus
adding the CA file. Decision for the owner: accept `require` for launch, or take
`verify-full` before the first production run. GitHub-hosted runners reach
Supabase over the public internet, so the residual risk is real but needs a
network-path attacker.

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

1. CODEOWNERS and `protect-main` (section 5, "Who can change what lands on
   `main`") are done, and the `gh api repos/<owner>/<repo>/rules/branches/main`
   output showing `require_code_owner_review: true` is kept with the run record.
   This is a launch gate (S-138 AC7).
2. Before any production run, run the whole workflow once positively in the
   `backup-test` environment (see "Testing safely") and read the full log for
   leaked values. Logs of this repo are public, so inspect before production
   produces one. An admin can delete a leaked run log, but only after the fact.
3. Dispatch the workflow from `main`. It must pass every step.
4. `cs-prod-backups/daily/` has the `.dump.age` file and its `.json` sidecar.
5. Healthchecks shows a ping.
6. Search the run log for the connection string, "password" and any R2 key: no
   match.
7. A test slip uploaded to `cs-prod-private/slips/` appears under
   `cs-prod-backups/slips/YYYY-MM-DD/` on the next run.
8. **Test-decrypt the first real dump with the actual private key**, before
   relying on backups at all. The `age1` prefix check does not prove the public
   and private keys match; without this step S-123 would be the first time anyone
   finds out. Fetch the `.dump.age` with the backup key (this needs the network, so
   an offline machine is not possible), into a directory that is NOT cloud-synced.
   Stream it so no plaintext database ever touches disk:

   ```
   age -d -i <private-key-file> <file>.dump.age | pg_restore --list > /dev/null && echo OK
   ```

   Unwrap a passphrase-protected key first (`age -d key.txt.age > key.txt`) on an
   encrypted volume and delete it afterwards. Also check the key itself (the
   recipient cannot be read out of a `.age` file): the private key file's
   `# public key:` line must equal the `age1...` string in your offline record
   (section 3) and the value currently in the `BACKUP_PUBLIC_KEY` secret.
9. Look at the encrypted size. Set `MIN_BACKUP_BYTES` in the workflow from it
   (see section 9). This is a code change: it needs a pull request that reaches
   `main` (feature branch, `dev`, then a release merge), so the nightly keeps the
   conservative starting value until that merge.
10. Check Supabase egress for the day (see section 9).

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

  Do not type the keys on the command line (they land in shell history). Read
  them with the prompts below (they work in bash and zsh; do NOT use `read -p`,
  which means something else in zsh), and work in a temporary directory that is
  not cloud-synced:

  ```
  export AWS_ENDPOINT_URL=https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com
  export AWS_DEFAULT_REGION=auto
  export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
  export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
  work="$(mktemp -d)"; cd "$work"

  # Stage 1: download with the SLIPS read key
  printf "slips key id: "; read -rs AWS_ACCESS_KEY_ID; echo
  printf "slips secret: "; read -rs AWS_SECRET_ACCESS_KEY; echo
  export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
  aws s3 sync s3://cs-prod-private/slips/ ./slips-backfill/ --only-show-errors

  # Stage 2: upload with the BACKUP write key (never use --delete)
  printf "backup key id: "; read -rs AWS_ACCESS_KEY_ID; echo
  printf "backup secret: "; read -rs AWS_SECRET_ACCESS_KEY; echo
  aws s3 sync ./slips-backfill/ s3://cs-prod-backups/slips/<YYYY-MM-DD>/ --only-show-errors

  unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
  cd - && rm -rf "$work"
  ```

  These are personal financial documents. `rm -rf` is not secure deletion; use an
  encrypted volume for the working directory if that matters.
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
  secrets: a staging database, its own bucket and its own R2 keys.
  - Create it like `backup` (section 5), but with deployment branches set to
    "Selected branches" containing ONLY one throwaway test branch name (for
    example `backup-test-run`), type `branch`. Never `main`, never a wildcard.
    Check it with the same two `gh api` commands, using `backup-test` and that
    branch name.
  - On that test branch, copy `backup.yml` to `.github/workflows/backup-test.yml`,
    change `environment: backup` to `environment: backup-test`, remove the
    `schedule:` trigger and keep only `workflow_dispatch`. Point `BACKUP_BUCKET`
    and `SLIPS_BUCKET` at the throwaway buckets.
  - Dispatch it: `gh workflow run backup-test.yml --ref backup-test-run`, then
    `gh run watch`. If GitHub reports that the workflow cannot be found, it may
    need to exist on the default branch before it can be dispatched. NOT VERIFIED,
    and open: which `--ref` to use in that case, and how the `backup-test`
    branch policy (only the throwaway branch) would then admit a run that was
    dispatched from `main`. Settle this with the owner before relying on any
    fallback; do not widen the policy to make it work.
  - Production secrets are environment secrets and are not visible to
    `backup-test`. Still make sure no repository-level secret with a production
    name exists (section 5).
- The full positive run happens in `backup-test` first (section 8 step 2), so
  the log is inspected for leaks before any production log is public.
- OPTIONAL, only after the two read-only `gh api` checks in section 5 pass: after
  the release merge to `main`, an end-to-end refusal test can be run once:
  `gh workflow run backup.yml --ref <feature-branch>` should be REFUSED at the
  environment gate, with no step executing. It dispatches against PRODUCTION, so
  if the policy were wrong it would expose all eight production secrets to that
  branch. The two `gh api` checks already prove the policy; skip this if in doubt.
  If it is not refused, fix the branch policy before anything else.
- The first positive production run happens from `main` (section 8).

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

Response: follow the rotation table in "infra design section 10, Secrets and
configuration" and the incident basics in "infra design section 11, Security
operations", in
`docs/superpowers/specs/2026-10-17-ceylonsafety-infrastructure-operations-design.md`
(those numbers are sections of that design, not of this document).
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
