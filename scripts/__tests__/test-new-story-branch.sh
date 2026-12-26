#!/usr/bin/env bash
# Tests for scripts/new-story-branch.sh
# Run from repo root: bash scripts/__tests__/test-new-story-branch.sh

set -euo pipefail

SCRIPT="scripts/new-story-branch.sh"
PASS=0
FAIL=0

pass() { echo "  PASS: $1"; PASS=$((PASS + 1)); }
fail() { echo "  FAIL: $1"; FAIL=$((FAIL + 1)); }

echo "=== new-story-branch.sh tests ==="

# ── EC5: outside repo root ────────────────────────────────────────────────────
_repo_root="$PWD"
_ec5_out=$(cd /tmp && bash "$_repo_root/$SCRIPT" S-999 2>&1) && _ec5_code=0 || _ec5_code=$?
if [[ "$_ec5_code" -eq 1 ]]; then pass "EC5: outside repo root exits 1"; else fail "EC5: outside repo root exits 1 (got exit $_ec5_code)"; fi

# ── EC1, EC2, EC4, happy path — use a temporary git repo ─────────────────────
_tmpdir=$(mktemp -d)
_cleanup() { rm -rf "$_tmpdir"; }
trap _cleanup EXIT

# Set up a minimal fake repo that mirrors what the script expects
(
  cd "$_tmpdir"
  git init -q
  git config user.email "test@test.com"
  git config user.name "Test"
  # Create CLAUDE.md so EC5 passes; create dev branch
  touch CLAUDE.md
  mkdir -p scripts docs
  cp "$_repo_root/$SCRIPT" scripts/new-story-branch.sh
  git add .
  git commit -q -m "init"
  git checkout -q -b dev
  git commit -q --allow-empty -m "dev base"
  # Point origin to itself so ls-remote works without a real remote
  git remote add origin "$_tmpdir"
  git fetch -q origin
  git branch -q --set-upstream-to=origin/dev dev 2>/dev/null || true
)

_run_in_tmp() {
  local out code
  out=$(cd "$_tmpdir" && bash scripts/new-story-branch.sh "$@" 2>&1; echo "EXIT:$?") || true
  code="${out##*EXIT:}"
  echo "$code"
}

_run_in_tmp_out() {
  cd "$_tmpdir" && bash scripts/new-story-branch.sh "$@" 2>&1 || true
}

# EC3: validation. These run inside the temp repo on purpose — if the ID regex
# ever regressed, a rejection case would CREATE a branch and worktree, and in
# the real checkout that means polluting the developer's repo. Here the damage
# is confined to $_tmpdir, which is removed on exit.
assert_rejected() {
  local desc="$1"
  shift
  local code
  code=$(_run_in_tmp "$@")
  if [[ "$code" -eq 1 ]]; then pass "$desc"; else fail "$desc (expected exit 1, got $code)"; fi
}

assert_rejected "EC3a: no args exits 1"
assert_rejected "EC3b: invalid id 'foo' exits 1" "foo"
assert_rejected "EC3c: invalid id 's-123' (lowercase) exits 1" "s-123"
assert_rejected "EC3d: invalid id 'S123' (no hyphen) exits 1" "S123"
assert_rejected "EC3f: invalid prefix 'X-123' exits 1" "X-123"
assert_rejected "EC3g: invalid id 'l-002' (lowercase) exits 1" "l-002"

_usage_out=$(_run_in_tmp_out)
echo "$_usage_out" | grep -q "new-story-branch" \
  && pass "EC3e: usage message contains script name on no args" \
  || fail "EC3e: usage message does not contain script name"

# EC3h: the rejection cases above must not have created anything.
if [[ -z "$(cd "$_tmpdir" && git for-each-ref --format='%(refname)' 'refs/heads/feature/*' | grep -v -E 'feature/(S-800|S-801)' || true)" ]]; then
  pass "EC3h: rejected IDs created no branches"
else
  fail "EC3h: rejected IDs created branches in the temp repo"
fi

# Happy path: creates branch and worktree
_happy_code=$(_run_in_tmp S-800 happy-path)
if [[ "$_happy_code" -eq 0 ]]; then
  pass "Happy path: S-800 exits 0"
else
  fail "Happy path: S-800 exits 0 (got $_happy_code)"
