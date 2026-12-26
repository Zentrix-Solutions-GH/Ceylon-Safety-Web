-- L-010: staff could change or delete comments directly through the API, skipping the
-- status checks and the audit log. They keep read access; every decision goes through the
-- server actions, which run as service_role.

DROP POLICY IF EXISTS "article_comments_staff_all" ON public.article_comments;
DROP POLICY IF EXISTS "article_comments_staff_read" ON public.article_comments;
CREATE POLICY "article_comments_staff_read"
  ON public.article_comments FOR SELECT
  TO authenticated
  USING (
    (SELECT public.has_permission('articles.*'))
    OR (SELECT public.has_permission('comments.moderate'))
  );

DROP POLICY IF EXISTS "video_comments_staff_all" ON public.video_comments;
DROP POLICY IF EXISTS "video_comments_staff_read" ON public.video_comments;
CREATE POLICY "video_comments_staff_read"
  ON public.video_comments FOR SELECT
  TO authenticated
  USING (
    (SELECT public.has_permission('videos.*'))
    OR (SELECT public.has_permission('comments.moderate'))
  );
