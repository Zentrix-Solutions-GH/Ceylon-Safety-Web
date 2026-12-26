-- S-053: RLS rules for the videos table.
-- Design source: database schema access rules (anon: read published, non-deleted only; staff: write).
-- Run via: supabase test db

begin;
select plan(28);

-- ── Helpers ──────────────────────────────────────────────────────────────────

-- Get a valid category id from the seed data
do $$
declare v_cat_id uuid;
begin
  select id into v_cat_id from public.categories limit 1;
  if v_cat_id is null then
    insert into public.categories (id, name, slug)
    values ('bbbbbbbb-0000-4000-8000-000000000099', 'Test Category', 'test-category-s053');
    v_cat_id := 'bbbbbbbb-0000-4000-8000-000000000099';
  end if;
end$$;

-- Insert test videos as superuser so RLS does not block setup
set local role postgres;

insert into public.videos (id, youtube_id, title, category_id, thumbnail_key, thumbnail_source, locale, status, published_at)
values
  ('bbbbbbbb-0000-4000-8000-000000000001', 'testid00001', 'Published Video',
   (select id from public.categories limit 1), 'thumbnails/test1.jpg', 'youtube_copy', 'en', 'published', now() - interval '1 hour'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'testid00002', 'Draft Video',
   (select id from public.categories limit 1), 'thumbnails/test2.jpg', 'youtube_copy', 'en', 'draft', null),
  ('bbbbbbbb-0000-4000-8000-000000000003', 'testid00003', 'Hidden Video',
   (select id from public.categories limit 1), 'thumbnails/test3.jpg', 'youtube_copy', 'en', 'hidden', null),
  ('bbbbbbbb-0000-4000-8000-000000000004', 'testid00004', 'Deleted Video',
   (select id from public.categories limit 1), 'thumbnails/test4.jpg', 'youtube_copy', 'en', 'published', now() - interval '1 hour');

-- Soft-delete the fourth video
update public.videos set deleted_at = now() where id = 'bbbbbbbb-0000-4000-8000-000000000004';

-- ── Tests: anon role ─────────────────────────────────────────────────────────

set local role anon;

select results_eq(
  $$ select count(*)::int from public.videos
     where id::text like 'bbbbbbbb%' $$,
  $$ values(1) $$,
  'anon sees only 1 (published, non-deleted) of our test videos'
);

select results_eq(
  $$ select status from public.videos where id = 'bbbbbbbb-0000-4000-8000-000000000001' $$,
  $$ values('published'::text) $$,
  'anon can read published video'
);

select is_empty(
  $$ select * from public.videos where id = 'bbbbbbbb-0000-4000-8000-000000000002' $$,
  'anon cannot see draft video'
);

select is_empty(
  $$ select * from public.videos where id = 'bbbbbbbb-0000-4000-8000-000000000003' $$,
  'anon cannot see hidden video'
);

select is_empty(
  $$ select * from public.videos where id = 'bbbbbbbb-0000-4000-8000-000000000004' $$,
  'anon cannot see deleted video'
);

-- DB CHECK constraint on youtube_id (SQLSTATE 23514 = check_violation)
-- Must run as superuser so RLS does not block the INSERT before the CHECK fires
set local role postgres;
select throws_ok(
  $$ insert into public.videos (youtube_id, title, category_id, thumbnail_key, thumbnail_source, locale, status)
     values ('bad?id', 'T', (select id from public.categories limit 1), 'thumbnails/x.jpg', 'youtube_copy', 'en', 'draft') $$,
  '23514',
  NULL,
  'invalid youtube_id violates CHECK constraint'
);
set local role anon;

-- ── Tests: authenticated staff role ──────────────────────────────────────────

-- Staff (service_role / postgres) can read all rows including draft/hidden/deleted
set local role postgres;
select ok(
  (select count(*)::int from public.videos where id::text like 'bbbbbbbb%') >= 4,
  'superuser can see all test videos including draft/hidden/deleted'
);

set local role anon;

-- Unique youtube_id constraint (among non-deleted) — duplicate should fail (SQLSTATE 23505 = unique_violation)
-- Must run as superuser so RLS does not block the INSERT before the unique index fires
set local role postgres;
select throws_ok(
  $$ insert into public.videos (youtube_id, title, category_id, thumbnail_key, thumbnail_source, locale, status)
     values ('testid00001', 'Duplicate', (select id from public.categories limit 1), 'thumbnails/dup.jpg', 'youtube_copy', 'en', 'draft') $$,
  '23505',
  NULL,
  'duplicate youtube_id among live videos raises unique violation'
);
set local role anon;