fi
(cd "$_tmpdir" && git show-ref --verify --quiet "refs/heads/feature/S-800-happy-path") \
  && pass "Happy path: branch feature/S-800-happy-path created" \
  || fail "Happy path: branch feature/S-800-happy-path not created"
[[ -d "$_tmpdir/.claude/worktrees/S-800" ]] \
  && pass "Happy path: worktree .claude/worktrees/S-800 created" \
  || fail "Happy path: worktree .claude/worktrees/S-800 not created"

# Check printed output has branch name, worktree path, and next-step command (AC2)
_happy_out=$(_run_in_tmp_out S-801 output-check 2>&1 || true)
echo "$_happy_out" | grep -q "feature/S-801-output-check" \
  && pass "AC2: output contains branch name" \
  || fail "AC2: output does not contain branch name"
echo "$_happy_out" | grep -q "worktrees/S-801" \
  && pass "AC2: output contains worktree path" \
  || fail "AC2: output does not contain worktree path"
echo "$_happy_out" | grep -q "story-run" \
  && pass "AC2: output contains next-step command" \
  || fail "AC2: output does not contain next-step command"

# L-002: the L- and V- prefixes from STORIES.local.md must work end to end.
_l_code=$(_run_in_tmp L-002 local-story)
if [[ "$_l_code" -eq 0 ]]; then pass "L-002: L- prefix exits 0"; else fail "L-002: L- prefix exits 0 (got $_l_code)"; fi
(cd "$_tmpdir" && git show-ref --verify --quiet "refs/heads/feature/L-002-local-story") \
  && pass "L-002: branch feature/L-002-local-story created" \
  || fail "L-002: branch feature/L-002-local-story not created"
[[ -d "$_tmpdir/.claude/worktrees/L-002" ]] \
  && pass "L-002: worktree .claude/worktrees/L-002 created" \
  || fail "L-002: worktree .claude/worktrees/L-002 not created"

_v_code=$(_run_in_tmp V-007 vinura-story)
if [[ "$_v_code" -eq 0 ]]; then pass "L-002: V- prefix exits 0"; else fail "L-002: V- prefix exits 0 (got $_v_code)"; fi
(cd "$_tmpdir" && git show-ref --verify --quiet "refs/heads/feature/V-007-vinura-story") \
  && pass "L-002: branch feature/V-007-vinura-story created" \
  || fail "L-002: branch feature/V-007-vinura-story not created"

# EC1: duplicate branch exits 1
_ec1_code=$(_run_in_tmp S-800 happy-path)   # S-800 branch already exists from happy path
if [[ "$_ec1_code" -eq 1 ]]; then pass "EC1: duplicate local branch exits 1"; else fail "EC1: duplicate local branch exits 1 (got $_ec1_code)"; fi

# EC2: existing worktree dir prompts; answer N → exits 1
mkdir -p "$_tmpdir/.claude/worktrees/S-802"
_ec2_actual=$(echo "N" | (cd "$_tmpdir" && bash scripts/new-story-branch.sh S-802 ec2-test 2>&1); echo "EXIT:$?") || true
_ec2_exit="${_ec2_actual##*EXIT:}"
if [[ "$_ec2_exit" -eq 1 ]]; then pass "EC2: existing worktree + answer N exits 1"; else fail "EC2: existing worktree + answer N exits 1 (got $_ec2_exit)"; fi

# EC2: existing worktree dir prompts; answer Y → removes and recreates
mkdir -p "$_tmpdir/.claude/worktrees/S-803"
_ec2y_actual=$(echo "Y" | (cd "$_tmpdir" && bash scripts/new-story-branch.sh S-803 ec2-yes 2>&1); echo "EXIT:$?") || true
_ec2y_exit="${_ec2y_actual##*EXIT:}"
if [[ "$_ec2y_exit" -eq 0 ]]; then pass "EC2: existing worktree + answer Y exits 0"; else fail "EC2: existing worktree + answer Y exits 0 (got $_ec2y_exit)"; fi
[[ -d "$_tmpdir/.claude/worktrees/S-803" ]] \
  && pass "EC2: worktree recreated after answer Y" \
  || fail "EC2: worktree not recreated after answer Y"

