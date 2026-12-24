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

-- Baselines, taken before any fixture so the assertions below can state exactly
-- what each fixture adds, whatever the dev seed already holds.
CREATE TEMP TABLE base_monthly AS SELECT * FROM public.admin_dashboard_monthly;
CREATE TEMP TABLE base_counters AS SELECT * FROM public.admin_dashboard_counters;

-- Instants at Asia/Colombo midnight on the 1st: of this month, and of the month
-- that opens the 12-month window.
CREATE TEMP TABLE bounds AS
SELECT
  date_trunc('month', now() AT TIME ZONE 'Asia/Colombo') AT TIME ZONE 'Asia/Colombo'
    AS this_month,
  (date_trunc('month', now() AT TIME ZONE 'Asia/Colombo') - interval '11 months')
    AT TIME ZONE 'Asia/Colombo' AS window_open;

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
-- Fixtures with edges: other months, Colombo month boundaries, rows that must
-- not be counted
-- ─────────────────────────────────────────────────────────────────────────────

-- Paid orders around the boundaries. One second before Colombo midnight is still
-- the previous month, although in UTC both instants fall in the previous month.
INSERT INTO public.orders (
  id, order_number, user_id, status,
  subtotal_cents, discount_cents, total_cents,
  terms_revision_id, refund_policy_revision_id, terms_accepted_at,
  payment_provider, paid_at
)
SELECT
  f.id::uuid, f.num, 'd0000001-0000-0000-0000-000000000004', 'paid',
  f.cents, 0, f.cents,
  'd0000011-0000-0000-0000-000000000001', 'd0000011-0000-0000-0000-000000000002', now(),
  'payhere', f.paid_at
FROM bounds b
CROSS JOIN LATERAL (VALUES
  -- outside the window by one second
  ('d0000008-0000-0000-0000-000000000011', 'CS-L001-00011', 111, b.window_open - interval '1 second'),
  -- the first instant inside the window
  ('d0000008-0000-0000-0000-000000000012', 'CS-L001-00012', 100, b.window_open),
  -- a month in the middle
  ('d0000008-0000-0000-0000-000000000013', 'CS-L001-00013', 400,
     (date_trunc('month', now() AT TIME ZONE 'Asia/Colombo') - interval '3 months' + interval '14 days')
       AT TIME ZONE 'Asia/Colombo'),
  -- last second of the previous month, first instant of this one
  ('d0000008-0000-0000-0000-000000000014', 'CS-L001-00014', 200, b.this_month - interval '1 second'),
  ('d0000008-0000-0000-0000-000000000015', 'CS-L001-00015', 800, b.this_month)
) AS f(id, num, cents, paid_at);

-- Users: one from before the window, one on each side of this month's boundary,
-- and a soft-deleted one that must never be counted.
INSERT INTO public.profiles (id, display_name, email, status, created_at, deleted_at)
SELECT f.id::uuid, f.name, f.email, 'active', f.created_at, f.deleted_at
FROM bounds b
CROSS JOIN LATERAL (VALUES
  ('d0000001-0000-0000-0000-000000000011', 'L001 Old', 'old.l001@test.invalid',
     b.window_open - interval '1 day', NULL::timestamptz),
  ('d0000001-0000-0000-0000-000000000012', 'L001 Prev', 'prev.l001@test.invalid',
     b.this_month - interval '1 second', NULL),
  ('d0000001-0000-0000-0000-000000000013', 'L001 Edge', 'edge.l001@test.invalid',
     b.this_month, NULL),
  ('d0000001-0000-0000-0000-000000000014', 'L001 Gone', 'gone.l001@test.invalid',
     b.window_open - interval '1 day', now())
) AS f(id, name, email, created_at, deleted_at);

-- Content: for each type one live row, one draft, one scheduled, one soft-deleted.
CREATE TEMP TABLE content_cases (n int, status text, published_at timestamptz, deleted_at timestamptz);
INSERT INTO content_cases VALUES
  (1, 'published', now() - interval '1 day',  NULL),
  (2, 'draft',     now() - interval '1 day',  NULL),
  (3, 'published', now() + interval '7 days', NULL),
  (4, 'published', now() - interval '1 day',  now());

