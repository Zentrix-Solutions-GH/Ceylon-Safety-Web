-- L-018: RLS tests for email_logs — deny anon, customer, editor; allow super_admin and admin;
-- admin cannot see SA rows, cannot mutate rows, cannot call private.super_admin_refs() directly.
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;
SELECT * FROM no_plan();

-- ─────────────────────────────────────────────────────────────────────────────
-- Seed data (IDs start b18… to avoid collision with other test files)
-- ─────────────────────────────────────────────────────────────────────────────

INSERT INTO public.profiles (id, display_name, email, status)
VALUES
  ('b1800001-0000-0000-0000-000000000001', 'SA L018',     'Sa.L018@Test.invalid',     'active'),
  ('b1800001-0000-0000-0000-000000000002', 'Admin L018',  'admin.l018@test.invalid',  'active'),
  ('b1800001-0000-0000-0000-000000000003', 'Editor L018', 'editor.l018@test.invalid', 'active'),
  ('b1800001-0000-0000-0000-000000000004', 'Cust L018',   'cust.l018@test.invalid',   'active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_roles (user_id, role, granted_by)
VALUES
  ('b1800001-0000-0000-0000-000000000001', 'super_admin', 'b1800001-0000-0000-0000-000000000001'),
  ('b1800001-0000-0000-0000-000000000002', 'admin',       'b1800001-0000-0000-0000-000000000001'),
  ('b1800001-0000-0000-0000-000000000003', 'editor',      'b1800001-0000-0000-0000-000000000001')
ON CONFLICT DO NOTHING;

-- NOTE: role_permissions for email_logs.read is NOT inserted here.
-- The migration (20261225000002_email_logs_read_permission.sql) must supply it.

-- Seed fixture email_log rows:
--   r1: a normal customer order row
--   r2: a customer row (null related_type/related_id — edge case)
--   r3: an owner_alert row (SA-system type, Admin must NOT see)
--   r4: addressed to SA email (Admin must NOT see; letter case differs from the profile)
--   r5: related_id = SA user ID (Admin must NOT see)
--   r6: a 'user' row for a Super Admin user ID
--   r7: an owner_digest row
--   r8-r10: sent to an OLD address of the Super Admin, about their order, bank slip
--           and download request (Admin must NOT see)
--   r11-r13: the same three kinds of record, owned by a customer (Admin MUST see)
--   r14: like r9, with the slip id in capitals (Admin must NOT see)

-- Only the owner of these records matters here, so foreign keys are not checked.
SET LOCAL session_replication_role = replica;
INSERT INTO public.orders (id, order_number, user_id, subtotal_cents, total_cents,
                           terms_revision_id, refund_policy_revision_id, terms_accepted_at)
VALUES ('b1800002-0000-0000-0000-000000000001', 'CS-L018-1', 'b1800001-0000-0000-0000-000000000001',
        1000, 1000, gen_random_uuid(), gen_random_uuid(), now()),
       ('b1800002-0000-0000-0000-000000000002', 'CS-L018-2', 'b1800001-0000-0000-0000-000000000004',
        1000, 1000, gen_random_uuid(), gen_random_uuid(), now());
INSERT INTO public.bank_transfer_slips (id, order_id, uploaded_by, file_key, mime_type, size_bytes)
VALUES ('b1800003-0000-0000-0000-000000000001', 'b1800002-0000-0000-0000-000000000001',
        'b1800001-0000-0000-0000-000000000001', 'slips/l018', 'application/pdf', 1),
       ('b1800003-0000-0000-0000-000000000002', 'b1800002-0000-0000-0000-000000000002',
        'b1800001-0000-0000-0000-000000000004', 'slips/l018-2', 'application/pdf', 1);
INSERT INTO public.download_requests (id, entitlement_id, user_id)
VALUES ('b1800004-0000-0000-0000-000000000001', gen_random_uuid(), 'b1800001-0000-0000-0000-000000000001'),
       ('b1800004-0000-0000-0000-000000000002', gen_random_uuid(), 'b1800001-0000-0000-0000-000000000004');
SET LOCAL session_replication_role = origin;

INSERT INTO public.email_logs (id, to_email, template, related_type, related_id, status)
OVERRIDING SYSTEM VALUE VALUES
  (181800001, 'cust.b18@test.invalid',     'receipt',     'order', gen_random_uuid()::text, 'sent'),
  (181800002, 'nullrel.b18@test.invalid',  'bank_rejected', null,  null,                     'failed'),
  (181800003, 'x.b18@test.invalid',        'owner_alert', 'owner_alert', '9',               'sent'),
  (181800004, 'SA.L018@test.invalid',      'receipt',     'order', gen_random_uuid()::text, 'sent'),
  (181800005, 'other.b18@test.invalid',    'welcome',     'order', 'b1800001-0000-0000-0000-000000000001', 'sent'),
  (181800006, 'other2.b18@test.invalid',   'welcome',     'user',  'b1800001-0000-0000-0000-000000000001', 'sent'),
  (181800007, 'y.b18@test.invalid',        'owner_digest', 'owner_digest', '2026-12-25',   'sent'),
  (181800008, 'old.sa.b18@test.invalid',   'receipt',       'order',              'b1800002-0000-0000-0000-000000000001', 'sent'),
  (181800009, 'old.sa.b18@test.invalid',   'bank_rejected', 'bank_transfer_slip', 'b1800003-0000-0000-0000-000000000001', 'sent'),
  (181800010, 'old.sa.b18@test.invalid',   'download_request_approved', 'download_request', 'b1800004-0000-0000-0000-000000000001', 'sent'),
  (181800011, 'cust.b18@test.invalid',     'receipt',       'order',              'b1800002-0000-0000-0000-000000000002', 'sent'),
  (181800012, 'cust.b18@test.invalid',     'bank_rejected', 'bank_transfer_slip', 'b1800003-0000-0000-0000-000000000002', 'sent'),
  (181800013, 'cust.b18@test.invalid',     'download_request_approved', 'download_request', 'b1800004-0000-0000-0000-000000000002', 'sent'),
  (181800014, 'old.sa.b18@test.invalid',   'bank_rejected', 'bank_transfer_slip', 'B1800003-0000-0000-0000-000000000001', 'sent')
ON CONFLICT (id) DO NOTHING;

-- ─────────────────────────────────────────────────────────────────────────────
-- anon: sees 0 rows
-- ─────────────────────────────────────────────────────────────────────────────

SET ROLE anon;
SELECT ok(
  (SELECT COUNT(*) FROM public.email_logs WHERE id BETWEEN 181800001 AND 181800014) = 0,
  'L-018 RLS: anon sees 0 email_logs rows'
);
RESET ROLE;

-- ─────────────────────────────────────────────────────────────────────────────
-- customer (authenticated, no role row): sees 0 rows
-- ─────────────────────────────────────────────────────────────────────────────

SET ROLE authenticated;
SET LOCAL request.jwt.claims TO '{"sub":"b1800001-0000-0000-0000-000000000004","role":"authenticated"}';
SELECT ok(
  (SELECT COUNT(*) FROM public.email_logs WHERE id BETWEEN 181800001 AND 181800014) = 0,
  'L-018 RLS: customer sees 0 email_logs rows'
);
RESET ROLE;

-- ─────────────────────────────────────────────────────────────────────────────
-- editor: sees 0 rows (no email_logs.read permission)
-- ─────────────────────────────────────────────────────────────────────────────

SET ROLE authenticated;
SET LOCAL request.jwt.claims TO '{"sub":"b1800001-0000-0000-0000-000000000003","role":"authenticated"}';
SELECT ok(
  (SELECT COUNT(*) FROM public.email_logs WHERE id BETWEEN 181800001 AND 181800014) = 0,
  'L-018 RLS: editor sees 0 email_logs rows (lacks email_logs.read)'
);
RESET ROLE;

-- ─────────────────────────────────────────────────────────────────────────────
-- super_admin: sees all fixture rows (is_super_admin() short-circuits SA filter)
-- ─────────────────────────────────────────────────────────────────────────────

SET ROLE authenticated;
SET LOCAL request.jwt.claims TO '{"sub":"b1800001-0000-0000-0000-000000000001","role":"authenticated"}';
SELECT ok(
  (SELECT COUNT(*) FROM public.email_logs WHERE id BETWEEN 181800001 AND 181800014) = 14,
  'L-018 RLS: super_admin sees all 14 fixture rows'
);
RESET ROLE;

-- ─────────────────────────────────────────────────────────────────────────────
-- admin: sees customer rows (r1, r2) but NOT SA-system or SA-identity rows
-- ─────────────────────────────────────────────────────────────────────────────

SET ROLE authenticated;
SET LOCAL request.jwt.claims TO '{"sub":"b1800001-0000-0000-0000-000000000002","role":"authenticated"}';

-- Sees r1 (normal customer order row)
SELECT ok(
  EXISTS (SELECT 1 FROM public.email_logs WHERE id = 181800001),
  'L-018 RLS: admin sees normal customer order row'
);

-- Sees r2 (null related_type/related_id)
SELECT ok(
  EXISTS (SELECT 1 FROM public.email_logs WHERE id = 181800002),
  'L-018 RLS: admin sees customer row with null related_type/related_id'
);

-- Does NOT see r3 (owner_alert related_type)
SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.email_logs WHERE id = 181800003),
  'L-018 RLS: admin cannot see owner_alert row'
);

