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

## Entry point resolution

**`/taskrun S-###`**
- Read `docs/stories/S-XXX.md` to determine the current step, then jump to it.

**`/taskrun pr-###`**
- Grep story files for the PR number: `grep -rl "pr: ###" docs/stories/`
- Identify the story, then read it and jump to the current step.

---

## Agents

| Agent | Role |
|---|---|
| **project-manager** | Orchestrator — runs the whole pipeline, spawns all others |
| **story-analyst** | Reads story + design docs, returns gap report and blockers |
| **architect** | Reviews and refines the implementation plan (3-round loop with PM) |
| **frontend-developer** | Implements frontend-owned files and writes frontend tests |
| **backend-developer** | Implements backend-owned files and writes backend tests |

All developer agents are **fresh** (not forks) — the project-manager writes a
complete implementation brief for each one.

---

## Pipeline

### Step 1 — Project-manager: Preflight & status check

1. Read `docs/stories/S-XXX.md`. Determine status:
   - `draft` → "Story not ready. Mark it ready first." Stop.
   - `blocked` → "Story is blocked. Resolve open items first." Stop.
   - `in-progress` → Read `## Plan` to find the last completed step. Resume from next step.
   - `pr-open` → Jump to Step 12 (CI watch).
   - `done` → "Story already done." Stop.
   - `ready` → Continue to Step 2.

2. Check open PRs to confirm no duplicate branch exists:
   ```bash
   gh pr list --state open
   ```

3. Check recently merged PRs:
   ```bash
   gh pr list --state merged --limit 10
   ```

4. Scan the codebase briefly for any existing partial implementation.

5. Determine story type: **draft**, **open**, or **done**.

6. Update story status to `in-progress`. Hand off to story-analyst.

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

1. Check for uncommitted changes on the current branch:
   ```bash
   git status
   ```
   If uncommitted changes exist on a non-dev branch, show them to the
   developer and stop. Do not proceed until the developer confirms.

2. Switch to dev and pull:
   ```bash
   git checkout dev && git pull origin dev
   ```

3. Determine branch name from story frontmatter `branch:` field:
   - Feature → `feature/S-XXX-short-title`
   - Bug fix → `bug/S-XXX-short-title`
   - Other → follow the same prefix pattern

4. Create a new worktree for the story branch (never checkout in the main
   worktree — `main` worktree stays on `dev` only):
   ```bash
   git check-ignore -q .claude/worktrees/ || echo ".claude/worktrees/" >> .gitignore
   git worktree add .claude/worktrees/S-XXX -b feature/S-XXX-short-title
   ```
   All subsequent implementation work runs inside that worktree path.

---

### Step 4 — Story-analyst: Deep gap analysis

Spawn `story-analyst` agent with the full brief:
```
Read docs/stories/S-XXX.md and all referenced design docs listed below.
Return a structured gap report:
1. Missing acceptance criteria
2. Edge cases not covered
3. Contradictions with design docs
4. OPEN Q-numbers that block coding
5. File-scope check (frontend vs backend ownership)
6. Verdict: SAFE TO PLAN or BLOCKED

Design docs to read: [list from story's Requirements covered section]
```

If **BLOCKED**: update story status to `blocked`, stop, tell the developer
the exact Q-number and question that blocks progress.

If **SAFE TO PLAN**: continue to Step 5.

Also run `superpowers:brainstorming` to resolve any micro-questions from the
gap report before planning. For each question, evaluate available options and
select the best one — the option that makes the product strongest, not the
easiest or smallest to implement.

---

### Step 5 — Project-manager + Architect: Implementation plan (3 rounds)

**Round loop (max 3 rounds):**

Round 1 — Project-manager drafts the plan:
- Files to create / edit (grouped by frontend-owned and backend-owned)
- DB migrations needed
- API endpoints and types
- Test files needed
- Step order with dependencies

Round 2 — Spawn `architect` agent to review:
```
Review this implementation plan for story S-XXX.
Plan: [paste plan]
Check: correctness, missing steps, security concerns, over-engineering,
performance at 10,000 rows, alignment with design docs.
Return: suggested changes only. No praise. Be direct.
```

