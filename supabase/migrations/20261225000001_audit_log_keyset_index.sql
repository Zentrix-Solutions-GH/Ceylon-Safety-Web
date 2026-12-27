-- L-017: composite index to support keyset pagination on admin_audit_log,
-- ordered by (created_at DESC, id DESC). The existing created_at-only index
-- cannot satisfy the tie-breaker branch of the cursor predicate without a
-- heap fetch per row at scale.

CREATE INDEX IF NOT EXISTS admin_audit_log_created_at_id_idx
  ON public.admin_audit_log (created_at DESC, id DESC);
