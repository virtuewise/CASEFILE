/**
 * CASEFILE private research record contracts.
 *
 * These dependency-free validators protect application boundaries from
 * malformed records. They do not establish truth, source authenticity,
 * authorization, or publication eligibility.
 */

export const RESEARCH_RECORD_TYPES = Object.freeze([
  "investigation",
  "source",
  "claim",
  "evidence",
  "chronology_event",
  "entity",
  "task",
]);

export const EVIDENCE_ASSESSMENTS = Object.freeze([
  "verified",
  "documented",
  "reported",
  "disputed",
  "unverified",
  "unknown",
]);

export const EVIDENCE_RELATIONSHIPS = Object.freeze([
  "supports",
  "contradicts",
  "contextualizes",
]);

export const TASK_STATUSES = Object.freeze([
  "open",
  "in_progress",
  "blocked",
  "completed",
  "cancelled",
]);

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isNonEmpty = (value) => typeof value === "string" && value.trim().length > 0;
const isIsoDate = (value) => typeof value === "string" && !Number.isNaN(Date.parse(value));
const isOptionalString = (value) => value === undefined || value === null || typeof value === "string";
const uniqueStrings = (value) => Array.isArray(value)
  && value.every(isNonEmpty)
  && new Set(value).size === value.length;

function issue(path, code, message) {
  return { path, code, message };
}

function validateBase(record, issues) {
  for (const field of ["id", "workspaceId", "investigationId", "createdBy", "updatedBy"]) {
    if (!isNonEmpty(record[field])) issues.push(issue(field, "required", `${field} must be a non-empty string`));
  }
  for (const field of ["createdAt", "updatedAt"]) {
    if (!isIsoDate(record[field])) issues.push(issue(field, "invalid_date", `${field} must be an ISO-compatible date string`));
  }
  if (!Number.isSafeInteger(record.revision) || record.revision < 1) {
    issues.push(issue("revision", "invalid_revision", "revision must be a positive safe integer"));
  }
  if (isIsoDate(record.createdAt) && isIsoDate(record.updatedAt)
    && Date.parse(record.updatedAt) < Date.parse(record.createdAt)) {
    issues.push(issue("updatedAt", "date_order", "updatedAt cannot precede createdAt"));
  }
}

