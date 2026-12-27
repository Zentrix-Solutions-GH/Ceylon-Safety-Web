-- L-010: deleting an article or video row also deletes its comments, and a staff member
-- could do that directly through the API with no audit row. The app never deletes these
-- rows (it sets deleted_at), so refuse it. Direct insert and update are unchanged.

DROP POLICY IF EXISTS "articles_no_direct_delete" ON public.articles;
CREATE POLICY "articles_no_direct_delete"
  ON public.articles AS RESTRICTIVE FOR DELETE
  TO authenticated
  USING (false);

DROP POLICY IF EXISTS "videos_no_direct_delete" ON public.videos;
CREATE POLICY "videos_no_direct_delete"
  ON public.videos AS RESTRICTIVE FOR DELETE
  TO authenticated
  USING (false);
