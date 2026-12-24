-- CASEFILE private persistence foundation (PostgreSQL 15+).
-- Apply only to a dedicated private application database. Never expose these
-- tables through a public API or the static Astro archive.
BEGIN;

CREATE TABLE casefile_workspaces (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  kind text NOT NULL CHECK (kind IN ('individual', 'team')),
  owner_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE casefile_workspace_memberships (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES casefile_workspaces(id),
  user_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('owner', 'administrator', 'investigator', 'editor', 'reviewer', 'reader')),
  status text NOT NULL CHECK (status IN ('invited', 'active', 'suspended', 'revoked')),
  invited_by uuid,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, user_id),
  UNIQUE (workspace_id, id)
);

CREATE INDEX casefile_memberships_user_status
  ON casefile_workspace_memberships (user_id, status, workspace_id);

-- The API sets these transaction-local values only after cryptographically
-- verifying the session and loading the active membership. Database access
-- must remain server-only; clients must never receive database credentials.
CREATE FUNCTION casefile_has_workspace_access(target_workspace uuid, allowed_roles text[] DEFAULT NULL)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.casefile_workspace_memberships AS membership
    WHERE membership.workspace_id = target_workspace
      AND membership.user_id = NULLIF(current_setting('casefile.actor_id', true), '')::uuid
      AND membership.status = 'active'
      AND (allowed_roles IS NULL OR membership.role = ANY (allowed_roles))
  );
$$;

REVOKE ALL ON FUNCTION casefile_has_workspace_access(uuid, text[]) FROM PUBLIC;
-- RLS policies execute this function as part of row evaluation. Granting
-- EXECUTE to the runtime role is a deployment step documented separately.

CREATE TABLE casefile_research_records (
  workspace_id uuid NOT NULL REFERENCES casefile_workspaces(id),
  investigation_id text NOT NULL CHECK (length(btrim(investigation_id)) > 0),
  record_id text NOT NULL CHECK (length(btrim(record_id)) > 0),
  record_type text NOT NULL CHECK (record_type IN (
    'investigation', 'source', 'claim', 'evidence',
    'chronology_event', 'entity', 'task'
  )),
  revision integer NOT NULL CHECK (revision > 0),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, investigation_id, record_id, record_type),
  CHECK (updated_at >= created_at),
  CHECK (payload->>'workspaceId' = workspace_id::text),
  CHECK (payload->>'investigationId' = investigation_id),
  CHECK (payload->>'id' = record_id),
  CHECK (payload->>'type' = record_type),
  CHECK ((payload->>'revision')::integer = revision)
);

CREATE INDEX casefile_research_records_listing
  ON casefile_research_records (workspace_id, investigation_id, record_type, updated_at DESC, record_id);

CREATE TABLE casefile_evidence_vault_records (
  workspace_id uuid NOT NULL REFERENCES casefile_workspaces(id),
  investigation_id text NOT NULL CHECK (length(btrim(investigation_id)) > 0),
  evidence_id text NOT NULL CHECK (length(btrim(evidence_id)) > 0),
  record_id uuid NOT NULL UNIQUE,
  record_version integer NOT NULL CHECK (record_version > 0),
  artifact_storage_key text NOT NULL UNIQUE,
  artifact_sha256 char(64) NOT NULL CHECK (artifact_sha256 ~ '^[a-f0-9]{64}$'),
  artifact_byte_length bigint NOT NULL CHECK (artifact_byte_length > 0),
  classification text NOT NULL CHECK (classification IN ('public', 'internal', 'restricted', 'confidential', 'highly-restricted')),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  created_at timestamptz NOT NULL,
  created_by uuid NOT NULL,
  PRIMARY KEY (workspace_id, investigation_id, evidence_id),
  CHECK (payload->>'workspaceId' = workspace_id::text),
  CHECK (payload->>'investigationId' = investigation_id),
  CHECK (payload->>'id' = record_id::text),
  CHECK (payload->'artifact'->>'storageKey' = artifact_storage_key),
  CHECK (payload->'artifact'->'digest'->>'value' = artifact_sha256),
  CHECK ((payload->'artifact'->>'byteLength')::bigint = artifact_byte_length)
);

