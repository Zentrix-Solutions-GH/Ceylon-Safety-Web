-- L-003: pgTAP tests for orders table RLS, re-asserted for the admin Today
-- page's new failed-payments read path (design doc §8.5), plus a check that
-- the orders_failed_updated_idx partial index exists.
-- Verifies: customers read own rows only; anon reads nothing; the new index
-- is present.
-- Run with: supabase test db

BEGIN;
SELECT plan(4);

-- ─────────────────────────────────────────────────────────────────────────────
-- Seed
-- ─────────────────────────────────────────────────────────────────────────────

INSERT INTO public.profiles (id, email, display_name, first_name, last_name)
VALUES
  ('a2000000-0000-0000-0000-000000000001', 'ord_cust_a@test.invalid', 'Ord A', 'Ord', 'A'),
  ('b2000000-0000-0000-0000-000000000001', 'ord_cust_b@test.invalid', 'Ord B', 'Ord', 'B')
ON CONFLICT DO NOTHING;

-- Need a terms page revision for orders FK
INSERT INTO public.pages (id, slug, title)
VALUES ('c2000000-0000-0000-0000-000000000001', 'ord-rls-terms', 'Terms')
ON CONFLICT DO NOTHING;

INSERT INTO public.page_revisions (id, page_id, version, published_at)
VALUES ('c2000000-0000-0000-0000-000000000010', 'c2000000-0000-0000-0000-000000000001', 1, now())
ON CONFLICT DO NOTHING;

INSERT INTO public.pages (id, slug, title)
VALUES ('c2000000-0000-0000-0000-000000000002', 'ord-rls-refund', 'Refund')
ON CONFLICT DO NOTHING;

INSERT INTO public.page_revisions (id, page_id, version, published_at)
VALUES ('c2000000-0000-0000-0000-000000000020', 'c2000000-0000-0000-0000-000000000002', 1, now())
ON CONFLICT DO NOTHING;

-- Orders for customer A and B — A's is failed (the row this story reads),
-- B's is paid, so the two assertions below exercise different statuses too.
INSERT INTO public.orders (id, order_number, user_id, status, currency, payment_method,
  subtotal_cents, total_cents, terms_revision_id, refund_policy_revision_id,
  terms_accepted_at, updated_at)
VALUES
  ('d2000000-0000-0000-0000-000000000001', 'CS-2026-ORDRLS01',
   'a2000000-0000-0000-0000-000000000001',
   'failed', 'LKR', 'card', 10000, 10000,
   'c2000000-0000-0000-0000-000000000010',
   'c2000000-0000-0000-0000-000000000020',
   now(), now())
ON CONFLICT DO NOTHING;

INSERT INTO public.orders (id, order_number, user_id, status, currency, payment_method,
  subtotal_cents, total_cents, terms_revision_id, refund_policy_revision_id,
  terms_accepted_at, paid_at)
VALUES
  ('d2000000-0000-0000-0000-000000000002', 'CS-2026-ORDRLS02',
   'b2000000-0000-0000-0000-000000000001',
   'paid', 'LKR', 'card', 20000, 20000,
   'c2000000-0000-0000-0000-000000000010',
   'c2000000-0000-0000-0000-000000000020',
   now(), now())
ON CONFLICT DO NOTHING;

-- ─────────────────────────────────────────────────────────────────────────────
-- Tests
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Customer A can read their own order
SET LOCAL role TO authenticated;
SET LOCAL "request.jwt.claims" TO '{"sub":"a2000000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT is(
  (SELECT count(*)::int FROM public.orders
   WHERE id = 'd2000000-0000-0000-0000-000000000001'),
  1,
  'customer A sees exactly 1 order — their own'
);

-- 2. Customer A cannot read customer B's order
SELECT is(
  (SELECT count(*)::int FROM public.orders
   WHERE id = 'd2000000-0000-0000-0000-000000000002'),
  0,
  'customer A sees 0 rows for customer B''s order'
);

RESET role;
RESET "request.jwt.claims";

-- 3. Anonymous user cannot read any orders
SET LOCAL role TO anon;

SELECT is(
  (SELECT count(*)::int FROM public.orders
   WHERE id IN ('d2000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000002')),
  0,
  'anon user sees 0 order rows'
);

RESET role;

-- 4. The partial index that backs the failed-payments-today query exists
-- (L-003 §8.1 — without it, the query scans every failed order ever).
SELECT is(
  (SELECT count(*)::int FROM pg_indexes
   WHERE schemaname = 'public'
     AND tablename = 'orders'
     AND indexname = 'orders_failed_updated_idx'),
  1,
  'orders_failed_updated_idx index exists'
);

RESET role;
RESET "request.jwt.claims";

SELECT * FROM finish();
ROLLBACK;
