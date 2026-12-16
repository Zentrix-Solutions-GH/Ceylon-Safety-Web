---
id: S-133
title: Optimised implementation workflow and taskrun skill
status: in-progress
owner: backend
risk: normal
branch: feature/S-133-implementation-workflow
pr: ~
depends_on: []
reqs: []
---

## Goal

Define and document an optimised, repeatable implementation workflow for the CeylonSafety project. The goal is to reduce friction when starting a new story, eliminate common bottlenecks (branch setup, worktree creation, context loading), and make the development loop faster and more reliable for both roles (frontend and backend).

## Requirements covered

- No product REQ items — this is an internal process/tooling story.

## Acceptance criteria

- [ ] AC1: A documented step-by-step workflow exists in `docs/workflow.md` covering: branch creation, worktree setup, story context loading, implementation loop, and PR submission.
- [ ] AC2: A shell script `scripts/new-story-branch.sh <story-id>` creates the git branch and worktree in one command and prints: the branch name, the worktree path, and the command to start the dev session.
- [ ] AC3: The workflow document explicitly lists which `/story-run` steps are optional for `risk: normal` stories and the condition under which each is skipped.
- [ ] AC4: The document lists common failure modes and their fixes: stale worktree, type mismatch, check.sh lint/typecheck/test failures, and merge conflict on rebase.
- [ ] AC5: The script branches from `dev`; branch name follows `feature/S-NNN-short-title`.
- [ ] AC6: CLAUDE.md is updated to reference `docs/workflow.md` and `scripts/new-story-branch.sh`.
- [ ] AC7: A `/taskrun` skill exists in `.claude/skills/taskrun/SKILL.md` that orchestrates the full story pipeline end-to-end using project-manager, story-analyst, architect, frontend-developer, and backend-developer agents. Supports both `/taskrun S-###` and `/taskrun pr-###` entry points and resumes from the current step automatically.
- [ ] AC8: Agent definition files exist in `.claude/agents/` for all five roles: `project-manager`, `story-analyst`, `architect`, `frontend-developer`, `backend-developer`.

## Edge cases

- [ ] EC1: Story ID already has an existing branch — script exits with a clear error message.
- [ ] EC2: Worktree directory already exists — script prompts before overwriting.
- [ ] EC3: Invalid story ID format (not matching `S-[0-9]+`) — script prints usage and exits 1.
- [ ] EC4: `dev` branch not up to date with remote — script warns before creating branch.
- [ ] EC5: Script run outside repo root — script detects and exits with clear error.

## Contract

Types added or changed in `types/` by this story:
- (none)

## Out of scope

- Changes to the actual story template or CLAUDE.md rules.

## Assumptions accepted

- (none)

## Test plan

| Test | Type | File |
|---|---|---|
| Script exits cleanly for a fresh story ID | manual | `scripts/new-story-branch.sh` |
| Script errors on duplicate branch | manual | `scripts/new-story-branch.sh` |

## Plan

Prior art: searched `docs/` for "workflow", "branch", "worktree", "new-story". Found: `CLAUDE.md` (branch naming rules, role table), `story-run` skill (pipeline). Nothing supersedes this story; it formalises patterns already in CLAUDE.md.

### Files to create / edit

1. `docs/workflow.md` — new: step-by-step workflow doc covering branch creation, worktree setup, story context loading, implementation loop, PR submission, skippable steps for `risk: normal`, and common failure modes.
2. `scripts/new-story-branch.sh` — new: shell script accepting `<story-id>`, validates format, checks repo root, ensures `dev` is up to date, creates branch `feature/S-NNN-short-title` from `dev`, creates worktree at `.claude/worktrees/S-NNN`, prints next steps.
3. `docs/stories/S-133-implementation-workflow.md` — update ACs (analyst gaps) and tick on completion.
4. `CLAUDE.md` — add reference to `docs/workflow.md` and `scripts/new-story-branch.sh` after story merges (tracked as AC).

### AC additions (from analyst)

- AC5: Script branches from `dev`; branch name follows `feature/S-NNN-short-title`.
- AC6: CLAUDE.md is updated to reference `docs/workflow.md` and `scripts/new-story-branch.sh`.
- AC3 rewrite: workflow doc explicitly lists which `/story-run` steps are optional for `risk: normal` stories and the condition for skipping each.

### EC additions (from analyst)

- EC3: Invalid story ID format → usage message and exit 1.
- EC4: `dev` not up to date with remote → warn user before creating branch.
- EC5: Script run outside repo root → detect and exit with clear error.

### Step order

1. Update story ACs/ECs with analyst findings.
2. Write failing Bats/shell tests for `scripts/new-story-branch.sh` (Step 4).
3. Write `scripts/new-story-branch.sh` to make tests pass (Step 5).
4. Write `docs/workflow.md` (Step 5, no test needed — content doc).
5. Update `CLAUDE.md` with references (AC6).
6. Run `scripts/check.sh` (Step 7).

### Notes

- No DB migrations, no types changes, no API routes.
- Risk: normal — no security/contract agents needed at Step 8.

## Evidence

```
── ESLint ──
✓ ESLint passed (exit code 0)

── TypeScript ──
Pre-existing errors on dev (not introduced by S-133):
  lib/invoices/__tests__/fonts.test.ts — Cannot find module '@react-pdf/renderer'
  lib/invoices/__tests__/template.test.ts — Cannot find module '@react-pdf/renderer'
  lib/invoices/pdf.ts — Cannot find module '@react-pdf/renderer'
  lib/invoices/template.ts — Cannot find module '@react-pdf/renderer'
Confirmed: stashing S-133 changes and running tsc on dev produces identical errors.
S-133 adds no TypeScript files.

── Vitest ──
✓ All unit tests passed (exit code 0)

── Shell tests (scripts/__tests__/test-new-story-branch.sh) ──
  PASS: EC3a: no args exits 1
  PASS: EC3b: invalid id 'foo' exits 1
  PASS: EC3c: invalid id 's-123' (lowercase) exits 1
  PASS: EC3d: invalid id 'S123' (no hyphen) exits 1
  PASS: EC3e: usage message contains script name on no args
  PASS: EC5: outside repo root exits 1
  PASS: Happy path: S-800 exits 0
  PASS: Happy path: branch feature/S-800-happy-path created
  PASS: Happy path: worktree .claude/worktrees/S-800 created
  PASS: AC2: output contains branch name
  PASS: AC2: output contains worktree path
  PASS: AC2: output contains next-step command
  PASS: EC1: duplicate local branch exits 1
  PASS: EC2: existing worktree + answer N exits 1

Results: 14 passed, 0 failed (exit code 0)
```

## Review notes

(filled in by reviewer agent and /full-review)

## After this merges

- CLAUDE.md reference added in this story (AC6 — done).
- `/taskrun S-###` and `/taskrun pr-###` commands available to run stories end-to-end with multi-agent orchestration (AC7, AC8 — done).
