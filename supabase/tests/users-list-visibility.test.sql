-- S-105: pgTAP visibility test — Super Admin rows excluded via service-role .not() query
-- At runtime listUsers runs as service_role (bypasses RLS), so the exclusion comes
-- from the explicit .not("id","in",staffExclude) filter built from user_roles.
-- These tests validate that query-level exclusion works, not RLS policies.
-- Run with: supabase test db

BEGIN;
SELECT plan(4);

-- ─── Setup ────────────────────────────────────────────────────────────────────

INSERT INTO auth.users (id, email, encrypted_password, role, aud)
VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'super@test.invalid', 'x', 'authenticated', 'authenticated'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'customer@test.invalid', 'x', 'authenticated', 'authenticated')
ON CONFLICT DO NOTHING;

INSERT INTO public.profiles (id, email, display_name, status)
VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'super@test.invalid', 'Super Admin', 'active'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'customer@test.invalid', 'Alice Customer', 'active')
ON CONFLICT DO NOTHING;

INSERT INTO public.user_roles (user_id, role, granted_by)
VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'super_admin', NULL)
ON CONFLICT DO NOTHING;

-- ─── AC3: Super Admin profile row NOT returned when filtered via user_roles ──
-- Simulates the .not("id","in",(sa_uuid)) filter that listUsers applies as service_role.

SELECT is(
  (SELECT COUNT(*)::int FROM public.profiles
   WHERE id NOT IN (SELECT user_id FROM public.user_roles)
   AND id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  0,
  'AC3: Super Admin profile excluded when user_roles .not() filter applied (service_role path)'
);

-- ─── AC3: Customer profile IS returned when filtered via user_roles ───────────

SELECT is(
  (SELECT COUNT(*)::int FROM public.profiles
   WHERE id NOT IN (SELECT user_id FROM public.user_roles)
   AND id = 'bbbbbbbb-0000-4000-8000-000000000002'),
  1,
  'AC3: Customer profile visible after user_roles .not() filter applied'
);

-- ─── AC3: user_roles row for super_admin is readable as service_role ──────────
-- getStaffIds() needs to read user_roles as service_role to build the exclusion list.

SELECT is(
  (SELECT COUNT(*)::int FROM public.user_roles
   WHERE role = 'super_admin' AND user_id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  1,
  'Service role can read super_admin user_roles row (needed to build exclusion list)'
);

-- ─── AC3: searching by super_admin email returns zero rows via filter ─────────

SELECT is(
  (SELECT COUNT(*)::int FROM public.profiles
   WHERE id NOT IN (SELECT user_id FROM public.user_roles)
   AND email ILIKE 'super%'),
  0,
  'AC3: email search for super_admin returns empty when user_roles .not() filter applied'
);

SELECT * FROM finish();
ROLLBACK;
