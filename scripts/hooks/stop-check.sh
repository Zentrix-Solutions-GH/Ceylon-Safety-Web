#!/usr/bin/env bash
# hooks/stop-check.sh
# Stop hook: run scripts/check.sh before Claude Code exits a session.
# If the check fails on a REAL code error, block the session from closing
# (exit 2). This is the single most important automation: tests must be green
# before the developer is told the work is done.
#
# Smart skips (exit 0, do NOT block) — these are not "work is broken" cases:
#   1. Not on a feature/ branch.
#   2. Changes vs origin/dev are docs/markdown-only (no runnable code).
#   3. Required env vars are missing, so check.sh cannot run meaningfully
#      (local shell without secrets). We report "not verified" instead of
#      blocking — CI runs the real gate with env present.
# Everything else: run check.sh and block on failure.

set -euo pipefail

ROOT="$(git rev-parse --show-toplevel 2>/dev/null || echo "")"
SCRIPT="$ROOT/scripts/check.sh"
[ -f "$SCRIPT" ] || exit 0

# 1. Only on feature branches
BRANCH="$(git branch --show-current 2>/dev/null || echo "")"
if ! echo "$BRANCH" | grep -qE "^feature/"; then
  exit 0
fi

# 2. Skip if the diff vs origin/dev is docs/markdown-only (nothing runnable)
git fetch -q origin dev 2>/dev/null || true
BASE="$(git merge-base origin/dev HEAD 2>/dev/null || echo "")"
if [ -n "$BASE" ]; then
  CHANGED="$(git diff --name-only "$BASE"...HEAD; git diff --name-only HEAD)"
  CODE_CHANGED="$(echo "$CHANGED" | grep -vE '(\.md$|^docs/|^\.claude/)' | grep -vE '^$' || true)"
  if [ -z "$CODE_CHANGED" ]; then
    echo "stop-check: docs/markdown-only changes — skipping check.sh." >&2
    exit 0
  fi
fi

# 3. Skip (not verified) if required env vars are missing — check.sh would only
#    fail on config loading, not on real code problems.
MISSING=""
for v in SUPABASE_SERVICE_ROLE_KEY NEXT_SERVER_ACTIONS_ENCRYPTION_KEY CRON_SECRET RESEND_API_KEY EMAIL_FROM; do
  if [ -z "${!v:-}" ]; then
    MISSING="$MISSING $v"
  fi
done
if [ -n "$MISSING" ] && [ ! -f "$ROOT/.env.local" ]; then
  echo "stop-check: env not configured (missing:$MISSING) — gate NOT VERIFIED, not blocking." >&2
  echo "stop-check: CI runs the real gate with secrets present." >&2
  exit 0
fi

# Otherwise: run the real gate and block on a real failure.
if bash "$SCRIPT"; then
  exit 0
else
  echo "" >&2
  echo "════════════════════════════════════════════" >&2
  echo "  STOP BLOCKED: scripts/check.sh failed." >&2
  echo "  Fix the errors above before ending this session." >&2
  echo "════════════════════════════════════════════" >&2
  exit 2
fi
