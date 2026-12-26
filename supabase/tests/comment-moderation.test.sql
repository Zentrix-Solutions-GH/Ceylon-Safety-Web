-- L-010: comment moderation against both comment tables.
-- Proves: staff DELETE of an approved comment drops comment_count, status 'deleted'
-- is refused by the CHECK constraint, anon / another customer cannot update or delete
-- someone else's comment or read a pending or rejected one, the writer cannot approve
-- or delete their own pending comment, and a customer insert cannot use another user's
-- user_id or set created_at, moderated_by or moderated_at (migration 20261225000010).
-- Run with: supabase test db supabase/tests/comment-moderation.test.sql
--
-- Assertion count: 76

BEGIN;
SELECT plan(77);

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
   '10c00000-0000-4000-8000-000000000001', 'Approved article comment', 'approved'),
  ('10c00000-0000-4000-8000-0000000000a2', '10c00000-0000-4000-8000-000000000020',
   '10c00000-0000-4000-8000-000000000001', 'Pending article comment', 'pending'),
  ('10c00000-0000-4000-8000-0000000000a3', '10c00000-0000-4000-8000-000000000020',
   '10c00000-0000-4000-8000-000000000001', 'Rejected article comment', 'rejected');
INSERT INTO public.video_comments (id, video_id, user_id, body, status) VALUES
  ('10c00000-0000-4000-8000-0000000000b1', '10c00000-0000-4000-8000-000000000030',
   '10c00000-0000-4000-8000-000000000001', 'Approved video comment', 'approved'),
  ('10c00000-0000-4000-8000-0000000000b2', '10c00000-0000-4000-8000-000000000030',
   '10c00000-0000-4000-8000-000000000001', 'Pending video comment', 'pending'),
  ('10c00000-0000-4000-8000-0000000000b3', '10c00000-0000-4000-8000-000000000030',
   '10c00000-0000-4000-8000-000000000001', 'Rejected video comment', 'rejected');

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
  'anon cannot update an article comment');
SELECT is(pg_temp.affected($q$DELETE FROM public.article_comments WHERE id = '10c00000-0000-4000-8000-0000000000a1'$q$), 0,
  'anon cannot delete an article comment');
SELECT is(pg_temp.affected($q$UPDATE public.video_comments SET status = 'rejected' WHERE id = '10c00000-0000-4000-8000-0000000000b1'$q$), 0,
  'anon cannot update a video comment');
SELECT is(pg_temp.affected($q$DELETE FROM public.video_comments WHERE id = '10c00000-0000-4000-8000-0000000000b1'$q$), 0,
  'anon cannot delete a video comment');
RESET role;

-- ── another customer cannot touch the writer's comments ────────────────────────────
SELECT set_config('request.jwt.claims', '{"sub":"10c00000-0000-4000-8000-000000000002","role":"authenticated"}', true);
SET LOCAL role TO authenticated;
SELECT is(pg_temp.affected($q$UPDATE public.article_comments SET status = 'rejected' WHERE id = '10c00000-0000-4000-8000-0000000000a1'$q$), 0,
  'another customer cannot update an article comment');
SELECT is(pg_temp.affected($q$DELETE FROM public.article_comments WHERE id = '10c00000-0000-4000-8000-0000000000a1'$q$), 0,
  'another customer cannot delete an article comment');
SELECT is(pg_temp.affected($q$UPDATE public.video_comments SET status = 'rejected' WHERE id = '10c00000-0000-4000-8000-0000000000b1'$q$), 0,
  'another customer cannot update a video comment');
SELECT is(pg_temp.affected($q$DELETE FROM public.video_comments WHERE id = '10c00000-0000-4000-8000-0000000000b1'$q$), 0,
  'another customer cannot delete a video comment');
RESET role;

