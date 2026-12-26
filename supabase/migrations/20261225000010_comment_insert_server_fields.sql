-- L-010: a customer's comment insert cannot choose the server-owned columns.
-- Before this, a customer could send created_at (even '-infinity', which breaks the
-- moderation queue order and evades the hourly cap), moderated_by and moderated_at.
-- now() is the transaction time, so the column default satisfies created_at = now().
-- Staff and service_role policies are unchanged. Safe to run again.

DROP POLICY IF EXISTS "article_comments_customer_insert" ON public.article_comments;
CREATE POLICY "article_comments_customer_insert"
  ON public.article_comments FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'pending'
    AND (SELECT p.status FROM public.profiles p WHERE p.id = auth.uid()) = 'active'
    AND created_at = now()
    AND moderated_by IS NULL
    AND moderated_at IS NULL
  );

DROP POLICY IF EXISTS "video_comments_customer_insert" ON public.video_comments;
CREATE POLICY "video_comments_customer_insert"
  ON public.video_comments FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'pending'
    AND (SELECT p.status FROM public.profiles p WHERE p.id = auth.uid()) = 'active'
    AND created_at = now()
    AND moderated_by IS NULL
    AND moderated_at IS NULL
  );

-- Repair rows whose created_at was forged before this rule. An infinite date breaks the
-- queue's order and paging, and a future one stays on top. The real time is not known.
UPDATE public.article_comments SET created_at = now() WHERE NOT isfinite(created_at) OR created_at > now();
UPDATE public.video_comments   SET created_at = now() WHERE NOT isfinite(created_at) OR created_at > now();
