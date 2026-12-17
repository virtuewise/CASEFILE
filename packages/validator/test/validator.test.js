import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validateInvestigation, validatePublicationCandidate, releaseEligibilityIssues } from "../src/index.js";

const demoUrl = new URL("../../../archive/src/data/investigations/demo-001.json", import.meta.url);
const demo = JSON.parse(await readFile(demoUrl, "utf8"));
const demoPath = fileURLToPath(demoUrl);
const cliPath = fileURLToPath(new URL("../bin/casefile-validate.js", import.meta.url));

test("fictional training dossier passes structural validation", () => {
  const result = validateInvestigation(demo);
  assert.equal(result.valid, true, result.errors.join("\\n"));
});

test("unknown evidence references are rejected", () => {
  const changed = structuredClone(demo);
  changed.claims[0].supportingEvidence.push("DEMO-001-EV-999");
  const result = validateInvestigation(changed);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((message) => message.includes("unknown supporting evidence")));
});

test("duplicate identifiers across registers are rejected", () => {
  const changed = structuredClone(demo);
  changed.evidence[0].id = changed.sources[0].id;
  const result = validateInvestigation(changed);
  assert.ok(result.errors.some((message) => message.includes("Duplicate identifier")));
});

test("supported claim without evidence is rejected", () => {
  const changed = structuredClone(demo);
  changed.claims[0].supportingEvidence = [];
  changed.claims[0].status = "verified";
  const result = validateInvestigation(changed);
  assert.ok(result.errors.some((message) => message.includes("marked supported")));
});

test("strict publication rejects training dossiers", () => {
  const result = validateInvestigation(demo, { strictPublication: true });
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((message) => message.includes("requires status Approved or Published")));
});

test("drafts are skipped by publication candidate validation", () => {
  const result = validatePublicationCandidate({ status: "Draft", fictional: true });
  assert.equal(result.skipped, true);
  assert.equal(result.eligible, false);
});

test("approved dossiers require non-fictional and complete review metadata", () => {
  const issues = releaseEligibilityIssues({
    status: "Approved",
    fictional: false,
    published: "2026-12-17",
    review: { status: "approved", reviewer: "editor-01", reviewedAt: "2026-12-17" }
  });
  assert.deepEqual(issues, []);
});

test("invalid calendar dates are rejected", () => {
  const changed = structuredClone(demo);
  changed.updated = "2026-02-30";
  const result = validateInvestigation(changed);
  assert.ok(result.errors.some((message) => message.includes("updated must be a valid ISO date")));
});

test("invalid review and publication dates disqualify a release candidate", () => {
  const issues = releaseEligibilityIssues({
    status: "Approved",
    fictional: false,
    published: "2026-13-01",
    review: { status: "approved", reviewer: "editor-01", reviewedAt: "2026-02-30" }
  });
  assert.equal(issues.length, 2);
});

test("publication candidate enforces strict dossier checks", () => {
  const changed = structuredClone(demo);
  changed.status = "Published";
  changed.fictional = false;
  changed.published = "2026-12-17";
  changed.review = { status: "approved", reviewer: "editor-01", reviewedAt: "2026-12-17" };
  const result = validatePublicationCandidate(changed);
  assert.equal(result.eligible, true, result.errors.join("\\n"));
});


test("source URLs must be absolute HTTP or HTTPS URLs", () => {
  for (const url of ["javascript:alert(1)", "https://", "/relative/path", "not a URL"]) {
    const changed = structuredClone(demo);
    changed.sources[0].url = url;
    const result = validateInvestigation(changed);
    assert.equal(result.valid, false, "Expected URL to be rejected: " + url);
    assert.ok(result.errors.some((message) => message.includes("source URL")));
  }
});

test("valid HTTPS source URLs are accepted", () => {
  const changed = structuredClone(demo);
  changed.sources[0].url = "https://example.org/reports/source";
  const result = validateInvestigation(changed);
  assert.equal(result.valid, true, result.errors.join("\\n"));
});

test("four-digit ISO dates in the first century are validated correctly", () => {
  const changed = structuredClone(demo);
  changed.updated = "0026-02-28";
  const result = validateInvestigation(changed);
  assert.equal(result.valid, true, result.errors.join("\\n"));
});


test("CLI emits machine-readable structural validation results", () => {
  const run = spawnSync(process.execPath, [cliPath, demoPath, "--json"], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const result = JSON.parse(run.stdout);
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
});

test("CLI strict-publication mode rejects the training dossier", () => {
  const run = spawnSync(process.execPath, [cliPath, demoPath, "--strict-publication", "--json"], { encoding: "utf8" });
  assert.equal(run.status, 1);
  const result = JSON.parse(run.stdout);
  assert.equal(result.eligible, false);
  assert.equal(result.skipped, true);
});

test("CLI returns usage exit code when no file is supplied", () => {
  const run = spawnSync(process.execPath, [cliPath], { encoding: "utf8" });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /Usage:/);
});
