-- S-105: pgTAP RLS test — Super Admin rows never appear via service-role exclusion
-- and RLS policy ensures non-super-admin users cannot read super_admin user_roles rows.
-- Run with: supabase test db

BEGIN;
SELECT plan(4);

-- ─── Setup ────────────────────────────────────────────────────────────────────

-- Create a super_admin user and a customer user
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

-- ─── AC3: Super Admin row in user_roles is invisible to non-super-admin callers ──

-- Set session to simulate an Admin (non-super-admin) caller
SET LOCAL role = authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated","app_metadata":{"role":"admin"}}';

SELECT is(
  (SELECT COUNT(*)::int FROM public.user_roles WHERE role = 'super_admin'),
  0,
  'AC3: Admin caller cannot see super_admin rows in user_roles via RLS'
);

-- Reset to service role
RESET role;
RESET "request.jwt.claims";

-- ─── AC3: Super Admin profile row not visible to Admin via RLS ───────────────

SET LOCAL role = authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated","app_metadata":{"role":"admin"}}';

SELECT is(
  (SELECT COUNT(*)::int FROM public.profiles p
   WHERE p.id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  0,
  'AC3: Admin caller cannot read Super Admin profile row via RLS'
);

RESET role;
RESET "request.jwt.claims";

-- ─── Service-role check: super_admin IS visible via service role (for exclusion query) ──

SELECT is(
  (SELECT COUNT(*)::int FROM public.user_roles WHERE role = 'super_admin' AND user_id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  1,
  'Service role can read super_admin user_roles row (needed to build exclusion list)'
);

-- ─── Customer row IS visible to Admin via RLS ────────────────────────────────

SET LOCAL role = authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated","app_metadata":{"role":"admin"}}';

SELECT is(
  (SELECT COUNT(*)::int FROM public.profiles WHERE id = 'bbbbbbbb-0000-4000-8000-000000000002'),
  1,
  'Admin caller can read customer profile row via RLS'
);

RESET role;
RESET "request.jwt.claims";

SELECT * FROM finish();
ROLLBACK;
