import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(new URL("./migrations/001_private_persistence.sql", import.meta.url), "utf8");
const intelligenceMigration = await readFile(new URL("./migrations/002_intelligence_review.sql", import.meta.url), "utf8");
const aiFindingMigration = await readFile(new URL("./migrations/007_ai_investigation_findings.sql", import.meta.url), "utf8");
const aiReviewMigration = await readFile(new URL("./migrations/008_ai_investigation_reviews.sql", import.meta.url), "utf8");
const editorialMigration = await readFile(new URL("./migrations/009_editorial_publication.sql", import.meta.url), "utf8");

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

test("intelligence review persistence is tenant-scoped, forced through RLS, and reviewer-write gated", () => {
  assert.match(intelligenceMigration, /CREATE TABLE casefile_intelligence_reviews/);
  assert.match(intelligenceMigration, /PRIMARY KEY \(workspace_id, investigation_id\)/);
  assert.match(intelligenceMigration, /ALTER TABLE casefile_intelligence_reviews ENABLE ROW LEVEL SECURITY/);
  assert.match(intelligenceMigration, /ALTER TABLE casefile_intelligence_reviews FORCE ROW LEVEL SECURITY/);
  assert.match(intelligenceMigration, /casefile_has_workspace_access\(workspace_id, NULL\)/);
  assert.match(intelligenceMigration, /casefile_has_workspace_access\(workspace_id, ARRAY\['owner', 'administrator', 'reviewer'\]\)/);
  assert.match(intelligenceMigration, /NEW\.revision <> OLD\.revision \+ 1/);
  assert.match(intelligenceMigration, /CREATE TRIGGER casefile_intelligence_review_guard/);
  assert.doesNotMatch(intelligenceMigration, /TO PUBLIC|public_url|public_bucket|anonymous/i);
});

test("AI analyst review ledger is append-only and bound to the exact tenant finding", () => {
  assert.match(aiReviewMigration, /CREATE TABLE casefile_ai_investigation_reviews/);
  assert.match(aiReviewMigration, /FOREIGN KEY \(workspace_id, investigation_id, finding_id\)/);
  assert.match(aiReviewMigration, /REFERENCES casefile_ai_investigation_findings\(workspace_id, investigation_id, id\)/);
  assert.match(aiReviewMigration, /ALTER TABLE casefile_ai_investigation_reviews ENABLE ROW LEVEL SECURITY/);
  assert.match(aiReviewMigration, /ALTER TABLE casefile_ai_investigation_reviews FORCE ROW LEVEL SECURITY/);
  assert.match(aiReviewMigration, /casefile_has_workspace_access\(workspace_id, ARRAY\['owner', 'administrator', 'reviewer'\]\)/);
  assert.match(aiReviewMigration, /decision IN \('accept', 'amend', 'dismiss'\)/);
  assert.match(aiReviewMigration, /CREATE TRIGGER casefile_ai_reviews_immutable BEFORE UPDATE OR DELETE/);
  assert.match(aiReviewMigration, /CREATE TRIGGER casefile_ai_reviews_no_truncate/);
});

test("editorial stories, review assignments and review decisions are workspace isolated", () => {
  for (const table of ["casefile_editorial_stories","casefile_editorial_review_assignments","casefile_editorial_reviews","casefile_editorial_publication_outbox","casefile_editorial_corrections"]) {
    assert.match(editorialMigration, new RegExp("ALTER TABLE " + table + " ENABLE ROW LEVEL SECURITY"));
    assert.match(editorialMigration, new RegExp("ALTER TABLE " + table + " FORCE ROW LEVEL SECURITY"));
  }
  assert.match(editorialMigration, /reviewer_id\s*=\s*NULLIF\(current_setting\('casefile\.actor_id', true\), ''\)::uuid/);
  assert.match(editorialMigration, /casefile_editorial_review_assignments/);
  assert.match(editorialMigration, /review_kind IN \('verification','legal','editorial'\)/);
});

test("publication requires three latest approved reviews and an editor distinct from the author", () => {
  assert.match(editorialMigration, /SELECT DISTINCT ON \(review_kind\) review_kind, decision/);
  assert.match(editorialMigration, /review_count <> 3/);
  assert.match(editorialMigration, /NEW\.approved_by <> actor/);
  assert.match(editorialMigration, /NEW\.approved_by = NEW\.author_id/);
  assert.match(editorialMigration, /actor_role NOT IN \('owner','editor'\)/);
});

test("public publication outbox accepts only allowlisted projection fields and excludes private notes", () => {
  assert.match(editorialMigration, /publication_payload jsonb NOT NULL/);
  assert.match(editorialMigration, /CREATE FUNCTION casefile_enqueue_editorial_publication/);
  assert.match(editorialMigration, /NEW\.publication_payload/);
  assert.match(editorialMigration, /CREATE POLICY casefile_editorial_outbox_enqueue/);
  assert.match(editorialMigration, /publication_payload - ARRAY\['id','slug','headline','dek'/);
  assert.match(editorialMigration, /CREATE TABLE casefile_editorial_publication_outbox[\s\S]*?CHECK \(public_payload - ARRAY\['id','slug','headline','dek','section','format','authors','body'/);
  assert.doesNotMatch(editorialMigration, /INSERT INTO public\.casefile_editorial_publication_outbox[\s\S]*?NEW\.body/);
});

test("AI finding and review reads are bound to the active actor membership in the row workspace", () => {
  assert.match(aiFindingMigration, /membership\.workspace_id = casefile_ai_investigation_findings\.workspace_id/);
  assert.match(aiReviewMigration, /membership\.workspace_id = casefile_ai_investigation_reviews\.workspace_id/);
  for (const sql of [aiFindingMigration, aiReviewMigration]) {
    assert.match(sql, /membership\.user_id = NULLIF\(current_setting\('casefile\.actor_id', true\), ''\)::uuid/);
    assert.match(sql, /membership\.status = 'active'/);
  }
});

test("editors can read editorial audit history without exposing unrelated workspace audit events", () => {
  assert.match(editorialMigration, /CREATE POLICY casefile_editorial_audit_read ON casefile_audit_events FOR SELECT/);
  assert.match(editorialMigration, /resource_type = 'editorial_story'[\s\S]*?casefile_has_workspace_access\(workspace_id, ARRAY\['owner','administrator','editor','reviewer'\]\)/);
});

test("editorial transitions write append-only audit events and corrections remain immutable", () => {
  assert.match(editorialMigration, /CREATE FUNCTION casefile_audit_editorial_transition/);
  assert.match(editorialMigration, /CREATE FUNCTION casefile_audit_editorial_outbox/);
  assert.match(editorialMigration, /CREATE TRIGGER casefile_editorial_outbox_audit/);
  assert.match(editorialMigration, /INSERT INTO public\.casefile_audit_events/);
  assert.match(editorialMigration, /CREATE TRIGGER casefile_editorial_reviews_immutable/);
  assert.match(editorialMigration, /CREATE TRIGGER casefile_editorial_corrections_immutable/);
});
