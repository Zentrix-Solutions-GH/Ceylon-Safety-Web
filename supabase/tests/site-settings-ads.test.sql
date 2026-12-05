-- S-112: RLS tests for site_settings — ads group
-- AC5: Admin cannot write ads keys; anon can read ads keys but not others.
-- Run with: supabase test db

BEGIN;
SELECT plan(3);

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

  INSERT INTO public.profiles (id, email, display_name, role)
  VALUES (v_admin, 'admin_s112@test.invalid', 'Admin S112', 'admin')
  ON CONFLICT (id) DO NOTHING;

  -- Seed an ads setting row (anon public read)
  INSERT INTO public.site_settings (key, value, setting_group, is_public)
  VALUES ('adsense_client_id', '"ca-pub-test"'::jsonb, 'ads', true)
  ON CONFLICT (key) DO NOTHING;

  -- Seed a non-ads setting row
  INSERT INTO public.site_settings (key, value, setting_group, is_public)
  VALUES ('contact_email', '"test@example.com"'::jsonb, 'contact', true)
  ON CONFLICT (key) DO NOTHING;
END;
$$;

-- ─── AC5 Test 1: Admin JWT cannot UPDATE adsense_client_id ───────────────────

SELECT lives_ok(
  $$
  DO $$
  DECLARE
    v_admin uuid := 'ad120000-0000-0000-0000-000000000001'::uuid;
    v_result record;
  BEGIN
    PERFORM pg_temp.set_admin_jwt(v_admin);
    -- This UPDATE should be blocked by RLS; we just check it doesn't succeed
    UPDATE public.site_settings
    SET value = '"ca-pub-hacked"'::jsonb
    WHERE key = 'adsense_client_id';
    -- If the row was actually changed, that's a problem checked in next test
  END;
  $$
  $$,
  'AC5: Admin UPDATE on adsense_client_id does not throw (RLS silently blocks)'
);

SELECT is(
  (
    SELECT value::text
    FROM public.site_settings
    WHERE key = 'adsense_client_id'
  ),
  '"ca-pub-test"',
  'AC5: adsense_client_id value was NOT changed by admin JWT UPDATE (RLS blocked it)'
);

-- ─── AC5 Test 2: Anonymous can SELECT ads group ──────────────────────────────
-- Switch to anonymous JWT before testing anon read access
DO $$ BEGIN PERFORM pg_temp.set_anon_jwt(); END $$;

SELECT ok(
  (
    SELECT count(*) > 0
    FROM public.site_settings
    WHERE setting_group = 'ads'
  ),
  'AC5: Anonymous can SELECT rows from ads setting_group'
);

SELECT * FROM finish();
ROLLBACK;
