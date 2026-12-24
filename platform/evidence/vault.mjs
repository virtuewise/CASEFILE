/**
 * CASEFILE private evidence-vault application boundary.
 *
 * This is a provider-neutral service core, not a storage, database, malware
 * scanner, identity provider, or production API. Production adapters must
 * enforce tenant predicates, immutable object writes, encryption, atomic
 * metadata/audit transactions, backup and restore guarantees.
 */
import { createHash, randomUUID } from "node:crypto";
import { authorizeWorkspaceAction } from "../security/authorization.mjs";
import { isTrustedWorkspaceContext } from "../security/request-context.mjs";

const MAX_BYTES_DEFAULT = 25 * 1024 * 1024;
const MAX_BYTES_HARD = 100 * 1024 * 1024;
const CLASSIFICATIONS = new Set(["public", "internal", "restricted", "confidential", "highly-restricted"]);
const ACQUISITION_METHODS = new Set([
  "manual-upload", "public-web", "official-api", "public-records-request",
  "archive-export", "other-documented",
]);
const clone = (value) => structuredClone(value);
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function requireText(value, field, max = 256) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw fail("INVALID_INPUT", `${field} must be a non-empty string of at most ${max} characters`);
  }
  return value.trim();
}

function requireIsoDate(value, field) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))
    || new Date(value).toISOString() !== value) {
    throw fail("INVALID_INPUT", `${field} must be a canonical ISO timestamp`);
  }
  return value;
}

function requireRequestId(value) {
  return requireText(value, "requestId", 160);
}

function safeFilename(value) {
  if (value === undefined || value === null || value === "") return undefined;
  const name = String(value).replace(/\\/g, "/").split("/").pop()
    .replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!name || name.length > 255 || name === "." || name === "..") {
    throw fail("INVALID_FILENAME", "Original filename is invalid");
  }
  return name;
}

function bytesFrom(value, maxBytes) {
  if (!(value instanceof Uint8Array) || value.byteLength === 0) {
    throw fail("INVALID_ARTIFACT", "Artifact must be a non-empty Uint8Array");
  }
  if (value.byteLength > maxBytes) throw fail("ARTIFACT_TOO_LARGE", "Artifact exceeds the configured size limit");
  return Buffer.from(value);
}

function sniffMediaType(bytes) {
  if (bytes.length >= 5 && bytes.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 6 && ["GIF87a", "GIF89a"].includes(bytes.subarray(0, 6).toString("ascii"))) return "image/gif";

  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw fail("UNSUPPORTED_MEDIA_TYPE", "Artifact is not a supported document or UTF-8 text file");
  }
  if (text.includes("\u0000") || /[\u0001-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) {
    throw fail("UNSUPPORTED_MEDIA_TYPE", "Binary content is not accepted as plain text");
  }
  try {
    JSON.parse(text);
    return "application/json";
  } catch {
    return text.includes(",") && text.split(/\r?\n/).length > 1 ? "text/csv" : "text/plain";
  }
}

function validateAcquisition(acquisition, actorId, capturedAt) {
  if (!acquisition || typeof acquisition !== "object" || Array.isArray(acquisition)) {
    throw fail("INVALID_ACQUISITION", "Acquisition provenance is required");
  }
  if (!ACQUISITION_METHODS.has(acquisition.method)) {
    throw fail("INVALID_ACQUISITION", "Acquisition method is unsupported");
  }
  const result = {
    method: acquisition.method,
    capturedAt,
    capturedBy: actorId,
  };
  if (acquisition.sourceUri !== undefined) {
    let url;
    try { url = new URL(requireText(acquisition.sourceUri, "sourceUri", 4096)); } catch {
      throw fail("INVALID_SOURCE_URI", "Source URI must be credential-free HTTPS");
    }
    if (url.protocol !== "https:" || url.username || url.password) {
      throw fail("INVALID_SOURCE_URI", "Source URI must be credential-free HTTPS");
    }
    result.sourceUri = url.toString();
  }
  if (acquisition.sourceAccessedAt !== undefined) {
    result.sourceAccessedAt = requireIsoDate(acquisition.sourceAccessedAt, "sourceAccessedAt");
  }
  for (const field of ["toolName", "toolVersion"]) {
    if (acquisition[field] !== undefined) result[field] = requireText(acquisition[field], field, field === "toolName" ? 120 : 80);
  }
  if (acquisition.notes !== undefined) result.notes = requireText(acquisition.notes, "acquisition.notes", 2000);
  return result;
}

function eventPayload(event) {
  return {
    id: event.id,
    action: event.action,
    actorId: event.actorId,
    occurredAt: event.occurredAt,
    requestId: event.requestId,
    previousEventHash: event.previousEventHash,
    ...(event.summary === undefined ? {} : { summary: event.summary }),
  };
}

