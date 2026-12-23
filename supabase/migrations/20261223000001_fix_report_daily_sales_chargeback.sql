-- L-002: report_daily_sales counted chargebacks as paid orders.
--
-- The view aggregated every row matching `status IN ('paid','chargeback')`, so a
-- charged-back order inflated `paid_orders` and every gross figure. The money rule
-- (2026-12-23 admin dashboard design, 5.1) is that chargebacks are excluded from
-- income and from the orders count.
--
-- Fix: keep both statuses in the FROM clause so the `chargebacks` column still
-- reports them, but FILTER every paid aggregate on `status = 'paid'`.
-- A day with only chargebacks therefore still appears, with 0 paid orders and 0 gross.

CREATE OR REPLACE VIEW public.report_daily_sales AS
SELECT
  (paid_at AT TIME ZONE 'Asia/Colombo')::date              AS sale_date,
  COUNT(*) FILTER (WHERE status = 'paid')                   AS paid_orders,
  COALESCE(SUM(total_cents) FILTER (
    WHERE status = 'paid' AND payment_provider = 'payhere'),       0)
                                                            AS card_gross_cents,
  COALESCE(SUM(total_cents) FILTER (
    WHERE status = 'paid' AND payment_provider = 'bank_transfer'), 0)
                                                            AS bank_gross_cents,
  COALESCE(SUM(total_cents) FILTER (WHERE status = 'paid'),         0)
                                                            AS total_gross_cents,
  COUNT(*) FILTER (WHERE status = 'chargeback')             AS chargebacks
FROM public.orders
WHERE status IN ('paid', 'chargeback')
  AND paid_at IS NOT NULL
GROUP BY 1
ORDER BY 1 DESC;

COMMENT ON VIEW public.report_daily_sales IS
  'Daily sales summary in Asia/Colombo timezone (REQ-140, REQ-052). '
  'Chargebacks are excluded from paid_orders and from every gross figure (L-002); '
  'they are reported separately in the chargebacks column. '
  'No refund lines. Service-role only access (no RLS policy for anon/authenticated).';

-- Service-role-only access must hold after this replacement. Do not remove the
-- REVOKE below on the assumption that CREATE OR REPLACE carries the old grants
-- forward: that only holds while no earlier migration drops and recreates the view.
-- Asserting it here keeps the guarantee independent of migration history.
REVOKE SELECT ON public.report_daily_sales FROM anon, authenticated;