-- ── pending and rejected comments are private ─────────────────────────
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL role TO anon;
SELECT is((SELECT count(*)::int FROM public.article_comments
            WHERE id IN ('10c00000-0000-4000-8000-0000000000a2', '10c00000-0000-4000-8000-0000000000a3')), 0,
  'anon cannot read pending or rejected article comments');
SELECT is((SELECT count(*)::int FROM public.video_comments
            WHERE id IN ('10c00000-0000-4000-8000-0000000000b2', '10c00000-0000-4000-8000-0000000000b3')), 0,
  'anon cannot read pending or rejected video comments');
RESET role;
SELECT set_config('request.jwt.claims', '{"sub":"10c00000-0000-4000-8000-000000000002","role":"authenticated"}', true);
SET LOCAL role TO authenticated;
SELECT is((SELECT count(*)::int FROM public.article_comments
            WHERE id IN ('10c00000-0000-4000-8000-0000000000a2', '10c00000-0000-4000-8000-0000000000a3')), 0,
  'another customer cannot read pending or rejected article comments');
SELECT is((SELECT count(*)::int FROM public.video_comments
            WHERE id IN ('10c00000-0000-4000-8000-0000000000b2', '10c00000-0000-4000-8000-0000000000b3')), 0,
  'another customer cannot read pending or rejected video comments');
RESET role;

-- ── the writer cannot moderate their own pending comment ──────────────
SELECT set_config('request.jwt.claims', '{"sub":"10c00000-0000-4000-8000-000000000001","role":"authenticated"}', true);
SET LOCAL role TO authenticated;
SELECT is(pg_temp.affected($q$UPDATE public.article_comments SET status = 'approved' WHERE id = '10c00000-0000-4000-8000-0000000000a2'$q$), 0,
  'writer cannot approve their own pending article comment');
SELECT is(pg_temp.affected($q$DELETE FROM public.article_comments WHERE id = '10c00000-0000-4000-8000-0000000000a2'$q$), 0,
  'writer cannot delete their own pending article comment');
SELECT is(pg_temp.affected($q$UPDATE public.video_comments SET status = 'approved' WHERE id = '10c00000-0000-4000-8000-0000000000b2'$q$), 0,
  'writer cannot approve their own pending video comment');
SELECT is(pg_temp.affected($q$DELETE FROM public.video_comments WHERE id = '10c00000-0000-4000-8000-0000000000b2'$q$), 0,
  'writer cannot delete their own pending video comment');
RESET role;

-- ── a customer insert cannot set server-owned columns ─────────────────
SELECT set_config('request.jwt.claims', '{"sub":"10c00000-0000-4000-8000-000000000002","role":"authenticated"}', true);
SET LOCAL role TO authenticated;
SELECT throws_ok(
  $q$INSERT INTO public.article_comments (article_id, user_id, body, created_at)
     VALUES ('10c00000-0000-4000-8000-000000000020', '10c00000-0000-4000-8000-000000000002', 'x', now() - interval '2 hours')$q$,
  '42501', NULL, 'article: customer insert with a custom created_at is refused');
SELECT throws_ok(
  $q$INSERT INTO public.article_comments (article_id, user_id, body, created_at)
     VALUES ('10c00000-0000-4000-8000-000000000020', '10c00000-0000-4000-8000-000000000002', 'x', '-infinity')$q$,
  '42501', NULL, 'article: customer insert with created_at -infinity is refused');
SELECT throws_ok(
  $q$INSERT INTO public.article_comments (article_id, user_id, body, moderated_by)
     VALUES ('10c00000-0000-4000-8000-000000000020', '10c00000-0000-4000-8000-000000000002', 'x', '10c00000-0000-4000-8000-000000000001')$q$,
  '42501', NULL, 'article: customer insert with moderated_by set is refused');
SELECT throws_ok(
  $q$INSERT INTO public.article_comments (article_id, user_id, body, moderated_at)
     VALUES ('10c00000-0000-4000-8000-000000000020', '10c00000-0000-4000-8000-000000000002', 'x', now())$q$,
  '42501', NULL, 'article: customer insert with moderated_at set is refused');
