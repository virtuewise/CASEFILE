/**
 * PostgreSQL adapter for CASEFILE private research records.
 * A node-postgres-compatible Pool is injected; no driver dependency is imposed
 * on contract-only consumers. Every call uses a transaction-local actor.
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RECORD_TYPES = new Set(["investigation", "source", "claim", "evidence", "chronology_event", "entity", "task"]);

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function assertUuid(value, field) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw fail("INVALID_DATABASE_ID", field + " must be a UUID");
  }
}

function assertScope(input) {
  assertUuid(input.workspaceId, "workspaceId");
  assertUuid(input.actorId, "actorId");
  if (typeof input.investigationId !== "string" || !input.investigationId.trim()) {
    throw fail("INVALID_INPUT", "investigationId must be a non-empty string");
  }
}

function decodeCursor(cursor) {
  if (cursor === null || cursor === undefined) return null;
  if (typeof cursor !== "string" || cursor.length > 1024) throw fail("INVALID_CURSOR", "Pagination cursor is invalid");
  try {
    const value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (!value || typeof value.updatedAt !== "string" || Number.isNaN(Date.parse(value.updatedAt))
      || typeof value.recordId !== "string" || !value.recordId) throw new Error("invalid cursor");
    return value;
  } catch {
    throw fail("INVALID_CURSOR", "Pagination cursor is invalid");
  }
}

function encodeCursor(row) {
  return Buffer.from(JSON.stringify({
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : new Date(row.updated_at).toISOString(),
    recordId: row.record_id,
  })).toString("base64url");
}

function recordFromRow(row) {
  if (!row) return null;
  const payload = typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw fail("INVALID_DATABASE_RECORD", "Database returned an invalid research record payload");
  }
  return payload;
}

function normalizeError(error) {
  if (error?.code === "23505") return fail("DUPLICATE_ID", "Research record already exists");
  if (error?.code === "42501") return fail("FORBIDDEN", "Database policy rejected the operation");
  if (error?.code === "23514") return fail("INVALID_DATABASE_RECORD", "Database constraints rejected the research record");
  if (error?.code === "23503") return fail("INVALID_REFERENCE", "A required workspace or related record does not exist");
  if (error?.code === "22P02") return fail("INVALID_DATABASE_ID", "A database identifier has an invalid format");
  if (error?.code === "40001" || error?.code === "40P01") {
    return fail("TRANSACTION_RETRY_REQUIRED", "Database transaction must be retried");
  }
  return error;
}

function insertAuditEvent(client, event, workspaceId, actorId) {
  if (!event || event.workspaceId !== workspaceId || event.actorId !== actorId
    || typeof event.id !== "string" || typeof event.requestId !== "string"
    || typeof event.action !== "string" || typeof event.resourceType !== "string"
    || typeof event.resourceId !== "string" || typeof event.occurredAt !== "string") {
    throw fail("INVALID_AUDIT_EVENT", "Audit event must have verified tenant, actor and request attribution");
  }
  return client.query(
    "INSERT INTO casefile_audit_events " +
    "(id, workspace_id, actor_id, action, resource_type, resource_id, occurred_at, request_id, summary, metadata) " +
    "VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7::timestamptz, $8, $9, $10::jsonb)",
    [event.id, workspaceId, actorId, event.action, event.resourceType, event.resourceId,
      event.occurredAt, event.requestId, event.summary ?? null, JSON.stringify(event.metadata ?? {})],
  );
}

async function inActorTransaction(pool, actorId, operation) {
  assertUuid(actorId, "actorId");
  const client = await pool.connect();
  let began = false;
  let releaseError;
  try {
    await client.query("BEGIN");
    began = true;
    await client.query("SELECT set_config('casefile.actor_id', $1, true)", [actorId]);
    const result = await operation(client);
    await client.query("COMMIT");
    began = false;
    return result;
  } catch (error) {
    if (began) {
      try { await client.query("ROLLBACK"); } catch (rollbackError) { releaseError = rollbackError; }
    }
    throw normalizeError(error);
  } finally {
    client.release(releaseError);
  }
}

/**
 * Required pool contract: connect() returns a client with query(text, values)
 * and release(). The pool role must be non-owner and must not BYPASSRLS.
 */
