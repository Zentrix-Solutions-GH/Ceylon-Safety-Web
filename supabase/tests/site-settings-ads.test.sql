-- S-112: RLS tests for site_settings — ads group
-- AC5: Admin cannot write ads keys; anon can read ads keys but not others.
-- Run with: supabase test db

BEGIN;
SELECT plan(4);

-- ─── Helper: set JWT for admin role ──────────────────────────────────────────

CREATE OR REPLACE FUNCTION pg_temp.set_admin_jwt(p_id uuid) RETURNS void AS $$
BEGIN
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', p_id::text, 'role', 'authenticated', 'user_role', 'admin')::text,
    true
  );
END;
$$ LANGUAGE plpgsql;

-- ─── Helper: set JWT for anon role ───────────────────────────────────────────

CREATE OR REPLACE FUNCTION pg_temp.set_anon_jwt() RETURNS void AS $$
BEGIN
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('role', 'anon')::text,
    true
  );
END;
$$ LANGUAGE plpgsql;

-- ─── Fixtures ────────────────────────────────────────────────────────────────

DO $$
DECLARE
  v_admin uuid := 'ad120000-0000-0000-0000-000000000001'::uuid;
BEGIN
  INSERT INTO auth.users (id, email, encrypted_password, role)
  VALUES (v_admin, 'admin_s112@test.invalid', 'x', 'authenticated')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles (id, email, display_name)
  VALUES (v_admin, 'admin_s112@test.invalid', 'Admin S112')
  ON CONFLICT (id) DO NOTHING;

  -- Grant admin role via user_roles (PK is user_id)
  INSERT INTO public.user_roles (user_id, role)
  VALUES (v_admin, 'admin')
  ON CONFLICT (user_id) DO UPDATE SET role = 'admin';

  -- Set adsense_client_id to a known test value (key already exists from migrations).
  -- The check_settings_group trigger allows writes when current_setting('role') = 'service_role'.
  PERFORM set_config('role', 'service_role', true);
  UPDATE public.site_settings
  SET value = '"ca-pub-test"'::jsonb
  WHERE key = 'adsense_client_id';
  PERFORM set_config('role', 'none', true);
END;
$$;

-- ─── AC5 Test 1: Admin JWT throws when trying to UPDATE adsense_client_id ────
-- The settings group trigger raises exception 23001 for non-service-role writes.
-- Set admin JWT, then try the update.
DO $set_jwt$
DECLARE
  v_admin uuid := 'ad120000-0000-0000-0000-000000000001'::uuid;
BEGIN
  PERFORM pg_temp.set_admin_jwt(v_admin);
END;
$set_jwt$;

SELECT throws_ok(
  $test1$UPDATE public.site_settings SET value = '"ca-pub-hacked"'::jsonb WHERE key = 'adsense_client_id'$test1$,
  '23001',
  NULL,
  'AC5: Admin JWT UPDATE on adsense_client_id raises restrict_violation (settings group trigger blocks)'
);

-- Reset JWT to service role (empty claims = service role in Supabase local)
DO $reset_jwt$
BEGIN
  PERFORM set_config('request.jwt.claims', '{}', true);
END;
$reset_jwt$;

-- ─── AC5 Test 2: Value unchanged after blocked UPDATE ────────────────────────
SELECT is(
  (SELECT value::text FROM public.site_settings WHERE key = 'adsense_client_id'),
  '"ca-pub-test"',
  'AC5: adsense_client_id value unchanged after blocked admin UPDATE'
);

-- ─── AC5 Test 3: Anonymous can SELECT ads group (public rows) ────────────────
DO $anon_jwt$ BEGIN PERFORM pg_temp.set_anon_jwt(); END $anon_jwt$;

SELECT ok(
  (SELECT count(*) > 0 FROM public.site_settings WHERE setting_group = 'ads'),
  'AC5: Anonymous can SELECT public rows from ads setting_group'
);

-- ─── AC5 Test 4: Anonymous cannot SELECT non-public ads rows ─────────────────
SELECT ok(
  (SELECT count(*) = 0 FROM public.site_settings WHERE setting_group = 'ads' AND is_public = false),
  'AC5: Anonymous cannot SELECT non-public rows in ads setting_group'
);

SELECT * FROM finish();
ROLLBACK;