function makeCustodyEvent({ action, actorId, occurredAt, requestId, previousEventHash, summary }, idFactory) {
  const event = {
    id: idFactory(),
    action,
    actorId,
    occurredAt,
    requestId,
    previousEventHash,
    ...(summary === undefined ? {} : { summary }),
  };
  return { ...event, eventHash: sha256(JSON.stringify(eventPayload(event))) };
}

export function verifyCustodyChain(events) {
  if (!Array.isArray(events) || events.length === 0) return false;
  let previousEventHash = null;
  const ids = new Set();
  for (const event of events) {
    if (!event || typeof event !== "object" || ids.has(event.id)
      || event.previousEventHash !== previousEventHash
      || typeof event.eventHash !== "string"
      || sha256(JSON.stringify(eventPayload(event))) !== event.eventHash) return false;
    ids.add(event.id);
    previousEventHash = event.eventHash;
  }
  return true;
}

function assertRecordScope(record, scope) {
  if (!record || record.workspaceId !== scope.workspaceId
    || record.investigationId !== scope.investigationId
    || record.evidenceId !== scope.evidenceId) {
    throw fail("RESOURCE_NOT_FOUND", "Evidence record was not found in this workspace");
  }
  if (!Number.isSafeInteger(record.recordVersion) || record.recordVersion < 1
    || !record.artifact || typeof record.artifact.storageKey !== "string"
    || !record.artifact.storageKey || !Number.isSafeInteger(record.artifact.byteLength)
    || record.artifact.byteLength < 1
    || record.artifact.digest?.algorithm !== "sha-256"
    || !/^[a-f0-9]{64}$/.test(record.artifact.digest.value)) {
    throw fail("INVALID_ADAPTER_RESPONSE", "Evidence repository returned invalid artifact metadata");
  }
  if (!verifyCustodyChain(record.custodyEvents)) {
    throw fail("CUSTODY_CHAIN_INVALID", "Evidence custody history failed integrity verification");
  }
  return record;
}

function resolveContext(context, action) {
  if (!isTrustedWorkspaceContext(context)) {
    throw fail("INVALID_REQUEST_CONTEXT", "A trusted server request context is required");
  }
  const decision = authorizeWorkspaceAction({
    actor: { authenticated: true, userId: context.actorId },
    membership: {
      userId: context.actorId,
      workspaceId: context.workspaceId,
      role: context.role,
      status: "active",
    },
    workspaceId: context.workspaceId,
    action,
  });
  if (!decision.allowed) throw fail("FORBIDDEN", "Workspace role cannot perform this evidence operation");
  return { actorId: context.actorId, workspaceId: context.workspaceId };
}

function makeAuditEvent({ action, scope, investigationId, evidenceId, occurredAt, requestId, details = {} }) {
  return {
    id: randomUUID(),
    workspaceId: scope.workspaceId,
    actorId: scope.actorId,
    action,
    resourceType: "evidence",
    resourceId: evidenceId,
    occurredAt,
    requestId,
    metadata: details,
  };
}

/**
 * Required adapters:
 * storage.putImmutable({ storageKey, bytes, mediaType, ifAbsent: true })
 * storage.read({ storageKey }) -> Uint8Array
 * storage.delete({ storageKey }) -> cleanup only
 * scanner.scan({ bytes, mediaType, sha256 }) -> { status: "clean" }
 * repository.commitCapture({ record, auditEvent }) -> atomic metadata + audit commit
 * repository.getRecord({ workspaceId, investigationId, evidenceId })
 * repository.appendCustodyEvent({ workspaceId, investigationId, evidenceId,
 *   expectedRecordVersion, recordVersion, event, auditEvent }) -> atomic append
 * repository.recordIntegrityFailure({ auditEvent }) -> append-only audit
 *
 * Database adapters MUST enforce workspaceId and investigationId in predicates
 * and transactions. Object-storage adapters MUST enforce private access,
 * conditional immutable writes, encryption and tenant-scoped deletion.
 */
