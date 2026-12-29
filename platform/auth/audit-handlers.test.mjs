import assert from "node:assert/strict";
import test from "node:test";
import { createAuditHandlers } from "./audit-handlers.mjs";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const actorId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const eventOne = "11111111-1111-4111-8111-111111111111";
const eventTwo = "22222222-2222-4222-8222-222222222222";

function response() {
  return {
    headers: {},
    statusCode: 200,
    payload: null,
    set(values) { Object.assign(this.headers, values); return this; },
    status(value) { this.statusCode = value; return this; },
    json(value) { this.payload = value; return this; },
  };
}

function harness({
  decision = { ok: true, context: Object.freeze({ actorId, workspaceId, role: "reviewer" }) },
  rows = [],
} = {}) {
  const calls = [];
  const pool = {
    async connect() {
      return {
        async query(sql, values = []) {
          calls.push({ sql, values });
          if (sql.startsWith("SELECT id, workspace_id")) return { rows };
          return { rows: [] };
        },
        release() {},
      };
    },
  };
  const resolveWorkspaceRequest = async (input) => {
    calls.push({ authorize: input });
    return decision;
  };
  return { calls, handlers: createAuditHandlers({ pool, resolveWorkspaceRequest }) };
}

test("lists workspace audit events with transaction-local actor context and cursor pagination", async () => {
  const rows = [
    {
      id: eventOne,
      workspace_id: workspaceId,
      actor_id: actorId,
      action: "research_record.created",
      resource_type: "research_record",
      resource_id: "rec-1",
      occurred_at: "2026-12-28T12:00:00.000Z",
      request_id: "req-1",
      summary: "Research record created",
      metadata: { recordType: "source", revision: 1 },
    },
    {
      id: eventTwo,
      workspace_id: workspaceId,
      actor_id: actorId,
      action: "ai.investigation.reviewed",
      resource_type: "ai_investigation",
      resource_id: "finding-1",
      occurred_at: "2026-12-28T11:59:00.000Z",
      request_id: "req-2",
      summary: "Analyst reviewed AI investigation findings.",
      metadata: { decision: "accept" },
    },
  ];
  const { handlers, calls } = harness({ rows });
  const res = response();
  await handlers.list({ params: { workspaceId }, query: { limit: "1" } }, res);
  assert.equal(res.statusCode, 200);
  assert.match(res.headers["cache-control"], /no-store/);
  assert.equal(res.payload.data.items.length, 1);
  assert.equal(res.payload.data.items[0].id, eventOne);
  assert.ok(typeof res.payload.data.nextCursor === "string");
  assert.equal(calls[0].authorize.action, "audit.read");
  assert.equal(calls.some((call) => call.sql?.includes("set_config")), true);
  assert.equal(calls.some((call) => call.sql === "COMMIT"), true);
});

test("rejects unauthorized audit reads without querying PostgreSQL", async () => {
  const { handlers, calls } = harness({ decision: { ok: false, status: 403, error: "forbidden" } });
  const res = response();
  await handlers.list({ params: { workspaceId }, query: {} }, res);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(res.payload, { error: "forbidden" });
  assert.equal(calls.length, 1);
});

test("rejects malformed workspace IDs, limits and cursors before authorization", async () => {
  const { handlers, calls } = harness();
  for (const [params, query, expectedError] of [
    [{ workspaceId: "bad-id" }, {}, "invalid_workspace_id"],
    [{ workspaceId }, { limit: "500" }, "invalid_limit"],
    [{ workspaceId }, { cursor: "not-valid-base64-json" }, "invalid_cursor"],
  ]) {
    const res = response();
    await handlers.list({ params, query }, res);
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.payload, { error: expectedError });
  }
  assert.equal(calls.length, 0);
});
