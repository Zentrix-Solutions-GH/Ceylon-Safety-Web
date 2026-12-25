-- L-002 (extra scope, agreed with the owner 2026-12-23): report_top_documents had
-- the same defect as report_daily_sales — its inner subquery matched
-- o.status IN ('paid','chargeback'), so a charged-back order counted as a sale and
-- added to units_sold and to every revenue column.
--
-- The money rule (2026-12-23 admin dashboard design, 5.1) is that chargebacks are
-- excluded from income and from the orders count. This view has no chargebacks
-- column to report them in, so they drop out entirely: only status = 'paid' counts.
--
-- Everything else is unchanged from 20261029000001, including the pre-filtered
-- LEFT JOIN subquery that prevents unpaid order_items inflating the counts.

CREATE OR REPLACE VIEW public.report_top_documents AS
SELECT
  d.id,
  d.title,
  d.doc_kind,
  COUNT(DISTINCT oi.order_id)                               AS units_sold,
  COALESCE(SUM(oi.unit_price_cents * oi.quantity), 0)       AS revenue_cents,
  d.download_count,
  -- Per-language sales: count paid order_items per language for this document.
  COALESCE(SUM(oi.unit_price_cents * oi.quantity) FILTER (WHERE oi.language = 'en'), 0) AS revenue_en_cents,
  COALESCE(SUM(oi.unit_price_cents * oi.quantity) FILTER (WHERE oi.language = 'si'), 0) AS revenue_si_cents,
  COALESCE(SUM(oi.unit_price_cents * oi.quantity) FILTER (WHERE oi.language = 'ta'), 0) AS revenue_ta_cents
FROM public.documents d
-- Only paid order_items count; LEFT JOIN via a pre-filtered subquery prevents
-- unpaid order_items from inflating counts when the outer join is NULL on the
-- orders side but non-NULL on the order_items side (the double-count bug).
LEFT JOIN (
  SELECT oi.document_id, oi.order_id, oi.unit_price_cents, oi.quantity, oi.language
  FROM public.order_items oi
  JOIN public.orders o ON o.id = oi.order_id
  WHERE o.status = 'paid'
) oi ON oi.document_id = d.id
GROUP BY d.id, d.title, d.doc_kind, d.download_count
ORDER BY units_sold DESC, revenue_cents DESC;

COMMENT ON VIEW public.report_top_documents IS
  'Document performance: units sold, gross revenue, downloads, per-locale (REQ-140). '
  'Chargebacks are excluded from units_sold and from every revenue column (L-002). '
  'Service-role only access (no RLS policy for anon/authenticated).';

-- Service-role-only access must hold after this replacement. CREATE OR REPLACE VIEW
-- does carry the existing grants forward, so the REVOKE in 20261029000001 still
-- applies; what it would not survive is some later migration doing DROP VIEW +
-- CREATE VIEW. Re-asserting it here is a cheap no-op (revoking a privilege that is
-- not held does nothing) that keeps the guarantee independent of migration history.
REVOKE SELECT ON public.report_top_documents FROM anon, authenticated;