export function createEvidenceVault({
  storage,
  scanner,
  repository,
  maxBytes = MAX_BYTES_DEFAULT,
  clock = () => new Date(),
  idFactory = randomUUID,
} = {}) {
  if (!storage || typeof storage.putImmutable !== "function"
    || typeof storage.read !== "function" || typeof storage.delete !== "function") {
    throw new TypeError("Private object storage adapter is incomplete");
  }
  if (!scanner || typeof scanner.scan !== "function") {
    throw new TypeError("A malware/content scanner is required; evidence capture fails closed without it");
  }
  const repositoryMethods = [
    "commitCapture", "getRecord", "appendCustodyEvent", "recordIntegrityFailure",
  ];
  if (!repository || repositoryMethods.some((method) => typeof repository[method] !== "function")) {
    throw new TypeError("Evidence repository must implement atomic metadata and audit operations");
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_BYTES_HARD) {
    throw new TypeError("maxBytes must be an integer between 1 byte and 100 MiB");
  }

  const timestamp = () => {
    const value = clock();
    const date = value instanceof Date ? value : new Date(value);
    if (!Number.isFinite(date.getTime())) throw fail("INVALID_CLOCK", "Clock returned an invalid timestamp");
    return date.toISOString();
  };

  async function loadRecord(scope, investigationId, evidenceId) {
    const record = await repository.getRecord({
      workspaceId: scope.workspaceId,
      investigationId,
      evidenceId,
    });
    return assertRecordScope(record, { ...scope, investigationId, evidenceId });
  }

  async function appendEvent(record, scope, action, requestId, summary) {
    const occurredAt = timestamp();
    const previous = record.custodyEvents.at(-1);
    const event = makeCustodyEvent({
      action,
      actorId: scope.actorId,
      occurredAt,
      requestId,
      previousEventHash: previous.eventHash,
      ...(summary ? { summary } : {}),
    }, idFactory);
    const auditEvent = makeAuditEvent({
      action: action === "accessed" ? "evidence.accessed"
        : action === "exported" ? "evidence.exported" : "evidence.integrity_verified",
      scope,
      investigationId: record.investigationId,
      evidenceId: record.evidenceId,
      occurredAt,
      requestId,
      details: { recordVersion: record.recordVersion + 1 },
    });
    const updated = await repository.appendCustodyEvent({
      workspaceId: scope.workspaceId,
      investigationId: record.investigationId,
      evidenceId: record.evidenceId,
      expectedRecordVersion: record.recordVersion,
      recordVersion: record.recordVersion + 1,
      event,
      auditEvent,
    });
    const checked = assertRecordScope(updated, {
      ...scope, investigationId: record.investigationId, evidenceId: record.evidenceId,
    });
    if (checked.recordVersion !== record.recordVersion + 1
      || checked.custodyEvents.length !== record.custodyEvents.length + 1
      || checked.custodyEvents.at(-1).eventHash !== event.eventHash) {
      throw fail("INVALID_ADAPTER_RESPONSE", "Evidence repository did not append exactly one custody event");
    }
    return checked;
  }

  return Object.freeze({
    async capture({
      context, investigationId, evidenceId, bytes, filename, classification = "restricted",
      acquisition, requestId, notes,
    } = {}) {
      const scope = resolveContext(context, "evidence.create");
      requireText(investigationId, "investigationId", 160);
      requireText(evidenceId, "evidenceId", 160);
      requestId = requireRequestId(requestId);
      if (!CLASSIFICATIONS.has(classification)) throw fail("INVALID_CLASSIFICATION", "Evidence classification is unsupported");
      const artifactBytes = bytesFrom(bytes, maxBytes);
      const mediaType = sniffMediaType(artifactBytes);
      const digest = sha256(artifactBytes);
      let scan;
      try {
        scan = await scanner.scan({ bytes: Buffer.from(artifactBytes), mediaType, sha256: digest });
      } catch {
        throw fail("SCANNER_UNAVAILABLE", "Evidence was not stored because the scanner was unavailable");
      }
      if (!scan || scan.status !== "clean") {
        throw fail("SCAN_NOT_CLEAN", "Evidence was not stored because scanning did not return a clean result");
      }

      const capturedAt = timestamp();
      const recordId = idFactory();
      const storageKey = `${scope.workspaceId}/${recordId}`;
      const custodyCaptured = makeCustodyEvent({
        action: "captured",
        actorId: scope.actorId,
        occurredAt: capturedAt,
        requestId,
        previousEventHash: null,
      }, idFactory);
      const custodyHashed = makeCustodyEvent({
        action: "hashed",
        actorId: scope.actorId,
        occurredAt: capturedAt,
        requestId,
        previousEventHash: custodyCaptured.eventHash,
        summary: "SHA-256 digest calculated by CASEFILE",
      }, idFactory);
      const record = {
        id: recordId,
        workspaceId: scope.workspaceId,
        investigationId,
        evidenceId,
        recordVersion: 1,
        createdAt: capturedAt,
        createdBy: scope.actorId,
        classification,
        artifact: {
          storageKey,
          mediaType,
          byteLength: artifactBytes.byteLength,
          digest: { algorithm: "sha-256", value: digest },
          ...(safeFilename(filename) ? { originalFilename: safeFilename(filename) } : {}),
        },
        acquisition: validateAcquisition(acquisition, scope.actorId, capturedAt),
        custodyEvents: [custodyCaptured, custodyHashed],
        ...(notes === undefined ? {} : { notes: requireText(notes, "notes", 4000) }),
      };

      let stored = false;
      let committed = false;
      try {
        await storage.putImmutable({
          storageKey,
          bytes: Buffer.from(artifactBytes),
          mediaType,
          ifAbsent: true,
        });
        stored = true;
        const auditEvent = makeAuditEvent({
          action: "evidence.created",
          scope,
          investigationId,
          evidenceId,
          occurredAt: capturedAt,
          requestId,
          details: { recordVersion: 1, byteLength: artifactBytes.byteLength, digest },
        });
        const saved = await repository.commitCapture({ record: clone(record), auditEvent });
        committed = true;
        const checked = assertRecordScope(saved, { ...scope, investigationId, evidenceId });
        if (checked.id !== record.id || checked.recordVersion !== 1
          || checked.artifact.storageKey !== storageKey
          || checked.artifact.digest.value !== digest) {
          throw fail("INVALID_ADAPTER_RESPONSE", "Evidence repository changed the committed artifact manifest");
        }
        return clone(checked);
      } catch (error) {
        if (stored && !committed && error?.code === "TRANSACTION_ROLLED_BACK") {
          try {
            await storage.delete({ storageKey });
          } catch {
            throw fail("ORPHANED_PRIVATE_OBJECT", "The metadata transaction rolled back but private object cleanup failed; operator reconciliation is required");
          }
          throw error;
        }
        if (stored && !committed) {
          throw fail("CAPTURE_COMMIT_UNKNOWN", "The metadata commit outcome is uncertain; the private object was retained for safe reconciliation");
        }
        throw error;
      }
    },

    async read({ context, investigationId, evidenceId, requestId } = {}) {
      const scope = resolveContext(context, "evidence.read");
      requireRequestId(requestId);
      const record = await loadRecord(scope, requireText(investigationId, "investigationId", 160), requireText(evidenceId, "evidenceId", 160));
      let bytes;
      try {
        bytes = Buffer.from(await storage.read({ storageKey: record.artifact.storageKey }));
      } catch {
        throw fail("ARTIFACT_UNAVAILABLE", "Private evidence object is unavailable");
      }
      if (bytes.byteLength !== record.artifact.byteLength || sha256(bytes) !== record.artifact.digest.value) {
        const occurredAt = timestamp();
        await repository.recordIntegrityFailure({
          auditEvent: makeAuditEvent({
            action: "evidence.integrity_failed",
            scope,
            investigationId,
            evidenceId,
            occurredAt,
            requestId,
            details: { expectedDigest: record.artifact.digest.value, actualDigest: sha256(bytes) },
          }),
        });
        throw fail("INTEGRITY_MISMATCH", "Stored evidence bytes do not match the recorded SHA-256 digest");
      }
      const updated = await appendEvent(record, scope, "accessed", requestId);
      return Object.freeze({
        record: clone(updated),
        bytes: Buffer.from(bytes),
        mediaType: record.artifact.mediaType,
        filename: record.artifact.originalFilename ?? "evidence",
      });
    },

    async verify({ context, investigationId, evidenceId, requestId } = {}) {
      const scope = resolveContext(context, "evidence.integrity.verify");
      requireRequestId(requestId);
      const record = await loadRecord(scope, requireText(investigationId, "investigationId", 160), requireText(evidenceId, "evidenceId", 160));
      let bytes;
      try {
        bytes = Buffer.from(await storage.read({ storageKey: record.artifact.storageKey }));
      } catch {
        throw fail("ARTIFACT_UNAVAILABLE", "Private evidence object is unavailable");
      }
      const actualDigest = sha256(bytes);
      const matches = bytes.byteLength === record.artifact.byteLength && actualDigest === record.artifact.digest.value;
      if (!matches) {
        const occurredAt = timestamp();
        await repository.recordIntegrityFailure({
          auditEvent: makeAuditEvent({
            action: "evidence.integrity_failed",
            scope,
            investigationId,
            evidenceId,
            occurredAt,
            requestId,
            details: { expectedDigest: record.artifact.digest.value, actualDigest },
          }),
        });
        return Object.freeze({ integrity: false, expectedDigest: record.artifact.digest.value, actualDigest });
      }
      const updated = await appendEvent(record, scope, "integrity-verified", requestId, "Stored bytes match recorded SHA-256 digest");
      return Object.freeze({ integrity: true, digest: actualDigest, record: clone(updated) });
    },
  });
}
