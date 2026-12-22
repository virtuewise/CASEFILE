import assert from "node:assert/strict";
import test from "node:test";
import {
  assertResearchRecord,
  EVIDENCE_ASSESSMENTS,
  RESEARCH_RECORD_TYPES,
  validateResearchRecord,
} from "./records.mjs";

const base = {
  id: "record-1",
  workspaceId: "workspace-1",
  investigationId: "case-1",
  title: "A test record",
  createdAt: "2026-12-22T10:00:00.000Z",
  updatedAt: "2026-12-22T10:00:00.000Z",
  createdBy: "user-1",
  updatedBy: "user-1",
  revision: 1,
};

test("exports the intended research record and evidence assessment vocabularies", () => {
  assert.deepEqual(RESEARCH_RECORD_TYPES, [
    "investigation", "source", "claim", "evidence", "chronology_event", "entity", "task",
  ]);
  assert.deepEqual(EVIDENCE_ASSESSMENTS, [
    "verified", "documented", "reported", "disputed", "unverified", "unknown",
  ]);
});

test("validates investigation records", () => {
  const result = validateResearchRecord({
    ...base, type: "investigation", referenceCode: "CASE-2026-001", status: "active",
  });
  assert.equal(result.valid, true);
});

test("validates source provenance fields and rejects unsafe URL schemes", () => {
  const source = {
    ...base, type: "source", sourceType: "web", url: "https://example.org/report",
    accessedAt: "2026-12-22T10:00:00.000Z",
  };
  assert.equal(validateResearchRecord(source).valid, true);
  const invalid = validateResearchRecord({ ...source, url: "javascript:alert(1)" });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.issues.some((item) => item.path === "url"));
});

test("validates claims without conflating assessments", () => {
  for (const assessment of EVIDENCE_ASSESSMENTS) {
    assert.equal(validateResearchRecord({
      ...base, type: "claim", text: "A clearly framed proposition", assessment,
    }).valid, true);
  }
});

test("validates evidence links to both a claim and a source", () => {
  const evidence = {
    ...base, type: "evidence", claimId: "claim-1", sourceId: "source-1",
    relationship: "supports", excerpt: "A short source excerpt", locator: "page 4",
  };
  assert.equal(validateResearchRecord(evidence).valid, true);
  assert.equal(validateResearchRecord({ ...evidence, relationship: "proves" }).valid, false);
});

test("validates chronology, entity and task records", () => {
  assert.equal(validateResearchRecord({
    ...base, type: "chronology_event", occurredAt: "2026-12-21T00:00:00Z",
    summary: "An event", sourceIds: ["source-1"], claimIds: ["claim-1"],
  }).valid, true);
  assert.equal(validateResearchRecord({
    ...base, type: "entity", canonicalName: "Example Organization",
    entityType: "organization", aliases: ["Example Org"],
  }).valid, true);
  assert.equal(validateResearchRecord({
    ...base, type: "task", summary: "Review source provenance", status: "open",
    assigneeId: "user-2", relatedRecordIds: ["source-1"],
  }).valid, true);
});

test("rejects missing base fields, invalid revision and inverted timestamps", () => {
  const invalid = validateResearchRecord({
    type: "investigation", ...base, referenceCode: "CASE-1", revision: 0,
    updatedAt: "2026-12-20T10:00:00Z",
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.issues.some((item) => item.code === "invalid_revision"));
  assert.ok(invalid.issues.some((item) => item.code === "date_order"));
});

test("rejects unknown fields and unknown record types", () => {
  assert.equal(validateResearchRecord({ ...base, type: "investigation", referenceCode: "CASE-1", privateBlob: "unreviewed" }).valid, false);
  assert.equal(validateResearchRecord({ ...base, type: "lead" }).valid, false);
  assert.equal(validateResearchRecord(null).valid, false);
});

test("assertResearchRecord throws structured validation details and returns a copy", () => {
  assert.throws(() => assertResearchRecord({ ...base, type: "claim" }), (error) => {
    assert.equal(error.code, "INVALID_RESEARCH_RECORD");
    assert.ok(Array.isArray(error.issues));
    return true;
  });
  const record = { ...base, type: "claim", text: "Test claim", assessment: "unknown" };
  const result = assertResearchRecord(record);
  assert.notEqual(result, record);
  assert.equal(Object.isFrozen(result), true);
});
