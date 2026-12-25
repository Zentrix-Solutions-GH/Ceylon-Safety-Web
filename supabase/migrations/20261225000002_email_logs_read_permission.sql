-- L-018: email_logs.read permission for Admin role and updated RLS policy.
-- Admin already has orders.read but the old email_logs_staff policy gates on
-- orders.* (wildcard), which Admin does not hold. This migration:
--   1. Seeds the email_logs.read permission for Admin (Super Admin and Admin only;
--      Editor excluded — L-018).
--   2. Replaces the old policy with one using has_permission('email_logs.read') so
--      Admin can reach the table, while hiding Super Admin rows from Admins.
--   3. Adds an index for the paginated list query (status + id DESC keyset).

BEGIN;

-- 1. Seed the permission row (idempotent; Editor is deliberately excluded).
INSERT INTO public.role_permissions (role, action)
VALUES ('admin', 'email_logs.read')
ON CONFLICT (role, action) DO NOTHING;

-- 2. Helper function: returns id::text and lower(email) for every super_admin.
--    Used inside the RLS policy so Admin cannot see SA rows.
--    SECURITY DEFINER so the function can read user_roles/profiles past their own RLS,
--    which hides Super Admin rows from Admins (the function owner, postgres, bypasses RLS).
--    The policy stores the function by OID; the authenticated role can invoke it through
--    the policy without needing USAGE on the private schema. A direct call by name is
--    refused (no USAGE on private). GRANT EXECUTE to authenticated is still required
--    so the policy body — which runs as the caller, not under SECURITY DEFINER — can
--    resolve and call the function.
--    search_path='' prevents search-path injection.
CREATE OR REPLACE FUNCTION private.super_admin_refs()
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(array_agg(r), '{}')
  FROM public.user_roles ur
  JOIN public.profiles p ON p.id = ur.user_id
  CROSS JOIN LATERAL (VALUES (p.id::text), (lower(p.email))) v(r)
  WHERE ur.role = 'super_admin'
$$;

-- Revoke direct call from PUBLIC; authenticated gets only what it needs.
-- The private schema has no USAGE grant, so authenticated cannot call this by name directly;
-- the GRANT EXECUTE is consumed only when the policy (stored by OID) invokes it.
REVOKE ALL ON FUNCTION private.super_admin_refs() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.super_admin_refs() TO authenticated;

-- 3. Replace the old policy (which required orders.*, an Admin-absent permission)
--    with one that uses email_logs.read and hides Super Admin rows from Admins.
--    Super Admins see everything (is_super_admin() short-circuits the SA-row filter).
DROP POLICY IF EXISTS email_logs_staff ON public.email_logs;

CREATE POLICY email_logs_staff ON public.email_logs
  FOR SELECT
  TO authenticated
  USING (
    (SELECT public.has_permission('email_logs.read'))
    AND (
      (SELECT public.is_super_admin())
      OR (
        -- Hide rows whose related_type is owner_alert/owner_digest (SA-only system rows).
        COALESCE(related_type, '') NOT IN ('owner_alert', 'owner_digest')
        -- Hide rows addressed to a Super Admin email (case-insensitive).
        AND lower(to_email) <> ALL ((SELECT private.super_admin_refs())::text[])
        -- Hide rows whose related_id is a Super Admin user ID.
        AND COALESCE(related_id, '') <> ALL ((SELECT private.super_admin_refs())::text[])
      )
    )
  );

-- 4. Index for the paginated list query: WHERE status = $1 ORDER BY id DESC.
CREATE INDEX IF NOT EXISTS email_logs_status_id_idx
  ON public.email_logs (status, id DESC);

COMMIT;
