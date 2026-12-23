-- L-001: admin dashboard aggregate views.
-- Design: docs/superpowers/specs/2026-12-23-ceylonsafety-admin-dashboard-design.md
--   §5.1  the money rule — chargebacks are excluded from income and order counts
--   §8.1.1 "registered users (staff excluded)"
--   §8.3  dashboard.view is seeded for admin and must NOT be seeded for editor
--   §8.3.1 service-role-only access: anon, a customer and an editor cannot read
--   §8.5  one assertion per row of the access table
-- All IDs start with d00… to avoid collision with other test files.

BEGIN;
SELECT * FROM no_plan();

-- ─────────────────────────────────────────────────────────────────────────────
-- Seed
-- ─────────────────────────────────────────────────────────────────────────────

-- Pages + revisions (required FKs for orders)
INSERT INTO public.pages (id, slug, title)
VALUES
  ('d0000010-0000-0000-0000-000000000001', 'terms-l001',  'Terms L001'),
  ('d0000010-0000-0000-0000-000000000002', 'refund-l001', 'Refund L001')
ON CONFLICT DO NOTHING;

INSERT INTO public.page_revisions (id, page_id, version, published_at)
VALUES
  ('d0000011-0000-0000-0000-000000000001', 'd0000010-0000-0000-0000-000000000001', 1, now()),
  ('d0000011-0000-0000-0000-000000000002', 'd0000010-0000-0000-0000-000000000002', 1, now())
ON CONFLICT DO NOTHING;

-- Profiles: one super admin, one admin, one editor, two plain customers.
INSERT INTO public.profiles (id, display_name, email, status, created_at)
VALUES
  ('d0000001-0000-0000-0000-000000000001', 'L001 SA',    'sa.l001@test.invalid',    'active', now()),
  ('d0000001-0000-0000-0000-000000000002', 'L001 Admin', 'admin.l001@test.invalid', 'active', now()),
  ('d0000001-0000-0000-0000-000000000003', 'L001 Edit',  'edit.l001@test.invalid',  'active', now()),
  ('d0000001-0000-0000-0000-000000000004', 'L001 Cust1', 'cust1.l001@test.invalid', 'active', now()),
  ('d0000001-0000-0000-0000-000000000005', 'L001 Cust2', 'cust2.l001@test.invalid', 'active', now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_roles (user_id, role, granted_by)
VALUES
  ('d0000001-0000-0000-0000-000000000001', 'super_admin', 'd0000001-0000-0000-0000-000000000001'),
  ('d0000001-0000-0000-0000-000000000002', 'admin',       'd0000001-0000-0000-0000-000000000001'),
  ('d0000001-0000-0000-0000-000000000003', 'editor',      'd0000001-0000-0000-0000-000000000001')
ON CONFLICT DO NOTHING;

-- One paid order and one chargeback order, both in the current Colombo month
-- and both carrying paid_at — the exact trap §5.1 names.
INSERT INTO public.orders (
  id, order_number, user_id, status,
  subtotal_cents, discount_cents, total_cents,
  terms_revision_id, refund_policy_revision_id, terms_accepted_at,
  payment_provider, paid_at
) VALUES
  ('d0000008-0000-0000-0000-000000000001', 'CS-L001-00001',
   'd0000001-0000-0000-0000-000000000004', 'paid',
   5000, 0, 5000,
   'd0000011-0000-0000-0000-000000000001', 'd0000011-0000-0000-0000-000000000002', now(),
   'payhere', now()),
  ('d0000008-0000-0000-0000-000000000002', 'CS-L001-00002',
   'd0000001-0000-0000-0000-000000000005', 'chargeback',
   9000, 0, 9000,
   'd0000011-0000-0000-0000-000000000001', 'd0000011-0000-0000-0000-000000000002', now(),
   'payhere', now()),
  -- A bank transfer, also paid: §5.1 says both providers count.
  ('d0000008-0000-0000-0000-000000000003', 'CS-L001-00003',
   'd0000001-0000-0000-0000-000000000004', 'paid',
   2000, 0, 2000,
   'd0000011-0000-0000-0000-000000000001', 'd0000011-0000-0000-0000-000000000002', now(),
   'bank_transfer', now())
ON CONFLICT (id) DO NOTHING;

-- ─────────────────────────────────────────────────────────────────────────────
-- §8.1 shape: always 12 rolling Colombo months, newest last
-- ─────────────────────────────────────────────────────────────────────────────

SELECT is(
  (SELECT COUNT(*)::int FROM public.admin_dashboard_monthly),
  12,
  'admin_dashboard_monthly always returns exactly 12 months'
);

SELECT is(
  (SELECT MAX(month_start) FROM public.admin_dashboard_monthly),
  date_trunc('month', (now() AT TIME ZONE 'Asia/Colombo'))::date,
  'the window ends with the current Asia/Colombo month'
);

SELECT is(
  (SELECT MIN(month_start) FROM public.admin_dashboard_monthly),
  (date_trunc('month', (now() AT TIME ZONE 'Asia/Colombo')) - interval '11 months')::date,
  'the window opens 11 months before the current Colombo month'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.admin_dashboard_monthly
    WHERE gross_cents IS NULL OR paid_orders IS NULL OR users_total IS NULL),
  0,
  'months with no data return zero, never NULL — the chart always has 12 points'
);