SELECT throws_ok(
  $q$INSERT INTO public.article_comments (article_id, user_id, body)
     VALUES ('10c00000-0000-4000-8000-000000000020', '10c00000-0000-4000-8000-000000000001', 'x')$q$,
  '42501', NULL, 'article: customer insert as another user is refused');
SELECT lives_ok(
  $q$INSERT INTO public.article_comments (article_id, user_id, body, status)
     VALUES ('10c00000-0000-4000-8000-000000000020', '10c00000-0000-4000-8000-000000000002', 'Normal', 'pending')$q$,
  'article: a normal customer insert still works');
SELECT throws_ok(
  $q$INSERT INTO public.video_comments (video_id, user_id, body, created_at)
     VALUES ('10c00000-0000-4000-8000-000000000030', '10c00000-0000-4000-8000-000000000002', 'x', now() - interval '2 hours')$q$,
  '42501', NULL, 'video: customer insert with a custom created_at is refused');
SELECT throws_ok(
  $q$INSERT INTO public.video_comments (video_id, user_id, body, created_at)
     VALUES ('10c00000-0000-4000-8000-000000000030', '10c00000-0000-4000-8000-000000000002', 'x', '-infinity')$q$,
  '42501', NULL, 'video: customer insert with created_at -infinity is refused');
SELECT throws_ok(
  $q$INSERT INTO public.video_comments (video_id, user_id, body, moderated_by)
     VALUES ('10c00000-0000-4000-8000-000000000030', '10c00000-0000-4000-8000-000000000002', 'x', '10c00000-0000-4000-8000-000000000001')$q$,
  '42501', NULL, 'video: customer insert with moderated_by set is refused');
SELECT throws_ok(
  $q$INSERT INTO public.video_comments (video_id, user_id, body, moderated_at)
     VALUES ('10c00000-0000-4000-8000-000000000030', '10c00000-0000-4000-8000-000000000002', 'x', now())$q$,
  '42501', NULL, 'video: customer insert with moderated_at set is refused');
SELECT throws_ok(
  $q$INSERT INTO public.video_comments (video_id, user_id, body)
     VALUES ('10c00000-0000-4000-8000-000000000030', '10c00000-0000-4000-8000-000000000001', 'x')$q$,
  '42501', NULL, 'video: customer insert as another user is refused');
SELECT lives_ok(
  $q$INSERT INTO public.video_comments (video_id, user_id, body, status)
     VALUES ('10c00000-0000-4000-8000-000000000030', '10c00000-0000-4000-8000-000000000002', 'Normal', 'pending')$q$,
  'video: a normal customer insert still works');
RESET role;

-- ── Staff can read every comment but change none directly ─────────────────
-- Decisions go through the server actions (service_role), which write the audit log.
INSERT INTO public.profiles (id, display_name, email, status) VALUES
  ('10c00000-0000-4000-8000-000000000041', 'Mod Admin', 'mod_admin_l010@test.com', 'active'),
  ('10c00000-0000-4000-8000-000000000042', 'Mod Super', 'mod_super_l010@test.com', 'active'),
  ('10c00000-0000-4000-8000-000000000043', 'Mod Editor', 'mod_editor_l010@test.com', 'active');
INSERT INTO public.user_roles (user_id, role) VALUES
  ('10c00000-0000-4000-8000-000000000041', 'admin'), ('10c00000-0000-4000-8000-000000000042', 'super_admin'), ('10c00000-0000-4000-8000-000000000043', 'editor');

SET LOCAL role TO authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10c00000-0000-4000-8000-000000000041","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM public.article_comments WHERE id IN ('10c00000-0000-4000-8000-0000000000a2', '10c00000-0000-4000-8000-0000000000a3')), 2,
  'admin still reads pending and rejected article_comments');
SELECT is(pg_temp.affected($q$UPDATE public.article_comments SET status = 'approved' WHERE id = '10c00000-0000-4000-8000-0000000000a2'$q$), 0,
  'admin cannot update article_comments directly');
