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

function eligibilityDiagnostics(dossier, name = "dossier") {
  if (!dossier || !["Approved", "Published"].includes(dossier.status)) return [];
  const diagnostics = [];
  const add = (code, message, remediation, recordId = dossier.id ?? null) => {
    diagnostics.push({ code, severity: "error", recordId, message: name + ": " + message, remediation });
  };
  if (dossier.fictional !== false) {
    add("PUBLICATION_FICTIONAL_FLAG_REQUIRED", "release candidates must explicitly set fictional=false", "Confirm the record is non-fictional, then set fictional to false. Do not change this flag merely to bypass the gate.");
  }
  if (dossier.review?.status !== "approved") {
    add("REVIEW_APPROVAL_REQUIRED", "review.status must be approved", "Complete the independent editorial review and record its approved status.");
  }
  if (!dossier.review?.reviewer || !isISODate(dossier.review?.reviewedAt)) {
    add("REVIEW_METADATA_INCOMPLETE", "reviewer and a valid reviewedAt date are required", "Record the responsible reviewer's identifier and the actual review date in YYYY-MM-DD format.");
  }
  if (!isISODate(dossier.published)) {
    add("PUBLICATION_DATE_INVALID", "Approved/Published records require a valid publication date", "Set published to a real calendar date in YYYY-MM-DD format after publication is authorized.");
  }
  return diagnostics;
}

export function releaseEligibilityIssues(dossier, name = "dossier") {
  return eligibilityDiagnostics(dossier, name).map((item) => item.message);
}

