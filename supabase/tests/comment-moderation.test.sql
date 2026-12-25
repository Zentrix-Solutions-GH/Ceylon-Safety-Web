-- L-010: comment moderation against both comment tables.
-- Proves: staff DELETE of an approved comment drops comment_count, status 'deleted'
-- is refused by the CHECK constraint, and anon / another customer cannot update or
-- delete someone else's comment.
-- Run with: supabase test db supabase/tests/comment-moderation.test.sql
--
-- Assertion count: 18

BEGIN;
SELECT plan(18);

-- ── Seed ─────────────────────────────────────────────────────────────────────
INSERT INTO public.profiles (id, display_name, email, status) VALUES
  ('10c00000-0000-4000-8000-000000000001', 'Mod Writer', 'mod_writer@test.com', 'active'),
  ('10c00000-0000-4000-8000-000000000002', 'Mod Other',  'mod_other@test.com',  'active');
INSERT INTO public.authors (id, slug, name, is_active)
  VALUES ('10c00000-0000-4000-8000-000000000010', 'mod-author-l010', 'Mod Author', TRUE);
INSERT INTO public.categories (id, slug, name, applies_to)
  VALUES ('10c00000-0000-4000-8000-000000000011', 'mod-cat-l010', 'Mod Cat', ARRAY['article','video']::text[]);
INSERT INTO public.articles (id, locale, slug, title, body, body_version, status, published_at, author_id, category_id)
  VALUES ('10c00000-0000-4000-8000-000000000020', 'en', 'mod-art-l010', 'Mod Art',
          '{"schema_version":1,"type":"doc","content":[]}'::jsonb, 1, 'published', now() - interval '1 hour',
          '10c00000-0000-4000-8000-000000000010', '10c00000-0000-4000-8000-000000000011');
INSERT INTO public.videos (id, youtube_id, title, thumbnail_key, category_id, status, published_at)
  VALUES ('10c00000-0000-4000-8000-000000000030', 'modvidL0100', 'Mod Video', 'thumbs/l010.jpg',
          '10c00000-0000-4000-8000-000000000011', 'published', now() - interval '1 hour');
INSERT INTO public.article_comments (id, article_id, user_id, body, status) VALUES
  ('10c00000-0000-4000-8000-0000000000a1', '10c00000-0000-4000-8000-000000000020',
   '10c00000-0000-4000-8000-000000000001', 'Approved article comment', 'approved');
INSERT INTO public.video_comments (id, video_id, user_id, body, status) VALUES
  ('10c00000-0000-4000-8000-0000000000b1', '10c00000-0000-4000-8000-000000000030',
   '10c00000-0000-4000-8000-000000000001', 'Approved video comment', 'approved');

-- Rows changed by a statement; a refused privilege counts as 0.
CREATE FUNCTION pg_temp.affected(p_sql text) RETURNS int AS $$
DECLARE n int;
BEGIN
  EXECUTE p_sql;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
EXCEPTION WHEN insufficient_privilege THEN
  RETURN 0;
END;
$$ LANGUAGE plpgsql;

-- ── anon cannot touch the writer's comments ────────────────────────────
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL role TO anon;
SELECT is(pg_temp.affected($q$UPDATE public.article_comments SET status = 'rejected' WHERE id = '10c00000-0000-4000-8000-0000000000a1'$q$), 0,
  'anon cannot update a article comment');
SELECT is(pg_temp.affected($q$DELETE FROM public.article_comments WHERE id = '10c00000-0000-4000-8000-0000000000a1'$q$), 0,
  'anon cannot delete a article comment');
SELECT is(pg_temp.affected($q$UPDATE public.video_comments SET status = 'rejected' WHERE id = '10c00000-0000-4000-8000-0000000000b1'$q$), 0,
  'anon cannot update a video comment');
SELECT is(pg_temp.affected($q$DELETE FROM public.video_comments WHERE id = '10c00000-0000-4000-8000-0000000000b1'$q$), 0,
  'anon cannot delete a video comment');
