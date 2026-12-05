-- S-110: Seed legal pages (terms, privacy, refund-policy, disclaimer)
-- Safe to re-run: ON CONFLICT DO NOTHING

INSERT INTO pages (slug, locale, title)
VALUES
  ('terms',         'en', 'Terms of Use'),
  ('privacy',       'en', 'Privacy Policy'),
  ('refund-policy', 'en', 'Refund Policy'),
  ('disclaimer',    'en', 'Disclaimer')
ON CONFLICT (slug, locale) DO NOTHING;

-- ON CONFLICT (page_id, version): if a revision already exists for this page at
-- version 1 (e.g. a previous seed run), skip silently — do not overwrite content.
INSERT INTO page_revisions (page_id, title, body, published_at, version)
SELECT p.id,
       'Terms of Use',
       '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Placeholder text. This content will be replaced by the client."}]}]}'::jsonb,
       now(),
       1
FROM pages p WHERE p.slug = 'terms' AND p.locale = 'en'
ON CONFLICT (page_id, version) DO NOTHING;

INSERT INTO page_revisions (page_id, title, body, published_at, version)
SELECT p.id,
       'Privacy Policy',
       '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Placeholder text. This content will be replaced by the client."}]}]}'::jsonb,
       now(),
       1
FROM pages p WHERE p.slug = 'privacy' AND p.locale = 'en'
ON CONFLICT (page_id, version) DO NOTHING;

INSERT INTO page_revisions (page_id, title, body, published_at, version)
SELECT p.id,
       'Refund Policy',
       '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"All sales are final."}]}]}'::jsonb,
       now(),
       1
FROM pages p WHERE p.slug = 'refund-policy' AND p.locale = 'en'
ON CONFLICT (page_id, version) DO NOTHING;

INSERT INTO page_revisions (page_id, title, body, published_at, version)
SELECT p.id,
       'Disclaimer',
       '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Placeholder text. This content will be replaced by the client."}]}]}'::jsonb,
       now(),
       1
FROM pages p WHERE p.slug = 'disclaimer' AND p.locale = 'en'
ON CONFLICT (page_id, version) DO NOTHING;
