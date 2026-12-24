-- L-001: add the dashboard.view permission for the Admin role.
-- Design §8.3: the owner confirmed Super Admin and Admin may see /admin/dashboard;
-- Editor may not.
--
-- Super Admin is deliberately NOT seeded here and never is — requireStaff() and
-- the sidebar's hasPermission() both short-circuit for super_admin, so it passes
-- every permission check by role.
--
-- Editor is deliberately NOT seeded: "Editor may not" is a product rule, not a
-- default. supabase/tests/admin-dashboard.test.sql asserts the row is absent.
--
-- This must land together with dashboard.view in ADMIN_PERMISSIONS
-- (lib/auth/permissions.ts), or supabase/tests/permission-map.test.ts fails.

BEGIN;

INSERT INTO public.role_permissions (role, action)
VALUES ('admin', 'dashboard.view')
ON CONFLICT (role, action) DO NOTHING;

COMMIT;
