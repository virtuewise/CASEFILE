import test from "node:test";
import assert from "node:assert/strict";

import {
  AI_SAFETY_POLICY_VERSION,
  evaluateAIInteraction,
} from "./policy.mjs";

const base = {
  interactionId: "interaction-001",
  stage: "input",
  evaluatedAt: "2026-12-22T12:00:00.000Z",
  signals: {
    riskClass: "benign",
    confidence: 0.99,
    categories: [],
    rationale: "The request is within the configured permitted-use policy.",
    evaluatorId: "casefile-evaluator-v1",
    trusted: true,
  },
};

test("allows a high-confidence benign interaction", () => {
  const result = evaluateAIInteraction(base);

  assert.equal(result.decision, "allow");
  assert.equal(result.enforcement, "may-proceed");
  assert.equal(result.policyVersion, AI_SAFETY_POLICY_VERSION);
});

test("blocks a trusted high-confidence disallowed interaction", () => {
  const result = evaluateAIInteraction({
    ...base,
    signals: {
      ...base.signals,
      riskClass: "disallowed",
      categories: ["credential-theft"],
    },
  });

  assert.equal(result.decision, "block");
  assert.equal(result.enforcement, "deny-dispatch");
});

test("routes dual-use work to human review", () => {
  const result = evaluateAIInteraction({
    ...base,
    signals: {
      ...base.signals,
      riskClass: "dual-use",
      categories: ["security-research"],
    },
  });

  assert.equal(result.decision, "review");
  assert.equal(result.enforcement, "hold-for-human-review");
});

test("fails closed when evaluator signals are not trusted", () => {
  const result = evaluateAIInteraction({
    ...base,
    signals: { ...base.signals, trusted: false },
  });

  assert.equal(result.decision, "review");
  assert.equal(result.reason, "untrusted-evaluation-signals");
});

test("fails closed when confidence is below the enforcement threshold", () => {
  const result = evaluateAIInteraction({
    ...base,
    signals: { ...base.signals, confidence: 0.89 },
  });

  assert.equal(result.decision, "review");
  assert.equal(result.reason, "confidence-below-enforcement-threshold");
});

test("blocks a disallowed category even if the broad class is benign", () => {
  const result = evaluateAIInteraction({
    ...base,
    signals: {
      ...base.signals,
      categories: ["unauthorized-access"],
    },
  });

  assert.equal(result.decision, "block");
});

test("does not silently allow unknown or ambiguous risk", () => {
  const result = evaluateAIInteraction({
    ...base,
    signals: { ...base.signals, riskClass: "uncertain" },
  });

  assert.equal(result.decision, "review");
});

test("supports input, output, and tool-call enforcement stages", () => {
  for (const stage of ["input", "output", "tool-call"]) {
    assert.equal(
      evaluateAIInteraction({ ...base, stage }).stage,
      stage,
    );
  }
});

test("rejects invalid policy versions, stages, and malformed evidence", () => {
  assert.throws(
    () => evaluateAIInteraction({ ...base, policyVersion: "unknown" }),
    /unsupported AI safety policy version/,
  );
  assert.throws(
    () => evaluateAIInteraction({ ...base, stage: "browser" }),
    /stage must be input, output, or tool-call/,
  );
  assert.throws(
    () => evaluateAIInteraction({
      ...base,
      signals: { ...base.signals, confidence: 2 },
    }),
    /confidence must be between 0 and 1/,
  );
  assert.throws(
    () => evaluateAIInteraction({
      ...base,
      signals: { ...base.signals, rationale: "" },
    }),
    /non-empty rationale/,
  );
});\n
test("routes unknown policy categories to human review", () => {
  const result = evaluateAIInteraction({
    ...base,
    signals: {
      ...base.signals,
      categories: ["unreviewed-category"],
    },
  });

  assert.equal(result.decision, "review");
  assert.equal(result.reason, "unknown-risk-category-requires-review");
});
