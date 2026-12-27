-- L-010: the pending-only (status, created_at) indexes are a subset of the
-- (status, created_at, id) indexes from 20261225000011. Safe to run again.

DROP INDEX IF EXISTS public.idx_article_comments_pending;
DROP INDEX IF EXISTS public.idx_video_comments_pending;
