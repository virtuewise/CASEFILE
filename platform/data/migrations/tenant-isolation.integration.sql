-- Live RLS regression suite. Run after 001_private_persistence.sql as a
-- database administrator. The application role is deliberately not an owner.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'casefile_runtime') THEN
    CREATE ROLE casefile_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO casefile_runtime;
GRANT EXECUTE ON FUNCTION casefile_has_workspace_access(uuid, text[]) TO casefile_runtime;
GRANT EXECUTE ON FUNCTION casefile_is_workspace_owner(uuid) TO casefile_runtime;
GRANT SELECT, INSERT, UPDATE ON casefile_workspaces TO casefile_runtime;
GRANT SELECT, INSERT, UPDATE ON casefile_workspace_memberships TO casefile_runtime;
GRANT SELECT, INSERT, UPDATE ON casefile_research_records TO casefile_runtime;
GRANT SELECT, INSERT, UPDATE ON casefile_evidence_vault_records TO casefile_runtime;
GRANT SELECT, INSERT ON casefile_audit_events TO casefile_runtime;

INSERT INTO casefile_workspaces (id, name, kind, owner_id) VALUES
  ('11111111-1111-4111-8111-111111111111', 'Tenant A', 'team', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('22222222-2222-4222-8222-222222222222', 'Tenant B', 'team', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

INSERT INTO casefile_workspace_memberships
  (id, workspace_id, user_id, role, status, accepted_at) VALUES
  ('11111111-aaaa-4aaa-8aaa-111111111111', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'owner', 'active', now()),
  ('22222222-aaaa-4aaa-8aaa-222222222222', '22222222-2222-4222-8222-222222222222', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'owner', 'active', now());

INSERT INTO casefile_research_records
  (workspace_id, investigation_id, record_id, record_type, revision, payload, created_at, updated_at)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'case-a', 'case-a', 'investigation', 1,
   '{"type":"investigation","id":"case-a","workspaceId":"11111111-1111-4111-8111-111111111111","investigationId":"case-a","revision":1}'::jsonb, now(), now()),
  ('22222222-2222-4222-8222-222222222222', 'case-b', 'case-b', 'investigation', 1,
   '{"type":"investigation","id":"case-b","workspaceId":"22222222-2222-4222-8222-222222222222","investigationId":"case-b","revision":1}'::jsonb, now(), now());

SET ROLE casefile_runtime;

-- An active Tenant A owner sees exactly Tenant A, not Tenant B.
BEGIN;
SELECT set_config('casefile.actor_id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
DO $$
BEGIN
  IF (SELECT count(*) FROM casefile_research_records) <> 1 THEN
    RAISE EXCEPTION 'Tenant A can see records outside its workspace';
  END IF;
  IF (SELECT count(*) FROM casefile_workspace_memberships) <> 1 THEN
    RAISE EXCEPTION 'Tenant A can see memberships outside its workspace';
  END IF;
END
$$;
COMMIT;

-- Actor context must not survive transaction completion on a reused session.
DO $$
BEGIN
  IF COALESCE(current_setting('casefile.actor_id', true), '') <> '' THEN
    RAISE EXCEPTION 'Transaction-local actor context leaked after COMMIT';
  END IF;
END
$$;

-- A valid but unrelated actor sees no tenant rows.
BEGIN;
SELECT set_config('casefile.actor_id', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', true);
DO $$
BEGIN
  IF (SELECT count(*) FROM casefile_research_records) <> 0 THEN
    RAISE EXCEPTION 'Unmatched actor can read tenant records';
  END IF;
END
$$;
COMMIT;

-- Tenant A cannot insert a record into Tenant B, even with a valid payload.
BEGIN;
SELECT set_config('casefile.actor_id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
DO $$
BEGIN
  BEGIN
    INSERT INTO casefile_research_records
      (workspace_id, investigation_id, record_id, record_type, revision, payload, created_at, updated_at)
    VALUES
      ('22222222-2222-4222-8222-222222222222', 'case-b', 'forged', 'investigation', 1,
       '{"type":"investigation","id":"forged","workspaceId":"22222222-2222-4222-8222-222222222222","investigationId":"case-b","revision":1}'::jsonb,
       now(), now());
    RAISE EXCEPTION 'Cross-tenant insert unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$$;
ROLLBACK;

-- The owner cannot demote or suspend their own protected owner membership.
BEGIN;
SELECT set_config('casefile.actor_id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
DO $$
BEGIN
  BEGIN
    UPDATE casefile_workspace_memberships
       SET status = 'suspended'
     WHERE workspace_id = '11111111-1111-4111-8111-111111111111'
       AND user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    RAISE EXCEPTION 'Owner membership demotion unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;
END
$$;
ROLLBACK;

RESET ROLE;
