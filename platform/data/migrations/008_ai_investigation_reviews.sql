-- Append-only analyst decisions for immutable AI finding records.
BEGIN;
CREATE TABLE casefile_ai_investigation_reviews (
  id uuid PRIMARY KEY,
  finding_id uuid NOT NULL,
  workspace_id uuid NOT NULL REFERENCES casefile_workspaces(id),
  investigation_id text NOT NULL CHECK (length(btrim(investigation_id)) BETWEEN 1 AND 160),
  actor_id uuid NOT NULL,
  decision text NOT NULL CHECK (decision IN ('accept', 'amend', 'dismiss')),
  rationale text NOT NULL CHECK (length(btrim(rationale)) BETWEEN 1 AND 4000),
  amended_findings jsonb CHECK (amended_findings IS NULL OR jsonb_typeof(amended_findings) = 'object'),
  created_at timestamptz NOT NULL,
  CHECK ((decision = 'amend') = (amended_findings IS NOT NULL)),
  FOREIGN KEY (workspace_id, investigation_id, finding_id)
    REFERENCES casefile_ai_investigation_findings(workspace_id, investigation_id, id)
);
CREATE INDEX casefile_ai_reviews_finding_recent ON casefile_ai_investigation_reviews (workspace_id, finding_id, created_at DESC, id);
ALTER TABLE casefile_ai_investigation_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE casefile_ai_investigation_reviews FORCE ROW LEVEL SECURITY;
CREATE POLICY casefile_ai_reviews_select ON casefile_ai_investigation_reviews FOR SELECT USING (
    EXISTS (
      SELECT 1
      FROM public.casefile_workspace_memberships AS membership
      WHERE membership.workspace_id = casefile_ai_investigation_reviews.workspace_id
        AND membership.user_id = NULLIF(current_setting('casefile.actor_id', true), '')::uuid
        AND membership.status = 'active'
    )
  );
CREATE POLICY casefile_ai_reviews_insert ON casefile_ai_investigation_reviews FOR INSERT WITH CHECK (
 actor_id = NULLIF(current_setting('casefile.actor_id', true), '')::uuid
 AND casefile_has_workspace_access(workspace_id, ARRAY['owner', 'administrator', 'reviewer'])
);
CREATE FUNCTION casefile_reject_ai_review_mutation() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $review_guard$
BEGIN RAISE EXCEPTION 'CASEFILE analyst review decisions are append-only' USING ERRCODE = '55000'; END;
$review_guard$;
CREATE TRIGGER casefile_ai_reviews_immutable BEFORE UPDATE OR DELETE ON casefile_ai_investigation_reviews FOR EACH ROW EXECUTE FUNCTION casefile_reject_ai_review_mutation();
CREATE TRIGGER casefile_ai_reviews_no_truncate BEFORE TRUNCATE ON casefile_ai_investigation_reviews FOR EACH STATEMENT EXECUTE FUNCTION casefile_reject_ai_review_mutation();
REVOKE ALL ON FUNCTION casefile_reject_ai_review_mutation() FROM PUBLIC;
COMMIT;
