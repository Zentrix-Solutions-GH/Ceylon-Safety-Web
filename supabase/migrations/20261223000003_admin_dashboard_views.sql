-- L-001: admin dashboard aggregates (/admin/dashboard).
-- Design: docs/superpowers/specs/2026-12-23-ceylonsafety-admin-dashboard-design.md
--
-- Three views, each returning a fixed, small number of rows (12, 1 and 5) so no
-- dashboard query grows with the size of the underlying table (§8.1).
--
-- Security (§8.3.1): Postgres views do not take RLS policies. These follow the
-- existing service-role-only pattern used by report_daily_sales — REVOKE SELECT
-- from anon and authenticated, and read them only from server code that has
-- already run the dashboard.view permission gate in lib/admin/dashboard.ts.
-- No SECURITY DEFINER function is introduced, so there is no PostgREST-callable
-- surface that could leak business figures to a signed-in editor or customer.

BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
-- Indexes supporting the aggregates
-- ─────────────────────────────────────────────────────────────────────────────

-- Monthly sales scan: status = 'paid' bucketed by paid_at.
CREATE INDEX IF NOT EXISTS orders_status_paid_at_idx
  ON public.orders (status, paid_at)
  WHERE paid_at IS NOT NULL;

-- Downloads this month, and the top-documents-this-month grouping. Composite,
-- not just (downloaded_at): the month_top view groups by document_id after the
-- range scan, and a single-column index on downloaded_at would still need a
-- heap fetch per row to read document_id. The leftmost column still serves the
-- plain downloaded_at-only count on its own. (round-3 review P2)
--
-- Dropped first, not just CREATE ... IF NOT EXISTS: this file was edited in
-- place while the PR was open, and both index definitions below changed shape
-- after an earlier version had already been applied to developer machines and
-- the shared local stack. Under IF NOT EXISTS alone those databases would keep
-- the OLD single-column index, report the migration as applied, and quietly
-- benchmark the wrong thing. The drop makes re-running the file converge on the
-- definition written here. (round-4 review P2)
DROP INDEX IF EXISTS public.download_logs_downloaded_at_idx;
CREATE INDEX IF NOT EXISTS download_logs_downloaded_at_idx
  ON public.download_logs (downloaded_at, document_id);

-- "Registered users (staff excluded)". Read this together with the live_users
-- CTE below, which it exists to serve.
--
-- It does NOT turn that scan into a range scan, and an earlier version of this
-- comment wrongly claimed it did (round-4 review P1). live_users carries no
-- created_at predicate at all: the 12-month bound is applied afterwards, in
-- users_before and users_new. The CTE is also referenced twice, so Postgres
-- materialises rather than inlines it and the bound could not be pushed into
-- the scan even if one existed. Every live non-staff profile is read on every
-- dashboard load, and that is inherent — users_before counts all history BEFORE
-- the window, so no index can bound it.
--
-- What this index does do is make that unavoidable read cheap: created_at and
-- id are the only two columns live_users touches (id for the user_roles
-- anti-join), so both are in the index and the planner can satisfy the CTE with
-- an index-only scan of a narrow partial index instead of a sequential scan of
-- the whole wide profiles heap. Dropping id would make an index-only scan
-- impossible and leave the index unusable — do not "simplify" it back.
-- Partial on deleted_at IS NULL to match the live_users CTE exactly.
-- Dropped first for the same reason as the download_logs index above.
DROP INDEX IF EXISTS public.profiles_live_customers_idx;
CREATE INDEX IF NOT EXISTS profiles_live_customers_idx
  ON public.profiles (created_at, id)
  WHERE deleted_at IS NULL;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. admin_dashboard_monthly
--    Rolling last 12 Asia/Colombo calendar months, ending with the current
--    (partial) month. Always exactly 12 rows: a month with no data returns
--    zeros, never a gap, so the charts always have 12 points (§8.1).
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW public.admin_dashboard_monthly AS
WITH months AS (
  SELECT generate_series(
           date_trunc('month', (now() AT TIME ZONE 'Asia/Colombo')) - interval '11 months',
           date_trunc('month', (now() AT TIME ZONE 'Asia/Colombo')),
           interval '1 month'
         )::date AS month_start
),
window_start AS (
  SELECT MIN(month_start) AS d FROM months
),
-- "Registered users (staff excluded)" (§8.1.1): live profiles with no
-- user_roles row at all — that covers every staff role, not just super_admin.
live_users AS (
  SELECT (p.created_at AT TIME ZONE 'Asia/Colombo')::date AS created_day
  FROM public.profiles p
  WHERE p.deleted_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id
    )
),
-- Users already registered before the 12-month window opened: the baseline the
-- cumulative line starts from.
users_before AS (
  SELECT COUNT(*) AS n
  FROM live_users, window_start
  WHERE live_users.created_day < window_start.d
),
users_new AS (
  SELECT date_trunc('month', live_users.created_day)::date AS month_start,
         COUNT(*)                                          AS n
  FROM live_users, window_start
  WHERE live_users.created_day >= window_start.d
  GROUP BY 1
),
-- Money rule (§5.1): status = 'paid' only. chargeback rows also carry paid_at,
-- so filtering on paid_at alone would count charged-back money as income.
-- Both payment providers count. Nothing is subtracted.
sales AS (
  SELECT date_trunc('month', (o.paid_at AT TIME ZONE 'Asia/Colombo'))::date AS month_start,
         COALESCE(SUM(o.total_cents), 0)                                    AS gross_cents,
         COUNT(*)                                                           AS paid_orders
  FROM public.orders o
  WHERE o.status = 'paid'
    AND o.paid_at IS NOT NULL
    -- Colombo midnight of the first month, as an instant. paid_at is left bare
    -- and compared with a scalar subquery so orders_status_paid_at_idx can use
    -- the bound; a join against window_start would only filter after the scan.
    AND o.paid_at >= (SELECT d::timestamp AT TIME ZONE 'Asia/Colombo' FROM window_start)
  GROUP BY 1
)
SELECT
  m.month_start,
  COALESCE(s.gross_cents, 0)::bigint  AS gross_cents,
  COALESCE(s.paid_orders, 0)::bigint  AS paid_orders,
  (
    ub.n
    + COALESCE(SUM(COALESCE(un.n, 0)) OVER (ORDER BY m.month_start), 0)
  )::bigint                           AS users_total
