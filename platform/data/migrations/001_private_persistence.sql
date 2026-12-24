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

-- Prevent ownership transfer and owner-membership tampering through broad
-- workspace/member UPDATE grants. Ownership transfer needs a dedicated,
-- audited workflow and is intentionally outside this migration.
CREATE FUNCTION casefile_guard_workspace_owner()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $workspace_owner_guard$
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'CASEFILE workspace ownership changes require a dedicated transfer workflow'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$workspace_owner_guard$;

CREATE TRIGGER casefile_workspace_owner_immutable
  BEFORE UPDATE ON casefile_workspaces
  FOR EACH ROW EXECUTE FUNCTION casefile_guard_workspace_owner();

CREATE FUNCTION casefile_guard_membership_privileges()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $membership_guard$
DECLARE
  workspace_owner uuid;
BEGIN
  SELECT owner_id INTO workspace_owner
  FROM public.casefile_workspaces
  WHERE id = NEW.workspace_id;

  IF workspace_owner IS NULL THEN
    RAISE EXCEPTION 'CASEFILE membership workspace does not exist'
      USING ERRCODE = '23503';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
      OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'CASEFILE membership identity is immutable'
        USING ERRCODE = '55000';
    END IF;

    IF OLD.user_id = workspace_owner
      AND (NEW.role IS DISTINCT FROM 'owner'
        OR NEW.status IS DISTINCT FROM 'active') THEN
      RAISE EXCEPTION 'CASEFILE workspace owner membership must remain active and owner'
        USING ERRCODE = '55000';
    END IF;
  END IF;

  IF NEW.role = 'owner' AND NEW.user_id IS DISTINCT FROM workspace_owner THEN
    RAISE EXCEPTION 'CASEFILE only the workspace owner may hold the owner role'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$membership_guard$;

CREATE TRIGGER casefile_membership_privilege_guard
  BEFORE INSERT OR UPDATE ON casefile_workspace_memberships
  FOR EACH ROW EXECUTE FUNCTION casefile_guard_membership_privileges();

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

CREATE FUNCTION casefile_is_workspace_owner(target_workspace uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $owner_check$
  SELECT EXISTS (
    SELECT 1
    FROM public.casefile_workspaces AS workspace
    WHERE workspace.id = target_workspace
      AND workspace.owner_id = NULLIF(current_setting('casefile.actor_id', true), '')::uuid
  );
$owner_check$;

REVOKE ALL ON FUNCTION casefile_is_workspace_owner(uuid) FROM PUBLIC;
-- Grant EXECUTE on both helper functions to the dedicated runtime role after
-- that role is created. Never grant table ownership or BYPASSRLS to the app.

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
  CHECK ((payload->>'recordVersion')::integer = record_version),
  CHECK (jsonb_typeof(payload->'custodyEvents') = 'array'),
  CHECK (payload->'artifact'->>'storageKey' = artifact_storage_key),
  CHECK (payload->'artifact'->'digest'->>'value' = artifact_sha256),
  CHECK ((payload->'artifact'->>'byteLength')::bigint = artifact_byte_length)
);

-- Evidence identity, artifact digest and acquisition metadata are immutable.
-- A custody append must add exactly one event and increment the version once.
CREATE FUNCTION casefile_guard_evidence_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $evidence_guard$
DECLARE
  old_events jsonb;
  new_events jsonb;
  old_event_count integer;
BEGIN
  old_events := OLD.payload->'custodyEvents';
  new_events := NEW.payload->'custodyEvents';
  old_event_count := jsonb_array_length(old_events);

  IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
    OR NEW.investigation_id IS DISTINCT FROM OLD.investigation_id
    OR NEW.evidence_id IS DISTINCT FROM OLD.evidence_id
    OR NEW.record_id IS DISTINCT FROM OLD.record_id
    OR NEW.artifact_storage_key IS DISTINCT FROM OLD.artifact_storage_key
    OR NEW.artifact_sha256 IS DISTINCT FROM OLD.artifact_sha256
    OR NEW.artifact_byte_length IS DISTINCT FROM OLD.artifact_byte_length
    OR NEW.classification IS DISTINCT FROM OLD.classification
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.created_by IS DISTINCT FROM OLD.created_by
    OR (NEW.payload - 'custodyEvents' - 'recordVersion')
       IS DISTINCT FROM (OLD.payload - 'custodyEvents' - 'recordVersion')
    OR NEW.record_version <> OLD.record_version + 1
    OR (NEW.payload->>'recordVersion')::integer <> NEW.record_version
    OR jsonb_typeof(new_events) <> 'array'
    OR jsonb_array_length(new_events) <> old_event_count + 1
    OR (
      SELECT jsonb_agg(event_value ORDER BY ordinal)
      FROM jsonb_array_elements(new_events) WITH ORDINALITY AS events(event_value, ordinal)
      WHERE ordinal <= old_event_count
    ) IS DISTINCT FROM old_events
  THEN
    RAISE EXCEPTION 'CASEFILE evidence manifest is immutable; append exactly one custody event'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$evidence_guard$;

CREATE TRIGGER casefile_evidence_manifest_guard
  BEFORE UPDATE ON casefile_evidence_vault_records
  FOR EACH ROW EXECUTE FUNCTION casefile_guard_evidence_update();

CREATE FUNCTION casefile_jsonb_object_size(value jsonb)
RETURNS integer
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $object_size$
  SELECT CASE
    WHEN jsonb_typeof(value) = 'object' THEN
      (SELECT count(*)::integer FROM jsonb_object_keys(value))
    ELSE 0
  END;
$object_size$;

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
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object' AND casefile_jsonb_object_size(metadata) <= 30)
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

CREATE POLICY casefile_workspace_insert
  ON casefile_workspaces FOR INSERT
  WITH CHECK (owner_id = NULLIF(current_setting('casefile.actor_id', true), '')::uuid);

CREATE POLICY casefile_workspace_update
  ON casefile_workspaces FOR UPDATE
  USING (casefile_has_workspace_access(id, ARRAY['owner', 'administrator']))
  WITH CHECK (casefile_has_workspace_access(id, ARRAY['owner', 'administrator']));

CREATE POLICY casefile_membership_select
  ON casefile_workspace_memberships FOR SELECT
  USING (casefile_has_workspace_access(workspace_id, NULL));

CREATE POLICY casefile_membership_insert
  ON casefile_workspace_memberships FOR INSERT
  WITH CHECK (
    casefile_has_workspace_access(workspace_id, ARRAY['owner', 'administrator'])
    OR (
      user_id = NULLIF(current_setting('casefile.actor_id', true), '')::uuid
      AND role = 'owner'
      AND status = 'active'
      AND casefile_is_workspace_owner(workspace_id)
    )
  );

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