INSERT INTO public.documents (
  id, slug, title, description, doc_kind, file_format, price_cents, category_id,
  status, published_at, deleted_at
)
SELECT
  ('d0000050-0000-0000-0000-00000000000' || n)::uuid, 'l001-doc-' || n, 'L001 Doc ' || n,
  'fixture', 'checklist', 'pptx', 1000, (SELECT id FROM public.categories ORDER BY slug LIMIT 1),
  status, published_at, deleted_at
FROM content_cases;

INSERT INTO public.articles (
  id, locale, slug, title, excerpt, category_id, status, published_at, deleted_at,
  body, body_text, body_version, author_id
)
SELECT
  ('d0000030-0000-0000-0000-00000000000' || n)::uuid, 'en', 'l001-article-' || n, 'L001 Article ' || n,
  'fixture', (SELECT id FROM public.categories ORDER BY slug LIMIT 1), status, published_at, deleted_at,
  '{"type":"doc","content":[]}'::jsonb, '', 1, (SELECT id FROM public.authors ORDER BY slug LIMIT 1)
FROM content_cases;

INSERT INTO public.videos (
  id, locale, title, description, youtube_id, thumbnail_key, thumbnail_source,
  category_id, status, published_at, deleted_at
)
SELECT
  ('d0000040-0000-0000-0000-00000000000' || n)::uuid, 'en', 'L001 Video ' || n, 'fixture',
  'l001video0' || n, 'images/videos/l001/thumb.webp', 'custom',
  (SELECT id FROM public.categories ORDER BY slug LIMIT 1), status, published_at, deleted_at
FROM content_cases;

-- Six more documents to download, so the top list has something to cut off.
INSERT INTO public.documents (
  id, slug, title, description, doc_kind, file_format, price_cents, category_id, status, published_at
)
SELECT
  ('d0000051-0000-0000-0000-00000000000' || n)::uuid, 'l001-dl-' || n, 'L001 Download ' || n,
  'fixture', 'checklist', 'pptx', 1000, (SELECT id FROM public.categories ORDER BY slug LIMIT 1),
  'published', now()
FROM generate_series(1, 6) n;

INSERT INTO public.document_files (
  id, document_id, language, kind, format, file_key, size_bytes, version, is_current, status
)
SELECT
  ('d0000052-0000-0000-0000-00000000000' || n)::uuid,
  ('d0000051-0000-0000-0000-00000000000' || n)::uuid,
  'en', 'full', 'pptx', 'documents/l001/' || n || '.pptx', 1, 1, true, 'ready'
FROM generate_series(1, 6) n;

INSERT INTO public.entitlements (id, user_id, item_type, source, document_id, language, download_limit)
SELECT
  ('d0000053-0000-0000-0000-00000000000' || n)::uuid, 'd0000001-0000-0000-0000-000000000004',
  'document', 'purchase', ('d0000051-0000-0000-0000-00000000000' || n)::uuid, 'en', 100
FROM generate_series(1, 6) n;

-- This month: document 1 four times (one at the boundary instant), document 2
-- three times, documents 3-6 once. Previous month: document 2 ten more times,
-- which would put it first if the month boundary were ignored.
INSERT INTO public.download_logs (entitlement_id, user_id, document_id, document_file_id, downloaded_at)
SELECT
  ('d0000053-0000-0000-0000-00000000000' || f.n)::uuid, 'd0000001-0000-0000-0000-000000000004',
  ('d0000051-0000-0000-0000-00000000000' || f.n)::uuid,
  ('d0000052-0000-0000-0000-00000000000' || f.n)::uuid, f.at
FROM bounds b
CROSS JOIN LATERAL (
  SELECT 1 AS n, b.this_month AS at
  UNION ALL SELECT 1, now() FROM generate_series(1, 3)
  UNION ALL SELECT 2, now() FROM generate_series(1, 3)
  UNION ALL SELECT g, now() FROM generate_series(3, 6) g
  UNION ALL SELECT 2, b.this_month - interval '1 second' FROM generate_series(1, 10)
) f;