export function validateInvestigation(data, options = {}) {
  const errors = [];
  const warnings = [];
  const diagnostics = [];
  const strictPublication = options.strictPublication === true;

  const add = (code, severity, recordId, message, remediation) => {
    const item = { code, severity, recordId: recordId ?? null, message, remediation };
    diagnostics.push(item);
    if (severity === "error") errors.push(message);
    else if (severity === "warning") warnings.push(message);
  };

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    add("DOSSIER_OBJECT_REQUIRED", "error", null, "Investigation must be a JSON object", "Provide one JSON object representing an investigation dossier.");
    return finish();
  }

  for (const key of requiredStrings) {
    if (typeof data[key] !== "string" || !data[key].trim()) {
      add("REQUIRED_FIELD_MISSING", "error", data.id, "Missing required string: " + key, "Provide a non-empty string for the '" + key + "' field.");
    }
  }
  for (const key of arrays) {
    if (!Array.isArray(data[key])) {
      add("ARRAY_FIELD_REQUIRED", "error", data.id, "Expected an array: " + key, "Provide '" + key + "' as an array, even when it contains no entries.");
    }
  }
  if (data.status && !statuses.includes(data.status)) {
    add("PUBLICATION_STATUS_UNKNOWN", "error", data.id, "Unknown publication status '" + data.status + "'. Allowed: " + statuses.join(", "), "Use one of the documented publication statuses.");
  }
  if (data.published !== null && data.published !== undefined && !isISODate(data.published)) {
    add("PUBLICATION_DATE_INVALID", "error", data.id, "published must be null or a valid ISO date (YYYY-MM-DD)", "Use null for an unpublished dossier or provide a real calendar date in YYYY-MM-DD format.");
  }
  if (data.updated && !isISODate(data.updated)) {
    add("UPDATED_DATE_INVALID", "error", data.id, "updated must be a valid ISO date (YYYY-MM-DD)", "Replace updated with a real calendar date in YYYY-MM-DD format.");
  }

  for (const key of ["sources", "evidence", "claims", "events", "relationships", "history", "corrections"]) {
    if (!Array.isArray(data[key])) {
      add("REFERENCE_REGISTER_INVALID", "error", data.id, "Cannot validate references because '" + key + "' is not an array", "Restore the '" + key + "' register as an array before validating cross-references.");
      return finish();
    }
  }

  const registries = ["sources", "evidence", "claims", "events"];
  const allIds = new Map();
  for (const name of registries) {
    for (const [index, item] of data[name].entries()) {
      const id = item?.id;
      if (typeof id !== "string" || !idPattern.test(id)) {
        add("STABLE_ID_INVALID", "error", id ?? null, name + "[" + index + "] has missing or malformed stable identifier", "Assign a unique stable ID using uppercase letters, numbers and hyphen-separated segments, such as CASE-001-SRC-001.");
      } else if (allIds.has(id)) {
        add("STABLE_ID_DUPLICATE", "error", id, "Duplicate identifier across registers: " + id + " (" + allIds.get(id) + " and " + name + ")", "Give this record a unique ID and update every reference to the renamed record.");
      } else {
        allIds.set(id, name);
      }
    }
  }

  const sourceIds = new Set(data.sources.map((item) => item?.id).filter(Boolean));
  const evidenceIds = new Set(data.evidence.map((item) => item?.id).filter(Boolean));
  const knownIds = new Set(allIds.keys());

  for (const source of data.sources) {
    const id = source?.id ?? null;
    if (!source?.title) {
      add("SOURCE_TITLE_MISSING", "error", id, (id ?? "Source") + " is missing a title", "Add the source's descriptive title as it appears in the original material.");
    }
    if (!source?.provenance) {
      add("SOURCE_PROVENANCE_MISSING", "warning", id, (id ?? "Source") + " has no provenance description", "Describe where the source came from, who published or supplied it, and how the dossier obtained it.");
    }
    if (source?.url !== undefined && source.url !== null && source.url !== "") {
      let parsedUrl;
      try {
        parsedUrl = new URL(source.url);
      } catch {
        add("SOURCE_URL_INVALID", "error", id, (id ?? "Source") + ": source URL must be a valid absolute URL", "Use a complete absolute URL, including its scheme and hostname.");
      }
      if (parsedUrl && !["http:", "https:"].includes(parsedUrl.protocol)) {
        add("SOURCE_URL_SCHEME_UNSUPPORTED", "error", id, (id ?? "Source") + ": source URL must use http or https", "Use an http:// or https:// URL. Do not use executable or local-file schemes.");
      } else if (parsedUrl && !parsedUrl.hostname) {
        add("SOURCE_URL_HOST_MISSING", "error", id, (id ?? "Source") + ": source URL must include a hostname", "Add a valid public hostname to the source URL.");
      }
    }
  }

  for (const item of data.evidence) {
    const id = item?.id ?? null;
    if (!sourceIds.has(item?.sourceId)) {
      add("EVIDENCE_SOURCE_REFERENCE_UNKNOWN", "error", id, (id ?? "Evidence") + ": sourceId does not resolve to a source (" + item?.sourceId + ")", "Add the referenced source to the source register or correct sourceId to an existing source ID.");
    }
    if (!item?.description || !item?.supports) {
      add("EVIDENCE_DESCRIPTION_INCOMPLETE", "warning", id, (id ?? "Evidence") + ": description or supported point is missing", "Describe what the evidence is and the specific point it supports; distinguish observation from interpretation.");
    }
  }

  for (const claim of data.claims) {
    const id = claim?.id ?? null;
    if (!Array.isArray(claim?.supportingEvidence)) {
      add("CLAIM_EVIDENCE_LIST_INVALID", "error", id, (id ?? "Claim") + ": supportingEvidence must be an array", "Provide supportingEvidence as an array of evidence IDs, or an empty array when no evidence is linked.");
      continue;
    }
    for (const evidenceId of claim.supportingEvidence) {
      if (!evidenceIds.has(evidenceId)) {
        add("CLAIM_EVIDENCE_REFERENCE_UNKNOWN", "error", id, (id ?? "Claim") + ": unknown supporting evidence " + evidenceId, "Add the evidence record or replace this reference with an existing evidence ID.");
      }
    }
    if (claim.contradictingEvidence !== undefined && !Array.isArray(claim.contradictingEvidence)) {
      add("CLAIM_COUNTER_EVIDENCE_LIST_INVALID", "error", id, (id ?? "Claim") + ": contradictingEvidence must be an array", "Provide contradictingEvidence as an array of evidence IDs, or omit it for legacy dossiers.");
    } else if (Array.isArray(claim.contradictingEvidence)) {
      for (const evidenceId of claim.contradictingEvidence) {
        if (!evidenceIds.has(evidenceId)) {
          add("CLAIM_COUNTER_EVIDENCE_REFERENCE_UNKNOWN", "error", id, (id ?? "Claim") + ": unknown counter-evidence " + evidenceId, "Add the evidence record or replace this reference with an existing evidence ID.");
        }
        if (claim.supportingEvidence.includes(evidenceId)) {
          add("CLAIM_EVIDENCE_ROLE_CONFLICT", "warning", id, (id ?? "Claim") + ": evidence " + evidenceId + " is classified as both supporting and contradicting", "Review the evidence assessment and assign a clear analytical role, or explain the different aspects it addresses.");
        }
      }
    }
    if (claim.supportingEvidence.length === 0 && !/not supported|unsupported|rejected/i.test(claim.status ?? "")) {
      add("CLAIM_SUPPORT_MISSING", "warning", id, (id ?? "Claim") + ": no supporting evidence is linked; review whether this claim is publishable", "Link relevant evidence, or clearly classify the claim as unsupported, disputed, or unverified.");
    }
    if (/\b(supported|verified|documented)\b/i.test(claim.status ?? "") &&
      !/not supported|unsupported|not verified|not documented/i.test(claim.status ?? "") &&
      claim.supportingEvidence.length === 0) {
      add("CLAIM_VERIFICATION_UNSUPPORTED", "error", id, (id ?? "Claim") + ": claim is marked supported but has no supporting evidence", "Do not label this claim supported, verified, or documented without linking evidence that substantiates it.");
    }
  }

  for (const event of data.events) {
    const id = event?.id ?? null;
    for (const sourceId of event?.sourceIds ?? []) {
      if (!sourceIds.has(sourceId)) {
        add("EVENT_SOURCE_REFERENCE_UNKNOWN", "error", id, (id ?? "Event") + ": unknown source reference " + sourceId, "Add the source to the source register or correct sourceIds to an existing source ID.");
      }
    }
    if (!event?.date || !event?.precision) {
      add("EVENT_DATE_PRECISION_INCOMPLETE", "warning", id, (id ?? "Event") + ": date or date precision is missing", "Record the event date and state its precision (for example exact, approximate, month-only, or year-only).");
    }
  }

  for (const relationship of data.relationships) {
    const id = relationship?.id ?? null;
    if (!knownIds.has(relationship?.from)) {
      add("RELATIONSHIP_FROM_UNKNOWN", "error", id, "Relationship has unknown 'from' reference: " + relationship?.from, "Set from to an existing source, evidence, claim, or event ID.");
    }
    if (!knownIds.has(relationship?.to)) {
      add("RELATIONSHIP_TO_UNKNOWN", "error", id, "Relationship has unknown 'to' reference: " + relationship?.to, "Set to to an existing source, evidence, claim, or event ID.");
    }
  }

  for (const entry of data.history) {
    if (!entry?.version || !entry?.date || !entry?.detail) {
      add("HISTORY_ENTRY_INCOMPLETE", "warning", entry?.id ?? null, "A version history entry is missing version, date, or detail", "Record the version, date and a concise description of the change.");
    }
  }
  for (const entry of data.corrections) {
    if (!entry?.date || !entry?.detail) {
      add("CORRECTION_ENTRY_INCOMPLETE", "error", entry?.id ?? null, "Each correction must include a date and detail", "Record when the correction was made and exactly what was corrected.");
    }
  }

  const review = data.review ?? {};
  if (["Approved", "Published"].includes(data.status)) {
    if (review.status !== "approved" || !review.reviewer || !isISODate(review.reviewedAt)) {
      add("REVIEW_METADATA_INCOMPLETE", "error", data.id, "Approved/Published records require review.status='approved', reviewer, and a valid reviewedAt date", "Complete the review record with approved status, reviewer identifier and actual review date.");
    }
    if (!isISODate(data.published)) {
      add("PUBLICATION_DATE_INVALID", "error", data.id, "Approved/Published records require a valid publication date", "Set published to a real calendar date in YYYY-MM-DD format after publication is authorized.");
    }
  }
  if (strictPublication && !["Approved", "Published"].includes(data.status)) {
    add("PUBLICATION_STATUS_NOT_APPROVED", "error", data.id, "--strict-publication requires status Approved or Published", "Complete research and editorial review before attempting strict publication validation.");
  }
  if (data.status === "Demonstration" && data.fictional !== true) {
    add("DEMONSTRATION_FICTIONAL_FLAG_MISSING", "warning", data.id, "Demonstration status should explicitly set fictional=true", "If this is a fictional training dossier, explicitly set fictional to true. Never use this flag to disguise real material.");
  }
  if (!data.limitations?.length) {
    add("LIMITATIONS_NOT_RECORDED", "warning", data.id, "No limitations are recorded; add them or explain why none apply", "Document the investigation's material limitations or explicitly explain why none apply.");
  }
  if (!data.history?.length) {
    add("VERSION_HISTORY_MISSING", "warning", data.id, "No version history is recorded", "Add an initial history entry documenting the dossier's creation and version.");
  }

  return finish();

  function finish() {
    if (strictPublication && warnings.length) {
      add("STRICT_PUBLICATION_WARNINGS_PRESENT", "error", data?.id, "Strict publication gate failed: resolve all warnings before release", "Resolve every warning or document why the underlying issue does not apply before seeking publication approval.");
    }
    return { valid: errors.length === 0, errors, warnings, diagnostics };
  }
}

export function validatePublicationCandidate(data, name = "dossier") {
  if (!data || !["Approved", "Published"].includes(data.status)) {
    return { eligible: false, skipped: true, errors: [], warnings: [], diagnostics: [] };
  }
  const validation = validateInvestigation(data, { strictPublication: true });
  const eligibility = eligibilityDiagnostics(data, name);
  const diagnostics = [...eligibility, ...validation.diagnostics];
  const errors = diagnostics.filter((item) => item.severity === "error").map((item) => item.message);
  return {
    eligible: errors.length === 0,
    skipped: false,
    errors,
    warnings: validation.warnings,
    diagnostics
  };
}
