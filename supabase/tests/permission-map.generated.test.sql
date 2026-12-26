-- GENERATED FILE — DO NOT EDIT BY HAND.
-- Source: lib/auth/permissions.ts via scripts/gen-permission-map-sql.ts
-- Regenerate: npx tsx scripts/gen-permission-map-sql.ts
--
-- L-006: enforces the auth-design §11 invariant that the TypeScript permission
-- map and the seeded role_permissions rows cannot disagree. Both directions are
-- checked: a row seeded but unmapped (the L-004 defect, which silently removed a
-- nav link from Admins) and a mapped permission never seeded (which would let
-- server code believe in a permission the database will refuse).
--
-- Server-only permissions are deliberately NOT compared. They are granted in
-- server code only and are never seeded as role_permissions rows, so including
-- them would make every set_eq below fail. Current list, from
-- SERVER_ONLY_PERMISSIONS in lib/auth/permissions.ts:
--   orders.grant
--   support.download

BEGIN;
SELECT plan(4);

-- admin: 21 permission(s) from PERMISSION_MAP.admin
SELECT set_eq(
  $$ SELECT action FROM public.role_permissions WHERE role = 'admin' $$,
  $$ VALUES
    ('articles.*'::text),
    ('authors.*'),
    ('bank_transfers.review'),
    ('banners.read'),
    ('banners.write'),
    ('comments.moderate'),
    ('coupons.*'),
    ('courses.*'),
    ('dashboard.view'),
    ('documents.*'),
    ('download_requests.review'),
    ('email_logs.read'),
    ('media.upload'),
    ('orders.export'),
    ('orders.read'),
    ('pages.publish'),
    ('settings.site'),
    ('trainers.*'),
    ('users.read'),
    ('users.suspend'),
    ('videos.*')
  $$,
  'admin: role_permissions rows match PERMISSION_MAP.admin exactly (auth-design §11)'
);

-- editor: 15 permission(s) from PERMISSION_MAP.editor
SELECT set_eq(
  $$ SELECT action FROM public.role_permissions WHERE role = 'editor' $$,
  $$ VALUES
    ('articles.*'::text),
    ('authors.*'),
    ('bank_transfers.review'),
    ('banners.read'),
    ('banners.write'),
    ('comments.moderate'),
    ('coupons.*'),
    ('courses.*'),
    ('documents.*'),
    ('download_requests.review'),
    ('media.upload'),
    ('orders.read'),
    ('pages.publish'),
    ('trainers.*'),
    ('videos.*')
  $$,
  'editor: role_permissions rows match PERMISSION_MAP.editor exactly (auth-design §11)'
);

-- super_admin is a known role with no PERMISSION_MAP entry: it must hold no rows.
SELECT is_empty(
  $$ SELECT action FROM public.role_permissions WHERE role = 'super_admin' $$,
  'super_admin holds no role_permissions rows (it short-circuits every permission check)'
);

-- Catch-all: no role outside the map may hold rows, including a role this
-- generator has never heard of. Deny-by-default — a role that gains rows
-- without a map entry would pass the database and fail server code.
SELECT is_empty(
  $$ SELECT DISTINCT role FROM public.role_permissions WHERE role NOT IN ('admin', 'editor') $$,
  'no role_permissions rows for a role absent from PERMISSION_MAP'
);

SELECT * FROM finish();
ROLLBACK;
