/**
 * Provider-neutral private research repository boundary.
 *
 * Adapters must enforce workspaceId and investigationId in every database
 * predicate, use parameterized queries, and apply database row-level security.
 * This wrapper is defence in depth, not a substitute for database isolation.
 */
import { randomUUID } from "node:crypto";
import { authorizeWorkspaceAction } from "../security/authorization.mjs";
import { isTrustedWorkspaceContext } from "../security/request-context.mjs";
import { assertResearchRecord } from "./records.mjs";

const clone = (value) => structuredClone(value);

function fail(code, message, details = undefined) {
  const error = new Error(message);
  error.code = code;
  if (details !== undefined) error.details = details;
  return error;
}

function contextFor(context, action) {
  if (!isTrustedWorkspaceContext(context)) {
    throw fail("INVALID_REQUEST_CONTEXT", "A trusted workspace request context is required");
  }

  const membership = {
    userId: context.actorId,
    workspaceId: context.workspaceId,
    role: context.role,
    status: "active",
  };
  const decision = authorizeWorkspaceAction({
    actor: { authenticated: true, userId: context.actorId },
    membership,
    workspaceId: context.workspaceId,
    action,
  });
  if (!decision.allowed) throw fail("FORBIDDEN", "Workspace role cannot perform this research action");
  return { actorId: context.actorId, workspaceId: context.workspaceId, requestId: context.requestId };
}

function assertScope(record, workspaceId, investigationId) {
  if (!record || record.workspaceId !== workspaceId || record.investigationId !== investigationId) {
    throw fail("RESOURCE_NOT_FOUND", "Research record was not found in this workspace");
  }
  return record;
}

function validateId(value, label) {
  if (typeof value !== "string" || !value.trim()) {
    throw fail("INVALID_INPUT", `${label} must be a non-empty string`);
  }
}

async function assertReference(adapter, scope, investigationId, id, type, field) {
  const record = await adapter.findById({
    workspaceId: scope.workspaceId, investigationId, id, type, actorId: scope.actorId,
  });
  if (!record || record.id !== id || record.type !== type
    || record.workspaceId !== scope.workspaceId || record.investigationId !== investigationId) {
    throw fail("INVALID_REFERENCE", `${field} must reference an existing ${type} in this investigation`, {
      field, targetType: type,
    });
  }
}

async function assertReferences(adapter, scope, record) {
  const references = [];
  if (record.type === "evidence") {
    references.push(["claimId", record.claimId, "claim"], ["sourceId", record.sourceId, "source"]);
  } else if (record.type === "chronology_event") {
    for (const id of record.sourceIds ?? []) references.push(["sourceIds", id, "source"]);
    for (const id of record.claimIds ?? []) references.push(["claimIds", id, "claim"]);
  }

  for (const [field, id, type] of references) {
    await assertReference(adapter, scope, record.investigationId, id, type, field);
  }
}

const ACTIONS = Object.freeze({
  investigation: { read: "investigation.read", create: "investigation.create", update: "investigation.update" },
  source: { read: "source.read", create: "source.create", update: "source.update" },
  claim: { read: "claim.read", create: "claim.create", update: "claim.update" },
  evidence: { read: "claim.read", create: "claim.create", update: "claim.update" },
  chronology_event: { read: "chronology.read", create: "chronology.update", update: "chronology.update" },
  entity: { read: "entity.read", create: "entity.update", update: "entity.update" },
  task: { read: "task.read", create: "task.create", update: "task.update" },
});

/**
 * Adapter contract:
 * insert({ workspaceId, investigationId, actorId, record })
 * findById({ workspaceId, investigationId, id, type, actorId })
 * list({ workspaceId, investigationId, type, limit, cursor, actorId })
 * update({ workspaceId, investigationId, id, type, expectedRevision, patch, updatedBy, actorId })
 *
 * actorId is always taken from the verified request context. PostgreSQL
 * adapters must install it transaction-locally before issuing tenant queries.
 *
 * All methods are required to scope storage operations by workspace and
 * investigation. update must be atomic and compare expectedRevision.
 */