SELECT is(pg_temp.affected($q$DELETE FROM public.article_comments WHERE id = '10c00000-0000-4000-8000-0000000000a2'$q$), 0,
  'admin cannot delete from article_comments directly');
SELECT throws_ok(
  $q$INSERT INTO public.article_comments (article_id, user_id, body, status)
     VALUES ('10c00000-0000-4000-8000-000000000020', '10c00000-0000-4000-8000-000000000041', 'Skips moderation', 'approved')$q$,
  '42501', NULL, 'admin cannot insert an approved row into article_comments');
SELECT is((SELECT count(*)::int FROM public.video_comments WHERE id IN ('10c00000-0000-4000-8000-0000000000b2', '10c00000-0000-4000-8000-0000000000b3')), 2,
  'admin still reads pending and rejected video_comments');
SELECT is(pg_temp.affected($q$UPDATE public.video_comments SET status = 'approved' WHERE id = '10c00000-0000-4000-8000-0000000000b2'$q$), 0,
  'admin cannot update video_comments directly');
SELECT is(pg_temp.affected($q$DELETE FROM public.video_comments WHERE id = '10c00000-0000-4000-8000-0000000000b2'$q$), 0,
  'admin cannot delete from video_comments directly');
SELECT throws_ok(
  $q$INSERT INTO public.video_comments (video_id, user_id, body, status)
     VALUES ('10c00000-0000-4000-8000-000000000030', '10c00000-0000-4000-8000-000000000041', 'Skips moderation', 'approved')$q$,
  '42501', NULL, 'admin cannot insert an approved row into video_comments');
SELECT lives_ok(
  $q$INSERT INTO public.article_comments (article_id, user_id, body, status)
     VALUES ('10c00000-0000-4000-8000-000000000020', '10c00000-0000-4000-8000-000000000041', 'Staff comment', 'pending')$q$,
  'admin can still post a comment like any reader');
RESET role;

SET LOCAL role TO authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10c00000-0000-4000-8000-000000000042","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM public.article_comments WHERE id IN ('10c00000-0000-4000-8000-0000000000a2', '10c00000-0000-4000-8000-0000000000a3')), 2,
  'super_admin still reads pending and rejected article_comments');
SELECT is(pg_temp.affected($q$UPDATE public.article_comments SET status = 'approved' WHERE id = '10c00000-0000-4000-8000-0000000000a2'$q$), 0,
  'super_admin cannot update article_comments directly');
SELECT is(pg_temp.affected($q$DELETE FROM public.article_comments WHERE id = '10c00000-0000-4000-8000-0000000000a2'$q$), 0,
  'super_admin cannot delete from article_comments directly');
SELECT throws_ok(
  $q$INSERT INTO public.article_comments (article_id, user_id, body, status)
     VALUES ('10c00000-0000-4000-8000-000000000020', '10c00000-0000-4000-8000-000000000042', 'Skips moderation', 'approved')$q$,
  '42501', NULL, 'super_admin cannot insert an approved row into article_comments');
SELECT is((SELECT count(*)::int FROM public.video_comments WHERE id IN ('10c00000-0000-4000-8000-0000000000b2', '10c00000-0000-4000-8000-0000000000b3')), 2,
  'super_admin still reads pending and rejected video_comments');
SELECT is(pg_temp.affected($q$UPDATE public.video_comments SET status = 'approved' WHERE id = '10c00000-0000-4000-8000-0000000000b2'$q$), 0,
  'super_admin cannot update video_comments directly');
SELECT is(pg_temp.affected($q$DELETE FROM public.video_comments WHERE id = '10c00000-0000-4000-8000-0000000000b2'$q$), 0,
  'super_admin cannot delete from video_comments directly');