-- Does NOT see r4 (to_email = SA email, different letter case)
SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.email_logs WHERE id = 181800004),
  'L-018 RLS: admin cannot see row addressed to SA email (case-insensitive)'
);

-- Does NOT see r5 (related_id = SA user ID)
SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.email_logs WHERE id = 181800005),
  'L-018 RLS: admin cannot see row whose related_id is a SA user ID'
);

-- Does NOT see r6 (related_id = SA user ID via user template)
SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.email_logs WHERE id = 181800006),
  'L-018 RLS: admin cannot see welcome row for a SA user'
);

SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.email_logs WHERE id = 181800007),
  'L-018 RLS: admin cannot see owner_digest row'
);

SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.email_logs WHERE id = 181800008),
  'L-018 RLS: admin cannot see a SA order row sent to an old SA address'
);

SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.email_logs WHERE id = 181800009),
  'L-018 RLS: admin cannot see a SA bank slip row sent to an old SA address'
);

SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.email_logs WHERE id = 181800010),
  'L-018 RLS: admin cannot see a SA download request row sent to an old SA address'
);

SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.email_logs WHERE id = 181800014),
  'L-018 RLS: admin cannot see a SA bank slip row whose id is in capitals'
);

-- The rule must not over-hide: the same kinds of row about a customer stay visible.
SELECT is(
  (SELECT COUNT(*) FROM public.email_logs WHERE id BETWEEN 181800011 AND 181800013),
  3::bigint,
  'L-018 RLS: admin sees customer order, bank slip and download request rows'
);