-- AC3: re-add after soft-delete — partial unique index (WHERE deleted_at IS NULL) allows it
set local role postgres;
do $$
begin
  -- Soft-delete the published video
  update public.videos set deleted_at = now() where id = 'bbbbbbbb-0000-4000-8000-000000000001';
  -- Re-insert the same youtube_id — must succeed (no unique violation)
  insert into public.videos (id, youtube_id, title, category_id, thumbnail_key, thumbnail_source, locale, status)
    values ('bbbbbbbb-0000-4000-8000-000000000005', 'testid00001', 'Re-added',
            (select id from public.categories limit 1), 'thumbnails/re.jpg', 'youtube_copy', 'en', 'draft');
end$$;
select ok(
  (select count(*)::int from public.videos where youtube_id = 'testid00001' and deleted_at IS NULL) = 1,
  'AC3: same youtube_id can be re-added after soft-delete'
);

set local role anon;

-- ── L-011 B11: the real roles ────────────────────────────────────────────────
-- Permissions come from the seeded role_permissions rows, not from this file.

reset role;

insert into public.profiles (id, display_name, email, status) values
  ('bbbbbbbb-0000-4000-9000-000000000001', 'Video SA',       'sa_l011@test.com',     'active'),
  ('bbbbbbbb-0000-4000-9000-000000000002', 'Video Admin',    'admin_l011@test.com',  'active'),
  ('bbbbbbbb-0000-4000-9000-000000000003', 'Video Editor',   'editor_l011@test.com', 'active'),
  ('bbbbbbbb-0000-4000-9000-000000000004', 'Video Customer', 'cust_l011@test.com',   'active');

insert into public.user_roles (user_id, role) values
  ('bbbbbbbb-0000-4000-9000-000000000001', 'super_admin'),
  ('bbbbbbbb-0000-4000-9000-000000000002', 'admin'),
  ('bbbbbbbb-0000-4000-9000-000000000003', 'editor');

set local role authenticated;
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-4000-9000-000000000001","role":"authenticated"}';

select results_eq(
  $$ select count(*)::int from public.videos
     where id in ('bbbbbbbb-0000-4000-8000-000000000002',
                  'bbbbbbbb-0000-4000-8000-000000000003',
                  'bbbbbbbb-0000-4000-8000-000000000004') $$,
  $$ values(3) $$,
  'super_admin reads draft, hidden and deleted videos'
);

select lives_ok(
  $$ insert into public.videos (youtube_id, title, category_id, thumbnail_key, thumbnail_source, locale, status)
     values ('testid00011', 'By super_admin', (select id from public.categories limit 1), 'thumbnails/r.jpg', 'youtube_copy', 'en', 'draft') $$,
  'super_admin can insert a video'
);

