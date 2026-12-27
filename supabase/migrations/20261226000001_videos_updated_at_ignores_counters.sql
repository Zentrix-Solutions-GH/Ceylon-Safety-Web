-- L-011: a like or a comment on a video is not an edit.
-- The counter triggers write like_count / comment_count on public.videos, which moved
-- updated_at. Admin saves are refused when updated_at changed since the form was loaded,
-- so a visitor's like made an admin's save fail with version_conflict (and moved the
-- video to the top of the admin list).
--
-- Compare whole rows without the counters, not the counters themselves: a pending or
-- rejected comment rewrites the same count, and a new column is covered automatically.

DROP TRIGGER IF EXISTS trg_videos_updated_at ON public.videos;

CREATE TRIGGER trg_videos_updated_at
  BEFORE UPDATE ON public.videos
  FOR EACH ROW
  WHEN (
    (to_jsonb(NEW) - ARRAY['like_count', 'comment_count'])
    IS DISTINCT FROM
    (to_jsonb(OLD) - ARRAY['like_count', 'comment_count'])
  )
  EXECUTE FUNCTION public.set_updated_at();