-- A SOFT-DELETED document downloaded 9 times this month. If the preview ever
-- stops filtering deleted_at it lands at the top of the list and breaks the
-- results_eq below, so this fixture is what gives that assertion teeth.
-- The downloads_this_month COUNT deliberately still includes these 9: the
-- downloads happened, and deleting the document later does not undo them.
INSERT INTO public.documents (
  id, slug, title, description, doc_kind, file_format, price_cents, category_id,
  status, published_at, deleted_at
) VALUES (
  'd0000051-0000-0000-0000-000000000007', 'l001-dl-deleted', 'L001 Download Deleted',
  'fixture', 'checklist', 'pptx', 1000, (SELECT id FROM public.categories ORDER BY slug LIMIT 1),
  'published', now(), now()
);

INSERT INTO public.document_files (
  id, document_id, language, kind, format, file_key, size_bytes, version, is_current, status
) VALUES (
  'd0000052-0000-0000-0000-000000000007', 'd0000051-0000-0000-0000-000000000007',
  'en', 'full', 'pptx', 'documents/l001/deleted.pptx', 1, 1, true, 'ready'
);

-- 'd0000001-...-004' is L001 Cust1, this file's own fixture customer (defined
-- above and already the downloader for every other download_logs row here) —
-- reused, not borrowed from another test, so there is no cross-test coupling.
INSERT INTO public.entitlements (id, user_id, item_type, source, document_id, language, download_limit)
VALUES (
  'd0000053-0000-0000-0000-000000000007', 'd0000001-0000-0000-0000-000000000004',
  'document', 'purchase', 'd0000051-0000-0000-0000-000000000007', 'en', 100
);

INSERT INTO public.download_logs (entitlement_id, user_id, document_id, document_file_id, downloaded_at)
SELECT
  'd0000053-0000-0000-0000-000000000007', 'd0000001-0000-0000-0000-000000000004',
  'd0000051-0000-0000-0000-000000000007', 'd0000052-0000-0000-0000-000000000007', now()
FROM generate_series(1, 9);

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
-- Every one of the 12 points: exactly what the fixtures add to each month
-- (month 1 opens the window, month 12 is the current one)
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TEMP VIEW monthly_delta AS
SELECT
  row_number() OVER (ORDER BY v.month_start)::int AS m,
  (v.gross_cents - b.gross_cents)::int            AS gross,
  (v.paid_orders - b.paid_orders)::int            AS orders,
  (v.users_total - b.users_total)::int            AS users
FROM public.admin_dashboard_monthly v
JOIN base_monthly b USING (month_start);

SELECT results_eq(
  'SELECT gross FROM monthly_delta ORDER BY m',
  -- month 12: 800 at the boundary, plus the 5000 and 2000 paid orders above
  ARRAY[100, 0, 0, 0, 0, 0, 0, 0, 400, 0, 200, 7800],
  'gross sales land in the right Colombo month, boundaries included'
);

SELECT results_eq(
  'SELECT orders FROM monthly_delta ORDER BY m',
  ARRAY[1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 3],
  'paid order counts land in the right Colombo month, boundaries included'
);

SELECT results_eq(
  'SELECT users FROM monthly_delta ORDER BY m',
  -- old user in every month; prev-boundary from month 11; the boundary user and
  -- the two customers in month 12. Staff and the soft-deleted user never appear.
  ARRAY[1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 5],
  'the cumulative user line starts from users before the window and skips deleted ones'
);

-- ─────────────────────────────────────────────────────────────────────────────
-- §6 counters: only live published rows
-- ─────────────────────────────────────────────────────────────────────────────

SELECT is(
  (SELECT c.published_documents - b.published_documents
     FROM public.admin_dashboard_counters c, base_counters b),
  7::bigint,
  'published_documents counts the live fixtures only, not draft, scheduled or deleted'
);

SELECT is(
  (SELECT c.published_articles - b.published_articles
     FROM public.admin_dashboard_counters c, base_counters b),
  1::bigint,
  'published_articles excludes draft, scheduled and soft-deleted rows'
);

