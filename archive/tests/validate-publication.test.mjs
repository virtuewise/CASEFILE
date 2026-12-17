import test from "node:test";
import assert from "node:assert/strict";
import { releaseEligibilityIssues } from "../scripts/validate-publication.mjs";

test("drafts are not treated as release candidates", () => {
  assert.deepEqual(releaseEligibilityIssues({ status: "Draft", fictional: true }), []);
});

test("fictional demonstrations cannot pass release eligibility", () => {
  const issues = releaseEligibilityIssues({ status: "Published", fictional: true, review: { status: "training-only", reviewer: null, reviewedAt: null } });
  assert.equal(issues.length, 3);
});

test("approved real dossiers require reviewer metadata", () => {
  const issues = releaseEligibilityIssues({ status: "Approved", fictional: false, review: { status: "approved", reviewer: "editor-01", reviewedAt: "2026-12-17" } });
  assert.deepEqual(issues, []);
});
