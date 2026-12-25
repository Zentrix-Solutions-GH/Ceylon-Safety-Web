-- L-017: RLS tests for admin_audit_log — deny anon, customer, non-SA staff; allow super_admin
-- pgTAP tests: run against the fully-migrated database.
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;
SELECT * FROM no_plan();

-- ─────────────────────────────────────────────────────────────────────────────
-- Seed data
-- All IDs start with b17… to avoid collision with other test files.
-- ─────────────────────────────────────────────────────────────────────────────

INSERT INTO public.profiles (id, display_name, email, status)
VALUES
  ('b1700001-0000-0000-0000-000000000001', 'SA L017',      'sa.l017@test.invalid',      'active'),
  ('b1700001-0000-0000-0000-000000000002', 'Admin L017',   'admin.l017@test.invalid',   'active'),
  ('b1700001-0000-0000-0000-000000000003', 'Editor L017',  'editor.l017@test.invalid',  'active'),
  ('b1700001-0000-0000-0000-000000000004', 'Cust L017',    'cust.l017@test.invalid',    'active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_roles (user_id, role, granted_by)
VALUES
  ('b1700001-0000-0000-0000-000000000001', 'super_admin', 'b1700001-0000-0000-0000-000000000001'),
  ('b1700001-0000-0000-0000-000000000002', 'admin',       'b1700001-0000-0000-0000-000000000001'),
  ('b1700001-0000-0000-0000-000000000003', 'editor',      'b1700001-0000-0000-0000-000000000001')
ON CONFLICT DO NOTHING;

-- Give admin the audit.read permission (matches the existing test fixture pattern)
INSERT INTO public.role_permissions (role, action)
VALUES ('admin', 'audit.read')
ON CONFLICT DO NOTHING;

-- Seed one audit row (as postgres / service_role, bypasses RLS)
INSERT INTO public.admin_audit_log (actor_id, action, entity_type, entity_id)
VALUES ('b1700001-0000-0000-0000-000000000002', 'settings.change', 'settings', 'site');

-- ─────────────────────────────────────────────────────────────────────────────
-- RLS: anon role cannot SELECT from admin_audit_log
-- ─────────────────────────────────────────────────────────────────────────────

SET ROLE anon;
SELECT ok(
  (SELECT COUNT(*) FROM public.admin_audit_log) = 0,
  'L-017 RLS: anon sees 0 rows from admin_audit_log'
);
RESET ROLE;

-- ─────────────────────────────────────────────────────────────────────────────
-- RLS: authenticated customer (no role row) cannot SELECT from admin_audit_log
-- ─────────────────────────────────────────────────────────────────────────────

SET ROLE authenticated;
SET LOCAL request.jwt.claims TO '{"sub":"b1700001-0000-0000-0000-000000000004","role":"authenticated"}';
SELECT ok(
  (SELECT COUNT(*) FROM public.admin_audit_log) = 0,
  'L-017 RLS: customer sees 0 rows from admin_audit_log'
);
RESET ROLE;

-- ─────────────────────────────────────────────────────────────────────────────
-- RLS: editor (staff, no audit.read permission) cannot SELECT
-- ─────────────────────────────────────────────────────────────────────────────

SET ROLE authenticated;
SET LOCAL request.jwt.claims TO '{"sub":"b1700001-0000-0000-0000-000000000003","role":"authenticated"}';
SELECT ok(
  (SELECT COUNT(*) FROM public.admin_audit_log) = 0,
  'L-017 RLS: editor without audit.read sees 0 rows from admin_audit_log'
);
RESET ROLE;

-- ─────────────────────────────────────────────────────────────────────────────
-- RLS: super_admin CAN SELECT from admin_audit_log
-- has_permission() short-circuits for super_admin (always returns true),
-- so no explicit role_permissions row is needed for super_admin.
-- ─────────────────────────────────────────────────────────────────────────────

SET ROLE authenticated;
SET LOCAL request.jwt.claims TO '{"sub":"b1700001-0000-0000-0000-000000000001","role":"authenticated"}';
SELECT ok(
  (SELECT COUNT(*) FROM public.admin_audit_log) > 0,
  'L-017 RLS: super_admin can read rows from admin_audit_log'
);
RESET ROLE;

-- ─────────────────────────────────────────────────────────────────────────────
-- RLS: admin WITH audit.read permission CAN SELECT (non-SA rows)
-- The policy allows is_staff_member() AND has_permission('audit.read').
-- Admin role has audit.read in role_permissions (seeded above).
-- ─────────────────────────────────────────────────────────────────────────────

SET ROLE authenticated;
SET LOCAL request.jwt.claims TO '{"sub":"b1700001-0000-0000-0000-000000000002","role":"authenticated"}';
SELECT ok(
  (SELECT COUNT(*) FROM public.admin_audit_log) > 0,
  'L-017 RLS: admin with audit.read can read non-SA rows from admin_audit_log'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