SELECT is(
  (SELECT c.published_videos - b.published_videos
     FROM public.admin_dashboard_counters c, base_counters b),
  1::bigint,
  'published_videos excludes draft, scheduled and soft-deleted rows'
);

-- ─────────────────────────────────────────────────────────────────────────────
-- §6 downloads this month
-- ─────────────────────────────────────────────────────────────────────────────

SELECT is(
  (SELECT c.downloads_this_month - b.downloads_this_month
     FROM public.admin_dashboard_counters c, base_counters b),
  20::bigint,
  'downloads_this_month counts from Colombo midnight on the 1st, not the month before, '
  'and still counts downloads of a document that was soft-deleted afterwards'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.admin_dashboard_downloads_month_top),
  5,
  'the downloads preview stops at 5 rows when more documents were downloaded'
);

SELECT results_eq(
  'SELECT title, downloads::int FROM public.admin_dashboard_downloads_month_top',
  $$VALUES ('L001 Download 1', 4), ('L001 Download 2', 3), ('L001 Download 3', 1),
           ('L001 Download 4', 1), ('L001 Download 5', 1)$$,
  'top downloads are ordered by this month''s count, then title'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.admin_dashboard_downloads_month_top
    WHERE title = 'L001 Download Deleted'),
  0,
  'a soft-deleted document never appears in the downloads preview, even with the most downloads'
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

-- service_role is the only reader, so it must still be able to read all three;
-- otherwise the refusals below would pass on a view nobody can use.
SET LOCAL ROLE service_role;

SELECT is(
  (SELECT COUNT(*)::int FROM public.admin_dashboard_monthly),
  12,
  'service_role can read admin_dashboard_monthly'
);
SELECT is(
  (SELECT COUNT(*)::int FROM public.admin_dashboard_counters),
  1,
  'service_role can read admin_dashboard_counters'
);
SELECT is(
  (SELECT COUNT(*)::int FROM public.admin_dashboard_downloads_month_top),
  5,
  'service_role can read admin_dashboard_downloads_month_top'
);

RESET ROLE;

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

-- ─────────────────────────────────────────────────────────────────────────────
-- Indexes supporting the aggregates (round-4 review P2)
--
-- Nothing else in this suite would notice if one of the three indexes vanished
-- or was created with the wrong columns: the views return identical rows either
-- way, just slower. These assertions pin the shape, not merely the name, so a
-- future edit that drops a column has to fail here rather than quietly becoming
-- a sequential scan in production.
-- ─────────────────────────────────────────────────────────────────────────────

SELECT has_index('public', 'orders', 'orders_status_paid_at_idx',
  'orders_status_paid_at_idx exists');

SELECT matches(
  (SELECT indexdef FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'orders_status_paid_at_idx'),
  '\(status, paid_at\)[^)]*WHERE \(paid_at IS NOT NULL\)',
  'orders_status_paid_at_idx is (status, paid_at) partial on paid_at IS NOT NULL'
);

SELECT has_index('public', 'download_logs', 'download_logs_downloaded_at_idx',
  'download_logs_downloaded_at_idx exists');

-- document_id must stay in the index: without it the month_top view needs a
-- heap fetch per row after the range scan.
SELECT matches(
  (SELECT indexdef FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'download_logs_downloaded_at_idx'),
  '\(downloaded_at, document_id\)',
  'download_logs_downloaded_at_idx is composite (downloaded_at, document_id)'
);

SELECT has_index('public', 'profiles', 'profiles_live_customers_idx',
  'profiles_live_customers_idx exists');

-- id must stay in the index: live_users reads created_at and id only, and
-- dropping id makes the index-only scan impossible, so the planner falls back
-- to a sequential scan of the whole profiles heap on every dashboard load.
SELECT matches(
  (SELECT indexdef FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'profiles_live_customers_idx'),
  '\(created_at, id\)[^)]*WHERE \(deleted_at IS NULL\)',
  'profiles_live_customers_idx is (created_at, id) partial on deleted_at IS NULL'
);

SELECT * FROM finish();
ROLLBACK;