SELECT throws_ok(
  $q$INSERT INTO public.video_comments (video_id, user_id, body, status)
     VALUES ('10c00000-0000-4000-8000-000000000030', '10c00000-0000-4000-8000-000000000042', 'Skips moderation', 'approved')$q$,
  '42501', NULL, 'super_admin cannot insert an approved row into video_comments');
RESET role;

SET LOCAL role TO authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10c00000-0000-4000-8000-000000000043","role":"authenticated"}', true);
SELECT is((SELECT count(*)::int FROM public.article_comments WHERE id IN ('10c00000-0000-4000-8000-0000000000a2', '10c00000-0000-4000-8000-0000000000a3')), 2,
  'editor still reads pending and rejected article_comments');
SELECT is(pg_temp.affected($q$UPDATE public.article_comments SET status = 'approved' WHERE id = '10c00000-0000-4000-8000-0000000000a2'$q$), 0,
  'editor cannot update article_comments directly');
SELECT is(pg_temp.affected($q$DELETE FROM public.article_comments WHERE id = '10c00000-0000-4000-8000-0000000000a2'$q$), 0,
  'editor cannot delete from article_comments directly');
SELECT throws_ok(
  $q$INSERT INTO public.article_comments (article_id, user_id, body, status)
     VALUES ('10c00000-0000-4000-8000-000000000020', '10c00000-0000-4000-8000-000000000043', 'Skips moderation', 'approved')$q$,
  '42501', NULL, 'editor cannot insert an approved row into article_comments');
SELECT is((SELECT count(*)::int FROM public.video_comments WHERE id IN ('10c00000-0000-4000-8000-0000000000b2', '10c00000-0000-4000-8000-0000000000b3')), 2,
  'editor still reads pending and rejected video_comments');
SELECT is(pg_temp.affected($q$UPDATE public.video_comments SET status = 'approved' WHERE id = '10c00000-0000-4000-8000-0000000000b2'$q$), 0,
  'editor cannot update video_comments directly');
SELECT is(pg_temp.affected($q$DELETE FROM public.video_comments WHERE id = '10c00000-0000-4000-8000-0000000000b2'$q$), 0,
  'editor cannot delete from video_comments directly');
SELECT throws_ok(
  $q$INSERT INTO public.video_comments (video_id, user_id, body, status)
     VALUES ('10c00000-0000-4000-8000-000000000030', '10c00000-0000-4000-8000-000000000043', 'Skips moderation', 'approved')$q$,
  '42501', NULL, 'editor cannot insert an approved row into video_comments');
RESET role;

-- ── Deleting an article or video would delete its comments, unaudited ────
SET LOCAL role TO authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10c00000-0000-4000-8000-000000000041","role":"authenticated"}', true);
SELECT is(pg_temp.affected($q$DELETE FROM public.articles WHERE id = '10c00000-0000-4000-8000-000000000020'$q$), 0,
  'admin cannot delete an article directly');
SELECT is(pg_temp.affected($q$DELETE FROM public.videos WHERE id = '10c00000-0000-4000-8000-000000000030'$q$), 0,
  'admin cannot delete a video directly');
RESET role;
SET LOCAL role TO authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10c00000-0000-4000-8000-000000000042","role":"authenticated"}', true);
SELECT is(pg_temp.affected($q$DELETE FROM public.articles WHERE id = '10c00000-0000-4000-8000-000000000020'$q$), 0,
  'super_admin cannot delete an article directly');
SELECT is(pg_temp.affected($q$DELETE FROM public.videos WHERE id = '10c00000-0000-4000-8000-000000000030'$q$), 0,
  'super_admin cannot delete a video directly');
RESET role;
SET LOCAL role TO authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10c00000-0000-4000-8000-000000000043","role":"authenticated"}', true);
SELECT is(pg_temp.affected($q$DELETE FROM public.articles WHERE id = '10c00000-0000-4000-8000-000000000020'$q$), 0,
  'editor cannot delete an article directly');