# EC4: always branch from origin/dev — set up a bare repo as origin so fetch works correctly
_bare=$(mktemp -d)
_clone=$(mktemp -d)
_cleanup2() { rm -rf "$_bare" "$_clone"; }
trap '_cleanup; _cleanup2' EXIT
# Create bare origin and clone it
git clone -q --bare "$_tmpdir" "$_bare"
git clone -q "$_bare" "$_clone"
cp "$_tmpdir/scripts/new-story-branch.sh" "$_clone/scripts/new-story-branch.sh"
# Advance origin/dev, then rewind the clone's dev so it is one commit behind.
# (The previous commit-tree | xargs update-ref form was not portable: when
# commit-tree failed, GNU xargs still ran update-ref with no SHA and the ref was
# never moved, so EC4 silently tested nothing on Linux.)
(
  cd "$_clone"
  # The CI runner has no global git identity, and a clone does not inherit the
  # source repo's local config — without this, commit fails with "empty ident name".
  git config user.email "test@test.com"
  git config user.name "Test"
  git commit -q --allow-empty -m "origin-ahead"
  git push -q origin HEAD:dev
  git reset -q --hard HEAD~1
)
# Guard: EC4 is meaningless unless dev really is behind origin/dev.
_ec4_behind=$(cd "$_clone" && git rev-list --count HEAD..origin/dev)
[[ "$_ec4_behind" -ge 1 ]] \
  && pass "EC4 setup: clone dev is behind origin/dev" \
  || fail "EC4 setup: clone dev is NOT behind origin/dev (fixture broken)"
# Run script in clone — dev is checked out AND behind origin/dev, the normal
# state of the main checkout. The story branch must still start at origin/dev.
_run_in_clone() { (cd "$_clone" && bash scripts/new-story-branch.sh "$@" 2>&1; echo "EXIT:$?") || true; }
_clone_rev() { git -C "$_clone" rev-parse --verify --quiet "$1" || echo "missing:$1"; }

_ec4_dev_before=$(_clone_rev refs/heads/dev)
_ec4_out=$(_run_in_clone S-804 ec4-test)
[[ "${_ec4_out##*EXIT:}" -eq 0 ]] \
  && pass "EC4: dev checked out and behind exits 0" \
  || fail "EC4: dev checked out and behind exits 0 (got ${_ec4_out##*EXIT:})"
[[ "$(_clone_rev refs/heads/feature/S-804-ec4-test)" == "$(_clone_rev refs/remotes/origin/dev)" ]] \
  && pass "EC4: new branch starts at origin/dev" \
  || fail "EC4: new branch does not start at origin/dev"
[[ "$(_clone_rev refs/heads/dev)" == "$_ec4_dev_before" ]] \
  && pass "EC4: local dev is left alone" \
  || fail "EC4: local dev was moved"
# A story branch tracking origin/dev would let push/pull target dev by accident.
[[ -z "$(git -C "$_clone" for-each-ref --format='%(upstream)' refs/heads/feature/S-804-ec4-test)" ]] \
  && pass "EC4: new branch has no upstream" \
  || fail "EC4: new branch tracks an upstream"

# EC4: local dev has an unpushed commit — say so, and still use origin/dev
git -C "$_clone" reset -q --hard origin/dev
git -C "$_clone" commit -q --allow-empty -m "local-only"
_ec4a_out=$(_run_in_clone S-805 ec4-ahead)
echo "$_ec4a_out" | grep -q "not on origin/dev" \
  && pass "EC4: unpushed local dev commits warning printed" \
  || fail "EC4: unpushed local dev commits warning not printed"
[[ "$(_clone_rev refs/heads/feature/S-805-ec4-ahead)" == "$(_clone_rev refs/remotes/origin/dev)" ]] \
  && pass "EC4: branch excludes unpushed local dev commits" \
  || fail "EC4: branch does not start at origin/dev when local dev is ahead"

# EC4: origin unreachable — warn and fall back to local dev
git -C "$_clone" remote set-url origin "$_clone/does-not-exist"
_ec4o_out=$(_run_in_clone S-806 ec4-offline)
echo "$_ec4o_out" | grep -q "could not reach origin" \
  && pass "EC4: offline warning printed" \
  || fail "EC4: offline warning not printed"
[[ "$(_clone_rev refs/heads/feature/S-806-ec4-offline)" == "$(_clone_rev refs/heads/dev)" ]] \
  && pass "EC4: offline falls back to local dev" \
  || fail "EC4: offline does not fall back to local dev"

echo ""
echo "Results: $PASS passed, $FAIL failed"
[[ $FAIL -eq 0 ]] && exit 0 || exit 1
