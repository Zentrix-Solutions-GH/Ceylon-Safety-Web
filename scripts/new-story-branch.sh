#!/usr/bin/env bash
# new-story-branch.sh <story-id>
# Creates a git branch and worktree for a CeylonSafety story.
# Branch is always cut from dev; name follows feature/<story-id>-short-title.
#
# Story id prefixes (see CLAUDE.md):
#   S-###  old committed stories in docs/stories/
#   L-###  Lahiru Abeywickrama   — new stories, STORIES.local.md
#   V-###  Vinura                — new stories, STORIES.local.md
#
# Usage:
#   bash scripts/new-story-branch.sh S-134
#   bash scripts/new-story-branch.sh L-002
#   bash scripts/new-story-branch.sh L-002 "short-title"
#
# The short title defaults to the story id lowercased if not supplied.

set -euo pipefail

USAGE="Usage: $(basename "$0") <story-id> [short-title]
  story-id    Must match [SLV]-[0-9]+ (e.g. S-134, L-002, V-007)
  short-title Optional slug appended to branch name (default: story id lowercased)"

# ── EC5: must run from repo root ──────────────────────────────────────────────
_repo_root=$(git rev-parse --show-toplevel 2>/dev/null) || _repo_root=""
if [[ -z "$_repo_root" || "$_repo_root" != "$(pwd -P)" ]]; then
  echo "Error: run this script from the repository root." >&2
  exit 1
fi

# ── Argument validation ───────────────────────────────────────────────────────
if [[ $# -lt 1 ]]; then
  echo "$USAGE" >&2
  exit 1
fi

STORY_ID="$1"
SHORT_TITLE="${2:-}"

# EC3: validate story id format — S- (committed stories), L- / V- (STORIES.local.md)
if ! [[ "$STORY_ID" =~ ^[SLV]-[0-9]+$ ]]; then
  echo "Error: story-id '$STORY_ID' is invalid. Must match [SLV]-[0-9]+ (e.g. S-134, L-002, V-007)." >&2
  echo "" >&2
  echo "$USAGE" >&2
  exit 1
fi

# Derive slug — sanitise to lowercase, replace spaces/underscores with hyphens, strip unsafe chars
if [[ -z "$SHORT_TITLE" ]]; then
  SLUG=$(echo "${STORY_ID}" | tr '[:upper:]' '[:lower:]')
else
  SLUG=$(echo "$SHORT_TITLE" | tr '[:upper:]' '[:lower:]' | tr ' _' '-' | tr -cd 'a-z0-9-')
fi
if [[ -z "$SLUG" ]]; then
  echo "Error: short-title '$SHORT_TITLE' produced an empty slug after sanitisation." >&2
  exit 1
fi

BRANCH="feature/${STORY_ID}-${SLUG}"
WORKTREE_DIR=".claude/worktrees/${STORY_ID}"

# ── EC4: ensure dev is not behind remote ─────────────────────────────────────
echo "Fetching origin/dev ..."
git fetch origin dev --quiet || { echo "Warning: could not reach origin; proceeding with local dev." >&2; }
LOCAL=$(git rev-parse dev 2>/dev/null || echo "")
REMOTE=$(git rev-parse origin/dev 2>/dev/null || echo "")
if [[ -n "$LOCAL" && -n "$REMOTE" && "$LOCAL" != "$REMOTE" ]]; then
  # Warn only when local is behind (REMOTE is not reachable from LOCAL)
  if ! git merge-base --is-ancestor "$REMOTE" "$LOCAL" 2>/dev/null; then
    echo "Warning: local dev is behind origin/dev. Run: git checkout dev && git pull origin dev" >&2
  fi
fi

# ── EC1: branch must not already exist (local or remote) ─────────────────────
if git show-ref --verify --quiet "refs/heads/$BRANCH"; then
  echo "Error: branch '$BRANCH' already exists locally. Delete it first or choose a different short title." >&2
  exit 1
fi
if git ls-remote --heads origin "$BRANCH" 2>/dev/null | grep -q .; then
  echo "Error: branch '$BRANCH' already exists on origin. Delete it first or choose a different short title." >&2
  exit 1
fi

# ── EC2: worktree dir must not already exist ─────────────────────────────────
if [[ -d "$WORKTREE_DIR" ]]; then
  read -r -p "Worktree '$WORKTREE_DIR' already exists. Remove and recreate? [y/N] " confirm
  if [[ "$(echo "$confirm" | tr '[:upper:]' '[:lower:]')" == "y" ]]; then
    git worktree remove --force "$WORKTREE_DIR" 2>/dev/null || rm -rf "$WORKTREE_DIR"
  else
    echo "Aborted." >&2
    exit 1
  fi
fi

# ── Ensure worktree parent exists ────────────────────────────────────────────
mkdir -p "$(dirname "$WORKTREE_DIR")"

# ── Create branch from dev and worktree ──────────────────────────────────────
echo "Creating branch '$BRANCH' from dev ..."
git worktree add "$WORKTREE_DIR" -b "$BRANCH" dev

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  Branch:   $BRANCH"
echo "  Worktree: $WORKTREE_DIR"
echo ""
echo "  Next steps:"
echo "    cd $WORKTREE_DIR"
echo "    npm install"
echo "    # implement story, then:"
echo "    /story-run ${STORY_ID}"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
