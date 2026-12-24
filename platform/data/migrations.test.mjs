import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(new URL("./migrations/001_private_persistence.sql", import.meta.url), "utf8");

test("private persistence migration enables row-level security on every tenant table", () => {
  for (const table of [
    "casefile_workspaces",
    "casefile_workspace_memberships",
    "casefile_research_records",
    "casefile_evidence_vault_records",
    "casefile_audit_events",
  ]) {
    assert.match(migration, new RegExp("ALTER TABLE " + table + " ENABLE ROW LEVEL SECURITY"));
  }
});

test("tenant policies require active membership and transaction-scoped trusted actor context", () => {
  assert.match(migration, /current_setting\('casefile\.actor_id', true\)/);
  assert.match(migration, /membership\.status = 'active'/);
  assert.match(migration, /membership\.workspace_id = target_workspace/);
  assert.match(migration, /membership\.user_id = NULLIF\(current_setting/);
  assert.match(migration, /CREATE POLICY casefile_research_select[\s\S]*?casefile_has_workspace_access\(workspace_id, NULL\)/);
  assert.match(migration, /CREATE POLICY casefile_evidence_select[\s\S]*?casefile_has_workspace_access\(workspace_id, NULL\)/);
});

test("workspace bootstrap is limited to the authenticated owner and an initial active owner membership", () => {
  assert.match(migration, /CREATE POLICY casefile_workspace_insert[\s\S]*?owner_id = NULLIF\(current_setting/);
  assert.match(migration, /CREATE FUNCTION casefile_is_workspace_owner/);
  assert.match(migration, /role = 'owner'[\s\S]*?status = 'active'[\s\S]*?casefile_is_workspace_owner/);
});

test("evidence manifest updates can only append one custody event without changing artifact identity", () => {
  assert.match(migration, /CREATE FUNCTION casefile_guard_evidence_update/);
  assert.match(migration, /NEW\.artifact_sha256 IS DISTINCT FROM OLD\.artifact_sha256/);
  assert.match(migration, /NEW\.artifact_storage_key IS DISTINCT FROM OLD\.artifact_storage_key/);
  assert.match(migration, /NEW\.record_version <> OLD\.record_version \+ 1/);
  assert.match(migration, /jsonb_array_length\(new_events\) <> old_event_count \+ 1/);
  assert.match(migration, /CREATE TRIGGER casefile_evidence_manifest_guard/);
  assert.match(migration, /jsonb_typeof\(payload->'custodyEvents'\) = 'array'/);
});

test("audit events reject update, delete and truncate mutations", () => {
  assert.match(migration, /CREATE TRIGGER casefile_audit_no_update[\s\S]*?BEFORE UPDATE OR DELETE/);
  assert.match(migration, /CREATE TRIGGER casefile_audit_no_truncate[\s\S]*?BEFORE TRUNCATE/);
  assert.match(migration, /CASEFILE audit events are append-only/);
});

test("research records are tenant scoped and use optimistic revision constraints", () => {
  assert.match(migration, /PRIMARY KEY \(workspace_id, investigation_id, record_id, record_type\)/);
  assert.match(migration, /revision integer NOT NULL CHECK \(revision > 0\)/);
  assert.match(migration, /payload->>'workspaceId' = workspace_id::text/);
  assert.match(migration, /payload->>'investigationId' = investigation_id/);
  assert.match(migration, /payload->>'revision'\)::integer = revision/);
});

test("evidence metadata pins immutable artifact identity and SHA-256 metadata", () => {
  assert.match(migration, /artifact_storage_key text NOT NULL UNIQUE/);
  assert.match(migration, /artifact_sha256 char\(64\) NOT NULL CHECK/);
  assert.match(migration, /payload->'artifact'->>'storageKey' = artifact_storage_key/);
  assert.match(migration, /payload->'artifact'->'digest'->>'value' = artifact_sha256/);
  assert.match(migration, /artifact_byte_length bigint NOT NULL CHECK/);
});

test("database migration keeps helper execution private and defines no public evidence surface", () => {
  assert.match(migration, /REVOKE ALL ON FUNCTION casefile_has_workspace_access/);
  assert.match(migration, /REVOKE ALL ON FUNCTION casefile_is_workspace_owner/);
  assert.doesNotMatch(migration, /CREATE POLICY[\s\S]*?TO PUBLIC/);
  assert.doesNotMatch(migration, /public_url|public_bucket|anonymous/i);
});

test("workspace ownership and owner membership cannot be escalated or silently transferred", () => {
  assert.match(migration, /CREATE FUNCTION casefile_guard_workspace_owner/);
  assert.match(migration, /NEW\.owner_id IS DISTINCT FROM OLD\.owner_id/);
  assert.match(migration, /CREATE TRIGGER casefile_workspace_owner_immutable/);
  assert.match(migration, /CREATE FUNCTION casefile_guard_membership_privileges/);
  assert.match(migration, /CREATE FUNCTION casefile_guard_membership_privileges\(\)[\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path = pg_catalog, public/);
  assert.match(migration, /NEW\.role = 'owner' AND NEW\.user_id IS DISTINCT FROM workspace_owner/);
  assert.match(migration, /OLD\.user_id = workspace_owner/);
  assert.match(migration, /NEW\.status IS DISTINCT FROM 'active'/);
  assert.match(migration, /NEW\.workspace_id IS DISTINCT FROM OLD\.workspace_id/);
  assert.match(migration, /NEW\.user_id IS DISTINCT FROM OLD\.user_id/);
  assert.match(migration, /CREATE TRIGGER casefile_membership_privilege_guard/);
});

test("audit metadata object limits use a PostgreSQL-supported immutable helper", () => {
  assert.match(migration, /CREATE FUNCTION casefile_jsonb_object_size\(value jsonb\)/);
  assert.match(migration, /jsonb_typeof\(value\) = 'object'/);
  assert.match(migration, /casefile_jsonb_object_size\(metadata\) <= 30/);
  assert.doesNotMatch(migration, /jsonb_object_length/);
});
