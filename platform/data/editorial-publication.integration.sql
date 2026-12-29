-- Editorial publication RLS and separation-of-duties regression suite.
-- Run after migrations 001-009 and tenant-isolation.integration.sql as a database administrator.
BEGIN;

GRANT SELECT, INSERT, UPDATE ON casefile_editorial_stories TO casefile_runtime;
GRANT SELECT, INSERT ON casefile_editorial_review_assignments TO casefile_runtime;
GRANT SELECT, INSERT ON casefile_editorial_reviews TO casefile_runtime;
GRANT SELECT, INSERT, UPDATE ON casefile_editorial_publication_outbox TO casefile_runtime;
GRANT SELECT, INSERT ON casefile_editorial_corrections TO casefile_runtime;

INSERT INTO casefile_users (id) VALUES
  ('77777777-7777-4777-8777-777777777777')
ON CONFLICT (id) DO NOTHING;

INSERT INTO casefile_workspace_memberships
  (id, workspace_id, user_id, role, status, accepted_at)
VALUES
  ('11111111-bbbb-4bbb-8bbb-111111111112', '11111111-1111-4111-8111-111111111111', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'editor', 'active', now()),
  ('11111111-ffff-4fff-8fff-111111111112', '11111111-1111-4111-8111-111111111111', 'ffffffff-ffff-4fff-8fff-ffffffffffff', 'editor', 'active', now()),
  ('22222222-7777-4777-8777-222222222222', '22222222-2222-4222-8222-222222222222', '77777777-7777-4777-8777-777777777777', 'reader', 'active', now());

SET ROLE casefile_runtime;

-- A journalist creates and submits a private draft. Private source notes stay in the private row.
BEGIN;
SELECT set_config('casefile.actor_id', '99999999-9999-4999-8999-999999999999', true);
SELECT set_config('casefile.request_id', 'editorial-draft-create', true);
INSERT INTO casefile_editorial_stories
  (id, workspace_id, slug, title, dek, section, format, body, private_notes, author_id)
VALUES
  ('aaaaaaaa-1111-4111-8111-111111111111',
   '11111111-1111-4111-8111-111111111111',
   'editorial-workflow-integration',
   'Editorial workflow integration test',
   'A test deck that is long enough to satisfy the editorial story contract.',
   'investigations', 'investigation',
   '[{"type":"paragraph","text":"Public draft body."}]'::jsonb,
   '{"sourceContact":"private-test-identity"}'::jsonb,
   '99999999-9999-4999-8999-999999999999');
UPDATE casefile_editorial_stories
   SET status = 'in_review', revision = revision + 1, updated_at = now()
 WHERE id = 'aaaaaaaa-1111-4111-8111-111111111111';
COMMIT;

-- An editor assigns each independent review category to an active reviewer.
BEGIN;
SELECT set_config('casefile.actor_id', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);
INSERT INTO casefile_editorial_review_assignments
  (id, workspace_id, story_id, reviewer_id, review_kind, assigned_by)
