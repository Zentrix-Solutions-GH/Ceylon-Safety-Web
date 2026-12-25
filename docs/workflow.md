# CeylonSafety — Implementation Workflow

A repeatable, optimised workflow for taking a story from `ready` to merged PR.

---

## 0. Before you start

- One story per session. Run `/clear` between stories.
- Read the story file: `docs/stories/S-NNN.md`.
- Confirm status is `ready`. If `draft`, review and set it; if `blocked`, resolve the OPEN item first.

---

## 1. Branch and worktree setup

Use the helper script — it validates the story ID, fetches the latest `origin/dev`, and
creates the branch + worktree in one step:

```bash
bash scripts/new-story-branch.sh S-NNN "short-title"
```

The script will print the branch name, worktree path, and next-step commands.

**What the script does:**
1. Validates the story ID format (`[SLV]-[0-9]+`) — `S-` for the committed stories in
   `docs/stories/`, `L-` and `V-` for new stories in `STORIES.local.md`.
2. Fetches `origin/dev`. If origin cannot be reached, it warns and uses local `dev`, which may be stale.
3. Creates branch `feature/S-NNN-short-title` from `origin/dev`, with no upstream set. Local `dev` is not changed.
4. Creates a worktree at `.claude/worktrees/S-NNN`.
5. Prints the branch name, worktree path, and next steps.

Then:

```bash
cd .claude/worktrees/S-NNN
npm install
```

---

## 2. Story context loading

Run the full story pipeline:

```bash
/story-run S-NNN
```

This runs the story-analyst agent, writes the plan into the story file, then
walks you through TDD → implementation → check → review → PR.

---

## 3. Implementation loop

| Step | Command | When |
|---|---|---|
| Lint only | `npx eslint . --max-warnings 0` | After each file edit |
| Typecheck | `npx tsc --noEmit` | After type changes |
| Unit tests | `npx vitest run` | After logic changes |
| Full gate | `bash scripts/check.sh` | Before commit |

Work in the worktree directory. Only touch files owned by your role (see CLAUDE.md role table).

---

## 4. Skippable steps for `risk: normal` stories

The `/story-run` pipeline has 10 steps. For stories with `risk: normal` (no PayHere, auth, downloads, RLS, or admin actions), the following are **optional**:

| Step | What it is | Skip condition |
|---|---|---|
| Step 8 security-reviewer | Deep security audit | Skip when story has no auth, payment, download, or RLS changes |
| Step 8 contract-checker | Frontend/backend contract check | Skip when story adds no new or changed types in `types/` |

The reviewer agent (Step 8) always runs — it is not optional.

---

## 5. PR submission

The `/story-run` pipeline handles this at Step 9:

```bash
git add <owned files only>
git status   # review — no .env, no secrets
git commit -m "feat(S-NNN): short description"
git push -u origin feature/S-NNN-short-title
gh pr create --base dev --title "S-NNN: [title]" --body "..."
```

**Rules:**
- Always target `dev`, never `main`.
- Never merge your own PR.
- PR description must include "After this merges, a user can:" and "After this merges, these still do NOT work:".

---

## 6. Common failure modes and fixes

### Stale worktree

**Symptom:** Worktree is behind `dev`; merge conflicts appear.

**Fix:**
```bash
cd .claude/worktrees/S-NNN
git fetch origin dev
git rebase origin/dev
# Resolve conflicts, then:
git rebase --continue
```

### Type mismatch (`tsc` fails)

**Symptom:** `Type 'X' is not assignable to type 'Y'` in `npx tsc --noEmit`.

**Fix:**
1. Check `types/` for the canonical type definition.
2. Never widen a type to silence the error — fix the data shape.
3. If the type is wrong, update it in `types/` (backend role only); frontend consumes.

### `check.sh` lint failure

**Symptom:** `eslint` exits non-zero.

**Fix:**
```bash
npx eslint . --max-warnings 0 --fix   # auto-fix safe issues
# Manually fix remaining issues reported
```

### `check.sh` typecheck failure

**Symptom:** `tsc --noEmit` exits non-zero.

**Fix:** See "Type mismatch" above.

### `check.sh` test failure

**Symptom:** `vitest run` reports one or more failing tests.

**Fix:**
1. Read the failure output — it names the file and line.
2. Run the failing file alone: `npx vitest run path/to/test.ts`
3. Fix the implementation or the test (never skip a failing test).

### Merge conflict on rebase

**Symptom:** `git rebase origin/dev` stops with conflicts.

**Fix:**
```bash
# For each conflicted file:
git status          # lists conflicted files
# Edit the file — accept, reject, or merge the changes manually
git add <file>
git rebase --continue
```

If the rebase becomes unmanageable:
```bash
git rebase --abort  # returns to pre-rebase state
# Ask for help before force-pushing
```

---

## See also

- `CLAUDE.md` — project rules, role table, security rules, definition of done
- `docs/stories/` — story files
- `scripts/new-story-branch.sh` — branch + worktree setup script
- `scripts/check.sh` — full gate (lint → typecheck → tests)