-- ─────────────────────────────────────────────────────────────────────────────
-- §5.1 the money rule: chargebacks excluded, both providers counted
-- ─────────────────────────────────────────────────────────────────────────────

-- The fixtures above add two paid orders (one payhere, one bank transfer,
-- 7000 cents together) and one chargeback (9000 cents) in the current month.
-- Assertions compare the view against the rule rather than against a fixed
-- number, because the dev seed also has orders in this month.

SELECT is(
  (SELECT paid_orders FROM public.admin_dashboard_monthly
    WHERE month_start = date_trunc('month', (now() AT TIME ZONE 'Asia/Colombo'))::date),
  (SELECT COUNT(*) FROM public.orders
    WHERE status = 'paid'
      AND date_trunc('month', (paid_at AT TIME ZONE 'Asia/Colombo'))::date
          = date_trunc('month', (now() AT TIME ZONE 'Asia/Colombo'))::date),
  'paid_orders counts status = ''paid'' rows only'
);

SELECT is(
  (SELECT gross_cents FROM public.admin_dashboard_monthly
    WHERE month_start = date_trunc('month', (now() AT TIME ZONE 'Asia/Colombo'))::date),
  (SELECT COALESCE(SUM(total_cents), 0) FROM public.orders
    WHERE status = 'paid'
      AND date_trunc('month', (paid_at AT TIME ZONE 'Asia/Colombo'))::date
          = date_trunc('month', (now() AT TIME ZONE 'Asia/Colombo'))::date),
  'gross_cents sums status = ''paid'' totals, both payment providers, nothing subtracted'
);

-- The trap §5.1 names: filtering on paid_at alone would pull the chargeback in.
-- These prove the fixtures really do exercise it, so the two assertions above
-- cannot pass by accident on a month with no charged-back orders.
SELECT ok(
  (SELECT COUNT(*) FROM public.orders
    WHERE status = 'chargeback'
      AND paid_at IS NOT NULL
      AND date_trunc('month', (paid_at AT TIME ZONE 'Asia/Colombo'))::date
          = date_trunc('month', (now() AT TIME ZONE 'Asia/Colombo'))::date) > 0,
  'the fixture really does include a chargeback carrying paid_at this month'
);

SELECT ok(
  (SELECT gross_cents FROM public.admin_dashboard_monthly
    WHERE month_start = date_trunc('month', (now() AT TIME ZONE 'Asia/Colombo'))::date)
  <
  (SELECT COALESCE(SUM(total_cents), 0) FROM public.orders
    WHERE paid_at IS NOT NULL
      AND date_trunc('month', (paid_at AT TIME ZONE 'Asia/Colombo'))::date
          = date_trunc('month', (now() AT TIME ZONE 'Asia/Colombo'))::date),
  'gross_cents is strictly below a paid_at-only sum — the chargeback is excluded'
);

SELECT ok(
  (SELECT paid_orders FROM public.admin_dashboard_monthly
    WHERE month_start = date_trunc('month', (now() AT TIME ZONE 'Asia/Colombo'))::date)
  <
  (SELECT COUNT(*) FROM public.orders
    WHERE paid_at IS NOT NULL
      AND date_trunc('month', (paid_at AT TIME ZONE 'Asia/Colombo'))::date
          = date_trunc('month', (now() AT TIME ZONE 'Asia/Colombo'))::date),
  'paid_orders is strictly below a paid_at-only count — the chargeback is excluded'
);

-- ─────────────────────────────────────────────────────────────────────────────
-- §8.1.1 registered users: staff excluded, cumulative
-- ─────────────────────────────────────────────────────────────────────────────

SELECT is(
  (SELECT users_total FROM public.admin_dashboard_monthly
    WHERE month_start = date_trunc('month', (now() AT TIME ZONE 'Asia/Colombo'))::date),
  (SELECT COUNT(*) FROM public.profiles p
    WHERE p.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id)),
  'users_total counts live profiles with no user_roles row (every staff role excluded)'
);

SELECT ok(
  (SELECT users_total FROM public.admin_dashboard_monthly
    WHERE month_start = date_trunc('month', (now() AT TIME ZONE 'Asia/Colombo'))::date)
  <
  (SELECT COUNT(*) FROM public.profiles WHERE deleted_at IS NULL),
  'the dashboard user figure is lower than the public home counter, which keeps staff'
);

SELECT ok(
  (SELECT bool_and(users_total >= prev)
     FROM (SELECT users_total,
                  LAG(users_total, 1, 0::bigint) OVER (ORDER BY month_start) AS prev
             FROM public.admin_dashboard_monthly) s),
  'the user line is cumulative — it never falls month to month'
);

-- ─────────────────────────────────────────────────────────────────────────────
-- §6 counters use the home_counters published definition
-- ─────────────────────────────────────────────────────────────────────────────

