-- GENERATED FILE — DO NOT EDIT BY HAND.
-- Source: lib/auth/permissions.ts via scripts/gen-permission-map-sql.ts
-- Regenerate: npx tsx scripts/gen-permission-map-sql.ts
--
-- L-006: enforces the auth-design §11 invariant that the TypeScript permission
-- map and the seeded role_permissions rows cannot disagree. Both directions are
-- checked: a row seeded but unmapped (the L-004 defect, which silently removed a
-- nav link from Admins) and a mapped permission never seeded (which would let
-- server code believe in a permission the database will refuse).

BEGIN;
SELECT plan(3);

-- admin: 19 permission(s) from PERMISSION_MAP.admin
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
    ('documents.*'),
    ('download_requests.review'),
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

-- No role outside the map may hold rows: deny-by-default, and a role that
-- gains rows without a map entry would pass the database and fail server code.
SELECT is_empty(
  $$ SELECT DISTINCT role FROM public.role_permissions WHERE role NOT IN ('admin', 'editor') $$,
  'no role_permissions rows for a role absent from PERMISSION_MAP'
);

SELECT * FROM finish();
ROLLBACK;