select results_eq(
  $$ with changed as (
       update public.videos set title = 'Edited by super_admin'
       where id = 'bbbbbbbb-0000-4000-8000-000000000002' returning 1
     ) select count(*)::int from changed $$,
  $$ values(1) $$,
  'super_admin can update a video'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-4000-9000-000000000002","role":"authenticated"}';

select results_eq(
  $$ select count(*)::int from public.videos
     where id in ('bbbbbbbb-0000-4000-8000-000000000002',
                  'bbbbbbbb-0000-4000-8000-000000000003',
                  'bbbbbbbb-0000-4000-8000-000000000004') $$,
  $$ values(3) $$,
  'admin reads draft, hidden and deleted videos'
);

select lives_ok(
  $$ insert into public.videos (youtube_id, title, category_id, thumbnail_key, thumbnail_source, locale, status)
     values ('testid00012', 'By admin', (select id from public.categories limit 1), 'thumbnails/r.jpg', 'youtube_copy', 'en', 'draft') $$,
  'admin can insert a video'
);

select results_eq(
  $$ with changed as (
       update public.videos set title = 'Edited by admin'
       where id = 'bbbbbbbb-0000-4000-8000-000000000002' returning 1
     ) select count(*)::int from changed $$,
  $$ values(1) $$,
  'admin can update a video'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-4000-9000-000000000003","role":"authenticated"}';

select results_eq(
  $$ select count(*)::int from public.videos
     where id in ('bbbbbbbb-0000-4000-8000-000000000002',
                  'bbbbbbbb-0000-4000-8000-000000000003',
                  'bbbbbbbb-0000-4000-8000-000000000004') $$,
  $$ values(3) $$,
  'editor reads draft, hidden and deleted videos'
);

select lives_ok(
  $$ insert into public.videos (youtube_id, title, category_id, thumbnail_key, thumbnail_source, locale, status)
     values ('testid00013', 'By editor', (select id from public.categories limit 1), 'thumbnails/r.jpg', 'youtube_copy', 'en', 'draft') $$,
  'editor can insert a video'
);

select results_eq(
  $$ with changed as (
       update public.videos set title = 'Edited by editor'
       where id = 'bbbbbbbb-0000-4000-8000-000000000002' returning 1
     ) select count(*)::int from changed $$,
  $$ values(1) $$,
  'editor can update a video'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-4000-9000-000000000004","role":"authenticated"}';

select is_empty(
  $$ select 1 from public.videos
     where id in ('bbbbbbbb-0000-4000-8000-000000000002',
                  'bbbbbbbb-0000-4000-8000-000000000003',
                  'bbbbbbbb-0000-4000-8000-000000000004') $$,
  'customer cannot read draft, hidden or deleted videos'
);

select throws_ok(
  $$ insert into public.videos (youtube_id, title, category_id, thumbnail_key, thumbnail_source, locale, status)
     values ('testid00021', 'By customer', (select id from public.categories limit 1), 'thumbnails/r.jpg', 'youtube_copy', 'en', 'draft') $$,
  '42501',
  NULL,
  'customer cannot insert a video'
);

-- RLS hides the row from the write, so nothing changes (or the grant refuses it).
do $$
begin
  update public.videos set title = 'Hacked' where id = 'bbbbbbbb-0000-4000-8000-000000000005';
  delete from public.videos where id = 'bbbbbbbb-0000-4000-8000-000000000005';
exception when insufficient_privilege then null;
end$$;

reset role;
select results_eq(
  $$ select title from public.videos where id = 'bbbbbbbb-0000-4000-8000-000000000005' $$,
  $$ values('Re-added'::text) $$,
  'customer cannot update or delete a video'
);

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';

select throws_ok(
  $$ insert into public.videos (youtube_id, title, category_id, thumbnail_key, thumbnail_source, locale, status)
     values ('testid00022', 'By anon', (select id from public.categories limit 1), 'thumbnails/r.jpg', 'youtube_copy', 'en', 'draft') $$,
  '42501',
  NULL,
  'anon cannot insert a video'
);

do $$
begin
  update public.videos set title = 'Hacked' where id = 'bbbbbbbb-0000-4000-8000-000000000005';
  delete from public.videos where id = 'bbbbbbbb-0000-4000-8000-000000000005';
exception when insufficient_privilege then null;
end$$;

reset role;
select results_eq(
  $$ select title from public.videos where id = 'bbbbbbbb-0000-4000-8000-000000000005' $$,
  $$ values('Re-added'::text) $$,
  'anon cannot update or delete a video'
);

-- ── L-011: likes and comments are not edits ──────────────────────────────────
-- Admin saves are refused when updated_at changed since the form was loaded, so a
-- visitor's like or comment must not change it.

reset role;

create temp table video_version as
  select updated_at from public.videos where id = 'bbbbbbbb-0000-4000-8000-000000000005';

insert into public.video_likes (video_id, user_id)
values ('bbbbbbbb-0000-4000-8000-000000000005', 'bbbbbbbb-0000-4000-9000-000000000004');

select results_eq(
  $$ select v.like_count, v.updated_at = o.updated_at from public.videos v, video_version o
     where v.id = 'bbbbbbbb-0000-4000-8000-000000000005' $$,
  $$ values(1, true) $$,
  'a like is counted and leaves updated_at alone'
);

insert into public.video_comments (id, video_id, user_id, body, status)
values ('bbbbbbbb-0000-4000-a000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000005',
        'bbbbbbbb-0000-4000-9000-000000000004', 'Useful video', 'pending');

select results_eq(
  $$ select v.comment_count, v.updated_at = o.updated_at from public.videos v, video_version o
     where v.id = 'bbbbbbbb-0000-4000-8000-000000000005' $$,
  $$ values(0, true) $$,
  'a pending comment rewrites the same count and leaves updated_at alone'
);

update public.video_comments set status = 'approved'
where id = 'bbbbbbbb-0000-4000-a000-000000000001';

select results_eq(
  $$ select v.comment_count, v.updated_at = o.updated_at from public.videos v, video_version o
     where v.id = 'bbbbbbbb-0000-4000-8000-000000000005' $$,
  $$ values(1, true) $$,
  'an approved comment is counted and leaves updated_at alone'
);

update public.videos set title = 'Real edit' where id = 'bbbbbbbb-0000-4000-8000-000000000005';

select ok(
  (select v.updated_at > o.updated_at from public.videos v, video_version o
   where v.id = 'bbbbbbbb-0000-4000-8000-000000000005'),
  'an edit still changes updated_at'
);

update video_version set updated_at =
  (select updated_at from public.videos where id = 'bbbbbbbb-0000-4000-8000-000000000005');
update public.videos set title = 'Edit with a counter', like_count = 0
where id = 'bbbbbbbb-0000-4000-8000-000000000005';

select ok(
  (select v.updated_at > o.updated_at from public.videos v, video_version o
   where v.id = 'bbbbbbbb-0000-4000-8000-000000000005'),
  'an edit that also touches a counter changes updated_at'
);

select * from finish();
rollback;
