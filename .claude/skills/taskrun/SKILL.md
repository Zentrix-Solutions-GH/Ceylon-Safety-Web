---
name: taskrun
description: >
  Full-stack story runner for CeylonSafety. Orchestrated entirely by the
  project-manager agent. Supports both story-based (/taskrun S-###) and
  PR-based (/taskrun pr-###) entry. Automatically resumes from the current
  step. Runs frontend and backend agents in parallel when a story requires
  both. Never blocks on user input except for OPEN requirement blockers or
  high-risk plan approval.
allowed-tools:
  - Read
  - Edit
  - Write
  - Bash
  - Glob
  - Grep
  - Agent
---

# TaskRun — CeylonSafety Full-Stack Story Runner

Orchestrated by the **project-manager** agent from start to finish.
The project-manager spawns all other agents; it never delegates orchestration.

## Usage

```
/taskrun S-###          # run a story by story number
/taskrun pr-###         # resume from an open PR number
```

---

## Golden rules (read before every run)

These apply to EVERY step. They exist because real runs stalled or looped.

1. **Run everything in the FOREGROUND (blocking).** Never background
   `check.sh`, `vitest`, `tsc`, `gh run watch`, or `gh pr checks --watch`.
   Start the command, wait for the full output in the same turn, read it,
   then continue. A multi-minute command is fine — wait for it.
2. **Never yield mid-run.** Treat a story (ready → merged) as ONE continuous
   job. Do not hand control back after a single step, a passing check, or a
   review round. Only the three blockers in "Rules" justify stopping.
3. **Loop reviews until ZERO findings.** Do not stop at a round cap with
   findings still open (see Step 10/13).
4. **When something unexpected happens, use the Learning loop** (see the
   "Skill maintenance" section) — do not silently improvise past a situation
   the skill does not cover.

---

## Entry point resolution

**`/taskrun S-###`**
- Read `docs/stories/S-XXX.md`, then read its `## Progress` checklist to find
  the last completed step, and jump to the next one.

**`/taskrun pr-###`**
- Grep story files for the PR number: `grep -rl "pr: ###" docs/stories/`
- Identify the story, then read it + its `## Progress` and jump to the step.

---

## Agents

| Agent | Role |
|---|---|
| **project-manager** | Orchestrator — runs the whole pipeline, spawns all others |
| **story-analyst** | Reads story + design docs, returns gap report and blockers |
| **architect** | Reviews and refines the implementation plan (3-round loop with PM) |
| **frontend-developer** | Implements frontend-owned files and writes frontend tests |
| **backend-developer** | Implements backend-owned files and writes backend tests |
| **reviewer / security-reviewer / contract-checker** | Review agents (Step 10) |
| **independent reviewer** (full-review in a separate worktree) | Independent review; posts the formatted review comment that satisfies Review Guard (Step 13) |

Developer agents are **fresh spawns for the FIRST implementation** — the
project-manager writes a complete, self-contained brief for each one. Every
brief must tell the agent: run commands foreground, finish in one turn, return
the result as your final message.

**Reuse for fix rounds (token saving D):** for a round-2+ fix, do NOT spawn a
new developer — continue the SAME developer agent with `SendMessage`. It keeps
its warm prompt cache and the prior plan, so the fix is cheaper and better
informed. Fresh spawn only for the first implementation of a role.

### Model policy (keep it cheap — no Opus anywhere)

| Work | Model |
|---|---|
| Brainstorming step (Step 4) | `claude-sonnet-5` |
| project-manager, story-analyst, architect, developers, reviewer, security-reviewer | `claude-sonnet-4-6` |
| Mechanical / smallest work: contract-checker, test-log triage, status/format edits | `claude-haiku-4-5-20251001` |

Never use an Opus-tier model for taskrun. When a step is purely mechanical
(parsing, formatting, a type-compat check), prefer Haiku.

### Run mode & context (token saving C)

- **Default to LEAN mode:** story-analyst + one developer. Only escalate to
  FULL mode (add architect rounds + security-reviewer + contract-checker) for
  **SENSITIVE** stories (PayHere, auth, downloads, RLS, admin actions). Fewer
  agents = fewer independent context windows = fewer tokens.
- **Compact before every fan-out (hard gate):** the project-manager MUST run
  `/compact` right before the Step 6/7 implement fan-out and before the Step 10
  review fan-out — proactively, not reactively at the context limit.
- Parallelise the matching fan-out (spawn both developers in one message so the
  second shares the first's warm cache); keep dependent steps sequential.

---

## Progress tracking (for reliable resume)

The story file is the single source of truth for where the run is. Keep a
`## Progress` section in the story file as a machine-readable checklist and
tick each step the moment it completes:

```
## Progress
- [x] 1 preflight
- [x] 2 initial blocker check
- [x] 3 branch/worktree setup
- [ ] 4 deep gap analysis
- [ ] 5 architect plan
- [ ] 6 TDD red
- [ ] 7 implement
- [ ] 8 tests green
- [ ] 9 check gate
- [ ] 10 review rounds (0 findings)
- [ ] 11 commit + open PR
- [ ] 12 conflict + CI green
- [ ] 13 independent review (0 findings) + approve
- [ ] 14 merge + close
```

On resume, trust this checklist, not chat history. Update it as you go so a
fresh session (or a human poke after an interruption) can continue cleanly.

---

## Pipeline

### Step 1 — Project-manager: Preflight & status check

1. Read `docs/stories/S-XXX.md`. Determine status:
   - `draft` → "Story not ready. Mark it ready first." Stop.
   - `blocked` → "Story is blocked. Resolve open items first." Stop.
   - `in-progress` → Read `## Progress` to find the last completed step. Resume
     from the next step.
   - `pr-open` → Resume at Step 12/13 (CI + independent review). If every CI job
     except Review Guard is already green AND the independent approve is posted,
     go straight to Step 14.
   - `done` → "Story already done." Stop.
   - `ready` → Continue to Step 2.

2. Check open PRs to confirm no duplicate branch exists: `gh pr list --state open`
3. Check recently merged PRs: `gh pr list --state merged --limit 10`
4. Scan the codebase briefly for any existing partial implementation.
5. Determine story type: **draft**, **open**, or **done**.
6. Update story status to `in-progress`, create/refresh the `## Progress`
   checklist, and hand off to story-analyst.

---

### Step 2 — Story-analyst: Initial blocker check

Spawn `story-analyst` agent with:
```
Read docs/stories/S-XXX.md and all referenced design docs.
Check for blockers on:
- Backend implementation (missing specs, schema gaps)
- Frontend implementation (missing designs, missing component specs)
- Testing (unclear acceptance criteria, missing edge cases)
- Remaining OPEN requirement items (Q-numbers)
- Unclear decisions or conflicts between design docs
Report all blockers found. If none, state "SAFE TO PLAN".
```

- **BLOCKED**: Update story status to `blocked`. Show the developer exactly
  which blockers exist. Stop.
- **SAFE TO PLAN**: Pass the gap report back to project-manager. Continue.

---

### Step 3 — Project-manager: Branch setup

This step is **unconditional and self-verifying** — never skip it, never assume
the worktree already exists without checking.

1. Check for uncommitted changes: `git status`. If uncommitted changes exist on
   a non-dev branch, show them to the developer and stop until confirmed.
2. Create the branch + worktree in one command (pulls latest `dev` first,
   branches from it):
   ```bash
   scripts/new-story-branch.sh S-XXX
   ```
   This is the standard path — do not hand-roll `git worktree add` unless the
   script is unavailable. If the worktree/branch already exists (resume), reuse
   it instead of failing.
3. **Echo the mapping back as the first visible output:**
   `Story S-XXX → branch feature/S-XXX-short-title → worktree .claude/worktrees/S-XXX`
4. **Guard:** confirm you are NOT about to work in the main worktree. The main
   worktree stays on `dev`; all implementation runs inside the story worktree
   path. If the current directory is the main checkout on `dev`/`main`, refuse
   to proceed until you are in the story worktree.
5. One story per branch. If the developer asks to reuse a branch for a second
   story, surface that it breaks one-story-per-branch and confirm before doing so.

---

### Step 4 — Story-analyst: Deep gap analysis

Spawn `story-analyst` with the full brief:
```
Read docs/stories/S-XXX.md and all referenced design docs listed below.
Return a structured gap report:
1. Missing acceptance criteria
2. Edge cases not covered
3. Contradictions with design docs
4. OPEN Q-numbers that block coding
5. File-scope check (frontend vs backend ownership)
6. Dependency check: does a consumed story (e.g. a backend action this UI
   needs) actually EXIST and expose what this story assumes? Name the exact
   function/type/file. If it is missing, this is a re-baseline, not a blocker.
7. Verdict: SAFE TO PLAN or BLOCKED

Return COMPACT JSON, not prose (token saving B):
{ "gaps":[], "edge_cases":[], "contradictions":[],
  "blockers":[{"req":"","q":"","question":""}],
  "file_scope":{"frontend":[],"backend":[]},
  "missing_deps":[], "verdict":"SAFE TO PLAN|BLOCKED" }

Design docs to read: [list from story's Requirements covered section]
```

If **BLOCKED**: update status to `blocked`, stop, state the exact Q-number.

If a **dependency is missing** (a consumed producer does not exist): do not
stop. Add the missing piece to this story's scope, record it as a re-baseline
note in `## Plan`, and surface it later in the commit message and PR body so it
is not silent scope creep.

**CI check:** decide whether this story needs a NEW or CHANGED CI workflow
(`.github/workflows/`) — e.g. a new check type that must run on every PR, a new
`scripts/check.sh` step that must mirror in CI, or a new scheduled/cron job.
Most stories need none (existing `ci.yml` covers lint/typecheck/tests/db-tests/
audit/secret-scan). If one IS needed, treat it as a re-baseline, note it in
`## Plan`, and assign it to the **backend** role — `.github/` (CI / infra) is
backend-owned. Never let a required CI change be discovered at the finish line.

If **SAFE TO PLAN**: continue. Resolve any micro-questions before planning:
run `superpowers:brainstorming` if that skill is available. **Fallback** — if
`superpowers:brainstorming` is not installed (e.g. a teammate without the
superpowers plugin), do the equivalent inline: for each open micro-question,
list the realistic options with one-line pros/cons and pick the one that makes
the product strongest (not the easiest or smallest). Never skip the thinking
just because the skill is missing.

---

### Step 5 — Project-manager + Architect: Implementation plan (3 rounds)

Round 1 — PM drafts the plan: files to create/edit (grouped frontend/backend),
DB migrations, API endpoints and types, test files, step order with dependencies.

Round 2 — Spawn `architect` to review:
```
Review this implementation plan for story S-XXX.
Plan: [paste plan]
Check: correctness, missing steps, security concerns, over-engineering,
performance at 10,000 rows, alignment with design docs.
Return: suggested changes only. No praise. Be direct.
```

Round 3 — PM incorporates feedback; one more architect pass if needed.

**Early-exit:** run at MOST 3 architect rounds, but stop as soon as a round
returns zero blocking findings — do not burn rounds (or tokens) for the sake of
reaching 3. Even a single clean round is enough. Write the final plan in `## Plan`.

For **SENSITIVE** stories (PayHere, auth, downloads, RLS, admin): note that full
mode (security + contract agents) runs at Step 10.

For `risk: high`: show the plan to the developer and wait for approval before
coding. For `risk: normal`: proceed immediately.

---

### Step 6 — Developers: Write failing tests first (TDD)

Spawn `frontend-developer` and/or `backend-developer` (both in parallel if the
story needs both).

**Brief for backend-developer:**
```
Story: docs/stories/S-XXX.md
Task: Write failing tests ONLY. No implementation code yet.
Owned paths: app/api/, lib/, middleware.ts, supabase/, types/
Test locations: __tests__/ beside the feature, supabase/tests/ for RLS
Required coverage:
- Every acceptance criterion: at least one test
- Every edge case: at least one test
- Every route/action: unauthenticated (401), wrong role (403),
  validation failure, happy path
Run: npx vitest run (FOREGROUND). Tests must FAIL now. Confirm they fail.
Finish in one turn; return paths of the test files you wrote.
Implementation plan: [paste relevant backend section from ## Plan]
```

**Brief for frontend-developer:** same shape; owned paths
`app/(public)/ app/(auth)/ app/(customer)/ app/admin/ (UI) components/ hooks/`;
coverage = component render, user interaction, error state, each AC and edge
case. If the story's test plan lists e2e/Playwright, write those specs too.

Collect outputs from both agents. PM verifies tests are red.

---

### Step 7 — Developers: Implement

Confirm tests are red, then spawn developer agents to implement.

**Brief for backend-developer:**
```
Story: docs/stories/S-XXX.md
Task: Write the code that makes the failing tests pass.
Owned paths: app/api/, lib/, middleware.ts, supabase/, types/
Tests already written in: [test file paths from Step 6]
Run tests after each logical change: npx vitest run (FOREGROUND).
Do not touch frontend files. If a frontend change is needed, write a note.
Finish in one turn.
Implementation plan: [paste backend section]   Design docs: [list]
```

**Brief for frontend-developer:** same; UI strings must come from
`messages/en.ts` via `t("key")` (add keys first); do not touch backend files.

After both return, PM reviews combined output for correctness and alignment.
Re-assign any incomplete/misaligned part to the responsible developer.

---

### Step 8 — Project-manager: Tests green

```bash
npx vitest run     # FOREGROUND — wait for full output
```

**Baseline rule:** `dev` itself has some pre-existing failing tests. You own
only tests related to THIS story. Before blocking on a failure, decide: is it
NEW (caused by this branch) or pre-existing on `dev`? Only new failures block;
record pre-existing ones as "unchanged from dev baseline" and do NOT try to fix
unrelated baseline failures (that is scope creep and loops forever).

For new failures: identify the owning role and re-spawn that developer with a
targeted fix brief. Continue until all story tests pass. If the story's test
plan lists e2e/Playwright, run them too (or declare e2e out of scope in
`## Out of scope` AND the PR body — never silently drop listed coverage).

If a test cannot pass without changing the design, note it in `## Out of scope`
and inform the developer.

**Demo-data check (vertical slice must be observable):** if the story renders a
data-driven page (a list, a detail view, settings values, etc.), confirm there
is a seed path so the page actually shows something — a migration seed, a
documented seed script, or sample rows. If none exists, the slice is not truly
observable end-to-end; add a seed path or record the gap in `## Out of scope`
and the PR body. Never claim a data page "works" when it only renders empty.

---

### Step 9 — Project-manager: Check gate

```bash
bash scripts/check.sh    # FOREGROUND — wait for full output
```

**Supabase for backend / sensitive stories:** `check.sh` SKIPS the pgTAP
RLS/seed tests and the types-freshness check when Supabase is not running —
so RLS is never actually verified (a false green for any story adding a table,
view, or RLS policy). For `backend`-owned or `sensitive` stories, run
`supabase start` (foreground) first so pgTAP actually executes, then run
`check.sh`. Record in `## Evidence` whether pgTAP ran or was skipped.

Baseline rule from Step 8 applies: only NEW lint/type/test failures block;
pre-existing `dev`-baseline failures are recorded, not fixed.

If a real check fails, identify the owning role and re-spawn that developer to
fix, then re-run `check.sh` (foreground). Paste the final output in `## Evidence`.

---

### Step 10 — Review agents (loop until ZERO findings)

Spawn `reviewer`:
```
Story: docs/stories/S-XXX.md
Branch: feature/S-XXX-short-title
Run a full adversarial review against the story criteria.
Use docs/review-template.md as the review structure.
Return COMPACT JSON, not prose (token saving B):
{ "findings":[{"severity":"P0|P1|P2","file":"","line":0,"summary":"","repro":""}],
  "verdict":"APPROVE|REQUEST_CHANGES" }
```

For **SENSITIVE** stories: also spawn `security-reviewer` and `contract-checker`
**in parallel** with the reviewer.

**Fix loop — repeat until a full review pass returns ZERO real findings:**
1. Collect all findings. For each, judge: is it real and reproducible? Drop
   false positives (record why).
2. Fix every real P0/P1/P2 — assign to the responsible developer agent.
3. Re-run `scripts/check.sh` (foreground).
4. Re-run the **FULL** review set again (not just the agent that complained) —
   a fix can introduce a new problem another reviewer would catch.
5. If the full set returns zero real findings → done. Otherwise loop.

Record each round in `## Review notes` (round number, findings, resolution).
Soft safety bound: if findings are still appearing after ~6 rounds with no
convergence, that signals a design problem — surface it to the human (this is
the Learning loop), do not just mark `blocked` silently.

---

### Step 11 — Project-manager: Commit and open PR (draft)

If no PR exists yet:

```bash
git status                     # review first — no secrets, no .env files
git add -A                     # stage everything in the worktree, then verify
git status                     # confirm the staged set is exactly this story
git commit -m "feat(S-XXX): short description

<mention any re-baseline / new scope added during the run>

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
git push -u origin feature/S-XXX-short-title
gh pr create \
  --base dev \
  --draft \
  --title "S-XXX: [story title]" \
  --body "$(cat <<'EOF'
## After this merges, a user can:
[concrete observable actions]

## After this merges, these still do NOT work:
[what this PR does not enable]

## Re-baseline / extra scope (if any)
[anything added beyond the original story; omit if none]

Closes S-XXX. See docs/stories/S-XXX.md for details.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

`git add -A` is intentional: a fixed path allowlist drops legitimate files
(docs/stories, .claude/, e2e/, config). Review `git status` before AND after
staging; never commit secrets or `.env`.

PR opens as **draft** until CI passes.

---

### Step 12 — Project-manager: Conflict and CI check

1. Check for merge conflicts:
   ```bash
   git fetch origin dev && git merge-base --is-ancestor origin/dev HEAD
   ```
   If the branch is behind or conflicts exist, resolve them with a **merge, not
   a rebase** (the branch is shared / pushed):
   ```bash
   git merge origin/dev      # resolve conflicts in place
   git diff --check          # confirm no leftover conflict markers
   ```
   Re-spawn the relevant developer agent if code conflicts need real fixing,
   then re-run steps 8–11. **Never force-push a shared branch.**

2. Watch CI to completion — do NOT ask the developer whether to watch; just
   watch it through. FOREGROUND, blocking until the run finishes:
   ```bash
   gh pr checks <PR#> --watch
   ```
   Then read final states with `gh pr checks <PR#>`.
   - The `Require review on HEAD` (Review Guard) check failing is EXPECTED and
     is NOT a CI failure — it stays red until a formal GitHub Approve exists on
     the HEAD commit. It will be satisfied by the independent reviewer in
     Step 13. Do not treat it as a blocker.
   - If any real CI job fails (lint-typecheck, db-tests, audit, secret-scan),
     fix it (re-spawn the responsible developer agent) and loop back to Step 8.
   - Proceed to Step 13 once every job EXCEPT Review Guard is green.

3. **Respond to PR review comments (loop until none open).** A human (or the
   independent reviewer) may leave review comments on the PR. Do not wait to be
   told — poll for them and handle them automatically:
   ```bash
   gh pr view <PR#> --json reviews,comments
   gh api repos/{owner}/{repo}/pulls/<PR#>/comments   # inline review comments
   ```
   For each new unresolved finding, **triage real vs false first**:
   - Classify each as **real** / **false-positive** / **nit**, with a one-line
     justification. Record the triage in `## Review notes`.
   - Fix only the real ones (re-spawn the responsible developer agent). Leave a
     brief reply on false-positives explaining why, so the thread resolves.
   - Re-run `check.sh` (foreground) and push the fixes to the SAME PR branch —
     never to dev. After posting fixes, do not auto-commit anything further
     unprompted.
   Repeat until there are zero unresolved REQUEST_CHANGES findings.

---

### Step 13 — Independent review in a separate worktree (final sign-off)

This step substitutes for a second human engineer. It runs a fresh, rigorous,
multi-perspective independent review of the PR's ACTUAL code in an isolated worktree.
**Goal: catch P0/P1/P2 findings with high confidence. Never defer findings.**

#### Step 13.1 — Worktree setup

1. List worktrees: `git worktree list`. If a review worktree for this PR
   exists, remove it first:
   ```bash
   git worktree remove .claude/worktrees/pr-### --force
   git branch -D review/pr-### 2>/dev/null || true
   ```

2. Create a fresh worktree checked out to the **PR branch** (NOT dev):
   ```bash
   git fetch origin feature/S-XXX-short-title
   git worktree add .claude/worktrees/pr-### feature/S-XXX-short-title
   ```

#### Step 13.2 — Multi-agent review panel (parallel, 4 lenses)

Spawn FOUR independent reviewer agents in parallel, each with a different attack angle:

**Agent 1 — Correctness & Logic**
- Edge cases: What breaks if inputs are edge-case (null, empty, max, min)?
- Race conditions: What if network stalls mid-POST? User double-clicks?
- Async: Are promises chained correctly? Can state go stale?
- Error handling: All error codes tested? Timeout? 5xx? Network failure?

**Agent 2 — Security & Architecture**
- RLS: Does any code bypass RLS using `service_role` when it shouldn't?
- Auth: Every route checks session? Secrets only in server code?
- IDOR: Can user access another user's data via URL/request?
- Download/PayHere: Link scoped, time-limited, key never exposed?
- Performance: What happens at 10k rows? Slow network? N+1 queries?

**Agent 3 — Test Quality & Coverage**
- Isolation: Mocks reset between tests? State cleaned up? Order-independent?
- Realism: Are mocks realistic or hiding real bugs?
- Strength: Can the test pass for wrong reasons? Use wrong assertion?
- Coverage: Every AC individually tested (not just "tests pass")?
- Edge cases: All listed ECs tested distinctly?

**Agent 4 — Code Quality & Maintainability**
- Duplication: Is this code copy-pasted elsewhere?
- Complexity: Would a junior understand this?
- Naming: Are variables/functions named well?
- Simplicity: Is there a simpler way to write this?
- Patterns: Does it follow project conventions?

**Brief for each agent:**
```
Task: Independent review of PR #<number> for S-<story>.
Review angle: [Correctness | Security | Tests | Quality]
Scope: Review the diff vs origin/dev. Find P0/P1/P2 issues from your angle.
Return: Bullet list of findings with file:line. Tag each P0/P1/P2.
Mandatory: Check the [Correctness/Security/Test/Quality] checklist below.
```

#### Step 13.3 — Mandatory verification checklists (per agent)

**Correctness checklist:**
- [ ] All acceptance criteria individually tested
- [ ] All edge cases individually tested
- [ ] Error handling: all error codes from server have UI
- [ ] Race conditions (double-click, stalled network, timeout)
- [ ] Async/await: promises chained, errors caught, state consistent
- [ ] Null/undefined safety: edge-case inputs handled

**Security checklist:**
- [ ] RLS: new tables/views have policies, service_role not bypassed
- [ ] Auth: every route checks session, 401 handled, secrets server-only
- [ ] IDOR: direct object access validated against user
- [ ] Download/PayHere: link scoped, time-limited, key never in response
- [ ] Rate limits: enforced by DB trigger or middleware
- [ ] Input validation: all server inputs validated with schema
- [ ] No secrets in logs or response bodies

**Test Quality checklist:**
- [ ] Mock isolation: `beforeEach` resets mocks, state cleaned
- [ ] Test order independence: tests pass in any order
- [ ] Assertion strength: not just "defined", actual `.toBeInTheDocument()`
- [ ] Happy path AND failure paths tested
- [ ] All ACs tested individually (not just "coverage")
- [ ] All ECs tested individually

**Code Quality checklist:**
- [ ] No duplication (not copy-pasted from elsewhere)
- [ ] Naming clear (junior engineer would understand)
- [ ] Follows project conventions (strings via `t()`, config via `lib/config`, etc.)
- [ ] No over-engineering (simplest code that works)
- [ ] Complexity reasonable (not deeply nested, long functions)

#### Step 13.4 — Merge findings, deduplicate, assign severity

1. Collect findings from all 4 agents
2. Deduplicate (same issue listed once, most severe severity kept)
3. Classify each: **real** / **false-positive** / **nit**
4. Only real findings block merge; false-positives documented

#### Step 13.5 — Zero-findings fix loop

**Loop rule: Keep looping until all 4 agents return ZERO real findings.**

```
findings_round = 0
while True:
  findings_round += 1
  
  if findings_round > 1:
    # Must re-run ALL 4 agents (Correctness + Security + Tests + Quality)
    # not just the one that complained
    re_review_all_four_agents()
  
  all_findings = merge(correctness_findings, security_findings, 
                       test_findings, quality_findings)
  real_findings = filter(all_findings, is_real=True)
  
  if len(real_findings) == 0:
    # SUCCESS: zero findings across all dimensions
    break
  
  # Fix: PM spawns responsible developer agent to fix
  for finding in real_findings:
    developer_agent.fix(finding)
  
  # Re-run checks
  bash scripts/check.sh
  
  if findings_round > 6 and still_new_findings:
    # Soft safety: if not converging after 6 loops, escalate
    alert("Design problem — not converging. Escalate to human.")
```

**Key: After ANY fix, FULL re-review (all 4 agents), not subset.**

#### Step 13.6 — P2 escalation (never silent defer)

**Rule: Every P2 finding is either FIXED or explicitly approved for deferral.**

If review finds P2 findings:
1. **Option A (preferred):** Fix in-loop before merge
2. **Option B (explicit):** Document reason why it's safe to defer + create follow-up story immediately (block):
   ```
   ## P2 Deferred (approved)
   - [P2] lib/foo.ts:42 — Unused variable `x`
     Reason: Harmless dead code, refactor in S-200
     Follow-up: S-200 (created with this PR)
   ```

**Never** silently defer. Every P2 is accounted for.

#### Step 13.7 — Rigor score and trend tracking

After all 4 agents report, calculate a **rigor score** to track improvement:

```
Rigor Score: XX/100

Coverage:        X% (% of ACs tested + % of ECs tested; goal: 100%)
Depth:           X/5 (realistic mocks vs shallow stubs)
Security rigor:  X/10 (# security checks run vs required)
Adversarial:     X/5 ("happy path only" vs "failure paths too")
Finding quality: X/5 (% real findings vs false-positives)
P2 handling:     ✓ (all P2s fixed or explicitly deferred)

Trend: (compare to prior reviews — rigor improving or declining?)
```

Display score in final review comment so trends are visible.

#### Step 13.8 — Post approval once ZERO findings

**Post the full review COMMENT once CI is green.** CeylonSafety's
`require-review.yml` accepts a formatted review COMMENT as the approval.
The comment MUST follow `docs/review-template.md` exactly:
- heading `## CeylonSafety PR Review`
- `**Reviewed Head:** <current HEAD sha>` (no backticks around the sha)
- `### Recommendation` → `**APPROVE**` (or `**APPROVE WITH FOLLOW-UPS**`;
  `**REQUEST CHANGES**` blocks the PR)

Get the HEAD sha first (`gh pr view <PR#> --json headRefOid -q .headRefOid`),
then post:
```bash
gh pr comment <PR#> --body-file /path/to/filled-review.md
```

**Then re-trigger Review Guard** — it can race a just-posted comment.
Confirm it goes green with `gh pr checks <PR#>`.

**Note:** Any new commit changes the HEAD sha and invalidates the comment —
re-post the review with the new sha and re-run the guard.

---

### Step 14 — Project-manager: Close & merge

**FINAL GATE — all of these must be true before approving or merging. After
ANY fix (review-round or otherwise), you MUST re-verify them, in this order:**

1. **Full local gate green.** Re-run `bash scripts/check.sh` (foreground) — not
   just the files you touched. Apply the baseline rule: only NEW failures block.
   Never rely on having run a subset of tests.
2. **CI green.** `gh pr checks <PR#> --watch` (foreground) until it finishes;
   every job except Review Guard must pass. If any real job is red, fix and loop
   back to Step 8 — do NOT proceed.
3. **Independent review = 0 findings**, and the formatted review COMMENT posted
   (Step 13.5) AFTER CI is green, with Review Guard re-run to GREEN.

Only when 1–3 all hold:

1. Mark PR ready: `gh pr ready <PR#>`
2. Confirm EVERY check is green, including `Require review on HEAD` (Review Guard
   — satisfied by the Step 13.5 review comment + re-run). If it is still red,
   re-check the comment markers and the HEAD sha, then re-run the guard. Do not
   proceed until all green.
3. Merge the PR into `dev`:
   ```bash
   gh pr merge <PR#> --squash --delete-branch
   ```
   (If a new commit landed after the review comment, the comment's `Reviewed
   Head` no longer matches — re-post the review with the new sha and re-run the
   guard before merging.)
4. Clean up worktrees: the story worktree and any `.claude/worktrees/pr-###`.
5. Update project state (non-skippable close actions):
   - Story file: status → `done`, tick all ACs and the `## Progress` list, keep
     PR number/URL in `pr:`, and paste the real final `check.sh` output in
     `## Evidence`.
   - `docs/PROJECT_STATUS.md`: move the story to its merged/done state.
6. **Capture deferred findings as a follow-up story (non-skippable).** Any
   finding that was triaged real but NOT fixed in this PR — and is not already
   covered by an existing story — must become a new follow-up story, so it is not
   lost in `## Review notes`. Steps:
   - Pick a NON-CONFLICTING story number: scan `docs/stories/` on this branch,
     `git ls-tree origin/dev --name-only docs/stories/`, and the story files on
     every open PR branch (`gh pr list --state open` → check each for new
     `S-XXX` files). Take the lowest number above the current max that appears in
     NONE of them — never reuse or guess a number another open PR already claimed.
   - Create `docs/stories/S-YYY-<slug>.md` (status `draft`, owner = the role that
     owns the deferred code) listing each deferred finding as an AC with its
     source ("… P2, S-XXX review"). Commit it on the SAME PR branch.
   - If there are no deferred findings, skip this step.
7. Tell the developer:
   > "PR #N merged into dev. All checks green (Review Guard satisfied by the
   > posted review comment); independent review passed with 0 findings. Story
   > S-XXX is done. Follow-ups, if any, are in story S-YYY."

If the repo owner requires a human to click merge, stop at step 2 (all green)
and report "ready to merge" instead of running `gh pr merge`.

---

## Skill maintenance — the Learning loop (how this skill improves)

This skill is expected to get better every run. When something happens that the
pipeline does not cover, DO NOT silently improvise and move on. Instead:

1. **Detect** the unexpected situation (a step's instruction fails, a case the
   skill never described, a tool/command behaving differently, a repo rule
   conflicting with a step).
2. **Hand it to the human.** Surface it clearly and let the human (the
   developer) decide how to handle it. Watch exactly how they resolve it.
3. **Log it.** Record in the story's `## Skill feedback` section: what happened,
   how the human handled it, and the proposed rule/step change that would let
   the pipeline handle it automatically next time.
4. **Propose, then ASK.** Draft the concrete edit to `SKILL.md` or the relevant
   `.claude/agents/*.md`. **Always ask the human for approval BEFORE applying
   any change to the skill or agent files.** Never self-edit the skill without a
   yes.
5. **Apply on approval** — make the edit, and add a dated one-line entry to the
   Changelog below describing the lesson. Route the change through a PR (never
   commit skill edits straight to `dev`).

The point: unexpected situations become permanent improvements, but only with
the human's sign-off.

### Mining past runs for improvements

Periodically (or when asked), scan past session transcripts for recurring
friction and feed the findings back through the Learning loop above:
```
/Users/<user>/.claude/projects/<sanitized-project>/*.jsonl
```
Grep (don't full-read — they are large) for signals like: "stuck", "stopped",
"background", "worktree", "conflict", "check.sh", "Review Guard", "findings",
"merge", and human corrections. Map each recurring problem to a step and
propose a fix — then ASK before updating.

---

## Rules

- **Never commit directly to `main` or `dev`.** All work (including skill edits)
  goes through a PR.
- **Run everything FOREGROUND; never background long commands.** Never yield
  control mid-run — drive to the terminal state (merged / blocked).
- **Watch CI automatically** after readying the PR; do not ask whether to watch.
  `Require review on HEAD` failing is expected until the Step 13 approval.
- **Loop reviews until ZERO findings** (Steps 10 and 13); re-run the full review
  set after each fix. Do not stop at a cap with findings open.
- **Independent reviewer posts a formatted review COMMENT (Step 13) that
  satisfies Review Guard.** The comment MUST follow `docs/review-template.md`
  exactly — the guard parses `## CeylonSafety PR Review`, `**Reviewed Head:**
  <sha>`, and `### Recommendation **APPROVE**`. A matching comment turns Review
  Guard green (no formal `--approve` needed; self-approve is blocked by GitHub
  anyway). Re-run the guard after posting (it can race), and re-post with the new
  sha after any further commit.
- **Never block on user input** except: OPEN requirement items, `risk: high`
  plan approval, an unresolvable uncommitted-change conflict, or a Learning-loop
  approval (asking before editing the skill).
- If a requirement is OPEN: stop, set status `blocked`, state the Q-number.
- ASSUMED items: code them only if the story lists them under "Assumptions accepted".
- Main worktree stays on `dev` at all times. All story work is in a worktree.
- Keep the `## Progress` checklist current so any resume is reliable.
- When spawning parallel developer agents, merge their outputs before proceeding.
  Never let one agent overwrite the other's files.
- Only NEW failures block the gate; pre-existing `dev`-baseline failures are
  recorded, not fixed.

---

## Changelog

- 2026-12-03 — Foreground-only commands; auto-watch CI; loop reviews until 0
  findings with full re-review each round; fixed Step 13 worktree to check out
  the PR branch (not dev); independent reviewer posts the GitHub Approve and the
  pipeline merges; baseline-failure rule; Supabase/pgTAP note; `git add -A` +
  docs/stories staging; `## Progress` resume tracker; added the Learning loop
  (ask-before-updating) and past-session mining.
- 2026-12-03 (from past-session mining) — Step 12: resolve conflicts with
  `git merge` not rebase, no force-push; Step 12.3: auto PR review-comment loop
  with real/false triage until no open findings; Step 14: close also updates
  docs/PROJECT_STATUS.md and pastes check.sh evidence. (Sinhala-summary idea
  deliberately NOT added — the pipeline runs autonomously with no human in the
  loop to read it.)
- 2026-12-03 (batch 3) — Step 3 preflight hardening (new-story-branch.sh +
  branch↔story echo + refuse-on-dev guard); Step 5 architect early-exit (max 3,
  stop on first clean round); Step 8 demo/seed-data verify for data pages;
  Step 13 clarified the independent reviewer ONLY reviews (never fixes) — the PM
  assigns fixes to developer agents, then re-review, loop until 0.
- 2026-12-03 (token savings A–D + model policy) — Model policy (no Opus;
  brainstorm = Sonnet 5; agents = Sonnet 4.6; mechanical/contract-checker =
  Haiku); structured JSON output for analyst + reviewer; compact hard gate
  before each fan-out + lean-by-default (full only for SENSITIVE); reuse the
  same developer agent (SendMessage) for fix rounds instead of fresh spawns.
  Also: Step 4 brainstorming fallback when the superpowers plugin is absent.
- 2026-12-03 (review-comment gate — CORRECTED) — `require-review.yml` accepts a
  formatted review COMMENT as the approval: heading `## CeylonSafety PR Review`,
  `**Reviewed Head:** <sha>`, `### Recommendation **APPROVE**`. The pipeline posts
  that comment (via `gh pr comment`) and re-runs the guard → green → merges. No
  formal `--approve` needed (and GitHub blocks self-approve regardless).
  `docs/review-template.md` rewritten to those exact markers — the earlier
  template/wording (which claimed "a different account must approve" and used a
  non-matching `## Review —` format) was WRONG and is corrected here.
  Re-post the comment with the new sha after any further commit.
- 2026-12-03 (follow-ups + review gate) — Step 14 now creates a follow-up story
  for deferred-but-real findings not covered elsewhere, choosing a story number
  that conflicts with no open PR / dev / local story. Step 13.5 now requires a
  FULL formal review (docs/review-template.md) posted with the APPROVE event —
  Review Guard needs that formal review on the HEAD SHA to go green. CLAUDE.md
  now states skill steps are mandatory when a skill is run.
- 2026-12-03 (final gate) — Step 14 now has an explicit FINAL GATE: after ANY
  fix, re-run the FULL `check.sh` (not a subset) + watch CI to green, and only
  then post the approval and merge. Approval always comes after CI is green.
  (Added after a run where only a test subset was re-run and CI was not watched.)
- 2026-12-03 (CI ownership) — Step 4 now checks whether a story needs a new/
  changed CI workflow and treats it as a re-baseline; `.github/` (CI / infra) is
  declared backend-owned in CLAUDE.md so CI changes have a clear owner.
- 2026-12-04 (Strengthened Step 13 — multi-agent + rigor scoring) — S-095 found
  that prior reviews missed 3 P1 + 4 P2 findings despite "0 findings ready".
  Root cause: single reviewer + focused on P0 only + silent P2 deferrals. **Fix:**
  Step 13 now uses 4-agent review panel (Correctness, Security, Tests, Quality)
  each with independent attack angle. Added mandatory verification checklists
  per agent. P2 rule: fix in-loop or explicitly defer + create follow-up story.
  Rigor score tracks coverage %, depth, security rigor, adversarial testing,
  finding quality. Zero-findings loop enforces FULL re-review after each fix
  (not subset). Max 6 loops before escalating design problem to human. Never
  silent deferrals. Result: higher accuracy, better trend visibility.
- 2026-12-24 (Step 3 stale-dev bug) — L-003 run found `scripts/new-story-branch.sh`
  created the worktree from local `dev`, which was one merged PR behind
  `origin/dev` — the missing commit was the very doc PR the story depended on.
  An architect review agent spawned against that worktree reported the design
  doc as "missing" and nearly caused a false re-baseline. Fixed: the script now
  always branches from `origin/dev` directly (fast-forwarding local `dev` to
  match when it is a clean ancestor, warning instead of silently using a
  diverged local `dev`), so Step 3 can no longer hand a stale base to a story.
