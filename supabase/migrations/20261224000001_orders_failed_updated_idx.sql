-- L-003: partial index to support "Failed payments today" (admin Today page).
-- Design doc 2026-12-23-ceylonsafety-admin-today-design.md §8.1.
-- orders_status_idx is on (status) alone, so counting today's failed orders
-- bucketed by updated_at would scan every failed order ever. This partial
-- index matches the shape already used for orders_pending_verify_idx.

CREATE INDEX IF NOT EXISTS orders_failed_updated_idx
  ON public.orders (updated_at) WHERE status = 'failed';
