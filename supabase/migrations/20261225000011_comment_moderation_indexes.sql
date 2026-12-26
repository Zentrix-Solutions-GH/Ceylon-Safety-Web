-- L-010: the Approved and Rejected tabs read one status, newest first. Only pending had an index.
-- Read backwards for ORDER BY created_at DESC, id DESC. Safe to run again.

CREATE INDEX IF NOT EXISTS idx_article_comments_status_date
  ON public.article_comments (status, created_at, id);

CREATE INDEX IF NOT EXISTS idx_video_comments_status_date
  ON public.video_comments (status, created_at, id);

-- The pending-only (status, created_at) indexes are now a subset of the two above.
DROP INDEX IF EXISTS public.idx_article_comments_pending;
DROP INDEX IF EXISTS public.idx_video_comments_pending;
