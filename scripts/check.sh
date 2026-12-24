#!/usr/bin/env bash
# scripts/check.sh — run before every commit and in CI
# Usage: bash scripts/check.sh
# Exit code: 0 = all pass, non-zero = something failed

set -euo pipefail

PASS=0
FAIL=0

run() {
  local label="$1"
  shift
  printf '\n── %s ──\n' "$label"
  if "$@"; then
    printf '✓ %s passed\n' "$label"
    PASS=$((PASS + 1))
  else
    printf '✗ %s FAILED\n' "$label"
    FAIL=$((FAIL + 1))
  fi
}

# 1. Lint
run "ESLint" npx eslint . --max-warnings 0

# 2. Type check
run "TypeScript" npx tsc --noEmit

# 3. Unit tests
run "Vitest (unit)" npx vitest run --passWithNoTests

# 3b. Shell script suites (nothing else runs these — L-002)
run "new-story-branch.sh tests" bash scripts/__tests__/test-new-story-branch.sh

# Detect Supabase CLI (prefer global install, fall back to npx)
SUPABASE_CMD="supabase"
if ! command -v supabase &>/dev/null; then
  SUPABASE_CMD="npx supabase"
fi

# 4. pgTAP RLS suite (skipped when Supabase is not running)
if $SUPABASE_CMD status --output json 2>/dev/null | grep -q '"DB_URL"'; then
  # L-001: run EVERY pgTAP file, the same way CI does (`supabase test db` with no
  # argument). The old hand-kept list of three silently skipped each new suite —
  # audit-views.test.sql (found in L-002) and admin-dashboard.test.sql (found in
  # L-001) both passed CI while never running in the local gate. A glob cannot
  # drift. seed.dev.test.sql is excluded here and run below, after the dev seed
  # is applied, because it asserts fixtures that do not exist before that.
  PGTAP_FILES=$(ls supabase/tests/*.test.sql | grep -v '/seed\.dev\.test\.sql$')
  run "pgTAP suites (all of supabase/tests)" $SUPABASE_CMD test db $PGTAP_FILES
  # Apply dev seed (idempotent) then verify AC6 fixture counts
  # Uses docker exec because psql may not be installed on the host
  DB_CONTAINER=$(docker ps --filter name=supabase_db_ --format "{{.Names}}" 2>/dev/null | head -1)
  if [ -n "$DB_CONTAINER" ]; then
    # Apply dev seed (idempotent — file is wrapped in BEGIN/COMMIT)
    { printf "SET app.environment = 'development';\n"; cat supabase/seed.dev.sql; } \
      | docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -q \
      2>&1 | grep -v "^$" || true
    run "pgTAP dev seed suite" $SUPABASE_CMD test db supabase/tests/seed.dev.test.sql

    # EC3: guard must raise and roll back when env != development
    printf '\n── EC3 dev seed guard (execution) ──\n'
    GUARD_ERR=$({ printf "SET app.environment = 'production';\n"; cat supabase/seed.dev.sql; } \
      | docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres 2>&1 || true)
    if echo "$GUARD_ERR" | grep -q "seed.dev.sql is for development only"; then
      printf '✓ EC3 dev seed guard (execution) passed\n'
      PASS=$((PASS + 1))
    else
      printf '✗ EC3 dev seed guard (execution) FAILED — guard did not raise on non-development env\n'
      FAIL=$((FAIL + 1))
    fi
  fi
else
  printf '\n── pgTAP RLS suite ──\n'
  printf '⚠ Supabase not running — skipping pgTAP tests (run supabase start first)\n'
  printf '\n── pgTAP seed suite ──\n'
  printf '⚠ Supabase not running — skipping seed tests (run supabase start first)\n'
  printf '\n── pgTAP dev seed suite ──\n'
  printf '⚠ Supabase not running — skipping dev seed tests (run supabase start first)\n'
fi

# 5. Types file freshness (skipped when Supabase is not running)
if $SUPABASE_CMD status --output json 2>/dev/null | grep -q '"DB_URL"'; then
  printf '\n── Types file freshness ──\n'
  $SUPABASE_CMD gen types typescript --local > /tmp/database.ts.generated
  if diff -q /tmp/database.ts.generated types/database.ts > /dev/null 2>&1; then
    printf '✓ Types file freshness passed\n'
    PASS=$((PASS + 1))
  else
    printf '✗ Types file freshness FAILED — run: npx supabase gen types typescript --local > types/database.ts\n'
    FAIL=$((FAIL + 1))
  fi
else
  printf '\n── Types file freshness ──\n'
  printf '⚠ Supabase not running — skipping types check (run supabase start first)\n'
fi

# 6. AC11: no server session reads in public pages
run "Public pages session check (AC11)" npx tsx scripts/check-public-pages.ts

# 6b. L-006: generated permission-map pgTAP test is in step with lib/auth/permissions.ts
run "Permission map SQL freshness" npx tsx scripts/gen-permission-map-sql.ts --check

# 7. AC5 (S-022): no Google Fonts runtime requests in built output
printf '\n── Google Fonts check (AC5) ──\n'
if [ -d ".next/static" ]; then
  if grep -r 'fonts\.googleapis\.com\|fonts\.gstatic\.com' .next/static/ 2>/dev/null | grep -qv '\.map$'; then
    printf '✗ Google Fonts check (AC5) FAILED — Google Fonts host found in built output\n'
    FAIL=$((FAIL + 1))
  else
    printf '✓ Google Fonts check (AC5) passed\n'
    PASS=$((PASS + 1))
  fi
else
  printf '⚠ No build output found — skipping Google Fonts check (run npm run build first)\n'
fi

# 8. Dev seed guard (EC3): verify the guard pattern exists in seed.dev.sql
printf '\n── Dev seed guard ──\n'
if grep -q "current_setting('app.environment', true)" supabase/seed.dev.sql; then
  printf '✓ Dev seed guard passed\n'
  PASS=$((PASS + 1))
else
  printf '✗ Dev seed guard FAILED — guard pattern missing from supabase/seed.dev.sql\n'
  FAIL=$((FAIL + 1))
fi

# 9. AC8 (S-079): PayHere server-only module must not appear in client bundles.
# Checks both the env var key names (catches the source code being bundled) and the
# function names (catches minified builds where the source strings still appear).
# Note: value-level detection (actual resolved secret) requires a CI build that injects
# a known test secret and greps for it — that is a CI-environment concern, not checked here.
printf '\n── PayHere secret bundle check (AC8/S-079) ──\n'
if [ -d ".next/static" ]; then
  if grep -r 'PAYHERE_SANDBOX_SECRET\|PAYHERE_SECRET\|buildPayHereRequest\|payhereConfig' .next/static/ 2>/dev/null | grep -qv '\.map$'; then
    printf '✗ PayHere secret bundle check FAILED — PayHere server-only code found in client bundle\n'
    FAIL=$((FAIL + 1))
  else
    printf '✓ PayHere secret bundle check passed\n'
    PASS=$((PASS + 1))
  fi
else
  printf '⚠ No build output found — skipping PayHere bundle check (run npm run build first)\n'
fi

# ── Summary ─────────────────────────────────────────────────────────────────
printf '\n════════════════════════════════\n'
printf '  check.sh: %d passed, %d failed\n' "$PASS" "$FAIL"
printf '════════════════════════════════\n'

if [ "$FAIL" -gt 0 ]; then
  printf '\n❌ Fix the failures above before committing.\n\n'
  exit 1
fi

printf '\n✅ All checks passed.\n\n'
