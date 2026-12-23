#!/usr/bin/env bash
# hooks/context-reminder.sh
# SessionStart hook: print context management reminders.
# Non-blocking (exit 0 always) — informational only.

set -euo pipefail

BRANCH="$(git branch --show-current 2>/dev/null || echo "unknown")"

echo ""
echo "════════════════════════════════════════════════"
echo "  CeylonSafety — context window rules"
echo "  Hard limit: 230 000 tokens per session"
echo ""
echo "  ✓ One story per session — /clear between stories"
echo "  ✓ Run /compact before spawning agents or at 150k+"
echo "  ✓ State lives in the story file (docs/stories/ or STORIES.local.md), not chat"
echo "  ✓ Agents are fresh (no history inheritance)"
echo ""
# The test and the extraction must agree. With "^feature/[SLV]-" here, a branch
# like feature/S-foo entered the branch, the digit grep then matched nothing, and
# under `set -euo pipefail` the assignment killed a hook that promises to always
# exit 0. Both now require digits. (L-002)
if echo "$BRANCH" | grep -qE "^feature/[SLV]-[0-9]+"; then
  STORY_ID="$(echo "$BRANCH" | grep -oE '[SLV]-[0-9]+' | head -1)"
  echo "  Current branch: $BRANCH"
  echo "  Resume with: /story-run $STORY_ID"
else
  echo "  Current branch: $BRANCH"
  echo "  Start a story with: /story-new \"description\""
fi
echo "════════════════════════════════════════════════"
echo ""

exit 0