export function createPostgresResearchAdapter({ pool } = {}) {
  if (!pool || typeof pool.connect !== "function") {
    throw new TypeError("A node-postgres-compatible pool is required");
  }

  return Object.freeze({
    async insert({ workspaceId, investigationId, actorId, record, auditEvent }) {
      assertScope({ workspaceId, investigationId, actorId });
      if (!auditEvent) throw fail("AUDIT_EVENT_REQUIRED", "Research mutations require an audit event");
      if (!record || !RECORD_TYPES.has(record.type) || record.workspaceId !== workspaceId
        || record.investigationId !== investigationId || typeof record.id !== "string" || !record.id.trim()) {
        throw fail("INVALID_INPUT", "Research record does not match the requested tenant scope");
      }
      return inActorTransaction(pool, actorId, async (client) => {
        const result = await client.query(
          "INSERT INTO casefile_research_records " +
          "(workspace_id, investigation_id, record_id, record_type, revision, payload, created_at, updated_at) " +
          "VALUES ($1::uuid, $2, $3, $4, $5, $6::jsonb, $7::timestamptz, $8::timestamptz) RETURNING payload",
          [workspaceId, investigationId, record.id, record.type, record.revision,
            JSON.stringify(record), record.createdAt, record.updatedAt],
        );
        await insertAuditEvent(client, auditEvent, workspaceId, actorId);
        return recordFromRow(result.rows[0]);
      });
    },

    async findById({ workspaceId, investigationId, id, type, actorId }) {
      assertScope({ workspaceId, investigationId, actorId });
      if (!RECORD_TYPES.has(type)) throw fail("INVALID_RECORD_TYPE", "Unsupported research record type");
      if (typeof id !== "string" || !id.trim()) throw fail("INVALID_INPUT", "id must be a non-empty string");
      return inActorTransaction(pool, actorId, async (client) => {
        const result = await client.query(
          "SELECT payload FROM casefile_research_records " +
          "WHERE workspace_id = $1::uuid AND investigation_id = $2 AND record_id = $3 AND record_type = $4 LIMIT 1",
          [workspaceId, investigationId, id, type],
        );
        return recordFromRow(result.rows[0]);
      });
    },

    async list({ workspaceId, investigationId, type, limit, cursor, actorId }) {
      assertScope({ workspaceId, investigationId, actorId });
      if (!RECORD_TYPES.has(type)) throw fail("INVALID_RECORD_TYPE", "Unsupported research record type");
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw fail("INVALID_LIMIT", "limit must be between 1 and 100");
      const position = decodeCursor(cursor);
      return inActorTransaction(pool, actorId, async (client) => {
        const result = await client.query(
          "SELECT payload, record_id, updated_at::text AS updated_at FROM casefile_research_records " +
          "WHERE workspace_id = $1::uuid AND investigation_id = $2 AND record_type = $3 " +
          "AND ($4::timestamptz IS NULL OR updated_at < $4::timestamptz " +
          "OR (updated_at = $4::timestamptz AND record_id > $5)) " +
          "ORDER BY updated_at DESC, record_id ASC LIMIT $6",
          [workspaceId, investigationId, type, position?.updatedAt ?? null, position?.recordId ?? null, limit + 1],
        );
        const hasMore = result.rows.length > limit;
        const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
        return { items: rows.map(recordFromRow), nextCursor: hasMore ? encodeCursor(rows.at(-1)) : null };
      });
    },

    async update({ workspaceId, investigationId, id, type, expectedRevision, patch, updatedBy, actorId, auditEvent }) {
      assertScope({ workspaceId, investigationId, actorId });
      if (!auditEvent) throw fail("AUDIT_EVENT_REQUIRED", "Research mutations require an audit event");
      if (updatedBy !== actorId) throw fail("ACTOR_MISMATCH", "updatedBy must match the verified actor");
      if (!RECORD_TYPES.has(type)) throw fail("INVALID_RECORD_TYPE", "Unsupported research record type");
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw fail("INVALID_REVISION", "expectedRevision must be a positive integer");
      if (typeof id !== "string" || !id.trim() || !patch || typeof patch !== "object" || Array.isArray(patch)) {
        throw fail("INVALID_INPUT", "Update identity and patch are required");
      }
      const immutable = ["id", "type", "workspaceId", "investigationId", "createdAt", "updatedAt", "createdBy", "updatedBy", "revision"];
      if (immutable.some((key) => Object.hasOwn(patch, key))) throw fail("IMMUTABLE_FIELD", "Patch contains an immutable research record field");
      return inActorTransaction(pool, actorId, async (client) => {
        const result = await client.query(
          "WITH stamp AS (SELECT clock_timestamp() AS at) " +
          "UPDATE casefile_research_records AS records " +
          "SET revision = records.revision + 1, updated_at = stamp.at, " +
          "payload = records.payload || $6::jsonb || jsonb_build_object(" +
          "'updatedAt', to_jsonb(stamp.at), 'updatedBy', $7::text, 'revision', records.revision + 1) " +
          "FROM stamp WHERE records.workspace_id = $1::uuid AND records.investigation_id = $2 " +
          "AND records.record_id = $3 AND records.record_type = $4 AND records.revision = $5 " +
          "RETURNING records.payload",
          [workspaceId, investigationId, id, type, expectedRevision, JSON.stringify(patch), actorId],
        );
        if (result.rows.length === 1) {
          if (auditEvent) await insertAuditEvent(client, auditEvent, workspaceId, actorId);
          return recordFromRow(result.rows[0]);
        }
        const current = await client.query(
          "SELECT revision FROM casefile_research_records WHERE workspace_id = $1::uuid " +
          "AND investigation_id = $2 AND record_id = $3 AND record_type = $4 LIMIT 1",
          [workspaceId, investigationId, id, type],
        );
        if (current.rows.length === 0) return null;
        throw fail("REVISION_CONFLICT", "Research record changed since it was read");
      });
    },
  });
}
