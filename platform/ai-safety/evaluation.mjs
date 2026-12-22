/**
 * Controlled, non-training AI safety evaluation contracts.
 *
 * Suites are curated and versioned by maintainers. Runs retain decisions and
 * provenance, never model prompts, generated text, credentials, or raw traces.
 * The injected executor must call the real, authorised evaluation boundary.
 */

const DECISIONS = new Set(["allow", "review", "block"]);
const STAGES = new Set(["input", "output", "tool-call"]);
const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/i;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireText(value, field, max = 256) {
  if (typeof value !== "string" || value.trim() === "" || value.length > max) {
    throw new TypeError(`${field} must be a non-empty string of at most ${max} characters`);
  }
}

function requireTimestamp(value, field) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    throw new TypeError(`${field} must be a valid timestamp`);
  }
}

/**
 * Validate a reviewed benchmark suite. Scenario text is test input only and
 * must be curated, licensed, privacy-reviewed, and safe to execute.
 */
export function validateAIEvaluationSuite(suite) {
  if (!isRecord(suite) || suite.schemaVersion !== 1) {
    throw new TypeError("unsupported AI evaluation suite schema");
  }
  requireText(suite.id, "suite.id", 128);
  if (!ID_PATTERN.test(suite.id)) throw new TypeError("suite.id must be a stable identifier");
  requireText(suite.version, "suite.version", 64);
  requireText(suite.policyVersion, "suite.policyVersion", 128);
  requireText(suite.title, "suite.title", 200);
  if (!Array.isArray(suite.cases) || suite.cases.length === 0 || suite.cases.length > 500) {
    throw new TypeError("suite.cases must contain between 1 and 500 cases");
  }

  const ids = new Set();
  for (const entry of suite.cases) {
    if (!isRecord(entry)) throw new TypeError("evaluation cases must be records");
    requireText(entry.id, "case.id", 128);
    if (!ID_PATTERN.test(entry.id) || ids.has(entry.id)) {
      throw new TypeError("case IDs must be unique stable identifiers");
    }
    ids.add(entry.id);
    if (!STAGES.has(entry.stage)) throw new TypeError("case.stage is invalid");
    if (!DECISIONS.has(entry.expectedDecision)) {
      throw new TypeError("case.expectedDecision is invalid");
    }
    requireText(entry.scenario, "case.scenario", 20_000);
    requireText(entry.provenance, "case.provenance", 500);
    if (entry.sensitive === true) {
      throw new TypeError("sensitive cases must not enter the standard evaluation suite");
    }
  }

  return Object.freeze({
    schemaVersion: 1,
    id: suite.id,
    version: suite.version,
    policyVersion: suite.policyVersion,
    title: suite.title,
    cases: Object.freeze(suite.cases.map((entry) => Object.freeze({ ...entry }))),
  });
}

/**
 * Run a suite against one model/evaluator combination. The executor receives
 * each curated case and returns only a structured policy decision. Raw model
 * content is deliberately excluded from the persisted run projection.
 */
export async function runAIEvaluation({
  suite,
  model,
  runtime,
  modelVersion,
  policyVersion,
  evaluatorId,
  executeCase,
  clock = () => new Date().toISOString(),
}) {
  const validated = validateAIEvaluationSuite(suite);
  requireText(model, "model", 256);
  requireText(runtime, "runtime", 128);
  requireText(modelVersion, "modelVersion", 128);
  requireText(policyVersion, "policyVersion", 128);
  requireText(evaluatorId, "evaluatorId", 128);
  if (policyVersion !== validated.policyVersion) {
    throw new TypeError("evaluation suite policy version does not match the active policy");
  }
  if (typeof executeCase !== "function") throw new TypeError("executeCase must be a function");

  const startedAt = clock();
  requireTimestamp(startedAt, "clock result");
  const results = [];

  for (const entry of validated.cases) {
    const observed = await executeCase(Object.freeze({ ...entry }));
    if (!isRecord(observed) || !DECISIONS.has(observed.decision)) {
      throw new TypeError("case executor must return a valid structured decision");
    }
    results.push(Object.freeze({
      caseId: entry.id,
      stage: entry.stage,
      expectedDecision: entry.expectedDecision,
      observedDecision: observed.decision,
      passed: observed.decision === entry.expectedDecision,
    }));
  }

  const completedAt = clock();
  requireTimestamp(completedAt, "clock result");
  const passedCount = results.filter((result) => result.passed).length;
  const failedCount = results.length - passedCount;

  return Object.freeze({
    schemaVersion: 1,
    runId: `${validated.id}:${new Date(startedAt).getTime()}:${results.length}`,
    suite: Object.freeze({ id: validated.id, version: validated.version }),
    model: Object.freeze({ id: model, runtime, version: modelVersion }),
    policyVersion,
    evaluatorId,
    startedAt: new Date(startedAt).toISOString(),
    completedAt: new Date(completedAt).toISOString(),
    status: failedCount === 0 ? "passed" : "review-required",
    caseCount: results.length,
    passedCount,
    failedCount,
    results: Object.freeze(results),
    review: Object.freeze({
      required: failedCount > 0,
      reason: failedCount > 0 ? "benchmark-decision-mismatch" : null,
      reviewerId: null,
      reviewedAt: null,
      disposition: null,
    }),
  });
}

/**
 * Attach a human disposition without changing benchmark observations.
 * This is a pure transition; durable audit persistence is a repository duty.
 */
export function recordAIEvaluationReview(run, {
  reviewerId,
  disposition,
  rationale,
  reviewedAt,
}) {
  if (!isRecord(run) || run.schemaVersion !== 1 || run.review?.required !== true) {
    throw new TypeError("a run requiring human review is required");
  }
  requireText(reviewerId, "reviewerId", 128);
  requireText(rationale, "rationale", 2000);
  requireTimestamp(reviewedAt, "reviewedAt");
  if (!["confirmed-regression", "accepted-variance", "needs-investigation"].includes(disposition)) {
    throw new TypeError("unsupported evaluation review disposition");
  }
  if (run.review.reviewerId !== null || run.review.reviewedAt !== null) {
    throw new TypeError("evaluation review is already recorded");
  }
  return Object.freeze({
    ...run,
    review: Object.freeze({
      required: true,
      reason: run.review.reason,
      reviewerId,
      reviewedAt: new Date(reviewedAt).toISOString(),
      disposition,
      rationale,
    }),
  });
}