Round 3 — Project-manager incorporates architect feedback. If architect
suggests further changes after round 2, do one more architect review (round 3
max). Then finalise.

Write the final plan in `## Plan` in the story file.

For **SENSITIVE** stories (PayHere, auth, downloads, RLS, admin): note that
full mode (security + contract agents) will run at Step 10.

For `risk: high`: show the plan to the developer and wait for approval before
coding. For `risk: normal`: proceed immediately.

---

### Step 6 — Developers: Write failing tests first (TDD)

Determine which roles are needed:
- Frontend only → spawn `frontend-developer`
- Backend only → spawn `backend-developer`
- Both → spawn **both in parallel**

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
Run: npx vitest run
Tests must FAIL at this point (red phase). Confirm they fail.
Implementation plan: [paste relevant backend section from ## Plan]
```

**Brief for frontend-developer:**
```
Story: docs/stories/S-XXX.md
Task: Write failing tests ONLY. No implementation code yet.
Owned paths: app/(public)/, app/(auth)/, app/(customer)/, app/admin/ (UI),
             components/, hooks/
Test locations: __tests__/ beside the component
Required coverage:
- Every acceptance criterion: at least one test
- Every edge case: at least one test
- Component render, user interaction, error state
Run: npx vitest run
Tests must FAIL at this point (red phase). Confirm they fail.
Implementation plan: [paste relevant frontend section from ## Plan]
```

Collect outputs from both agents. Project-manager verifies tests are red.

---

### Step 7 — Developers: Implement

Project-manager reviews what Step 6 produced, confirms tests are red, then
spawns developer agents to implement.

- Frontend only → spawn `frontend-developer`
- Backend only → spawn `backend-developer`
- Both → spawn **both in parallel**

**Brief for backend-developer:**
```
Story: docs/stories/S-XXX.md
Task: Write the code that makes the failing tests pass.
Owned paths: app/api/, lib/, middleware.ts, supabase/, types/
Tests are already written in: [test file paths from Step 6]
Run tests after each logical change: npx vitest run
Do not touch frontend files. If a frontend change is needed, write a note
and stop that part.
Implementation plan: [paste backend section from ## Plan]
Design docs: [list relevant docs]
```

**Brief for frontend-developer:**
```
Story: docs/stories/S-XXX.md
Task: Write the code that makes the failing tests pass.
Owned paths: app/(public)/, app/(auth)/, app/(customer)/, app/admin/ (UI),
             components/, hooks/
Tests are already written in: [test file paths from Step 6]
All UI strings must come from messages/en.ts via t("key"). Add keys there first.
Run tests after each logical change: npx vitest run
Do not touch backend files.
Implementation plan: [paste frontend section from ## Plan]
Design docs: [list relevant docs]
```

After both return: project-manager reviews combined output for correctness and
alignment with the story requirements. If any part is incomplete or misaligned,
re-assign that specific part back to the responsible developer agent.

---

### Step 8 — Project-manager: Tests green

```bash
npx vitest run
```

If failures exist, identify which role owns the failing tests and re-spawn
that developer agent with a targeted fix brief. Continue until all tests pass.

If a test cannot be made to pass without changing the design, note it in
`## Out of scope` and inform the developer.

---

### Step 9 — Project-manager: Check gate

```bash
bash scripts/check.sh
```

**Always run `check.sh` (and `vitest`/`tsc`) in the FOREGROUND — blocking,
waiting for the full output in the same turn. Never launch them in the
background.** Backgrounding the gate makes the agent end its turn repeatedly
and stall the pipeline; it also leaves orphan processes that a stray
`pkill` can kill mid-run. Run it, wait, read the result, then continue.

All checks (lint, typecheck, tests) must pass. If any fail, identify the
owning role and re-spawn that developer agent to fix. After fixes, re-run
`check.sh` (foreground again). Paste the final passing output in
`## Evidence` in the story file.

---

### Step 10 — Review agents

Spawn `reviewer` agent:
```
Story: docs/stories/S-XXX.md
Branch: feature/S-XXX-short-title
Run a full adversarial review against the story criteria.
Use docs/review-template.md as the review structure.
```

For **SENSITIVE** stories: also spawn `security-reviewer` and
`contract-checker` **in parallel** with the reviewer.

If any agent returns **REQUEST CHANGES** or **FAIL**:
- Fix all P0, P1, P2 findings — assign to the responsible developer agent.
- Re-run `scripts/check.sh`.
- Re-spawn only the failing agent (not all three).
- Maximum 3 fix rounds. If still failing after round 3, mark story `blocked`
  and escalate to the developer.

---

### Step 11 — Project-manager: Commit and open PR (draft)

If no PR exists yet:

```bash
git add app/ lib/ middleware.ts supabase/ types/ __tests__/ components/ hooks/ messages/
git status   # review — no secrets, no .env files
git commit -m "feat(S-XXX): short description

Co-Authored-By: Claude Sonnet 4.6 <noreply@anthropic.com>"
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

Closes S-XXX. See docs/stories/S-XXX.md for details.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

PR opens as **draft** until CI passes.

---

### Step 12 — Project-manager: Conflict and CI check

1. Check for merge conflicts:
   ```bash
   git fetch origin dev && git merge-base --is-ancestor origin/dev HEAD
   ```
   If conflicts exist, resolve them (re-spawn the relevant developer agent if
   code conflicts need fixing). Re-run steps 8–11.

2. Watch CI to completion — do NOT ask the developer whether to watch; just
   watch it through. Run in the FOREGROUND and block until the run finishes:
   ```bash
   gh pr checks <PR#> --watch
   ```
   (or `gh run watch <run-id>`). Then read the final states with
   `gh pr checks <PR#>`.
   - The `Require review on HEAD` (Review Guard) check failing is EXPECTED and
     not a CI failure — it stays red until a human approves the exact HEAD
     commit. Do not treat it as a blocker or try to fix it.
   - If any real CI job fails (lint-typecheck, db-tests, audit, secret-scan),
     identify the failure, fix it (re-spawn the responsible developer agent),
     and loop back to Step 8.
   - Only report CI as green when every job except Review Guard has passed.

---

### Step 13 — Full review in separate worktree

1. Check whether `test/pr-###` worktree already exists:
   ```bash
   git worktree list
   ```
   If it exists, remove it first:
   ```bash
   git worktree remove .claude/worktrees/pr-### --force
   git branch -D test/pr-###
   ```

2. Create a fresh worktree from dev for the review:
   ```bash
   git worktree add .claude/worktrees/pr-### -b test/pr-### origin/dev
   ```

3. Spawn `full-review` skill targeting `pr-###`. The review runs in this
   separate worktree. The main session's worktree does not change.

4. After the review report arrives:
   - Evaluate each finding: is it real and reproducible?
   - Real findings → re-spawn the responsible developer agent with a fix brief.
     Loop back to Step 8. Maximum 5 rounds total across Steps 10–13.
   - No real findings → continue to Step 14.

---

### Step 14 — Project-manager: Close

1. Mark PR as ready (remove draft):
   ```bash
   gh pr ready
   ```

2. Update story file:
   - Status → `pr-open`
   - Add PR number and URL to frontmatter `pr:` field
   - Tick all completed acceptance criteria checkboxes

3. Tell the developer:
   > "PR #N is open. All checks pass. Awaiting the other developer's review."

---

## Rules

- **Never commit directly to `main` or `dev`.**
- **Never merge your own PR.**
- **Never block on user input** except: OPEN requirement items or `risk: high` plan approval.
- If a requirement is OPEN: stop, set status `blocked`, state the Q-number.
- ASSUMED items: code them only if the story lists them under "Assumptions accepted".
- Main worktree stays on `dev` at all times. All story work is in a worktree.
- **Run `check.sh`, `vitest`, `tsc`, and CI watches in the FOREGROUND (blocking).
  Never background them — it stalls the pipeline across turns.**
- **Watch CI through to completion automatically after opening/readying the PR.
  Do not ask the developer whether to watch. The `Require review on HEAD`
  check failing is expected (needs human approval) — not a CI failure.**
- Every story ends with `scripts/check.sh` green and a PR open.
- When spawning parallel developer agents, merge their outputs before proceeding.
  Never let one agent overwrite the other's files.