RESET role;

-- ── another customer cannot touch the writer's comments ────────────────────────────
SELECT set_config('request.jwt.claims', '{"sub":"10c00000-0000-4000-8000-000000000002","role":"authenticated"}', true);
SET LOCAL role TO authenticated;
SELECT is(pg_temp.affected($q$UPDATE public.article_comments SET status = 'rejected' WHERE id = '10c00000-0000-4000-8000-0000000000a1'$q$), 0,
  'another customer cannot update a article comment');
SELECT is(pg_temp.affected($q$DELETE FROM public.article_comments WHERE id = '10c00000-0000-4000-8000-0000000000a1'$q$), 0,
  'another customer cannot delete a article comment');
SELECT is(pg_temp.affected($q$UPDATE public.video_comments SET status = 'rejected' WHERE id = '10c00000-0000-4000-8000-0000000000b1'$q$), 0,
  'another customer cannot update a video comment');
SELECT is(pg_temp.affected($q$DELETE FROM public.video_comments WHERE id = '10c00000-0000-4000-8000-0000000000b1'$q$), 0,
  'another customer cannot delete a video comment');
RESET role;

-- ── Staff actions run as service_role ─────────────────────────────────────
SET LOCAL role TO service_role;

SELECT results_eq(
  $q$SELECT status, (SELECT comment_count FROM public.articles WHERE id = '10c00000-0000-4000-8000-000000000020')
     FROM public.article_comments WHERE id = '10c00000-0000-4000-8000-0000000000a1'$q$,
  $q$VALUES ('approved'::text, 1)$q$,
  'article comment is untouched and counted');
SELECT throws_ok(
  $q$UPDATE public.article_comments SET status = 'deleted' WHERE id = '10c00000-0000-4000-8000-0000000000a1'$q$,
  '23514', NULL, 'article: status deleted is rejected by the constraint');
SELECT is(pg_temp.affected($q$DELETE FROM public.article_comments WHERE id = '10c00000-0000-4000-8000-0000000000a1' AND status = 'pending'$q$), 0,
  'article: a delete guarded on another status removes nothing');
SELECT is(pg_temp.affected($q$DELETE FROM public.article_comments WHERE id = '10c00000-0000-4000-8000-0000000000a1' AND status = 'approved'$q$), 1,
  'article: an approved comment can be deleted');
SELECT is((SELECT comment_count FROM public.articles WHERE id = '10c00000-0000-4000-8000-000000000020'), 0,
  'article: comment_count drops after the delete');

SELECT results_eq(
  $q$SELECT status, (SELECT comment_count FROM public.videos WHERE id = '10c00000-0000-4000-8000-000000000030')
     FROM public.video_comments WHERE id = '10c00000-0000-4000-8000-0000000000b1'$q$,
  $q$VALUES ('approved'::text, 1)$q$,
  'video comment is untouched and counted');
SELECT throws_ok(
  $q$UPDATE public.video_comments SET status = 'deleted' WHERE id = '10c00000-0000-4000-8000-0000000000b1'$q$,
  '23514', NULL, 'video: status deleted is rejected by the constraint');
SELECT is(pg_temp.affected($q$DELETE FROM public.video_comments WHERE id = '10c00000-0000-4000-8000-0000000000b1' AND status = 'pending'$q$), 0,
  'video: a delete guarded on another status removes nothing');
SELECT is(pg_temp.affected($q$DELETE FROM public.video_comments WHERE id = '10c00000-0000-4000-8000-0000000000b1' AND status = 'approved'$q$), 1,
  'video: an approved comment can be deleted');
SELECT is((SELECT comment_count FROM public.videos WHERE id = '10c00000-0000-4000-8000-000000000030'), 0,
  'video: comment_count drops after the delete');

SELECT * FROM finish();
ROLLBACK;
