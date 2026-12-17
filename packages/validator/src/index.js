const requiredStrings = ["id", "slug", "title", "status", "topic", "updated", "version", "summary", "finding"];
const arrays = ["scope", "exclusions", "limitations", "sources", "evidence", "claims", "events", "relationships", "history", "corrections", "downloads"];
const statuses = ["Draft", "Researching", "In review", "Approved", "Published", "Demonstration", "Archived"];
const idPattern = /^[A-Z0-9]+(?:-[A-Z0-9]+)+$/;

function isISODate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function releaseEligibilityIssues(dossier, name = "dossier") {
  const issues = [];
  if (!dossier || !["Approved", "Published"].includes(dossier.status)) return issues;
  if (dossier.fictional !== false) issues.push(name + ": release candidates must explicitly set fictional=false");
  if (dossier.review?.status !== "approved") issues.push(name + ": review.status must be approved");
  if (!dossier.review?.reviewer || !isISODate(dossier.review?.reviewedAt)) issues.push(name + ": reviewer and a valid reviewedAt date are required");
  if (!isISODate(dossier.published)) issues.push(name + ": Approved/Published records require a valid publication date");
  return issues;
}

export function validateInvestigation(data, options = {}) {
  const errors = [];
  const warnings = [];
  const strictPublication = options.strictPublication === true;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { valid: false, errors: ["Investigation must be a JSON object"], warnings: [] };
  }

  for (const key of requiredStrings) {
    if (typeof data[key] !== "string" || !data[key].trim()) errors.push("Missing required string: " + key);
  }
  for (const key of arrays) if (!Array.isArray(data[key])) errors.push("Expected an array: " + key);
  if (data.status && !statuses.includes(data.status)) errors.push("Unknown publication status '" + data.status + "'. Allowed: " + statuses.join(", "));
  if (data.published !== null && data.published !== undefined && !isISODate(data.published)) errors.push("published must be null or a valid ISO date (YYYY-MM-DD)");
  if (data.updated && !isISODate(data.updated)) errors.push("updated must be a valid ISO date (YYYY-MM-DD)");

  for (const key of ["sources", "evidence", "claims", "events", "relationships", "history", "corrections"]) {
    if (!Array.isArray(data[key])) {
      errors.push("Cannot validate references because '" + key + "' is not an array");
      return finish();
    }
  }

  const registries = ["sources", "evidence", "claims", "events"];
  const allIds = new Map();
  for (const name of registries) {
    for (const [index, item] of data[name].entries()) {
      const id = item?.id;
      if (typeof id !== "string" || !idPattern.test(id)) errors.push(name + "[" + index + "] has missing or malformed stable identifier");
      else if (allIds.has(id)) errors.push("Duplicate identifier across registers: " + id + " (" + allIds.get(id) + " and " + name + ")");
      else allIds.set(id, name);
    }
  }

  const sourceIds = new Set(data.sources.map((item) => item?.id).filter(Boolean));
  const evidenceIds = new Set(data.evidence.map((item) => item?.id).filter(Boolean));
  const knownIds = new Set(allIds.keys());

  for (const source of data.sources) {
    if (!source?.title) errors.push((source?.id ?? "Source") + " is missing a title");
    if (!source?.provenance) warnings.push((source?.id ?? "Source") + " has no provenance description");
    if (source?.url !== undefined && source.url !== null && source.url !== "") {
      let parsedUrl;
      try {
        parsedUrl = new URL(source.url);
      } catch {
        errors.push((source?.id ?? "Source") + ": source URL must be a valid absolute URL");
      }
      if (parsedUrl && !["http:", "https:"].includes(parsedUrl.protocol)) {
        errors.push((source?.id ?? "Source") + ": source URL must use http or https");
      } else if (parsedUrl && !parsedUrl.hostname) {
        errors.push((source?.id ?? "Source") + ": source URL must include a hostname");
      }
    }
  }
  for (const item of data.evidence) {
    if (!sourceIds.has(item?.sourceId)) errors.push((item?.id ?? "Evidence") + ": sourceId does not resolve to a source (" + item?.sourceId + ")");
    if (!item?.description || !item?.supports) warnings.push((item?.id ?? "Evidence") + ": description or supported point is missing");
  }
  for (const claim of data.claims) {
    if (!Array.isArray(claim?.supportingEvidence)) {
      errors.push((claim?.id ?? "Claim") + ": supportingEvidence must be an array");
      continue;
    }
    for (const evidenceId of claim.supportingEvidence) {
      if (!evidenceIds.has(evidenceId)) errors.push(claim.id + ": unknown supporting evidence " + evidenceId);
    }
    if (claim.supportingEvidence.length === 0 && !/not supported|unsupported|rejected/i.test(claim.status ?? "")) {
      warnings.push(claim.id + ": no supporting evidence is linked; review whether this claim is publishable");
    }
    if (/\b(supported|verified|documented)\b/i.test(claim.status ?? "") &&
      !/not supported|unsupported|not verified|not documented/i.test(claim.status ?? "") &&
      claim.supportingEvidence.length === 0) {
      errors.push(claim.id + ": claim is marked supported but has no supporting evidence");
    }
  }
  for (const event of data.events) {
    for (const sourceId of event?.sourceIds ?? []) if (!sourceIds.has(sourceId)) errors.push(event.id + ": unknown source reference " + sourceId);
    if (!event?.date || !event?.precision) warnings.push((event?.id ?? "Event") + ": date or date precision is missing");
  }
  for (const relationship of data.relationships) {
    if (!knownIds.has(relationship?.from)) errors.push("Relationship has unknown 'from' reference: " + relationship?.from);
    if (!knownIds.has(relationship?.to)) errors.push("Relationship has unknown 'to' reference: " + relationship?.to);
  }
  for (const entry of data.history) {
    if (!entry?.version || !entry?.date || !entry?.detail) warnings.push("A version history entry is missing version, date, or detail");
  }
  for (const entry of data.corrections) {
    if (!entry?.date || !entry?.detail) errors.push("Each correction must include a date and detail");
  }

  const review = data.review ?? {};
  if (["Approved", "Published"].includes(data.status)) {
    if (review.status !== "approved" || !review.reviewer || !isISODate(review.reviewedAt)) errors.push("Approved/Published records require review.status='approved', reviewer, and a valid reviewedAt date");
    if (!isISODate(data.published)) errors.push("Approved/Published records require a valid publication date");
  }
  if (strictPublication && !["Approved", "Published"].includes(data.status)) errors.push("--strict-publication requires status Approved or Published");
  if (data.status === "Demonstration" && data.fictional !== true) warnings.push("Demonstration status should explicitly set fictional=true");
  if (!data.limitations?.length) warnings.push("No limitations are recorded; add them or explain why none apply");
  if (!data.history?.length) warnings.push("No version history is recorded");

  return finish();

  function finish() {
    if (strictPublication && warnings.length) errors.push("Strict publication gate failed: resolve all warnings before release");
    return { valid: errors.length === 0, errors, warnings };
  }
}

export function validatePublicationCandidate(data, name = "dossier") {
  const eligibilityErrors = releaseEligibilityIssues(data, name);
  if (!data || !["Approved", "Published"].includes(data.status)) {
    return { eligible: false, skipped: true, errors: [], warnings: [] };
  }
  const validation = validateInvestigation(data, { strictPublication: true });
  return {
    eligible: eligibilityErrors.length === 0 && validation.valid,
    skipped: false,
    errors: [...eligibilityErrors, ...validation.errors],
    warnings: validation.warnings
  };
}