CREATE TABLE casefile_audit_events (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES casefile_workspaces(id),
  actor_id uuid,
  action text NOT NULL CHECK (length(btrim(action)) > 0),
  resource_type text NOT NULL CHECK (length(btrim(resource_type)) > 0),
  resource_id text NOT NULL CHECK (length(btrim(resource_id)) BETWEEN 1 AND 160),
  occurred_at timestamptz NOT NULL,
  request_id text NOT NULL CHECK (length(btrim(request_id)) BETWEEN 1 AND 160),
  summary text CHECK (summary IS NULL OR length(summary) <= 500),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object' AND jsonb_object_length(metadata) <= 30)
);

CREATE INDEX casefile_audit_workspace_time
  ON casefile_audit_events (workspace_id, occurred_at DESC, id);

-- Audit events are append-only even for otherwise privileged application roles.
CREATE FUNCTION casefile_reject_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'CASEFILE audit events are append-only'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER casefile_audit_no_update
  BEFORE UPDATE OR DELETE ON casefile_audit_events
  FOR EACH ROW EXECUTE FUNCTION casefile_reject_audit_mutation();

CREATE TRIGGER casefile_audit_no_truncate
  BEFORE TRUNCATE ON casefile_audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION casefile_reject_audit_mutation();

ALTER TABLE casefile_workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE casefile_workspace_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE casefile_research_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE casefile_evidence_vault_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE casefile_audit_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY casefile_workspace_select
  ON casefile_workspaces FOR SELECT
  USING (casefile_has_workspace_access(id, NULL));

CREATE POLICY casefile_workspace_update
  ON casefile_workspaces FOR UPDATE
  USING (casefile_has_workspace_access(id, ARRAY['owner', 'administrator']))
  WITH CHECK (casefile_has_workspace_access(id, ARRAY['owner', 'administrator']));

CREATE POLICY casefile_membership_select
  ON casefile_workspace_memberships FOR SELECT
  USING (casefile_has_workspace_access(workspace_id, NULL));

CREATE POLICY casefile_membership_insert
  ON casefile_workspace_memberships FOR INSERT
  WITH CHECK (casefile_has_workspace_access(workspace_id, ARRAY['owner', 'administrator']));

CREATE POLICY casefile_membership_update
  ON casefile_workspace_memberships FOR UPDATE
  USING (casefile_has_workspace_access(workspace_id, ARRAY['owner', 'administrator']))
  WITH CHECK (casefile_has_workspace_access(workspace_id, ARRAY['owner', 'administrator']));

CREATE POLICY casefile_research_select
  ON casefile_research_records FOR SELECT
  USING (casefile_has_workspace_access(workspace_id, NULL));

CREATE POLICY casefile_research_insert
  ON casefile_research_records FOR INSERT
  WITH CHECK (casefile_has_workspace_access(workspace_id, ARRAY['owner', 'administrator', 'investigator', 'editor']));

CREATE POLICY casefile_research_update
  ON casefile_research_records FOR UPDATE
  USING (casefile_has_workspace_access(workspace_id, ARRAY['owner', 'administrator', 'investigator', 'editor']))
  WITH CHECK (casefile_has_workspace_access(workspace_id, ARRAY['owner', 'administrator', 'investigator', 'editor']));

CREATE POLICY casefile_evidence_select
  ON casefile_evidence_vault_records FOR SELECT
  USING (casefile_has_workspace_access(workspace_id, NULL));

CREATE POLICY casefile_evidence_insert
  ON casefile_evidence_vault_records FOR INSERT
  WITH CHECK (casefile_has_workspace_access(workspace_id, ARRAY['owner', 'administrator', 'investigator', 'editor']));

CREATE POLICY casefile_evidence_update
  ON casefile_evidence_vault_records FOR UPDATE
  USING (casefile_has_workspace_access(workspace_id, ARRAY['owner', 'administrator', 'investigator', 'editor']))
  WITH CHECK (casefile_has_workspace_access(workspace_id, ARRAY['owner', 'administrator', 'investigator', 'editor']));

CREATE POLICY casefile_audit_select
  ON casefile_audit_events FOR SELECT
  USING (casefile_has_workspace_access(workspace_id, ARRAY['owner', 'administrator', 'reviewer']));

CREATE POLICY casefile_audit_insert
  ON casefile_audit_events FOR INSERT
  WITH CHECK (
    casefile_has_workspace_access(workspace_id, NULL)
    AND (actor_id IS NULL OR actor_id = NULLIF(current_setting('casefile.actor_id', true), '')::uuid)
  );

COMMIT;