function validateRecordFields(record, issues) {
  if (!isNonEmpty(record.title)) issues.push(issue("title", "required", "title must be a non-empty string"));
  if (record.description !== undefined && !isOptionalString(record.description)) {
    issues.push(issue("description", "invalid_type", "description must be a string when supplied"));
  }

  switch (record.type) {
    case "investigation":
      if (!isNonEmpty(record.referenceCode)) {
        issues.push(issue("referenceCode", "required", "investigation referenceCode is required"));
      }
      if (record.status !== undefined && !["draft", "active", "paused", "closed"].includes(record.status)) {
        issues.push(issue("status", "invalid_status", "investigation status is not recognized"));
      }
      break;
    case "source":
      if (!["document", "web", "interview", "dataset", "media", "other"].includes(record.sourceType)) {
        issues.push(issue("sourceType", "invalid_source_type", "sourceType is not recognized"));
      }
      if (record.url !== undefined && record.url !== null) {
        try {
          const url = new URL(record.url);
          if (!["http:", "https:"].includes(url.protocol)) throw new Error("unsupported protocol");
        } catch {
          issues.push(issue("url", "invalid_url", "source URL must be a valid HTTP or HTTPS URL"));
        }
      }
      if (record.accessedAt !== undefined && record.accessedAt !== null && !isIsoDate(record.accessedAt)) {
        issues.push(issue("accessedAt", "invalid_date", "accessedAt must be a valid date"));
      }
      if (record.publishedAt !== undefined && record.publishedAt !== null && !isIsoDate(record.publishedAt)) {
        issues.push(issue("publishedAt", "invalid_date", "publishedAt must be a valid date"));
      }
      break;
    case "claim":
      if (!isNonEmpty(record.text)) issues.push(issue("text", "required", "claim text is required"));
      if (!EVIDENCE_ASSESSMENTS.includes(record.assessment)) {
        issues.push(issue("assessment", "invalid_assessment", "claim assessment is not recognized"));
      }
      break;
    case "evidence":
      if (!isNonEmpty(record.claimId)) issues.push(issue("claimId", "required", "evidence must reference a claim"));
      if (!isNonEmpty(record.sourceId)) issues.push(issue("sourceId", "required", "evidence must reference a source"));
      if (!EVIDENCE_RELATIONSHIPS.includes(record.relationship)) {
        issues.push(issue("relationship", "invalid_relationship", "evidence relationship is not recognized"));
      }
      if (!isNonEmpty(record.excerpt)) issues.push(issue("excerpt", "required", "evidence excerpt or description is required"));
      if (!isOptionalString(record.locator)) issues.push(issue("locator", "invalid_type", "locator must be a string"));
      break;
    case "chronology_event":
      if (!isIsoDate(record.occurredAt)) issues.push(issue("occurredAt", "invalid_date", "occurredAt must be a valid date"));
      if (!isNonEmpty(record.summary)) issues.push(issue("summary", "required", "chronology summary is required"));
      if (record.sourceIds !== undefined && !uniqueStrings(record.sourceIds)) {
        issues.push(issue("sourceIds", "invalid_references", "sourceIds must be unique non-empty strings"));
      }
      if (record.claimIds !== undefined && !uniqueStrings(record.claimIds)) {
        issues.push(issue("claimIds", "invalid_references", "claimIds must be unique non-empty strings"));
      }
      break;
    case "entity":
      if (!isNonEmpty(record.canonicalName)) {
        issues.push(issue("canonicalName", "required", "entity canonicalName is required"));
      }
      if (!isNonEmpty(record.entityType)) issues.push(issue("entityType", "required", "entityType is required"));
      if (record.aliases !== undefined && !uniqueStrings(record.aliases)) {
        issues.push(issue("aliases", "invalid_aliases", "aliases must be unique non-empty strings"));
      }
      break;
    case "task":
      if (!isNonEmpty(record.summary)) issues.push(issue("summary", "required", "task summary is required"));
      if (!TASK_STATUSES.includes(record.status)) {
        issues.push(issue("status", "invalid_status", "task status is not recognized"));
      }
      if (record.assigneeId !== undefined && !isOptionalString(record.assigneeId)) {
        issues.push(issue("assigneeId", "invalid_type", "assigneeId must be a string"));
      }
      if (record.dueAt !== undefined && record.dueAt !== null && !isIsoDate(record.dueAt)) {
        issues.push(issue("dueAt", "invalid_date", "dueAt must be a valid date"));
      }
      if (record.relatedRecordIds !== undefined && !uniqueStrings(record.relatedRecordIds)) {
        issues.push(issue("relatedRecordIds", "invalid_references", "relatedRecordIds must be unique non-empty strings"));
      }
      break;
    default:
      issues.push(issue("type", "unknown_type", "research record type is not recognized"));
  }
}

/**
 * Return a structured validation result. Unknown fields are rejected so that
 * sensitive or unreviewed data cannot silently drift into shared contracts.
 */
export function validateResearchRecord(record) {
  const issues = [];
  if (!isObject(record)) {
    return { valid: false, issues: [issue("$", "invalid_record", "record must be an object")] };
  }

  const allowed = new Set([
    "type", "id", "workspaceId", "investigationId", "title", "description",
    "createdAt", "updatedAt", "createdBy", "updatedBy", "revision",
    "referenceCode", "status", "sourceType", "url", "accessedAt", "publishedAt",
    "text", "assessment", "claimId", "sourceId", "relationship", "excerpt", "locator",
    "occurredAt", "summary", "sourceIds", "claimIds", "canonicalName", "entityType",
    "aliases", "assigneeId", "dueAt", "relatedRecordIds",
  ]);
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) issues.push(issue(key, "unknown_field", `field ${key} is not part of the research record contract`));
  }

  if (!RESEARCH_RECORD_TYPES.includes(record.type)) {
    issues.push(issue("type", "unknown_type", "research record type is not recognized"));
  } else {
    validateBase(record, issues);
    validateRecordFields(record, issues);
  }

  return { valid: issues.length === 0, issues };
}

export function assertResearchRecord(record) {
  const result = validateResearchRecord(record);
  if (!result.valid) {
    const error = new TypeError("Invalid CASEFILE research record");
    error.code = "INVALID_RESEARCH_RECORD";
    error.issues = result.issues;
    throw error;
  }
  return Object.freeze(structuredClone(record));
}
