import { randomUUID } from "node:crypto";

function sendJson(res, status, payload) {
  return res.set({
    "cache-control": "private, no-store, max-age=0",
    "content-type": "application/json; charset=utf-8",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  }).status(status).json(payload);
}

function publicError(error, notFoundCode = "investigation_not_found") {
  if (error?.code === "FORBIDDEN") return { status: 403, code: "forbidden" };
  if (error?.code === "RESOURCE_NOT_FOUND") return { status: 404, code: notFoundCode };
  if (error?.code === "INVALID_REFERENCE") return { status: 400, code: "invalid_reference" };
  if (["INVALID_INPUT", "INVALID_LIMIT", "INVALID_CURSOR", "INVALID_RESEARCH_RECORD", "INVALID_PATCH", "INVALID_REVISION", "IMMUTABLE_FIELD", "INVALID_RECORD_TYPE"].includes(error?.code)) {
    return { status: 400, code: notFoundCode === "record_not_found" ? "invalid_research_record" : "invalid_investigation" };
  }
  if (["DUPLICATE_ID", "REVISION_CONFLICT"].includes(error?.code)) {
    return { status: 409, code: error.code.toLowerCase() };
  }
  return { status: 503, code: "research_service_unavailable" };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const RECORD_TYPE_SLUGS = Object.freeze({
  sources: Object.freeze({
    type: "source",
    read: "source.read",
    create: "source.create",
    update: "source.update",
    fields: Object.freeze(["title", "description", "sourceType", "url", "accessedAt", "publishedAt"]),
  }),
  claims: Object.freeze({
    type: "claim",
    read: "claim.read",
    create: "claim.create",
    update: "claim.update",
    fields: Object.freeze(["title", "description", "text", "assessment"]),
  }),
  evidence: Object.freeze({
    type: "evidence",
    read: "claim.read",
    create: "claim.create",
    update: "claim.update",
    fields: Object.freeze(["title", "description", "claimId", "sourceId", "relationship", "excerpt", "locator"]),
  }),
  "chronology-events": Object.freeze({
    type: "chronology_event",
    read: "chronology.read",
    create: "chronology.update",
    update: "chronology.update",
    fields: Object.freeze(["title", "description", "occurredAt", "summary", "sourceIds", "claimIds"]),
  }),
  entities: Object.freeze({
    type: "entity",
    read: "entity.read",
    create: "entity.update",
    update: "entity.update",
    fields: Object.freeze(["title", "description", "canonicalName", "entityType", "aliases"]),
  }),
  tasks: Object.freeze({
    type: "task",
    read: "task.read",
    create: "task.create",
    update: "task.update",
    fields: Object.freeze(["title", "description", "summary", "status", "assigneeId", "dueAt", "relatedRecordIds"]),
  }),
});

function lookupRecordSpec(slug) {
  if (typeof slug !== "string" || !Object.hasOwn(RECORD_TYPE_SLUGS, slug)) return null;
  return RECORD_TYPE_SLUGS[slug];
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseLimit(value) {
  if (value === undefined) return 50;
  if (typeof value !== "string" || !/^(?:[1-9]|[1-9][0-9]|100)$/.test(value)) return null;
  return Number(value);
}

function pickAllowed(input, allowedFields) {
  const result = {};
  for (const field of allowedFields) {
    if (Object.hasOwn(input, field)) result[field] = input[field];
  }
  return result;
}

export function createResearchHandlers({ repository, resolveWorkspaceRequest } = {}) {
  if (!repository || typeof repository.listInvestigations !== "function"
    || typeof repository.create !== "function" || typeof repository.get !== "function"
    || typeof repository.list !== "function" || typeof repository.update !== "function") {
    throw new TypeError("A CASEFILE research repository is required");
  }
  if (typeof resolveWorkspaceRequest !== "function") {
    throw new TypeError("A trusted workspace request resolver is required");
  }

  return Object.freeze({
    async list(req, res) {
      const limit = parseLimit(req.query.limit);
      if (limit === null) return sendJson(res, 400, { error: "invalid_limit" });
      const cursor = req.query.cursor ?? null;
      if (cursor !== null && (typeof cursor !== "string" || cursor.length > 1024)) {
        return sendJson(res, 400, { error: "invalid_cursor" });
      }
      try {
        const decision = await resolveWorkspaceRequest({
          request: req, workspaceId: req.params.workspaceId, action: "investigation.read",
        });
        if (!decision.ok) return sendJson(res, decision.status, { error: decision.error });
        const page = await repository.listInvestigations({ context: decision.context, limit, cursor });
        return sendJson(res, 200, { data: page });
      } catch (error) {
        const mapped = publicError(error);
        return sendJson(res, mapped.status, { error: mapped.code });
      }
    },

    async create(req, res) {
      const body = req.body;
      if (!isPlainObject(body) || Object.keys(body).some((key) => !["title", "description", "referenceCode"].includes(key))) {
        return sendJson(res, 400, { error: "invalid_investigation" });
      }
      if (typeof body.title !== "string" || !body.title.trim() || body.title.trim().length > 120) {
        return sendJson(res, 400, { error: "invalid_investigation_title" });
      }
      if (body.description !== undefined && (typeof body.description !== "string" || body.description.length > 5000)) {
        return sendJson(res, 400, { error: "invalid_investigation_description" });
      }
      if (body.referenceCode !== undefined && (typeof body.referenceCode !== "string"
        || !body.referenceCode.trim() || body.referenceCode.trim().length > 32)) {
        return sendJson(res, 400, { error: "invalid_reference_code" });
      }
      try {
        const decision = await resolveWorkspaceRequest({
          request: req, workspaceId: req.params.workspaceId, action: "investigation.create",
        });
        if (!decision.ok) return sendJson(res, decision.status, { error: decision.error });
        const id = randomUUID();
        const now = new Date().toISOString();
        const record = await repository.create({
          context: decision.context,
          record: {
            type: "investigation",
            id,
            investigationId: id,
            title: body.title.trim(),
            description: body.description?.trim() ?? "",
            referenceCode: body.referenceCode?.trim() || "CF-" + new Date().getUTCFullYear() + "-" + id.slice(0, 8).toUpperCase(),
            status: "draft",
            createdAt: now,
            updatedAt: now,
            revision: 1,
          },
        });
        return sendJson(res, 201, { data: record });
      } catch (error) {
        const mapped = publicError(error);
        return sendJson(res, mapped.status, { error: mapped.code });
      }
    },

    async get(req, res) {
      if (!UUID.test(req.params.investigationId)) {
        return sendJson(res, 400, { error: "invalid_investigation_id" });
      }
      try {
        const decision = await resolveWorkspaceRequest({
          request: req, workspaceId: req.params.workspaceId, action: "investigation.read",
        });
        if (!decision.ok) return sendJson(res, decision.status, { error: decision.error });
        const record = await repository.get({
          context: decision.context,
          investigationId: req.params.investigationId,
          id: req.params.investigationId,
          type: "investigation",
        });
        return sendJson(res, 200, { data: record });
      } catch (error) {
        const mapped = publicError(error);
        return sendJson(res, mapped.status, { error: mapped.code });
      }
    },

    async listRecords(req, res) {
      const { workspaceId, investigationId, recordType } = req.params;
      const spec = lookupRecordSpec(recordType);
      if (!spec) return sendJson(res, 400, { error: "invalid_record_type" });
      if (!UUID.test(workspaceId) || !UUID.test(investigationId)) {
        return sendJson(res, 400, { error: "invalid_investigation_id" });
      }
      const limit = parseLimit(req.query.limit);
      if (limit === null) return sendJson(res, 400, { error: "invalid_limit" });
      const cursor = req.query.cursor ?? null;
      if (cursor !== null && (typeof cursor !== "string" || cursor.length > 1024)) {
        return sendJson(res, 400, { error: "invalid_cursor" });
      }
      try {
        const decision = await resolveWorkspaceRequest({
          request: req, workspaceId, action: spec.read,
        });
        if (!decision.ok) return sendJson(res, decision.status, { error: decision.error });
        const page = await repository.list({
          context: decision.context,
          investigationId,
          type: spec.type,
          limit,
          cursor,
        });
        return sendJson(res, 200, { data: page });
      } catch (error) {
        const mapped = publicError(error, "record_not_found");
        return sendJson(res, mapped.status, { error: mapped.code });
      }
    },

    async createRecord(req, res) {
      const { workspaceId, investigationId, recordType } = req.params;
      const spec = lookupRecordSpec(recordType);
      if (!spec) return sendJson(res, 400, { error: "invalid_record_type" });
      if (!UUID.test(workspaceId) || !UUID.test(investigationId)) {
        return sendJson(res, 400, { error: "invalid_investigation_id" });
      }
      const body = req.body;
      if (!isPlainObject(body) || Object.keys(body).some((key) => !spec.fields.includes(key))) {
        return sendJson(res, 400, { error: "invalid_research_record" });
      }
      try {
        const decision = await resolveWorkspaceRequest({
          request: req, workspaceId, action: spec.create,
        });
        if (!decision.ok) return sendJson(res, decision.status, { error: decision.error });
        await repository.get({
          context: decision.context,
          investigationId,
          id: investigationId,
          type: "investigation",
        });
        const id = randomUUID();
        const now = new Date().toISOString();
        const fields = pickAllowed(body, spec.fields);
        const record = await repository.create({
          context: decision.context,
          record: {
            ...fields,
            type: spec.type,
            id,
            investigationId,
            createdAt: now,
            updatedAt: now,
            revision: 1,
          },
        });
        return sendJson(res, 201, { data: record });
      } catch (error) {
        const mapped = publicError(error, "record_not_found");
        return sendJson(res, mapped.status, { error: mapped.code });
      }
    },

    async updateRecord(req, res) {
      const { workspaceId, investigationId, recordType, recordId } = req.params;
      const spec = lookupRecordSpec(recordType);
      if (!spec) return sendJson(res, 400, { error: "invalid_record_type" });
      if (!UUID.test(workspaceId) || !UUID.test(investigationId) || !UUID.test(recordId)) {
        return sendJson(res, 400, { error: "invalid_record_scope" });
      }
      const body = req.body;
      if (!isPlainObject(body)
        || Object.keys(body).some((key) => !["expectedRevision", "patch"].includes(key))
        || !Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 1
        || !isPlainObject(body.patch)
        || Object.keys(body.patch).length === 0
        || Object.keys(body.patch).some((key) => !spec.fields.includes(key))) {
        return sendJson(res, 400, { error: "invalid_research_record" });
      }
      try {
        const decision = await resolveWorkspaceRequest({
          request: req, workspaceId, action: spec.update,
        });
        if (!decision.ok) return sendJson(res, decision.status, { error: decision.error });
        const saved = await repository.update({
          context: decision.context,
          investigationId,
          id: recordId,
          type: spec.type,
          expectedRevision: body.expectedRevision,
          patch: pickAllowed(body.patch, spec.fields),
        });
        return sendJson(res, 200, { data: saved });
      } catch (error) {
        const mapped = publicError(error, "record_not_found");
        return sendJson(res, mapped.status, { error: mapped.code });
      }
    },
  });
}
