import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { buildIntegrityReport } from "../scripts/integrity-report.mjs";

const demoPath = fileURLToPath(new URL("../src/data/investigations/demo-001.json", import.meta.url));
const demo = JSON.parse(await readFile(demoPath, "utf8"));

test("integrity report describes coverage without assigning a truth score", () => {
  const report = buildIntegrityReport(demo);
  assert.equal(report.assessmentType, "record-integrity-and-traceability");
  assert.match(report.disclaimer, /not a truth score/);
  assert.equal(Object.hasOwn(report, "score"), false);
  assert.equal(report.counts.sources, 4);
  assert.equal(report.counts.evidence, 4);
  assert.equal(report.counts.claims, 3);
  assert.equal(report.coverage.evidenceWithRegisteredSource, 4);
  assert.equal(report.review.publicationApprovalComplete, null);
  assert.equal(report.coverage.claimsWithSupportingEvidence, 2);
});

test("explicitly unsupported claims are not misclassified as missing support", () => {
  const report = buildIntegrityReport(demo);
  assert.equal(report.signals.find((item) => item.code === "CLAIM_WITHOUT_SUPPORT"), undefined);
  assert.equal(report.signals.some((item) => item.references.includes("DEMO-001-CLM-003")), false);
});

test("affirmatively supported claims without evidence raise a blocker", () => {
  const changed = structuredClone(demo);
  changed.claims[0].supportingEvidence = [];
  const report = buildIntegrityReport(changed);
  const signal = report.signals.find((item) => item.code === "SUPPORTED_CLAIM_WITHOUT_EVIDENCE");
  assert.equal(signal.severity, "blocker");
  assert.deepEqual(signal.references, ["DEMO-001-CLM-001"]);
});

test("unresolved evidence sources and unsupported chronology links are visible", () => {
  const changed = structuredClone(demo);
  changed.evidence[0].sourceId = "DEMO-001-SRC-999";
  changed.events[0].sourceIds = [];
  const report = buildIntegrityReport(changed);
  assert.equal(report.signals.find((item) => item.code === "EVIDENCE_SOURCE_UNRESOLVED").count, 1);
  assert.equal(report.signals.find((item) => item.code === "EVENT_WITHOUT_SOURCE").count, 1);
});

test("publisher concentration is flagged without claiming source independence", () => {
  const changed = structuredClone(demo);
  changed.sources = changed.sources.map((source, index) => ({
    ...source,
    url: "https://publisher.example/source-" + (index + 1),
  }));
  const report = buildIntegrityReport(changed);
  assert.equal(report.counts.distinctSourceDomains, 1);
  assert.equal(report.signals.find((item) => item.code === "SOURCE_DOMAIN_CONCENTRATION").count, 1);
});

test("approval metadata is required for approved and published states", () => {
  const changed = structuredClone(demo);
  changed.status = "Published";
  changed.review = { status: "pending", reviewer: null, reviewedAt: null };
  const report = buildIntegrityReport(changed);
  assert.equal(report.review.publicationApprovalComplete, false);
  assert.equal(report.signals.find((item) => item.code === "REVIEW_APPROVAL_INCOMPLETE").severity, "blocker");
});

test("missing provenance and limitations are surfaced with stable identifiers", () => {
  const changed = structuredClone(demo);
  changed.sources[0].provenance = "";
  changed.limitations = [];
  const report = buildIntegrityReport(changed);
  assert.deepEqual(report.signals.find((item) => item.code === "SOURCE_PROVENANCE_MISSING").references, ["DEMO-001-SRC-001"]);
  assert.equal(report.signals.find((item) => item.code === "LIMITATIONS_MISSING").count, 1);
});

test("report output is deterministic for the same dossier", () => {
  assert.deepEqual(buildIntegrityReport(demo), buildIntegrityReport(demo));
});

test("invalid input is rejected", () => {
  assert.throws(() => buildIntegrityReport(null), /dossier object is required/);
});


test("published dossiers report approval as complete only with reviewer and date", () => {
  const changed = structuredClone(demo);
  changed.status = "Published";
  changed.review = { status: "approved", reviewer: "Editor A", reviewedAt: "2026-12-20" };
  const report = buildIntegrityReport(changed);
  assert.equal(report.review.publicationApprovalComplete, true);
});

test("unsupported claims remain visible as deliberate editorial decisions", () => {
  const changed = structuredClone(demo);
  changed.claims[2].status = "Qualified";
  const report = buildIntegrityReport(changed);
  const signal = report.signals.find((item) => item.code === "CLAIM_WITHOUT_SUPPORT");
  assert.equal(signal.count, 1);
  assert.deepEqual(signal.references, ["DEMO-001-CLM-003"]);
});


test("dangling claim, event and relationship references are blockers", () => {
  const changed = structuredClone(demo);
  changed.claims[0].supportingEvidence.push("DEMO-001-EV-999");
  changed.events[0].sourceIds.push("DEMO-001-SRC-999");
  changed.relationships[0].to = "DEMO-001-EV-999";
  const report = buildIntegrityReport(changed);
  assert.equal(report.signals.find((item) => item.code === "CLAIM_EVIDENCE_UNRESOLVED").count, 1);
  assert.equal(report.signals.find((item) => item.code === "EVENT_SOURCE_UNRESOLVED").count, 1);
  assert.equal(report.signals.find((item) => item.code === "RELATIONSHIP_INVALID").count, 1);
});
