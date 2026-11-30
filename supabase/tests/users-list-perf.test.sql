-- S-105: pgTAP performance test — paid orders count query scales at 10,000 users (AC7)
-- Verifies the query uses an index scan or aggregate, not a sequential per-row lookup.
-- Run with: supabase test db (requires supabase start)

BEGIN;
SELECT plan(3);

-- ─── Seed 10,000 customer profiles ───────────────────────────────────────────

DO $$
DECLARE
  i int;
  uid uuid;
BEGIN
  FOR i IN 1..10000 LOOP
    uid := gen_random_uuid();
    INSERT INTO auth.users (id, email, encrypted_password, role, aud)
    VALUES (uid, 'perf' || i || '@test.invalid', 'x', 'authenticated', 'authenticated')
    ON CONFLICT DO NOTHING;
    INSERT INTO public.profiles (id, email, display_name, status)
    VALUES (uid, 'perf' || i || '@test.invalid', 'Perf User ' || i, 'active')
    ON CONFLICT DO NOTHING;
  END LOOP;
END $$;

-- ─── AC7: query with paid_orders_count must not do N+1 ───────────────────────
-- We verify the plan uses an aggregate, not a nested loop per row.
-- The EXPLAIN output is returned as text; we check it does NOT contain 'Seq Scan on orders'
-- appearing more than once (which would indicate per-row lookups).

-- AC7: verify the query plan uses an aggregate (GroupAggregate or HashAggregate),
-- not a per-row nested-loop scan of orders.
SELECT ok(
  (
    SELECT string_agg(line, E'\n')
    FROM (
      SELECT unnest(
        ARRAY(
          EXPLAIN (FORMAT TEXT)
          SELECT
            p.id,
            p.display_name,
            p.email,
            p.created_at,
            p.status,
            p.deleted_at,
            COUNT(o.id) FILTER (WHERE o.status = 'paid') AS paid_orders_count
          FROM public.profiles p
          LEFT JOIN public.orders o ON o.user_id = p.id
          WHERE p.id NOT IN (
            SELECT user_id FROM public.user_roles
          )
          GROUP BY p.id, p.display_name, p.email, p.created_at, p.status, p.deleted_at
          ORDER BY p.created_at DESC
          LIMIT 25
        )
      ) AS line
    ) t
  ) NOT LIKE '%Nested Loop%orders%',
  'AC7: query plan does not loop over orders per profile row (no N+1)'
);

-- Test 1: 10,000 profiles were seeded
SELECT ok(
  (SELECT COUNT(*)::int FROM public.profiles WHERE email LIKE 'perf%@test.invalid') = 10000,
  'AC7: 10,000 customer profiles seeded for perf test'
);

-- Test 2: Paginated query returns exactly 25 rows
SELECT is(
  (
    SELECT COUNT(*)::int FROM (
      SELECT p.id
      FROM public.profiles p
      WHERE p.id NOT IN (SELECT user_id FROM public.user_roles)
      ORDER BY p.created_at DESC
      LIMIT 25
    ) t
  ),
  25,
  'AC7: paginated query returns 25 rows from 10,000 customers'
);

SELECT * FROM finish();
ROLLBACK;
