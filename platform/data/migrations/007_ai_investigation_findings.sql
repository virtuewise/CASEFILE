-- Durable, tenant-isolated AI investigation findings.
-- Findings and their audit event are inserted in one server transaction.
BEGIN;

CREATE TABLE casefile_ai_investigation_findings (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES casefile_workspaces(id),
  investigation_id text NOT NULL
    CHECK (length(btrim(investigation_id)) BETWEEN 1 AND 160),
  actor_id uuid NOT NULL,
  model_id text NOT NULL CHECK (length(btrim(model_id)) BETWEEN 1 AND 200),
  evidence_generated_at timestamptz NOT NULL,
  evidence_count integer NOT NULL CHECK (evidence_count BETWEEN 0 AND 500),
  findings jsonb NOT NULL CHECK (jsonb_typeof(findings) = 'object'),
  status text NOT NULL CHECK (status = 'human-review-required'),
  created_at timestamptz NOT NULL,
  UNIQUE (workspace_id, investigation_id, id)
);

CREATE INDEX casefile_ai_findings_investigation_recent
  ON casefile_ai_investigation_findings
    (workspace_id, investigation_id, created_at DESC, id);

ALTER TABLE casefile_ai_investigation_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE casefile_ai_investigation_findings FORCE ROW LEVEL SECURITY;

CREATE POLICY casefile_ai_findings_select
  ON casefile_ai_investigation_findings FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.casefile_workspace_memberships AS membership
      WHERE membership.workspace_id = casefile_ai_investigation_findings.workspace_id
        AND membership.user_id = NULLIF(current_setting('casefile.actor_id', true), '')::uuid
        AND membership.status = 'active'
    )
  );

CREATE POLICY casefile_ai_findings_insert
  ON casefile_ai_investigation_findings FOR INSERT
  WITH CHECK (
    actor_id = NULLIF(current_setting('casefile.actor_id', true), '')::uuid
    AND casefile_has_workspace_access(
      workspace_id, ARRAY['owner', 'administrator', 'investigator', 'editor']
    )
  );

CREATE FUNCTION casefile_reject_ai_finding_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $ai_finding_guard$
BEGIN
  RAISE EXCEPTION 'CASEFILE AI findings are immutable; analyst decisions use the review ledger'
    USING ERRCODE = '55000';
END;
$ai_finding_guard$;

CREATE TRIGGER casefile_ai_findings_immutable
  BEFORE UPDATE OR DELETE ON casefile_ai_investigation_findings
  FOR EACH ROW EXECUTE FUNCTION casefile_reject_ai_finding_mutation();

CREATE TRIGGER casefile_ai_findings_no_truncate
  BEFORE TRUNCATE ON casefile_ai_investigation_findings
  FOR EACH STATEMENT EXECUTE FUNCTION casefile_reject_ai_finding_mutation();

REVOKE ALL ON FUNCTION casefile_reject_ai_finding_mutation() FROM PUBLIC;

COMMIT;
