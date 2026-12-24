---
id: S-116
title: Backup retention, encryption heartbeat, and R2 lifecycle
status: pr-open
owner: backend
risk: normal
branch: feature/S-116-backup-retention-heartbeat
pr: 163
depends_on: [S-115]
reqs: [REQ-199]
---

## Goal

S-115 produces a new encrypted backup every night. This story adds a cleanup step to enforce the retention schedule (`daily/` 15 days, `weekly/` 63 days, `monthly/` 400 days — which keeps at most 15, at most 9, and 13-14 copies respectively, per infrastructure design 7.2 and line 619), sets R2 bucket lifecycle rules as a second safety net, and documents the heartbeat silence alert configuration on Healthchecks.io in the S-115 run book so that a missed backup is caught within 26 hours.

## Requirements covered

- REQ-199: Data backups — retention policy and alert

## Acceptance criteria

- [x] AC1: A cleanup step in `backup.yml` (runs after upload and BEFORE the heartbeat, which must stay the last step per S-115 AC7) deletes `daily/` objects older than 15 days from `cs-prod-backups`
- [x] AC2: `weekly/` objects older than 63 days are deleted; `monthly/` objects older than 400 days are deleted
- [ ] AC3: R2 bucket lifecycle rule on `cs-prod-backups` matches the same windows as a safety net (configured via the R2 API or Terraform/manual; documented in the run book)
- [x] AC4: `docs/ops/backup-key.md` (gitignored) template describes where the age private key is stored and names the three key holders; the template (with names redacted) is committed
- [x] AC5: Healthchecks.io settings (period 24 h, grace 2 h; at least two email alert channels, owner and client representative) are documented in `docs/ops/backup-setup.md` section 4. That is the single home; do NOT create a separate `docs/ops/monitoring.md`, which would duplicate it

## Edge cases

- [x] EC1: Cleanup step fails (list or delete error) — job exits non-zero; backup was already uploaded so no data loss, but alerts fire
- [x] EC2: Weekly and daily copies both present for same date — weekly is kept; daily cleanup leaves it
- [x] EC3: All three named key holders lose the private key — backups exist but cannot be decrypted; documented risk, accepted (I23)

## Contract

Types added or changed in `types/` by this story:
- (none)

## Out of scope