export function createResearchRepository({ adapter } = {}) {
  const methods = ["insert", "findById", "list", "update"];
  if (!adapter || methods.some((method) => typeof adapter[method] !== "function")) {
    throw new TypeError("Research repository adapter must implement insert, findById, list and update");
  }

  return Object.freeze({
    async create({ context, record } = {}) {
      const type = record?.type;
      if (!ACTIONS[type]) throw fail("INVALID_RECORD_TYPE", "Unsupported research record type");
      const scope = contextFor(context, ACTIONS[type].create);
      const candidate = {
        ...record,
        workspaceId: scope.workspaceId,
        createdBy: scope.actorId,
        updatedBy: scope.actorId,
      };
      assertResearchRecord(candidate);
      if (candidate.type === "investigation" && candidate.investigationId !== candidate.id) {
        throw fail("INVALID_INVESTIGATION_SCOPE", "An investigation record must use its own ID as investigationId");
      }
      if (candidate.type !== "investigation") validateId(candidate.investigationId, "investigationId");
      if (candidate.type !== "investigation") await assertReferences(adapter, scope, candidate);
      const auditEvent = {
        id: randomUUID(), workspaceId: scope.workspaceId, actorId: scope.actorId,
        action: "research_record.created", resourceType: "research_record", resourceId: candidate.id,
        occurredAt: new Date().toISOString(), requestId: scope.requestId,
        summary: "Research record created", metadata: { recordType: candidate.type, revision: candidate.revision },
      };
      const saved = await adapter.insert({
        workspaceId: scope.workspaceId,
        investigationId: candidate.investigationId,
        actorId: scope.actorId,
        record: clone(candidate),
        auditEvent,
      });
      assertScope(saved, scope.workspaceId, candidate.investigationId);
      assertResearchRecord(saved);
      return clone(saved);
    },

    async get({ context, investigationId, id, type } = {}) {
      if (!ACTIONS[type]) throw fail("INVALID_RECORD_TYPE", "Unsupported research record type");
      const scope = contextFor(context, ACTIONS[type].read);
      validateId(investigationId, "investigationId");
      validateId(id, "id");
      const record = await adapter.findById({
        workspaceId: scope.workspaceId, investigationId, id, type, actorId: scope.actorId,
      });
      assertScope(record, scope.workspaceId, investigationId);
      if (record.type !== type) throw fail("RESOURCE_NOT_FOUND", "Research record was not found in this workspace");
      assertResearchRecord(record);
      return clone(record);
    },

    async list({ context, investigationId, type, limit = 50, cursor = null } = {}) {
      if (!ACTIONS[type]) throw fail("INVALID_RECORD_TYPE", "Unsupported research record type");
      const scope = contextFor(context, ACTIONS[type].read);
      validateId(investigationId, "investigationId");
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        throw fail("INVALID_LIMIT", "limit must be an integer between 1 and 100");
      }
      const page = await adapter.list({
        workspaceId: scope.workspaceId, investigationId, type, limit, cursor, actorId: scope.actorId,
      });
      if (!page || !Array.isArray(page.items)) throw fail("INVALID_ADAPTER_RESPONSE", "Repository adapter returned an invalid page");
      const items = page.items.map((record) => {
        assertScope(record, scope.workspaceId, investigationId);
        if (record.type !== type) throw fail("INVALID_ADAPTER_RESPONSE", "Repository adapter returned a mismatched record type");
        assertResearchRecord(record);
        return clone(record);
      });
      return Object.freeze({ items, nextCursor: page.nextCursor ?? null });
    },

    async update({ context, investigationId, id, type, expectedRevision, patch } = {}) {
      if (!ACTIONS[type]) throw fail("INVALID_RECORD_TYPE", "Unsupported research record type");
      const scope = contextFor(context, ACTIONS[type].update);
      validateId(investigationId, "investigationId");
      validateId(id, "id");
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
        throw fail("INVALID_REVISION", "expectedRevision must be a positive safe integer");
      }
      if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
        throw fail("INVALID_PATCH", "patch must be an object");
      }
      const forbidden = ["id", "type", "workspaceId", "investigationId", "createdAt", "updatedAt", "createdBy", "revision", "updatedBy"];
      if (forbidden.some((key) => Object.hasOwn(patch, key))) {
        throw fail("IMMUTABLE_FIELD", "Patch attempts to change an immutable record field");
      }

      const current = await adapter.findById({ workspaceId: scope.workspaceId, investigationId, id, type, actorId: scope.actorId });
      assertScope(current, scope.workspaceId, investigationId);
      if (current.type !== type) throw fail("RESOURCE_NOT_FOUND", "Research record was not found in this workspace");
      const candidate = {
        ...current, ...patch, updatedBy: scope.actorId, revision: expectedRevision + 1,
      };
      assertResearchRecord(candidate);
      if (candidate.type !== "investigation") await assertReferences(adapter, scope, candidate);

      const auditEvent = {
        id: randomUUID(), workspaceId: scope.workspaceId, actorId: scope.actorId,
        action: "research_record.updated", resourceType: "research_record", resourceId: id,
        occurredAt: new Date().toISOString(), requestId: scope.requestId,
        summary: "Research record updated", metadata: { recordType: type, revision: expectedRevision + 1 },
      };
      const saved = await adapter.update({
        workspaceId: scope.workspaceId,
        investigationId,
        id,
        type,
        expectedRevision,
        patch: clone(patch),
        updatedBy: scope.actorId,
        actorId: scope.actorId,
        auditEvent,
      });
      assertScope(saved, scope.workspaceId, investigationId);
      if (saved.type !== type || saved.revision !== expectedRevision + 1) {
        throw fail("INVALID_ADAPTER_RESPONSE", "Repository adapter did not return the expected updated record");
      }
      assertResearchRecord(saved);
      return clone(saved);
    },
  });
}