FROM months m
CROSS JOIN users_before ub
LEFT JOIN users_new un ON un.month_start = m.month_start
LEFT JOIN sales    s  ON s.month_start  = m.month_start
ORDER BY m.month_start;

COMMENT ON VIEW public.admin_dashboard_monthly IS
  'Admin dashboard charts (L-001): rolling last 12 Asia/Colombo months — gross sales '
  'and paid-order counts (status = ''paid'' only, chargebacks excluded, design §5.1) '
  'and the cumulative registered-user total with staff excluded (§8.1.1). '
  'Always 12 rows. Service-role only access (no RLS policy for anon/authenticated).';

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. admin_dashboard_counters
--    One row of published counts plus downloads in the current Colombo month.
--    "Published" uses the home_counters definition (§6).
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW public.admin_dashboard_counters AS
SELECT
  (
    SELECT COUNT(*) FROM public.documents
    WHERE status = 'published' AND published_at <= now() AND deleted_at IS NULL
  )::bigint AS published_documents,
  (
    SELECT COUNT(*) FROM public.articles
    WHERE status = 'published' AND published_at <= now() AND deleted_at IS NULL
  )::bigint AS published_articles,
  (
    SELECT COUNT(*) FROM public.videos
    WHERE status = 'published' AND published_at <= now() AND deleted_at IS NULL
  )::bigint AS published_videos,
  (
    -- Downloads actually taken this Colombo month, not documents.download_count
    -- (which is an all-time running total).
    SELECT COUNT(*) FROM public.download_logs
    WHERE downloaded_at >= date_trunc('month', (now() AT TIME ZONE 'Asia/Colombo'))
                            AT TIME ZONE 'Asia/Colombo'
  )::bigint AS downloads_this_month;

COMMENT ON VIEW public.admin_dashboard_counters IS
  'Admin dashboard counters (L-001): published documents, articles and videos '
  '(home_counters definition) plus downloads in the current Asia/Colombo month. '
  'One row. Service-role only access (no RLS policy for anon/authenticated).';

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. admin_dashboard_downloads_month_top
--    Top 5 documents by downloads in the current Colombo month (card 6 preview).
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW public.admin_dashboard_downloads_month_top AS
SELECT
  d.id       AS document_id,
  d.title    AS title,
  COUNT(*)::bigint AS downloads
FROM public.download_logs dl
JOIN public.documents d ON d.id = dl.document_id
WHERE dl.downloaded_at >= date_trunc('month', (now() AT TIME ZONE 'Asia/Colombo'))
                            AT TIME ZONE 'Asia/Colombo'
  -- A soft-deleted document must never show its title in an admin list, so it is
  -- excluded here. Draft and scheduled documents ARE kept: they were genuinely
  -- downloaded this month, and hiding them would make the top 5 silently short.
  -- The downloads_this_month COUNT above is deliberately left unfiltered — it
  -- counts download events, which do not stop having happened when a document is
  -- later deleted. Count and preview answer different questions. (L-001 review)
  AND d.deleted_at IS NULL
GROUP BY d.id, d.title
ORDER BY downloads DESC, d.title ASC
LIMIT 5;

COMMENT ON VIEW public.admin_dashboard_downloads_month_top IS
  'Admin dashboard card 6 preview (L-001): top 5 documents by downloads in the '
  'current Asia/Colombo month. Service-role only access (no RLS policy for '
  'anon/authenticated).';

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Service-role-only access (§8.3.1) — same pattern as report_daily_sales.
-- ─────────────────────────────────────────────────────────────────────────────

REVOKE ALL ON public.admin_dashboard_monthly             FROM anon, authenticated;
REVOKE ALL ON public.admin_dashboard_counters            FROM anon, authenticated;
REVOKE ALL ON public.admin_dashboard_downloads_month_top FROM anon, authenticated;

COMMIT;
