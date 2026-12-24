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
    assert.match(migration, new RegExp(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`));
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

test("database migration does not grant public access or define public-facing evidence storage", () => {
  assert.match(migration, /REVOKE ALL ON FUNCTION casefile_has_workspace_access/);
  assert.doesNotMatch(migration, /CREATE POLICY[\s\S]*?TO PUBLIC/);
  assert.doesNotMatch(migration, /public_url|public_bucket|anonymous/i);
});
