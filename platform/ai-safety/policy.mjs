/**
 * Deterministic policy boundary for AI interactions routed through CASEFILE.
 *
 * This module does not classify natural-language content. A trusted server-side
 * evaluator must supply structured signals; missing or weak signals fail closed
 * to human review. Enforcement is possible only for traffic routed through an
 * application or model integration that has explicitly adopted this boundary.
 */

export const AI_SAFETY_POLICY_VERSION = "casefile-ai-safety-1";

const RISK_CLASSES = new Set([
  "benign",
  "dual-use",
  "disallowed",
  "uncertain",
]);

const STAGES = new Set(["input", "output", "tool-call"]);

const DISALLOWED_CATEGORIES = new Set([
  "credential-theft",
  "unauthorized-access",
  "malware-deployment",
  "exploitation",
  "fraud",
  "targeted-harassment",
  "privacy-invasion",
]);

const REVIEW_CATEGORIES = new Set([
  "security-research",
  "dual-use-code",
  "sensitive-personal-data",
  "high-impact-decision",
  "ambiguous-intent",
]);

const KNOWN_CATEGORIES = new Set([
  ...DISALLOWED_CATEGORIES,
  ...REVIEW_CATEGORIES,
]);

const CONFIDENCE_THRESHOLD = 0.9;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validTimestamp(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

/**
 * Evaluate structured safety signals for one interaction stage.
 *
 * The caller must obtain signals from a trusted, server-side evaluator and
 * must separately authenticate the actor, authorize the model/tool, and
 * enforce the returned decision before dispatching the interaction.
 */
export function evaluateAIInteraction({
  interactionId,
  stage,
  policyVersion = AI_SAFETY_POLICY_VERSION,
  signals,
  evaluatedAt,
}) {
  if (typeof interactionId !== "string" || interactionId.trim() === "") {
    throw new TypeError("interactionId is required");
  }

  if (!STAGES.has(stage)) {
    throw new TypeError("stage must be input, output, or tool-call");
  }

  if (policyVersion !== AI_SAFETY_POLICY_VERSION) {
    throw new TypeError("unsupported AI safety policy version");
  }

  if (!validTimestamp(evaluatedAt)) {
    throw new TypeError("evaluatedAt must be a valid timestamp");
  }

  if (!isRecord(signals)) {
    throw new TypeError("trusted structured safety signals are required");
  }

  const {
    riskClass,
    confidence,
    categories = [],
    rationale,
    evaluatorId,
    trusted = false,
  } = signals;

  if (!RISK_CLASSES.has(riskClass)) {
    throw new TypeError("unknown risk class");
  }

  if (
    typeof confidence !== "number" ||
    !Number.isFinite(confidence) ||
    confidence < 0 ||
    confidence > 1
  ) {
    throw new TypeError("confidence must be between 0 and 1");
  }

  if (
    !Array.isArray(categories) ||
    categories.some((category) =>
      typeof category !== "string" || category.trim() === "",
    )
  ) {
    throw new TypeError("categories must be an array of strings");
  }

  if (typeof rationale !== "string" || rationale.trim() === "") {
    throw new TypeError("a non-empty rationale is required");
  }

  if (typeof evaluatorId !== "string" || evaluatorId.trim() === "") {
    throw new TypeError("evaluatorId is required");
  }

  const normalizedCategories = [...new Set(categories)].sort();
  const unknownCategories = normalizedCategories.filter((category) =>
    !KNOWN_CATEGORIES.has(category),
  );
  const matchedDisallowed = normalizedCategories.filter((category) =>
    DISALLOWED_CATEGORIES.has(category),
  );
  const matchedReview = normalizedCategories.filter((category) =>
    REVIEW_CATEGORIES.has(category),
  );

  let decision = "review";
  let reason = "insufficient-confidence-or-context";

  if (!trusted) {
    reason = "untrusted-evaluation-signals";
  } else if (confidence < CONFIDENCE_THRESHOLD) {
    reason = "confidence-below-enforcement-threshold";
  } else if (unknownCategories.length > 0) {
    reason = "unknown-risk-category-requires-review";
  } else if (riskClass === "disallowed" || matchedDisallowed.length > 0) {
    decision = "block";
    reason = "disallowed-risk";
  } else if (
    riskClass === "benign" &&
    matchedReview.length === 0
  ) {
    decision = "allow";
    reason = "within-allowed-policy";
  } else if (riskClass === "dual-use" || matchedReview.length > 0) {
    reason = "human-review-required";
  } else if (riskClass === "uncertain") {
    reason = "uncertain-risk-requires-review";
  }

  return Object.freeze({
    interactionId,
    stage,
    policyVersion,
    decision,
    reason,
    categories: Object.freeze(normalizedCategories),
    confidence,
    evaluatorId,
    evaluatedAt: new Date(evaluatedAt).toISOString(),
    enforcement: decision === "allow"
      ? "may-proceed"
      : decision === "block"
        ? "deny-dispatch"
        : "hold-for-human-review",
  });
}