SELECT is(
  (SELECT published_documents FROM public.admin_dashboard_counters),
  (SELECT COUNT(*) FROM public.documents
    WHERE status = 'published' AND published_at <= now() AND deleted_at IS NULL),
  'published_documents uses the home_counters definition'
);

SELECT is(
  (SELECT published_articles FROM public.admin_dashboard_counters),
  (SELECT COUNT(*) FROM public.articles
    WHERE status = 'published' AND published_at <= now() AND deleted_at IS NULL),
  'published_articles uses the home_counters definition'
);

SELECT is(
  (SELECT published_videos FROM public.admin_dashboard_counters),
  (SELECT COUNT(*) FROM public.videos
    WHERE status = 'published' AND published_at <= now() AND deleted_at IS NULL),
  'published_videos uses the home_counters definition'
);

SELECT ok(
  (SELECT COUNT(*) FROM public.admin_dashboard_downloads_month_top) <= 5,
  'the downloads preview never returns more than 5 rows'
);

-- ─────────────────────────────────────────────────────────────────────────────
-- §8.3 the permission seed: admin has dashboard.view, editor must not
-- ─────────────────────────────────────────────────────────────────────────────

SELECT is(
  (SELECT COUNT(*)::int FROM public.role_permissions
    WHERE role = 'admin' AND action = 'dashboard.view'),
  1,
  'dashboard.view is seeded for the admin role'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.role_permissions
    WHERE role = 'editor' AND action = 'dashboard.view'),
  0,
  'dashboard.view is NOT seeded for the editor role (owner decision, §8.3)'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.role_permissions
    WHERE role = 'super_admin' AND action = 'dashboard.view'),
  0,
  'super_admin is never seeded — it passes every permission check by role'
);

-- ─────────────────────────────────────────────────────────────────────────────
-- §8.3.1 / §8.5 access: anon, a signed-in customer and an editor are all refused
-- at the database, through every one of the three views.
-- The views are REVOKEd from anon and authenticated, so a direct read raises
-- insufficient_privilege (42501) no matter whose JWT is presented.
-- ─────────────────────────────────────────────────────────────────────────────

-- anon
SET LOCAL ROLE anon;

SELECT throws_ok(
  'SELECT * FROM public.admin_dashboard_monthly',
  '42501',
  NULL,
  'anon cannot read admin_dashboard_monthly'
);
SELECT throws_ok(
  'SELECT * FROM public.admin_dashboard_counters',
  '42501',
  NULL,
  'anon cannot read admin_dashboard_counters'
);
SELECT throws_ok(
  'SELECT * FROM public.admin_dashboard_downloads_month_top',
  '42501',
  NULL,
  'anon cannot read admin_dashboard_downloads_month_top'
);

RESET ROLE;

-- Signed-in customer
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims TO '{"sub":"d0000001-0000-0000-0000-000000000004","role":"authenticated"}';

SELECT throws_ok(
  'SELECT * FROM public.admin_dashboard_monthly',
  '42501',
  NULL,
  'a signed-in customer cannot read admin_dashboard_monthly'
);
SELECT throws_ok(
  'SELECT * FROM public.admin_dashboard_counters',
  '42501',
  NULL,
  'a signed-in customer cannot read admin_dashboard_counters'
);
SELECT throws_ok(
  'SELECT * FROM public.admin_dashboard_downloads_month_top',
  '42501',
  NULL,
  'a signed-in customer cannot read admin_dashboard_downloads_month_top'
);

RESET ROLE;

-- Editor — staff, but the owner decided Editor may not see the dashboard.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims TO '{"sub":"d0000001-0000-0000-0000-000000000003","role":"authenticated"}';

SELECT throws_ok(
  'SELECT * FROM public.admin_dashboard_monthly',
  '42501',
  NULL,
  'an editor cannot read admin_dashboard_monthly'
);
SELECT throws_ok(
  'SELECT * FROM public.admin_dashboard_counters',
  '42501',
  NULL,
  'an editor cannot read admin_dashboard_counters'
);
SELECT throws_ok(
  'SELECT * FROM public.admin_dashboard_downloads_month_top',
  '42501',
  NULL,
  'an editor cannot read admin_dashboard_downloads_month_top'
);

SELECT is(
  (SELECT public.has_permission('dashboard.view')),
  false,
  'has_permission(dashboard.view) is false for an editor'
);

RESET ROLE;

-- An admin passes the permission check the server gate uses.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims TO '{"sub":"d0000001-0000-0000-0000-000000000002","role":"authenticated"}';

SELECT is(
  (SELECT public.has_permission('dashboard.view')),
  true,
  'has_permission(dashboard.view) is true for an admin'
);

RESET ROLE;

-- No SECURITY DEFINER RPC was introduced for the dashboard, so there is no
-- PostgREST-callable function that could bypass the server gate (§8.3.1).
SELECT is(
  (SELECT COUNT(*)::int
     FROM pg_proc p
     JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname LIKE 'admin_dashboard%'),
  0,
  'no admin_dashboard RPC exists — the views are the only aggregate surface'
);

SELECT * FROM finish();
ROLLBACK;