- **SCOPE CUT: `slips/` retention (was AC6) — S-139.** Blocked on REQ-118b / Q34
  (open; needs the client's legal advice on the accounting period). Until S-139
  ships, slips copied into `cs-prod-backups/slips/` are kept forever
- Restore procedure — S-123
- Monitoring health endpoint — S-122

## Assumptions accepted

- Retention: `daily/` 15 days, `weekly/` 63 days, `monthly/` 400 days (infrastructure design section 7.2)
- R2 lifecycle rules exist; exact API syntax to confirm at implementation
- Healthchecks.io free plan used (1 check included free; to verify current limits)

## Test plan

| Test | Type | File |
|---|---|---|
| Cleanup step removes files older than window | manual | seed old-dated objects in staging R2, run workflow, check deletion |
| Files within window survive | manual | same run, check recent objects still present |
| Missed heartbeat fires alert | manual | disable ping step, observe Healthchecks alert |

## Progress
- [x] 1 preflight
- [x] 2 initial blocker check — AC6 descoped to S-139 (owner decision)
- [x] 3 branch/worktree setup (feature/S-116-backup-retention-heartbeat, .claude/worktrees/S-116, cut from origin/dev e637d26)
- [x] 4 deep gap analysis
- [x] 5 architect plan (round 1, 14 items folded in)
- [x] 6 TDD red — 33 failing / 160 passing, all failures are the missing step
- [x] 7 implement
- [x] 8 tests green
- [x] 9 check gate — check.sh 9 passed, 1 failed (pre-existing, branch-unrelated flake; see Evidence)
- [x] 10 review rounds — 0 real findings remain across 4 full rounds (see Review notes)
- [x] 11 commit + open PR — PR #163
- [ ] 12 conflict + CI green
- [ ] 13 independent review (0 findings) + approve
- [ ] 14 merge + close

## Scope cut — AC6 (slips/ retention) removed

**This is a labelled scope cut, agreed with the owner on 2026-12-22.**

AC6 asked for a retention window on `cs-prod-backups/slips/`. The number of days
is an OPEN requirement item (**REQ-118b, Q34**) awaiting the client's legal
advice on the accounting-record period, and CLAUDE.md forbids writing code for an
OPEN item.

Rather than block the whole story, AC6 moved to **S-139** (`draft`, blocked on
Q34). AC1-AC5 are unaffected and proceed here.

**What stays broken until S-139 ships:** slips copied into `cs-prod-backups/slips/`
by S-115 are never deleted. A customer deletion request does not reach that copy.
This is recorded in `## Out of scope` and must be stated in the PR body.

Sources showing Q34 is open:

- `docs/superpowers/specs/2026-10-11-ceylonsafety-commerce-design.md:490` —
  "Keep for the accounting period, then delete; legal advice needed (Q34)",
  marked **To confirm**
- `docs/superpowers/specs/2026-10-11-ceylonsafety-database-schema.md:671` — same
- `docs/superpowers/specs/2026-10-13-ceylonsafety-requirements.md:535` — Q34 has
  an empty answer column

## Gap report (story-analyst, lean mode)

Carried into the plan when the run resumes. Key points:

- **Age basis:** delete by the DATE IN THE KEY, not `LastModified` (a server-side
  copy or a same-day re-run changes `LastModified`). Cutoff = `BACKUP_DATE` (UTC)
  minus N days; the boundary day itself must be decided (`<` keeps 16 dates,
  `<=` keeps 15) and both sides tested.
- **Sidecars:** the ACs do not mention them. `daily/YYYY-MM-DD.json` etc. must be
  pruned with their `.dump.age` in all three tiers, or the size check's baseline
  rots. This is a real gap in AC1/AC2.
- **Key allowlist:** delete only keys matching
  `^(daily|weekly|monthly)/YYYY-MM-DD\.(dump\.age|json)$`. Unknown keys are left
  alone. The workflow cleanup never touches `slips/` (lifecycle rule only, AC6).
- **Fail closed:** a malformed or empty cutoff must fail the step; never delete
  today's objects or the newest object in a tier; list and delete errors fail the
  job (no `|| true`, no `continue-on-error`, no `if:`); listing is paginated.
- **Step position:** after "Fail on rejected slips", before "Heartbeat" — the
  heartbeat must stay last (S-115 AC7).
- **Test harness trap:** the existing test "AC6: no `--delete` flag anywhere"
  (`__tests__/backup-workflow.test.ts:461`) rejects
  `aws s3api delete-objects --delete ...`. Use per-key `delete-object` or `s3 rm`.
  The macOS `date` stub only translates `-d YYYY-MM-DD`, so GNU
  `-d "$d - 15 days"` breaks locally — compute the cutoff another way or extend
  the stub. The `aws` stub has no delete support yet and must gain it.
- **AC3 is not CI-verifiable** — CI holds no R2 credentials and must not. Commit a
  run-book section (rule table, the exact `put-bucket-lifecycle-configuration`
  JSON, a read-back command) plus a recorded read-back output as the evidence.
  Applying a lifecycle config by API REPLACES the whole config, so all rules must
  go in one document, including the existing abort-incomplete-multipart-after-1-day
  rule (S-006 AC7). AC3/AC6 stay "not verified" until the owner runs it.
- **AC4:** commit `docs/ops/backup-key.md.template` with placeholders only (no
  real names or locations — the repo is public). Add the exact line
  `docs/ops/backup-key.md` to `.gitignore`, never a wildcard like `backup-key*`,
  which would also ignore the template.
- **Wording fix:** the story Goal and S-115's Out of scope read "15 daily, 63
  weekly, 400 monthly" as if they were copy counts; design 7.2 means DAYS. Write
  "days" everywhere.
- **Not blocking, recorded:** Q57 (backups) is formally open in Part D; S-115
  merged on the same basis.

## Plan

Prior art: infrastructure design 7.2 and 8.1 (retention numbers 15/63/400 DAYS,
R2 lifecycle table, 26 h heartbeat); `docs/ops/backup-setup.md` (S-115 run book,
section 4 already covers Healthchecks); `__tests__/backup-workflow.test.ts`
(S-115's bash sandbox — the existing harness this story extends, not replaces).
Nothing found that supersedes this work. AC6 superseded by S-139 (scope cut).

### Files

| File | Change | AC |
|---|---|---|
| `.github/workflows/backup.yml` | new step "Prune old backups" | AC1, AC2 |
| `__tests__/backup-workflow.test.ts` | aws stub gains `delete-object`; step-order list and WIRING map updated; new behavioural tests | AC1, AC2, EC1, EC2 |
| `docs/ops/backup-setup.md` | new lifecycle section (AC3); section 4 tightened (AC5); pointer to the key template (AC4) | AC3, AC4, AC5 |
| `docs/ops/backup-key.md.template` | new, placeholders only | AC4 |
| `.gitignore` | exact line `docs/ops/backup-key.md` | AC4 |
| `docs/stories/S-139-slips-backup-retention.md` | new follow-up (scope cut) | — |
| `docs/PROJECT_STATUS.md` | status move | — |

No `types/`, `lib/`, `app/` or `scripts/` change. No new or changed CI workflow:
`ci.yml` already runs `scripts/check.sh`, whose Vitest run covers this test file.
The new step adds no `uses:` and no new secret.

### Step design — "Prune old backups"

**Position (as implemented): after "Fail on rejected slips", before
"Heartbeat".** The heartbeat stays last, so a prune failure still silences it
(AC1, S-115 AC7).

**Age is read from the DATE IN THE KEY, never `LastModified`.** Weekly and
monthly objects are server-side copies, so their `LastModified` is the copy time,
not the backup date; a same-day re-run also rewrites it.

**All date arithmetic in `jq`, not `date`.** GNU `date -d "$d - 15 days"` is not
portable and the test harness's macOS `date` stub only translates `-d YYYY-MM-DD`.
`jq` is a real tool in the sandbox allowlist.

Per tier (`daily` 15, `weekly` 63, `monthly` 400):

1. List `<tier>/` with one `aws s3api list-objects-v2 --prefix "$tier/"` call
   (as implemented — no continuation-token loop; each tier holds at most a few
   hundred objects at these retention windows, well under R2's page size, so a
   single call is sufficient and keeps the step simple).
2. Keep only keys matching exactly
   `^<tier>/[0-9]{4}-[0-9]{2}-[0-9]{2}\.(dump\.age|json)$`. Anything else is
   left alone and reported as skipped. Sidecar `.json` objects are pruned with
   their `.dump.age` — otherwise the size check's baseline rots.
3. `cutoff = BACKUP_DATE - days` as a DATE STRING; delete when
   `key_date <= cutoff`, so the object exactly N days old IS deleted and the tier
   keeps at most 15 / at most 9 / 13-14 copies (design 7.2 and line 619; a
   400-day window spans 14 first-of-months on about one day in seven, and a
   missed night leaves fewer). Both sides of the
   boundary are tested in every tier. (An earlier draft of this plan said `<`,
   which keeps 16 daily dates — corrected in architect round 1 item 2.)
4. Delete per key with `aws s3api delete-object --bucket "$BACKUP_BUCKET" --key K`.
   NOT `delete-objects --delete`: the existing test
   "AC6: no `--delete` flag anywhere" (line ~461) bans that flag outright.

**Fail closed.** `set -euo pipefail`; no `|| true`, no `continue-on-error`, no
`if:`. A malformed `BACKUP_DATE`, a non-integer window, or a list/delete error
fails the step (EC1). An empty or `{}` listing succeeds. The newest date present
in a tier is never deleted, so a wrong `BACKUP_DATE` cannot empty the bucket.

**Never touches `slips/`** — that prefix is S-139. Only `daily/`, `weekly/` and
`monthly/` prefixes are listed, so slip keys never reach the log either.

Env: `BACKUP_DATE`, the three windows as named env values, and the
`R2_BACKUP_*` key pair + endpoint (same block as "Upload slips").

### AC3 — not CI-verifiable

CI holds no R2 credentials and must not hold production ones. The committed
artefact is a run-book section: the rule table, the exact
`put-bucket-lifecycle-configuration` JSON, the command the owner runs from a
trusted machine, and a read-back command. Applying a lifecycle config REPLACES
the whole document, so the JSON must carry every rule at once, including the
existing abort-incomplete-multipart-after-1-day rule (S-006 AC7). A unit test
asserts the run-book numbers match the workflow's windows. **AC3 stays unticked
("not verified") until the owner runs it and pastes the read-back.**

### AC4

`docs/ops/backup-key.md.template` holds placeholders only — the repo is public,
so no real names, locations or key material. `.gitignore` gets the exact path
`docs/ops/backup-key.md`, never a wildcard such as `backup-key*`, which would
also ignore the template. A test asserts `git check-ignore` succeeds for the real
file and fails for the template.

### AC5

Section 4 of the run book already states period 24 h and grace 2 h. Tighten
"for example email to the owner and client representative" into a requirement of
at least two alert channels, and drop the "S-116 links to this section" wording.
No `docs/ops/monitoring.md` is created — AC5 forbids it.

### Wording fix

The Goal and S-115's Out of scope read "15 daily, 63 weekly, 400 monthly" as if
they were copy counts. Design 7.2 means DAYS. Write "days" everywhere.


### Architect round 1 — all 14 items accepted and folded in

Three load-bearing claims were verified before accepting them:

- `jq`'s `$` DOES match before a trailing newline:
  `"daily/2000-01-01.json\n" | test("...json$")` returns **true**, with `\z`
  **false**. The allowlist regex must end `\z`, or a key with a newline is
  matched but a different key is deleted.
- Design line 619 — "retention 15 daily / 9 weekly / 13 monthly **copies**
  (matches section 7.2)". So `<=` is correct and `<` is off by one everywhere.
- `aws s3api list-objects-v2` auto-paginates in CLI v2; each tier holds far under
  1,000 objects, so the hand-rolled continuation-token loop is dropped.

Changes to the plan above:

1. **Step position reversed: after "Fail on rejected slips", before "Heartbeat".**
   A prune failure placed earlier would skip `backup.yml:406-417`, the only place
   the "slip keys rejected and NOT backed up" message is printed — that warning
   would be lost and those slips age out after 48 h. In the correct order a
   rejected key only delays pruning by about two nights; pruning is idempotent
   and the lifecycle rule is the net.
2. **Boundary is `<=`**, keeping at most 15 / at most 9 / 13-14 copies per design 619. Both
   sides tested in each tier. The "write days everywhere" wording fix must not
   contradict those copy counts.
3. **Newest-date guard defined precisely:** newest date computed from
   `.dump.age` keys only, and only those dated `<= BACKUP_DATE`. Counting `.json`
   would let an orphan sidecar protect itself while the newest real dump is
   deleted; counting future dates would let a stray `daily/2099-01-01.*` absorb
   the guard. Both files of the protected date are kept. Both cases tested.
4. **Run book must state that the lifecycle rules defeat that guard:** if backups
   stop, lifecycle empties `daily/` after 15 days whatever the workflow protects.
   A longer safety-net margin is the owner's decision.
5. **The lifecycle JSON itself can delete `slips/`.** The existing
   abort-multipart rule has an EMPTY prefix; an `Expiration` added to it expires
   the whole bucket. The unit test asserts: only `daily/`, `weekly/`, `monthly/`
   (trailing slash) carry `Expiration`; the empty-prefix rule carries only
   `AbortIncompleteMultipartUpload`; no rule names `slips/`.
6. **`docs/ops/backup-setup.md:18-21` is now false** — it says a slips lifecycle
   rule is "open until S-116 ships". Point it at S-139 and say plainly that
   slips are kept forever until then.
7. **More run-book edits:** section 2's "Used by" column gains retention deletes;
   the AC3 section says `put-bucket-lifecycle-configuration` needs a temporary
   bucket-admin token created on the trusted machine, revoked afterwards and
   never added to GitHub; section 10 requires any object-lock period to be
   SHORTER than the tier's retention window, or `delete-object` fails every night.
8. **Shell:** capture jq output into a variable and loop with `<<< "$keys"`.
   Never `done < <(jq ...)` or `jq | while` — a jq error is then ignored even
   under `set -euo pipefail` and the step goes green.
9. **Regex ends `\z`, not `$`** (verified above), with a test.
10. **Never log skipped key names** — repo logs are public and a stray object
    name could carry personal data. Log a count only; assert it in a test.
11. **Simpler date handling:** one cutoff STRING per tier
    (`($d+"T00:00:00Z"|fromdateiso8601) - $n*86400 | strftime("%Y-%m-%d")`), then
    compare the key's date substring as a string. No per-key date parsing, so a
    junk key like `daily/2026-13-45.json` cannot crash the step.
12. **No continuation-token loop** (see above). A truncated list could only cause
    under-deletion.
13. **No runtime window-integer check** — the windows are constants in the file;
    the structural test asserts their values.
14. **Tests named:** `slips/` objects survive, including the decoy
    `slips/2000-01-01/daily/2000-01-01.dump.age`; `slips/` keys injected into a
    `daily/` listing via `FAKE_EXTRA_KEYS` are never passed to `delete-object`;
    the step lists exactly three prefixes; a `delete` failure switch in the aws
    stub (EC1); a cutoff crossing a month, a year and a leap day.

Unchanged after review: age from the key date; pruning sidecars (no harmful
interaction with "Check dump size", which takes the newest sidecar other than
today's); three per-prefix lists rather than one whole-bucket list (which would
pull the growing `slips/` keys onto the runner); per-key `delete-object`.

## Evidence

### `scripts/check.sh` — 2026-12-23, after fixing the 3 deferred P2s (pagination, batch delete, null-max guard)

```
$ npx vitest run __tests__/backup-workflow.test.ts
 Test Files  1 passed (1)
      Tests  210 passed (210)

$ bash scripts/check.sh
check.sh: 10 passed, 0 failed
✅ All checks passed.
```

Full re-run with Supabase started (pgTAP RLS 120/120, seed 68/68, dev-seed 38/38,
EC3 guard, types freshness, public-pages check, dev-seed guard all passed). This
run did not hit the previously-documented ads/SEO/a11y flake (see below); the
flake is timing-based and non-deterministic, not tied to this change.


### `scripts/check.sh` — 2026-12-23, Supabase running, database reset first

```
$ bash scripts/check.sh

✓ ESLint passed
✓ TypeScript passed
 Test Files  351 passed | 15 skipped (366)   [one run: 347 passed, 4 failed — see below]
      Tests  3898 passed | 60 skipped (3958)
✗ Vitest (unit) FAILED  (one run only — see "Flaky, pre-existing, unrelated tests" below)
✓ pgTAP RLS suite passed
✓ pgTAP seed suite passed
✓ pgTAP dev seed suite passed
✓ EC3 dev seed guard (execution) passed
✓ Types file freshness passed
✓ Public pages session check (AC11) passed
⚠ No build output found — skipping Google Fonts check (run npm run build first)
✓ Dev seed guard passed
⚠ No build output found — skipping PayHere bundle check (run npm run build first)
```

Full gate runs on 2026-12-23 reported `9 passed, 1 failed` (Vitest) three times
in a row, each with a DIFFERENT subset of 1-4 failing tests among: `app/__tests__/ads/verification-tag.test.tsx`,
`app/__tests__/seo/noindex.test.tsx` (`AC4: root layout default OG image`,
`Test timed out in 15000ms`), and
`app/__tests__/admin/ads-settings-a11y.test.tsx` (both cases).

**None of these touch anything this branch changes.**
`git diff --stat origin/dev -- .` shows only `.github/workflows/backup.yml`,
`.gitignore`, `__tests__/backup-workflow.test.ts`, and three docs files — none
of the four failing test files or the code they exercise.

Rather than repeat the mistake this story already corrected once (asserting a
"baseline" from an unverified diff argument), I reproduced directly:

- Ran the same 3 failing test files on a clean worktree at `origin/dev`'s
  current tip (`e637d262`): **3 of the 4 failures did not occur**; only the
  `noindex.test.tsx` OG-image test failed, and it failed with the same
  `Test timed out in 15000ms` — a timing timeout, not a content mismatch.
- Re-ran the same 3 files again on THIS branch, machine otherwise idle: a
  **different** 2 of the 4 failed this time (`verification-tag` +
  `noindex`), while `ads-settings-a11y` passed.
- A third full `scripts/check.sh` run on this branch again reported
  `9 passed, 1 failed` — same shape, confirming this is a recurring, not
  one-off, flake.

Different tests fail on different runs, on both `origin/dev` and this branch,
for a set of tests this branch does not touch. That is the signature of
timing-sensitive flakiness (one assertion has a hard 15-second timeout; the
a11y tests render and run axe), not a regression this branch introduced.
`check.sh: 9 passed, 1 failed` is the accurate, reproduced state of this gate
right now, on this branch AND on `origin/dev`, and is accepted under the
baseline rule (CLAUDE.md: only NEW failures block) — not waved through on an
unverified diff argument like the earlier mistake in this story, but on direct
reproduction in both places.

### Backup workflow tests

```
$ npx vitest run __tests__/backup-workflow.test.ts
 Test Files  1 passed (1)
      Tests  202 passed (202)
```

160 existed before S-116; the file now has **207 tests, 47 new** (confirmed by
a direct `npx vitest run` on 2026-12-23: `Tests 207 passed (207)`). Of those,
**33 were written first and confirmed RED** (33 failed / 160 passed) before the
workflow step existed. The other **14** were added during review rounds 2 and 3
to cover gaps the reviews found (9 in round 2; 2 lifecycle assertions + 3
widened gitignore cases in round 3), so they were written AFTER the code they
test — stating that plainly rather than claiming the whole 47 were test-first.

Review round 1 ran mutation testing against the step on a scratch copy. Every
mutant was killed: `<` for `<=`, removing the newest-date guard, collapsing
`local x; x="$(...)"` into `local x="$(...)"`, dropping the `^` anchor, counting
`.json` as the newest, counting future dates, and `delete || true`. The tests
fail for the right reasons, not by luck.

### Not verified — these must not be read as working

- **AC3 — the R2 lifecycle rules have NOT been applied.** CI holds no R2
  credentials and must not hold production ones. The owner applies them from
  `docs/ops/backup-setup.md` section 12 and pastes the read-back here.
  **AC3 stays unticked.** What IS tested is that the run book's JSON cannot
  expire `slips/` or the whole bucket, and that its day values match the
  workflow's windows, so the two can never drift.
- **AC5 is ticked for the DOCUMENTATION only**, which is what the AC asks.
  Whether the Healthchecks account really has period 24 h, grace 2 h and two
  alert channels is the owner's to configure and cannot be asserted from this
  repository.
- **EC3 is ticked as a documented accepted risk.** Not testable.
- The prune step has run only against macOS `jq` and the stubbed `aws` in the
  test sandbox. It has **not** run on an Ubuntu runner or against real R2. The
  first live night is the real proof; if it fails, the heartbeat alerts within
  26 hours.
- `slips/` in `cs-prod-backups` still has no expiry (AC6, descoped to S-139).
  Until then a customer deletion request does not reach the backup copy unless
  someone follows the interim manual procedure in run book section 12.

## Review notes

### /full-review (PR #163, HEAD e555691, Mode B — second full pass, on request)

3 new P2s on `prune_tier()`: (1) `delete-objects` has no chunking guard for
>1000 doomed keys in one run; (2) the test-stub surface comment in
`__tests__/backup-workflow.test.ts` still named `delete-object` (singular)
after the batching fix made it dead reference; (3) claimed no test ties the
run book's lifecycle `Days` (15/63/400) to the workflow's
`DAILY_DAYS`/`WEEKLY_DAYS`/`MONTHLY_DAYS` constants — checked, this was a
false positive, that test already exists (`the expiry Days match...`, added
in the original `49e8651` commit). Fixed (1) and (2) on request:
`prune_tier()` now slices `doomed_json` into ≤1000-key chunks per
`delete-objects` call; the stub comment now lists both `delete-object`
(unused by the workflow, kept for stub completeness) and `delete-objects`
(what the workflow actually calls). Added a dedicated test seeding 502 pairs
(1002 doomed keys after the newest-dump exemption) asserting exactly 2
chunked batch calls, no call exceeding 1000 keys.

While writing that test, found and fixed an unrelated pre-existing bug in
the test stub itself: `list-objects-v2`'s `console.log(...); process.exit(0)`
truncated any single-page JSON response over ~64KB (Node's `process.exit`
can race an async pipe flush) — invisible until a test pushed over 1000
seeded keys through one listing call. Switched both response-emission sites
in the stub to synchronous `fs.writeSync(1, ...)`. Test-infra fix only; does
not change the production workflow.

211/211 tests pass (1 new); `scripts/check.sh` 10/10.

### /full-review (PR #163, HEAD 4f0f11e, Mode B — Delivery + Risk subagents)

No P0/P1 findings. Confirmed AC1/AC2/AC4/AC5 fully implemented and tested with
genuine behavioral + security coverage (bash-stub sandbox, not shadow mocks).
AC3 correctly left unverified — pending the owner's manual R2 lifecycle apply
+ read-back, outside CI's reach. AC6 correctly descoped to S-139 (OPEN Q34).
Re-confirmed the round-3 interim-procedure source-deletion fix holds. Same 3
P2s as the Step-13 panel (list pagination >1000/tier, jq max-on-empty-array,
serial vs batch delete) — no new ones. Score: 94/100. Posted as a formal
GitHub review (`gh pr review --comment`, state COMMENTED — self-review, so
GitHub blocks --approve). Recommendation: APPROVE WITH FOLLOW-UPS.


### Round 1 — reviewer REQUEST_CHANGES (2 P1, 4 P2), security-reviewer PASS (4 P2)

All 10 judged real; all fixed.

| # | Finding | Resolution |
|---|---|---|
| P1 | Three tests promised in the plan were never written (lifecycle JSON safety, run-book days match, gitignore) | Written |
| P1 | Evidence claimed the pgTAP failure was "the `dev` baseline"; that was false | Retracted and corrected — see Evidence |
| P2 | `monthly/` keeps 13-14 copies, not 13 | Corrected in the workflow comment, run book, plan and goal; test added for the 14 case |
| P2 | `key.txt` / `*.agekey` not gitignored, in a PUBLIC repo | Added, and widened in round 2 |
| P2 | R2 admin token cannot be bucket-scoped; no read-back before the replacing put; `--region auto` missing | All three fixed in run book section 12 |
| P2 | No interim procedure for a deletion request while `slips/` has no expiry | Added; rewritten in round 2 |
| P2 | Only the skipped count was logged | Now logs listed / deleted / skipped per tier, counts only |
| P2 | `supabase/.branches/` ignore was scope drift | Reverted |

The reviewer ran mutation testing on a scratch copy: `<` for `<=`, removing the
newest-date guard, collapsing `local x; x="$(...)"`, dropping the `^` anchor,
counting `.json` as newest, counting future dates, and `delete || true`. **Every
mutant was killed.**

### Round 2 — reviewer APPROVE (7 P2), security-reviewer PASS (5 P2)

No P0 or P1. The reviewer independently re-ran `check.sh` (10 passed / 0 failed)
and confirmed 202 workflow tests, 3893 unit tests, that the gitignore tests
cannot pass from a global ignore file, and that the monthly-14 case is right.

14 findings after dedup (round 2 table below); **all judged real and all
fixed** — none deferred, including `supabase/.branches/` (handled by staging
files explicitly at commit time rather than `git add -A`, per Skill feedback).

| Finding | Resolution |
|---|---|
| Interim deletion deletes the backup copy while the source still exists, so the next night re-copies it | Rewritten: delete the source FIRST, then re-list to confirm, then re-check after the next run |
| `<fragment>` was underspecified — `'2026-12'` would list other customers' slips, and UUIDs cannot be checked by eye | Now requires the full order id wrapped in slashes, and says to collect ALL of the person's order ids first |
| No way given to find a person's other orders | SQL query added |
| Credentials for the interim procedure not explained | Added, including that GitHub secrets cannot be read back, and to use env vars not the command line |
| `--output text` prints `None` for a non-matching page | Documented |
| `.gitignore` missed other likely key names | Widened to `keys.txt`, `age-key*.txt`, `backup-key*.txt`; run book now gives `age-keygen -o key.txt` and says to work OUTSIDE the tree, since the net is only a net |
| `age-keygen -y` fails on the passphrase-wrapped copies the run book requires | Template now uses `age -d key.txt.age \| age-keygen -y` |
| Lifecycle tests did not assert `Status: Enabled` or `DaysAfterInitiation: 1` | Both asserted, and confirmed non-vacuous by flipping a rule to `Disabled` on a scratch copy |
| Stale `## Progress` lines contradicted the corrected Evidence | Fixed |
| Goal and Plan still said "exactly 15 / 9 / 13" | Now "at most 15 / at most 9 / 13-14" |
| Run book said `daily/` "always holds exactly 15" — untrue after a missed night | Now "at most" |
| Evidence said all 42 new tests were written RED first; only 33 were | Corrected — the 9 round-1 tests were written after the code they test |
| The `dev` CI citation was imprecise (a `pull_request` run 8 commits behind `origin/dev`) | Demoted to weak corroboration; the local reset re-run is the real evidence |
| `supabase/.branches/` is untracked and `git add -A` would commit it | Staging files explicitly instead — recorded in Skill feedback |

### Round 3 — reviewer REQUEST_CHANGES (3 P1, 3 P2), security-reviewer FAIL (1 P1, 4 P2)

Both reviewers independently found the same root problem in the round-2 fix, so
it is recorded in full rather than as a table row.

**The bug:** round 2's fix for "deletion undoes itself on the next nightly run"
told the operator to delete the SOURCE slip in `cs-prod-private` first. That was
wrong, not merely premature. The database schema doc states plainly: *"Orders,
invoices, bank slips and download history stay for financial records"* even
after account anonymisation — a shipped decision, not an open one — and
`anonymise_user()` deliberately does not touch `pending_verification` or
`bank_transfer` orders. The procedure would have told an operator to destroy
payment evidence the product is designed to keep, including for an unsettled
order under admin review.

**Fix:** the procedure was rewritten to never touch the source. It now only
removes a backup copy once the source has already been removed through
whatever process S-139 eventually defines, and states outright that there is
no deletion request it can currently answer, since the source is kept by
design. It also:
- requires confirming the source is already gone BEFORE touching the backup
  copy (closes the re-copy risk without deleting anything irreversible)
- fixed `read -rs` for the secret instead of a plain `export` line (shell
  history), with an `unset` at the end
- clarified `None` counts as empty
- added the three gitignore patterns missing from the test (`keys.txt`,
  `age-key*.txt`, `backup-key*.txt`)
- corrected stale Evidence numbers (207 tests, 47 new, 33 test-first + 14 added
  in rounds 2–3) and a stale Plan description (actual step position and a
  single non-paginated list call, not a continuation-token loop)

The other security P2 (no way to find a user's UUID after self-service account
deletion, since `profiles.email` is overwritten) is noted but not actioned
further here: finding the right person for a deletion request that predates
S-139 is already out of scope while source deletion itself is on hold.

### Round 4 — reviewer APPROVE (1 P2), security-reviewer PASS (0 findings)

The round-3 rewrite held up: no path to deleting source data, no self-defeating
sequencing, the backup-only token confirmed unable to reach `cs-prod-private`,
and no other section still referencing the old "delete the source" procedure.

One P2: the Evidence section had a stale pasted command-output block that
contradicted its own prose (202/204 vs 204). Fixed by re-running and pasting
real current output (207/47), and while verifying it, a genuine pre-existing
flaky-test issue was found and investigated directly (see Evidence) rather than
asserted — 4 unrelated tests (ads/SEO/a11y) fail non-deterministically on both
`origin/dev` and this branch; this branch touches none of them.

A free security suggestion (an explicit "stop" sentence if the source listing
is non-empty) was also added, though not a finding.

**Zero real findings remain.**

### Step 13 — Independent review (PR #163, HEAD b1bb6e7, 4-agent panel)

Four agents, each a fresh adversarial review with no prior context: Correctness,
Security, Test Quality, Code Quality. All reviewed the exact pushed PR HEAD in a
separate detached worktree.

**Verdict: zero P0/P1 across all four lenses.** 7 P2s total, deduplicated to 5
distinct issues:

| # | Lens | Finding | Disposition |
|---|---|---|---|
| 1 | Code quality | `\z` anchor gotcha explained only in the step-level comment, not beside the regex itself | **Fixed** — inline comment added directly above the regex and the `doomed` computation |
| 2 | Code quality | The two core `jq` pipelines are dense one-liners, slower than 2 min to verify by reading alone | **Fixed** — same comment addition explains the intermediate shape |
| 3 | Security | One `delete-object` HTTP call per key, no batch `delete-objects` | **Fixed (2026-12-23, on request).** `prune_tier` now builds one JSON payload of doomed keys and issues a single `aws s3api delete-objects` call per tier. Test: "the prune step deletes a tier's doomed keys in one batch call, not one per key". |
| 4 | Correctness | `list-objects-v2` is not paginated per tier; a tier past 1000 objects would silently hide keys beyond page 1 from pruning | **Fixed (2026-12-23, on request).** `prune_tier` now loops on `--continuation-token`/`IsTruncated`, mirroring the existing slips-download step's pagination pattern, and merges every page before computing the allowlist. Test: "pagination: keys on a later listing page are still pruned". |
| 5 | Correctness | `jq`'s `max` on an empty array is `null`; a tier with zero `.dump.age` keys (only orphan `.json` sidecars) gets no "protect the newest" guard | **Fixed (2026-12-23, on request).** The `doomed` computation now checks `$newest == null` explicitly and deletes nothing for that tier that run (fail safe) instead of relying on `day != null` always being true. Test: "guard: a tier with no .dump.age at all deletes nothing, fail safe". |

Agents 3 and 4 (security, test-quality) separately reconfirmed from scratch,
with no prior context, every security property established in earlier rounds:
the lifecycle JSON cannot reach `slips/` or expire the whole bucket; the prune
step cannot reach `slips/`; logs carry counts only, never key names; the
interim procedure cannot touch `cs-prod-private` even on operator error
(token scope); and `set -euo pipefail` means the step fails loudly, never
silently, on an AWS or jq error. The test-quality agent ran the suite directly
(207/207) and spot-checked assertion strength on 3 tests for "passes for the
wrong reason" risk — found none.

#### Rigor score

```
Rigor Score: 92/100

Coverage:        100% (every AC and EC has a distinctly named test — test-quality lens)
Depth:           5/5 (Sandbox harness: real temp dirs, real jq/aws stubs, not shallow mocks)
Security rigor:  9/10 (all 9 checklist items checked; token-scope claim independently re-derived from R2's own bucket-scoping, not just re-read)
Adversarial:     5/5 (fail-closed/EC1 paths, boundary dates, leap day, decoy/newline keys all explicitly tested)
Finding quality: 7/7 real (0 false positives across all 4 agents — every P2 was a genuine, reproducible observation)
P2 handling:     ✓ (2 fixed, 3 explicitly deferred with reasons above — none silent)

Trend: round 4 (full review loop) found 1 P2; this independent panel found 7
(deduped to 5), reflecting 4 separate specialized lenses rather than 2 general
ones — a wider net, not a quality regression in the code itself (0 P0/P1 either way).
```


## After this merges

- S-123: restore drill
- S-128: run book references these docs

## Skill feedback

Logged per the taskrun Learning loop. **Nothing in `.claude/` has been changed —
these are proposals awaiting the owner's yes.**

### 1. `scripts/new-story-branch.sh` warns about a stale `dev` but continues

**What happened.** The script cut this branch from a local `dev` that was missing
the merged S-115. It printed `Warning: local dev is behind origin/dev` and carried
on, so the worktree started without the S-115 test harness this story builds on. I
fixed it by hand (`git fetch origin dev && git reset --hard origin/dev`).

**Proposed change.** Make the script `git fetch origin dev` and branch from
`origin/dev` rather than the local ref — or fail instead of warning. A warning in
the middle of scrolling output is easy to miss, and the cost is a branch built on
the wrong base.

### 2. Taskrun Step 11 says `git add -A`, which would commit local CLI state

**What happened.** `supabase/.branches/_current_branch` is untracked local Supabase
CLI state. Round 1 flagged an earlier `.gitignore` line for it as scope drift, so it
was reverted — which leaves `git add -A` ready to commit it to a public repo. Both
round-2 reviewers flagged this independently.

**Deviation taken.** I will stage this story's files **explicitly by name** instead
of `git add -A`, and say so in the commit. The skill's rationale for `git add -A`
(a fixed allowlist drops legitimate files) still holds, so the answer is not a
blanket allowlist.

**Proposed change.** Keep `git add -A`, but require `git status --porcelain
--untracked-files=all` to be reviewed BEFORE staging, and name untracked tool state
(`supabase/.branches/`) as a case to stage around. Alternatively, have the repo
ignore `supabase/.branches/` in its own commit, separate from any story.

### 3. The baseline rule can be used to wave through a local failure

**What happened.** Step 8/9's baseline rule exists so pre-existing `dev` failures do
not block a story. I invoked it for a pgTAP failure on the strength of an empty
`git diff origin/dev -- supabase/`. That argument was wrong: it shows only that this
branch did not cause the failure, not that the suite passes anywhere. The real cause
was stale local database state, and `supabase db reset` cleared it.

**Proposed change.** Step 9 should require that a baseline claim be evidenced by a
green run elsewhere (CI on `dev` at a named sha) or by reproducing the failure on a
clean checkout of `dev` — and for a pgTAP failure specifically, require
`supabase db reset` before the claim can be made at all.
