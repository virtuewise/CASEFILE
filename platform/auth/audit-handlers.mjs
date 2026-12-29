const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function sendJson(res, status, payload) {
  return res.set({
    "cache-control": "private, no-store, max-age=0",
    "content-type": "application/json; charset=utf-8",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  }).status(status).json(payload);
}

function parseLimit(value) {
  if (value === undefined) return 50;
  if (typeof value !== "string" || !/^(?:[1-9]|[1-9][0-9]|100)$/.test(value)) return null;
  return Number(value);
}

function decodeCursor(cursor) {
  if (cursor === undefined || cursor === null || cursor === "") return null;
  if (typeof cursor !== "string" || cursor.length > 1024) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (!parsed || typeof parsed.occurredAt !== "string" || Number.isNaN(Date.parse(parsed.occurredAt))
      || typeof parsed.id !== "string" || !UUID.test(parsed.id)) {
      return undefined;
    }
    return parsed;
  } catch {
    return undefined;
  }
}

function encodeCursor(row) {
  return Buffer.from(JSON.stringify({
    occurredAt: typeof row.occurred_at === "string" ? row.occurred_at : new Date(row.occurred_at).toISOString(),
    id: row.id,
  })).toString("base64url");
}

function formatRow(row) {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    actorId: row.actor_id ?? null,
    action: row.action,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    occurredAt: typeof row.occurred_at === "string" ? row.occurred_at : new Date(row.occurred_at).toISOString(),
    requestId: row.request_id,
    summary: row.summary ?? null,
    metadata: typeof row.metadata === "string" ? JSON.parse(row.metadata) : (row.metadata ?? {}),
  };
}

export function createAuditHandlers({ pool, resolveWorkspaceRequest } = {}) {
  if (!pool || typeof pool.connect !== "function") {
    throw new TypeError("A node-postgres-compatible pool is required");
  }
  if (typeof resolveWorkspaceRequest !== "function") {
    throw new TypeError("A trusted workspace request resolver is required");
  }

  return Object.freeze({
    async list(req, res) {
      const { workspaceId } = req.params;
      if (typeof workspaceId !== "string" || !UUID.test(workspaceId)) {
        return sendJson(res, 400, { error: "invalid_workspace_id" });
      }
      const limit = parseLimit(req.query?.limit);
      if (limit === null) return sendJson(res, 400, { error: "invalid_limit" });
      const position = decodeCursor(req.query?.cursor);
      if (position === undefined) return sendJson(res, 400, { error: "invalid_cursor" });

      let client;
      try {
        const decision = await resolveWorkspaceRequest({
          request: req,
          workspaceId,
          action: "audit.read",
        });
        if (!decision.ok) return sendJson(res, decision.status, { error: decision.error });

        client = await pool.connect();
        await client.query("BEGIN");
        await client.query("SELECT set_config('casefile.actor_id', $1, true)", [decision.context.actorId]);
        const result = await client.query(
          "SELECT id, workspace_id, actor_id, action, resource_type, resource_id, "
          + "occurred_at::text AS occurred_at, request_id, summary, metadata "
          + "FROM casefile_audit_events "
          + "WHERE workspace_id = $1::uuid "
          + "AND ($2::timestamptz IS NULL OR occurred_at < $2::timestamptz "
          + "OR (occurred_at = $2::timestamptz AND id > $3::uuid)) "
          + "ORDER BY occurred_at DESC, id ASC LIMIT $4",
          [workspaceId, position?.occurredAt ?? null, position?.id ?? null, limit + 1],
        );
        await client.query("COMMIT");

        const hasMore = result.rows.length > limit;
        const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
        return sendJson(res, 200, {
          data: {
            items: rows.map(formatRow),
            nextCursor: hasMore ? encodeCursor(rows.at(-1)) : null,
          },
        });
      } catch (error) {
        if (client) await client.query("ROLLBACK").catch(() => {});
        if (error?.code === "42501") return sendJson(res, 403, { error: "forbidden" });
        return sendJson(res, 503, { error: "audit_service_unavailable" });
      } finally {
        client?.release();
      }
    },
  });
}
