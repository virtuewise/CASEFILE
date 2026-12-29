-- AI findings and analyst-review RLS regression suite.
-- Run after migrations 001 through 008 and tenant-isolation.integration.sql.
GRANT SELECT, INSERT ON casefile_ai_investigation_findings TO casefile_runtime;
GRANT SELECT, INSERT ON casefile_ai_investigation_reviews TO casefile_runtime;

SET ROLE casefile_runtime;

-- Tenant A can create a finding and append an analyst review in its own scope.
BEGIN;
SELECT set_config('casefile.actor_id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
INSERT INTO casefile_ai_investigation_findings
  (id, workspace_id, investigation_id, actor_id, model_id, evidence_generated_at, evidence_count, findings, status, created_at)
VALUES
  ('aaaaaaaa-0001-4001-8001-aaaaaaaaaaaa',
   '11111111-1111-4111-8111-111111111111', 'case-a',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'test-model',
   now(), 0, '{"summary":"Test only","claims":[],"timeline":[],"entities":[],"contradictions":[],"informationGaps":[],"limitations":[]}'::jsonb,
   'human-review-required', now());
SELECT set_config('casefile.actor_id', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', true);
INSERT INTO casefile_ai_investigation_reviews
  (id, finding_id, workspace_id, investigation_id, actor_id, decision, rationale, amended_findings, created_at)
VALUES
  ('aaaaaaaa-0002-4002-8002-aaaaaaaaaaaa',
   'aaaaaaaa-0001-4001-8001-aaaaaaaaaaaa',
   '11111111-1111-4111-8111-111111111111', 'case-a',
   'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'accept',
   'Integration test review decision.', NULL, now());
DO $$
BEGIN
  IF (SELECT count(*) FROM casefile_ai_investigation_findings) <> 1 THEN
    RAISE EXCEPTION 'Tenant A cannot read its own AI finding';
  END IF;
  IF (SELECT count(*) FROM casefile_ai_investigation_reviews) <> 1 THEN
    RAISE EXCEPTION 'Tenant A cannot read its own analyst review';
  END IF;
END
$$;
COMMIT;

-- Tenant B cannot see Tenant A findings or review decisions.
BEGIN;
SELECT set_config('casefile.actor_id', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);
DO $$
DECLARE
  tenant_a_workspace constant uuid := '11111111-1111-4111-8111-111111111111';
  runtime_bypasses_rls boolean;
  table_owner_is_runtime boolean;
  rls_enabled boolean;
  rls_forced boolean;
BEGIN
  SELECT rolbypassrls INTO runtime_bypasses_rls
    FROM pg_roles WHERE rolname = current_user;
  SELECT (relation.relowner = current_user::regrole::oid),
         relation.relrowsecurity,
         relation.relforcerowsecurity
    INTO table_owner_is_runtime, rls_enabled, rls_forced
    FROM pg_class AS relation
    WHERE relation.oid = 'public.casefile_ai_investigation_findings'::regclass;
  IF current_user <> 'casefile_runtime'
    OR COALESCE(runtime_bypasses_rls, true)
    OR COALESCE(table_owner_is_runtime, true)
    OR NOT COALESCE(rls_enabled, false)
    OR NOT COALESCE(rls_forced, false) THEN
    RAISE EXCEPTION 'AI findings isolation test is not running under enforced runtime RLS';
  END IF;
  IF casefile_has_workspace_access(tenant_a_workspace, NULL) THEN
    RAISE EXCEPTION 'Tenant B unexpectedly has helper-level access to Tenant A';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'casefile_ai_investigation_findings'
      AND policyname = 'casefile_ai_findings_select'
      AND cmd = 'SELECT'
  ) THEN
    RAISE EXCEPTION 'AI findings SELECT policy is missing';
  END IF;
END
$$;
DO $$
BEGIN
  IF (SELECT count(*) FROM casefile_ai_investigation_findings) <> 0 THEN
    RAISE EXCEPTION 'Tenant B can read Tenant A AI findings';
  END IF;
  IF (SELECT count(*) FROM casefile_ai_investigation_reviews) <> 0 THEN
    RAISE EXCEPTION 'Tenant B can read Tenant A analyst decisions';
  END IF;
END
$$;
COMMIT;

-- A cross-tenant review cannot be attached to a finding from another workspace.
BEGIN;
SELECT set_config('casefile.actor_id', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);
DO $$
BEGIN
  BEGIN
    INSERT INTO casefile_ai_investigation_reviews
      (id, finding_id, workspace_id, investigation_id, actor_id, decision, rationale, amended_findings, created_at)
    VALUES
      ('bbbbbbbb-0002-4002-8002-bbbbbbbbbbbb',
       'aaaaaaaa-0001-4001-8001-aaaaaaaaaaaa',
       '22222222-2222-4222-8222-222222222222', 'case-b',
       'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'dismiss',
       'Cross-tenant reference must fail.', NULL, now());
    RAISE EXCEPTION 'Cross-tenant AI review unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege OR foreign_key_violation THEN
    NULL;
  END;
END
$$;
ROLLBACK;

-- The model finding itself remains immutable after an analyst decision.
BEGIN;
SELECT set_config('casefile.actor_id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
DO $$
BEGIN
  BEGIN
    UPDATE casefile_ai_investigation_findings
       SET findings = '{"summary":"tampered"}'::jsonb
     WHERE id = 'aaaaaaaa-0001-4001-8001-aaaaaaaaaaaa';
    RAISE EXCEPTION 'AI finding mutation unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege OR SQLSTATE '55000' THEN
    NULL;
  END;
END
$$;
ROLLBACK;