RESET ROLE;

-- ─────────────────────────────────────────────────────────────────────────────
-- admin: cannot INSERT, UPDATE, or DELETE rows
-- ─────────────────────────────────────────────────────────────────────────────

SET ROLE authenticated;
SET LOCAL request.jwt.claims TO '{"sub":"b1800001-0000-0000-0000-000000000002","role":"authenticated"}';

-- INSERT blocked by RLS (no INSERT policy); throws 42501
SELECT throws_ok(
  $$INSERT INTO public.email_logs (to_email, template, status) VALUES ('x@example.com', 'welcome', 'sent')$$,
  '42501', null,
  'L-018 RLS: admin cannot INSERT into email_logs'
);

-- No UPDATE policy → RLS silently blocks UPDATE (0 rows affected, no error).
-- The statement runs; the assertion checks that the row is unchanged.
-- (Proof of failure: adding a permissive FOR ALL policy causes the status to
-- become 'failed', which makes the is() assertion go red.)
UPDATE public.email_logs SET status = 'failed' WHERE id = 181800001;

RESET ROLE;

SELECT is(
  (SELECT status FROM public.email_logs WHERE id = 181800001),
  'sent'::text,
  'L-018 RLS: admin UPDATE silently blocked — row still has status sent'
);

SET ROLE authenticated;
SET LOCAL request.jwt.claims TO '{"sub":"b1800001-0000-0000-0000-000000000002","role":"authenticated"}';

-- No DELETE policy → RLS silently blocks DELETE (0 rows affected, no error).
DELETE FROM public.email_logs WHERE id = 181800001;

RESET ROLE;

SELECT ok(
  EXISTS (SELECT 1 FROM public.email_logs WHERE id = 181800001),
  'L-018 RLS: admin DELETE silently blocked — row still exists'
);

-- ─────────────────────────────────────────────────────────────────────────────
-- admin: calling private.super_admin_refs() directly is refused
-- (no USAGE on private schema even though EXECUTE is granted)
-- ─────────────────────────────────────────────────────────────────────────────

SET ROLE authenticated;
SET LOCAL request.jwt.claims TO '{"sub":"b1800001-0000-0000-0000-000000000002","role":"authenticated"}';

-- Direct call by name is blocked (42501: permission denied for schema private);
-- the GRANT EXECUTE is consumed only when the RLS policy invokes the function by OID.
SELECT throws_ok(
  $$SELECT private.super_admin_refs()$$,
  '42501', null,
  'L-018 RLS: admin cannot call private.super_admin_refs() directly (no schema USAGE)'
);

RESET ROLE;

-- ─────────────────────────────────────────────────────────────────────────────
-- anon: also cannot call private.super_admin_refs() directly
-- ─────────────────────────────────────────────────────────────────────────────

SET ROLE anon;

SELECT throws_ok(
  $$SELECT private.super_admin_refs()$$,
  '42501', null,
  'L-018 RLS: anon cannot call private.super_admin_refs() directly'
);

RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