VALUES
  (gen_random_uuid(), '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-1111-4111-8111-111111111111', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'verification', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  (gen_random_uuid(), '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-1111-4111-8111-111111111111', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'legal', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  (gen_random_uuid(), '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-1111-4111-8111-111111111111', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'editorial', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
COMMIT;

-- The assigned reviewer records three independent decisions. These records are immutable and audited.
BEGIN;
SELECT set_config('casefile.actor_id', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', true);
INSERT INTO casefile_editorial_reviews
  (id, workspace_id, story_id, reviewer_id, review_kind, decision, rationale)
VALUES
  (gen_random_uuid(), '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-1111-4111-8111-111111111111', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'verification', 'approved', 'Primary records and independent corroboration were checked.'),
  (gen_random_uuid(), '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-1111-4111-8111-111111111111', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'legal', 'approved', 'Legal and right-of-reply review is complete.'),
  (gen_random_uuid(), '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-1111-4111-8111-111111111111', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'editorial', 'approved', 'Editorial standards and evidence attribution are satisfied.');
COMMIT;

-- A different editor approves; another authorised editor releases. Publication creates only the public projection.
BEGIN;
SELECT set_config('casefile.actor_id', 'ffffffff-ffff-4fff-8fff-ffffffffffff', true);
UPDATE casefile_editorial_stories
   SET status = 'approved', approved_by = 'ffffffff-ffff-4fff-8fff-ffffffffffff',
       approved_at = now(), updated_at = now(), revision = revision + 1
 WHERE id = 'aaaaaaaa-1111-4111-8111-111111111111';
COMMIT;

BEGIN;
SELECT set_config('casefile.actor_id', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);
UPDATE casefile_editorial_stories
   SET status = 'published',
       publication_payload = '{
         "id":"STORY-1001",
         "slug":"editorial-workflow-integration",
         "headline":"Editorial workflow integration test",
         "dek":"A test deck that is long enough to satisfy the editorial story contract.",
         "section":"investigations",
         "format":"investigation",
         "authors":["casefile-desk"],
         "body":[{"type":"paragraph","text":"Public draft body."}],
         "createdAt":"2026-12-29T00:00:00.000Z",
         "updatedAt":"2026-12-29T00:00:00.000Z"
       }'::jsonb,
       published_at = now(), updated_at = now(), revision = revision + 1
 WHERE id = 'aaaaaaaa-1111-4111-8111-111111111111';

DO $editorial_publication$
BEGIN
  IF (SELECT count(*) FROM casefile_editorial_publication_outbox
      WHERE story_id = 'aaaaaaaa-1111-4111-8111-111111111111' AND status = 'pending') <> 1 THEN
    RAISE EXCEPTION 'Published story did not enqueue exactly one public projection';
  END IF;
  IF EXISTS (
    SELECT 1 FROM casefile_editorial_publication_outbox
    WHERE story_id = 'aaaaaaaa-1111-4111-8111-111111111111'
      AND (public_payload ? 'privateNotes' OR public_payload ? 'private_notes' OR public_payload ? 'sourceContact')
  ) THEN
    RAISE EXCEPTION 'Private source material leaked into the publication outbox';
  END IF;
  IF (SELECT private_notes ->> 'sourceContact' FROM casefile_editorial_stories
      WHERE id = 'aaaaaaaa-1111-4111-8111-111111111111') <> 'private-test-identity' THEN
    RAISE EXCEPTION 'Private source notes were not retained in the private workspace record';
  END IF;
  IF (SELECT count(*) FROM casefile_audit_events
      WHERE resource_id = 'aaaaaaaa-1111-4111-8111-111111111111'
        AND action IN ('editorial.story.created','editorial.story.in_review','editorial.story.approved','editorial.story.published')) <> 4 THEN
    RAISE EXCEPTION 'Editorial state transitions were not fully audited';
  END IF;
  IF (SELECT count(*) FROM casefile_audit_events
      WHERE resource_id = 'aaaaaaaa-1111-4111-8111-111111111111'
        AND action = 'editorial.review.approved') <> 3 THEN
    RAISE EXCEPTION 'Editorial review decisions were not audited';
  END IF;
END
$editorial_publication$;
COMMIT;

-- An editor cannot approve their own story.
BEGIN;
SELECT set_config('casefile.actor_id', 'ffffffff-ffff-4fff-8fff-ffffffffffff', true);
INSERT INTO casefile_editorial_stories
  (id, workspace_id, slug, title, dek, section, format, body, author_id)
VALUES
  ('aaaaaaaa-2222-4222-8222-222222222222',
   '11111111-1111-4111-8111-111111111111',
   'self-approval-integration',
   'Self approval integration test',
   'A test deck that is long enough to satisfy the editorial story contract.',
   'investigations', 'investigation', '[]'::jsonb,
   'ffffffff-ffff-4fff-8fff-ffffffffffff');
DO $self_approval$
BEGIN
  BEGIN
    UPDATE casefile_editorial_stories
       SET status = 'approved', approved_by = 'ffffffff-ffff-4fff-8fff-ffffffffffff',
           approved_at = now()
     WHERE id = 'aaaaaaaa-2222-4222-8222-222222222222';
    RAISE EXCEPTION 'An editor unexpectedly approved their own story';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$self_approval$;
COMMIT;

-- A reader in Tenant B cannot read Tenant A's private editorial records.
BEGIN;
SELECT set_config('casefile.actor_id', '77777777-7777-4777-8777-777777777777', true);
DO $cross_tenant$
BEGIN
  IF (SELECT count(*) FROM casefile_editorial_stories) <> 0 THEN
    RAISE EXCEPTION 'A different workspace reader can see private editorial drafts';
  END IF;
  IF (SELECT count(*) FROM casefile_editorial_publication_outbox) <> 0 THEN
    RAISE EXCEPTION 'A different workspace reader can see publication outbox records';
  END IF;
END
$cross_tenant$;
COMMIT;

RESET ROLE;
ROLLBACK;