SELECT is(pg_temp.affected($q$DELETE FROM public.videos WHERE id = '10c00000-0000-4000-8000-000000000030'$q$), 0,
  'editor cannot delete a video directly');
RESET role;
SELECT is((SELECT count(*)::int FROM public.article_comments WHERE id IN ('10c00000-0000-4000-8000-0000000000a1', '10c00000-0000-4000-8000-0000000000a2', '10c00000-0000-4000-8000-0000000000a3'))
        + (SELECT count(*)::int FROM public.video_comments WHERE id IN ('10c00000-0000-4000-8000-0000000000b1', '10c00000-0000-4000-8000-0000000000b2', '10c00000-0000-4000-8000-0000000000b3')), 6,
  'every comment is still there');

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

RESET role;
SELECT has_index('public', 'article_comments', 'idx_article_comments_status_date', ARRAY['status', 'created_at', 'id'],
  'article: index for the Approved and Rejected tabs');
SELECT has_index('public', 'video_comments', 'idx_video_comments_status_date', ARRAY['status', 'created_at', 'id'],
  'video: index for the Approved and Rejected tabs');
SELECT hasnt_index('public', 'video_comments', 'idx_video_comments_pending',
  'video: the pending-only index is gone; content.test.sql checks the article one');

-- ── Date repair of migration 20261225000010 ──────────────────────────────────
-- Runs the statements that the migration really stored, on forged rows.
INSERT INTO public.article_comments (id, article_id, user_id, body, status, created_at) VALUES
  ('10c00000-0000-4000-8000-0000000000c1', '10c00000-0000-4000-8000-000000000020', '10c00000-0000-4000-8000-000000000001', 'Forged', 'approved', '-infinity'),
  ('10c00000-0000-4000-8000-0000000000c2', '10c00000-0000-4000-8000-000000000020', '10c00000-0000-4000-8000-000000000001', 'Forged', 'approved', 'infinity'),
  ('10c00000-0000-4000-8000-0000000000c3', '10c00000-0000-4000-8000-000000000020', '10c00000-0000-4000-8000-000000000001', 'Forged', 'approved', now() + interval '1 day'),
  ('10c00000-0000-4000-8000-0000000000c4', '10c00000-0000-4000-8000-000000000020', '10c00000-0000-4000-8000-000000000001', 'Honest', 'approved', '2026-01-02 03:04:05+00');
INSERT INTO public.video_comments (id, video_id, user_id, body, status, created_at)
  SELECT id, '10c00000-0000-4000-8000-000000000030', user_id, body, status, created_at
  FROM public.article_comments WHERE id::text LIKE '10c00000-0000-4000-8000-0000000000c_';

CREATE FUNCTION pg_temp.run_date_repair() RETURNS int AS $$
DECLARE s text; n int := 0;
BEGIN
  FOR s IN
    SELECT stmt FROM supabase_migrations.schema_migrations, unnest(statements) AS stmt
    WHERE version = '20261225000010' AND stmt LIKE '%SET created_at = now()%'
  LOOP
    EXECUTE s;
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$ LANGUAGE plpgsql;
SELECT is(pg_temp.run_date_repair(), 2, 'date repair: one statement per comment table');

SELECT is((SELECT count(*)::int FROM public.article_comments WHERE body = 'Forged' AND created_at = now()), 3,
  'article: forged dates (both infinities and the future) become now');
SELECT is((SELECT count(*)::int FROM public.video_comments WHERE body = 'Forged' AND created_at = now()), 3,
  'video: forged dates (both infinities and the future) become now');
SELECT is((SELECT array_agg(created_at) FROM (
    SELECT created_at FROM public.article_comments WHERE body = 'Honest'
    UNION ALL SELECT created_at FROM public.video_comments WHERE body = 'Honest') x),
  ARRAY['2026-01-02 03:04:05+00', '2026-01-02 03:04:05+00']::timestamptz[],
  'date repair leaves an honest date alone');

SELECT * FROM finish();
ROLLBACK;
